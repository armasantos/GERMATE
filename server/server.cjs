const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const site = ['../site','../dist'].map(p=>path.resolve(__dirname,p)).find(p=>fs.existsSync(path.join(p,'rbac-policy.js')));
const {modules,roles,actions,codes} = require(path.join(site,'rbac-policy.js'));
const {hashPassword,verifyPassword,signSession,readSession,checkPermission,context,ttl} = require('./auth.cjs');
const {loadDataset,sections}=require('./normative.cjs');
const {verifyCalculation,digest}=require('./calculation-verification.cjs');
const {matrix,validMatrix}=require('./rbac-admin.cjs');
const {nestedDiff}=require('./audit-diff.cjs');
const {sqliteDetailTriggers}=require('./engineering-immutability.cjs');
const {databaseSchema}=require('./engineering-schema.cjs');
const {writeDetails,readDetails,fromModule,sourceModules}=require('./engineering-records.cjs');
const {catalogResource}=require('./catalog.cjs');
const {adminResource}=require('./admin-operations.cjs');
const {sqliteGovernance,prefixes,nextDocumentTitle,delegator,purchaseStep}=require('./governance-extra.cjs');
const protectedModules = new Set(['calculo','espec','bom','mr','po']);
const roleModules = new Map(modules.map(([id])=>[id,new Set(Object.values(actions))]));
const approved = record => ['APROVADO','EMITIDO'].includes(record.status);
const fields = 'tenant_id=? AND project_id=? AND discipline_id=?';
const cookies = 'Path=/; HttpOnly; SameSite=Strict';
const invalidHash = '00000000000000000000000000000000:'+ '00'.repeat(64);
const dbPath = process.env.GERMATE_DB || path.resolve(__dirname,'germate.sqlite');

class ResponseError extends Error {
  constructor(status,message,code){super(message);this.status=status;this.code=code;}
}
const fail = (status,message,code)=>{throw new ResponseError(status,message,code);};

async function seed(db) {
  await transaction(db,async tx=>{
    for(const [module] of modules)for(const action of Object.values(actions)){
      await tx.prepare('INSERT OR IGNORE INTO permissions VALUES (?,?,?)').run(module+':'+action,module,action);
    }
    for(const [role,label,grants] of roles){
      await tx.prepare('INSERT OR IGNORE INTO roles VALUES (?,?)').run(role,label);
      const defaultScope=['ADMIN_SISTEMA','COORD_ENGENHARIA'].includes(role)?'ALL_DISCIPLINES':'OWN_DISCIPLINE_ONLY';
      await tx.prepare('INSERT OR IGNORE INTO role_scope VALUES (?,?)').run(role,defaultScope);
      if(await tx.prepare('SELECT 1 FROM role_configured WHERE role_id=?').get(role))continue;
      for(const [i,letters] of grants.split(' ').entries()){
        for(const letter of letters.replace('-','')){
          const module=modules[i][0], action=actions[letter], id=module+':'+action;
          await tx.prepare('INSERT OR IGNORE INTO permissions VALUES (?,?,?)').run(id,module,action);
          await tx.prepare('INSERT OR IGNORE INTO role_permissions VALUES (?,?)').run(role,id);
        }
      }
    }
  });
}

async function initDb(file) {
  const conn=new DatabaseSync(file);
  conn.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
  if(!conn.prepare('PRAGMA table_info(records)').all().some(column=>column.name==='created_at'))
    conn.exec("ALTER TABLE records ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
  if(!conn.prepare('PRAGMA table_info(records)').all().some(column=>column.name==='approved_by'))
    conn.exec('ALTER TABLE records ADD COLUMN approved_by TEXT REFERENCES users(id)');
  conn.exec(databaseSchema());
  conn.exec(sqliteDetailTriggers());
  for(const table of ['taxonomy_groups','taxonomy_parts','commodity_codes','ident_codes']){
    if(!conn.prepare('PRAGMA table_info('+table+')').all().some(row=>row.name==='tenant_id'))
      conn.exec('ALTER TABLE '+table+' ADD COLUMN tenant_id TEXT REFERENCES tenants(id)');
  }
  sqliteGovernance(conn);
  const auditColumns=conn.prepare('PRAGMA table_info(audit_logs)').all().map(column=>column.name);
  if(!auditColumns.includes('user_agent'))conn.exec('ALTER TABLE audit_logs ADD COLUMN user_agent TEXT');
  if(!auditColumns.includes('changed_fields'))conn.exec('ALTER TABLE audit_logs ADD COLUMN changed_fields TEXT');
  conn.exec('PRAGMA busy_timeout = 5000');
  let queue=Promise.resolve();
  const db={prepare:conn.prepare.bind(conn),close:()=>conn.close(),transaction(work){
    const next=queue.then(async()=>{
      conn.exec('BEGIN IMMEDIATE');
      try{const result=await work(db);conn.exec('COMMIT');return result;}
      catch(error){conn.exec('ROLLBACK');throw error;}
    });
    queue=next.catch(()=>{});
    return next;
  }};
  await seed(db);
  return db;
}
const transaction=(db,work)=>db.transaction(work);

async function provision(db,account) {
  const {email,registration,name,password,tenant_id,project_id,discipline_id,role_id}=account;
  if (![email,registration,name,password,tenant_id,project_id,discipline_id,role_id].every(v=>typeof v==='string'&&v.trim()) ||
      password.length<12 || password.length>256 || !roles.some(([key])=>key===role_id)) throw Error('Dados da conta, contexto ou senha inválidos.');
  const hash=await hashPassword(password);
  return transaction(db,async tx=>{
    await tx.prepare('INSERT OR IGNORE INTO tenants VALUES (?,?)').run(tenant_id,tenant_id);
    await tx.prepare('INSERT OR IGNORE INTO projects VALUES (?,?,?)').run(project_id,tenant_id,project_id);
    await tx.prepare('INSERT OR IGNORE INTO disciplines VALUES (?,?,?,?)').run(discipline_id,tenant_id,project_id,discipline_id);
    if(discipline_id==='ALL'){
      if(!await tx.prepare("SELECT 1 FROM role_scope WHERE role_id=? AND scope='ALL_DISCIPLINES'").get(role_id))throw Error('Perfil restrito à disciplina.');
      await tx.prepare("UPDATE disciplines SET name='Todas as Disciplinas' WHERE tenant_id=? AND project_id=? AND id='ALL'").run(tenant_id,project_id);
    }
    const existing=await tx.prepare('SELECT id,registration FROM users WHERE lower(email)=lower(?)').get(email);
    if(await tx.prepare('SELECT 1 FROM users WHERE (lower(email)=lower(?) OR lower(registration)=lower(?)) AND id<>?').get(registration,email,existing?.id || ''))
      throw Error('Identificador de acesso já vinculado a outra conta.');
    if(existing && existing.registration.toLowerCase()!==registration.toLowerCase())throw Error('A matrícula diverge da conta existente.');
    const id=existing?.id || randomUUID();
    if(!existing)await tx.prepare('INSERT INTO users(id,email,registration,name,password_hash) VALUES (?,?,?,?,?)').run(id,email,registration,name,hash);
    await tx.prepare('INSERT OR IGNORE INTO user_project_access VALUES (?,?,?,?,?)').run(id,tenant_id,project_id,discipline_id,role_id);
    return id;
  });
}

async function portal(db,claims,user){
  const grants=(module,action)=>checkPermission(module,action)(db,claims);
  const [tenantId,projectId,disciplineId]=context(claims);
  const project=await db.prepare('SELECT id,name FROM projects WHERE tenant_id=? AND id=?').get(tenantId,projectId);
  const discipline=await db.prepare('SELECT id,name FROM disciplines WHERE tenant_id=? AND project_id=? AND id=?').get(tenantId,projectId,disciplineId);
  return {
    user:{id:user.id,name:user.name,email:user.email,employeeCode:user.registration,preferredLang:'PT',mfaVerified:false},
    delegatedApprovalModules:(await db.prepare(`SELECT DISTINCT module FROM approval_delegations
      WHERE tenant_id=? AND project_id=? AND (?='ALL' OR discipline_id=?) AND delegate_id=? AND revoked=0 AND starts_at<=? AND ends_at>?`)
      .all(tenantId,projectId,disciplineId,disciplineId,user.id,new Date().toISOString(),new Date().toISOString())).map(row=>row.module),
    context:{tenantId,project:{...project,code:project.id},discipline:{...discipline,code:discipline.id},
      role:{code:claims.role_id,name:roles.find(([id])=>id===claims.role_id)[1],
        governance:{blockEditAfterApprove:true,enforceSodMrPo:true,auditTrailEnabled:true}}},
    modules:await Promise.all(modules.map(async ([id,label,route])=>{
      const permissions=Object.fromEntries(await Promise.all(Object.entries(actions).map(async ([letter,action])=>[letter==='X'?'export':letter,await grants(id,action)])));
      return {code:codes[id],label,route:route||null,enabled:permissions.R,permissions,
        disciplineScope:claims.discipline_id==='ALL'?'ALL_DISCIPLINES':'OWN_DISCIPLINE_ONLY'};
    }))
  };
}

async function readJson(req){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))fail(415,'Envie JSON.');
  const chunks=[];let length=0;
  for await(const chunk of req){length+=chunk.length;if(length>256*1024)fail(413,'Requisição muito grande.');chunks.push(chunk);}
  let data;
  try{data=JSON.parse(Buffer.concat(chunks));}catch{fail(400,'JSON inválido.');}
  if(!data || typeof data!=='object' || Array.isArray(data))fail(400,'Objeto JSON obrigatório.');
  return data;
}

function serve({db,secret,origin,secure,dataset=loadDataset()}) {
  if(Buffer.byteLength(secret||'')<32)throw Error('Configure GERMATE_JWT_SECRET com pelo menos 32 bytes aleatórios.');
  const originUrl=new URL(origin);
  if(originUrl.origin!==origin || (secure && originUrl.protocol!=='https:') ||
      (!secure && !['127.0.0.1','localhost','[::1]'].includes(originUrl.hostname)))
    throw Error('Configure a origem HTTPS exata. HTTP é limitado ao ambiente local.');
  const limits=new Map();
  function rateLimit(ip){
    const now=Date.now();
    for(const [key,value] of limits)if(value.until<=now)limits.delete(key);
    if(!limits.has(ip)){
      if(limits.size>=10000)fail(429,'Tente novamente em alguns minutos.');
      limits.set(ip,{count:0,until:now+600000});
    }
    if(++limits.get(ip).count>15)fail(429,'Tente novamente em alguns minutos.');
  }
  async function authorize(req, module, action, connection=db){
    const prefix='germate_session=';
    const bearer=req.headers.authorization?.match(/^Bearer ([\w.-]+)$/i)?.[1];
    const token=bearer ?? (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(prefix))?.slice(prefix.length);
    const claims=readSession(token,secret);
    if(!claims)fail(401,'Sessão inválida ou expirada.');
    const session=await connection.prepare('SELECT 1 FROM sessions WHERE id=? AND user_id=? AND '+fields+' AND role_id=? AND expires_at>?')
      .get(claims.jti,claims.sub,...context(claims),claims.role_id,Math.floor(Date.now()/1000));
    const user=await connection.prepare('SELECT id,name,email,registration FROM users WHERE id=? AND enabled=1').get(claims.sub);
      if(!session||!user)fail(401,'Sessão revogada.');
    if(claims.discipline_id==='ALL'&&!await connection.prepare("SELECT 1 FROM role_scope WHERE role_id=? AND scope='ALL_DISCIPLINES'").get(claims.role_id))fail(403,'O perfil exige disciplina específica.');
    if(module&&!(await checkPermission(module,action)(connection,claims)))fail(403,'Permissão insuficiente para este contexto.');
    return {claims,user};
  }
  function json(res,status,data){
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));
  }
  const recordScope=claims=>claims.discipline_id==='ALL'?['tenant_id=? AND project_id=?',[claims.tenant_id,claims.project_id]]:[fields,context(claims)];
  async function lookup(id,module,claims,connection=db){
    const [condition,params]=recordScope(claims);
    const row=await connection.prepare('SELECT * FROM '+fromModule(module)+' WHERE id=? AND module=? AND deleted=0 AND '+condition).get(id,module,...params);
    if(!row)fail(404,'Registro indisponível neste contexto.');
    return row;
  }
  function snapshot(row){return row?{...row,data:JSON.parse(row.data)}:null;}
  async function audit(claims,ip,module,action,id,before,after,connection,userAgent){
    const previous=snapshot(before), next=snapshot(after);
    const changed=nestedDiff(previous,next);
    await connection.prepare(`INSERT INTO audit_logs(user_id,timestamp,ip_address,tenant_id,project_id,discipline_id,module,action,record_id,valor_anterior,valor_novo,user_agent,changed_fields)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(claims.sub,new Date().toISOString(),ip,...context(claims),module,action,id,
      previous?JSON.stringify(previous):null,next?JSON.stringify(next):null,userAgent?.slice(0,512)||null,JSON.stringify(changed));
  }
  function documentInput(body){
    if(typeof body.title!=='string'||!body.title.trim()||body.title.length>200||!body.data||typeof body.data!=='object'||Array.isArray(body.data))
      fail(400,'Informe título e dados do registro.');
    return [body.title.trim(),JSON.stringify(body.data)];
  }
  async function recordRoute(req,res,url,ip){
    const [,module,id,operation]=url.pathname.match(/^\/api\/records\/([a-z]+)(?:\/([a-f0-9-]+)(?:\/(approve|issue|revise))?)?$/)||[];
    if(!roleModules.has(module)||['admin','relatorios'].includes(module))fail(404,'Módulo indisponível.');
    const action=req.method==='GET'&&!operation?'read':req.method==='POST'?(operation==='revise'||!id?'create':operation?'approve':null):
      id&&!operation&&['PATCH','PUT'].includes(req.method)?'update':id&&!operation&&req.method==='DELETE'?'delete':null;
    if(!action)fail(405,'Operação indisponível.');
    const {claims}=await authorize(req,module,action==='approve'?'read':action);
    const storage=fromModule(module);
    if(action==='read'){
      if(id){const row=await lookup(id,module,claims);return json(res,200,{...snapshot(row),...await readDetails(db,row)});}
      const [condition,params]=recordScope(claims);
      const records=await db.prepare('SELECT * FROM '+storage+' WHERE '+condition+' AND module=? AND deleted=0 ORDER BY created_at DESC,id DESC LIMIT 500').all(...params,module);
      return json(res,200,{records:records.map(snapshot)});
    }
    const body=(action==='update'||(action==='create'&&!id))?await readJson(req):null;
    const userAgent=req.headers['user-agent'];
    const record=await transaction(db,async tx=>{
      await authorize(req,module,action==='approve'?'read':action,tx);
      const before=id?await lookup(id,module,claims,tx):null;
      const newId=(action==='create')?randomUUID():id;
      let mr, delegatedBy, financial;
      let verified;
      let payload;
      if(module==='po' && (action==='create' || action==='approve')){
        const mrId=before?.mr_id ?? body?.mr_id;
        if(typeof mrId!=='string')fail(400,'Informe a MR vinculada.');
        mr=await lookup(mrId,'mr',claims,tx);
        if(!approved(mr))fail(409,'A MR vinculada precisa estar aprovada.');
        const historicalApprover= !mr.approved_by && await tx.prepare(
          "SELECT user_id FROM audit_logs WHERE module='mr' AND record_id=? AND action IN ('approve','issue') ORDER BY id DESC LIMIT 1"
        ).get(mr.id);
        const approver=mr.approved_by || historicalApprover?.user_id;
        if(!approver)fail(409,'Não foi possível confirmar quem aprovou a MR vinculada.');
        mr.forbiddenApprovers=[mr.created_by,approver,JSON.parse(mr.data).delegatedBy].filter(Boolean);
        if(mr.forbiddenApprovers.includes(claims.sub)){
          await audit(claims,ip,module,'SOD_BLOCKED',id??mr.id,null,{data:JSON.stringify({mr_id:mr.id,operation:operation||action})},tx,userAgent);
          return null;
        }
      }
      if(action==='approve'){
        const direct=await checkPermission(module,'approve')(tx,claims);
        const candidate={...before,forbiddenApprovers:mr?.forbiddenApprovers};
        const principal=await delegator(tx,claims,candidate,module,checkPermission);
        if(!direct&&!principal)fail(403,'Permissão insuficiente para aprovar.');
        delegatedBy=direct?null:principal;
        if(approved(before))fail(409,'Registro já aprovado ou emitido.');
        if(module==='po'){
          financial=await purchaseStep(tx,before,delegatedBy??claims.sub);
          if(financial.error&&direct&&principal){
            financial=await purchaseStep(tx,before,principal);
            if(!financial.error)delegatedBy=principal;
          }
          if(financial.error)fail(403,financial.error);
          if(!financial.complete){
            await audit(claims,ip,module,'APPROVAL_STEP',id,before,{...before,data:JSON.stringify({
              ...JSON.parse(before.data),financialLevel:financial.level,delegatedBy
            })},tx,userAgent);
            return {...before,approvalPending:true};
          }
        }
      }
      if(module==='calculo' && (action==='approve'||action==='update'||(action==='create'&&!before))){
        if(before&&approved(before))fail(409,'Registro finalizado. Use Nova Revisão.');
        payload=action==='approve'?JSON.parse(before.data):JSON.parse(documentInput(body)[1]);
        verified=verifyCalculation(dataset,payload,claims.sub);
        if(verified.error){
          if(verified.status===422)await audit(claims,ip,module,'CALCULATION_MISMATCH',id??null,before,{data:JSON.stringify({
            operation:operation||action,reason:verified.error,submittedHash:digest(payload),normativeDatasetVersion:dataset.normativeDatasetVersion
          })},tx,userAgent);
          return {verificationError:verified};
        }
      }
      if(action==='create'){
        if(body?.source_id&&typeof body.source_id!=='string')fail(422,'Informe um documento de origem válido.');
        const sourceDocument=body?.source_id&&Object.hasOwn(sourceModules,module)&&module!=='po'?await lookup(body.source_id,sourceModules[module],claims,tx):null;
        const discipline=before?.discipline_id??mr?.discipline_id??sourceDocument?.discipline_id??body?.discipline_id??claims.discipline_id;
        if(discipline==='ALL'||(claims.discipline_id!=='ALL'&&discipline!==claims.discipline_id)||
          !await tx.prepare('SELECT 1 FROM disciplines WHERE tenant_id=? AND project_id=? AND id=?').get(claims.tenant_id,claims.project_id,discipline))
          fail(422,'Selecione a disciplina do registro.');
        if(before && (module==='po'||!protectedModules.has(module)||!approved(before)))fail(409,'Nova revisão exige registro aprovado ou emitido.');
        if(before && await tx.prepare('SELECT 1 FROM '+storage+' WHERE previous_id=?').get(before.id))fail(409,'Já existe revisão desse registro.');
        const [provided,data]=before?[before.title,before.data]:documentInput(body);
        const title=!before&&body.auto_number===true&&Object.hasOwn(prefixes,module)?await nextDocumentTitle(tx,claims,module,discipline):provided;
        const source=before?.source_id??mr?.id??body?.source_id??null;
        if(source&&Object.hasOwn(sourceModules,module)){
          const parent=await lookup(source,sourceModules[module],claims,tx);
          if(parent.discipline_id!==discipline||!approved(parent))fail(409,'Documento de origem indisponível nesta disciplina.');
        }
        const cols='id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,revision,previous_id,mr_id';
        const values=[newId,claims.tenant_id,claims.project_id,discipline,module,title,verified?JSON.stringify(verified.data):data,claims.sub,(before?.revision||0)+1,before?.id||null,mr?.id??null];
        if(storage==='records')await tx.prepare(`INSERT INTO records(${cols}) VALUES (?,?,?,?,?,?,?,'RASCUNHO',?,?,?,?)`).run(...values);
        else{
          await tx.prepare(`INSERT INTO ${storage}(${cols},source_id) VALUES (?,?,?,?,?,?,?,'RASCUNHO',?,?,?,?,?)`).run(...values,source);
          await writeDetails(tx,{id:newId,module,source_id:source,discipline_id:discipline,tenant_id:claims.tenant_id,project_id:claims.project_id},
            verified?.data??JSON.parse(data),dataset,(key,type)=>lookup(key,type,claims,tx),fail);
        }
      }else if(action==='approve'){
        if(module==='mr' && claims.role_id==='COMPRADOR_SUPRIMENTOS'&&!delegatedBy)fail(403,'Aprovação de MR pertence à engenharia.');
        const next=operation==='issue'?'EMITIDO':'APROVADO';
        if(approved(before))fail(409,'Registro já aprovado ou emitido.');
        await tx.prepare('UPDATE '+storage+' SET status=?,approved_by=?,data=? WHERE id=?').run(next,claims.sub,JSON.stringify({...verified?.data??JSON.parse(before.data),...(delegatedBy?{delegatedBy}:{}),...(financial?.level?{financialLevel:financial.level}:{})}),id);
      }else{
        if(protectedModules.has(module)&&approved(before))fail(409,'Registro finalizado. Use Nova Revisão.');
        if(module==='po'&&await tx.prepare('SELECT 1 FROM purchase_approval_steps WHERE purchase_order_id=?').get(id))fail(409,'PO em aprovação. Finalize as alçadas antes de editar.');
        if(action==='delete')await tx.prepare('UPDATE '+storage+' SET deleted=1 WHERE id=?').run(id);
        else{
          const [title,data]=documentInput(body);
          if(storage!=='records')await writeDetails(tx,before,verified?.data??JSON.parse(data),dataset,(key,type)=>lookup(key,type,claims,tx),fail);
          await tx.prepare('UPDATE '+storage+' SET title=?,data=? WHERE id=?').run(title,verified?JSON.stringify(verified.data):data,id);
        }
      }
      const after=await tx.prepare('SELECT * FROM '+storage+' WHERE id=?').get(newId);
      await audit(claims,ip,module,operation||action,newId,before,after,tx,userAgent);
      return after;
    });
    if(record?.verificationError){
      const {status,error}=record.verificationError;
      fail(status,error,status===422?'CALCULATION_MISMATCH':undefined);
    }
    if(!record)fail(403,'Segregação de funções: quem criou ou aprovou a MR não pode criar, aprovar ou emitir a PO vinculada.');
    json(res,action==='create'?201:200,snapshot(record));
  }

  async function login(req,res,ip){
    rateLimit(ip);
    const body=await readJson(req);
    const {identifier,password}=body;
    if(typeof identifier!=='string'||typeof password!=='string'||identifier.length>254||password.length>256)fail(400,'Credenciais inválidas.');
    const user=await db.prepare('SELECT * FROM users WHERE lower(email)=lower(?) OR lower(registration)=lower(?)').get(identifier.trim(),identifier.trim());
    if(!(await verifyPassword(password,user?.password_hash||invalidHash))||!user?.enabled)fail(401,'Credenciais inválidas.');
    const memberships=await db.prepare(`SELECT tenant_id,project_id,discipline_id,role_id FROM user_project_access
      WHERE user_id=? AND (discipline_id<>'ALL' OR role_id IN (SELECT role_id FROM role_scope WHERE scope='ALL_DISCIPLINES')) ORDER BY tenant_id,project_id,discipline_id,role_id`).all(user.id);
    const match=memberships.find(row=>Object.keys(row).every(k=>row[k]===body[k]));
    if(!match){
      if(!memberships.length)fail(403,'A conta não tem contexto ativo.');
      if(['tenant_id','project_id','discipline_id','role_id'].some(k=>body[k]!=null))fail(403,'Contexto indisponível.');
      return json(res,200,{requires_context:true,contexts:memberships});
    }
    const iat=Math.floor(Date.now()/1000), exp=iat+ttl, jti=randomUUID();
    const claims={iss:'germate',aud:'germate-web',sub:user.id,jti,iat,exp,...match};
    await transaction(db,async tx=>{
      await tx.prepare('DELETE FROM sessions WHERE expires_at<=?').run(iat);
      await tx.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?,?)').run(jti,user.id,...context(claims),claims.role_id,exp);
    });
    const token=signSession(claims,secret);
    const profile=await portal(db,claims,user);
    if(body.tokenDelivery==='bearer')return json(res,200,{accessToken:token,expiresIn:ttl,...profile});
    res.setHeader('Set-Cookie','germate_session='+token+'; '+cookies+(secure?'; Secure':'')+(body.remember===true?'; Max-Age='+ttl:''));
    return json(res,200,{expiresIn:ttl,...profile});
  }

  const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png'};
  return http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','SAMEORIGIN');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'");
    const ip=req.socket.remoteAddress||'desconhecido';
    try{
      const url=new URL(req.url,origin);
      if(url.origin!==origin)fail(400,'Origem inválida.');
      const pathname=url.pathname.replace(/^\/api\/v1\/auth\//,'/auth/');
      const apiClient=!req.headers.origin && !req.headers.cookie && (
        (req.method==='POST'&&pathname==='/auth/login') || /^Bearer [\w.-]+$/i.test(req.headers.authorization||''));
      if(!['GET','HEAD'].includes(req.method) && req.headers.origin!==origin && !apiClient)fail(403,'Origem da requisição recusada.');
      if(req.method==='POST'&&pathname==='/auth/login')return await login(req,res,ip);
      if(req.method==='GET'&&pathname==='/auth/session'){
        const {claims,user}=await authorize(req);return json(res,200,await portal(db,claims,user));
      }
      if(req.method==='POST'&&pathname==='/auth/logout'){
        await transaction(db,async tx=>{
          const {claims}=await authorize(req,undefined,undefined,tx);
          await tx.prepare('DELETE FROM sessions WHERE id=?').run(claims.jti);
        });
        res.setHeader('Set-Cookie','germate_session=; '+cookies+(secure?'; Secure':'')+'; Max-Age=0');
        return json(res,200,{ok:true});
      }
      if(req.method==='GET'&&pathname.startsWith('/api/v1/normative/')){
        const part=pathname.slice('/api/v1/normative/'.length);
        if(!Object.hasOwn(sections,part))fail(404,'Base indisponível.');
        const {claims}=await authorize(req);
        const allowed=part==='flanges'?['espec','calculo']:['catalogo','calculo','espec'];
        const grants=await Promise.all(allowed.map(module=>checkPermission(module,'read')(db,claims)));
        if(!grants.some(Boolean))fail(403,'Permissão insuficiente para consultar a base.');
        if(!dataset)fail(503,'Base normativa indisponível.');
        const data=Object.fromEntries(sections[part].map(key=>[key,dataset[key]]));
        return json(res,200,{...data,normativeDatasetVersion:dataset.normativeDatasetVersion});
      }
      if(req.method==='GET'&&pathname==='/api/v1/engineering/approved-calculations'){
        const {claims}=await authorize(req,'espec','create');
        const [condition,params]=recordScope(claims);
        const records=await db.prepare("SELECT id,title,discipline_id FROM calc_memories WHERE "+condition+
          " AND deleted=0 AND status IN ('APROVADO','EMITIDO') AND EXISTS (SELECT 1 FROM calc_memory_diameter_rows r WHERE r.calc_memory_id=calc_memories.id AND r.status='✓ OK') ORDER BY created_at DESC LIMIT 500").all(...params);
        return json(res,200,{records});
      }
      if(req.method==='GET'&&pathname==='/api/v1/engineering/disciplines'){
        const {claims}=await authorize(req);
        const entries=await db.prepare("SELECT id,name FROM disciplines WHERE tenant_id=? AND project_id=? AND id<>'ALL' AND (?='ALL' OR id=?) ORDER BY name")
          .all(claims.tenant_id,claims.project_id,claims.discipline_id,claims.discipline_id);
        return json(res,200,{entries});
      }
      if(pathname.startsWith('/api/records'))return await recordRoute(req,res,url,ip);
      if(pathname==='/api/v1/admin/project-config' && ['GET','PUT'].includes(req.method)){
        const writing=req.method==='PUT';
        const {claims}=await authorize(req,writing?'admin':undefined,writing?'update':undefined);
        const project=[claims.tenant_id,claims.project_id];
        const readSettings=async connection=>{
          const row=await connection.prepare('SELECT settings FROM project_configuration WHERE tenant_id=? AND project_id=?').get(...project);
          return row?.settings??null;
        };
        if(!writing){
          const settings=await readSettings(db);
          return json(res,200,{settings:settings?JSON.parse(settings):null});
        }
        const body=await readJson(req);
        const settings={};
        for(const key of ['client','contract','location']){
          if(typeof body[key]!=='string'||body[key].length>150)fail(400,'Confira os campos do contrato.');
          settings[key]=body[key].trim();
        }
        if(!['BRL','USD','EUR'].includes(body.currency)||!['PT','EN','ES'].includes(body.language)||
          !Number.isFinite(body.tolerance)||body.tolerance<0||body.tolerance>=100||
          !Number.isFinite(body.corrosion)||body.corrosion<0)fail(400,'Confira moeda, idioma, tolerância e corrosão.');
        if(body.masks!=null){
          if(typeof body.masks!=='object'||Array.isArray(body.masks)||Object.entries(body.masks).some(([key,value])=>
            !Object.hasOwn(prefixes,key)||typeof value!=='string'||value.length>60||
            !/^(?:[A-Z0-9_-]|{(?:DISC|SEQ|YEAR)})+$/.test(value)||!value.includes('{SEQ}')))
            fail(422,'Informe máscaras válidas com {SEQ}.');
          settings.masks=body.masks;
        }
        Object.assign(settings,{currency:body.currency,language:body.language,tolerance:body.tolerance,corrosion:body.corrosion});
        const saved=JSON.stringify(settings);
        await transaction(db,async tx=>{
          await authorize(req,'admin','update',tx);
          const before=await readSettings(tx);
          await tx.prepare(`INSERT INTO project_configuration VALUES (?,?,?)
            ON CONFLICT (tenant_id,project_id) DO UPDATE SET settings=excluded.settings`).run(...project,saved);
          await audit(claims,ip,'admin',before?'UPDATE':'CREATE',claims.project_id,before?{data:before}:null,
            {data:saved},tx,req.headers['user-agent']);
        });
        return json(res,200,{settings});
      }
      const catalogEndpoint=pathname.match(/^\/api\/v1\/catalog\/(groups|parts|commodities|idents)(?:\/([a-f0-9-]+))?$/);
      if(catalogEndpoint){
        const [,resource,id]=catalogEndpoint,method=req.method,action={GET:'read',POST:'create',PUT:'update',DELETE:'delete'}[method];
        if(!action||((method==='PUT'||method==='DELETE')!==Boolean(id)))fail(405,'Operação indisponível.');
        const {claims}=await authorize(req,'catalogo',action);
        if(method==='GET')return json(res,200,await catalogResource(db,resource,method,null,null,claims.tenant_id,fail));
        const body=method==='DELETE'?null:await readJson(req);
        const changed=await transaction(db,async tx=>{
          await authorize(req,'catalogo',action,tx);
          const result=await catalogResource(tx,resource,method,id,body,claims.tenant_id,fail);
          const snap=value=>value?{data:JSON.stringify(value)}:null;
          await audit(claims,ip,'catalogo',resource.toUpperCase()+'_'+action.toUpperCase(),result.id,
            snap(result.before),snap(result.after),tx,req.headers['user-agent']);
          return result;
        });
        return json(res,method==='POST'?201:200,changed.after??{id:changed.id});
      }
      const adminEndpoint=pathname.match(/^\/api\/v1\/admin\/(users|projects|wbs|delegations|approval-rules)(?:\/([A-Za-z0-9_-]+))?$/);
      if(adminEndpoint){
        const [,resource,id]=adminEndpoint, method=req.method;
        const action={GET:'read',POST:'create',PUT:'update',DELETE:'delete'}[method];
        if(!action||((method==='PUT'||method==='DELETE')!==Boolean(id)))fail(405,'Operação indisponível.');
        const {claims}=await authorize(req,'admin',action);
        if(claims.role_id!=='ADMIN_SISTEMA')fail(403,'Operação exclusiva do administrador global.');
        if(method==='GET')return json(res,200,{entries:await adminResource(db,claims,resource,method,null,null,fail)});
        const body=method==='DELETE'?null:await readJson(req);
        const changed=await transaction(db,async tx=>{
          await authorize(req,'admin',action,tx);
          const result=await adminResource(tx,claims,resource,method,id,body,fail);
          const snap=value=>value?{data:JSON.stringify(value)}:null;
          await audit(claims,ip,'admin',resource.toUpperCase()+'_'+action.toUpperCase(),result.id,
            snap(result.before),snap(result.after),tx,req.headers['user-agent']);
          return result;
        });
        return json(res,method==='POST'?201:200,changed.after??{id:changed.id});
      }
      if(req.method==='GET'&&pathname==='/api/rbac'){
        const {claims}=await authorize(req,'admin','read');
        const global=claims.role_id==='ADMIN_SISTEMA';
        const counts=global ? await db.prepare('SELECT role_id,CAST(COUNT(DISTINCT user_id) AS INTEGER) count FROM user_project_access GROUP BY role_id').all() :
          await db.prepare('SELECT role_id,CAST(COUNT(DISTINCT user_id) AS INTEGER) count FROM user_project_access WHERE '+fields+' GROUP BY role_id').all(...context(claims));
        return json(res,200,{counts,scope:global?'global':'disciplina',...(await matrix(db))});
      }
      if(req.method==='PUT'&&pathname.startsWith('/api/v1/admin/rbac/')){
        const role=pathname.slice('/api/v1/admin/rbac/'.length), body=await readJson(req);
        const {claims}=await authorize(req,'admin','update');
        if(claims.role_id!=='ADMIN_SISTEMA')fail(403,'Operação exclusiva do administrador global.');
        if(!validMatrix(role,body.grants,body.scope))fail(422,'Confira as permissões e o escopo do perfil.');
        const saved=await transaction(db,async tx=>{
          await authorize(req,'admin','update',tx);
          const before=await matrix(tx);
          await tx.prepare('DELETE FROM role_permissions WHERE role_id=?').run(role);
          for(const id of body.grants)await tx.prepare('INSERT INTO role_permissions VALUES (?,?)').run(role,id);
          await tx.prepare('UPDATE role_scope SET scope=? WHERE role_id=?').run(body.scope,role);
          await tx.prepare('INSERT OR IGNORE INTO role_configured VALUES (?)').run(role);
          if(body.scope==='OWN_DISCIPLINE_ONLY')await tx.prepare("DELETE FROM sessions WHERE role_id=? AND discipline_id='ALL'").run(role);
          const next=await matrix(tx);
          const snapshot=config=>({data:JSON.stringify({grants:config.grants.filter(g=>g.role_id===role),scope:config.scopes.find(r=>r.role_id===role)?.scope})});
          await audit(claims,ip,'admin','RBAC_UPDATE',role,snapshot(before),snapshot(next),tx,req.headers['user-agent']);
          return next;
        });
        return json(res,200,saved);
      }
      if(req.method==='GET'&&pathname==='/api/team'){
        const {claims}=await authorize(req,'admin','read');
        const team=await db.prepare(`SELECT u.id,u.name,u.registration,a.role_id FROM user_project_access a
          JOIN users u ON u.id=a.user_id WHERE a.tenant_id=? AND a.project_id=? AND a.discipline_id=? AND u.enabled=1
          ORDER BY u.name,a.role_id`).all(...context(claims));
        return json(res,200,{team});
      }
      if(req.method==='GET'&&pathname==='/api/audit'){
        const {claims}=await authorize(req,'admin','read');
        if(!['ADMIN_SISTEMA','COORD_ENGENHARIA'].includes(claims.role_id))fail(403,'Permissão insuficiente para consultar a trilha.');
        const logs=claims.role_id==='ADMIN_SISTEMA'?await db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500').all():
          await db.prepare('SELECT * FROM audit_logs WHERE tenant_id=? AND project_id=? ORDER BY id DESC LIMIT 500').all(claims.tenant_id,claims.project_id);
        return json(res,200,{logs});
      }
      if(!['GET','HEAD'].includes(req.method)||!/^\/[a-z0-9_.-]*$/.test(pathname))fail(404,'Recurso indisponível.');
      const file=pathname==='/'?'login.html':pathname.slice(1);
      if(file==='session.js')return res.writeHead(200,{'Content-Type':types['.js']}).end('window.germateServer = true;');
      if(file==='rbac.html')await authorize(req,'admin','read');
      if(file==='pressao.html'){
        const {claims}=await authorize(req);
        if(!await checkPermission('espec','read')(db,claims)&&!await checkPermission('calculo','read')(db,claims))fail(403,'Permissão insuficiente.');
      }
      if(file==='index.html'){
        try{await authorize(req);}catch(error){
          if(error.status!==401)throw error;
          res.writeHead(303,{Location:'/login.html'});return res.end();
        }
      }
      const type=types[path.extname(file)], target=path.join(site,file);
      if(!type||!fs.existsSync(target)||!fs.statSync(target).isFile())fail(404,'Recurso indisponível.');
      res.writeHead(200,{'Content-Type':type});
      if(req.method==='HEAD')return res.end();
      if(file==='pressao.html'){
        // The public prototype stores catalogue drafts locally. Corporate users read the reference tables.
        const html=fs.readFileSync(target,'utf8');
        return res.end(html.replace('let writable = true;','let writable = false;')
          .replace('const saved = localStorage.getItem(key);','const saved = null;')
          .replace('As alterações são salvas neste navegador.','Catálogo de referência para consulta.'));
      }
      fs.createReadStream(target).pipe(res);
    }catch(error){
      if(error instanceof ResponseError)return json(res,error.status,{error:error.message,code:error.code});
      if(error.errstr?.includes('constraint')||['23503','23505','40001'].includes(error.meta?.code)||error.code==='P2034')
        return json(res,409,{error:'O registro está vinculado a outro cadastro ou sofreu uma alteração concorrente.'});
      console.error(error);json(res,500,{error:'Falha interna.'});
    }
  });
}
async function main(){
  let db;
  if(process.env.DATABASE_URL){
    const {PrismaClient}=require('@prisma/client');
    const {postgresDatabase}=require('./postgres.cjs');
    const client=new PrismaClient();
    db=postgresDatabase(client);db.close=()=>client.$disconnect();
    await seed(db);
  }else{
    if(process.env.GERMATE_DEV!=='1')throw Error('Configure DATABASE_URL ou use GERMATE_DEV=1 para SQLite local.');
    db=await initDb(dbPath);
  }
  if(process.argv[2]==='provision'){
    (async()=>{const chunks=[];for await(const chunk of process.stdin)chunks.push(chunk);console.log(await provision(db,JSON.parse(Buffer.concat(chunks))));})().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>db.close());
  }else{
    const development=process.env.GERMATE_DEV==='1';
    const origin=process.env.GERMATE_ORIGIN||(development?'http://127.0.0.1:3000':'');
    const server=serve({db,secret:process.env.GERMATE_JWT_SECRET,origin,secure:!development});
    server.listen(Number(process.env.PORT||3000),'127.0.0.1',()=>console.log('GERMATE: '+origin));
  }
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={initDb,provision,serve,seed};
