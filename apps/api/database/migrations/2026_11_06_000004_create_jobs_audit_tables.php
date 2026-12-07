<?php

declare(strict_types=1);

use Database\Migrations\SqlFileMigration;

require_once __DIR__ . '/SqlFileMigration.php';

return new class extends SqlFileMigration {
    protected string $file = '004_jobs_audit.sql';
    protected array $tables = ['import_jobs', 'export_jobs', 'audit_events'];
};
