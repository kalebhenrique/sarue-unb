import React from "react";
import { Check } from "lucide-react";
import {
  SHIFT_SLOT_RANGES,
  countSelectedDayShifts,
  type DayShiftSelection,
  type ShiftLetter,
} from "@/core";
import { DAYS_HEADER } from "./types";

const SHIFTS: ShiftLetter[] = ["M", "T", "N"];

export interface DayShiftMatrixProps {
  value: DayShiftSelection;
  onChange: (next: DayShiftSelection) => void;
  compact?: boolean;
  label?: string;
  showClearAction?: boolean;
}

export const DayShiftMatrix: React.FC<DayShiftMatrixProps> = ({
  value,
  onChange,
  compact = false,
  label = "Turnos",
  showClearAction = true,
}) => {
  const selectedCount = countSelectedDayShifts(value);
  const totalCells = DAYS_HEADER.length * SHIFTS.length;
  const allSelected = selectedCount === totalCells;

  const toggleCell = (dayId: number, shift: ShiftLetter) => {
    const current = value[dayId] ?? [];
    const exists = current.includes(shift);
    const nextShifts = exists
      ? current.filter((s) => s !== shift)
      : [...current, shift];
    onChange({ ...value, [dayId]: nextShifts });
  };

  const toggleDayColumn = (dayId: number) => {
    const current = value[dayId] ?? [];
    const nextShifts = current.length === SHIFTS.length ? [] : [...SHIFTS];
    onChange({ ...value, [dayId]: nextShifts });
  };

  const toggleShiftRow = (shift: ShiftLetter) => {
    const everyActive = DAYS_HEADER.every((d) =>
      (value[d.id] ?? []).includes(shift),
    );
    const next: DayShiftSelection = { ...value };
    for (const d of DAYS_HEADER) {
      const current = next[d.id] ?? [];
      if (everyActive) {
        next[d.id] = current.filter((s) => s !== shift);
      } else if (!current.includes(shift)) {
        next[d.id] = [...current, shift];
      }
    }
    onChange(next);
  };

  const handleToggleAll = () => {
    if (allSelected || selectedCount > 0) {
      onChange({});
      return;
    }
    const filled: DayShiftSelection = {};
    for (const d of DAYS_HEADER) {
      filled[d.id] = [...SHIFTS];
    }
    onChange(filled);
  };

  const cellHeight = compact ? "h-8" : "h-10 sm:h-9";
  const labelCol = compact ? "w-[48px]" : "w-[68px] sm:w-[82px]";

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-black uppercase tracking-wide text-neutral-600">
          {label}
        </span>
        {showClearAction ? (
          <button
            type="button"
            onClick={handleToggleAll}
            className="cursor-pointer text-[11px] font-bold text-blue-ink hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue rounded px-1"
          >
            {selectedCount > 0 ? "Desmarcar todos" : "Marcar todos"}
          </button>
        ) : null}
      </div>

      <div
        role="group"
        aria-label={label}
        className="space-y-1.5"
      >
        <div
          className={`grid gap-1 sm:gap-1.5 items-center`}
          style={{
            gridTemplateColumns: `${compact ? "48px" : "minmax(58px,82px)"} repeat(6, minmax(0, 1fr))`,
          }}
        >
          <span className={labelCol} aria-hidden="true" />
          {DAYS_HEADER.map((day) => {
            const colActive = (value[day.id]?.length ?? 0) === SHIFTS.length;
            return (
              <button
                key={day.id}
                type="button"
                onClick={() => toggleDayColumn(day.id)}
                aria-label={`Alternar todos os turnos de ${day.label}`}
                aria-pressed={colActive}
                className={`cursor-pointer text-[11px] font-black text-center py-0.5 rounded transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue ${
                  colActive
                    ? "text-blue-ink"
                    : "text-neutral-600 hover:text-black"
                }`}
              >
                {day.short}
              </button>
            );
          })}
        </div>

        {SHIFTS.map((shift) => {
          const info = SHIFT_SLOT_RANGES[shift];
          const rowActive = DAYS_HEADER.every((d) =>
            (value[d.id] ?? []).includes(shift),
          );
          return (
            <div
              key={shift}
              className="grid gap-1 sm:gap-1.5 items-center"
              style={{
                gridTemplateColumns: `${compact ? "48px" : "minmax(58px,82px)"} repeat(6, minmax(0, 1fr))`,
              }}
            >
              <button
                type="button"
                onClick={() => toggleShiftRow(shift)}
                aria-label={`Alternar ${info.label} em todos os dias`}
                aria-pressed={rowActive}
                className={`cursor-pointer text-left rounded py-0.5 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue ${
                  rowActive
                    ? "text-blue-ink"
                    : "text-black hover:text-blue-ink"
                }`}
              >
                <span className="block text-[11px] font-black leading-tight">
                  {compact ? info.label.slice(0, 3) : info.label}
                </span>
                {!compact ? (
                  <span className="hidden sm:block text-[10px] font-semibold text-neutral-500 leading-tight tabular-nums">
                    {info.timeRange}
                  </span>
                ) : null}
              </button>

              {DAYS_HEADER.map((day) => {
                const active = Boolean(value[day.id]?.includes(shift));
                return (
                  <button
                    key={`${day.id}-${shift}`}
                    type="button"
                    aria-pressed={active}
                    aria-label={`${day.label}, ${info.label} (${info.timeRange})`}
                    onClick={() => toggleCell(day.id, shift)}
                    className={`cursor-pointer ${cellHeight} w-full rounded-lg border-2 flex items-center justify-center transition-[background-color,border-color,transform] active:translate-y-px focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue ${
                      active
                        ? "bg-neo-blue border-ink"
                        : "bg-paper border-black/15 hover:border-ink/40 hover:bg-neutral-50"
                    }`}
                  >
                    {active ? (
                      <Check
                        className={`${compact ? "w-3.5 h-3.5" : "w-4 h-4"} text-white stroke-[3]`}
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};
