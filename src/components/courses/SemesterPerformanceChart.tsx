import React, { useMemo, useState } from "react";
import {
  ArrowDownRight,
  Minus,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type { SemesterPerformanceSummary } from "@/core";

export interface SemesterPerformanceChartProps {
  /** Semestres regulares em ordem cronológica (mais antigo -> mais recente). */
  semesters: SemesterPerformanceSummary[];
  /** Callback ao clicar em um período no desktop para navegar e abrir o accordion do semestre. */
  onSelectSemester?: (semesterId: string) => void;
  avgApprovedHoursPerSemester?: number | null;
  heaviestSemester?: { period: string; attemptedHours: number } | null;
  forExport?: boolean;
}

function formatIndex(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return value.toFixed(2).replace(".", ",");
}

const CHART_HEIGHT = 215;
const PAD_LEFT = 30;
const PAD_RIGHT = 20;
const PAD_TOP = 18;
const PAD_BOTTOM = 30;
const PLOT_H = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;
const BASELINE_Y = PAD_TOP + PLOT_H;

const Y_TICKS = [0, 1, 2, 3, 4, 5];

function yForValue(val: number): number {
  const clamped = Math.max(0, Math.min(5, val));
  return PAD_TOP + PLOT_H - (clamped / 5) * PLOT_H;
}

interface PlotPoint {
  x: number;
  y: number;
}

function buildPolylinePath(pts: PlotPoint[]): string {
  if (pts.length === 0) return "";
  return pts
    .map(
      (p, idx) =>
        `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
    )
    .join(" ");
}

function buildAreaPath(pts: PlotPoint[]): string {
  if (pts.length < 2) return "";
  const line = buildPolylinePath(pts);
  const first = pts[0];
  const last = pts[pts.length - 1];
  return `${line} L ${last.x.toFixed(1)} ${BASELINE_Y.toFixed(1)} L ${first.x.toFixed(1)} ${BASELINE_Y.toFixed(1)} Z`;
}

export const SemesterPerformanceChart: React.FC<
  SemesterPerformanceChartProps
> = ({
  semesters,
  onSelectSemester,
  avgApprovedHoursPerSemester,
  heaviestSemester,
  forExport = false,
}) => {
  const matchesMobile = useMediaQuery("(max-width: 767px)");
  const isMobile = forExport ? false : matchesMobile;
  const points = useMemo(
    () =>
      semesters.filter(
        (s) => s.semesterIra !== null || s.cumulativeIra !== null,
      ),
    [semesters],
  );

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (points.length === 0) return null;

  // No mobile, largura proporcional ao número de períodos para scroll horizontal sem achatar
  const chartWidth = isMobile ? Math.max(460, points.length * 72) : 560;
  const plotW = chartWidth - PAD_LEFT - PAD_RIGHT;

  const xForIndex = (idx: number): number => {
    if (points.length === 1) return PAD_LEFT + plotW / 2;
    return PAD_LEFT + (idx / (points.length - 1)) * plotW;
  };

  const semesterPlotPoints: PlotPoint[] = [];
  const cumulativePlotPoints: PlotPoint[] = [];

  points.forEach((sem, idx) => {
    const x = xForIndex(idx);
    if (sem.semesterIra !== null) {
      semesterPlotPoints.push({ x, y: yForValue(sem.semesterIra) });
    }
    if (sem.cumulativeIra !== null) {
      cumulativePlotPoints.push({ x, y: yForValue(sem.cumulativeIra) });
    }
  });

  const cumulativeArea = buildAreaPath(cumulativePlotPoints);
  const cumulativeLine = buildPolylinePath(cumulativePlotPoints);
  const semesterLine = buildPolylinePath(semesterPlotPoints);

  const activeIndex =
    !isMobile && hoveredIndex !== null && hoveredIndex < points.length
      ? hoveredIndex
      : null;
  const activeSemester = activeIndex !== null ? points[activeIndex] : null;

  const lastSem = points[points.length - 1];
  const prevSem = points.length >= 2 ? points[points.length - 2] : null;
  const delta =
    lastSem.semesterIra !== null && prevSem && prevSem.semesterIra !== null
      ? Number((lastSem.semesterIra - prevSem.semesterIra).toFixed(2))
      : null;

  const labelStep = !isMobile && points.length > 8 ? 2 : 1;

  const tooltipLeftPct =
    activeIndex !== null
      ? Math.max(
          18,
          Math.min(82, (xForIndex(activeIndex) / chartWidth) * 100),
        )
      : 50;

  return (
    <Card className="p-4 sm:p-5 flex flex-col justify-between">
      <CardHeader className="mb-2 space-y-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base font-black text-black leading-tight">
            Evolução por Semestre
          </CardTitle>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-extrabold text-black">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-full bg-neo-blue border-2 border-ink inline-block"
                aria-hidden="true"
              />
              IRA acum.
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-full bg-neo-yellow border-2 border-ink inline-block"
                aria-hidden="true"
              />
              Média ponderada
            </span>
          </div>
        </div>
      </CardHeader>

      <CardContent className="relative pt-1">
        {/* Tooltip neobrutalista flutuante apenas no desktop */}
        {!isMobile && activeSemester ? (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border-2 border-ink bg-canvas px-2.5 py-1.5 text-[11px] whitespace-nowrap"
            style={{ left: `${tooltipLeftPct}%` }}
          >
            <div className="font-black text-black mb-0.5">
              {activeSemester.label}
              {activeSemester.semesterOrder
                ? ` • ${activeSemester.semesterOrder}º período`
                : ""}
            </div>
            <div className="flex items-center gap-2.5 font-bold tabular-nums">
              <span className="inline-flex items-center gap-1 text-black">
                <span className="w-2 h-2 rounded-full bg-neo-yellow border border-ink" />
                Média pond. {formatIndex(activeSemester.semesterIra)}
              </span>
              <span className="inline-flex items-center gap-1 text-black">
                <span className="w-2 h-2 rounded-full bg-neo-blue border border-ink" />
                IRA {formatIndex(activeSemester.cumulativeIra)}
              </span>
            </div>
            {onSelectSemester ? (
              <div className="mt-1 pt-1 border-t border-black/10 flex items-center gap-1 text-[10px] font-extrabold text-blue-ink">
                <ArrowDownRight className="w-3 h-3 stroke-[2.5]" />
                <span>Ir para o semestre</span>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className={isMobile ? "overflow-x-auto pb-1 -mx-1 px-1" : ""}>
          <svg
            viewBox={`0 0 ${chartWidth} ${CHART_HEIGHT}`}
            style={isMobile ? { width: `${chartWidth}px` } : undefined}
            className={
              isMobile
                ? "block h-[200px] select-none"
                : "w-full h-auto select-none overflow-visible"
            }
            role="img"
            aria-label="Gráfico de linhas da evolução da média ponderada e do IRA acumulado"
            onMouseLeave={!isMobile ? () => setHoveredIndex(null) : undefined}
          >
            {/* Linhas de grade horizontais (0..5) */}
            {Y_TICKS.map((tick) => {
              const y = yForValue(tick);
              return (
                <g key={tick}>
                  <line
                    x1={PAD_LEFT}
                    y1={y}
                    x2={chartWidth - PAD_RIGHT}
                    y2={y}
                    stroke={tick === 0 ? "var(--color-ink)" : "var(--color-neutral-500)"}
                    strokeOpacity={tick === 0 ? 0.85 : 0.25}
                    strokeWidth={tick === 0 ? 1.75 : 1}
                  />
                  <text
                    x={PAD_LEFT - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fill="var(--color-neutral-500)"
                    fontSize="11"
                    fontWeight="700"
                    className="tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Preenchimento translúcido suave sob o IRA acumulado */}
            {cumulativeArea ? (
              <path
                d={cumulativeArea}
                fill="var(--color-neo-blue)"
                fillOpacity={0.12}
              />
            ) : null}

            {/* Guia vertical do ponto focado (desktop) */}
            {activeIndex !== null ? (
              <line
                x1={xForIndex(activeIndex)}
                y1={PAD_TOP}
                x2={xForIndex(activeIndex)}
                y2={BASELINE_Y}
                stroke="var(--color-ink)"
                strokeOpacity={0.3}
                strokeWidth={1.5}
                strokeDasharray="3 3"
              />
            ) : null}

            {/* Série 1: IRA acumulado (linha azul sólida) */}
            {cumulativeLine && cumulativePlotPoints.length > 1 ? (
              <path
                d={cumulativeLine}
                fill="none"
                stroke="var(--color-neo-blue)"
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}

            {/* Série 2: Média ponderada (linha amarela sem preenchimento com contorno escuro para contraste) */}
            {semesterLine && semesterPlotPoints.length > 1 ? (
              <>
                <path
                  d={semesterLine}
                  fill="none"
                  stroke="var(--color-ink)"
                  strokeWidth={4.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={semesterLine}
                  fill="none"
                  stroke="var(--color-neo-yellow)"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            ) : null}

            {/* Marcadores em todos os semestres + alvos interativos (desktop) + rótulos X */}
            {points.map((sem, idx) => {
              const x = xForIndex(idx);
              const isSelected = activeIndex === idx;
              const showLabel =
                idx === 0 ||
                idx === points.length - 1 ||
                (idx % labelStep === 0 &&
                  (labelStep === 1 || idx !== points.length - 2));

              const interactiveProps = !isMobile
                ? {
                    className: "cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-neo-blue focus-visible:outline-offset-2",
                    tabIndex: 0,
                    role: "button" as const,
                    "aria-label": `Ir para o semestre ${sem.label}: média ${formatIndex(sem.semesterIra)}, IRA acumulado ${formatIndex(sem.cumulativeIra)}`,
                    onMouseEnter: () => setHoveredIndex(idx),
                    onFocus: () => setHoveredIndex(idx),
                    onClick: () => onSelectSemester?.(sem.id),
                    onKeyDown: (e: React.KeyboardEvent<SVGGElement>) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectSemester?.(sem.id);
                      }
                    },
                  }
                : {};

              return (
                <g key={sem.id} {...interactiveProps}>
                  {!isMobile ? (
                    <rect
                      x={x - 20}
                      y={PAD_TOP - 4}
                      width={40}
                      height={PLOT_H + 28}
                      fill="transparent"
                    />
                  ) : null}

                  {sem.cumulativeIra !== null ? (
                    <circle
                      cx={x}
                      cy={yForValue(sem.cumulativeIra)}
                      r={isSelected ? 6 : 4.5}
                      fill="var(--color-neo-blue)"
                      stroke="var(--color-ink)"
                      strokeWidth={2}
                    />
                  ) : null}

                  {sem.semesterIra !== null ? (
                    <circle
                      cx={x}
                      cy={yForValue(sem.semesterIra)}
                      r={isSelected ? 6 : 4.5}
                      fill="var(--color-neo-yellow)"
                      stroke="var(--color-ink)"
                      strokeWidth={2}
                    />
                  ) : null}

                  {showLabel ? (
                    <text
                      x={x}
                      y={CHART_HEIGHT - 8}
                      textAnchor="middle"
                      fill={
                        isSelected
                          ? "var(--color-blue-ink)"
                          : "var(--color-neutral-600)"
                      }
                      fontSize="10.5"
                      fontWeight={isSelected ? "900" : "700"}
                      className="tabular-nums"
                    >
                      {sem.label}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>
      </CardContent>

      <CardFooter className="pt-3 mt-2 flex-col items-start gap-0.5 text-xs">
        <div className="flex items-center gap-1.5 font-extrabold text-black leading-snug">
          {delta !== null && delta > 0 ? (
            <>
              <span>
                Média subiu +{delta.toFixed(2).replace(".", ",")} no último
                semestre
              </span>
              <TrendingUp className="w-3.5 h-3.5 text-ink-success stroke-[2.5] shrink-0" />
            </>
          ) : delta !== null && delta < 0 ? (
            <>
              <span>
                Média variou {delta.toFixed(2).replace(".", ",")} no último
                semestre
              </span>
              <TrendingDown className="w-3.5 h-3.5 text-neo-danger stroke-[2.5] shrink-0" />
            </>
          ) : (
            <>
              <span>
                Último período ({lastSem.label}): média{" "}
                {formatIndex(lastSem.semesterIra)}
              </span>
              <Minus className="w-3.5 h-3.5 text-neutral-500 stroke-[2.5] shrink-0" />
            </>
          )}
        </div>
        {avgApprovedHoursPerSemester != null ? (
          <p className="mt-1 text-xs font-medium text-neutral-600 leading-snug tabular-nums truncate">
            Média de{" "}
            <strong className="text-black font-bold">
              {Math.round(avgApprovedHoursPerSemester).toLocaleString("pt-BR")}
              h/sem
            </strong>
            {semesters.length > 1 && heaviestSemester
              ? ` • Pico: ${heaviestSemester.period} (${Math.round(heaviestSemester.attemptedHours).toLocaleString("pt-BR")}h)`
              : ""}
          </p>
        ) : null}
      </CardFooter>
    </Card>
  );
};
