<?php
// Adds App\Providers\HoloforgeServiceProvider to a Laravel providers list (bootstrap/providers.php). Safe to run twice.
// Usage: php tools/register-provider.php [path/to/bootstrap/providers.php]
declare(strict_types=1);

$file = $argv[1] ?? __DIR__ . '/../apps/api/bootstrap/providers.php';
$src = file_get_contents($file);
if ($src === false) { fwrite(STDERR, "Cannot read $file\n"); exit(1); }
if (str_contains($src, 'HoloforgeServiceProvider')) { echo "provider already registered\n"; exit(0); }
$end = strrpos($src, '];');
if ($end === false) { fwrite(STDERR, "No closing ]; found in $file\n"); exit(1); }
file_put_contents($file, substr($src, 0, $end) . "    App\\Providers\\HoloforgeServiceProvider::class,\n" . substr($src, $end));
echo "provider registered\n";
