<?php
// Writes the database + local-dev settings into a Laravel .env (replaces existing or commented lines, appends missing ones).
// Usage: php tools/configure-env.php [--db=holoforge] [--user=root] [--pass=] [--host=127.0.0.1] [--port=3306] [--file=apps/api/.env]
declare(strict_types=1);

$o = ['db' => 'holoforge', 'user' => 'root', 'pass' => '', 'host' => '127.0.0.1', 'port' => '3306', 'file' => __DIR__ . '/../apps/api/.env'];
foreach (array_slice($argv, 1) as $a) { if (preg_match('/^--(\w+)=(.*)$/', $a, $m) && array_key_exists($m[1], $o)) { $o[$m[1]] = $m[2]; } }

$vals = [
    'DB_CONNECTION' => 'mysql', 'DB_HOST' => $o['host'], 'DB_PORT' => $o['port'], 'DB_DATABASE' => $o['db'],
    'DB_USERNAME' => $o['user'], 'DB_PASSWORD' => $o['pass'],
    'CACHE_STORE' => 'file', 'QUEUE_CONNECTION' => 'sync', 'SESSION_DRIVER' => 'file',   // no Redis needed locally
];

$env = is_file($o['file']) ? (string) file_get_contents($o['file']) : '';
foreach ($vals as $k => $v) {
    $line = $k . '=' . (preg_match('/^[A-Za-z0-9_.\/:@-]*$/', $v) ? $v : '"' . addcslashes($v, "\"\\") . '"');
    $count = 0;
    $env = preg_replace_callback('/^[ \t]*#?[ \t]*' . preg_quote($k, '/') . '=.*$/m', static fn () => $line, $env, 1, $count);
    if ($count === 0) { $env = rtrim($env, "\r\n") . "\n" . $line . "\n"; }
}
file_put_contents($o['file'], $env);
echo "updated {$o['file']}\n";
