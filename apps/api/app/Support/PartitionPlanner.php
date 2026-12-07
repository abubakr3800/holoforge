<?php

declare(strict_types=1);

namespace App\Support;

/** Maintains the monthly RANGE partitions of audit_events: add months ahead, drop old months (O(1) retention). */
final class PartitionPlanner
{
    public function __construct(private readonly DbGateway $db, private readonly string $table = 'audit_events') {}

    /** @return list<string> partition names added */
    public function ensureAhead(int $months, \DateTimeImmutable $now): array
    {
        $existing = $this->months();
        $last = $existing === [] ? $now->modify('first day of this month') : \DateTimeImmutable::createFromFormat('!Y-m-d', end($existing) . '-01');
        $parts = [];
        $names = [];
        $target = $now->modify('first day of this month')->modify("+$months months");
        for ($m = $last->modify('+1 month'); $m <= $target; $m = $m->modify('+1 month')) {
            $name = 'p' . $m->format('Ym');
            $bound = $m->modify('+1 month')->format('Y-m-d');
            $parts[] = "PARTITION $name VALUES LESS THAN (TO_DAYS('$bound'))";
            $names[] = $name;
        }
        if ($parts !== []) {
            $this->db->statement("ALTER TABLE {$this->table} REORGANIZE PARTITION pmax INTO (" . implode(', ', $parts) . ', PARTITION pmax VALUES LESS THAN MAXVALUE)');
        }
        return $names;
    }

    /** @return list<string> partitions dropped (months strictly older than $keepMonths before $now) */
    public function dropOlderThan(int $keepMonths, \DateTimeImmutable $now): array
    {
        $cut = $now->modify('first day of this month')->modify("-$keepMonths months")->format('Ym');
        $drop = array_values(array_filter($this->months(), static fn ($ym) => str_replace('-', '', $ym) < $cut));
        foreach ($drop as $ym) { $this->db->statement("ALTER TABLE {$this->table} DROP PARTITION p" . str_replace('-', '', $ym)); }
        return array_map(static fn ($ym) => 'p' . str_replace('-', '', $ym), $drop);
    }

    /** @return list<string> existing months as Y-m, ascending (excludes pmax) */
    private function months(): array
    {
        $rows = $this->db->select('SELECT PARTITION_NAME AS n FROM information_schema.PARTITIONS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t AND PARTITION_NAME <> \'pmax\' ORDER BY PARTITION_ORDINAL_POSITION', ['t' => $this->table]);
        return array_map(static fn ($r) => substr($r['n'], 1, 4) . '-' . substr($r['n'], 5, 2), $rows);
    }
}
