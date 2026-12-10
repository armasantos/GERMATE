const tables=Object.freeze({
  catalogo:'catalog_documents',calculo:'calc_memories',espec:'piping_specs',bom:'bom_headers',mr:'material_requisitions',po:'purchase_orders'
});
const fromModule=module=>Object.hasOwn(tables,module)?tables[module]:'records';
const sourceModules={espec:'calculo',bom:'espec',mr:'bom',po:'mr'};
const itemTables={espec:'piping_spec_items',bom:'bom_items',mr:'material_requisition_items',po:'purchase_order_items'};

function databaseSchema(postgres=false){
  const objects=postgres?'jsonb_typeof(data::jsonb) = \'object\'':'json_valid(data)';
  const timestamp=postgres?'(CURRENT_TIMESTAMP::text)':'CURRENT_TIMESTAMP';
  const unique='UNIQUE (tenant_id,project_id,discipline_id,id)';
  const foreign='FOREIGN KEY (tenant_id,project_id,discipline_id) REFERENCES disciplines(tenant_id,project_id,id)';
  const sql=[];
  sql.push(`CREATE TABLE IF NOT EXISTS taxonomy_groups (id TEXT PRIMARY KEY,name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS taxonomy_parts (id TEXT PRIMARY KEY,group_id TEXT NOT NULL REFERENCES taxonomy_groups(id),name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS commodity_codes (id TEXT PRIMARY KEY,part_id TEXT REFERENCES taxonomy_parts(id),code TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS ident_codes (id TEXT PRIMARY KEY,commodity_id TEXT NOT NULL REFERENCES commodity_codes(id),code TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS pipe_schedules (id TEXT PRIMARY KEY,dataset_version TEXT NOT NULL,dimension_index INTEGER NOT NULL,od_mm DOUBLE PRECISION NOT NULL,wall_mm DOUBLE PRECISION NOT NULL,UNIQUE(dataset_version,dimension_index));
CREATE TABLE IF NOT EXISTS normative_materials (id TEXT PRIMARY KEY,dataset_version TEXT NOT NULL,material_index INTEGER NOT NULL,method TEXT NOT NULL,UNIQUE(dataset_version,material_index,method));
CREATE TABLE IF NOT EXISTS wbs_nodes (id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,project_id TEXT NOT NULL,parent_id TEXT,name TEXT NOT NULL,level INTEGER NOT NULL CHECK(level BETWEEN 0 AND 3),
  UNIQUE(tenant_id,project_id,id),FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id),
  FOREIGN KEY(tenant_id,project_id,parent_id) REFERENCES wbs_nodes(tenant_id,project_id,id));
CREATE TABLE IF NOT EXISTS piping_correlations (id TEXT PRIMARY KEY,dataset_version TEXT NOT NULL,source_index INTEGER NOT NULL,UNIQUE(dataset_version,source_index));`);
  for(const [module,table] of Object.entries(tables)){
    const parent=sourceModules[module];
    const source=parent?`, FOREIGN KEY(tenant_id,project_id,discipline_id,source_id) REFERENCES ${tables[parent]}(tenant_id,project_id,discipline_id,id)`:'';
    const mr=module==='po'?', FOREIGN KEY(tenant_id,project_id,discipline_id,mr_id) REFERENCES material_requisitions(tenant_id,project_id,discipline_id,id)':'';
    sql.push(`CREATE TABLE IF NOT EXISTS ${table} (
      id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,project_id TEXT NOT NULL,discipline_id TEXT NOT NULL,
      module TEXT NOT NULL CHECK(module='${module}'),title TEXT NOT NULL,data TEXT NOT NULL CHECK(${objects}),
      status TEXT NOT NULL CHECK(status IN ('RASCUNHO','APROVADO','EMITIDO')),created_by TEXT NOT NULL REFERENCES users(id),
      approved_by TEXT REFERENCES users(id),revision INTEGER NOT NULL DEFAULT 1,previous_id TEXT UNIQUE REFERENCES ${table}(id),
      mr_id TEXT,source_id TEXT,deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)),created_at TEXT NOT NULL DEFAULT ${timestamp},
      ${unique},${foreign}${source}${mr}
    );
    CREATE INDEX IF NOT EXISTS scope_${table} ON ${table}(tenant_id,project_id,discipline_id,deleted);`);
    sql.push(`INSERT INTO ${table}(id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at)
    SELECT id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,approved_by,revision,previous_id,mr_id,deleted,created_at FROM records
    WHERE module='${module}' AND NOT EXISTS (SELECT 1 FROM ${table} t WHERE t.id=records.id);`);
    if(['calculo','espec','bom','mr','po'].includes(module)){
      if(postgres)sql.push(`CREATE TRIGGER immutable_${table} BEFORE UPDATE OR DELETE ON ${table}
        FOR EACH ROW WHEN (OLD.status IN ('APROVADO','EMITIDO')) EXECUTE FUNCTION protect_engineering_document();`);
      else for(const op of ['UPDATE','DELETE'])sql.push(`CREATE TRIGGER IF NOT EXISTS immutable_${table}_${op} BEFORE ${op} ON ${table}
        WHEN OLD.status IN ('APROVADO','EMITIDO') BEGIN SELECT RAISE(ABORT,'approved_record_immutable'); END;`);
    }
  }
  sql.push(`CREATE TABLE IF NOT EXISTS calc_memory_diameter_rows (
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
    FOREIGN KEY(mr_id,mr_line) REFERENCES material_requisition_items(document_id,line));`);
  return sql.join('\n');
}

module.exports={tables,fromModule,sourceModules,itemTables,databaseSchema};
