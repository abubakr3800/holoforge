<?php

declare(strict_types=1);

namespace App\Services\Scene;

/**
 * Two layers, same rules as packages/schema/src/validate.ts:
 *  1. JSON Schema (opis/json-schema) against packages/schema/schema/project.v2.schema.json  [needs composer deps]
 *  2. Cross-field rules a schema cannot express (row width, type index, material references)  [pure PHP, tested]
 */
final class SceneValidator
{
    /** @return list<string> */
    public static function validate(object $doc, ?string $schemaPath = null): array
    {
        $errors = [];
        if ($schemaPath !== null && class_exists(\Opis\JsonSchema\Validator::class)) {
            $res = (new \Opis\JsonSchema\Validator(null, 25))->validate($doc, json_decode((string) file_get_contents($schemaPath)));
            if (!$res->isValid()) {
                $fmt = new \Opis\JsonSchema\Errors\ErrorFormatter();
                foreach ($fmt->formatFlat($res->error()) as $e) { $errors[] = $e; }
                return $errors;
            }
        }
        return array_merge($errors, self::semantic($doc));
    }

    /** @return list<string> */
    public static function semantic(object $p): array
    {
        $errors = [];
        $cols = $p->fixtures->cols ?? null;
        $rows = $p->fixtures->rows ?? null;
        if (!is_array($cols) || !is_array($rows) || !is_array($p->fixtureTypes ?? null)) { return ['/fixtures: malformed']; }
        $width = count($cols);
        $t = array_search('t', $cols, true);
        $types = count($p->fixtureTypes);
        foreach ($rows as $n => $row) {
            if (!is_array($row) || count($row) !== $width) { $errors[] = "/fixtures/rows/$n has " . (is_array($row) ? count($row) : 0) . " values, expected $width"; }
            elseif ($t !== false && (!is_int($row[$t]) || $row[$t] < 0 || $row[$t] >= $types)) { $errors[] = "/fixtures/rows/$n references unknown fixture type " . json_encode($row[$t]); }
            if (count($errors) >= 50) { $errors[] = '(further errors omitted)'; break; }
        }
        $ids = [];
        foreach ($p->materials ?? [] as $m) {
            if (isset($ids[$m->id])) { $errors[] = "duplicate material id '{$m->id}'"; }
            $ids[$m->id] = true;
        }
        foreach ((array) ($p->assignments ?? []) as $part => $mid) {
            if (!isset($ids[$mid])) { $errors[] = "assignment '$part' references missing material '$mid'"; }
        }
        return $errors;
    }
}
