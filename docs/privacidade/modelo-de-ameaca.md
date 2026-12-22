# O que o app protege (e o que não protege)

Falar abertamente sobre **limites** ajuda muito mais do que prometer "segurança absoluta". Abaixo está o que o Saruê UnB cobre de verdade e o que não depende dele.

## O que o Saruê UnB protege

- **Sem banco central para vazar:** não existe servidor próprio guardando senhas ou históricos dos alunos, então não há alvo único para um vazamento em massa.
- **Senhas cifradas no aparelho:** credenciais e tokens ficam no **Stronghold**, com chave vinda do cofre de senhas do próprio sistema operacional. Se esse cofre não estiver disponível em algum ambiente restrito, existe um plano B documentado em [`stronghold-credentials.repo.ts`](https://github.com/kalebhenrique/sarue-unb/blob/main/src/core/infrastructure/stronghold-credentials.repo.ts).
- **Conexão direta, sem proxy:** o tráfego HTTPS vai direto do seu dispositivo para os servidores oficiais da UnB, Microsoft e Google.
- **Acesso mínimo no Google Calendar:** só o escopo `calendar.app.created` (agenda secundária do próprio app).
- **Backup travado num único arquivo:** `src-tauri/src/vault.rs` só lê e grava `sarue-vault.json` (máx. 10 MB), bloqueando tentativas de mexer em outros arquivos da pasta.
- **WebView restrita (CSP):** barra scripts externos arbitrários e conexões que não estejam liberadas.
- **Atualizações assinadas:** fora da Microsoft Store, o updater confere a assinatura do pacote usando a chave pública Minisign fixada em [`tauri.conf.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/tauri.conf.json).

## O que o Saruê UnB **não** protege

- **Aparelho já infectado:** se seu computador ou celular estiver com malware, keylogger ou nas mãos de alguém com a sessão desbloqueada, nenhum app local impede a leitura do que está na memória ou na tela.
- **Senhas fracas ou repetidas:** o app não substitui uma boa senha na sua conta da UnB, Microsoft ou Google.
- **Pasta de backup compartilhada (`Sarue Vault`):** se você salvar o backup numa pasta que outras pessoas acessam, o arquivo `sarue-vault.json` fica visível para elas.
- **Quedas dos portais da UnB:** mudanças de layout, instabilidade ou bloqueios no SIGAA, Aprender 3 ou Teams fogem do nosso controle.

## Permissões declaradas no Tauri v2

Tudo o que o app pode acessar no sistema está listado em JSON no repositório:

- **Geral** ([`capabilities/default.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/capabilities/default.json)):
  - `stronghold` (cofre criptografado local)
  - `sql` (banco SQLite local)
  - `notification`, `opener`, `network-status`, `brightness`, `share`
  - ações básicas de janela (`core:window:allow-set-theme`, badge e overlay)
- **Desktop** ([`capabilities/desktop.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/capabilities/desktop.json)):
  - `window-state`, `updater`, `process`, `autostart`
