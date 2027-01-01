import { describe, it, expect } from 'vitest';
import {
  CoursesScraper,
  extractCurriculumCode,
} from '../../scrapers/courses-scraper';

describe('CoursesScraper.parseCurriculumReport', () => {
  it('preserva nome com hífen e extrai carga horária do último segmento (ex.: 960h)', () => {
    const html = `
      <table>
        <tr><th>Total Mínima</th><td>7.200 h</td></tr>
        <tr class="tituloRelatorio"><td>9º Nível</td></tr>
        <tr class="componentes">
          <td>FM0123 - INTERNATO - CLÍNICA MÉDICA - 960h</td>
          <td>OBRIGATÓRIA</td>
        </tr>
        <tr class="componentes">
          <td>FM0124 - SAÚDE-DOENÇA I - 60h</td>
          <td>OBRIGATÓRIA</td>
        </tr>
        <tr class="componentes">
          <td>FM0125 - PRÁTICA MÉDICA - 120h</td>
          <td>OBRIGATÓRIA</td>
        </tr>
      </table>
    `;

    const scraper = new CoursesScraper();
    const result = scraper.parseCurriculumReport(html, '1', '2', 'MEDICINA', '1/2020', 'ATIVO');

    expect(result.total_hours).toBe(7200);
    expect(result.mandatory_disciplines).toEqual([
      expect.objectContaining({
        code: 'FM0123',
        name: 'INTERNATO - CLÍNICA MÉDICA',
        workload_hours: 960,
        level: 9,
      }),
      expect.objectContaining({
        code: 'FM0124',
        name: 'SAÚDE-DOENÇA I',
        workload_hours: 60,
        level: 9,
      }),
      expect.objectContaining({
        code: 'FM0125',
        name: 'PRÁTICA MÉDICA',
        workload_hours: 120,
        level: 9,
      }),
    ]);
  });

  it('extrai carga horária de disciplina sem hífen extra e calcula total quando Total Mínima falta', () => {
    const html = `
      <table>
        <tr class="tituloRelatorio"><td>1º Nível</td></tr>
        <tr class="componentes">
          <td>FM0001 - ANATOMIA I - 90h</td>
          <td>OBRIGATÓRIA</td>
        </tr>
      </table>
    `;

    const scraper = new CoursesScraper();
    const result = scraper.parseCurriculumReport(html, '1', '2', 'MEDICINA', '1/2020', 'ATIVO');

    expect(result.total_hours).toBe(90);
    expect(result.mandatory_disciplines[0]).toMatchObject({
      code: 'FM0001',
      name: 'ANATOMIA I',
      workload_hours: 90,
    });
  });

  it('extrai múltiplos pares th/td na mesma linha de metadados e parseia Grupos de Componentes Optativos (4529/2)', () => {
    const html = `
      <table>
        <tr><th>Total Mínima:</th><td>2700h</td></tr>
        <tr>
          <th>Carga Horária Optativa Mínima:</th><td>1350h</td>
          <th>Carga Horária Complementar Mínima:</th><td>0h</td>
        </tr>
        <tr><th>Carga Horária Máxima de Componentes Eletivos:</th><td>360h</td></tr>
        <tr class="tituloRelatorio"><td>5º Nível</td></tr>
        <tr class="componentes">
          <td>LET0798 - LÍNGUA FRANCESA 5 - 60h</td>
          <td>OBRIGATÓRIA</td>
        </tr>
        <tr class="tituloRelatorio"><td>Optativas</td></tr>
        <tr class="componentes">
          <td>LET0222 - PRÁTICA DE TRADUÇÃO FRANCÊS-PORTUGUÊS: TEXTOS ECONÔMICOS - 60h</td>
          <td>OPTATIVA</td>
        </tr>
        <tr class="tituloRelatorio"><td>Grupos de Componentes Optativos</td></tr>
        <tr class="header"><td>CADEIA SELETIVA PRÁTICAS DE TRADUÇÃO FRANCÊS-PORTUGUÊS</td></tr>
        <tr class="componentes">
          <td>LET0222 - PRÁTICA DE TRADUÇÃO FRANCÊS-PORTUGUÊS: TEXTOS ECONÔMICOS - 60h</td>
        </tr>
        <tr class="componentes">
          <td>LET0526 - PRÁTICA DE TRADUÇÃO FRANCÊS-PORTUGUÊS: TEXTOS ENSAÍSTICOS - 60h</td>
        </tr>
        <tr><td>CH Total: 360h</td></tr>
        <tr><td>CH Mínima: 180h</td></tr>
        <tr class="header"><td>CADEIA SELETIVA LÍNGUAS ESTRANGEIRAS 1</td></tr>
        <tr class="componentes">
          <td>LET0101 - LÍNGUA ALEMÃ 1 - 60h</td>
        </tr>
        <tr><td>CH Total: 360h</td></tr>
        <tr><td>CH Mínima: 60h</td></tr>
      </table>
    `;

    const scraper = new CoursesScraper();
    const result = scraper.parseCurriculumReport(
      html,
      '20104348',
      '414813',
      'LETRAS - TRADUÇÃO - FRANCÊS',
      '4529/2',
      'Ativa',
      'Diurno',
      '2026',
    );

    expect(result.total_hours).toBe(2700);
    expect(result.min_elective_hours).toBe(1350);
    expect(result.min_complementary_hours).toBe(0);
    expect(result.max_elective_hours).toBe(360);
    expect(result.mandatory_disciplines).toHaveLength(1);
    expect(result.mandatory_disciplines[0].code).toBe('LET0798');
    expect(result.elective_groups).toEqual([
      {
        name: 'CADEIA SELETIVA PRÁTICAS DE TRADUÇÃO FRANCÊS-PORTUGUÊS',
        min_hours: 180,
        total_hours: 360,
        disciplines: [
          expect.objectContaining({
            code: 'LET0222',
            name: 'PRÁTICA DE TRADUÇÃO FRANCÊS-PORTUGUÊS: TEXTOS ECONÔMICOS',
            workload_hours: 60,
            nature: 'Optativa',
          }),
          expect.objectContaining({
            code: 'LET0526',
            name: 'PRÁTICA DE TRADUÇÃO FRANCÊS-PORTUGUÊS: TEXTOS ENSAÍSTICOS',
            workload_hours: 60,
            nature: 'Optativa',
          }),
        ],
      },
      {
        name: 'CADEIA SELETIVA LÍNGUAS ESTRANGEIRAS 1',
        min_hours: 60,
        total_hours: 360,
        disciplines: [
          expect.objectContaining({
            code: 'LET0101',
            name: 'LÍNGUA ALEMÃ 1',
            workload_hours: 60,
            nature: 'Optativa',
          }),
        ],
      },
    ]);
  });

  it('captura código negativo na descrição da matriz curricular (ex.: 4529/-2)', () => {
    expect(
      extractCurriculumCode(
        'Detalhes da Estrutura Curricular 4529/-2, Criado em 2008',
      ),
    ).toBe('4529/-2');
    expect(
      extractCurriculumCode('Estrutura Curricular 4529/2, Criado em 2026'),
    ).toBe('4529/2');
  });
});
