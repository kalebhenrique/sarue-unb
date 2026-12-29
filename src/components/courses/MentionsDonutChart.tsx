import React, { useMemo, useState } from "react";
import { Award, TrendingUp } from "lucide-react";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import { IRA_MENTIONS, type IraMention } from "@/core";

export interface MentionsDonutChartProps {
  distribution: Record<IraMention, number>;
  selectedMention: IraMention | "all";
  onSelectMention: (mention: IraMention | "all") => void;
  overcomeCount?: number;
}

const MENTION_COLORS: Record<IraMention, string> = {
  SS: "var(--color-neo-green)",
  MS: "var(--color-sticker-blue)",
  MM: "var(--color-neo-yellow)",
  MI: "#fb923c",
  II: "var(--color-neo-coral)",
  SR: "var(--color-neo-danger)",
};

export const MENTION_BADGE_CLASSES: Record<IraMention, string> = {
  SS: "bg-neo-green text-ink dark:bg-neo-green dark:text-ink",
  MS: "bg-sticker-blue text-ink dark:bg-sticker-blue dark:text-ink",
  MM: "bg-neo-yellow text-ink dark:bg-neo-yellow dark:text-ink",
  MI: "bg-[#fb923c] text-ink dark:bg-[#fb923c] dark:text-ink",
  II: "bg-neo-coral text-ink dark:bg-neo-coral dark:text-ink",
  SR: "bg-neo-danger text-white dark:bg-neo-danger dark:text-white",
};

const CX = 110;
const CY = 110;
const OUTER_R = 86;
const INNER_R = 52;

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function buildDonutSlicePath(
  startAngle: number,
  endAngle: number,
): string {
  const outerStart = polarToCartesian(CX, CY, OUTER_R, startAngle);
  const outerEnd = polarToCartesian(CX, CY, OUTER_R, endAngle);
  const innerEnd = polarToCartesian(CX, CY, INNER_R, endAngle);
  const innerStart = polarToCartesian(CX, CY, INNER_R, startAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${OUTER_R} ${OUTER_R} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${INNER_R} ${INNER_R} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export const MentionsDonutChart: React.FC<MentionsDonutChartProps> = ({
  distribution,
  selectedMention,
  onSelectMention,
  overcomeCount = 0,
}) => {
  const [hoveredMention, setHoveredMention] = useState<IraMention | null>(null);

  const slices = useMemo(() => {
    const items = IRA_MENTIONS.map((mention) => ({
      mention,
      count: distribution[mention] || 0,
      color: MENTION_COLORS[mention],
    })).filter((item) => item.count > 0);

    const total = items.reduce((sum, item) => sum + item.count, 0);
    if (total === 0) return { items: [], total: 0 };

    let currentAngle = 0;
    const computed = items.map((item) => {
      const sweep = (item.count / total) * 360;
      const startAngle = currentAngle;
      const endAngle = currentAngle + sweep;
      const midAngle = startAngle + sweep / 2;
      currentAngle = endAngle;
      return {
        ...item,
        percentage: Math.round((item.count / total) * 100),
        startAngle,
        endAngle,
        midAngle,
      };
    });

    return { items: computed, total };
  }, [distribution]);

  if (slices.total === 0) return null;

  const focusedMention =
    hoveredMention ?? (selectedMention !== "all" ? selectedMention : null);
  const focusedSlice = focusedMention
    ? slices.items.find((s) => s.mention === focusedMention) ?? null
    : null;

  const topMentionsCount = (distribution.SS || 0) + (distribution.MS || 0);
  const topMentionsPct = Math.round((topMentionsCount / slices.total) * 100);

  const handleToggle = (mention: IraMention) => {
    onSelectMention(selectedMention === mention ? "all" : mention);
  };

  return (
    <Card className="p-4 sm:p-5 flex flex-col justify-between">
      <CardHeader className="mb-1 space-y-0">
        <CardTitle className="text-base font-black text-black leading-tight">
          Distribuição de Menções
        </CardTitle>
      </CardHeader>

      <CardContent className="flex flex-col items-center justify-center gap-3 py-1">
        <svg
          viewBox="0 0 220 220"
          className="w-full max-w-[205px] h-auto select-none overflow-visible"
          role="img"
          aria-label={`Gráfico de rosca da distribuição de ${slices.total} menções`}
          onMouseLeave={() => setHoveredMention(null)}
        >
          {slices.items.length === 1 ? (
            <g
              className="cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-neo-blue focus-visible:outline-offset-2"
              tabIndex={0}
              role="button"
              aria-label={`Menção ${slices.items[0].mention}: ${slices.items[0].count} (100%)`}
              onClick={() => handleToggle(slices.items[0].mention)}
              onMouseEnter={() => setHoveredMention(slices.items[0].mention)}
              onFocus={() => setHoveredMention(slices.items[0].mention)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleToggle(slices.items[0].mention);
                }
              }}
            >
              <circle
                cx={CX}
                cy={CY}
                r={OUTER_R}
                fill={slices.items[0].color}
                stroke="var(--color-ink)"
                strokeWidth={2}
              />
              <circle
                cx={CX}
                cy={CY}
                r={INNER_R}
                fill="var(--color-paper)"
                stroke="var(--color-ink)"
                strokeWidth={2}
              />
            </g>
          ) : (
            slices.items.map((slice) => {
              const isSelected = selectedMention === slice.mention;
              const isHovered = hoveredMention === slice.mention;
              const isDimmed =
                selectedMention !== "all" && !isSelected && !isHovered;
              const offset = isSelected || isHovered ? 5 : 0;
              const rad = ((slice.midAngle - 90) * Math.PI) / 180;
              const dx = Math.cos(rad) * offset;
              const dy = Math.sin(rad) * offset;

              return (
                <path
                  key={slice.mention}
                  d={buildDonutSlicePath(slice.startAngle, slice.endAngle)}
                  fill={slice.color}
                  fillOpacity={isDimmed ? 0.35 : 1}
                  stroke="var(--color-ink)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  transform={
                    offset > 0
                      ? `translate(${dx.toFixed(1)}, ${dy.toFixed(1)})`
                      : undefined
                  }
                  className="cursor-pointer transition-[transform,fill-opacity] duration-150 ease-out focus:outline-none focus-visible:outline-2 focus-visible:outline-neo-blue focus-visible:outline-offset-2"
                  tabIndex={0}
                  role="button"
                  aria-pressed={isSelected}
                  aria-label={`Menção ${slice.mention}: ${slice.count} ${slice.count === 1 ? "disciplina" : "disciplinas"} (${slice.percentage}%)`}
                  onMouseEnter={() => setHoveredMention(slice.mention)}
                  onFocus={() => setHoveredMention(slice.mention)}
                  onClick={() => handleToggle(slice.mention)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleToggle(slice.mention);
                    }
                  }}
                />
              );
            })
          )}

          {/* Texto central (estilo Donut with Text) */}
          <text
            x={CX}
            y={CY - 5}
            textAnchor="middle"
            dominantBaseline="middle"
            fill="var(--color-black)"
            fontSize="36"
            fontWeight="900"
            className="tabular-nums pointer-events-none"
          >
            {focusedSlice ? focusedSlice.count : slices.total}
          </text>
          <text
            x={CX}
            y={CY + 20}
            textAnchor="middle"
            dominantBaseline="middle"
            fill="var(--color-neutral-600)"
            fontSize="12"
            fontWeight="800"
            className="pointer-events-none"
          >
            {focusedSlice
              ? `${focusedSlice.mention} · ${focusedSlice.percentage}%`
              : slices.total === 1
                ? "Menção"
                : "Menções"}
          </text>
        </svg>

        {/* Legenda interativa por menção */}
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {slices.items.map((slice) => {
            const isSelected = selectedMention === slice.mention;
            return (
              <button
                key={slice.mention}
                type="button"
                onClick={() => handleToggle(slice.mention)}
                onMouseEnter={() => setHoveredMention(slice.mention)}
                onMouseLeave={() => setHoveredMention(null)}
                aria-pressed={isSelected}
                className={`cursor-pointer inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border-2 border-ink text-[11px] font-black tabular-nums transition-transform active:translate-y-px ${
                  isSelected
                    ? "bg-neo-blue text-white shadow-neo-xs"
                    : "bg-paper text-black hover:bg-canvas"
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-ink shrink-0"
                  style={{ backgroundColor: slice.color }}
                  aria-hidden="true"
                />
                <span>{slice.mention}</span>
                <span className={isSelected ? "opacity-90" : "text-neutral-600"}>
                  {slice.count}
                </span>
              </button>
            );
          })}
        </div>
      </CardContent>

      <CardFooter className="pt-3 mt-2 flex-col items-start gap-0.5 text-xs">
        <div className="flex items-center gap-1.5 font-extrabold text-black leading-snug">
          {topMentionsPct >= 50 ? (
            <>
              <span>{topMentionsPct}% das menções são SS ou MS</span>
              <TrendingUp className="w-3.5 h-3.5 text-ink-success stroke-[2.5] shrink-0" />
            </>
          ) : (
            <>
              <span>
                {topMentionsCount} de {slices.total} com SS ou MS
              </span>
              <Award className="w-3.5 h-3.5 text-blue-ink stroke-[2.5] shrink-0" />
            </>
          )}
        </div>
        {overcomeCount > 0 ? (
          <p className="mt-1 text-xs font-medium text-neutral-600 leading-snug tabular-nums truncate">
            <strong className="text-black font-bold">{overcomeCount}</strong>{" "}
            {overcomeCount === 1
              ? "superada após reprov. ou tranc."
              : "superadas após reprov. ou tranc."}
          </p>
        ) : null}
        {selectedMention !== "all" ? (
          <span className="text-[11px] font-semibold text-neutral-600">
            Filtrando por {selectedMention}
          </span>
        ) : null}
      </CardFooter>
    </Card>
  );
};
