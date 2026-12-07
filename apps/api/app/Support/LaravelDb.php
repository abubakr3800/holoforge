<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Database\ConnectionInterface;

final class LaravelDb implements DbGateway
{
    public function __construct(private readonly ConnectionInterface $db) {}

    public function transaction(callable $fn): mixed
    {
        // 3 attempts: retries deadlocks/lock-wait timeouts transparently.
        // Hand the services this gateway (not the raw Illuminate connection): their closures are typed DbGateway.
        return $this->db->transaction(fn () => $fn($this), 3);
    }

    public function select(string $sql, array $bindings = []): array
    {
        return array_map(static fn ($r) => (array) $r, $this->db->select($sql, $bindings));
    }

    public function selectOne(string $sql, array $bindings = []): ?array
    {
        $r = $this->db->selectOne($sql, $bindings);
        return $r === null ? null : (array) $r;
    }

    public function statement(string $sql, array $bindings = []): int
    {
        return $this->db->affectingStatement($sql, $bindings);
    }

    public function insertGetId(string $sql, array $bindings = []): int
    {
        $this->db->insert($sql, $bindings);
        return (int) $this->db->getPdo()->lastInsertId();
    }
}
