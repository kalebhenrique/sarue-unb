import React from "react";
import { CalendarPlus, Check, RotateCcw } from "lucide-react";
import { BottomSheet, Button } from "@/components/ui";
import type { FlowchartDiscipline } from "@/core";
import type { DisciplineStatus } from "./flowchart-layout";
import { departmentPrefix, type DepartmentStyle } from "./department-colors";
import {
  STATUS_STYLE,
  type FlowchartColorMode,
  type ToggleFn,
} from "./flowchart-status";
import type { ElectiveGroupBadgeMeta } from "./elective-group-colors";

export interface FlowchartDisciplineSheetProps {
  open: boolean;
  discipline: FlowchartDiscipline | null;
  colorMode: FlowchartColorMode;
  deptStyles: Map<string, DepartmentStyle> | null;
  discByCode: Map<string, FlowchartDiscipline>;
  coreqCodes?: Set<string>;
  electiveGroupBadges?: ElectiveGroupBadgeMeta[];
  onClose: () => void;
  onExitComplete: () => void;
  onToggle: ToggleFn;
  onSendToGrade?: (code: string, name: string) => void;
}

export const FlowchartDisciplineSheet: React.FC<
  FlowchartDisciplineSheetProps
> = ({
  open,
  discipline,
  colorMode,
  deptStyles,
  discByCode,
  coreqCodes,
  electiveGroupBadges,
  onClose,
  onExitComplete,
  onToggle,
  onSendToGrade,
}) => {
  const status = discipline ? (discipline.status as DisciplineStatus) : null;
  const style = status ? STATUS_STYLE[status] : null;
  const isCompleted = status === "completed";
  const isOptativa = discipline?.nature === "Optativa";
  const deptPrefix = discipline ? departmentPrefix(discipline.code) : "";
  const byDepartment =
    colorMode === "department" && Boolean(deptStyles?.get(deptPrefix));
  const coreqLabels = coreqCodes
    ? Array.from(coreqCodes).map((code) => {
        const target = discByCode.get(code);
        return target ? `${code} (${target.name})` : code;
      })
    : [];
  const hasMissingPrereqs =
    status === "locked" &&
    Boolean(discipline && discipline.missingPrerequisites.length > 0);
  const hasListedPrereqs =
    status !== "locked" &&
    Boolean(discipline && discipline.prerequisites.length > 0);
  const hasDependencies =
    hasMissingPrereqs || hasListedPrereqs || coreqLabels.length > 0;

  return (
    <BottomSheet
      open={open && discipline !== null}
      onClose={onClose}
      onExitComplete={onExitComplete}
      elevated
      aria-label={
        discipline
          ? `Detalhes de ${discipline.code} - ${discipline.name}`
          : "Detalhes da disciplina"
      }
    >
      {discipline && style ? (
        <div className="px-4 pt-1 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-4">
          <div className="space-y-1.5">
            <h2 className="text-base font-black leading-snug text-black">
              {discipline.name}
            </h2>
            <p className="text-xs font-bold text-neutral-600">
              {discipline.code} • {discipline.workloadHours}h •{" "}
              {discipline.level <= 0
                ? "Optativa"
                : `${discipline.level}º semestre`}
              {isOptativa ? " • Optativa de interesse" : ""}
              {byDepartment ? ` • Dept. ${deptPrefix}` : ""}
            </p>
            <div className="pt-0.5 flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border-2 border-ink text-xs font-black ${style.sticker} ${style.name}`}
              >
                <style.Icon
                  className={`w-3.5 h-3.5 ${style.iconClass}`}
                  aria-hidden
                />
                <span>
                  {style.label}
                  {isCompleted && discipline.grade
                    ? ` · Nota ${discipline.grade}`
                    : ""}
                </span>
              </span>
              {electiveGroupBadges?.map((badge) => (
                <span
                  key={badge.rawName}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-black"
                >
                  <span
                    aria-hidden
                    className="w-2.5 h-2.5 rounded-full border-[1.5px] border-ink shrink-0"
                    style={{ backgroundColor: badge.color }}
                  />
                  <span>{badge.label}</span>
                </span>
              ))}
            </div>
          </div>

          {hasDependencies ? (
            <div className="rounded-xl border-2 border-ink bg-canvas p-3 space-y-3">
              {hasMissingPrereqs ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-black uppercase tracking-wide text-neutral-500">
                    Falta cursar
                  </p>
                  <ul className="space-y-1 text-xs">
                    {discipline.missingPrerequisites.map((m, i) => (
                      <li key={i} className="font-bold leading-snug text-black">
                        {m}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {hasListedPrereqs ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-black uppercase tracking-wide text-neutral-500">
                    Pré-requisitos
                  </p>
                  <ul className="space-y-1 text-xs">
                    {discipline.prerequisites.map((code) => {
                      const name = discByCode.get(code)?.name;
                      return (
                        <li
                          key={code}
                          className="flex items-baseline gap-1.5 leading-snug"
                        >
                          <span className="font-bold text-black shrink-0">
                            {code}
                          </span>
                          {name ? (
                            <span className="font-medium text-neutral-600">
                              {name}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {coreqLabels.length > 0 ? (
                <div
                  className={
                    hasMissingPrereqs || hasListedPrereqs
                      ? "border-t border-black/10 dark:border-white/10 pt-2.5 space-y-1.5"
                      : "space-y-1.5"
                  }
                >
                  <p className="text-[11px] font-black uppercase tracking-wide text-neutral-500">
                    Cursar junto (co-requisito)
                  </p>
                  <ul className="space-y-1 text-xs">
                    {coreqLabels.map((label, i) => (
                      <li
                        key={i}
                        className="font-medium leading-snug text-black"
                      >
                        {label}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-2 pt-0.5">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => {
                onToggle(discipline.code, isCompleted);
                onClose();
              }}
            >
              {isCompleted ? (
                <>
                  <RotateCcw className="w-4 h-4 stroke-[2.5]" />
                  <span>Desmarcar como concluída</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>Marcar como concluída</span>
                </>
              )}
            </Button>

            {onSendToGrade && !isCompleted ? (
              <Button
                type="button"
                variant="primary"
                className="w-full"
                onClick={() => {
                  onSendToGrade(discipline.code, discipline.name);
                  onClose();
                }}
              >
                <CalendarPlus className="w-4 h-4 stroke-[2.5]" />
                <span>Enviar para o Montar Grade</span>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </BottomSheet>
  );
};
