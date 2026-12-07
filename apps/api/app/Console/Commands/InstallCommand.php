<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\Install\Installer;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Hash;

/** php artisan hf:install admin@example.com --name="Abubakr" --workspace="SC R&D" --locale=ar   (prompts for the password) */
final class InstallCommand extends Command
{
    protected $signature = 'hf:install {email} {--name=Admin} {--workspace=My workspace} {--locale=en} {--password= : omit to be prompted}';
    protected $description = 'Create the first owner user and workspace';

    public function handle(Installer $installer): int
    {
        $password = $this->option('password') ?: $this->secret('Password (min 12 characters)');
        if (strlen((string) $password) < 12) { $this->error('Password must be at least 12 characters.'); return self::FAILURE; }
        $r = $installer->createOwner((string) $this->argument('email'), (string) $this->option('name'), Hash::make($password), (string) $this->option('workspace'), (string) $this->option('locale'));
        $this->info("Created user {$r['user_public_id']} and workspace {$r['workspace_public_id']} (slug {$r['workspace_slug']}).");
        $this->line('Use the workspace id above in /api/v1/workspaces/{id}/projects.');
        return self::SUCCESS;
    }
}
