// Gerado por shared/build-engineering.cjs.
function interpolate(x, temperatures, values, flatEnd=false){
  if(x<=temperatures[0]) return values[0];
  for(let i=1;i<temperatures.length;i++){
    if(x===temperatures[i]) return values[i];
    if(x<temperatures[i]){
      const low=values[i-1], high=values[i];
      return low==null||high==null?null:low+(high-low)*(x-temperatures[i-1])/(temperatures[i]-temperatures[i-1]);
    }
  }
  return flatEnd?values.at(-1):null;
}
const yCategories=['Aços ferríticos','Aços austeníticos','Ligas de níquel (UNS da tabela)','Ferro fundido cinzento','Outros metais dúcteis'];
function yCategory(material){
  if(['N06617','N08800','N08810','N08825'].includes(material[6])) return 2;
  if(['Aço carbono','Aço de baixa e média liga'].includes(material[2])) return 0;
  if(material[2]==='Aço inoxidável'){
    const pNumber=String(material[14]).split(' • ')[0].replace(/(?:\s+(?:\([\da-z]+\)|…))+\s*$/,'').trim().split(/\s+/).at(-1);
    if(pNumber==='8'||['N08904','N08367'].includes(material[6])) return 1;
    if(pNumber==='7'||['S44300','S44600'].includes(material[6])) return 0;
    if(pNumber==='10H' && material[11]<=900) return 4;
    return null;
  }
  if(['Cobre e ligas','Níquel e ligas','Titânio e ligas','Zircônio e ligas','Alumínio e ligas'].includes(material[2])) return 4;
  return null;
}

                                     
                    
                                  
                
                                                                                    
                                                                    
                                         
  

const PRESSURE_UNITS = {'MPa':1,'bar':0.1,'kgf/cm²':0.0980665,'psi':0.006894757293};
const PSI_KGF = 0.07030695796;
const flangeClasses = [150,300,400,600,900,1500,2500];
const wallStandards = ['b313','b314','b318','nbr15280','nbr12712'];

function lookupEngineeringStress(base         , material     , celsius        ) {
  const f = celsius * 1.8 + 32;
  const minimum = Number(String(material[10]).replace('−','-'));
  const curve = /^[A-D]$/.test(String(material[10])) ? material[10] : null;
  if ((!Number.isFinite(minimum) && !curve) || (Number.isFinite(minimum) && f < minimum) ||
      f > Number(material[11]) || (String(material[9]).split(', ').includes('8a') && f > 366)) return null;
  const points = base.stress[material[8]+':'+material[7]];
  const page = Number(material[8]);
  const metricGrid = (page >= 361 && page <= 363) || page >= 381;
  const indices = base.temperatures.flatMap((temp,i)=>
    (metricGrid ? temp <= 700 : ![150,250,350,450,550].includes(temp)) ? [i] : []);
  const stress = interpolate(f,indices.map(i=>base.temperatures[i]),indices.map(i=>points?.[i]));
  const category = yCategory(material);
  const y = category == null ? null : interpolate(f,[900,950,1000,1050,1100,1150,1200,1250],base.y[category],true);
  const e=Number(material[12]);
  if (!(stress > 0) || y == null || !(e > 0)) return null;
  return {s:stress*6.894757293,e,y,category,curve};
}

function engineeringNumber(input         , name        , min        , max = Infinity) {
  const value=typeof input==='number'||typeof input==='string'&&input.trim() ? Number(input) : NaN;
  if(!Number.isFinite(value)||value<min||value>max)throw new RangeError('Valor inválido: '+name+'.');
  return value;
}

function engineeringRow(rows       , key         , name        ) {
  const index=engineeringNumber(key,name,0,rows.length-1);
  if(!Number.isInteger(index)||!rows[index])throw new RangeError('Registro inválido: '+name+'.');
  return rows[index];
}

function pipeDimensions(base         , size        , custom        ={}) {
  if(Object.hasOwn(custom,size)){
    if(!/^CUSTOM-[a-z0-9-]{1,44}$/i.test(size))throw new RangeError('Identificador customizado inválido.');
    const {od,wall}=custom[size]||{};
    const d=engineeringNumber(od,'OD customizado',0.01,100000);
    const t=engineeringNumber(wall,'Parede customizada',0.001);
    if(t>=d/2)throw new RangeError('A parede deve ser inferior à metade do OD.');
    return [[size,'Customizado',null,null,d,t/25.4,t,null,null]];
  }
  const walls=base.dimensions.filter(row=>row[0]===size).sort((a,b)=>Number(a[6])-Number(b[6]));
  if(!walls.length)throw new RangeError('Bitola indisponível.');
  return walls;
}

function wallConditions(base         , standard        , input        ) {
  const process=standard==='b313';
  if(!wallStandards.includes(standard))throw new RangeError('Método de cálculo indisponível.');
  const material=engineeringRow(process?base.materials:base.pipelineMaterials,input.material,'material');
  if(!Object.hasOwn(PRESSURE_UNITS,input.unit))throw new RangeError('Unidade de pressão inválida.');
  const p=engineeringNumber(input.p,'pressão',0)*PRESSURE_UNITS[input.unit                               ];
  const temperature=engineeringNumber(input.temperature,'temperatura',-273.15);
  const c=engineeringNumber(input.c,'corrosão',0);
  const tolerance=engineeringNumber(input.tol,'tolerância',0,99.99)/100;
  const extra=c+(process?engineeringNumber(input.groove??0,'rosca / escavação',0):0);
  let factors;
  if(process){
    const found=lookupEngineeringStress(base,material,temperature);
    if(!found)throw new RangeError('Tensão, fator de junta ou coeficiente Y indisponível nesta temperatura.');
    factors={...found,multiplier:engineeringNumber(input.w,'W',Number.EPSILON,1),derate:1};
  }else{
    let design=input.f;
    if(input.locationClass && input.locationClass!=='custom'){
      const classes                       =standard==='b318'?{'1-1':0.80,'1-2':0.72,'2':0.60,'3':0.50,'4':0.40}:
        standard==='nbr12712'?{'1':0.72,'2':0.60,'3':0.50,'4':0.40}:{};
      if(!Object.hasOwn(classes,input.locationClass))throw new RangeError('Classe de locação inválida.');
      design=classes[input.locationClass];
    }
    factors={s:engineeringNumber(input.smys,'SMYS',Number.EPSILON),e:engineeringNumber(input.e,'E',Number.EPSILON,1),y:0,
      multiplier:engineeringNumber(design,'F',Number.EPSILON,1),derate:engineeringNumber(input.derate,'T',Number.EPSILON,1)};
  }
  return {p,extra,tolerance,process,factors};
}

function engineeringWallRow(conditions                                   , walls       , choice         ) {
  const {p,extra,tolerance,process,factors}=conditions;
  const {s,e,y,multiplier,derate}=factors;
  const od=Number(walls[0][4]);
  const resistance=s*e*multiplier*derate+p*y;
  const pressureWall=p*od/(2*resistance);
  if(!Number.isFinite(pressureWall)||!Number.isFinite(resistance)||resistance<=0)throw new RangeError('Resultado fora do intervalo numérico.');
  const usable=!process || pressureWall<od/6 && p/(s*e)<=0.385;
  const required=usable?pressureWall+extra:null;
  const nominal=required===null?null:required/(1-tolerance);
  if(nominal!==null&&!Number.isFinite(nominal))throw new RangeError('Espessura fora do intervalo numérico.');
  const pick=nominal===null?null:walls[0][1]==='Customizado'?walls[0]:choice==null||choice==='auto'?
    walls.find(row=>Number(row[6])>=nominal)??null:engineeringRow(walls,choice,'schedule');
  return {od,e,multiplier,pressureWall:usable?pressureWall:null,required,nominal,wall:pick?.[6]??null,schedule:pick,
    status:!usable?'Fora de (3a)':!pick?'Sem parede tabulada':Number(pick[6])>=Number(nominal)?'✓ OK':'Insuficiente'};
}

function calculatePressure(base         , input        ) {
  const m=engineeringRow(base.materials,input.material,'material');
  const flange=engineeringRow(base.flangeMaterials,input.flange,'flange');
  const classIndex=flangeClasses.indexOf(engineeringNumber(input.class,'classe',150,2500));
  if(classIndex===-1)throw new RangeError('Classe de flange indisponível.');
  const w=engineeringNumber(input.w,'W',Number.EPSILON,1);
  const corrosion=engineeringNumber(input.corrosion,'corrosão',0);
  const tolerance=engineeringNumber(input.tolerance,'tolerância',0,99.99)/100;
  if(!Array.isArray(input.cols)||input.cols.length<1||input.cols.length>15||
    !Array.isArray(input.temperatures)||input.temperatures.length<1||input.temperatures.length>100)throw new RangeError('Confira as bitolas e temperaturas.');
  const pipes=input.cols.map((col        )=>{
    const row=engineeringRow(base.dimensions,col?.wall,'schedule de tubo');
    if(row[0]!==col.size)throw new RangeError('Schedule incompatível com a bitola.');
    return row;
  });
  const rating=base.flanges.filter(r=>r[1]===flange[4]);
  if(!rating.length)throw new RangeError('Curva de pressão do flange indisponível.');
  const rows=input.temperatures.map((value         )=>{
    const temperature=engineeringNumber(value,'temperatura',-273.15,2000);
    const rawFlange=interpolate(temperature*1.8+32,rating.map(r=>r[4]),rating.map(r=>r[7+classIndex]));
    const flangePressure=rawFlange==null?null:rawFlange*PSI_KGF;
    const factors=lookupEngineeringStress(base,m,temperature);
    const pressures=pipes.map((row     )=>{
      const t=Number(row[6])*(1-tolerance)-corrosion, d=Number(row[4]);
      if(!factors||!(t>0&&t<d/6))return null;
      const {s,e,y}=factors;
      const p=2*s*e*w*t/(d-2*y*t);
      return p/(s*e)<=0.385?p/PRESSURE_UNITS['kgf/cm²']:null;
    });
    const values=[...pressures,flangePressure];
    return {temperature,flange:flangePressure,pipes:pressures,minimum:values.every(v=>v!==null)?Math.min(...values            ):null};
  });
  return {rows,failing:pipes.map((_     ,i        )=>rows.some((row                                            )=>
    row.flange!==null&&row.pipes[i]!==null&&row.pipes[i] <row.flange))};
}

function calculateEngineering(base         , standard        , input        ) {
  if(standard==='pressao')return calculatePressure(base,input);
  const conditions=wallConditions(base,standard,input);
  const sizes=input.batch??(input.size&&input.size!=='all'?[input.size]:null);
  if(!Array.isArray(sizes)||!sizes.length||sizes.length>150||new Set(sizes).size!==sizes.length)throw new RangeError('Selecione bitolas únicas para o lote.');
  return {rows:sizes.map(size=>{
    if(typeof size!=='string')throw new RangeError('Bitola inválida.');
    return {size,...engineeringWallRow(conditions,pipeDimensions(base,size,input.custom),input.schedules?.[size]??input.adopted)};
  })};
}

const engineeringCalculators={calculateEngineering,wallConditions,engineeringWallRow,pipeDimensions,lookupEngineeringStress,yCategory,yCategories};
if(typeof module!=='undefined'&&module.exports)module.exports=engineeringCalculators;
else Object.assign(globalThis,{engineeringCalculators});
