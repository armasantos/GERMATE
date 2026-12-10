import React, {useEffect} from 'react';
import {flushSync} from 'react-dom';
import {createRoot, type Root} from 'react-dom/client';
import {HashRouter, Route, Routes, useLocation} from 'react-router-dom';
import './styles.css';

type PortalCard = [string,string,string,string,string];
declare global {
  interface Window {
    germateRoute: () => void;
    germateRenderHome: (cards: PortalCard[], context: string) => void;
    germateUnmountHome: () => void;
    germateRouterReady: boolean;
  }
}

function PortalHome({cards,context}:{cards:PortalCard[];context:string}) {
  return <>
    <section className="module-intro">
      <h1>Selecione um Módulo</h1>
      <p>Acesse os módulos e ferramentas do sistema</p>
      {context && <p id="portalContext">{context}</p>}
    </section>
    <div className="module-grid">
      {cards.map(([href,art,title,description,action])=>
        <a key={art} className="module-card" href={art==='admin'?href:'#'+href}>
          <img className="module-icon" src={'modulo-'+art+'.png'} alt="" />
          <h2>{title}</h2><p>{description}</p>
          <div className="module-action"><span>{action}</span>
            {href==='base'?<span className="access">Acessar módulo</span>:<i aria-hidden="true" />}
          </div>
        </a>
      )}
    </div>
  </>;
}

function PortalRoute() {
  const location = useLocation();
  useEffect(() => {
    queueMicrotask(() => window.germateRoute());
  }, [location]);
  return null;
}

function RouteAnnouncer() {
  const current = useLocation();
  const hash = current.pathname.replace(/^\//, '');
  const labels: Record<string,string> = {inicio:'Portal de módulos',calculo:'Cálculo',pressao:'Pressão máxima admissível',espec:'Especificações',base:'Catálogo'};
  return <span role="status" className="sr-only">{labels[hash] || 'GERMATE'}</span>;
}

let home: Root | null = null;
window.germateRenderHome=(cards,context)=>{
  const page=document.getElementById('page');
  if(!page)return;
  if(!home){page.replaceChildren();home=createRoot(page);}
  flushSync(()=>home?.render(<PortalHome cards={cards} context={context} />));
};
window.germateUnmountHome=()=>{
  if(home){home.unmount();home=null;}
};
const host = document.getElementById('germate-router');
if (host) {
  window.germateRouterReady=true;
  createRoot(host).render(
    <HashRouter>
      <RouteAnnouncer />
      <Routes><Route path="*" element={<PortalRoute />} /></Routes>
    </HashRouter>
  );
}
