<?php

declare(strict_types=1);

namespace App\Services\Builder;

use App\Services\Scene\SceneCodec;
use App\Support\DbGateway;
use App\Support\Ulid;

/**
 * Environment Builder documents on MySQL. Saving is compare-and-set: the client says which revision it started from and the
 * save only succeeds if that is still the head, so two browsers cannot silently overwrite each other (the loser gets a 409
 * with the current revision and decides). History is a checkpoint at most every `checkpointEverySeconds`, pruned to `keepAuto`.
 */
final class BuilderService
{
    public const MAX_PLAN_BYTES = 8 * 1024 * 1024;
    public const MAX_THUMB_BYTES = 64 * 1024;

    public function __construct(private readonly DbGateway $db, private readonly int $checkpointEverySeconds = 600, private readonly int $keepAuto = 50) {}

    /** MySQL DATETIME(3) in UTC to ISO 8601 ("2026-11-08T12:34:56.789Z"). */
    public static function iso(string $mysql): string { return str_replace(' ', 'T', $mysql) . 'Z'; }

    public static function blankPlan(): \stdClass
    {
        return (object) [
            'schema' => PlanGuard::SCHEMA, 'units' => 'm', 'wallThickness' => 0.2, 'vertices' => new \stdClass(),
            'levels' => [(object) ['id' => 'L0', 'name' => (object) ['ar' => 'الأرضي', 'en' => 'Ground'], 'height' => 3.2, 'slab' => 0.2, 'rooms' => [], 'openings' => [], 'stairs' => [], 'props' => []]],
        ];
    }

    /** @return array{json:string, packed:array{encoding:string,bytes:string}, hash:string, info:array{rooms:int,area:float,levels:int}} */
    private function prepare(object $plan): array
    {
        $info = PlanGuard::check($plan);
        $json = SceneCodec::canonicalJson($plan);
        if (strlen($json) > self::MAX_PLAN_BYTES) { throw new BuilderException('plan_too_large', 413, 'The plan is larger than ' . intdiv(self::MAX_PLAN_BYTES, 1048576) . ' MB.'); }
        return ['json' => $json, 'packed' => SceneCodec::pack($json), 'hash' => hash('sha256', $json, true), 'info' => $info];
    }

    /** A PNG data URL ("data:image/png;base64,...") to raw bytes; null for none. */
    public static function thumbBytes(?string $dataUrl): ?string
    {
        if ($dataUrl === null || $dataUrl === '') { return null; }
        if (!preg_match('#^data:image/png;base64,([A-Za-z0-9+/=]+)$#', $dataUrl, $m)) { throw new BuilderException('invalid_thumbnail', 422, 'The thumbnail must be a PNG data URL.'); }
        $bytes = base64_decode($m[1], true);
        if ($bytes === false || strlen($bytes) > self::MAX_THUMB_BYTES || !str_starts_with($bytes, "\x89PNG")) { throw new BuilderException('invalid_thumbnail', 422, 'The thumbnail is not a PNG of at most 64 KB.'); }
        return $bytes;
    }

    /** @return array{id:string,revision:int} */
    public function create(int $workspaceId, int $userId, string $name, ?object $plan = null, ?string $thumb = null): array
    {
        $p = $this->prepare($plan ?? self::blankPlan());
        $public = Ulid::new();
        $this->db->insertGetId(
            'INSERT INTO builder_projects (public_id, workspace_id, name, revision, rooms, area, levels, encoding, plan, plan_sha, size_bytes, thumb, created_by, created_at, updated_at)
             VALUES (:p, :w, :n, 1, :r, :a, :l, :e, :plan, :sha, :sz, :th, :u, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))',
            ['p' => $public, 'w' => $workspaceId, 'n' => $name, 'r' => $p['info']['rooms'], 'a' => $p['info']['area'], 'l' => $p['info']['levels'], 'e' => $p['packed']['encoding'],
             'plan' => $p['packed']['bytes'], 'sha' => $p['hash'], 'sz' => strlen($p['json']), 'th' => $thumb, 'u' => $userId]
        );
        return ['id' => $public, 'revision' => 1];
    }

    /** @return array{name:string,revision:int,updated_at:string,plan:string} plan is the JSON text */
    public function load(int $projectId): array
    {
        $r = $this->db->selectOne('SELECT name, revision, updated_at, encoding, plan FROM builder_projects WHERE id = :id AND deleted_at IS NULL', ['id' => $projectId]);
        if ($r === null) { throw new BuilderException('not_found', 404, 'Project not found.'); }
        return ['name' => $r['name'], 'revision' => (int) $r['revision'], 'updated_at' => self::iso($r['updated_at']), 'plan' => SceneCodec::unpack($r['encoding'], $r['plan'])];
    }

    /**
     * Saves a new plan if `$base` is still the head revision. Returns the new revision (the same one when nothing changed).
     * @return array{revision:int,updated_at:string}
     */
    public function save(int $projectId, int $userId, int $base, object $plan, ?string $name = null, ?string $thumb = null): array
    {
        $p = $this->prepare($plan);
        return $this->db->transaction(function (DbGateway $tx) use ($projectId, $userId, $base, $p, $name, $thumb) {
            $row = $tx->selectOne('SELECT revision, plan_sha, name, updated_at FROM builder_projects WHERE id = :id AND deleted_at IS NULL FOR UPDATE', ['id' => $projectId]);
            if ($row === null) { throw new BuilderException('not_found', 404, 'Project not found.'); }
            $head = (int) $row['revision'];
            if ($head !== $base) { throw new BuilderException('stale', 409, 'The project was saved by someone else since you opened it.', ['revision' => $head, 'name' => $row['name'], 'updated_at' => self::iso($row['updated_at'])]); }
            $sameName = $name === null || $name === $row['name'];
            if ($row['plan_sha'] === $p['hash'] && $sameName && $thumb === null) { return ['revision' => $head, 'updated_at' => self::iso($row['updated_at'])]; } // a retry or an idle autosave
            $next = $head + 1;
            $tx->statement(
                'UPDATE builder_projects SET revision = :rev, name = COALESCE(:n, name), rooms = :r, area = :a, levels = :l, encoding = :e, plan = :plan, plan_sha = :sha,
                        size_bytes = :sz, thumb = COALESCE(:th, thumb), updated_at = UTC_TIMESTAMP(3) WHERE id = :id',
                ['rev' => $next, 'n' => $name, 'r' => $p['info']['rooms'], 'a' => $p['info']['area'], 'l' => $p['info']['levels'], 'e' => $p['packed']['encoding'], 'plan' => $p['packed']['bytes'],
                 'sha' => $p['hash'], 'sz' => strlen($p['json']), 'th' => $thumb, 'id' => $projectId]
            );
            $this->maybeCheckpoint($tx, $projectId, $userId, $next, $p['packed'], strlen($p['json']));
            $updated = $tx->selectOne('SELECT updated_at FROM builder_projects WHERE id = :id', ['id' => $projectId]);
            return ['revision' => $next, 'updated_at' => self::iso($updated['updated_at'])];
        });
    }

    /** One history entry per `checkpointEverySeconds` of editing, so a long session leaves a trail without one row per keystroke. */
    private function maybeCheckpoint(DbGateway $tx, int $projectId, int $userId, int $number, array $packed, int $size): void
    {
        $last = $tx->selectOne('SELECT TIMESTAMPDIFF(SECOND, MAX(created_at), UTC_TIMESTAMP(3)) AS age FROM builder_revisions WHERE project_id = :p', ['p' => $projectId]);
        if ($last['age'] !== null && (int) $last['age'] < $this->checkpointEverySeconds) { return; }
        $this->writeRevision($tx, $projectId, $userId, $number, 'auto', null, $packed, $size);
        $tx->statement(
            "DELETE FROM builder_revisions WHERE project_id = :p AND kind = 'auto' AND number NOT IN (SELECT number FROM (SELECT number FROM builder_revisions WHERE project_id = :p2 AND kind = 'auto' ORDER BY number DESC LIMIT " . (int) $this->keepAuto . ') keep)',
            ['p' => $projectId, 'p2' => $projectId]
        );
    }

    private function writeRevision(DbGateway $tx, int $projectId, int $userId, int $number, string $kind, ?string $label, array $packed, int $size): void
    {
        $tx->statement(
            'INSERT INTO builder_revisions (project_id, number, kind, label, encoding, plan, size_bytes, created_by, created_at) VALUES (:p, :n, :k, :l, :e, :plan, :sz, :u, UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE kind = VALUES(kind), label = VALUES(label)',
            ['p' => $projectId, 'n' => $number, 'k' => $kind, 'l' => $label, 'e' => $packed['encoding'], 'plan' => $packed['bytes'], 'sz' => $size, 'u' => $userId]
        );
    }

    /** A named checkpoint of the current head (the "Save version" button). */
    public function checkpoint(int $projectId, int $userId, ?string $label): array
    {
        return $this->db->transaction(function (DbGateway $tx) use ($projectId, $userId, $label) {
            $r = $tx->selectOne('SELECT revision, encoding, plan, size_bytes FROM builder_projects WHERE id = :id AND deleted_at IS NULL FOR UPDATE', ['id' => $projectId]);
            if ($r === null) { throw new BuilderException('not_found', 404, 'Project not found.'); }
            $this->writeRevision($tx, $projectId, $userId, (int) $r['revision'], 'manual', $label, ['encoding' => $r['encoding'], 'bytes' => $r['plan']], (int) $r['size_bytes']);
            return ['number' => (int) $r['revision']];
        });
    }

    /** @return list<array{number:int,kind:string,label:?string,size:int,created_at:string}> newest first */
    public function revisions(int $projectId): array
    {
        return array_map(
            static fn (array $r) => ['number' => (int) $r['number'], 'kind' => $r['kind'], 'label' => $r['label'], 'size' => (int) $r['size_bytes'], 'created_at' => self::iso($r['created_at'])],
            $this->db->select('SELECT number, kind, label, size_bytes, created_at FROM builder_revisions WHERE project_id = :p ORDER BY number DESC LIMIT 200', ['p' => $projectId])
        );
    }

    public function revision(int $projectId, int $number): string
    {
        $r = $this->db->selectOne('SELECT encoding, plan FROM builder_revisions WHERE project_id = :p AND number = :n', ['p' => $projectId, 'n' => $number]);
        if ($r === null) { throw new BuilderException('not_found', 404, 'Revision not found.'); }
        return SceneCodec::unpack($r['encoding'], $r['plan']);
    }

    /** Makes an old revision the new head (a new revision number, so nothing is lost and the old head stays in history). */
    public function restore(int $projectId, int $userId, int $number): array
    {
        $plan = SceneCodec::decode($this->revision($projectId, $number));
        return $this->db->transaction(function (DbGateway $tx) use ($projectId, $userId, $number, $plan) {
            $row = $tx->selectOne('SELECT revision FROM builder_projects WHERE id = :id AND deleted_at IS NULL FOR UPDATE', ['id' => $projectId]);
            if ($row === null) { throw new BuilderException('not_found', 404, 'Project not found.'); }
            $p = $this->prepare($plan);
            $next = (int) $row['revision'] + 1;
            $tx->statement(
                'UPDATE builder_projects SET revision = :rev, rooms = :r, area = :a, levels = :l, encoding = :e, plan = :plan, plan_sha = :sha, size_bytes = :sz, updated_at = UTC_TIMESTAMP(3) WHERE id = :id',
                ['rev' => $next, 'r' => $p['info']['rooms'], 'a' => $p['info']['area'], 'l' => $p['info']['levels'], 'e' => $p['packed']['encoding'], 'plan' => $p['packed']['bytes'], 'sha' => $p['hash'], 'sz' => strlen($p['json']), 'id' => $projectId]
            );
            $this->writeRevision($tx, $projectId, $userId, $next, 'restore', "Restored from #$number", $p['packed'], strlen($p['json']));
            return ['revision' => $next];
        });
    }

    /** @return array{data:list<array<string,mixed>>,next_cursor:?string} */
    public function list(int $workspaceId, int $limit, ?string $cursor): array
    {
        $limit = min(max($limit, 1), 100);
        $c = $cursor ? explode('|', (string) base64_decode($cursor, true), 2) : null;
        $keyset = $c && count($c) === 2;
        $rows = $this->db->select(
            'SELECT id, public_id, name, revision, rooms, area, levels, updated_at, created_at, thumb FROM builder_projects
              WHERE workspace_id = :w AND deleted_at IS NULL' . ($keyset ? ' AND (updated_at < :cu OR (updated_at = :cu2 AND id < :ci))' : '') . '
              ORDER BY updated_at DESC, id DESC LIMIT :lim',
            ['w' => $workspaceId, 'lim' => $limit + 1] + ($keyset ? ['cu' => $c[0], 'cu2' => $c[0], 'ci' => (int) $c[1]] : [])
        );
        $more = count($rows) > $limit;
        $rows = array_slice($rows, 0, $limit);
        return [
            'data' => array_map(static fn (array $r) => [
                'id' => $r['public_id'], 'name' => $r['name'], 'revision' => (int) $r['revision'], 'rooms' => (int) $r['rooms'], 'area' => (float) $r['area'], 'levels' => (int) $r['levels'],
                'updated_at' => self::iso($r['updated_at']), 'created_at' => self::iso($r['created_at']), 'thumbnail' => $r['thumb'] !== null ? 'data:image/png;base64,' . base64_encode($r['thumb']) : null,
            ], $rows),
            'next_cursor' => $more ? base64_encode($rows[$limit - 1]['updated_at'] . '|' . $rows[$limit - 1]['id']) : null,
        ];
    }

    public function rename(int $projectId, string $name): void
    {
        $this->db->statement('UPDATE builder_projects SET name = :n, updated_at = UTC_TIMESTAMP(3) WHERE id = :id AND deleted_at IS NULL', ['n' => $name, 'id' => $projectId]);
    }

    /** A new project with the same plan; history and sharing are not copied. */
    public function duplicate(int $projectId, int $userId, ?string $name): array
    {
        $src = $this->db->selectOne('SELECT workspace_id, name, encoding, plan, thumb FROM builder_projects WHERE id = :id AND deleted_at IS NULL', ['id' => $projectId]);
        if ($src === null) { throw new BuilderException('not_found', 404, 'Project not found.'); }
        return $this->create((int) $src['workspace_id'], $userId, $name ?? ($src['name'] . ' (copy)'), SceneCodec::decode(SceneCodec::unpack($src['encoding'], $src['plan'])), $src['thumb']);
    }

    /** Soft delete: the row stays for a while so a mistake can be undone by an administrator. */
    public function delete(int $projectId): void
    {
        $this->db->statement('UPDATE builder_projects SET deleted_at = UTC_TIMESTAMP(3) WHERE id = :id', ['id' => $projectId]);
    }
}
