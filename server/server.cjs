const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const site = ['../site','../dist'].map(p=>path.resolve(__dirname,p)).find(p=>fs.existsSync(path.join(p,'rbac-policy.js')));
const {modules,roles,actions,codes} = require(path.join(site,'rbac-policy.js'));
const {hashPassword,verifyPassword,signSession,readSession,checkPermission,context,ttl} = require('./auth.cjs');
const protectedModules = new Set(['calculo','espec','bom','mr']);
const roleModules = new Map(modules.map(([id])=>[id,new Set(Object.values(actions))]));
const approved = record => ['APROVADO','EMITIDO'].includes(record.status);
const fields = 'tenant_id=? AND project_id=? AND discipline_id=?';
const cookies = 'Path=/; HttpOnly; SameSite=Strict';
const invalidHash = '00000000000000000000000000000000:'+ '00'.repeat(64);
const dbPath = process.env.GERMATE_DB || path.resolve(__dirname,'germate.sqlite');

class ResponseError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
const fail = (status,message)=>{throw new ResponseError(status,message);};

async function seed(db) {
  await transaction(db,async tx=>{
    for(const [role,label,grants] of roles){
      await tx.prepare('INSERT OR IGNORE INTO roles VALUES (?,?)').run(role,label);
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
    context:{tenantId,project:{...project,code:project.id},discipline:{...discipline,code:discipline.id},
      role:{code:claims.role_id,name:roles.find(([id])=>id===claims.role_id)[1],
        governance:{blockEditAfterApprove:true,enforceSodMrPo:true,auditTrailEnabled:true}}},
    modules:await Promise.all(modules.map(async ([id,label,route])=>{
      const permissions=Object.fromEntries(await Promise.all(Object.entries(actions).map(async ([letter,action])=>[letter==='X'?'export':letter,await grants(id,action)])));
      return {code:codes[id],label,route:route||null,enabled:permissions.R,permissions,
        disciplineScope:'OWN_DISCIPLINE_ONLY'};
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

function serve({db,secret,origin,secure}) {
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
    if(module&&!(await checkPermission(module,action)(connection,claims)))fail(403,'Permissão insuficiente para este contexto.');
    return {claims,user};
  }
  function json(res,status,data){
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));
  }
  async function lookup(id,module,claims,connection=db){
    const row=await connection.prepare('SELECT * FROM records WHERE id=? AND module=? AND deleted=0 AND '+fields).get(id,module,...context(claims));
    if(!row)fail(404,'Registro indisponível neste contexto.');
    return row;
  }
  function snapshot(row){return row?{...row,data:JSON.parse(row.data)}:null;}
  async function audit(claims,ip,module,action,id,before,after,connection){
    await connection.prepare(`INSERT INTO audit_logs(user_id,timestamp,ip_address,tenant_id,project_id,discipline_id,module,action,record_id,valor_anterior,valor_novo)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(claims.sub,new Date().toISOString(),ip,...context(claims),module,action,id,
      before?JSON.stringify(snapshot(before)):null,after?JSON.stringify(snapshot(after)):null);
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
      id&&!operation&&req.method==='PATCH'?'update':id&&!operation&&req.method==='DELETE'?'delete':null;
    if(!action)fail(405,'Operação indisponível.');
    const {claims}=await authorize(req,module,action);
    if(action==='read'){
      if(id)return json(res,200,snapshot(await lookup(id,module,claims)));
      const records=await db.prepare('SELECT * FROM records WHERE '+fields+' AND module=? AND deleted=0 ORDER BY created_at DESC,id DESC LIMIT 500').all(...context(claims),module);
      return json(res,200,{records:records.map(snapshot)});
    }
    const body=(action==='update'||(action==='create'&&!id))?await readJson(req):null;
    const record=await transaction(db,async tx=>{
      await authorize(req,module,action,tx);
      const before=id?await lookup(id,module,claims,tx):null;
      const newId=(action==='create')?randomUUID():id;
      if(action==='create'){
        if(before && (!protectedModules.has(module)||!approved(before)))fail(409,'Nova revisão exige registro aprovado ou emitido.');
        if(before && await tx.prepare('SELECT 1 FROM records WHERE previous_id=?').get(before.id))fail(409,'Já existe revisão desse registro.');
        const [title,data]=before?[before.title,before.data]:documentInput(body);
        let mrId=null;
        if(module==='po'){
          if(typeof body.mr_id!=='string')fail(400,'Informe a MR vinculada.');
          const mr=await lookup(body.mr_id,'mr',claims,tx);
          if(!approved(mr))fail(409,'A MR vinculada precisa estar aprovada.');
          mrId=mr.id;
        }
        await tx.prepare(`INSERT INTO records(id,tenant_id,project_id,discipline_id,module,title,data,status,created_by,revision,previous_id,mr_id)
          VALUES (?,?,?,?,?,?,?,'RASCUNHO',?,?,?,?)`).run(newId,...context(claims),module,title,data,claims.sub,(before?.revision||0)+1,before?.id||null,mrId);
      }else if(action==='approve'){
        if(module==='po'){
          const mr=await lookup(before.mr_id,'mr',claims,tx);
          if(mr.created_by===claims.sub)fail(403,'Segregação de funções: o criador da MR não pode aprovar ou emitir a PO.');
        }
        if(module==='mr' && claims.role_id==='COMPRADOR_SUPRIMENTOS')fail(403,'Aprovação de MR pertence à engenharia.');
        const next=operation==='issue'?'EMITIDO':'APROVADO';
        if(approved(before))fail(409,'Registro já aprovado ou emitido.');
        await tx.prepare('UPDATE records SET status=? WHERE id=?').run(next,id);
      }else{
        if(protectedModules.has(module)&&approved(before))fail(409,'Registro finalizado. Use Nova Revisão.');
        if(action==='delete')await tx.prepare('UPDATE records SET deleted=1 WHERE id=?').run(id);
        else await tx.prepare('UPDATE records SET title=?,data=? WHERE id=?').run(...documentInput(body),id);
      }
      const after=await tx.prepare('SELECT * FROM records WHERE id=?').get(newId);
      await audit(claims,ip,module,operation||action,newId,before,after,tx);
      return after;
    });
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
      WHERE user_id=? ORDER BY tenant_id,project_id,discipline_id,role_id`).all(user.id);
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
      if(pathname.startsWith('/api/records'))return await recordRoute(req,res,url,ip);
      if(req.method==='GET'&&pathname==='/api/rbac'){
        const {claims}=await authorize(req,'admin','read');
        const global=claims.role_id==='ADMIN_SISTEMA';
        const counts=global ? await db.prepare('SELECT role_id,CAST(COUNT(DISTINCT user_id) AS INTEGER) count FROM user_project_access GROUP BY role_id').all() :
          await db.prepare('SELECT role_id,CAST(COUNT(DISTINCT user_id) AS INTEGER) count FROM user_project_access WHERE '+fields+' GROUP BY role_id').all(...context(claims));
        return json(res,200,{counts,scope:global?'global':'disciplina'});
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
        if(claims.role_id!=='ADMIN_SISTEMA')fail(403,'A trilha de auditoria exige administração global.');
        return json(res,200,{logs:await db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500').all()});
      }
      if(!['GET','HEAD'].includes(req.method)||!/^\/[a-z0-9_.-]*$/.test(pathname))fail(404,'Recurso indisponível.');
      const file=pathname==='/'?'login.html':pathname.slice(1);
      if(file==='session.js')return res.writeHead(200,{'Content-Type':types['.js']}).end('window.germateServer = true;');
      if(file==='rbac.html')await authorize(req,'admin','read');
      if(file==='pressao.html')await authorize(req,'espec','read');
      if(file==='pressao-dados.js')await authorize(req,'espec','read');
      if(file==='index.html'){
        try{await authorize(req);}catch(error){
          if(error.status!==401)throw error;
          res.writeHead(303,{Location:'/login.html'});return res.end();
        }
      }
      if(file==='dados.js')await authorize(req);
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
      if(error instanceof ResponseError)return json(res,error.status,{error:error.message});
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
module.exports={initDb,provision,serve};
