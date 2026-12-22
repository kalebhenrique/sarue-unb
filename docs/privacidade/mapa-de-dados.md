# Mapa Auditável de Dados

Cada linha abaixo descreve um tipo de dado manipulado pelo Saruê UnB, onde ele fica, quem recebe e qual arquivo do código-fonte comprova esse comportamento.

| Dado | Finalidade | Onde fica salvo | Quem recebe | Como apagar | Evidência no código |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Matrícula e senha do SIGAA | Sincronizar turmas, notas, faltas, documentos e avaliação institucional | Stronghold local (`sigaa_matricula`, `sigaa_senha`), protegido por chave do OS Keyring | Somente `sigaa.unb.br` / `autenticacao.unb.br` | Desconectar conta ou "Apagar Dados e Credenciais" | [`stronghold-credentials.repo.ts`](https://github.com/kalebhenrique/sarue-unb/blob/main/src/core/infrastructure/stronghold-credentials.repo.ts) |
| CPF e senha do Aprender 3 | Sincronizar tarefas, prazos e comunicados do Moodle | Stronghold local (`aprender3_cpf`, `aprender3_senha`; chaves legadas `moodlemat_*` mantidas apenas para compatibilidade de migração) | Somente `aprender3.unb.br` / `autenticacao.unb.br` | Desconectar conta ou "Apagar Dados e Credenciais" | [`stronghold-credentials.repo.ts`](https://github.com/kalebhenrique/sarue-unb/blob/main/src/core/infrastructure/stronghold-credentials.repo.ts) |
| Sessão/e-mail do Microsoft Teams | Ler turmas, mensagens e tarefas acadêmicas do Teams | Stronghold local (`teams_connected`, `teams_email`) e sessão WebView | Somente APIs oficiais da Microsoft (`login.microsoftonline.com`, `teams.microsoft.com`, `graph.microsoft.com`, etc.) | Desconectar conta ou "Apagar Dados e Credenciais" | [`scraper.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/scraper.rs) |
| Tokens OAuth do Google Calendar *(opcional)* | Criar e manter apenas a agenda secundária **"Saruê UnB"** | Stronghold local (`google_cal_*`) | Somente `accounts.google.com`, `oauth2.googleapis.com` e `www.googleapis.com/calendar/v3` | Desconectar Google Calendar no app e revogar na conta Google | [`google_calendar.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/google_calendar.rs) |
| Histórico acadêmico, notas, faltas, feed, eventos, RU e carteira | Exibição offline e simulações (IRA, faltas, grade) | SQLite local (`src-tauri/migrations/01..09_*.sql`) | Ninguém (permanece local) | "Apagar Dados e Credenciais" nas Configurações | [`migrations/`](https://github.com/kalebhenrique/sarue-unb/tree/main/src-tauri/migrations) |
| Preferências do app | Tema, notificações, opções de interface | Armazenamento local gerenciado pelo app | Ninguém | "Apagar Dados e Credenciais" ou desinstalação | [`settings.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/settings.rs) |
| Feedback e relato de bug *(opcional e manual)* | Criar issue pública no repositório do projeto | Não persistido localmente | `www.sarue.app.br/api/feedback` (`sarue-unb-site.vercel.app`) → GitHub Issues (texto digitado; `sistema`, `versaoApp` e `tela` apenas se opt-in) | Gerenciado como issue pública no GitHub (peça remoção na própria issue) | [`feedback.ts`](https://github.com/kalebhenrique/sarue-unb/blob/main/src/lib/feedback.ts) |
| Backup em pasta *(opcional)* | Exportar/sincronizar snapshot local em pasta escolhida por você | `<pasta>/Sarue Vault/sarue-vault.json` (limite de 10 MB, whitelist fechada) | Ninguém (exceto se você escolher uma pasta de nuvem pessoal) | Apagar o arquivo `sarue-vault.json` na pasta escolhida | [`vault.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/vault.rs) |
| Catálogo público (cursos, grade, docentes, cardápio RU, calendários, avaliações) | Oferecer busca rápida sem sobrecarregar o SIGAA | Cache local baixado de JSONs estáticos públicos | Ninguém (requisição GET anônima) | Limpar dados/cache do app | [`scrape-*.yml`](https://github.com/kalebhenrique/sarue-unb/tree/main/.github/workflows) |

## Distinção importante: Stronghold vs. `vault.rs`

Para evitar confusão em auditorias de código:

- **Stronghold** ([`stronghold-credentials.repo.ts`](https://github.com/kalebhenrique/sarue-unb/blob/main/src/core/infrastructure/stronghold-credentials.repo.ts)) é o **cofre criptográfico** onde ficam credenciais e tokens. Ele usa a chave retornada pelo chaveiro do sistema operacional (`getOrCreateVaultKey()`).
- **`vault.rs`** ([`src-tauri/src/vault.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/vault.rs)) é o módulo de **pasta de backup/sincronização escolhida pelo usuário** (`Sarue Vault/sarue-vault.json`). Ele aplica uma whitelist fechada de nomes de arquivo para impedir *path traversal* e leitura/escrita fora desse arquivo.

## Escopo mínimo do Google Calendar

Quando você ativa a sincronização opcional, o app solicita **exclusivamente**:

```text
https://www.googleapis.com/auth/calendar.app.created
```

Esse escopo permite ao Saruê UnB criar e editar **apenas a agenda secundária criada pelo próprio app**. Ele não dá permissão para ler, listar ou alterar compromissos pessoais de outras agendas da sua conta Google.
