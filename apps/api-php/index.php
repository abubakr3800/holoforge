<?php
declare(strict_types=1);
// The only public entry point: .htaccess sends every /api/v1/... request here.
require __DIR__ . '/src/bootstrap.php';

use Hf\ApiError;
use Hf\App;
use Hf\Db;
use Hf\Request;
use Hf\Response;

$debug = false; $rid = bin2hex(random_bytes(8)); $https = false;
try {
    $cfg = hf_config();
    $debug = (bool) $cfg['debug'];
    $req = Request::fromGlobals($cfg);
    $rid = $req->id; $https = $req->https;
    (new App($cfg, $req, new Db($cfg['db'])))->run();
} catch (ApiError $e) {
    Response::json($e->status, ['code' => $e->errorCode, 'message' => $e->getMessage()] + $e->extra, $e->status === 429 ? ['Retry-After' => (string) ($e->extra['retry_after'] ?? 60)] : [], $https);
} catch (Throwable $e) {
    // The visitor gets a generic answer and an id; the details go to the server log under that id.
    error_log("holoforge api error [$rid]: " . get_class($e) . ': ' . $e->getMessage() . ' at ' . basename($e->getFile()) . ':' . $e->getLine());
    Response::json(500, ['code' => 'server_error', 'message' => $debug ? $e->getMessage() : 'Something went wrong on the server.', 'request_id' => $rid], [], $https);
}
