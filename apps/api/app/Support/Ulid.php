<?php

declare(strict_types=1);

namespace App\Support;

/** Minimal ULID (48-bit ms timestamp + 80 random bits, Crockford base32): time-sortable public ids, safe to expose. */
final class Ulid
{
    private const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

    public static function new(?int $ms = null): string
    {
        $ms ??= (int) floor(microtime(true) * 1000);
        $time = '';
        for ($i = 0; $i < 10; $i++) { $time = self::ALPHABET[$ms % 32] . $time; $ms = intdiv($ms, 32); }
        $rand = random_bytes(10);
        $bits = '';
        foreach (str_split($rand) as $b) { $bits .= str_pad(decbin(ord($b)), 8, '0', STR_PAD_LEFT); }
        $out = '';
        foreach (str_split($bits, 5) as $chunk) { $out .= self::ALPHABET[bindec($chunk)]; }
        return $time . $out;
    }
}
