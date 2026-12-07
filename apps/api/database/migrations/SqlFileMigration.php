<?php

declare(strict_types=1);

namespace Database\Migrations;

use App\Support\SqlSplitter;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Runs one of database/sql/*.sql statement by statement. The SQL files are the reviewed, benchmarked source of truth;
 * future changes are normal incremental Laravel migrations (ALTER TABLE ... ALGORITHM=INPLACE/INSTANT where possible).
 */
abstract class SqlFileMigration extends Migration
{
    protected string $file;
    /** @var list<string> tables created by the file, in creation order */
    protected array $tables = [];

    public function up(): void
    {
        // Idempotent: if the schema was already imported (holoforge_schema.sql or tools/db/apply.php), just record the migration.
        $existing = array_values(array_filter($this->tables, static fn (string $t) => Schema::hasTable($t)));
        if (count($existing) === count($this->tables)) { return; }
        if ($existing !== []) {
            throw new \RuntimeException('Partial schema found (' . implode(', ', $existing) . '). Drop the database and run the migration again.');
        }
        foreach (SqlSplitter::split((string) file_get_contents(database_path('sql/' . $this->file))) as $statement) {
            DB::unprepared($statement);
        }
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
        foreach (array_reverse($this->tables) as $t) { Schema::dropIfExists($t); }
        Schema::enableForeignKeyConstraints();
    }
}
