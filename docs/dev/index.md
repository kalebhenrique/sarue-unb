# Documentação para Desenvolvedores

O **Saruê UnB** combina **React 19 + TypeScript + Vite** (frontend e `src/core/`) com **Tauri v2 + Rust** (`src-tauri/`) e um pipeline de **dados públicos estáticos** no `gh-pages/data/`.

## Setup rápido

```bash
pnpm install
pnpm dev
```

## Verificação completa antes de abrir PR

```bash
pnpm run check:all
```

Esse comando roda `typecheck`, `eslint`, `cargo fmt --check`, `cargo clippy -- -D warnings`, `vitest run` e `cargo test`.

## Mapa de leitura

- [Arquitetura](/dev/arquitetura) — Clean Architecture (`src/`, `src/core/`, `src-tauri/`, `gh-pages/data/`)
- [Módulos Rust e IPC](/dev/modulos-rust-e-ipc) — papel de cada arquivo em `src-tauri/src/` e migrations SQLite
- [Scrapers e CDN](/dev/scrapers-e-cdn) — os 6 workflows automáticos que publicam `/data/*.json`
- [Cadeia de Suprimentos](/dev/cadeia-de-suprimentos) — como os builds e assinaturas são gerados
- [Produto](/dev/produto) · [Design](/dev/design) · [Contribuindo](/dev/contribuindo)
- ADRs: [001 — Local-first sem backend](/dev/adrs/001-local-first-sem-backend) · [002 — Escopo Google Calendar](/dev/adrs/002-escopo-minimo-google-calendar) · [003 — Dados estáticos em `gh-pages`](/dev/adrs/003-dados-estaticos-em-gh-pages)
