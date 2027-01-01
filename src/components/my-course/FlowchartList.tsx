import React, { useMemo, useState } from "react";
import type {
  FlowchartDiscipline,
  FlowchartElectiveGroup,
  FlowchartSemester,
} from "@/core";
import { CircleDotDashed, Lock, Unlock, CalendarPlus } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Badge, Button, Checkbox } from "../ui";
import {
  buildElectiveGroupMetaMap,
  type ElectiveGroupBadgeMeta,
} from "./elective-group-colors";

export interface FlowchartListProps {
  semesters: FlowchartSemester[];
  electiveGroups?: FlowchartElectiveGroup[];
  visibleCodes: Set<string>;
  onToggle: (code: string, isEffectivelyCompleted: boolean) => void;
  disciplineNames?: Map<string, string>;
  onSendToGrade?: (code: string, name: string) => void;
}

const StatusIcon: React.FC<{ d: FlowchartDiscipline }> = ({ d }) => {
  if (d.status === "in_progress") {
    return (
      <Tooltip>
        <TooltipTrigger aria-label="Cursando" className="shrink-0 cursor-help">
          <CircleDotDashed className="w-3.5 h-3.5 stroke-[2.5] text-blue-ink" />
        </TooltipTrigger>
        <TooltipContent>Cursando neste semestre</TooltipContent>
      </Tooltip>
    );
  }
  if (d.status === "available") {
    return (
      <Tooltip>
        <TooltipTrigger
          aria-label="Disponível"
          className="shrink-0 cursor-help"
        >
          <Unlock className="w-3.5 h-3.5 stroke-[2.5] text-neutral-700" />
        </TooltipTrigger>
        <TooltipContent>Disponível: pré-requisitos concluídos</TooltipContent>
      </Tooltip>
    );
  }
  if (d.status === "locked") {
    return (
      <Tooltip>
        <TooltipTrigger aria-label="Bloqueada" className="shrink-0 cursor-help">
          <Lock className="w-3.5 h-3.5 stroke-[2.5] text-neutral-500" />
        </TooltipTrigger>
        <TooltipContent>
          Bloqueada — falta:{" "}
          {d.missingPrerequisites.length > 1
            ? `${d.missingPrerequisites.length} pré-requisitos`
            : d.missingPrerequisites[0]?.split(" ")[0] || "pré-requisito"}
        </TooltipContent>
      </Tooltip>
    );
  }
  return null;
};

const PrereqPill: React.FC<{
  d: FlowchartDiscipline;
  disciplineNames?: Map<string, string>;
}> = ({ d, disciplineNames }) => {
  if (d.prerequisites.length === 0) return null;

  const nameFor = (code: string) =>
    disciplineNames?.get(code) ||
    d.missingPrerequisites
      .find((m) => m.startsWith(code))
      ?.replace(/^[^(]*\((.*)\)$/, "$1");

  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={`Pré-requisitos de ${d.name}: ${d.prerequisites.length} disciplina(s)`}
        className="hidden md:inline-flex cursor-help items-center gap-1 text-[11px] font-black px-2.5 py-0.5 border-2 border-ink rounded-full bg-paper text-neutral-700 dark:bg-neutral-300 dark:text-slate-50 shrink-0 transition-colors duration-150 hover:bg-pastel-yellow"
      >
        Pré-requisitos
      </TooltipTrigger>
      <TooltipContent className="text-left max-w-[260px]">
        <p className="font-black mb-1">Pré-requisitos de {d.name}:</p>
        <ul className="space-y-0.5">
          {d.prerequisites.map((p) => {
            const name = nameFor(p);
            return (
              <li key={p} className="flex items-baseline gap-1.5">
                <span className="font-medium shrink-0">{p}</span>
                {name && (
                  <span className="font-medium text-neutral-600">{name}</span>
                )}
              </li>
            );
          })}
        </ul>
      </TooltipContent>
    </Tooltip>
  );
};

export const DisciplineRow: React.FC<{
  d: FlowchartDiscipline;
  onToggle: (code: string, isEffectivelyCompleted: boolean) => void;
  disciplineNames?: Map<string, string>;
  electiveGroupBadges?: ElectiveGroupBadgeMeta[];
  onSendToGrade?: (code: string, name: string) => void;
  isMobileExpanded?: boolean;
  onToggleMobileExpand?: (code: string) => void;
}> = React.memo(
  ({
    d,
    onToggle,
    disciplineNames,
    electiveGroupBadges,
    onSendToGrade,
    isMobileExpanded = false,
    onToggleMobileExpand,
  }) => {
    const isCompleted = d.status === "completed";
    const isMandatory = d.nature !== "Optativa" && d.nature !== "Complementar";

    return (
      <div
        className={`cv-row group flex flex-col px-4 py-2.5 transition-colors duration-150 hover:bg-neutral-50 ${
          isCompleted ? "bg-neutral-50/70" : "bg-paper"
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="pt-0.5 shrink-0">
            <Checkbox
              checked={isCompleted}
              aria-label={
                isCompleted
                  ? `Desmarcar ${d.name} como concluída`
                  : `Marcar ${d.name} como concluída`
              }
              onClick={() => onToggle(d.code, isCompleted)}
              title={
                isCompleted
                  ? "Desmarcar disciplina"
                  : "Marcar como concluída manualmente"
              }
              className="data-checked:bg-neo-green data-checked:text-ink hover:bg-neutral-100"
            />
          </div>

          <div
            className={`flex-1 min-w-0 space-y-1 ${
              onSendToGrade && !isCompleted
                ? "cursor-pointer md:cursor-default"
                : ""
            }`}
            onClick={
              onSendToGrade && !isCompleted && onToggleMobileExpand
                ? () => onToggleMobileExpand(d.code)
                : undefined
            }
          >
            {/* Linha 1: Apenas o nome da disciplina em destaque */}
            <p
              className="text-sm font-semibold leading-snug line-clamp-2"
              title={`${d.code} - ${d.name}`}
            >
              <span
                className={
                  isCompleted
                    ? "text-neutral-500 line-through decoration-2"
                    : "text-black"
                }
              >
                {d.name}
              </span>
              {isMandatory && (
                <span
                  className={`ml-1 font-black ${
                    isCompleted ? "text-neutral-500" : "text-neo-danger"
                  }`}
                  title="Disciplina obrigatória"
                  aria-label="Obrigatória"
                >
                  *
                </span>
              )}
            </p>

            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="text-xs font-medium text-neutral-600 truncate">
                  {d.code} • {d.workloadHours}h
                </span>
                {electiveGroupBadges?.map((badge) => (
                  <span
                    key={badge.rawName}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-700 max-w-[180px]"
                    title={badge.label}
                  >
                    <span aria-hidden className="text-neutral-400">
                      •
                    </span>
                    <span
                      aria-hidden
                      className="w-2 h-2 rounded-full border border-ink shrink-0"
                      style={{ backgroundColor: badge.color }}
                    />
                    <span className="truncate">{badge.label}</span>
                  </span>
                ))}
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-auto">
                {onSendToGrade && !isCompleted && (
                  <Tooltip>
                    <TooltipTrigger
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSendToGrade(d.code, d.name);
                      }}
                      aria-label={`Enviar ${d.name} para o Montar Grade`}
                      className="hidden md:inline-flex cursor-pointer p-1 rounded-md border-2 border-ink bg-neo-blue hover:bg-neo-blueHover text-white shadow-[1px_1px_0px_0px_var(--neo-shadow)] transition-[transform,box-shadow,background-color,border-color,opacity] duration-150 ease-out hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[1px] active:translate-y-[1px] active:shadow-none opacity-0 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue shrink-0"
                    >
                      <CalendarPlus className="w-3.5 h-3.5 stroke-[2.5]" />
                    </TooltipTrigger>
                    <TooltipContent>Enviar para o Montar Grade</TooltipContent>
                  </Tooltip>
                )}

                <PrereqPill d={d} disciplineNames={disciplineNames} />

                <StatusIcon d={d} />
              </div>
            </div>
          </div>
        </div>

        {onSendToGrade && !isCompleted && isMobileExpanded ? (
          <div className="md:hidden mt-2.5 pl-8">
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="w-full"
              onClick={() => {
                onSendToGrade(d.code, d.name);
                onToggleMobileExpand?.(d.code);
              }}
            >
              <CalendarPlus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Enviar para o Montar Grade</span>
            </Button>
          </div>
        ) : null}
      </div>
    );
  },
);

// Última escolha do usuário de quais semestres ficam abertos no accordion
const OPEN_SEMESTERS_STORAGE_KEY = "unb_flowchart_open_semesters";

const isSemesterFullyCompleted = (sem: FlowchartSemester): boolean =>
  sem.disciplines.length > 0 &&
  sem.disciplines.every((d) => d.status === "completed");

export const FlowchartList: React.FC<FlowchartListProps> = ({
  semesters,
  electiveGroups,
  visibleCodes,
  onToggle,
  disciplineNames,
  onSendToGrade,
}) => {
  const groupMetaByName = useMemo(
    () => buildElectiveGroupMetaMap(electiveGroups),
    [electiveGroups],
  );
  // Semestres que têm disciplina visível com o filtro/busca atuais (apenas semestres > 0)
  const visible = semesters.filter(
    (sem) =>
      sem.level > 0 && sem.disciplines.some((d) => visibleCodes.has(d.code)),
  );

  // Semestres abertos: preferência salva no localStorage vence; sem preferência,
  // semestres totalmente concluídos nascem minimizados e os demais abertos.
  const [openValues, setOpenValues] = useState<string[] | null>(() => {
    try {
      const raw = window.localStorage.getItem(OPEN_SEMESTERS_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.map(String);
      }
    } catch {}
    return null;
  });

  const handleOpenChange = (next: unknown) => {
    const list = Array.isArray(next) ? next.map(String) : [];
    setOpenValues(list);
    try {
      window.localStorage.setItem(
        OPEN_SEMESTERS_STORAGE_KEY,
        JSON.stringify(list),
      );
    } catch {}
  };

  const [mobileSelectedCode, setMobileSelectedCode] = useState<string | null>(
    null,
  );

  const handleToggleMobileExpand = (code: string) => {
    setMobileSelectedCode((prev) => (prev === code ? null : code));
  };

  const defaultOpenValues = visible
    .filter((sem) => !isSemesterFullyCompleted(sem))
    .map((sem) => String(sem.level));

  return (
    <Accordion
      multiple
      value={openValues ?? defaultOpenValues}
      onValueChange={handleOpenChange}
    >
      {visible.map((sem) => {
        const discs = sem.disciplines.filter((d) => visibleCodes.has(d.code));

        // Badge e contagem olham o semestre inteiro, não o subconjunto filtrado
        const completedCount = sem.disciplines.filter(
          (d) => d.status === "completed",
        ).length;
        const allCompleted = isSemesterFullyCompleted(sem);

        return (
          <AccordionItem
            key={sem.level}
            value={String(sem.level)}
            className="border-0 border-t-2 border-ink first:border-t-0"
          >
            <AccordionTrigger className="px-4 py-2.5 bg-paper hover:bg-neutral-50 rounded-none font-black text-[11px] uppercase tracking-wider text-black">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span>{sem.level}º Semestre</span>
                {allCompleted && (
                  <Badge variant="success" size="sm">
                    Concluído
                  </Badge>
                )}
              </div>
              <span className="text-[11px] font-bold text-neutral-600 normal-case tracking-normal shrink-0 mr-2">
                {completedCount}/{sem.disciplines.length} concluídas ·{" "}
                {sem.totalHours}h
              </span>
            </AccordionTrigger>

            <AccordionContent className="p-0 bg-paper border-t-2 border-ink">
              <div className="divide-y divide-black/10">
                {discs.map((d) => {
                  const badges = d.electiveGroupNames
                    ?.map((name) => groupMetaByName.get(name))
                    .filter((m): m is ElectiveGroupBadgeMeta => Boolean(m));
                  return (
                    <DisciplineRow
                      key={d.code}
                      d={d}
                      onToggle={onToggle}
                      disciplineNames={disciplineNames}
                      electiveGroupBadges={
                        badges && badges.length > 0 ? badges : undefined
                      }
                      onSendToGrade={onSendToGrade}
                      isMobileExpanded={mobileSelectedCode === d.code}
                      onToggleMobileExpand={handleToggleMobileExpand}
                    />
                  );
                })}
              </div>
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
};
