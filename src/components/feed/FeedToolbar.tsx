import React, { useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  BottomSheet,
  Button,
  HeaderIconButton,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui";
import { FilterSelect } from "@/components/ui/filter-select";
import {
  Archive,
  ArchiveRestore,
  CheckCircle2,
  ListChecks,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { ArchivedToggleButton } from "./ArchivedToggleButton";
import type { FeedItemType, PlatformType } from "@/core";

export interface FeedToolbarProps {
  /** Busca textual do feed. */
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  searchAriaLabel: string;
  /** Filtro de plataforma: só existe no feed geral (Início). */
  showPlatformFilter?: boolean;
  platformValue?: PlatformType | "all";
  onPlatformChange?: (value: PlatformType | "all") => void;
  /** Opções de plataforma (drill-down passa só as plataformas da disciplina). */
  platformOptions?: { value: PlatformType | "all"; label: string }[];
  categoryValue: FeedItemType | "all";
  onCategoryChange: (value: FeedItemType | "all") => void;
  /** Ação "Limpar filtros" (drill-down da disciplina). */
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
  showArchived: boolean;
  onToggleArchived: () => void;
  /** Modo Selecionar: substitui a linha de controles no mesmo espaço (zero layout shift). */
  selectionMode: boolean;
  selectedCount: number;
  selectedTaskCount: number;
  allSelected: boolean;
  /** Esconde o botão Selecionar quando não há o que selecionar. */
  canSelect?: boolean;
  onEnterSelection: () => void;
  onExitSelection: () => void;
  onToggleAllSelection: () => void;
  onBatchComplete: () => void;
  onBatchArchive: () => void;
  onBatchRestore: () => void;
  onBatchDelete?: () => void;
  selectedDeletableCount?: number;
}

const PLATFORM_OPTIONS: { value: PlatformType | "all"; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "sigaa", label: "Sigaa" },
  { value: "aprender3", label: "Aprender 3" },
  { value: "teams", label: "Teams" },
];

const CATEGORY_OPTIONS: { value: FeedItemType | "all"; label: string }[] = [
  { value: "all", label: "Tudo" },
  { value: "assignment", label: "Tarefas" },
  { value: "post", label: "Avisos" },
];

/**
 * Barra de filtros e busca do feed, em card próprio (Início e drill-down da
 * Disciplina). Ao entrar no modo Selecionar, a barra de ações em lote
 * substitui a linha de controles/filtros no mesmo espaço (zero layout shift).
 */
export const FeedToolbar: React.FC<FeedToolbarProps> = ({
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel,
  showPlatformFilter = false,
  platformValue,
  onPlatformChange,
  platformOptions,
  categoryValue,
  onCategoryChange,
  hasActiveFilters = false,
  onClearFilters,
  showArchived,
  onToggleArchived,
  selectionMode,
  selectedCount,
  selectedTaskCount,
  allSelected,
  canSelect = true,
  onEnterSelection,
  onExitSelection,
  onToggleAllSelection,
  onBatchComplete,
  onBatchArchive,
  onBatchRestore,
  onBatchDelete,
  selectedDeletableCount = 0,
}) => {
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const mobileSearchInputRef = React.useRef<HTMLInputElement>(null);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  const hasSheetFilters =
    (showPlatformFilter && (platformValue ?? "all") !== "all") ||
    categoryValue !== "all";
  const resolvedPlatformOptions = platformOptions ?? PLATFORM_OPTIONS;

  return (
    <>
      {/* Mobile: busca textual + botão de filtros sempre no topo */}
      <div className="md:hidden space-y-2">
        <div className="min-h-[42px] flex items-center">
          <div className="w-full flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 stroke-[2.5]" />
              <input
                ref={mobileSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchAriaLabel}
                className={`w-full h-10 pl-9 text-sm font-medium text-black border-2 border-ink rounded-xl focus:outline-hidden focus:ring-2 focus:ring-neo-blue transition-[background-color,border-color] placeholder:text-neutral-500 shadow-neo-sm ${
                  searchQuery.trim() ? "bg-pastel-blue pr-9" : "bg-paper pr-3"
                }`}
              />
              {searchQuery.trim() ? (
                <button
                  type="button"
                  onClick={() => {
                    onSearchChange("");
                    mobileSearchInputRef.current?.focus();
                  }}
                  aria-label="Limpar busca"
                  className="cursor-pointer absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-neutral-500 hover:text-black focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
                >
                  <X className="w-4 h-4 stroke-[2.5]" />
                </button>
              ) : null}
            </div>

            <HeaderIconButton
              aria-label="Filtros"
              hasActiveIndicator={hasSheetFilters}
              active={filterSheetOpen || hasSheetFilters}
              onClick={() => setFilterSheetOpen(true)}
            >
              <SlidersHorizontal className="w-4 h-4 stroke-[2.5]" />
            </HeaderIconButton>
          </div>
        </div>

        {showArchived ? (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-pastel-yellow border-2 border-ink rounded-lg text-xs font-bold text-black">
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <Archive className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
              Exibindo itens arquivados
            </span>
            <button
              type="button"
              onClick={onToggleArchived}
              className="cursor-pointer shrink-0 underline font-extrabold hover:text-blue-ink"
            >
              Sair
            </button>
          </div>
        ) : null}
      </div>

      {/* Bottom Sheet de filtros no mobile */}
      <BottomSheet
        open={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        aria-label="Filtros do feed"
      >
        <div className="px-4 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-2 pb-3 border-b-2 border-black/10">
            <h2 className="text-base font-extrabold tracking-tight text-black">
              Filtros
            </h2>
            {hasSheetFilters ? (
              <button
                type="button"
                onClick={() => {
                  onPlatformChange?.("all");
                  onCategoryChange("all");
                }}
                className="cursor-pointer text-xs font-bold text-neutral-600 underline hover:text-black"
              >
                Limpar filtros
              </button>
            ) : null}
          </div>

          <div className="space-y-4 pt-3 pb-2">
            {showPlatformFilter && onPlatformChange ? (
              <div className="space-y-2">
                <span className="text-xs font-extrabold uppercase tracking-wide text-neutral-600">
                  Plataformas
                </span>
                <div className="flex flex-wrap gap-2">
                  {resolvedPlatformOptions.map((opt) => {
                    const selected = (platformValue ?? "all") === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          onPlatformChange(opt.value as PlatformType | "all")
                        }
                        className={`cursor-pointer px-3 py-2 text-xs font-bold rounded-lg border-2 border-ink transition-colors ${
                          selected
                            ? "bg-neo-blue text-white"
                            : "bg-paper text-black hover:bg-neutral-100"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="space-y-2">
              <span className="text-xs font-extrabold uppercase tracking-wide text-neutral-600">
                Categoria
              </span>
              <div className="flex flex-wrap gap-2">
                {CATEGORY_OPTIONS.map((opt) => {
                  const selected = categoryValue === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        onCategoryChange(opt.value as FeedItemType | "all")
                      }
                      className={`cursor-pointer px-3 py-2 text-xs font-bold rounded-lg border-2 border-ink transition-colors ${
                        selected
                          ? "bg-neo-blue text-white"
                          : "bg-paper text-black hover:bg-neutral-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* Desktop: card de busca + linha de controles que alterna in-place para seleção (zero layout shift) */}
      <div className="hidden md:block bg-paper border-2 border-ink rounded-lg shadow-(--neo-card-shadow) p-4 space-y-4">
        {/* Busca textual */}
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500 stroke-[2.5]" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchAriaLabel}
            className={`w-full pl-10 py-2.5 text-sm font-medium text-black border-2 border-ink rounded-xl focus:outline-hidden focus:ring-2 focus:ring-neo-blue transition-[transform,box-shadow,background-color,border-color] placeholder:text-neutral-500 shadow-none ${
              searchQuery.trim() ? "bg-pastel-blue pr-10" : "bg-paper pr-4"
            }`}
          />

          {searchQuery.trim() ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => {
                      onSearchChange("");
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Limpar busca"
                    className="cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-neutral-500 hover:text-black hover:bg-black/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue transition-colors duration-150"
                  >
                    <X className="w-4 h-4 stroke-[2.5]" />
                  </button>
                }
              />
              <TooltipContent>Limpar busca</TooltipContent>
            </Tooltip>
          ) : null}
        </div>

        {/* Linha 2: mesma altura mínima (42px) — controles normais OU ações em lote */}
        <div className="min-h-[42px] flex items-center">
          {selectionMode ? (
            <div
              role="region"
              aria-label="Ações em lote"
              className="w-full min-h-[42px] flex flex-wrap items-center justify-between gap-2 px-3 py-1 rounded-xl bg-pastel-blue/80 dark:bg-neo-blue/15 border-2 border-ink/15 dark:border-neo-blue/35"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-xs font-bold text-neutral-700 tabular-nums">
                  <span className="text-blue-ink font-extrabold">
                    {selectedCount}
                  </span>{" "}
                  {selectedCount === 1 ? "selecionado" : "selecionados"}
                </span>
                <button
                  type="button"
                  onClick={onToggleAllSelection}
                  className="cursor-pointer rounded-xs text-xs font-bold text-neutral-600 hover:text-black underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2"
                >
                  {allSelected ? "Limpar seleção" : "Selecionar tudo"}
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!showArchived ? (
                  <Button
                    type="button"
                    variant="accent"
                    size="sm"
                    className="h-9"
                    disabled={selectedTaskCount === 0}
                    onClick={onBatchComplete}
                    title="Marca as tarefas selecionadas como concluídas (avisos não se concluem)"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 stroke-[2.5]" />
                    Concluir
                  </Button>
                ) : null}

                {showArchived ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9"
                      disabled={selectedCount === 0}
                      onClick={onBatchRestore}
                      title="Devolve os itens selecionados ao feed ativo"
                    >
                      <ArchiveRestore className="w-3.5 h-3.5 stroke-[2.5]" />
                      Desarquivar
                    </Button>
                    {onBatchDelete ? (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        className="h-9"
                        disabled={selectedDeletableCount === 0}
                        onClick={onBatchDelete}
                        title={
                          selectedDeletableCount > 0
                            ? "Apaga permanentemente os itens de semestres anteriores selecionados"
                            : "Apenas itens arquivados de semestres anteriores podem ser apagados"
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5 stroke-[2.5]" />
                        Apagar
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9"
                    disabled={selectedCount === 0}
                    onClick={onBatchArchive}
                    title="Move os itens selecionados para os Arquivados"
                  >
                    <Archive className="w-3.5 h-3.5 stroke-[2.5]" />
                    Arquivar
                  </Button>
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-9"
                  onClick={onExitSelection}
                  title="Sai do modo de seleção e limpa a escolha (Esc)"
                >
                  <X className="w-3.5 h-3.5 stroke-[2.5]" />
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                {canSelect ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9"
                    aria-pressed={false}
                    onClick={onEnterSelection}
                    title="Selecionar vários itens para concluir ou arquivar em lote"
                  >
                    <ListChecks className="w-3.5 h-3.5 stroke-[2.5]" />
                    Selecionar
                  </Button>
                ) : null}
                <ArchivedToggleButton
                  showArchived={showArchived}
                  onToggle={onToggleArchived}
                  className="h-9"
                />
              </div>

              <div className="flex items-center gap-2">
                {hasActiveFilters && onClearFilters ? (
                  <button
                    type="button"
                    onClick={onClearFilters}
                    className="cursor-pointer rounded-xs px-1 text-xs font-bold text-neutral-500 hover:text-black underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2"
                  >
                    Limpar filtros
                  </button>
                ) : null}

                {showPlatformFilter && onPlatformChange ? (
                  <FilterSelect
                    label="Plataforma:"
                    value={platformValue ?? "all"}
                    options={resolvedPlatformOptions}
                    active={(platformValue ?? "all") !== "all"}
                    inlineLabel
                    triggerClassName="h-9"
                    onChange={(value) =>
                      onPlatformChange(value as PlatformType | "all")
                    }
                  />
                ) : null}

                <FilterSelect
                  label="Categoria:"
                  value={categoryValue}
                  options={CATEGORY_OPTIONS}
                  active={categoryValue !== "all"}
                  inlineLabel
                  triggerClassName="h-9"
                  onChange={(value) =>
                    onCategoryChange(value as FeedItemType | "all")
                  }
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile: pill/card flutuante acima da tapbar para ações em lote */}
      {typeof document !== "undefined"
        ? createPortal(
            <AnimatePresence>
              {selectionMode ? (
                <motion.div
                  key="feed-mobile-selection-bar"
                  role="region"
                  aria-label="Ações em lote"
                  initial={
                    shouldReduceMotion
                      ? { opacity: 0 }
                      : { y: 24, opacity: 0, scale: 0.98 }
                  }
                  animate={{ y: 0, opacity: 1, scale: 1 }}
                  exit={
                    shouldReduceMotion
                      ? { opacity: 0 }
                      : { y: 24, opacity: 0, scale: 0.98 }
                  }
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 md:hidden bg-canvas border-2 border-ink rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-neutral-700 tabular-nums whitespace-nowrap">
                      <span className="text-blue-ink font-black">
                        {selectedCount}
                      </span>{" "}
                      {selectedCount === 1 ? "selecionado" : "selecionados"}
                    </span>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={onToggleAllSelection}
                        className="cursor-pointer inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border-2 border-ink bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-200 dark:hover:bg-neutral-300 text-xs font-extrabold text-black transition-colors whitespace-nowrap focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
                      >
                        <ListChecks className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                        {allSelected ? "Limpar seleção" : "Selecionar tudo"}
                      </button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 rounded-xl"
                        onClick={onExitSelection}
                        aria-label="Cancelar seleção"
                      >
                        <X className="w-4 h-4 stroke-[2.5]" />
                      </Button>
                    </div>
                  </div>

                  {showArchived ? (
                    <div className={onBatchDelete ? "grid grid-cols-2 gap-2.5" : ""}>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11 w-full text-sm"
                        disabled={selectedCount === 0}
                        onClick={onBatchRestore}
                      >
                        <ArchiveRestore className="w-4 h-4 stroke-[2.5]" />
                        Desarquivar
                      </Button>
                      {onBatchDelete ? (
                        <Button
                          type="button"
                          variant="destructive"
                          className="h-11 w-full text-sm"
                          disabled={selectedDeletableCount === 0}
                          onClick={onBatchDelete}
                        >
                          <Trash2 className="w-4 h-4 stroke-[2.5]" />
                          Apagar
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      <Button
                        type="button"
                        variant="accent"
                        className="h-11 w-full text-sm"
                        disabled={selectedTaskCount === 0}
                        onClick={onBatchComplete}
                      >
                        <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                        Concluir
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        className="h-11 w-full text-sm"
                        disabled={selectedCount === 0}
                        onClick={onBatchArchive}
                      >
                        <Archive className="w-4 h-4 stroke-[2.5]" />
                        Arquivar
                      </Button>
                    </div>
                  )}
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}
    </>
  );
};
