import React, { useMemo, useState } from "react";
import {
  Badge,
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui";
import type { Discipline, FeedItem } from "@/core";
import {
  Archive,
  ArchiveRestore,
  Circle,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  ExternalLink,
  FileText,
  MoreHorizontal,
} from "lucide-react";
import { openExternalUrl } from "../../lib/utils";

export interface FeedListProps {
  items: FeedItem[];
  disciplines?: Discipline[];
  showDiscipline?: boolean;
  onToggleComplete?: (id: string, currentStatus?: boolean) => void;
  onArchive?: (id: string) => void;
  onRestore?: (id: string) => void;
  /** Modo Selecionar: checkbox azul por linha; a linha inteira alterna a seleção. */
  selectionMode?: boolean;
  selectedIds?: ReadonlySet<string>;
  onToggleSelect?: (id: string, shiftKey: boolean) => void;
}

const PLATFORM_LABELS: Record<string, string> = {
  aprender3: "Aprender 3",
  sigaa: "SIGAA",
  teams: "Teams",
};

const formatDate = (dateStr: string) => {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) {
    return dateStr;
  }
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const GENERIC_CONTENT_PATTERN =
  /^(?:tarefa|question[áa]rio|atividade|escolha|laborat[óo]rio de avalia[çc][ãa]o|prazo:\s*.+|atividade atribu[íi]da no microsoft teams.*|comunicado:\s*.+)$/i;

/**
 * Extrai o corpo exibível de uma postagem/atividade, removendo duplicações
 * exatas com o título e placeholders genéricos dos scrapers.
 */
export function getDisplayBody(
  item: Pick<FeedItem, "title" | "content">,
): string | null {
  const raw = (item.content ?? "").trim();
  if (!raw) return null;

  const titleNorm = (item.title ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const rawNorm = raw.replace(/\s+/g, " ").trim().toLowerCase();
  if (!rawNorm || rawNorm === titleNorm) return null;
  if (GENERIC_CONTENT_PATTERN.test(rawNorm)) return null;

  // Se o corpo começa repetindo exatamente o título na primeira linha, remove a linha redundante
  const lines = raw.split(/\r?\n/);
  if (
    lines.length > 1 &&
    lines[0].replace(/\s+/g, " ").trim().toLowerCase() === titleNorm
  ) {
    const rest = lines.slice(1).join("\n").trim();
    if (!rest) return null;
    return rest;
  }

  return raw;
}

// Prazo curto para o pill da direita; urgência manda na cor
const getDueStatus = (dueDateStr?: string) => {
  if (!dueDateStr) return null;
  const diffHours =
    (new Date(dueDateStr).getTime() - Date.now()) / (1000 * 60 * 60);
  if (diffHours < 0) return { label: "Encerrado", isUrgent: true };
  if (diffHours <= 24) return { label: "<24h", isUrgent: true };
  if (diffHours <= 48) return { label: "2 dias", isUrgent: false };
  return { label: null, isUrgent: false };
};

/**
 * Lista do feed no formato edição (referência GitHub): sem cabeçalho de coluna,
 * linha gorda de duas alturas — título em cima, meta inline embaixo. Clareza vem
 * dos rótulos ("Enviado em…", "Entrega…"), não de colunas. Ações no menu ⋯.
 * No modo Selecionar: checkbox azul à esquerda (azul = selecionado, verde =
 * concluído — uma cor por significado); a linha inteira alterna a seleção e
 * os controles internos (check de conclusão, menu ⋯) não propagam o clique.
 */
export const FeedList: React.FC<FeedListProps> = ({
  items,
  showDiscipline = true,
  disciplines = [],
  onToggleComplete,
  onArchive,
  onRestore,
  selectionMode = false,
  selectedIds,
  onToggleSelect,
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Nome oficial da disciplina (SIGAA) por nome de turma associada (SIGAA ou Aprender 3)
  const disciplineNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of disciplines) {
      if (d.sigaaCourse) map.set(d.sigaaCourse.name, d.name);
      map.set(d.name, d.name);
      for (const ac of d.aprenderCourses) map.set(ac.name, d.name);
      for (const tc of d.teamsCourses ?? []) map.set(tc.name, d.name);
    }
    return map;
  }, [disciplines]);

  return (
    <ul role="list" className="divide-y-2 divide-black/10">
      {items.map((item) => {
        const isAssignment = item.itemType === "assignment";
        const dueStatus = isAssignment ? getDueStatus(item.dueDate) : null;
        const platformLabel = PLATFORM_LABELS[item.platform] ?? item.platform;
        const titleTone = item.isCompleted
          ? "text-neutral-600 line-through"
          : item.isArchived
            ? "text-neutral-500"
            : "text-black";
        // Concluído esmaece as badges da linha — a linha inteira lê "done"
        const completedFade = item.isCompleted ? " opacity-50" : "";
        const TypeIcon = isAssignment ? ClipboardList : FileText;
        const disciplineLabel =
          disciplineNames.get(item.courseName) ||
          item.courseName ||
          item.courseCode;
        const isSelected = Boolean(selectedIds?.has(item.id));
        const displayBody = getDisplayBody(item);
        const isExpanded = expandedIds.has(item.id);
        const canExpand = !selectionMode && Boolean(displayBody);

        return (
          <li
            key={item.id}
            onClick={
              selectionMode && onToggleSelect
                ? (e) => onToggleSelect(item.id, e.shiftKey)
                : canExpand
                  ? () => {
                      if (window.getSelection()?.toString()) return;
                      toggleExpand(item.id);
                    }
                  : undefined
            }
            className={`cv-row flex items-start gap-3 px-4 md:px-5 py-4 transition-colors duration-150 ${
              isSelected
                ? "bg-pastel-blue"
                : item.isCompleted
                  ? "bg-neutral-100/80 hover:bg-neutral-200/70"
                  : item.isArchived
                    ? "bg-neutral-50/70 hover:bg-neutral-100/70"
                    : "hover:bg-neutral-50"
            } ${selectionMode || canExpand ? "cursor-pointer" : ""}`}
          >
            {/* Checkbox de seleção (modo Selecionar): azul quando marcado — verde segue sendo só de conclusão */}
            {selectionMode && onToggleSelect ? (
              <Checkbox
                checked={isSelected}
                aria-label={`Selecionar item: ${item.title}`}
                title={`Selecionar item: ${item.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSelect(item.id, e.shiftKey);
                }}
                className="mt-0.5 data-checked:bg-neo-blue data-checked:text-white hover:bg-neutral-100"
              />
            ) : null}

            {/* Conclusão (tarefas) ou ícone de tipo (avisos). Em modo Selecionar
                o slot some: só o checkbox de seleção ocupa a linha. */}
            {!selectionMode ? (
              isAssignment && onToggleComplete ? (
                <Checkbox
                  checked={item.isCompleted}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleComplete(item.id, item.isCompleted);
                  }}
                  title={
                    item.isCompleted
                      ? "Marcar como não concluído"
                      : "Marcar como concluído"
                  }
                  aria-label={
                    item.isCompleted
                      ? "Marcar como não concluído"
                      : "Marcar como concluído"
                  }
                  className="mt-0.5 data-checked:bg-neo-green data-checked:text-ink hover:bg-neutral-100"
                />
              ) : (
                <TypeIcon
                  className="mt-0.5 w-4 h-4 stroke-[2.5] shrink-0 text-neutral-700"
                  aria-hidden
                />
              )
            ) : null}

            {/* Título + corpo + meta */}
            <div className="min-w-0 flex-1">
              <span
                title={item.title}
                className={`block line-clamp-2 leading-snug sm:line-clamp-none sm:truncate text-sm font-bold ${titleTone}`}
              >
                {item.title}
              </span>

              {displayBody ? (
                <p
                  className={`mt-1 text-xs font-medium leading-relaxed break-words [overflow-wrap:anywhere] ${
                    item.isCompleted || item.isArchived
                      ? "text-neutral-500"
                      : isExpanded
                        ? "text-neutral-800"
                        : "text-neutral-700"
                  } ${isExpanded ? "whitespace-pre-line" : "line-clamp-2"}`}
                >
                  {displayBody}
                </p>
              ) : null}

              <div className="mt-1.5 flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 min-w-0 text-[11px] font-semibold text-neutral-500">
                <Badge variant={item.platform} size="sm" className={`shrink-0${completedFade}`}>
                  {platformLabel}
                </Badge>
                {showDiscipline && disciplineLabel ? (
                  <Badge
                    variant="neutral"
                    size="sm"
                    title={item.courseName}
                    className={`min-w-0 max-w-[180px] bg-neutral-200 dark:bg-neutral-300${completedFade}`}
                  >
                    <span className="truncate">{disciplineLabel}</span>
                  </Badge>
                ) : null}
                {isExpanded && item.author ? (
                  <span className="truncate whitespace-nowrap text-neutral-600">
                    {item.author} ·
                  </span>
                ) : null}
                <span className="truncate whitespace-nowrap">
                  Enviado em {formatDate(item.createdAt)}
                </span>
                {item.dueDate ? (
                  <span className="truncate whitespace-nowrap">
                    · Entrega {formatDate(item.dueDate)}
                  </span>
                ) : null}
              </div>
            </div>

            {/* Prazo: badge na coluna direita; a data completa vive na meta linha ("Entrega…") */}
            {dueStatus?.label ? (
              <div className="hidden shrink-0 sm:flex pt-0.5">
                <Badge
                  variant={dueStatus.isUrgent ? "urgent" : "yellow"}
                  size="sm"
                  className={`shrink-0${completedFade}`}
                >
                  {dueStatus.label}
                </Badge>
              </div>
            ) : null}

            {/* Indicador discreto de expansão quando há corpo (apenas desktop para não roubar largura no mobile) */}
            {canExpand ? (
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-label={isExpanded ? "Recolher mensagem" : "Expandir mensagem"}
                title={isExpanded ? "Recolher mensagem" : "Expandir mensagem"}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(item.id);
                }}
                className="hidden sm:inline-flex h-8 w-8 rounded-lg items-center justify-center text-neutral-500 hover:text-black hover:bg-black/5 transition-colors shrink-0 cursor-pointer"
              >
                {isExpanded ? (
                  <ChevronUp className="w-4 h-4 stroke-[2.5]" />
                ) : (
                  <ChevronDown className="w-4 h-4 stroke-[2.5]" />
                )}
              </button>
            ) : null}

            {/* Ações */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Ações para: ${item.title}`}
                    onClick={(e) => e.stopPropagation()}
                    className="h-8 w-8 rounded-lg text-neutral-600 hover:text-black shrink-0"
                  />
                }
              >
                <MoreHorizontal className="w-4 h-4 stroke-[2.5]" />
              </DropdownMenuTrigger>
              <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
                {item.externalUrl ? (
                  <DropdownMenuItem
                    onClick={() => openExternalUrl(item.externalUrl!)}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Abrir no {platformLabel}</span>
                  </DropdownMenuItem>
                ) : null}
                {isAssignment && onToggleComplete ? (
                  <DropdownMenuItem
                    onClick={() => onToggleComplete(item.id, item.isCompleted)}
                  >
                    {item.isCompleted ? (
                      <>
                        <Circle className="w-3.5 h-3.5" />
                        <span>Marcar como não concluído</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>Marcar como concluído</span>
                      </>
                    )}
                  </DropdownMenuItem>
                ) : null}
                {item.externalUrl || (isAssignment && onToggleComplete) ? (
                  <DropdownMenuSeparator />
                ) : null}
                {item.isArchived ? (
                  onRestore ? (
                    <DropdownMenuItem onClick={() => onRestore(item.id)}>
                      <ArchiveRestore className="w-3.5 h-3.5" />
                      <span>Desarquivar</span>
                    </DropdownMenuItem>
                  ) : null
                ) : onArchive ? (
                  <DropdownMenuItem onClick={() => onArchive(item.id)}>
                    <Archive className="w-3.5 h-3.5" />
                    <span>Arquivar</span>
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        );
      })}
    </ul>
  );
};
