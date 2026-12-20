# ADR 001 — Arquitetura local-first sem backend

**Status:** Aceito

## Contexto

O Saruê UnB precisa lidar com credenciais institucionais (SIGAA, Aprender 3, Teams) e histórico acadêmico de estudantes da UnB. Manter um backend próprio exigiria armazenar ou trafegar senhas/sessões em servidores de terceiros, criando custo operacional e um alvo centralizado de ataque.

## Decisão

Adotar arquitetura **local-first**: toda autenticação, scraping autenticado, cache SQLite e armazenamento de credenciais (Stronghold + OS Keyring) acontecem exclusivamente no dispositivo do usuário.

## Consequências

- **Positivas:** zero risco de vazamento centralizado, custo zero de servidores, maior transparência e confiança para o usuário.
- **Trade-offs:** o app precisa lidar com instabilidades de rede/layout direto no cliente e não oferece sincronização em nuvem própria (resolvida opcionalmente via pasta local `Sarue Vault`).
