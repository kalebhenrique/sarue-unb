import type {
  AcademicCalendar,
  CalendarEventDeadline,
  CalendarEventPeriod,
} from '../domain/entities/academic-calendar';
import { deriveDefaultSemesters } from '../domain/entities/grade';
import { getBrasiliaTodayIso } from '../domain/utils/ru-menu-formatter';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizePeriod(
  period?: CalendarEventPeriod,
  maxDurationDays?: number,
): CalendarEventPeriod | undefined {
  if (!period) return undefined;
  let { inicio } = period;
  const { fim } = period;
  if (!ISO_DATE_RE.test(inicio) || !ISO_DATE_RE.test(fim)) {
    return undefined;
  }

  // Corrige intervalos de virada de ano salvos com o ano do semestre em vez do ano final
  // (ex: "04/01 a 08/01/2027" salvo como inicio="2026-01-04", fim="2027-01-08").
  const [iniYear, iniMonth] = inicio.split('-').map(Number);
  const [fimYear, fimMonth] = fim.split('-').map(Number);
  if (fimYear === iniYear + 1 && iniMonth <= fimMonth) {
    inicio = `${fimYear}-${inicio.slice(5)}`;
  }

  if (maxDurationDays !== undefined) {
    const startMs = Date.parse(`${inicio}T00:00:00Z`);
    const endMs = Date.parse(`${fim}T00:00:00Z`);
    const diffDays = (endMs - startMs) / 86_400_000;
    if (diffDays < 0 || diffDays > maxDurationDays) {
      return undefined;
    }
  }

  return inicio === period.inicio ? period : { ...period, inicio };
}

function sanitizeDeadline(deadline?: CalendarEventDeadline): CalendarEventDeadline | undefined {
  if (!deadline || !ISO_DATE_RE.test(deadline.limite)) {
    return undefined;
  }
  return deadline;
}

function sanitizeCalendar(cal: AcademicCalendar): AcademicCalendar {
  return {
    ...cal,
    periodoLetivo: sanitizePeriod(cal.periodoLetivo),
    periodoAulas: sanitizePeriod(cal.periodoAulas),
    periodoMatricula: sanitizePeriod(cal.periodoMatricula, 45),
    periodoRematricula: sanitizePeriod(cal.periodoRematricula, 45),
    periodoMatriculaExtraordinaria: sanitizePeriod(cal.periodoMatriculaExtraordinaria, 45),
    periodoRetirada: sanitizePeriod(cal.periodoRetirada, 45),
    periodoTrancamentoParcial: sanitizeDeadline(cal.periodoTrancamentoParcial),
    periodoTrancamentoGeral: sanitizeDeadline(cal.periodoTrancamentoGeral),
  };
}

/**
 * Verifica de forma síncrona se a data de referência já ultrapassou o fim
 * do período de matrícula extraordinária do calendário acadêmico.
 */
export function isCalendarPastExtraordinaryEnrollment(
  calendar: AcademicCalendar | null | undefined,
  refDate: Date = new Date(),
): boolean {
  const endStr = calendar?.periodoMatriculaExtraordinaria?.fim;
  if (!endStr) return false;
  const todayIso = getBrasiliaTodayIso(refDate);
  return todayIso > endStr;
}

export class GetAcademicCalendarUseCase {
  private cache: AcademicCalendar[] | null = null;
  private inflight: Promise<AcademicCalendar[]> | null = null;

  constructor(private fallbackCalendars: AcademicCalendar[] = []) {}

  private isTauriRuntime(): boolean {
    return (
      typeof window !== 'undefined' &&
      '__TAURI_INTERNALS__' in (window as unknown as Record<string, unknown>)
    );
  }

  /**
   * Obtém a lista completa de calendários acadêmicos disponíveis.
   * No Tauri, busca o CDN (gh-pages) via comando Rust; em caso de falha ou fora do Tauri,
   * faz fallback para o bundle local (/data/calendars.json).
   * Deduplica chamadas concorrentes em voo (boot / SyncContext / useGrade).
   */
  async execute(): Promise<AcademicCalendar[]> {
    if (this.cache && this.cache.length > 0) {
      return this.cache;
    }

    if (this.inflight) {
      return this.inflight;
    }

    this.inflight = this.fetchCalendars().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async fetchCalendars(): Promise<AcademicCalendar[]> {

    if (this.isTauriRuntime()) {
      try {
        const { commands } = await import('../infrastructure/bindings');
        const res = await commands.fetchAcademicCalendarsCdn();
        if (res.status === 'ok') {
          const list = JSON.parse(res.data) as AcademicCalendar[];
          if (Array.isArray(list) && list.length > 0) {
            const sanitized = list.map(sanitizeCalendar);
            this.cache = sanitized;
            return sanitized;
          }
        }
      } catch {
        // Fallback para /data/calendars.json embutido no app
      }
    }

    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetch('/data/calendars.json');
        if (res.ok) {
          const list = (await res.json()) as AcademicCalendar[];
          if (Array.isArray(list) && list.length > 0) {
            const sanitized = list.map(sanitizeCalendar);
            this.cache = sanitized;
            return sanitized;
          }
        }
      } catch {
        // Fallback para cache ou sementes locais em caso de indisponibilidade
      }
    }

    if (this.fallbackCalendars.length > 0) {
      const sanitized = this.fallbackCalendars.map(sanitizeCalendar);
      this.cache = sanitized;
      return sanitized;
    }

    // Semente institucional padrão
    const defaultList: AcademicCalendar[] = [
      {
        semester: '2026.2',
        year: '2026',
        period: '2',
        label: '2026 • 2º semestre',
        isCurrent: true,
        periodoLetivo: {
          inicio: '2026-07-22',
          fim: '2026-12-19',
          raw: '22/07/2026 a 19/12/2026',
        },
        periodoAulas: {
          inicio: '2026-08-10',
          fim: '2026-12-14',
          raw: '10/08/2026 a 14/12/2026',
        },
        periodoMatricula: {
          inicio: '2026-07-27',
          fim: '2026-07-29',
          raw: '27/07 a 29/07/2026',
        },
        periodoRematricula: {
          inicio: '2026-08-03',
          fim: '2026-08-04',
          raw: '03/08 e 04/08/2026',
        },
        periodoMatriculaExtraordinaria: {
          inicio: '2026-08-07',
          fim: '2026-08-14',
          raw: '07/08 a 14/08/2026',
        },
        periodoRetirada: {
          inicio: '2026-08-07',
          fim: '2026-08-14',
          raw: '07/08 a 14/08/2026',
        },
        periodoTrancamentoParcial: {
          limite: '2026-10-09',
          raw: 'Até 09/10/2026',
        },
        periodoTrancamentoGeral: {
          limite: '2026-11-12',
          raw: 'Até 12/11/2026',
        },
        pdfUrl: 'https://saa.unb.br/wp-content/uploads/2026/10/2026_2_Calend_Ativ_Grad_02_10_2026.pdf',
        updatedAt: '2026-10-15T00:00:00.000Z',
      },
    ];

    this.cache = defaultList;
    return defaultList;
  }

  /**
   * Obtém o calendário de um semestre específico.
   */
  async getCalendar(year: string, period: string): Promise<AcademicCalendar | null> {
    const list = await this.execute();
    return list.find((c) => c.year === year && c.period === period) || null;
  }

  /**
   * Identifica se as aulas ou período letivo do semestre indicado já iniciaram em relação à data de referência.
   */
  async isSemesterStarted(year: string, period: string, refDate: Date = new Date()): Promise<boolean> {
    const calendar = await this.getCalendar(year, period);
    if (!calendar) {
      // Sem calendário oficial carregado, verifica contra o semestre corrente derivado do relógio
      const [currentSem] = deriveDefaultSemesters(refDate);
      return year === currentSem.year && period === currentSem.period;
    }

    const startDateStr = calendar.periodoAulas?.inicio || calendar.periodoLetivo?.inicio;
    if (!startDateStr) {
      return Boolean(calendar.isCurrent);
    }

    const start = new Date(`${startDateStr}T00:00:00`);
    return refDate.getTime() >= start.getTime();
  }

  /**
   * Indica se o período de matrícula extraordinária do semestre já encerrou.
   */
  async isPastExtraordinaryEnrollment(
    year: string,
    period: string,
    refDate: Date = new Date(),
  ): Promise<boolean> {
    const calendar = await this.getCalendar(year, period);
    return isCalendarPastExtraordinaryEnrollment(calendar, refDate);
  }
}
