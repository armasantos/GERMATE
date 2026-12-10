const {randomUUID}=require('node:crypto');
const resources={
  groups:{table:'taxonomy_groups',label:'name'},
  parts:{table:'taxonomy_parts',label:'name',parent:'group_id',reference:'taxonomy_groups'},
  commodities:{table:'commodity_codes',label:'code',parent:'part_id',reference:'taxonomy_parts',optional:true},
  idents:{table:'ident_codes',label:'code',parent:'commodity_id',reference:'commodity_codes'}
};

async function catalogResource(db,kind,method,id,body,tenant,fail){
  const {table,label,parent,reference,optional}=resources[kind];
  const get=key=>db.prepare('SELECT * FROM '+table+' WHERE id=? AND tenant_id=?').get(key,tenant);
  if(method==='GET')return {entries:await db.prepare('SELECT * FROM '+table+' WHERE tenant_id=? ORDER BY '+label+',id').all(tenant)};
  const before=id?await get(id):null;
  if(id&&!before)fail(404,'Item de catálogo indisponível.');
  if(method==='DELETE'){
    await db.prepare('DELETE FROM '+table+' WHERE id=? AND tenant_id=?').run(id,tenant);
    return {id,before,after:null};
  }
  const value=body[label];
  if(typeof value!=='string'||!value.trim()||value.length>150)fail(422,'Informe o código ou nome do item.');
  const linked=parent?body[parent]||null:null;
  if(parent&&((!optional&&!linked)||(linked&&(typeof linked!=='string'||!await db.prepare('SELECT 1 FROM '+reference+' WHERE id=? AND tenant_id=?').get(linked,tenant)))))
    fail(422,'Selecione o cadastro de origem.');
  if(id){
    if(parent)await db.prepare('UPDATE '+table+' SET '+label+'=?,'+parent+'=? WHERE id=? AND tenant_id=?').run(value.trim(),linked,id,tenant);
    else await db.prepare('UPDATE '+table+' SET '+label+'=? WHERE id=? AND tenant_id=?').run(value.trim(),id,tenant);
  }else{
    id=randomUUID();
    if(parent)await db.prepare('INSERT INTO '+table+'(id,'+label+','+parent+',tenant_id) VALUES (?,?,?,?)').run(id,value.trim(),linked,tenant);
    else await db.prepare('INSERT INTO '+table+'(id,'+label+',tenant_id) VALUES (?,?,?)').run(id,value.trim(),tenant);
  }
  return {id,before,after:await get(id)};
}
module.exports={catalogResource};
