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
