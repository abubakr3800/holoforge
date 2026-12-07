<?php
// Concurrency test helper: each op appends one group, so lost updates are detectable.
declare(strict_types=1);
require __DIR__ . '/autoload.php';

use App\Services\Revisions\RevisionService;
use App\Support\PdoDb;

$o = [];
foreach (array_slice($argv, 1) as $a) { if (preg_match('/^--(\w+)=(.*)$/', $a, $m)) { $o[$m[1]] = $m[2]; } }
$svc = new RevisionService(PdoDb::connect($o['host'], $o['db'], $o['user'], $o['pass'], (int) ($o['port'] ?? 3306)));
for ($i = 0; $i < (int) $o['n']; $i++) {
    $svc->commitPatch((int) $o['pid'], null, [(object) ['op' => 'add', 'path' => '/groups/-', 'value' => (object) ['id' => (int) $o['worker'] * 1000 + $i, 'name' => "w{$o['worker']}-$i"]]], 1, null);
}
