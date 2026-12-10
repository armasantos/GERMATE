const modules = [
  ['b313','ASME B31.3','Tubulações de processo'],
  ['b314','ASME B31.4','Dutos de líquidos'],
  ['b318','ASME B31.8','Dutos de gás'],
  ['nbr15280','ABNT NBR 15280-1','Dutos terrestres'],
  ['nbr12712','ABNT NBR 12712','Sistemas de gás combustível'],
  ['base','Materiais e dimensões','Consulte materiais, diâmetros externos e paredes comerciais'],
  ['pressao','Tubulação × Flange','Compare as pressões admissíveis por temperatura']
];
const get = id => document.getElementById(id);
const page = get('page');
const format = (value, digits = 2) => value == null ? '—' :
  value.toLocaleString('pt-BR', {minimumFractionDigits:digits,maximumFractionDigits:digits});
const labelWall = d => [d[1],d[2] == null ? '' : 'SCH '+d[2]].filter(Boolean).join(' / ') || 'Parede nominal';
const roleLink = ([id,name]) => '<a href="#'+id+'">'+name+'</a>';
const options = (select, entries, selected) => select.replaceChildren(
  ...entries.map(([value,label]) => new Option(label,value,false,String(value)===String(selected)))
);
const sortedMaterials = base.materials.map((m,i)=>[i,m[0]]).sort((a,b)=>a[1].localeCompare(b[1],'pt-BR'));
const sizes = [...new Set(base.dimensions.map(d=>d[0]))];
const wallsBySize = new Map(sizes.map(size=>[size,base.dimensions.filter(d=>d[0]===size).sort((a,b)=>a[6]-b[6])]));
const defaults = {
  b313: [50,70,1.6,12.5], b314:[100,40,1.5,12.5], b318:[100,40,1.5,12.5],
  nbr15280:[100,40,1.5,12.5], nbr12712:[35,30,1.5,12.5]
};
const states = {};
get('nav').innerHTML = '<a href="#inicio">Início</a><a href="#calculo">Cálculo</a>'+
  modules.slice(0,5).map(roleLink).join('')+'<p class="nav-label">Base e verificação</p>'+
  modules.slice(5).map(roleLink).join('');

function table(headers,rows) {
  const el = document.createElement('table');
  const head = el.createTHead().insertRow();
  for (const heading of headers) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = heading;
    head.append(th);
  }
  const body = el.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    row.forEach(value => {tr.insertCell().textContent = value;});
  }
  return el;
}

function lookupStress(material, celsius) {
  const f = celsius*1.8+32;
  const minimum = Number(String(material[10]).replace('−','-'));
  const curve = /^[A-D]$/.test(material[10]) ? material[10] : null;
  if ((!Number.isFinite(minimum) && !curve) || (Number.isFinite(minimum) && f < minimum) || f > material[11] ||
      (String(material[9]).split(', ').includes('8a') && f > 366)) return null;
  const points = base.stress[material[8]+':'+material[7]];
  const metricGrid = (material[8]>=361 && material[8]<=363) || material[8]>=381;
  const indices = base.temperatures.flatMap((temp,i)=>
    (metricGrid ? temp<=700 : ![150,250,350,450,550].includes(temp)) ? [i] : []);
  const stress = interpolate(f,indices.map(i=>base.temperatures[i]),indices.map(i=>points?.[i]));
  const category = yCategory(material);
  const y = category == null ? null : interpolate(f,[900,950,1000,1050,1100,1150,1200,1250],base.y[category],true);
  if (!(stress>0) || y==null || !(material[12]>0)) return null;
  return {s:stress*6.894757293,e:material[12],y, category,curve};
}
function num(name,id,val,min=0,max='') {
  return '<label>'+name+'<input required type="number" step="any" id="'+id+'" value="'+val+'" min="'+min+'" max="'+max+'"></label>';
}
function calculator(id,title,context) {
  const process = id==='b313';
  const [pressure,temp,corrosion,tolerance] = defaults[id];
  page.innerHTML = '<h1>'+title+'</h1><p class="intro">'+context+' · Espessura de parede para pressão interna</p>'+
    (process ? '' : '<p class="notice">Estimativa a partir da memória enviada. Confira a edição aplicável, as condições do trecho e os fatores informados antes de usar o resultado em projeto.</p>')+
    '<form class="panel" id="inputs"><h2>Dados de projeto</h2><div class="fields">'+
    '<label>Material do tubo<select id="material"></select></label><label>Bitola (NPS / DN)<select id="size"></select></label>'+
    num('Pressão de projeto','p',pressure,0)+
    '<label>Unidade de pressão<select id="unit"><option>kgf/cm²</option><option>bar</option><option>MPa</option><option>psi</option></select></label>'+
    num('Temperatura (°C)','temperature',temp,-273.15)+num('Sobreespessura (mm)','c',corrosion)+num('Tolerância negativa (%)','tol',tolerance,0,99.99)+
    (process ? num('Fator de redução W','w',1,0.000001,1) :
      num('SMYS (MPa)','smys',358.5,0.000001)+num('Fator de projeto F','f',id==='nbr12712'?0.5:0.72,0.000001,1)+
      num('Fator de junta E','e',1,0.000001,1)+num('Fator de temperatura T','derate',1,0.000001,1))+
    '<label>Parede adotada<select id="adopted"></select></label></div><div class="actions"><button type="submit">Calcular espessura</button>'+
    '<button class="secondary" type="button" id="print">Imprimir memória</button>'+
    '<button class="secondary" type="button" id="saveMemory">Salvar memória</button></div></form>'+
    '<section class="panel" id="result" aria-live="polite"></section>';
  options(get('material'),process ? sortedMaterials : base.pipelineMaterials.map(([name],i)=>[i,name]),
    process ? base.materials.findIndex(m=>m[0]==='A106-B') : base.pipelineMaterials.findIndex(([name])=>name===(id==='b318'?'API 5L X60':id==='nbr12712'?'API 5L Gr. B':'API 5L X52')));
  options(get('size'),[['all','Todas as bitolas'],...sizes.map(s=>[s,s])],sizes.find(s=>s.startsWith('14 (')));
  const inputs = get('inputs');
  function materialDefaults() {
    if (process) {
      const m = base.materials[get('material').value];
      get('w').value = m[16] ?? (String(m[15]).toLowerCase().startsWith('seamless') ? 1 : '');
    } else get('smys').value = base.pipelineMaterials[get('material').value][1].toFixed(3);
  }
  function wallOptions() {
    const entries = (wallsBySize.get(get('size').value) || []).map((d,i)=>[i,labelWall(d)+' · '+format(d[6])+' mm']);
    options(get('adopted'),[['auto','Menor parede que atende'],...entries],'auto');
  }
  function run() {
    states[id] = Object.fromEntries([...inputs.querySelectorAll('input,select')].map(el=>[el.id,el.value]));
    const result = get('result');
    result.innerHTML = '<h2>Memória de cálculo</h2>';
    if (!inputs.checkValidity()) {result.append('Revise os campos e informe os fatores aplicáveis.');return;}
    const value = field => get(field).valueAsNumber;
    const p = value('p')*{'MPa':1,'bar':0.1,'kgf/cm²':0.0980665,'psi':0.006894757293}[get('unit').value];
    const c = value('c'), tol = value('tol')/100, t = value('temperature');
    const m = process ? base.materials[get('material').value] : null;
    const factors = process ? lookupStress(m,t) : null;
    if (process && !factors) {
      result.append('Dados indisponíveis para esta condição. Confira a curva de tensão, o limite de temperatura, a categoria de Y e o fator de junta.');return;
    }
    const conditions = document.createElement('p');
    conditions.textContent = get('material').selectedOptions[0].textContent+
      ' · '+format(t)+' °C · Sobreespessura '+format(c)+' mm · Tolerância '+format(tol*100)+'%';
    result.append(conditions);
    const info = document.createElement('p');
    info.className = 'meta';
    info.textContent = process ?
      'P = '+format(p,3)+' MPa · S = '+format(factors.s)+' MPa · E = '+format(factors.e)+' · W = '+format(value('w'))+
      ' · Y = '+format(factors.y)+' · '+yCategories[factors.category]+' · A-1C, linha '+m[7]+', p. '+m[8]+' do PDF'+
      (m[9]?' · Notas '+m[9]:'') :
      'P = '+format(p,3)+' MPa · SMYS = '+format(value('smys'))+' MPa · F = '+format(value('f'))+
      ' · E = '+format(value('e'))+' · T = '+format(value('derate'));
    result.append(info);
    if (factors?.curve) {
      const note = document.createElement('p');
      note.className = 'meta';
      note.textContent = 'Temperatura mínima e requisitos de impacto sujeitos à verificação pela curva '+factors.curve+' da B31.3.';
      result.append(note);
    }
    const formula = document.createElement('p');
    formula.textContent = process ? 't = P × D / [2 × (S × E × W + P × Y)]' : 't = P × D / (2 × SMYS × F × E × T)';
    result.append(formula);
    const key = get('size').value, adopted = get('adopted').value;
    const rows = (key==='all' ? sizes : [key]).map(size=>{
      const walls = wallsBySize.get(size);
      const d = walls[0][4];
      const denominator = process ? factors.s*factors.e*value('w')+p*factors.y :
        value('smys')*value('f')*value('e')*value('derate');
      const pressureWall = p*d/(2*denominator);
      if (process && (pressureWall>=d/6 || p/(factors.s*factors.e)>0.385)) {
        return [size,format(d),'—','—','—','—','—','Fora da equação (3a)'];
      }
      const required = pressureWall+c, nominal = required/(1-tol);
      const pick = adopted==='auto' ? walls.find(w=>w[6]>=nominal) : walls[Number(adopted)];
      const margin = pick ? pick[6]*(1-tol)-required : null;
      return [size,format(d),format(pressureWall,3),format(required,3),format(nominal,3),
        pick ? labelWall(pick)+' · '+format(pick[6]) : 'Parede especial',format(margin,3),
        pick ? (pick[6]>=nominal ? 'Atende à pressão':'Parede insuficiente') : 'Sem parede tabulada'];
    });
    const grid = document.createElement('div');
    grid.className = 'grid';
    grid.append(table(['NPS (DN)','Ø ext. (mm)','t (mm)','t + c (mm)','Nominal mínima (mm)','Parede adotada (mm)','Folga (mm)','Verificação'],rows));
    result.append(grid);
    for (const cell of grid.querySelectorAll('tbody td:last-child')) cell.className = cell.textContent==='Atende à pressão'?'ok':'bad';
  }
  materialDefaults();
  if (states[id]) {
    for (const [field,val] of Object.entries(states[id])) if (field!=='adopted') get(field).value=val;
  }
  wallOptions();
  if (states[id]) get('adopted').value=states[id].adopted;
  get('material').onchange=()=>{materialDefaults();run();};
  get('size').onchange=()=>{wallOptions();run();};
  inputs.onchange = event => {if (!['material','size'].includes(event.target.id)) run();};
  inputs.onsubmit = event => {event.preventDefault();run();};
  get('print').onclick = () => window.print();
  get('saveMemory').onclick = () => {
    run();
    const detail = get('result').querySelector('tbody tr td:nth-child(3):not(:empty)');
    if (!detail || detail.textContent==='—') {
      window.alert('Calcule uma espessura válida antes de salvar.');return;
    }
    saveCalculation(id, title, get('material').selectedOptions[0].textContent+' · '+get('size').selectedOptions[0].textContent, states[id]);
  };
  run();
}
function catalog() {
  page.innerHTML='<h1>Materiais e dimensões</h1><p class="intro">ASME B31.3-2024 e ASME B36.10-2022</p><section class="panel">'+
    '<div class="fields"><label>Base<select id="dataset"><option value="dims">Dimensões</option><option value="mat">Materiais B31.3</option><option value="pipeline">Materiais de dutos da planilha</option></select></label>'+
    '<label>Buscar<input id="search" type="search" placeholder="Ex.: 14, A106 ou X52"></label></div><p class="meta" id="count"></p><div class="grid" id="records"></div></section>';
  function draw() {
    const datasets = {
      dims:[['NPS (DN)','Identificação','Schedule','Ø externo (mm)','Parede (mm)','lb/ft','kg/m'],base.dimensions.map(d=>[d[0],d[1],d[2],d[4],d[6],d[7],d[8]])],
      mat:[['Material','Família','UNS','Linha A-1C','Página do PDF','Fator E'],sortedMaterials.map(([i])=>{const m=base.materials[i];return [m[0],m[2],m[6],m[7],m[8],m[12]];})],
      pipeline:[['Material de referência','SMYS (MPa)'],base.pipelineMaterials]
    };
    const [headers,rows] = datasets[get('dataset').value];
    const filter = get('search').value.trim().toLocaleLowerCase('pt-BR');
    const values = rows.map(row=>row.map(v=>typeof v==='number'?v.toLocaleString('pt-BR',{maximumFractionDigits:3}):v??'—'))
      .filter(row=>row.join(' ').toLocaleLowerCase('pt-BR').includes(filter));
    get('count').textContent = values.length+' registros';
    get('records').replaceChildren(table(headers,values));
  }
  get('search').oninput=draw;
  get('dataset').onchange=draw;
  draw();
}
const homeModules = [
  ['base','catalog','Catálogo','Base de materiais e componentes',base.materials.length.toLocaleString('pt-BR')+' itens cadastrados'],
  ['pressao','spec','ESPEC','Normas e especificações técnicas','Normas e padrões técnicos'],
  ['calculo','math','Cálculo','Dimensionamento e listas técnicas','Dimensionamento e tensões'],
  ['bom','bom','BOM','Listas de materiais e estruturas','Estruturas técnicas'],
  ['mr','requests','Requisições','Solicitações de compra e insumos','Requisições de materiais'],
  ['po','supply','Suprimentos','Compras, cotações e estoque','Ordens de compra'],
  ['diligenciamento','tracking','Diligenciamento','Acompanhamento de entregas e prazos','Status de fornecedores'],
  ['site','site','Site','Gestão de obras e canteiros','Materiais de campo'],
  ['relatorios','reports','Relatórios','Indicadores, métricas e exportação','Painel gerencial'],
  ['rbac.html','admin','Administração','Usuários, permissões e configurações','Controle de acessos']
];
let activeSession = null;
let projectSettings = null;
const cardPermissions={catalog:'catalogo',spec:'espec',math:'calculo',bom:'bom',requests:'mr',supply:'po',
  tracking:'diligenciamento',site:'site',reports:'relatorios',admin:'admin'};
function can(module,action='read'){
  if(!window.germateServer)return true;
  const key=Object.keys(germatePolicy.actions).find(letter=>germatePolicy.actions[letter]===action);
  return Boolean(activeSession?.modules.find(entry=>entry.code===germatePolicy.codes[module])?.permissions[key==='X'?'export':key]);
}
async function authenticatedApi(path,options){
  const response=await fetch(path,options);
  const data=await response.json();
  if(!response.ok)throw Error(data.error || 'Operação indisponível.');
  return data;
}
function home() {
  page.innerHTML = '<section class="module-intro"><h1>Selecione um Módulo</h1><p>Acesse os módulos e ferramentas do sistema</p><p id="portalContext" hidden></p></section><div class="module-grid">'+
    homeModules.filter(([,art])=>can(cardPermissions[art])).map(([href,art,title,desc,action])=>{
      const access = href==='base' ? '<span class="access">Acessar módulo</span>' : '<i aria-hidden="true"></i>';
      const content = '<img class="module-icon" src="modulo-'+art+'.png" alt=""><h2>'+title+'</h2><p>'+desc+'</p><div class="module-action"><span>'+action+'</span>'+access+'</div>';
      return href ? '<a class="module-card" href="'+(art==='admin'?href:'#'+href)+'">'+content+'</a>' :
        '<article class="module-card unavailable" aria-disabled="true" title="Módulo indisponível">'+content+'</article>';
    }).join('')+'</div>';
  if(activeSession){
    const context=get('portalContext');
    context.textContent=activeSession.context.project.name+' · '+activeSession.context.discipline.name;
    context.hidden=false;
  }
}
function route() {
  const requested = location.hash.slice(1);
  const selected = modules.find(m=>m[0]===requested);
  const tool = Object.hasOwn(engineeringScreens,requested);
  const operational = ['bom','mr','po','diligenciamento','site','relatorios'].includes(requested);
  const id = selected?.[0] || (tool || operational || ['calculo','historico'].includes(requested) ? requested : 'inicio');
  const required = id==='base'?'catalogo':id==='pressao'?'espec':id==='inicio'?null:operational?id:'calculo';
  if(required && !can(required)){location.hash='inicio';return;}
  const inCalculation = id!=='inicio' && id!=='base' && !operational;
  document.body.classList.toggle('home', id==='inicio');
  document.body.classList.toggle('calculation', inCalculation);
  get('nav').hidden = id==='inicio' || inCalculation;
  get('calculationNav').hidden = !inCalculation;
  if (inCalculation) renderCalculationNav(id);
  const wallCalculation = ['b313','b314','b318','nbr15280','nbr12712'].includes(id);
  document.body.classList.toggle('wall-calculation', wallCalculation || tool);
  for (const link of get('nav').querySelectorAll('a')) {
    if (link.hash==='#'+id) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  get('location').textContent = selected?.[1] || (id==='calculo' ? 'Cálculo' : '');
  if (id==='inicio') home();
  else if (id==='calculo' || id==='historico') calculationDashboard(id==='historico');
  else if (id==='base') catalog();
  else if (id==='pressao') page.innerHTML='<h1>Pressão máxima admissível</h1><p class="intro">Tubulação × Flange · Comparação por bitola e temperatura</p>'+
    '<p><a class="primary" href="pressao.html">Abrir calculadora em página inteira</a></p><iframe src="pressao.html" title="Pressão máxima admissível — Tubulação × Flange"></iframe>';
  else if (wallCalculation) renderWallCalculation(id);
  else if (tool) renderEngineeringScreen(id);
  else if (operational) renderOperationalScreen(id);
  else calculator(...selected);
  window.scrollTo(0,0);
}
get('calcSearchForm').onsubmit = event => {
  event.preventDefault();
  const query = get('calcSearch').value.trim().toLocaleLowerCase('pt-BR');
  if (!query) return;
  const matches = (values) => values.join(' ').toLocaleLowerCase('pt-BR').includes(query);
  const record = calculationHistory().find(r=>matches([r.name,r.title,r.description]));
  const tool = calculationTools.find(t=>matches(t));
  if (record) {
    states[record.module] = record.inputs;
    if (location.hash==='#'+record.module) route();
    else location.hash = record.module;
  } else if (tool) location.hash = tool[0];
  else window.alert('Nenhuma memória ou norma encontrada.');
};
async function startPortal(){
  if(window.germateServer){
    try{
      activeSession=await authenticatedApi('/auth/session');
      document.querySelector('.profile strong').textContent=activeSession.user.name;
      document.querySelector('.profile small').textContent=activeSession.context.role.code;
      get('logout').hidden=false;
      get('logout').onclick=async()=>{
        try{await authenticatedApi('/auth/logout',{method:'POST'});location.assign('login.html');}
        catch(error){window.alert(error.message);}
      };
      if(can('calculo'))await refreshMemories();
      if(can('calculo'))projectSettings=(await authenticatedApi('/api/v1/admin/project-config')).settings;
    }catch{location.assign('login.html');return;}
  }
  window.addEventListener('hashchange',route);
  route();
}
startPortal();
