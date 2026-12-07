<?php

declare(strict_types=1);

namespace App\Services\Scene;

/** Canonical JSON, content hash, and (de)compression of scene payloads. */
final class SceneCodec
{
    public const INLINE_MIN_COMPRESS = 512; // below this gzip costs more than it saves

    public static function decode(string $json): mixed
    {
        return json_decode($json, false, 512, JSON_THROW_ON_ERROR);
    }

    /** Deterministic encoding: object keys sorted, lists keep order, no insignificant whitespace. */
    public static function canonicalJson(mixed $v): string
    {
        return json_encode(self::canonicalize($v), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
    }

    private static function canonicalize(mixed $v): mixed
    {
        if (is_object($v)) {
            $a = get_object_vars($v);
            ksort($a, SORT_STRING);
            $o = new \stdClass();
            foreach ($a as $k => $x) { $o->{(string) $k} = self::canonicalize($x); }
            return $o;
        }
        if (is_array($v)) { return array_map([self::class, 'canonicalize'], $v); }
        return $v;
    }

    /** Raw 32-byte sha256 of the canonical document (BINARY(32) column). */
    public static function hash(mixed $doc): string
    {
        return hash('sha256', self::canonicalJson($doc), true);
    }

    /** @return array{encoding:string,bytes:string} */
    public static function pack(string $json): array
    {
        if (strlen($json) < self::INLINE_MIN_COMPRESS) { return ['encoding' => 'json', 'bytes' => $json]; }
        return ['encoding' => 'gzip', 'bytes' => gzencode($json, 6)];
    }

    public static function unpack(string $encoding, string $bytes): string
    {
        return match ($encoding) {
            'json' => $bytes,
            'gzip' => gzdecode($bytes) ?: throw new \RuntimeException('corrupt gzip payload'),
            default => throw new \RuntimeException("unsupported encoding $encoding"),
        };
    }

    public static function fixtureCount(mixed $scene): int
    {
        return is_object($scene) && isset($scene->fixtures->rows) && is_array($scene->fixtures->rows) ? count($scene->fixtures->rows) : 0;
    }
}
