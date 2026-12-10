import type { StudentAcademicProfile } from '../domain/entities/academic-profile';

/**
 * Fixture de texto de histórico escolar para testes unitários e prévia sem dados pessoais.
 */
export const MOCK_HISTORICO_TEXT = `
Histórico Escolar - Emitido em: 08/10/2026 às 00:19
DEG - Decanato de Ensino de Graduação
SAA - Secretaria de Administração Acadêmica
Dados Pessoais
Dados do Vínculo do(a) Discente
ENGENHARIA DE COMPUTAÇÃO/CIC - BACHARELADO - DIURNO
Curso:
Currículo: 1741/1 - 2016.1
Ano / Período Letivo Inicial: 2022.1
Período Letivo Atual:

10
Prazo para Conclusão (Padrão / Máximo): 2026.2 / 2029.2
Status: ATIVO
Matrícula: 202000000
Nome: Discente Demonstração

Componentes Curriculares Cursados/Cursando
2022.1 ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES
08 APRCIC0004 90 90,0 MS
2022.1 INTRODUÇÃO À ENGENHARIA DE COMPUTAÇÃO
01 APRCIC0188 30 100,0 SS
2022.1 FISICA 1 EXPERIMENTAL
21 REPIFD0173 30 100,0 MI&
2022.1 CÁLCULO 1
06 REPMAT0025 90 100,0 MI&
2022.2 CÁLCULO 1
02 APRMAT0137 90 95,0 MS
2023.1 FISICA 1 EXPERIMENTAL
05 APRIFD0173 30 90,0 MM
2023.1 ESTRUTURAS DE DADOS
01 APRCIC0090 60 92,0 MM
2026.2 PROJETO INTEGRADOR
01 MATRCIC0099 60 100,0 -
`;

/**
 * Perfil acadêmico demonstrativo limpo para uso em testes e fallback fora do runtime desktop.
 */
export const DEMO_STUDENT_PROFILE: StudentAcademicProfile = {
  matricula: '202000000',
  studentName: 'Discente Demonstração',
  courseName: 'ENGENHARIA DE COMPUTAÇÃO',
  degree: 'BACHARELADO',
  shift: 'DIURNO',
  level: 'GRADUAÇÃO',
  admissionYear: '2022.1',
  curriculumCode: '1741/1',
  curriculumId: '354',
  completedDisciplines: [
    // 2022.1
    {
      code: 'CIC0004',
      name: 'ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES',
      workloadHours: 90,
      period: '2022.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0188',
      name: 'INTRODUÇÃO À ENGENHARIA DE COMPUTAÇÃO',
      workloadHours: 30,
      period: '2022.1',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'MAT0025',
      name: 'CÁLCULO 1',
      workloadHours: 90,
      period: '2022.1',
      grade: 'MM',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'MAT0031',
      name: 'INTRODUÇÃO À ÁLGEBRA LINEAR',
      workloadHours: 60,
      period: '2022.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    // 2022.2
    {
      code: 'MAT0026',
      name: 'CÁLCULO 2',
      workloadHours: 90,
      period: '2022.2',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'IFD0173',
      name: 'FÍSICA 1 EXPERIMENTAL',
      workloadHours: 30,
      period: '2022.2',
      grade: 'MM',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0090',
      name: 'ESTRUTURAS DE DADOS',
      workloadHours: 60,
      period: '2022.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    // 2023.1
    {
      code: 'IFD0171',
      name: 'FÍSICA 1',
      workloadHours: 60,
      period: '2023.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0093',
      name: 'LINGUAGENS DE PROGRAMAÇÃO',
      workloadHours: 60,
      period: '2023.1',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'MAT0027',
      name: 'CÁLCULO 3',
      workloadHours: 90,
      period: '2023.1',
      grade: 'MM',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'ENE0039',
      name: 'SISTEMAS DIGITAIS',
      workloadHours: 60,
      period: '2023.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    // 2023.2
    {
      code: 'CIC0104',
      name: 'SOFTWARE BÁSICO',
      workloadHours: 60,
      period: '2023.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0099',
      name: 'ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES',
      workloadHours: 60,
      period: '2023.2',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'EST0023',
      name: 'PROBABILIDADE E ESTATÍSTICA',
      workloadHours: 60,
      period: '2023.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    // 2024.1
    {
      code: 'CIC0105',
      name: 'ENGENHARIA DE SOFTWARE',
      workloadHours: 60,
      period: '2024.1',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0124',
      name: 'REDES DE COMPUTADORES',
      workloadHours: 60,
      period: '2024.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0108',
      name: 'SISTEMAS OPERACIONAIS',
      workloadHours: 60,
      period: '2024.1',
      grade: 'MM',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'IFD0175',
      name: 'FÍSICA 2',
      workloadHours: 60,
      period: '2024.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    // 2024.2
    {
      code: 'CIC0097',
      name: 'BANCOS DE DADOS',
      workloadHours: 60,
      period: '2024.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0169',
      name: 'PROGRAMAÇÃO CONCORRENTE',
      workloadHours: 60,
      period: '2024.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0199',
      name: 'TEORIA E APLICAÇÃO DE GRAFOS',
      workloadHours: 60,
      period: '2024.2',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0202',
      name: 'PROGRAMAÇÃO COMPETITIVA',
      workloadHours: 60,
      period: '2024.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    // Em andamento
    {
      code: 'CIC0226',
      name: 'PROJETO INTEGRADOR',
      workloadHours: 60,
      period: '2026.2',
      grade: '-',
      situation: 'MATR',
      isCompleted: false,
    },
  ],
  transcriptEntries: [
    // 2022.1
    {
      code: 'CIC0004',
      name: 'ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES',
      workloadHours: 90,
      period: '2022.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0188',
      name: 'INTRODUÇÃO À ENGENHARIA DE COMPUTAÇÃO',
      workloadHours: 30,
      period: '2022.1',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'MAT0025',
      name: 'CÁLCULO 1',
      workloadHours: 90,
      period: '2022.1',
      grade: 'MM',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'MAT0031',
      name: 'INTRODUÇÃO À ÁLGEBRA LINEAR',
      workloadHours: 60,
      period: '2022.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    // 2022.2 (com reprovação em Física 1 para ilustrar evolução)
    {
      code: 'MAT0026',
      name: 'CÁLCULO 2',
      workloadHours: 90,
      period: '2022.2',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'IFD0171',
      name: 'FÍSICA 1',
      workloadHours: 60,
      period: '2022.2',
      grade: 'MI',
      situation: 'REP',
      isCompleted: false,
    },
    {
      code: 'IFD0173',
      name: 'FÍSICA 1 EXPERIMENTAL',
      workloadHours: 30,
      period: '2022.2',
      grade: 'MM',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0090',
      name: 'ESTRUTURAS DE DADOS',
      workloadHours: 60,
      period: '2022.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    // 2023.1
    {
      code: 'IFD0171',
      name: 'FÍSICA 1',
      workloadHours: 60,
      period: '2023.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0093',
      name: 'LINGUAGENS DE PROGRAMAÇÃO',
      workloadHours: 60,
      period: '2023.1',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'MAT0027',
      name: 'CÁLCULO 3',
      workloadHours: 90,
      period: '2023.1',
      grade: 'MM',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'ENE0039',
      name: 'SISTEMAS DIGITAIS',
      workloadHours: 60,
      period: '2023.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    // 2023.2 (com trancamento de Física 2)
    {
      code: 'CIC0104',
      name: 'SOFTWARE BÁSICO',
      workloadHours: 60,
      period: '2023.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0099',
      name: 'ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES',
      workloadHours: 60,
      period: '2023.2',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'EST0023',
      name: 'PROBABILIDADE E ESTATÍSTICA',
      workloadHours: 60,
      period: '2023.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'IFD0175',
      name: 'FÍSICA 2',
      workloadHours: 60,
      period: '2023.2',
      grade: '-',
      situation: 'TR',
      isCompleted: false,
    },
    // 2024.1
    {
      code: 'CIC0105',
      name: 'ENGENHARIA DE SOFTWARE',
      workloadHours: 60,
      period: '2024.1',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0124',
      name: 'REDES DE COMPUTADORES',
      workloadHours: 60,
      period: '2024.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0108',
      name: 'SISTEMAS OPERACIONAIS',
      workloadHours: 60,
      period: '2024.1',
      grade: 'MM',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'IFD0175',
      name: 'FÍSICA 2',
      workloadHours: 60,
      period: '2024.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    // 2024.2
    {
      code: 'CIC0097',
      name: 'BANCOS DE DADOS',
      workloadHours: 60,
      period: '2024.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0169',
      name: 'PROGRAMAÇÃO CONCORRENTE',
      workloadHours: 60,
      period: '2024.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0199',
      name: 'TEORIA E APLICAÇÃO DE GRAFOS',
      workloadHours: 60,
      period: '2024.2',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    },
    {
      code: 'CIC0202',
      name: 'PROGRAMAÇÃO COMPETITIVA',
      workloadHours: 60,
      period: '2024.2',
      grade: 'SS',
      situation: 'APR',
      isCompleted: true,
    },
    // Em andamento
    {
      code: 'CIC0226',
      name: 'PROJETO INTEGRADOR',
      workloadHours: 60,
      period: '2026.2',
      grade: '-',
      situation: 'MATR',
      isCompleted: false,
    },
  ],
  trancadaEvents: [{ code: 'IFD0175', period: '2023.2' }],
  manualCompletedCodes: [],
  manualUncompletedCodes: [],
  updatedAt: new Date().toISOString(),
  ira: 4.21,
  mp: 4.15,
  chObrigatoriaPendente: 1050,
  chOptativaPendente: 240,
  chTotalCurriculo: 3600,
  chComplementarPendente: 60,
  percentualIntegralizado: 54.5,
  periodoLetivoAtual: 7,
  prazoConclusaoPadrao: '2026.2',
  prazoConclusaoMaximo: '2029.2',
};
