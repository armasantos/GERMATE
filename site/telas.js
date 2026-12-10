const engineeringScreens = {
  span:{
    title:'Vão Livre Máximo / Span de Tubulações',
    description:'Estimativa elástica de um vão biapoiado, com carga uniformemente distribuída.',
    equation:'L = mín. (⁴√[384·E·I·δ / (5·q)], √[8·S·I / (q·r)])',
    fields:[['D','Diâmetro externo (mm)',168.3],['wall','Parede (mm)',7.11],['E','Módulo de elasticidade (MPa)',200000],['q','Carga distribuída (N/m)',300],['delta','Flecha máxima (mm)',3],['S','Tensão de flexão limite (MPa)',80]],
    calculate({D,wall,E,q,delta,S}){
      if(2*wall>=D)throw Error('A espessura deve ser inferior à metade do diâmetro.');
      const r=D/2,I=Math.PI*(D**4-(D-2*wall)**4)/64, load=q/1000;
      const deflection=(384*E*I*delta/(5*load))**.25/1000, stress=Math.sqrt(8*S*I/(load*r))/1000;
      return [['Limite por flecha',deflection,'m'],['Limite por tensão',stress,'m'],['Vão estimado',Math.min(deflection,stress),'m']];
    }
  },
  flexibilidade:{
    title:'Flexibilidade, Dilatação & Cargas Térmicas',
    description:'Estimativa da dilatação livre e da força axial para um trecho reto com restrição total idealizada.',
    equation:'ΔL = α · L · ΔT    |    F = E · A · α · ΔT',
    fields:[['L','Comprimento do trecho (m)',25],['D','Diâmetro externo (mm)',168.3],['wall','Parede (mm)',7.11],['alpha','Coeficiente de expansão (µm/m·°C)',12],['E','Módulo de elasticidade (MPa)',200000],['delta','Variação de temperatura (°C)',80,-1000]],
    calculate({L,D,wall,alpha,E,delta}){
      if(2*wall>=D)throw Error('A espessura deve ser inferior à metade do diâmetro.');
      const area=Math.PI*(D**2-(D-2*wall)**2)/4, strain=alpha*1e-6*delta;
      return [['Variação de comprimento',strain*L*1000,'mm'],['Força axial idealizada',E*area*strain/9.80665,'kgf']];
    }
  },
  hidraulica:{
    title:'Perda de Carga / Hidráulica',
    description:'Estimativa de perda de carga em trecho de diâmetro constante, para fluido incompressível.',
    equation:'ΔP = (f · L/D + ΣK) · ρ · v² / 2',
    fields:[['L','Comprimento (m)',100],['D','Diâmetro interno (mm)',154],['Q','Vazão (m³/h)',60,0],['rho','Massa específica (kg/m³)',998],['f','Fator de atrito de Darcy',0.02],['k','Soma dos coeficientes de perda localizada',0,0]],
    calculate({L,D,Q,rho,f,k}){
      const d=D/1000, v=Q/3600/(Math.PI*d*d/4), pressure=(f*L/d+k)*rho*v*v/2;
      return [['Velocidade média',v,'m/s'],['Perda de carga',pressure/98066.5,'kgf/cm²'],['Altura de carga',pressure/(rho*9.80665),'m']];
    }
  }
};

function renderEngineeringScreen(id){
  const {title,description,equation,fields,calculate}=engineeringScreens[id];
  page.innerHTML='<div class="calc-crumb"><a href="#inicio">GERMATE</a> › <a href="#calculo">Cálculo</a> › <b>'+title+'</b></div>'+
    '<div class="wall-content technical-view"><div class="wall-heading"><div><h1>'+title+'</h1><p>'+description+'</p></div>'+
    '<div class="wall-actions"><button id="technicalPrint" type="button">Gerar Relatório PDF</button></div></div>'+
    '<div class="wall-layout"><div class="wall-main"><form class="wall-panel" id="technicalForm"><h2>Dados de Entrada</h2><div class="wall-fields technical-fields">'+
    fields.map(([key,label,value,min])=>num(label,'field-'+key,value,min??0.000001)).join('')+
    '</div><button type="submit" class="wall-primary">Calcular</button></form>'+
    '<section class="wall-panel"><h2>Equação de Cálculo</h2><p class="technical-equation">'+equation+'</p></section>'+
    '<section class="wall-panel"><h2>Resultados</h2><div class="grid" id="technicalResults" aria-live="polite"></div></section></div>'+
    '<aside class="wall-panel wall-side"><h2>Condições de Aplicação</h2><p>Estimativa preliminar. O resultado requer verificação das condições do projeto antes da emissão oficial.</p></aside></div></div>';
  const form=get('technicalForm');
  function run(){
    try{
      const input=Object.fromEntries(fields.map(([key])=>[key,get('field-'+key).valueAsNumber]));
      const rows=calculate(input);
      if(rows.some(([,value])=>!Number.isFinite(value)))throw Error('Revise os dados de entrada.');
      get('technicalResults').replaceChildren(table(['Indicador','Resultado','Unidade'],rows.map(([label,value,unit])=>[label,format(value,3),unit])));
    }catch(error){get('technicalResults').textContent=error.message;}
  }
  form.onsubmit=event=>{event.preventDefault();run();};
  form.oninput=()=>{if(form.checkValidity())run();else get('technicalResults').textContent='Preencha os campos dentro dos limites indicados.';};
  get('technicalPrint').hidden=!can('relatorios','export');
  get('technicalPrint').onclick=()=>window.print();
  run();
}

async function renderOperationalScreen(id){
  const [,title]=germatePolicy.modules.find(([key])=>key===id);
  page.innerHTML='<div class="calc-crumb"><a href="#inicio">GERMATE</a> › <b>'+title+'</b></div>'+
    '<div class="wall-content"><div class="wall-heading"><div><h1>'+title+'</h1></div></div>'+
    (id==='espec'?'<p><a href="#pressao">Pressão Máxima Admissível — Tubulação × Flange</a></p>':'')+
    '<section class="wall-panel"><h2>Registros do Projeto</h2><div id="operations"></div></section></div>';
  const panel=get('operations');
  if(!window.germateServer){panel.textContent='Os registros do projeto exigem acesso ao servidor autenticado.';return;}
  if(id==='relatorios'){panel.textContent='A consolidação de relatórios está pendente.';return;}
  const endpoint='/api/records/'+id;
  const origins={espec:'calculo',bom:'espec',mr:'bom',po:'mr'};
  const notify=document.createElement('p');
  notify.setAttribute('role','status');panel.append(notify);
  const list=document.createElement('div'), editor=document.createElement('div');list.className='grid';panel.append(list,editor);
  const send=(url,method,body)=>authenticatedApi(url,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const button=(caption,handler)=>{
    const b=document.createElement('button');b.type='button';b.textContent=caption;
    b.onclick=async()=>{b.disabled=true;try{await handler();}catch(error){notify.textContent=error.message;}finally{b.disabled=false;}};
    return b;
  };
  const open=async record=>{
    const current=record?await authenticatedApi(endpoint+'/'+record.id):null;
    const form=document.createElement('form');form.className='panel';
    const inputs={};
    const label=(message,element,key)=>{
      const field=document.createElement('label');field.append(message,element);form.append(field);inputs[key]=element;return element;
    };
    const titleField=label('Título',document.createElement('input'),'title');titleField.required=true;titleField.maxLength=200;titleField.value=current?.title??'';
    let candidates=[];
    const sourceModule=origins[id];
    if(sourceModule){
      if(can(sourceModule)){
        candidates=(await authenticatedApi('/api/records/'+sourceModule)).records.filter(r=>['APROVADO','EMITIDO'].includes(r.status)&&
          (id!=='espec'||r.data.module!=='pressao'));
      }else if(id==='espec'){
        candidates=(await authenticatedApi('/api/v1/engineering/approved-calculations')).records;
      }
      const select=label('Documento de origem',document.createElement('select'),'source');
      select.add(new Option('Selecione o documento aprovado',''));
      for(const r of candidates)select.add(new Option(r.title,r.id));
      select.value=current?.source_id??current?.mr_id??'';
      select.disabled=Boolean(current);select.required=true;
    }
    if(!current&&activeSession.context.discipline.id==='ALL'&&!sourceModule){
      const discipline=label('Disciplina',document.createElement('input'),'discipline');discipline.required=true;
    }
    const examples={
      espec:[{commodity_id:'',ident_id:'',dn_min:15,dn_max:100,correlation_index:1}],
      bom:[{wbs_id:'',ident_id:'',quantity:1}],
      mr:[{source_line:1,quantity:1}],
      po:[{source_line:1,quantity:1,unit_price_minor:0}]
    };
    if(sourceModule){
      const items=label('Itens do documento (JSON)',document.createElement('textarea'),'items');
      items.rows=7;items.cols=42;
      items.value=JSON.stringify(current?.data.items??[],null,2);
      items.placeholder=JSON.stringify(examples[id],null,2);
    }
    if(id==='espec'){
      const note=document.createElement('p');note.textContent='Diâmetros e paredes, incluindo medidas customizadas, são importados da memória de espessura aprovada.';
      form.append(note,button('＋ Adicionar DN / OD Customizado',()=>{location.hash='b313';}));
    }
    form.append(button('Salvar',async()=>{
      if(!form.reportValidity())return;
      let items=[];
      if(sourceModule)try{items=JSON.parse(inputs.items.value);}catch{throw Error('Confira o JSON dos itens.');}
      const source=inputs.source?.value;
      const body={title:titleField.value,data:{...(current?.data??{}),items}};
      if(!current){
        body.auto_number=['espec','mr','po'].includes(id);
        if(id==='po')body.mr_id=source;else if(sourceModule)body.source_id=source;
        if(source)body.discipline_id=candidates.find(record=>record.id===source)?.discipline_id;
        else if(inputs.discipline)body.discipline_id=inputs.discipline.value;
      }
      await send(endpoint+(current?'/'+current.id:''),current?'PUT':'POST',body);
      editor.replaceChildren();notify.textContent='Documento salvo.';await refresh();
    }),button('Cancelar',()=>editor.replaceChildren()));
    editor.replaceChildren(form);
  };
  if(can(id,'create'))panel.prepend(button('Novo documento',()=>open(null)));
  async function refresh(){
    const {records}=await authenticatedApi(endpoint);
    if(!records.length){list.textContent='Nenhum registro no contexto atual.';return;}
    const grid=table(['Título','Revisão','Status','Criado em','Ações'],records.map(r=>[r.title,r.revision,r.status,r.created_at,'']));
    for(const [i,row] of [...grid.tBodies[0].rows].entries()){
      const r=records[i], url=endpoint+'/'+r.id, actions=row.cells[4];
      actions.append(button('Ver',async()=>{
        const info=await authenticatedApi(url), pre=document.createElement('pre');
        pre.textContent=JSON.stringify({origem:info.source_id,paredes:info.walls,itens:info.items??info.data},null,2);
        editor.replaceChildren(pre,button('Fechar',()=>editor.replaceChildren()));
      }));
      if(r.status==='RASCUNHO'){
        if(can(id,'update'))actions.append(button('Editar',()=>open(r)));
        if(can(id,'delete'))actions.append(button('Excluir',async()=>{
          if(confirm('Excluir este rascunho?')){await send(url,'DELETE');await refresh();}
        }));
        if(can(id,'approve')||activeSession.delegatedApprovalModules?.includes(id)){
          for(const [op,name] of [['approve','Aprovar'],['issue','Emitir']])actions.append(button(name,async()=>{
            const result=await send(url+'/'+op,'POST');
            notify.textContent=result.approvalPending?'Alçada aprovada. Aguardando próxima etapa.':'Status: '+result.status;
            await refresh();
          }));
        }
      }
    }
    list.replaceChildren(grid);
  }
  try{await refresh();}catch(error){notify.textContent=error.message;}
}

async function renderCatalogRegistry(){
  page.innerHTML='<h1>Cadastro de Catálogo</h1><p><a href="#base">Materiais e dimensões</a></p>';
  if(!window.germateServer){page.append('O cadastro exige acesso ao servidor autenticado.');return;}
  const select=document.createElement('select'), body=document.createElement('div'), status=document.createElement('p');
  select.setAttribute('aria-label','Tipo de cadastro');status.setAttribute('role','status');page.append(select,status,body);
  for(const [id,label] of [['groups','Grupos'],['parts','Partes'],['commodities','Commodity Codes'],['idents','Ident Codes']])select.add(new Option(label,id));
  const parent={parts:['groups','group_id'],commodities:['parts','part_id'],idents:['commodities','commodity_id']};
  let ticket=0;
  async function render(){
    const generation=++ticket, kind=select.value, url='/api/v1/catalog/'+kind, label=['groups','parts'].includes(kind)?'name':'code';
    const [parentType,parentKey]=parent[kind]??[];
    try{
      const [{entries}, parents]=await Promise.all([authenticatedApi(url),parentType?authenticatedApi('/api/v1/catalog/'+parentType):null]);
      if(generation!==ticket)return;
      const form=document.createElement('form');
      const input=document.createElement('input'), ref=document.createElement('select'), save=document.createElement('button');
      input.required=true;input.maxLength=150;input.placeholder=label==='name'?'Nome':'Código';input.setAttribute('aria-label',input.placeholder);
      ref.setAttribute('aria-label','Cadastro de origem');ref.required=kind!=='commodities';
      ref.add(new Option('Selecione a origem',''));
      for(const source of parents?.entries??[])ref.add(new Option(source.name??source.code,source.id));
      save.textContent='Salvar';
      form.append(input);if(parentType)form.append(ref);form.append(save);
      const grid=table(['Nome / Código','Identificador','Ações'],entries.map(row=>[row[label],row.id,'']));
      let editing=null;
      const write=async(method,id,payload)=>authenticatedApi(url+(id?'/'+id:''),{method,
        ...(payload?{headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{})});
      const command=(caption,fn)=>{
        const button=document.createElement('button');button.type='button';button.textContent=caption;
        button.onclick=async()=>{try{await fn();}catch(error){status.textContent=error.message;}};return button;
      };
      entries.forEach((entry,i)=>{
        const actions=grid.tBodies[0].rows[i].cells[2];
        if(can('catalogo','update'))actions.append(command('Editar',()=>{
          editing=entry.id;input.value=entry[label];ref.value=entry[parentKey]??'';form.hidden=false;input.focus();
        }));
        if(can('catalogo','delete'))actions.append(command('Excluir',async()=>{
          if(confirm('Excluir '+entry[label]+'?')){await write('DELETE',entry.id);await render();}
        }));
      });
      form.onsubmit=async event=>{
        event.preventDefault();save.disabled=true;
        try{
          await write(editing?'PUT':'POST',editing,{[label]:input.value,...(parentKey?{[parentKey]:ref.value||null}:{})});
          status.textContent='Cadastro salvo.';await render();
        }catch(error){status.textContent=error.message;}
        finally{save.disabled=false;}
      };
      form.hidden=true;
      body.replaceChildren(grid,form);
      if(can('catalogo','create'))body.prepend(command('Adicionar',()=>{
        editing=null;form.reset();form.hidden=false;input.focus();
      }));
    }catch(error){status.textContent=error.message;}
  }
  select.onchange=render;
  await render();
}
