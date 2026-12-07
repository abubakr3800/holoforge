<?php
declare(strict_types=1);
// Shared start-up for the web entry point and the command-line tools: strict settings, class loading, config.

error_reporting(E_ALL);
ini_set('display_errors', '0');          // errors go to the server log, never into the answer
ini_set('serialize_precision', '-1');    // shortest exact float text (0.2, not 0.20000000000000001) whatever php.ini says
date_default_timezone_set('UTC');
mb_internal_encoding('UTF-8');

spl_autoload_register(static function (string $class): void {
    if (str_starts_with($class, 'Hf\\')) {
        $file = __DIR__ . '/' . substr($class, 3) . '.php';
        if (is_file($file)) { require $file; }
    }
});

/** @return array<string,mixed> */
function hf_config(): array
{
    $path = getenv('HF_CONFIG') ?: dirname(__DIR__) . '/config/config.php';
    if (!is_file($path)) { throw new RuntimeException('config/config.php is missing. Copy config/config.example.php to config/config.php and fill it in.'); }
    $cfg = require $path;
    $defaults = (require dirname(__DIR__) . '/config/config.example.php');
    $cfg = array_replace_recursive($defaults, $cfg);
    if (!is_string($cfg['secret']) || strlen($cfg['secret']) < 32 || str_starts_with($cfg['secret'], 'CHANGE-ME')) { throw new RuntimeException('config: set "secret" to a random string of at least 32 characters.'); }
    return $cfg;
}
