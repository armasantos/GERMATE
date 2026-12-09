(() => {
  const get=id=>document.getElementById(id);
  const form=get('loginForm'), status=get('loginStatus'), ids=['tenant','project','discipline','role'];
  const keys=['tenant_id','project_id','discipline_id','role_id'];
  let contexts=[];
  if (!window.germateServer) {
    form.onsubmit=e=>e.preventDefault();
    return;
  }
  get('demoLink').hidden=true;
  for(const id of ['identifier','password','showPassword','remember','enter'])get(id).disabled=false;
  status.textContent='Selecione seu contexto após informar as credenciais.';
  get('showPassword').onclick=()=>{
    const field=get('password'), visible=field.type==='password';
    field.type=visible?'text':'password';
    const label=visible?'Ocultar senha':'Mostrar senha';
    get('showPassword').textContent=visible?'Ocultar':'Mostrar';
    get('showPassword').setAttribute('aria-label',label);
  };
  function fillContext(){
    let options=contexts;
    ids.forEach((id,i)=>{
      const select=get(id), previous=select.value, key=keys[i];
      select.replaceChildren(...[...new Set(options.map(row=>row[key]))].map(value=>new Option(value,value,false,value===previous)));
      options=options.filter(row=>row[key]===select.value);
    });
  }
  ids.forEach(id=>get(id).onchange=fillContext);
  for(const id of ['identifier','password'])get(id).oninput=()=>{
    if(contexts.length){contexts=[];get('contextFields').hidden=true;get('contextFields').disabled=true;get('enter').textContent='Entrar no Sistema';}
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    get('enter').disabled=true;
    try {
      const payload={identifier:get('identifier').value,password:get('password').value,remember:get('remember').checked};
      if(contexts.length)ids.forEach((id,i)=>payload[keys[i]]=get(id).value);
      const response=await fetch('/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();
      if(!response.ok)throw Error(result.error);
      if(!result.requires_context){get('password').value='';location.assign('index.html#inicio');return;}
      contexts=result.contexts;fillContext();get('contextFields').hidden=false;get('contextFields').disabled=false;get('tenant').focus();
      status.textContent='Selecione empresa, projeto, disciplina e perfil.';get('enter').textContent='Confirmar contexto e entrar';
    }catch(error){status.textContent=error.message||'Servidor indisponível.';}
    finally{get('enter').disabled=false;}
  };
})();
