<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Services\Revisions\RevisionService;
use App\Services\Scene\MigrationException;
use App\Services\Scene\SceneCodec;
use App\Services\Scene\SceneMigrator;
use App\Services\Scene\SceneValidator;
use App\Support\Access;
use App\Support\DbGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

/**
 * POST /workspaces/{ws}/projects/import  (multipart `file`, or a raw JSON body). Accepts the legacy Aura v1 JSON and v2.
 * ?dry_run=1 returns the report only. Otherwise creates a NEW project (never overwrites) that shows up in the Projects menu.
 */
final class ProjectImportController extends Controller
{
    public function __construct(private readonly DbGateway $db, private readonly Access $access, private readonly RevisionService $revisions) {}

    public function store(Request $r, string $workspace): JsonResponse
    {
        $ws = $this->access->workspace($workspace, $r->user()->id, 'editor');
        $max = config('holoforge.max_import_bytes');
        $file = $r->file('file');
        $raw = $file ? (string) file_get_contents($file->getRealPath()) : $r->getContent();
        if ($raw === '' || strlen($raw) > $max) { return $this->fail('bad_size', 'Empty or too large (max ' . intdiv($max, 1048576) . ' MB)', 413); }

        try { $doc = SceneCodec::decode($raw); } catch (\JsonException) { return $this->fail('bad_json', 'File is not valid JSON'); }
        if (!is_object($doc)) { return $this->fail('bad_json', 'Top level must be a JSON object'); }

        try {
            $from = SceneMigrator::version($doc);
            $scene = SceneMigrator::toLatest($doc);
        } catch (MigrationException $e) { return $this->fail($e->errorCode, $e->getMessage()); }

        $errors = SceneValidator::validate($scene, config('holoforge.schema_path'));
        if ($errors) { return response()->json(['code' => 'invalid_document', 'message' => 'Document failed validation', 'errors' => array_slice($errors, 0, 50)], 422); }

        $report = [
            'source_version' => $from, 'target_version' => SceneMigrator::LATEST, 'module' => $scene->module,
            'fixtures' => SceneCodec::fixtureCount($scene), 'fixture_types' => count($scene->fixtureTypes), 'materials' => count($scene->materials),
            'warnings' => array_values(array_filter([$from === 1 ? 'legacy_intensity_units' : null])),
        ];
        if ($r->boolean('dry_run')) { return response()->json(['report' => $report]); }

        $module = $this->db->selectOne('SELECT id FROM modules WHERE code = :c AND enabled = 1', ['c' => $scene->module]);
        if (!$module) { return $this->fail('unknown_module', "Module '{$scene->module}' is not enabled"); }
        $name = trim((string) $r->input('name', $file ? pathinfo($file->getClientOriginalName(), PATHINFO_FILENAME) : 'Imported project')) ?: 'Imported project';
        $res = $this->revisions->createProject(['workspace_id' => $ws['id'], 'module_id' => (int) $module['id'], 'name' => mb_substr($name, 0, 190), 'origin' => 'imported', 'created_by' => $r->user()->id], $scene, 'import');
        return response()->json(['project' => ['id' => $res['public_id'], 'name' => $name], 'report' => $report], 201);
    }

    private function fail(string $code, string $message, int $status = 422): JsonResponse
    {
        return response()->json(['code' => $code, 'message' => $message], $status);
    }
}
