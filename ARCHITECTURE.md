# Arquitetura

Clean Architecture (portas e adapters) com um núcleo TypeScript e um driver Rust, integrada a uma arquitetura de dados estáticos assíncronos via CDN.
A regra de dependência é uma só: **as setas apontam para dentro**.

```
            ┌──────────────────────────────────────────────┐
            │              src/ (apresentação)             │
            │  screens/  components/  hooks/  context/     │
            └──────────────────────┬───────────────────────┘
                                   │ usa casos de uso
            ┌──────────────────────▼───────────────────────┐
            │               src/core/                      │
            │                                              │
            │  application/  (use cases)                   │
            │      │ depende apenas de                     │
            │      ▼                                       │
            │  domain/       (entidades + portas)          │
            │      ▲                                       │
            │      │ implementa                            │
            │  infrastructure/ (adapters: Tauri, in-memory)│
            └──────────────────────┬───────────────────────┘
                                   │ chama commands
            ┌──────────────────────▼───────────────────────┐
            │   src-tauri/ (Rust: driver de I/O)           │
            │   client estático CDN / solver / auth        │
            │   discente / docs PDF / Google Agenda        │
            └──────────────────────┬───────────────────────┘
                                   │ consome JSONs estáticos
            ┌──────────────────────▼───────────────────────┐
            │     CDN / GitHub Pages (branch gh-pages)     │
            │  departments.json | classes.json             │
            │  courses.json     | curricula.json           │
            └──────────────────────▲───────────────────────┘
                                   │ publica dados
            ┌──────────────────────┴───────────────────────┐
            │   Pipelines CI / GitHub Actions (.github/)   │
            │   Scrapers standalone (src/scrapers/)        │
            └──────────────────────────────────────────────┘
```

Nada em `domain/` depende de plataforma. Nada em `application/` depende de
infraestrutura. O código de apresentação nunca importa adapters: fala com o
core através de use cases. `src-tauri` não conhece o core.

## Mapa do código

```
src/
  core/
    domain/          entidades (Course, FeedItem, Grade...) + portas (I*Repository / *Port)
    application/     um use case por operação do produto
    infrastructure/  adapters Tauri + in-memory + bindings IPC gerados
    container.ts     composition root
    index.ts         API pública do core (barrel)
  components/        UI: ui/ (primitivos estilo shadcn) + módulos por domínio
                     (feed, grade, my-course, calendar, courses, notifications,
                     ru, wallet, ira, evaluations, institutional-evaluation...)
  screens/           telas
  hooks/  context/   cola React
  lib/               utilitários (cn, openExternalUrl, ponte do botão Voltar do Android)
  scrapers/          scrapers standalone (turmas, cursos, avaliações de docentes)
src-tauri/           driver HTTP CDN, solver de horários, auth discente, documentos PDF,
                     Google Agenda, commands IPC (desktop + Android)
.github/workflows/   cron jobs de scraping e deploy de dados na branch gh-pages
```

## Arquitetura de Dados Estáticos Assíncronos

Para resolver problemas históricos de lentidão, bloqueios de IP e instabilidade de scraping
dentro do client desktop, a extração de dados públicos do SIGAA foi desacoplada do runtime Tauri:

1. **Scrapers Standalone (`src/scrapers/`)**:
   - `grade-scraper.ts`: Realiza a navegação HTTP pura do SIGAA (cookies JSESSIONID e ViewState)
     para extrair departamentos e todas as turmas de graduação ofertadas com horários, vagas e salas.
   - `courses-scraper.ts`: Cataloga todos os 150+ cursos de graduação da UnB e suas matrizes
     curriculares ativas, detalhando disciplinas obrigatórias por semestre/nível, optativas,
     cargas horárias, pré-requisitos e equivalências.
   - `professor-evaluations-scraper.ts`: Pré-enriquece o bundle de avaliações de docentes
     (planilha pública da comunidade) publicado via CDN.
   - Executáveis de forma independente com `pnpm run scrape:grade` e `pnpm run scrape:courses`.

2. **Automação no GitHub Actions (`.github/workflows/`)**:
   - `scrape-grade.yml`: Cron job diário (05:00 UTC) e manual via `workflow_dispatch` para atualizar turmas.
   - `scrape-courses.yml`: Cron job mensal (dia 1 às 04:00 UTC) e manual para atualizar cursos e currículos.
   - Ambos publicam exclusivamente em uma **branch órfã separada (`gh-pages`)** na pasta `/data`,
     garantindo histórico limpo na branch principal (`main`) e servindo os arquivos via CDN público.

3. **Consumo no Client Rust/Tauri**:
   - O backend em Rust não faz mais parsing de HTML nem submissão de formulários JSF de turmas.
   - Faz apenas requisições HTTP GET diretas aos JSONs estáticos (`departments.json`, `classes.json`,
     `courses.json`, `curricula.json`, bundle de avaliações de docentes, cardápios do RU e
     calendários acadêmicos), mantendo cache em memória durante a sessão e filtrando
     os dados localmente com tempo de resposta em microssegundos — inclusive busca textual
     de turmas (`search_sigaa_classes`) e filtro de matrizes por prefixo.
   - Em caso de falha de conexão ou modo offline, entra em ação o fallback semente embutido.

## Portas e adapters

O `container.ts` é o único arquivo que conhece implementações concretas.
A escolha do adapter acontece por ambiente (`isTauriRuntime`), não dentro dos adapters:
fora do Tauri (testes), toda porta cai para um adapter in-memory sem I/O:

| Porta | Ambiente Tauri | Fallback in-memory |
|---|---|---|
| `ICredentialsRepository` | `StrongholdCredentialsRepository` | store em memória |
| `ISyncRepository` | `TauriSyncRepository` | `InMemorySyncRepository` |
| `IFeedRepository` | `SqliteFeedRepository` | `InMemoryFeedRepository` |
| `IGradeRepository` | `TauriGradeRepository` | `InMemoryGradeRepository` |
| `IAcademicProfileRepository` | `TauriAcademicProfileRepository` | `InMemoryAcademicProfileRepository` |
| `IIraScenarioRepository` | `SqliteIraScenarioRepository` | `InMemoryIraScenarioRepository` |
| `IDeadlineNotificationRepository` | `SqliteDeadlineNotificationRepository` | `InMemoryDeadlineNotificationRepository` |
| `IProfessorEvaluationRepository` | `TauriProfessorEvaluationRepository` | `InMemoryProfessorEvaluationRepository` |
| `IUserEventsRepository` | `SqliteUserEventsRepository` | `InMemoryUserEventsRepository` |
| `IVaultStoragePort` | `TauriVaultStorageAdapter` | `InMemoryVaultStorageAdapter` |
| `IGoogleCalendarRepository` | `TauriGoogleCalendarRepository` | `InMemoryGoogleCalendarRepository` |
| `IOSNotifier` | `TauriOSNotifier` | `NullNotifier` |

Testes injetam os próprios repositórios via `ContainerOverrides` — nenhum use
case toca rede ou banco.

## IPC Rust e bindings gerados

A superfície IPC tem fonte única: os commands anotados em `src-tauri/src/lib.rs`
(`collect_commands!`). Os bindings TypeScript são gerados a partir deles:

```sh
cargo test export_bindings   # gera src/core/infrastructure/bindings.ts
```

Os adapters TS importam `commands` de `bindings.ts` — nunca chamam `invoke`
com string solta. Tipos novos no lado Rust (derive `specta::Type`) aparecem
no TS na próxima geração.

**Commands Disponíveis** (agrupados por área):

*Catálogo SIGAA (JSON estático + scraping sob demanda):*
- `get_sigaa_departments` / `get_sigaa_semesters` / `get_sigaa_professors`: referências acadêmicas.
- `scrape_sigaa_classes` / `search_sigaa_classes`: turmas por departamento e busca textual (filtradas localmente via JSON estático).
- `get_courses_catalog` / `get_course_curriculum` / `get_all_curricula`: catálogo de cursos e matrizes.
- `find_curricula_by_prefix` / `find_curriculum_by_id_or_code`: busca de matrizes.
- `fetch_sigaa_academic_history`: histórico acadêmico do discente autenticado.

*Grade de horários:*
- `solve_schedules`: resolvedor de grade e combinações de horários.
- `check_schedule_conflicts`: detector nativo de conflitos.

*Sincronização e credenciais:*
- `sync_platforms`: sincronizador de feed do discente (Aprender 3 / SIGAA / Teams autenticado).
- `validate_sigaa_credentials` / `validate_aprender3_credentials`: validação de login.
- `connect_teams` / `disconnect_teams`: login interativo e limpeza de sessão do Microsoft Teams.
- `check_vault_status` / `get_or_create_vault_key` / `backup_vault_file` / `restore_vault_file` / `delete_vault_file`: integridade e ciclo de vida do cofre Argon2.

*Documentos do discente (PDF):*
- `fetch_student_wallet`: carteirinha estudantil.
- `fetch_sigaa_document_pdf` / `download_sigaa_course_document` / `save_course_document_file`: atestado, relatório de notas e arquivos da turma virtual.
- `save_pdf_file` / `render_student_card_pdf` / `extract_pdf_text` / `extract_pdf_text_from_path`: gravação e leitura de PDF (render nativo; parser de histórico).

*Avaliação Institucional:*
- `fetch_sigaa_institutional_evaluations` / `fetch_sigaa_institutional_questionnaire` / `save_sigaa_institutional_evaluation_draft` / `submit_sigaa_institutional_evaluation`.

*Docentes:*
- `fetch_professor_evaluations_csv` / `fetch_professor_evaluations_bundle`: avaliações da comunidade (CSV e bundle CDN).

*Google Agenda:*
- `google_calendar_oauth_start` / `google_calendar_refresh_token` / `google_calendar_revoke_token`: OAuth.
- `google_calendar_ensure_calendar` / `google_calendar_delete_calendar`: calendário dedicado.
- `google_calendar_upsert_event` / `google_calendar_delete_event` / `google_calendar_list_events`: eventos.

*RU, Calendário e sistema:*
- `fetch_ru_menus_cdn` / `fetch_academic_calendars_cdn`: cardápio e calendários via CDN.
- `open_external_url` / `share_image` / `share_text_file` / `set_max_brightness`: integrações do SO.
- `set_background_run` / `is_background_run_enabled` / `set_tray_sync_state` / `show_main_window`: bandeja e segundo plano.
- `get_sync_only_on_wifi` / `set_sync_only_on_wifi` / `get_network_status` / `is_auto_sync_allowed`: política de sync (mobile).
- `prepare_for_update` / `cancel_prepare_for_update` / `is_play_store_install` / `check_apk_release_update`: atualizador (desktop e APK oficial no Android).

## Guardrails

Regras em `eslint.config.js` mantêm a fronteira sem revisão humana:

- Fora de `src/core`: proibido importar `core/infrastructure` e proibido
  abrir `core/domain`/`core/application` direto — use o barrel `@/core`.
- `src/core/domain`: não depende de nada fora de si.
- `src/core/application`: depende apenas do domínio.

## Verificação e Execução

```sh
pnpm lint            # fronteira ESLint + qualidade de código
pnpm typecheck       # checagem de tipos estáticos TypeScript (tsc --noEmit)
pnpm test            # testes unitários dos use cases
cargo test           # testes do backend em Rust e exportação de bindings IPC
pnpm scrape:grade    # teste local do scraper de turmas/departamentos
pnpm scrape:courses  # teste local do scraper de cursos e matrizes curriculares
```
