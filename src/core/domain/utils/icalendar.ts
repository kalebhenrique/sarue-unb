import type { UnifiedCalendarEvent } from '../entities/user-calendar-event';

export interface IcsExportOptions {
  calendarName?: string;
  timeZone?: string;
  now?: Date;
}

const DEFAULT_CALENDAR_NAME = 'Saruê UnB';
const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

/**
 * Escapa caracteres especiais conforme RFC 5545 §3.3.11 (TEXT).
 */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Quebra linhas com mais de 75 octetos UTF-8 usando CRLF + espaço (RFC 5545 §3.1).
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) {
    return line;
  }

  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const char of line) {
    const charBytes = encoder.encode(char).length;
    const maxBytes = chunks.length === 0 ? 75 : 74; // linhas seguintes têm 1 byte de espaço prefixado
    if (currentBytes + charBytes > maxBytes && current.length > 0) {
      chunks.push(current);
      current = char;
      currentBytes = charBytes;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.join('\r\n ');
}

function sanitizeUidPart(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned.length > 0 ? cleaned : 'evt';
}

function formatUtcTimestamp(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function addDaysToIsoDate(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day + days));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toCompactDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

function normalizeTimeParts(time?: string): [number, number] | null {
  if (!time) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return [hh, mm];
}

function formatLocalDateTime(isoDate: string, hh: number, mm: number): string {
  const datePart = toCompactDate(isoDate);
  return `${datePart}T${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}00`;
}

export function formatCalendarEventSummary(event: UnifiedCalendarEvent): string {
  const prefixParts: string[] = [];
  if (event.isCompleted) {
    prefixParts.push('[✓]');
  }
  if (event.courseCode && !event.title.toUpperCase().includes(event.courseCode.toUpperCase())) {
    prefixParts.push(`[${event.courseCode}]`);
  }
  const prefix = prefixParts.length > 0 ? `${prefixParts.join(' ')} ` : '';
  return `${prefix}${event.title}`.trim();
}

export function formatCalendarEventDescription(event: UnifiedCalendarEvent): string {
  const lines: string[] = [];
  if (event.courseName) {
    const courseLine = event.courseCode
      ? `Disciplina: ${event.courseCode} — ${event.courseName}`
      : `Disciplina: ${event.courseName}`;
    lines.push(courseLine);
  }
  if (event.categoryLabel) {
    lines.push(`Categoria: ${event.categoryLabel}`);
  }
  if (event.description?.trim()) {
    lines.push('', event.description.trim());
  }
  if (event.externalUrl?.trim()) {
    lines.push('', `Link: ${event.externalUrl.trim()}`);
  }
  lines.push('', 'Exportado pelo Saruê UnB');
  return lines.join('\n').trim();
}

/**
 * Gera um arquivo iCalendar (.ics) válido segundo RFC 5545.
 */
export function generateIcsCalendar(
  events: UnifiedCalendarEvent[],
  options: IcsExportOptions = {},
): string {
  const calendarName = options.calendarName ?? DEFAULT_CALENDAR_NAME;
  const timeZone = options.timeZone ?? DEFAULT_TIMEZONE;
  const dtStamp = formatUtcTimestamp(options.now ?? new Date());

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Sarue UnB//Calendario//PT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    `X-WR-TIMEZONE:${timeZone}`,
    // Bloco VTIMEZONE padrão de Brasília (UTC-3, sem horário de verão desde 2019)
    'BEGIN:VTIMEZONE',
    `TZID:${timeZone}`,
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:-0300',
    'TZOFFSETTO:-0300',
    'TZNAME:BRT',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  for (const event of events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date)) continue;

    const uid = `sarue-${sanitizeUidPart(event.id)}@sarue.app.br`;
    const summary = formatCalendarEventSummary(event);
    const description = formatCalendarEventDescription(event);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtStamp}`);

    const startParts = !event.allDay ? normalizeTimeParts(event.startTime) : null;

    if (event.allDay || !startParts) {
      const endInclusive =
        event.endDate && /^\d{4}-\d{2}-\d{2}$/.test(event.endDate) && event.endDate >= event.date
          ? event.endDate
          : event.date;
      const endExclusive = addDaysToIsoDate(endInclusive, 1);
      lines.push(`DTSTART;VALUE=DATE:${toCompactDate(event.date)}`);
      lines.push(`DTEND;VALUE=DATE:${toCompactDate(endExclusive)}`);
    } else {
      const [startH, startM] = startParts;
      const endDateBase =
        event.endDate && /^\d{4}-\d{2}-\d{2}$/.test(event.endDate) && event.endDate >= event.date
          ? event.endDate
          : event.date;
      const endParts = normalizeTimeParts(event.endTime);

      let endDateStr = endDateBase;
      let endH: number;
      let endM: number;

      if (endParts) {
        [endH, endM] = endParts;
        // Garante que DTEND nunca fique antes ou igual a DTSTART no mesmo dia
        if (endDateStr === event.date && (endH < startH || (endH === startH && endM <= startM))) {
          const totalMins = startH * 60 + startM + 60;
          if (totalMins >= 24 * 60) {
            endDateStr = addDaysToIsoDate(event.date, 1);
            endH = Math.floor((totalMins - 24 * 60) / 60);
            endM = (totalMins - 24 * 60) % 60;
          } else {
            endH = Math.floor(totalMins / 60);
            endM = totalMins % 60;
          }
        }
      } else {
        const totalMins = startH * 60 + startM + 60;
        if (totalMins >= 24 * 60) {
          endDateStr = addDaysToIsoDate(event.date, 1);
          endH = Math.floor((totalMins - 24 * 60) / 60);
          endM = (totalMins - 24 * 60) % 60;
        } else {
          endH = Math.floor(totalMins / 60);
          endM = totalMins % 60;
        }
      }

      lines.push(`DTSTART;TZID=${timeZone}:${formatLocalDateTime(event.date, startH, startM)}`);
      lines.push(`DTEND;TZID=${timeZone}:${formatLocalDateTime(endDateStr, endH, endM)}`);
    }

    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    if (description) {
      lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
    }
    if (event.location?.trim()) {
      lines.push(`LOCATION:${escapeIcsText(event.location.trim())}`);
    }
    if (event.categoryLabel?.trim()) {
      lines.push(`CATEGORIES:${escapeIcsText(event.categoryLabel.trim())}`);
    }
    if (event.externalUrl?.trim()) {
      lines.push(`URL:${event.externalUrl.trim()}`);
    }
    lines.push('STATUS:CONFIRMED');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
