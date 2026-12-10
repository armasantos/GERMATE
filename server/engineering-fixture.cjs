const dataset={
  normativeDatasetVersion:'fixture-2026.12',
  dimensions:[
    ['1/2 (15)','STD',40,0.5,21.3,0.109,2.77,0,0],
    ['80 (2 000)',null,null,80,2032,1,25.4,0,0]
  ],
  materials:[['MATERIAL DE TESTE',null,'Aço carbono',null,null,null,null,1,360,'',-20,900,1,null,null,'Seamless',1]],
  stress:{'360:1':[20,20]}, temperatures:[100,500],
  y:Array.from({length:5},()=>[0.4,0.4,0.4,0.4,0.4,0.4,0.4,0.4]),
  pipelineMaterials:[['TUBO DE TESTE',350]],
  flanges:[
    [null,'FC-TEST',null,'psig',100,null,null,1000,2000,2500,3000,4000,5000,6000],
    [null,'FC-TEST',null,'psig',500,null,null,500,1000,1250,1500,2000,2500,3000]
  ],
  flangeMaterials:[['FLANGE DE TESTE',null,null,'1.1','FC-TEST']],
  flangeNotes:{},correlations:[[],[]]
};

module.exports=dataset;
