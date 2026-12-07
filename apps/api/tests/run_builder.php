<?php
// Tests for the Environment Builder storage. Needs MySQL, like tests/run.php:
//   php apps/api/tests/run_builder.php [--host=127.0.0.1 --port=3306 --db=holoforge_builder_test --user=hf --pass=hf]
declare(strict_types=1);
require __DIR__ . '/autoload.php';

use App\Services\Builder\BuilderException;
use App\Services\Builder\BuilderService;
use App\Services\Builder\PlanGuard;
use App\Support\PdoDb;
use App\Support\SqlSplitter;

$o = ['host' => '127.0.0.1', 'port' => '3306', 'db' => 'holoforge_builder_test', 'user' => 'hf', 'pass' => 'hf'];
foreach (array_slice($argv, 1) as $a) { if (preg_match('/^--(\w+)=(.*)$/', $a, $m)) { $o[$m[1]] = $m[2]; } }

$pass = 0; $fail = 0;
function t(string $name, callable $fn): void {
    global $pass, $fail;
    try { $fn(); $pass++; echo "  ok   $name\n"; } catch (Throwable $e) { $fail++; echo "  FAIL $name\n       " . get_class($e) . ': ' . $e->getMessage() . "\n"; }
}
function eq(mixed $a, mixed $b, string $m = ''): void { if ($a != $b) { throw new Exception(($m ? "$m: " : '') . 'expected ' . json_encode($b) . ' got ' . json_encode($a)); } }
/** Runs $fn and checks it throws a BuilderException with this code (and status when given). */
function refuses(string $code, callable $fn, ?int $status = null): void {
    try { $fn(); } catch (BuilderException $e) {
        if ($e->errorCode !== $code) { throw new Exception("expected code $code, got {$e->errorCode}: {$e->getMessage()}"); }
        if ($status !== null && $e->status !== $status) { throw new Exception("expected status $status, got {$e->status}"); }
        return;
    }
    throw new Exception("expected BuilderException $code, nothing thrown");
}
/** A plan like the web app's kernel makes: rooms 4 x 3 at (0,0) and 3 x 3 at (4.2,0). */
function plan(): object {
    $p = BuilderService::blankPlan();
    $p->vertices = (object) ['v1' => [0, 0], 'v2' => [4, 0], 'v3' => [4, 3], 'v4' => [0, 3], 'v5' => [4.2, 0], 'v6' => [7.2, 0], 'v7' => [7.2, 3], 'v8' => [4.2, 3]];
    $room = fn (string $id, array $ring) => (object) ['id' => $id, 'name' => (object) ['en' => $id], 'ring' => $ring, 'height' => 3, 'attach' => null];
    $p->levels[0]->rooms = [$room('r1', ['v1', 'v2', 'v3', 'v4']), $room('r2', ['v5', 'v6', 'v7', 'v8'])];
    return $p;
}
$J = static fn (string $s) => json_decode($s, false, 512, JSON_THROW_ON_ERROR);

echo "PlanGuard\n";
t('accepts a valid plan and summarises it', function () {
    eq(PlanGuard::check(plan()), ['rooms' => 2, 'area' => 21.0, 'levels' => 1]);
    eq(PlanGuard::check(BuilderService::blankPlan()), ['rooms' => 0, 'area' => 0.0, 'levels' => 1]);
});
t('refuses wrong shapes with a clear message', function () {
    foreach ([
        fn ($p) => $p->schema = 'other/1', fn ($p) => $p->units = 'cm', fn ($p) => $p->wallThickness = 0, fn ($p) => $p->wallThickness = 5,
        fn ($p) => $p->vertices = [], fn ($p) => $p->vertices->v1 = [0], fn ($p) => $p->vertices->v1 = ['a', 0], fn ($p) => $p->levels = [],
        fn ($p) => $p->levels[0]->rooms[0]->ring = ['v1', 'nope', 'v3'], fn ($p) => $p->levels[0]->rooms[0]->ring = ['v1', 'v2'],
        fn ($p) => $p->levels[0]->rooms[1]->id = 'r1', fn ($p) => $p->levels[0]->openings = [(object) ['room' => 'zz']],
    ] as $i => $break) {
        $p = plan(); $break($p);
        try { PlanGuard::check($p); throw new Exception("case $i was accepted"); } catch (BuilderException $e) { eq($e->errorCode, 'invalid_plan'); eq($e->status, 422); }
    }
    try { PlanGuard::check('x'); throw new Exception('string accepted'); } catch (BuilderException $e) { eq($e->errorCode, 'invalid_plan'); }
});
t('thumbnail must be a small PNG data URL', function () {
    $png = 'data:image/png;base64,' . base64_encode("\x89PNG\r\n\x1a\n" . str_repeat('x', 100));
    eq(strlen((string) BuilderService::thumbBytes($png)), 108);
    eq(BuilderService::thumbBytes(null), null);
    refuses('invalid_thumbnail', fn () => BuilderService::thumbBytes('data:image/jpeg;base64,AAAA'), 422);
    refuses('invalid_thumbnail', fn () => BuilderService::thumbBytes('data:image/png;base64,' . base64_encode('not a png')), 422);
    refuses('invalid_thumbnail', fn () => BuilderService::thumbBytes('data:image/png;base64,' . base64_encode("\x89PNG" . str_repeat('x', 70000))), 422);
});

// ---------------------------------------------------------------- database-backed tests
echo "BuilderService on MySQL\n";
$root = new PDO("mysql:host={$o['host']};port={$o['port']};charset=utf8mb4", $o['user'], $o['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$coll = $root->query("SHOW COLLATION WHERE Collation = 'utf8mb4_0900_ai_ci'")->fetch() ? 'utf8mb4_0900_ai_ci' : 'utf8mb4_unicode_ci';
$root->exec("DROP DATABASE IF EXISTS `{$o['db']}`");
$root->exec("CREATE DATABASE `{$o['db']}` CHARACTER SET utf8mb4 COLLATE $coll");
$root->exec("USE `{$o['db']}`");
foreach (glob(__DIR__ . '/../database/sql/*.sql') as $f) { foreach (SqlSplitter::split(file_get_contents($f)) as $s) { $root->exec($s); } }
$root->exec("INSERT INTO users (public_id,email,name,password) VALUES ('U1','a@b.c','A','x')");
$root->exec("INSERT INTO workspaces (public_id,slug,name) VALUES ('W1','w1','W1'), ('W2','w2','W2')");
$db = PdoDb::connect($o['host'], $o['db'], $o['user'], $o['pass'], (int) $o['port']);
$svc = new BuilderService($db, 0, 3); // a checkpoint on every save, keep the 3 newest automatic ones

t('create, list and open', function () use ($svc, $db, $J) {
    $a = $svc->create(1, 1, 'Aura Mall', plan());
    eq($a['revision'], 1); eq(strlen($a['id']), 26);
    $list = $svc->list(1, 24, null);
    eq(count($list['data']), 1);
    eq($list['data'][0]['name'], 'Aura Mall'); eq($list['data'][0]['rooms'], 2); eq($list['data'][0]['area'], 21.0); eq($list['data'][0]['thumbnail'], null);
    $id = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $a['id']])['id'];
    $doc = $svc->load($id);
    eq($doc['revision'], 1);
    eq($J($doc['plan'])->levels[0]->rooms[1]->id, 'r2');
    eq($svc->list(2, 24, null)['data'], [], 'other workspace sees nothing');
});
t('a blank project works and keeps vertices as an object', function () use ($svc, $db) {
    $a = $svc->create(1, 1, 'Blank');
    $id = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $a['id']])['id'];
    if (!str_contains($svc->load($id)['plan'], '"vertices":{}')) { throw new Exception('vertices lost its object shape'); }
});
t('save with the right base bumps the revision and updates the summary, name and thumbnail', function () use ($svc, $db) {
    $a = $svc->create(1, 1, 'S1', plan());
    $id = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $a['id']])['id'];
    $p2 = plan(); array_pop($p2->levels[0]->rooms);
    $png = "\x89PNG\r\n\x1a\n" . str_repeat('x', 20);
    $r = $svc->save($id, 1, 1, $p2, 'S1 renamed', $png);
    eq($r['revision'], 2);
    $row = $db->selectOne('SELECT name, revision, rooms, area, HEX(thumb) AS th FROM builder_projects WHERE id = :id', ['id' => $id]);
    eq([$row['name'], (int) $row['revision'], (int) $row['rooms'], (float) $row['area']], ['S1 renamed', 2, 1, 12.0]);
    eq($row['th'], strtoupper(bin2hex($png)));
});
t('saving from an old base is refused with 409 and the current revision, and changes nothing', function () use ($svc, $db) {
    $a = $svc->create(1, 1, 'Race', plan());
    $id = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $a['id']])['id'];
    $p2 = plan(); $p2->wallThickness = 0.3;
    $svc->save($id, 1, 1, $p2);                       // browser A saves: revision 2
    $p3 = plan(); $p3->wallThickness = 0.4;
    try { $svc->save($id, 1, 1, $p3); throw new Exception('stale save accepted'); }   // browser B still thinks it is at revision 1
    catch (BuilderException $e) { eq($e->errorCode, 'stale'); eq($e->status, 409); eq($e->extra['revision'], 2); }
    eq(json_decode($svc->load($id)['plan'])->wallThickness, 0.3);
    $ok = $svc->save($id, 1, 2, $p3);                 // B retries from the revision it was told about
    eq($ok['revision'], 3);
});
t('saving the same plan again is a no-op (retries and idle autosaves cost nothing)', function () use ($svc, $db) {
    $a = $svc->create(1, 1, 'Same', plan());
    $id = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $a['id']])['id'];
    eq($svc->save($id, 1, 1, plan())['revision'], 1);
    eq($svc->save($id, 1, 1, plan(), 'Same')['revision'], 1);
    eq($svc->save($id, 1, 1, plan(), 'Different name')['revision'], 2);
});
t('a plan that fails the guard is refused and the project is unchanged', function () use ($svc, $db) {
    $a = $svc->create(1, 1, 'Guard', plan());
    $id = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $a['id']])['id'];
    $bad = plan(); $bad->levels[0]->rooms[0]->ring = ['v1', 'zz', 'v3'];
    refuses('invalid_plan', fn () => $svc->save($id, 1, 1, $bad), 422);
    eq($svc->load($id)['revision'], 1);
});
t('a big plan is stored compressed and comes back identical', function () use ($svc, $db, $J) {
    $p = plan();
    for ($i = 0; $i < 400; $i++) { $p->vertices->{"x$i"} = [$i * 1.5, $i * 0.25]; }
    $a = $svc->create(1, 1, 'Big', $p);
    $id = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $a['id']])['id'];
    eq($db->selectOne('SELECT encoding FROM builder_projects WHERE id = :id', ['id' => $id])['encoding'], 'gzip');
    eq(count(get_object_vars($J($svc->load($id)['plan'])->vertices)), 408);
});
t('history: checkpoints are written, the newest 3 automatic ones are kept, manual ones are never pruned', function () use ($svc, $db) {
    $a = $svc->create(1, 1, 'Hist', plan());
    $id = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $a['id']])['id'];
    for ($i = 1; $i <= 6; $i++) { $p = plan(); $p->wallThickness = 0.2 + $i / 100; $svc->save($id, 1, $i, $p); }
    $auto = array_values(array_filter($svc->revisions($id), fn ($r) => $r['kind'] === 'auto'));
    eq(array_map(fn ($r) => $r['number'], $auto), [7, 6, 5]);
    $svc->checkpoint($id, 1, 'Before the client meeting');
    for ($i = 7; $i <= 10; $i++) { $p = plan(); $p->wallThickness = 0.2 + $i / 100; $svc->save($id, 1, $i, $p); }
    $kinds = array_count_values(array_map(fn ($r) => $r['kind'], $svc->revisions($id)));
    eq($kinds['manual'], 1); eq($kinds['auto'], 3);
});
t('restore makes an old revision the new head and keeps the old head in history', function () use ($svc, $db, $J) {
    $a = $svc->create(1, 1, 'Rest', plan());
    $id = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $a['id']])['id'];
    $p = plan(); $p->wallThickness = 0.5;
    $svc->save($id, 1, 1, $p);                        // revision 2 (0.5)
    $p = plan(); $p->wallThickness = 0.7;
    $svc->save($id, 1, 2, $p);                        // revision 3 (0.7)
    eq($svc->restore($id, 1, 2)['revision'], 4);
    eq($J($svc->load($id)['plan'])->wallThickness, 0.5);
    eq($J($svc->revision($id, 3))->wallThickness, 0.7);
    refuses('not_found', fn () => $svc->revision($id, 99), 404);
});
t('rename, duplicate (independent copy) and delete', function () use ($svc, $db, $J) {
    $a = $svc->create(1, 1, 'Orig', plan());
    $id = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $a['id']])['id'];
    $svc->rename($id, 'Renamed');
    $copy = $svc->duplicate($id, 1, null);
    $cid = (int) $db->selectOne('SELECT id FROM builder_projects WHERE public_id = :p', ['p' => $copy['id']])['id'];
    eq($svc->load($cid)['name'], 'Renamed (copy)');
    $p = plan(); $p->wallThickness = 0.9;
    $svc->save($cid, 1, 1, $p);
    eq($J($svc->load($id)['plan'])->wallThickness, 0.2);
    $svc->delete($id);
    refuses('not_found', fn () => $svc->load($id), 404);
    refuses('not_found', fn () => $svc->save($id, 1, 1, plan()), 404);
    $names = array_map(fn ($r) => $r['name'], $svc->list(1, 100, null)['data']);
    if (in_array('Renamed', $names, true)) { throw new Exception('deleted project still listed'); }
});
t('the list pages with a cursor, newest first, without repeats', function () use ($svc) {
    for ($i = 1; $i <= 5; $i++) { $svc->create(2, 1, "Page $i", plan()); usleep(2000); }
    $first = $svc->list(2, 2, null);
    eq(count($first['data']), 2); if ($first['next_cursor'] === null) { throw new Exception('no cursor'); }
    $second = $svc->list(2, 2, $first['next_cursor']);
    $third = $svc->list(2, 2, $second['next_cursor']);
    $names = array_merge(...array_map(fn ($pg) => array_map(fn ($r) => $r['name'], $pg['data']), [$first, $second, $third]));
    eq($names, ['Page 5', 'Page 4', 'Page 3', 'Page 2', 'Page 1']);
    eq($third['next_cursor'], null);
});

echo "\n$pass passed, $fail failed\n";
exit($fail === 0 ? 0 : 1);
