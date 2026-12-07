<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Jobs\RunExportJob;
use App\Services\Scene\SceneCodec;
use App\Support\Access;
use App\Support\DbGateway;
use App\Support\Ulid;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

final class ExportController extends Controller
{
    private const FORMATS = ['json', 'json_v1', 'hfpack', 'glb', 'glb_web', 'fbx', 'unity'];

    public function __construct(private readonly DbGateway $db, private readonly Access $access) {}

    /** POST /projects/{id}/exports {format, revision?, options?}. Identical requests reuse the same job and result. */
    public function store(Request $r, string $project): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id);
        $d = $r->validate(['format' => 'required|in:' . implode(',', self::FORMATS), 'revision' => 'sometimes|integer|min:1', 'options' => 'sometimes|array']);
        $number = (int) ($d['revision'] ?? $p['revision_count']);
        $rev = $this->db->selectOne('SELECT id FROM project_revisions WHERE project_id = :p AND number = :n', ['p' => $p['id'], 'n' => $number]);
        if (!$rev) { return response()->json(['code' => 'revision_not_found', 'message' => 'Revision not found'], 404); }

        $opts = (object) ($d['options'] ?? []);
        $id = $this->db->insertGetId(
            'INSERT INTO export_jobs (public_id, project_id, revision_id, format, options, options_hash, requested_by, expires_at)
             VALUES (:pid, :p, :r, :f, :o, UNHEX(MD5(:oh)), :u, NOW(3) + INTERVAL :ttl DAY)
             ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)',
            ['pid' => Ulid::new(), 'p' => $p['id'], 'r' => $rev['id'], 'f' => $d['format'], 'o' => SceneCodec::canonicalJson($opts), 'oh' => SceneCodec::canonicalJson($opts), 'u' => $r->user()->id, 'ttl' => config('holoforge.export_ttl_days')]
        );
        $job = $this->db->selectOne('SELECT public_id, status FROM export_jobs WHERE id = :id', ['id' => $id]);
        if ($job['status'] === 'queued') { RunExportJob::dispatch($id)->onQueue('exports'); }
        return response()->json(['id' => $job['public_id'], 'status' => $job['status']], 202);
    }

    public function show(Request $r, string $project, string $export): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id);
        $j = $this->db->selectOne(
            'SELECT j.public_id, j.format, j.status, j.error, HEX(a.sha256) AS sha, a.size_bytes FROM export_jobs j LEFT JOIN assets a ON a.id = j.result_asset_id
              WHERE j.public_id = :e AND j.project_id = :p', ['e' => $export, 'p' => $p['id']]);
        if (!$j) { return response()->json(['code' => 'not_found', 'message' => 'Export not found'], 404); }
        return response()->json(['id' => $j['public_id'], 'format' => $j['format'], 'status' => $j['status'], 'error' => $j['error'],
            'download' => $j['sha'] ? '/api/v1/assets/' . strtolower($j['sha']) : null, 'size' => $j['size_bytes'] !== null ? (int) $j['size_bytes'] : null]);
    }
}
