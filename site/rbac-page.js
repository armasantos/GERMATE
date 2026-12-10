(() => {
  const get=id=>document.getElementById(id);
  const {modules,roles}=window.germatePolicy;
  const roleList=get('roleList');
  const letters=['C','R','U','D','A'];
  let selected=1, counts=new Map(), scope='Referência da matriz', live=null, editable=false;
  function table(headers,rows){
    const el=document.createElement('table'), header=el.createTHead().insertRow();
    for(const title of headers){const th=document.createElement('th');th.scope='col';th.textContent=title;header.append(th);}
    const body=el.createTBody();
    for(const row of rows){const tr=body.insertRow();for(const value of row)tr.insertCell().textContent=value;}
    return el;
  }
  function matrixRows(){
    const [key,,permissions]=roles[selected];
    const grants=live?modules.map(([id])=>Object.entries(germatePolicy.actions).filter(([,action])=>live.grants.some(g=>g.role_id===key&&g.module===id&&g.action===action)).map(([letter])=>letter).join('')||'-'):permissions.split(' ');
    return modules.map(([id,label],index)=>{
      const p=grants[index];
      const discipline=p==='-'?'—':live?.scopes.find(r=>r.role_id===key)?.scope==='ALL_DISCIPLINES'?'Todas as Disciplinas':'Disciplina vinculada';
      const summary=p.includes('X')?'Exportação liberada':p.includes('A')?'Com aprovação':p==='R'?'Somente leitura':p==='-'?'Sem acesso':'Operacional';
      return [label,...[...letters,'X'].map(letter=>p.includes(letter)?'✓':'—'),discipline,summary];
    });
  }
  const headers=['Módulo','Criar (C)','Visualizar (R)','Editar (U)','Excluir (D)','Aprovar / Emitir (A)','Exportar','Escopo de Disciplina','Status'];
  function render(){
    const [key,label]=roles[selected];
    [...roleList.children].forEach((button,i)=>button.setAttribute('aria-pressed',i===selected));
    get('roleTitle').textContent='Permissões do Perfil: '+key;
    get('roleDescription').textContent=label;
    get('roleCount').textContent=counts.has(key)?counts.get(key)+' usuário(s) vinculado(s)':'Usuários vinculados: '+(window.germateServer?'0':'indisponível na demonstração');
    get('roleScope').textContent=scope;
    get('matrix').replaceChildren(table(headers,matrixRows()));
    const canEdit=editable&&key!=='ADMIN_SISTEMA';
    get('saveMatrix').hidden=!canEdit;
    for(const row of get('matrix').querySelectorAll('tbody tr'))for(let j=1;j<=6;j++){
      const cell=row.cells[j], check=document.createElement('input');
      check.type='checkbox';check.disabled=!canEdit;check.checked=cell.textContent==='✓';
      check.dataset.action=germatePolicy.actions[[...letters,'X'][j-1]];
      check.setAttribute('aria-label',headers[j]+' · '+row.cells[0].textContent);
      cell.replaceChildren(check);
    }
    if(canEdit){
      const field=document.createElement('label'), select=document.createElement('select');
      select.id='editScope';field.append('Escopo de disciplina ',select);
      select.add(new Option('Disciplina vinculada','OWN_DISCIPLINE_ONLY'));
      select.add(new Option('Todas as Disciplinas','ALL_DISCIPLINES'));
      select.value=live.scopes.find(row=>row.role_id===key).scope;
      get('matrix').prepend(field);
    }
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
  async function api(url,options){
    const res=await fetch(url,options), data=await res.json();
    if(!res.ok)throw Error(data.error);return data;
  }
  get('saveMatrix').onclick=async()=>{
    const [role]=roles[selected];
    const grants=[...get('matrix').querySelectorAll('tbody tr')].flatMap((row,i)=>
      [...row.querySelectorAll('input:checked')].map(input=>modules[i][0]+':'+input.dataset.action));
    const button=get('saveMatrix');button.disabled=true;
    try{
      const updated=await api('/api/v1/admin/rbac/'+role,{method:'PUT',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({grants,scope:get('editScope').value})});
      live={...live,...updated};
      get('rbacStatus').textContent='Permissões salvas.';
      render();
    }catch(error){get('rbacStatus').textContent=error.message;}
    finally{button.disabled=false;}
  };
  if(!window.germateServer)get('rbacStatus').textContent='Demonstração pública da matriz padrão.';
  else Promise.all([api('/auth/session'),api('/api/rbac')]).then(([session,data])=>{
    get('rbacUser').textContent=session.user.name;
    live=data;editable=session.context.role.code==='ADMIN_SISTEMA';
    counts=new Map(data.counts.map(row=>[row.role_id,row.count]));scope='Resumo no escopo '+data.scope+'.';
    configureAdminViews({session,api,table});
    render();
  }).catch(error=>{get('rbacStatus').textContent=error.message;});
  if(!window.germateServer)configureAdminViews({session:null,api,table});
  render();
})();
