-- Part 2: modules, content-addressed assets, environments, materials, fixture types.
-- scope_ws = IFNULL(workspace_id,0): lets UNIQUE keys treat "global" (NULL workspace) rows as one scope.

CREATE TABLE modules (
  id             SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code           VARCHAR(32) CHARACTER SET ascii NOT NULL,
  name_en        VARCHAR(120) NOT NULL,
  name_ar        VARCHAR(120) NULL,
  schema_version SMALLINT UNSIGNED NOT NULL DEFAULT 2,
  enabled        TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_modules_code (code)
) ENGINE=InnoDB;

-- Bytes only. Same sha256 = same row, regardless of who uploaded it or what it is used for.
CREATE TABLE assets (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sha256      BINARY(32) NOT NULL,
  mime        VARCHAR(100) CHARACTER SET ascii NOT NULL,
  size_bytes  BIGINT UNSIGNED NOT NULL,
  disk        VARCHAR(24) CHARACTER SET ascii NOT NULL DEFAULT 'local',
  storage_key VARCHAR(255) CHARACTER SET ascii NOT NULL,
  status      ENUM('pending','ready','failed') NOT NULL DEFAULT 'ready',
  meta        JSON NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_assets_sha (sha256)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;

-- Who can see an asset and what it is used as (library listing). Dedupe stays global, visibility stays per workspace.
CREATE TABLE workspace_assets (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  asset_id     BIGINT UNSIGNED NOT NULL,
  kind         ENUM('texture','hdri','model','ies','lightmap','thumbnail','export','font','other') NOT NULL,
  name         VARCHAR(190) NOT NULL,
  created_by   BIGINT UNSIGNED NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_wsassets (workspace_id, asset_id, kind),
  KEY ix_wsassets_list (workspace_id, kind, created_at, id),
  KEY ix_wsassets_asset (asset_id),
  CONSTRAINT fk_wsassets_ws    FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_wsassets_asset FOREIGN KEY (asset_id)     REFERENCES assets (id),
  CONSTRAINT fk_wsassets_user  FOREIGN KEY (created_by)   REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Pipeline outputs: ktx2, thumb_256, lod1, gltf_web, lightmap_hq ...
CREATE TABLE asset_derivatives (
  source_asset_id  BIGINT UNSIGNED NOT NULL,
  kind             VARCHAR(32) CHARACTER SET ascii NOT NULL,
  variant          VARCHAR(48) CHARACTER SET ascii NOT NULL DEFAULT '',
  derived_asset_id BIGINT UNSIGNED NOT NULL,
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (source_asset_id, kind, variant),
  KEY ix_deriv_derived (derived_asset_id),
  CONSTRAINT fk_deriv_src FOREIGN KEY (source_asset_id)  REFERENCES assets (id),
  CONSTRAINT fk_deriv_dst FOREIGN KEY (derived_asset_id) REFERENCES assets (id)
) ENGINE=InnoDB;

CREATE TABLE environments (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id          CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workspace_id       BIGINT UNSIGNED NULL,                      -- NULL = shared/global environment
  name_en            VARCHAR(160) NOT NULL,
  name_ar            VARCHAR(160) NULL,
  status             ENUM('draft','processing','ready','failed') NOT NULL DEFAULT 'draft',
  current_version_id BIGINT UNSIGNED NULL,
  created_by         BIGINT UNSIGNED NULL,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at         DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_env_public (public_id),
  KEY ix_env_list (workspace_id, deleted_at, status, updated_at, id),
  CONSTRAINT fk_env_ws   FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_env_user FOREIGN KEY (created_by)   REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Immutable versions: projects pin one, so re-importing an environment never changes existing studies.
CREATE TABLE environment_versions (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  environment_id    BIGINT UNSIGNED NOT NULL,
  version           INT UNSIGNED NOT NULL,
  source_asset_id   BIGINT UNSIGNED NULL,       -- original upload (glb/gltf/fbx/zip)
  glb_asset_id      BIGINT UNSIGNED NULL,       -- editor GLB (uncompressed, max compatibility)
  glb_web_asset_id  BIGINT UNSIGNED NULL,       -- web GLB (meshopt + KTX2)
  manifest_asset_id BIGINT UNSIGNED NULL,       -- parts list, units, origin, bake status (can be large: kept out of the row)
  units             ENUM('m','cm','mm','ft','in') NOT NULL DEFAULT 'm',
  part_count        INT UNSIGNED NOT NULL DEFAULT 0,
  triangle_count    INT UNSIGNED NOT NULL DEFAULT 0,
  status            ENUM('processing','ready','failed') NOT NULL DEFAULT 'processing',
  error             TEXT NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_envver (environment_id, version),
  CONSTRAINT fk_envver_env  FOREIGN KEY (environment_id)    REFERENCES environments (id) ON DELETE CASCADE,
  CONSTRAINT fk_envver_src  FOREIGN KEY (source_asset_id)   REFERENCES assets (id),
  CONSTRAINT fk_envver_glb  FOREIGN KEY (glb_asset_id)      REFERENCES assets (id),
  CONSTRAINT fk_envver_web  FOREIGN KEY (glb_web_asset_id)  REFERENCES assets (id),
  CONSTRAINT fk_envver_man  FOREIGN KEY (manifest_asset_id) REFERENCES assets (id)
) ENGINE=InnoDB;

ALTER TABLE environments
  ADD CONSTRAINT fk_env_current FOREIGN KEY (current_version_id) REFERENCES environment_versions (id) ON DELETE SET NULL;

CREATE TABLE materials (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id    CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workspace_id BIGINT UNSIGNED NULL,                            -- NULL = global library
  scope_ws     BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(workspace_id, 0)) STORED,
  source       ENUM('builtin','upload','ambientcg') NOT NULL,
  external_id  VARCHAR(80) CHARACTER SET ascii NULL,            -- e.g. ambientCG asset id
  name_en      VARCHAR(160) NOT NULL,
  name_ar      VARCHAR(160) NULL,
  category     VARCHAR(48) CHARACTER SET ascii NULL,
  tags         VARCHAR(255) NOT NULL DEFAULT '',
  params       JSON NOT NULL,                                   -- baseColor, roughness, metalness, normalScale, uvTileMeters ...
  license      VARCHAR(32) CHARACTER SET ascii NULL,            -- CC0 for ambientCG
  source_url   VARCHAR(255) CHARACTER SET ascii NULL,
  thumb_asset_id BIGINT UNSIGNED NULL,
  created_by   BIGINT UNSIGNED NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at   DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_materials_public (public_id),
  UNIQUE KEY uq_materials_ext (scope_ws, source, external_id),
  KEY ix_materials_list (scope_ws, deleted_at, category, id),
  FULLTEXT KEY ft_materials (name_en, name_ar, tags),
  CONSTRAINT fk_materials_ws    FOREIGN KEY (workspace_id)   REFERENCES workspaces (id),   -- RESTRICT: MySQL forbids CASCADE on the base column of a stored generated column
  CONSTRAINT fk_materials_thumb FOREIGN KEY (thumb_asset_id) REFERENCES assets (id),
  CONSTRAINT fk_materials_user  FOREIGN KEY (created_by)     REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE material_maps (
  material_id BIGINT UNSIGNED NOT NULL,
  channel     ENUM('base_color','normal','orm','emissive','height','opacity') NOT NULL,
  asset_id    BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (material_id, channel),
  KEY ix_matmaps_asset (asset_id),
  CONSTRAINT fk_matmaps_mat   FOREIGN KEY (material_id) REFERENCES materials (id) ON DELETE CASCADE,
  CONSTRAINT fk_matmaps_asset FOREIGN KEY (asset_id)    REFERENCES assets (id)
) ENGINE=InnoDB;

CREATE TABLE fixture_types (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id     CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workspace_id  BIGINT UNSIGNED NULL,
  scope_ws      BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(workspace_id, 0)) STORED,
  module_id     SMALLINT UNSIGNED NOT NULL,
  code          VARCHAR(48) CHARACTER SET ascii NOT NULL,
  name_en       VARCHAR(120) NOT NULL,
  name_ar       VARCHAR(120) NULL,
  photometry    JSON NOT NULL,                                  -- lumens, cct, beamDeg, penumbra, maxDistance, defaults
  body_asset_id BIGINT UNSIGNED NULL,
  ies_asset_id  BIGINT UNSIGNED NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at    DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_fxtypes_public (public_id),
  UNIQUE KEY uq_fxtypes_code (module_id, scope_ws, code),
  CONSTRAINT fk_fxtypes_ws     FOREIGN KEY (workspace_id)  REFERENCES workspaces (id),   -- RESTRICT, see materials
  CONSTRAINT fk_fxtypes_module FOREIGN KEY (module_id)     REFERENCES modules (id),
  CONSTRAINT fk_fxtypes_body   FOREIGN KEY (body_asset_id) REFERENCES assets (id),
  CONSTRAINT fk_fxtypes_ies    FOREIGN KEY (ies_asset_id)  REFERENCES assets (id)
) ENGINE=InnoDB;
