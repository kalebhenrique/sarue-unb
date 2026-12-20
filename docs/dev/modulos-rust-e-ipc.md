# Módulos Rust e IPC

O driver Rust em [`src-tauri/src/`](https://github.com/kalebhenrique/sarue-unb/tree/main/src-tauri/src) isola todo acesso a I/O, rede, PDFs, arquivos locais e sistema operacional. O frontend nunca importa lógica de scraping diretamente — ele fala com `src/core/` que chama os commands expostos via Tauri IPC.

## Módulos principais

| Arquivo | Responsabilidade |
| :--- | :--- |
| `commands.rs` | Superfície de commands IPC (ex.: RU, calendários, avaliações, updater, utilitários) |
| `lib.rs` / `main.rs` | Inicialização do app Tauri, registro de plugins, capabilities e commands |
| `sigaa.rs` | Cliente direto do SIGAA UnB (autenticação, turmas, notas, faltas, discente) |
| `sigaa_documents.rs` | Download e leitura de documentos institucionais do SIGAA |
| `institutional_evaluation.rs` | Fluxo de avaliação institucional do SIGAA |
| `moodle.rs` | Cliente direto do Aprender 3 (Moodle UnB) |
| `scraper.rs` | Integração Microsoft Teams / Graph / Assignments (OAuth e WebView) |
| `google_calendar.rs` | OAuth PKCE e sincronização da agenda secundária `"Saruê UnB"` (`calendar.app.created`) |
| `professor_evaluations.rs` | Leitura e cruzamento de avaliações pré-enriquecidas de docentes |
| `grade_scraper.rs` | Parsing e coleta de grade/turmas |
| `schedule_solver.rs` | Solver determinístico para montagem de grade sem choques de horário |
| `vault.rs` | Pasta opcional de backup/sync (`Sarue Vault/sarue-vault.json`, limite de 10 MB, whitelist) |
| `settings.rs` | Persistência local de configurações |
| `html_pdf.rs` | Conversão/renderização de documentos HTML e PDF |
| `http_error.rs` | Normalização e sanitização de erros HTTP |
| `models.rs` | DTOs compartilhados entre Rust e TypeScript (via `specta`) |
| `tray.rs` | Ícone e menu na bandeja do sistema (desktop) |

## Banco local (SQLite)

As migrations versionadas ficam em [`src-tauri/migrations/`](https://github.com/kalebhenrique/sarue-unb/tree/main/src-tauri/migrations):

1. `01_initial_schema.sql` — schema inicial
2. `02_app_settings.sql` — configurações persistidas
3. `03_user_calendar_events.sql` — eventos criados pelo usuário
4. `04_ru_and_wallet.sql` / `05_fix_ru_and_wallet_schema.sql` — cardápio RU e carteira
5. `06_google_calendar_sync.sql` — mapeamento de eventos sincronizados com Google Calendar
6. `07_documents_and_feed_semester.sql` — documentos e semestre no feed
7. `08_performance_indexes.sql` — índices de performance
8. `09_cleanup_legacy_feed_data.sql` — limpeza de dados legados do feed
