/**
 * Patch notes do Saruê UnB.
 *
 * Como publicar uma nova versão:
 *  1. Atualize `version` em `src-tauri/tauri.conf.json` e `package.json`.
 *  2. Adicione um objeto NO TOPO do array `PATCH_NOTES` com a mesma versão.
 *
 * A entrada cuja `version` for igual à versão instalada do app recebe o selo
 * "Atual" automaticamente — nada mais precisa ser alterado.
 */

export interface PatchNotesEntry {
  /** Versão no formato semver, ex.: "0.1.0" — igual à versão do release. */
  version: string;
  /** Data de publicação, exibida como texto livre. */
  date: string;
  /** Título curto da versão. */
  title: string;
  /** Lista de novidades, melhorias e correções. */
  items: string[];
}

export const PATCH_NOTES: PatchNotesEntry[] = [
  {
    version: "0.7.2",
    date: "11/12/2026",
    title: "Docentes Muito Mais Rápido e Downloads Diretos no Android",
    items: [
      "Docentes: página carrega muito mais rápido.",
      "Documentos: histórico e carteirinha são salvos direto na pasta Downloads no Android, sem abrir a tela de compartilhamento.",
    ],
  },
  {
    version: "0.7.1",
    date: "11/12/2026",
    title: "Hotfix: Google Agenda Mais Estável e Ajustes no Montar Grade",
    items: [
      "Google Agenda: nova tentativa automática com backoff quando o Google limita as requisições, evitando falha na primeira sincronização.",
      "Montar Grade: ajustes visuais nos painéis de seleção de curso, departamento e grade montada.",
      "Android: campos de texto redimensionam a tela corretamente com o teclado aberto.",
    ],
  },
  {
    version: "0.7.0",
    date: "10/12/2026",
    title: "Google Agenda, Avaliação Institucional e Fluxograma Aprimorado+",
    items: [
      "Sincronização com Google Agenda: conecte sua conta e mantenha seus prazos e agendas em dia.",
      "Avaliação Institucional: responda às avaliações do SIGAA direto pelo app, com lembrete na hora certa.",
      "Disciplinas: visualize o desempenho geral e de semestres anteriores.",
      "Disciplinas: plano de ensino.",
      "Meu Curso: novos cards com integralização detalhada por categoria e prazo de conclusão (obrigado @marqueswill).",
      "Meu Curso: possibilidade de baixar histórico acadêmico, carteirinha e diploma direto pelo app.",
      "Fluxograma interativo: co-requisitos agrupados e novas formas de visualização.",
      "Fluxograma interativo: exportação do mapa em PNG e arcos de salto nas setas de pré-requisitos.",
      "Feed: corpo das postagens exibido direto na lista.",
      "Catálogo de Docentes: acesso aos perfis SIGAA e Lattes de cada professor.",
      "RU: compartilhar o cardápio do dia.",
      "Correção do bug de não detectar fim de sessão no Teams.",
      "Correções de diversos bugs e melhorias visuais.",
    ],
  },
  {
    version: "0.6.0",
    date: "05/12/2026",
    title: "Montar Grade 2.0, Resumo do Semestre e Fluxograma Aprimorado",
    items: [
      "Montar Grade totalmente reformulado: abas para a grade atual e a grade que está sendo montada.",
      "Fluxograma do Curso reformulado: organizado por semestres e com setas de pré-requisitos (obrigado @marqueswill).",
      "Solver de grade com turmas fixas e bloqueios de horário, respeitando suas restrições.",
      "Dashboard: novo card de resumo do semestre.",
      "Sincronização com vault local: seus dados ficam protegidos e em sincronia.",
      "Sincronização no mobile com indicador de progresso contínuo.",
      "Feed: seleção em lote de itens sem salto de layout.",
      "Turmas não associadas ficam em fila para associação posterior.",
      "Novos selects inline e bottom sheets no mobile para uma navegação mais fluida.",
      "Android: ícone do mascote nas notificações e controle de permissões otimizado.",
      "Correção da seleção de texto no modo escuro.",
    ],
  },
  {
    version: "0.5.3",
    date: "28/11/2026",
    title: "Importação de Histórico em PDF, Exportar Dados e Muitas Correções",
    items: [
      "Importação do histórico acadêmico em PDF, sem precisar de login no SIGAA.",
      "Novo onboarding em 2 passos: conecte suas contas ou envie o PDF do histórico.",
      "Exportar e importar dados do app, funciona entre platformas.",
      "Mensagens de erro muito mais claras e amigáveis em toda a interface, com distinção entre falha de conexão e de autenticação.",
      "Android: correção da sincronização desnecessária ao reabrir o app pelo multitarefas.",
      "Android: tapbar corrigida em dispositivos com navegação por botões.",
      "Correções nas notificações do RU e no scraping das disciplinas do próximo semestre.",
      "Correção do pacote Linux (.deb) sem licença e autor declarados.",
      "Seção de contribuidores redesenhada.",
    ],
  },
  {
    version: "0.5.2",
    date: "25/11/2026",
    title: "Saldo do RU e Mais Estabilidade",
    items: [
      "Saldo e extrato do RU agora na tela do Cardápio.",
      "Android: atualização do app direto pelo APK oficial publicado no GitHub.",
      "Sincronização: aviso claro quando a internet está muito lenta.",
      "SIGAA: nova tentativa automática de login e correções na leitura de faltas.",
      "Quando chegar no final do semestre, desativa automaticamente as notificações do RU, sendo possível ativar manualmente.",
      "Calculadora de Notas: layout melhorado.",
    ],
  },
  {
    version: "0.5.1",
    date: "22/11/2026",
    title: "Hotfix: Carregamento do Cardápio do RU",
    items: [
      "Correção no carregamento do cardápio do RU pelo CDN no Android e Desktop.",
    ],
  },
  {
    version: "0.5.0",
    date: "22/11/2026",
    title: "Saruê no Android, RU Completo e Muito Mais Rápido",
    items: [
      "Suporte completo a Android: interface adaptada para o celular, com barra de navegação inferior, folhas deslizantes e gestos.",
      "Novo módulo do RU: cardápio diário com seletor de data e extrato do saldo.",
      "Carteirinha oficial do SIGAA de fácil acesso no app Android.",
      "Telas de Calendário, Fluxograma e IRA aprimoradas.",
      "Notificações: novas opções de configuração, incluindo avisos de prazos e cardápio do dia.",
      "Desempenho: inicialização mais rápida, troca de abas instantânea sem recarregar e uso otimizado de memória.",
      "Melhorias visuais: toasts com barra de progresso, blocos de ícone padronizados e design consistente em todo o app.",
      "Adicionado processo de builds de preview no desenvolvimento.",
      "Correção na exportação de PNG da grade horária, que podia sair em branco no modo escuro.",
      "Correção de instalador no macOS exigir configuração via terminal.",
    ],
  },
  {
    version: "0.4.0",
    date: "09/11/2026",
    title: "Nova Tela de Calendário e Gerenciamento de Notas e Faltas",
    items: [
      "Nova tela de Calendário (obrigado @MauroSon).",
      "Gerenciamento de notas e faltas de disciplinas (obrigado @MauroSon).",
      "Melhorias de interface e usabilidade nas telas Montar Grade e Calcular IRA",
      "Mais estabilidade na integração com Microsoft Teams",
      "Resolução de diversos bugs",
      "Extra: criação do perfil oficial do Instagram, @sarueapp",
    ],
  },
  {
    version: "0.3.5",
    date: "06/11/2026",
    title: "Badges no Ícone e Atualizador",
    items: [
      "Notificações no ícone: contador de pendências no ícone do aplicativo (Dock e barra de tarefas) enquanto estiver aberto.",
      "Correção no processo de atualização e reinicialização automática no Windows e macOS.",
      "Documentação e guias de contribuição aprimorados.",
    ],
  },
  {
    version: "0.3.4",
    date: "05/11/2026",
    title: "Redesenho de Avaliações e Correções no Windows",
    items: [
      "Catálogo de Docentes mais neutra: foco nos relatos da comunidade e taxa de recomendação, evitando enviesar por notas numéricas isoladas.",
      "Correção no empacotamento Windows para resolução de falha de conexão.",
    ],
  },
  {
    version: "0.3.3",
    date: "03/11/2026",
    title: "Compatibilidade com a Microsoft Store e Privacidade",
    items: [
      "Suporte à distribuição pela Microsoft Store.",
      "Publicação da Política de Privacidade oficial detalhando a arquitetura local-first e cofre criptográfico.",
      "Melhorias e ajustes no fluxo de compilação e empacotamento para Windows.",
    ],
  },
  {
    version: "0.3.2",
    date: "31/10/2026",
    title: "Otimização de Espaço, Performance e Sincronização",
    items: [
      "Aplicativo 45% mais leve: download mais rápido e menos espaço ocupado no computador.",
      "Sincronização mais rápida: scraping otimizado com cache de sessão no SIGAA e paralelização no Aprender3.",
      "Meu Curso: cálculo dinâmico da porcentagem de integralização mais realista, simulação de matrizes e outros cursos.",
      "Banco de dados: migrações nativas no SQLite.",
      "Agora é possível acessar Meu Curso sem login escolhendo curso e matriz manualmente",
    ],
  },
  {
    version: "0.3.1",
    date: "29/10/2026",
    title: "Correções na Tela Meu Curso e no Scraping de Cursos",
    items: [
      "Correção de erro da tela Meu Curso não funcionar offline.",
      "Seleção manual de matriz curricular preservada sem ser sobrescrita na sincronização.",
      "Correção de erro do sistema não identificar corretamente cursos iguais com turnos distintos (obrigado @MauroSon).",
      "Proteção contra falhas ou emissão incompleta do histórico do SIGAA.",
    ],
  },
  {
    version: "0.3.0",
    date: "28/10/2026",
    title: "Avaliação de Professores, Modo Escuro e Acessibilidade",
    items: [
      "Avaliação de Professores: notas e relatos via planilha pública da comunidade (obrigado @MauroSon).",
      "Modo escuro em toda a interface.",
      "Envio de feedback e reporte de bugs diretamente pelo app.",
      "Opção de manter o app aberto em segundo plano na bandeja.",
      "Configurações: interface aprimorada, mais amigável e intuitiva.",
      "Feed aprimorado com seleção múltipla de itens.",
      "Tela de carregamento com esqueleto visual da plataforma.",
      "Opções de acessibilidade (redução de animações e escala da interface).",
      "Nova seção de contribuidores em Configurações.",
    ],
  },
  {
    version: "0.2.2",
    date: "22/10/2026",
    title: "Hotfix: Estabilidade Gerais",
    items: [
      "Calculadora de IRA: correção de travamento ao exibir cenários simulados na plataforma Windows.",
      "Adição de nova tela de error.",
    ],
  },
  {
    version: "0.2.1",
    date: "22/10/2026",
    title: "Segurança do Cofre, Correções no IRA e Atualizador Integrado",
    items: [
      "Atualizações automáticas: verificação em segundo plano ao sincronizar com indicador visual na barra lateral.",
      "Cofre seguro resiliente: migração protegida com backup atômico e prevenção de perda de dados.",
      "Calculadora de IRA corrigida: separação precisa de créditos reais e cálculo ponderado oficial (CEG 0001/2020).",
      "Projeções futuras: indexação progressiva de semestres simulados para estimativas confiáveis.",
      "Efeitos sonoros de clique opcional",
    ],
  },
  {
    version: "0.2.0",
    date: "21/10/2026",
    title: "Gerenciamento de Currículo e Grades por Semestre",
    items: [
      "Editor de currículo: adicione, edite ou busque disciplinas no catálogo da UnB.",
      "Optativas de interesse destacadas em lilás tanto na lista quanto no mapa.",
      "Envio direto de disciplinas do currículo para o Montar Grade.",
      "Grades salvas de forma independente para cada semestre.",
      "Inicialização automática com o sistema nas Configurações.",
      "Alerta de última semana para trancamento parcial e geral.",
      "Notas de matérias equivalentes visíveis diretamente no fluxograma.",
    ],
  },
  {
    version: "0.1.1",
    date: "21/10/2026",
    title: "Melhorias de UI, UX e estabilidade",
    items: [
      "Feed: ordenação corrigida com itens recentes primeiro.",
      "Disciplinas: cabeçalho padronizado e carregamento com skeleton.",
      "Configurações: tecla Enter para salvar credenciais.",
      "Teams: login concentrado nas Configurações.",
      "Aprender 3: ignora automaticamente turmas institucionais.",
      "Notificação toast ao concluir sincronização.",
      "Windows: correções em links externos e campos de senha.",
    ],
  },
  {
    version: "0.1.0",
    date: "19/10/2026",
    title: "Lançamento inicial",
    items: [
      "Cofre seguro local para SIGAA, Aprender 3 e Teams.",
      "Feed integrado de avisos, tarefas e prazos.",
      "Montador de Grade com resolução de conflitos e exportação PNG.",
      "Meu Curso: fluxograma interativo, pré-requisitos e histórico.",
      "Calculadora de IRA com simulação de notas futuras.",
      "Sincronização sob demanda e atualizador integrado.",
    ],
  },
];
