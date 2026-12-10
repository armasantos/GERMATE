const modules=['catalogo','calculo','espec','bom','mr','po','diligenciamento','site','relatorios','admin'];
const actions=['create','read','update','delete','approve','export'];
const roles=['ADMIN_SISTEMA','COORD_ENGENHARIA','ENG_PROJETISTA','PADRONIZADOR_CAT','COMPRADOR_SUPRIMENTOS','ALMOXARIFE_SITE','AUDITOR_LEITURA'];

async function matrix(db){
  const grants=await db.prepare(`SELECT rp.role_id,p.module,p.action FROM role_permissions rp
    JOIN permissions p ON p.id=rp.permission_id ORDER BY rp.role_id,p.module,p.action`).all();
  const scopes=await db.prepare('SELECT * FROM role_scope ORDER BY role_id').all();
  return {grants,scopes};
}

function validMatrix(role,enabled,scope){
  if(!roles.includes(role)||role==='ADMIN_SISTEMA'||!['OWN_DISCIPLINE_ONLY','ALL_DISCIPLINES'].includes(scope)||
    !Array.isArray(enabled)||new Set(enabled).size!==enabled.length)return false;
  for(const grant of enabled){
    if(typeof grant!=='string')return false;
    const [module,action,...rest]=grant.split(':');
    if(rest.length||!modules.includes(module)||!actions.includes(action))return false;
    if(module==='admin'&&(role!=='COORD_ENGENHARIA'||action!=='read'))return false;
    if(role==='AUDITOR_LEITURA'&&action!=='read'&&!(module==='relatorios'&&action==='export'))return false;
    if(action!=='read'&&!enabled.includes(module+':read'))return false;
  }
  return true;
}
module.exports={matrix,validMatrix};
