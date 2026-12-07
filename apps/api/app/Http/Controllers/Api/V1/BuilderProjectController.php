<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Services\Builder\BuilderException;
use App\Services\Builder\BuilderService;
use App\Support\Access;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

/** Environment Builder projects: list, open, save (revision-checked), rename, duplicate, delete, history. Contract: docs/API_BUILDER.md. */
final class BuilderProjectController extends Controller
{
    public function __construct(private readonly BuilderService $svc, private readonly Access $access) {}

    /** The JSON body as objects (not arrays), so an empty `vertices: {}` stays an object. */
    private function body(Request $r): object
    {
        $raw = $r->getContent();
        $d = $raw === '' ? null : json_decode($raw, false);
        if (!is_object($d)) { throw new BuilderException('bad_request', 400, 'The body must be a JSON object.'); }
        return $d;
    }

    private function name(object $d, bool $required): ?string
    {
        if (!property_exists($d, 'name')) { if ($required) { throw new BuilderException('invalid_name', 422, 'A name is required.'); } return null; }
        $n = is_string($d->name) ? trim($d->name) : '';
        if ($n === '' || mb_strlen($n) > 190) { throw new BuilderException('invalid_name', 422, 'The name must be 1 to 190 characters.'); }
        return $n;
    }

    private function fail(BuilderException $e): JsonResponse
    {
        return response()->json(['code' => $e->errorCode, 'message' => $e->getMessage()] + $e->extra, $e->status);
    }

    public function index(Request $r, string $workspace): JsonResponse
    {
        $ws = $this->access->workspace($workspace, $r->user()->id);
        return response()->json($this->svc->list($ws['id'], (int) $r->query('limit', 24), $r->query('cursor') ? (string) $r->query('cursor') : null));
    }

    public function store(Request $r, string $workspace): JsonResponse
    {
        $ws = $this->access->workspace($workspace, $r->user()->id, 'editor');
        try {
            $d = $this->body($r);
            $res = $this->svc->create($ws['id'], $r->user()->id, $this->name($d, true), $d->plan ?? null, BuilderService::thumbBytes($d->thumbnail ?? null));
            return response()->json($res, 201);
        } catch (BuilderException $e) { return $this->fail($e); }
    }

    /** Opens a project: the whole plan in one response. ETag = revision, so a reopen with nothing new costs one 304. */
    public function show(Request $r, string $project): JsonResponse
    {
        $p = $this->access->builderProject($project, $r->user()->id);
        $etag = '"b' . $p['revision'] . '"';
        if ($r->header('If-None-Match') === $etag) { return response()->json(null, 304)->header('ETag', $etag); }
        try { $doc = $this->svc->load((int) $p['id']); } catch (BuilderException $e) { return $this->fail($e); }
        return response()->json(['id' => $p['public_id'], 'name' => $doc['name'], 'revision' => $doc['revision'], 'role' => $p['role'], 'updated_at' => $doc['updated_at'], 'plan' => json_decode($doc['plan'])])
            ->header('ETag', '"b' . $doc['revision'] . '"')->header('Cache-Control', 'private, no-cache');
    }

    /** Save. Body: { base, plan, name?, thumbnail? }. 409 { code: "stale", revision, name, updated_at } when base is no longer the head. */
    public function save(Request $r, string $project): JsonResponse
    {
        $p = $this->access->builderProject($project, $r->user()->id, 'editor');
        try {
            $d = $this->body($r);
            if (!isset($d->base) || !is_int($d->base) || $d->base < 1) { throw new BuilderException('invalid_base', 422, '`base` (the revision you started from) is required.'); }
            if (!isset($d->plan)) { throw new BuilderException('invalid_plan', 422, '`plan` is required.'); }
            return response()->json($this->svc->save((int) $p['id'], $r->user()->id, $d->base, $d->plan, $this->name($d, false), BuilderService::thumbBytes($d->thumbnail ?? null)));
        } catch (BuilderException $e) { return $this->fail($e); }
    }

    public function update(Request $r, string $project): JsonResponse
    {
        $p = $this->access->builderProject($project, $r->user()->id, 'editor');
        try { $this->svc->rename((int) $p['id'], $this->name($this->body($r), true)); } catch (BuilderException $e) { return $this->fail($e); }
        return response()->json(['ok' => true]);
    }

    public function destroy(Request $r, string $project): JsonResponse
    {
        $p = $this->access->builderProject($project, $r->user()->id, 'admin');
        $this->svc->delete((int) $p['id']);
        return response()->json(null, 204);
    }

    public function duplicate(Request $r, string $project): JsonResponse
    {
        $p = $this->access->builderProject($project, $r->user()->id, 'editor');
        try {
            $raw = $r->getContent();
            $d = $raw === '' ? new \stdClass() : $this->body($r);
            return response()->json($this->svc->duplicate((int) $p['id'], $r->user()->id, $this->name($d, false)), 201);
        } catch (BuilderException $e) { return $this->fail($e); }
    }

    public function revisions(Request $r, string $project): JsonResponse
    {
        $p = $this->access->builderProject($project, $r->user()->id);
        return response()->json(['data' => $this->svc->revisions((int) $p['id'])]);
    }

    public function revision(Request $r, string $project, int $number): JsonResponse
    {
        $p = $this->access->builderProject($project, $r->user()->id);
        try { return response()->json(['number' => $number, 'plan' => json_decode($this->svc->revision((int) $p['id'], $number))]); } catch (BuilderException $e) { return $this->fail($e); }
    }

    public function checkpoint(Request $r, string $project): JsonResponse
    {
        $p = $this->access->builderProject($project, $r->user()->id, 'editor');
        try {
            $raw = $r->getContent();
            $label = $raw === '' ? null : ($this->body($r)->label ?? null);
            return response()->json($this->svc->checkpoint((int) $p['id'], $r->user()->id, is_string($label) ? mb_substr(trim($label), 0, 190) : null), 201);
        } catch (BuilderException $e) { return $this->fail($e); }
    }

    public function restore(Request $r, string $project, int $number): JsonResponse
    {
        $p = $this->access->builderProject($project, $r->user()->id, 'editor');
        try { return response()->json($this->svc->restore((int) $p['id'], $r->user()->id, $number)); } catch (BuilderException $e) { return $this->fail($e); }
    }
}
