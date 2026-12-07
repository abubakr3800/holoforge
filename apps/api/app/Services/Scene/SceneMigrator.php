<?php

declare(strict_types=1);

namespace App\Services\Scene;

/**
 * Ordered migrator chain (v1 -> v2 -> ...). Mirrors packages/schema/src/migrate.ts; both are tested against the same
 * golden files in packages/schema/fixtures so client preview and server import never disagree.
 *
 * v1 = the original Aura lab export: {sky, ex, led, mat:{key:{c,r,m,e,ei}}, fx:[{k,x,y,z,tx,ty,tz,i,a,p,col,on}]}
 */
final class SceneMigrator
{
    public const LATEST = 2;
    public const SCHEMA_ID = 'holoforge.project/2';
    public const FX_COLS = ['t', 'x', 'y', 'z', 'tx', 'ty', 'tz', 'rgb', 'i', 'a', 'p', 'on', 'g'];
    /** Stable order: a fixture row's type index is its position here. */
    public const V1_TYPES = ['grazer' => 'Grazer', 'washer' => 'Washer', 'uplight' => 'Uplight', 'downlight' => 'Downlight', 'updown' => 'Up/Down', 'flood' => 'Flood'];

    public static function version(object $doc): int
    {
        if (isset($doc->schema) && is_string($doc->schema)) {
            if (!preg_match('~^holoforge\.project/(\d+)$~', $doc->schema, $m)) {
                throw new MigrationException('unknown_schema', "Unknown schema id '{$doc->schema}'");
            }
            return (int) $m[1];
        }
        if (isset($doc->fx) && is_array($doc->fx)) { return 1; }
        throw new MigrationException('unrecognized_document', 'Not a Holoforge/Aura project file');
    }

    public static function toLatest(object $doc): object
    {
        $v = self::version($doc);
        if ($v > self::LATEST) { throw new MigrationException('schema_too_new', "Schema v$v is newer than this server (v" . self::LATEST . ')'); }
        if ($v === 1) { $doc = self::v1ToV2($doc); }
        return $doc;
    }

    private static function v1ToV2(object $d): object
    {
        $typeIndex = array_flip(array_keys(self::V1_TYPES));
        $rows = [];
        foreach ($d->fx as $n => $f) {
            $f = (object) $f;
            $k = $f->k ?? null;
            if (!is_string($k) || !isset($typeIndex[$k])) {
                throw new MigrationException('unknown_fixture_type', "Fixture #$n has unknown type '" . (is_scalar($k) ? $k : gettype($k)) . "'");
            }
            $rows[] = [
                $typeIndex[$k],
                self::num($f, 'x', $n), self::num($f, 'y', $n), self::num($f, 'z', $n),
                self::num($f, 'tx', $n), self::num($f, 'ty', $n), self::num($f, 'tz', $n),
                self::rgb($f->col ?? null, $n),
                self::num($f, 'i', $n), self::num($f, 'a', $n), self::num($f, 'p', $n),
                empty($f->on) ? 0 : 1,
                0,
            ];
        }

        $types = [];
        foreach (self::V1_TYPES as $id => $name) { $types[] = (object) ['id' => $id, 'name' => $name]; }

        $materials = [];
        foreach ((array) ($d->mat ?? new \stdClass()) as $key => $m) {
            $m = (object) $m;
            $materials[] = (object) [
                'id' => 'm_' . $key, 'source' => 'builtin', 'key' => (string) $key,
                'baseColor' => $m->c ?? '#ffffff', 'roughness' => $m->r ?? 0.5, 'metalness' => $m->m ?? 0,
                'emissive' => $m->e ?? '#000000', 'emissiveIntensity' => $m->ei ?? 0,
            ];
        }

        return (object) [
            'schema' => self::SCHEMA_ID,
            'module' => 'lighting',
            'units' => 'm',
            'upAxis' => 'Y',
            'intensityUnit' => 'legacy-r128', // renderer applies the measured calibration to candela
            'environment' => (object) ['id' => 'env_aura_mall', 'sky' => $d->sky ?? 'dusk', 'exposure' => $d->ex ?? 1],
            'fixtureTypes' => $types,
            'fixtures' => (object) ['cols' => self::FX_COLS, 'rows' => $rows],
            'groups' => [],
            'materials' => $materials,
            'assignments' => new \stdClass(),
            'led' => isset($d->led) ? (object) $d->led : new \stdClass(),
        ];
    }


    /**
     * Legacy export: v2 lighting document -> the original Aura v1 shape, so files keep opening in the old lab.
     * Lossy by design (v1 has no groups, assignments, extra material fields or custom fixture types).
     */
    public static function toV1(object $v2): object
    {
        if (($v2->module ?? null) !== 'lighting') { throw new MigrationException('not_exportable', 'Legacy v1 export is only defined for lighting projects'); }
        $keys = array_column(array_map(static fn ($t) => (array) $t, $v2->fixtureTypes), 'id');
        $col = array_flip($v2->fixtures->cols);
        $fx = [];
        foreach ($v2->fixtures->rows as $n => $r) {
            $kind = $keys[(int) $r[$col['t']]] ?? null;
            if (!isset(self::V1_TYPES[$kind])) { throw new MigrationException('not_exportable', "Fixture #$n uses type '$kind' which v1 cannot represent"); }
            $fx[] = (object) [
                'k' => $kind, 'x' => $r[$col['x']], 'y' => $r[$col['y']], 'z' => $r[$col['z']],
                'tx' => $r[$col['tx']], 'ty' => $r[$col['ty']], 'tz' => $r[$col['tz']],
                'i' => $r[$col['i']], 'a' => $r[$col['a']], 'p' => $r[$col['p']],
                'col' => sprintf('#%06x', $r[$col['rgb']]), 'on' => (int) $r[$col['on']],
            ];
        }
        $mat = new \stdClass();
        foreach ($v2->materials as $m) {
            if (($m->source ?? '') === 'builtin' && isset($m->key)) {
                $mat->{$m->key} = (object) ['c' => $m->baseColor ?? '#ffffff', 'r' => $m->roughness ?? 0.5, 'm' => $m->metalness ?? 0, 'e' => $m->emissive ?? '#000000', 'ei' => $m->emissiveIntensity ?? 0];
            }
        }
        return (object) ['sky' => $v2->environment->sky ?? 'dusk', 'ex' => $v2->environment->exposure ?? 1, 'led' => $v2->led ?? new \stdClass(), 'mat' => $mat, 'fx' => $fx];
    }

    private static function num(object $f, string $key, int $n): int|float
    {
        $v = $f->$key ?? null;
        if (!is_int($v) && !is_float($v)) { throw new MigrationException('bad_fixture_field', "Fixture #$n field '$key' must be a number"); }
        return $v;
    }

    private static function rgb(mixed $c, int $n): int
    {
        if (is_int($c) && $c >= 0 && $c <= 0xFFFFFF) { return $c; }
        if (is_string($c) && preg_match('/^#([0-9a-fA-F]{6})$/', $c, $m)) { return hexdec($m[1]); }
        if (is_string($c) && preg_match('/^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/', $c, $m)) { return hexdec($m[1] . $m[1] . $m[2] . $m[2] . $m[3] . $m[3]); }
        throw new MigrationException('bad_fixture_field', "Fixture #$n has an invalid colour");
    }
}
