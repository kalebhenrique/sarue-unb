import { describe, expect, it } from 'vitest';
import {
  escapeIcsText,
  foldIcsLine,
  formatCalendarEventSummary,
  generateIcsCalendar,
  type UnifiedCalendarEvent,
} from '@/core';

describe('icalendar (RFC 5545)', () => {
  it('escapa caracteres reservados corretamente', () => {
    expect(escapeIcsText('Prova; parte 1, sala\\2\nTrazer lápis')).toBe(
      'Prova\\; parte 1\\, sala\\\\2\\nTrazer lápis',
    );
  });

  it('quebra linhas maiores que 75 octetos UTF-8 com CRLF + espaço', () => {
    const longLine = `DESCRIPTION:${'a'.repeat(160)}`;
    const folded = foldIcsLine(longLine);
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(2);
    for (let i = 0; i < parts.length; i++) {
      const bytes = new TextEncoder().encode(parts[i]).length;
      expect(bytes).toBeLessThanOrEqual(75);
      if (i > 0) {
        expect(parts[i].startsWith(' ')).toBe(true);
      }
    }
  });

  it('gera eventos de dia inteiro multi-dia com DTEND exclusivo (+1 dia)', () => {
    const event: UnifiedCalendarEvent = {
      id: 'acad_2026.2_matricula',
      type: 'academic',
      title: 'Solicitação de Matrícula (2026.2)',
      description: 'Período oficial no SIGAA',
      date: '2026-08-03',
      endDate: '2026-08-05',
      allDay: true,
      category: 'academic',
      categoryLabel: 'Matrícula',
      badgeVariant: 'blue',
      externalUrl: 'https://saa.unb.br/calendario.pdf',
    };

    const ics = generateIcsCalendar([event], {
      now: new Date('2026-08-01T12:00:00Z'),
    });

    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('UID:sarue-acad_2026.2_matricula@sarue.app.br\r\n');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260803\r\n');
    expect(ics).toContain('DTEND;VALUE=DATE:20260806\r\n');
    expect(ics).toContain('SUMMARY:Solicitação de Matrícula (2026.2)\r\n');
    expect(ics).toContain('URL:https://saa.unb.br/calendario.pdf\r\n');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('gera eventos com horário em America/Sao_Paulo e fallback de +1h quando sem endTime', () => {
    const event: UnifiedCalendarEvent = {
      id: 'manual_1',
      type: 'manual',
      title: 'Prova 1',
      date: '2026-09-10',
      startTime: '14:00',
      allDay: false,
      category: 'exam',
      categoryLabel: 'Prova',
      badgeVariant: 'green',
      courseCode: 'CIC0004',
      courseName: 'Algoritmos',
      location: 'PJC BT 015',
    };

    const ics = generateIcsCalendar([event], {
      now: new Date('2026-09-01T10:00:00Z'),
    });

    expect(ics).toContain('DTSTART;TZID=America/Sao_Paulo:20260910T140000\r\n');
    expect(ics).toContain('DTEND;TZID=America/Sao_Paulo:20260910T150000\r\n');
    expect(ics).toContain('SUMMARY:[CIC0004] Prova 1\r\n');
    expect(ics).toContain('LOCATION:PJC BT 015\r\n');
  });

  it('adiciona prefixo [✓] para tarefas concluídas sem duplicar código da matéria', () => {
    const summary = formatCalendarEventSummary({
      id: 'task_1',
      type: 'feed_task',
      title: 'CIC0004 — Lista 1',
      date: '2026-09-12',
      allDay: true,
      category: 'assignment',
      categoryLabel: 'Trabalho / Entrega',
      badgeVariant: 'yellow',
      courseCode: 'CIC0004',
      isCompleted: true,
    });
    expect(summary).toBe('[✓] CIC0004 — Lista 1');
  });
});
