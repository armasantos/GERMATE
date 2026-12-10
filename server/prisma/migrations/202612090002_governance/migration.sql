BEGIN;
ALTER TABLE records ADD COLUMN approved_by TEXT REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE audit_logs ADD COLUMN user_agent TEXT;
ALTER TABLE audit_logs ADD COLUMN changed_fields TEXT;
CREATE TABLE project_configuration (
  tenant_id TEXT NOT NULL, project_id TEXT NOT NULL, settings TEXT NOT NULL CHECK(jsonb_typeof(settings::jsonb)='object'),
  PRIMARY KEY(tenant_id,project_id),
  FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id) ON DELETE RESTRICT
);
COMMIT;
