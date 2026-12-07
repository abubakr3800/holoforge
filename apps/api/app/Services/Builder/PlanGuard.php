<?php

declare(strict_types=1);

namespace App\Services\Builder;

/**
 * Defensive check of an environment document before it is stored. The web app checks everything in depth (the TypeScript kernel
 * is the authority on geometry); this only makes sure that what is stored has the right shape, sane sizes and no dangling references,
 * so that a broken client cannot poison a project.
 */
final class PlanGuard
{
    public const SCHEMA = 'holoforge.environment/1';
    public const MAX_ROOMS = 5000;
    public const MAX_VERTICES = 100000;
    public const MAX_LEVELS = 64;

    /** @return array{rooms:int,area:float,levels:int} */
    public static function check(mixed $plan): array
    {
        if (!is_object($plan)) { throw self::bad('The plan must be a JSON object.'); }
        if (($plan->schema ?? null) !== self::SCHEMA) { throw self::bad('Unknown schema; expected ' . self::SCHEMA . '.'); }
        if (($plan->units ?? null) !== 'm') { throw self::bad('Units must be metres.'); }
        $t = $plan->wallThickness ?? null;
        if (!is_numeric($t) || $t < 0.01 || $t > 2) { throw self::bad('wallThickness must be between 0.01 and 2 metres.'); }
        if (!is_object($plan->vertices ?? null)) { throw self::bad('vertices must be an object.'); }
        $vertices = get_object_vars($plan->vertices);
        if (count($vertices) > self::MAX_VERTICES) { throw self::bad('Too many vertices.'); }
        foreach ($vertices as $id => $v) {
            if (!is_array($v) || count($v) !== 2 || !is_numeric($v[0]) || !is_numeric($v[1]) || abs($v[0]) > 1e6 || abs($v[1]) > 1e6) { throw self::bad("Vertex $id must be [x, z] in metres."); }
        }
        $levels = $plan->levels ?? null;
        if (!is_array($levels) || count($levels) < 1 || count($levels) > self::MAX_LEVELS) { throw self::bad('A plan needs between 1 and ' . self::MAX_LEVELS . ' levels.'); }
        $rooms = 0; $area = 0.0; $levelIds = [];
        foreach ($levels as $level) {
            if (!is_object($level) || !is_string($level->id ?? null) || !is_numeric($level->height ?? null) || !is_numeric($level->slab ?? null) || !is_array($level->rooms ?? null)) { throw self::bad('Every level needs id, height, slab and rooms.'); }
            if (isset($levelIds[$level->id])) { throw self::bad("Duplicate level id {$level->id}."); }
            $levelIds[$level->id] = true;
            $roomIds = [];
            foreach ($level->rooms as $room) {
                if (!is_object($room) || !is_string($room->id ?? null) || !is_array($room->ring ?? null) || count($room->ring) < 3 || !is_numeric($room->height ?? null)) { throw self::bad('Every room needs id, height and a ring of at least 3 vertices.'); }
                if (isset($roomIds[$room->id])) { throw self::bad("Duplicate room id {$room->id}."); }
                $roomIds[$room->id] = true;
                $pts = [];
                foreach ($room->ring as $vid) {
                    if (!is_string($vid) || !isset($vertices[$vid])) { throw self::bad("Room {$room->id} refers to a vertex that does not exist."); }
                    $pts[] = $vertices[$vid];
                }
                $area += abs(self::signedArea($pts));
                if (++$rooms > self::MAX_ROOMS) { throw self::bad('Too many rooms.'); }
            }
            foreach (($level->openings ?? []) as $o) {
                if (!is_object($o) || !isset($roomIds[$o->room ?? ''])) { throw self::bad('An opening refers to a room that does not exist.'); }
            }
        }
        return ['rooms' => $rooms, 'area' => round($area, 2), 'levels' => count($levels)];
    }

    /** Shoelace formula on [x, z] points. */
    private static function signedArea(array $p): float
    {
        $n = count($p); $s = 0.0;
        for ($i = 0; $i < $n; $i++) { $a = $p[$i]; $b = $p[($i + 1) % $n]; $s += $a[0] * $b[1] - $b[0] * $a[1]; }
        return $s / 2;
    }

    private static function bad(string $message): BuilderException { return new BuilderException('invalid_plan', 422, $message); }
}
