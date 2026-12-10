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
- `GET /api/rbac` e `/api/team` disponibilizam a consulta de Administração. `GET /api/audit` é exclusivo da administração global.
- Mudanças de registros e inserções de auditoria ocorrem na mesma transação. A criação, aprovação e emissão da PO exigem MR aprovada e são bloqueadas para quem criou ou aprovou a MR. O bloqueio gera um evento `SOD_BLOCKED`.
- `GET /api/v1/admin/project-config` consulta os parâmetros do projeto ativo. `PUT` exige edição de Administração, grava a auditoria e disponibiliza a tolerância e a corrosão padrão para novas memórias de espessura.
- A interface integra memórias de cálculo e consulta de perfis e auditoria. A matriz exibida é a matriz padrão e o provisionamento de usuários é feito pelo servidor. Os demais fluxos operacionais têm a API de registros como base.

## Teste local

Execute `node --test server.test.cjs` para testar o servidor com SQLite em memória. Para iniciar com SQLite local, use `GERMATE_DEV=1`, `GERMATE_JWT_SECRET` e, opcionalmente, `GERMATE_DB`. A origem padrão é `http://127.0.0.1:3000`. O modo local aceita HTTP em loopback.
