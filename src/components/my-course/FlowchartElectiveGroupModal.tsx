import React, { useState } from "react";
import {
  Badge,
  BottomSheet,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import type { FlowchartElectiveGroup } from "@/core";
import { DisciplineRow } from "./FlowchartList";
import {
  formatElectiveGroupName,
  getElectiveGroupColor,
} from "./elective-group-colors";

export interface FlowchartElectiveGroupModalProps {
  open: boolean;
  group: FlowchartElectiveGroup | null;
  groupIndex: number;
  isMobile: boolean;
  disciplineNames?: Map<string, string>;
  onClose: () => void;
  onExitComplete?: () => void;
  onToggle: (code: string, isEffectivelyCompleted: boolean) => void;
  onSendToGrade?: (code: string, name: string) => void;
}

export const FlowchartElectiveGroupModal: React.FC<
  FlowchartElectiveGroupModalProps
> = ({
  open,
  group,
  groupIndex,
  isMobile,
  disciplineNames,
  onClose,
  onExitComplete,
  onToggle,
  onSendToGrade,
}) => {
  const [mobileSelectedCode, setMobileSelectedCode] = useState<string | null>(
    null,
  );

  const displayName = group ? formatElectiveGroupName(group.name) : "";
  const markerColor = getElectiveGroupColor(groupIndex);
  const hasMin = Boolean(group && group.minHours > 0);
  const completedCount = group
    ? group.disciplines.filter((d) => d.status === "completed").length
    : 0;
  const summaryText = group
    ? hasMin
      ? `${group.completedHours}h / ${group.minHours}h mínimas`
      : `${completedCount}/${group.disciplines.length} concluídas`
    : "";

  const handleToggleMobileExpand = (code: string) => {
    setMobileSelectedCode((prev) => (prev === code ? null : code));
  };

  const disciplinesList = group ? (
    <div className="divide-y divide-black/10 border-t-2 border-ink">
      {group.disciplines.map((d) => (
        <DisciplineRow
          key={d.code}
          d={d}
          onToggle={onToggle}
          disciplineNames={disciplineNames}
          onSendToGrade={onSendToGrade}
          isMobileExpanded={mobileSelectedCode === d.code}
          onToggleMobileExpand={handleToggleMobileExpand}
        />
      ))}
    </div>
  ) : null;

  if (isMobile) {
    return (
      <BottomSheet
        open={open && group !== null}
        onClose={onClose}
        onExitComplete={() => {
          setMobileSelectedCode(null);
          onExitComplete?.();
        }}
        elevated
        aria-label={
          group ? `Cadeia seletiva ${displayName}` : "Cadeia seletiva"
        }
      >
        {group ? (
          <div className="max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="px-4 pt-1 pb-3 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  aria-hidden
                  className="w-3 h-3 rounded-full border-2 border-ink shrink-0"
                  style={{ backgroundColor: markerColor }}
                />
                <h2 className="text-base font-black leading-snug text-black">
                  {displayName}
                </h2>
                {group.isCompleted ? (
                  <Badge variant="success" size="sm">
                    Concluída
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs font-bold text-neutral-600 tabular-nums">
                {summaryText}
                {group.inProgressHours > 0 ? (
                  <span className="ml-1.5 text-blue-ink font-extrabold">
                    +{group.inProgressHours}h cursando
                  </span>
                ) : null}
              </p>
            </div>
            {disciplinesList}
          </div>
        ) : null}
      </BottomSheet>
    );
  }

  return (
    <Dialog
      open={open && group !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        {group ? (
          <>
            <DialogHeader className="px-5 pt-5 pb-3 pr-12 text-left">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  aria-hidden
                  className="w-3 h-3 rounded-full border-2 border-ink shrink-0"
                  style={{ backgroundColor: markerColor }}
                />
                <DialogTitle className="text-base font-black leading-snug">
                  {displayName}
                </DialogTitle>
                {group.isCompleted ? (
                  <Badge variant="success" size="sm">
                    Concluída
                  </Badge>
                ) : null}
              </div>
              <DialogDescription className="text-xs font-bold text-neutral-600 tabular-nums">
                {summaryText}
                {group.inProgressHours > 0 ? (
                  <span className="ml-1.5 text-blue-ink font-extrabold">
                    +{group.inProgressHours}h cursando
                  </span>
                ) : null}
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[65vh] overflow-y-auto overflow-x-hidden">
              {disciplinesList}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};
