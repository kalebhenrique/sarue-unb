# Scrapers e CDN (`gh-pages/data/`)

Para evitar que cada aluno faça scraping pesado do SIGAA individualmente, dados **estritamente públicos** (grade, cursos, docentes, cardápio RU, calendários e avaliações) são coletados por workflows públicos no GitHub Actions e publicados como JSONs estáticos na branch `gh-pages`, dentro de `data/`.

```mermaid
flowchart LR
    W["6 workflows\n.github/workflows/scrape-*.yml"] --> G["gh-pages/data/*.json\n(keep_files: true)"]
    G --> A["App Saruê UnB\n(GET anônimo)"]
    R["raw.githubusercontent.com\n(fallback)"] --> A
```

## Workflows agendados

| Workflow | Frequência (UTC / BRT) | Publicação |
| :--- | :--- | :--- |
| [`scrape-ru.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-ru.yml) | Diário às `09:00` e `14:00` UTC (`06:00` e `11:00` BRT) | `data/ru-menus.json` |
| [`scrape-grade.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-grade.yml) | Diário às `05:00` UTC (`02:00` BRT) | Grade de turmas e horários |
| [`scrape-calendar.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-calendar.yml) | Semanal (segundas) às `07:00` UTC (`04:00` BRT) | `data/calendars.json` |
| [`scrape-professor-evaluations.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-professor-evaluations.yml) | Semanal (domingos) às `06:00` UTC (`03:00` BRT) | `data/professor-evaluations.json` |
| [`scrape-courses.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-courses.yml) | Mensal (dia 1) às `04:00` UTC (`01:00` BRT), em 2 shards | Catálogo de cursos e matrizes curriculares |
| [`scrape-professors.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-professors.yml) | Trimestral (jan, abr, jul, out, dia 1) às `05:00` UTC (`02:00` BRT) | Catálogo de docentes |

## Regra crítica para deploy no `gh-pages`

Todos os workflows (incluindo o de documentação `.github/workflows/docs.yml`) usam `peaceiris/actions-gh-pages@v4` com `keep_files: true`:

- Os scrapers publicam em `destination_dir: data`.
- A documentação publica na raiz de `gh-pages`.
- **Nunca** troque a fonte do GitHub Pages para *GitHub Actions* (`actions/deploy-pages`), pois isso substituiria a branch `gh-pages` e derrubaria todos os JSONs em `/data/`.
