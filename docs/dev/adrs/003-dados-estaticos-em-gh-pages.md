# ADR 003 — Dados públicos estáticos em `gh-pages/data/`

**Status:** Aceito

## Contexto

Catálogos públicos (cursos, matrizes curriculares, grade horária, docentes, cardápio do RU e calendários acadêmicos) são idênticos para todos os estudantes. Raspar esses dados em cada dispositivo multiplicaria carga sobre o SIGAA e pioraria a experiência de uso.

## Decisão

Executar scrapers públicos via GitHub Actions (`.github/workflows/scrape-*.yml`) e publicar os JSONs estáticos na branch `gh-pages` dentro do diretório `data/` com `keep_files: true`.

## Consequências

- **Positivas:** CDN gratuito e transparente (qualquer pessoa pode inspecionar o histórico dos JSONs), fallback trivial via `raw.githubusercontent.com`, zero servidor próprio.
- **Trade-offs:** qualquer deploy na raiz da branch `gh-pages` (como esta documentação) precisa manter `keep_files: true` para nunca apagar `data/`.
