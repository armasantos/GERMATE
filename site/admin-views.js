function configureAdminViews({session,api,table}){
  const view=document.getElementById('adminView'), matrix=document.getElementById('rbacMatrixView');
  const admin=session?.context.role.code==='ADMIN_SISTEMA';
  const auditNav=document.getElementById('auditNav');
  auditNav.hidden=Boolean(session)&&!admin;
  const screens={
    visao:['Visão Geral & Parâmetros','Unidades, governança e referências técnicas do GERMATE.'],
    usuarios:['Usuários & Equipes','Equipe vinculada à disciplina e ao projeto ativos.'],
    projetos:['Projetos & Contratos','Consulte o contexto do projeto selecionado.'],
    disciplinas:['Disciplinas & Centros de Custo','Escopo disciplinar e estrutura analítica do projeto.'],
    auditoria:['Trilha de Auditoria','Consulta de eventos e comparação dos dados antes e depois da alteração.'],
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
    if(!Object.hasOwn(screens,key) || (key==='auditoria' && session && !admin))key='rbac';
    matrix.hidden=key!=='rbac';view.hidden=key==='rbac';
    document.querySelectorAll('.rbac-nav a[href^="#"]').forEach(link=>{
      if(link.hash==='#'+key)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
    });
    if(key==='rbac')return;
    if(key==='visao'){
      const [body]=layout(key,'Configurações do projeto','A edição de parâmetros por projeto está pendente.');
      appendTable(body,['Parâmetro','Padrão das telas'],[['Pressão','kgf/cm²'],['Diâmetros e espessuras','mm'],['Temperatura','°C'],['Massa linear','kg/m'],['Faixa de espessura','½″ a 36″']]);
    }else if(key==='usuarios'){
      const [body]=layout(key,'Delegação Temporária de Alçada','A gestão de delegações, registros profissionais e MFA está pendente.');
      if(!session){body.textContent='A lista de usuários está disponível no servidor autenticado.';return;}
      try{
        const {team}=await api('/api/team');
        if(ticket!==generation)return;
        appendTable(body,['Nome','Matrícula','Disciplina','Perfil'],team.map(u=>[u.name,u.registration,session.context.discipline.name,u.role_id]));
      }catch(error){body.textContent=error.message;}
    }else if(key==='projetos'||key==='disciplinas'){
      const [body]=layout(key,'Estrutura Analítica do Projeto (WBS / EAP)','A gestão dos níveis Planta, Área, Unidade e Centro de Custo aguarda cadastro de WBS.');
      if(!session){body.textContent='Entre no servidor para consultar o projeto e a disciplina ativos.';return;}
      const c=session.context;
      appendTable(body,['Empresa','Projeto','Disciplina'],[[c.tenantId,c.project.name,c.discipline.name]]);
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
