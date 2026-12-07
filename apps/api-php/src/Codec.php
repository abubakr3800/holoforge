<?php
declare(strict_types=1);
namespace Hf;

/** Canonical JSON (same plan = same bytes = same hash) and gzip packing of plans. */
final class Codec
{
    public const MIN_COMPRESS = 512; // below this gzip costs more than it saves

    public static function decode(string $json): mixed
    {
        try { return json_decode($json, false, 64, JSON_THROW_ON_ERROR); }
        catch (\JsonException) { throw new ApiError('bad_request', 400, 'The request body is not valid JSON.'); }
    }

    /** Object keys sorted, lists keep their order, no insignificant whitespace. */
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

    /** @return array{encoding:string,bytes:string} */
    public static function pack(string $json): array
    {
        if (strlen($json) < self::MIN_COMPRESS) { return ['encoding' => 'json', 'bytes' => $json]; }
        return ['encoding' => 'gzip', 'bytes' => gzencode($json, 6)];
    }

    public static function unpack(string $encoding, string $bytes): string
    {
        return match ($encoding) {
            'json' => $bytes,
            'gzip' => self::gunzip($bytes),
            default => throw new \RuntimeException("unsupported encoding $encoding"),
        };
    }

    private static function gunzip(string $bytes): string
    {
        $out = gzdecode($bytes);
        if ($out === false) { throw new \RuntimeException('corrupt gzip payload'); }
        return $out;
    }
}
