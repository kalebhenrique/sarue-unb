import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS,
  ExportCalendarIcsUseCase,
  GetAcademicCalendarUseCase,
  GetUnifiedCalendarEventsUseCase,
  SyncGoogleCalendarUseCase,
  type AcademicCalendar,
  type FeedItem,
  type UserCalendarEvent,
} from '@/core';
import { InMemoryFeedRepository } from '../infrastructure/in-memory-feed.repo';
import { InMemoryGoogleCalendarRepository } from '../infrastructure/in-memory-google-calendar.repo';
import { InMemoryUserEventsRepository } from '../infrastructure/in-memory-user-events.repo';

class StubAcademicCalendarUseCase extends GetAcademicCalendarUseCase {
  constructor(private readonly calendars: AcademicCalendar[]) {
    super();
  }
  override async execute(): Promise<AcademicCalendar[]> {
    return this.calendars;
  }
}

function createHarness() {
  const manualEvents: UserCalendarEvent[] = [
    {
      id: 'manual_1',
      title: 'Prova de Cálculo 1',
      date: '2026-09-20',
      startTime: '08:00',
      endTime: '09:50',
      allDay: false,
      category: 'exam',
      courseCode: 'MAT0025',
      courseName: 'Cálculo 1',
      createdAt: '2026-08-01T00:00:00Z',
      updatedAt: '2026-08-01T00:00:00Z',
    },
  ];

  const feedItems: FeedItem[] = [
    {
      id: 'feed_task_1',
      title: 'Lista 1',
      content: 'Resolver exercícios 1 a 5',
      courseName: 'Algoritmos',
      courseCode: 'CIC0004',
      platform: 'aprender3',
      itemType: 'assignment',
      createdAt: '2026-09-01T10:00:00-03:00',
      dueDate: '2026-09-22T23:59:00-03:00',
      isCompleted: false,
    },
  ];

  const academicCalendars: AcademicCalendar[] = [
    {
      semester: '2026.2',
      year: '2026',
      period: '2',
      label: '2026 • 2º semestre',
      isCurrent: true,
      periodoAulas: {
        inicio: '2026-08-10',
        fim: '2026-12-14',
        raw: '10/08 a 14/12/2026',
      },
    },
  ];

  const userEventsRepo = new InMemoryUserEventsRepository(manualEvents);
  const feedRepo = new InMemoryFeedRepository();
  void feedRepo.saveItems(feedItems);
  const academicUseCase = new StubAcademicCalendarUseCase(academicCalendars);
  const unifiedUseCase = new GetUnifiedCalendarEventsUseCase(
    userEventsRepo,
    academicUseCase,
    feedRepo,
  );
  const googleRepo = new InMemoryGoogleCalendarRepository();
  const syncUseCase = new SyncGoogleCalendarUseCase(googleRepo, unifiedUseCase);
  const exportIcsUseCase = new ExportCalendarIcsUseCase(unifiedUseCase);

  return {
    userEventsRepo,
    feedRepo,
    googleRepo,
    syncUseCase,
    exportIcsUseCase,
  };
}

describe('SyncGoogleCalendarUseCase & ExportCalendarIcsUseCase', () => {
  it('não faz chamadas quando desconectado', async () => {
    const { syncUseCase, googleRepo } = createHarness();
    const result = await syncUseCase.syncNow(DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS);
    expect(result).toBeNull();
    expect(googleRepo.upsertCalls).toBe(0);
    expect(googleRepo.deleteCalls).toBe(0);
  });

  it('faz diff incremental: cria na 1ª vez, 0 chamadas na 2ª, atualiza edição e deleta removidos', async () => {
    const { syncUseCase, googleRepo, userEventsRepo } = createHarness();
    await syncUseCase.connect();

    // 1ª sincronização: 1 manual + 1 feed_task + 2 acadêmicos (início/fim aulas) = 4 eventos
    const first = await syncUseCase.syncNow(DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS);
    expect(first).not.toBeNull();
    expect(first!.created).toBe(4);
    expect(first!.updated).toBe(0);
    expect(first!.deleted).toBe(0);
    expect(googleRepo.getRemoteEventCount()).toBe(4);

    // 2ª sincronização idêntica: 0 chamadas de escrita
    const upsertBefore = googleRepo.upsertCalls;
    const second = await syncUseCase.syncNow(DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS);
    expect(second!.created).toBe(0);
    expect(second!.updated).toBe(0);
    expect(second!.deleted).toBe(0);
    expect(second!.unchanged).toBe(4);
    expect(googleRepo.upsertCalls).toBe(upsertBefore);

    // Edita evento manual -> apenas 1 update
    await userEventsRepo.updateEvent({
      id: 'manual_1',
      title: 'Prova 1 de Cálculo (Sala alterada)',
      date: '2026-09-20',
      startTime: '08:00',
      endTime: '09:50',
      allDay: false,
      category: 'exam',
      location: 'ICC Sul',
      createdAt: '2026-08-01T00:00:00Z',
      updatedAt: '2026-08-02T00:00:00Z',
    });
    const third = await syncUseCase.syncNow(DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS);
    expect(third!.updated).toBe(1);
    expect(third!.unchanged).toBe(3);

    // Desmarca Calendário Acadêmico no filtro -> remove os 2 eventos acadêmicos do Google
    const fourth = await syncUseCase.syncNow({
      ...DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS,
      includeAcademic: false,
    });
    expect(fourth!.deleted).toBe(2);
    expect(fourth!.unchanged).toBe(2);
    expect(googleRepo.getRemoteEventCount()).toBe(2);
  });

  it('recupera automaticamente quando a agenda remota "Saruê UnB" é excluída (404)', async () => {
    const { syncUseCase, googleRepo } = createHarness();
    await syncUseCase.connect();
    googleRepo.simulateCalendarDeletedOnce = true;

    const summary = await syncUseCase.syncNow(DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS);
    expect(summary).not.toBeNull();
    expect(summary!.created).toBe(4);
    expect(googleRepo.getRemoteEventCount()).toBe(4);
  });

  it('exporta arquivo .ics respeitando os filtros de fonte', async () => {
    const { exportIcsUseCase } = createHarness();
    const res = await exportIcsUseCase.execute(
      {
        includeFeedTasks: true,
        includeManual: true,
        includeAcademic: false,
        includeCompletedTasks: true,
      },
      new Date('2026-09-01T12:00:00Z'),
    );

    expect(res.eventCount).toBe(2);
    expect(res.filename).toBe('sarue-agenda-2026-09-01.ics');
    expect(res.content).toContain('Prova de Cálculo 1');
    expect(res.content).toContain('Lista 1');
    expect(res.content).not.toContain('Início das Aulas');
  });
});
