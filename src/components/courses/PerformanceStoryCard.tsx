import React from "react";
import {
  Award,
  BookOpenCheck,
  History,
  Minus,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  IRA_MENTIONS,
  type AcademicHistoryReport,
  type IraMention,
} from "@/core";

const MENTION_COLORS: Record<IraMention, string> = {
  SS: "var(--color-neo-green)",
  MS: "var(--color-sticker-blue)",
  MM: "var(--color-neo-yellow)",
  MI: "#fb923c",
  II: "var(--color-neo-coral)",
  SR: "var(--color-neo-danger)",
};

const SVG_W = 448;
const SVG_H = 186;
const PAD_LEFT = 28;
const PAD_RIGHT = 14;
const PAD_TOP = 14;
const PAD_BOTTOM = 28;
const PLOT_W = SVG_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_H - PAD_TOP - PAD_BOTTOM;
const BASELINE_Y = PAD_TOP + PLOT_H;
const Y_TICKS = [0, 1, 2, 3, 4, 5];

const DONUT_CX = 110;
const DONUT_CY = 110;
const DONUT_OUTER_R = 92;
const DONUT_INNER_R = 56;

function yForValue(val: number): number {
  const clamped = Math.max(0, Math.min(5, val));
  return PAD_TOP + PLOT_H - (clamped / 5) * PLOT_H;
}

function buildPolyline(pts: Array<{ x: number; y: number }>): string {
  return pts
    .map(
      (p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
    )
    .join(" ");
}

function polarToCartesian(radius: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: DONUT_CX + radius * Math.cos(rad),
    y: DONUT_CY + radius * Math.sin(rad),
  };
}

function donutSlicePath(startAngle: number, endAngle: number): string {
  const oStart = polarToCartesian(DONUT_OUTER_R, startAngle);
  const oEnd = polarToCartesian(DONUT_OUTER_R, endAngle);
  const iEnd = polarToCartesian(DONUT_INNER_R, endAngle);
  const iStart = polarToCartesian(DONUT_INNER_R, startAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return [
    `M ${oStart.x.toFixed(2)} ${oStart.y.toFixed(2)}`,
    `A ${DONUT_OUTER_R} ${DONUT_OUTER_R} 0 ${largeArc} 1 ${oEnd.x.toFixed(2)} ${oEnd.y.toFixed(2)}`,
    `L ${iEnd.x.toFixed(2)} ${iEnd.y.toFixed(2)}`,
    `A ${DONUT_INNER_R} ${DONUT_INNER_R} 0 ${largeArc} 0 ${iStart.x.toFixed(2)} ${iStart.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function formatIndex(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return value.toFixed(2).replace(".", ",");
}

export type PerformanceExportRange = "lastSemester" | "lastYear" | "all";

export interface PerformanceExportSlice {
  report: AcademicHistoryReport;
  periodRangeLabel: string;
  filenameSuffix: string;
  primaryLabel: string;
  primaryValue: number | null;
  primarySublabel: string;
}

export function getPerformanceExportRangeSemesters(
  report: AcademicHistoryReport,
  range: PerformanceExportRange,
) {
  const chrono = report.chronologicalSemesters;
  if (chrono.length === 0 || range === "all") return chrono;
  const last = chrono[chrono.length - 1];
  if (range === "lastSemester") return [last];
  const lastYearPrefix = last.label.slice(0, 4) + ".";
  const sameYear = chrono.filter((s) => s.label.startsWith(lastYearPrefix));
  return sameYear.length > 0 ? sameYear : [last];
}

export function sliceAcademicHistoryReport(
  report: AcademicHistoryReport,
  range: PerformanceExportRange,
): PerformanceExportSlice {
  const chrono = report.chronologicalSemesters;
  if (range === "all" || chrono.length === 0) {
    const count = chrono.length;
    const rangeText =
      count > 1
        ? `${chrono[0].label} – ${chrono[count - 1].label}`
        : chrono[0]?.label || "Histórico acadêmico";
    const displayIra = report.totals.officialIra ?? report.totals.computedIra;
    return {
      report,
      periodRangeLabel:
        count > 0
          ? `${rangeText} • ${count} ${count === 1 ? "período" : "períodos"}`
          : rangeText,
      filenameSuffix:
        count > 1 ? `${chrono[0].label}-${chrono[count - 1].label}` : chrono[0]?.label || "historico",
      primaryLabel: "IRA",
      primaryValue: displayIra,
      primarySublabel: report.totals.peakCumulativeIra
        ? `Pico ${formatIndex(report.totals.peakCumulativeIra.cumulativeIra)}`
        : `${count} ${count === 1 ? "sem." : "sems."}`,
    };
  }

  const selected = getPerformanceExportRangeSemesters(report, range);
  const first = selected[0];
  const last = selected[selected.length - 1];
  const mentionDistribution: Record<IraMention, number> = {
    SS: 0,
    MS: 0,
    MM: 0,
    MI: 0,
    II: 0,
    SR: 0,
  };
  let approvedCount = 0;
  let failedCount = 0;
  let withdrawnCount = 0;
  let approvedCredits = 0;
  let approvedHours = 0;
  let totalDisciplines = 0;
  let weightedSum = 0;
  let weightedCredits = 0;

  for (const sem of selected) {
    approvedCount += sem.approvedCount;
    failedCount += sem.failedCount;
    withdrawnCount += sem.withdrawnCount;
    approvedCredits += sem.approvedCredits;
    approvedHours += sem.approvedHours;
    totalDisciplines += sem.disciplines.length;
    if (sem.semesterIra !== null && sem.attemptedCredits > 0) {
      weightedSum += sem.semesterIra * sem.attemptedCredits;
      weightedCredits += sem.attemptedCredits;
    }
    for (const d of sem.disciplines) {
      if (d.mention) {
        mentionDistribution[d.mention] = (mentionDistribution[d.mention] || 0) + 1;
      }
    }
  }

  const gradedTotal = approvedCount + failedCount;
  const approvalRate =
    gradedTotal > 0 ? Math.round((approvedCount / gradedTotal) * 100) : null;
  const periodIra =
    range === "lastSemester"
      ? last.semesterIra
      : weightedCredits > 0
        ? weightedSum / weightedCredits
        : last.semesterIra;
  const rangeText =
    selected.length > 1 ? `${first.label} – ${last.label}` : last.label;

  return {
    report: {
      semesters: [...selected].reverse(),
      chronologicalSemesters: selected,
      totals: {
        ...report.totals,
        semestersCount: selected.length,
        totalDisciplines,
        approvedCount,
        failedCount,
        withdrawnCount,
        approvedCredits: Math.round(approvedCredits * 100) / 100,
        approvedHours,
        approvalRate,
        officialIra: last.cumulativeIra,
        computedIra: last.cumulativeIra,
        mentionDistribution,
      },
    },
    periodRangeLabel:
      range === "lastSemester"
        ? `${rangeText} • Último semestre`
        : `${rangeText} • Último ano`,
    filenameSuffix:
      selected.length > 1 ? `${first.label}-${last.label}` : last.label,
    primaryLabel: "Média",
    primaryValue: periodIra,
    primarySublabel:
      last.cumulativeIra !== null
        ? `IRA ${formatIndex(last.cumulativeIra)}`
        : `${selected.length} ${selected.length === 1 ? "sem." : "sems."}`,
  };
}

export interface PerformanceStoryCardProps {
  report: AcademicHistoryReport;
  logoSrc: string;
  periodRangeLabel: string;
  primaryLabel?: string;
  primaryValue?: number | null;
  primarySublabel?: string;
}

export const PerformanceStoryCard: React.FC<PerformanceStoryCardProps> = ({
  report,
  logoSrc,
  periodRangeLabel,
  primaryLabel = "IRA",
  primaryValue,
  primarySublabel,
}) => {
  const { totals, chronologicalSemesters } = report;
  const displayPrimary =
    primaryValue !== undefined
      ? primaryValue
      : (totals.officialIra ?? totals.computedIra);
  const displayPrimarySublabel =
    primarySublabel ??
    (totals.peakCumulativeIra
      ? `Pico ${formatIndex(totals.peakCumulativeIra.cumulativeIra)}`
      : `${totals.semestersCount} ${totals.semestersCount === 1 ? "sem." : "sems."}`);

  const linePoints = chronologicalSemesters.filter(
    (s) => s.semesterIra !== null || s.cumulativeIra !== null,
  );
  const xForIdx = (idx: number) =>
    linePoints.length <= 1
      ? PAD_LEFT + PLOT_W / 2
      : PAD_LEFT + (idx / (linePoints.length - 1)) * PLOT_W;

  const cumulativePts: Array<{ x: number; y: number }> = [];
  const semesterPts: Array<{ x: number; y: number }> = [];
  linePoints.forEach((sem, idx) => {
    const x = xForIdx(idx);
    if (sem.cumulativeIra !== null) {
      cumulativePts.push({ x, y: yForValue(sem.cumulativeIra) });
    }
    if (sem.semesterIra !== null) {
      semesterPts.push({ x, y: yForValue(sem.semesterIra) });
    }
  });

  const cumulativeLine = buildPolyline(cumulativePts);
  const cumulativeArea =
    cumulativePts.length > 1
      ? `${cumulativeLine} L ${cumulativePts[cumulativePts.length - 1].x.toFixed(1)} ${BASELINE_Y.toFixed(1)} L ${cumulativePts[0].x.toFixed(1)} ${BASELINE_Y.toFixed(1)} Z`
      : "";
  const semesterLine = buildPolyline(semesterPts);

  const visibleXIndices = new Set<number>();
  if (linePoints.length <= 3) {
    linePoints.forEach((_, idx) => visibleXIndices.add(idx));
  } else {
    visibleXIndices.add(0);
    visibleXIndices.add(Math.floor((linePoints.length - 1) / 2));
    visibleXIndices.add(linePoints.length - 1);
  }

  const lastSem = linePoints[linePoints.length - 1] ?? null;
  const prevSem = linePoints.length >= 2 ? linePoints[linePoints.length - 2] : null;
  const delta =
    lastSem &&
    lastSem.semesterIra !== null &&
    prevSem &&
    prevSem.semesterIra !== null
      ? Number((lastSem.semesterIra - prevSem.semesterIra).toFixed(2))
      : null;

  const rawSlices = IRA_MENTIONS.map((mention) => ({
    mention,
    count: totals.mentionDistribution[mention] || 0,
    color: MENTION_COLORS[mention],
  })).filter((s) => s.count > 0);
  const mentionTotal = rawSlices.reduce((sum, s) => sum + s.count, 0);
  let angle = 0;
  const slices = rawSlices.map((s) => {
    const sweep = mentionTotal > 0 ? (s.count / mentionTotal) * 360 : 0;
    const startAngle = angle;
    const endAngle = angle + sweep;
    angle = endAngle;
    return {
      ...s,
      pct: mentionTotal > 0 ? Math.round((s.count / mentionTotal) * 100) : 0,
      startAngle,
      endAngle,
    };
  });
  const topPct =
    mentionTotal > 0
      ? Math.round(
          (((totals.mentionDistribution.SS || 0) +
            (totals.mentionDistribution.MS || 0)) /
            mentionTotal) *
            100,
        )
      : 0;

  return (
    <div className="relative w-[540px] h-[960px] bg-canvas px-7 pt-14 pb-12 flex flex-col justify-between gap-4 overflow-hidden [&_*]:shadow-none! [&_*::after]:shadow-none!">
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full"
      >
        <defs>
          <pattern
            id="sarue-export-grid-courses"
            width="32"
            height="32"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 32 0 L 0 0 0 32"
              fill="none"
              stroke="var(--grid-line)"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill="url(#sarue-export-grid-courses)"
        />
      </svg>

      <div className="relative z-10 flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <p className="text-[40px] font-black text-black leading-[1.02] tracking-tight">
            Desempenho
          </p>
          <p className="text-[15px] font-bold text-neutral-600 mt-1.5 tabular-nums truncate">
            {periodRangeLabel}
          </p>
        </div>
        <img
          src={logoSrc}
          alt=""
          aria-hidden="true"
          className="w-[52px] h-[52px] rounded-2xl border-2 border-ink shrink-0 object-cover select-none pointer-events-none"
        />
      </div>

      <div className="relative z-10 flex-1 flex flex-col justify-center gap-4 min-h-0">
        <div className="grid grid-cols-3 gap-2.5 shrink-0">
          <div className="bg-sticker-blue border-2 border-ink rounded-2xl px-3.5 py-3 flex flex-col justify-between gap-1.5 text-ink">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[12px] font-black uppercase tracking-wider">
                {primaryLabel}
              </span>
              <Award className="w-4 h-4 stroke-[2.5] shrink-0" aria-hidden="true" />
            </div>
            <div className="text-[30px] font-black tabular-nums leading-none">
              {formatIndex(displayPrimary)}
            </div>
            <p className="text-[12px] font-bold truncate tabular-nums">
              {displayPrimarySublabel}
            </p>
          </div>

          <div className="bg-neo-green border-2 border-ink rounded-2xl px-3.5 py-3 flex flex-col justify-between gap-1.5 text-ink">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[12px] font-black uppercase tracking-wider">
                Aprov.
              </span>
              <BookOpenCheck
                className="w-4 h-4 stroke-[2.5] shrink-0"
                aria-hidden="true"
              />
            </div>
            <div className="text-[30px] font-black tabular-nums leading-none">
              {totals.approvalRate !== null ? `${totals.approvalRate}%` : "—"}
            </div>
            <p className="text-[12px] font-bold truncate tabular-nums">
              {totals.approvedCount} aprov.
              {totals.failedCount > 0 ? ` • ${totals.failedCount} repr.` : ""}
            </p>
          </div>

          <div className="bg-neo-yellow border-2 border-ink rounded-2xl px-3.5 py-3 flex flex-col justify-between gap-1.5 text-ink">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[12px] font-black uppercase tracking-wider">
                Horas
              </span>
              <History className="w-4 h-4 stroke-[2.5] shrink-0" aria-hidden="true" />
            </div>
            <div className="text-[30px] font-black tabular-nums leading-none">
              {Math.round(totals.approvedHours).toLocaleString("pt-BR")}h
            </div>
            <p className="text-[12px] font-bold truncate tabular-nums">
              {totals.approvedCredits} créditos
            </p>
          </div>
        </div>

        {linePoints.length > 1 ? (
          <div className="bg-paper border-2 border-ink rounded-2xl p-4 flex flex-col gap-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[18px] font-black text-black leading-none">
                Evolução
              </h2>
              <div className="flex items-center gap-3 text-[13px] font-extrabold text-black">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-neo-blue border-2 border-ink inline-block" />
                  IRA
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-neo-yellow border-2 border-ink inline-block" />
                  Média
                </span>
              </div>
            </div>

            <svg
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="w-full h-auto block select-none"
            >
              {Y_TICKS.map((tick) => {
                const y = yForValue(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={PAD_LEFT}
                      y1={y}
                      x2={SVG_W - PAD_RIGHT}
                      y2={y}
                      stroke={
                        tick === 0
                          ? "var(--color-ink)"
                          : "var(--color-neutral-500)"
                      }
                      strokeOpacity={tick === 0 ? 0.85 : 0.28}
                      strokeWidth={tick === 0 ? 2 : 1}
                    />
                    <text
                      x={PAD_LEFT - 8}
                      y={y + 4.5}
                      textAnchor="end"
                      fill="var(--color-neutral-600)"
                      fontSize="13"
                      fontWeight="700"
                      className="tabular-nums"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {cumulativeArea ? (
                <path
                  d={cumulativeArea}
                  fill="var(--color-neo-blue)"
                  fillOpacity={0.14}
                />
              ) : null}

              {cumulativeLine && cumulativePts.length > 1 ? (
                <path
                  d={cumulativeLine}
                  fill="none"
                  stroke="var(--color-neo-blue)"
                  strokeWidth={3.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}

              {semesterLine && semesterPts.length > 1 ? (
                <>
                  <path
                    d={semesterLine}
                    fill="none"
                    stroke="var(--color-ink)"
                    strokeWidth={5.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={semesterLine}
                    fill="none"
                    stroke="var(--color-neo-yellow)"
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              ) : null}

              {linePoints.map((sem, idx) => {
                const x = xForIdx(idx);
                const showLabel = visibleXIndices.has(idx);
                const anchor =
                  idx === 0
                    ? "start"
                    : idx === linePoints.length - 1
                      ? "end"
                      : "middle";
                return (
                  <g key={sem.id}>
                    {sem.cumulativeIra !== null ? (
                      <circle
                        cx={x}
                        cy={yForValue(sem.cumulativeIra)}
                        r={5}
                        fill="var(--color-neo-blue)"
                        stroke="var(--color-ink)"
                        strokeWidth={2}
                      />
                    ) : null}
                    {sem.semesterIra !== null ? (
                      <circle
                        cx={x}
                        cy={yForValue(sem.semesterIra)}
                        r={5}
                        fill="var(--color-neo-yellow)"
                        stroke="var(--color-ink)"
                        strokeWidth={2}
                      />
                    ) : null}
                    {showLabel ? (
                      <text
                        x={x}
                        y={SVG_H - 6}
                        textAnchor={anchor}
                        fill="var(--color-black)"
                        fontSize="13"
                        fontWeight="800"
                        className="tabular-nums"
                      >
                        {sem.label}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>

            <div className="pt-2 border-t-2 border-black/10 flex items-center gap-1.5 text-[14px] font-extrabold text-black">
              {delta !== null && delta > 0 ? (
                <>
                  <span>
                    Média subiu +{delta.toFixed(2).replace(".", ",")} no último
                    período
                  </span>
                  <TrendingUp className="w-4 h-4 text-ink-success stroke-[2.5] shrink-0" />
                </>
              ) : delta !== null && delta < 0 ? (
                <>
                  <span>
                    Média variou {delta.toFixed(2).replace(".", ",")} no último
                    período
                  </span>
                  <TrendingDown className="w-4 h-4 text-neo-danger stroke-[2.5] shrink-0" />
                </>
              ) : lastSem ? (
                <>
                  <span>
                    Último período ({lastSem.label}): média{" "}
                    {formatIndex(lastSem.semesterIra)}
                  </span>
                  <Minus className="w-4 h-4 text-neutral-500 stroke-[2.5] shrink-0" />
                </>
              ) : null}
            </div>
          </div>
        ) : null}

        {mentionTotal > 0 ? (
          <div className="bg-paper border-2 border-ink rounded-2xl p-4 flex flex-col gap-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[18px] font-black text-black leading-none">
                Menções
              </h2>
              <span className="text-[14px] font-black text-ink-success tabular-nums">
                {topPct}% SS ou MS
              </span>
            </div>

            <div className="flex items-center gap-5">
              <svg
                viewBox="0 0 220 220"
                className="w-[180px] h-[180px] shrink-0 select-none"
              >
                {slices.length === 1 ? (
                  <>
                    <circle
                      cx={DONUT_CX}
                      cy={DONUT_CY}
                      r={DONUT_OUTER_R}
                      fill={slices[0].color}
                      stroke="var(--color-ink)"
                      strokeWidth={2.5}
                    />
                    <circle
                      cx={DONUT_CX}
                      cy={DONUT_CY}
                      r={DONUT_INNER_R}
                      fill="var(--color-paper)"
                      stroke="var(--color-ink)"
                      strokeWidth={2.5}
                    />
                  </>
                ) : (
                  slices.map((slice) => (
                    <path
                      key={slice.mention}
                      d={donutSlicePath(slice.startAngle, slice.endAngle)}
                      fill={slice.color}
                      stroke="var(--color-ink)"
                      strokeWidth={2.5}
                      strokeLinejoin="round"
                    />
                  ))
                )}
                <text
                  x={DONUT_CX}
                  y={DONUT_CY - 8}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="var(--color-black)"
                  fontSize="44"
                  fontWeight="900"
                  className="tabular-nums"
                >
                  {mentionTotal}
                </text>
                <text
                  x={DONUT_CX}
                  y={DONUT_CY + 24}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="var(--color-neutral-600)"
                  fontSize="16"
                  fontWeight="800"
                >
                  {mentionTotal === 1 ? "menção" : "menções"}
                </text>
              </svg>

              <div className="flex-1 min-w-0 space-y-2">
                {slices.map((slice) => (
                  <div
                    key={slice.mention}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2 text-[16px] font-black text-black">
                      <span
                        className="w-3.5 h-3.5 rounded-full border-2 border-ink shrink-0"
                        style={{ backgroundColor: slice.color }}
                      />
                      {slice.mention}
                    </span>
                    <span className="text-[15px] font-extrabold text-black tabular-nums">
                      {slice.count}{" "}
                      <span className="text-neutral-600 font-bold">
                        ({slice.pct}%)
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="relative z-10 flex items-center justify-center shrink-0">
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border-2 border-ink bg-paper">
          <img
            src={logoSrc}
            alt=""
            aria-hidden="true"
            className="w-5 h-5 rounded-sm object-cover shrink-0"
          />
          <span className="text-[14px] font-black text-black tracking-tight">
            sarue.app.br
          </span>
        </div>
      </div>
    </div>
  );
};
