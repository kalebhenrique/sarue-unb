# FAQ de Confiança

## Por que o app pede minha senha do SIGAA ou do Aprender 3?

Porque o SIGAA e o Aprender 3 da UnB não oferecem OAuth oficial para aplicativos de terceiros. A única forma de ler suas turmas, notas e tarefas é autenticar diretamente na plataforma institucional.

No Saruê UnB, essa autenticação acontece **direto do seu dispositivo**, sem passar por servidor dos desenvolvedores.

## Os desenvolvedores conseguem ver minhas notas ou minha senha?

Não. Não existe servidor backend do Saruê recebendo seus dados. Você pode conferir isso na [Auditoria de Rede](/privacidade/auditoria-de-rede) e no [Mapa Auditável de Dados](/privacidade/mapa-de-dados).

## Como sei que o instalador que baixei veio deste código aberto?

- Os instaladores oficiais são gerados por workflows públicos no GitHub Actions (`release.yml` e `build-msix.yml`).
- Na versão fora da Microsoft Store, as atualizações automáticas são verificadas criptograficamente com a chave pública Minisign em [`tauri.conf.json`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/tauri.conf.json).
- Na Microsoft Store, a integridade e a distribuição do pacote MSIX são verificadas pela própria infraestrutura da Microsoft.

## Como apago todos os meus dados?

1. Abra **Configurações** no aplicativo e use a opção **"Apagar Dados e Credenciais"** (remove banco SQLite e credenciais locais).
2. Se você conectou o **Google Calendar**, desconecte no app e, se preferir, revogue o acesso em [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
3. Se ativou a pasta de backup **Sarue Vault**, apague a subpasta `Sarue Vault` do local escolhido.

## Encontrei um problema de segurança. Onde reporto?

Siga as instruções em [`SECURITY.md`](https://github.com/kalebhenrique/sarue-unb/blob/main/SECURITY.md) para reporte responsável em canal privado antes de abrir uma issue pública.
