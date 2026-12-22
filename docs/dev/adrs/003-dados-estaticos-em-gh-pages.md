# ADR 003 — Dados públicos em `gh-pages/data/`

**Status:** Aceito

## Contexto

Catálogos públicos (cursos, matrizes curriculares, grade horária, docentes, cardápio do RU e calendários acadêmicos) são iguais para todos os estudantes. Coletar tudo isso no aparelho de cada aluno pesaria sobre o SIGAA e deixaria o app lento.

## Decisão

Rodar scrapers públicos via GitHub Actions (`.github/workflows/scrape-*.yml`) e publicar os JSONs estáticos na branch `gh-pages`, dentro da pasta `data/`, usando `keep_files: true`.

## Consequências

- **O que ganhamos:** distribuição gratuita e transparente (qualquer pessoa pode ver o histórico dos JSONs), alternativa simples via `raw.githubusercontent.com` e nenhum servidor próprio.
- **Contrapartidas:** todo deploy na raiz da branch `gh-pages` (como esta documentação) precisa manter `keep_files: true` para não apagar a pasta `data/`.
