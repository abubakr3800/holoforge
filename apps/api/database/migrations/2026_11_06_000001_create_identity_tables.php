<?php

declare(strict_types=1);

use Database\Migrations\SqlFileMigration;

require_once __DIR__ . '/SqlFileMigration.php';

return new class extends SqlFileMigration {
    protected string $file = '001_identity.sql';
    protected array $tables = ['workspaces', 'users', 'workspace_members'];
};
