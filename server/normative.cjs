const fs=require('node:fs');
const path=require('node:path');

function loadDataset(){
  const file=process.env.GERMATE_NORMATIVE_FILE||path.join(__dirname,'private','normative-v11.json');
  if(!fs.existsSync(file))return null;
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  if(typeof data.normativeDatasetVersion!=='string'||
    !['dimensions','materials','temperatures','y','pipelineMaterials','flanges','flangeMaterials','correlations'].every(key=>Array.isArray(data[key]))||
    !data.stress||!data.flangeNotes)throw Error('Arquivo de base normativa inválido.');
  return data;
}

const sections={
  schedules:['dimensions'],
  materials:['materials','temperatures','stress','y','pipelineMaterials'],
  flanges:['flanges','flangeMaterials','flangeNotes','correlations','flangeReference']
};

module.exports={loadDataset,sections};
