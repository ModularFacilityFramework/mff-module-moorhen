-- This module's own tables. No migrations, ever - this file is the single
-- source of truth for this module's schema, edited directly (same rule as
-- mff-core's own App_backend/install/schema.sql). Every table MUST be
-- prefixed with module.manifest.json's tablePrefix ("moorhen_").
--
-- Imported by mff-core's own moduleDatabaseProvisioner.js, against this
-- module's own dedicated database (mff_module_<id>) created for it at
-- Install/Update time. No FK to setup_users(id): that table lives in core's
-- own database, not this one.

-- Module settings set by administrators (Settings tab): default_channel
-- ('stable' | 'dev'), extra_roots (JSON array of absolute folder paths).
CREATE TABLE IF NOT EXISTS moorhen_settings (
  setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_by BIGINT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Which Unix account an MFF user's server-file access is checked as. Set
-- only by administrators, never by the user (an MFF username proves nothing
-- about a Unix account).
CREATE TABLE IF NOT EXISTS moorhen_unix_accounts (
  user_id BIGINT NOT NULL PRIMARY KEY,
  unix_name VARCHAR(32) NOT NULL,
  linked_by BIGINT NULL,
  linked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Every model saved from Moorhen to the server.
CREATE TABLE IF NOT EXISTS moorhen_saves (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  unix_name VARCHAR(32) NULL,
  root_key VARCHAR(32) NOT NULL,
  file_path VARCHAR(4096) NOT NULL,
  size_bytes BIGINT NOT NULL,
  channel VARCHAR(16) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- State of the viewer page (on the apps origin, so not core's page state):
-- the last server folder opened, per user.
CREATE TABLE IF NOT EXISTS moorhen_user_state (
  user_id BIGINT NOT NULL,
  state_key VARCHAR(64) NOT NULL,
  state_value TEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, state_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
