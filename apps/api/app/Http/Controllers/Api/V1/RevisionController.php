<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Services\Revisions\RevisionException;
use App\Services\Revisions\RevisionService;
use App\Support\Access;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

final class RevisionController extends Controller
{
    public function __construct(private readonly Access $access, private readonly RevisionService $revisions) {}

    public function index(Request $r, string $project): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id);
        $rows = $this->revisions->history((int) $p['id'], (int) $r->query('before', 4294967295), (int) $r->query('limit', 50));
        return response()->json(['data' => $rows, 'next_before' => count($rows) ? (int) end($rows)['number'] : null]);
    }

    public function show(Request $r, string $project, int $number): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id);
        return response()->json(['number' => $number, 'scene' => $this->wrap(fn () => $this->revisions->loadRevision((int) $p['id'], $number))])
            ->header('Cache-Control', 'private, max-age=31536000, immutable');   // a revision never changes
    }

    /** Explicit save. Body: {expected, message?, milestone?, ops:[...]} (patch) or {expected, scene:{...}} (snapshot). */
    public function store(Request $r, string $project): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id, 'editor');
        $d = $r->validate(['expected' => 'required|integer|min:1', 'message' => 'nullable|string|max:255', 'milestone' => 'boolean', 'ops' => 'array|max:20000', 'scene' => 'array']);
        $res = $this->wrap(fn () => isset($d['scene'])
            ? $this->revisions->commitSnapshot((int) $p['id'], (int) $d['expected'], json_decode($r->getContent())->scene, $r->user()->id, $d['message'] ?? null, 'edit', (bool) ($d['milestone'] ?? false))
            : $this->revisions->commitPatch((int) $p['id'], (int) $d['expected'], json_decode($r->getContent())->ops ?? [], $r->user()->id, $d['message'] ?? null, 'edit', (bool) ($d['milestone'] ?? false)));
        return response()->json($res, 201);
    }

    /** Autosave: PUT /projects/{id}/draft {base, ops}. Cheap: merges into one row, creates no revision. */
    public function draft(Request $r, string $project): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id, 'editor');
        $r->validate(['base' => 'required|integer|min:1', 'ops' => 'required|array|max:20000']);
        $n = $this->wrap(fn () => $this->revisions->saveDraft((int) $p['id'], (int) $r->input('base'), json_decode($r->getContent())->ops, $r->user()->id));
        return response()->json(['op_count' => $n]);
    }

    public function checkpoint(Request $r, string $project): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id, 'editor');
        $res = $this->wrap(fn () => $this->revisions->checkpointDraft((int) $p['id'], $r->user()->id, $r->input('message')));
        return response()->json($res ?? ['number' => (int) $p['revision_count'], 'unchanged' => true], $res ? 201 : 200);
    }

    public function restore(Request $r, string $project, int $number): JsonResponse
    {
        $p = $this->access->project($project, $r->user()->id, 'editor');
        return response()->json($this->wrap(fn () => $this->revisions->restore((int) $p['id'], $number, $r->user()->id)), 201);
    }

    private function wrap(callable $fn): mixed
    {
        try { return $fn(); }
        catch (RevisionException $e) { abort(response()->json(['code' => $e->errorCode, 'message' => $e->getMessage()] + $e->extra, $e->httpStatus)); }
    }
}
