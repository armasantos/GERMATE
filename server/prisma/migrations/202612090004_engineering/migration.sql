BEGIN;
CREATE FUNCTION protect_engineering_document() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'approved_record_immutable'; END; $$;
CREATE TABLE IF NOT EXISTS taxonomy_groups (id TEXT PRIMARY KEY,name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS taxonomy_parts (id TEXT PRIMARY KEY,group_id TEXT NOT NULL REFERENCES taxonomy_groups(id),name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS commodity_codes (id TEXT PRIMARY KEY,part_id TEXT REFERENCES taxonomy_parts(id),code TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS ident_codes (id TEXT PRIMARY KEY,commodity_id TEXT NOT NULL REFERENCES commodity_codes(id),code TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS pipe_schedules (id TEXT PRIMARY KEY,dataset_version TEXT NOT NULL,dimension_index INTEGER NOT NULL,od_mm DOUBLE PRECISION NOT NULL,wall_mm DOUBLE PRECISION NOT NULL,UNIQUE(dataset_version,dimension_index));
CREATE TABLE IF NOT EXISTS normative_materials (id TEXT PRIMARY KEY,dataset_version TEXT NOT NULL,material_index INTEGER NOT NULL,method TEXT NOT NULL,UNIQUE(dataset_version,material_index,method));
CREATE TABLE IF NOT EXISTS wbs_nodes (id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,project_id TEXT NOT NULL,parent_id TEXT,name TEXT NOT NULL,level INTEGER NOT NULL CHECK(level BETWEEN 0 AND 3),
  UNIQUE(tenant_id,project_id,id),FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id),
  FOREIGN KEY(tenant_id,project_id,parent_id) REFERENCES wbs_nodes(tenant_id,project_id,id));
CREATE TABLE IF NOT EXISTS piping_correlations (id TEXT PRIMARY KEY,dataset_version TEXT NOT NULL,source_index INTEGER NOT NULL,UNIQUE(dataset_version,source_index));
CREATE TABLE IF NOT EXISTS catalog_documents (
      id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,project_id TEXT NOT NULL,discipline_id TEXT NOT NULL,
      module TEXT NOT NULL CHECK(module='catalogo'),title TEXT NOT NULL,data TEXT NOT NULL CHECK(jsonb_typeof(data::jsonb) = 'object'),
      status TEXT NOT NULL CHECK(status IN ('RASCUNHO','APROVADO','EMITIDO')),created_by TEXT NOT NULL REFERENCES users(id),
      approved_by TEXT REFERENCES users(id),revision INTEGER NOT NULL DEFAULT 1,previous_id TEXT UNIQUE REFERENCES catalog_documents(id),
      mr_id TEXT,source_id TEXT,deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)),created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text),
      UNIQUE (tenant_id,project_id,discipline_id,id),FOREIGN KEY (tenant_id,project_id,discipline_id) REFERENCES disciplines(tenant_id,project_id,id)
    );
    CREATE INDEX IF NOT EXISTS scope_catalog_documents ON catalog_documents(tenant_id,project_id,discipline_id,deleted);
INSERT INTO catalog_documents(id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at)
    SELECT id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at FROM records
    WHERE module='catalogo' AND NOT EXISTS (SELECT 1 FROM catalog_documents t WHERE t.id=records.id);
CREATE TABLE IF NOT EXISTS calc_memories (
      id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,project_id TEXT NOT NULL,discipline_id TEXT NOT NULL,
      module TEXT NOT NULL CHECK(module='calculo'),title TEXT NOT NULL,data TEXT NOT NULL CHECK(jsonb_typeof(data::jsonb) = 'object'),
      status TEXT NOT NULL CHECK(status IN ('RASCUNHO','APROVADO','EMITIDO')),created_by TEXT NOT NULL REFERENCES users(id),
      approved_by TEXT REFERENCES users(id),revision INTEGER NOT NULL DEFAULT 1,previous_id TEXT UNIQUE REFERENCES calc_memories(id),
      mr_id TEXT,source_id TEXT,deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)),created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text),
      UNIQUE (tenant_id,project_id,discipline_id,id),FOREIGN KEY (tenant_id,project_id,discipline_id) REFERENCES disciplines(tenant_id,project_id,id)
    );
    CREATE INDEX IF NOT EXISTS scope_calc_memories ON calc_memories(tenant_id,project_id,discipline_id,deleted);
INSERT INTO calc_memories(id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at)
    SELECT id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at FROM records
    WHERE module='calculo' AND NOT EXISTS (SELECT 1 FROM calc_memories t WHERE t.id=records.id);
CREATE TRIGGER immutable_calc_memories BEFORE UPDATE OR DELETE ON calc_memories
        FOR EACH ROW WHEN (OLD.status IN ('APROVADO','EMITIDO')) EXECUTE FUNCTION protect_engineering_document();
CREATE TABLE IF NOT EXISTS piping_specs (
      id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,project_id TEXT NOT NULL,discipline_id TEXT NOT NULL,
      module TEXT NOT NULL CHECK(module='espec'),title TEXT NOT NULL,data TEXT NOT NULL CHECK(jsonb_typeof(data::jsonb) = 'object'),
      status TEXT NOT NULL CHECK(status IN ('RASCUNHO','APROVADO','EMITIDO')),created_by TEXT NOT NULL REFERENCES users(id),
      approved_by TEXT REFERENCES users(id),revision INTEGER NOT NULL DEFAULT 1,previous_id TEXT UNIQUE REFERENCES piping_specs(id),
      mr_id TEXT,source_id TEXT,deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)),created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text),
      UNIQUE (tenant_id,project_id,discipline_id,id),FOREIGN KEY (tenant_id,project_id,discipline_id) REFERENCES disciplines(tenant_id,project_id,id), FOREIGN KEY(tenant_id,project_id,discipline_id,source_id) REFERENCES calc_memories(tenant_id,project_id,discipline_id,id)
    );
    CREATE INDEX IF NOT EXISTS scope_piping_specs ON piping_specs(tenant_id,project_id,discipline_id,deleted);
INSERT INTO piping_specs(id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at)
    SELECT id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at FROM records
    WHERE module='espec' AND NOT EXISTS (SELECT 1 FROM piping_specs t WHERE t.id=records.id);
CREATE TRIGGER immutable_piping_specs BEFORE UPDATE OR DELETE ON piping_specs
        FOR EACH ROW WHEN (OLD.status IN ('APROVADO','EMITIDO')) EXECUTE FUNCTION protect_engineering_document();
CREATE TABLE IF NOT EXISTS bom_headers (
      id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,project_id TEXT NOT NULL,discipline_id TEXT NOT NULL,
      module TEXT NOT NULL CHECK(module='bom'),title TEXT NOT NULL,data TEXT NOT NULL CHECK(jsonb_typeof(data::jsonb) = 'object'),
      status TEXT NOT NULL CHECK(status IN ('RASCUNHO','APROVADO','EMITIDO')),created_by TEXT NOT NULL REFERENCES users(id),
      approved_by TEXT REFERENCES users(id),revision INTEGER NOT NULL DEFAULT 1,previous_id TEXT UNIQUE REFERENCES bom_headers(id),
      mr_id TEXT,source_id TEXT,deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)),created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text),
      UNIQUE (tenant_id,project_id,discipline_id,id),FOREIGN KEY (tenant_id,project_id,discipline_id) REFERENCES disciplines(tenant_id,project_id,id), FOREIGN KEY(tenant_id,project_id,discipline_id,source_id) REFERENCES piping_specs(tenant_id,project_id,discipline_id,id)
    );
    CREATE INDEX IF NOT EXISTS scope_bom_headers ON bom_headers(tenant_id,project_id,discipline_id,deleted);
INSERT INTO bom_headers(id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at)
    SELECT id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at FROM records
    WHERE module='bom' AND NOT EXISTS (SELECT 1 FROM bom_headers t WHERE t.id=records.id);
CREATE TRIGGER immutable_bom_headers BEFORE UPDATE OR DELETE ON bom_headers
        FOR EACH ROW WHEN (OLD.status IN ('APROVADO','EMITIDO')) EXECUTE FUNCTION protect_engineering_document();
CREATE TABLE IF NOT EXISTS material_requisitions (
      id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,project_id TEXT NOT NULL,discipline_id TEXT NOT NULL,
      module TEXT NOT NULL CHECK(module='mr'),title TEXT NOT NULL,data TEXT NOT NULL CHECK(jsonb_typeof(data::jsonb) = 'object'),
      status TEXT NOT NULL CHECK(status IN ('RASCUNHO','APROVADO','EMITIDO')),created_by TEXT NOT NULL REFERENCES users(id),
      approved_by TEXT REFERENCES users(id),revision INTEGER NOT NULL DEFAULT 1,previous_id TEXT UNIQUE REFERENCES material_requisitions(id),
      mr_id TEXT,source_id TEXT,deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)),created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text),
      UNIQUE (tenant_id,project_id,discipline_id,id),FOREIGN KEY (tenant_id,project_id,discipline_id) REFERENCES disciplines(tenant_id,project_id,id), FOREIGN KEY(tenant_id,project_id,discipline_id,source_id) REFERENCES bom_headers(tenant_id,project_id,discipline_id,id)
    );
    CREATE INDEX IF NOT EXISTS scope_material_requisitions ON material_requisitions(tenant_id,project_id,discipline_id,deleted);
INSERT INTO material_requisitions(id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at)
    SELECT id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at FROM records
    WHERE module='mr' AND NOT EXISTS (SELECT 1 FROM material_requisitions t WHERE t.id=records.id);
CREATE TRIGGER immutable_material_requisitions BEFORE UPDATE OR DELETE ON material_requisitions
        FOR EACH ROW WHEN (OLD.status IN ('APROVADO','EMITIDO')) EXECUTE FUNCTION protect_engineering_document();
CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,project_id TEXT NOT NULL,discipline_id TEXT NOT NULL,
      module TEXT NOT NULL CHECK(module='po'),title TEXT NOT NULL,data TEXT NOT NULL CHECK(jsonb_typeof(data::jsonb) = 'object'),
      status TEXT NOT NULL CHECK(status IN ('RASCUNHO','APROVADO','EMITIDO')),created_by TEXT NOT NULL REFERENCES users(id),
      approved_by TEXT REFERENCES users(id),revision INTEGER NOT NULL DEFAULT 1,previous_id TEXT UNIQUE REFERENCES purchase_orders(id),
      mr_id TEXT,source_id TEXT,deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)),created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text),
      UNIQUE (tenant_id,project_id,discipline_id,id),FOREIGN KEY (tenant_id,project_id,discipline_id) REFERENCES disciplines(tenant_id,project_id,id), FOREIGN KEY(tenant_id,project_id,discipline_id,source_id) REFERENCES material_requisitions(tenant_id,project_id,discipline_id,id), FOREIGN KEY(tenant_id,project_id,discipline_id,mr_id) REFERENCES material_requisitions(tenant_id,project_id,discipline_id,id)
    );
    CREATE INDEX IF NOT EXISTS scope_purchase_orders ON purchase_orders(tenant_id,project_id,discipline_id,deleted);
INSERT INTO purchase_orders(id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at)
    SELECT id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at FROM records
    WHERE module='po' AND NOT EXISTS (SELECT 1 FROM purchase_orders t WHERE t.id=records.id);
CREATE TRIGGER immutable_purchase_orders BEFORE UPDATE OR DELETE ON purchase_orders
        FOR EACH ROW WHEN (OLD.status IN ('APROVADO','EMITIDO')) EXECUTE FUNCTION protect_engineering_document();
CREATE TABLE IF NOT EXISTS calc_memory_diameter_rows (
    calc_memory_id TEXT NOT NULL REFERENCES calc_memories(id),line INTEGER NOT NULL,designation TEXT NOT NULL,
    material_id TEXT NOT NULL REFERENCES normative_materials(id),schedule_id TEXT REFERENCES pipe_schedules(id),
    od_mm DOUBLE PRECISION,pressure_wall_mm DOUBLE PRECISION,required_mm DOUBLE PRECISION,nominal_mm DOUBLE PRECISION,
    wall_mm DOUBLE PRECISION,status TEXT NOT NULL,PRIMARY KEY(calc_memory_id,line));
CREATE TABLE IF NOT EXISTS piping_spec_wall_tables (
    spec_id TEXT NOT NULL REFERENCES piping_specs(id),calc_memory_id TEXT NOT NULL,calc_line INTEGER NOT NULL,
    PRIMARY KEY(spec_id,calc_memory_id,calc_line),
    FOREIGN KEY(calc_memory_id,calc_line) REFERENCES calc_memory_diameter_rows(calc_memory_id,line));
CREATE TABLE IF NOT EXISTS piping_spec_items (
    document_id TEXT NOT NULL REFERENCES piping_specs(id),line INTEGER NOT NULL,commodity_id TEXT NOT NULL REFERENCES commodity_codes(id),
    ident_id TEXT REFERENCES ident_codes(id),dn_min DOUBLE PRECISION NOT NULL,dn_max DOUBLE PRECISION NOT NULL,
    correlation_id TEXT REFERENCES piping_correlations(id),PRIMARY KEY(document_id,line));
CREATE TABLE IF NOT EXISTS bom_items (
    document_id TEXT NOT NULL REFERENCES bom_headers(id),line INTEGER NOT NULL,wbs_id TEXT NOT NULL REFERENCES wbs_nodes(id),
    ident_id TEXT NOT NULL REFERENCES ident_codes(id),quantity DOUBLE PRECISION NOT NULL CHECK(quantity>0),PRIMARY KEY(document_id,line));
CREATE TABLE IF NOT EXISTS material_requisition_items (
    document_id TEXT NOT NULL REFERENCES material_requisitions(id),line INTEGER NOT NULL,bom_id TEXT NOT NULL,bom_line INTEGER NOT NULL,
    quantity DOUBLE PRECISION NOT NULL CHECK(quantity>0),PRIMARY KEY(document_id,line),
    FOREIGN KEY(bom_id,bom_line) REFERENCES bom_items(document_id,line));
CREATE TABLE IF NOT EXISTS purchase_order_items (
    document_id TEXT NOT NULL REFERENCES purchase_orders(id),line INTEGER NOT NULL,mr_id TEXT NOT NULL,mr_line INTEGER NOT NULL,
    quantity DOUBLE PRECISION NOT NULL CHECK(quantity>0),unit_price_minor INTEGER NOT NULL CHECK(unit_price_minor>=0),PRIMARY KEY(document_id,line),
    FOREIGN KEY(mr_id,mr_line) REFERENCES material_requisition_items(document_id,line));
COMMIT;
