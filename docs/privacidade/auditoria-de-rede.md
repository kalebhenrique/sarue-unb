# Endereços de rede

Aqui estão todos os domínios externos encontrados na camada Rust (`src-tauri/src/`) e na política de segurança do WebView (CSP) em [`tauri.conf.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/tauri.conf.json).

## 1. Portais da UnB

| Domínio | Para que é usado |
| :--- | :--- |
| `sigaa.unb.br` (`http`/`https`) | Portal discente, turmas, notas, faltas, documentos e avaliação institucional |
| `sig.unb.br` (`http`/`https`) | Rotas e redirecionamentos dos sistemas SIG da UnB |
| `autenticacao.unb.br` | Login institucional da UnB |
| `aprender3.unb.br` | Aprender 3 (Moodle UnB) — tarefas, prazos e avisos |

## 2. Microsoft Teams (OPCIONAL)

Acessados só se você conectar sua conta institucional da Microsoft para puxar turmas, avisos e tarefas:

| Domínio | Para que é usado |
| :--- | :--- |
| `login.microsoftonline.com` | Login e renovação de sessão da Microsoft |
| `teams.microsoft.com` / `teams.cloud.microsoft` | Lista de equipes/turmas do Teams |
| `amer.ng.msg.teams.microsoft.com` / `brazil.ng.msg.teams.microsoft.com` | Conversas e avisos do Teams |
| `chatsvcagg.teams.microsoft.com` | Serviço de chat do Teams |
| `ic3.teams.office.com` | Serviço IC3 do Teams |
| `api.spaces.skype.com` | Espaços do Teams |
| `assignments.onenote.com` / `onenote.com` | Tarefas de classe (Assignments) |
| `graph.microsoft.com` | API Microsoft Graph para tarefas |

## 3. Google Calendar (OPCIONAL)

Acessados só se você ligar a sincronização automática da agenda:

| Domínio | Para que é usado |
| :--- | :--- |
| `accounts.google.com` | Autorização OAuth 2.0 no navegador |
| `oauth2.googleapis.com` | Emissão, renovação e revogação de tokens |
| `www.googleapis.com` | API Google Calendar v3 (escopo `calendar.app.created`) |

*(No desktop, o retorno do login escuta só localmente em `http://127.0.0.1:<porta>/callback`.)*

## 4. Dados públicos e atualizações

| Domínio | Para que é usado |
| :--- | :--- |
| `kalebhenrique.github.io` | Leitura anônima dos JSONs públicos em `/sarue-unb/data/*.json` (cardápio do RU, calendários e avaliações de docentes) |
| `raw.githubusercontent.com` | Alternativa de leitura dos mesmos JSONs públicos na branch `gh-pages` |
| `docs.google.com` | Exportação CSV da planilha pública de avaliações de docentes e link do formulário (aberto no navegador) |
| `github.com` / `api.github.com` | Checar e baixar novas versões no GitHub Releases (fora da Microsoft Store) |

## 5. Envio de feedback (OPCIONAL e manual)

Usado só quando você preenche e envia uma mensagem pelo botão de feedback no app (`src/lib/feedback.ts`):

| Domínio | Para que é usado |
| :--- | :--- |
| `www.sarue.app.br` / `sarue.app.br` | Endpoint `POST /api/feedback` que abre uma **issue pública no GitHub** com o texto digitado (e, só se você marcar a caixinha, sistema operacional, versão do app e tela atual) |
| `sarue-unb-site.vercel.app` | Endereço alternativo da mesma função serverless hospedada na Vercel |

## 6. Regra de bloqueio do WebView (`tauri.conf.json`)

A interface React roda dentro de uma política de segurança (CSP) que impede carregar scripts externos ou falar com domínios que não estejam na lista:

```text
default-src 'self';
connect-src 'self' ipc: http://ipc.localhost https://docs.google.com https://www.sarue.app.br https://sarue.app.br https://sarue-unb-site.vercel.app;
style-src 'self' 'unsafe-inline';
img-src 'self' asset: http://asset.localhost data:;
font-src 'self'
```

## 7. Como conferir sozinho

Com o repositório clonado, este comando lista todos os domínios citados no código Rust:

```bash
grep -rohE "https?://[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}" src-tauri/src/ | sort -u
```

*(O único domínio fora das listas acima que pode aparecer é `evil.example.com`, usado só em testes automatizados.)*

Se quiser observar o tráfego de verdade enquanto usa o app, ferramentas como Wireshark, Little Snitch ou Proxyman devem mostrar conexões **apenas** com os domínios desta página.
