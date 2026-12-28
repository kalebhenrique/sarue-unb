import { describe, it, expect } from 'vitest';
import { CoursesScraper } from '../../scrapers/courses-scraper';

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
});
