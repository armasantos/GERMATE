function adminCrud(host,api,resource){
  const definitions={
    users:{columns:['name','email','registration','professional_registry','enabled'], fields:[
      ['name','Nome'],['email','E-mail','email'],['registration','Matrícula'],['professional_registry','CREA / CFT'],
      ['password','Senha para cadastro ou troca','password'],['enabled','Conta habilitada','checkbox'],
      ['bindings','Vínculos (projeto, disciplina, perfil por linha)','textarea']]},
    projects:{columns:['id','name'],fields:[['id','Código'],['name','Nome'],['disciplines','Disciplinas (código, nome por linha)','textarea']]},
    wbs:{columns:['name','parent_id','level'],fields:[['name','Nome'],['parent_id','Nó pai','wbs']]},
    delegations:{columns:['module','principal_id','delegate_id','starts_at','ends_at','revoked'],fields:[
      ['discipline_id','Disciplina'],['principal_id','Responsável','users'],['delegate_id','Delegado','users'],
      ['module','Módulo','module'],['starts_at','Início','datetime-local'],['ends_at','Fim','datetime-local']]},
    'approval-rules':{columns:['level','minimum_minor','maximum_minor','approver_id'],fields:[
      ['level','Nível','number'],['minimum_minor','Valor mínimo (centavos)','number'],['maximum_minor','Valor máximo (centavos)','number'],
      ['approver_id','Responsável','users']]}
  };
  const labels={users:'Usuários',projects:'Projetos',wbs:'Árvore WBS',delegations:'Delegações Temporárias','approval-rules':'Alçadas Financeiras'};
  const wbsLevels=['Planta','Área','Unidade','Centro de Custo'];
  const base='/api/v1/admin/', endpoint=base+resource, def=definitions[resource];
  const section=document.createElement('section'), heading=document.createElement('h2'), add=document.createElement('button');
  const status=document.createElement('p'), list=document.createElement('div'), form=document.createElement('form');
  heading.textContent=labels[resource];add.textContent='Adicionar';add.type='button';
  status.setAttribute('role','status');list.className='rbac-table';form.className='project-config';form.hidden=true;
  section.append(heading,add,status,list,form);host.append(section);
  let entries=[],users=[];
  const renderValue=(key,v)=>key==='level'&&resource==='wbs'?wbsLevels[v]:
    users.find(u=>u.id===v)?.name??(v==null?'—':String(v));
  async function reload(){
    try{
      const data=await api(endpoint);
      entries=data.entries;
      if(def.fields.some(field=>field[2]==='users'))users=(await api(base+'users')).entries;
      const grid=document.createElement('table'), header=grid.createTHead().insertRow();
      for(const key of [...def.columns,'Ações']){
        const cell=document.createElement('th');cell.textContent=def.fields.find(f=>f[0]===key)?.[1]??key;header.append(cell);
      }
      const rows=grid.createTBody();
      for(const entry of entries){
        const row=rows.insertRow();
        for(const key of def.columns)row.insertCell().textContent=renderValue(key,entry[key]);
        const actions=row.insertCell();
        if(resource!=='delegations'){
          const edit=document.createElement('button');edit.type='button';edit.textContent='Editar';edit.onclick=()=>open(entry);actions.append(edit);
        }
        const remove=document.createElement('button');remove.type='button';
        remove.textContent=resource==='delegations'?'Revogar':resource==='users'?'Desativar':'Excluir';
        remove.disabled=entry.revoked===1||(resource==='users'&&entry.enabled===0);
        remove.onclick=async()=>{
          if(!confirm(remove.textContent+' este cadastro?'))return;
          try{await api(endpoint+'/'+encodeURIComponent(entry.id),{method:'DELETE'});status.textContent='Cadastro atualizado.';await reload();}
          catch(error){status.textContent=error.message;}
        };
        actions.append(remove);
      }
      list.replaceChildren(grid);
    }catch(error){status.textContent=error.message;}
  }
  function open(entry){
    form.replaceChildren();form.hidden=false;
    const grid=document.createElement('div');grid.className='audit-filters';form.append(grid);
    for(const [key,label,type='text'] of def.fields){
      const field=document.createElement('label');field.textContent=label;
      const choices=type==='users'?users.map(u=>[u.id,u.name]):type==='wbs'?entries.filter(n=>n.id!==entry?.id&&n.level<3).map(n=>[n.id,wbsLevels[n.level]+' · '+n.name]):
        type==='module'?['calculo','espec','bom','mr','po'].map(name=>[name,name]):null;
      let control;
      if(choices){
        control=document.createElement('select');
        control.add(new Option(type==='wbs'?'Raiz':'Selecione',''));for(const [id,name] of choices)control.add(new Option(name,id));
      }else if(type==='textarea')control=document.createElement('textarea');
      else{control=document.createElement('input');control.type=type;}
      control.name=key;control.value=entry?.[key]??'';
      if(key==='bindings')control.value=(entry?.bindings??[]).map(b=>[b.project_id,b.discipline_id,b.role_id].join(', ')).join('\n');
      if(key==='enabled')control.checked=entry?.enabled!==0;
      if(key==='password')control.autocomplete='new-password';
      control.disabled=Boolean(entry)&&(key==='id'||key==='parent_id');
      field.append(control);grid.append(field);
    }
    const save=document.createElement('button'),cancel=document.createElement('button');
    save.textContent='Salvar';cancel.type='button';cancel.textContent='Cancelar';cancel.onclick=()=>{form.hidden=true;};form.append(save,cancel);
    form.onsubmit=async event=>{
      event.preventDefault();
      const data=Object.fromEntries(new FormData(form));
      if(resource==='users'){
        data.enabled=form.elements.enabled.checked;
        data.bindings=data.bindings.trim().split(/\r?\n/).filter(Boolean).map(line=>{
          const [project_id,discipline_id,role_id]=line.split(',').map(s=>s.trim());return {project_id,discipline_id,role_id};});
      }
      if(resource==='projects')data.disciplines=data.disciplines.trim().split(/\r?\n/).filter(Boolean).map(line=>{
        const [id,...name]=line.split(',');return {id:id.trim(),name:name.join(',').trim()};});
      if(resource==='wbs')data.parent_id=entry?.parent_id??data.parent_id??null;
      if(resource==='delegations')for(const key of ['starts_at','ends_at'])if(data[key])data[key]=new Date(data[key]).toISOString();
      if(resource==='approval-rules')for(const key of ['level','minimum_minor','maximum_minor'])data[key]=data[key]===''?null:Number(data[key]);
      save.disabled=true;
      try{await api(endpoint+(entry?'/'+encodeURIComponent(entry.id):''),{method:entry?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
        form.hidden=true;status.textContent='Cadastro salvo.';await reload();
      }catch(error){status.textContent=error.message;}
      finally{save.disabled=false;}
    };
  }
  add.onclick=()=>open(null);
  return reload();
}
