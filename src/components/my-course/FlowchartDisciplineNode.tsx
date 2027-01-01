import React, { useState } from "react";
import { CalendarPlus, Check, RotateCcw } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui";
import type { FlowchartDiscipline } from "@/core";
import {
  NODE_H,
  NODE_W,
  stickerColor,
  type DisciplineStatus,
  type Pt,
} from "./flowchart-layout";
import { departmentPrefix, type DepartmentStyle } from "./department-colors";
import {
  STATUS_STYLE,
  SUPPORTS_HOVER,
  type FlowchartColorMode,
  type ToggleFn,
} from "./flowchart-status";
import type { ElectiveGroupBadgeMeta } from "./elective-group-colors";

export interface FlowchartDisciplineNodeProps {
  discipline: FlowchartDiscipline;
  pos: Pt;
  dim: boolean;
  colorMode: FlowchartColorMode;
  deptStyle?: DepartmentStyle;
  hasOutgoing: boolean;
  corequisiteLabels?: string[];
  electiveGroupBadges?: ElectiveGroupBadgeMeta[];
  isMenuOpen: boolean;
  hasAnyMenuOpen: boolean;
  isDragging: boolean;
  isMobile: boolean;
  onToggle: ToggleFn;
  onSendToGrade?: (code: string, name: string) => void;
  onHoverEnter?: (code: string) => void;
  onHoverLeave?: (code: string) => void;
  onMenuOpenChange: (code: string, open: boolean) => void;
}

export const FlowchartDisciplineNode = React.memo(
  function FlowchartDisciplineNode({
    discipline: d,
    pos,
    dim,
    colorMode,
    deptStyle,
    hasOutgoing,
    corequisiteLabels,
    electiveGroupBadges,
    isMenuOpen,
    hasAnyMenuOpen,
    isDragging,
    isMobile,
    onToggle,
    onSendToGrade,
    onHoverEnter,
    onHoverLeave,
    onMenuOpenChange,
  }: FlowchartDisciplineNodeProps) {
    const [hovered, setHovered] = useState(false);
    const status = d.status as DisciplineStatus;
    const s = STATUS_STYLE[status];
    const isCompleted = status === "completed";
    const isOptativa = d.nature === "Optativa";
    const byDepartment = colorMode === "department" && !!deptStyle;
    const deptPrefix = departmentPrefix(d.code);

    let stickerBg = s.sticker;
    let textColor = s.name;
    let metaColor = s.meta;
    let iconColor = s.iconClass;
    let deptBg: string | undefined;

    if (byDepartment && deptStyle) {
      stickerBg = "";
      deptBg = deptStyle.sticker;
      textColor = deptStyle.name;
      metaColor = deptStyle.meta;
      iconColor = deptStyle.icon;
    } else if (isOptativa) {
      if (status === "available") {
        stickerBg = "bg-neo-purple";
        textColor = "text-ink";
        metaColor = "text-ink/70";
      } else if (status === "locked") {
        stickerBg = "bg-pastel-purple";
        textColor = "text-neutral-700";
        metaColor = "text-neutral-500";
      } else if (status === "completed") {
        stickerBg = "bg-pastel-purple";
        textColor = "text-black";
        metaColor = "text-black/60";
      }
    }

    const cardInner = (
      <>
        <span className="flex items-start gap-1.5 w-full min-w-0">
          <span
            className={`flex-1 min-w-0 text-[11px] font-black leading-[1.25] line-clamp-2 ${textColor}`}
          >
            {d.name}
          </span>
          <span className="shrink-0 mt-px">
            <s.Icon className={`w-3.5 h-3.5 ${iconColor}`} aria-hidden />
          </span>
        </span>

        <span className="flex items-center justify-between gap-1.5 w-full min-w-0">
          <span className={`text-[11px] font-bold truncate ${metaColor}`}>
            {d.code} • {d.workloadHours}h
          </span>
          {electiveGroupBadges && electiveGroupBadges.length > 0 ? (
            <span className="flex items-center gap-1 shrink-0" aria-hidden>
              {electiveGroupBadges.map((badge) => (
                <span
                  key={badge.rawName}
                  className="w-2.5 h-2.5 rounded-full border-[1.5px] border-ink"
                  style={{ backgroundColor: badge.color }}
                />
              ))}
            </span>
          ) : null}
        </span>
      </>
    );

    const hoverMotion = isMenuOpen
      ? "translate-x-px translate-y-px shadow-neo-xs md:translate-x-[2px] md:translate-y-[2px] md:shadow-[2px_2px_0_0_var(--neo-shadow)]"
      : !hasAnyMenuOpen
        ? "group-hover:translate-x-px group-hover:translate-y-px group-hover:shadow-neo-xs md:group-hover:translate-x-[2px] md:group-hover:translate-y-[2px] md:group-hover:shadow-[2px_2px_0_0_var(--neo-shadow)]"
        : "";

    const cardButton = (
      <button
        type="button"
        aria-label={`Opções para ${d.code} - ${d.name}`}
        onClick={
          isMobile
            ? (e) => {
                e.stopPropagation();
                onMenuOpenChange(d.code, true);
              }
            : undefined
        }
        className={`w-[212px] h-[78px] min-h-[78px] p-2 flex flex-col justify-between gap-1 text-left border-2 border-ink rounded-lg shadow-neo-sm md:shadow-(--neo-card-shadow) cursor-pointer transition-[transform,box-shadow,opacity] duration-150 ease-out ${hoverMotion} active:translate-x-[2px] active:translate-y-[2px] md:active:translate-x-[4px] active:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 select-none ${stickerBg} ${
          dim ? "opacity-30" : "opacity-100"
        }`}
        style={deptBg ? { backgroundColor: deptBg } : undefined}
      >
        {cardInner}
      </button>
    );

    const showHoverPopover =
      !isMobile && SUPPORTS_HOVER && hovered && !hasAnyMenuOpen && !isDragging;

    const dropdown = isMobile ? (
      cardButton
    ) : (
      <DropdownMenu
        modal={false}
        open={isMenuOpen}
        onOpenChange={(open) => onMenuOpenChange(d.code, open)}
      >
        <DropdownMenuTrigger render={cardButton} />

        <DropdownMenuContent side="bottom" align="start">
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onToggle(d.code, isCompleted);
            }}
          >
            {isCompleted ? (
              <>
                <RotateCcw />
                <span>Desmarcar como concluída</span>
              </>
            ) : (
              <>
                <Check />
                <span>Marcar como concluída</span>
              </>
            )}
          </DropdownMenuItem>

          {onSendToGrade && !isCompleted && (
            <DropdownMenuItem
              onClick={(e) => {
                e.stopPropagation();
                onSendToGrade(d.code, d.name);
              }}
            >
              <CalendarPlus />
              <span>Enviar para o Montar Grade</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );

    return (
      <div
        className="group absolute z-10"
        style={{ left: pos.x, top: pos.y, width: NODE_W, height: NODE_H }}
        onMouseEnter={
          !isMobile
            ? () => {
                if (SUPPORTS_HOVER) setHovered(true);
                onHoverEnter?.(d.code);
              }
            : undefined
        }
        onMouseLeave={
          !isMobile
            ? () => {
                if (SUPPORTS_HOVER) setHovered(false);
                onHoverLeave?.(d.code);
              }
            : undefined
        }
      >
        {!isMobile && SUPPORTS_HOVER ? (
          <Tooltip open={showHoverPopover} disableHoverablePopup>
            <TooltipTrigger render={<div className="w-full h-full" />}>
              {dropdown}
            </TooltipTrigger>

            <TooltipContent
              side="bottom"
              align="start"
              sideOffset={8}
              className="pointer-events-none w-[250px] p-2.5 text-left text-xs font-normal"
            >
              <p className="font-black leading-snug">{d.name}</p>
              <p className="text-[11px] font-bold text-neutral-600 mb-1">
                {d.code} • {d.workloadHours}h •{" "}
                {d.level <= 0 ? "Optativa" : `${d.level}º semestre`}
                {isOptativa ? " • Optativa de interesse" : ""}
                {byDepartment ? ` • Dept. ${deptPrefix}` : ""}
              </p>
              <p className="font-bold text-[11px]">
                {s.label}
                {isCompleted && d.grade ? ` · Nota ${d.grade}` : ""}
              </p>
              {status === "locked" && d.missingPrerequisites.length > 0 && (
                <>
                  <p className="font-black text-[11px] mt-1">
                    Pré-requisitos:
                  </p>
                  <ul className="space-y-0.5 text-[11px]">
                    {d.missingPrerequisites.map((m, i) => (
                      <li key={i} className="font-medium leading-tight">
                        {m}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {d.prerequisites.length > 0 && status !== "locked" && (
                <p className="font-bold text-[11px] mt-1">
                  {d.prerequisites.length} pré-requisito(s)
                </p>
              )}
              {corequisiteLabels && corequisiteLabels.length > 0 && (
                <>
                  <p className="font-black text-[11px] mt-1">
                    Co-requisito (cursar junto):
                  </p>
                  <ul className="space-y-0.5 text-[11px]">
                    {corequisiteLabels.map((label, i) => (
                      <li key={i} className="font-medium leading-tight">
                        {label}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {electiveGroupBadges && electiveGroupBadges.length > 0 && (
                <div className="mt-1 space-y-0.5">
                  {electiveGroupBadges.map((badge) => (
                    <p
                      key={badge.rawName}
                      className="flex items-center gap-1.5 text-[11px] font-bold leading-tight"
                    >
                      <span
                        aria-hidden
                        className="w-2.5 h-2.5 rounded-full border-[1.5px] border-ink shrink-0"
                        style={{ backgroundColor: badge.color }}
                      />
                      <span>{badge.label}</span>
                    </p>
                  ))}
                </div>
              )}
            </TooltipContent>
          </Tooltip>
        ) : (
          dropdown
        )}

        {hasOutgoing && (
          <span
            aria-hidden
            style={{
              background: byDepartment
                ? (deptStyle?.sticker ?? stickerColor(d))
                : stickerColor(d),
              borderColor:
                "color-mix(in srgb, var(--color-ink-edge) 35%, transparent)",
            }}
            className={`pointer-events-none absolute -right-[3px] top-1/2 -translate-y-1/2 w-1.5 h-1.5 border rounded-full transition-opacity duration-150 ${
              dim ? "opacity-30" : "opacity-100"
            }`}
          />
        )}
      </div>
    );
  },
);
