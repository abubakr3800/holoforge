-- Part 3: projects, revision history, materialized head, autosave drafts, sharing, templates.
--
-- Write path (see RevisionService): autosave patches coalesce into ONE row in project_drafts (no revision per keystroke).
-- A checkpoint (explicit save / idle timer / import / restore) turns the draft into an immutable project_revisions row,
-- refreshes project_heads (full document, one PK lookup to open a project) and bumps counters on projects.
-- History tables keep minimal FKs on purpose: they are append-only and the largest tables in the system.

CREATE TABLE projects (
  id                     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id              CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workspace_id           BIGINT UNSIGNED NOT NULL,
  module_id              SMALLINT UNSIGNED NOT NULL,
  environment_version_id BIGINT UNSIGNED NULL,
  name                   VARCHAR(190) NOT NULL,
  description            VARCHAR(1000) NULL,
  origin                 ENUM('created','imported','duplicated','template') NOT NULL DEFAULT 'created',
  source_project_id      BIGINT UNSIGNED NULL,
  head_revision_id       BIGINT UNSIGNED NULL,
  revision_count         INT UNSIGNED NOT NULL DEFAULT 0,
  fixture_count          INT UNSIGNED NOT NULL DEFAULT 0,       -- denormalized from head: list views never open scenes
  thumbnail_asset_id     BIGINT UNSIGNED NULL,
  created_by             BIGINT UNSIGNED NOT NULL,
  last_opened_at         DATETIME(3) NULL,
  created_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at             DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_projects_public (public_id),
  -- Projects menu: WHERE workspace_id=? AND deleted_at IS NULL ORDER BY updated_at DESC, id DESC LIMIT n
  KEY ix_projects_list (workspace_id, deleted_at, updated_at, id),
  KEY ix_projects_module (workspace_id, module_id, deleted_at),
  KEY ix_projects_name (workspace_id, name(60)),
  KEY ix_projects_env (environment_version_id),
  CONSTRAINT fk_projects_ws     FOREIGN KEY (workspace_id)           REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_projects_module FOREIGN KEY (module_id)              REFERENCES modules (id),
  CONSTRAINT fk_projects_env    FOREIGN KEY (environment_version_id) REFERENCES environment_versions (id),
  CONSTRAINT fk_projects_thumb  FOREIGN KEY (thumbnail_asset_id)     REFERENCES assets (id)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;

CREATE TABLE project_revisions (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id     BIGINT UNSIGNED NOT NULL,
  number         INT UNSIGNED NOT NULL,                       -- 1..n per project, gap-free (assigned under the project row lock)
  parent_id      BIGINT UNSIGNED NULL,
  kind           ENUM('snapshot','patch') NOT NULL,           -- snapshot = full document, patch = RFC 6902 ops vs parent
  base_id        BIGINT UNSIGNED NULL,                        -- nearest snapshot at or before this revision (NULL for snapshots)
  scene_schema   SMALLINT UNSIGNED NOT NULL DEFAULT 2,
  content_hash   BINARY(32) NOT NULL,                         -- sha256 of canonical full document AFTER this revision
  fixture_count  INT UNSIGNED NOT NULL DEFAULT 0,
  payload_bytes  INT UNSIGNED NOT NULL DEFAULT 0,             -- stored (compressed) size
  scene_bytes    INT UNSIGNED NOT NULL DEFAULT 0,             -- uncompressed full-document size
  source         ENUM('edit','autosave','import','restore','system') NOT NULL DEFAULT 'edit',
  is_milestone   TINYINT(1) NOT NULL DEFAULT 0,               -- exempt from retention compaction
  author_id      BIGINT UNSIGNED NULL,
  message        VARCHAR(255) NULL,
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_rev_number (project_id, number),
  KEY ix_rev_snapshot (project_id, kind, number),             -- latest snapshot lookup
  KEY ix_rev_milestone (project_id, is_milestone, number),
  CONSTRAINT fk_rev_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;

-- Payload bytes live apart from the narrow revision rows: history pages scan small rows, blobs load only on demand.
CREATE TABLE revision_payloads (
  revision_id BIGINT UNSIGNED NOT NULL,
  encoding    ENUM('json','gzip','zstd') NOT NULL DEFAULT 'gzip',
  storage     ENUM('inline','asset') NOT NULL DEFAULT 'inline',  -- 'asset' once a payload passes the inline limit
  data        MEDIUMBLOB NULL,
  asset_id    BIGINT UNSIGNED NULL,
  PRIMARY KEY (revision_id),
  CONSTRAINT fk_payload_rev   FOREIGN KEY (revision_id) REFERENCES project_revisions (id) ON DELETE CASCADE,
  CONSTRAINT fk_payload_asset FOREIGN KEY (asset_id)    REFERENCES assets (id)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;

-- Materialized full document of the newest revision: opening a project never replays patches.
CREATE TABLE project_heads (
  project_id      BIGINT UNSIGNED NOT NULL,
  revision_id     BIGINT UNSIGNED NOT NULL,
  revision_number INT UNSIGNED NOT NULL,
  content_hash    BINARY(32) NOT NULL,
  encoding        ENUM('json','gzip','zstd') NOT NULL DEFAULT 'gzip',
  storage         ENUM('inline','asset') NOT NULL DEFAULT 'inline',
  data            MEDIUMBLOB NULL,
  asset_id        BIGINT UNSIGNED NULL,
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (project_id),
  CONSTRAINT fk_heads_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE,
  CONSTRAINT fk_heads_asset   FOREIGN KEY (asset_id)   REFERENCES assets (id)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;

-- One coalesced working draft per project: autosave rewrites this row instead of inserting a revision per edit.
CREATE TABLE project_drafts (
  project_id       BIGINT UNSIGNED NOT NULL,
  base_revision_id BIGINT UNSIGNED NOT NULL,
  base_number      INT UNSIGNED NOT NULL,
  op_count         INT UNSIGNED NOT NULL DEFAULT 0,
  encoding         ENUM('json','gzip') NOT NULL DEFAULT 'gzip',
  ops              MEDIUMBLOB NOT NULL,                       -- merged RFC 6902 ops since base
  author_id        BIGINT UNSIGNED NULL,
  updated_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (project_id),
  KEY ix_drafts_idle (updated_at),                            -- sweeper: checkpoint drafts idle for N seconds
  CONSTRAINT fk_drafts_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;

CREATE TABLE project_shares (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id      BIGINT UNSIGNED NOT NULL,
  user_id         BIGINT UNSIGNED NULL,                       -- named collaborator, or
  link_token_hash BINARY(32) NULL,                            -- sha256 of a secret link token (the token itself is never stored)
  permission      ENUM('view','comment','edit') NOT NULL DEFAULT 'view',
  expires_at      DATETIME(3) NULL,
  created_by      BIGINT UNSIGNED NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_shares_token (link_token_hash),
  UNIQUE KEY uq_shares_user (project_id, user_id),
  KEY ix_shares_user (user_id, project_id),
  CONSTRAINT fk_shares_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE,
  CONSTRAINT fk_shares_user    FOREIGN KEY (user_id)    REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

ALTER TABLE projects
  ADD CONSTRAINT fk_projects_source FOREIGN KEY (source_project_id) REFERENCES projects (id) ON DELETE SET NULL;

CREATE TABLE project_templates (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id          CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workspace_id       BIGINT UNSIGNED NULL,                    -- NULL = built-in (e.g. Aura Mall)
  module_id          SMALLINT UNSIGNED NOT NULL,
  source_project_id  BIGINT UNSIGNED NULL,
  source_revision_id BIGINT UNSIGNED NOT NULL,
  name_en            VARCHAR(160) NOT NULL,
  name_ar            VARCHAR(160) NULL,
  thumb_asset_id     BIGINT UNSIGNED NULL,
  published          TINYINT(1) NOT NULL DEFAULT 0,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_templates_public (public_id),
  KEY ix_templates_list (module_id, published, workspace_id),
  CONSTRAINT fk_templates_ws     FOREIGN KEY (workspace_id)       REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_templates_module FOREIGN KEY (module_id)          REFERENCES modules (id),
  CONSTRAINT fk_templates_rev    FOREIGN KEY (source_revision_id) REFERENCES project_revisions (id),
  CONSTRAINT fk_templates_thumb  FOREIGN KEY (thumb_asset_id)     REFERENCES assets (id)
) ENGINE=InnoDB;
