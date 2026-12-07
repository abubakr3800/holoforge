<?php
declare(strict_types=1);
namespace Hf;

/**
 * Who is calling, and may they.
 *
 * Two ways in, chosen by who is calling:
 *  - the BROWSER gets a server-side session (cookie hf_sid: HttpOnly, SameSite=Lax, Secure on https) and must send the
 *    session's CSRF token in the X-CSRF-Token header on every change (POST/PUT/PATCH/DELETE);
 *  - a PROGRAM (the Railway worker, tests) asks for a bearer token at login (mode "token"). Tokens are stored only as a
 *    sha256 hash, expire, and need no CSRF token because the browser never attaches them by itself.
 * Passwords are checked with password_verify() (bcrypt/argon2 only). Repeated failures trigger a cool-down.
 */
final class Auth
{
    public const COOKIE = 'hf_sid';

    /** @var array{id:int,name:string,email:string,via:string}|null */
    private ?array $user = null;
    private ?string $csrf = null;

    /** @param array<string,mixed> $cfg */
    public function __construct(private readonly Db $db, private readonly array $cfg, private readonly Request $req) {}

    /* ---------- opaque ids: the browser never sees a database number ---------- */

    private function hmac(string $what, int $id): string { return hash_hmac('sha256', "$what:$id", (string) $this->cfg['secret']); }
    public function publicUserId(int $id): string { return strtoupper(substr($this->hmac('user', $id), 0, 26)); }
    public function workspaceId(int $userId): string { return 'w' . substr($this->hmac('ws', $userId), 0, 24); }

    /** The user as the web app sees it. */
    public function shape(array $u): array
    {
        return ['id' => $this->publicUserId($u['id']), 'name' => $u['name'], 'email' => $u['email'], 'locale' => 'en', 'digits' => 'latn'];
    }

    /* ---------- the users table (ours, or yours: config 'users') ---------- */

    private function ident(string $name): string
    {
        if (!preg_match('/^[A-Za-z_][A-Za-z0-9_]{0,63}$/', $name)) { throw new \RuntimeException('config: bad table or column name'); }
        return "`$name`";
    }

    private function userSelect(string $where): string
    {
        $c = $this->cfg['users'];
        $active = !empty($c['active']) ? ', ' . $this->ident($c['active']) . ' AS u_active' : ', 1 AS u_active';
        return 'SELECT ' . $this->ident($c['id']) . ' AS u_id, ' . $this->ident($c['name']) . ' AS u_name, ' . $this->ident($c['email']) . ' AS u_email, '
            . $this->ident($c['password']) . ' AS u_pw' . $active . ' FROM ' . $this->ident($c['table']) . ' WHERE ' . $where . ' LIMIT 1';
    }

    /** @return array{id:int,name:string,email:string,pw:string}|null null when missing or switched off */
    private function userBy(string $column, mixed $value): ?array
    {
        $r = $this->db->selectOne($this->userSelect($this->ident($this->cfg['users'][$column]) . ' = :v'), ['v' => $value]);
        if ($r === null || (int) $r['u_active'] !== 1) { return null; }
        return ['id' => (int) $r['u_id'], 'name' => (string) $r['u_name'], 'email' => (string) $r['u_email'], 'pw' => (string) $r['u_pw']];
    }

    /* ---------- sessions ---------- */

    private function startSession(bool $create): bool
    {
        if (session_status() === PHP_SESSION_ACTIVE) { return true; }
        if (!$create && !isset($_COOKIE[self::COOKIE])) { return false; }
        $s = $this->cfg['session'];
        ini_set('session.use_strict_mode', '1');      // an id the server did not make is not accepted
        ini_set('session.use_only_cookies', '1');
        ini_set('session.use_trans_sid', '0');         // never put the id in a URL
        ini_set('session.gc_maxlifetime', (string) ((int) $s['absolute_minutes'] * 60));
        if (!empty($s['save_path']) && is_string($s['save_path'])) { session_save_path($s['save_path']); }
        session_name(self::COOKIE);
        session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => $this->req->https, 'httponly' => true, 'samesite' => 'Lax']);
        return session_start();
    }

    private function endSession(): void
    {
        if (session_status() !== PHP_SESSION_ACTIVE) { return; }
        $_SESSION = [];
        $p = session_get_cookie_params();
        setcookie(self::COOKIE, '', ['expires' => time() - 3600, 'path' => $p['path'], 'secure' => $p['secure'], 'httponly' => true, 'samesite' => 'Lax']);
        session_destroy();
    }

    /* ---------- who is calling ---------- */

    /** The signed-in user, or null. Sets the CSRF token for session callers. */
    public function authenticate(bool $keepSessionOpen = false): ?array
    {
        if ($this->user !== null) { return $this->user; }
        $token = $this->req->bearer();
        if ($token !== null) { return $this->user = $this->byToken($token); }
        if (!$this->startSession(false)) { return null; }
        $uid = $_SESSION['uid'] ?? null;
        $now = time();
        $s = $this->cfg['session'];
        $ok = is_int($uid) && isset($_SESSION['login_at'], $_SESSION['seen'], $_SESSION['csrf'])
            && $now - (int) $_SESSION['seen'] <= (int) $s['idle_minutes'] * 60 && $now - (int) $_SESSION['login_at'] <= (int) $s['absolute_minutes'] * 60;
        $u = $ok ? $this->userBy('id', $uid) : null;
        if ($u === null) { $this->endSession(); return null; }
        $this->csrf = (string) $_SESSION['csrf'];
        $_SESSION['seen'] = $now;
        if (!$keepSessionOpen) { session_write_close(); } // do not hold the session lock while the request runs (autosave and reads overlap)
        return $this->user = ['id' => $u['id'], 'name' => $u['name'], 'email' => $u['email'], 'via' => 'session'];
    }

    private function byToken(string $token): ?array
    {
        $hash = hash('sha256', $token, true);
        $r = $this->db->selectOne('SELECT user_id FROM hf_tokens WHERE token_sha = :h AND expires_at > UTC_TIMESTAMP(3)', ['h' => $hash]);
        $u = $r === null ? null : $this->userBy('id', (int) $r['user_id']);
        if ($u === null) { return null; }
        $this->db->run('UPDATE hf_tokens SET last_used_at = UTC_TIMESTAMP(3) WHERE token_sha = :h AND (last_used_at IS NULL OR last_used_at < UTC_TIMESTAMP(3) - INTERVAL 1 MINUTE)', ['h' => $hash]);
        return ['id' => $u['id'], 'name' => $u['name'], 'email' => $u['email'], 'via' => 'token'];
    }

    /** @return array{id:int,name:string,email:string,via:string} */
    public function requireUser(): array
    {
        return $this->authenticate() ?? throw new ApiError('unauthenticated', 401, 'Unauthenticated.');
    }

    /** A cookie session must prove the request came from our own page: the CSRF token travels in a header a foreign site cannot set. */
    public function requireCsrf(): void
    {
        if ($this->user === null || $this->user['via'] !== 'session' || !$this->req->isUnsafe()) { return; }
        $sent = $this->req->header('X-CSRF-Token');
        if ($sent === null || $this->csrf === null || !hash_equals($this->csrf, $sent)) { throw new ApiError('csrf', 403, 'The request was refused (missing or wrong CSRF token). Reload the page and sign in again.'); }
    }

    public function csrfToken(): ?string { return $this->csrf; }

    /* ---------- sign in / out ---------- */

    /** @return array<string,mixed> the JSON answer */
    public function login(string $email, string $password, bool $tokenMode, string $device): array
    {
        $email = strtolower(trim($email));
        $l = $this->cfg['login'];
        $eh = hash('sha256', $email, true);
        if ($this->throttled($eh, $l)) {
            $this->audit(null, 'login', null, 'throttled');
            throw new ApiError('too_many_attempts', 429, 'Too many attempts. Wait a few minutes and try again.', ['retry_after' => (int) $l['window_minutes'] * 60]);
        }
        $u = $email === '' || strlen($email) > 190 || $password === '' || strlen($password) > 1024 ? null : $this->userBy('email', $email);
        // Run password_verify even when the user does not exist, so "unknown email" and "wrong password" take about the same time.
        $hash = $u['pw'] ?? self::dummyHash();
        $ok = password_verify($password, $hash) && $u !== null && password_get_info($u['pw'])['algo'] !== null;
        if (!$ok) {
            $this->db->run('INSERT INTO hf_login_attempts (email_hash, ip, at) VALUES (:e, :ip, UTC_TIMESTAMP(3))', ['e' => $eh, 'ip' => $this->req->ip]);
            $this->audit($u['id'] ?? null, 'login', null, 'fail');
            throw new ApiError('bad_credentials', 422, 'These credentials do not match our records.');
        }
        $this->db->run('DELETE FROM hf_login_attempts WHERE email_hash = :e AND ip = :ip', ['e' => $eh, 'ip' => $this->req->ip]);
        if (($this->cfg['users']['table'] ?? '') === 'hf_users') { $this->db->run('UPDATE hf_users SET last_login_at = UTC_TIMESTAMP(3) WHERE id = :id', ['id' => $u['id']]); }
        $this->maintenance();
        $this->audit($u['id'], 'login', null, $tokenMode ? 'ok-token' : 'ok');
        $user = $this->shape($u);
        if ($tokenMode) {
            $token = bin2hex(random_bytes(32));
            $this->db->run('INSERT INTO hf_tokens (user_id, token_sha, device, created_at, expires_at) VALUES (:u, :h, :d, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3) + INTERVAL :days DAY)',
                ['u' => $u['id'], 'h' => hash('sha256', $token, true), 'd' => mb_substr(preg_replace('/[^\w .-]/u', '', $device) ?? '', 0, 64), 'days' => (int) $this->cfg['token_days']]);
            return ['token' => $token, 'user' => $user];
        }
        if (!$this->startSession(true)) { throw new \RuntimeException('session could not start'); }
        session_regenerate_id(true); // a fresh id at sign-in: an id planted before login is useless
        $this->csrf = bin2hex(random_bytes(32));
        $_SESSION = ['uid' => $u['id'], 'csrf' => $this->csrf, 'login_at' => time(), 'seen' => time()];
        session_write_close();
        return ['user' => $user, 'csrf' => $this->csrf];
    }

    public function logout(): void
    {
        $token = $this->req->bearer();
        if ($token !== null) { $this->db->run('DELETE FROM hf_tokens WHERE token_sha = :h', ['h' => hash('sha256', $token, true)]); }
        else { $this->startSession(false); $this->endSession(); }
        if ($this->user !== null) { $this->audit($this->user['id'], 'logout', null, 'ok'); }
    }

    private static function dummyHash(): string
    {
        static $h = null;
        return $h ??= password_hash(bin2hex(random_bytes(8)), PASSWORD_DEFAULT);
    }

    /** @param array<string,mixed> $l */
    private function throttled(string $emailHash, array $l): bool
    {
        $w = (int) $l['window_minutes'];
        $byEmail = $this->db->selectOne('SELECT COUNT(*) AS n FROM hf_login_attempts WHERE email_hash = :e AND ip = :ip AND at > UTC_TIMESTAMP(3) - INTERVAL ' . $w . ' MINUTE', ['e' => $emailHash, 'ip' => $this->req->ip]);
        if ((int) $byEmail['n'] >= (int) $l['max_failures']) { return true; }
        $byIp = $this->db->selectOne('SELECT COUNT(*) AS n FROM hf_login_attempts WHERE ip = :ip AND at > UTC_TIMESTAMP(3) - INTERVAL ' . $w . ' MINUTE', ['ip' => $this->req->ip]);
        return (int) $byIp['n'] >= (int) $l['max_failures_per_ip'];
    }

    /* ---------- audit and housekeeping ---------- */

    /** What happened, never what was said: no passwords, tokens or plans go in here. */
    public function audit(?int $userId, string $action, ?string $target, string $result): void
    {
        try {
            $this->db->run('INSERT INTO hf_audit (user_id, action, target, result, ip, request_id, created_at) VALUES (:u, :a, :t, :r, :ip, :rid, UTC_TIMESTAMP(3))',
                ['u' => $userId, 'a' => $action, 't' => $target, 'r' => $result, 'ip' => $this->req->ip, 'rid' => $this->req->id]);
        } catch (\Throwable $e) { error_log("hf audit failed [{$this->req->id}]: " . get_class($e)); } // never let the log break the request
    }

    /** About once in 100 sign-ins: delete what is no longer needed (a resilient cut-off, not an exact-day match). */
    private function maintenance(): void
    {
        if (random_int(1, 100) !== 1) { return; }
        $this->db->run('DELETE FROM hf_login_attempts WHERE at < UTC_TIMESTAMP(3) - INTERVAL 1 DAY');
        $this->db->run('DELETE FROM hf_tokens WHERE expires_at < UTC_TIMESTAMP(3)');
        $this->db->run('DELETE FROM hf_audit WHERE created_at < UTC_TIMESTAMP(3) - INTERVAL 90 DAY');
    }
}
