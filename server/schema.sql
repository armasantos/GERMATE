PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS projects (
  id TEXT NOT NULL, tenant_id TEXT NOT NULL REFERENCES tenants(id), name TEXT NOT NULL,
  PRIMARY KEY (tenant_id,id)
) STRICT;
CREATE TABLE IF NOT EXISTS disciplines (
  id TEXT NOT NULL, tenant_id TEXT NOT NULL, project_id TEXT NOT NULL, name TEXT NOT NULL,
  PRIMARY KEY (tenant_id,project_id,id),
  FOREIGN KEY (tenant_id,project_id) REFERENCES projects(tenant_id,id)
) STRICT;
CREATE TABLE IF NOT EXISTS project_configuration (
  tenant_id TEXT NOT NULL, project_id TEXT NOT NULL, settings TEXT NOT NULL CHECK(json_valid(settings)),
  PRIMARY KEY(tenant_id,project_id),
  FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id)
) STRICT;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, registration TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL, password_hash TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1))
) STRICT;
CREATE TABLE IF NOT EXISTS roles (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY, module TEXT NOT NULL, action TEXT NOT NULL, UNIQUE(module,action)
) STRICT;
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id), permission_id TEXT NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (role_id,permission_id)
) STRICT;
CREATE TABLE IF NOT EXISTS user_project_access (
  user_id TEXT NOT NULL REFERENCES users(id), tenant_id TEXT NOT NULL, project_id TEXT NOT NULL,
  discipline_id TEXT NOT NULL, role_id TEXT NOT NULL REFERENCES roles(id),
  PRIMARY KEY(user_id,tenant_id,project_id,discipline_id,role_id),
  FOREIGN KEY(tenant_id,project_id,discipline_id) REFERENCES disciplines(tenant_id,project_id,id)
) STRICT;
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, tenant_id TEXT NOT NULL, project_id TEXT NOT NULL,
  discipline_id TEXT NOT NULL, role_id TEXT NOT NULL, expires_at INTEGER NOT NULL,
  FOREIGN KEY(user_id,tenant_id,project_id,discipline_id,role_id)
  REFERENCES user_project_access(user_id,tenant_id,project_id,discipline_id,role_id) ON DELETE CASCADE
) STRICT;
CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, project_id TEXT NOT NULL, discipline_id TEXT NOT NULL,
  module TEXT NOT NULL, title TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
  status TEXT NOT NULL CHECK(status IN ('RASCUNHO','APROVADO','EMITIDO')),
  created_by TEXT NOT NULL REFERENCES users(id), revision INTEGER NOT NULL DEFAULT 1, previous_id TEXT REFERENCES records(id),
  mr_id TEXT REFERENCES records(id), deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)),
  approved_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(tenant_id,project_id,discipline_id) REFERENCES disciplines(tenant_id,project_id,id)
) STRICT;
CREATE INDEX IF NOT EXISTS scoped_records ON records(tenant_id,project_id,discipline_id,module,deleted);
CREATE UNIQUE INDEX IF NOT EXISTS record_revision ON records(previous_id) WHERE previous_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), timestamp TEXT NOT NULL,
  ip_address TEXT NOT NULL, tenant_id TEXT NOT NULL, project_id TEXT NOT NULL, discipline_id TEXT NOT NULL,
  module TEXT NOT NULL, action TEXT NOT NULL, record_id TEXT,
  valor_anterior TEXT, valor_novo TEXT, user_agent TEXT, changed_fields TEXT
) STRICT;
CREATE TRIGGER IF NOT EXISTS audit_append_only_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT,'audit_append_only'); END;
CREATE TRIGGER IF NOT EXISTS audit_append_only_delete BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT,'audit_append_only'); END;
CREATE TRIGGER IF NOT EXISTS protected_record_update BEFORE UPDATE ON records
WHEN OLD.module IN ('calculo','espec','bom','mr') AND OLD.status IN ('APROVADO','EMITIDO')
BEGIN SELECT RAISE(ABORT,'approved_record_immutable'); END;
CREATE TRIGGER IF NOT EXISTS protected_record_delete BEFORE DELETE ON records
WHEN OLD.module IN ('calculo','espec','bom','mr') AND OLD.status IN ('APROVADO','EMITIDO')
BEGIN SELECT RAISE(ABORT,'approved_record_immutable'); END;
CREATE TABLE IF NOT EXISTS role_scope (
  role_id TEXT PRIMARY KEY REFERENCES roles(id), scope TEXT NOT NULL CHECK(scope IN ('OWN_DISCIPLINE_ONLY','ALL_DISCIPLINES'))
);
CREATE TABLE IF NOT EXISTS role_configured (
  role_id TEXT PRIMARY KEY REFERENCES roles(id)
);
