<?php

declare(strict_types=1);

namespace App\Services\Install;

use App\Support\DbGateway;
use App\Support\Ulid;

/** First-run setup: one owner user + one workspace + membership, in a single transaction. Hashing is done by the caller. */
final class Installer
{
    public function __construct(private readonly DbGateway $db) {}

    /** @return array{user_public_id:string,workspace_public_id:string,workspace_slug:string} */
    public function createOwner(string $email, string $name, string $passwordHash, string $workspaceName, string $locale = 'en'): array
    {
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) { throw new \InvalidArgumentException('Invalid email'); }
        if (!in_array($locale, ['ar', 'en'], true)) { throw new \InvalidArgumentException('Locale must be ar or en'); }

        return $this->db->transaction(function (DbGateway $tx) use ($email, $name, $passwordHash, $workspaceName, $locale) {
            $uPub = Ulid::new();
            $wPub = Ulid::new();
            $slug = $this->uniqueSlug($tx, $workspaceName);
            $uid = $tx->insertGetId('INSERT INTO users (public_id, email, name, password, locale) VALUES (:p, :e, :n, :h, :l)', ['p' => $uPub, 'e' => strtolower($email), 'n' => $name, 'h' => $passwordHash, 'l' => $locale]);
            $wid = $tx->insertGetId('INSERT INTO workspaces (public_id, slug, name) VALUES (:p, :s, :n)', ['p' => $wPub, 's' => $slug, 'n' => $workspaceName]);
            $tx->statement("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (:w, :u, 'owner')", ['w' => $wid, 'u' => $uid]);
            return ['user_public_id' => $uPub, 'workspace_public_id' => $wPub, 'workspace_slug' => $slug];
        });
    }

    private function uniqueSlug(DbGateway $tx, string $name): string
    {
        $base = trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower($name)), '-') ?: 'workspace';
        $base = substr($base, 0, 50);
        $slug = $base;
        for ($i = 2; $tx->selectOne('SELECT 1 AS x FROM workspaces WHERE slug = :s', ['s' => $slug]) !== null; $i++) { $slug = "$base-$i"; }
        return $slug;
    }
}
