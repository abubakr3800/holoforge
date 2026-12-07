<?php
// Dependency-free test runner: php apps/api/tests/run.php [--host=127.0.0.1 --db=holoforge_test --user=hf --pass=hf]
declare(strict_types=1);
require __DIR__ . '/autoload.php';

use App\Services\Revisions\RevisionException;
use App\Services\Revisions\RevisionService;
use App\Services\Scene\JsonPatch;
use App\Services\Scene\MigrationException;
use App\Services\Scene\PatchException;
use App\Services\Scene\SceneCodec;
use App\Services\Scene\SceneMigrator;
use App\Services\Scene\SceneValidator;
use App\Services\Install\Installer;
use App\Support\PartitionPlanner;
use App\Support\PdoDb;
use App\Support\SqlSplitter;
use App\Support\Ulid;

$o = ['host' => '127.0.0.1', 'port' => '3306', 'db' => 'holoforge_test', 'user' => 'hf', 'pass' => 'hf'];
foreach (array_slice($argv, 1) as $a) { if (preg_match('/^--(\w+)=(.*)$/', $a, $m)) { $o[$m[1]] = $m[2]; } }

$pass = 0; $fail = 0;
function t(string $name, callable $fn): void {
    global $pass, $fail;
    try { $fn(); $pass++; echo "  ok   $name\n"; }
    catch (Throwable $e) { $fail++; echo "  FAIL $name\n       " . get_class($e) . ': ' . $e->getMessage() . "\n"; }
}
function eq(mixed $a, mixed $b, string $m = ''): void { if ($a != $b) { throw new Exception(($m ? "$m: " : '') . 'expected ' . json_encode($b) . ' got ' . json_encode($a)); } }
function throws(string $class, callable $fn, ?string $code = null): void {
    try { $fn(); } catch (Throwable $e) {
        if (!$e instanceof $class) { throw new Exception("expected $class, got " . get_class($e) . ': ' . $e->getMessage()); }
        if ($code !== null && ($e->errorCode ?? null) !== $code) { throw new Exception("expected code $code, got " . ($e->errorCode ?? '?')); }
        return;
    }
    throw new Exception("expected $class, nothing thrown");
}
$J = static fn (string $s) => json_decode($s, false, 512, JSON_THROW_ON_ERROR);

echo "SqlSplitter\n";
t('splits statements, respects quotes and comments', function () {
    $s = SqlSplitter::split("-- c; x\nCREATE TABLE a (n VARCHAR(5) DEFAULT 'x;y'); /* ; */ INSERT INTO a VALUES ('it''s'); \n# note;\nSELECT `a;b`;");
    eq(count($s), 3);
    eq($s[1], "INSERT INTO a VALUES ('it''s')");
});

echo "Ulid\n";
t('26 chars, time sortable, unique', function () {
    $a = Ulid::new(1_700_000_000_000); $b = Ulid::new(1_700_000_000_001);
    eq(strlen($a), 26); if (!($a < $b)) { throw new Exception('not sortable'); }
    if (Ulid::new() === Ulid::new()) { throw new Exception('collision'); }
});

echo "JsonPatch\n";
t('replace/add/remove on objects and arrays', function () use ($J) {
    $d = $J('{"a":{"b":[1,2,3]},"rows":[[1,2],[3,4]],"o":{}}');
    $d = JsonPatch::apply($d, $J('[{"op":"replace","path":"/rows/1/0","value":9},{"op":"add","path":"/a/b/-","value":4},{"op":"add","path":"/a/b/1","value":"x"},{"op":"remove","path":"/a/b/0"},{"op":"add","path":"/o/k","value":{"z":1}},{"op":"add","path":"/rows/-","value":[5,6]}]'));
    eq(SceneCodec::canonicalJson($d), '{"a":{"b":["x",2,3,4]},"o":{"k":{"z":1}},"rows":[[1,2],[9,4],[5,6]]}');
});
t('empty object stays {} (not [])', function () use ($J) {
    $d = JsonPatch::apply($J('{"assignments":{}}'), $J('[{"op":"add","path":"/x","value":1}]'));
    eq(SceneCodec::canonicalJson($d), '{"assignments":{},"x":1}');
});
t('move, copy, test, escaped pointers', function () use ($J) {
    $d = $J('{"a/b":1,"m~n":2,"l":[1,2]}');
    $d = JsonPatch::apply($d, $J('[{"op":"test","path":"/a~1b","value":1},{"op":"copy","from":"/m~0n","path":"/c"},{"op":"move","from":"/l/0","path":"/l/-"}]'));
    eq(SceneCodec::canonicalJson($d), '{"a/b":1,"c":2,"l":[2,1],"m~n":2}');
});
t('errors are reported with op index', function () use ($J) {
    throws(PatchException::class, fn () => JsonPatch::apply($J('{"a":1}'), $J('[{"op":"replace","path":"/nope","value":1}]')));
    throws(PatchException::class, fn () => JsonPatch::apply($J('{"a":[1]}'), $J('[{"op":"add","path":"/a/5","value":1}]')));
    throws(PatchException::class, fn () => JsonPatch::apply($J('{"a":1}'), $J('[{"op":"test","path":"/a","value":2}]')));
    throws(PatchException::class, fn () => JsonPatch::apply($J('{"a":1}'), $J('[{"op":"frobnicate","path":"/a"}]')));
});

echo "SceneCodec\n";
t('canonical json is key-order independent; hash stable', function () use ($J) {
    eq(bin2hex(SceneCodec::hash($J('{"b":1,"a":{"d":2,"c":3}}'))), bin2hex(SceneCodec::hash($J('{"a":{"c":3,"d":2},"b":1}'))));
});
t('pack/unpack round trip incl. Arabic and large payloads', function () {
    $small = '{"n":"كشاف"}'; $big = json_encode(['rows' => array_fill(0, 5000, [1.5, 2, 3])], JSON_UNESCAPED_UNICODE);
    foreach ([$small, $big] as $j) { $p = SceneCodec::pack($j); eq(SceneCodec::unpack($p['encoding'], $p['bytes']), $j); }
    eq(SceneCodec::pack($small)['encoding'], 'json'); eq(SceneCodec::pack($big)['encoding'], 'gzip');
});

echo "SceneMigrator (golden shared with TypeScript)\n";
$fixDir = __DIR__ . '/../../../packages/schema/fixtures';
t('v1 sample equals golden v2', function () use ($J, $fixDir) {
    $out = SceneMigrator::toLatest($J(file_get_contents("$fixDir/v1_sample.json")));
    eq(SceneCodec::canonicalJson($out), SceneCodec::canonicalJson($J(file_get_contents("$fixDir/v2_expected.json"))));
});
t('rejects bad input with stable codes', function () use ($J, $fixDir) {
    $v1 = file_get_contents("$fixDir/v1_sample.json");
    throws(MigrationException::class, fn () => SceneMigrator::toLatest($J('{"hello":1}')), 'unrecognized_document');
    throws(MigrationException::class, fn () => SceneMigrator::toLatest($J('{"schema":"holoforge.project/9"}')), 'schema_too_new');
    throws(MigrationException::class, fn () => SceneMigrator::toLatest($J(str_replace('"grazer"', '"laser"', $v1))), 'unknown_fixture_type');
    throws(MigrationException::class, fn () => SceneMigrator::toLatest($J(str_replace('"#ffcc88"', '"red"', $v1))), 'bad_fixture_field');
});


echo "Legacy v1 export + validator\n";
t('v1 -> v2 -> v1 round trip keeps every field (booleans/colours normalised)', function () use ($J, $fixDir) {
    $orig = $J(file_get_contents("$fixDir/v1_sample.json"));
    $back = SceneMigrator::toV1(SceneMigrator::toLatest($orig));
    foreach ($orig->fx as $f) { $f->on = $f->on ? 1 : 0; $f->col = strtolower($f->col); }
    eq(SceneCodec::canonicalJson($back), SceneCodec::canonicalJson($orig));
});
t('semantic validation: width, type index, material refs', function () use ($J, $fixDir) {
    $v2 = SceneMigrator::toLatest($J(file_get_contents("$fixDir/v1_sample.json")));
    eq(SceneValidator::semantic($v2), []);
    $v2->fixtures->rows[0] = [0, 1];
    $v2->fixtures->rows[1][0] = 77;
    $v2->assignments = (object) ['part:a' => 'm_missing'];
    $e = implode('|', SceneValidator::semantic($v2));
    foreach (['expected 13', 'unknown fixture type 77', "missing material 'm_missing'"] as $needle) { if (!str_contains($e, $needle)) { throw new Exception("missing error: $needle in $e"); } }
});

// ---------------------------------------------------------------- database-backed tests
echo "RevisionService on MySQL\n";
$root = new PDO("mysql:host={$o['host']};port={$o['port']};charset=utf8mb4", $o['user'], $o['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$coll = $root->query("SHOW COLLATION WHERE Collation = 'utf8mb4_0900_ai_ci'")->fetch() ? 'utf8mb4_0900_ai_ci' : 'utf8mb4_unicode_ci';
$root->exec("DROP DATABASE IF EXISTS `{$o['db']}`");
$root->exec("CREATE DATABASE `{$o['db']}` CHARACTER SET utf8mb4 COLLATE $coll");
echo "  (server " . $root->query('SELECT VERSION()')->fetchColumn() . ", collation $coll)\n";
$root->exec("USE `{$o['db']}`");
foreach (glob(__DIR__ . '/../database/sql/*.sql') as $f) { foreach (SqlSplitter::split(file_get_contents($f)) as $s) { $root->exec($s); } }
$root->exec("INSERT INTO users (public_id,email,name,password) VALUES ('U1','a@b.c','A','x')");
$root->exec("INSERT INTO workspaces (public_id,slug,name) VALUES ('W1','w1','W1')");

$connect = static fn () => PdoDb::connect($o['host'], $o['db'], $o['user'], $o['pass'], (int) $o['port']);
$db = $connect();
$svc = new RevisionService($db);
$v1 = $J(file_get_contents("$fixDir/v1_sample.json"));
$proj = $svc->createProject(['workspace_id' => 1, 'module_id' => 1, 'name' => 'Aura sample', 'created_by' => 1, 'origin' => 'imported'], $v1, 'import');
$pid = $proj['project_id'];

t('createProject migrates v1 and stores revision 1 + head', function () use ($svc, $db, $pid, $proj) {
    eq($proj['number'], 1); eq(strlen($proj['public_id']), 26);
    $h = $svc->loadHead($pid); eq($h['number'], 1);
    eq(json_decode($h['scene'])->schema, 'holoforge.project/2');
    $p = $db->selectOne('SELECT revision_count, fixture_count, head_revision_id FROM projects WHERE id=:i', ['i' => $pid]);
    eq((int) $p['fixture_count'], 3); eq((int) $p['revision_count'], 1);
});

t('patch commits: replace one intensity cell, add a fixture row', function () use ($svc, $pid) {
    $r = $svc->commitPatch($pid, 1, [(object) ['op' => 'replace', 'path' => '/fixtures/rows/0/8', 'value' => 9.5], (object) ['op' => 'add', 'path' => '/fixtures/rows/-', 'value' => [1, 0, 1, 2, 0, 5, 2, 16777215, 3, 30, 0.5, 1, 0]]], 1, 'tweak');
    eq($r['number'], 2); eq($r['kind'], 'patch');
    $s = json_decode($svc->loadHead($pid)['scene']); eq($s->fixtures->rows[0][8], 9.5); eq(count($s->fixtures->rows), 4);
});

t('stale expected number is a 409 conflict; bad patch is 422 and changes nothing', function () use ($svc, $pid) {
    throws(RevisionException::class, fn () => $svc->commitPatch($pid, 1, [(object) ['op' => 'replace', 'path' => '/fixtures/rows/0/8', 'value' => 1]], 1, null), 'revision_conflict');
    throws(RevisionException::class, fn () => $svc->commitPatch($pid, 2, [(object) ['op' => 'replace', 'path' => '/nope/x', 'value' => 1]], 1, null), 'invalid_patch');
    eq($svc->loadHead($pid)['number'], 2);
});

t('autosave coalesces into one draft row; checkpoint creates exactly one revision', function () use ($svc, $db, $pid) {
    for ($i = 0; $i < 25; $i++) { $n = $svc->saveDraft($pid, 2, [(object) ['op' => 'replace', 'path' => '/fixtures/rows/1/8', 'value' => 1 + $i]], 1); }
    eq($n, 25);
    eq((int) $db->selectOne('SELECT COUNT(*) c FROM project_drafts WHERE project_id=:p', ['p' => $pid])['c'], 1);
    eq($svc->loadHead($pid)['number'], 2, 'head untouched by drafts');
    $r = $svc->checkpointDraft($pid, 1, 'autosave');
    eq($r['number'], 3);
    eq(json_decode($svc->loadHead($pid)['scene'])->fixtures->rows[1][8], 25);
    eq($svc->checkpointDraft($pid, 1), null);
});

t('draft against a stale base is rejected', function () use ($svc, $pid) {
    throws(RevisionException::class, fn () => $svc->saveDraft($pid, 1, [(object) ['op' => 'test', 'path' => '/module', 'value' => 'lighting']], 1), 'revision_conflict');
});

t('60 more edits: snapshots land at 1,21,41,61; every revision replays to its stored hash', function () use ($svc, $db, $pid) {
    for ($i = 0; $i < 60; $i++) { $svc->commitPatch($pid, null, [(object) ['op' => 'replace', 'path' => '/environment/exposure', 'value' => 1 + $i / 100]], 1, null); }
    $snaps = array_column($db->select("SELECT number FROM project_revisions WHERE project_id=:p AND kind='snapshot' ORDER BY number", ['p' => $pid]), 'number');
    eq(array_map('intval', $snaps), [1, 21, 41, 61]);
    $rows = $db->select('SELECT number, content_hash FROM project_revisions WHERE project_id=:p ORDER BY number', ['p' => $pid]);
    eq(count($rows), 63);
    foreach ($rows as $r) { eq(bin2hex(SceneCodec::hash($svc->loadRevision($pid, (int) $r['number']))), bin2hex($r['content_hash']), "revision {$r['number']}"); }
});

t('restore creates a new revision with the old content; history pages newest first', function () use ($svc, $pid) {
    $before = $svc->loadRevision($pid, 2);
    $r = $svc->restore($pid, 2, 1);
    eq($r['number'], 64);
    eq(SceneCodec::canonicalJson(json_decode($svc->loadHead($pid)['scene'])), SceneCodec::canonicalJson($before));
    $h = $svc->history($pid, 4294967295, 5);
    eq(array_map(fn ($x) => (int) $x['number'], $h), [64, 63, 62, 61, 60]);
    $h2 = $svc->history($pid, 60, 5); eq((int) $h2[0]['number'], 59);
});

t('missing project / revision give 404s', function () use ($svc) {
    throws(RevisionException::class, fn () => $svc->commitPatch(999999, null, [], 1, null), 'project_not_found');
    throws(RevisionException::class, fn () => $svc->loadRevision(1, 9999), 'revision_not_found');
});



echo "Installer (first owner + workspace)\n";
t('creates owner, workspace, membership; slugs stay unique; validates input', function () use ($db) {
    $i = new Installer($db);
    $a = $i->createOwner('Owner@Example.com', 'Owner', 'hash', 'SC R&D');
    $b = $i->createOwner('second@example.com', 'Two', 'hash', 'SC R&D', 'ar');
    eq($a['workspace_slug'], 'sc-r-d'); eq($b['workspace_slug'], 'sc-r-d-2');
    $row = $db->selectOne("SELECT u.email, u.locale, m.role FROM users u JOIN workspace_members m ON m.user_id=u.id JOIN workspaces w ON w.id=m.workspace_id WHERE w.public_id=:w", ['w' => $b['workspace_public_id']]);
    eq($row['role'], 'owner'); eq($row['locale'], 'ar');
    eq($db->selectOne('SELECT email FROM users WHERE public_id=:p', ['p' => $a['user_public_id']])['email'], 'owner@example.com');
    try { $i->createOwner('second@example.com', 'Dup', 'h', 'X'); throw new Exception('duplicate email accepted'); } catch (PDOException) {}
    eq((int) $db->selectOne("SELECT COUNT(*) c FROM workspaces WHERE name='X'")['c'], 0, 'rolled back');
    try { $i->createOwner('nope', 'N', 'h', 'X'); throw new Exception('bad email accepted'); } catch (InvalidArgumentException) {}
});

echo "Partition maintenance\n";
t('ensureAhead adds monthly partitions; dropOlderThan retires old ones', function () use ($db) {
    $pp = new PartitionPlanner($db);
    $now = new DateTimeImmutable('2026-11-15');
    $added = $pp->ensureAhead(6, $now);                       // existing: 2026-11 .. 2027-02
    eq($added, ['p202703', 'p202704', 'p202705']);
    eq($pp->ensureAhead(6, $now), [], 'idempotent');
    $db->statement("INSERT INTO audit_events (created_at, workspace_id, action, subject_type, subject_id) VALUES ('2026-11-20 10:00:00', 1, 'x', 'project', 1), ('2027-04-02 10:00:00', 1, 'x', 'project', 1)");
    $parts = array_column($db->select("SELECT PARTITION_NAME n, TABLE_ROWS r FROM information_schema.PARTITIONS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='audit_events' AND PARTITION_NAME IN ('p202611','p202704') ORDER BY 1"), 'n');
    eq($parts, ['p202611', 'p202704']);
    eq($pp->dropOlderThan(1, new DateTimeImmutable('2027-01-10')), ['p202611']);   // keeps Dec(prev month)+ onwards
});

echo "Concurrency (real processes)\n";
t('8 workers x 25 commits on one project: gap-free numbers, no lost writes', function () use ($svc, $o, $pid, $db) {
    $start = $svc->loadHead($pid)['number'];
    $script = __DIR__ . '/worker.php';
    $procs = [];
    for ($w = 0; $w < 8; $w++) {
        $procs[] = proc_open([PHP_BINARY, $script, "--host={$o['host']}", "--port={$o['port']}", "--db={$o['db']}", "--user={$o['user']}", "--pass={$o['pass']}", "--pid=$pid", "--worker=$w", '--n=25'], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes[$w]);
    }
    foreach ($procs as $w => $p) { $out = stream_get_contents($pipes[$w][1]) . stream_get_contents($pipes[$w][2]); if (proc_close($p) !== 0) { throw new Exception("worker $w: $out"); } }
    $n = (int) $db->selectOne('SELECT revision_count c FROM projects WHERE id=:p', ['p' => $pid])['c'];
    eq($n, $start + 200, 'revision_count');
    $row = $db->selectOne('SELECT COUNT(*) c, COUNT(DISTINCT number) d, MIN(number) lo, MAX(number) hi FROM project_revisions WHERE project_id=:p', ['p' => $pid]);
    eq((int) $row['c'], $n); eq((int) $row['d'], $n); eq((int) $row['lo'], 1); eq((int) $row['hi'], $n);
    $s = json_decode($svc->loadHead($pid)['scene']);
    eq(count($s->groups), 200, 'every worker op survived (each appends one group)');
});

echo "\n$pass passed, $fail failed\n";
exit($fail === 0 ? 0 : 1);
