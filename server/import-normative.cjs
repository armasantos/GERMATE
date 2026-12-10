const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

const [legacyData,legacyPressure,flangeReference]=process.argv.slice(2);
if(!flangeReference){
  console.error('Uso: node import-normative.cjs <dados.js legado> <pressao.html legado> <B16.5 JSON integral>');
  process.exit(1);
}

function literal(source,name){
  const prefix='const '+name+' = ';
  const line=source.split(/\r?\n/).find(line=>line.startsWith(prefix));
  if(!line)throw Error('Base legada ausente: '+name);
  return JSON.parse(line.slice(prefix.length).replace(/;\s*$/,''));
}
const base=literal(fs.readFileSync(legacyData,'utf8'),'base');
const pressure=literal(fs.readFileSync(legacyPressure,'utf8'),'data');
const reference=JSON.parse(fs.readFileSync(flangeReference,'utf8'));
if(base.dimensions.length!==779||base.materials.length!==1444||Object.keys(base.stress).length!==548||
  reference.ratings.length!==1672||Object.keys(reference.notes).length!==90||
  pressure.correlations[0].length!==46||pressure.correlations[1].length!==8)throw Error('Contagens incompatíveis com a base aprovada v11.');
const target=process.env.GERMATE_NORMATIVE_FILE||path.join(__dirname,'private','normative-v11.json');
fs.mkdirSync(path.dirname(target),{recursive:true});
fs.writeFileSync(target,JSON.stringify({...base,...pressure,normativeDatasetVersion:'v11-2026.12',flangeReference:reference})+'\n',{flag:'wx'});
console.log('Base privada v11 importada.');
