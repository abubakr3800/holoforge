<?php

declare(strict_types=1);

namespace App\Support;

/**
 * Splits a .sql file into single statements (quote/comment aware) so every statement is executed
 * and reported individually. PDO::exec() on a multi-statement string only reports the first error.
 * Pure PHP, no framework dependency: also used by tools/db/apply.php.
 */
final class SqlSplitter
{
    /** @return list<string> */
    public static function split(string $sql): array
    {
        $out = [];
        $buf = '';
        $len = strlen($sql);
        $quote = null; // ' " `

        for ($i = 0; $i < $len; $i++) {
            $c = $sql[$i];
            $n = $i + 1 < $len ? $sql[$i + 1] : '';

            if ($quote !== null) {
                $buf .= $c;
                if ($c === '\\' && $quote !== '`' && $n !== '') { $buf .= $n; $i++; continue; }
                if ($c === $quote) {
                    if ($n === $quote) { $buf .= $n; $i++; continue; } // doubled quote
                    $quote = null;
                }
                continue;
            }
            if ($c === '-' && $n === '-' && ($i + 2 >= $len || $sql[$i + 2] === ' ' || $sql[$i + 2] === "\n")) {
                while ($i < $len && $sql[$i] !== "\n") { $i++; }
                $buf .= "\n";
                continue;
            }
            if ($c === '#') {
                while ($i < $len && $sql[$i] !== "\n") { $i++; }
                $buf .= "\n";
                continue;
            }
            if ($c === '/' && $n === '*') {
                $end = strpos($sql, '*/', $i + 2);
                $i = $end === false ? $len : $end + 1;
                continue;
            }
            if ($c === "'" || $c === '"' || $c === '`') { $quote = $c; $buf .= $c; continue; }
            if ($c === ';') {
                $stmt = trim($buf);
                if ($stmt !== '') { $out[] = $stmt; }
                $buf = '';
                continue;
            }
            $buf .= $c;
        }
        $tail = trim($buf);
        if ($tail !== '') { $out[] = $tail; }

        return $out;
    }
}
