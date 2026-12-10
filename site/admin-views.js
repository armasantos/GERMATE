function configureAdminViews({session,api,table}){
  const view=document.getElementById('adminView'), matrix=document.getElementById('rbacMatrixView');
  const admin=session?.context.role.code==='ADMIN_SISTEMA';
  document.getElementById('financialNav').hidden=!admin;
  const auditNav=document.getElementById('auditNav');
  const canAudit=admin||session?.context.role.code==='COORD_ENGENHARIA';
  auditNav.hidden=Boolean(session)&&!canAudit;
  const screens={
    visao:['Visão Geral & Parâmetros','Unidades, governança e referências técnicas do GERMATE.'],
    usuarios:['Usuários & Equipes','Equipe vinculada à disciplina e ao projeto ativos.'],
    projetos:['Projetos & Contratos','Consulte o contexto do projeto selecionado.'],
    disciplinas:['Disciplinas & Centros de Custo','Escopo disciplinar e estrutura analítica do projeto.'],
    auditoria:['Trilha de Auditoria','Consulta de eventos e comparação dos dados antes e depois da alteração.'],
    alcadas:['Alçadas Financeiras','Aprovação sequencial de ordens de compra por faixa de valor.'],
    integracoes:['Integrações & API','Conectores externos, autenticação corporativa e credenciais de integração.']
  };
  let generation=0;
  function layout(key,sideTitle,sideText){
    const [title,detail]=screens[key];
    view.innerHTML='<div class="rbac-crumb"><a href="index.html#inicio">GERMATE</a> › Administração › <strong>'+title+'</strong></div>'+
      '<div class="rbac-heading"><div><h1>'+title+'</h1><p>'+detail+'</p></div></div>'+
      '<div class="rbac-content admin-content"><section class="rbac-panel"><div id="adminBody" role="region" aria-label="'+title+'"></div></section>'+
      '<aside class="rbac-panel"><h2>'+sideTitle+'</h2><div id="adminSide"><p>'+sideText+'</p></div></aside></div>';
    return [document.getElementById('adminBody'),document.getElementById('adminSide')];
  }
  function appendTable(host,headers,rows){
    const grid=document.createElement('div');grid.className='rbac-table';grid.append(table(headers,rows));host.append(grid);
  }
  function csv(headers,rows){
    const cell=value=>{const s=String(value??'');return '"'+(/^[\s]*[=+\-@\t\r]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';};
    const text=[headers,...rows].map(r=>r.map(cell).join(';')).join('\r\n');
    const url=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='GERMATE-auditoria.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function route(){
    const ticket=++generation;
    let key=location.hash.slice(1);
    if(!Object.hasOwn(screens,key) || (key==='alcadas'&&!admin) || (key==='auditoria' && session && !canAudit))key='rbac';
    matrix.hidden=key!=='rbac';view.hidden=key==='rbac';
    document.querySelectorAll('.rbac-nav a[href^="#"]').forEach(link=>{
      if(link.hash==='#'+key)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
    });
    if(key==='rbac')return;
    if(key==='visao'){
      const [body]=layout(key,'Configurações do projeto','Consulte o Sistema Internacional e os padrões do projeto.');
      appendTable(body,['Parâmetro','Padrão das telas'],[['Pressão','kgf/cm²'],['Diâmetros e espessuras','mm'],['Temperatura','°C'],['Massa linear','kg/m'],['Faixa de espessura','½″ a 80″']]);
    }else if(key==='usuarios'){
      const [body]=layout(key,'Delegação Temporária de Alçada','Defina responsável, delegado, módulo, disciplina e vigência.');
      if(!session){body.textContent='A lista de usuários está disponível no servidor autenticado.';return;}
      if(admin){await Promise.all([adminCrud(body,api,'users'),adminCrud(body,api,'delegations')]);return;}
      try{
        const {team}=await api('/api/team');
        if(ticket!==generation)return;
        appendTable(body,['Nome','Matrícula','Disciplina','Perfil'],team.map(u=>[u.name,u.registration,session.context.discipline.name,u.role_id]));
      }catch(error){body.textContent=error.message;}
    }else if(key==='projetos'||key==='disciplinas'){
      const [body]=layout(key,'Estrutura Analítica do Projeto (WBS / EAP)','Hierarquia por planta, área, unidade e centro de custo.');
      if(!session){body.textContent='Entre no servidor para consultar o projeto e a disciplina ativos.';return;}
      const c=session.context;
      appendTable(body,['Empresa','Projeto','Disciplina'],[[c.tenantId,c.project.name,c.discipline.name]]);
      if(admin)await adminCrud(body,api,key==='projetos'?'projects':'wbs');
      if(key==='projetos'){
        try{
          const {settings}=await api('/api/v1/admin/project-config');
          if(ticket!==generation)return;
          renderProjectSettings(body,settings,admin);
        }catch(error){body.append(document.createTextNode(error.message));}
      }
    }else if(key==='alcadas'){
      const [body]=layout(key,'Sequência de aprovação','Configure os responsáveis para cada nível.');
      await adminCrud(body,api,'approval-rules');
    }else if(key==='integracoes'){
      const [body]=layout(key,'Chaves de API & Webhooks','A emissão de chaves e a gestão de webhooks estão pendentes.');
      appendTable(body,['Conector','Estado'],[
        ['Hexagon Smart 3D / CAD','Sem integração configurada'],['SAP / TOTVS','Sem integração configurada'],
        ['Microsoft Entra ID / Google Workspace','SSO pendente']
      ]);
    }else{
      const [body,side]=layout(key,'Detalhamento Diff (JSON)','Selecione um evento para comparar o valor anterior e o valor novo.');
      if(!session){body.textContent='Os eventos de auditoria estão disponíveis para a administração global no servidor autenticado.';return;}
      try{
        const {logs}=await api('/api/audit');
        if(ticket!==generation)return;
        body.innerHTML='<p><strong>Registro append-only</strong></p><div class="audit-filters">'+
          '<label>De<input type="date" id="auditFrom"></label><label>Até<input type="date" id="auditTo"></label>'+
          '<label>Usuário<input type="search" id="auditUser"></label>'+
          '<label>Módulo<select id="auditModule"></select></label><label>Ação<select id="auditAction"></select></label></div>'+
          '<div class="audit-actions"><button type="button" id="auditCsv">Exportar CSV</button> <button type="button" id="auditPdf">Relatório PDF</button></div>'+
          '<div class="rbac-table" id="auditTable"></div>';
        const get=id=>document.getElementById(id);
        for(const [id,key] of [['auditModule','module'],['auditAction','action']])
          get(id).replaceChildren(new Option('Todos',''),...[...new Set(logs.map(r=>r[key]))].sort().map(v=>new Option(v,v)));
        const headers=['Data UTC','Usuário','Módulo','Ação','Documento','IP'];
        const fields=r=>[r.timestamp,r.user_id,r.module,r.action,r.record_id,r.ip_address];
        let filtered=[];
        function render(){
          const from=get('auditFrom').value,to=get('auditTo').value,user=get('auditUser').value.trim().toLowerCase();
          filtered=logs.filter(r=>(!from||r.timestamp.slice(0,10)>=from)&&(!to||r.timestamp.slice(0,10)<=to)&&
            (!user||r.user_id.toLowerCase().includes(user))&&(!get('auditModule').value||r.module===get('auditModule').value)&&
            (!get('auditAction').value||r.action===get('auditAction').value));
          const result=table([...headers,'Detalhes'],filtered.map(r=>[...fields(r),'']));
          [...result.tBodies[0].rows].forEach((row,i)=>{
            const button=document.createElement('button');
            button.textContent='Ver';button.type='button';
            button.onclick=()=>{
              side.replaceChildren();
              const paths=document.createElement('p');
              try{paths.textContent=JSON.parse(filtered[i].changed_fields).join(' · ');}catch{}
              side.append(paths);
              for(const [label,value] of [['Valor anterior',filtered[i].valor_anterior],['Valor novo',filtered[i].valor_novo]]){
                const title=document.createElement('h3'),pre=document.createElement('pre');title.textContent=label;
                try{pre.textContent=JSON.stringify(JSON.parse(value),null,2);}catch{pre.textContent=value||'—';}
                side.append(title,pre);
              }
            };
            row.cells[headers.length].append(button);
          });
          get('auditTable').replaceChildren(filtered.length?result:document.createTextNode('Nenhum evento encontrado.'));
        }
        body.querySelectorAll('input,select').forEach(el=>el.oninput=render);
        get('auditCsv').onclick=()=>csv(headers,filtered.map(fields));
        get('auditPdf').onclick=()=>window.print();
        render();
      }catch(error){body.textContent=error.message;}
    }
  }
  window.addEventListener('hashchange',route);
  route();
}

function renderProjectSettings(host,settings,editable){
  const form=document.createElement('form');
  form.className='project-config';
  form.innerHTML='<h2>Parâmetros do Contrato</h2><div class="audit-filters">'+
    '<label>Cliente<input name="client" maxlength="150"></label><label>Contrato<input name="contract" maxlength="150"></label>'+
    '<label>Localização<input name="location" maxlength="150"></label>'+
    '<label>Moeda<select name="currency"><option>BRL</option><option>USD</option><option>EUR</option></select></label>'+
    '<label>Idioma padrão<select name="language"><option>PT</option><option>EN</option><option>ES</option></select></label>'+
    '<label>Tolerância padrão (%)<input name="tolerance" type="number" min="0" max="99.99" step="any" required></label>'+
    '<label>Corrosão padrão (mm)<input name="corrosion" type="number" min="0" step="any" required></label></div>'+
    '<div class="audit-filters">'+[['calculo','MC-{DISC}-{SEQ}'],['espec','SPEC-{DISC}-{SEQ}'],['mr','MR-{DISC}-{SEQ}'],['po','PO-{YEAR}-{SEQ}']].map(([key,value])=>'<label>Máscara '+key+'<input name="mask-'+key+'" maxlength="60" placeholder="'+value+'"></label>').join('')+'</div>'+
    '<button type="submit">Salvar parâmetros</button><p role="status"></p>';
  const defaults={client:'',contract:'',location:'',currency:'BRL',language:'PT',tolerance:12.5,corrosion:1.5};
  for(const [key,value] of Object.entries(settings??defaults)){
    const field=form.elements.namedItem(key);
    if(field)field.value=value;
  }
  for(const [key,value] of Object.entries(settings?.masks??{}))form.elements.namedItem('mask-'+key).value=value;
  const button=form.querySelector('button'),status=form.querySelector('[role="status"]');
  if(!editable){
    for(const field of form.elements)field.disabled=true;
    button.hidden=true;
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    if(!editable)return;
    const body=Object.fromEntries(new FormData(form));
    body.masks={};
    for(const key of Object.keys(body))if(key.startsWith('mask-')){if(body[key])body.masks[key.slice(5)]=body[key];delete body[key];}
    body.tolerance=Number(body.tolerance);body.corrosion=Number(body.corrosion);
    button.disabled=true;
    try{
      const response=await fetch('/api/v1/admin/project-config',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const result=await response.json();
      if(!response.ok)throw Error(result.error);
      status.textContent='Parâmetros salvos para o projeto ativo.';
    }catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  };
  host.append(form);
}
