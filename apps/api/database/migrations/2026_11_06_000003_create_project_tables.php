<?php

declare(strict_types=1);

use Database\Migrations\SqlFileMigration;

require_once __DIR__ . '/SqlFileMigration.php';

return new class extends SqlFileMigration {
    protected string $file = '003_projects.sql';
    protected array $tables = ['projects', 'project_revisions', 'revision_payloads', 'project_heads', 'project_drafts', 'project_shares', 'project_templates'];
};
