# Mapa de dados

A tabela abaixo mostra cada tipo de dado que o Saruê UnB usa, onde ele fica guardado, quem recebe e qual arquivo do código comprova isso.

| Dado (código) | Para que serve | Onde fica salvo | Quem recebe | Como apagar |
| :--- | :--- | :--- | :--- | :--- |
| Matrícula e senha do SIGAA<br>[`stronghold-credentials.repo.ts`](https://github.com/kalebhenrique/sarue-unb/blob/main/src/core/infrastructure/stronghold-credentials.repo.ts) | Buscar turmas, notas, faltas, documentos e avaliação institucional | Stronghold local (`sigaa_matricula`, `sigaa_senha`), cifrado com chave do sistema | Só `sigaa.unb.br` / `autenticacao.unb.br` | Desconectar a conta ou usar "Apagar Dados e Credenciais" |
| CPF e senha do Aprender 3<br>[`stronghold-credentials.repo.ts`](https://github.com/kalebhenrique/sarue-unb/blob/main/src/core/infrastructure/stronghold-credentials.repo.ts) | Buscar tarefas, prazos e avisos do Moodle | Stronghold local (`aprender3_cpf`, `aprender3_senha`; chaves antigas `moodlemat_*` ficam só para migração) | Só `aprender3.unb.br` / `autenticacao.unb.br` | Desconectar a conta ou usar "Apagar Dados e Credenciais" |
| Sessão e e-mail do Microsoft Teams<br>[`scraper.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/scraper.rs) | Ler turmas, avisos e tarefas acadêmicas do Teams | Stronghold local (`teams_connected`, `teams_email`) e sessão da WebView | Só APIs oficiais da Microsoft (`login.microsoftonline.com`, `teams.microsoft.com`, `graph.microsoft.com`, etc.) | Desconectar a conta ou usar "Apagar Dados e Credenciais" |
| Tokens do Google Calendar *(OPCIONAL)*<br>[`google_calendar.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/google_calendar.rs) | Criar e atualizar apenas a agenda secundária **"Saruê UnB"** | Stronghold local (`google_cal_*`) | Só `accounts.google.com`, `oauth2.googleapis.com` e `www.googleapis.com/calendar/v3` | Desconectar o Google Calendar no app e revogar na conta Google |
| Histórico, notas, faltas, feed, eventos, RU e carteirinha<br>[`migrations/`](https://github.com/kalebhenrique/sarue-unb/tree/main/src-tauri/migrations) | Funcionar offline e fazer simulações (IRA, faltas, grade) | SQLite local (`src-tauri/migrations/01..09_*.sql`) | Ninguém (não sai do aparelho) | "Apagar Dados e Credenciais" nas Configurações |
| Preferências do app<br>[`settings.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/settings.rs) | Tema, notificações e opções de interface | Armazenamento local do app | Ninguém | "Apagar Dados e Credenciais" ou desinstalar o app |
| Feedback e relato de bug *(OPCIONAL e manual)*<br>[`feedback.ts`](https://github.com/kalebhenrique/sarue-unb/blob/main/src/lib/feedback.ts) | Abrir uma issue pública no repositório | Não fica salvo no aparelho | `www.sarue.app.br/api/feedback` (`sarue-unb-site.vercel.app`) → GitHub Issues (texto digitado; `sistema`, `versaoApp` e `tela` só se você marcar) | Issue pública no GitHub (peça remoção na própria issue) |
| Backup em pasta *(OPCIONAL)*<br>[`vault.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/vault.rs) | Guardar uma cópia local na pasta que você escolher | `<pasta>/Sarue Vault/sarue-vault.json` (máx. 10 MB, só esse arquivo) | Ninguém (a menos que você escolha uma pasta sincronizada em nuvem) | Apagar o arquivo `sarue-vault.json` na pasta escolhida |
| Catálogo público (cursos, grade, docentes, RU, calendários, avaliações)<br>[`scrape-*.yml`](https://github.com/kalebhenrique/sarue-unb/tree/main/.github/workflows) | Buscar rápido sem pesar no SIGAA | Cache local baixado de arquivos JSON públicos | Ninguém (leitura anônima) | Limpar dados/cache do app |

## Não confunda: Stronghold vs. `vault.rs`

Os nomes parecem próximos, então vale deixar bem claro:

- **Stronghold** ([`stronghold-credentials.repo.ts`](https://github.com/kalebhenrique/sarue-unb/blob/main/src/core/infrastructure/stronghold-credentials.repo.ts)) é o **cofre criptografado** onde ficam suas senhas e tokens. Ele usa a chave guardada no cofre de senhas do próprio sistema operacional (`getOrCreateVaultKey()`).
- **`vault.rs`** ([`src-tauri/src/vault.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/vault.rs)) cuida da **pasta de backup escolhida por você** (`Sarue Vault/sarue-vault.json`). Ele aceita uma lista fechada de nomes de arquivo para impedir acesso fora dessa pasta.

## Permissão mínima no Google Calendar

Ao ativar a sincronização OPCIONAL, o app pede **apenas** este escopo:

```text
https://www.googleapis.com/auth/calendar.app.created
```

Com ele, o Saruê UnB só consegue criar e editar **a agenda secundária criada pelo próprio app**. Ele não tem acesso para ler, listar ou alterar compromissos pessoais das suas outras agendas do Google.
