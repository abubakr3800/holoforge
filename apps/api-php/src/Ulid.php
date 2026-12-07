<?php
declare(strict_types=1);
namespace Hf;

/** Minimal ULID (48-bit ms timestamp + 80 random bits, Crockford base32): time-sortable public ids that are safe to show. */
final class Ulid
{
    private const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    public const PATTERN = '/^[0-9A-HJKMNP-TV-Z]{26}$/';

    public static function new(): string
    {
        $ms = (int) floor(microtime(true) * 1000);
        $time = '';
        for ($i = 0; $i < 10; $i++) { $time = self::ALPHABET[$ms % 32] . $time; $ms = intdiv($ms, 32); }
        $bits = '';
        foreach (str_split(random_bytes(10)) as $b) { $bits .= str_pad(decbin(ord($b)), 8, '0', STR_PAD_LEFT); }
        $out = '';
        foreach (str_split($bits, 5) as $chunk) { $out .= self::ALPHABET[bindec($chunk)]; }
        return $time . $out;
    }

    public static function valid(string $s): bool { return preg_match(self::PATTERN, $s) === 1; }
}
