import { withMermaid } from 'vitepress-plugin-mermaid';

const REPO_URL = 'https://github.com/kalebhenrique/sarue-unb';

export default withMermaid({
  lang: 'pt-BR',
  title: 'Saruê UnB',
  description:
    'Documentação de transparência, privacidade e engenharia do assistente acadêmico open-source da UnB.',
  base: '/sarue-unb/',
  lastUpdated: true,
  cleanUrls: true,

  head: [
    ['meta', { name: 'theme-color', content: '#1d4ed8' }],
  ],

  themeConfig: {
    siteTitle: 'Saruê UnB',

    nav: [
      { text: 'Privacidade & Confiança', link: '/privacidade/' },
      { text: 'Guia do Usuário', link: '/usuario/instalacao-e-atualizacoes' },
      { text: 'Desenvolvedores', link: '/dev/' },
      {
        text: 'Projeto',
        items: [
          { text: 'Repositório', link: REPO_URL },
          { text: 'Releases', link: `${REPO_URL}/releases` },
          { text: 'Política de Segurança', link: `${REPO_URL}/blob/main/SECURITY.md` },
        ],
      },
    ],

    sidebar: {
      '/privacidade/': [
        {
          text: 'Privacidade & Transparência',
          items: [
            { text: 'Visão Geral e Fluxo de Dados', link: '/privacidade/' },
            { text: 'Mapa Auditável de Dados', link: '/privacidade/mapa-de-dados' },
            { text: 'Auditoria de Rede', link: '/privacidade/auditoria-de-rede' },
            { text: 'Modelo de Ameaça', link: '/privacidade/modelo-de-ameaca' },
            { text: 'FAQ de Confiança', link: '/privacidade/faq-confianca' },
          ],
        },
      ],
      '/usuario/': [
        {
          text: 'Guia do Usuário',
          items: [
            { text: 'Instalação e Atualizações', link: '/usuario/instalacao-e-atualizacoes' },
            { text: 'Backup e Exclusão de Dados', link: '/usuario/backup-e-exclusao' },
          ],
        },
        {
          text: 'Transparência',
          items: [
            { text: 'Como seus dados são tratados', link: '/privacidade/' },
            { text: 'Mapa Auditável de Dados', link: '/privacidade/mapa-de-dados' },
          ],
        },
      ],
      '/dev/': [
        {
          text: 'Engenharia',
          items: [
            { text: 'Começando', link: '/dev/' },
            { text: 'Arquitetura', link: '/dev/arquitetura' },
            { text: 'Módulos Rust e IPC', link: '/dev/modulos-rust-e-ipc' },
            { text: 'Scrapers e CDN', link: '/dev/scrapers-e-cdn' },
            { text: 'Cadeia de Suprimentos', link: '/dev/cadeia-de-suprimentos' },
          ],
        },
        {
          text: 'Produto & Contribuição',
          items: [
            { text: 'Produto', link: '/dev/produto' },
            { text: 'Design', link: '/dev/design' },
            { text: 'Contribuindo', link: '/dev/contribuindo' },
          ],
        },
        {
          text: 'ADRs',
          items: [
            { text: '001 — Local-first sem backend', link: '/dev/adrs/001-local-first-sem-backend' },
            { text: '002 — Escopo mínimo Google Calendar', link: '/dev/adrs/002-escopo-minimo-google-calendar' },
            { text: '003 — Dados estáticos em gh-pages', link: '/dev/adrs/003-dados-estaticos-em-gh-pages' },
            { text: '004 — Feedback anônimo sem telemetria', link: '/dev/adrs/004-feedback-anonimo-sem-telemetria' },
          ],
        },
      ],
    },

    socialLinks: [
      { icon: 'github', link: REPO_URL },
    ],

    search: {
      provider: 'local',
      options: {
        translations: {
          button: {
            buttonText: 'Buscar',
            buttonAriaLabel: 'Buscar na documentação',
          },
          modal: {
            noResultsText: 'Nenhum resultado para',
            resetButtonTitle: 'Limpar busca',
            footer: {
              selectText: 'abrir',
              navigateText: 'navegar',
              closeText: 'fechar',
            },
          },
        },
      },
    },

    editLink: {
      pattern: `${REPO_URL}/edit/main/docs/:path`,
      text: 'Editar esta página no GitHub',
    },

    lastUpdated: {
      text: 'Atualizado em',
    },

    docFooter: {
      prev: 'Página anterior',
      next: 'Próxima página',
    },

    outline: {
      label: 'Nesta página',
    },

    footer: {
      message: 'Distribuído sob licença Apache-2.0. Sem telemetria e sem backend próprio.',
      copyright: 'Copyright © 2026 Saruê UnB',
    },
  },
});
