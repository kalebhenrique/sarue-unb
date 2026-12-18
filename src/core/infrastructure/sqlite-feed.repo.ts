import type { FeedAttachment, FeedItem, PlatformType, FeedItemType } from '../domain/entities/feed-item';
import type {
  Course,
  CourseAssociation,
  CourseDocument,
  CourseDocumentNotification,
  TeachingPlan,
} from '../domain/entities/course';
import type {
  IFeedRepository,
  FeedFilterOptions,
  FeedItemStateUpdate,
} from '../domain/interfaces/feed-repo.interface';

import type Database from '@tauri-apps/plugin-sql';

function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

interface SqliteFeedItemRow {
  id: string;
  platform: string;
  title: string;
  content: string;
  course_name: string;
  course_code: string;
  author: string | null;
  item_type: string;
  created_at: string;
  due_date: string | null;
  is_completed: number;
  is_hidden: number; // coluna legada: representa "arquivado"
  external_url: string | null;
  semester?: string | null;
  attachments?: string | null;
}

interface SqliteCourseRow {
  id: string;
  code: string;
  name: string;
  semester: string;
  platform: string;
  professor: string | null;
  classroom: string | null;
  schedule: string | null;
  turma: string | null;
  unread_count: number;
  pending_assignments_count: number;
  url: string | null;
  absences: number | null;
  max_absences: number | null;
  teaching_plan: string | null;
  documents: string | null;
}

interface SqliteCourseDocumentNotificationRow {
  id: string;
  course_id: string;
  course_code: string;
  course_name: string;
  turma_id: string;
  sigaa_id: string | null;
  document_id: string;
  document_title: string;
  topic_title: string | null;
  detected_at: string;
}

function parseTeachingPlanJson(raw: string | null | undefined): TeachingPlan | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as TeachingPlan) : undefined;
  } catch {
    return undefined;
  }
}

function parseFeedAttachmentsJson(raw: string | null | undefined): FeedAttachment[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FeedAttachment[]) : undefined;
  } catch {
    return undefined;
  }
}

function parseCourseDocumentsJson(raw: string | null | undefined): CourseDocument[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CourseDocument[]) : undefined;
  } catch {
    return undefined;
  }
}

interface SqliteCourseAssociationRow {
  aprender_course_id: string;
  sigaa_course_id: string | null;
  is_ignored: number;
  updated_at: string;
}

// Cache global de conexão com o banco SQLite
let cachedDbPromise: Promise<Database | null> | null = null;

// Espelho em memória para ambientes sem Tauri (testes unitários e prévia web)
const inMemoryItems = new Map<string, FeedItem>();
const inMemoryManuallyUnarchived = new Set<string>();
const inMemoryCourses = new Map<string, Course>();
const inMemoryAssociations = new Map<string, CourseAssociation>();
const inMemoryDocumentNotifications = new Map<string, CourseDocumentNotification>();

const SQLITE_HOUSEKEEPING_KEY = 'sarue_sqlite_housekeeping_v6';
const SQLITE_BATCH_CHUNK_SIZE = 25;

function hasCompletedHousekeeping(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      window.localStorage?.getItem(SQLITE_HOUSEKEEPING_KEY) === '1'
    );
  } catch {
    return false;
  }
}

function markHousekeepingCompleted(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SQLITE_HOUSEKEEPING_KEY, '1');
    }
  } catch {}
}

const DB_LOAD_RETRY_DELAYS_MS = [150, 400, 800];

export async function getDatabase(): Promise<Database | null> {
  if (!isTauriEnvironment()) return null;

  if (!cachedDbPromise) {
    let loadPromise: Promise<Database | null> | null = null;
    loadPromise = (async (): Promise<Database | null> => {
      try {
        const { default: Database } = await import('@tauri-apps/plugin-sql');
        const { SQLITE_DB_NAME } = await import('./db-config');

        let db: Database | null = null;
        let lastErr: unknown = null;
        for (let attempt = 0; attempt <= DB_LOAD_RETRY_DELAYS_MS.length; attempt++) {
          try {
            db = await Database.load(SQLITE_DB_NAME);
            break;
          } catch (err) {
            lastErr = err;
            const delay = DB_LOAD_RETRY_DELAYS_MS[attempt];
            if (delay !== undefined) {
              await new Promise((resolve) => setTimeout(resolve, delay));
            }
          }
        }
        if (!db) {
          throw lastErr ?? new Error('Falha ao carregar SQLite');
        }

        try {
          await db.execute('PRAGMA busy_timeout = 5000;');
          await db.execute('PRAGMA journal_mode = WAL;');
          await db.execute('PRAGMA synchronous = NORMAL;');
        } catch {}

        if (!hasCompletedHousekeeping()) {
          // Garante compatibilidade transparente com bases locais legadas pré-migrações (roda 1x por versão)
          try { await db.execute('ALTER TABLE courses ADD COLUMN url TEXT;'); } catch {}
          try { await db.execute('ALTER TABLE courses ADD COLUMN turma TEXT;'); } catch {}
          try { await db.execute('ALTER TABLE courses ADD COLUMN absences INTEGER;'); } catch {}
          try { await db.execute('ALTER TABLE courses ADD COLUMN max_absences INTEGER;'); } catch {}
          try { await db.execute('ALTER TABLE courses ADD COLUMN teaching_plan TEXT;'); } catch {}
          try { await db.execute('ALTER TABLE feed_items ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0;'); } catch {}
          try { await db.execute('ALTER TABLE feed_items ADD COLUMN external_url TEXT;'); } catch {}
          try {
            const ruCols = await db.select<{ name: string }[]>(
              'PRAGMA table_info(ru_menus);'
            );
            if (ruCols.length > 0 && !ruCols.some((c) => c.name === 'payload')) {
              await db.execute('DROP TABLE IF EXISTS ru_menus;');
            }
            await db.execute(`CREATE TABLE IF NOT EXISTS ru_menus (
              campus TEXT NOT NULL,
              date TEXT NOT NULL,
              payload TEXT NOT NULL,
              updated_at TEXT NOT NULL,
              PRIMARY KEY (campus, date)
            );`);

            const walletCols = await db.select<{ name: string }[]>(
              'PRAGMA table_info(student_wallet);'
            );
            if (
              walletCols.length > 0 &&
              !walletCols.some((c) => c.name === 'payload')
            ) {
              await db.execute('DROP TABLE IF EXISTS student_wallet;');
            }
            await db.execute(`CREATE TABLE IF NOT EXISTS student_wallet (
              id TEXT PRIMARY KEY,
              payload TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );`);
          } catch {}

          // Remove dados legados do MoodleMat (plataforma descontinuada) e banners antigos do Teams
          try {
            await db.execute("DELETE FROM courses WHERE platform = 'moodlemat';");
            await db.execute("DELETE FROM feed_items WHERE platform = 'moodlemat';");
            await db.execute("DELETE FROM courses WHERE platform = 'teams' AND (name LIKE '%language%' OR name LIKE '%restart%' OR name LIKE '%notifica%' OR name LIKE '%announcement%' OR name LIKE '%join or create%' OR name LIKE '%classes%' OR name LIKE '%equipes%' OR name = 'TEAMS');");
            await db.execute("DELETE FROM feed_items WHERE platform = 'teams' AND (title LIKE '%desktop notifications%' OR title LIKE '%Apply and restart%' OR title LIKE '%Stay in the know%' OR title LIKE '%restart for change language%' OR content LIKE '%Stay in the know%' OR title LIKE '%Aviso: OAC Prof Ricardo Jacobi%');");
            // Remove duplicatas antigas do fallback DOM (teams-dom-*) quando já existe postagem da API (teams-post-*) para a mesma turma
            await db.execute(`DELETE FROM feed_items
              WHERE platform = 'teams'
                AND id LIKE 'teams-dom-%'
                AND EXISTS (
                  SELECT 1 FROM feed_items api
                  WHERE api.platform = 'teams'
                    AND api.id LIKE 'teams-post-%'
                    AND LOWER(api.course_name) = LOWER(feed_items.course_name)
                );`);
            // Remove eventuais duplicatas exatas remanescentes no Teams (mesma turma, título e minuto)
            await db.execute(`DELETE FROM feed_items
              WHERE platform = 'teams'
                AND rowid NOT IN (
                  SELECT MIN(rowid)
                  FROM feed_items
                  WHERE platform = 'teams'
                  GROUP BY LOWER(course_name), LOWER(title), SUBSTR(created_at, 1, 16)
                );`);
            await db.execute("DELETE FROM feed_items WHERE platform = 'sigaa' AND (title LIKE '%SimpleTogglePanelManager%' OR content LIKE '%SimpleTogglePanelManager%');");
            markHousekeepingCompleted();
          } catch (e) {
            console.warn('Erro ao limpar dados legados no SQLite:', e);
          }
        }

        return db;
      } catch (err) {
        // Nunca cacheia `null` para o resto da sessão: permite reconectar nas próximas operações
        if (cachedDbPromise === loadPromise) {
          cachedDbPromise = null;
        }
        console.warn('SQLite nativo não inicializado, operando com espelho em memória:', err);
        return null;
      }
    })();
    cachedDbPromise = loadPromise;
  }

  return cachedDbPromise;
}

export class SqliteFeedRepository implements IFeedRepository {
  async getItems(filters?: FeedFilterOptions): Promise<FeedItem[]> {
    const db = await getDatabase();

    if (db) {
      try {
        let query = 'SELECT * FROM feed_items WHERE 1=1';
        const params: (string | number)[] = [];

        if (filters?.onlyArchived) {
          query += ' AND is_hidden = 1';
        } else if (!filters?.includeArchived) {
          query += ' AND (is_hidden = 0 OR is_hidden IS NULL)';
        }

        if (filters) {
          if (filters.platform && filters.platform !== 'all') {
            params.push(filters.platform);
            query += ` AND platform = $${params.length}`;
          }

          if (filters.itemType && filters.itemType !== 'all') {
            params.push(filters.itemType);
            query += ` AND item_type = $${params.length}`;
          }

          if (filters.courseCode) {
            params.push(filters.courseCode);
            query += ` AND course_code = $${params.length}`;
          }

          if (filters.courseCodes && filters.courseCodes.length > 0) {
            const placeholders = filters.courseCodes
              .map((c) => {
                params.push(c);
                return `$${params.length}`;
              })
              .join(', ');
            query += ` AND course_code IN (${placeholders})`;
          }

          if (filters.courseNames && filters.courseNames.length > 0) {
            const placeholders = filters.courseNames
              .map((n) => {
                params.push(n);
                return `$${params.length}`;
              })
              .join(', ');
            query += ` AND course_name IN (${placeholders})`;
          }

          if (filters.searchQuery && filters.searchQuery.trim().length > 0) {
            params.push(`%${filters.searchQuery.trim().toLowerCase()}%`);
            query += ` AND (LOWER(title) LIKE $${params.length} OR LOWER(content) LIKE $${params.length} OR LOWER(course_name) LIKE $${params.length})`;
          }
        }

        query += ' ORDER BY created_at DESC';

        const rows: SqliteFeedItemRow[] = await db.select(query, params);

        const items: FeedItem[] = rows.map((row) => ({
          id: row.id,
          platform: row.platform as PlatformType,
          title: row.title,
          content: row.content,
          courseName: row.course_name,
          courseCode: row.course_code,
          author: row.author ?? undefined,
          itemType: row.item_type as FeedItemType,
          createdAt: row.created_at,
          dueDate: row.due_date ?? undefined,
          isCompleted: Boolean(row.is_completed),
          isArchived: Boolean(row.is_hidden),
          externalUrl: row.external_url ?? undefined,
          semester: row.semester ?? undefined,
          attachments: parseFeedAttachmentsJson(row.attachments),
        }));

        // Atualiza espelho
        for (const item of items) {
          inMemoryItems.set(item.id, item);
        }

        return items;
      } catch (e) {
        console.warn('Erro ao consultar feed no SQLite, utilizando espelho:', e);
      }
    }

    // Fallback para espelho em memória
    let result = Array.from(inMemoryItems.values());

    if (filters?.onlyArchived) {
      result = result.filter((item) => Boolean(item.isArchived));
    } else if (!filters?.includeArchived) {
      result = result.filter((item) => !item.isArchived);
    }

    if (filters) {
      if (filters.platform && filters.platform !== 'all') {
        result = result.filter((item) => item.platform === filters.platform);
      }
      if (filters.itemType && filters.itemType !== 'all') {
        result = result.filter((item) => item.itemType === filters.itemType);
      }
      if (filters.courseCode) {
        result = result.filter((item) => item.courseCode === filters.courseCode);
      }
      if (filters.courseCodes && filters.courseCodes.length > 0) {
        result = result.filter((item) => item.courseCode && filters.courseCodes!.includes(item.courseCode));
      }
      if (filters.courseNames && filters.courseNames.length > 0) {
        result = result.filter((item) => filters.courseNames!.includes(item.courseName));
      }
      if (filters.searchQuery && filters.searchQuery.trim().length > 0) {
        const q = filters.searchQuery.toLowerCase();
        result = result.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            item.content.toLowerCase().includes(q) ||
            item.courseName.toLowerCase().includes(q)
        );
      }
    }

    return result.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  async saveItems(newItems: FeedItem[]): Promise<void> {
    // Cursos do Teams que receberam postagens oficiais da API substituem itens antigos de fallback DOM
    const teamsApiCourseKeys = new Set<string>();
    for (const item of newItems) {
      if (item.platform === 'teams' && item.id.startsWith('teams-post-')) {
        if (item.courseName) teamsApiCourseKeys.add(item.courseName.toLowerCase());
        if (item.courseCode) teamsApiCourseKeys.add(item.courseCode.toLowerCase());
      }
    }

    if (teamsApiCourseKeys.size > 0) {
      for (const [id, existing] of inMemoryItems.entries()) {
        if (
          existing.platform === 'teams' &&
          id.startsWith('teams-dom-') &&
          (teamsApiCourseKeys.has((existing.courseName || '').toLowerCase()) ||
            teamsApiCourseKeys.has((existing.courseCode || '').toLowerCase()))
        ) {
          inMemoryItems.delete(id);
        }
      }
    }

    for (const item of newItems) {
      const existing = inMemoryItems.get(item.id);
      inMemoryItems.set(item.id, {
        ...item,
        semester: item.semester ?? existing?.semester,
        attachments: item.attachments ?? existing?.attachments,
        isCompleted: Boolean(existing?.isCompleted || item.isCompleted),
        isArchived: Boolean(existing?.isArchived || item.isArchived),
      });
    }

    const db = await getDatabase();
    if (db && newItems.length > 0) {
      try {
        if (teamsApiCourseKeys.size > 0) {
          const keysArr = Array.from(teamsApiCourseKeys);
          const placeholders = keysArr.map((_, idx) => `$${idx + 1}`).join(', ');
          await db.execute(
            `DELETE FROM feed_items
             WHERE platform = 'teams'
               AND id LIKE 'teams-dom-%'
               AND (LOWER(course_name) IN (${placeholders}) OR LOWER(course_code) IN (${placeholders}));`,
            keysArr
          );
        }

        for (let i = 0; i < newItems.length; i += SQLITE_BATCH_CHUNK_SIZE) {
          const chunk = newItems.slice(i, i + SQLITE_BATCH_CHUNK_SIZE);
          const params: (string | number | null)[] = [];
          const valuesPlaceholders = chunk
            .map((item) => {
              const base = params.length;
              params.push(
                item.id,
                item.platform,
                item.title,
                item.content,
                item.courseName,
                item.courseCode || item.courseName || '',
                item.author ?? null,
                item.itemType,
                item.createdAt,
                item.dueDate ?? null,
                item.isCompleted ? 1 : 0,
                item.isArchived ? 1 : 0,
                item.externalUrl ?? null,
                item.semester ?? null,
                item.attachments && item.attachments.length > 0
                  ? JSON.stringify(item.attachments)
                  : null
              );
              return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13}, $${base + 14}, $${base + 15})`;
            })
            .join(', ');

          await db.execute(
            `INSERT INTO feed_items (
              id, platform, title, content, course_name, course_code, author, item_type, created_at, due_date, is_completed, is_hidden, external_url, semester, attachments
            ) VALUES ${valuesPlaceholders}
            ON CONFLICT(id) DO UPDATE SET
              title = excluded.title,
              content = excluded.content,
              course_name = excluded.course_name,
              course_code = excluded.course_code,
              author = excluded.author,
              item_type = excluded.item_type,
              created_at = excluded.created_at,
              due_date = excluded.due_date,
              is_completed = MAX(feed_items.is_completed, excluded.is_completed),
              external_url = excluded.external_url,
              semester = COALESCE(excluded.semester, feed_items.semester),
              attachments = COALESCE(excluded.attachments, feed_items.attachments);`,
            params
          );
        }
      } catch (e) {
        console.warn('Erro ao persistir items no SQLite:', e);
      }
    }
  }

  async markItemAsCompleted(id: string, isCompleted: boolean): Promise<void> {
    const existing = inMemoryItems.get(id);
    if (existing) {
      inMemoryItems.set(id, { ...existing, isCompleted });
    }

    const db = await getDatabase();
    if (db) {
      try {
        await db.execute('UPDATE feed_items SET is_completed = $1 WHERE id = $2', [
          isCompleted ? 1 : 0,
          id,
        ]);
      } catch (e) {
        console.warn('Erro ao atualizar status de conclusão no SQLite:', e);
      }
    }
  }

  async markItemsAsCompletedBatch(ids: string[], isCompleted: boolean): Promise<void> {
    if (ids.length === 0) return;
    for (const id of ids) {
      const existing = inMemoryItems.get(id);
      if (existing) {
        inMemoryItems.set(id, { ...existing, isCompleted });
      }
    }

    const db = await getDatabase();
    if (db) {
      try {
        const flag = isCompleted ? 1 : 0;
        for (let i = 0; i < ids.length; i += SQLITE_BATCH_CHUNK_SIZE) {
          const chunk = ids.slice(i, i + SQLITE_BATCH_CHUNK_SIZE);
          const placeholders = chunk.map((_, idx) => `$${idx + 2}`).join(', ');
          await db.execute(
            `UPDATE feed_items SET is_completed = $1 WHERE id IN (${placeholders})`,
            [flag, ...chunk],
          );
        }
      } catch (e) {
        console.warn('Erro ao atualizar status de conclusão em lote no SQLite:', e);
      }
    }
  }

  async archiveItem(id: string, isArchived: boolean): Promise<void> {
    const existing = inMemoryItems.get(id);
    if (existing) {
      inMemoryItems.set(id, { ...existing, isArchived });
    }
    if (isArchived) {
      inMemoryManuallyUnarchived.delete(id);
    } else {
      inMemoryManuallyUnarchived.add(id);
    }

    const db = await getDatabase();
    if (db) {
      try {
        await db.execute(
          'UPDATE feed_items SET is_hidden = $1, manually_unarchived = $2 WHERE id = $3',
          [isArchived ? 1 : 0, isArchived ? 0 : 1, id],
        );
      } catch (e) {
        console.warn('Erro ao atualizar status de arquivamento no SQLite:', e);
      }
    }
  }

  async archiveItemsBatch(ids: string[], isArchived: boolean): Promise<void> {
    if (ids.length === 0) return;
    for (const id of ids) {
      const existing = inMemoryItems.get(id);
      if (existing) {
        inMemoryItems.set(id, { ...existing, isArchived });
      }
      if (isArchived) {
        inMemoryManuallyUnarchived.delete(id);
      } else {
        inMemoryManuallyUnarchived.add(id);
      }
    }

    const db = await getDatabase();
    if (db) {
      try {
        const hiddenFlag = isArchived ? 1 : 0;
        const unarchivedFlag = isArchived ? 0 : 1;
        for (let i = 0; i < ids.length; i += SQLITE_BATCH_CHUNK_SIZE) {
          const chunk = ids.slice(i, i + SQLITE_BATCH_CHUNK_SIZE);
          const placeholders = chunk.map((_, idx) => `$${idx + 3}`).join(', ');
          await db.execute(
            `UPDATE feed_items SET is_hidden = $1, manually_unarchived = $2 WHERE id IN (${placeholders})`,
            [hiddenFlag, unarchivedFlag, ...chunk],
          );
        }
      } catch (e) {
        console.warn('Erro ao atualizar arquivamento em lote no SQLite:', e);
      }
    }
  }

  async autoArchiveItems(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    for (const id of ids) {
      if (inMemoryManuallyUnarchived.has(id)) continue;
      const existing = inMemoryItems.get(id);
      if (existing && !existing.isArchived) {
        inMemoryItems.set(id, { ...existing, isArchived: true });
      }
    }

    const db = await getDatabase();
    if (db) {
      try {
        for (let i = 0; i < ids.length; i += SQLITE_BATCH_CHUNK_SIZE) {
          const chunk = ids.slice(i, i + SQLITE_BATCH_CHUNK_SIZE);
          const placeholders = chunk.map((_, idx) => `$${idx + 1}`).join(', ');
          await db.execute(
            `UPDATE feed_items
             SET is_hidden = 1
             WHERE id IN (${placeholders})
               AND (manually_unarchived = 0 OR manually_unarchived IS NULL)`,
            chunk,
          );
        }
      } catch (e) {
        console.warn('Erro ao arquivar automaticamente itens no SQLite:', e);
      }
    }
  }

  async deleteItem(id: string): Promise<void> {
    inMemoryItems.delete(id);
    inMemoryManuallyUnarchived.delete(id);

    const db = await getDatabase();
    if (db) {
      try {
        await db.execute('DELETE FROM feed_items WHERE id = $1', [id]);
      } catch (e) {
        console.warn('Erro ao apagar item do feed no SQLite:', e);
      }
    }
  }

  async deleteItemsBatch(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    for (const id of ids) {
      inMemoryItems.delete(id);
      inMemoryManuallyUnarchived.delete(id);
    }

    const db = await getDatabase();
    if (db) {
      try {
        for (let i = 0; i < ids.length; i += SQLITE_BATCH_CHUNK_SIZE) {
          const chunk = ids.slice(i, i + SQLITE_BATCH_CHUNK_SIZE);
          const placeholders = chunk.map((_, idx) => `$${idx + 1}`).join(', ');
          await db.execute(
            `DELETE FROM feed_items WHERE id IN (${placeholders})`,
            chunk,
          );
        }
      } catch (e) {
        console.warn('Erro ao apagar itens do feed em lote no SQLite:', e);
      }
    }
  }

  async applyFeedStatesBatch(states: FeedItemStateUpdate[]): Promise<void> {
    if (states.length === 0) return;
    for (const state of states) {
      const existing = inMemoryItems.get(state.id);
      if (existing) {
        inMemoryItems.set(state.id, {
          ...existing,
          isCompleted: state.isCompleted,
          isArchived: state.isArchived,
        });
      }
      if (state.isArchived) {
        inMemoryManuallyUnarchived.delete(state.id);
      } else {
        inMemoryManuallyUnarchived.add(state.id);
      }
    }

    const db = await getDatabase();
    if (db) {
      try {
        for (let i = 0; i < states.length; i += SQLITE_BATCH_CHUNK_SIZE) {
          const chunk = states.slice(i, i + SQLITE_BATCH_CHUNK_SIZE);
          const params: (string | number)[] = [];
          const completedCases: string[] = [];
          const hiddenCases: string[] = [];
          const unarchivedCases: string[] = [];
          const idPlaceholders: string[] = [];

          for (const state of chunk) {
            const base = params.length;
            const idParam = `$${base + 1}`;
            const completedParam = `$${base + 2}`;
            const hiddenParam = `$${base + 3}`;
            const unarchivedParam = `$${base + 4}`;
            params.push(
              state.id,
              state.isCompleted ? 1 : 0,
              state.isArchived ? 1 : 0,
              state.isArchived ? 0 : 1,
            );
            completedCases.push(`WHEN ${idParam} THEN ${completedParam}`);
            hiddenCases.push(`WHEN ${idParam} THEN ${hiddenParam}`);
            unarchivedCases.push(`WHEN ${idParam} THEN ${unarchivedParam}`);
            idPlaceholders.push(idParam);
          }

          await db.execute(
            `UPDATE feed_items
             SET is_completed = CASE id ${completedCases.join(' ')} ELSE is_completed END,
                 is_hidden = CASE id ${hiddenCases.join(' ')} ELSE is_hidden END,
                 manually_unarchived = CASE id ${unarchivedCases.join(' ')} ELSE manually_unarchived END
             WHERE id IN (${idPlaceholders.join(', ')})`,
            params,
          );
        }
      } catch (e) {
        console.warn('Erro ao aplicar estados do feed em lote no SQLite:', e);
      }
    }
  }

  async getCourses(): Promise<Course[]> {
    const db = await getDatabase();

    if (db) {
      try {
        const rows: SqliteCourseRow[] = await db.select(
          'SELECT * FROM courses ORDER BY name ASC'
        );

        const courses: Course[] = rows.map((row) => ({
          id: row.id,
          code: row.code,
          name: row.name,
          semester: row.semester,
          platform: row.platform as PlatformType,
          professor: row.professor ?? undefined,
          classroom: row.classroom ?? undefined,
          schedule: row.schedule ?? undefined,
          turma: row.turma ?? undefined,
          unreadCount: Number(row.unread_count || 0),
          pendingAssignmentsCount: Number(row.pending_assignments_count || 0),
          url: row.url ?? undefined,
          absences: row.absences !== null && row.absences !== undefined ? Number(row.absences) : undefined,
          maxAbsences: row.max_absences !== null && row.max_absences !== undefined ? Number(row.max_absences) : undefined,
          teachingPlan: parseTeachingPlanJson(row.teaching_plan),
          documents: parseCourseDocumentsJson(row.documents),
        }));

        for (const c of courses) {
          inMemoryCourses.set(c.id, c);
        }

        return courses;
      } catch (e) {
        console.warn('Erro ao carregar turmas no SQLite, utilizando espelho:', e);
      }
    }

    return Array.from(inMemoryCourses.values());
  }

  async saveCourses(newCourses: Course[]): Promise<void> {
    const hasTeamsCourses = newCourses.some((c) => c.platform === 'teams');
    if (hasTeamsCourses) {
      for (const [id, existing] of inMemoryCourses.entries()) {
        if (existing.platform === 'teams') {
          inMemoryCourses.delete(id);
        }
      }
    }

    const db = await getDatabase();
    const prevDocsByCourseId = new Map<string, Set<string>>();

    if (db) {
      try {
        const prevRows: { id: string; documents: string | null }[] = await db.select(
          "SELECT id, documents FROM courses WHERE platform = 'sigaa'"
        );
        for (const r of prevRows) {
          if (r.documents !== null && r.documents !== undefined) {
            const parsed = parseCourseDocumentsJson(r.documents) ?? [];
            prevDocsByCourseId.set(r.id, new Set(parsed.map((d) => d.id)));
          }
        }
      } catch {}
    } else {
      for (const [id, existing] of inMemoryCourses.entries()) {
        if (existing.platform === 'sigaa' && existing.documents !== undefined) {
          prevDocsByCourseId.set(id, new Set(existing.documents.map((d) => d.id)));
        }
      }
    }

    const newlyDetectedNotifications: CourseDocumentNotification[] = [];
    const detectedAt = new Date().toISOString();
    for (const course of newCourses) {
      if (course.platform === 'sigaa' && Array.isArray(course.documents)) {
        const prevIds = prevDocsByCourseId.get(course.id);
        // Só notifica se a turma já possuía snapshot anterior de documentos (evita spam inicial)
        if (prevIds) {
          for (const doc of course.documents) {
            if (!prevIds.has(doc.id)) {
              const notif: CourseDocumentNotification = {
                id: doc.id,
                courseId: course.id,
                courseCode: course.code,
                courseName: course.name,
                turmaId: doc.turmaId,
                sigaaId: doc.sigaaId ?? null,
                documentId: doc.id,
                documentTitle: doc.title,
                topicTitle: doc.topicTitle ?? null,
                detectedAt,
              };
              newlyDetectedNotifications.push(notif);
              inMemoryDocumentNotifications.set(notif.id, notif);
            }
          }
        }
      }
      inMemoryCourses.set(course.id, { ...course });
    }

    if (db) {
      try {
        if (hasTeamsCourses) {
          await db.execute("DELETE FROM courses WHERE platform = 'teams';");
        }
        for (let i = 0; i < newCourses.length; i += SQLITE_BATCH_CHUNK_SIZE) {
          const chunk = newCourses.slice(i, i + SQLITE_BATCH_CHUNK_SIZE);
          const params: (string | number | null)[] = [];
          const valuesPlaceholders = chunk
            .map((course) => {
              const base = params.length;
              params.push(
                course.id,
                course.code,
                course.name,
                course.semester,
                course.platform,
                course.professor ?? null,
                course.classroom ?? null,
                course.schedule ?? null,
                course.turma ?? null,
                course.unreadCount ?? 0,
                course.pendingAssignmentsCount ?? 0,
                course.url ?? null,
                course.absences ?? null,
                course.maxAbsences ?? null,
                course.teachingPlan ? JSON.stringify(course.teachingPlan) : null,
                course.documents ? JSON.stringify(course.documents) : null
              );
              return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13}, $${base + 14}, $${base + 15}, $${base + 16})`;
            })
            .join(', ');

          await db.execute(
            `INSERT OR REPLACE INTO courses (
              id, code, name, semester, platform, professor, classroom, schedule, turma, unread_count, pending_assignments_count, url, absences, max_absences, teaching_plan, documents
            ) VALUES ${valuesPlaceholders}`,
            params
          );
        }

        for (let i = 0; i < newlyDetectedNotifications.length; i += SQLITE_BATCH_CHUNK_SIZE) {
          const chunk = newlyDetectedNotifications.slice(i, i + SQLITE_BATCH_CHUNK_SIZE);
          const params: (string | number | null)[] = [];
          const valuesPlaceholders = chunk
            .map((n) => {
              const base = params.length;
              params.push(
                n.id,
                n.courseId,
                n.courseCode,
                n.courseName,
                n.turmaId,
                n.sigaaId ?? null,
                n.documentId,
                n.documentTitle,
                n.topicTitle ?? null,
                n.detectedAt,
              );
              return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, 0)`;
            })
            .join(', ');

          await db.execute(
            `INSERT OR IGNORE INTO course_document_notifications (
              id, course_id, course_code, course_name, turma_id, sigaa_id, document_id, document_title, topic_title, detected_at, dismissed
            ) VALUES ${valuesPlaceholders}`,
            params,
          );
        }
      } catch (e) {
        console.warn('Erro ao salvar turmas no SQLite:', e);
      }
    }
  }

  async getUnreadDocumentNotifications(): Promise<CourseDocumentNotification[]> {
    const db = await getDatabase();
    if (db) {
      try {
        const rows: SqliteCourseDocumentNotificationRow[] = await db.select(
          'SELECT * FROM course_document_notifications WHERE dismissed = 0 ORDER BY detected_at DESC'
        );
        return rows.map((r) => ({
          id: r.id,
          courseId: r.course_id,
          courseCode: r.course_code,
          courseName: r.course_name,
          turmaId: r.turma_id,
          sigaaId: r.sigaa_id,
          documentId: r.document_id,
          documentTitle: r.document_title,
          topicTitle: r.topic_title,
          detectedAt: r.detected_at,
        }));
      } catch (e) {
        console.warn('Erro ao carregar notificações de documentos:', e);
      }
    }
    return Array.from(inMemoryDocumentNotifications.values());
  }

  async dismissDocumentNotification(id: string): Promise<void> {
    inMemoryDocumentNotifications.delete(id);
    const db = await getDatabase();
    if (db) {
      try {
        await db.execute(
          'UPDATE course_document_notifications SET dismissed = 1 WHERE id = $1',
          [id]
        );
      } catch (e) {
        console.warn('Erro ao dispensar notificação de documento:', e);
      }
    }
  }

  async dismissDocumentNotificationsByCourse(courseId: string): Promise<void> {
    for (const [id, item] of inMemoryDocumentNotifications.entries()) {
      if (item.courseId === courseId) {
        inMemoryDocumentNotifications.delete(id);
      }
    }
    const db = await getDatabase();
    if (db) {
      try {
        await db.execute(
          'UPDATE course_document_notifications SET dismissed = 1 WHERE course_id = $1',
          [courseId]
        );
      } catch (e) {
        console.warn('Erro ao dispensar notificações de documentos da turma:', e);
      }
    }
  }

  async getAssociations(): Promise<CourseAssociation[]> {
    const db = await getDatabase();
    if (db) {
      try {
        const rows: SqliteCourseAssociationRow[] = await db.select(
          'SELECT * FROM course_associations'
        );
        const list: CourseAssociation[] = rows.map((r) => ({
          aprenderCourseId: r.aprender_course_id,
          sigaaCourseId: r.sigaa_course_id,
          isIgnored: Boolean(r.is_ignored),
          updatedAt: r.updated_at,
        }));
        for (const a of list) {
          inMemoryAssociations.set(a.aprenderCourseId, a);
        }
        return list;
      } catch (e) {
        console.warn('Erro ao carregar associações de turmas no SQLite:', e);
      }
    }
    return Array.from(inMemoryAssociations.values());
  }

  async saveAssociation(association: CourseAssociation): Promise<void> {
    await this.saveAssociationsBatch([association]);
  }

  async saveAssociationsBatch(associations: CourseAssociation[]): Promise<void> {
    if (associations.length === 0) return;
    const nowIso = new Date().toISOString();
    for (const association of associations) {
      inMemoryAssociations.set(association.aprenderCourseId, {
        ...association,
        updatedAt: association.updatedAt || nowIso,
      });
    }
    const db = await getDatabase();
    if (db) {
      try {
        for (let i = 0; i < associations.length; i += SQLITE_BATCH_CHUNK_SIZE) {
          const chunk = associations.slice(i, i + SQLITE_BATCH_CHUNK_SIZE);
          const params: (string | number | null)[] = [];
          const valuesPlaceholders = chunk
            .map((a) => {
              const base = params.length;
              params.push(
                a.aprenderCourseId,
                a.sigaaCourseId ?? null,
                a.isIgnored ? 1 : 0,
                a.updatedAt || nowIso,
              );
              return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`;
            })
            .join(', ');

          await db.execute(
            `INSERT OR REPLACE INTO course_associations (
              aprender_course_id, sigaa_course_id, is_ignored, updated_at
            ) VALUES ${valuesPlaceholders}`,
            params,
          );
        }
      } catch (e) {
        console.warn('Erro ao salvar associações no SQLite:', e);
      }
    }
  }

  async clear(): Promise<void> {
    inMemoryItems.clear();
    inMemoryCourses.clear();
    inMemoryAssociations.clear();
    inMemoryDocumentNotifications.clear();

    const db = await getDatabase();
    if (db) {
      try {
        await db.execute('DELETE FROM feed_items');
        await db.execute('DELETE FROM courses');
        await db.execute('DELETE FROM course_associations');
        await db.execute('DELETE FROM course_document_notifications');
      } catch (e) {
        console.warn('Erro ao limpar banco SQLite:', e);
      }
    }
  }
}

