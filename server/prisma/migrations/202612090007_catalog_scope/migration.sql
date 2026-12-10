BEGIN;
ALTER TABLE taxonomy_groups ADD COLUMN tenant_id TEXT REFERENCES tenants(id);
ALTER TABLE taxonomy_parts ADD COLUMN tenant_id TEXT REFERENCES tenants(id);
ALTER TABLE commodity_codes ADD COLUMN tenant_id TEXT REFERENCES tenants(id);
ALTER TABLE ident_codes ADD COLUMN tenant_id TEXT REFERENCES tenants(id);
COMMIT;
