<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;

/**
 * php artisan hf:password you@example.com     (prompts twice, nothing is echoed or stored in shell history)
 * Sets a new password for an existing user and revokes every API token, so all sessions must log in again.
 */
final class PasswordCommand extends Command
{
    protected $signature = 'hf:password {email} {--password= : omit to be prompted (a value here lands in your shell history)}';
    protected $description = 'Set a new password for an existing user and revoke their API tokens';

    public function handle(): int
    {
        $user = User::where('email', strtolower((string) $this->argument('email')))->first();
        if ($user === null) { $this->error('No user with that email.'); return self::FAILURE; }

        $password = (string) ($this->option('password') ?: $this->secret('New password (min 12 characters)'));
        if (strlen($password) < 12) { $this->error('Password must be at least 12 characters.'); return self::FAILURE; }
        if (!$this->option('password') && $password !== (string) $this->secret('Repeat the new password')) {
            $this->error('Passwords do not match.'); return self::FAILURE;
        }

        $user->forceFill(['password' => $password])->save();   // the model's 'hashed' cast hashes it exactly once
        $user->tokens()->delete();
        $this->info('Password updated; all API tokens revoked.');
        return self::SUCCESS;
    }
}
