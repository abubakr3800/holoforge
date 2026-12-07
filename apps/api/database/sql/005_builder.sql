-- Part 5: Environment Builder documents (editable floor plans, "holoforge.environment/1") and their history.
-- Separate from `environments` (the imported 3D catalogue): a builder project is edited and saved often, and publishing
-- one later creates an immutable environment_versions row (milestone E8).

CREATE TABLE builder_projects (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id    CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  name         VARCHAR(190) NOT NULL,
  revision     INT UNSIGNED NOT NULL DEFAULT 1,        -- compare-and-set counter: a save must name the revision it started from
  rooms        INT UNSIGNED NOT NULL DEFAULT 0,        -- summary columns: the list never decodes plans
  area         DECIMAL(12,2) NOT NULL DEFAULT 0,
  levels       SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  encoding     ENUM('json','gzip') NOT NULL DEFAULT 'json',
  plan         MEDIUMBLOB NOT NULL,                    -- canonical JSON, gzip when large
  plan_sha     BINARY(32) NOT NULL,                    -- hash of the canonical JSON: a repeated save of the same plan changes nothing
  size_bytes   INT UNSIGNED NOT NULL,
  thumb        MEDIUMBLOB NULL,                        -- small PNG for the projects page (at most 64 KB)
  created_by   BIGINT UNSIGNED NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted_at   DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bp_public (public_id),
  KEY ix_bp_list (workspace_id, deleted_at, updated_at, id),
  CONSTRAINT fk_bp_ws   FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_bp_user FOREIGN KEY (created_by)   REFERENCES users (id)      ON DELETE SET NULL
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;

CREATE TABLE builder_revisions (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  number     INT UNSIGNED NOT NULL,                    -- equals builder_projects.revision at the time
  kind       ENUM('auto','manual','restore') NOT NULL DEFAULT 'auto',
  label      VARCHAR(190) NULL,
  encoding   ENUM('json','gzip') NOT NULL DEFAULT 'json',
  plan       MEDIUMBLOB NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_br (project_id, number),
  CONSTRAINT fk_br_project FOREIGN KEY (project_id) REFERENCES builder_projects (id) ON DELETE CASCADE,
  CONSTRAINT fk_br_user    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;
