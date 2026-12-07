<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Services\Revisions\RevisionException;
use App\Services\Revisions\RevisionService;
use App\Services\Scene\SceneCodec;
use App\Support\Access;
use App\Support\DbGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

final class ProjectController extends Controller
{
    public function __construct(private readonly DbGateway $db, private readonly Access $access, private readonly RevisionService $revisions) {}

    /** Projects menu. Keyset pagination on (updated_at, id): constant cost however deep the list or large the table. */
    public function index(Request $r, string $workspace): JsonResponse
    {
        $ws = $this->access->workspace($workspace, $r->user()->id);
        $limit = min(max((int) $r->query('limit', 24), 1), 100);
        $cursor = $r->query('cursor') ? explode('|', (string) base64_decode((string) $r->query('cursor'), true), 2) : null;
        $sql = 'SELECT p.id, p.public_id, p.name, p.fixture_count, p.revision_count, p.origin, p.updated_at, HEX(a.sha256) AS thumb
                  FROM projects p LEFT JOIN assets a ON a.id = p.thumbnail_asset_id
                 WHERE p.workspace_id = :w AND p.deleted_at IS NULL' . ($cursor && count($cursor) === 2 ? ' AND (p.updated_at < :cu OR (p.updated_at = :cu2 AND p.id < :ci))' : '') . '
                 ORDER BY p.updated_at DESC, p.id DESC LIMIT :lim';
        $b = ['w' => $ws['id'], 'lim' => $limit + 1] + ($cursor && count($cursor) === 2 ? ['cu' => $cursor[0], 'cu2' => $cursor[0], 'ci' => (int) $cursor[1]] : []);
        $rows = $this->db->select($sql, $b);
        $more = count($rows) > $limit;
        $rows = array_slice($rows, 0, $limit);
        $next = $more ? base64_encode($rows[$limit - 1]['updated_at'] . '|' . $rows[$limit - 1]['id']) : null;
        return response()->json([
            'data' => array_map(fn ($p) => ['id' => $p['public_id'], 'name' => $p['name'], 'fixtures' => (int) $p['fixture_count'], 'revisions' => (int) $p['revision_count'], 'origin' => $p['origin'], 'updated_at' => $p['updated_at'], 'thumbnail' => $p['thumb'] ? "/api/v1/assets/{$p['thumb']}" : null], $rows),
            'next_cursor' => $next,
        ]);
    }

    public function store(Request $r, string $workspace): JsonResponse
    {
        $ws = $this->access->workspace($workspace, $r->user()->id, 'editor');
        $d = $r->validate(['name' => 'required|string|max:190', 'module' => 'sometimes|string|max:32', 'template' => 'sometimes|string|size:26']);
        $module = $this->db->selectOne('SELECT id, code FROM modules WHERE code = :c AND enabled = 1', ['c' => $d['module'] ?? 'lighting']);
        if (!$module) { return response()->json(['code' => 'unknown_module', 'message' => 'Unknown module'], 422); }
        $scene = $this->blankScene($module['code']);
        $origin = 'created';
        if (!empty($d['template'])) {
            $t = $this->db->selectOne('SELECT t.source_revision_id, r.project_id, r.number FROM project_templates t JOIN project_revisions r ON r.id = t.source_revision_id
                                        WHERE t.public_id = :t AND t.published = 1 AND (t.workspace_id IS NULL OR t.workspace_id = :w)', ['t' => $d['template'], 'w' => $ws['id']]);
            if (!$t) { return response()->json(['code' => 'template_not_found', 'message' => 'Template not found'], 404); }
            $scene = $this->revisions->loadRevision((int) $t['project_id'], (int) $t['number']);
            $origin = 'template';
        }
        $res = $this->revisions->createProject(['workspace_id' => $ws['id'], 'module_id' => (int) $module['id'], 'name' => $d['name'], 'origin' => $origin, 'created_by' => $r->user()->id], $scene, 'system');
        return response()->json(['id' => $res['public_id'], 'revision' => $res['number']], 201);
    }

    /** Open a project: metadata + full head document in ONE query path (project_heads). ETag = revision number. */
    public function show(Request $r, string $project): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id);
        $etag = '"r' . $p['revision_count'] . '"';
        if ($r->header('If-None-Match') === $etag) { return response()->json(null, 304)->header('ETag', $etag); }
        $head = $this->revisions->loadHead((int) $p['id']);
        $draft = $this->db->selectOne('SELECT base_number, op_count, encoding, ops FROM project_drafts WHERE project_id = :p', ['p' => $p['id']]);
        $this->db->statement('UPDATE projects SET last_opened_at = NOW(3) WHERE id = :id', ['id' => $p['id']]);
        return response()->json([
            'id' => $p['public_id'], 'name' => $p['name'], 'revision' => $head['number'], 'role' => $p['role'],
            'scene' => json_decode($head['scene']),
            'draft' => $draft && (int) $draft['base_number'] === $head['number'] ? ['ops' => json_decode(SceneCodec::unpack($draft['encoding'], $draft['ops'])), 'count' => (int) $draft['op_count']] : null,
        ])->header('ETag', $etag)->header('Cache-Control', 'private, no-cache');
    }

    public function update(Request $r, string $project): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id, 'editor');
        $d = $r->validate(['name' => 'sometimes|string|max:190', 'description' => 'sometimes|nullable|string|max:1000']);
        foreach (['name', 'description'] as $f) { if (array_key_exists($f, $d)) { $this->db->statement("UPDATE projects SET $f = :v WHERE id = :id", ['v' => $d[$f], 'id' => $p['id']]); } }
        return response()->json(['ok' => true]);
    }

    public function destroy(Request $r, string $project): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id, 'admin');
        $this->db->statement('UPDATE projects SET deleted_at = NOW(3) WHERE id = :id', ['id' => $p['id']]);   // purged later by a chunked job
        return response()->json(null, 204);
    }

    /** Duplicate = new project whose first revision is the source head. Assets are shared by hash, nothing is copied. */
    public function duplicate(Request $r, string $project): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id, 'editor');
        $head = $this->revisions->loadHead((int) $p['id']);
        $src = $this->db->selectOne('SELECT workspace_id, module_id, environment_version_id FROM projects WHERE id = :id', ['id' => $p['id']]);
        $res = $this->revisions->createProject([
            'workspace_id' => (int) $src['workspace_id'], 'module_id' => (int) $src['module_id'], 'environment_version_id' => $src['environment_version_id'],
            'name' => $r->input('name', $p['name'] . ' (copy)'), 'origin' => 'duplicated', 'source_project_id' => (int) $p['id'], 'created_by' => $r->user()->id,
        ], json_decode($head['scene']), 'system');
        return response()->json(['id' => $res['public_id']], 201);
    }

    private function blankScene(string $module): object
    {
        return (object) [
            'schema' => 'holoforge.project/2', 'module' => $module, 'units' => 'm', 'upAxis' => 'Y',
            'environment' => (object) ['id' => 'blank'], 'fixtureTypes' => [],
            'fixtures' => (object) ['cols' => ['t', 'x', 'y', 'z', 'tx', 'ty', 'tz', 'rgb', 'i', 'a', 'p', 'on', 'g'], 'rows' => []],
            'groups' => [], 'materials' => [], 'assignments' => new \stdClass(),
        ];
    }
}
