const {test}=require('node:test');
const assert=require('node:assert/strict');
const dataset=require('./engineering-fixture.cjs');
const {calculateEngineering}=require('../shared/engineeringCalculators.ts');
const {verifyCalculation}=require('./calculation-verification.cjs');

const common={material:0,temperature:100,unit:'MPa',p:4,c:1,tol:12.5,smys:350,f:0.6,e:0.9,derate:0.8,w:1,
  batch:['1/2 (15)','80 (2 000)','CUSTOM-test'],custom:{'CUSTOM-test':{od:2200,wall:30}}};

test('espessuras, tolerância e diâmetros de 80 pol e customizados',()=>{
  for(const module of ['b313','b314','b318','nbr15280','nbr12712']){
    const results=calculateEngineering(dataset,module,common);
    const [row,large,custom]=results.rows;
    const resistance=module==='b313'?20*6.894757293+4*0.4:350*0.6*0.9*0.8;
    assert.ok(Math.abs(row.pressureWall-4*21.3/(2*resistance))<1e-12);
    assert.equal(row.nominal,(row.pressureWall+1)/0.875);
    assert.equal(large.od,2032);
    assert.equal(custom.wall,30);
    const verified=verifyCalculation(dataset,{module,inputs:common,results,normativeDatasetVersion:dataset.normativeDatasetVersion},'user');
    assert.match(verified.data.calculationHash,/^[a-f0-9]{64}$/);
  }
});
test('pressão inversa, interpolação do flange e destaque simultâneo',()=>{
  const input={material:0,flange:0,class:900,w:1,corrosion:0,tolerance:12.5,
    cols:[{size:'80 (2 000)',wall:1},{size:'80 (2 000)',wall:1}],temperatures:[100]};
  const result=calculateEngineering(dataset,'pressao',input);
  const t=25.4*0.875;
  assert.ok(Math.abs(result.rows[0].pipes[0]-2*20*6.894757293*t/(2032-0.8*t)/0.0980665)<1e-10);
  assert.ok(Math.abs(result.rows[0].flange-(4000-2000*112/400)*0.07030695796)<1e-10);
  assert.deepEqual(result.failing,[true,true]);
  assert.equal(result.rows[0].minimum,result.rows[0].pipes[0]);
  assert.throws(()=>calculateEngineering(dataset,'pressao',{...input,cols:[{size:'80 (2 000)',wall:0}]}),/incompatível/);
});
