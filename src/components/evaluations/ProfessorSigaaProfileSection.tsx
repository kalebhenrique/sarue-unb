import React, { useMemo } from "react";
import { Badge, Card } from "@/components/ui";
import { BookMarked, GraduationCap, User } from "lucide-react";
import { decodeHtmlEntitiesText } from "@/lib/utils";
import type {
  ProfessorDegree,
  ProfessorSigaaProfile,
  ProfessorTaughtDiscipline,
} from "@/core";

interface SemesterGroup {
  semester: string;
  items: ProfessorTaughtDiscipline[];
}

const DEGREE_LEVEL_RANK: Record<string, number> = {
  "Pós-Doutorado": 100,
  "Livre Docência": 90,
  Doutorado: 80,
  Mestrado: 70,
  "Mestrado Profissionalizante": 65,
  "Residência Médica": 60,
  Especialização: 50,
  Aperfeiçoamento: 40,
  Graduação: 30,
  "Curso Técnico Profissionalizante": 20,
  "Ensino Médio": 10,
  "Ensino Fundamental": 5,
};

function parseYearNumber(raw?: string): number {
  if (!raw) return 0;
  const match = raw.match(/\d{4}/);
  return match ? Number(match[0]) : 0;
}

function sortDegreesMostRecentFirst(
  degrees: ProfessorDegree[],
): ProfessorDegree[] {
  return [...degrees].sort((a, b) => {
    const aEnd = parseYearNumber(a.endYear) || parseYearNumber(a.startYear);
    const bEnd = parseYearNumber(b.endYear) || parseYearNumber(b.startYear);
    if (bEnd !== aEnd) return bEnd - aEnd;

    const aStart = parseYearNumber(a.startYear);
    const bStart = parseYearNumber(b.startYear);
    if (bStart !== aStart) return bStart - aStart;

    return (
      (DEGREE_LEVEL_RANK[b.level] ?? 0) - (DEGREE_LEVEL_RANK[a.level] ?? 0)
    );
  });
}

export function hasAcademicProfileData(
  profile?: ProfessorSigaaProfile,
): boolean {
  if (!profile) return false;
  return Boolean(
    decodeHtmlEntitiesText(profile.description) ||
      decodeHtmlEntitiesText(profile.interests) ||
      (profile.education && profile.education.length > 0) ||
      (profile.taughtDisciplines && profile.taughtDisciplines.length > 0),
  );
}

export interface ProfessorSigaaProfileSectionProps {
  profile?: ProfessorSigaaProfile;
}

export const ProfessorSigaaProfileSection: React.FC<
  ProfessorSigaaProfileSectionProps
> = ({ profile }) => {
  const description = useMemo(
    () => decodeHtmlEntitiesText(profile?.description),
    [profile?.description],
  );
  const interests = useMemo(
    () => decodeHtmlEntitiesText(profile?.interests),
    [profile?.interests],
  );

  const sortedEducation = useMemo(() => {
    const raw = profile?.education ?? [];
    const normalized = raw.map((deg) => ({
      ...deg,
      level: decodeHtmlEntitiesText(deg.level) ?? deg.level,
      startYear: decodeHtmlEntitiesText(deg.startYear),
      endYear: decodeHtmlEntitiesText(deg.endYear),
      course: decodeHtmlEntitiesText(deg.course),
      institution: decodeHtmlEntitiesText(deg.institution),
    }));
    return sortDegreesMostRecentFirst(normalized);
  }, [profile?.education]);

  const semesterGroups = useMemo<SemesterGroup[]>(() => {
    const disciplines = profile?.taughtDisciplines;
    if (!disciplines?.length) return [];
    const grouped = new Map<string, ProfessorTaughtDiscipline[]>();
    for (const rawItem of disciplines) {
      const item: ProfessorTaughtDiscipline = {
        semester: decodeHtmlEntitiesText(rawItem.semester) ?? rawItem.semester,
        code: decodeHtmlEntitiesText(rawItem.code) ?? rawItem.code,
        name: decodeHtmlEntitiesText(rawItem.name),
        occurrences: rawItem.occurrences,
      };
      const existing = grouped.get(item.semester);
      if (existing) {
        existing.push(item);
      } else {
        grouped.set(item.semester, [item]);
      }
    }
    return Array.from(grouped.entries())
      .sort(([semA], [semB]) => semB.localeCompare(semA))
      .map(([semester, items]) => ({ semester, items }));
  }, [profile?.taughtDisciplines]);

  const hasAboutCard = Boolean(description || interests);
  const hasEducationCard = sortedEducation.length > 0;
  const hasDisciplinesCard = semesterGroups.length > 0;

  if (!hasAboutCard && !hasEducationCard && !hasDisciplinesCard) {
    return null;
  }

  return (
    <div className="space-y-4">
      {/* Card 1 — SOBRE & ÁREAS DE INTERESSE */}
      {hasAboutCard && (
        <Card className="bg-paper rounded-lg p-5 sm:p-6 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-black/10">
            <User className="w-5 h-5 stroke-[2.5] text-blue-ink shrink-0" />
            <h2 className="text-sm font-black uppercase tracking-tight text-black">
              Sobre &amp; Áreas de Interesse
            </h2>
          </div>

          <div className="space-y-3">
            {description && (
              <p className="text-sm sm:text-base font-medium text-black leading-relaxed whitespace-pre-line">
                {description}
              </p>
            )}
            {interests && (
              <p className="text-sm text-neutral-600 leading-relaxed">
                {interests}
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Card 2 — FORMAÇÃO ACADÊMICA */}
      {hasEducationCard && (
        <Card className="bg-paper rounded-lg p-5 sm:p-6 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-black/10">
            <GraduationCap className="w-5 h-5 stroke-[2.5] text-blue-ink shrink-0" />
            <h2 className="text-sm font-black uppercase tracking-tight text-black">
              Formação Acadêmica
            </h2>
          </div>

          <ol className="flex flex-col">
            {sortedEducation.map((deg, idx) => {
              const isLast = idx === sortedEducation.length - 1;
              const period =
                deg.startYear && deg.endYear
                  ? `${deg.startYear} – ${deg.endYear}`
                  : deg.endYear || deg.startYear || null;

              return (
                <li
                  key={`${deg.level}-${deg.course ?? ""}-${deg.startYear ?? ""}-${idx}`}
                  className="flex items-stretch gap-3"
                >
                  <div className="flex flex-col items-center shrink-0">
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-full bg-blue-ink shrink-0 mt-1.5"
                    />
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className="w-px flex-1 bg-black/15 mt-1"
                      />
                    )}
                  </div>

                  <div
                    className={`flex-1 min-w-0 flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4 ${
                      isLast ? "" : "pb-5"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <Badge
                        variant="neutral"
                        size="sm"
                        className="bg-pastel-blue"
                      >
                        {deg.level}
                      </Badge>
                      {deg.course && (
                        <p className="text-sm font-bold text-black leading-snug">
                          {deg.course}
                        </p>
                      )}
                      {deg.institution && (
                        <p className="text-xs font-medium text-neutral-600 leading-snug">
                          {deg.institution}
                        </p>
                      )}
                    </div>

                    {period && (
                      <span className="text-xs font-bold text-neutral-600 tabular-nums sm:text-right sm:shrink-0 sm:pt-0.5">
                        {period}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>
      )}

      {/* Card 3 — DISCIPLINAS MINISTRADAS */}
      {hasDisciplinesCard && (
        <Card className="bg-paper rounded-lg p-5 sm:p-6 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-black/10">
            <BookMarked className="w-5 h-5 stroke-[2.5] text-blue-ink shrink-0" />
            <h2 className="text-sm font-black uppercase tracking-tight text-black">
              Disciplinas Ministradas
            </h2>
          </div>

          <div className="divide-y divide-black/10">
            {semesterGroups.map((group) => (
              <div
                key={group.semester}
                className="py-3 first:pt-0 last:pb-0 flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4"
              >
                <div className="sm:w-20 sm:shrink-0">
                  <span className="inline-block text-xs font-black text-black bg-neutral-100 px-2 py-0.5 rounded-md tabular-nums">
                    {group.semester}
                  </span>
                </div>

                <ul className="flex-1 min-w-0 space-y-1.5">
                  {group.items.map((item) => (
                    <li
                      key={`${group.semester}-${item.code}`}
                      className="flex items-baseline justify-between gap-3 text-sm"
                    >
                      <span className="min-w-0 text-neutral-800">
                        <span className="font-bold text-black mr-2">
                          {item.code}
                        </span>
                        {item.name && (
                          <span className="font-medium break-words">
                            {item.name}
                          </span>
                        )}
                      </span>
                      {item.occurrences > 1 && (
                        <span className="shrink-0 text-xs font-bold text-neutral-600 tabular-nums">
                          {item.occurrences} turmas
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
