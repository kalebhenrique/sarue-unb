# Perguntas frequentes

## Por que o app pede minha senha do SIGAA ou do Aprender 3?

Porque o SIGAA e o Aprender 3 da UnB não oferecem login oficial (OAuth) para apps feitos por terceiros. O único jeito de ler suas turmas, notas e tarefas é entrar direto na plataforma da UnB.

No Saruê UnB, esse login acontece **direto do seu aparelho**, sem passar por servidor dos desenvolvedores.

## Vocês conseguem ver minhas notas ou minha senha?

Não. Não existe servidor nosso recebendo seus dados. Você pode checar isso em [Endereços de rede](/privacidade/auditoria-de-rede) e no [Mapa de dados](/privacidade/mapa-de-dados).

## Como saber se o instalador veio mesmo deste código aberto?

- Os instaladores oficiais são gerados de forma pública pelo GitHub Actions (`release.yml` e `build-msix.yml`).
- Fora da Microsoft Store, as atualizações automáticas são checadas com a chave pública Minisign que está em [`tauri.conf.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/tauri.conf.json).
- Na Microsoft Store, a integridade do pacote MSIX é conferida pela própria Microsoft.

## Como apago todos os meus dados?

1. No app, abra **Configurações** e clique em **"Apagar Dados e Credenciais"** (isso remove o banco SQLite e as credenciais salvas).
2. Se você conectou o **Google Calendar**, desconecte pelo app e, se quiser, revogue a permissão em [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
3. Se ativou o backup **Sarue Vault**, apague a subpasta `Sarue Vault` da pasta que você escolheu.

## Achei uma falha de segurança. Onde aviso?

Siga as orientações em [`SECURITY.md`](https://github.com/kalebhenrique/sarue-unb/blob/main/SECURITY.md) para avisar em canal privado antes de abrir uma issue pública.
