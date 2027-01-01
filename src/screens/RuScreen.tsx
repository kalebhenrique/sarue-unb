import React, { useState, useMemo, useRef } from "react";
import {
  Utensils,
  Coffee,
  Soup,
  Salad,
  Croissant,
  Apple,
  CupSoda,
  Calendar,
  MapPin,
  Leaf,
  Egg,
  Drumstick,
  Sparkles,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  IdCard,
  Wallet,
  ArrowUpCircle,
  Moon,
  Share2,
  Loader2,
} from "lucide-react";
import {
  RU_CAMPUSES,
  MEAL_METADATA,
  formatMealMenu,
  getBrasiliaTodayIso,
  resolveInitialMealAndDate,
  cleanRuStatement,
  type CleanRuStatementEntry,
  type RuCampus,
  type RuMealType,
  type FormattedCompositionGroup,
  type FormattedDishVariation,
  type FormattedMealMenu,
} from "@/core";
import {
  SegmentedControl,
  type SegmentedOption,
} from "@/components/ui/segmented";
import { RuMenuSkeleton } from "@/components/ru/RuMenuSkeleton";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useRuMenu } from "../hooks/useRuMenu";
import { useStudentWallet, formatCurrencyBrl } from "../hooks/useStudentWallet";
import { useCredentials } from "../hooks/useCredentials";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { HeaderIconButton } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { exportNodeToPngAndShare, loadLogoDataUrl } from "@/lib/export-png";
import { FloatingActionButton } from "@/components/ui/floating-action-button";
import { StudentCardModal } from "@/components/wallet/StudentCardModal";

const SHORT_WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const FULL_WEEKDAYS = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];

const ALL_MEALS: ReadonlyArray<RuMealType> = ["breakfast", "lunch", "dinner"];

function parseIsoLocal(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function formatDayMeta(iso: string): {
  weekdayShort: string;
  weekdayFull: string;
  dayNum: string;
  dateShort: string;
} {
  const dt = parseIsoLocal(iso);
  const w = dt.getDay();
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  return {
    weekdayShort: SHORT_WEEKDAYS[w] ?? "Dia",
    weekdayFull: FULL_WEEKDAYS[w] ?? "Dia",
    dayNum: dd,
    dateShort: `${dd}/${mm}`,
  };
}

function getCategoryIcon(category: FormattedCompositionGroup["category"]) {
  switch (category) {
    case "salads":
      return Salad;
    case "side_dish":
    case "accompaniments":
      return Utensils;
    case "soup":
      return Soup;
    case "bakery":
      return Croissant;
    case "dessert":
    case "fruit":
      return Apple;
    case "drink":
      return CupSoda;
    case "hot_drink":
      return Coffee;
    case "extra":
    default:
      return Sparkles;
  }
}

/**
 * Regra de cor Modo Claro vs Modo Escuro:
 * - No modo claro, a linha/card inteiro recebe a cor da dieta (sem fita lateral no canto).
 * - No modo escuro (dark:), o fundo é bg-paper e a fita lateral colorida é exibida no canto esquerdo.
 */
function getDietStyle(diet: FormattedDishVariation["diet"]) {
  switch (diet) {
    case "standard":
      return {
        shortLabel: "PADRÃO",
        Icon: Drumstick,
        rowSurface: "bg-pastel-blue dark:bg-paper",
        badgeStyle: "bg-neo-blue text-white border-ink",
        darkRibbon: "bg-neo-blue",
      };
    case "ovolacto":
      return {
        shortLabel: "OVOLACTO",
        Icon: Egg,
        rowSurface: "bg-pastel-yellow dark:bg-paper",
        badgeStyle: "bg-neo-yellow text-ink border-ink",
        darkRibbon: "bg-neo-yellow",
      };
    case "vegan":
      return {
        shortLabel: "VEGANO",
        Icon: Leaf,
        rowSurface: "bg-pastel-green dark:bg-paper",
        badgeStyle: "bg-unb-green text-white border-ink",
        darkRibbon: "bg-unb-green",
      };
  }
}

/** Ícone e adesivo sólido do bloco de ícone da linha do extrato, pela descrição limpa.
 *  Segue A Regra do bloco de ícone (DESIGN.md): adesivo vibrante nos dois temas,
 *  ícone text-ink fixo, border-2 border-ink, sem sombra. */
function getStatementEntryVisual(entry: CleanRuStatementEntry): {
  Icon: React.ComponentType<{ className?: string }>;
  iconBg: string;
} {
  const d = entry.description.toLowerCase();
  if (entry.kind === "credit" || d.includes("recarga")) {
    return { Icon: ArrowUpCircle, iconBg: "bg-neo-green text-ink" };
  }
  if (d.includes("desjejum") || d.includes("café")) {
    return { Icon: Coffee, iconBg: "bg-neo-yellow text-ink" };
  }
  if (d.includes("jantar")) {
    return { Icon: Moon, iconBg: "bg-neo-purple text-ink" };
  }
  return { Icon: Utensils, iconBg: "bg-sticker-blue text-ink" };
}

const MEAL_SEGMENT_OPTIONS: ReadonlyArray<SegmentedOption<RuMealType>> = [
  {
    value: "breakfast",
    label: (
      <>
        <Coffee className="w-4 h-4 stroke-[2.5]" />
        <span>Desjejum</span>
      </>
    ),
    title: "Cardápio do Desjejum (7h - 9h30)",
  },
  {
    value: "lunch",
    label: (
      <>
        <Utensils className="w-4 h-4 stroke-[2.5]" />
        <span>Almoço</span>
      </>
    ),
    title: "Cardápio do Almoço (11h - 14h30)",
  },
  {
    value: "dinner",
    label: (
      <>
        <Moon className="w-4 h-4 stroke-[2.5]" />
        <span>Jantar</span>
      </>
    ),
    title: "Cardápio do Jantar (17h - 19h30)",
  },
];

interface BentoGroupSectionProps {
  group: FormattedCompositionGroup;
}

const BentoGroupSection: React.FC<BentoGroupSectionProps> = ({ group }) => {
  const CategoryIcon = getCategoryIcon(group.category);

  // Saladas mantém a badge amarela de molho; demais grupos (ex.: Panificação/Bebidas)
  // renderizam todas as opções e complementos como lista simples com marcador "•".
  const keepSubGroupAsBadge = group.id === "salads";
  const listItems = [
    ...group.items.flatMap((alternatives) => alternatives),
    ...(!keepSubGroupAsBadge && group.subGroup ? group.subGroup.chips : []),
  ];

  return (
    <div className="space-y-2 min-w-0">
      {/* Título da categoria com ícone vetorial inline e espaçamento compacto no mobile */}
      <div className="flex items-center gap-1 sm:gap-1.5 text-neutral-500 min-w-0">
        <CategoryIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5] shrink-0 text-neo-blue" />
        <h3 className="text-xs font-extrabold uppercase tracking-tight sm:tracking-normal leading-tight">
          {group.label}
        </h3>
      </div>

      {/* Itens sanitizados em lista uniforme (sem pills) */}
      <ul className="space-y-1.5">
        {listItems.map((itemText, idx) => (
          <li
            key={`${group.id}-item-${idx}`}
            className="flex items-start gap-2 min-w-0"
          >
            {listItems.length > 1 && (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-neo-blue shrink-0 mt-[0.4375rem]"
              />
            )}
            <span className="text-sm font-black text-black leading-snug">
              {itemText}
            </span>
          </li>
        ))}
      </ul>

      {/* Sub-badge de destaque exclusiva para molhos de salada */}
      {keepSubGroupAsBadge &&
        group.subGroup &&
        group.subGroup.chips.length > 0 && (
          <div className="pt-1 flex flex-wrap items-center gap-1.5">
            {group.subGroup.chips.map((chip, chipIdx) => (
              <span
                key={`${group.id}-sub-${chipIdx}`}
                className="inline-flex items-center px-2 py-0.5 rounded-lg bg-neo-yellow text-ink border-2 border-ink text-xs font-extrabold leading-tight"
              >
                {chip}
              </span>
            ))}
          </div>
        )}
    </div>
  );
};

interface DesktopMealColumnProps {
  meal: RuMealType;
  formatted: FormattedMealMenu;
  isCurrentTargetMeal: boolean;
  isTodaySelected: boolean;
}

const DesktopMealColumn: React.FC<DesktopMealColumnProps> = ({
  meal,
  formatted,
  isCurrentTargetMeal,
  isTodaySelected,
}) => {
  const meta = MEAL_METADATA[meal];

  return (
    <article
      aria-label={`Cardápio de ${meta.title}`}
      className="min-w-0 bg-paper border-2 border-ink rounded-lg shadow-neo flex flex-col overflow-hidden"
    >
      <header className="p-4 border-b-2 border-ink flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="min-w-0">
            <h2 className="text-sm font-black text-black leading-tight truncate">
              {meta.title}
            </h2>
            <p className="text-xs font-bold text-neutral-500 tabular-nums leading-tight mt-0.5">
              {meta.hoursLabel}
            </p>
          </div>
        </div>

        {isCurrentTargetMeal && (
          <span className="shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full border-2 border-ink bg-neo-yellow text-ink text-[11px] font-black uppercase tracking-wide">
            {isTodaySelected ? "Refeição do turno" : "Próxima"}
          </span>
        )}
      </header>

      {formatted.isEmpty ? (
        <div className="flex-1 p-6 flex flex-col items-center justify-center text-center bg-canvas/40">
          <p className="text-xs font-bold text-neutral-600 max-w-[14rem]">
            Cardápio de {meta.title.toLowerCase()} não publicado para esta data.
          </p>
        </div>
      ) : (
        <div className="flex-1 flex flex-col divide-y-2 divide-ink">
          {/* Variações de Prato Principal / Complemento */}
          {formatted.variations.length > 0 && (
            <div
              aria-label={`Pratos principais do ${meta.title.toLowerCase()}`}
              className="divide-y-2 divide-ink"
            >
              {formatted.variations.map((variation) => {
                const style = getDietStyle(variation.diet);
                const DietIcon = style.Icon;

                return (
                  <div
                    key={variation.diet}
                    className={`relative px-4 py-3 flex items-center justify-between gap-3 ${style.rowSurface}`}
                  >
                    {/* Fita lateral no canto: APENAS no dark mode */}
                    <div
                      aria-hidden="true"
                      className={`hidden dark:block absolute inset-y-0 left-0 w-1.5 ${style.darkRibbon}`}
                    />

                    <span
                      className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border-2 text-xs font-black uppercase tracking-wide dark:ml-1 ${style.badgeStyle}`}
                    >
                      <DietIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>{style.shortLabel}</span>
                    </span>

                    <p className="min-w-0 flex-1 text-right text-sm font-black text-black leading-snug">
                      {variation.items.join(" • ")}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Composição da refeição em lista vertical organizada */}
          {formatted.composition.length > 0 && (
            <div className="p-4 space-y-3.5 divide-y-2 divide-black/10 flex-1 bg-paper">
              {formatted.composition.map((group, idx) => (
                <div key={group.id} className={idx > 0 ? "pt-3.5" : ""}>
                  <BentoGroupSection group={group} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
};

const RU_EXEMPT_GROUP_PREFIX = "Grupo 1";

export const RuScreen: React.FC = () => {
  const { campus, setCampus, menus, isLoading, error } = useRuMenu();
  const { wallet } = useStudentWallet();
  const { hasCredentials } = useCredentials();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const isPlaceholderWallet = !hasCredentials && !wallet.renderedCardDataUrl;
  const showWalletFab = isMobile;
  const [cardModalOpen, setCardModalOpen] = useState(false);

  const todayIso = useMemo(() => getBrasiliaTodayIso(), []);
  const initialSelection = useMemo(() => resolveInitialMealAndDate(), []);
  const cleanedStatement = useMemo(
    () => cleanRuStatement(wallet.statement),
    [wallet.statement],
  );
  const isGroupIsento = Boolean(
    wallet.ruGroup?.startsWith(RU_EXEMPT_GROUP_PREFIX),
  );
  const [selectedMeal, setSelectedMeal] = useState<RuMealType>(
    initialSelection.meal,
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [dayPickerOpen, setDayPickerOpen] = useState(false);
  const [statementExpanded, setStatementExpanded] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [shareLogoSrc, setShareLogoSrc] = useState("/sarue-logo.png");
  const shareExportRef = useRef<HTMLDivElement>(null);

  // Agrupa os dias disponíveis em semanas de até 7 dias (Seg..Dom)
  const weeks = useMemo(() => {
    if (menus.length === 0) return [] as (typeof menus)[];
    const sorted = [...menus].sort((a, b) => a.date.localeCompare(b.date));
    const chunks: (typeof menus)[] = [];
    let currentChunk: typeof menus = [];

    for (const item of sorted) {
      const dt = parseIsoLocal(item.date);
      if (dt.getDay() === 1 && currentChunk.length > 0) {
        chunks.push(currentChunk);
        currentChunk = [];
      }
      currentChunk.push(item);
      if (currentChunk.length === 7) {
        chunks.push(currentChunk);
        currentChunk = [];
      }
    }
    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
    }
    return chunks;
  }, [menus]);

  const effectiveSelectedDate = useMemo(() => {
    if (selectedDate && menus.some((m) => m.date === selectedDate)) {
      return selectedDate;
    }
    if (menus.length === 0) return initialSelection.targetDateIso;
    const target = initialSelection.targetDateIso;
    return (
      menus.find((m) => m.date === target)?.date ??
      menus.find((m) => m.date >= target)?.date ??
      menus[menus.length - 1].date
    );
  }, [menus, selectedDate, initialSelection.targetDateIso]);

  const activeWeekIndex = useMemo(() => {
    if (weeks.length <= 1) return 0;
    const idx = weeks.findIndex((w) =>
      w.some((d) => d.date === effectiveSelectedDate),
    );
    return idx >= 0 ? idx : 0;
  }, [weeks, effectiveSelectedDate]);

  const activeWeekDays = weeks[activeWeekIndex] ?? menus;

  const currentDayMenu = useMemo(
    () => menus.find((m) => m.date === effectiveSelectedDate) ?? null,
    [menus, effectiveSelectedDate],
  );

  const formattedMeal = useMemo(() => {
    if (menus.length === 0) return null;
    const rawSections = currentDayMenu?.[selectedMeal] ?? [];
    return formatMealMenu(selectedMeal, rawSections);
  }, [menus.length, currentDayMenu, selectedMeal]);

  const allFormattedMeals = useMemo(() => {
    if (menus.length === 0) return null;
    return {
      breakfast: formatMealMenu("breakfast", currentDayMenu?.breakfast ?? []),
      lunch: formatMealMenu("lunch", currentDayMenu?.lunch ?? []),
      dinner: formatMealMenu("dinner", currentDayMenu?.dinner ?? []),
    };
  }, [menus.length, currentDayMenu]);

  const isEntireDayEmpty = useMemo(() => {
    if (!allFormattedMeals) return false;
    return (
      allFormattedMeals.breakfast.isEmpty &&
      allFormattedMeals.lunch.isEmpty &&
      allFormattedMeals.dinner.isEmpty
    );
  }, [allFormattedMeals]);

  // Organiza os blocos do Bento Grid (2 colunas) no mobile:
  const bentoCells = useMemo(() => {
    if (!formattedMeal) return [] as FormattedCompositionGroup[][];
    const comp = formattedMeal.composition;
    const byId = new Map(comp.map((g) => [g.id, g]));

    if (selectedMeal === "breakfast") {
      const cells: FormattedCompositionGroup[][] = [];
      const bakery = byId.get("bakery");
      const hotDrink = byId.get("hot_drink") ?? byId.get("drink");
      const fruitAndExtra = [
        byId.get("fruit"),
        byId.get("dessert"),
        byId.get("extra"),
      ].filter((g): g is FormattedCompositionGroup => Boolean(g));

      if (bakery) cells.push([bakery]);
      if (hotDrink && fruitAndExtra.length > 0) {
        cells.push([hotDrink, ...fruitAndExtra]);
      } else {
        if (hotDrink) cells.push([hotDrink]);
        if (fruitAndExtra.length > 0) cells.push(fruitAndExtra);
      }
      return cells;
    }

    const cells: FormattedCompositionGroup[][] = [];
    const salads = byId.get("salads");
    const accomp = byId.get("accompaniments");
    const sideAndSoup = [
      byId.get("side_dish"),
      byId.get("soup"),
      byId.get("toast"),
    ].filter((g): g is FormattedCompositionGroup => Boolean(g));
    const dessertAndDrink = [
      byId.get("dessert"),
      byId.get("fruit"),
      byId.get("drink"),
      byId.get("hot_drink"),
    ].filter((g): g is FormattedCompositionGroup => Boolean(g));

    if (salads) cells.push([salads]);
    if (accomp) cells.push([accomp]);
    if (sideAndSoup.length > 0) cells.push(sideAndSoup);
    if (dessertAndDrink.length > 0) cells.push(dessertAndDrink);

    const usedIds = new Set(cells.flat().map((g) => g.id));
    for (const g of comp) {
      if (!usedIds.has(g.id)) {
        cells.push([g]);
      }
    }
    return cells;
  }, [formattedMeal, selectedMeal]);

  const handleShiftWeek = (delta: number) => {
    const nextIdx = activeWeekIndex + delta;
    if (nextIdx < 0 || nextIdx >= weeks.length) return;
    const nextWeek = weeks[nextIdx];
    if (nextWeek && nextWeek.length > 0) {
      setSelectedDate(nextWeek[0].date);
    }
  };

  const activeDateMeta = currentDayMenu
    ? formatDayMeta(currentDayMenu.date)
    : formatDayMeta(effectiveSelectedDate);

  const weekRangeLabel = useMemo(() => {
    if (activeWeekDays.length === 0) return "";
    const first = formatDayMeta(activeWeekDays[0].date).dateShort;
    const last = formatDayMeta(
      activeWeekDays[activeWeekDays.length - 1].date,
    ).dateShort;
    return first === last ? first : `${first} – ${last}`;
  }, [activeWeekDays]);

  const dayPickerGrid = (
    <div className="space-y-3">
      {activeWeekDays.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleShiftWeek(-1)}
            disabled={activeWeekIndex === 0}
            aria-label="Semana anterior"
            className="cursor-pointer w-12 h-12 flex items-center justify-center rounded-xl border-2 border-ink bg-paper hover:bg-neutral-100 text-black shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-35 disabled:cursor-not-allowed transition-[transform,box-shadow,background-color] duration-150 ease-out"
          >
            <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
          </button>

          <span className="text-xs font-black uppercase tracking-wider text-neutral-600 tabular-nums">
            Semana {weekRangeLabel}
          </span>

          <button
            type="button"
            onClick={() => handleShiftWeek(1)}
            disabled={activeWeekIndex >= weeks.length - 1}
            aria-label="Próxima semana"
            className="cursor-pointer w-12 h-12 flex items-center justify-center rounded-xl border-2 border-ink bg-paper hover:bg-neutral-100 text-black shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-35 disabled:cursor-not-allowed transition-[transform,box-shadow,background-color] duration-150 ease-out"
          >
            <ChevronRight className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      )}

      <div
        role="listbox"
        aria-label="Dias disponíveis do cardápio"
        className="grid grid-cols-7 gap-1.5"
      >
        {activeWeekDays.map((dayMenu) => {
          const info = formatDayMeta(dayMenu.date);
          const isSelected = currentDayMenu?.date === dayMenu.date;
          const isToday = dayMenu.date === todayIso;

          return (
            <button
              key={dayMenu.date}
              type="button"
              role="option"
              aria-selected={isSelected}
              aria-label={`${info.weekdayFull}, ${info.dateShort}${isToday ? " (Hoje)" : ""}`}
              onClick={() => {
                setSelectedDate(dayMenu.date);
                setDayPickerOpen(false);
              }}
              className={`cursor-pointer min-h-[54px] py-2 px-0.5 rounded-xl border-2 border-ink flex flex-col items-center justify-center transition-[transform,box-shadow,background-color] duration-150 ease-out select-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 ${
                isSelected
                  ? "bg-neo-blue text-white shadow-neo-sm hover:bg-neo-blueHover hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                  : isToday
                    ? "bg-neo-yellow text-ink shadow-neo-sm hover:bg-neo-yellowHover hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                    : "bg-paper text-black hover:bg-neutral-100 shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
              }`}
            >
              <span
                className={`text-xs uppercase leading-none font-extrabold ${
                  isSelected
                    ? "text-white/90"
                    : isToday
                      ? "text-ink/80"
                      : "text-neutral-500"
                }`}
              >
                {info.weekdayShort}
              </span>
              <span className="text-sm font-black tabular-nums leading-tight mt-1">
                {info.dayNum}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const headerSubtitle = isMobile
    ? formattedMeal
      ? `(${formattedMeal.hoursLabel})`
      : null
    : `(${activeDateMeta.weekdayFull}, ${activeDateMeta.dateShort})`;

  const handleShareMenu = async () => {
    if (!currentDayMenu || !formattedMeal || isSharing) return;
    if (formattedMeal.isEmpty) {
      toast.add({
        title: "Cardápio indisponível",
        description: `Cardápio não publicado para ${formattedMeal.title.toLowerCase()} nesta data.`,
        type: "error",
      });
      return;
    }

    setIsSharing(true);

    try {
      const logoDataUrl = await loadLogoDataUrl();
      setShareLogoSrc(logoDataUrl);

      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });

      const node = shareExportRef.current;
      if (!node) {
        throw new Error("Não foi possível preparar a imagem do cardápio.");
      }

      const filename = `cardapio-ru-${selectedMeal}-${currentDayMenu.date}.png`;
      const shareTitle = `Cardápio RU (${formattedMeal.title}) • Campus ${campus} (${activeDateMeta.dateShort})`;

      await exportNodeToPngAndShare({
        node,
        filename,
        shareTitle,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      toast.add({
        title: "Erro ao compartilhar cardápio",
        description:
          err instanceof Error
            ? err.message
            : "Não foi possível gerar a imagem do cardápio.",
        type: "error",
      });
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <PageContainer>
      {isSharing && formattedMeal && !formattedMeal.isEmpty && (
        <div
          aria-hidden="true"
          className="fixed -left-[99999px] top-0 pointer-events-none -z-10"
        >
          <div
            ref={shareExportRef}
            className="relative w-[540px] h-[960px] bg-canvas px-7 pt-14 pb-12 flex flex-col justify-between gap-5 overflow-hidden [&_*]:shadow-none! [&_*::after]:shadow-none!"
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full"
            >
              <defs>
                <pattern
                  id="sarue-export-grid-ru"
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
                fill="url(#sarue-export-grid-ru)"
              />
            </svg>

            <div className="relative z-10 flex items-center justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <p className="text-[40px] font-black text-black leading-[1.02] tracking-tight">
                  {formattedMeal.title}
                </p>
                <p className="text-[15px] font-bold text-neutral-600 mt-1.5 tabular-nums">
                  {campus} • {activeDateMeta.weekdayFull},{" "}
                  {activeDateMeta.dateShort} • {formattedMeal.hoursLabel}
                </p>
              </div>
              <img
                src={shareLogoSrc}
                alt=""
                aria-hidden="true"
                className="w-[52px] h-[52px] rounded-2xl border-2 border-ink shrink-0 object-cover select-none pointer-events-none"
              />
            </div>

            <div className="relative z-10 flex-1 flex flex-col justify-center gap-4 min-h-0">
              {formattedMeal.variations.length > 0 ? (
                <div className="bg-paper border-2 border-ink rounded-2xl overflow-hidden divide-y-2 divide-ink shrink-0">
                  {formattedMeal.variations.map((variation) => {
                    const style = getDietStyle(variation.diet);
                    const DietIcon = style.Icon;
                    return (
                      <div
                        key={variation.diet}
                        className={`px-4 py-3.5 flex items-center justify-between gap-3 ${style.rowSurface}`}
                      >
                        <span
                          className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 text-[13px] font-black uppercase tracking-wide ${style.badgeStyle}`}
                        >
                          <DietIcon className="w-4 h-4 stroke-[2.5]" />
                          <span>{style.shortLabel}</span>
                        </span>
                        <p className="min-w-0 flex-1 text-right text-[18px] font-black text-black leading-snug">
                          {variation.items.join(" • ")}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {formattedMeal.composition.length > 0 ? (
                <div className="grid grid-cols-2 gap-3">
                  {formattedMeal.composition.map((group, idx) => {
                    const CategoryIcon = getCategoryIcon(group.category);
                    const keepSubGroupAsBadge = group.id === "salads";
                    const listItems = [
                      ...group.items.flatMap((alternatives) => alternatives),
                      ...(!keepSubGroupAsBadge && group.subGroup
                        ? group.subGroup.chips
                        : []),
                    ];
                    const isLoneLast =
                      formattedMeal.composition.length % 2 === 1 &&
                      idx === formattedMeal.composition.length - 1;
                    return (
                      <div
                        key={group.id}
                        className={`bg-paper border-2 border-ink rounded-2xl p-4 space-y-2 min-w-0 ${
                          isLoneLast ? "col-span-2" : ""
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-neutral-500 min-w-0">
                          <CategoryIcon className="w-4 h-4 stroke-[2.5] shrink-0 text-neo-blue" />
                          <h3 className="text-[12px] font-black uppercase tracking-wide leading-tight">
                            {group.label}
                          </h3>
                        </div>
                        <ul className="space-y-1.5">
                          {listItems.map((itemText, itemIdx) => (
                            <li
                              key={`${group.id}-story-${itemIdx}`}
                              className="flex items-start gap-2 min-w-0"
                            >
                              {listItems.length > 1 ? (
                                <span
                                  aria-hidden="true"
                                  className="w-2 h-2 rounded-full bg-neo-blue shrink-0 mt-[0.45rem]"
                                />
                              ) : null}
                              <span className="text-[16px] font-black text-black leading-snug">
                                {itemText}
                              </span>
                            </li>
                          ))}
                        </ul>
                        {keepSubGroupAsBadge &&
                        group.subGroup &&
                        group.subGroup.chips.length > 0 ? (
                          <div className="pt-1 flex flex-wrap gap-1.5">
                            {group.subGroup.chips.map((chip, chipIdx) => (
                              <span
                                key={`${group.id}-story-sub-${chipIdx}`}
                                className="inline-flex items-center px-2.5 py-1 rounded-lg bg-neo-yellow text-ink border-2 border-ink text-[13px] font-extrabold leading-tight"
                              >
                                {chip}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="relative z-10 flex items-center justify-center shrink-0">
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border-2 border-ink bg-paper">
                <img
                  src={shareLogoSrc}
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
        </div>
      )}

      <PageHeader
        title="Cardápio RU"
        subtitle={headerSubtitle}
        mobileActions={
          <HeaderIconButton
            aria-label="Compartilhar cardápio do dia"
            title="Compartilhar cardápio do dia"
            disabled={!currentDayMenu || isSharing}
            onClick={() => void handleShareMenu()}
          >
            {isSharing ? (
              <Loader2 className="w-4 h-4 animate-spin stroke-[2.5]" />
            ) : (
              <Share2 className="w-4 h-4 stroke-[2.5]" />
            )}
          </HeaderIconButton>
        }
      />

      <div className="space-y-3 md:space-y-5">
        {/* 1. CARD UNIFICADO DE CONTROLES */}
        {isMobile ? (
          <section
            aria-label="Seleção de campus, dia e refeição"
            className="bg-paper border-2 border-ink rounded-lg p-3 shadow-neo-sm space-y-2.5"
          >
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <Select
                  value={campus}
                  onValueChange={(val) => {
                    if (val) setCampus(val as RuCampus);
                  }}
                >
                  <SelectTrigger
                    aria-label="Selecionar campus do RU"
                    className="h-12 text-xs sm:text-sm font-black"
                  >
                    <MapPin className="w-4 h-4 stroke-[2.5] text-neo-blue shrink-0" />
                    <SelectValue>Campus {campus}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {RU_CAMPUSES.map((c) => (
                      <SelectItem key={c} value={c}>
                        Campus {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <button
                type="button"
                onClick={() => setDayPickerOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={dayPickerOpen}
                aria-label={`Selecionar dia do cardápio (atual: ${activeDateMeta.weekdayFull}, ${activeDateMeta.dateShort})`}
                className="cursor-pointer shrink-0 h-12 px-3.5 bg-paper hover:bg-neutral-100 text-black border-2 border-ink rounded-xl shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 inline-flex items-center gap-2 text-xs sm:text-sm font-black transition-[transform,box-shadow,background-color] duration-150 ease-out"
              >
                <Calendar className="w-4 h-4 stroke-[2.5] text-neo-blue shrink-0" />
                <span className="tabular-nums">
                  {activeDateMeta.weekdayShort}, {activeDateMeta.dateShort}
                </span>
              </button>
            </div>

            <SegmentedControl
              ariaLabel="Selecionar refeição"
              options={MEAL_SEGMENT_OPTIONS}
              value={selectedMeal}
              onValueChange={setSelectedMeal}
              size="lg"
            />
          </section>
        ) : (
          /* TOOLBAR DESKTOP: Campus + Tira Semanal de 7 dias */
          <section
            aria-label="Seleção de campus e dia da semana"
            className="bg-paper border-2 border-ink rounded-lg p-4 shadow-neo flex flex-col xl:flex-row xl:items-center justify-between gap-3.5"
          >
            <div className="w-full xl:w-56 shrink-0">
              <Select
                value={campus}
                onValueChange={(val) => {
                  if (val) setCampus(val as RuCampus);
                }}
              >
                <SelectTrigger
                  aria-label="Selecionar campus do RU"
                  className="h-10 text-xs font-black"
                >
                  <MapPin className="w-4 h-4 stroke-[2.5] text-neo-blue shrink-0" />
                  <SelectValue>Campus {campus}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {RU_CAMPUSES.map((c) => (
                    <SelectItem key={c} value={c}>
                      Campus {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {activeWeekDays.length > 0 && (
              <div className="flex-1 flex items-center xl:justify-end gap-2 min-w-0">
                {weeks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleShiftWeek(-1)}
                    disabled={activeWeekIndex === 0}
                    aria-label="Semana anterior"
                    title="Semana anterior"
                    className="cursor-pointer w-10 h-10 shrink-0 flex items-center justify-center rounded-xl border-2 border-ink bg-paper hover:bg-neutral-100 text-black shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-35 disabled:cursor-not-allowed transition-[transform,box-shadow,background-color] duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2"
                  >
                    <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                  </button>
                )}

                <div
                  role="listbox"
                  aria-label="Dias disponíveis do cardápio"
                  className="flex-1 xl:max-w-xl grid grid-cols-7 gap-1.5"
                >
                  {activeWeekDays.map((dayMenu) => {
                    const info = formatDayMeta(dayMenu.date);
                    const isSelected = currentDayMenu?.date === dayMenu.date;
                    const isToday = dayMenu.date === todayIso;

                    return (
                      <button
                        key={dayMenu.date}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        aria-label={`${info.weekdayFull}, ${info.dateShort}${isToday ? " (Hoje)" : ""}`}
                        onClick={() => setSelectedDate(dayMenu.date)}
                        className={`cursor-pointer h-10 px-1.5 rounded-xl border-2 border-ink flex items-center justify-center gap-1 transition-[transform,box-shadow,background-color] duration-150 ease-out select-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 ${
                          isSelected
                            ? "bg-neo-blue text-white shadow-neo-sm hover:bg-neo-blueHover hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                            : isToday
                              ? "bg-neo-yellow text-ink shadow-neo-sm hover:bg-neo-yellowHover hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                              : "bg-paper text-black hover:bg-neutral-100 shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                        }`}
                      >
                        <span
                          className={`text-xs uppercase font-extrabold leading-none ${
                            isSelected
                              ? "text-white/90"
                              : isToday
                                ? "text-ink/80"
                                : "text-neutral-500"
                          }`}
                        >
                          {info.weekdayShort}
                        </span>
                        <span className="text-xs font-black tabular-nums leading-none">
                          {info.dayNum}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {weeks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleShiftWeek(1)}
                    disabled={activeWeekIndex >= weeks.length - 1}
                    aria-label="Próxima semana"
                    title="Próxima semana"
                    className="cursor-pointer w-10 h-10 shrink-0 flex items-center justify-center rounded-xl border-2 border-ink bg-paper hover:bg-neutral-100 text-black shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-35 disabled:cursor-not-allowed transition-[transform,box-shadow,background-color] duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2"
                  >
                    <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {/* Seletor de Dias no mobile (< md): BottomSheet */}
        {isMobile && (
          <BottomSheet
            open={dayPickerOpen}
            onClose={() => setDayPickerOpen(false)}
            dragOnlyOnHandle={false}
            id="ru-day-picker-sheet"
            aria-modal="true"
            aria-label="Selecionar dia do cardápio"
            className="px-4"
          >
            <div className="flex items-center pb-3 border-b-2 border-black/10">
              <h2 className="text-base font-black text-black">
                Selecionar dia
              </h2>
            </div>
            <div className="pt-3.5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              {dayPickerGrid}
            </div>
          </BottomSheet>
        )}

        {error && menus.length === 0 && (
          <div className="bg-paper border-2 border-ink rounded-lg p-3.5 shadow-neo-sm md:shadow-neo flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-neo-danger shrink-0 mt-0.5 stroke-[2.5]" />
            <p className="text-xs font-bold text-black">{error}</p>
          </div>
        )}

        {isLoading && !formattedMeal ? (
          <RuMenuSkeleton />
        ) : isMobile ? (
          formattedMeal ? (
            formattedMeal.isEmpty ? (
              <div className="bg-paper border-2 border-ink rounded-lg p-6 text-center shadow-neo-sm md:shadow-neo">
                <img
                  src="/sarue-doubt.png"
                  alt=""
                  aria-hidden="true"
                  className="w-24 h-24 mx-auto mb-1.5 object-contain select-none pointer-events-none"
                />
                <p className="text-sm font-black text-black">
                  Cardápio não publicado para{" "}
                  {formattedMeal.title.toLowerCase()} nesta data
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {/* 2. PRATOS PRINCIPAIS UNIFICADOS EM UM ÚNICO CARD */}
                {formattedMeal.variations.length > 0 && (
                  <section
                    aria-label="Pratos principais"
                    className="border-2 border-ink rounded-lg shadow-neo-sm md:shadow-neo overflow-hidden divide-y-2 divide-ink bg-paper"
                  >
                    {formattedMeal.variations.map((variation, idx) => {
                      const style = getDietStyle(variation.diet);
                      const DietIcon = style.Icon;

                      return (
                        <div
                          key={variation.diet}
                          className={`relative px-3.5 py-3 flex items-center justify-between gap-3 ${style.rowSurface} ${idx === 0 ? "neo-card-highlight" : ""}`}
                        >
                          {/* Fita lateral no canto: APENAS no dark mode (no modo claro a linha toda tem a cor) */}
                          <div
                            aria-hidden="true"
                            className={`hidden dark:block absolute inset-y-0 left-0 w-1.5 ${style.darkRibbon}`}
                          />

                          <span
                            className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border-2 text-xs font-black uppercase tracking-wide dark:ml-1 ${style.badgeStyle}`}
                          >
                            <DietIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>{style.shortLabel}</span>
                          </span>

                          <p className="min-w-0 flex-1 text-right text-sm sm:text-base font-black text-black leading-snug">
                            {variation.items.join(" • ")}
                          </p>
                        </div>
                      );
                    })}
                  </section>
                )}

                {/* 3. BENTO GRID (2 COLUNAS) PARA O RESTANTE DO CARDÁPIO */}
                {bentoCells.length > 0 && (
                  <section
                    aria-label="Composição da refeição"
                    className="grid grid-cols-2 gap-2.5 sm:gap-3"
                  >
                    {bentoCells.map((cellGroups, cellIdx) => (
                      <article
                        key={cellGroups.map((g) => g.id).join("-") || cellIdx}
                        className="min-w-0 bg-paper border-2 border-ink rounded-lg p-3 sm:p-3.5 shadow-neo-sm md:shadow-neo flex flex-col justify-between divide-y-2 divide-black/15"
                      >
                        {cellGroups.map((group, gIdx) => (
                          <div
                            key={group.id}
                            className={gIdx > 0 ? "pt-3 mt-3" : ""}
                          >
                            <BentoGroupSection group={group} />
                          </div>
                        ))}
                      </article>
                    ))}
                  </section>
                )}
              </div>
            )
          ) : null
        ) : allFormattedMeals ? (
          isEntireDayEmpty ? (
            <div className="bg-paper border-2 border-ink rounded-xl p-8 text-center shadow-neo">
              <img
                src="/sarue-doubt.png"
                alt=""
                aria-hidden="true"
                className="w-36 h-36 mx-auto mb-2 object-contain select-none pointer-events-none"
              />
              <p className="text-base font-black text-black">
                Cardápio não publicado para esta data
              </p>
              <p className="text-xs font-bold text-neutral-600 mt-1 max-w-md mx-auto">
                Nenhuma refeição foi disponibilizada pelo Restaurante
                Universitário para {activeDateMeta.weekdayFull.toLowerCase()},{" "}
                {activeDateMeta.dateShort}.
              </p>
            </div>
          ) : (
            <section
              aria-label="Refeições do dia"
              className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch"
            >
              {ALL_MEALS.map((mealKey) => {
                const isTargetDay =
                  currentDayMenu?.date === initialSelection.targetDateIso;
                const isCurrentTargetMeal =
                  isTargetDay && initialSelection.meal === mealKey;

                return (
                  <DesktopMealColumn
                    key={mealKey}
                    meal={mealKey}
                    formatted={allFormattedMeals[mealKey]}
                    isCurrentTargetMeal={isCurrentTargetMeal}
                    isTodaySelected={currentDayMenu?.date === todayIso}
                  />
                );
              })}
            </section>
          )
        ) : null}

        <section
          aria-label="Saldo e extrato no Restaurante Universitário"
          className="bg-paper border-2 border-ink rounded-lg p-4 sm:p-5 shadow-neo-sm md:shadow-neo space-y-3"
        >
          {/* Cabeçalho carteira: label + grupo tarifário, saldo como protagonista */}
          <div className="border-b-2 border-black/15 pb-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Wallet className="w-3.5 h-3.5 stroke-[2.5] shrink-0 text-neo-blue" />
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-neutral-500">
                  Saldo no RU
                </h2>
              </div>

              {wallet.ruGroup ? (
                <span
                  className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded-lg border-2 border-ink text-[11px] font-extrabold uppercase tracking-wide ${
                    isGroupIsento
                      ? "bg-pastel-green text-ink dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/60"
                      : "bg-canvas text-neutral-600"
                  }`}
                >
                  {wallet.ruGroup}
                  {isGroupIsento ? " • Isento" : ""}
                </span>
              ) : (
                <span className="shrink-0 text-[11px] font-bold text-neutral-500">
                  Sincronize para ver
                </span>
              )}
            </div>

            <p
              className={`text-3xl font-bold tracking-tight tabular-nums leading-none ${
                wallet.ruBalance ? "text-black" : "text-neutral-500"
              }`}
            >
              {wallet.ruBalance ?? "—"}
            </p>
          </div>

          {wallet.ruStatementStatus === "processing" ||
          wallet.ruStatementStatus === "unavailable" ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border-2 border-ink bg-pastel-yellow dark:bg-amber-950/50 px-3 py-2.5 text-xs font-bold text-ink dark:text-amber-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 stroke-[2.5] text-ink dark:text-amber-300" />
              <span>
                {wallet.ruStatementStatus === "processing"
                  ? wallet.ruBalance || cleanedStatement.length > 0
                    ? "O extrato do RU está indisponível durante o processamento de matrículas no SIGAA. Os últimos dados salvos foram mantidos."
                    : "O extrato do RU está indisponível durante o processamento de matrículas no SIGAA. Aguarde o fim do processamento para atualizar."
                  : wallet.ruBalance || cleanedStatement.length > 0
                    ? "O extrato do RU está temporariamente indisponível no SIGAA. Os últimos dados salvos foram mantidos."
                    : "O extrato do RU está temporariamente indisponível no SIGAA."}
              </span>
            </div>
          ) : null}

          {cleanedStatement.length === 0 ? (
            wallet.ruStatementStatus === "processing" ||
            wallet.ruStatementStatus === "unavailable" ? null : (
              <div className="py-4 text-center">
                <p className="text-xs font-bold text-neutral-500">
                  Nenhuma movimentação sincronizada ainda. Use o botão Sincronizar
                  do menu principal para atualizar.
                </p>
              </div>
            )
          ) : (
            <>
              <ul className="divide-y-2 divide-black/10">
                {(statementExpanded
                  ? cleanedStatement
                  : cleanedStatement.slice(0, 3)
                ).map((entry, idx) => {
                  const { Icon, iconBg } = getStatementEntryVisual(entry);

                  return (
                    <li
                      key={`${entry.occurredAt}-${idx}`}
                      className="py-2.5 flex items-center gap-2.5"
                    >
                      <span
                        aria-hidden="true"
                        className={`w-8 h-8 rounded-lg border-2 border-ink flex items-center justify-center shrink-0 ${iconBg}`}
                      >
                        <Icon className="w-4 h-4 stroke-[2.5]" />
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-black truncate">
                          {entry.description}
                        </p>
                        <p className="text-[11px] font-semibold text-neutral-500 tabular-nums">
                          {entry.occurredAtShort}
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        {entry.isExempt ? (
                          <p className="text-xs font-medium text-neutral-500 tabular-nums">
                            Isento
                          </p>
                        ) : entry.amount === null ? (
                          <p className="text-xs font-semibold text-neutral-500 tabular-nums">
                            —
                          </p>
                        ) : entry.kind === "credit" ? (
                          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            + {formatCurrencyBrl(Math.abs(entry.amount)) ?? "—"}
                          </p>
                        ) : (
                          <p className="text-xs font-semibold text-red-700 dark:text-red-300 tabular-nums">
                            - {formatCurrencyBrl(Math.abs(entry.amount)) ?? "—"}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {cleanedStatement.length > 3 && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setStatementExpanded((v) => !v)}
                    aria-expanded={statementExpanded}
                    className="cursor-pointer inline-flex min-h-12 items-center px-4 text-[11px] font-extrabold underline decoration-2 underline-offset-2 text-neutral-600 hover:text-black transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2"
                  >
                    {statementExpanded
                      ? "Ver menos"
                      : `Ver extrato completo (${cleanedStatement.length})`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {showWalletFab && (
        <>
          <FloatingActionButton
            onClick={() => setCardModalOpen(true)}
            icon={IdCard}
            aria-label="Abrir carteirinha estudantil ampliada"
            title="Abrir Carteirinha Estudantil"
            className="md:hidden"
          />

          <StudentCardModal
            card={cardModalOpen ? "ru" : null}
            wallet={
              isPlaceholderWallet
                ? {
                    ...wallet,
                    renderedCardDataUrl: "/placeholder-student-card.png",
                  }
                : wallet
            }
            onClose={() => setCardModalOpen(false)}
          />
        </>
      )}
    </PageContainer>
  );
};
