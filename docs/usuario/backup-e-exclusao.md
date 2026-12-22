# Backup e Exclusão de Dados

## Backup em pasta (`Sarue Vault`)

Você pode opcionalmente escolher uma pasta no seu computador para manter o arquivo de backup/sincronização local. O app cria automaticamente uma subpasta conforme o canal da build:

- Produção: `Sarue Vault`
- Preview: `Sarue Vault (Preview)`
- Dev: `Sarue Vault (Dev)`

Por segurança, o driver Rust em [`src-tauri/src/vault.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/vault.rs) aceita **apenas** o arquivo `sarue-vault.json` (com limite de 10 MB) e nunca lê ou altera outros arquivos dessa pasta.

## Como zerar seus dados

Você tem controle total para apagar seus dados a qualquer momento:

1. No app, acesse **Configurações → Apagar Dados e Credenciais**.
2. Caso tenha ativado a integração com **Google Calendar**, remova a permissão também em [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
3. Caso tenha usado o backup **Sarue Vault**, apague a subpasta correspondente no seu dispositivo.
