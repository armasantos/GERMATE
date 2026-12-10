const {fromModule}=require('./engineering-schema.cjs');
const items={
  calc_memory_diameter_rows:['calculo','calc_memory_id'],
  piping_spec_wall_tables:['espec','spec_id'],
  piping_spec_items:['espec','document_id'],
  bom_items:['bom','document_id'],
  material_requisition_items:['mr','document_id'],
  purchase_order_items:['po','document_id']
};

function sqliteDetailTriggers(){
  const sql=[];
  for(const [table,[module,column]] of Object.entries(items)){
    for(const op of ['INSERT','UPDATE','DELETE']){
      const references=op==='UPDATE'?['OLD','NEW']:op==='INSERT'?['NEW']:['OLD'];
      const condition=references.map(row=>`EXISTS (SELECT 1 FROM ${fromModule(module)} WHERE id=${row}.${column} AND status IN ('APROVADO','EMITIDO'))`).join(' OR ');
      sql.push(`CREATE TRIGGER IF NOT EXISTS immutable_${table}_${op} BEFORE ${op} ON ${table}
        WHEN ${condition} BEGIN SELECT RAISE(ABORT,'approved_record_immutable'); END;`);
    }
  }
  return sql.join('\n');
}
function postgresDetailTriggers(){
  const sql=[`CREATE FUNCTION protect_engineering_detail() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE ids TEXT[] := ARRAY[]::TEXT[]; blocked BOOLEAN;
    BEGIN
      IF TG_OP <> 'INSERT' THEN ids := array_append(ids,to_jsonb(OLD)->>TG_ARGV[1]); END IF;
      IF TG_OP <> 'DELETE' THEN ids := array_append(ids,to_jsonb(NEW)->>TG_ARGV[1]); END IF;
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id=ANY($1) AND status IN (''APROVADO'',''EMITIDO''))',TG_ARGV[0]) INTO blocked USING ids;
      IF blocked THEN RAISE EXCEPTION 'approved_record_immutable'; END IF;
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END;
  $$;`];
  for(const [table,[module,column]] of Object.entries(items))
    sql.push(`CREATE TRIGGER immutable_${table} BEFORE INSERT OR UPDATE OR DELETE ON ${table}
      FOR EACH ROW EXECUTE FUNCTION protect_engineering_detail('${fromModule(module)}','${column}');`);
  return sql.join('\n');
}
module.exports={sqliteDetailTriggers,postgresDetailTriggers};
