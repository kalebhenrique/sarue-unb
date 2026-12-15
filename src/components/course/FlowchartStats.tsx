import React, { useEffect, useId, useRef, useState } from "react";
import type { CompletionEstimate, FlowchartMetrics } from "@/core";
import { semesterOrdinal } from "@/core";
import {
  Award,
  BookOpen,
  CalendarClock,
  ChevronDown,
  Clock,
  Info,
  Pencil,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Progress,
} from "@/components/ui";

export interface CompletionDeadline {
  /** Semestre em que o aluno está ("Período Letivo Atual" do histórico). */
  currentPeriod?: number;
  /** Semestre provável de conclusão, pela média de CH por semestre. */
  estimate?: CompletionEstimate;
  /** Prazo padrão para conclusão, "AAAA.P". */
  standard?: string;
  /** Prazo máximo para conclusão, "AAAA.P". */
  maximum?: string;
}

export interface FlowchartStatsProps {
  metrics: FlowchartMetrics;
  completionDeadline?: CompletionDeadline;
  onOpenIraCalculator?: () => void;
  canEditIntegralization?: boolean;
  hasCustomIntegralization?: boolean;
  onSaveIntegralization?: (value?: number) => Promise<boolean> | boolean | void;
}

function formatEditablePercent(value: number): string {
  return value.toFixed(1).replace(".0", "").replace(".", ",");
}

function formatHours(value: number): string {
  return `${Math.round(value).toLocaleString("pt-BR")}h`;
}

function formatPercent(value: number): string {
  return value.toFixed(1).replace(".0", "").replace(".", ",");
}

interface CategoryBreakdown {
  key: string;
  label: string;
  total?: number;
  pending?: number;
  inProgress?: number;
}

const CategoryBar: React.FC<CategoryBreakdown> = ({
  label,
  total,
  pending,
  inProgress,
}) => {
  const hasTotal = total != null && total > 0;
  const remaining = Math.max(0, pending ?? 0);
  const done = hasTotal ? Math.max(0, Math.min(total, total - remaining)) : 0;
  const pct = hasTotal ? (done / total) * 100 : 0;
  const inProgressHours = Math.max(0, inProgress ?? 0);
  const effectiveInProgress = hasTotal
    ? Math.min(remaining, inProgressHours)
    : inProgressHours;
  const inProgressPct = hasTotal ? (effectiveInProgress / total) * 100 : 0;
  const projectedPct = hasTotal ? Math.min(100, pct + inProgressPct) : 0;
  const detail = hasTotal
    ? `${formatHours(done)} de ${formatHours(total)}`
    : pending != null
      ? `faltam ${formatHours(remaining)}`
      : "carga não informada";

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="text-[11px] font-black uppercase tracking-wider text-neutral-600">
          {label}
        </span>
        {hasTotal && (
          <span className="flex items-baseline gap-2 text-xs font-black tabular-nums">
            {inProgressPct > 0 ? (
              <span
                className="text-[11px] font-extrabold text-blue-ink"
                title={`Estimativa ao concluir ${formatHours(inProgressHours)} cursando neste semestre (~${formatPercent(projectedPct)}%)`}
              >
                +{formatPercent(inProgressPct)}%
              </span>
            ) : null}
            <span className="text-black">{formatPercent(pct)}%</span>
          </span>
        )}
      </div>
      {hasTotal && (
        <div
          role="progressbar"
          aria-label={`Integralização de ${label.toLowerCase()}`}
          aria-valuenow={Math.round(pct)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={detail}
          className="relative w-full h-2.5 bg-neutral-100 border-2 border-ink rounded-full overflow-hidden"
        >
          {inProgressPct > 0 ? (
            <div
              aria-hidden="true"
              className={`absolute inset-y-0 left-0 h-full bg-neo-blue transition-[width] duration-500 motion-reduce:transition-none ${
                projectedPct < 100 ? "border-r-2 border-ink" : ""
              }`}
              style={{ width: `${projectedPct}%` }}
            />
          ) : null}
          <div
            className={`relative z-10 h-full bg-neo-green transition-[width] duration-500 motion-reduce:transition-none ${
              pct > 0 && pct < 100 ? "border-r-2 border-ink" : ""
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      <p className="flex mt-1 text-[11px] gap-1.5 font-bold text-neutral-500 tabular-nums">
        <span>{detail}</span>
        {inProgressHours > 0 ? (
          <span className="text-blue-ink font-extrabold">
            (+{formatHours(inProgressHours)} cursando)
          </span>
        ) : null}
      </p>
    </div>
  );
};

function parseEditablePercent(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/%/g, "")
    .replace(/\s+/g, "")
    .replace(",", ".");
  if (!cleaned) return null;
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || num > 100) return null;
  return Math.round(num * 10) / 10;
}

export const FlowchartStats: React.FC<FlowchartStatsProps> = ({
  metrics,
  completionDeadline,
  canEditIntegralization = false,
  hasCustomIntegralization = false,
  onSaveIntegralization,
}) => {
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isBreakdownOpen, setIsBreakdownOpen] = useState(false);
  const [isBreakdownPopoverOpen, setIsBreakdownPopoverOpen] = useState(false);
  const hoverCloseTimeoutRef = useRef<number | null>(null);
  const breakdownId = useId();

  const openBreakdownPopover = () => {
    if (hoverCloseTimeoutRef.current != null) {
      window.clearTimeout(hoverCloseTimeoutRef.current);
      hoverCloseTimeoutRef.current = null;
    }
    setIsBreakdownPopoverOpen(true);
  };

  const scheduleCloseBreakdownPopover = () => {
    if (hoverCloseTimeoutRef.current != null) {
      window.clearTimeout(hoverCloseTimeoutRef.current);
    }
    hoverCloseTimeoutRef.current = window.setTimeout(() => {
      setIsBreakdownPopoverOpen(false);
      hoverCloseTimeoutRef.current = null;
    }, 120);
  };

  useEffect(() => {
    return () => {
      if (hoverCloseTimeoutRef.current != null) {
        window.clearTimeout(hoverCloseTimeoutRef.current);
      }
    };
  }, []);

  const rawPercentual =
    metrics.percentualIntegralizado ?? metrics.mandatoryProgressPercentage;
  const percentual = Number.isFinite(rawPercentual)
    ? Math.max(0, Math.min(100, rawPercentual))
    : 0;
  const inProgressHours = Math.max(0, metrics.inProgressHours ?? 0);
  const rawInProgressPercent = metrics.inProgressProgressPercentage ?? 0;
  const inProgressPercent = Number.isFinite(rawInProgressPercent)
    ? Math.max(0, Math.min(100 - percentual, rawInProgressPercent))
    : 0;
  const projectedSemesterPercent = Math.min(
    100,
    Math.round((percentual + inProgressPercent) * 10) / 10,
  );
  const formatPct = (val: number) => val.toFixed(1).replace(".0", "");
  const obrigatoriaTotal = metrics.chObrigatoriaTotal;
  const totalCurriculo = Math.max(
    metrics.chTotalCurriculo ?? metrics.totalHours ?? 0,
    obrigatoriaTotal ?? 0,
  );
  const obrigatoriaPendente = Math.max(
    0,
    metrics.chObrigatoriaPendente ?? metrics.remainingHours ?? 0,
  );
  const optativaPendente =
    metrics.chOptativaPendente != null
      ? Math.max(0, metrics.chOptativaPendente)
      : null;

  const categories: CategoryBreakdown[] = [
    {
      key: "obrigatoria",
      label: "Obrigatória",
      total: obrigatoriaTotal,
      pending: metrics.chObrigatoriaPendente ?? metrics.remainingHours,
      inProgress: metrics.chObrigatoriaCursando,
    },
    {
      key: "optativa",
      label: "Optativa",
      total: metrics.chOptativaTotal,
      pending: metrics.chOptativaPendente,
      inProgress: metrics.chOptativaCursando,
    },
  ];
  if ((metrics.chComplementarTotal ?? 0) > 0) {
    categories.push({
      key: "complementar",
      label: "Complementar",
      total: metrics.chComplementarTotal,
      pending: metrics.chComplementarPendente,
      inProgress: metrics.chComplementarCursando,
    });
  }

  const deadlineMaximum = completionDeadline?.maximum;
  const estimate = completionDeadline?.estimate;
  const estimateOrdinal = semesterOrdinal(estimate?.semester);
  const maximumOrdinal = semesterOrdinal(deadlineMaximum);
  const estimateExceedsMaximum =
    estimateOrdinal != null &&
    maximumOrdinal != null &&
    estimateOrdinal > maximumOrdinal;
  const estimateTitle = estimate
    ? `Estimativa pela média de ${estimate.averageHours} h integralizadas por semestre`
    : undefined;

  const showEditButton =
    canEditIntegralization &&
    !metrics.isAlternativeCurriculum &&
    Boolean(onSaveIntegralization);

  const handleOpenEdit = () => {
    setInputValue(formatEditablePercent(percentual));
    setValidationError(null);
    setIsEditOpen(true);
  };

  const handleCloseEdit = () => {
    if (isSaving) return;
    setIsEditOpen(false);
    setValidationError(null);
  };

  useEffect(() => {
    if (!isEditOpen) return;
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isEditOpen]);

  const handleSubmitEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!onSaveIntegralization || isSaving) return;

    const parsed = parseEditablePercent(inputValue);
    if (parsed === null) {
      setValidationError("Informe um número entre 0 e 100 (ex.: 64,5).");
      return;
    }

    setValidationError(null);
    setIsSaving(true);
    try {
      const ok = await onSaveIntegralization(parsed);
      if (ok !== false) {
        setIsEditOpen(false);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreAutomatic = async () => {
    if (!onSaveIntegralization || isSaving) return;
    setValidationError(null);
    setIsSaving(true);
    try {
      const ok = await onSaveIntegralization(undefined);
      if (ok !== false) {
        setIsEditOpen(false);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const editButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={handleOpenEdit}
      aria-label="Editar integralização total"
      title="Editar integralização total"
      className="shrink-0"
    >
      <Pencil className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
      <span>Editar</span>
    </Button>
  );

  const editFormFields = (
    <div className="space-y-3">
      {validationError && (
        <div
          id="integralization-percent-error"
          role="alert"
          className="p-3 rounded-lg border-2 border-ink bg-pastel-red text-black text-xs font-bold"
        >
          {validationError}
        </div>
      )}

      <div className="space-y-1.5">
        <label
          htmlFor="integralization-percent-input"
          className="text-xs font-black uppercase tracking-wider text-black block"
        >
          Percentual integralizado
        </label>

        <div className="relative">
          <input
            ref={inputRef}
            id="integralization-percent-input"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={inputValue}
            onChange={(e) => {
              setInputValue(e.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder="Ex.: 64,5"
            aria-invalid={Boolean(validationError)}
            aria-describedby={
              validationError
                ? "integralization-percent-error"
                : "integralization-percent-hint"
            }
            className="w-full h-10 md:h-11 md:py-2.5 pl-3.5 pr-9 text-sm font-bold tabular-nums text-black bg-paper border-2 border-ink rounded-xl placeholder:text-neutral-500 focus:outline-hidden focus:ring-2 focus:ring-neo-blue"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-black text-neutral-500"
          >
            %
          </span>
        </div>

        <p
          id="integralization-percent-hint"
          className="text-xs font-semibold text-neutral-600 leading-snug"
        >
          Informe o percentual total exibido no portal do SIGAA (0% a 100%).
        </p>
      </div>

      {hasCustomIntegralization && (
        <div>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleRestoreAutomatic}
            className="cursor-pointer inline-flex items-center gap-1.5 text-xs font-bold underline decoration-2 underline-offset-2 text-neutral-600 hover:text-black focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue rounded-xs py-0.5 disabled:opacity-50"
          >
            <RotateCcw
              className="w-3.5 h-3.5 stroke-[2.5]"
              aria-hidden="true"
            />
            Restaurar cálculo automático
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 md:gap-3 mb-4 md:mb-5">
        {/* 1. Integralização (1º no desktop 2x2, último na coluna mobile para o accordion) */}
        <div className="order-last md:order-none col-span-2 md:col-span-1 bg-paper border-2 border-ink rounded-xl p-3 md:p-3.5 shadow-neo-sm md:shadow-neo flex flex-col">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
              {metrics.isAlternativeCurriculum
                ? "Simulação de Matriz"
                : "Integralização"}
            </span>
            <div
              className={`w-7 h-7 shrink-0 rounded-lg border-2 border-ink flex items-center justify-center text-ink ${
                metrics.isAlternativeCurriculum
                  ? "bg-neo-yellow"
                  : "bg-neo-green"
              }`}
            >
              {metrics.isAlternativeCurriculum ? (
                <Sparkles className="w-3.5 h-3.5 stroke-[2.5]" />
              ) : (
                <Award className="w-3.5 h-3.5 stroke-[2.5]" />
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-x-2 gap-y-1 mb-2 flex-wrap">
            <div className="flex items-baseline gap-1.5 min-w-0 flex-wrap">
              <span className="text-xl md:text-2xl font-black text-black tabular-nums">
                {formatPct(percentual)}%
              </span>
              <span className="text-xs font-bold text-neutral-600 truncate">
                {metrics.isAlternativeCurriculum
                  ? "simulado"
                  : metrics.isSimulated
                    ? "projetado"
                    : "integralizado"}
              </span>
              {inProgressPercent > 0 ? (
                <span
                  className="text-xs font-extrabold text-blue-ink tabular-nums"
                  title={
                    inProgressHours > 0
                      ? `Estimativa ao concluir as ${inProgressHours}h cursando neste semestre (~${formatPct(projectedSemesterPercent)}%)`
                      : `Estimativa para o semestre atual (~${formatPct(projectedSemesterPercent)}%)`
                  }
                >
                  +{formatPct(inProgressPercent)}%
                </span>
              ) : null}
            </div>

            <div className="ml-auto flex items-center gap-2">
              {showEditButton && editButton}
              <PopoverPrimitive.Root
                open={isBreakdownPopoverOpen}
                onOpenChange={setIsBreakdownPopoverOpen}
              >
                <PopoverPrimitive.Trigger
                  aria-label="Ver mais detalhes da integralização por categoria"
                  onMouseEnter={openBreakdownPopover}
                  onMouseLeave={scheduleCloseBreakdownPopover}
                  className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-bold text-neutral-600 hover:text-black hover:bg-neutral-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue cursor-pointer"
                >
                  <span>Ver mais</span>
                  <Info
                    className="w-3.5 h-3.5 stroke-[2.5]"
                    aria-hidden="true"
                  />
                </PopoverPrimitive.Trigger>
                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Positioner
                    side="bottom"
                    align="end"
                    sideOffset={6}
                    className="z-50"
                  >
                    <PopoverPrimitive.Popup
                      onMouseEnter={openBreakdownPopover}
                      onMouseLeave={scheduleCloseBreakdownPopover}
                      className="z-50 w-72 rounded-xl border-2 border-ink bg-canvas p-3.5 text-black outline-hidden origin-(--transform-origin) transition-[opacity,transform] duration-150 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0"
                    >
                      <p className="text-xs font-black uppercase tracking-wider text-neutral-600 mb-2.5">
                        Detalhamento por categoria
                      </p>
                      <div className="space-y-3">
                        {categories.map(({ key, ...category }) => (
                          <CategoryBar key={key} {...category} />
                        ))}
                      </div>
                    </PopoverPrimitive.Popup>
                  </PopoverPrimitive.Positioner>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>
            </div>
          </div>

          <Progress
            value={percentual}
            secondaryValue={inProgressPercent}
            aria-label="Percentual de integralização do curso"
            className="mt-auto"
          />

          <div className="mt-2 md:hidden">
            <button
              type="button"
              aria-expanded={isBreakdownOpen}
              aria-controls={breakdownId}
              onClick={() => setIsBreakdownOpen((open) => !open)}
              className="cursor-pointer inline-flex items-center gap-1 text-xs font-bold underline decoration-2 underline-offset-2 text-neutral-600 hover:text-black focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue rounded-xs py-0.5"
            >
              {isBreakdownOpen ? "Ver menos" : "Ver mais"}
              <ChevronDown
                aria-hidden="true"
                className={`w-3.5 h-3.5 stroke-[2.5] transition-transform duration-200 motion-reduce:transition-none ${
                  isBreakdownOpen ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          <div
            id={breakdownId}
            inert={!isBreakdownOpen}
            className={`md:hidden grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
              isBreakdownOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
            }`}
          >
            <div className="overflow-hidden">
              <div className="mt-2.5 pt-2.5 border-t-2 border-black/10 grid gap-2.5">
                {categories.map(({ key, ...category }) => (
                  <CategoryBar key={key} {...category} />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 2. Carga Horária */}
        <div className="col-span-2 md:col-span-1 bg-paper border-2 border-ink rounded-xl p-3 md:p-3.5 shadow-neo-sm md:shadow-neo flex flex-col">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
              Carga Horária
            </span>
            <div className="w-7 h-7 shrink-0 rounded-lg bg-neo-yellow border-2 border-ink flex items-center justify-center text-ink">
              <Clock className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
            </div>
          </div>

          {totalCurriculo > 0 ? (
            <>
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-xl md:text-2xl font-black text-black tabular-nums">
                  {formatHours(totalCurriculo)}
                </span>
                <span className="text-xs font-bold text-neutral-600">
                  currículo
                </span>
              </div>
              <div className="mt-auto pt-1.5 space-y-0.5 text-xs font-semibold text-neutral-600 tabular-nums">
                <p>
                  Obrigatórias pendentes:{" "}
                  <strong className="font-black text-black">
                    {formatHours(obrigatoriaPendente)}
                  </strong>
                </p>
                {optativaPendente != null && (
                  <p>
                    Optativas pendentes:{" "}
                    <strong className="font-black text-black">
                      {formatHours(optativaPendente)}
                    </strong>
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <span className="text-xl md:text-2xl font-black text-neutral-400">
                —
              </span>
              <p className="mt-auto pt-1.5 text-xs font-bold text-neutral-600">
                carga não informada
              </p>
            </>
          )}
        </div>

        {/* 3. Índices Acadêmicos */}
        <div className="bg-paper border-2 border-ink rounded-xl p-3 md:p-3.5 shadow-neo-sm md:shadow-neo flex flex-col">
          <div className="flex items-center justify-between mb-1.5">
            <span className="min-w-0 text-xs font-black uppercase tracking-wider text-neutral-600">
              Índices<span className="hidden md:inline"> Acadêmicos</span>
            </span>
            <div className="w-7 h-7 shrink-0 rounded-lg bg-neo-purple border-2 border-ink flex items-center justify-center text-ink">
              <BookOpen
                className="w-3.5 h-3.5 stroke-[2.5]"
                aria-hidden="true"
              />
            </div>
          </div>

          {metrics.ira != null || metrics.mp != null ? (
            <div className="mt-auto pt-1 space-y-1">
              {metrics.ira != null ? (
                <div className="flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-xl md:text-2xl font-black text-black tabular-nums">
                    {metrics.ira.toFixed(2).replace(".", ",")}
                  </span>
                  <span className="text-xs font-bold text-neutral-600">
                    IRA
                  </span>
                </div>
              ) : (
                <span className="text-xl md:text-2xl font-black text-neutral-400">
                  —
                </span>
              )}
              {metrics.mp != null && (
                <p className="text-xs font-semibold text-neutral-600 tabular-nums">
                  MP:{" "}
                  <strong className="font-black text-black">
                    {metrics.mp.toFixed(2).replace(".", ",")}
                  </strong>
                </p>
              )}
            </div>
          ) : (
            <div className="mt-auto pt-1">
              <span className="text-xl md:text-2xl font-black text-neutral-400">
                —
              </span>
            </div>
          )}
        </div>

        {/* 4. Prazo de Conclusão */}
        <div className="bg-paper border-2 border-ink rounded-xl p-3 md:p-3.5 shadow-neo-sm md:shadow-neo flex flex-col">
          <div className="flex items-center justify-between mb-1.5">
            <span className="min-w-0 text-xs font-black uppercase tracking-wider text-neutral-600">
              Prazo<span className="hidden md:inline"> de Conclusão</span>
            </span>
            <div className="w-7 h-7 shrink-0 rounded-lg bg-sticker-blue border-2 border-ink flex items-center justify-center text-ink">
              <CalendarClock
                className="w-3.5 h-3.5 stroke-[2.5]"
                aria-hidden="true"
              />
            </div>
          </div>

          {deadlineMaximum ? (
            <div className="mt-auto pt-1 space-y-1">
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-xl md:text-2xl font-black text-black tabular-nums">
                  {deadlineMaximum}
                </span>
                <span className="text-xs font-bold text-neutral-600">
                  máximo
                </span>
              </div>
              {estimate && (
                <p
                  className="text-xs font-semibold text-neutral-600 tabular-nums"
                  title={
                    estimateExceedsMaximum
                      ? `${estimateTitle}. Passa do prazo máximo.`
                      : estimateTitle
                  }
                >
                  Provável:{" "}
                  <strong
                    className={`font-black ${
                      estimateExceedsMaximum ? "text-ink-error" : "text-black"
                    }`}
                  >
                    {estimate.semester}
                  </strong>
                </p>
              )}
            </div>
          ) : (
            <div className="mt-auto pt-1 space-y-1">
              <span className="text-xl md:text-2xl font-black text-neutral-400">
                —
              </span>
              <p className="text-xs font-semibold text-neutral-600 tabular-nums">
                {estimate
                  ? `Provável ${estimate.semester} · prazo máximo não informado`
                  : completionDeadline?.currentPeriod
                    ? "prazo máximo não informado"
                    : "sincronize o histórico"}
              </p>
            </div>
          )}
        </div>
      </div>

      {showEditButton && (
        <Dialog
          open={isEditOpen}
          onOpenChange={(open) => {
            if (!open) handleCloseEdit();
          }}
        >
          <DialogContent
            mobileFullscreen
            showCloseButton={!isSaving}
            className="md:max-w-md"
          >
            <DialogHeader>
              <DialogTitle>Editar integralização total</DialogTitle>
              <DialogDescription>
                O PDF do histórico não informa a porcentagem exata do SIGAA.
                Ajuste o valor para refletir sua integralização atual.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmitEdit} className="space-y-4">
              {editFormFields}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  disabled={isSaving}
                  onClick={handleCloseEdit}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  isLoading={isSaving}
                >
                  Salvar
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
};
