const {createHash}=require('node:crypto');
const {calculateEngineering}=require('../shared/engineeringCalculators.ts');

function comparable(actual,expected){
  if(typeof expected==='number')return typeof actual==='number'&&Math.abs(actual-expected)<=1e-4;
  if(actual===expected)return true;
  if(!actual||!expected||typeof actual!=='object'||typeof expected!=='object'||Array.isArray(actual)!==Array.isArray(expected))return false;
  const keys=Object.keys(expected);
  return Object.keys(actual).length===keys.length&&keys.every(key=>Object.hasOwn(actual,key)&&comparable(actual[key],expected[key]));
}
function canonical(value){
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
  return value;
}
const digest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

function verifyCalculation(dataset,submitted,user){
  if(!dataset)return {status:503,error:'Base normativa indisponível.'};
  if(submitted?.normativeDatasetVersion!==dataset.normativeDatasetVersion)return {status:422,error:'A versão da base da memória precisa ser atualizada.'};
  let results;
  try{
    results=calculateEngineering(dataset,submitted.module,submitted.inputs);
  }catch(error){return {status:422,error:error.message};}
  if(!comparable(submitted.results,results))return {status:422,error:'Os resultados enviados divergem do recálculo do servidor.'};
  const evidence={module:submitted.module,inputs:submitted.inputs,results,normativeDatasetVersion:dataset.normativeDatasetVersion,verifiedBy:user};
  const data={module:submitted.module,title:submitted.title,description:submitted.description,date:submitted.date,...evidence,
    calculationHash:digest(evidence)};
  return {data};
}

module.exports={verifyCalculation,digest};
