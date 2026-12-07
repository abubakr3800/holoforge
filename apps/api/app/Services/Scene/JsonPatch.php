<?php

declare(strict_types=1);

namespace App\Services\Scene;

/**
 * RFC 6902 JSON Patch (add, remove, replace, move, copy, test) over documents decoded with json_decode($j, false):
 * JSON objects are stdClass, JSON arrays are PHP lists. That keeps {} and [] distinct on re-encode.
 * Fixture edits are patches such as {"op":"replace","path":"/fixtures/rows/12/8","value":4.5}.
 */
final class JsonPatch
{
    /** @param list<object|array> $ops */
    public static function apply(mixed $doc, array $ops): mixed
    {
        foreach ($ops as $i => $raw) {
            $op = (object) $raw;
            try {
                $doc = self::applyOne($doc, $op);
            } catch (PatchException $e) {
                throw new PatchException("op #$i ({$op->op} {$op->path}): " . $e->getMessage(), 0, $e);
            }
        }
        return $doc;
    }

    private static function applyOne(mixed $doc, object $op): mixed
    {
        $kind = $op->op ?? null;
        $path = $op->path ?? null;
        if (!is_string($path) || !is_string($kind)) { throw new PatchException('missing op/path'); }
        $tokens = self::tokens($path);

        switch ($kind) {
            case 'add':     return self::add($doc, $tokens, self::val($op));
            case 'remove':  self::get($doc, $tokens); return self::remove($doc, $tokens);
            case 'replace': self::get($doc, $tokens); return self::replace($doc, $tokens, self::val($op));
            case 'test':
                if (SceneCodec::canonicalJson(self::get($doc, $tokens)) !== SceneCodec::canonicalJson(self::val($op))) {
                    throw new PatchException('test failed');
                }
                return $doc;
            case 'copy':
            case 'move':
                $from = self::tokens((string) ($op->from ?? throw new PatchException('missing from')));
                $v = self::clone(self::get($doc, $from));
                if ($kind === 'move') { $doc = self::remove($doc, $from); }
                return self::add($doc, $tokens, $v);
            default: throw new PatchException("unknown op '$kind'");
        }
    }

    private static function val(object $op): mixed
    {
        if (!property_exists($op, 'value')) { throw new PatchException('missing value'); }
        return $op->value;
    }

    /** @return list<string> */
    private static function tokens(string $ptr): array
    {
        if ($ptr === '') { return []; }
        if ($ptr[0] !== '/') { throw new PatchException('bad pointer'); }
        return array_map(static fn ($t) => str_replace(['~1', '~0'], ['/', '~'], $t), explode('/', substr($ptr, 1)));
    }

    private static function index(string $t, int $count, bool $allowEnd): int
    {
        if ($t === '-' && $allowEnd) { return $count; }
        if (!preg_match('/^(0|[1-9][0-9]*)$/', $t)) { throw new PatchException("bad array index '$t'"); }
        $i = (int) $t;
        if ($i > $count || ($i === $count && !$allowEnd)) { throw new PatchException("index $i out of range"); }
        return $i;
    }

    private static function get(mixed $node, array $tokens): mixed
    {
        foreach ($tokens as $t) {
            if (is_array($node)) { $node = $node[self::index($t, count($node), false)]; }
            elseif (is_object($node) && property_exists($node, $t)) { $node = $node->$t; }
            else { throw new PatchException("path not found at '$t'"); }
        }
        return $node;
    }

    private static function add(mixed $doc, array $tokens, mixed $value): mixed
    {
        if ($tokens === []) { return $value; }
        $last = array_pop($tokens);
        $parent = &self::ref($doc, $tokens);
        if (is_array($parent)) { array_splice($parent, self::index($last, count($parent), true), 0, [$value]); }
        elseif (is_object($parent)) { $parent->$last = $value; }
        else { throw new PatchException('parent is not a container'); }
        return $doc;
    }

    private static function remove(mixed $doc, array $tokens): mixed
    {
        if ($tokens === []) { throw new PatchException('cannot remove root'); }
        $last = array_pop($tokens);
        $parent = &self::ref($doc, $tokens);
        if (is_array($parent)) { array_splice($parent, self::index($last, count($parent), false), 1); }
        elseif (is_object($parent)) { unset($parent->$last); }
        return $doc;
    }

    private static function replace(mixed $doc, array $tokens, mixed $value): mixed
    {
        if ($tokens === []) { return $value; }
        $last = array_pop($tokens);
        $parent = &self::ref($doc, $tokens);
        if (is_array($parent)) { $parent[self::index($last, count($parent), false)] = $value; }
        else { $parent->$last = $value; }
        return $doc;
    }

    private static function &ref(mixed &$node, array $tokens): mixed
    {
        $cur = &$node;
        foreach ($tokens as $t) {
            if (is_array($cur)) { $cur = &$cur[self::index($t, count($cur), false)]; }
            elseif (is_object($cur) && property_exists($cur, $t)) { $cur = &$cur->$t; }
            else { throw new PatchException("path not found at '$t'"); }
        }
        return $cur;
    }

    private static function clone(mixed $v): mixed
    {
        return unserialize(serialize($v));
    }
}
