<?php
// Apply every database/sql/*.sql in order, statement by statement, without Laravel.
// Usage: php tools/db/apply.php [--fresh] [--host=127.0.0.1] [--port=3306] [--db=holoforge] [--user=root] [--pass=]
declare(strict_types=1);

require __DIR__ . '/../../apps/api/app/Support/SqlSplitter.php';

use App\Support\SqlSplitter;

$o = ['host' => '127.0.0.1', 'port' => '3306', 'db' => 'holoforge', 'user' => 'root', 'pass' => '', 'fresh' => false];
foreach (array_slice($argv, 1) as $a) {
    if ($a === '--fresh') { $o['fresh'] = true; continue; }
    if (preg_match('/^--(\w+)=(.*)$/', $a, $m)) { $o[$m[1]] = $m[2]; }
}
$pdo = new PDO("mysql:host={$o['host']};port={$o['port']};charset=utf8mb4", $o['user'], $o['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
if ($o['fresh']) { $pdo->exec("DROP DATABASE IF EXISTS `{$o['db']}`"); }
// MySQL 8 has utf8mb4_0900_ai_ci; MariaDB (XAMPP, Laragon default) does not, so fall back to utf8mb4_unicode_ci.
$has = $pdo->query("SHOW COLLATION WHERE Collation = 'utf8mb4_0900_ai_ci'")->fetch();
$collation = $has ? 'utf8mb4_0900_ai_ci' : 'utf8mb4_unicode_ci';
$pdo->exec("CREATE DATABASE IF NOT EXISTS `{$o['db']}` CHARACTER SET utf8mb4 COLLATE $collation");
echo "server: " . $pdo->query('SELECT VERSION()')->fetchColumn() . " | collation: $collation\n";
$pdo->exec("USE `{$o['db']}`");
$pdo->exec('SET FOREIGN_KEY_CHECKS=1');

$files = glob(__DIR__ . '/../../apps/api/database/sql/*.sql');
sort($files);
foreach ($files as $f) {
    $n = 0;
    foreach (SqlSplitter::split(file_get_contents($f)) as $stmt) {
        try { $pdo->exec($stmt); $n++; }
        catch (PDOException $e) { fwrite(STDERR, basename($f) . ": FAILED\n  " . $e->getMessage() . "\n  " . substr($stmt, 0, 120) . "\n"); exit(1); }
    }
    echo basename($f) . ": $n statements OK\n";
}
