(() => {
  const get=id=>document.getElementById(id);
  const {modules,roles}=window.germatePolicy;
  const roleList=get('roleList');
  const letters=['C','R','U','D','A'];
  let selected=1, counts=new Map(), scope='Referência da matriz';
  function table(headers,rows){
    const el=document.createElement('table'), header=el.createTHead().insertRow();
    for(const title of headers){const th=document.createElement('th');th.scope='col';th.textContent=title;header.append(th);}
    const body=el.createTBody();
    for(const row of rows){const tr=body.insertRow();for(const value of row)tr.insertCell().textContent=value;}
    return el;
  }
  function matrixRows(){
    const [key,,permissions]=roles[selected];
    const grants=permissions.split(' ');
    return modules.map(([id,label],index)=>{
      const p=grants[index];
      const discipline=p==='-'?'—':key==='ADMIN_SISTEMA'?'Global':id==='admin'?'Equipe da disciplina':'Disciplina vinculada';
      const summary=p.includes('X')?'Exportação liberada':p.includes('A')?'Com aprovação':p==='R'?'Somente leitura':p==='-'?'Sem acesso':'Operacional';
      return [label,...letters.map(letter=>p.includes(letter)?'✓':'—'),discipline,summary];
    });
  }
  const headers=['Módulo','Criar (C)','Visualizar (R)','Editar (U)','Excluir (D)','Aprovar / Emitir (A)','Escopo de Disciplina','Status'];
  function render(){
    const [key,label]=roles[selected];
    [...roleList.children].forEach((button,i)=>button.setAttribute('aria-pressed',i===selected));
    get('roleTitle').textContent='Permissões do Perfil: '+key;
    get('roleDescription').textContent=label;
    get('roleCount').textContent=counts.has(key)?counts.get(key)+' usuário(s) vinculado(s)':'Usuários vinculados: '+(window.germateServer?'0':'indisponível na demonstração');
    get('roleScope').textContent=scope;
    get('matrix').replaceChildren(table(headers,matrixRows()));
  }
  roles.forEach(([key],i)=>{
    const button=document.createElement('button');button.type='button';button.textContent=key;
    button.onclick=()=>{selected=i;render();};roleList.append(button);
  });
  get('exportMatrix').onclick=()=>{
    const safe=value=>'"'+value.replaceAll('"','""')+'"';
    const csv=[headers,...matrixRows()].map(row=>row.map(safe).join(';')).join('\r\n');
    const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'})), anchor=document.createElement('a');
    anchor.href=url;anchor.download='GERMATE-'+roles[selected][0]+'.csv';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  async function api(url){
    const res=await fetch(url), data=await res.json();
    if(!res.ok)throw Error(data.error);return data;
  }
  if(!window.germateServer)get('rbacStatus').textContent='Demonstração pública da matriz padrão.';
  else Promise.all([api('/auth/session'),api('/api/rbac')]).then(([session,data])=>{
    get('rbacUser').textContent=session.user.name;
    counts=new Map(data.counts.map(row=>[row.role_id,row.count]));scope='Resumo no escopo '+data.scope+'.';
    const audit=get('auditButton');
    audit.hidden=session.context.role.code!=='ADMIN_SISTEMA';
    const team=get('teamButton');
    team.hidden=false;
    team.onclick=async()=>{
      try {
        const {team:members}=await api('/api/team');
        get('adminDialogTitle').textContent='Equipe do contexto ativo';
        get('auditRows').replaceChildren(table(['Nome','Matrícula','Perfil'],members.map(r=>[r.name,r.registration,r.role_id])));
        get('auditDialog').showModal();
      }catch(error){get('rbacStatus').textContent=error.message;}
    };
    audit.onclick=async()=>{
      try {
        const {logs}=await api('/api/audit');
        get('adminDialogTitle').textContent='Trilha de Auditoria';
        get('auditRows').replaceChildren(table(['Data','Usuário','Módulo','Ação','IP','Anterior','Novo'],
          logs.map(r=>[new Date(r.timestamp).toLocaleString('pt-BR'),r.user_id,r.module,r.action,r.ip_address,r.valor_anterior,r.valor_novo])));
        get('auditDialog').showModal();
      }catch(error){get('rbacStatus').textContent=error.message;}
    };
    render();
  }).catch(error=>{get('rbacStatus').textContent=error.message;});
  render();
})();
