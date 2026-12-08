<?php
declare(strict_types=1);
namespace Hf;

/**
 * The routes of docs/API_BUILDER.md, in plain PHP. One request in, one JSON answer out.
 * Order inside every handler: who is calling -> may they -> is the input valid -> do it -> answer.
 * Ownership: a project is found only through find($publicId, $userId), so a guessed id of someone else's project is a plain 404.
 */
final class App
{
    private const JSON = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR;

    private Store $store;
    private Auth $auth;

    /** @param array<string,mixed> $cfg */
    public function __construct(private readonly array $cfg, private readonly Request $req, private readonly Db $db)
    {
        $this->store = new Store($db, (int) $cfg['history']['checkpoint_seconds'], (int) $cfg['history']['keep_auto']);
        $this->auth = new Auth($db, $cfg, $req);
    }

    private function out(int $status, mixed $data, array $headers = []): never { Response::json($status, $data, $headers, $this->req->https); }

    public function run(): never
    {
        $m = $this->req->method;
        $p = $this->req->path;

        // --- no sign-in needed ---
        if ($m === 'GET' && $p === '/capabilities') { $this->capabilities(); }
        if ($m === 'POST' && $p === '/auth/login') { $this->login(); }
        if ($m === 'POST' && $p === '/auth/logout') {
            $u = $this->auth->authenticate(true);
            if ($u !== null) { $this->auth->requireCsrf(); }
            $this->auth->logout();
            $this->out(200, ['ok' => true]);
        }

        // --- everything below needs a signed-in user ---
        $user = $this->auth->requireUser();
        $this->auth->requireCsrf();
        $uid = $user['id'];

        if ($m === 'GET' && $p === '/me') {
            $this->out(200, $this->auth->shape($user) + ($this->auth->csrfToken() !== null ? ['csrf' => $this->auth->csrfToken()] : []));
        }
        if ($m === 'GET' && $p === '/workspaces') {
            // One private workspace per person. (Sharing between people is a later step; the shape is ready for it.)
            $this->out(200, ['data' => [['id' => $this->auth->workspaceId($uid), 'name' => 'My projects', 'slug' => 'me', 'role' => 'owner']]]);
        }
        if ($m === 'POST' && $p === '/convert/dwg') { $this->convertDwg(); }
        if (preg_match('#^/workspaces/([A-Za-z0-9]{1,40})/builder-projects$#', $p, $r)) {
            if (!hash_equals($this->auth->workspaceId($uid), $r[1])) { throw new ApiError('not_found', 404, 'Not found.'); }
            if ($m === 'GET') { $this->out(200, $this->store->list($uid, (int) ($this->req->query['limit'] ?? 24), isset($this->req->query['cursor']) && is_string($this->req->query['cursor']) ? $this->req->query['cursor'] : null)); }
            if ($m === 'POST') { $this->create($uid); }
        }
        if (preg_match('#^/builder-projects/([^/]{1,64})(/.*)?$#', $p, $r)) { $this->project($uid, $r[1], $r[2] ?? ''); }

        throw new ApiError('not_found', 404, 'Not found.');
    }

    /* ---------- open endpoints ---------- */

    private function capabilities(): never
    {
        $this->out(200, [
            'api' => 'holoforge-native-php', 'version' => '1.0.0', 'auth' => ['session', 'token'],
            'features' => ['builderProjects' => true, 'history' => true, 'exports' => false, 'bake' => false, 'dwg' => $this->cadConfigured()],
            'heavyUrl' => is_string($this->cfg['heavy_url'] ?? null) ? $this->cfg['heavy_url'] : null,
        ]);
    }

    /** @return array{url:string,key:string,max:int,timeout:int}|null */
    private function cad(): ?array
    {
        $c = $this->cfg['cad'] ?? null;
        if (!is_array($c) || !is_string($c['url'] ?? null) || !is_string($c['key'] ?? null) || strlen($c['key']) < 16) { return null; }
        $url = rtrim($c['url'], '/');
        if (!preg_match('#^https?://[^\s/]+#i', $url)) { return null; }
        return ['url' => $url, 'key' => $c['key'], 'max' => (int) (max(1, min(100, (float) ($c['max_mb'] ?? 30))) * 1048576), 'timeout' => max(10, min(300, (int) ($c['timeout'] ?? 120)))];
    }

    private function cadConfigured(): bool { return $this->cad() !== null; }

    /** POST /convert/dwg: a signed-in person sends a .dwg, gets the DXF text back. The converter's key stays on this server. */
    private function convertDwg(): never
    {
        $cad = $this->cad();
        if ($cad === null || !function_exists('curl_init')) { throw new ApiError('not_available', 501, 'DWG conversion is not set up on this server. Upload a DXF instead.'); }
        if (stripos((string) ($_SERVER['CONTENT_TYPE'] ?? ''), 'application/octet-stream') !== 0) { throw new ApiError('unsupported_media_type', 415, 'Send the file with Content-Type: application/octet-stream.'); }
        $dwg = $this->req->raw($cad['max']);
        if (strncmp($dwg, 'AC1', 3) !== 0) { throw new ApiError('bad_request', 400, 'This is not a DWG file.'); }
        $ch = curl_init($cad['url'] . '/api/convert/dwg-to-dxf');
        curl_setopt_array($ch, [
            CURLOPT_POST => true, CURLOPT_POSTFIELDS => $dwg, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => $cad['timeout'], CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_FOLLOWLOCATION => false, CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $cad['key'], 'Content-Type: application/octet-stream', 'Accept: text/plain'],
        ]);
        $body = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        if (!is_string($body) || $status === 0) { throw new ApiError('converter_unreachable', 502, 'The DWG converter cannot be reached. Try again, or upload a DXF.'); }
        if ($status !== 200) {
            // The converter's own wording is safe to show for the cases it explains; its auth or setup problems are ours to fix, not the user's.
            $msg = in_array($status, [400, 413, 500, 504], true) ? (json_decode($body, true)['message'] ?? null) : null;
            throw new ApiError('conversion_failed', $status === 413 ? 413 : ($status === 400 ? 422 : 502), is_string($msg) && $msg !== '' ? $msg : 'The DWG could not be converted. Try again, or upload a DXF.');
        }
        Response::send(200, $body, ['Content-Type' => 'text/plain; charset=utf-8'], $this->req->https);
    }

    private function login(): never
    {
        $b = $this->req->body();
        $email = $b->email ?? null; $password = $b->password ?? null;
        if (!is_string($email) || !is_string($password)) { throw new ApiError('bad_credentials', 422, 'These credentials do not match our records.'); }
        $mode = $b->mode ?? 'session';
        if ($mode !== 'session' && $mode !== 'token') { throw new ApiError('bad_request', 400, 'mode must be "session" or "token".'); }
        $device = is_string($b->device ?? null) ? $b->device : '';
        $this->out(200, $this->auth->login($email, $password, $mode === 'token', $device));
    }

    /* ---------- projects ---------- */

    private function create(int $uid): never
    {
        $b = $this->req->body();
        $name = Store::cleanName($b->name ?? null);
        $plan = $b->plan ?? null;
        if ($plan !== null && !is_object($plan)) { throw new ApiError('invalid_plan', 422, 'The plan must be a JSON object.'); }
        $thumb = Store::thumbBytes($b->thumbnail ?? null);
        $made = $this->store->create($uid, $name, $plan, $thumb);
        $this->auth->audit($uid, 'project.create', $made['id'], 'ok');
        $this->out(201, $made);
    }

    private function project(int $uid, string $publicId, string $rest): never
    {
        $m = $this->req->method;
        $row = $this->store->find($publicId, $uid);
        $pid = (int) $row['id'];

        if ($rest === '') {
            if ($m === 'GET') { $this->show($row); }
            if ($m === 'PUT') { $this->save($uid, $pid, $publicId); }
            if ($m === 'PATCH') { $this->store->rename($pid, Store::cleanName($this->req->body()->name ?? null)); $this->out(200, ['ok' => true]); }
            if ($m === 'DELETE') { $this->store->delete($pid); $this->auth->audit($uid, 'project.delete', $publicId, 'ok'); Response::send(204, null, [], $this->req->https); }
        } elseif ($rest === '/duplicate' && $m === 'POST') {
            $b = $this->req->body();
            $name = property_exists($b, 'name') && $b->name !== null ? Store::cleanName($b->name) : null;
            $made = $this->store->duplicate($pid, $uid, $name);
            $this->auth->audit($uid, 'project.duplicate', $publicId, 'ok');
            $this->out(201, $made);
        } elseif ($rest === '/revisions') {
            if ($m === 'GET') { $this->out(200, ['data' => $this->store->revisions($pid)]); }
            if ($m === 'POST') {
                $label = $this->req->body()->label ?? null;
                if ($label !== null && (!is_string($label) || mb_strlen($label) > 190)) { throw new ApiError('invalid_name', 422, 'The label must be at most 190 characters.'); }
                $this->out(201, $this->store->checkpoint($pid, $uid, $label === '' ? null : $label));
            }
        } elseif (preg_match('#^/revisions/(\d{1,9})(/restore)?$#', $rest, $r)) {
            $n = (int) $r[1];
            if (!isset($r[2]) && $m === 'GET') { Response::send(200, '{"number":' . $n . ',"plan":' . $this->store->revision($pid, $n) . '}', [], $this->req->https); }
            if (isset($r[2]) && $m === 'POST') { $res = $this->store->restore($pid, $uid, $n); $this->auth->audit($uid, 'project.restore', $publicId, 'ok'); $this->out(200, $res); }
        }
        throw new ApiError('not_found', 404, 'Not found.');
    }

    /** The whole project. The plan is stored as JSON text and passed through as text: no decode/encode round trip for a 40 KB to 8 MB document. */
    private function show(array $row): never
    {
        $etag = '"b' . (int) $row['revision'] . '"';
        $inm = $this->req->header('If-None-Match');
        if ($inm !== null && trim(preg_replace('#^W/#', '', trim($inm)) ?? '') === $etag) { Response::send(304, null, ['ETag' => $etag], $this->req->https); }
        $d = $this->store->load((int) $row['id']);
        $json = '{"id":' . json_encode($row['public_id'], self::JSON) . ',"name":' . json_encode($d['name'], self::JSON) . ',"revision":' . $d['revision']
            . ',"role":"owner","updated_at":' . json_encode($d['updated_at'], self::JSON) . ',"plan":' . $d['plan'] . '}';
        Response::send(200, $json, ['ETag' => '"b' . $d['revision'] . '"'], $this->req->https);
    }

    private function save(int $uid, int $pid, string $publicId): never
    {
        $b = $this->req->body();
        $base = $b->base ?? null;
        if (!is_int($base) || $base < 1) { throw new ApiError('invalid_base', 422, '`base` (the revision you started from) is required.'); }
        if (!is_object($b->plan ?? null)) { throw new ApiError('invalid_plan', 422, '`plan` is required and must be a JSON object.'); }
        $name = property_exists($b, 'name') && $b->name !== null ? Store::cleanName($b->name) : null;
        $thumb = Store::thumbBytes($b->thumbnail ?? null);
        try { $res = $this->store->save($pid, $uid, $base, $b->plan, $name, $thumb); }
        catch (ApiError $e) { if ($e->errorCode === 'stale') { $this->auth->audit($uid, 'project.save', $publicId, 'stale'); } throw $e; }
        $this->out(200, $res);
    }
}
