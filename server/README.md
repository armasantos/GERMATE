# Autenticação e autorização do GERMATE

O servidor entrega as mesmas telas estáticas do GitHub Pages, com sessão e permissões aplicadas no servidor. O Pages oferece somente a demonstração. As duas origens têm espaços de armazenamento distintos.

## PostgreSQL

Use Node.js 24, npm e um banco PostgreSQL dedicado. No diretório `server`:

1. Configure `DATABASE_URL` fora do repositório.
2. Execute `npm install`, `npm run db:generate` e `npm run db:migrate`.
3. Provisione o primeiro usuário usando `node server.cjs provision`, enviando o JSON abaixo pela entrada padrão a partir de um mecanismo seguro de injeção de segredos.
4. Configure `GERMATE_JWT_SECRET` com ao menos 32 bytes aleatórios, `GERMATE_ORIGIN` com a origem HTTPS exata e, se necessário, `PORT`. Execute `npm start` atrás de um proxy TLS da mesma origem. O processo escuta em loopback.

```json
{
  "email": "admin@empresa.example",
  "registration": "ADM-001",
  "name": "Administrador",
  "password": "<senha-do-cofre>",
  "tenant_id": "EMPRESA-01",
  "project_id": "PROJETO-EPC-01",
  "discipline_id": "TUB",
  "role_id": "ADMIN_SISTEMA"
}
```

O comando de provisionamento é administrativo e deve ser executado em ambiente restrito. Para um e-mail já existente, associa o novo contexto à conta e preserva a credencial existente. A migração cria as tabelas, os sete perfis e as permissões padrão. Use privilégios separados para migração e operação do banco. O IP de auditoria é o endereço da conexão que chega ao servidor, que pode ser o do proxy TLS.

## Sessão e contexto

O navegador envia `POST /api/v1/auth/login` com `identifier` e `password`. A primeira resposta lista apenas os contextos associados à conta após validar a senha. A segunda chamada também envia `tenant_id`, `project_id`, `discipline_id` e `role_id`. O servidor confirma o vínculo e emite o JWT em cookie HttpOnly, SameSite e Secure em produção. A sessão dura até 28.800 segundos. Clientes de API podem enviar `tokenDelivery: "bearer"` para receber `accessToken` no JSON e usar `Authorization: Bearer …`.

A resposta de login inclui `expiresIn`, `user`, `context` e os dez itens de `modules`. Cada item contém `code`, `label`, `route`, `enabled`, `permissions` com C, R, U, D, A e export, além de `disciplineScope`. A autorização trabalha com uma disciplina concreta por sessão. Cadastre um vínculo por disciplina para usuários com atribuições em mais de uma. MFA, SSO e recuperação automática de senha dependem de integração adicional.

## Registros e governança

- `GET /api/records/:module` lista registros no contexto ativo. `POST` cria um registro com `title` e `data`. Em `po`, informe também `mr_id` no corpo.
- `GET`, `PATCH` e `DELETE /api/records/:module/:id` consultam, editam ou marcam registros para exclusão, conforme a permissão do perfil.
- `POST /api/records/:module/:id/approve`, `/issue` e `/revise` executam as transições. Uma revisão cria outro registro e referencia o original.
- `GET /api/rbac` e `/api/team` disponibilizam a consulta de Administração. `GET /api/audit` dá acesso global ao administrador e acesso ao projeto ativo ao coordenador de engenharia.
- Mudanças de registros e inserções de auditoria ocorrem na mesma transação. A criação, aprovação e emissão da PO exigem MR aprovada e são bloqueadas para quem criou ou aprovou a MR. O bloqueio gera um evento `SOD_BLOCKED`.
- `GET /api/v1/admin/project-config` consulta os parâmetros do projeto ativo. `PUT` exige edição de Administração, grava a auditoria e disponibiliza a tolerância e a corrosão padrão para novas memórias de espessura.
- A interface integra memórias de cálculo e consulta de perfis e auditoria. A matriz exibida é a matriz padrão e o provisionamento de usuários é feito pelo servidor. Os demais fluxos operacionais têm a API de registros como base.

## Teste local

Execute `node --test server.test.cjs` para testar o servidor com SQLite em memória. Para iniciar com SQLite local, use `GERMATE_DEV=1`, `GERMATE_JWT_SECRET` e, opcionalmente, `GERMATE_DB`. A origem padrão é `http://127.0.0.1:3000`. O modo local aceita HTTP em loopback.

## Bases normativas de acesso restrito

Copie o pacote aprovado para `server/private/normative-v11.json` no servidor ou defina `GERMATE_NORMATIVE_FILE` com o caminho absoluto de um arquivo privado. Uma cópia local de implantação foi preparada na migração. Em um novo ambiente, é possível reconstruí-la com `node import-normative.cjs <dados.js-legado> <pressao.html-legado> <b16-flanges-norma.json>`, usando arquivos controlados pelo responsável técnico. A consulta e a gravação de cálculos retornam 503 na ausência da base. Proteja a origem com HTTPS e autenticação e configure o arquivo apenas para leitura pelo usuário do serviço.

As rotas GET `/api/v1/normative/schedules`, `/materials` e `/flanges` exigem sessão e permissão e retornam `normativeDatasetVersion`. O GitHub Pages exibe as telas de demonstração e direciona o uso das bases ao servidor autenticado. O pacote privado deve ficar fora do Git e do diretório estático. Versões antigas já publicadas podem permanecer no histórico e em cópias externas.

## Validação das memórias de engenharia

Para gravar memórias, `data` deve conter `module`, `inputs`, `results` e `normativeDatasetVersion`. O servidor recalcula e valida em POST, PUT/PATCH, aprovação e emissão. A tolerância absoluta é 0,0001 nas unidades retornadas. Divergências retornam 422 com código `CALCULATION_MISMATCH` e geram um evento de auditoria. Registros históricos sem a base, entradas ou resultados necessários precisam ser conferidos e atualizados antes da aprovação. O resultado recalculado, o usuário e o hash SHA-256 são gravados na memória.

O motor compartilhado está em `shared/engineeringCalculators.ts`. Execute `node shared/build-engineering.cjs` a partir da raiz para regenerar o script do navegador após alterações. Execute `node --test server/server.test.cjs server/engineering.test.cjs` para rodar a suíte com uma base sintética.

## Documentos relacionais e Administração

A migração de engenharia copia registros anteriores de Catálogo, Cálculo, ESPEC, BOM, MR e PO para tabelas próprias, mantendo o histórico legado e os identificadores. Os registros legados ficam disponíveis para leitura e precisam de conferência antes de adquirir vínculos que o histórico não registrava. As memórias novas gravam linhas de diâmetro, material, schedule e dimensões. A ESPEC recebe as paredes elegíveis da memória finalizada por chave estrangeira, inclusive dimensões customizadas; BOM, MR e PO referenciam o documento e a linha de origem. O cálculo de MAWP permanece consultável e pode ser salvo como memória.

Para criar um documento com origem, envie `source_id` em ESPEC, BOM e MR ou `mr_id` em PO. Em `data.items`, a ESPEC associa catálogo e faixa de DN; o BOM associa WBS, Ident Code e quantidade; MR e PO usam `source_line` e `quantity`; a PO recebe também `unit_price_minor` em centavos. Envie `auto_number: true` para gerar o número pelo projeto. Uma sessão com todas as disciplinas indica a disciplina de documentos sem origem.

Os cadastros administrativos ficam em `/api/v1/admin/users`, `/projects`, `/wbs`, `/delegations`, `/approval-rules` e `/rbac/:role`. A exclusão de usuário desativa a conta e revoga suas sessões. As alçadas são definidas na moeda do projeto em unidades monetárias menores e são congeladas para cada PO ao aprovar a primeira etapa. A delegação depende da vigência e da permissão atual do responsável. As proteções de segregação de função continuam valendo. A GUI de Administração utiliza os mesmos endpoints.

## PostgreSQL e frontend

Use um banco vazio exclusivo para cada execução da integração. Após configurar `DATABASE_URL`, rode `npm ci`, `npm run db:generate`, `npm run db:migrate` e execute `npm test` com `GERMATE_TEST_POSTGRES=1` para rodar a integração no PostgreSQL. Sem essa variável, a suíte usa SQLite em memória. Os testes usam base sintética. As tabelas normativas aprovadas são carregadas separadamente na implantação.

O portal principal usa React 18, TypeScript, Tailwind e React Router. As demais telas preservam seus renderizadores durante a migração gradual. No diretório `frontend`, execute `npm ci` e `npm run build` para gerar o bundle público.
