# ADR 001 — App local, sem servidor próprio

**Status:** Aceito

## Contexto

O Saruê UnB lida com senhas institucionais (SIGAA, Aprender 3, Teams) e com o histórico acadêmico dos alunos da UnB. Manter um servidor próprio obrigaria a guardar ou trafegar senhas e sessões fora do aparelho do usuário, gerando custo de infraestrutura e um ponto único de ataque.

## Decisão

Adotar uma arquitetura **local-first**: login, coleta de dados, cache em SQLite e cofre de credenciais (Stronghold com chave do sistema) ficam todos no dispositivo do usuário.

## Consequências

- **O que ganhamos:** nenhum banco central para vazar, custo zero de servidor e mais transparência para quem usa.
- **Contrapartidas:** o app precisa lidar direto no cliente com quedas ou mudanças de layout dos portais, e não oferece nuvem própria (o backup é feito OPCIONALMENTE em uma pasta local, o `Sarue Vault`).
