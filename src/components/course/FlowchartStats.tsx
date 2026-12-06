import React, { useEffect, useId, useRef, useState } from "react";
import type { CompletionEstimate, FlowchartMetrics } from "@/core";
import { semesterOrdinal } from "@/core";
import {
  Award,
  BookOpen,
  CalendarClock,
  Calculator,
  ChevronDown,
  Clock,
  Pencil,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import {
  BottomSheet,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import { useMediaQuery } from "@/hooks/useMediaQuery";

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
}

const CategoryBar: React.FC<CategoryBreakdown> = ({ label, total, pending }) => {
  const hasTotal = total != null && total > 0;
  const remaining = Math.max(0, pending ?? 0);
  const done = hasTotal ? Math.max(0, Math.min(total, total - remaining)) : 0;
  const pct = hasTotal ? (done / total) * 100 : 0;
  const detail = hasTotal
    ? `${formatHours(done)} de ${formatHours(total)}${
        remaining > 0 ? ` · faltam ${formatHours(remaining)}` : " · concluída"
      }`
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
          <span className="text-xs font-black text-black tabular-nums">
            {formatPercent(pct)}%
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
          className="w-full h-2.5 bg-neutral-100 border-2 border-ink rounded-full overflow-hidden"
        >
          <div
            className="h-full bg-neo-green transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      <p className="mt-1 text-[11px] font-bold text-neutral-500 tabular-nums">
        {detail}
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
  onOpenIraCalculator,
  canEditIntegralization = false,
  hasCustomIntegralization = false,
  onSaveIntegralization,
}) => {
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isBreakdownOpen, setIsBreakdownOpen] = useState(false);
  const breakdownId = useId();

  const rawPercentual =
    metrics.percentualIntegralizado ?? metrics.mandatoryProgressPercentage;
  const percentual = Number.isFinite(rawPercentual)
    ? Math.max(0, Math.min(100, rawPercentual))
    : 0;
  const obrigatoriaTotal = metrics.chObrigatoriaTotal;
  const totalCurriculo = Math.max(
    metrics.chTotalCurriculo ?? metrics.totalHours ?? 0,
    obrigatoriaTotal ?? 0,
  );
  const completedHours = Math.max(
    0,
    Math.min(totalCurriculo, metrics.completedHours ?? 0),
  );
  const remainingHours = Math.max(0, totalCurriculo - completedHours);

  const categories: CategoryBreakdown[] = [
    {
      key: "obrigatoria",
      label: "Obrigatória",
      total: obrigatoriaTotal,
      pending: metrics.chObrigatoriaPendente ?? metrics.remainingHours,
    },
    {
      key: "optativa",
      label: "Optativa",
      total: metrics.chOptativaTotal,
      pending: metrics.chOptativaPendente,
    },
  ];
  if ((metrics.chComplementarTotal ?? 0) > 0) {
    categories.push({
      key: "complementar",
      label: "Complementar",
      total: metrics.chComplementarTotal,
      pending: metrics.chComplementarPendente,
    });
  }

  const deadlineStandard = completionDeadline?.standard;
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
  const hasDeadlines = Boolean(deadlineStandard || deadlineMaximum);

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
            className="w-full h-10 pl-3.5 pr-9 text-sm font-bold tabular-nums text-black bg-paper border-2 border-ink rounded-xl placeholder:text-neutral-500 focus:outline-hidden focus:ring-2 focus:ring-neo-blue"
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
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 md:gap-4 mb-4 md:mb-6">
        <div className="col-span-2 md:col-span-1 bg-paper border-2 border-ink rounded-xl p-3.5 md:p-4 shadow-neo-sm md:shadow-neo flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
              Índices Acadêmicos
            </span>
            <div className="w-8 h-8 rounded-lg bg-neo-purple border-2 border-ink flex items-center justify-center text-ink">
              <BookOpen className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
            </div>
          </div>

          <div className="flex-1 flex items-center justify-between gap-3 flex-wrap md:flex-col md:items-stretch">
            <div className="flex items-baseline gap-4">
              {metrics.ira != null && (
                <div>
                  <span className="text-2xl md:text-3xl font-black text-black tabular-nums">
                    {metrics.ira.toFixed(2).replace(".", ",")}
                  </span>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 ml-1">
                    IRA
                  </span>
                </div>
              )}
              {metrics.mp != null && (
                <div>
                  <span className="text-2xl md:text-3xl font-black text-black tabular-nums">
                    {metrics.mp.toFixed(2).replace(".", ",")}
                  </span>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 ml-1">
                    MP
                  </span>
                </div>
              )}
              {metrics.ira == null && metrics.mp == null && (
                <span className="text-2xl md:text-3xl font-black text-neutral-400">
                  —
                </span>
              )}
            </div>

            <div className="md:mt-auto">
              <Button variant="yellow" size="sm" onClick={onOpenIraCalculator}>
                <Calculator className="w-3.5 h-3.5 stroke-[2.5]" />
                Calculadora de IRA
              </Button>
            </div>
          </div>
        </div>

        <div className="bg-paper border-2 border-ink rounded-xl p-3.5 md:p-4 shadow-neo-sm md:shadow-neo flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
              Carga horária
            </span>
            <div className="w-8 h-8 rounded-lg bg-neo-yellow border-2 border-ink flex items-center justify-center text-ink">
              <Clock className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
            </div>
          </div>

          {totalCurriculo > 0 ? (
            <>
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-2xl md:text-3xl font-black text-black tabular-nums">
                  {formatHours(completedHours)}
                </span>
                <span className="text-xs font-bold text-neutral-600 tabular-nums">
                  de {formatHours(totalCurriculo)}
                </span>
              </div>
              <p className="mt-auto pt-1 text-[11px] font-bold text-neutral-600 tabular-nums">
                {remainingHours > 0
                  ? `faltam ${formatHours(remainingHours)}`
                  : "concluída"}
              </p>
            </>
          ) : (
            <>
              <span className="text-2xl md:text-3xl font-black text-neutral-400">
                —
              </span>
              <p className="mt-auto pt-1 text-[11px] font-bold text-neutral-600">
                carga não informada
              </p>
            </>
          )}
        </div>

        <div className="bg-paper border-2 border-ink rounded-xl p-3.5 md:p-4 shadow-neo-sm md:shadow-neo flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
              Prazo de conclusão
            </span>
            <div className="w-8 h-8 rounded-lg bg-sticker-blue border-2 border-ink flex items-center justify-center text-ink">
              <CalendarClock className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
            </div>
          </div>

          {/* Destaque: o prazo em si (padrão, ou o máximo na falta dele).
              O semestre atual fica no rodapé para não ser lido como prazo. */}
          {hasDeadlines ? (
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="text-2xl md:text-3xl font-black text-black tabular-nums">
                {deadlineStandard || deadlineMaximum}
              </span>
              <span className="text-xs font-bold text-neutral-600">
                {deadlineStandard ? "padrão" : "máximo"}
              </span>
            </div>
          ) : (
            <span className="text-2xl md:text-3xl font-black text-neutral-400">
              —
            </span>
          )}

          {hasDeadlines ? (
            <dl className="mt-auto pt-1 grid grid-cols-[auto_1fr] gap-x-2 text-[11px] font-bold tabular-nums">
              {deadlineStandard && deadlineMaximum && (
                <>
                  <dt className="text-neutral-600">Máximo</dt>
                  <dd className="text-black">{deadlineMaximum}</dd>
                </>
              )}
              {estimate && (
                <>
                  <dt className="text-neutral-600" title={estimateTitle}>
                    Provável
                  </dt>
                  <dd
                    className={
                      estimateExceedsMaximum ? "text-ink-error" : "text-black"
                    }
                    title={
                      estimateExceedsMaximum
                        ? `${estimateTitle}. Passa do prazo máximo.`
                        : estimateTitle
                    }
                  >
                    {estimate.semester}
                  </dd>
                </>
              )}
            </dl>
          ) : (
            <p className="mt-auto pt-1 text-[11px] font-bold text-neutral-600">
              {estimate
                ? `Provável ${estimate.semester} · prazos não informados`
                : completionDeadline?.currentPeriod
                  ? "prazos não informados"
                  : "sincronize o histórico"}
            </p>
          )}
        </div>

        <div className="col-span-2 md:col-span-3 bg-paper border-2 border-ink rounded-xl p-3.5 md:p-4 shadow-neo-sm md:shadow-neo flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
              {metrics.isAlternativeCurriculum
                ? "Simulação de Matriz"
                : canEditIntegralization || metrics.isSimulated
                  ? "Integralização"
                  : "Integralização SIGAA"}
            </span>
            <div
              className={`w-8 h-8 rounded-lg border-2 border-ink flex items-center justify-center text-ink ${
                metrics.isAlternativeCurriculum
                  ? "bg-neo-yellow"
                  : "bg-neo-green"
              }`}
            >
              {metrics.isAlternativeCurriculum ? (
                <Sparkles className="w-4 h-4 stroke-[2.5]" />
              ) : (
                <Award className="w-4 h-4 stroke-[2.5]" />
              )}
            </div>
          </div>

          <div className="flex items-end justify-between gap-x-3 gap-y-1 mb-2 flex-wrap">
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="text-2xl md:text-3xl font-black text-black tabular-nums">
                {percentual.toFixed(1).replace(".0", "")}%
              </span>
              <span className="text-xs font-bold text-neutral-600 truncate">
                {metrics.isAlternativeCurriculum
                  ? "simulado"
                  : metrics.isSimulated
                    ? "projetado"
                    : "integralizado"}
              </span>
            </div>

            {showEditButton && <div className="ml-auto">{editButton}</div>}
          </div>

          <div
            role="progressbar"
            aria-label="Percentual de integralização do curso"
            aria-valuenow={Math.round(percentual)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="w-full h-3.5 bg-neutral-100 border-2 border-ink rounded-full overflow-hidden p-0.5 shadow-neo-xs"
          >
            <div
              className="h-full bg-neo-green border border-ink rounded-full transition-[width] duration-500"
              style={{ width: `${percentual}%` }}
            />
          </div>

          <div className="mt-2">
            <button
              type="button"
              aria-expanded={isBreakdownOpen}
              aria-controls={breakdownId}
              onClick={() => setIsBreakdownOpen((open) => !open)}
              className="cursor-pointer inline-flex items-center gap-1 text-xs font-bold underline decoration-2 underline-offset-2 text-neutral-600 hover:text-black focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue rounded-xs py-0.5"
            >
              {isBreakdownOpen ? "Ocultar categorias" : "Detalhar por categoria"}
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
            className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
              isBreakdownOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
            }`}
          >
            <div className="overflow-hidden">
              <div className="mt-3 pt-3 border-t-2 border-black/10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 sm:gap-x-5">
                {categories.map(({ key, ...category }) => (
                  <CategoryBar key={key} {...category} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {showEditButton && isMobile && (
        <BottomSheet
          open={isEditOpen}
          onClose={handleCloseEdit}
          role="dialog"
          aria-label="Editar integralização total"
          backdrop
          backdropClassName="z-40 md:hidden"
          className="fixed inset-x-0 bottom-0 w-full z-50 md:hidden"
          portal
          dragOnlyOnHandle
        >
          <form
            onSubmit={handleSubmitEdit}
            className="px-4 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-4"
          >
            <div className="flex items-center gap-2.5 pb-3 border-b-2 border-black/10">
              <div
                className="w-8 h-8 rounded-lg bg-neo-green border-2 border-ink flex items-center justify-center text-ink shrink-0"
                aria-hidden="true"
              >
                <Award className="w-4 h-4 stroke-[2.5]" />
              </div>
              <h2 className="text-base font-black text-black">
                Editar integralização total
              </h2>
            </div>

            {editFormFields}

            <div className="grid grid-cols-2 gap-2 pt-1">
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
            </div>
          </form>
        </BottomSheet>
      )}

      {showEditButton && !isMobile && (
        <Dialog
          open={isEditOpen}
          onOpenChange={(open) => {
            if (!open) handleCloseEdit();
          }}
        >
          <DialogContent showCloseButton={!isSaving} className="sm:max-w-md">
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
