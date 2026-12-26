import { withMermaid } from 'vitepress-plugin-mermaid';

const REPO_URL = 'https://github.com/kalebhenrique/sarue-unb';

export default withMermaid({
  lang: 'pt-BR',
  title: 'Saruê Docs',
  description:
    'Como o Saruê UnB funciona por dentro: privacidade, instalação e documentação técnica.',
  base: '/sarue-unb/',
  lastUpdated: true,
  cleanUrls: true,
  appearance: true,

  head: [
    ['link', { rel: 'icon', type: 'image/png', href: '/sarue-unb/favicon.png' }],
    ['meta', { name: 'theme-color', content: '#2563EB' }],
  ],

  mermaid: {
    theme: 'base',
    flowchart: {
      useMaxWidth: true,
      htmlLabels: true,
      curve: 'linear',
      padding: 16,
      nodeSpacing: 32,
      rankSpacing: 44,
    },
    themeVariables: {
      fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      fontSize: '14px',
      lineColor: '#000000',
      primaryColor: '#EBF3FF',
      primaryBorderColor: '#000000',
      primaryTextColor: '#000000',
      secondaryColor: '#E6F8EE',
      secondaryBorderColor: '#000000',
      secondaryTextColor: '#000000',
      tertiaryColor: '#FFF9D2',
      tertiaryBorderColor: '#000000',
      tertiaryTextColor: '#000000',
      clusterBkg: '#FFFFFF',
      clusterBorder: '#000000',
      edgeLabelBackground: '#FFFFFF',
    },
  },

  themeConfig: {
    logo: { src: '/sarue-logo-sm.webp', alt: 'Logo Saruê UnB' },
    siteTitle: 'Saruê Docs',

    nav: [
      { text: 'Privacidade', link: '/privacidade/' },
      { text: 'Guia de uso', link: '/usuario/instalacao-e-atualizacoes' },
      { text: 'Desenvolvedores', link: '/dev/' },
      {
        text: 'Projeto',
        items: [
          { text: 'Site oficial', link: 'https://www.sarue.app.br' },
          { text: 'Código no GitHub', link: REPO_URL },
          { text: 'Versões (Releases)', link: `${REPO_URL}/releases` },
          { text: 'Segurança', link: `${REPO_URL}/blob/main/SECURITY.md` },
        ],
      },
    ],

    sidebar: {
      '/privacidade/': [
        {
          text: 'Privacidade e confiança',
          items: [
            { text: 'Para onde seus dados vão', link: '/privacidade/' },
            { text: 'Mapa de dados', link: '/privacidade/mapa-de-dados' },
            { text: 'Endereços de rede', link: '/privacidade/auditoria-de-rede' },
            { text: 'O que o app protege', link: '/privacidade/modelo-de-ameaca' },
            { text: 'Perguntas frequentes', link: '/privacidade/faq-confianca' },
          ],
        },
      ],
      '/usuario/': [
        {
          text: 'Guia de uso',
          items: [
            { text: 'Instalação e atualizações', link: '/usuario/instalacao-e-atualizacoes' },
            { text: 'Backup e exclusão de dados', link: '/usuario/backup-e-exclusao' },
            { text: 'Remoção ou correção de relatos', link: '/usuario/remocao-e-correcao' },
          ],
        },
        {
          text: 'Privacidade',
          items: [
            { text: 'Para onde seus dados vão', link: '/privacidade/' },
            { text: 'Mapa de dados', link: '/privacidade/mapa-de-dados' },
          ],
        },
      ],
      '/dev/': [
        {
          text: 'Engenharia',
          items: [
            { text: 'Por onde começar', link: '/dev/' },
            { text: 'Arquitetura', link: '/dev/arquitetura' },
            { text: 'Módulos Rust e IPC', link: '/dev/modulos-rust-e-ipc' },
            { text: 'Scrapers e dados públicos', link: '/dev/scrapers-e-cdn' },
            { text: 'Builds e integridade', link: '/dev/cadeia-de-suprimentos' },
          ],
        },
        {
          text: 'Produto e contribuição',
          items: [
            { text: 'Produto', link: '/dev/produto' },
            { text: 'Design', link: '/dev/design' },
            { text: 'Como contribuir', link: '/dev/contribuindo' },
          ],
        },
        {
          text: 'Decisões de arquitetura',
          items: [
            { text: '001 — App local, sem servidor próprio', link: '/dev/adrs/001-local-first-sem-backend' },
            { text: '002 — Acesso mínimo ao Google Calendar', link: '/dev/adrs/002-escopo-minimo-google-calendar' },
            { text: '003 — Dados públicos em gh-pages', link: '/dev/adrs/003-dados-estaticos-em-gh-pages' },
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
      prev: 'Anterior',
      next: 'Próxima',
    },

    outline: {
      label: 'Nesta página',
    },

    darkModeSwitchLabel: 'Tema',
    lightModeSwitchTitle: 'Mudar para o modo claro',
    darkModeSwitchTitle: 'Mudar para o modo escuro',
    sidebarMenuLabel: 'Menu',
    returnToTopLabel: 'Voltar ao topo',
    langMenuLabel: 'Idioma',

    footer: {
      message: 'O Saruê é independente e não tem vínculo oficial com a UnB, o STI, o Cebraspe ou o SIGAA. Código aberto sob licença Apache-2.0.',
      copyright: '© 2026 Equipe Saruê',
    },
  },
});
