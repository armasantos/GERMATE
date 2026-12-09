(function (root) {
  const modules = [
    ['catalogo','Catálogo','#base'], ['calculo','Cálculo','#calculo'], ['espec','ESPEC','#pressao'],
    ['bom','BOM (Listas)'], ['mr','Requisições (MR)'], ['po','Suprimentos (PO)'],
    ['diligenciamento','Diligenciamento'], ['site','Site (Canteiro)'],
    ['relatorios','Relatórios'], ['admin','Administração','rbac.html']
  ];
  const roles = [
    ['ADMIN_SISTEMA','Administrador Global','CRUDA CRUDA CRUDA CRUDA CRUDA CRUDA CRUDA CRUDA RX CRUDA'],
    ['COORD_ENGENHARIA','Coordenação e liderança técnica','RX CRUAX CRUAX CRUAX CRUAX RX RX RX RX R'],
    ['ENG_PROJETISTA','Engenharia e projeto','R CRUD CRU CRUD CRU - R - RX -'],
    ['PADRONIZADOR_CAT','Especialista de catálogo','CRUDA R R R - - - - RX -'],
    ['COMPRADOR_SUPRIMENTOS','Compras e suprimentos','R - R R R CRUA CRUA R RX -'],
    ['ALMOXARIFE_SITE','Controle de materiais em campo','R - R R R R R CRUA RX -'],
    ['AUDITOR_LEITURA','Auditoria e consulta','R R R R R R R R RX -']
  ];
  const actions = {C:'create',R:'read',U:'update',D:'delete',A:'approve',X:'export'};
  const codes = {catalogo:'CATALOGO',calculo:'CALCULO',espec:'ESPEC',bom:'BOM',mr:'REQUISICOES',
    po:'SUPRIMENTOS',diligenciamento:'DILIGENCIAMENTO',site:'SITE',relatorios:'RELATORIOS',admin:'ADMINISTRACAO'};
  const policy = {modules,roles,actions,codes};
  if (typeof module === 'object' && module.exports) module.exports = policy;
  else root.germatePolicy = policy;
})(globalThis);
