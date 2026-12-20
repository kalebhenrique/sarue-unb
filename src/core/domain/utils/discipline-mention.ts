import type { CompletedDiscipline, StudentAcademicProfile } from '../entities/academic-profile';
import type { Course, Discipline } from '../entities/course';
import type { FeedAttachment, FeedItem } from '../entities/feed-item';
import { getDefaultAcademicSemester } from './semester';
import { normalizeMention } from './semester-history';

const CODE_REGEX = /\b([A-Z]{2,5}\d{3,4})\b/i;

export function normalizeSemesterCode(semester?: string | null): string | undefined {
  const raw = (semester || '').trim();
  if (!raw) return undefined;
  const match = raw.match(/^(\d{4})[.\-/](\d)$/);
  if (match) return `${match[1]}.${match[2]}`;
  return raw;
}

export function extractDisciplineCodes(discipline: Pick<Discipline, 'code' | 'name' | 'sigaaCourse' | 'aprenderCourses' | 'teamsCourses'>): Set<string> {
  const codes = new Set<string>();
  const add = (val?: string | null) => {
    const clean = (val || '').trim().toUpperCase();
    if (!clean) return;
    codes.add(clean);
    const codeMatch = clean.match(CODE_REGEX);
    if (codeMatch?.[1]) codes.add(codeMatch[1]);
  };

  add(discipline.code);
  add(discipline.sigaaCourse?.code);
  for (const c of discipline.aprenderCourses ?? []) add(c.code);
  for (const c of discipline.teamsCourses ?? []) add(c.code);

  const nameMatch = (discipline.name || '').match(CODE_REGEX);
  if (nameMatch?.[1]) add(nameMatch[1]);

  return codes;
}

function normalizeDisciplineTitle(raw?: string | null): string {
  const cleaned = (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/^[A-Z]{2,5}\d{3,4}\s*[-–—]\s*/, '')
    .replace(/\s*\(\s*\d{4}\s*[.\-/]\s*[124]\s*\)\s*$/g, '')
    .replace(/\s*[-–—]\s*(?:TURMA\s+\w+|T\d+[A-Z]?|\d{4}\s*[.\-/]\s*[124])\s*$/g, '')
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

function extractDisciplineNames(
  discipline: Pick<Discipline, 'name' | 'sigaaCourse'>,
): Set<string> {
  const names = new Set<string>();
  const add = (val?: string | null) => {
    const norm = normalizeDisciplineTitle(val);
    if (norm) names.add(norm);
  };
  add(discipline.name);
  add(discipline.sigaaCourse?.name);
  return names;
}

function isFinalEntry(entry: CompletedDiscipline): boolean {
  const sit = (entry.situation || '').trim().toUpperCase();
  if (sit === 'MATR' || sit === 'MATRICULADO') return false;
  if (sit.length > 0) return true;
  if (entry.isCompleted) return true;
  return normalizeMention(entry.grade) !== null;
}

/**
 * Retorna true quando a disciplina já recebeu menção ou situação final
 * (APR, REP, REPF, TR, CANC, etc.) no histórico para o mesmo semestre.
 * Casa por código oficial (ex.: IFD0175) e, como fallback seguro quando a turma
 * do SIGAA ainda não tem o código oficial, por nome normalizado exato no mesmo semestre.
 */
export function isDisciplineGradedInProfile(
  discipline: Pick<Discipline, 'code' | 'name' | 'semester' | 'sigaaCourse' | 'aprenderCourses' | 'teamsCourses'>,
  profile: StudentAcademicProfile | null | undefined,
): boolean {
  if (!profile) return false;

  const codes = extractDisciplineCodes(discipline);
  const names = extractDisciplineNames(discipline);
  if (codes.size === 0 && names.size === 0) return false;

  const targetSemester = normalizeSemesterCode(discipline.semester);
  const entries: CompletedDiscipline[] =
    profile.transcriptEntries && profile.transcriptEntries.length > 0
      ? profile.transcriptEntries
      : profile.completedDisciplines || [];

  const matching = entries.filter((e) => {
    const entryCode = (e.code || '').trim().toUpperCase();
    const entryName = normalizeDisciplineTitle(e.name);
    const codeMatch = Boolean(entryCode && codes.has(entryCode));
    const nameMatch = Boolean(entryName && names.has(entryName));
    if (!codeMatch && !nameMatch) return false;

    const entryPeriod = normalizeSemesterCode(e.period);
    if (targetSemester && entryPeriod) {
      return entryPeriod === targetSemester;
    }
    // Se não temos período na entrada, só confia se não houver transcriptEntries
    // (completedDisciplines legados) e a entrada não for MATR.
    return !targetSemester || !entryPeriod;
  });

  if (matching.length === 0) return false;

  // Se houver qualquer entrada ainda MATR para o mesmo código/período, não considera finalizada.
  if (
    matching.some((e) => {
      const sit = (e.situation || '').trim().toUpperCase();
      return sit === 'MATR' || sit === 'MATRICULADO';
    })
  ) {
    return false;
  }

  return matching.some(isFinalEntry);
}

/** Verifica se um FeedItem pertence a uma determinada Discipline. */
export function doesFeedItemBelongToDiscipline(
  item: Pick<FeedItem, 'courseName' | 'courseCode'>,
  discipline: Pick<Discipline, 'code' | 'name' | 'sigaaCourse' | 'aprenderCourses' | 'teamsCourses'>,
): boolean {
  if (item.courseName === discipline.name) return true;
  if (discipline.code && item.courseCode === discipline.code) return true;
  if (
    discipline.sigaaCourse &&
    (item.courseName === discipline.sigaaCourse.name ||
      (discipline.sigaaCourse.code && item.courseCode === discipline.sigaaCourse.code))
  ) {
    return true;
  }
  if (
    discipline.aprenderCourses?.some(
      (ac) =>
        ac.name === item.courseName ||
        (ac.code && item.courseCode === ac.code),
    )
  ) {
    return true;
  }
  if (
    discipline.teamsCourses?.some(
      (tc) =>
        tc.name === item.courseName ||
        (tc.code && item.courseCode === tc.code),
    )
  ) {
    return true;
  }
  return false;
}

export function findFeedItemsForDiscipline(
  items: FeedItem[],
  discipline: Pick<Discipline, 'code' | 'name' | 'sigaaCourse' | 'aprenderCourses' | 'teamsCourses'>,
): FeedItem[] {
  return items.filter((item) => doesFeedItemBelongToDiscipline(item, discipline));
}

type DisciplineMentionTarget = Pick<
  Discipline,
  'code' | 'name' | 'semester' | 'sigaaCourse' | 'aprenderCourses' | 'teamsCourses'
>;

function courseAsDisciplineTarget(course: Course): DisciplineMentionTarget {
  return {
    code: course.code,
    name: course.name,
    semester: course.semester,
    aprenderCourses: course.platform === 'aprender3' ? [course] : [],
    teamsCourses: course.platform === 'teams' ? [course] : [],
  };
}

/**
 * Identifica itens ativos do feed pertencentes a disciplinas que já receberam menção final
 * no mesmo semestre — cobrindo turmas vinculadas, externas (`unmatchedCourses`/`otherCourses`)
 * e itens órfãos pelo próprio código/título do item.
 */
export function findGradedFeedItemIds(
  activeItems: Pick<FeedItem, 'id' | 'semester' | 'courseName' | 'courseCode' | 'createdAt'>[],
  profile: StudentAcademicProfile | null | undefined,
  disciplinesResult: {
    disciplines: DisciplineMentionTarget[];
    unmatchedCourses?: Course[];
    otherCourses?: Course[];
  },
): string[] {
  if (!profile || activeItems.length === 0) return [];

  const allTargets: DisciplineMentionTarget[] = [
    ...disciplinesResult.disciplines,
    ...(disciplinesResult.unmatchedCourses ?? []).map(courseAsDisciplineTarget),
    ...(disciplinesResult.otherCourses ?? []).map(courseAsDisciplineTarget),
  ];
  const gradedTargets = allTargets.filter((target) =>
    isDisciplineGradedInProfile(target, profile),
  );

  return activeItems
    .filter((item) => {
      if (gradedTargets.some((target) => doesFeedItemBelongToDiscipline(item, target))) {
        return true;
      }
      const itemSemester = resolveFeedItemSemester(item, allTargets);
      if (!itemSemester) return false;
      return isDisciplineGradedInProfile(
        {
          code: item.courseCode ?? '',
          name: item.courseName,
          semester: itemSemester,
          aprenderCourses: [],
          teamsCourses: [],
        },
        profile,
      );
    })
    .map((item) => item.id);
}

/** Resolve o semestre de um item do feed (ex.: "2026.2"). */
export function resolveFeedItemSemester(
  item: Pick<FeedItem, 'semester' | 'courseName' | 'courseCode' | 'createdAt'>,
  disciplines: Pick<Discipline, 'code' | 'name' | 'semester' | 'sigaaCourse' | 'aprenderCourses' | 'teamsCourses'>[] = [],
): string | undefined {
  const explicit = normalizeSemesterCode(item.semester);
  if (explicit && /^\d{4}\.[124]$/.test(explicit)) return explicit;

  for (const d of disciplines) {
    if (doesFeedItemBelongToDiscipline(item, d)) {
      const dSem = normalizeSemesterCode(d.semester);
      if (dSem && /^\d{4}\.[124]$/.test(dSem)) return dSem;
    }
  }

  if (item.createdAt) {
    const date = new Date(item.createdAt);
    if (!Number.isNaN(date.getTime())) {
      return getDefaultAcademicSemester(date).semester;
    }
  }

  return undefined;
}

const ATTACHMENTS_LINE_RE = /(?:^|\n{1,2})\s*(?:📎\s*)?Anexos:\s*(.+)\s*$/i;

/** Extrai anexos estruturados do item do feed, com fallback para o texto legado. */
export function getFeedItemAttachments(
  item: Pick<FeedItem, 'attachments' | 'content'>,
): FeedAttachment[] {
  if (item.attachments && item.attachments.length > 0) {
    return item.attachments;
  }
  const match = (item.content || '').match(ATTACHMENTS_LINE_RE);
  if (!match?.[1]) return [];
  return match[1]
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => ({ name }));
}

/** Remove a linha final "Anexos: ..." quando os anexos são exibidos como chips. */
export function stripFeedAttachmentsLine(content: string): string {
  return content.replace(ATTACHMENTS_LINE_RE, '').trim();
}
