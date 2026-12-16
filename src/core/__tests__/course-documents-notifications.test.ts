import { describe, expect, it } from 'vitest';
import { InMemoryFeedRepository } from '../infrastructure/in-memory-feed.repo';
import type { Course } from '../domain/entities/course';

const makeSigaaCourse = (docs?: Course['documents']): Course => ({
  id: 'sigaa-1614531',
  code: 'IFD0175',
  name: 'FISICA 2',
  semester: '2026.2',
  platform: 'sigaa',
  documents: docs,
});

describe('Course documents notifications', () => {
  it('não gera spam no primeiro snapshot e notifica apenas arquivos novos nos syncs seguintes', async () => {
    const repo = new InMemoryFeedRepository();

    // 1º sync com a feature: salva documentos sem notificar os antigos
    await repo.saveCourses([
      makeSigaaCourse([
        {
          id: 'doc-1',
          sigaaId: '100',
          title: 'Lista 1.pdf',
          topicTitle: 'Introdução',
          turmaId: '1614531',
        },
      ]),
    ]);
    expect(await repo.getUnreadDocumentNotifications()).toEqual([]);

    // 2º sync: professor adicionou um arquivo novo
    await repo.saveCourses([
      makeSigaaCourse([
        {
          id: 'doc-1',
          sigaaId: '100',
          title: 'Lista 1.pdf',
          topicTitle: 'Introdução',
          turmaId: '1614531',
        },
        {
          id: 'doc-2',
          sigaaId: '200',
          title: 'Fisica 2 2026.2 - resultados preliminares turma 02.pdf',
          topicTitle: 'Gravitação, Fluidos',
          turmaId: '1614531',
        },
      ]),
    ]);

    const unread = await repo.getUnreadDocumentNotifications();
    expect(unread).toHaveLength(1);
    expect(unread[0].documentTitle).toBe(
      'Fisica 2 2026.2 - resultados preliminares turma 02.pdf',
    );
    expect(unread[0].courseCode).toBe('IFD0175');

    // Dispensar remove da lista
    await repo.dismissDocumentNotification(unread[0].id);
    expect(await repo.getUnreadDocumentNotifications()).toEqual([]);
  });
});
