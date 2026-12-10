const {fromModule,sourceModules,itemTables}=require('./engineering-schema.cjs');
const finalized=row=>['APROVADO','EMITIDO'].includes(row.status);

async function writeDetails(tx,record,payload,dataset,lookup,fail){
  const {module,id,source_id}=record;
  if(module==='calculo'){
    await tx.prepare('DELETE FROM calc_memory_diameter_rows WHERE calc_memory_id=?').run(id);
    const {inputs,results,normativeDatasetVersion:version,module:method}=payload;
    const material=[version,method,inputs.material].join(':');
    await tx.prepare('INSERT OR IGNORE INTO normative_materials VALUES (?,?,?,?)').run(material,version,Number(inputs.material),method);
    const rows=method==='pressao'?inputs.cols.map(c=>({size:c.size,schedule:dataset.dimensions[c.wall],od:dataset.dimensions[c.wall][4],wall:dataset.dimensions[c.wall][6],status:'MAWP'})):results.rows;
    const dimensions=new Map(dataset.dimensions.map((r,i)=>[JSON.stringify(r),i]));
    for(const [index,row] of rows.entries()){
      const dimension=row.schedule?dimensions.get(JSON.stringify(row.schedule)):undefined;
      const schedule=dimension===undefined?null:version+':'+dimension;
      if(schedule)await tx.prepare('INSERT OR IGNORE INTO pipe_schedules VALUES (?,?,?,?,?)').run(schedule,version,dimension,row.od,row.wall);
      await tx.prepare('INSERT INTO calc_memory_diameter_rows VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .run(id,index+1,row.size,material,schedule,row.od,row.pressureWall??null,row.required??null,row.nominal??null,row.wall??null,row.status);
    }
    return;
  }
  if(!Object.hasOwn(itemTables,module))return;
  const table=itemTables[module], items=payload.items??[];
  if(!Array.isArray(items)||items.length>500||items.some(item=>!item||typeof item!=='object'||Array.isArray(item)))fail(422,'Confira os itens do documento.');
  await tx.prepare('DELETE FROM '+table+' WHERE document_id=?').run(id);
  const source=source_id?await lookup(source_id,sourceModules[module]):null;
  if(source && (source.discipline_id!==record.discipline_id||!finalized(source)))fail(409,'A origem precisa estar aprovada na mesma disciplina.');
  if(['espec','bom','mr'].includes(module)&&!source)fail(422,'Informe o documento de origem.');
  if(module==='espec'){
    await tx.prepare('DELETE FROM piping_spec_wall_tables WHERE spec_id=?').run(id);
    const result=JSON.parse(source.data);
    if(result.module==='pressao')fail(422,'A origem deve ser uma memória de espessura.');
    const rows=await tx.prepare("SELECT line FROM calc_memory_diameter_rows WHERE calc_memory_id=? AND status='✓ OK' ORDER BY line").all(source.id);
    if(!rows.length)fail(422,'A memória precisa ter paredes aprovadas que atendam ao cálculo.');
    for(const row of rows)await tx.prepare('INSERT INTO piping_spec_wall_tables VALUES (?,?,?)').run(id,source.id,row.line);
  }
  for(const [offset,item] of items.entries()){
    const line=offset+1;
    if(module==='espec'){
      const commodity=await tx.prepare('SELECT id FROM commodity_codes WHERE id=? AND tenant_id=?').get(String(item.commodity_id??''),record.tenant_id);
      const ident=item.ident_id?await tx.prepare('SELECT id FROM ident_codes WHERE id=? AND commodity_id=? AND tenant_id=?').get(item.ident_id,commodity?.id??'',record.tenant_id):null;
      if(!commodity||item.ident_id&&!ident||!Number.isFinite(item.dn_min)||item.dn_min<=0||!Number.isFinite(item.dn_max)||item.dn_max<item.dn_min)
        fail(422,'Confira Commodity Code, Ident Code e faixa de DN.');
      let correlation=null;
      if(item.correlation_index!=null){
        const index=item.correlation_index;
        if(!dataset||!Number.isInteger(index)||index<1||index>=dataset.correlations[0].length)fail(422,'Correlação inválida.');
        correlation=dataset.normativeDatasetVersion+':'+index;
        await tx.prepare('INSERT OR IGNORE INTO piping_correlations VALUES (?,?,?)').run(correlation,dataset.normativeDatasetVersion,index);
      }
      await tx.prepare('INSERT INTO piping_spec_items VALUES (?,?,?,?,?,?,?)').run(id,line,commodity.id,ident?.id??null,item.dn_min,item.dn_max,correlation);
    }else{
      if(!Number.isFinite(item.quantity)||item.quantity<=0)fail(422,'Quantidade inválida.');
      if(module==='bom'){
        const wbs=await tx.prepare('SELECT id FROM wbs_nodes WHERE id=? AND tenant_id=? AND project_id=?').get(String(item.wbs_id??''),record.tenant_id,record.project_id);
        const ident=await tx.prepare('SELECT 1 FROM piping_spec_items WHERE document_id=? AND ident_id=?').get(source.id,String(item.ident_id??''));
        if(!wbs||!ident)fail(422,'Selecione uma WBS do projeto e um Ident Code da especificação.');
        await tx.prepare('INSERT INTO bom_items VALUES (?,?,?,?,?)').run(id,line,wbs.id,item.ident_id,item.quantity);
      }else{
        const parentTable=itemTables[sourceModules[module]], parentLine=item.source_line;
        if(!source||!Number.isInteger(parentLine)||!await tx.prepare('SELECT 1 FROM '+parentTable+' WHERE document_id=? AND line=?').get(source.id,parentLine))
          fail(422,'Informe uma linha válida do documento de origem.');
        if(module==='mr')await tx.prepare('INSERT INTO material_requisition_items VALUES (?,?,?,?,?)').run(id,line,source.id,parentLine,item.quantity);
        else{
          if(!Number.isSafeInteger(item.unit_price_minor)||item.unit_price_minor<0||item.unit_price_minor>2147483647)fail(422,'Preço unitário inválido.');
          await tx.prepare('INSERT INTO purchase_order_items VALUES (?,?,?,?,?,?)').run(id,line,source.id,parentLine,item.quantity,item.unit_price_minor);
        }
      }
    }
  }
}

async function readDetails(db,record){
  const {module,id}=record;
  if(module==='calculo')return {diameters:await db.prepare('SELECT * FROM calc_memory_diameter_rows WHERE calc_memory_id=? ORDER BY line').all(id)};
  if(!Object.hasOwn(itemTables,module))return {};
  const details={items:await db.prepare('SELECT * FROM '+itemTables[module]+' WHERE document_id=? ORDER BY line').all(id)};
  if(module==='espec')details.walls=await db.prepare(`SELECT r.* FROM piping_spec_wall_tables w JOIN calc_memory_diameter_rows r
    ON r.calc_memory_id=w.calc_memory_id AND r.line=w.calc_line WHERE w.spec_id=? ORDER BY r.line`).all(id);
  return details;
}

module.exports={writeDetails,readDetails,fromModule,sourceModules};
