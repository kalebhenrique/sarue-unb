import {
  filterEventsForExternalCalendar,
  type CalendarExportFilter,
} from '../domain/entities/google-calendar-sync';
import { generateIcsCalendar } from '../domain/utils/icalendar';
import type { GetUnifiedCalendarEventsUseCase } from './get-unified-calendar-events.use-case';

export interface ExportCalendarIcsResult {
  content: string;
  filename: string;
  eventCount: number;
}

export class ExportCalendarIcsUseCase {
  constructor(
    private readonly getUnifiedCalendarEvents: GetUnifiedCalendarEventsUseCase,
  ) {}

  async execute(
    filter: CalendarExportFilter,
    now: Date = new Date(),
  ): Promise<ExportCalendarIcsResult> {
    const allEvents = await this.getUnifiedCalendarEvents.execute({
      includeAcademic: filter.includeAcademic,
      includeManual: filter.includeManual,
      includeFeedTasks: filter.includeFeedTasks,
    });

    const filtered = filterEventsForExternalCalendar(allEvents, filter);
    const content = generateIcsCalendar(filtered, { now });

    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const filename = `sarue-agenda-${y}-${m}-${d}.ics`;

    return {
      content,
      filename,
      eventCount: filtered.length,
    };
  }
}
