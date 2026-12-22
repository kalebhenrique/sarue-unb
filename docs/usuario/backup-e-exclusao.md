# Backup e exclusão de dados

## Backup em pasta (`Sarue Vault`)

Você pode, OPCIONALMENTE, escolher uma pasta no seu computador para guardar uma cópia de backup e sincronização local. O app cria sozinho uma subpasta com o nome do canal:

- Produção: `Sarue Vault`
- Preview: `Sarue Vault (Preview)`
- Dev: `Sarue Vault (Dev)`

Por segurança, o código Rust em [`src-tauri/src/vault.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/vault.rs) aceita **apenas** o arquivo `sarue-vault.json` (máximo de 10 MB) e nunca lê nem altera o resto da pasta.

## Como apagar tudo

Você pode zerar seus dados quando quiser:

1. No app, vá em **Configurações → Apagar Dados e Credenciais**.
2. Se conectou o **Google Calendar**, revogue a permissão também em [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
3. Se usou o backup **Sarue Vault**, apague a subpasta correspondente no seu aparelho.
