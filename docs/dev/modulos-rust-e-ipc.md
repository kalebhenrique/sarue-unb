# Módulos Rust e IPC

A camada Rust em [`src-tauri/src/`](https://github.com/kalebhenrique/sarue-unb/tree/main/src-tauri/src) concentra todo acesso a rede, arquivos, PDFs e sistema operacional. A interface nunca importa lógica de scraping diretamente — ela fala com `src/core/`, que chama os comandos expostos via Tauri IPC.

## Módulos principais

| Arquivo | O que faz |
| :--- | :--- |
| `commands.rs` | Comandos IPC expostos ao frontend (RU, calendários, avaliações, atualizador e utilitários) |
| `lib.rs` / `main.rs` | Inicialização do app Tauri, plugins, permissões e comandos |
| `sigaa.rs` | Comunicação direta com o SIGAA UnB (login, turmas, notas, faltas e dados do discente) |
| `sigaa_documents.rs` | Download e leitura de documentos institucionais do SIGAA |
| `institutional_evaluation.rs` | Fluxo da avaliação institucional do SIGAA |
| `moodle.rs` | Comunicação direta com o Aprender 3 (Moodle UnB) |
| `scraper.rs` | Integração com Microsoft Teams / Graph / Assignments (OAuth e WebView) |
| `google_calendar.rs` | OAuth PKCE e sincronização da agenda secundária `"Saruê UnB"` (`calendar.app.created`) |
| `professor_evaluations.rs` | Leitura e cruzamento das avaliações públicas de docentes |
| `grade_scraper.rs` | Coleta e leitura da grade e turmas |
| `schedule_solver.rs` | Algoritmo determinístico que monta grades sem choque de horário |
| `vault.rs` | Pasta OPCIONAL de backup e sync (`Sarue Vault/sarue-vault.json`, máx. 10 MB, só esse arquivo) |
| `settings.rs` | Persistência local das configurações |
| `html_pdf.rs` | Conversão e geração de documentos HTML e PDF |
| `http_error.rs` | Padronização e limpeza de erros HTTP |
| `models.rs` | Tipos compartilhados entre Rust e TypeScript (via `specta`) |
| `tray.rs` | Ícone e menu na bandeja do sistema (desktop) |

## Banco local (SQLite)

As migrations ficam em [`src-tauri/migrations/`](https://github.com/kalebhenrique/sarue-unb/tree/main/src-tauri/migrations):

1. `01_initial_schema.sql` — estrutura inicial
2. `02_app_settings.sql` — configurações salvas
3. `03_user_calendar_events.sql` — eventos criados pelo usuário
4. `04_ru_and_wallet.sql` / `05_fix_ru_and_wallet_schema.sql` — cardápio do RU e carteirinha
5. `06_google_calendar_sync.sql` — vínculo dos eventos sincronizados com o Google Calendar
6. `07_documents_and_feed_semester.sql` — documentos e semestre no feed
7. `08_performance_indexes.sql` — índices para consultas rápidas
8. `09_cleanup_legacy_feed_data.sql` — limpeza de dados antigos do feed
