# Auditoria de Rede

Esta página lista os domínios externos encontrados no driver Rust (`src-tauri/src/`) e na política de segurança de conteúdo (CSP) do WebView em [`tauri.conf.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/tauri.conf.json).

## 1. Domínios institucionais da UnB

| Domínio | Finalidade |
| :--- | :--- |
| `sigaa.unb.br` (`http`/`https`) | Portal discente, turmas, notas, faltas, documentos e avaliação institucional |
| `sig.unb.br` (`http`/`https`) | Rotas e redirecionamentos do ecossistema SIG da UnB |
| `autenticacao.unb.br` | Autenticação institucional UnB |
| `aprender3.unb.br` | Aprender 3 (Moodle UnB) — tarefas, prazos e avisos |

## 2. Microsoft Teams / Educação (opcional)

Usados somente se você conectar sua conta institucional Microsoft para importar turmas, avisos e tarefas:

| Domínio | Finalidade |
| :--- | :--- |
| `login.microsoftonline.com` | Troca/renovação de tokens OAuth da Microsoft |
| `teams.microsoft.com` / `teams.cloud.microsoft` | Listagem de equipes/turmas do Teams |
| `amer.ng.msg.teams.microsoft.com` / `brazil.ng.msg.teams.microsoft.com` | Conversas e avisos regionais do Teams |
| `chatsvcagg.teams.microsoft.com` | Escopo de serviço de chat do Teams |
| `ic3.teams.office.com` | Escopo IC3 do Teams |
| `api.spaces.skype.com` | Escopo de espaços do Teams |
| `assignments.onenote.com` / `onenote.com` | Tarefas de educação (Assignments) |
| `graph.microsoft.com` | API Microsoft Graph para tarefas de classe |

## 3. Google Calendar (opcional)

Usados somente se você ativar a sincronização automática da agenda:

| Domínio | Finalidade |
| :--- | :--- |
| `accounts.google.com` | Fluxo de autorização OAuth 2.0 no navegador |
| `oauth2.googleapis.com` | Emissão, renovação e revogação de tokens |
| `www.googleapis.com` | API Google Calendar v3 (escopo `calendar.app.created`) |

*(Durante o login desktop, o callback OAuth escuta localmente apenas em `http://127.0.0.1:<porta>/callback`.)*

## 4. Dados públicos estáticos e atualizações

| Domínio | Finalidade |
| :--- | :--- |
| `kalebhenrique.github.io` | Leitura anônima dos JSONs públicos em `/sarue-unb/data/*.json` (cardápio RU, calendários, avaliações de docentes) |
| `raw.githubusercontent.com` | Fallback de leitura dos mesmos JSONs públicos da branch `gh-pages` |
| `docs.google.com` | Exportação CSV da planilha pública de avaliações de docentes e link externo para o formulário (aberto no navegador) |
| `github.com` / `api.github.com` | Verificação e download de versões no GitHub Releases (fora da Microsoft Store) |

## 5. Envio de feedback (opcional e manual)

Acionado somente quando você envia uma mensagem pelo widget de feedback no app (`src/lib/feedback.ts`):

| Domínio | Finalidade |
| :--- | :--- |
| `www.sarue.app.br` / `sarue.app.br` | Endpoint `POST /api/feedback` que cria uma **issue pública no GitHub** com o texto digitado (e, se marcado o checkbox opt-in, sistema operacional, versão do app e tela atual) |
| `sarue-unb-site.vercel.app` | Origem de hospedagem/fallback do mesmo endpoint serverless na Vercel |

## 6. CSP do WebView (`tauri.conf.json`)

O frontend React roda dentro de uma política restrita que bloqueia carregamento arbitrário de scripts e requisições externas:

```text
default-src 'self';
connect-src 'self' ipc: http://ipc.localhost https://docs.google.com https://www.sarue.app.br https://sarue.app.br https://sarue-unb-site.vercel.app;
style-src 'self' 'unsafe-inline';
img-src 'self' asset: http://asset.localhost data:;
font-src 'self'
```

## 7. Como auditar sozinho

No repositório clonado, você pode listar todos os domínios referenciados no código Rust com:

```bash
grep -rohE "https?://[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}" src-tauri/src/ | sort -u
```

*(O único domínio fora das listas acima que pode aparecer é `evil.example.com`, usado exclusivamente em testes unitários automatizados.)*

Para auditoria em tempo de execução, ferramentas como Wireshark, Little Snitch ou Proxyman devem observar conexões **apenas** com os domínios listados nesta página.
