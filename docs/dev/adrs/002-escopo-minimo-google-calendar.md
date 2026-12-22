# ADR 002 — Acesso mínimo ao Google Calendar

**Status:** Aceito

## Contexto

A sincronização OPCIONAL com o Google Calendar precisa criar e atualizar eventos acadêmicos na conta do usuário sem pedir acesso à agenda pessoal inteira.

## Decisão

Pedir apenas o escopo `https://www.googleapis.com/auth/calendar.app.created` em [`src-tauri/src/google_calendar.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/google_calendar.rs), criando e gerenciando só a agenda secundária **"Saruê UnB"**.

## Consequências

- **O que ganhamos:** permissão mínima de verdade — o app não consegue ler nem alterar compromissos de outras agendas da conta.
- **Contrapartidas:** se o usuário apagar a agenda `"Saruê UnB"` direto no Google Calendar, o app cria outra na próxima sincronização.
