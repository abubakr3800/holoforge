<?php
declare(strict_types=1);
namespace Hf;

/** What the browser (or program) sent: method, path after /api/v1, headers, JSON body, the visitor's address. */
final class Request
{
    public const MAX_BODY = 9 * 1024 * 1024;

    /** @param array<string,mixed> $query */
    public function __construct(
        public readonly string $method,
        public readonly string $path,      // e.g. "/builder-projects/01H..."  (no trailing slash)
        public readonly string $basePath,  // where the app lives, e.g. "" on localhost or "/holoforge" on the site; used for the cookie path
        public readonly array $query,
        public readonly string $ip,
        public readonly bool $https,
        public readonly string $id,        // a short random id that appears in the audit log and in error answers, to find a request later
    ) {}

    /** @param array<string,mixed> $cfg */
    public static function fromGlobals(array $cfg): self
    {
        $uri = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
        $at = strpos($uri, '/api/v1');
        $path = $at === false ? '' : substr($uri, $at + 7);
        $path = '/' . trim($path, '/');
        $trusted = $cfg['trusted_ip_header'] ?? null;
        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
        if (is_string($trusted) && $trusted !== '' && !empty($_SERVER[$trusted])) {
            $first = trim(explode(',', (string) $_SERVER[$trusted])[0]);
            if (filter_var($first, FILTER_VALIDATE_IP) !== false) { $ip = $first; } // only when the proxy in front is yours
        }
        $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (is_string($trusted) && $trusted !== '' && ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
        return new self(strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET')), $path, $at === false ? '' : rtrim(substr($uri, 0, $at), '/'), $_GET, $ip, $https, bin2hex(random_bytes(8)));
    }

    public function header(string $name): ?string
    {
        $k = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
        $v = $_SERVER[$k] ?? null;
        if ($v === null && strcasecmp($name, 'Authorization') === 0) { $v = $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? null; }
        return is_string($v) && $v !== '' ? $v : null;
    }

    public function bearer(): ?string
    {
        $h = $this->header('Authorization');
        return $h !== null && preg_match('/^Bearer ([A-Za-z0-9]{64})$/', $h, $m) ? $m[1] : null;
    }

    public function isUnsafe(): bool { return !in_array($this->method, ['GET', 'HEAD', 'OPTIONS'], true); }

    /** The body as it came (a file upload). Refused with 413 above `$max` bytes. */
    public function raw(int $max): string
    {
        if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > $max) { throw new ApiError('too_large', 413, 'The file is too large.'); }
        $raw = (string) file_get_contents('php://input', false, null, 0, $max + 1);
        if (strlen($raw) > $max) { throw new ApiError('too_large', 413, 'The file is too large.'); }
        return $raw;
    }

    private ?object $body = null;

    /** The JSON body as an object (an empty one when there is none). Anything else is refused. */
    public function body(): object
    {
        if ($this->body !== null) { return $this->body; }
        $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
        if ($len > self::MAX_BODY) { throw new ApiError('plan_too_large', 413, 'The request is too large.'); }
        $raw = (string) file_get_contents('php://input', false, null, 0, self::MAX_BODY + 1);
        if (strlen($raw) > self::MAX_BODY) { throw new ApiError('plan_too_large', 413, 'The request is too large.'); }
        if (trim($raw) === '') { return $this->body = new \stdClass(); }
        if (stripos((string) ($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== 0) { throw new ApiError('unsupported_media_type', 415, 'Send JSON with Content-Type: application/json.'); }
        $b = Codec::decode($raw);
        if (!is_object($b)) { throw new ApiError('bad_request', 400, 'The request body must be a JSON object.'); }
        return $this->body = $b;
    }
}
