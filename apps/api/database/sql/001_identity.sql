-- Holoforge core schema, part 1: identity. MySQL 8.0+/8.4, InnoDB, utf8mb4.
-- Conventions: BIGINT UNSIGNED clustered PK (append-only insert locality), public_id = ULID (never expose ids),
-- DATETIME(3) in UTC (no 2038 limit), soft delete via deleted_at, small stable enums as ENUM.

CREATE TABLE workspaces (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id   CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  slug        VARCHAR(63) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  name        VARCHAR(160) NOT NULL,
  plan        VARCHAR(32) CHARACTER SET ascii NOT NULL DEFAULT 'free',
  settings    JSON NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at  DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_workspaces_public (public_id),
  UNIQUE KEY uq_workspaces_slug (slug)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;

CREATE TABLE users (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id         CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  email             VARCHAR(190) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  name              VARCHAR(160) NOT NULL,
  password          VARCHAR(255) CHARACTER SET ascii NOT NULL,
  locale            ENUM('ar','en') NOT NULL DEFAULT 'en',
  digits            ENUM('latn','arab') NOT NULL DEFAULT 'latn',
  email_verified_at DATETIME(3) NULL,
  remember_token    VARCHAR(100) CHARACTER SET ascii NULL,
  last_seen_at      DATETIME(3) NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at        DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_public (public_id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;

CREATE TABLE workspace_members (
  workspace_id BIGINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NOT NULL,
  role         ENUM('owner','admin','editor','viewer') NOT NULL DEFAULT 'editor',
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (workspace_id, user_id),
  KEY ix_members_user (user_id, workspace_id),
  CONSTRAINT fk_members_ws   FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_members_user FOREIGN KEY (user_id)      REFERENCES users (id)      ON DELETE CASCADE
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;
