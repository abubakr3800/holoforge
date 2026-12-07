<?php

declare(strict_types=1);

use Database\Migrations\SqlFileMigration;

require_once __DIR__ . '/SqlFileMigration.php';

return new class extends SqlFileMigration {
    protected string $file = '005_builder.sql';
    protected array $tables = ['builder_projects', 'builder_revisions'];
};
