const fs=require('node:fs');
const path=require('node:path');
const file=path.join(__dirname,'prisma','migrations','202612090005_admin_operations','migration.sql');
function sqliteGovernance(conn){
  if(!conn.prepare('PRAGMA table_info(users)').all().some(row=>row.name==='professional_registry'))
    conn.exec('ALTER TABLE users ADD COLUMN professional_registry TEXT');
  conn.exec(fs.readFileSync(file,'utf8').replace(/^BEGIN;|^ALTER TABLE users.*;|^COMMIT;/gm,'')
    .replaceAll('CREATE TABLE ','CREATE TABLE IF NOT EXISTS '));
}
const scope=claims=>[claims.tenant_id,claims.project_id];
const allowedModules=new Set(['calculo','espec','bom','mr','po']);
const prefixes={calculo:'MC-{DISC}-{SEQ}',espec:'SPEC-{DISC}-{SEQ}',mr:'MR-{DISC}-{SEQ}',po:'PO-{YEAR}-{SEQ}'};
const date=text=>typeof text==='string'&&text.length<=32&&Number.isFinite(Date.parse(text))?new Date(text).toISOString():null;

async function nextDocumentTitle(db,claims,module,discipline){
  const config=await db.prepare('SELECT settings FROM project_configuration WHERE tenant_id=? AND project_id=?').get(...scope(claims));
  const year=String(new Date().getUTCFullYear()), mask=JSON.parse(config?.settings??'{}').masks?.[module]||prefixes[module];
  const segment=mask.includes('{DISC}')?discipline+(mask.includes('{YEAR}')?'|'+year:''):mask.includes('{YEAR}')?year:'';
  const row=await db.prepare(`INSERT INTO document_sequences VALUES (?,?,?,?,1)
    ON CONFLICT (tenant_id,project_id,module,segment) DO UPDATE SET current_value=document_sequences.current_value+1
    RETURNING current_value`).get(...scope(claims),module,segment);
  return mask.replaceAll('{DISC}',discipline).replaceAll('{YEAR}',year).replaceAll('{SEQ}',String(row.current_value).padStart(5,'0'));
}

async function delegator(db,claims,record,module,can){
  const now=new Date().toISOString();
  const rows=await db.prepare(`SELECT d.principal_id,a.role_id FROM approval_delegations d JOIN user_project_access a
    ON a.user_id=d.principal_id AND a.tenant_id=d.tenant_id AND a.project_id=d.project_id AND a.discipline_id IN (d.discipline_id,'ALL')
    WHERE d.tenant_id=? AND d.project_id=? AND d.discipline_id=? AND d.delegate_id=? AND d.module=?
    AND d.revoked=0 AND d.starts_at<=? AND d.ends_at>? ORDER BY d.ends_at,d.id`)
    .all(...scope(claims),record.discipline_id,claims.sub,module,now,now);
  const forbidden=new Set(record.forbiddenApprovers??[]);
  for(const row of rows){
    if(forbidden.has(row.principal_id))continue;
    if(await can(module,'approve')(db,{...claims,sub:row.principal_id,role_id:row.role_id,discipline_id:record.discipline_id})||
      await can(module,'approve')(db,{...claims,sub:row.principal_id,role_id:row.role_id,discipline_id:'ALL'}))return row.principal_id;
  }
  return null;
}

async function purchaseStep(db,order,approver){
  const active=await db.prepare('SELECT * FROM purchase_approval_steps WHERE purchase_order_id=? ORDER BY level').all(order.id);
  let steps=active;
  if(!steps.length){
    const items=await db.prepare('SELECT quantity,unit_price_minor FROM purchase_order_items WHERE document_id=?').all(order.id);
    const total=Math.round(items.reduce((sum,row)=>sum+row.quantity*row.unit_price_minor,0));
    if(!Number.isSafeInteger(total))return {error:'Total da ordem fora do intervalo permitido.'};
    const rules=await db.prepare('SELECT * FROM approval_rules WHERE tenant_id=? AND project_id=? ORDER BY level').all(order.tenant_id,order.project_id);
    if(!rules.length)return {complete:true};
    steps=rules.filter(row=>total>=row.minimum_minor&&(row.maximum_minor===null||total<=row.maximum_minor));
    if(!steps.length)return {error:'Não há alçada financeira para o valor desta PO.'};
    if(new Set(steps.map(row=>row.level)).size!==steps.length)return {error:'As faixas de alçada se sobrepõem.'};
  }
  const next=steps.find(row=>!row.approved_by);
  if(!next)return {complete:true};
  if(next.approver_id!==approver)return {error:'A PO aguarda o responsável pela alçada '+next.level+'.'};
  if(!active.length)for(const step of steps)
    await db.prepare('INSERT INTO purchase_approval_steps (purchase_order_id,level,approver_id) VALUES (?,?,?)').run(order.id,step.level,step.approver_id);
  await db.prepare('UPDATE purchase_approval_steps SET approved_by=?,approved_at=? WHERE purchase_order_id=? AND level=?')
    .run(approver,new Date().toISOString(),order.id,next.level);
  return {complete:steps.every(step=>step===next||step.approved_by),level:next.level};
}

module.exports={sqliteGovernance,scope,allowedModules,prefixes,date,nextDocumentTitle,delegator,purchaseStep};
