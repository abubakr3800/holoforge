<?php

declare(strict_types=1);

namespace App\Services\Revisions;

/** Every statement the revision write/read paths run. Tests execute these exact strings against MySQL. */
final class RevisionSql
{
    public const LOCK_PROJECT = 'SELECT id, head_revision_id, revision_count FROM projects WHERE id = :id AND deleted_at IS NULL FOR UPDATE';

    public const INSERT_PROJECT = 'INSERT INTO projects (public_id, workspace_id, module_id, environment_version_id, name, description, origin, source_project_id, created_by)
        VALUES (:public_id, :workspace_id, :module_id, :environment_version_id, :name, :description, :origin, :source_project_id, :created_by)';

    public const PREV_REVISION = 'SELECT id, number, kind, base_id FROM project_revisions WHERE project_id = :project_id AND number = :number';

    public const INSERT_REVISION = 'INSERT INTO project_revisions
        (project_id, number, parent_id, kind, base_id, scene_schema, content_hash, fixture_count, payload_bytes, scene_bytes, source, is_milestone, author_id, message)
        VALUES (:project_id, :number, :parent_id, :kind, :base_id, :scene_schema, :content_hash, :fixture_count, :payload_bytes, :scene_bytes, :source, :is_milestone, :author_id, :message)';

    public const INSERT_PAYLOAD = 'INSERT INTO revision_payloads (revision_id, encoding, storage, data) VALUES (:revision_id, :encoding, :storage, :data)';

    public const UPSERT_HEAD = 'INSERT INTO project_heads (project_id, revision_id, revision_number, content_hash, encoding, storage, data)
        VALUES (:project_id, :revision_id, :revision_number, :content_hash, :encoding, :storage, :data)
        ON DUPLICATE KEY UPDATE revision_id = VALUES(revision_id), revision_number = VALUES(revision_number), content_hash = VALUES(content_hash),
                                encoding = VALUES(encoding), storage = VALUES(storage), data = VALUES(data)';

    public const UPDATE_PROJECT_HEAD = 'UPDATE projects SET head_revision_id = :revision_id, revision_count = :revision_count, fixture_count = :fixture_count WHERE id = :id';

    public const LOAD_HEAD = 'SELECT revision_id, revision_number, content_hash, encoding, storage, data FROM project_heads WHERE project_id = :project_id';

    public const REVISION_EXISTS = 'SELECT 1 AS ok FROM project_revisions WHERE project_id = :project_id AND number = :number';

    public const LATEST_SNAPSHOT_AT = "SELECT r.id, r.number, p.encoding, p.data FROM project_revisions r JOIN revision_payloads p ON p.revision_id = r.id
        WHERE r.project_id = :project_id AND r.kind = 'snapshot' AND r.number <= :number ORDER BY r.number DESC LIMIT 1";

    public const PATCHES_BETWEEN = "SELECT r.number, p.encoding, p.data FROM project_revisions r JOIN revision_payloads p ON p.revision_id = r.id
        WHERE r.project_id = :project_id AND r.kind = 'patch' AND r.number > :after AND r.number <= :upto ORDER BY r.number";

    public const HISTORY = 'SELECT id, number, kind, source, is_milestone, author_id, message, fixture_count, scene_bytes, created_at FROM project_revisions
        WHERE project_id = :project_id AND number < :before ORDER BY number DESC LIMIT :lim';

    public const LOAD_DRAFT = 'SELECT base_revision_id, base_number, op_count, encoding, ops FROM project_drafts WHERE project_id = :project_id FOR UPDATE';

    public const UPSERT_DRAFT = 'INSERT INTO project_drafts (project_id, base_revision_id, base_number, op_count, encoding, ops, author_id)
        VALUES (:project_id, :base_revision_id, :base_number, :op_count, :encoding, :ops, :author_id)
        ON DUPLICATE KEY UPDATE base_revision_id = VALUES(base_revision_id), base_number = VALUES(base_number), op_count = VALUES(op_count),
                                encoding = VALUES(encoding), ops = VALUES(ops), author_id = VALUES(author_id)';

    public const DELETE_DRAFT = 'DELETE FROM project_drafts WHERE project_id = :project_id';
}
