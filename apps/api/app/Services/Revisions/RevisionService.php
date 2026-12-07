<?php

declare(strict_types=1);

namespace App\Services\Revisions;

use App\Services\Scene\JsonPatch;
use App\Services\Scene\PatchException;
use App\Services\Scene\SceneCodec;
use App\Services\Scene\SceneMigrator;
use App\Support\DbGateway;
use App\Support\Ulid;

/**
 * Revision history with a materialized head and coalesced autosave drafts.
 *
 *  - Every commit runs under the project row lock (SELECT ... FOR UPDATE): numbers are gap-free per project,
 *    and contention is limited to one project.
 *  - Every SNAPSHOT_EVERY-th revision is a full snapshot; the ones between are RFC 6902 patches. Reading any
 *    revision replays at most SNAPSHOT_EVERY-1 patches. Opening a project reads project_heads (one PK lookup).
 *  - Autosave never inserts revisions: ops are merged into the single project_drafts row and checkpointed later.
 */
final class RevisionService
{
    public const SNAPSHOT_EVERY = 20;
    public const MAX_DRAFT_BYTES = 8_000_000;

    public function __construct(private readonly DbGateway $db) {}

    /**
     * @param array{workspace_id:int,module_id:int,name:string,description?:?string,origin?:string,environment_version_id?:?int,source_project_id?:?int,created_by:int} $p
     * @return array{project_id:int,public_id:string,number:int,revision_id:int}
     */
    public function createProject(array $p, object $scene, string $source = 'system'): array
    {
        $scene = SceneMigrator::toLatest($scene);
        return $this->db->transaction(function (DbGateway $tx) use ($p, $scene, $source) {
            $publicId = Ulid::new();
            $id = $tx->insertGetId(RevisionSql::INSERT_PROJECT, [
                'public_id' => $publicId, 'workspace_id' => $p['workspace_id'], 'module_id' => $p['module_id'],
                'environment_version_id' => $p['environment_version_id'] ?? null, 'name' => $p['name'],
                'description' => $p['description'] ?? null, 'origin' => $p['origin'] ?? 'created',
                'source_project_id' => $p['source_project_id'] ?? null, 'created_by' => $p['created_by'],
            ]);
            $rev = $this->write($tx, ['id' => $id, 'head_revision_id' => null, 'revision_count' => 0], $scene, 'snapshot', null, $p['created_by'], null, $source, false);
            return ['project_id' => $id, 'public_id' => $publicId, 'number' => $rev['number'], 'revision_id' => $rev['revision_id']];
        });
    }

    /** Commit a full document as a new revision (import, restore, manual "save as"). */
    public function commitSnapshot(int $projectId, ?int $expectedNumber, object $scene, ?int $author, ?string $message, string $source = 'edit', bool $milestone = false): array
    {
        $scene = SceneMigrator::toLatest($scene);
        return $this->db->transaction(function (DbGateway $tx) use ($projectId, $expectedNumber, $scene, $author, $message, $source, $milestone) {
            $proj = $this->lock($tx, $projectId, $expectedNumber);
            return $this->write($tx, $proj, $scene, 'auto', null, $author, $message, $source, $milestone);
        });
    }

    /** Commit RFC 6902 ops against the current head as a new revision. */
    public function commitPatch(int $projectId, ?int $expectedNumber, array $ops, ?int $author, ?string $message, string $source = 'edit', bool $milestone = false): array
    {
        return $this->db->transaction(function (DbGateway $tx) use ($projectId, $expectedNumber, $ops, $author, $message, $source, $milestone) {
            $proj = $this->lock($tx, $projectId, $expectedNumber);
            return $this->applyAndWrite($tx, $proj, $ops, $author, $message, $source, $milestone);
        });
    }

    /** Autosave: merge ops into the project's single draft row. Returns the draft op count. */
    public function saveDraft(int $projectId, int $baseNumber, array $ops, ?int $author): int
    {
        foreach ($ops as $i => $op) {
            $op = (object) $op;
            if (!isset($op->op, $op->path) || !is_string($op->op) || !is_string($op->path)) {
                throw new RevisionException('invalid_op', "op #$i must have string 'op' and 'path'");
            }
        }
        return $this->db->transaction(function (DbGateway $tx) use ($projectId, $baseNumber, $ops, $author) {
            $proj = $this->lock($tx, $projectId, $baseNumber);
            $draft = $tx->selectOne(RevisionSql::LOAD_DRAFT, ['project_id' => $projectId]);
            $merged = [];
            if ($draft !== null && (int) $draft['base_number'] === $baseNumber) {
                $merged = SceneCodec::decode(SceneCodec::unpack($draft['encoding'], $draft['ops']));
            }
            array_push($merged, ...array_map(static fn ($o) => (object) $o, $ops));
            $json = json_encode($merged, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            $packed = SceneCodec::pack($json);
            if (strlen($packed['bytes']) > self::MAX_DRAFT_BYTES) {
                throw new RevisionException('draft_too_large', 'Draft exceeds the limit; checkpoint first', 413);
            }
            $tx->statement(RevisionSql::UPSERT_DRAFT, [
                'project_id' => $projectId, 'base_revision_id' => (int) $proj['head_revision_id'], 'base_number' => $baseNumber,
                'op_count' => count($merged), 'encoding' => $packed['encoding'] === 'json' ? 'json' : 'gzip', 'ops' => $packed['bytes'], 'author_id' => $author,
            ]);
            return count($merged);
        });
    }

    /** Turns the pending draft (if any) into an immutable revision. Returns null when there is no draft. */
    public function checkpointDraft(int $projectId, ?int $author, ?string $message = null): ?array
    {
        return $this->db->transaction(function (DbGateway $tx) use ($projectId, $author, $message) {
            $proj = $this->lock($tx, $projectId, null);
            $draft = $tx->selectOne(RevisionSql::LOAD_DRAFT, ['project_id' => $projectId]);
            if ($draft === null) { return null; }
            if ((int) $draft['base_number'] !== (int) $proj['revision_count']) {
                $tx->statement(RevisionSql::DELETE_DRAFT, ['project_id' => $projectId]); // stale draft: head moved on
                throw new RevisionException('stale_draft', 'Draft base is behind the head; discarded', 409);
            }
            $ops = SceneCodec::decode(SceneCodec::unpack($draft['encoding'], $draft['ops']));
            $res = $this->applyAndWrite($tx, $proj, $ops, $author ?? ($draft['author_id'] !== null ? (int) $draft['author_id'] : null), $message, 'autosave', false);
            $tx->statement(RevisionSql::DELETE_DRAFT, ['project_id' => $projectId]);
            return $res;
        });
    }

    /** @return array{number:int,scene:string,hash:string}|null  Full head document as JSON text. */
    public function loadHead(int $projectId): ?array
    {
        $h = $this->db->selectOne(RevisionSql::LOAD_HEAD, ['project_id' => $projectId]);
        if ($h === null) { return null; }
        if ($h['storage'] !== 'inline') { throw new RevisionException('asset_storage_unsupported', 'Large-head asset storage is not wired yet', 501); }
        return ['number' => (int) $h['revision_number'], 'scene' => SceneCodec::unpack($h['encoding'], $h['data']), 'hash' => $h['content_hash']];
    }

    /** Reconstructs any historical revision: nearest snapshot + at most SNAPSHOT_EVERY-1 patches. */
    public function loadRevision(int $projectId, int $number): object
    {
        if ($this->db->selectOne(RevisionSql::REVISION_EXISTS, ['project_id' => $projectId, 'number' => $number]) === null) {
            throw new RevisionException('revision_not_found', "Revision $number not found", 404);
        }
        $snap = $this->db->selectOne(RevisionSql::LATEST_SNAPSHOT_AT, ['project_id' => $projectId, 'number' => $number]);
        if ($snap === null) { throw new RevisionException('revision_not_found', "Revision $number not found", 404); }
        $scene = SceneCodec::decode(SceneCodec::unpack($snap['encoding'], $snap['data']));
        $patches = $this->db->select(RevisionSql::PATCHES_BETWEEN, ['project_id' => $projectId, 'after' => (int) $snap['number'], 'upto' => $number]);
        $expected = $number - (int) $snap['number'];
        if (count($patches) !== $expected) { throw new RevisionException('history_gap', "Revision chain broken before #$number", 500); }
        foreach ($patches as $p) {
            $scene = JsonPatch::apply($scene, SceneCodec::decode(SceneCodec::unpack($p['encoding'], $p['data'])));
        }
        return $scene;
    }

    /** @return list<array<string,mixed>> newest first; pass the last `number` as $before to page. */
    public function history(int $projectId, int $before = 4294967295, int $limit = 50): array
    {
        return $this->db->select(RevisionSql::HISTORY, ['project_id' => $projectId, 'before' => $before, 'lim' => min(max($limit, 1), 200)]);
    }

    /** Restore = new revision containing an old document. History is never rewritten. */
    public function restore(int $projectId, int $number, ?int $author): array
    {
        $scene = $this->loadRevision($projectId, $number);
        return $this->commitSnapshot($projectId, null, $scene, $author, "Restore #$number", 'restore');
    }

    // ---------------------------------------------------------------------------------------------------------

    /** @return array{id:int,head_revision_id:?int,revision_count:int} */
    private function lock(DbGateway $tx, int $projectId, ?int $expectedNumber): array
    {
        $row = $tx->selectOne(RevisionSql::LOCK_PROJECT, ['id' => $projectId]);
        if ($row === null) { throw new RevisionException('project_not_found', 'Project not found', 404); }
        $row = ['id' => (int) $row['id'], 'head_revision_id' => $row['head_revision_id'] === null ? null : (int) $row['head_revision_id'], 'revision_count' => (int) $row['revision_count']];
        if ($expectedNumber !== null && $expectedNumber !== $row['revision_count']) {
            throw new RevisionException('revision_conflict', 'Project changed since your copy', 409, ['current_number' => $row['revision_count']]);
        }
        return $row;
    }

    private function applyAndWrite(DbGateway $tx, array $proj, array $ops, ?int $author, ?string $message, string $source, bool $milestone): array
    {
        $head = $tx->selectOne(RevisionSql::LOAD_HEAD, ['project_id' => $proj['id']]);
        if ($head === null) { throw new RevisionException('no_base', 'Project has no head to patch', 409); }
        $scene = SceneCodec::decode(SceneCodec::unpack($head['encoding'], $head['data']));
        try {
            $next = JsonPatch::apply($scene, $ops);
        } catch (PatchException $e) {
            throw new RevisionException('invalid_patch', $e->getMessage(), 422);
        }
        if (!is_object($next) || !isset($next->schema)) { throw new RevisionException('invalid_patch', 'Patch produced an invalid document', 422); }
        return $this->write($tx, $proj, $next, 'auto', $ops, $author, $message, $source, $milestone);
    }

    /** @param ?array $ops patch ops that produced $scene from the head (null for snapshots) */
    private function write(DbGateway $tx, array $proj, object $scene, string $kind, ?array $ops, ?int $author, ?string $message, string $source, bool $milestone): array
    {
        $number = $proj['revision_count'] + 1;
        $isSnapshot = $ops === null || ($number - 1) % self::SNAPSHOT_EVERY === 0;
        $json = SceneCodec::canonicalJson($scene);
        $packedScene = SceneCodec::pack($json);
        $payload = $isSnapshot ? $packedScene : SceneCodec::pack(json_encode($ops, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));

        $baseId = null;
        if (!$isSnapshot) {
            $prev = $tx->selectOne(RevisionSql::PREV_REVISION, ['project_id' => $proj['id'], 'number' => $proj['revision_count']]);
            $baseId = $prev['kind'] === 'snapshot' ? (int) $prev['id'] : (int) $prev['base_id'];
        }
        $fixtures = SceneCodec::fixtureCount($scene);
        $hash = hash('sha256', $json, true);

        $revId = $tx->insertGetId(RevisionSql::INSERT_REVISION, [
            'project_id' => $proj['id'], 'number' => $number, 'parent_id' => $proj['head_revision_id'],
            'kind' => $isSnapshot ? 'snapshot' : 'patch', 'base_id' => $baseId, 'scene_schema' => SceneMigrator::LATEST,
            'content_hash' => $hash, 'fixture_count' => $fixtures, 'payload_bytes' => strlen($payload['bytes']), 'scene_bytes' => strlen($json),
            'source' => $source, 'is_milestone' => $milestone ? 1 : 0, 'author_id' => $author, 'message' => $message,
        ]);
        $tx->statement(RevisionSql::INSERT_PAYLOAD, ['revision_id' => $revId, 'encoding' => $payload['encoding'], 'storage' => 'inline', 'data' => $payload['bytes']]);
        $tx->statement(RevisionSql::UPSERT_HEAD, [
            'project_id' => $proj['id'], 'revision_id' => $revId, 'revision_number' => $number, 'content_hash' => $hash,
            'encoding' => $packedScene['encoding'], 'storage' => 'inline', 'data' => $packedScene['bytes'],
        ]);
        $tx->statement(RevisionSql::UPDATE_PROJECT_HEAD, ['revision_id' => $revId, 'revision_count' => $number, 'fixture_count' => $fixtures, 'id' => $proj['id']]);

        return ['number' => $number, 'revision_id' => $revId, 'kind' => $isSnapshot ? 'snapshot' : 'patch', 'hash' => bin2hex($hash)];
    }
}
