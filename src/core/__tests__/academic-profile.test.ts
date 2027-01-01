import { describe, it, expect, beforeEach } from 'vitest';
import {
  ParseHistoricoUseCase,
  GetFlowchartUseCase,
  formatElectiveGroupName,
  isDisciplineDiscontinued,
  ManageAcademicProfileUseCase,
  hasImportedTranscriptProfile,
  resolveCurriculumByAdmissionYear,
  type StudentAcademicProfile,
  type CurriculumStructure,
} from '@/core';
import { InMemoryAcademicProfileRepository } from '../infrastructure/in-memory-academic-profile.repo';
import { mapCurriculumStructureDto } from '../infrastructure/mappers/curriculum.mapper';
import { normalizeCurriculumStructure } from '../infrastructure/persistence-codec';
import { computeFlowchartLayout } from '../../components/my-course/flowchart-layout';

const MOCK_HISTORICO_TEXT = `
Histórico Escolar - Emitido em: 08/10/2026 às 00:19
DEG - Decanato de Ensino de Graduação
SAA - Secretaria de Administração Acadêmica
Dados Pessoais
Dados do Vínculo do(a) Discente
ENGENHARIA DE COMPUTAÇÃO/CIC - BACHARELADO - DIURNO
Curso:
Currículo: 1741/1 - 2016.1
Ano / Período Letivo Inicial: 2022.1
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

const MOCK_CURRICULUM: CurriculumStructure = {
  id: '19821268',
  courseId: '414610',
  courseName: 'ENGENHARIA DE COMPUTAÇÃO',
  code: '1741/3',
  status: 'Ativa',
  totalHours: 3600,
  mandatoryDisciplines: [
    {
      code: 'CIC0004',
      name: 'ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES',
      workloadHours: 90,
      level: 1,
      nature: 'Obrigatória',
      prerequisites: [],
      equivalences: ['CIC0088'],
    },
    {
      code: 'MAT0025',
      name: 'CÁLCULO 1',
      workloadHours: 90,
      level: 1,
      nature: 'Obrigatória',
      prerequisites: [],
      equivalences: ['MAT0137'],
    },
    {
      code: 'IFD0173',
      name: 'FISICA 1 EXPERIMENTAL',
      workloadHours: 30,
      level: 1,
      nature: 'Obrigatória',
      prerequisites: [],
      equivalences: [],
    },
    {
      code: 'CIC0090',
      name: 'ESTRUTURAS DE DADOS',
      workloadHours: 60,
      level: 2,
      nature: 'Obrigatória',
      prerequisites: ['CIC0004'],
      equivalences: [],
    },
    {
      code: 'MAT0026',
      name: 'CÁLCULO 2',
      workloadHours: 90,
      level: 2,
      nature: 'Obrigatória',
      prerequisites: ['MAT0025'],
      equivalences: [],
    },
    {
      code: 'CIC0099',
      name: 'ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES',
      workloadHours: 60,
      level: 3,
      nature: 'Obrigatória',
      prerequisites: ['CIC0090'],
      equivalences: [],
    },
    {
      code: 'CIC0104',
      name: 'SISTEMAS OPERACIONAIS',
      workloadHours: 60,
      level: 4,
      nature: 'Obrigatória',
      prerequisites: ['CIC0099'],
      equivalences: [],
    },
  ],
  electiveDisciplines: [],
  complementaryDisciplines: [],
};

describe('Meu Curso - Casos de Uso e Domínio', () => {
  describe('ParseHistoricoUseCase', () => {
    const parseUseCase = new ParseHistoricoUseCase();

    it('deve extrair metadados e disciplinas do texto do histórico oficial da UnB', async () => {
      const result = await parseUseCase.execute({
        rawText: MOCK_HISTORICO_TEXT,
        curriculaCatalog: [MOCK_CURRICULUM],
      });

      expect(result.profile.matricula).toBe('202000000');
      expect(result.profile.studentName).toContain('Demonstração');
      expect(result.profile.courseName).toBe('ENGENHARIA DE COMPUTAÇÃO');
      expect(result.profile.admissionYear).toBe('2022.1');
      expect(result.profile.curriculumCode).toBe('1741/1');

      // Verifica correspondência de matriz curricular pelo prefixo 1741
      expect(result.matchedCurriculum).toBeDefined();
      expect(result.matchedCurriculum?.id).toBe(MOCK_CURRICULUM.id);

      // Verifica lista de disciplinas cursadas
      const completedCodes = result.profile.completedDisciplines.filter((d) => d.isCompleted).map((d) => d.code);
      expect(completedCodes).toContain('CIC0004'); // Aprovado
      expect(completedCodes).toContain('MAT0137'); // Aprovado
      expect(completedCodes).toContain('IFD0173'); // Reprovado primeiro, depois aprovado
      expect(completedCodes).toContain('CIC0090'); // Aprovado

      // CIC0099 deve constar como matriculada (MATR), não concluída, com turma 01
      const matriculada = result.profile.completedDisciplines.find((d) => d.code === 'CIC0099');
      expect(matriculada).toBeDefined();
      expect(matriculada?.situation).toBe('MATR');
      expect(matriculada?.isCompleted).toBe(false);
      expect(matriculada?.classCode).toBe('01');
    });

    it('deve priorizar situação MATR sobre reprovação ou trancamento anterior (REP/TR)', async () => {
      const historicoComRepEMatr = `
Histórico Escolar
Matrícula: 202000000
Nome: Aluno Teste
Curso: ENGENHARIA DE COMPUTAÇÃO
Ano / Período Letivo Inicial: 2022.1
Currículo: 1741/1
2024.1 CÁLCULO 1
06 REPMAT0025 90 100,0 MI&
2026.2 CÁLCULO 1
01 MATR MAT0025 90 - -
`;
      const result = await parseUseCase.execute({
        rawText: historicoComRepEMatr,
        curriculaCatalog: [MOCK_CURRICULUM],
      });

      const mat0025 = result.profile.completedDisciplines.find((d) => d.code === 'MAT0025');
      expect(mat0025).toBeDefined();
      expect(mat0025?.situation).toBe('MATR');
      expect(mat0025?.isCompleted).toBe(false);
    });

    it('deve casar a matriz do turno do discente quando o curso existe em diurno e noturno', async () => {
      // Farmácia real: curso homônimo com matrizes distintas por turno
      // (7013 diurno, 7609 noturno). Sem pista de turno, o nome casa com as
      // duas e o app escolhia a errada — o turno do histórico desempata.
      const historicoFarmacia = `
Histórico Escolar
Matrícula: 202000000
Nome: Discente Demonstração
FARMÁCIA/CBC - BACHARELADO - NOTURNO
Curso:

Componentes Curriculares Cursados/Cursando
2023.1 FARMACOLOGIA APLICADA
01 APRFAR0101 60 90,0 MS
`;
      const matrizDiurna: CurriculumStructure = {
        id: '15687684',
        courseId: '414906',
        courseName: 'FARMÁCIA',
        code: '7013/2',
        createdYear: '2024',
        status: 'Ativa',
        shift: 'Matutino e Vespertino',
        totalHours: 3675,
        mandatoryDisciplines: [],
        electiveDisciplines: [],
        complementaryDisciplines: [],
      };
      const matrizNoturna: CurriculumStructure = {
        id: '2071865',
        courseId: '414287',
        courseName: 'FARMÁCIA',
        code: '7609/2',
        createdYear: '2018',
        status: 'Ativa',
        shift: 'Noturno',
        totalHours: 3210,
        mandatoryDisciplines: [],
        electiveDisciplines: [],
        complementaryDisciplines: [],
      };

      const noturno = await parseUseCase.execute({
        rawText: historicoFarmacia,
        curriculaCatalog: [matrizDiurna, matrizNoturna],
      });
      expect(noturno.profile.shift).toBe('NOTURNO');
      expect(noturno.matchedCurriculum?.id).toBe('2071865');

      // Token compacto do portal do discente (ex.: "MT") também desempata
      const diurno = await parseUseCase.execute({
        rawText: historicoFarmacia.replace('NOTURNO', 'DIURNO'),
        defaultProfile: { shift: 'MT' },
        curriculaCatalog: [matrizDiurna, matrizNoturna],
      });
      expect(diurno.profile.shift).toBe('DIURNO');
      expect(diurno.matchedCurriculum?.id).toBe('15687684');
    });

    it('deve extrair o período letivo atual e os prazos de conclusão (padrão e máximo)', async () => {
      const comLayout = `
Ano / Período Letivo Inicial:          2022.1                 Perfil Inicial: 0
Período Letivo Atual:                  10                     Prazo para Conclusão (Padrão / Máximo): 2027.2 / 2031.1
Suspensões:                            Nenhum
`;
      const semLayout = `
Período Letivo Atual:

10

Perfil Inicial: 0
Prazo para Conclusão (Padrão / Máximo): 2027.2 / 2031.1
`;
      // Formato do unpdf (navegador): rótulos num bloco, valores em outro
      const unpdf = `
Dados do Vínculo do(a) Discente
ENGENHARIA DE COMPUTAÇÃO/CIC - BACHARELADO - DIURNO
2027.2 / 2031.1
-
Curso:
Currículo:
Ano / Período Letivo Inicial:
Forma de Ingresso:
Prazo para Conclusão (Padrão / Máximo):
Ano/Período de Integralização:
1741/1 - 2016.1
Status: ATIVO
Período Letivo Atual:
Prorrogações:
Ano/Período Letivo de Saída:
Tipo Saída:
Data da Colação de Grau: -
Perfil Inicial: 0
10
-
-
Matrícula: 202000000
Componentes Curriculares Cursados/Cursando
`;
      for (const rawText of [comLayout, semLayout, unpdf]) {
        const { profile } = await parseUseCase.execute({ rawText, curriculaCatalog: [] });
        expect(profile.periodoLetivoAtual).toBe(10);
        expect(profile.prazoConclusaoPadrao).toBe('2027.2');
        expect(profile.prazoConclusaoMaximo).toBe('2031.1');
      }

      // Par AAAA.P / AAAA.P sem o rótulo de prazo no cabeçalho não vira prazo
      const semRotulo = await parseUseCase.execute({
        rawText: unpdf.replace('Prazo para Conclusão (Padrão / Máximo):\n', ''),
        curriculaCatalog: [],
      });
      expect(semRotulo.profile.prazoConclusaoPadrao).toBeUndefined();
      expect(semRotulo.profile.prazoConclusaoMaximo).toBeUndefined();

      const semDados = await parseUseCase.execute({
        rawText: MOCK_HISTORICO_TEXT,
        defaultProfile: { periodoLetivoAtual: 4, prazoConclusaoPadrao: '2027.1', prazoConclusaoMaximo: '2030.1' },
        curriculaCatalog: [],
      });
      expect(semDados.profile.periodoLetivoAtual).toBe(4);
      expect(semDados.profile.prazoConclusaoPadrao).toBe('2027.1');
      expect(semDados.profile.prazoConclusaoMaximo).toBe('2030.1');
    });

    it('deve capturar disciplinas MATR com variações de espaço e traços', async () => {
      const historicoComVariacoes = `
Histórico Escolar
Matrícula: 202000000
Curso: ENGENHARIA DE COMPUTAÇÃO
2026.2 PROJETO INTEGRADOR
01 MATRCIC0099 60 100,0 -
2026.2 TÓPICOS EM ENGENHARIA
02 MATR CIC0105 60 -- -
2026.2 ESTÁGIO SUPERVISIONADO
CIC0291 ESTÁGIO 120 MATRICULADO
`;
      const result = await parseUseCase.execute({
        rawText: historicoComVariacoes,
        curriculaCatalog: [MOCK_CURRICULUM],
      });

      const cic0099 = result.profile.completedDisciplines.find((d) => d.code === 'CIC0099');
      const cic0105 = result.profile.completedDisciplines.find((d) => d.code === 'CIC0105');
      const cic0291 = result.profile.completedDisciplines.find((d) => d.code === 'CIC0291');

      expect(cic0099?.situation).toBe('MATR');
      expect(cic0105?.situation).toBe('MATR');
      expect(cic0291?.situation).toBe('MATR');
    });

    it('deve extrair o nome da disciplina a partir da linha de período que antecede o código compactado', async () => {
      const historicoComNome = `
Histórico Escolar
Matrícula: 202000000
Curso: ENGENHARIA DE COMPUTAÇÃO
Currículo: 1741/1
2026.2 SINAIS E SISTEMAS EM TEMPO CONTÍNUO
01 MATRENE0067 60 100,0 -
`;
      const result = await parseUseCase.execute({
        rawText: historicoComNome,
        curriculaCatalog: [MOCK_CURRICULUM],
      });

      const ene0067 = result.profile.completedDisciplines.find((d) => d.code === 'ENE0067');
      expect(ene0067).toBeDefined();
      expect(ene0067?.situation).toBe('MATR');
      expect(ene0067?.name).toBe('SINAIS E SISTEMAS EM TEMPO CONTÍNUO');
    });

    it('deve resolver o nome da disciplina a partir de outras matrizes do catálogo se a linha não trouxer o nome', async () => {
      const outraMatrizComEne: CurriculumStructure = {
        id: '19804668',
        courseId: '6335',
        courseName: 'ENGENHARIA ELÉTRICA',
        code: '6335/3',
        status: 'Ativa',
        mandatoryDisciplines: [
          {
            code: 'ENE0067',
            name: 'SINAIS E SISTEMAS EM TEMPO CONTÍNUO',
            workloadHours: 60,
            nature: 'Obrigatória',
            prerequisites: [],
            equivalences: [],
          },
        ],
        electiveDisciplines: [],
        complementaryDisciplines: [],
      };

      const historicoCompactoSemNome = `
Histórico Escolar
Matrícula: 202000000
Curso: ENGENHARIA DE COMPUTAÇÃO
Currículo: 1741/1
01 MATRENE0067 60 100,0 -
`;
      const result = await parseUseCase.execute({
        rawText: historicoCompactoSemNome,
        curriculaCatalog: [MOCK_CURRICULUM, outraMatrizComEne],
      });

      const ene0067 = result.profile.completedDisciplines.find((d) => d.code === 'ENE0067');
      expect(ene0067).toBeDefined();
      expect(ene0067?.situation).toBe('MATR');
      expect(ene0067?.name).toBe('SINAIS E SISTEMAS EM TEMPO CONTÍNUO');
    });

    it('deve extrair o CPF como 11 dígitos limpos do texto do histórico escolar para o QR Code da BCE', async () => {
      const historicoComCpf = `
Histórico Escolar
Dados Pessoais
Nome: ESTUDANTE TESTE UNB
CPF: 123.456.789-01 Nacionalidade: Brasileira
Matrícula: 241000001
Curso: ENGENHARIA DE COMPUTAÇÃO
Currículo: 1741/1
`;
      const result = await parseUseCase.execute({
        rawText: historicoComCpf,
        curriculaCatalog: [MOCK_CURRICULUM],
      });

      expect(result.profile.cpf).toBe('12345678901');
    });

    it('deve capturar disciplinas aproveitadas com situação CUMP e turma -- no formato compacto do SIGAA', async () => {
      const historicoComCump = `
Histórico Escolar
Matrícula: 221020904
Curso: ENGENHARIA DE COMPUTAÇÃO
Currículo: 1741/1
Componentes Curriculares Cursados/Cursando
2024.2 INGLÊS INSTRUMENTAL 2 -- CUMPLET0162 60 -- -#
2024.2 INGLES: EXPRESSAO ORAL 1 -- CUMPLET0245 60 -- -#
2024.2 INGLÊS INSTRUMENTAL 1 -- CUMPLET0331 60 -- -#
`;
      const result = await parseUseCase.execute({
        rawText: historicoComCump,
        curriculaCatalog: [MOCK_CURRICULUM],
      });

      const let0162 = result.profile.completedDisciplines.find((d) => d.code === 'LET0162');
      const let0245 = result.profile.completedDisciplines.find((d) => d.code === 'LET0245');
      const let0331 = result.profile.completedDisciplines.find((d) => d.code === 'LET0331');

      expect(let0162).toMatchObject({
        code: 'LET0162',
        name: 'INGLÊS INSTRUMENTAL 2',
        workloadHours: 60,
        situation: 'DISP',
        isCompleted: true,
        period: '2024.2',
      });
      expect(let0245).toMatchObject({
        code: 'LET0245',
        name: 'INGLES: EXPRESSAO ORAL 1',
        workloadHours: 60,
        situation: 'DISP',
        isCompleted: true,
        period: '2024.2',
      });
      expect(let0331).toMatchObject({
        code: 'LET0331',
        name: 'INGLÊS INSTRUMENTAL 1',
        workloadHours: 60,
        situation: 'DISP',
        isCompleted: true,
        period: '2024.2',
      });
    });
  });

  describe('GetFlowchartUseCase', () => {
    const flowchartUseCase = new GetFlowchartUseCase();

    it('deve calcular corretamente status, equivalências, pré-requisitos e métricas', () => {
      const profile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'CIC0004', name: 'APC', workloadHours: 90, grade: 'MS', situation: 'APR', isCompleted: true },
          { code: 'MAT0137', name: 'Cálculo 1 Equiv', workloadHours: 90, grade: 'MS', situation: 'APR', isCompleted: true },
          { code: 'IFD0173', name: 'Fis Exp 1', workloadHours: 30, grade: 'MM', situation: 'APR', isCompleted: true },
          { code: 'CIC0090', name: 'ED', workloadHours: 60, grade: 'MM', situation: 'APR', isCompleted: true },
          { code: 'CIC0099', name: 'OAC', workloadHours: 60, situation: 'MATR', isCompleted: false },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = flowchartUseCase.execute(MOCK_CURRICULUM, profile);

      // Semestres organizados
      expect(flowchart.semesters.length).toBeGreaterThanOrEqual(4);
      expect(flowchart.semesters[0].level).toBe(1);

      // CIC0004 e IFD0173 concluídas
      const s1 = flowchart.semesters[0].disciplines;
      const cic0004 = s1.find((d) => d.code === 'CIC0004');
      expect(cic0004?.status).toBe('completed');

      // MAT0025 foi cumprido via equivalência MAT0137
      const mat0025 = s1.find((d) => d.code === 'MAT0025');
      expect(mat0025?.status).toBe('completed');

      // Semestre 2: MAT0026 desbloqueado (Cálculo 1 feito) -> status 'available'
      const s2 = flowchart.semesters[1].disciplines;
      const mat0026 = s2.find((d) => d.code === 'MAT0026');
      expect(mat0026?.status).toBe('available');

      // CIC0099 está em andamento (in_progress)
      const s3 = flowchart.semesters[2].disciplines;
      const cic0099 = s3.find((d) => d.code === 'CIC0099');
      expect(cic0099?.status).toBe('in_progress');

      // Semestre 4: CIC0104 depende de CIC0099 que ainda não foi concluída -> status 'locked'
      const s4 = flowchart.semesters[3].disciplines;
      const cic0104 = s4.find((d) => d.code === 'CIC0104');
      expect(cic0104?.status).toBe('locked');
      expect(cic0104?.missingPrerequisites.length).toBeGreaterThan(0);

      // Métricas
      expect(flowchart.metrics.completedMandatoryDisciplines).toBe(4); // CIC0004, MAT0025, IFD0173, CIC0090
      expect(flowchart.metrics.inProgressCount).toBe(1); // CIC0099
      expect(flowchart.metrics.availableCount).toBe(1); // MAT0026

      // Totais por categoria: sem complementar, optativa = total - obrigatória
      const m = flowchart.metrics;
      expect(m.chComplementarTotal).toBe(0);
      expect(m.chOptativaTotal).toBe(3600 - (m.chObrigatoriaTotal ?? 0));
    });

    it('não conta MATR fantasma de código já lançado no mesmo período como cursando', () => {
      // Quirk do SIGAA: a linha de matrícula (MATR) permanece na seção Cursando
      // mesmo depois da nota final (APR) aparecer no histórico.
      const profile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'CIC0099', name: 'OAC', workloadHours: 60, period: '2026.2', grade: 'MM', situation: 'APR', isCompleted: true },
          { code: 'CIC0099', name: 'OAC', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
          { code: 'CIC0123', name: 'IA', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = flowchartUseCase.execute(MOCK_CURRICULUM, profile);

      expect(flowchart.metrics.inProgressCount).toBe(1); // só IA; OAC já lançada
      expect(
        flowchart.inProgressDisciplines?.map((d) => d.code),
      ).toEqual(['CIC0123']);
    });

    it('deve expor totais exigidos por categoria com carga complementar e optativa mínima', () => {
      const profile: StudentAcademicProfile = {
        matricula: '',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = flowchartUseCase.execute(
        { ...MOCK_CURRICULUM, minElectiveHours: 480, minComplementaryHours: 120 },
        profile,
      );

      expect(flowchart.metrics.chOptativaTotal).toBe(480);
      expect(flowchart.metrics.chComplementarTotal).toBe(120);
      expect(flowchart.metrics.chComplementarPendente).toBe(120);
    });

    it('deve separar optativas da matriz de módulo livre e só contar as optativas', () => {
      const profile: StudentAcademicProfile = {
        matricula: '',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'CIC0201', name: 'Optativa X', workloadHours: 60, grade: 'MS', situation: 'APR', isCompleted: true },
          { code: 'LET0001', name: 'Livre Y', workloadHours: 60, grade: 'SS', situation: 'APR', isCompleted: true },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = flowchartUseCase.execute(
        {
          ...MOCK_CURRICULUM,
          minElectiveHours: 480,
          electiveDisciplines: [
            { code: 'CIC0201', name: 'OPTATIVA X', workloadHours: 60, nature: 'Optativa', prerequisites: [], equivalences: [] },
          ],
        },
        profile,
      );

      const byCode = Object.fromEntries(
        flowchart.electiveCompletedDisciplines.map((d) => [d.code, d.category]),
      );
      expect(byCode).toEqual({ CIC0201: 'optativa', LET0001: 'modulo_livre' });
      expect(flowchart.metrics.chOptativaPendente).toBe(420);
    });

    it('deve liberar disciplina quando pelo menos um pré-requisito com OU for satisfeito', () => {
      const curriculumComOu: CurriculumStructure = {
        ...MOCK_CURRICULUM,
        mandatoryDisciplines: [
          {
            code: 'ADM0192',
            name: 'MÉTODOS QUANTITATIVOS',
            workloadHours: 60,
            level: 2,
            nature: 'Obrigatória',
            prerequisitesRaw: '( ( MAT0025 ) OU ( MAT0022 ) )',
            prerequisites: ['MAT0025', 'MAT0022'],
            equivalences: [],
          },
        ],
      };

      // Discente cursou apenas MAT0022 (MAT0025 não cursado)
      const profile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ADM',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'MAT0022', name: 'Cálculo 1 Alternativo', workloadHours: 90, grade: 'MM', situation: 'APR', isCompleted: true },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = flowchartUseCase.execute(curriculumComOu, profile);
      const adm = flowchart.semesters[0].disciplines.find((d) => d.code === 'ADM0192');

      // Com OU, ter feito MAT0022 é suficiente para liberar ADM0192!
      expect(adm?.status).toBe('available');
      expect(adm?.missingPrerequisites).toEqual([]);
    });

    it('deve bloquear disciplina e listar opções quando nenhum pré-requisito com OU for satisfeito', () => {
      const curriculumComOu: CurriculumStructure = {
        ...MOCK_CURRICULUM,
        mandatoryDisciplines: [
          {
            code: 'ADM0192',
            name: 'MÉTODOS QUANTITATIVOS',
            workloadHours: 60,
            level: 2,
            nature: 'Obrigatória',
            prerequisitesRaw: '( ( MAT0025 ) OU ( MAT0022 ) )',
            prerequisites: ['MAT0025', 'MAT0022'],
            equivalences: [],
          },
        ],
      };

      const profileVazio: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ADM',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = flowchartUseCase.execute(curriculumComOu, profileVazio);
      const adm = flowchart.semesters[0].disciplines.find((d) => d.code === 'ADM0192');

      expect(adm?.status).toBe('locked');
      expect(adm?.missingPrerequisites.length).toBeGreaterThan(0);
      expect(adm?.missingPrerequisites[0]).toContain('ou');
    });

    it('deve avaliar corretamente expressões complexas com E e OU aninhados', () => {
      const curriculumComplexo: CurriculumStructure = {
        ...MOCK_CURRICULUM,
        mandatoryDisciplines: [
          {
            code: 'ADM0187',
            name: 'MACROECONOMIA 2',
            workloadHours: 60,
            level: 3,
            nature: 'Obrigatória',
            prerequisitesRaw: '( ( ECO0019 E MAT0025 ) OU ( ECO0019 E MAT0022 ) )',
            prerequisites: ['ECO0019', 'MAT0025', 'MAT0022'],
            equivalences: [],
          },
        ],
      };

      // Aluno fez ECO0019 e MAT0022 (caminho alternativo do OU)
      const profile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ADM',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'ECO0019', name: 'INTRODUÇÃO À ECONOMIA', workloadHours: 60, grade: 'SS', situation: 'APR', isCompleted: true },
          { code: 'MAT0022', name: 'CÁLCULO 1 ALT', workloadHours: 90, grade: 'MS', situation: 'APR', isCompleted: true },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = flowchartUseCase.execute(curriculumComplexo, profile);
      const disc = flowchart.semesters[0].disciplines.find((d) => d.code === 'ADM0187');
      expect(disc?.status).toBe('available');
    });

    it('deve incluir matérias optativas matriculadas (MATR) em inProgressDisciplines', () => {
      const profileComOptativaMatr: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          // Obrigatória matriculada
          { code: 'CIC0099', name: 'OAC', workloadHours: 60, situation: 'MATR', isCompleted: false },
          // Optativa matriculada (fora da grade obrigatória)
          { code: 'CIC0205', name: 'APRENDIZADO DE MÁQUINA', workloadHours: 60, situation: 'MATR', isCompleted: false },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = flowchartUseCase.execute(MOCK_CURRICULUM, profileComOptativaMatr);

      // Deve incluir tanto a obrigatória CIC0099 quanto a optativa CIC0205
      expect(flowchart.inProgressDisciplines).toBeDefined();
      expect(flowchart.inProgressDisciplines?.length).toBe(2);
      expect(flowchart.inProgressDisciplines?.some((d) => d.code === 'CIC0099')).toBe(true);
      expect(flowchart.inProgressDisciplines?.some((d) => d.code === 'CIC0205')).toBe(true);
      expect(flowchart.metrics.inProgressCount).toBe(2);
    });

    it('deve enriquecer o nome de disciplinas em andamento fora da matriz usando allCurricula', () => {
      const outraMatrizComEne: CurriculumStructure = {
        id: '19804668',
        courseId: '6335',
        courseName: 'ENGENHARIA ELÉTRICA',
        code: '6335/3',
        status: 'Ativa',
        mandatoryDisciplines: [
          {
            code: 'ENE0067',
            name: 'SINAIS E SISTEMAS EM TEMPO CONTÍNUO',
            workloadHours: 60,
            nature: 'Obrigatória',
            prerequisites: [],
            equivalences: [],
          },
        ],
        electiveDisciplines: [],
        complementaryDisciplines: [],
      };

      const profileComEneSemNome: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'ENE0067', name: 'ENE0067', workloadHours: 60, situation: 'MATR', isCompleted: false },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = flowchartUseCase.execute(MOCK_CURRICULUM, profileComEneSemNome, [MOCK_CURRICULUM, outraMatrizComEne]);
      const ene = flowchart.inProgressDisciplines?.find((d) => d.code === 'ENE0067');
      expect(ene).toBeDefined();
      expect(ene?.name).toBe('SINAIS E SISTEMAS EM TEMPO CONTÍNUO');
    });

    it('deve deixar a marca manual vencer a equivalência da matriz e bloquear dependentes', () => {
      // MAT0137 aprovada conclui MAT0025 via equivalência declarada na matriz
      const baseProfile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'MAT0137', name: 'CÁLCULO 1', workloadHours: 90, grade: 'MS', situation: 'APR', isCompleted: true },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const disc = (flowchart: ReturnType<typeof flowchartUseCase.execute>, code: string) =>
        flowchart.semesters.flatMap((s) => s.disciplines).find((d) => d.code === code);

      const natural = flowchartUseCase.execute(MOCK_CURRICULUM, baseProfile);
      expect(disc(natural, 'MAT0025')?.status).toBe('completed');

      // Aluno desmarca MAT0025 explicitamente: a equivalência não pode reconcluí-la
      const desmarcada = flowchartUseCase.execute(MOCK_CURRICULUM, {
        ...baseProfile,
        manualUncompletedCodes: ['MAT0025'],
      });
      // Sem pré-requisitos, volta a ficar disponível — não concluída
      expect(disc(desmarcada, 'MAT0025')?.status).toBe('available');

      // MAT0026 depende de MAT0025: perde o "disponível" junto
      expect(disc(desmarcada, 'MAT0026')?.status).toBe('locked');
    });
  });

  describe('ManageAcademicProfileUseCase', () => {
    let repo: InMemoryAcademicProfileRepository;
    let manageUseCase: ManageAcademicProfileUseCase;

    beforeEach(async () => {
      repo = new InMemoryAcademicProfileRepository();
      await repo.clearProfile();
      manageUseCase = new ManageAcademicProfileUseCase(repo);
    });

    it('deve permitir marcar e desmarcar matérias manualmente', async () => {
      const initialProfile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'CIC0004', name: 'APC', workloadHours: 90, grade: 'MS', situation: 'APR', isCompleted: true },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      await repo.saveProfile(initialProfile);

      // Marca manualmente uma matéria que não estava concluída
      const updated1 = await manageUseCase.toggleDiscipline('MAT0026');
      expect(updated1.manualCompletedCodes).toContain('MAT0026');

      // Desmarca a matéria marcada manualmente
      const updated2 = await manageUseCase.toggleDiscipline('MAT0026');
      expect(updated2.manualCompletedCodes).not.toContain('MAT0026');

      // Desmarca uma matéria que era originalmente concluída do histórico
      const updated3 = await manageUseCase.toggleDiscipline('CIC0004');
      expect(updated3.manualUncompletedCodes).toContain('CIC0004');

      // Redefine todos os overrides manuais
      const reset = await manageUseCase.resetManualOverrides();
      expect(reset.manualCompletedCodes).toEqual([]);
      expect(reset.manualUncompletedCodes).toEqual([]);
    });

    it('deve apagar completamente o perfil acadêmico ao chamar clearProfile', async () => {
      const initialProfile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'CIC0004', name: 'APC', workloadHours: 90, grade: 'MS', situation: 'APR', isCompleted: true },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      await repo.saveProfile(initialProfile);
      const saved = await manageUseCase.getProfile();
      expect(saved).not.toBeNull();
      expect(saved?.matricula).toBe('202000000');

      await manageUseCase.clearProfile();
      const cleared = await manageUseCase.getProfile();
      expect(cleared).toBeNull();
    });

    it('deve alternar pelo estado efetivo com marca mínima, voltando ao natural do SIGAA', async () => {
      const initialProfile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'CIC0004', name: 'APC', workloadHours: 90, grade: 'MS', situation: 'APR', isCompleted: true },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };
      await repo.saveProfile(initialProfile);

      // UI mostra CIC0004 concluída → desmarcar exige marca de desmarcada
      const u1 = await manageUseCase.toggleDiscipline('CIC0004', true);
      expect(u1.manualUncompletedCodes).toContain('CIC0004');
      expect(u1.manualCompletedCodes).toEqual([]);

      // UI agora mostra não concluída → remarcar volta ao natural: nenhuma marca
      const u2 = await manageUseCase.toggleDiscipline('CIC0004', false);
      expect(u2.manualUncompletedCodes).toEqual([]);
      expect(u2.manualCompletedCodes).toEqual([]);

      // Disciplina fora do histórico: marca mínima de conclusão, depois some de volta
      const u3 = await manageUseCase.toggleDiscipline('MAT0026', false);
      expect(u3.manualCompletedCodes).toContain('MAT0026');
      const u4 = await manageUseCase.toggleDiscipline('MAT0026', true);
      expect(u4.manualCompletedCodes).toEqual([]);
      expect(u4.manualUncompletedCodes).toEqual([]);

      // Disciplina concluída via equivalência (não está diretamente em completedDisciplines):
      // desmarcar adiciona em manualUncompletedCodes, e remarcar limpa de volta ao natural
      const u5 = await manageUseCase.toggleDiscipline('ENE0058', true);
      expect(u5.manualUncompletedCodes).toContain('ENE0058');
      const u6 = await manageUseCase.toggleDiscipline('ENE0058', false);
      expect(u6.manualUncompletedCodes).toEqual([]);
      expect(u6.manualCompletedCodes).toEqual([]);
    });

    it('deve restaurar exatamente o estado do SIGAA ao resetar (cursando volta a cursar)', async () => {
      const statusDe = (profile: StudentAcademicProfile) =>
        new GetFlowchartUseCase()
          .execute(MOCK_CURRICULUM, profile)
          .semesters.flatMap((s) => s.disciplines)
          .find((d) => d.code === 'CIC0099')?.status;

      const cursando: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          { code: 'CIC0099', name: 'OAC', workloadHours: 60, situation: 'MATR', isCompleted: false },
        ],
        manualCompletedCodes: ['CIC0099'],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };
      await repo.saveProfile(cursando);

      // Marca manual conclui a disciplina cursando...
      const marcada = await manageUseCase.getProfile();
      expect(statusDe(marcada!)).toBe('completed');

      // ...e o reset devolve o estado puro do histórico: MATR volta a cursar
      await manageUseCase.resetManualOverrides();
      const resetada = await manageUseCase.getProfile();
      expect(resetada?.manualCompletedCodes).toEqual([]);
      expect(resetada?.manualUncompletedCodes).toEqual([]);
      expect(statusDe(resetada!)).toBe('in_progress');
    });

    it('deve salvar e resetar currículo customizado', async () => {
      const baseProfile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };
      await repo.saveProfile(baseProfile);

      const customCurriculum: CurriculumStructure = {
        ...MOCK_CURRICULUM,
        id: 'custom_123',
        mandatoryDisciplines: [
          ...MOCK_CURRICULUM.mandatoryDisciplines,
          {
            code: 'OPT999',
            name: 'TÓPICOS ESPECIAIS',
            workloadHours: 60,
            level: 0,
            nature: 'Optativa',
            prerequisites: [],
            equivalences: [],
          },
        ],
      };

      const updated = await manageUseCase.saveCustomCurriculum(customCurriculum);
      expect(updated.customCurriculum).toBeDefined();
      expect(updated.customCurriculum?.mandatoryDisciplines.some((d) => d.code === 'OPT999')).toBe(true);

      const profile = await manageUseCase.getProfile();
      expect(profile?.customCurriculum?.mandatoryDisciplines.length).toBe(MOCK_CURRICULUM.mandatoryDisciplines.length + 1);

      const afterReset = await manageUseCase.resetCustomCurriculum();
      expect(afterReset.customCurriculum).toBeUndefined();
    });

    it('deve obter nota de matéria equivalente concluída no fluxograma', () => {
      // Perfil com MAT0137 concluída com menção MS (equivalente de MAT0025)
      const profile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [
          {
            code: 'MAT0137',
            name: 'CÁLCULO 1',
            workloadHours: 90,
            situation: 'APR',
            isCompleted: true,
            grade: 'MS',
          },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = new GetFlowchartUseCase().execute(MOCK_CURRICULUM, profile);
      const mat0025 = flowchart.semesters
        .flatMap((s) => s.disciplines)
        .find((d) => d.code === 'MAT0025');

      expect(mat0025).toBeDefined();
      expect(mat0025?.status).toBe('completed');
      // Deve trazer a menção MS obtida pela equivalente
      expect(mat0025?.grade).toBe('MS');
    });

    it('deve incluir optativas de interesse com pré-requisitos nos semestres da grade', () => {
      const curriculumWithElective: CurriculumStructure = {
        ...MOCK_CURRICULUM,
        electiveDisciplines: [
          {
            code: 'OPT0001',
            name: 'DEEP LEARNING APLICADO',
            workloadHours: 60,
            level: 5,
            nature: 'Optativa',
            prerequisites: ['CIC0004'],
            equivalences: [],
          },
        ],
      };

      const profile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        completedDisciplines: [],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flowchart = new GetFlowchartUseCase().execute(curriculumWithElective, profile);
      const sem5 = flowchart.semesters.find((s) => s.level === 5);
      expect(sem5).toBeDefined();
      const opt = sem5?.disciplines.find((d) => d.code === 'OPT0001');
      expect(opt).toBeDefined();
      expect(opt?.nature).toBe('Optativa');
      expect(opt?.prerequisites).toContain('CIC0004');
      // Como CIC0004 não está concluída, OPT0001 deve estar bloqueada
      expect(opt?.status).toBe('locked');
      expect(opt?.missingPrerequisites.length).toBeGreaterThan(0);
    });
  });

  describe('Correções de Bugs - Resiliência e Matrizes Antigas', () => {
    it('deve selecionar a matriz mais recente compatível com o ano de ingresso em vez de forçar a ativa mais nova', async () => {
      const curriculaCatalog: CurriculumStructure[] = [
        {
          id: 'curr-2026',
          courseId: '414610',
          courseName: 'ENGENHARIA DE COMPUTAÇÃO',
          code: '1741/3',
          createdYear: '2026',
          status: 'Ativa',
          totalHours: 2610,
          mandatoryDisciplines: [],
          electiveDisciplines: [],
          complementaryDisciplines: [],
        },
        {
          id: 'curr-2024',
          courseId: '414610',
          courseName: 'ENGENHARIA DE COMPUTAÇÃO',
          code: '1741/2',
          createdYear: '2024',
          status: 'Inativa',
          totalHours: 2460,
          mandatoryDisciplines: [],
          electiveDisciplines: [],
          complementaryDisciplines: [],
        },
        {
          id: 'curr-2016',
          courseId: '414610',
          courseName: 'ENGENHARIA DE COMPUTAÇÃO',
          code: '1741/1',
          createdYear: '2016',
          status: 'Inativa',
          totalHours: 2760,
          mandatoryDisciplines: [],
          electiveDisciplines: [],
          complementaryDisciplines: [],
        },
      ];

      const parser = new ParseHistoricoUseCase();
      // Discente ingressou em 2018 e tem código de matriz sem versão ou apenas prefixo "1741"
      const res = await parser.execute({
        rawText: `
          Dados do Vínculo do(a) Discente
          Curso: ENGENHARIA DE COMPUTAÇÃO - BACHARELADO - DIURNO
          Estrutura Curricular: 1741
          Ano / Período Letivo Inicial: 2018.1
          Matrícula: 180000000
        `,
        curriculaCatalog,
      });

      // Deve casar com 1741/1 (2016), que era a matriz vigente no ingresso (2016 <= 2018 < 2024), e NÃO 1741/3 (Ativa 2026)
      expect(res.matchedCurriculum?.code).toBe('1741/1');
      expect(res.matchedCurriculum?.createdYear).toBe('2016');
    });

    it('syncWithSigaa não deve zerar disciplinas salvas se a emissão do PDF falhar ou retornar vazia', async () => {
      const repo = new InMemoryAcademicProfileRepository();
      await repo.saveProfile({
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2020.1',
        curriculumCode: '1741/1',
        completedDisciplines: [
          { code: 'CIC0004', name: 'APC', isCompleted: true },
          { code: 'MAT0025', name: 'CÁLCULO 1', isCompleted: true },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      });

      repo.fetchSigaaHistory = async () => ({
        matricula: '202000000',
        nome: 'Discente Teste',
        curso: 'ENGENHARIA DE COMPUTAÇÃO',
        nivel: 'GRADUAÇÃO',
        status: 'ATIVO',
        entrada: '2020.1',
        ira: 4.5,
        pdfText: undefined,
        pdfBase64: undefined,
        historyBlockedByProcessing: true,
      });

      const useCase = new ManageAcademicProfileUseCase(repo);
      const result = await useCase.syncWithSigaa({ matricula: '202000000', senha: '123' });

      expect(result.historyPdfMissing).toBe(true);
      expect(result.historyBlockedByProcessing).toBe(true);
      expect(result.profile.completedDisciplines.length).toBe(2);
      expect(result.profile.completedDisciplines.map((d) => d.code)).toEqual(['CIC0004', 'MAT0025']);
      expect(result.profile.ira).toBe(4.5);
    }, 15000);

    it('syncWithSigaa deve respeitar a matriz selecionada manualmente pelo discente (userSelectedCurriculumCode)', async () => {
      const repo = new InMemoryAcademicProfileRepository();
      const curriculaCatalog: CurriculumStructure[] = [
        {
          id: 'curr-2026',
          courseId: '414610',
          courseName: 'ENGENHARIA DE COMPUTAÇÃO',
          code: '1741/3',
          createdYear: '2026',
          status: 'Ativa',
          mandatoryDisciplines: [],
          electiveDisciplines: [],
          complementaryDisciplines: [],
        },
        {
          id: 'curr-2016',
          courseId: '414610',
          courseName: 'ENGENHARIA DE COMPUTAÇÃO',
          code: '1741/1',
          createdYear: '2016',
          status: 'Inativa',
          mandatoryDisciplines: [],
          electiveDisciplines: [],
          complementaryDisciplines: [],
        },
      ];
      repo.getAllCurricula = async () => curriculaCatalog;
      repo.getCurriculaForCourse = async () => curriculaCatalog;

      const useCase = new ManageAcademicProfileUseCase(repo);
      await useCase.setCurriculum(curriculaCatalog[1]);

      const profileBefore = await repo.getProfile();
      expect(profileBefore?.userSelectedCurriculumCode).toBe('1741/1');

      repo.fetchSigaaHistory = async () => ({
        matricula: '202000000',
        nome: 'Discente Teste',
        curso: 'ENGENHARIA DE COMPUTAÇÃO',
        nivel: 'GRADUAÇÃO',
        status: 'ATIVO',
        entrada: '2020.1',
        pdfText: MOCK_HISTORICO_TEXT,
      });

      const syncResult = await useCase.syncWithSigaa({ matricula: '202000000', senha: '123' });

      expect(syncResult.profile.userSelectedCurriculumCode).toBe('1741/1');
      expect(syncResult.matchedCurriculum?.code).toBe('1741/1');
    });

    it('resolveCurriculumByAdmissionYear deve tolerar matrizes sem createdYear sem descartá-las', () => {
      const candidates = [
        { code: 'CUSTOM/1', createdYear: undefined },
        { code: '1741/1', createdYear: '2016' },
      ];
      const matched = resolveCurriculumByAdmissionYear(candidates, '2020.1');
      expect(matched?.code).toBe('1741/1');

      const customOnly = [{ code: 'CUSTOM/1', createdYear: undefined }];
      const matchedCustom = resolveCurriculumByAdmissionYear(customOnly, '2020.1');
      expect(matchedCustom?.code).toBe('CUSTOM/1');
    });

    it('GetFlowchartUseCase deve recalcular métricas reais ao simular uma matriz alternativa', async () => {
      const getFlowchart = new GetFlowchartUseCase();
      const nativeCurriculum: CurriculumStructure = {
        id: 'curr-native',
        courseId: '414610',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        code: '1741/1',
        status: 'Inativa',
        totalHours: 3480,
        minElectiveHours: 720,
        mandatoryDisciplines: [
          { code: 'MAT0025', name: 'CÁLCULO 1', workloadHours: 90, level: 1, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
          { code: 'CIC0004', name: 'APC', workloadHours: 90, level: 1, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
          { code: 'OLD0001', name: 'MATÉRIA ANTIGA DESCONTINUADA', workloadHours: 60, level: 2, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
        ],
        electiveDisciplines: [],
        complementaryDisciplines: [],
      };

      const alternativeCurriculum: CurriculumStructure = {
        id: 'curr-alt',
        courseId: '414610',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        code: '1741/3',
        status: 'Ativa',
        totalHours: 3210,
        minElectiveHours: 600,
        mandatoryDisciplines: [
          { code: 'MAT0025', name: 'CÁLCULO 1', workloadHours: 90, level: 1, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
          { code: 'CIC0004', name: 'APC', workloadHours: 90, level: 1, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
          { code: 'NEW0001', name: 'NOVA MATÉRIA OBRIGATÓRIA', workloadHours: 60, level: 2, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
        ],
        electiveDisciplines: [
          { code: 'OLD0001', name: 'MATÉRIA ANTIGA DESCONTINUADA', workloadHours: 60, level: 1, nature: 'Optativa', prerequisites: [], equivalences: [] },
        ],
        complementaryDisciplines: [],
      };

      const profile: StudentAcademicProfile = {
        matricula: '202000000',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        curriculumCode: '1741/1',
        level: 'Graduação',
        admissionYear: '2020.1',
        chTotalCurriculo: 3480,
        chObrigatoriaPendente: 1200,
        chOptativaPendente: 300,
        percentualIntegralizado: 56.8,
        completedDisciplines: [
          { code: 'MAT0025', name: 'CÁLCULO 1', workloadHours: 90, period: '2020.1', grade: 'MS', situation: 'AP', isCompleted: true },
          { code: 'CIC0004', name: 'APC', workloadHours: 90, period: '2020.1', grade: 'SS', situation: 'AP', isCompleted: true },
          { code: 'OLD0001', name: 'MATÉRIA ANTIGA DESCONTINUADA', workloadHours: 60, period: '2020.2', grade: 'MM', situation: 'AP', isCompleted: true },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      // 1. Verificação na matriz nativa (oficial do SIGAA)
      const nativeFlow = getFlowchart.execute(nativeCurriculum, profile);
      expect(nativeFlow.metrics.isAlternativeCurriculum).toBe(false);
      expect(nativeFlow.metrics.percentualIntegralizado).toBe(56.8); // usa o oficial do SIGAA
      expect(nativeFlow.metrics.chObrigatoriaPendente).toBe(1200);

      // 2. Verificação na matriz alternativa (simulação de troca)
      const altFlow = getFlowchart.execute(alternativeCurriculum, profile);
      expect(altFlow.metrics.isAlternativeCurriculum).toBe(true);
      expect(altFlow.metrics.isSimulated).toBe(true);
      expect(altFlow.metrics.totalHours).toBe(3210); // meta da nova matriz
      // Na nova matriz, MAT0025 e CIC0004 são obrigatórias (180h). NEW0001 falta (60h pendente).
      // OLD0001 não é obrigatória na nova matriz, portanto vira optativa cumprida (60h).
      expect(altFlow.metrics.chObrigatoriaTotal).toBe(240); // 90 + 90 + 60
      expect(altFlow.metrics.chObrigatoriaPendente).toBe(60); // 240 - 180 = 60h pendentes
      expect(altFlow.metrics.chOptativaPendente).toBe(540); // 600 minElective - 60h = 540h
      // Integralização projetada: (180 obrigatórias + 60 optativas) / 3210 total = 240 / 3210 = 7.5%
      expect(altFlow.metrics.percentualIntegralizado).toBe(7.5);

      // 3. Verificação com perfil persistido via setCurriculum (fluxo real do aplicativo)
      const testRepo = new InMemoryAcademicProfileRepository();
      await testRepo.saveProfile(profile);
      const manageUseCase = new ManageAcademicProfileUseCase(testRepo);
      const updatedProfile = await manageUseCase.setCurriculum(alternativeCurriculum);

      expect(updatedProfile.nativeCurriculumCode).toBe('1741/1');
      expect(updatedProfile.nativeCourseName).toBe('ENGENHARIA DE COMPUTAÇÃO');
      expect(updatedProfile.userSelectedCurriculumCode).toBe('1741/3');

      const simulatedFlow = getFlowchart.execute(alternativeCurriculum, updatedProfile);
      expect(simulatedFlow.metrics.isAlternativeCurriculum).toBe(true);
      // Confirma que a porcentagem recalculou para 7.5% e NÃO ficou travada nos 56.8% do SIGAA:
      expect(simulatedFlow.metrics.percentualIntegralizado).toBe(7.5);
    });

    it('deve extrair nome de curso com hífen e quebra de linha sem capturar "Currículo:"', async () => {
      const parseUseCase = new ParseHistoricoUseCase();
      const letrasText = `
Dados do Vínculo do(a) Discente
LETRAS - LÍNGUA ESPANHOLA E LITERATURA ESPANHOLA E HISPANO-AMERICANA/LET -
LICENCIATURA - NOTURNO
2026.1 / 2029.2
-
Curso:
Currículo:
Ano / Período Letivo Inicial:
4154/1 - 2015.2
Status: ATIVO
Matrícula: 202100000
Componentes Curriculares Cursados/Cursando
`;
      const { profile } = await parseUseCase.execute({ rawText: letrasText, curriculaCatalog: [] });
      expect(profile.courseName).toBe(
        'LETRAS - LÍNGUA ESPANHOLA E LITERATURA ESPANHOLA E HISPANO-AMERICANA',
      );
      expect(profile.curriculumCode).toBe('4154/1');
      expect(profile.shift).toBe('NOTURNO');

      const withDefault = await parseUseCase.execute({
        rawText: 'Curso:\nCurrículo:\n4154/1 - 2015.2\nMatrícula: 202100000',
        defaultProfile: {
          courseName: 'LETRAS - LÍNGUA ESPANHOLA E LITERATURA ESPANHOLA E HISPANO-AMERICANA',
        },
        curriculaCatalog: [],
      });
      expect(withDefault.profile.courseName).toBe(
        'LETRAS - LÍNGUA ESPANHOLA E LITERATURA ESPANHOLA E HISPANO-AMERICANA',
      );
    });

    it('GetFlowchartUseCase não deve entrar em modo de simulação quando o código da matriz bate mesmo com nativeCourseName corrompido', () => {
      const getFlowchart = new GetFlowchartUseCase();
      const curriculum: CurriculumStructure = {
        id: 'curr-4154',
        courseId: '4154',
        courseName: 'LETRAS - LÍNGUA ESPANHOLA E LITERATURA ESPANHOLA E HISPANO-AMERICANA',
        code: '4154/1',
        status: 'Ativa',
        totalHours: 2730,
        minElectiveHours: 450,
        mandatoryDisciplines: [
          { code: 'LET0031', name: 'TCC EM ESPANHOL', workloadHours: 60, level: 8, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
        ],
        electiveDisciplines: [],
        complementaryDisciplines: [],
      };
      const poisonedProfile: StudentAcademicProfile = {
        matricula: '202100000',
        courseName: 'Currículo:',
        nativeCourseName: 'Currículo:',
        curriculumCode: '4154/1',
        nativeCurriculumCode: '4154/1',
        level: 'Graduação',
        admissionYear: '2021.1',
        chTotalCurriculo: 2640,
        chObrigatoriaPendente: 60,
        chOptativaPendente: 120,
        chComplementarPendente: 0,
        percentualIntegralizado: 93.2,
        completedDisciplines: [],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flow = getFlowchart.execute(curriculum, poisonedProfile);
      expect(flow.metrics.isAlternativeCurriculum).toBe(false);
      expect(flow.metrics.isSimulated).toBe(false);
      expect(flow.metrics.chTotalCurriculo).toBe(2640);
      expect(flow.metrics.chObrigatoriaPendente).toBe(60);
      expect(flow.metrics.chOptativaPendente).toBe(120);
      expect(flow.metrics.percentualIntegralizado).toBe(93.2);
    });

    it('deve carregar estado inicial vazio ao escolher curso manualmente sem login, marcar disciplinas sem subtrair CH em dobro e aceitar edição manual da integralização', async () => {
      const manualCurriculum: CurriculumStructure = {
        id: '1856-2',
        courseId: '1856',
        courseName: 'CIÊNCIA DA COMPUTAÇÃO',
        code: '1856/2',
        status: 'Ativa',
        totalHours: 3200,
        minElectiveHours: 480,
        minComplementaryHours: 120,
        mandatoryDisciplines: [
          { code: 'CIC0004', name: 'APC', workloadHours: 90, level: 1, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
          { code: 'CIC0090', name: 'ED', workloadHours: 60, level: 2, nature: 'Obrigatória', prerequisites: ['CIC0004'], equivalences: [] },
        ],
        electiveDisciplines: [],
        complementaryDisciplines: [],
      };

      const testRepo = new InMemoryAcademicProfileRepository();
      const manageUseCase = new ManageAcademicProfileUseCase(testRepo);
      const getFlowchart = new GetFlowchartUseCase();

      const created = await manageUseCase.setCurriculum(manualCurriculum);
      expect(created.matricula).toBe('');
      expect(hasImportedTranscriptProfile(created)).toBe(true);

      const initialFlow = getFlowchart.execute(manualCurriculum, created);
      expect(initialFlow.metrics.isAlternativeCurriculum).toBe(false);
      expect(initialFlow.metrics.percentualIntegralizado).toBe(0);
      expect(initialFlow.metrics.completedMandatoryDisciplines).toBe(0);
      expect(initialFlow.metrics.chObrigatoriaTotal).toBe(150);
      expect(initialFlow.metrics.chObrigatoriaPendente).toBe(150);
      expect(initialFlow.metrics.chOptativaPendente).toBe(480);
      expect(initialFlow.metrics.chComplementarPendente).toBe(120);

      const afterToggle = await manageUseCase.toggleDiscipline('CIC0004');
      const toggledFlow = getFlowchart.execute(manualCurriculum, afterToggle);
      expect(toggledFlow.metrics.completedMandatoryDisciplines).toBe(1);
      expect(toggledFlow.metrics.chObrigatoriaPendente).toBe(60);
      expect(toggledFlow.metrics.percentualIntegralizado).toBe(2.8);

      const afterManualPct = await manageUseCase.updateIntegralizationPercentage(35.5);
      const manualPctFlow = getFlowchart.execute(manualCurriculum, afterManualPct);
      expect(manualPctFlow.metrics.percentualIntegralizado).toBe(35.5);
      expect(manualPctFlow.metrics.isSimulated).toBe(false);
    });

    it('calcula progresso de Cadeias Seletivas, respeita pré-requisitos e evita dupla contagem de optativas', () => {
      const letrasCurriculum: CurriculumStructure = {
        id: '20104348',
        courseId: '414813',
        courseName: 'LETRAS - TRADUÇÃO - FRANCÊS',
        code: '4529/2',
        status: 'Ativa',
        totalHours: 2700,
        minElectiveHours: 1350,
        minComplementaryHours: 0,
        mandatoryDisciplines: [
          {
            code: 'LET0798',
            name: 'LÍNGUA FRANCESA 5',
            workloadHours: 60,
            level: 5,
            nature: 'Obrigatória',
            prerequisites: [],
            equivalences: [],
          },
        ],
        electiveDisciplines: [
          {
            code: 'LET0222',
            name: 'PRÁTICA DE TRADUÇÃO FRANCÊS-PORTUGUÊS: TEXTOS ECONÔMICOS',
            workloadHours: 60,
            nature: 'Optativa',
            prerequisites: ['LET0798'],
            equivalences: [],
          },
          {
            code: 'LET0526',
            name: 'PRÁTICA DE TRADUÇÃO FRANCÊS-PORTUGUÊS: TEXTOS ENSAÍSTICOS',
            workloadHours: 60,
            nature: 'Optativa',
            prerequisites: [],
            equivalences: [],
          },
          {
            code: 'LET0101',
            name: 'LÍNGUA ALEMÃ 1',
            workloadHours: 60,
            nature: 'Optativa',
            prerequisites: [],
            equivalences: [],
          },
        ],
        complementaryDisciplines: [],
        electiveGroups: [
          {
            name: 'CADEIA SELETIVA PRÁTICAS DE TRADUÇÃO FRANCÊS-PORTUGUÊS',
            minHours: 120,
            totalHours: 360,
            disciplines: [
              {
                code: 'LET0222',
                name: 'PRÁTICA DE TRADUÇÃO FRANCÊS-PORTUGUÊS: TEXTOS ECONÔMICOS',
                workloadHours: 60,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: [],
              },
              {
                code: 'LET0526',
                name: 'PRÁTICA DE TRADUÇÃO FRANCÊS-PORTUGUÊS: TEXTOS ENSAÍSTICOS',
                workloadHours: 60,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: [],
              },
            ],
          },
          {
            name: 'CADEIA SELETIVA LÍNGUAS ESTRANGEIRAS 1',
            minHours: 60,
            totalHours: 360,
            disciplines: [
              {
                code: 'LET0101',
                name: 'LÍNGUA ALEMÃ 1',
                workloadHours: 60,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: [],
              },
            ],
          },
        ],
      };

      const profile: StudentAcademicProfile = {
        matricula: '261000001',
        courseName: 'LETRAS - TRADUÇÃO - FRANCÊS',
        level: 'GRADUAÇÃO',
        admissionYear: '2026.1',
        curriculumCode: '4529/2',
        completedDisciplines: [
          {
            code: 'LET0101',
            name: 'LÍNGUA ALEMÃ 1',
            workloadHours: 60,
            grade: 'SS',
            situation: 'APR',
            isCompleted: true,
          },
          {
            code: 'LET0526',
            name: 'PRÁTICA DE TRADUÇÃO FRANCÊS-PORTUGUÊS: TEXTOS ENSAÍSTICOS',
            workloadHours: 60,
            situation: 'MATR',
            isCompleted: false,
          },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const getFlowchart = new GetFlowchartUseCase();
      const flow = getFlowchart.execute(letrasCurriculum, profile);

      expect(flow.electiveGroups).toHaveLength(2);
      const [linguas, praticas] = flow.electiveGroups!;

      expect(praticas.completedHours).toBe(0);
      expect(praticas.inProgressHours).toBe(60);
      expect(praticas.isCompleted).toBe(false);
      // LET0222 herda o pré-requisito LET0798 de electiveDisciplines e fica bloqueada
      expect(praticas.disciplines.find((d) => d.code === 'LET0222')?.status).toBe('locked');
      expect(praticas.disciplines.find((d) => d.code === 'LET0526')?.status).toBe('in_progress');

      expect(linguas.completedHours).toBe(60);
      expect(linguas.isCompleted).toBe(true);
      // Sem dupla contagem: apenas 60h de optativas concluídas (LET0101), não 120h
      expect(flow.metrics.completedHours).toBe(60);

      // Simulação manual atualiza a cadeia e a integralização sem dupla contagem
      const simulatedProfile: StudentAcademicProfile = {
        ...profile,
        manualCompletedCodes: ['LET0798', 'LET0222', 'LET0526'],
      };
      const simFlow = getFlowchart.execute(letrasCurriculum, simulatedProfile);
      const simPraticas = simFlow.electiveGroups!.find((g) => g.name.includes('PRÁTICAS'))!;
      expect(simPraticas.completedHours).toBe(120);
      expect(simPraticas.isCompleted).toBe(true);
      expect(simFlow.metrics.completedHours).toBe(240);
    });

    it('propaga elective_groups nos mappers e mantém compatibilidade com JSONs legados sem o campo', () => {
      const mapped = mapCurriculumStructureDto({
        id: '20104348',
        course_id: '414813',
        course_name: 'LETRAS - TRADUÇÃO - FRANCÊS',
        code: '4529/2',
        status: 'Ativa',
        total_hours: 2700,
        min_elective_hours: 1350,
        elective_groups: [
          {
            name: 'CADEIA SELETIVA LÍNGUAS ESTRANGEIRAS 1',
            min_hours: 60,
            total_hours: 360,
            disciplines: [
              {
                code: 'LET0101',
                name: 'LÍNGUA ALEMÃ 1',
                workload_hours: 60,
                nature: 'Optativa',
              },
            ],
          },
        ],
      });

      expect(mapped.electiveGroups).toHaveLength(1);
      expect(mapped.electiveGroups![0].minHours).toBe(60);

      const roundTripped = normalizeCurriculumStructure(mapped);
      expect(roundTripped?.electiveGroups).toHaveLength(1);

      const legacy = mapCurriculumStructureDto({
        id: '1',
        course_id: '2',
        course_name: 'CIÊNCIA DA COMPUTAÇÃO',
        code: '1856/2',
        status: 'Ativa',
      });
      expect(legacy.electiveGroups).toBeUndefined();

      expect(
        formatElectiveGroupName(
          'CADEIA SELETIVA PRÁTICAS DE TRADUÇÃO FRANCÊS-PORTUGUÊS',
        ),
      ).toBe('PRÁTICAS DE TRADUÇÃO FRANCÊS-PORTUGUÊS');
      expect(
        formatElectiveGroupName('4529/1 - CADEIA SELETIVA EIXO COMPLEMENTAR'),
      ).toBe('EIXO COMPLEMENTAR');
    });

    it('filtra disciplinas descontinuadas nas cadeias, ordena naturalmente, sinaliza obrigatórias e integra slots no layout do Mapa', () => {
      expect(isDisciplineDiscontinued('1998.1', '2016', true, 2026)).toBe(true);
      expect(isDisciplineDiscontinued('2016.1', '2016', true, 2026)).toBe(true);
      expect(isDisciplineDiscontinued(undefined, '2016', true, 2026)).toBe(true);
      expect(isDisciplineDiscontinued(undefined, '2026', true, 2026)).toBe(false);
      expect(isDisciplineDiscontinued('2025.1', '2016', true, 2026)).toBe(false);
      expect(isDisciplineDiscontinued('2027.1', '2016', true, 2026)).toBe(false);

      const engCurriculum: CurriculumStructure = {
        id: '354',
        courseId: '414610',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        code: '1741/1',
        createdYear: '2016',
        status: 'Inativa',
        totalHours: 3480,
        minElectiveHours: 1500,
        mandatoryDisciplines: [
          {
            code: 'ENE0039',
            name: 'SISTEMAS DIGITAIS',
            workloadHours: 60,
            level: 4,
            nature: 'Obrigatória',
            prerequisites: [],
            equivalences: ['ENE0277'],
          },
          {
            code: 'CIC0197',
            name: 'TÉCNICAS DE PROGRAMAÇÃO 1',
            workloadHours: 60,
            level: 4,
            nature: 'Obrigatória',
            prerequisites: [],
            equivalences: ['CIC0151'],
          },
        ],
        electiveDisciplines: [],
        complementaryDisciplines: [],
        electiveGroups: [
          {
            name: 'CADEIA 7',
            minHours: 60,
            totalHours: 120,
            disciplines: [
              {
                code: 'CIC0151',
                name: 'PROGRAMACAO ORIENTADA A OBJETOS',
                workloadHours: 60,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: [],
                lastOffered: '2015.1',
              },
              {
                code: 'CIC0197',
                name: 'TÉCNICAS DE PROGRAMAÇÃO 1',
                workloadHours: 60,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: [],
                lastOffered: '2027.1',
              },
            ],
          },
          {
            name: 'CADEIA 3',
            minHours: 90,
            totalHours: 210,
            disciplines: [
              {
                code: 'ENE0291',
                name: 'LABORATORIO DE SISTEMAS DIGITAIS',
                workloadHours: 30,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: [],
                lastOffered: '1998.1',
              },
              {
                code: 'ENE0277',
                name: 'SISTEMAS DIGITAIS 1',
                workloadHours: 90,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: ['ENE0039', 'ENE0040', 'CIC0094'],
                equivalencesRaw: '( ( ENE0039 E ENE0040 ) OU CIC0094 )',
                lastOffered: '2016.1',
              },
              {
                code: 'ENE0039',
                name: 'SISTEMAS DIGITAIS',
                workloadHours: 60,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: [],
                lastOffered: '2027.1',
              },
              {
                code: 'ENE0040',
                name: 'LABORATÓRIO DE SISTEMAS DIGITAIS',
                workloadHours: 30,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: [],
                lastOffered: '2027.1',
              },
            ],
          },
        ],
      };

      const profile: StudentAcademicProfile = {
        matricula: '221000001',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        curriculumCode: '1741/1',
        completedDisciplines: [
          {
            code: 'ENE0039',
            name: 'SISTEMAS DIGITAIS',
            workloadHours: 60,
            grade: 'MS',
            situation: 'APR',
            isCompleted: true,
          },
          {
            code: 'ENE0040',
            name: 'LABORATÓRIO DE SISTEMAS DIGITAIS',
            workloadHours: 30,
            grade: 'SS',
            situation: 'APR',
            isCompleted: true,
          },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flow = new GetFlowchartUseCase().execute(engCurriculum, profile);

      expect(flow.electiveGroups?.map((g) => g.name)).toEqual([
        'CADEIA 3',
        'CADEIA 7',
      ]);
      expect(flow.electiveGroups![0].disciplines.map((d) => d.code)).toEqual([
        'ENE0039',
        'ENE0040',
      ]);
      expect(flow.electiveGroups![0].completedHours).toBe(90);
      expect(flow.electiveGroups![1].disciplines.map((d) => d.code)).toEqual([
        'CIC0197',
      ]);

      const sem4 = flow.semesters[0].disciplines;
      expect(sem4.find((d) => d.code === 'ENE0039')?.electiveGroupNames).toEqual([
        'CADEIA 3',
      ]);
      expect(sem4.find((d) => d.code === 'CIC0197')?.electiveGroupNames).toEqual([
        'CADEIA 7',
      ]);

      const layout = computeFlowchartLayout(flow);
      expect(layout.electiveGroupNodes.map((n) => n.group.name)).toEqual([
        'CADEIA 3',
        'CADEIA 7',
      ]);
      expect(layout.columns[layout.columns.length - 1].label).toBe(
        'Cadeias Seletivas',
      );
    });

    it('reconhece equivalência em cadeia seletiva (ex.: ENE0440 -> ENE0058) e classifica como optativa em vez de módulo livre', () => {
      const curr1741_1: CurriculumStructure = {
        id: '1741-1',
        courseId: '414610',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        code: '1741/1',
        createdYear: '2016',
        status: 'Ativa',
        totalHours: 3600,
        mandatoryDisciplines: [],
        electiveDisciplines: [
          {
            code: 'ENE0056',
            name: 'SISTEMAS MICROPROCESSADOS',
            workloadHours: 60,
            nature: 'Optativa',
            prerequisites: [],
            equivalences: [],
            lastOffered: '2027.1',
          },
          {
            code: 'ENE0058',
            name: 'LABORATÓRIO DE SISTEMAS MICROPROCESSADOS',
            workloadHours: 30,
            nature: 'Optativa',
            prerequisites: [],
            equivalences: [],
            lastOffered: '2025.1',
          },
        ],
        complementaryDisciplines: [],
        electiveGroups: [
          {
            name: 'CADEIA 5',
            minHours: 90,
            totalHours: 90,
            disciplines: [
              {
                code: 'ENE0056',
                name: 'SISTEMAS MICROPROCESSADOS',
                workloadHours: 60,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: [],
                lastOffered: '2027.1',
              },
              {
                code: 'ENE0058',
                name: 'LABORATÓRIO DE SISTEMAS MICROPROCESSADOS',
                workloadHours: 30,
                nature: 'Optativa',
                prerequisites: [],
                equivalences: [],
                lastOffered: '2025.1',
              },
            ],
          },
        ],
      };

      const curr1741_2: CurriculumStructure = {
        id: '1741-2',
        courseId: '414610',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        code: '1741/2',
        createdYear: '2022',
        status: 'Ativa',
        totalHours: 3600,
        mandatoryDisciplines: [
          {
            code: 'ENE0058',
            name: 'LABORATÓRIO DE SISTEMAS MICROPROCESSADOS',
            workloadHours: 30,
            level: 5,
            nature: 'Obrigatória',
            prerequisites: ['ENE0039', 'ENE0040'],
            equivalences: ['ENE0440', 'ENE0057'],
            equivalencesRaw: '( ENE0440 OU ENE0057 )',
          },
        ],
        electiveDisciplines: [],
        complementaryDisciplines: [],
      };

      const profile: StudentAcademicProfile = {
        matricula: '221000001',
        courseName: 'ENGENHARIA DE COMPUTAÇÃO',
        level: 'GRADUAÇÃO',
        admissionYear: '2022.1',
        curriculumCode: '1741/1',
        completedDisciplines: [
          {
            code: 'ENE0056',
            name: 'SISTEMAS MICROPROCESSADOS',
            workloadHours: 60,
            grade: 'MS',
            situation: 'APR',
            isCompleted: true,
          },
          {
            code: 'ENE0440',
            name: 'LABORATÓRIO DE SISTEMAS MICROPROCESSADOS',
            workloadHours: 30,
            grade: 'SS',
            situation: 'APR',
            isCompleted: true,
          },
        ],
        manualCompletedCodes: [],
        manualUncompletedCodes: [],
        updatedAt: new Date().toISOString(),
      };

      const flow = new GetFlowchartUseCase().execute(curr1741_1, profile, [
        curr1741_1,
        curr1741_2,
      ]);

      const cadeia5 = flow.electiveGroups![0];
      expect(cadeia5.isCompleted).toBe(true);
      expect(cadeia5.completedHours).toBe(90);
      const ene0058 = cadeia5.disciplines.find((d) => d.code === 'ENE0058');
      expect(ene0058?.status).toBe('completed');
      expect(ene0058?.grade).toBe('SS');

      const ene0440 = flow.electiveCompletedDisciplines.find(
        (d) => d.code === 'ENE0440',
      );
      expect(ene0440?.category).toBe('optativa');
      expect(flow.metrics.completedHours).toBe(90);
    });
  });
});
