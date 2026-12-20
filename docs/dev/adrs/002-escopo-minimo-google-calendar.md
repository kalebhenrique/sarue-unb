# ADR 002 — Escopo mínimo no Google Calendar

**Status:** Aceito

## Contexto

A sincronização opcional com Google Calendar precisa criar e atualizar eventos acadêmicos na conta do usuário sem solicitar acesso amplo à agenda pessoal.

## Decisão

Utilizar exclusivamente o escopo `https://www.googleapis.com/auth/calendar.app.created` em [`src-tauri/src/google_calendar.rs`](https://github.com/kalebhenrique/sarue-unb/blob/main/src-tauri/src/google_calendar.rs), criando e gerenciando apenas a agenda secundária **"Saruê UnB"**.

## Consequências

- **Positivas:** princípio do menor privilégio real; o app tecnicamente não consegue ler ou modificar compromissos pessoais de outras agendas do usuário.
- **Trade-offs:** se o usuário apagar a agenda `"Saruê UnB"` manualmente no Google Calendar, o app cria uma nova na próxima sincronização.
