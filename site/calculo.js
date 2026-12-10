const calculationTools = [
 ['b313','Espessura de Parede (ASME B31.3)','ASME B31.3 (Ed. 2024)','tₘ = (P · D) / [2(S · E · W + P · Y)] + c','Cálculo da espessura mínima requerida por pressão interna e seleção automática de Schedule por diâmetro nominal.'],
 ['b314','Dutos de Transporte de Líquidos (ASME B31.4)','ASME B31.4 — Pipeline Transportation','t = (P · D) / (2 · SMYS · F · E · T)','Dimensionamento de adutoras e oleodutos, com espessuras por pressão interna e fatores de projeto.'],
 ['b318','Dutos de Transporte de Gás (ASME B31.8)','ASME B31.8 — Gas Transmission','t = (P · D) / (2 · SMYS · F · E · T)','Dimensionamento de gasodutos com fatores de projeto, junta e redução por temperatura.'],
 ['nbr15280','Dutos Terrestres — Projeto (ABNT NBR 15280-1)','ABNT NBR 15280-1','t = (P · D) / (2 · SMYS · F · E · T)','Dimensionamento de dutos terrestres com fatores de projeto, junta e temperatura informados na memória.'],
 ['nbr12712','Sistemas de Distribuição de Gás (ABNT NBR 12712)','ABNT NBR 12712 — Distribuição','t = (P · D) / (2 · SMYS · F · E · T)','Redes de distribuição de gases combustíveis, com verificação da parede e seleção de espessuras comerciais.'],
 ['pressao','Pressão Máxima Admissível (Tubulação × Flange)','ASME B31.3-2024 · ASME B16.5-2025','','Compare as pressões admissíveis por classe de flange, bitola e temperatura para identificar o componente limitante.']
];
const memoryKey = 'germate.calculation.memories';
let serverMemories=[];
async function refreshMemories(){
  const {records}=await authenticatedApi('/api/records/calculo');
  serverMemories=records.map(r=>({...r.data,id:r.id,status:r.status,revision:r.revision,name:r.title}));
}
function calculationHistory() {
  if(window.germateServer)return serverMemories.filter(r=>calculationTools.some(t=>t[0]===r.module) && r.inputs && typeof r.inputs==='object');
  try {
    const records = JSON.parse(localStorage.getItem(memoryKey) || '[]');
    return Array.isArray(records) ? records.filter(r=>r && calculationTools.some(t=>t[0]===r.module) && r.inputs && typeof r.inputs==='object') : [];
  } catch {return [];}
}
async function saveCalculation(module,title,description,inputs) {
  const date = new Date();
  const record = {module,title,description,inputs,date:date.toISOString(),name:'MC-'+module.toUpperCase()+'-'+date.getTime().toString(36).toUpperCase()};
  if(window.germateServer){
    try{
      if(base&&['b313','b314','b318','nbr15280','nbr12712'].includes(module)) {
        record.results=engineeringCalculators.calculateEngineering(base,module,inputs);
        record.normativeDatasetVersion=base.normativeDatasetVersion;
      }
      await authenticatedApi('/api/records/calculo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:record.name,auto_number:true,discipline_id:inputs.discipline_id,data:record})});
      await refreshMemories();location.hash='historico';
    }catch(error){window.alert(error.message);}
    return;
  }
  try {
    localStorage.setItem(memoryKey,JSON.stringify([record,...calculationHistory()]));
  } catch {
    window.alert('O navegador não conseguiu salvar a memória.');return;
  }
  location.hash = 'historico';
}
function memoryLink(record) {
  const link = document.createElement('a');
  link.href = '#'+record.module;
  link.textContent = record.name;
  link.onclick = () => {states[record.module] = record.inputs;};
  return link;
}
function renderCalculationNav(id) {
  const nav = get('calculationNav');
  nav.innerHTML = '<a class="calc-home" href="#inicio">Cálculo <span aria-hidden="true">‹</span></a>'+
    '<details open><summary>Dimensionamento de Tubulações</summary><div class="calc-links">'+
    [['calculo','Visão Geral — Dimensionamento'],
    ['b313','Espessura de Parede (ASME B31.3)'],
    ['b314','ASME B31.4 — Dutos de Transporte de Líquidos'],
    ['b318','ASME B31.8 — Dutos de Transporte de Gás'],
    ['nbr15280','ABNT NBR 15280-1 — Dutos Terrestres (Projeto)'],
    ['nbr12712','ABNT NBR 12712 — Redes de Distribuição de Gás'],
    ['pressao','Pressão Máxima Admissível (Tubulação × Flange)'],
    ...Object.entries(engineeringScreens).map(([key,screen])=>[key,screen.title])].filter(([key])=>key==='pressao'?(can('espec')||can('calculo')):can('calculo')).map(([key,title])=>
      '<a href="#'+key+'"'+(key===id?' aria-current="page"':'')+'>'+title+
      (key===id && key!=='calculo'?'<strong class="calc-active-badge" aria-hidden="true">ACTIVE</strong>':'')+'</a>').join('')+'</div></details>'+
    '<details><summary>Vasos de Pressão (ASME VIII)</summary><p>Módulo indisponível.</p></details>'+
    (can('espec')?'<details><summary>Flanges e Conexões</summary><a href="#pressao">Tubulação × Flange</a></details>':'')+
    '<details><summary>Estrutura e Suportes</summary><p>Módulo indisponível.</p></details>'+
    '<section class="recent-memories"><h2>Memórias Recentes</h2><div id="recentMemory"></div></section>';
  const recent = calculationHistory().slice(0,3);
  const container = get('recentMemory');
  if (!recent.length) container.textContent = 'Nenhuma memória salva.';
  else recent.forEach(record=>container.append(memoryLink(record)));
}
function calculationDashboard(historyOnly) {
  const records = calculationHistory();
  page.innerHTML = '<div class="calc-crumb"><a href="#inicio">GERMATE</a> › <a href="#calculo">Cálculo</a> › <b>'+
    (historyOnly?'Histórico':'Dashboard')+'</b></div><div class="calc-content"><div class="calc-heading"><div><h1>'+
    (historyOnly?'Histórico de cálculos':'Cálculo — Dimensionamento de Tubulações')+'</h1><p>'+
    (historyOnly?'Abra uma memória salva.':'Selecione uma norma, procedimento ou critério de cálculo para iniciar o dimensionamento técnico e verificação de espessuras, vãos e pressões admissíveis conforme normas nacionais e internacionais.')+
    '</p></div><div class="calc-actions">'+(can('calculo','create')?'<a class="primary" href="#b313"><span aria-hidden="true">＋</span> Nova Memória de Cálculo</a>':'')+
    '<a href="#historico"><span aria-hidden="true">↶</span> Acessar Histórico</a>'+
    (can('espec')?'<a href="pressao.html#catalog"><span aria-hidden="true">⚙</span> Configurações de SPEC</a>':'')+'</div></div>'+
    (historyOnly?'':'<div class="calc-stats"><div><img src="painel-memorias.png" alt=""><section>Memórias Salvas<strong>'+records.length+'</strong><small>'+(window.germateServer?'No contexto atual':'Neste navegador')+'</small></section></div>'+
    '<div><img src="painel-normas.png" alt=""><section>Normas Ativas<strong>6 Normas (ASME / ABNT)</strong></section></div>'+
    '<div><img src="painel-spec.png" alt=""><section>Verificações Ativas de SPEC<strong>Tubulação × Flange</strong></section></div></div>'+
    '<div class="calc-tools">'+calculationTools.filter(([key])=>key!=='pressao'||can('espec')).map(([key,title,tag,formula,description])=>
      '<article class="calc-tile"><img src="calculo-'+key+'.png" alt=""><div><h2>'+title+'</h2><span class="calc-tag">'+tag+
      '</span>'+(formula?'<p class="calc-formula">'+formula+'</p>':'')+'<p>'+description+'</p></div>'+
      '<a class="primary" href="#'+key+'" aria-label="Iniciar cálculo: '+title+'">Iniciar Cálculo <span aria-hidden="true">→</span></a></article>').join('')+'</div>'+
    '<section class="wall-panel"><h2>Vão, Flexibilidade e Hidráulica</h2><div class="wall-toolbar technical-links">'+
    Object.entries(engineeringScreens).map(([key,screen])=>'<a href="#'+key+'">'+screen.title+'</a>').join('')+'</div></section>')+
    '<section class="calc-history"><h2>Últimos Cálculos Realizados</h2><div class="grid" id="memoryTable"></div></section></div>';
  const manage=window.germateServer && historyOnly && (can('calculo','approve')||can('calculo','create')||activeSession?.delegatedApprovalModules.includes('calculo'));
  const list = table(['Nome','Módulo','Descrição','Autor','Data','Status',...(manage?['Ações']:[])],records.map(r=>[
    r.name,r.title,r.description,'—',new Date(r.date).toLocaleDateString('pt-BR'),r.status||'Salva',...(manage?['']:[])
  ]));
  records.forEach((record,i)=>{
    const cells = list.tBodies[0].rows[i].cells;
    cells[0].replaceChildren(memoryLink(record));
    const status = document.createElement('span');
    status.className = 'memory-status';
    status.textContent = cells[5].textContent;
    cells[5].replaceChildren(status);
    if(manage){
      const commands=record.status==='RASCUNHO' && (can('calculo','approve')||activeSession?.delegatedApprovalModules.includes('calculo')) ?
        [['approve','Aprovar'],['issue','Emitir']] : record.status!=='RASCUNHO' && can('calculo','create') ?
        [['revise','Nova Revisão']] : [];
      for(const [operation,label] of commands){
        const button=document.createElement('button');button.type='button';button.textContent=label;
        button.onclick=async()=>{
          button.disabled=true;
          try{
            await authenticatedApi('/api/records/calculo/'+encodeURIComponent(record.id)+'/'+operation,{method:'POST'});
            await refreshMemories();route();
          }catch(error){button.disabled=false;window.alert(error.message);}
        };
        cells[6].append(button);
      }
    }
  });
  if (!records.length) {
    const empty = list.tBodies[0].insertRow().insertCell();
    empty.colSpan = manage?7:6;
    empty.textContent = 'Nenhuma memória salva. Abra uma calculadora e use Salvar memória.';
  }
  get('memoryTable').append(list);
}
