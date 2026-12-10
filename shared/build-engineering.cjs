const fs=require('node:fs');
const path=require('node:path');
const {stripTypeScriptTypes}=require('node:module');
const root=path.resolve(__dirname,'..');
const target=['site','dist'].map(folder=>path.join(root,folder)).find(folder=>fs.existsSync(path.join(folder,'index.html')));
const source=fs.readFileSync(path.join(__dirname,'engineeringCalculators.ts'),'utf8');
const output='// Gerado por shared/build-engineering.cjs.\n'+stripTypeScriptTypes(source,{mode:'strip'});
fs.writeFileSync(path.join(target,'engineering-calculators.js'),output);
