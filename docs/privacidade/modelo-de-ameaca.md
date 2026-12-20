# Modelo de Ameaça (*Threat Model*)

Ser transparente sobre **limites** gera mais confiança do que prometer "segurança absoluta". Abaixo está o que o Saruê UnB protege e o que está fora do alcance do aplicativo.

## O que o Saruê UnB protege

- **Ausência de banco central para vazar:** como não existe servidor próprio armazenando credenciais ou históricos de alunos, não há alvo centralizado para vazamento em massa.
- **Credenciais cifradas em repouso:** senhas e tokens ficam no **Stronghold** com chave obtida do chaveiro do sistema operacional (OS Keyring). Se a chave do SO estiver indisponível em algum ambiente restrito, há fallback interno documentado em [`stronghold-credentials.repo.ts`](https://github.com/kalebhenrique/sarue-unb/blob/main/src/core/infrastructure/stronghold-credentials.repo.ts).
- **Conexão direta sem proxies:** tráfego HTTPS direto entre o dispositivo do usuário e os servidores oficiais da UnB, Microsoft e Google.
- **Menor privilégio no Google Calendar:** apenas `calendar.app.created` (agenda secundária do próprio app).
- **Proteção contra *path traversal* no Vault de backup:** `src-tauri/src/vault.rs` aceita apenas o arquivo `sarue-vault.json` e limita o tamanho a 10 MB.
- **WebView com CSP restrita:** impede injeção arbitrária de scripts remotos e conexões não declaradas no frontend.
- **Atualizações verificadas por assinatura:** fora da Microsoft Store, o updater Tauri valida pacotes usando chave pública Minisign fixada em [`tauri.conf.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/tauri.conf.json).

## O que o Saruê UnB **não** protege

- **Dispositivo já comprometido:** se o seu computador ou celular tiver malware, keylogger ou acesso físico não autorizado enquanto sua sessão do SO está aberta, nenhum aplicativo local consegue impedir a leitura de dados em memória ou da tela.
- **Senhas fracas ou reutilizadas:** o app não substitui boas práticas na sua conta institucional da UnB, Microsoft ou Google.
- **Exposição da pasta de backup (`Sarue Vault`):** se você escolher salvar o backup em uma pasta compartilhada com terceiros, o arquivo `sarue-vault.json` ficará acessível a quem tiver acesso àquela pasta.
- **Disponibilidade dos portais externos:** mudanças de layout, instabilidades ou bloqueios no SIGAA, Aprender 3 ou Teams fogem ao controle do projeto.

## Permissões do Tauri v2

As capacidades concedidas ao binário ficam declaradas explicitamente em JSON no repositório:

- **Geral** ([`capabilities/default.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/capabilities/default.json)):
  - `stronghold` (armazenamento criptográfico local)
  - `sql` (banco SQLite local)
  - `notification`, `opener`, `network-status`, `brightness`, `share`
  - permissões básicas de janela (`core:window:allow-set-theme`, badge e overlay)
- **Desktop** ([`capabilities/desktop.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/capabilities/desktop.json)):
  - `window-state`, `updater`, `process`, `autostart`
