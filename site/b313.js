function drawPipeSection(od, wall, corrosion, required) {
  const centerX = 95, centerY = 123, outer = 65;
  const id = Math.max(0, od - 2 * wall);
  // Enlarge thin walls in this schematic so that the dimension arrows fit.
  const inner = Math.min(53, outer * id / od);
  const corrosionBand = corrosion > 0 ? Math.min(outer - inner, Math.max(4, (outer - inner) * corrosion / wall)) : 0;
  const innerLeft = centerX - inner, innerRight = centerX + inner;
  const corrosionRadius = inner + corrosionBand;
  const erosionX = centerX + corrosionRadius * .64;
  const erosionY = centerY + corrosionRadius * .77;

  get('pipeDiagram').innerHTML = `<svg viewBox="0 0 219 240" role="img" aria-labelledby="pipeTitle">
    <title id="pipeTitle">Seção esquemática do tubo com cotas dos diâmetros e da parede</title>
    <defs>
      <marker id="dimArrow" markerWidth="6" markerHeight="5" refX="5.5" refY="2.5" orient="auto-start-reverse">
        <path d="M0 0 6 2.5 0 5 1.5 2.5z" fill="#435867"/>
      </marker>
    </defs>
    <g class="pipe-guides">
      <path d="M30 23V123 M160 23V123 M${innerLeft} 43V123 M${innerRight} 43V123"/>
      <g marker-start="url(#dimArrow)" marker-end="url(#dimArrow)">
        <path d="M30 27H160"/>
        <path d="M${innerLeft} 46H${innerRight}"/>
      </g>
    </g>
    <circle cx="${centerX}" cy="${centerY}" r="${outer}" fill="#c8d3dc" stroke="#455663"/>
    <circle cx="${centerX}" cy="${centerY}" r="${corrosionRadius}" fill="#8e9aa4" stroke="#536574"/>
    <circle cx="${centerX}" cy="${centerY}" r="${inner}" fill="#fff" stroke="#536574"/>
    <g class="pipe-guides" marker-end="url(#dimArrow)">
      <path d="M174 123H160"/>
      <path d="M${innerRight - 13} 123H${innerRight}"/>
      <path d="M123 146L${erosionX} ${erosionY}"/>
      <path d="M159 174L147 163"/>
      <path d="M104 158L107 171"/>
      <path d="M116 202L111 187"/>
    </g>
    <text x="95" y="23" text-anchor="middle">OD = ${od.toFixed(1)} mm</text>
    <text x="95" y="42" text-anchor="middle">ID = ${id.toFixed(1)} mm</text>
    <text x="130" y="117" text-anchor="end">t<tspan class="pipe-subscript">nom</tspan></text>
    <text x="130" y="132" text-anchor="end">${wall.toFixed(2)} mm</text>
    <text x="160" y="175">t<tspan class="pipe-subscript">corrosão</tspan></text>
    <text x="160" y="188">${corrosion.toFixed(1)} mm</text>
    <text x="120" y="212">t<tspan class="pipe-subscript">min</tspan> = ${required.toFixed(2)} mm</text>
  </svg>`;
}

function renderWallCalculation(module) {
  const process = module==='b313';
  const gas = module==='b318';
  const terrestrial = module==='nbr15280';
  const distribution = module==='nbr12712';
  const locational = gas || distribution;
  const compactPipeline = locational || terrestrial;
  const standard = modules.find(([id])=>id===module)[1];
  const subtitle = gas ? 'dutos de transporte e distribuição de gás' :
    terrestrial ? 'dutos terrestres conforme a ABNT NBR 15280-1' :
    distribution ? 'redes de distribuição de gás conforme a ABNT NBR 12712' : 'dutos de transporte de líquidos (oleodutos e adutoras)';
  const reference = process ? 'Process Piping (Ed. 2024)' :
    gas ? 'Gas Transmission &amp; Distribution Piping Systems' :
    terrestrial ? 'Dutos Terrestres — Projeto' : distribution ? 'Redes de Distribuição de Gás — Projeto' : 'Pipeline Transportation Systems';
  const locationClasses = distribution ? [
    ['1',0.72,'Classe 1'], ['2',0.60,'Classe 2'], ['3',0.50,'Classe 3'], ['4',0.40,'Classe 4']
  ] : [
    ['1-1',0.80,'Classe 1 · Divisão 1'],
    ['1-2',0.72,'Classe 1 · Divisão 2'],
    ['2',0.60,'Classe 2'],
    ['3',0.50,'Classe 3'],
    ['4',0.40,'Classe 4']
  ];
  const denominator = process ? '2(S · E · W + P · Y)' : '2 · S · E · F';
  const initialSizes = process ? ['1/2','3/4','1','1 1/2','2','3','4','6','8','10','12'] : gas ?
    ['1/2','3/4','1','1 1/2','2','3','4','8','10','12','14','16'] :
    ['1/2','3/4','1','1 1/2','2','3','4','6','10','12','14','16'];
  const previous = states[module] || {};
  const custom = {...previous.custom};
  const available = [...sizes.slice(sizes.indexOf('1/2 (15)')),...Object.keys(custom)];
  const getWalls = size=>Object.hasOwn(custom,size)?engineeringCalculators.pipeDimensions(base,size,custom):wallsBySize.get(size);
  const selected = new Set((Array.isArray(previous.batch) ? previous.batch :
    previous.size==='all' ? available : previous.size ? [previous.size] :
    initialSizes.map(n=>available.find(s=>s.startsWith(n+' (')))).filter(size=>available.includes(size)));
  const schedules = {...previous.schedules};
  if (previous.size && /^\d+$/.test(previous.adopted)) schedules[previous.size]=previous.adopted;
  const rowsBySize = new Map();
  let activeSize = previous.focus || (process ? '6 (150)' : '16 (400)');
  page.innerHTML = '<div class="calc-crumb"><a href="#inicio">GERMATE</a> › <a href="#calculo">Cálculo</a> › <b>Espessura de Parede ('+standard+')</b></div>'+
    '<div class="wall-content"><div class="wall-heading"><div><h1>Cálculo de Espessura de Parede - '+standard+'</h1>'+
    '<span class="wall-ref">Norma Ref: '+standard+' — '+reference+'</span>'+
    '<p>Cálculo da espessura mínima por pressão interna para '+(process?'tubulações':subtitle)+'</p></div>'+
    '<div class="wall-actions"><button type="button" id="saveMemory">▣ Salvar Memória</button><button type="button" id="print">▤ Gerar Relatório PDF</button>'+
    '<button type="button" class="wall-primary" id="emit">Emitir para Especificação</button></div></div>'+
    '<div class="wall-layout"><div class="wall-main">'+
    '<form class="wall-panel'+(compactPipeline?' wall-pipeline wall-pipeline-compact':process?'':' wall-pipeline')+'" id="inputs"><h2>Dados de Entrada</h2><div class="wall-fields wall-material">'+
    (process ?
    '<label>Material (ASTM Code)<select id="material"></select></label>'+
    '<label>Tensão Admissível (S)<output id="stress313">—</output></label>'+
    '<label>Fator de Junta (E)<output id="joint313">—</output></label>'+
    num('Fator Red. Junta Soldada (W)','w',1,0.000001,1)+
    '<label>Coeficiente (Y)<output id="coef313">—</output></label>' :
    '<label>Material (Norma '+(terrestrial || distribution?'API / ABNT':'API')+')<select id="material"></select></label>'+
    num('Tensão Mínima de Escoamento SMYS (MPa)','smys',gas?413.68:358.53,0.000001)+
    (locational?'<label>Classe de Locação / Fator de Projeto (F)<select id="locationClass"></select></label>'+
      (distribution?num('Fator de Junta (E)','e',1,0.000001,1):''):
      terrestrial?num('Fator de Junta (E)','e',1,0.000001,1):
      num('Fator de Projeto (F)','f',0.72,0.000001,1)+num('Fator de Junta (E)','e',1,0.000001,1))+
    (gas || terrestrial?num('Fator de Temperatura (T)','derate',1,0.000001,1):''))+'</div>'+
    '<div class="wall-fields wall-service"><label>Pressão de Projeto (P)<span class="pressure-input"><input id="p" required type="number" step="any" min="0" value="'+(process?53:gas?98.5:terrestrial?72:distribution?35:85.6)+'">'+
    '<select id="unit" aria-label="Unidade de pressão"><option>kgf/cm²</option><option>bar</option><option>MPa</option><option>psi</option></select></span></label>'+
    num('Temperatura de Projeto (°C)','temperature',process?150:gas?50:terrestrial?55:distribution?40:60,-273.15)+num('Corrosão (mm)','c',projectSettings?.corrosion??(process?3:1.5))+
    num('Tolerância Fabr. (%)','tol',projectSettings?.tolerance??12.5,0,99.99)+(process?num('Rosca / Escavação (mm)','groove',0):'')+
    '<button type="submit" class="wall-primary">＋ Calcular Todos os DNs</button>'+
    (compactPipeline?'<details class="wall-factors"><summary>'+ (terrestrial?'Fator F':'Outros fatores')+'</summary>':'</div>')+
    (!compactPipeline&&!process?'<details class="wall-factors"><summary>Condições de cálculo</summary>':'')+
    (process?'':
    (locational?(distribution?num('Fator de temperatura (T)','derate',1,0.000001,1):num('Fator de Junta (E)','e',1,0.000001,1))+
      '<div id="customDesignFactor">'+num('Fator de Projeto (F) informado','f',distribution?0.50:0.60,0.000001,1)+'</div>':
      terrestrial?num('Fator de Projeto (F)','f',0.72,0.000001,1):
      num('Fator de temperatura (T)','derate',1,0.000001,1))+
    (compactPipeline?'<p>Informe T conforme o trecho e a temperatura de projeto.</p>':'')+
    '<p>Valores iniciais da memória de referência. Confira os fatores para a edição aplicável e as condições do trecho.</p></details>')+
    (compactPipeline?'</div>':'')+'</form>'+
    '<section class="wall-panel"><h2>'+(process?'Equação (3a) — ASME B31.3 (Espessura Mínima Requerida por Pressão Interna)':'Equação de Espessura — '+standard+' (Pressão Interna)')+'</h2>'+
    '<div class="wall-equation"><div class="fraction-equation">'+
    '<i>t<sub>m</sub> = </i><span><i>P · D</i><i id="wallDenominator">'+denominator+'</i></span><i> + c</i></div>'+
    '<ul><li><b>tₘ</b> · espessura mínima requerida</li><li><b>P</b> · pressão de projeto  ·  <b>D</b> · diâmetro externo</li>'+
    '<li><b>S</b> · '+(process?'tensão admissível do material':'tensão mínima de escoamento (SMYS)')+'</li><li><b>E</b> · fator de junta</li>'+
    (process?'<li><b>W</b> · fator de redução  ·  <b>Y</b> · coeficiente do material</li>':'<li><b>F</b> · fator de projeto <span id="temperatureFactorLegend" hidden> · <b>T</b> · fator de temperatura</span></li>')+
    '<li><b>c</b> · '+(process?'corrosão mais perda por rosca ou escavação':'sobreespessura de corrosão')+'</li></ul></div></section>'+
    '<section class="wall-panel"><h2>Seleção e Cálculo em Lote por Diâmetro Nominal (½″ a 80″)</h2>'+
    '<div class="wall-toolbar"><button type="button" id="allSizes">☑ Selecionar Todos (½″ – 80″)</button>'+
    '<button type="button" id="specRange">Faixa Padrão SPEC (½″ – 24″)</button><button type="button" id="largeRange">Grandes Diâmetros (26″ – 80″)</button><button type="button" id="addCustomSize">＋ Adicionar DN / OD Customizado</button><button type="button" id="clearSizes">Limpar Seleção</button>'+
    '<span id="sizeCount"></span><select id="batchAction" aria-label="Ações em lote"><option value="">Ações em Lote</option><option value="view">Alternar todas / selecionadas</option><option value="auto">Restaurar Schedule automático</option><option value="csv">Exportar selecionados</option></select></div>'+
    '<div class="wall-table grid" id="result"></div><div class="wall-toolbar wall-tail"><span id="calcStatus" role="status"></span>'+
    '<button type="button" id="exportSpec">Exportar para SPEC</button><button type="button" id="showMemory">Ver Memória Completa</button></div></section></div>'+
    '<aside class="wall-panel wall-side"><h2>Vínculos &amp; Verificação de Catálogo</h2>'+
    '<div class="wall-association"><b>Associação ao Catálogo</b><p><small>SPEC vinculada</small><strong>Sem vínculo cadastrado</strong></p>'+
    '<p><b>Item do Catálogo correspondente</b><small>Commodity Code</small><strong>Sem código cadastrado</strong></p>'+
    '<p class="wall-catalog-selection"><small>Material e parede selecionados</small><strong id="sideWall">—</strong></p></div>'+
    '<div id="pipeDiagram"></div><dl class="wall-status"><div><dt>Elaborado por</dt><dd>—</dd></div>'+
    '<div><dt>Revisado por</dt><dd>—</dd></div><div><dt>Status</dt><dd id="sideStatus"></dd></div></dl></aside></div></div>'+
    '<dialog id="customSize"><form id="customSizeForm"><h2>Adicionar DN / OD Customizado</h2>'+num('OD externo (mm)','customOd','',0.01,100000)+num('Parede nominal Tf (mm)','customWall','',0.001)+'<p id="customError" role="status"></p><button>Adicionar ao lote</button><button type="button" onclick="this.closest(\'dialog\').close()">Cancelar</button></form></dialog>'+
    '<dialog id="wallMemory"><h2>Memória de Cálculo — '+standard+'</h2><p id="memorySummary"></p><div class="grid" id="memoryRows"></div>'+
    '<form method="dialog"><button>Fechar</button></form></dialog>';
  const inputs = get('inputs');
  if(window.germateServer){
    get('saveMemory').hidden=!can('calculo','create');
    if(can('calculo','create')&&activeSession.context.discipline.id==='ALL'){
      const label=document.createElement('label'),select=document.createElement('select');
      select.setAttribute('aria-label','Disciplina da memória');
      select.add(new Option('Disciplina da memória',''));
      label.append(select);get('saveMemory').before(label);
      get('saveMemory').disabled=true;
      authenticatedApi('/api/v1/engineering/disciplines').then(({entries})=>{
        entries.forEach(entry=>select.add(new Option(entry.name,entry.id)));
        select.value=previous.discipline_id??'';
        const sync=()=>{states[module].discipline_id=select.value;get('saveMemory').disabled=!select.value;};
        select.onchange=sync;sync();
      }).catch(error=>{get('calcStatus').textContent=error.message;});
    }
    get('emit').hidden=true;
    get('exportSpec').hidden=!can('relatorios','export');
    get('print').hidden=!can('relatorios','export');
  }
  let selectedView = true;
  const materialOptions = process ? sortedMaterials.map(([i,name])=>[i,name==='A106-B'?'ASTM A106 Gr. B (Aço Carbono Sem Costura)':name]) :
    base.pipelineMaterials.map(([name],i)=>[i,name]).sort((a,b)=>a[1].localeCompare(b[1],'pt-BR'));
  const initialMaterial = process ? base.materials.findIndex(m=>m[0]==='A106-B') :
    base.pipelineMaterials.findIndex(([name])=>name===(gas?'API 5L X60':distribution?'API 5L Gr. B':'API 5L X52'));
  options(get('material'),materialOptions,materialOptions.some(([i])=>String(i)===String(previous.material))?previous.material:initialMaterial);
  const value = key=>get(key).valueAsNumber;
  const material = ()=>(process?base.materials:base.pipelineMaterials)[get('material').value];
  function setMaterialDefaults() {
    const m=material();
    if(process) get('w').value=m[16] ?? (String(m[15]).toLowerCase().startsWith('seamless')?'1':'');
    else get('smys').value=m[1].toFixed(3);
  }
  setMaterialDefaults();
  if(locational){
    const savedClass=locationClasses.find(([,f])=>f===Number(previous.f))?.[0];
    options(get('locationClass'),[...locationClasses.map(([key,f,label])=>[key,label+' — F = '+format(f)]),['custom','F informado']],
      previous.locationClass ?? (previous.f==null?(distribution?'3':'2'):savedClass ?? 'custom'));
  }
  const fields=['material','p','unit','temperature','c','tol',...(process?['groove','w']:['smys','f','e','derate']),...(locational?['locationClass']:[])];
  for (const key of fields.slice(1)) if (previous[key]!=null) get(key).value=previous[key];
  if(locational && get('locationClass').value==='custom') get('customDesignFactor').closest('details').open=true;

  function useRow(size) {
    activeSize=size;
    for (const row of get('result').querySelectorAll('tbody tr')) row.classList.toggle('focused',row.dataset.size===size);
    const result=rowsBySize.get(size);
    const pick=result?.pick;
    get('sideWall').textContent=pick ? material()[0]+' · '+size+' · '+labelWall(pick) : material()[0];
    get('sideStatus').textContent=result?.status==='✓ OK' ? 'Atende à espessura calculada' : result?.status || 'Aguardando cálculo';
    if (!pick) {get('pipeDiagram').textContent='';return;}
    drawPipeSection(pick[4], pick[6], value('c'), result.required);
  }
  const headers=['✓','DN (NPS)','Diâm. Ext. D (mm)','Fator E',process?'Fator W':'Fator F','Esp. Pressão t (mm)','Esp. Mín. Req. tₘ (mm)','Esp. c/ Tol. T (mm)',process?'Schedule Selecionado':'Schedule / Espessura','Esp. Com. Tf (mm)','Esp. Com. Tf (in)','Status'];
  function run() {
    const m=material(), temp=value('temperature');
    const location = locational ? locationClasses.find(([id])=>id===get('locationClass').value) : null;
    if(locational){
      get('customDesignFactor').hidden=Boolean(location);
      get('f').disabled=Boolean(location);
      if(location) get('f').value=location[1];
    }
    const factors=process ? lookupStress(m,temp) : {s:value('smys'),e:value('e')};
    const multiplier=process ? value('w') : value('f');
    const temperatureFactor=process ? 1 : value('derate');
    if(process){
      get('stress313').textContent=factors ? format(factors.s/0.0980665,0)+' kgf/cm² · '+format(temp,0)+' °C' : 'Indisponível';
      get('stress313').title=factors ? format(factors.s)+' MPa' : '';
      get('joint313').textContent=format(m[12]);
      get('coef313').textContent=factors ? format(factors.y)+' · '+yCategories[factors.category] : 'Indisponível';
    } else {
      get('wallDenominator').textContent=denominator+(gas || temperatureFactor!==1?' · T':'');
      get('temperatureFactorLegend').hidden=!gas && temperatureFactor===1;
    }
    const valid=inputs.checkValidity() && factors;
        states[module]={...Object.fromEntries(fields.map(key=>[key,get(key).value])),
      batch:[...selected],schedules:{...schedules},custom:{...custom},focus:activeSize,discipline_id:states[module]?.discipline_id};
    let calculated;
    if(valid)try{calculated=engineeringCalculators.wallConditions(base,module,states[module]);}catch{}
    rowsBySize.clear();
    const rows=available.map(size=>{
      const walls=getWalls(size), od=walls[0][4];
      let result;
      if(calculated)try{result=engineeringCalculators.engineeringWallRow(calculated,walls,schedules[size]);}catch{}
      const {pressureWall:t,required,nominal,schedule:pick,status='Dados pendentes'}=result||{};
      rowsBySize.set(size,{status,pick,required});
      return ['',(Object.hasOwn(custom,size)?'OD '+format(od,1):size.split(' (')[0]+'″'),format(od,1),format(factors?.e),format(multiplier),format(t),format(required),format(nominal),'',
        format(pick?.[6]),format(pick?.[5],3),status];
    });
    const result=table(headers,rows);
    [...result.tBodies[0].rows].forEach((row,i)=>{
      const size=available[i];
      row.dataset.size=size;
      row.hidden=selectedView && selected.size>0 && !selected.has(size);
      const check=document.createElement('input');
      check.type='checkbox';check.checked=selected.has(size);check.setAttribute('aria-label','Selecionar '+size);
      check.onchange=()=>{if (check.checked) selected.add(size);else selected.delete(size);run();};
      row.cells[0].append(check);
      const menu=document.createElement('select');
      menu.setAttribute('aria-label','Schedule '+size);
      const suggested=rowsBySize.get(size).pick;
      const autoLabel=suggested && (!schedules[size] || schedules[size]==='auto') ? labelWall(suggested)+' (auto)' : 'Automático';
      options(menu,[['auto',autoLabel],...getWalls(size).map((d,index)=>[index,labelWall(d)+' · '+format(d[6])])],schedules[size]||'auto');
      row.cells[8].append(menu);
      menu.onchange=()=>{schedules[size]=menu.value;activeSize=size;run();get('result').querySelectorAll('select')[i]?.focus();};
      row.onclick=()=>{useRow(size);states[module].focus=size;};
      row.cells[11].className=rows[i][11]==='✓ OK'?'ok':'bad';
    });
    const scroll=get('result').scrollTop;
    get('result').replaceChildren(result);
    get('result').scrollTop=scroll;
    updateCount();
    const visible = selectedView && selected.size ? selected.size : available.length;
    get('calcStatus').textContent=valid ? 'Exibindo '+visible+' de '+available.length+' diâmetros (Faixa ½″ a 80″)' : 'Confira os campos e os fatores da condição selecionada.';
    useRow(rowsBySize.has(activeSize)?activeSize:available[0]);
  }
  function updateCount() {
    get('sizeCount').textContent=selected.size+' diâmetros selecionados';
    states[module].batch=[...selected];
  }
  function setRange(predicate) {
    selected.clear();
    available.filter(predicate).forEach(size=>selected.add(size));
    run();
  }
  function selectedRows() {
    return [...get('result').querySelectorAll('tbody tr')].filter(row=>selected.has(row.dataset.size)).map(row=>
      [...row.cells].slice(1).map((cell,i)=>i===7?(rowsBySize.get(row.dataset.size).pick ? labelWall(rowsBySize.get(row.dataset.size).pick) : '—'):cell.textContent));
  }
  function exportSpec() {
    const rows=selectedRows();
    if (!rows.length) {get('calcStatus').textContent='Selecione pelo menos uma bitola.';return;}
    const encode=value=>'"'+value.replaceAll('"','""')+'"';
    const csv=[headers.slice(1),...rows].map(row=>row.map(encode).join(';')).join('\r\n');
    const source=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=source;link.download=standard.replace('ASME ','').replaceAll(' ','-')+'-selecao-SPEC.csv';link.click();
    setTimeout(()=>URL.revokeObjectURL(source),1000);
  }
  get('material').onchange=setMaterialDefaults;
  if(locational) get('locationClass').onchange=()=>{
    if(get('locationClass').value==='custom') get('customDesignFactor').closest('details').open=true;
  };
  inputs.onchange=run;
  inputs.onsubmit=event=>{event.preventDefault();run();};
  get('allSizes').onclick=()=>setRange(()=>true);
  get('specRange').onclick=()=>setRange(size=>!Object.hasOwn(custom,size)&&getWalls(size)[0][3]<=24);
  get('largeRange').onclick=()=>setRange(size=>!Object.hasOwn(custom,size)&&getWalls(size)[0][3]>=26);
  get('addCustomSize').onclick=()=>get('customSize').showModal();
  get('customSizeForm').onsubmit=event=>{
    event.preventDefault();
    const od=value('customOd'),wall=value('customWall');
    const id='CUSTOM-'+crypto.randomUUID();
    try{engineeringCalculators.pipeDimensions(base,id,{[id]:{od,wall}});}
    catch(error){get('customError').textContent=error.message;return;}
    if(available.length>=150){get('customError').textContent='Limite de 150 bitolas por lote.';return;}
    custom[id]={od,wall};available.push(id);selected.add(id);activeSize=id;
    get('customSizeForm').reset();get('customError').textContent='';get('customSize').close();run();
  };
  get('clearSizes').onclick=()=>setRange(()=>false);
  get('batchAction').onchange=event=>{
    if(event.target.value==='auto'){selected.forEach(size=>delete schedules[size]);run();}
    if(event.target.value==='csv')exportSpec();
    if(event.target.value==='view'){selectedView=!selectedView;run();}
    event.target.value='';
  };
  get('saveMemory').onclick=()=>{
    if (!selected.size || ![...selected].some(size=>rowsBySize.get(size)?.required!=null)) {
      get('calcStatus').textContent='Selecione pelo menos uma bitola com cálculo válido.';return;
    }
    saveCalculation(module,standard,material()[0]+' · '+selected.size+' bitola(s)',states[module]);
  };
  get('showMemory').onclick=()=>{
    const m=material();
    const curve=process ? lookupStress(m,value('temperature'))?.curve : null;
    const source=process ? 'A-1C, linha '+m[7]+', p. '+m[8]+' do PDF'+
      (m[9]?' · Notas '+m[9]:'')+(curve?' · Verifique a temperatura mínima e o impacto pela curva '+curve+'.':'') :
      'SMYS '+format(value('smys'))+' MPa · F '+format(value('f'))+' · E '+format(value('e'))+' · T '+format(value('derate'));
    get('memorySummary').textContent=m[0]+' · '+format(value('p'))+' '+get('unit').value+' · '+format(value('temperature'))+' °C · '+source;
    get('memoryRows').replaceChildren(table(headers.slice(1),selectedRows()));
    get('wallMemory').showModal();
  };
  get('print').onclick=()=>window.print();
  get('emit').onclick=exportSpec;
  get('exportSpec').onclick=exportSpec;
  run();
}
