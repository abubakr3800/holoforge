<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Support\DbGateway;
use App\Support\PartitionPlanner;
use Illuminate\Console\Command;

/** Schedule monthly: $schedule->command('hf:db:partitions --ahead=6 --keep=18')->monthlyOn(1, '03:00'); */
final class PartitionsCommand extends Command
{
    protected $signature = 'hf:db:partitions {--ahead=6 : months of partitions to keep ready} {--keep=0 : drop audit partitions older than N months (0 = never)}';
    protected $description = 'Maintain monthly partitions of audit_events';

    public function handle(DbGateway $db): int
    {
        $pp = new PartitionPlanner($db);
        $now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $this->info('added: ' . (implode(', ', $pp->ensureAhead((int) $this->option('ahead'), $now)) ?: 'none'));
        if ((int) $this->option('keep') > 0) { $this->info('dropped: ' . (implode(', ', $pp->dropOlderThan((int) $this->option('keep'), $now)) ?: 'none')); }
        return self::SUCCESS;
    }
}
