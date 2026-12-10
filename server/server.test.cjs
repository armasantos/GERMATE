const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {initDb,provision,serve}=require('./server.cjs');
const {readSession,signSession}=require('./auth.cjs');

test('login, isolamento, aprovação, revisão, MR/PO, auditoria e revogação',async()=>{
  const db=await initDb(':memory:');
  const password=randomBytes(24).toString('hex'), secret=randomBytes(32).toString('hex');
  const socket=require('node:net').createServer();
  await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  const origin='http://127.0.0.1:'+port;
  const server=serve({db,secret,origin,secure:false});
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
  const document={title:'Memória de teste',data:{wall:8}};
  try{
    for(const u of [engineer,coord,buyer,peer,auditor,admin,{...engineer,...civil},{...engineer,...other}])await provision(db,u);
    assert.equal((await fetch(origin+'/index.html',{redirect:'manual'})).status,303);
    assert.equal((await api('/api/v1/auth/login','POST',null,{identifier:engineer.email,password:'incorreta'})).status,401);
    const contexts=await api('/api/v1/auth/login','POST',null,{identifier:engineer.email,password});
    assert.equal(contexts.body.contexts.length,5);assert.equal(contexts.cookie,undefined);
    assert.equal((await api('/api/v1/auth/login','POST',null,{identifier:auditor.email,password,...other,role_id:auditor.role_id})).status,403);
    const eng=await login(engineer), lead=await login(coord), buy=await login(buyer), viewer=await login(auditor), root=await login(admin);
    assert.equal(eng.body.modules.length,10);
    assert.equal(eng.body.modules.find(m=>m.code==='CALCULO').permissions.A,false);
    assert.equal(lead.body.modules.find(m=>m.code==='CALCULO').permissions.export,true);
    assert.equal(eng.body.context.role.code,'ENG_PROJETISTA');
    assert.equal(eng.body.expiresIn,28800);assert.equal(eng.body.user.mfaVerified,false);
    assert.equal(eng.body.accessToken,undefined);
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
    const draft=await api('/api/records/calculo','POST',eng.cookie,document);
    assert.equal(draft.status,201,JSON.stringify(draft.body));
    const record='/api/records/calculo/'+draft.body.id;
    assert.equal((await api(record,'GET',(await login(engineer,civil)).cookie)).status,404);
    const otherSession=await login(engineer,other);
    assert.equal((await api(record,'GET',otherSession.cookie)).status,404);
    assert.deepEqual((await api(config,'GET',otherSession.cookie)).body,{settings:null});
    assert.equal((await api('/api/records/calculo','POST',viewer.cookie,document)).status,403);
    assert.equal((await api(record+'/approve','POST',eng.cookie)).status,403);
    assert.equal((await api(record+'/approve','POST',lead.cookie)).body.status,'APROVADO');
    assert.equal((await api(record,'PATCH',root.cookie,document)).status,409);
    assert.equal((await api(record,'DELETE',root.cookie)).status,409);
    const rev=await api(record+'/revise','POST',eng.cookie);
    assert.equal(rev.body.previous_id,draft.body.id);assert.equal(rev.body.revision,2);
    assert.equal((await api(record+'/revise','POST',eng.cookie)).status,409);
    const mr=await api('/api/records/mr','POST',eng.cookie,document);
    const approvedMr=await api('/api/records/mr/'+mr.body.id+'/approve','POST',root.cookie);
    assert.equal(approvedMr.status,200);
    assert.equal(approvedMr.body.approved_by,root.body.user.id);
    assert.equal((await api('/api/records/po','POST',buy.cookie,{...document,mr_id:mr.body.id})).status,403);
    assert.equal((await api('/api/records/po','POST',root.cookie,{...document,mr_id:mr.body.id})).status,403);
    const peerSession=await login(peer);
    const po=await api('/api/records/po','POST',peerSession.cookie,{...document,mr_id:mr.body.id});
    assert.equal(po.status,201);
    assert.equal((await api('/api/records/po/'+po.body.id+'/approve','POST',buy.cookie)).status,403);
    assert.equal((await api('/api/records/po/'+po.body.id+'/issue','POST',root.cookie)).status,403);
    assert.equal((await api('/api/records/po/'+po.body.id+'/issue','POST',peerSession.cookie)).body.status,'EMITIDO');
    assert.equal((await api('/api/audit','GET',lead.cookie)).status,403);
    const audit=await api('/api/audit','GET',root.cookie);
    assert.ok(audit.body.logs.some(l=>l.action==='approve'&&l.valor_anterior&&l.valor_novo&&l.ip_address));
    assert.equal(audit.body.logs.filter(l=>l.action==='SOD_BLOCKED').length,4);
    assert.ok(audit.body.logs.some(l=>l.action==='approve' && l.user_agent && JSON.parse(l.changed_fields).includes('status')));
    assert.throws(()=>db.prepare('DELETE FROM audit_logs').run(),/audit_append_only/);
    assert.equal((await api('/api/team','GET',lead.cookie)).status,200);
    assert.equal((await api('/api/team','GET',viewer.cookie)).status,403);
    assert.equal((await api('/api/v1/auth/logout','POST',eng.cookie)).status,200);
    assert.equal((await api('/auth/session','GET',eng.cookie)).status,401);
  }finally{await new Promise(resolve=>server.close(resolve));db.close();}
});
