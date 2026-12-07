<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Support\Access;
use App\Support\DbGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Content-addressed store: identical bytes are stored once; URLs contain the sha256 so they can be cached forever. */
final class AssetController extends Controller
{
    public function __construct(private readonly DbGateway $db, private readonly Access $access) {}

    public function store(Request $r, string $workspace): JsonResponse
    {
        $ws = $this->access->workspace($workspace, $r->user()->id, 'editor');
        $r->validate(['file' => 'required|file', 'kind' => 'required|in:texture,hdri,model,ies,lightmap,thumbnail,font,other', 'name' => 'sometimes|string|max:190']);
        $f = $r->file('file');
        if ($f->getSize() > config('holoforge.max_asset_bytes')) { return response()->json(['code' => 'too_large', 'message' => 'File too large'], 413); }

        $mime = (new \finfo(FILEINFO_MIME_TYPE))->file($f->getRealPath());           // sniff content, never trust the client header
        $ext = config('holoforge.asset_mimes')[$mime] ?? null;
        if ($ext === null) { return response()->json(['code' => 'unsupported_type', 'message' => "Unsupported file type $mime"], 415); }

        $sha = hash_file('sha256', $f->getRealPath());
        $key = sprintf('cas/%s/%s/%s.%s', substr($sha, 0, 2), substr($sha, 2, 2), $sha, $ext);
        $disk = Storage::disk(config('holoforge.asset_disk'));
        if (!$disk->exists($key)) { $disk->putFileAs(dirname($key), $f, basename($key)); }

        $assetId = $this->db->insertGetId(
            'INSERT INTO assets (sha256, mime, size_bytes, disk, storage_key) VALUES (UNHEX(:h), :m, :s, :d, :k) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)',
            ['h' => $sha, 'm' => $mime, 's' => $f->getSize(), 'd' => config('holoforge.asset_disk'), 'k' => $key]
        );
        $this->db->statement(
            'INSERT IGNORE INTO workspace_assets (workspace_id, asset_id, kind, name, created_by) VALUES (:w, :a, :k, :n, :u)',
            ['w' => $ws['id'], 'a' => $assetId, 'k' => $r->input('kind'), 'n' => $r->input('name', $f->getClientOriginalName()), 'u' => $r->user()->id]
        );
        return response()->json(['sha256' => $sha, 'mime' => $mime, 'size' => $f->getSize(), 'url' => "/api/v1/assets/$sha"], 201);
    }

    public function show(Request $r, string $sha): StreamedResponse
    {
        abort_unless(preg_match('/^[0-9a-f]{64}$/', $sha) === 1, 404);
        $a = $this->db->selectOne(
            'SELECT a.mime, a.disk, a.storage_key, a.size_bytes FROM assets a
              WHERE a.sha256 = UNHEX(:h) AND EXISTS (SELECT 1 FROM workspace_assets wa JOIN workspace_members m ON m.workspace_id = wa.workspace_id AND m.user_id = :u WHERE wa.asset_id = a.id)',
            ['h' => $sha, 'u' => $r->user()->id]
        );
        abort_if($a === null, 404);
        return Storage::disk($a['disk'])->response($a['storage_key'], null, [
            'Content-Type' => $a['mime'], 'Cache-Control' => 'private, max-age=31536000, immutable', 'ETag' => "\"$sha\"", 'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
