<?php

declare(strict_types=1);

namespace App\Support;

/** Workspace role checks. 404 (not 403) for non-members so project ids cannot be probed. */
final class Access
{
    private const RANK = ['viewer' => 1, 'editor' => 2, 'admin' => 3, 'owner' => 4];

    public function __construct(private readonly DbGateway $db) {}

    /** @return array<string,mixed> project row (id, public_id, workspace_id, module_id, name, ...) */
    public function project(string $publicId, int $userId, string $minRole = 'viewer'): array
    {
        $row = $this->db->selectOne(
            'SELECT p.id, p.public_id, p.workspace_id, p.module_id, p.name, p.revision_count, m.role
               FROM projects p JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.user_id = :u
              WHERE p.public_id = :pid AND p.deleted_at IS NULL',
            ['u' => $userId, 'pid' => $publicId]
        );
        if ($row === null) { abort(404, 'Project not found'); }
        if (self::RANK[$row['role']] < self::RANK[$minRole]) { abort(403, 'Insufficient role'); }
        return $row;
    }

    /** @return array<string,mixed> builder project row (id, public_id, workspace_id, name, revision, role) */
    public function builderProject(string $publicId, int $userId, string $minRole = 'viewer'): array
    {
        $row = $this->db->selectOne(
            'SELECT p.id, p.public_id, p.workspace_id, p.name, p.revision, m.role
               FROM builder_projects p JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.user_id = :u
              WHERE p.public_id = :pid AND p.deleted_at IS NULL',
            ['u' => $userId, 'pid' => $publicId]
        );
        if ($row === null) { abort(404, 'Project not found'); }
        if (self::RANK[$row['role']] < self::RANK[$minRole]) { abort(403, 'Insufficient role'); }
        return $row;
    }

    /** @return array{id:int,role:string} */
    public function workspace(string $publicId, int $userId, string $minRole = 'viewer'): array
    {
        $row = $this->db->selectOne(
            'SELECT w.id, m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = :u
              WHERE w.public_id = :wid AND w.deleted_at IS NULL',
            ['u' => $userId, 'wid' => $publicId]
        );
        if ($row === null) { abort(404, 'Workspace not found'); }
        if (self::RANK[$row['role']] < self::RANK[$minRole]) { abort(403, 'Insufficient role'); }
        return ['id' => (int) $row['id'], 'role' => $row['role']];
    }
}
