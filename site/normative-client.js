async function loadNormative(parts) {
  if(location.protocol==='file:')throw Error('Abra o GERMATE pelo servidor autenticado para consultar as bases normativas.');
  const responses=await Promise.all(parts.map(async part=>{
    const response=await fetch('/api/v1/normative/'+part,{cache:'no-store',credentials:'same-origin'});
    if(!response.ok||!response.headers.get('Content-Type')?.includes('application/json'))
      throw Error('As bases normativas estão disponíveis no servidor autenticado do GERMATE.');
    return response.json();
  }));
  const version=responses[0].normativeDatasetVersion;
  if(!responses.every(data=>data.normativeDatasetVersion===version))throw Error('As bases foram atualizadas. Recarregue a página.');
  return Object.assign({},...responses);
}
