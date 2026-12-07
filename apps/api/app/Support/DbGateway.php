<?php

declare(strict_types=1);

namespace App\Support;

/**
 * Thin SQL port. Production uses LaravelDb (Illuminate connection); tests and tools use PdoDb.
 * Services depend on this so the exact SQL that ships is also what the tests run against MySQL.
 */
interface DbGateway
{
    /** Runs $fn inside a transaction; commits on return, rolls back and rethrows on exception. */
    public function transaction(callable $fn): mixed;

    /** @return list<array<string,mixed>> */
    public function select(string $sql, array $bindings = []): array;

    /** @return array<string,mixed>|null */
    public function selectOne(string $sql, array $bindings = []): ?array;

    /** Executes INSERT/UPDATE/DELETE, returns affected rows. */
    public function statement(string $sql, array $bindings = []): int;

    /** Executes an INSERT and returns the new auto-increment id. */
    public function insertGetId(string $sql, array $bindings = []): int;
}
