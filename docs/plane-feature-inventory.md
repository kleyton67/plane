# Inventário de recursos — Plane (branch `preview`)

> Estado em **2026-12-12**, commit `a740decdf8`.
> Documento de referência do fork: o que a branch adiciona e o que o Plane já
> oferece nela. Rotas e caminhos citados são relativos à raiz do repositório.

## 1. Estado da branch

| Item               | Valor                                            |
| ------------------ | ------------------------------------------------ |
| Branch             | `preview`                                        |
| Upstream           | `makeplane/plane` (`origin/preview`)             |
| Commits à frente   | 4                                                |
| Diff acumulado     | 82 arquivos, +6.052 / −73                        |
| Remoto do fork     | `origink` (`git@github.com:kleyton67/plane.git`) |
| Árvore de trabalho | limpa                                            |

```
a740decdf8 chore(deploy): ship the deploy scripts and automate every manual step
5d2872883a chore(deploy): make --public-url configure the whole stack
45c63ef0cc chore(deploy): add all-in-one compose stack and deploy scripts
6163ea2d0f feat: add time tracking, timesheets, recurring cycles and nested pages
```

## 2. Mudanças desta branch

### 2.1 Time tracking e worklogs por work item

- **Modelo:** `IssueWorkLog` (`apps/api/plane/db/models/issue.py`), tabela
  `issue_worklogs`, migration `0126_issueworklog`, duração em minutos (1–1440
  por lançamento).
- **API** (`apps/api/plane/app/views/issue/worklog.py`):
  - `GET/POST /api/workspaces/<slug>/projects/<project_id>/issues/<issue_id>/worklogs/`
  - `PATCH/DELETE …/worklogs/<pk>/`
  - Escopo por issue/projeto da URL; `is_time_tracking_enabled` obrigatório para
    criar; edição/exclusão pelo autor, admin do projeto ou admin do workspace
    membro do projeto; `issue_hidden_from_guest` aplicado.
- **UI:** seção “Time Tracking” na sidebar/peek
  (`apps/web/components/issues/issue-detail/time-tracking/`), modal de
  adicionar/editar, timer local com persistência em `localStorage` e total do
  item. Store em `apps/web/store/issue/issue-details/worklog.store.ts`.
- **Configuração:** página **Project settings → Features → Time tracking**
  (`…/features/time-tracking/`).
- **Testes:** `test_issue_worklog_app.py` (14 casos).

### 2.2 Timesheet do workspace

- **API** (`apps/api/plane/app/views/workspace/worklog.py`):
  - `GET /api/workspaces/<slug>/worklogs/` — lista paginada com filtros
    `logged_by`, `project` e `created_at` (`AAAA-MM-DD;after` / `;before`).
  - `GET /api/workspaces/<slug>/worklogs/summary/` — totais e agregações
    `by_user`, `by_project` e `by_date`.
  - **Workspace admin** vê todos os projetos; membros veem apenas projetos em
    que participam; guests recebem 403.
- **UI:** página **Workspace settings → Worklogs**
  (`apps/web/app/(all)/[workspaceSlug]/(settings)/settings/(workspace)/worklogs/`),
  com filtros por pessoa/projeto/período, agrupamento (Members / Projects /
  Dates), cards de total e tabela paginada
  (`apps/web/components/worklogs/`, `apps/web/services/worklog.service.ts`).
- **Testes:** `test_workspace_worklog_timesheet_app.py` (10 casos).

### 2.3 Criação automática de ciclos

- **Modelo:** `CycleAutomation` (`apps/api/plane/db/models/cycle.py`), tabela
  `cycle_automations`, migration `0127_cycleautomation`; um agendamento por
  projeto (`name`, `interval_days` 1–365, `next_run_at`, `sequence`,
  `last_run_at`, `is_enabled`).
- **API** (`apps/api/plane/app/views/cycle/automation.py`, admin do projeto):
  - `GET/POST /api/workspaces/<slug>/projects/<project_id>/cycle-automation/`
    (POST faz upsert).
  - `PATCH/DELETE …/cycle-automation/<pk>/`.
- **Execução:** task `plane.bgtasks.cycle_automation_task.create_scheduled_cycles`
  no beat diário (01:15 UTC). Cria o ciclo vencido com
  `start_date = next_run_at`, `end_date = +interval_days` e nome
  `<título> - <sequência>`; avança o agendamento (com recuperação de execuções
  perdidas), ignora projetos arquivados e automações desabilitadas.
- **UI:** opção no modal de criar ciclo (`apps/web/components/cycles/form.tsx` e
  `modal.tsx`) e painel em **Project settings → Features → Cycles**
  (`apps/web/components/cycles/cycle-automation-settings.tsx`) para editar,
  pausar e excluir.
- **Testes:** `test_cycle_automation_app.py` (14 casos).

### 2.4 Árvore de páginas (docs)

- **API** (`apps/api/plane/app/views/page/base.py`):
  - `GET /api/workspaces/<slug>/projects/<project_id>/pages/tree/` — todas as
    páginas acessíveis e não arquivadas do projeto, com `parent`, ordenadas por
    `sort_order`.
  - `POST …/pages/<page_id>/reparent/` — move para outro pai/raiz; valida ciclo,
    projeto, pai arquivado/privado e permissão (dono ou admin).
  - Criação com `parent` validada no serializer; páginas filhas passaram a ser
    recuperáveis (antes o `get_queryset` filtrava raízes em todas as ações).
- **UI:** lista aninhada com expand/collapse, criação de subpágina pela linha e
  modal de mover (`apps/web/components/pages/list/tree.tsx`); botão “＋” também
  na lista plana (`block.tsx`). Tipos e serviço em
  `packages/types/src/page/core.ts` e
  `apps/web/services/page/project-page.service.ts`.
- **Testes:** `test_page_tree_app.py` (15 casos).

### 2.5 Deploy all-in-one

- `docker-compose-allinone.yml`: `plane-db`, `plane-redis`, `plane-mq`,
  `plane-minio`, `migrator`, `api`, `worker`, `beat-worker`, `web`, `admin`,
  `space`, `live` e `proxy` (Caddy em `:80`/`:443`).
- Imagens de produção, sem volumes de código: `apps/api/Dockerfile.api`
  (gunicorn/celery), `apps/{web,admin,space,live}/Dockerfile.*` (builds
  estáticos/SSR/node) e `proxy/Dockerfile` (Caddyfile embutido).
- `proxy/Caddyfile` e `proxy/trust-ca.sh`.
- `deploy/all-in-one/`:
  - `env/` — templates de `.env` raiz, `apps/api`, `apps/{web,admin,space}` e
    `apps/live`;
  - `scripts/` — `deploy.sh`, `update.sh`, `gen-envs.sh`, `gen-certs.sh`,
    `set-frontend-urls.sh`, `docker-ip6tables.sh`, `lib.sh`;
  - `README.md` com o passo a passo.
- `deploy.sh` sem argumentos resolve a URL pública (URL salva → IPv6 global do
  host → `plane.home.arpa`), grava envs, URLs da API/fronts, CORS/CSRF, porta do
  proxy e `PLANE_PUBLIC_URL`, habilita `ip6tables` quando a URL é IPv6, cria
  diretórios/ownership, gera o certificado com SAN, sobe o stack, espera o
  migrator, recria os serviços que leem envs e faz smoke test HTTP.
- O `.gitignore` foi ajustado para versionar `deploy/all-in-one/scripts/`.

## 3. Inventário de recursos do Plane nesta branch

### 3.1 Trabalho (work management)

- Projetos, membros e papéis (Admin/Member/Guest), convites.
- Work items: sub-work items, épicos, estados/grupos, prioridades, labels,
  assignees, estimates, relações/dependências, anexos, links, comentários,
  reações, menções, inscritos, histórico de atividade.
- Layouts: Kanban, Lista, Calendário, Planilha, Gantt e Timeline.
- Agrupamento, ordenação, filtros, seleção em massa e criação rápida.
- Views salvas (projeto e workspace), favoritos, drafts, arquivos e restauração.
- Página do work item e peek overview.

### 3.2 Planejamento

- **Cycles**: ativos, futuros, concluídos, rascunhos, analytics, transferência de
  itens e **criação automática** (novo).
- **Modules**: membros, links, analytics, Gantt e arquivamento.
- **Estimates** (pontos, categorias e tempo).
- **Active cycles** e **Analytics** de projeto e workspace.

### 3.3 Docs / Pages

- Editor rico, versões, outline, assets, acesso público/privado, lock, duplicar,
  arquivar e **árvore aninhada** (novo). Páginas são por projeto; não há wiki de
  workspace nesta branch.

### 3.4 Intake e público

- **Intake** por projeto (fila, aceitar/recusar/duplicar, snooze, estados).
- **Space** (`apps/space`): work items/projetos públicos e deploy boards.

### 3.5 Colaboração e tempo real

- **Live** (`apps/live`, Hocuspocus) para edição colaborativa de páginas.
- Notificações in-app (inbox) e e-mail com preferências.
- Stickies, recents, Power-K (busca/comandos) e atalhos.

### 3.6 Workspace

- Home/dashboard com widgets, workspace views, quick links.
- Perfil (overview, atividade, stats), membros e convites.
- Billing/planos (licença) e exports do workspace.

### 3.7 Administração

- App `apps/admin` em `/god-mode/`: instância, usuários, workspaces,
  configuração e licença.
- API tokens e webhooks por workspace.

### 3.8 Configurações

| Nível     | Abas                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------- |
| Projeto   | General, Members, Features (Cycles, Modules, Views, Pages, Intake, Time tracking), States, Labels, Estimates, Automations |
| Workspace | General, Members, Billing, Exports, Webhooks, Worklogs                                                                    |
| Perfil    | Profile, Security, Preferences, Notifications, API tokens                                                                 |

### 3.9 Integrações e API

- GitHub (repositórios/PRs/sync), Slack (canais), Jira (serviço de integração),
  Unsplash e assistente GPT (endpoints externos).
- API pública **v1** com API key: assets, cycles, estimates, intake, invites,
  labels, members, modules, projects, states, stickies, users e work items.
- API interna consumida pelos quatro front ends.

### 3.10 Background e automações

- E-mail de notificações, auto-arquivar/auto-fechar work items, **ciclos
  recorrentes** (novo), exports (`csv`, `xlsx`, `json`), versões de página,
  limpeza de arquivos/logs, webhooks e recent visits.

### 3.11 Apps e portas

| App   | Porta  | Papel                                |
| ----- | ------ | ------------------------------------ |
| web   | 3000   | interface principal                  |
| admin | 3001   | God Mode (`/god-mode/`)              |
| space | 3002   | projetos públicos (`/spaces/`)       |
| live  | 3100   | colaboração em tempo real (`/live/`) |
| api   | 8000   | Django/DRF                           |
| proxy | 80/443 | Caddy (all-in-one)                   |

## 4. Mapa de rotas web

### Workspace

- `/:workspaceSlug/projects`, `/projects/archives`, `/analytics`,
  `/active-cycles`, `/workspace-views`, `/drafts`, `/notifications`,
  `/stickies`, `/browse/:workItem`, `/profile/:userId`,
  `/profile/:userId/activity`.
- `/:workspaceSlug/settings` (general, members, billing, exports, webhooks,
  worklogs), `/settings/projects`, `/settings/projects/:projectId/*`,
  `/settings/account/*`, `/settings/api-tokens`.

### Projeto

- `/issues`, `/issues/:issueId`, `/cycles`, `/cycles/:cycleId`, `/modules`,
  `/modules/:moduleId`, `/views`, `/views/:viewId`, `/pages`,
  `/pages/:pageId`, `/intake`, `/inbox`.
- `/archives/issues`, `/archives/issues/:archivedIssueId`, `/archives/cycles`,
  `/archives/modules`.
- `/settings/projects/:projectId` com as abas listadas em 3.8.

## 5. API (Django)

Módulos de URL em `apps/api/plane/app/urls/`:

`analytic`, `api`, `asset`, `cycle`, `estimate`, `exporter`, `external`,
`intake`, `issue`, `module`, `notification`, `page`, `project`, `search`,
`state`, `timezone`, `user`, `views`, `webhook`, `workspace`.

API pública v1 em `apps/api/plane/api/urls/`:

`asset`, `cycle`, `estimate`, `intake`, `invite`, `label`, `member`, `module`,
`project`, `schema`, `state`, `sticky`, `user`, `work_item`.

### Rotas adicionadas nesta branch

```
GET|POST   /api/workspaces/<slug>/projects/<project_id>/issues/<issue_id>/worklogs/
PATCH|DEL  /api/workspaces/<slug>/projects/<project_id>/issues/<issue_id>/worklogs/<pk>/
GET        /api/workspaces/<slug>/worklogs/
GET        /api/workspaces/<slug>/worklogs/summary/
GET|POST   /api/workspaces/<slug>/projects/<project_id>/cycle-automation/
PATCH|DEL  /api/workspaces/<slug>/projects/<project_id>/cycle-automation/<pk>/
GET        /api/workspaces/<slug>/projects/<project_id>/pages/tree/
POST       /api/workspaces/<slug>/projects/<project_id>/pages/<page_id>/reparent/
```

## 6. Background tasks

`analytic_plot_export`, `copy_s3_object`, `cleanup_task`, `cycle_automation_task`,
`deletion_task`, `dummy_data_task`, `email_notification_task`,
`exporter_expired_task`, `export_task`, `file_asset_task`,
`forgot_password_task`, `issue_activities_task`, `issue_automation_task`,
`issue_description_version_*`, `issue_version_sync`, `logger_task`,
`magic_link_code_task`, `notification_task`, `page_transaction_task`,
`page_version_task`, `project_add_user_email_task`, `project_invitation_task`,
`recent_visited_task`, `storage_metadata_task`, `user_activation_email_task`,
`user_deactivation_email_task`, `user_email_update_task`, `webhook_task`,
`work_item_link_task`, `workspace_invitation_task`, `workspace_seed_task`.

## 7. Como validar

```bash
# desenvolvimento
pnpm dev

# checagens
pnpm check:types
pnpm check:lint
pnpm --filter=@plane/i18n sync:check
pnpm --filter=@plane/i18n check:hardcoded

# testes das features novas (stack de teste)
docker compose -f docker-compose-test.yml run --rm api-tests pytest \
  plane/tests/contract/app/test_issue_worklog_app.py \
  plane/tests/contract/app/test_workspace_worklog_timesheet_app.py \
  plane/tests/contract/app/test_cycle_automation_app.py \
  plane/tests/contract/app/test_page_tree_app.py

# deploy all-in-one
deploy/all-in-one/scripts/deploy.sh --dry-run
deploy/all-in-one/scripts/deploy.sh --public-url "https://[SEU-IPv6]:8443"
```

## 8. Limitações conhecidas

- **Worklogs:** não geram entrada no feed de atividades nem notificações;
  validação só no serializer (sem constraint no banco); total do item calculado
  no cliente; entrada em minutos (sem parser “2h 30m”).
- **Timesheet:** somente leitura, sem export CSV/XLSX; member limitado aos seus
  projetos (admin vê todos).
- **Cycle automation:** execução diária; sem histórico de execuções na UI; não
  valida sobreposição com ciclos criados manualmente.
- **Pages tree:** movimentação por modal (sem drag-and-drop); busca/filtros
  atuam nos nós raiz e os filhos acompanham o pai.
- **Integrações/importação:** existe serviço de importador Jira no front, mas
  sem endpoints/UI nesta branch; não há importadores (Jira/CSV) funcionais.
- **Wiki:** a chave i18n `wiki.json` é legada; docs são Pages por projeto.

## 9. Arquivos-chave desta branch

**API**

```
apps/api/plane/db/models/issue.py            (IssueWorkLog)
apps/api/plane/db/models/cycle.py            (CycleAutomation)
apps/api/plane/app/views/issue/worklog.py
apps/api/plane/app/views/workspace/worklog.py
apps/api/plane/app/views/cycle/automation.py
apps/api/plane/app/views/page/base.py        (tree, reparent)
apps/api/plane/bgtasks/cycle_automation_task.py
apps/api/plane/db/migrations/0126_issueworklog.py
apps/api/plane/db/migrations/0127_cycleautomation.py
```

**Web**

```
apps/web/store/issue/issue-details/worklog.store.ts
apps/web/components/issues/issue-detail/time-tracking/
apps/web/services/worklog.service.ts
apps/web/components/worklogs/
apps/web/components/cycles/cycle-automation-settings.tsx
apps/web/components/pages/list/tree.tsx
apps/web/services/page/project-page.service.ts
```

**Deploy**

```
docker-compose-allinone.yml
proxy/Dockerfile
proxy/Caddyfile
proxy/trust-ca.sh
deploy/all-in-one/
```

**Testes**

```
apps/api/plane/tests/contract/app/test_issue_worklog_app.py
apps/api/plane/tests/contract/app/test_workspace_worklog_timesheet_app.py
apps/api/plane/tests/contract/app/test_cycle_automation_app.py
apps/api/plane/tests/contract/app/test_page_tree_app.py
```
