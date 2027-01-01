import React, { useState } from "react";
import { Check, CircleDotDashed, Layers } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui";
import type { FlowchartElectiveGroup } from "@/core";
import { NODE_H, NODE_W, type Pt } from "./flowchart-layout";
import { SUPPORTS_HOVER, type FlowchartColorMode } from "./flowchart-status";
import {
  formatElectiveGroupName,
  getElectiveGroupColor,
} from "./elective-group-colors";

export interface FlowchartElectiveGroupNodeProps {
  group: FlowchartElectiveGroup;
  groupIndex: number;
  pos: Pt;
  dim: boolean;
  colorMode: FlowchartColorMode;
  isDragging: boolean;
  isMobile: boolean;
  onSelect: (groupName: string) => void;
  onHoverEnter?: (groupName: string) => void;
  onHoverLeave?: (groupName: string) => void;
}

export const FlowchartElectiveGroupNode = React.memo(
  function FlowchartElectiveGroupNode({
    group,
    groupIndex,
    pos,
    dim,
    colorMode,
    isDragging,
    isMobile,
    onSelect,
    onHoverEnter,
    onHoverLeave,
  }: FlowchartElectiveGroupNodeProps) {
    const [hovered, setHovered] = useState(false);
    const displayName = formatElectiveGroupName(group.name);
    const markerColor = getElectiveGroupColor(groupIndex);
    const hasMin = group.minHours > 0;
    const completedCount = group.disciplines.filter(
      (d) => d.status === "completed",
    ).length;
    const byDepartment = colorMode === "department";

    let stickerBg = byDepartment ? "bg-paper" : "bg-pastel-purple";
    let textColor = "text-black";
    let metaColor = byDepartment ? "text-neutral-600" : "text-black/70";
    let iconColor = "text-black stroke-[2.5]";
    let Icon = Layers;
    let statusLabel = "Pendente";

    if (group.isCompleted) {
      Icon = Check;
      statusLabel = "Cadeia concluída";
      if (!byDepartment) {
        stickerBg = "bg-neo-green";
        textColor = "text-ink";
        metaColor = "text-ink/75";
        iconColor = "text-ink stroke-[3]";
      } else {
        iconColor = "text-black stroke-[3]";
      }
    } else if (group.inProgressHours > 0) {
      Icon = CircleDotDashed;
      statusLabel = `Cursando +${group.inProgressHours}h`;
      if (!byDepartment) {
        stickerBg = "bg-neo-blue";
        textColor = "text-white";
        metaColor = "text-white/90";
        iconColor = "text-white stroke-[2.5]";
      }
    }

    const summaryText = hasMin
      ? `${group.completedHours}h / ${group.minHours}h mínimas`
      : `${completedCount}/${group.disciplines.length} concluídas`;

    const cardButton = (
      <button
        type="button"
        aria-label={`Cadeia seletiva ${displayName}: ${summaryText}`}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(group.name);
        }}
        className={`w-[212px] h-[78px] min-h-[78px] p-2 flex flex-col justify-between gap-1 text-left border-2 border-dashed border-ink rounded-lg shadow-neo-sm md:shadow-(--neo-card-shadow) cursor-pointer transition-[transform,box-shadow,opacity] duration-150 ease-out group-hover:translate-x-px group-hover:translate-y-px group-hover:shadow-neo-xs md:group-hover:translate-x-[2px] md:group-hover:translate-y-[2px] md:group-hover:shadow-[2px_2px_0_0_var(--neo-shadow)] active:translate-x-[2px] active:translate-y-[2px] md:active:translate-x-[4px] active:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 select-none ${stickerBg} ${
          dim ? "opacity-30" : "opacity-100"
        }`}
      >
        <span className="flex items-start gap-1.5 w-full min-w-0">
          <span
            aria-hidden
            className="w-2.5 h-2.5 rounded-full border-[1.5px] border-ink shrink-0 mt-0.5"
            style={{ backgroundColor: markerColor }}
          />
          <span
            className={`flex-1 min-w-0 text-[11px] font-black leading-[1.25] line-clamp-2 ${textColor}`}
          >
            {displayName}
          </span>
          <span className="shrink-0 mt-px">
            <Icon className={`w-3.5 h-3.5 ${iconColor}`} aria-hidden />
          </span>
        </span>

        <span className="flex items-center justify-between gap-1 w-full min-w-0">
          <span
            className={`text-[11px] font-bold truncate tabular-nums ${metaColor}`}
          >
            {byDepartment
              ? hasMin
                ? `${group.minHours}h • `
                : ""
              : `${
                  hasMin
                    ? `${group.completedHours}/${group.minHours}h`
                    : `${completedCount}/${group.disciplines.length}`
                } • `}
            {group.disciplines.length}{" "}
            {group.disciplines.length === 1 ? "opção" : "opções"}
          </span>
        </span>
      </button>
    );

    const showHoverPopover = !isMobile && SUPPORTS_HOVER && hovered && !isDragging;

    return (
      <div
        className="group absolute z-10"
        style={{ left: pos.x, top: pos.y, width: NODE_W, height: NODE_H }}
        onMouseEnter={
          !isMobile
            ? () => {
                if (SUPPORTS_HOVER) setHovered(true);
                onHoverEnter?.(group.name);
              }
            : undefined
        }
        onMouseLeave={
          !isMobile
            ? () => {
                if (SUPPORTS_HOVER) setHovered(false);
                onHoverLeave?.(group.name);
              }
            : undefined
        }
      >
        {!isMobile && SUPPORTS_HOVER ? (
          <Tooltip open={showHoverPopover} disableHoverablePopup>
            <TooltipTrigger render={<div className="w-full h-full" />}>
              {cardButton}
            </TooltipTrigger>

            <TooltipContent
              side="bottom"
              align="start"
              sideOffset={8}
              className="pointer-events-none w-[250px] p-2.5 text-left text-xs font-normal"
            >
              <div className="flex items-start gap-1.5">
                <span
                  aria-hidden
                  className="w-2.5 h-2.5 rounded-full border-[1.5px] border-ink shrink-0 mt-0.5"
                  style={{ backgroundColor: markerColor }}
                />
                <p className="font-black leading-snug">{displayName}</p>
              </div>
              <p className="text-[11px] font-bold text-neutral-600 mt-1">
                {summaryText}
                {group.inProgressHours > 0
                  ? ` · +${group.inProgressHours}h cursando`
                  : ""}
              </p>
              <p className="font-bold text-[11px] mt-0.5">{statusLabel}</p>
              <p className="text-[11px] font-medium text-neutral-500 mt-1">
                Clique para ver as {group.disciplines.length}{" "}
                {group.disciplines.length === 1 ? "disciplina" : "disciplinas"}
              </p>
            </TooltipContent>
          </Tooltip>
        ) : (
          cardButton
        )}
      </div>
    );
  },
);
