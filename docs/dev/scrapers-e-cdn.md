# Scrapers e dados públicos (`gh-pages/data/`)

Para não fazer cada aluno consultar o SIGAA inteiro do próprio celular ou PC, dados **estritamente públicos** (grade, cursos, docentes, cardápio do RU, calendários e avaliações) são coletados pelo GitHub Actions e publicados como JSONs estáticos na branch `gh-pages`, dentro de `data/`.

<figure class="flow-diagram" aria-label="Fluxo de coleta e distribuição dos dados públicos">
<div class="flow-pipeline flow-pipeline--wide">
<div class="flow-box"><strong>6 rotinas</strong><span><code>.github/workflows/scrape-*.yml</code></span></div>
<span class="flow-inline-arrow" aria-hidden="true">→</span>
<div class="flow-stack">
<div class="flow-box"><strong><code>gh-pages/data/*.json</code></strong><span>Fonte principal (<code>keep_files: true</code>)</span></div>
<div class="flow-box flow-box--dashed"><strong><code>raw.githubusercontent.com</code></strong><span>Alternativa caso a CDN falhe</span></div>
</div>
<span class="flow-inline-arrow" aria-hidden="true">→</span>
<div class="flow-box"><strong>App Saruê UnB</strong><span>GET anônimo</span></div>
</div>
</figure>

## Rotinas agendadas

| Workflow | Quando roda (UTC / BRT) | Arquivo gerado |
| :--- | :--- | :--- |
| [`scrape-ru.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-ru.yml) | Todo dia às `09:00` e `14:00` UTC (`06:00` e `11:00` BRT) | `data/ru-menus.json` |
| [`scrape-grade.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-grade.yml) | Todo dia às `05:00` UTC (`02:00` BRT) | Grade de turmas e horários |
| [`scrape-calendar.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-calendar.yml) | Toda segunda às `07:00` UTC (`04:00` BRT) | `data/calendars.json` |
| [`scrape-professor-evaluations.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-professor-evaluations.yml) | Todo domingo às `06:00` UTC (`03:00` BRT) | `data/professor-evaluations.json` |
| [`scrape-courses.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-courses.yml) | Todo dia 1 às `04:00` UTC (`01:00` BRT), em 2 partes | Cursos e matrizes curriculares |
| [`scrape-professors.yml`](https://github.com/kalebhenrique/sarue-unb/blob/main/.github/workflows/scrape-professors.yml) | Jan, abr, jul e out (dia 1) às `05:00` UTC (`02:00` BRT) | Catálogo de docentes |

## Cuidado importante no deploy do `gh-pages`

Todos os workflows (incluindo o desta documentação, `.github/workflows/docs.yml`) usam `peaceiris/actions-gh-pages@v4` com `keep_files: true`:

- Os scrapers publicam em `destination_dir: data`.
- A documentação publica na raiz da branch `gh-pages`.
- **Nunca** mude a fonte do GitHub Pages para *GitHub Actions* (`actions/deploy-pages`), porque isso substituiria a branch `gh-pages` inteira e apagaria os JSONs em `/data/`.
