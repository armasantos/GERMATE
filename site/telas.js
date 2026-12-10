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
    '<section class="wall-panel"><h2>Registros do Projeto</h2><div class="grid" id="operationalRecords" role="status"></div></section></div>';
  const panel=get('operationalRecords');
  if(!window.germateServer){panel.textContent='Ambiente de demonstração. Os registros do projeto exigem acesso autenticado.';return;}
  if (id==='relatorios'){panel.textContent='A consolidação de relatórios está pendente.';return;}
  try{
    const {records}=await authenticatedApi('/api/records/'+id);
    if(!records.length){panel.textContent='Nenhum registro no contexto atual.';return;}
    panel.replaceChildren(table(['Título','Revisão','Status','Criado em'],records.map(r=>[r.title,r.revision,r.status,r.created_at])));
  }catch(error){panel.textContent=error.message;}
}
