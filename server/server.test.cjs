const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {initDb,provision,serve,seed}=require('./server.cjs');
const {readSession,signSession}=require('./auth.cjs');

const dataset=require('./engineering-fixture.cjs');
const {calculateEngineering}=require('../shared/engineeringCalculators.ts');

test('login, isolamento, aprovação, revisão, MR/PO, auditoria e revogação',async()=>{
  let db;
  if(process.env.GERMATE_TEST_POSTGRES==='1'){
    const client=new (require('@prisma/client').PrismaClient)();
    db=require('./postgres.cjs').postgresDatabase(client);
    db.close=()=>client.$disconnect();
    await seed(db);
  }else db=await initDb(':memory:');
  const password=randomBytes(24).toString('hex'), secret=randomBytes(32).toString('hex');
  const socket=require('node:net').createServer();
  await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  const origin='http://127.0.0.1:'+port;
  const server=serve({db,secret,origin,secure:false,dataset});
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
  const p={tenant_id:'T1',project_id:'P1',discipline_id:'TUB'};
  const other={...p,tenant_id:'T2'};
  const civil={...p,discipline_id:'CIV'};
  const engineer={email:'eng@example.test',registration:'ENG-1',name:'Engenharia',password,...p,role_id:'ENG_PROJETISTA'};
  const coord={...engineer,role_id:'COORD_ENGENHARIA'};
  const buyer={...engineer,role_id:'COMPRADOR_SUPRIMENTOS'};
  const peer={...buyer,email:'buyer@example.test',registration:'BUY-2',name:'Comprador'};
  const auditor={...engineer,email:'audit@example.test',registration:'AUD-1',name:'Auditoria',role_id:'AUDITOR_LEITURA'};
  const admin={...engineer,email:'admin@example.test',registration:'ADM-1',name:'Admin',role_id:'ADMIN_SISTEMA'};
  async function api(url,method='GET',cookie,body,withOrigin=true){
    const headers={};
    if(cookie)headers.Cookie=cookie;
    if(withOrigin && method!=='GET')headers.Origin=origin;
    if(body)headers['Content-Type']='application/json';
    const res=await fetch(origin+url,{method,headers,body:body?JSON.stringify(body):undefined});
    return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0],headers:res.headers};
  }
  async function login(account,scope=account){
    const r=await api('/api/v1/auth/login','POST',null,{identifier:account.registration,password,
      tenant_id:scope.tenant_id,project_id:scope.project_id,discipline_id:scope.discipline_id,role_id:account.role_id});
    assert.equal(r.status,200,JSON.stringify(r.body));assert.ok(r.cookie);return r;
  }
  const document={title:'Registro de teste',data:{wall:8}};
  const inputs={material:0,p:4,unit:'kgf/cm²',temperature:150,c:1,tol:12.5,w:1,batch:['1/2 (15)']};
  const calc={title:'Memória de teste',data:{module:'b313',inputs,results:calculateEngineering(dataset,'b313',inputs),normativeDatasetVersion:dataset.normativeDatasetVersion}};
  try{
    for(const u of [engineer,coord,buyer,peer,auditor,admin,{...engineer,...civil},{...engineer,...other}])await provision(db,u);
    assert.equal((await fetch(origin+'/index.html',{redirect:'manual'})).status,303);
    assert.equal((await api('/api/v1/auth/login','POST',null,{identifier:engineer.email,password:'incorreta'})).status,401);
    const contexts=await api('/api/v1/auth/login','POST',null,{identifier:engineer.email,password});
    assert.equal(contexts.body.contexts.length,5);assert.equal(contexts.cookie,undefined);
    assert.equal((await api('/api/v1/auth/login','POST',null,{identifier:auditor.email,password,...other,role_id:auditor.role_id})).status,403);
    await provision(db,{...admin,discipline_id:'ALL'});
    const eng=await login(engineer), lead=await login(coord), buy=await login(buyer), viewer=await login(auditor), root=await login(admin);
    assert.equal(eng.body.modules.length,10);
    assert.equal(eng.body.modules.find(m=>m.code==='CALCULO').permissions.A,false);
    assert.equal(lead.body.modules.find(m=>m.code==='CALCULO').permissions.export,true);
    assert.equal(eng.body.context.role.code,'ENG_PROJETISTA');
    assert.equal(eng.body.expiresIn,28800);assert.equal(eng.body.user.mfaVerified,false);
    assert.equal(eng.body.accessToken,undefined);
    const all=await login(admin,{...p,discipline_id:'ALL'});
    assert.equal(all.body.context.discipline.name,'Todas as Disciplinas');
    assert.equal(all.body.modules.find(m=>m.code==='CALCULO').disciplineScope,'ALL_DISCIPLINES');
    const apiAdmin='/api/v1/admin/';
    const user=await api(apiAdmin+'users','POST',root.cookie,{name:'Usuária teste',email:'nova@example.test',registration:'NOVA-1',
      password,professional_registry:'CREA 123',bindings:[{project_id:p.project_id,discipline_id:p.discipline_id,role_id:'ENG_PROJETISTA'}]});
    assert.equal(user.status,201,JSON.stringify(user.body));
    assert.equal(user.body.professional_registry,'CREA 123');
    assert.equal(Object.hasOwn(user.body,'password_hash'),false);
    assert.equal((await api(apiAdmin+'users','GET',lead.cookie)).status,403);
    const proj=await api(apiAdmin+'projects','POST',root.cookie,{id:'P-NOVO',name:'Projeto novo',disciplines:[{id:'MEC',name:'Mecânica'}]});
    assert.equal(proj.status,201,JSON.stringify(proj.body));
    const rules='/api/v1/admin/approval-rules';
    const rbac=await api('/api/rbac','GET',root.cookie);
    const grants=rbac.body.grants.filter(row=>row.role_id==='ENG_PROJETISTA').map(row=>row.module+':'+row.action);
    assert.equal((await api(apiAdmin+'rbac/ENG_PROJETISTA','PUT',lead.cookie,{grants,scope:'ALL_DISCIPLINES'})).status,403);
    assert.equal((await api(apiAdmin+'rbac/ENG_PROJETISTA','PUT',root.cookie,{grants,scope:'ALL_DISCIPLINES'})).status,200);
    assert.equal((await api(apiAdmin+'rbac/ENG_PROJETISTA','PUT',root.cookie,{grants,scope:'OWN_DISCIPLINE_ONLY'})).status,200);
    const config='/api/v1/admin/project-config';
    const settings={client:'Cliente A',contract:'C-001',location:'Unidade A',currency:'BRL',language:'PT',tolerance:10,corrosion:2};
    assert.equal((await api(config,'PUT',lead.cookie,settings)).status,403);
    assert.equal((await api(config,'PUT',root.cookie,{...settings,tolerance:100})).status,400);
    assert.deepEqual((await api(config,'PUT',root.cookie,settings)).body,{settings});
    assert.deepEqual((await api(config,'GET',eng.cookie)).body,{settings});
    const machine=await api('/api/v1/auth/login','POST',null,{identifier:admin.email,password,...p,
      role_id:admin.role_id,tokenDelivery:'bearer'},false);
    assert.equal(machine.status,200);assert.ok(machine.body.accessToken);assert.equal(machine.cookie,undefined);
    const machineSession=await fetch(origin+'/api/v1/auth/session',{headers:{Authorization:'Bearer '+machine.body.accessToken}});
    assert.equal(machineSession.status,200);
    assert.match(eng.headers.get('set-cookie'),/HttpOnly.*SameSite=Strict/);
    const jwt=eng.cookie.split('=')[1], claims=readSession(jwt,secret);
    assert.equal(claims.discipline_id,'TUB');
    assert.equal((await api('/auth/session','GET','germate_session='+signSession({...claims,discipline_id:'CIV'},secret))).status,401);
    assert.equal((await api('/api/records/calculo','POST',eng.cookie,document,false)).status,403);
    assert.equal((await api('/api/v1/normative/schedules')).status,401);
    assert.equal((await api('/api/v1/normative/schedules','GET',eng.cookie)).body.dimensions.length,2);
    assert.equal((await fetch(origin+'/dados.js',{headers:{Cookie:eng.cookie}})).status,404);
    assert.equal((await fetch(origin+'/private/normative-v11.json',{headers:{Cookie:eng.cookie}})).status,404);
    const altered=structuredClone(calc);
    altered.data.results.rows[0].pressureWall+=0.01;
    const mismatch=await api('/api/records/calculo','POST',eng.cookie,altered);
    assert.equal(mismatch.status,422);assert.equal(mismatch.body.code,'CALCULATION_MISMATCH');
    const draft=await api('/api/records/calculo','POST',eng.cookie,calc);
    assert.equal(draft.status,201,JSON.stringify(draft.body));
    const record='/api/records/calculo/'+draft.body.id;
    assert.equal((await api(record,'GET',(await login(engineer,civil)).cookie)).status,404);
    const otherSession=await login(engineer,other);
    assert.equal((await api(record,'GET',otherSession.cookie)).status,404);
    assert.deepEqual((await api(config,'GET',otherSession.cookie)).body,{settings:null});
    assert.equal((await api('/api/records/calculo','POST',viewer.cookie,document)).status,403);
    assert.equal((await api(record+'/approve','POST',eng.cookie)).status,403);
    assert.equal((await api(record,'GET',all.cookie)).status,200);
    const delegate=await login({registration:'NOVA-1',...p,role_id:'ENG_PROJETISTA'});
    const delegated=await api('/api/records/calculo','POST',eng.cookie,calc);
    const now=Date.now();
    const grant=await api(apiAdmin+'delegations','POST',root.cookie,{principal_id:lead.body.user.id,delegate_id:delegate.body.user.id,
      discipline_id:'TUB',module:'calculo',starts_at:new Date(now-60000).toISOString(),ends_at:new Date(now+60000).toISOString()});
    assert.equal(grant.status,201,JSON.stringify(grant.body));
    const delegatedApproval=await api('/api/records/calculo/'+delegated.body.id+'/approve','POST',delegate.cookie);
    assert.equal(delegatedApproval.body.data.delegatedBy,lead.body.user.id);
    assert.equal((await api(apiAdmin+'delegations/'+grant.body.id,'DELETE',root.cookie)).status,200);
    const corrupted=await api('/api/records/calculo','POST',eng.cookie,calc);
    await db.prepare('UPDATE calc_memories SET data=? WHERE id=?').run(JSON.stringify(altered.data),corrupted.body.id);
    const refused=await api('/api/records/calculo/'+corrupted.body.id+'/approve','POST',lead.cookie);
    assert.equal(refused.status,422);assert.equal(refused.body.code,'CALCULATION_MISMATCH');
    const updated={...calc,data:{...calc.data,inputs:{...inputs,c:1.01}}};
    updated.data.results=calculateEngineering(dataset,'b313',updated.data.inputs);
    assert.equal((await api(record,'PUT',eng.cookie,updated)).status,200);
    const approval=await api(record+'/approve','POST',lead.cookie);
    assert.equal(approval.body.status,'APROVADO');
    assert.equal(approval.body.data.verifiedBy,lead.body.user.id);
    assert.match(approval.body.data.calculationHash,/^[a-f0-9]{64}$/);
    await assert.rejects(async()=>db.prepare('UPDATE calc_memory_diameter_rows SET wall_mm=1 WHERE calc_memory_id=?').run(draft.body.id),/approved_record_immutable/);
    assert.equal((await api(record,'PATCH',root.cookie,document)).status,409);
    assert.equal((await api(record,'DELETE',root.cookie)).status,409);
    const rev=await api(record+'/revise','POST',eng.cookie);
    assert.equal(rev.body.previous_id,draft.body.id);assert.equal(rev.body.revision,2);
    assert.equal((await api(record+'/revise','POST',eng.cookie)).status,409);
    const commodity=(await api('/api/v1/catalog/commodities','POST',root.cookie,{code:'TUBO'})).body;
    const ident=(await api('/api/v1/catalog/idents','POST',root.cookie,{code:'TUBO-1',commodity_id:commodity.id})).body;
    assert.ok(ident.id);
    assert.equal((await api('/api/v1/catalog/idents','GET',otherSession.cookie)).body.entries.length,0);
    const wbs=await api(apiAdmin+'wbs','POST',root.cookie,{name:'Planta'});
    assert.equal(wbs.status,201,JSON.stringify(wbs.body));
    const spec=await api('/api/records/espec','POST',eng.cookie,{...document,source_id:draft.body.id,
      data:{items:[{commodity_id:commodity.id,ident_id:ident.id,dn_min:15,dn_max:15}]}});
    assert.equal(spec.status,201,JSON.stringify(spec.body));
    const specUrl='/api/records/espec/'+spec.body.id;
    assert.equal((await api(specUrl+'/approve','POST',lead.cookie)).status,200);
    const specDetail=await api(specUrl,'GET',eng.cookie);
    assert.equal(specDetail.body.walls[0].calc_memory_id,draft.body.id);
    const bom=await api('/api/records/bom','POST',eng.cookie,{...document,source_id:spec.body.id,
      data:{items:[{wbs_id:wbs.body.id,ident_id:ident.id,quantity:4}]}});
    assert.equal(bom.status,201,JSON.stringify(bom.body));
    assert.equal((await api('/api/records/bom/'+bom.body.id+'/approve','POST',lead.cookie)).status,200);
    const mr=await api('/api/records/mr','POST',eng.cookie,{...document,source_id:bom.body.id,data:{items:[{source_line:1,quantity:4}]}});
    assert.equal(mr.status,201,JSON.stringify(mr.body));
    const approvedMr=await api('/api/records/mr/'+mr.body.id+'/approve','POST',root.cookie);
    assert.equal(approvedMr.status,200);
    assert.equal(approvedMr.body.approved_by,root.body.user.id);
    assert.equal((await api('/api/records/po','POST',buy.cookie,{...document,mr_id:mr.body.id,data:{items:[{source_line:1,quantity:4,unit_price_minor:1000}]}})).status,403);
    assert.equal((await api('/api/records/po','POST',root.cookie,{...document,mr_id:mr.body.id,data:{items:[{source_line:1,quantity:4,unit_price_minor:1000}]}})).status,403);
    const peerSession=await login(peer);
    const po=await api('/api/records/po','POST',peerSession.cookie,{...document,mr_id:mr.body.id,data:{items:[{source_line:1,quantity:4,unit_price_minor:1000}]}});
    assert.equal(po.status,201);
    assert.equal((await api('/api/records/po/'+po.body.id+'/approve','POST',buy.cookie)).status,403);
    assert.equal((await api('/api/records/po/'+po.body.id+'/issue','POST',root.cookie)).status,403);
    const secondary={...buyer,registration:'SUP-3',email:'s3@example.test',name:'Suprimentos 3'};
    await provision(db,secondary);
    const second=await login(secondary);
    for(const [level,user] of [[1,peerSession.body.user.id],[2,second.body.user.id]]){
      const rule=await api(rules,'POST',root.cookie,{level,minimum_minor:0,maximum_minor:null,approver_id:user});
      assert.equal(rule.status,201,JSON.stringify(rule.body));
    }
    const poUrl='/api/records/po/'+po.body.id;
    assert.equal((await api(poUrl+'/issue','POST',second.cookie)).status,403);
    assert.equal((await api(poUrl+'/approve','POST',peerSession.cookie)).body.approvalPending,true);
    assert.equal((await api(poUrl+'/issue','POST',second.cookie)).body.status,'EMITIDO');
    assert.equal((await api('/api/audit','GET',viewer.cookie)).status,403);
    assert.ok((await api('/api/audit','GET',lead.cookie)).body.logs.every(row=>row.tenant_id==='T1'&&row.project_id==='P1'));
    const audit=await api('/api/audit','GET',root.cookie);
    assert.ok(audit.body.logs.some(l=>l.action==='approve'&&l.valor_anterior&&l.valor_novo&&l.ip_address));
    assert.equal(audit.body.logs.filter(l=>l.action==='SOD_BLOCKED').length,4);
    assert.ok(audit.body.logs.some(l=>l.action==='approve' && l.user_agent && JSON.parse(l.changed_fields).includes('/status')));
    assert.ok(audit.body.logs.some(l=>l.action==='update' && JSON.parse(l.changed_fields).includes('/data/inputs/c')));
    assert.equal(audit.body.logs.filter(l=>l.action==='CALCULATION_MISMATCH').length,2);
    for(const query of ['DELETE FROM audit_logs','UPDATE audit_logs SET ip_address=ip_address'])
      await assert.rejects(async()=>db.prepare(query).run(),/audit_append_only|audit_log_immutable/);
    assert.equal((await api('/api/team','GET',lead.cookie)).status,200);
    assert.equal((await api('/api/team','GET',viewer.cookie)).status,403);
    assert.equal((await api('/api/v1/auth/logout','POST',eng.cookie)).status,200);
    assert.equal((await api('/auth/session','GET',eng.cookie)).status,401);
  }finally{await new Promise(resolve=>server.close(resolve));await db.close();}
});
