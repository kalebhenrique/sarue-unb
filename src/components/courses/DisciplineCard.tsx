import React from "react";
import {
  CheckSquare,
  Clock,
  MapPin,
  MessageSquare,
  User,
} from "lucide-react";
import { Badge, Card } from "@/components/ui";
import {
  calculateAbsenceRisk,
  convertSigaaHoursToClassAbsences,
  getDefaultAcademicSemester,
} from "@/core";
import type { Course, Discipline } from "@/core";
import { readAbsenceOverride } from "./AbsenceSection";

export function getEffectiveAbsences(d: Discipline): number | undefined {
  const overrideValue = readAbsenceOverride(d);
  if (overrideValue !== null) return overrideValue;
  const rawSigaa = d.absences ?? d.sigaaCourse?.absences ?? undefined;
  if (rawSigaa === undefined) return undefined;
  return convertSigaaHoursToClassAbsences(
    rawSigaa,
    d.schedule || d.sigaaCourse?.schedule,
  );
}

interface DisciplineCardProps {
  discipline: Discipline;
  onSelect: (discipline: Discipline) => void;
}

export const DisciplineCard: React.FC<DisciplineCardProps> = ({
  discipline,
  onSelect,
}) => {
  const effectiveAbs = getEffectiveAbsences(discipline);
  const absenceStatus =
    effectiveAbs !== undefined
      ? calculateAbsenceRisk({
          absences: effectiveAbs,
          maxAbsences:
            discipline.maxAbsences ?? discipline.sigaaCourse?.maxAbsences,
          schedule: discipline.schedule || discipline.sigaaCourse?.schedule,
        })
      : null;

  return (
    <Card
      onClick={() => onSelect(discipline)}
      role="button"
      tabIndex={0}
      aria-label={`Ver feed da disciplina ${discipline.name}`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(discipline);
        }
      }}
      className="cursor-pointer bg-paper rounded-lg p-5 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs md:hover:translate-x-[2px] md:hover:translate-y-[2px] md:hover:shadow-(--neo-card-shadow-sm) active:translate-x-[2px] active:translate-y-[2px] active:shadow-none md:active:translate-x-[4px] md:active:translate-y-[4px] transition-[transform,box-shadow,background-color,border-color] duration-150 ease-out flex flex-col justify-between group"
    >
      <div>
        <div className="flex items-center gap-1.5 mb-2.5 flex-wrap">
          {discipline.sigaaCourse ? <Badge variant="sigaa">SIGAA</Badge> : null}
          {discipline.aprenderCourses.length > 0 ? (
            <Badge variant="aprender3">
              Aprender 3
              {discipline.aprenderCourses.length > 1
                ? ` (${discipline.aprenderCourses.length})`
                : ""}
            </Badge>
          ) : null}
          {discipline.teamsCourses && discipline.teamsCourses.length > 0 ? (
            <Badge variant="teams">
              Teams
              {discipline.teamsCourses.length > 1
                ? ` (${discipline.teamsCourses.length})`
                : ""}
            </Badge>
          ) : null}
          {absenceStatus ? (
            <Badge
              variant={
                absenceStatus.absences === 0
                  ? "success"
                  : absenceStatus.isExceeded || absenceStatus.isCritical
                    ? "urgent"
                    : absenceStatus.isAtRisk
                      ? "yellow"
                      : "success"
              }
              title={
                absenceStatus.warningMessage ||
                `Faltas registradas: ${absenceStatus.absences} de no máximo ${absenceStatus.maxAbsences} aulas permitidas.`
              }
              className="font-black"
            >
              {absenceStatus.absences}/{absenceStatus.maxAbsences} faltas
            </Badge>
          ) : discipline.sigaaCourse ? (
            <Badge variant="neutral" className="font-bold">
              Sem registro no SIGAA
            </Badge>
          ) : null}
        </div>

        <h3 className="text-base font-black text-black leading-snug mb-3 group-hover:text-blue-ink transition-colors">
          {discipline.code && !discipline.name.startsWith(discipline.code)
            ? `${discipline.code} - ${discipline.name}`
            : discipline.name}
        </h3>

        <div className="space-y-1.5 text-xs font-medium text-neutral-700">
          {discipline.professor ? (
            <div className="flex items-center gap-2">
              <User className="w-3.5 h-3.5 text-neutral-500 stroke-[2.5]" />
              <span className="truncate">{discipline.professor}</span>
            </div>
          ) : null}

          {discipline.classroom ? (
            <div className="flex items-center gap-2">
              <MapPin className="w-3.5 h-3.5 text-neutral-500 stroke-[2.5]" />
              <span className="truncate">{discipline.classroom}</span>
            </div>
          ) : null}

          {discipline.schedule ? (
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-neutral-500 stroke-[2.5]" />
              <span className="truncate">{discipline.schedule}</span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t-2 border-black/10 mt-4 text-xs font-bold">
        <span className="text-neutral-500">{discipline.semester}</span>

        <div className="flex items-center gap-2">
          {discipline.pendingAssignmentsCount !== undefined &&
          discipline.pendingAssignmentsCount > 0 ? (
            <div className="flex items-center gap-1 text-ink-success bg-pastel-green px-2 py-0.5 border border-black/20 rounded-md">
              <CheckSquare className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>{discipline.pendingAssignmentsCount} entregas</span>
            </div>
          ) : null}

          {discipline.unreadCount !== undefined && discipline.unreadCount > 0 ? (
            <div className="flex items-center gap-1 text-blue-ink bg-pastel-blue px-2 py-0.5 border border-black/20 rounded-md">
              <MessageSquare className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>{discipline.unreadCount} novos</span>
            </div>
          ) : null}

          <span className="text-neutral-800 text-[11px] underline decoration-2 group-hover:text-blue-ink font-extrabold ml-1">
            Ver feed →
          </span>
        </div>
      </div>
    </Card>
  );
};

interface OtherCourseCardProps {
  course: Course;
  onSelect: (discipline: Discipline) => void;
}

export const OtherCourseCard: React.FC<OtherCourseCardProps> = ({
  course: oc,
  onSelect,
}) => {
  const toDiscipline = (): Discipline => ({
    id: oc.id,
    code: oc.code,
    name: oc.name,
    semester: oc.semester || getDefaultAcademicSemester().semester,
    professor: oc.professor,
    classroom: oc.classroom,
    teamsCourses: oc.platform === "teams" ? [oc] : [],
    aprenderCourses: oc.platform === "aprender3" ? [oc] : [],
    url: oc.url,
    unreadCount: oc.unreadCount,
    pendingAssignmentsCount: oc.pendingAssignmentsCount,
  });

  return (
    <Card
      onClick={() => onSelect(toDiscipline())}
      role="button"
      tabIndex={0}
      aria-label={`Ver feed de ${oc.name}`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(toDiscipline());
        }
      }}
      className="cursor-pointer bg-paper rounded-lg p-5 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs md:hover:translate-x-[2px] md:hover:translate-y-[2px] md:hover:shadow-(--neo-card-shadow-sm) active:translate-x-[2px] active:translate-y-[2px] active:shadow-none md:active:translate-x-[4px] md:active:translate-y-[4px] transition-[transform,box-shadow,background-color,border-color] duration-150 ease-out flex flex-col justify-between group"
    >
      <div>
        <div className="flex items-center gap-1.5 mb-2.5">
          <Badge variant={oc.platform}>
            {oc.platform === "teams" ? "Teams" : "Aprender 3"}
          </Badge>
          {oc.code && oc.code !== oc.name ? (
            <span className="max-w-[180px] truncate text-[11px] font-bold bg-neutral-100 px-2 py-0.5 border border-black/20 rounded-md">
              {oc.code}
            </span>
          ) : null}
        </div>

        <h3 className="text-base md:text-lg font-black text-black leading-snug mb-3 group-hover:text-blue-ink transition-colors">
          {oc.name}
        </h3>

        {oc.classroom || oc.professor ? (
          <div className="space-y-1.5 text-xs font-medium text-neutral-700">
            {oc.professor ? (
              <div className="flex items-center gap-2">
                <User className="w-3.5 h-3.5 text-neutral-500 stroke-[2.5]" />
                <span className="truncate">{oc.professor}</span>
              </div>
            ) : null}
            {oc.classroom ? (
              <div className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-neutral-500 stroke-[2.5]" />
                <span className="truncate">{oc.classroom}</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t-2 border-black/10 mt-4 text-xs font-bold">
        <span className="text-neutral-500">
          {oc.semester || getDefaultAcademicSemester().semester}
        </span>
        <span className="text-neutral-800 text-[11px] underline decoration-2 group-hover:text-blue-ink font-extrabold">
          Ver publicações →
        </span>
      </div>
    </Card>
  );
};
