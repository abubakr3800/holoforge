<?php
// Regenerates packages/schema/fixtures/v2_expected.json from the PHP migrator (the TS test then checks parity).
declare(strict_types=1);
require __DIR__ . '/autoload.php';

use App\Services\Scene\SceneCodec;
use App\Services\Scene\SceneMigrator;

$dir = __DIR__ . '/../../../packages/schema/fixtures';
$v2 = SceneMigrator::toLatest(SceneCodec::decode(file_get_contents("$dir/v1_sample.json")));
file_put_contents("$dir/v2_expected.json", json_encode($v2, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION) . "\n");
echo "wrote v2_expected.json\n";
