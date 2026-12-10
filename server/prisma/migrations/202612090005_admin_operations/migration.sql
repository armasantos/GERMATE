BEGIN;
ALTER TABLE users ADD COLUMN professional_registry TEXT;
CREATE TABLE approval_delegations (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, project_id TEXT NOT NULL, discipline_id TEXT NOT NULL,
  principal_id TEXT NOT NULL REFERENCES users(id), delegate_id TEXT NOT NULL REFERENCES users(id),
  module TEXT NOT NULL CHECK(module IN ('calculo','espec','bom','mr','po')),
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1)),
  CHECK(principal_id<>delegate_id AND starts_at<ends_at),
  FOREIGN KEY(tenant_id,project_id,discipline_id) REFERENCES disciplines(tenant_id,project_id,id)
);
CREATE TABLE approval_rules (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, project_id TEXT NOT NULL,
  level INTEGER NOT NULL CHECK(level>0), minimum_minor INTEGER NOT NULL CHECK(minimum_minor>=0),
  maximum_minor INTEGER CHECK(maximum_minor IS NULL OR maximum_minor>=minimum_minor),
  approver_id TEXT NOT NULL REFERENCES users(id),
  FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id)
);
CREATE TABLE purchase_approval_steps (
  purchase_order_id TEXT NOT NULL REFERENCES purchase_orders(id), level INTEGER NOT NULL, approver_id TEXT NOT NULL REFERENCES users(id),
  approved_by TEXT REFERENCES users(id), approved_at TEXT, PRIMARY KEY(purchase_order_id,level)
);
CREATE TABLE document_sequences (
  tenant_id TEXT NOT NULL,project_id TEXT NOT NULL,module TEXT NOT NULL,segment TEXT NOT NULL,current_value INTEGER NOT NULL,
  PRIMARY KEY(tenant_id,project_id,module,segment),
  FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id)
);
COMMIT;
