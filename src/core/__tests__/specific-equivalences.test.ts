import { describe, it, expect } from 'vitest';
import { parseComponentDetailsHtml } from '../../scrapers/courses-scraper';
import { GetFlowchartUseCase } from '../application/get-flowchart.use-case';
import type { CurriculumStructure } from '../domain/entities/course';
import type { StudentAcademicProfile } from '../domain/entities/academic-profile';

const FGA0108_HTML = `
<table class="visualizacao" width="100%">
  <caption>Dados Gerais do Componente Curricular</caption>
  <tbody>
    <tr><th>Código:</th><td>FGA0108</td></tr>
    <tr><th>Nome:</th><td>MATEMÁTICA DISCRETA 2</td></tr>
    <tr>
      <th>Pré-Requisitos:</th>
      <td>( ( <acronym title="FGA0085">FGA0085</acronym> ) OU ( <acronym title="FGA0159">FGA0159</acronym> ) )</td>
    </tr>
    <tr><th>Co-Requisitos:</th><td>-</td></tr>
    <tr><th>Equivalências:</th><td>-</td></tr>
    <tr>
      <td colspan="2">
        <table class="subFormulario table table-striped" width="100%">
          <caption>Histórico de Pré-Requisitos </caption>
          <thead>
            <tr>
              <th class="colExpressao">Expressão de Pré-Requisito</th>
              <th class="colAtivo">Status</th>
              <th class="colData">Início da Vigência</th>
              <th class="colData">Fim da Vigência</th>
            </tr>
          </thead>
          <tbody>
            <tr class="destaqueLinha">
              <td>( ( <acronym>FGA0085</acronym> ) OU ( <acronym>FGA0159</acronym> ) )</td>
              <td> ATIVO</td>
              <td> 01/08/2019</td>
              <td></td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
    <tr>
      <td colspan="2">
        <table class="subFormulario table table-striped" width="100%">
          <caption>Equivalência(s) Específica(s)</caption>
          <thead>
            <tr>
              <th class="colMatriz">Equivalências Específicas</th>
              <th class="colMatriz">Matriz Curricular</th>
              <th class="colCurriculo">Currículo</th>
              <th class="colData">Início da Vigência</th>
              <th class="colData">Fim da Vigência</th>
            </tr>
          </thead>
          <tbody>
            <tr class="linhaImpar">
              <td class="colMatriz">
                ( ( <acronym>MAT0035</acronym> OU <acronym>MAT0036</acronym> OU <acronym>MAT0037</acronym> OU <acronym>MAT0038</acronym> ) )
              </td>
              <td class="colMatriz"> ENGENHARIA DE SOFTWARE - Bacharelado - Presencial - D</td>
              <td class="colCurriculo"> 6360/1 - 2017.1</td>
              <td class="colData">2008.2</td>
              <td class="colData"></td>
            </tr>
            <tr class="linhaPar">
              <td class="colMatriz">
                ( <acronym>MAT0038</acronym> )
              </td>
              <td class="colMatriz"> ENGENHARIA DE SOFTWARE - Bacharelado - Presencial - D</td>
              <td class="colCurriculo"> 6360/2 - 2024.2</td>
              <td class="colData">2024.2</td>
              <td class="colData"></td>
            </tr>
            <tr class="linhaImpar">
              <td class="colMatriz">
                ( <acronym>MAT0099</acronym> )
              </td>
              <td class="colMatriz"> ENGENHARIA DE SOFTWARE - Bacharelado - Presencial - D</td>
              <td class="colCurriculo"> 6360/2 - 2024.2</td>
              <td class="colData">2010.1</td>
              <td class="colData">2020.1</td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  </tbody>
</table>
`;

function makeProfile(completedCodes: string[]): StudentAcademicProfile {
  return {
    matricula: '202000001',
    courseName: 'ENGENHARIA DE SOFTWARE',
    level: 'GRADUAÇÃO',
    admissionYear: '2020.1',
    ira: 4.5,
    manualCompletedCodes: [],
    manualUncompletedCodes: [],
    updatedAt: '2026-12-14T00:00:00.000Z',
    completedDisciplines: completedCodes.map((code) => ({
      code,
      name: code,
      workloadHours: 60,
      semester: '2024.1',
      grade: 'MS',
      situation: 'APR',
      isCompleted: true,
    })),
  };
}

function makeCurriculum(code: string, equivalences: string[], equivalencesRaw?: string): CurriculumStructure {
  return {
    id: 'curr-1',
    courseId: '6360',
    courseName: 'ENGENHARIA DE SOFTWARE',
    code: '6360/2',
    createdYear: '2024.2',
    status: 'ATIVO',
    shift: 'DIURNO',
    totalHours: 60,
    mandatoryDisciplines: [
      {
        code,
        name: 'MATEMÁTICA DISCRETA 2',
        workloadHours: 60,
        level: 4,
        nature: 'Obrigatória',
        prerequisites: [],
        equivalences,
        equivalencesRaw,
      },
    ],
    electiveDisciplines: [],
    complementaryDisciplines: [],
  };
}

describe('Equivalências específicas por currículo e expressões E/OU', () => {
  const fixedNow = new Date(2026, 11, 14);

  it('extrai apenas MAT0038 para o currículo 6360/2 da FGA0108, ignorando regra expirada', () => {
    const parsed = parseComponentDetailsHtml(FGA0108_HTML, '6360/2', fixedNow);
    expect(parsed.prerequisites).toEqual(['FGA0085', 'FGA0159']);
    expect(parsed.equivalences).toEqual(['MAT0038']);
    expect(parsed.equivalences_raw).toBe('( MAT0038 )');
  });

  it('extrai MAT0035..MAT0038 para o currículo 6360/1 da FGA0108', () => {
    const parsed = parseComponentDetailsHtml(FGA0108_HTML, '6360/1', fixedNow);
    expect(parsed.equivalences).toEqual(['MAT0035', 'MAT0036', 'MAT0037', 'MAT0038']);
    expect(parsed.equivalences_raw).toContain('OU');
  });

  it('não aplica equivalências específicas a outros currículos ou sem currículo', () => {
    const other = parseComponentDetailsHtml(FGA0108_HTML, '9999/1', fixedNow);
    expect(other.equivalences).toEqual([]);
    expect(other.equivalences_raw).toBeUndefined();

    const none = parseComponentDetailsHtml(FGA0108_HTML, undefined, fixedNow);
    expect(none.equivalences).toEqual([]);
    expect(none.equivalences_raw).toBeUndefined();
  });

  it('combina equivalência geral e específica sem duplicações', () => {
    const htmlWithGeneral = FGA0108_HTML.replace(
      '<tr><th>Equivalências:</th><td>-</td></tr>',
      `<tr><td colspan="2"><table><caption>Histórico de Equivalências</caption><thead><tr><th>Expressão de Equivalência</th></tr></thead><tbody><tr><td>( <acronym>MAT0038</acronym> OU <acronym>FGA0999</acronym> )</td></tr></tbody></table></td></tr>`
    );
    const parsed = parseComponentDetailsHtml(htmlWithGeneral, '6360/2', fixedNow);
    expect(parsed.equivalences).toEqual(['MAT0038', 'FGA0999']);
    expect(parsed.equivalences_raw).toBe('( MAT0038 OU FGA0999 ) OU ( MAT0038 )');
  });

  it('respeita expressões E e OU na avaliação de equivalências do fluxograma', () => {
    const useCase = new GetFlowchartUseCase();
    const currAnd = makeCurriculum('FGA0108', ['MAT0035', 'MAT0036'], '( MAT0035 E MAT0036 )');

    const onlyOne = useCase.execute(currAnd, makeProfile(['MAT0035']));
    const discOnlyOne = onlyOne.semesters[0].disciplines[0];
    expect(discOnlyOne.status).not.toBe('completed');

    const both = useCase.execute(currAnd, makeProfile(['MAT0035', 'MAT0036']));
    const discBoth = both.semesters[0].disciplines[0];
    expect(discBoth.status).toBe('completed');

    const currOr = makeCurriculum(
      'FGA0108',
      ['MAT0035', 'MAT0036', 'MAT0037', 'MAT0038'],
      '( ( MAT0035 OU MAT0036 OU MAT0037 OU MAT0038 ) )'
    );
    const anyOne = useCase.execute(currOr, makeProfile(['MAT0037']));
    expect(anyOne.semesters[0].disciplines[0].status).toBe('completed');
  });
});
