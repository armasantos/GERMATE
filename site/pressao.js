let pressureState;
function renderPressure() {
  const classes = [150,300,400,600,900,1500,2500];
  const psiToKgf = 0.07030695796;
  const defaultWall = size => wallsBySize.get(size).find(row=>String(row[2])==='40') || wallsBySize.get(size)[0];
  const state = pressureState ??= {
    pipe:base.materials.findIndex(m=>m[0]==='A106-B'),
    flange:pressureData.flangeMaterials.findIndex(m=>m[0]==='A105'),
    rating:900,corrosion:'1.6',tolerance:'12.5',w:'1',
    temperatures:[38,100,150,200,250,300],
    pipes:['2','4','6','8','10','12','14'].map(n=>{
      const size=sizes.find(s=>s.startsWith(n+' ('));
      return {size,wall:defaultWall(size)};
    })
  };

  page.innerHTML='<div class="calc-crumb"><a href="#inicio">GERMATE</a> › <a href="#calculo">Cálculo</a> › <b>Pressão Máxima Admissível</b></div>'+
    '<div class="wall-content pressure-content"><div class="wall-heading"><div><h1>Pressão Máxima Admissível — Tubulação × Flange</h1>'+
    '<span class="wall-ref">ASME B31.3-2024 · ASME B16.5-2025</span><p>Compare os limites de pressão por bitola, Schedule e temperatura.</p></div>'+
    '<div class="wall-actions"><button type="button" id="pressureCatalogButton">Correlação de Materiais</button>'+
    '<button type="button" id="pressurePrint" class="wall-primary">Gerar Relatório PDF</button></div></div>'+
    '<div class="wall-layout"><div class="wall-main">'+
    '<section class="wall-panel"><h2>Dados de Entrada</h2><div class="wall-fields pressure-fields">'+
    '<label for="pipe">Material da Tubulação<select id="pipe"></select></label>'+
    '<label for="flange">Material do Flange<select id="flange"></select></label>'+
    '<label for="class">Classe do Flange<select id="class"></select></label>'+
    num('Corrosão (mm)','corrosion',state.corrosion)+num('Tolerância de parede (%)','tolerance',state.tolerance,0,99.99)+
    num('Fator de Junta Soldada (W)','w',state.w,0.000001,1)+'</div></section>'+
    '<section class="wall-panel"><h2>Pressão Admissível do Tubo e do Flange</h2><div class="wall-equation">'+
    '<div class="fraction-equation" aria-label="P igual a dois S E W t dividido por D menos dois Y t">'+
    '<i>P = </i><span><i>2 · S · E · W · t</i><i>D − 2 · Y · t</i></span></div>'+
    '<ul><li><b>Tubo</b> · ASME B31.3, equação (3a) isolada para P</li><li><b>t</b> · parede nominal após tolerância e corrosão</li>'+
    '<li><b>Flange</b> · tabela pressão × temperatura da ASME B16.5</li>'+
    '<li><b>Limite do conjunto</b> · menor pressão calculada para a temperatura</li></ul></div></section>'+
    '<section class="wall-panel"><h2>Comparação por Diâmetro e Temperatura</h2>'+
    '<div class="wall-toolbar"><button id="addPipe" type="button">＋ Adicionar Tubo</button><button id="removePipe" type="button">Remover Último Tubo</button>'+
    '<button id="addTemp" type="button">＋ Adicionar Temperatura</button><button id="removeTemp" type="button">Remover Última Temperatura</button></div>'+
    '<div class="grid pressure-grid"><table class="pressure-table" aria-label="Pressões admissíveis em kgf/cm²"><thead id="head"></thead><tbody id="body"></tbody></table></div>'+
    '<div class="pressure-legend"><span><i></i> Tubo abaixo da pressão do flange</span><span>— Dado indisponível</span><span>Pressões em kgf/cm²</span></div></section></div>'+
    '<aside class="wall-panel wall-side pressure-side"><h2>Verificação Tubulação × Flange</h2>'+
    '<div class="wall-association"><b>Referências do Cálculo</b><p><small>Tubo · ASME B31.3</small><strong id="pressurePipeSource"></strong></p>'+
    '<p><small>Flange · ASME B16.5</small><strong id="pressureFlangeSource"></strong></p></div>'+
    '<div class="pressure-summary"><h3>Resumo da Comparação</h3><strong id="pressureFailCount"></strong><p id="status" role="status"></p></div>'+
    '<details class="pressure-notes"><summary>Notas do grupo do flange</summary><p id="flangeNotes"></p></details></aside></div></div>'+
    '<dialog class="pressure-catalog" id="catalog"><div class="pressure-catalog-title"><h2>Correlação entre tubos, flanges e conexões</h2>'+
    '<form method="dialog"><button>Fechar</button></form></div>'+
    '<p>Cadastro de referência para consulta de combinações de materiais.</p>'+
    '<label for="catalogSheet">Tabela<select id="catalogSheet"><option>Correlação Tubos x Flanges</option><option>Notas Técnicas</option></select></label>'+
    '<button type="button" id="catalogAdd">Adicionar linha</button><p id="catalogStatus" role="status"></p>'+
    '<div class="grid"><table id="catalogTable"><thead></thead><tbody></tbody></table></div></dialog>'+
    '<dialog class="pressure-catalog pressure-editor" id="catalogEditor"><form id="catalogForm"><h2 id="catalogTitle"></h2><div id="catalogFields"></div>'+
    '<div class="wall-actions"><button class="wall-primary" type="submit">Salvar</button><button type="button" id="catalogCancel">Cancelar</button></div></form></dialog>';

  const flangeOptions=pressureData.flangeMaterials.map((m,i)=>[i,m[0]+' · '+m[1]+' · '+m[3]])
    .sort((a,b)=>a[1].localeCompare(b[1],'pt-BR'));
  options(get('pipe'),sortedMaterials,state.pipe);
  options(get('flange'),flangeOptions,state.flange);
  options(get('class'),classes.map(c=>[c,'Classe '+c]),state.rating);
  get('pressurePrint').hidden=!can('relatorios','export');
  get('pressurePrint').onclick=()=>window.print();
  get('pressureCatalogButton').onclick=()=>get('catalog').showModal();
  wirePressureCatalog();

  function calculatePipe(factors, wall, w, corrosion, tolerance) {
    if(!factors || !(w>0 && w<=1 && corrosion>=0 && tolerance>=0 && tolerance<100))return null;
    const t=wall[6]*(1-tolerance/100)-corrosion, d=wall[4];
    if(!(t>0 && t<d/6))return null;
    const p=2*factors.s*factors.e*w*t/(d-2*factors.y*t);
    return p/(factors.s*factors.e)<=.385 ? p/.0980665 : null;
  }

  function draw() {
    const material=base.materials[state.pipe], flange=pressureData.flangeMaterials[state.flange];
    const ratings=pressureData.flanges.filter(r=>r[1]===flange[4]);
    const classIndex=classes.indexOf(state.rating);
    const pipeInputs=['w','corrosion','tolerance'].map(id=>get(id).valueAsNumber);
    const results=state.temperatures.map(temp=>{
      const flangePsi=ratings.length && temp!=null ? interpolate(temp*1.8+32,ratings.map(r=>r[4]),ratings.map(r=>r[7+classIndex])) : null;
      const factors=temp==null?null:lookupStress(material,temp);
      const flangePressure=flangePsi==null?null:flangePsi*psiToKgf;
      const pipes=state.pipes.map(({wall})=>calculatePipe(factors,wall,...pipeInputs));
      return {flange:flangePressure,pipes};
    });
    const failing=state.pipes.map((_,i)=>results.some(r=>r.flange!=null && r.pipes[i]!=null && r.pipes[i]<r.flange));
    const columns=table(['Temperatura (°C)',...state.pipes.map((_,i)=>'Tubo '+(i+1)),'Flange','Menor valor'],[]);
    const heads=columns.tHead.rows[0].cells;
    const appendSelect=(cell,label,entries,value,change)=>{
      const select=document.createElement('select');select.setAttribute('aria-label',label);
      options(select,entries,value);select.onchange=()=>{change(select.value);draw();get('head').querySelector('[aria-label="'+label+'"]')?.focus();};
      cell.append(select);
    };
    state.pipes.forEach((pipe,i)=>{
      const cell=heads[i+1], walls=wallsBySize.get(pipe.size);
      cell.classList.toggle('insuficiente',failing[i]);
      appendSelect(cell,'Diâmetro do tubo '+(i+1),sizes.map(size=>[size,size]),pipe.size,size=>{pipe.size=size;pipe.wall=defaultWall(size);});
      appendSelect(cell,'Parede do tubo '+(i+1),walls.map((wall,j)=>[j,[wall[1],wall[2]].filter(v=>v!=null).join(' / ') || format(wall[6])+' mm']),walls.indexOf(pipe.wall),index=>{pipe.wall=walls[index];});
      const description=document.createElement('small');description.textContent='Ø '+format(pipe.wall[4],1)+' · t '+format(pipe.wall[6])+' mm';
      cell.append(description);
    });
    heads[state.pipes.length+1].textContent='Flange '+flange[0]+' · Classe '+state.rating;
    get('head').replaceChildren(columns.tHead.rows[0]);
    const body=table([],results.map(r=>{
      const values=[...r.pipes,r.flange];
      return ['',...values.map(v=>format(v)),format(values.every(v=>v!=null)?Math.min(...values):null)];
    })).tBodies[0];
    [...body.rows].forEach((row,i)=>{
      const input=document.createElement('input');
      input.type='number';input.step='any';input.value=state.temperatures[i]??'';
      input.setAttribute('aria-label','Temperatura '+(i+1)+' em °C');
      input.onchange=()=>{state.temperatures[i]=Number.isFinite(input.valueAsNumber)?input.valueAsNumber:null;draw();};
      row.cells[0].append(input);
      failing.forEach((flag,k)=>row.cells[k+1].classList.toggle('insuficiente',flag));
      row.cells[state.pipes.length+1].classList.add('pressure-flange');
      row.cells[state.pipes.length+2].classList.add('pressure-minimum');
    });
    get('body').replaceChildren(...body.rows);
    const failCount=failing.filter(Boolean).length;
    const incomplete=results.some(r=>r.flange==null || r.pipes.includes(null));
    get('pressureFailCount').textContent=failCount+' de '+state.pipes.length+' tubos abaixo do flange';
    get('pressureFailCount').className=failCount?'bad':incomplete?'':'ok';
    get('status').textContent=(failCount?'As colunas destacadas ficam abaixo do flange em pelo menos uma temperatura.':
      incomplete?'As comparações disponíveis não apontaram tubos abaixo do flange.':'Todos os tubos analisados atingem a pressão do flange nas temperaturas informadas.')+
      (incomplete?' Confira os fatores e as faixas de aplicação para os resultados indisponíveis.':'');
    const curve=/^[A-D]$/.test(material[10])?' · Verifique a temperatura mínima pela curva '+material[10]+'.':'';
    get('pressurePipeSource').textContent='A-1C, linha '+material[7]+', p. '+material[8]+' · E '+format(material[12])+
      ' · Y: '+(yCategories[yCategory(material)]??'pendente')+(material[9]?' · Notas '+material[9]:'')+curve;
    get('pressureFlangeSource').textContent='Grupo '+flange[3]+' · Tabela '+flange[4]+(flange[6]?' · Notas '+flange[6]:'');
    get('flangeNotes').textContent=pressureData.flangeNotes[flange[4]]||'Sem notas para o grupo selecionado.';
    get('addPipe').disabled=state.pipes.length>=15;
    get('removePipe').disabled=state.pipes.length===1;
    get('removeTemp').disabled=state.temperatures.length===1;
  }
  get('pipe').onchange=()=>{
    state.pipe=Number(get('pipe').value);
    const material=base.materials[state.pipe];
    get('w').value=state.w=material[16]??(String(material[15]).toLowerCase().startsWith('seamless')?'1':'');
    draw();
  };
  get('flange').onchange=()=>{state.flange=Number(get('flange').value);draw();};
  get('class').onchange=()=>{state.rating=Number(get('class').value);draw();};
  for(const id of ['w','corrosion','tolerance'])get(id).onchange=()=>{state[id]=get(id).value;draw();};
  get('addPipe').onclick=()=>{state.pipes.push({...state.pipes.at(-1)});draw();};
  get('removePipe').onclick=()=>{state.pipes.pop();draw();};
  get('addTemp').onclick=()=>{state.temperatures.push((state.temperatures.at(-1)??0)+5);draw();};
  get('removeTemp').onclick=()=>{state.temperatures.pop();draw();};
  if(new URLSearchParams(location.search).get('catalog')==='1')get('catalog').showModal();
  draw();
}
function wirePressureCatalog(){
  const key='pressao-admissivel.correlacoes.v2';
  const sheets=pressureData.correlations;
  const headers=sheets.map(sheet=>sheet[0]);
  const status=get('catalogStatus'), editor=get('catalogEditor');
  let rows=sheets.map(sheet=>sheet.slice(1)), editing=null;
  let writable=!window.germateServer;
  status.textContent=writable?'Alterações salvas neste navegador.':'Cadastro de referência para consulta.';
  if(writable){
    try{
      const saved=localStorage.getItem(key);
      if(saved!==null){
        const parsed=JSON.parse(saved);
        if(!Array.isArray(parsed) || parsed.length!==headers.length || !parsed.every((sheet,i)=>Array.isArray(sheet)&&
          sheet.every(row=>Array.isArray(row)&&row.length===headers[i].length&&row.every(cell=>typeof cell==='string'))))
          throw Error('Formato inválido');
        rows=parsed;
      }
    }catch{
      writable=false;
      status.textContent='Cadastro salvo indisponível. Exibindo a tabela original.';
    }
  }
  const sheetIndex=()=>get('catalogSheet').selectedIndex;
  function save(index, updated){
    const next=rows.map((sheet,i)=>i===index?updated:sheet);
    try{localStorage.setItem(key,JSON.stringify(next));}
    catch{window.alert('Falha ao salvar no navegador.');return false;}
    rows=next;
    status.textContent='Alteração salva neste navegador.';
    render();
    return true;
  }

  function edit(index, rowIndex){
    editing={index,rowIndex};
    const row=rows[index][rowIndex];
    get('catalogTitle').textContent=row?'Editar linha':'Adicionar linha';
    get('catalogFields').replaceChildren(...headers[index].map((heading,i)=>{
      const label=document.createElement('label'), field=document.createElement('textarea');
      field.value=row?.[i]??'';
      field.required=index===0?i===1||i===2:i===0;
      label.textContent=heading;
      label.append(field);
      return label;
    }));
    editor.showModal();
  }

  function render(){
    const index=sheetIndex();
    const grid=table(writable?[...headers[index],'Ações']:headers[index],rows[index].map(row=>writable?[...row,'']:row));
    if(writable)[...grid.tBodies[0].rows].forEach((row,i)=>{
      const action=row.cells[row.cells.length-1];
      for(const title of ['Editar','Excluir']){
        const button=document.createElement('button');
        button.type='button';button.textContent=title;
        button.onclick=()=>{
          if(title==='Editar')edit(index,i);
          else if(window.confirm('Excluir esta linha do cadastro?'))save(index,rows[index].filter((_,j)=>j!==i));
        };
        action.append(button);
      }
    });
    get('catalogTable').replaceChildren(grid.tHead,grid.tBodies[0]);
  }
  get('catalogSheet').onchange=render;
  get('catalogAdd').hidden=!writable;
  get('catalogAdd').onclick=()=>edit(sheetIndex(),null);
  get('catalogCancel').onclick=()=>editor.close();
  get('catalogForm').onsubmit=event=>{
    event.preventDefault();
    const {index,rowIndex}=editing;
    const fields=[...get('catalogFields').querySelectorAll('textarea')];
    const missing=fields.find(field=>field.required&&!field.value.trim());
    if(missing){missing.focus();window.alert('Preencha os campos obrigatórios.');return;}
    const updated=rows[index].slice();
    updated[rowIndex??updated.length]=fields.map(field=>field.value.trim());
    if(save(index,updated))editor.close();
  };
  render();
}
