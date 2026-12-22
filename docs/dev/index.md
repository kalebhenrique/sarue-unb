# Documentação para desenvolvedores

O **Saruê UnB** junta **React 19 + TypeScript + Vite** (interface e regras em `src/core/`) com **Tauri v2 + Rust** (`src-tauri/`), além de **dados públicos estáticos** publicados em `gh-pages/data/`.

## Rodando localmente

```bash
pnpm install
pnpm dev
```

## Checagem completa antes de abrir PR

```bash
pnpm run check:all
```

Esse comando roda `typecheck`, `eslint`, `cargo fmt --check`, `cargo clippy -- -D warnings`, `vitest run` e `cargo test`.

## Por onde ler

- [Arquitetura](/dev/arquitetura) — separação entre `src/`, `src/core/`, `src-tauri/` e `gh-pages/data/`
- [Módulos Rust e IPC](/dev/modulos-rust-e-ipc) — o que cada arquivo em `src-tauri/src/` faz e as migrations do SQLite
- [Scrapers e dados públicos](/dev/scrapers-e-cdn) — as 6 rotinas automáticas que publicam `/data/*.json`
- [Builds e integridade](/dev/cadeia-de-suprimentos) — como os instaladores e assinaturas são gerados
- [Produto](/dev/produto) · [Design](/dev/design) · [Como contribuir](/dev/contribuindo)
- Decisões de arquitetura:
  - [001 — App local, sem servidor próprio](/dev/adrs/001-local-first-sem-backend)
  - [002 — Acesso mínimo ao Google Calendar](/dev/adrs/002-escopo-minimo-google-calendar)
  - [003 — Dados públicos em `gh-pages`](/dev/adrs/003-dados-estaticos-em-gh-pages)
  - [004 — Feedback anônimo sem telemetria](/dev/adrs/004-feedback-anonimo-sem-telemetria)
