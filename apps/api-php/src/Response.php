<?php
declare(strict_types=1);
namespace Hf;

/** One place that writes answers, so every answer carries the same safety headers. */
final class Response
{
    /** @param array<string,string> $headers */
    public static function send(int $status, ?string $json, array $headers = [], bool $https = false): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: no-referrer');
        header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
        header('Permissions-Policy: interest-cohort=()');
        if ($https) { header('Strict-Transport-Security: max-age=31536000'); }
        foreach ($headers as $k => $v) { header("$k: $v"); }
        if ($json !== null && $status !== 204 && $status !== 304) { echo $json; }
        exit;
    }

    /** @param array<string,string> $headers */
    public static function json(int $status, mixed $data, array $headers = [], bool $https = false): never
    {
        self::send($status, json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR), $headers, $https);
    }
}
