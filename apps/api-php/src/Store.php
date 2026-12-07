<?php
declare(strict_types=1);
namespace Hf;

/**
 * Environment Builder documents on MySQL. Saving is compare-and-set: the client says which revision it started from and the
 * save only succeeds if that is still the head, so two browsers cannot silently overwrite each other (the loser gets a 409 with
 * the current revision and decides). History is one checkpoint per `checkpointEvery` seconds of editing, pruned to `keepAuto`.
 * Every public method that takes an $owner only ever touches that person's rows.
 */
final class Store
{
    public const MAX_PLAN_BYTES = 8 * 1024 * 1024;
    public const MAX_THUMB_BYTES = 64 * 1024;

    public function __construct(private readonly Db $db, private readonly int $checkpointEvery = 600, private readonly int $keepAuto = 50) {}

    /** MySQL DATETIME(3) in UTC to ISO 8601 ("2026-11-08T12:34:56.789Z"). */
    public static function iso(string $mysql): string { return str_replace(' ', 'T', $mysql) . 'Z'; }

    public static function blankPlan(): \stdClass
    {
        return (object) [
            'schema' => PlanGuard::SCHEMA, 'units' => 'm', 'wallThickness' => 0.2, 'vertices' => new \stdClass(),
            'levels' => [(object) ['id' => 'L0', 'name' => (object) ['ar' => 'الأرضي', 'en' => 'Ground'], 'height' => 3.2, 'slab' => 0.2, 'rooms' => [], 'openings' => [], 'stairs' => [], 'props' => []]],
        ];
    }

    /** A project name: 1 to 190 characters, no control characters. */
    public static function cleanName(mixed $v): string
    {
        $n = is_string($v) ? trim((string) preg_replace('/[\x00-\x1F\x7F]/u', '', $v)) : '';
        if ($n === '' || mb_strlen($n) > 190) { throw new ApiError('invalid_name', 422, 'The name must be 1 to 190 characters.'); }
        return $n;
    }

    /** A PNG data URL ("data:image/png;base64,...") to raw bytes; null for none. */
    public static function thumbBytes(mixed $dataUrl): ?string
    {
        if ($dataUrl === null || $dataUrl === '') { return null; }
        $bad = new ApiError('invalid_thumbnail', 422, 'The thumbnail must be a PNG data URL of at most 64 KB.');
        if (!is_string($dataUrl) || strlen($dataUrl) > 100000 || !preg_match('#^data:image/png;base64,([A-Za-z0-9+/=]+)$#', $dataUrl, $m)) { throw $bad; }
        $bytes = base64_decode($m[1], true);
        if ($bytes === false || strlen($bytes) > self::MAX_THUMB_BYTES || !str_starts_with($bytes, "\x89PNG")) { throw $bad; }
        return $bytes;
    }

    /** @return array{json:string, packed:array{encoding:string,bytes:string}, hash:string, info:array{rooms:int,area:float,levels:int}} */
    private function prepare(object $plan): array
    {
        $info = PlanGuard::check($plan);
        $json = Codec::canonicalJson($plan);
        if (strlen($json) > self::MAX_PLAN_BYTES) { throw new ApiError('plan_too_large', 413, 'The plan is larger than 8 MB.'); }
        return ['json' => $json, 'packed' => Codec::pack($json), 'hash' => hash('sha256', $json, true), 'info' => $info];
    }

    /** The project row for a public id, only if $owner owns it and it is not deleted. */
    public function find(string $publicId, int $owner): array
    {
        $r = Ulid::valid($publicId) ? $this->db->selectOne('SELECT id, public_id, name, revision, updated_at FROM hf_projects WHERE public_id = :p AND owner_id = :o AND deleted_at IS NULL', ['p' => $publicId, 'o' => $owner]) : null;
        if ($r === null) { throw new ApiError('not_found', 404, 'Project not found.'); } // the same answer for "missing" and "someone else's"
        return $r;
    }

    /** @return array{id:string,revision:int} */
    public function create(int $owner, string $name, ?object $plan = null, ?string $thumb = null): array
    {
        $p = $this->prepare($plan ?? self::blankPlan());
        $public = Ulid::new();
        $this->db->insert(
            'INSERT INTO hf_projects (public_id, owner_id, name, revision, rooms, area, levels, encoding, plan, plan_sha, size_bytes, thumb, created_at, updated_at)
             VALUES (:p, :o, :n, 1, :r, :a, :l, :e, :plan, :sha, :sz, :th, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))',
            ['p' => $public, 'o' => $owner, 'n' => $name, 'r' => $p['info']['rooms'], 'a' => $p['info']['area'], 'l' => $p['info']['levels'], 'e' => $p['packed']['encoding'],
             'plan' => $p['packed']['bytes'], 'sha' => $p['hash'], 'sz' => strlen($p['json']), 'th' => $thumb]
        );
        return ['id' => $public, 'revision' => 1];
    }

    /** @return array{name:string,revision:int,updated_at:string,plan:string} `plan` is the JSON text, passed on without decoding */
    public function load(int $projectId): array
    {
        $r = $this->db->selectOne('SELECT name, revision, updated_at, encoding, plan FROM hf_projects WHERE id = :id AND deleted_at IS NULL', ['id' => $projectId]);
        if ($r === null) { throw new ApiError('not_found', 404, 'Project not found.'); }
        return ['name' => $r['name'], 'revision' => (int) $r['revision'], 'updated_at' => self::iso($r['updated_at']), 'plan' => Codec::unpack($r['encoding'], $r['plan'])];
    }

    /**
     * Saves a new plan if `$base` is still the head revision. Returns the new revision (the same one when nothing changed).
     * @return array{revision:int,updated_at:string}
     */
    public function save(int $projectId, int $userId, int $base, object $plan, ?string $name = null, ?string $thumb = null): array
    {
        $p = $this->prepare($plan);
        return $this->db->transaction(function (Db $tx) use ($projectId, $userId, $base, $p, $name, $thumb) {
            $row = $tx->selectOne('SELECT revision, plan_sha, name, updated_at FROM hf_projects WHERE id = :id AND deleted_at IS NULL FOR UPDATE', ['id' => $projectId]);
            if ($row === null) { throw new ApiError('not_found', 404, 'Project not found.'); }
            $head = (int) $row['revision'];
            if ($head !== $base) { throw new ApiError('stale', 409, 'The project was saved by someone else since you opened it.', ['revision' => $head, 'name' => $row['name'], 'updated_at' => self::iso($row['updated_at'])]); }
            $sameName = $name === null || $name === $row['name'];
            if ($row['plan_sha'] === $p['hash'] && $sameName && $thumb === null) { return ['revision' => $head, 'updated_at' => self::iso($row['updated_at'])]; } // a retry or an idle autosave
            $next = $head + 1;
            $tx->run(
                'UPDATE hf_projects SET revision = :rev, name = COALESCE(:n, name), rooms = :r, area = :a, levels = :l, encoding = :e, plan = :plan, plan_sha = :sha,
                        size_bytes = :sz, thumb = COALESCE(:th, thumb), updated_at = UTC_TIMESTAMP(3) WHERE id = :id',
                ['rev' => $next, 'n' => $name, 'r' => $p['info']['rooms'], 'a' => $p['info']['area'], 'l' => $p['info']['levels'], 'e' => $p['packed']['encoding'], 'plan' => $p['packed']['bytes'],
                 'sha' => $p['hash'], 'sz' => strlen($p['json']), 'th' => $thumb, 'id' => $projectId]
            );
            $this->maybeCheckpoint($tx, $projectId, $userId, $next, $p['packed'], strlen($p['json']));
            $updated = $tx->selectOne('SELECT updated_at FROM hf_projects WHERE id = :id', ['id' => $projectId]);
            return ['revision' => $next, 'updated_at' => self::iso($updated['updated_at'])];
        });
    }

    /** One history entry per `checkpointEvery` seconds of editing: a long session leaves a trail without one row per keystroke. */
    private function maybeCheckpoint(Db $tx, int $projectId, int $userId, int $number, array $packed, int $size): void
    {
        $last = $tx->selectOne('SELECT TIMESTAMPDIFF(SECOND, MAX(created_at), UTC_TIMESTAMP(3)) AS age FROM hf_revisions WHERE project_id = :p', ['p' => $projectId]);
        if ($last['age'] !== null && (int) $last['age'] < $this->checkpointEvery) { return; }
        $this->writeRevision($tx, $projectId, $userId, $number, 'auto', null, $packed, $size);
        $tx->run(
            "DELETE FROM hf_revisions WHERE project_id = :p AND kind = 'auto' AND number NOT IN (SELECT number FROM (SELECT number FROM hf_revisions WHERE project_id = :p2 AND kind = 'auto' ORDER BY number DESC LIMIT " . (int) $this->keepAuto . ') keep)',
            ['p' => $projectId, 'p2' => $projectId]
        );
    }

    private function writeRevision(Db $tx, int $projectId, int $userId, int $number, string $kind, ?string $label, array $packed, int $size): void
    {
        $tx->run(
            'INSERT INTO hf_revisions (project_id, number, kind, label, encoding, plan, size_bytes, created_by, created_at) VALUES (:p, :n, :k, :l, :e, :plan, :sz, :u, UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE kind = VALUES(kind), label = VALUES(label)',
            ['p' => $projectId, 'n' => $number, 'k' => $kind, 'l' => $label, 'e' => $packed['encoding'], 'plan' => $packed['bytes'], 'sz' => $size, 'u' => $userId]
        );
    }

    /** A named checkpoint of the current head (the "Save version" button). */
    public function checkpoint(int $projectId, int $userId, ?string $label): array
    {
        return $this->db->transaction(function (Db $tx) use ($projectId, $userId, $label) {
            $r = $tx->selectOne('SELECT revision, encoding, plan, size_bytes FROM hf_projects WHERE id = :id AND deleted_at IS NULL FOR UPDATE', ['id' => $projectId]);
            if ($r === null) { throw new ApiError('not_found', 404, 'Project not found.'); }
            $this->writeRevision($tx, $projectId, $userId, (int) $r['revision'], 'manual', $label, ['encoding' => $r['encoding'], 'bytes' => $r['plan']], (int) $r['size_bytes']);
            return ['number' => (int) $r['revision']];
        });
    }

    /** @return list<array{number:int,kind:string,label:?string,size:int,created_at:string}> newest first */
    public function revisions(int $projectId): array
    {
        return array_map(
            static fn (array $r) => ['number' => (int) $r['number'], 'kind' => $r['kind'], 'label' => $r['label'], 'size' => (int) $r['size_bytes'], 'created_at' => self::iso($r['created_at'])],
            $this->db->select('SELECT number, kind, label, size_bytes, created_at FROM hf_revisions WHERE project_id = :p ORDER BY number DESC LIMIT 200', ['p' => $projectId])
        );
    }

    /** The JSON text of one old revision. */
    public function revision(int $projectId, int $number): string
    {
        $r = $this->db->selectOne('SELECT encoding, plan FROM hf_revisions WHERE project_id = :p AND number = :n', ['p' => $projectId, 'n' => $number]);
        if ($r === null) { throw new ApiError('not_found', 404, 'Revision not found.'); }
        return Codec::unpack($r['encoding'], $r['plan']);
    }

    /** Makes an old revision the new head (a new revision number, so nothing is lost and the old head stays in history). */
    public function restore(int $projectId, int $userId, int $number): array
    {
        $plan = Codec::decode($this->revision($projectId, $number));
        if (!is_object($plan)) { throw new ApiError('invalid_plan', 422, 'The stored revision is damaged.'); }
        return $this->db->transaction(function (Db $tx) use ($projectId, $userId, $number, $plan) {
            $row = $tx->selectOne('SELECT revision FROM hf_projects WHERE id = :id AND deleted_at IS NULL FOR UPDATE', ['id' => $projectId]);
            if ($row === null) { throw new ApiError('not_found', 404, 'Project not found.'); }
            $p = $this->prepare($plan);
            $next = (int) $row['revision'] + 1;
            $tx->run(
                'UPDATE hf_projects SET revision = :rev, rooms = :r, area = :a, levels = :l, encoding = :e, plan = :plan, plan_sha = :sha, size_bytes = :sz, updated_at = UTC_TIMESTAMP(3) WHERE id = :id',
                ['rev' => $next, 'r' => $p['info']['rooms'], 'a' => $p['info']['area'], 'l' => $p['info']['levels'], 'e' => $p['packed']['encoding'], 'plan' => $p['packed']['bytes'], 'sha' => $p['hash'], 'sz' => strlen($p['json']), 'id' => $projectId]
            );
            $this->writeRevision($tx, $projectId, $userId, $next, 'restore', "Restored from #$number", $p['packed'], strlen($p['json']));
            return ['revision' => $next];
        });
    }

    /** @return array{data:list<array<string,mixed>>,next_cursor:?string} newest first, keyset paging (no OFFSET: page 500 costs the same as page 1) */
    public function list(int $owner, int $limit, ?string $cursor): array
    {
        $limit = min(max($limit, 1), 100);
        $c = null;
        if ($cursor !== null && $cursor !== '') {
            $raw = base64_decode($cursor, true);
            if ($raw === false || !preg_match('/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})\|(\d{1,20})$/', $raw, $m)) { throw new ApiError('bad_request', 400, 'The cursor is not valid.'); }
            $c = [$m[1], (int) $m[2]];
        }
        $rows = $this->db->select(
            'SELECT id, public_id, name, revision, rooms, area, levels, updated_at, created_at, thumb FROM hf_projects
              WHERE owner_id = :o AND deleted_at IS NULL' . ($c ? ' AND (updated_at < :cu OR (updated_at = :cu2 AND id < :ci))' : '') . '
              ORDER BY updated_at DESC, id DESC LIMIT ' . ($limit + 1),
            ['o' => $owner] + ($c ? ['cu' => $c[0], 'cu2' => $c[0], 'ci' => $c[1]] : [])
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
        $this->db->run('UPDATE hf_projects SET name = :n, updated_at = UTC_TIMESTAMP(3) WHERE id = :id AND deleted_at IS NULL', ['n' => $name, 'id' => $projectId]);
    }

    /** A new project with the same plan; history is not copied. */
    public function duplicate(int $projectId, int $owner, ?string $name): array
    {
        $src = $this->db->selectOne('SELECT name, encoding, plan, thumb FROM hf_projects WHERE id = :id AND deleted_at IS NULL', ['id' => $projectId]);
        if ($src === null) { throw new ApiError('not_found', 404, 'Project not found.'); }
        $plan = Codec::decode(Codec::unpack($src['encoding'], $src['plan']));
        return $this->create($owner, $name ?? mb_substr($src['name'], 0, 183) . ' (copy)', $plan, $src['thumb']);
    }

    /** Soft delete: the row stays, so a mistake can be undone from phpMyAdmin (set deleted_at back to NULL). */
    public function delete(int $projectId): void
    {
        $this->db->run('UPDATE hf_projects SET deleted_at = UTC_TIMESTAMP(3) WHERE id = :id', ['id' => $projectId]);
    }
}
