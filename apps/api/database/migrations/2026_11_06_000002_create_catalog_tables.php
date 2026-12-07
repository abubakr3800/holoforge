<?php

declare(strict_types=1);

use Database\Migrations\SqlFileMigration;

require_once __DIR__ . '/SqlFileMigration.php';

return new class extends SqlFileMigration {
    protected string $file = '002_catalog.sql';
    protected array $tables = ['modules', 'assets', 'workspace_assets', 'asset_derivatives', 'environments', 'environment_versions', 'materials', 'material_maps', 'fixture_types'];
};
