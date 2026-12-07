<?php
declare(strict_types=1);
// Creates (or resets the password of) a person who can sign in. Command line only.
//   php bin/create-user.php you@example.com "Your Name"          -> asks for the password (typing is hidden on Linux/macOS)
//   php bin/create-user.php you@example.com "Your Name" --reset   -> new password for an existing person
// Passwords are stored with password_hash() (bcrypt). They are never printed or logged.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/src/bootstrap.php';

$args = array_values(array_filter(array_slice($argv, 1), static fn ($a) => !str_starts_with($a, '--')));
$reset = in_array('--reset', $argv, true);
[$email, $name] = [strtolower(trim($args[0] ?? '')), trim($args[1] ?? '')];
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $name === '') { fwrite(STDERR, "Usage: php bin/create-user.php email \"Name\" [--reset]\n"); exit(1); }

$cfg = hf_config();
if (($cfg['users']['table'] ?? '') !== 'hf_users') { fwrite(STDERR, "config 'users' points at your own table; create people there, not here.\n"); exit(1); }
$db = new Hf\Db($cfg['db']);

fwrite(STDOUT, 'Password (at least 10 characters): ');
$hide = stripos(PHP_OS, 'WIN') !== 0 && function_exists('shell_exec');
if ($hide) { shell_exec('stty -echo 2>/dev/null'); }
$pw = rtrim((string) fgets(STDIN), "\r\n");
if ($hide) { shell_exec('stty echo 2>/dev/null'); }
fwrite(STDOUT, "\n");
if (strlen($pw) < 10) { fwrite(STDERR, "Too short.\n"); exit(1); }
$hash = password_hash($pw, PASSWORD_DEFAULT);

$exists = $db->selectOne('SELECT id FROM hf_users WHERE email = :e', ['e' => $email]);
if ($exists && !$reset) { fwrite(STDERR, "That email already exists. Add --reset to change the password.\n"); exit(1); }
if ($exists) { $db->run('UPDATE hf_users SET password_hash = :h, name = :n, active = 1 WHERE id = :id', ['h' => $hash, 'n' => $name, 'id' => $exists['id']]); fwrite(STDOUT, "Password updated for $email\n"); }
else { $db->run('INSERT INTO hf_users (email, name, password_hash, active, created_at) VALUES (:e, :n, :h, 1, UTC_TIMESTAMP(3))', ['e' => $email, 'n' => $name, 'h' => $hash]); fwrite(STDOUT, "Created $email\n"); }
