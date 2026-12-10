const {randomUUID}=require('node:crypto');
const {hashPassword}=require('./auth.cjs');
const {scope,allowedModules,date}=require('./governance-extra.cjs');
const levels=['Planta','Área','Unidade','Centro de Custo'];
const text=(v,max=150)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const safeCode=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,60}$/.test(v);
const specs={
  projects:{table:'projects',scope:'tenant_id=?',key:'id',params:c=>[c.tenant_id]},
  wbs:{table:'wbs_nodes',scope:'tenant_id=? AND project_id=?'},
  delegations:{table:'approval_delegations',scope:'tenant_id=? AND project_id=?'},
  'approval-rules':{table:'approval_rules',scope:'tenant_id=? AND project_id=?'}
};
const userFields='id,email,registration,name,professional_registry,enabled';

async function listUsers(tx,c){
  const bindings=await tx.prepare(`SELECT a.user_id,a.tenant_id,a.project_id,a.discipline_id,a.role_id
    FROM user_project_access a WHERE a.tenant_id=? ORDER BY a.project_id,a.discipline_id,a.role_id`).all(c.tenant_id);
  const users=await tx.prepare(`SELECT ${userFields} FROM users u WHERE EXISTS
    (SELECT 1 FROM user_project_access a WHERE a.user_id=u.id AND a.tenant_id=?) ORDER BY name`).all(c.tenant_id);
  return users.map(u=>({...u,bindings:bindings.filter(b=>b.user_id===u.id)}));
}

async function changeUsers(tx,c,method,id,body,fail){
  const before=id?(await listUsers(tx,c)).find(u=>u.id===id):null;
  if(id&&!before)fail(404,'Usuário indisponível nesta empresa.');
  if(id===c.sub&&method==='DELETE')fail(409,'A sessão ativa exige o próprio acesso.');
  if(id&&await tx.prepare('SELECT 1 FROM user_project_access WHERE user_id=? AND tenant_id<>?').get(id,c.tenant_id))
    fail(409,'A conta está vinculada a outra empresa. Use o provisionamento global para alterar a identidade.');
  if(method==='DELETE'){
    await tx.prepare('UPDATE users SET enabled=0 WHERE id=?').run(id);
    await tx.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
  }else{
    if(!text(body.name)||!text(body.email,254)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)||!safeCode(body.registration)||
      (body.professional_registry!=null&&body.professional_registry!==''&&!text(body.professional_registry,80))||
      ((!id||body.password)&&(!text(body.password,256)||body.password.length<12))||
      !Array.isArray(body.bindings)||!body.bindings.length||body.bindings.length>100)fail(422,'Confira os dados do usuário e seus vínculos.');
    if(id===c.sub&&(body.enabled===false||!body.bindings.some(b=>b?.project_id===c.project_id&&b?.discipline_id===c.discipline_id&&b?.role_id===c.role_id)))
      fail(409,'Preserve o acesso em uso pela sessão ativa.');
    if(await tx.prepare(`SELECT 1 FROM users WHERE id<>? AND (lower(email) IN (lower(?),lower(?))
      OR lower(registration) IN (lower(?),lower(?)))`).get(id??'',body.email,body.registration,body.email,body.registration))fail(409,'E-mail ou matrícula já cadastrados.');
    const newId=id??randomUUID();
    if(!id)await tx.prepare('INSERT INTO users(id,email,registration,name,password_hash,professional_registry,enabled) VALUES (?,?,?,?,?,?,?)')
      .run(newId,body.email.toLowerCase(),body.registration,body.name.trim(),await hashPassword(body.password),body.professional_registry||null,body.enabled===false?0:1);
    else{
      await tx.prepare('UPDATE users SET email=?,registration=?,name=?,professional_registry=?,enabled=? WHERE id=?')
        .run(body.email.toLowerCase(),body.registration,body.name.trim(),body.professional_registry||null,body.enabled===false?0:1,id);
      if(body.password)await tx.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await hashPassword(body.password),id);
    }
    const links=new Set();
    for(const b of body.bindings){
      if(!safeCode(b?.project_id)||!safeCode(b?.discipline_id)||!safeCode(b?.role_id)||
        !await tx.prepare('SELECT 1 FROM roles WHERE id=?').get(b.role_id))fail(422,'Vínculo inválido.');
      if(b.discipline_id==='ALL'){
        if(!await tx.prepare("SELECT 1 FROM role_scope WHERE role_id=? AND scope='ALL_DISCIPLINES'").get(b.role_id)||
          !await tx.prepare('SELECT 1 FROM projects WHERE tenant_id=? AND id=?').get(c.tenant_id,b.project_id))
          fail(422,'O perfil ou projeto não permite todas as disciplinas.');
        await tx.prepare('INSERT OR IGNORE INTO disciplines VALUES (?,?,?,?)').run('ALL',c.tenant_id,b.project_id,'Todas as Disciplinas');
      }
      if(!await tx.prepare('SELECT 1 FROM disciplines WHERE tenant_id=? AND project_id=? AND id=?').get(c.tenant_id,b.project_id,b.discipline_id))
        fail(422,'Disciplina indisponível.');
      links.add(JSON.stringify([b.project_id,b.discipline_id,b.role_id]));
      await tx.prepare('INSERT OR IGNORE INTO user_project_access VALUES (?,?,?,?,?)').run(newId,c.tenant_id,b.project_id,b.discipline_id,b.role_id);
    }
    for(const b of before?.bindings??[])if(!links.has(JSON.stringify([b.project_id,b.discipline_id,b.role_id])))
      await tx.prepare('DELETE FROM user_project_access WHERE user_id=? AND tenant_id=? AND project_id=? AND discipline_id=? AND role_id=?')
        .run(newId,c.tenant_id,b.project_id,b.discipline_id,b.role_id);
    if(body.password||body.enabled===false)await tx.prepare('DELETE FROM sessions WHERE user_id=?').run(newId);
    id=newId;
  }
  return {id,before,after:(await listUsers(tx,c)).find(u=>u.id===id)};
}

async function adminResource(db,c,resource,method,id,body,fail){
  if(resource==='users')return method==='GET'?await listUsers(db,c):changeUsers(db,c,method,id,body,fail);
  const spec=Object.hasOwn(specs,resource)?specs[resource]:null;
  if(!spec)fail(404,'Cadastro indisponível.');
  const params=spec.params?spec.params(c):scope(c);
  const filter=spec.scope;
  const {table}=spec;
  const get=key=>db.prepare('SELECT * FROM '+table+' WHERE '+filter+' AND id=?').get(...params,key);
  if(method==='GET')return db.prepare('SELECT * FROM '+table+' WHERE '+filter+' ORDER BY id').all(...params);
  const before=id?await get(id):null;
  if(id&&!before)fail(404,'Registro indisponível no contexto.');
  if(method==='DELETE'){
    if(resource==='projects'&&id===c.project_id)fail(409,'Selecione outro projeto antes de excluir o projeto ativo.');
    if(resource==='delegations')await db.prepare('UPDATE approval_delegations SET revoked=1 WHERE id=?').run(id);
    else await db.prepare('DELETE FROM '+table+' WHERE '+filter+' AND id=?').run(...params,id);
  }else if(resource==='projects'){
    if(!text(body.name)||!id&&!safeCode(body.id))fail(422,'Informe código e nome do projeto.');
    const disciplines=body.disciplines??[];
    if(!Array.isArray(disciplines)||disciplines.length>40||disciplines.some(d=>!safeCode(d?.id)||d.id==='ALL'||!text(d.name)))fail(422,'Confira as disciplinas.');
    if(id)await db.prepare('UPDATE projects SET name=? WHERE tenant_id=? AND id=?').run(body.name.trim(),...params,id);
    else{
      id=body.id;
      if(await get(id))fail(409,'Código de projeto já cadastrado.');
      await db.prepare('INSERT INTO projects VALUES (?,?,?)').run(id,c.tenant_id,body.name.trim());
    }
    for(const d of disciplines)await db.prepare(`INSERT INTO disciplines VALUES (?,?,?,?)
      ON CONFLICT (tenant_id,project_id,id) DO UPDATE SET name=excluded.name`).run(d.id,c.tenant_id,id,d.name.trim());
  }else if(resource==='wbs'){
    const parent=body.parent_id?await get(body.parent_id):null;
    const level=parent?parent.level+1:0;
    if(!text(body.name)||body.parent_id&&!parent||level>=levels.length||before&&(before.parent_id!==(parent?.id??null)))
      fail(422,'Confira nome e nível hierárquico da WBS. O pai de um nó existente é fixo.');
    if(id)await db.prepare('UPDATE wbs_nodes SET name=? WHERE id=?').run(body.name.trim(),id);
    else{ id=randomUUID();await db.prepare('INSERT INTO wbs_nodes VALUES (?,?,?,?,?,?)').run(id,...params,parent?.id??null,body.name.trim(),level); }
  }else if(resource==='delegations'){
    if(id)fail(405,'Revogue a delegação e cadastre outra para alterar suas condições.');
    const {principal_id,delegate_id,discipline_id,module}=body, starts=date(body.starts_at),ends=date(body.ends_at);
    if(!starts||!ends||starts>=ends||!safeCode(discipline_id)||discipline_id==='ALL'||!allowedModules.has(module)||
      !text(principal_id)||!text(delegate_id)||principal_id===delegate_id)fail(422,'Confira os participantes, módulo, disciplina e vigência.');
    for(const user of [principal_id,delegate_id]){
      if(!await db.prepare("SELECT 1 FROM user_project_access WHERE tenant_id=? AND project_id=? AND user_id=? AND discipline_id IN (?,'ALL')")
        .get(...params,user,discipline_id))fail(422,'Participante sem vínculo no projeto e disciplina.');
    }
    id=randomUUID();
    await db.prepare('INSERT INTO approval_delegations VALUES (?,?,?,?,?,?,?,?,?,0)').run(id,...params,discipline_id,principal_id,delegate_id,module,starts,ends);
  }else{
    const {level,minimum_minor,maximum_minor,approver_id}=body;
    if(!Number.isInteger(level)||level<1||level>20||!Number.isSafeInteger(minimum_minor)||minimum_minor<0||minimum_minor>2147483647||
      maximum_minor!=null&&(!Number.isSafeInteger(maximum_minor)||maximum_minor<minimum_minor||maximum_minor>2147483647)||
      !text(approver_id)||!await db.prepare('SELECT 1 FROM user_project_access WHERE tenant_id=? AND project_id=? AND user_id=?').get(...params,approver_id))
      fail(422,'Confira a alçada, os valores e o responsável.');
    if(await db.prepare(`SELECT 1 FROM approval_rules WHERE tenant_id=? AND project_id=? AND level=? AND id<>?
      AND (maximum_minor IS NULL OR maximum_minor>=?) AND (CAST(? AS INTEGER) IS NULL OR minimum_minor<=?)`)
      .get(...params,level,id??'',minimum_minor,maximum_minor??null,maximum_minor??null))fail(409,'As faixas se sobrepõem no mesmo nível.');
    if(id)await db.prepare('UPDATE approval_rules SET level=?,minimum_minor=?,maximum_minor=?,approver_id=? WHERE id=?')
      .run(level,minimum_minor,maximum_minor??null,approver_id,id);
    else{ id=randomUUID();await db.prepare('INSERT INTO approval_rules VALUES (?,?,?,?,?,?,?)')
      .run(id,...params,level,minimum_minor,maximum_minor??null,approver_id); }
  }
  return {id,before,after:await get(id)??null};
}

module.exports={adminResource};
