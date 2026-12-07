<?php
declare(strict_types=1);
namespace Hf;

use PDO;

/** A thin PDO wrapper: prepared statements only (values are never glued into SQL), exceptions on every error. */
final class Db
{
    private PDO $pdo;
    private int $depth = 0;

    /** @param array{host:string,port:int,name:string,user:string,pass:string} $c */
    public function __construct(array $c)
    {
        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $c['host'], $c['port'], $c['name']);
        $this->pdo = new PDO($dsn, $c['user'], $c['pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
        ]);
    }

    /** @param array<string,mixed> $p @return list<array<string,mixed>> */
    public function select(string $sql, array $p = []): array { $s = $this->pdo->prepare($sql); $this->bind($s, $p); $s->execute(); return $s->fetchAll(); }

    /** @param array<string,mixed> $p @return array<string,mixed>|null */
    public function selectOne(string $sql, array $p = []): ?array { $r = $this->select($sql, $p); return $r[0] ?? null; }

    /** @param array<string,mixed> $p */
    public function run(string $sql, array $p = []): int { $s = $this->pdo->prepare($sql); $this->bind($s, $p); $s->execute(); return $s->rowCount(); }

    /** @param array<string,mixed> $p */
    public function insert(string $sql, array $p = []): int { $this->run($sql, $p); return (int) $this->pdo->lastInsertId(); }

    /** Runs $fn inside one transaction: everything is stored or nothing is. */
    public function transaction(callable $fn): mixed
    {
        if ($this->depth > 0) { return $fn($this); }
        $this->pdo->beginTransaction(); $this->depth++;
        try { $r = $fn($this); $this->pdo->commit(); return $r; }
        catch (\Throwable $e) { if ($this->pdo->inTransaction()) { $this->pdo->rollBack(); } throw $e; }
        finally { $this->depth--; }
    }

    private function bind(\PDOStatement $s, array $p): void
    {
        foreach ($p as $k => $v) {
            $type = is_int($v) ? PDO::PARAM_INT : ($v === null ? PDO::PARAM_NULL : (is_bool($v) ? PDO::PARAM_BOOL : PDO::PARAM_STR));
            $s->bindValue(is_int($k) ? $k + 1 : ':' . ltrim((string) $k, ':'), $v, $type);
        }
    }
}
