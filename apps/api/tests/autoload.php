<?php
declare(strict_types=1);
spl_autoload_register(static function (string $c): void {
    if (str_starts_with($c, 'App\\')) {
        $f = __DIR__ . '/../app/' . str_replace('\\', '/', substr($c, 4)) . '.php';
        if (is_file($f)) { require $f; }
    }
});
