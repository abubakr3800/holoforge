<?php

declare(strict_types=1);

namespace App\Support;

use PDO;

/** PDO implementation of DbGateway (tests, tools, CLI). Native prepares so binary parameters are sent as bytes. */
final class PdoDb implements DbGateway
{
    private int $depth = 0;

    public function __construct(private readonly PDO $pdo)
    {
        $this->pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $this->pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, false);
        $this->pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    }

    public static function connect(string $host, string $db, string $user, string $pass, int $port = 3306): self
    {
        return new self(new PDO("mysql:host=$host;port=$port;dbname=$db;charset=utf8mb4", $user, $pass));
    }

    public function transaction(callable $fn): mixed
    {
        for ($attempt = 1;; $attempt++) {
            $this->pdo->beginTransaction();
            try {
                $r = $fn($this);
                $this->pdo->commit();
                return $r;
            } catch (\PDOException $e) {
                $this->pdo->rollBack();
                $code = (int) ($e->errorInfo[1] ?? 0);
                if (($code === 1213 || $code === 1205) && $attempt < 3) { usleep(20000 * $attempt); continue; } // deadlock / lock wait
                throw $e;
            } catch (\Throwable $e) {
                $this->pdo->rollBack();
                throw $e;
            }
        }
    }

    public function select(string $sql, array $bindings = []): array
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($bindings);
        return $st->fetchAll();
    }

    public function selectOne(string $sql, array $bindings = []): ?array
    {
        return $this->select($sql, $bindings)[0] ?? null;
    }

    public function statement(string $sql, array $bindings = []): int
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($bindings);
        return $st->rowCount();
    }

    public function insertGetId(string $sql, array $bindings = []): int
    {
        $this->statement($sql, $bindings);
        return (int) $this->pdo->lastInsertId();
    }
}
