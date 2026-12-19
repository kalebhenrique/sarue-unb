import React, { useMemo, useState } from "react";
import { FeedList } from "../components/feed/FeedList";
import { FeedListSkeleton } from "../components/feed/FeedListSkeleton";
import { FeedToolbar } from "../components/feed/FeedToolbar";
import { FeedDeleteDialog } from "../components/feed/FeedDeleteDialog";
import {
  SemesterOverviewCard,
  useIsDecemberRecess,
} from "../components/dashboard/SemesterOverviewCard";
import {
  getDefaultAcademicSemester,
  resolveFeedItemSemester,
  semesterOrdinal,
} from "@/core";
import { useFeed } from "../hooks/useFeed";
import { useFeedSelection } from "../hooks/useFeedSelection";
import {
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  HeaderIconButton,
  Pagination,
  PageContainer,
  PageHeader,
  toast,
  EmptyState,
} from "@/components/ui";
import {
  Archive,
  CheckSquare,
  Download,
  Home,
  MoreVertical,
} from "lucide-react";
import { useAppUpdater } from "../hooks/useAppUpdater";
import { AppUpdateDialog } from "../components/settings/AppUpdaterCard";
import { ScrollToTopFab } from "@/components/evaluations";

export const DashboardScreen: React.FC = () => {
  const {
    items,
    disciplines,
    isLoading,
    hasLoadedOnce,
    totalItems,
    selectedPlatform,
    setSelectedPlatform,
    selectedType,
    setSelectedType,
    searchQuery,
    setSearchQuery,
    showArchived,
    setShowArchived,
    toggleTaskCompleted,
    archiveFeedItem,
    completeTasksBatch,
    archiveItemsBatch,
    deleteFeedItem,
    deleteItemsBatch,
  } = useFeed();

  const currentSemester = useMemo(
    () => disciplines[0]?.semester || getDefaultAcademicSemester().semester,
    [disciplines],
  );
  const isDecemberRecess = useIsDecemberRecess();

  const PAGE_SIZE = 25;
  const { hasUpdateAvailable, updateInfo } = useAppUpdater();
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
  const filterKey = `${selectedPlatform}|${selectedType}|${searchQuery}|${showArchived}`;
  const [page, setPage] = useState(1);
  const [lastFilterKey, setLastFilterKey] = useState(filterKey);
  if (filterKey !== lastFilterKey) {
    setLastFilterKey(filterKey);
    setPage(1);
  }
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageItems = items.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const isInitialLoad = isLoading && !hasLoadedOnce;

  // Modo Selecionar (lote): vive por página — trocar filtro/página derruba o modo (resetKey)
  const pageIds = useMemo(() => pageItems.map((i) => i.id), [pageItems]);
  const selection = useFeedSelection(pageIds, `${filterKey}|${safePage}`);
  const { isSelecting, selectedIds } = selection;
  const selectedItems = useMemo(
    () => pageItems.filter((i) => selectedIds.has(i.id)),
    [pageItems, selectedIds],
  );
  const selectedCount = selectedItems.length;
  const selectedTaskCount = selectedItems.filter(
    (i) => i.itemType === "assignment",
  ).length;
  const selectedDeletableIds = useMemo(() => {
    const currentOrd = semesterOrdinal(currentSemester) ?? 0;
    return selectedItems
      .filter((i) => {
        if (!i.isArchived) return false;
        const sem = resolveFeedItemSemester(i, disciplines);
        return Boolean(sem && (semesterOrdinal(sem) ?? 0) < currentOrd);
      })
      .map((i) => i.id);
  }, [selectedItems, disciplines, currentSemester]);

  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [pendingDeleteTitle, setPendingDeleteTitle] = useState<string | undefined>();
  const [isDeletingItems, setIsDeletingItems] = useState(false);

  const allSelected =
    pageItems.length > 0 && pageItems.every((i) => selectedIds.has(i.id));

  const handleBatchComplete = async () => {
    const ids = selectedItems
      .filter((i) => i.itemType === "assignment")
      .map((i) => i.id);
    if (ids.length === 0) return;
    await completeTasksBatch(ids);
    const n = ids.length;
    toast.add({
      title: n === 1 ? "Tarefa concluída" : `${n} tarefas concluídas`,
      description:
        n === 1
          ? "A tarefa foi marcada como concluída."
          : "As tarefas foram marcadas como concluídas.",
      type: "success",
      timeout: 4000,
    });
  };

  const handleBatchArchive = async () => {
    const ids = selectedItems.map((i) => i.id);
    if (ids.length === 0) return;
    await archiveItemsBatch(ids, true);
    const n = ids.length;
    toast.add({
      title: n === 1 ? "Item arquivado" : `${n} itens arquivados`,
      description:
        n === 1
          ? "O item foi movido para os Arquivados."
          : "Os itens foram movidos para os Arquivados.",
      type: "info",
      timeout: 5000,
    });
    selection.clear();
  };

  const handleBatchRestore = async () => {
    const ids = selectedItems.map((i) => i.id);
    if (ids.length === 0) return;
    await archiveItemsBatch(ids, false);
    const n = ids.length;
    toast.add({
      title: n === 1 ? "Item desarquivado" : `${n} itens desarquivados`,
      description:
        n === 1
          ? "O item retornou ao seu feed ativo."
          : "Os itens retornaram ao feed ativo.",
      type: "success",
      timeout: 4000,
    });
    selection.clear();
  };

  const handleRequestDelete = (id: string) => {
    const target = items.find((i) => i.id === id);
    setPendingDeleteIds([id]);
    setPendingDeleteTitle(target?.title);
  };

  const handleRequestBatchDelete = () => {
    if (selectedDeletableIds.length === 0) return;
    setPendingDeleteIds(selectedDeletableIds);
    setPendingDeleteTitle(
      selectedDeletableIds.length === 1
        ? items.find((i) => i.id === selectedDeletableIds[0])?.title
        : undefined,
    );
  };

  const handleConfirmDelete = async () => {
    if (pendingDeleteIds.length === 0 || isDeletingItems) return;
    setIsDeletingItems(true);
    try {
      if (pendingDeleteIds.length === 1) {
        await deleteFeedItem(pendingDeleteIds[0]);
      } else {
        await deleteItemsBatch(pendingDeleteIds);
      }
      const n = pendingDeleteIds.length;
      toast.add({
        title: n === 1 ? "Item apagado" : `${n} itens apagados`,
        description:
          n === 1
            ? "O item foi apagado permanentemente."
            : "Os itens selecionados foram apagados permanentemente.",
        type: "info",
        timeout: 4000,
      });
      setPendingDeleteIds([]);
      setPendingDeleteTitle(undefined);
      selection.clear();
    } finally {
      setIsDeletingItems(false);
    }
  };

  const handleArchive = async (id: string) => {
    await archiveFeedItem(id, true);
    toast.add({
      title: "Item arquivado",
      description: "O item foi movido para os Arquivados.",
      type: "info",
      timeout: 5000,
    });
  };

  const handleRestore = async (id: string) => {
    await archiveFeedItem(id, false);
    toast.add({
      title: "Item desarquivado",
      description: "O item retornou ao seu feed ativo.",
      type: "success",
      timeout: 4000,
    });
  };

  const resultLabel = `${totalItems} ${totalItems === 1 ? "resultado" : "resultados"}`;
  const hasActiveFilters =
    selectedPlatform !== "all" ||
    selectedType !== "all" ||
    searchQuery.trim().length > 0;

  return (
    <PageContainer>
      {/* Título Padronizado da Página com marca no mobile e contagem de resultados */}
      <PageHeader
        icon={Home}
        title={
          <>
            <span className="inline-flex items-center gap-2.5 md:hidden">
              <span className="w-10 h-10 border-2 border-ink rounded-xl overflow-hidden shadow-neo-sm flex items-center justify-center bg-paper shrink-0">
                <img
                  src={
                    isDecemberRecess
                      ? "/sarue-logo-santa.png"
                      : "/sarue-logo.png"
                  }
                  alt="Saruê UnB"
                  className="w-full h-full object-cover select-none pointer-events-none"
                />
              </span>
              <span className="font-extrabold text-base tracking-tight whitespace-nowrap text-black">
                Saruê <span className="text-unb-blue">UnB</span>
              </span>
            </span>
            <span className="hidden md:inline">Início</span>
          </>
        }
        count={hasLoadedOnce ? totalItems : null}
        subtitle={hasLoadedOnce ? `(${resultLabel})` : null}
        mobileActions={
          <>
            {hasUpdateAvailable ? (
              <HeaderIconButton
                aria-label={
                  updateInfo?.version
                    ? `Nova atualização ${updateInfo.version} disponível`
                    : "Nova atualização disponível"
                }
                title={
                  updateInfo?.version
                    ? `Nova atualização ${updateInfo.version} disponível`
                    : "Nova atualização disponível"
                }
                onClick={() => setUpdateDialogOpen(true)}
              >
                <Download className="w-4 h-4 stroke-[2.5]" />
              </HeaderIconButton>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <HeaderIconButton
                    aria-label="Mais ações"
                    hasActiveIndicator={showArchived || isSelecting}
                  >
                    <MoreVertical className="w-4 h-4 stroke-[2.5]" />
                  </HeaderIconButton>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => setShowArchived(!showArchived)}
                >
                  <Archive className="w-4 h-4 stroke-[2.5]" />
                  {showArchived ? "Ver itens ativos" : "Arquivados"}
                </DropdownMenuItem>
                {items.length > 0 ? (
                  <DropdownMenuItem
                    onClick={isSelecting ? selection.exit : selection.enter}
                  >
                    <CheckSquare className="w-4 h-4 stroke-[2.5]" />
                    {isSelecting ? "Sair da seleção" : "Selecionar itens"}
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {/* Countdown do semestre e próximos eventos */}
      <SemesterOverviewCard />

      {/* Barra de Filtros e Busca (card próprio; expande para baixo no modo Selecionar) */}
      <FeedToolbar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Buscar por disciplina, título da tarefa, aviso ou professor..."
        searchAriaLabel="Buscar no feed"
        showPlatformFilter
        platformValue={selectedPlatform}
        onPlatformChange={setSelectedPlatform}
        categoryValue={selectedType}
        onCategoryChange={setSelectedType}
        hasActiveFilters={
          Boolean(searchQuery) ||
          selectedType !== "all" ||
          selectedPlatform !== "all"
        }
        onClearFilters={() => {
          setSearchQuery("");
          setSelectedType("all");
          setSelectedPlatform("all");
        }}
        showArchived={showArchived}
        onToggleArchived={() => setShowArchived(!showArchived)}
        selectionMode={isSelecting}
        selectedCount={selectedCount}
        selectedTaskCount={selectedTaskCount}
        allSelected={allSelected}
        canSelect={items.length > 0}
        onEnterSelection={selection.enter}
        onExitSelection={selection.exit}
        onToggleAllSelection={selection.toggleAll}
        onBatchComplete={handleBatchComplete}
        onBatchArchive={handleBatchArchive}
        onBatchRestore={handleBatchRestore}
        onBatchDelete={handleRequestBatchDelete}
        selectedDeletableCount={selectedDeletableIds.length}
      />

      <FeedDeleteDialog
        open={pendingDeleteIds.length > 0}
        onOpenChange={(open) => {
          if (!open && !isDeletingItems) {
            setPendingDeleteIds([]);
            setPendingDeleteTitle(undefined);
          }
        }}
        count={pendingDeleteIds.length}
        itemTitle={pendingDeleteTitle}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeletingItems}
      />

      <AppUpdateDialog
        open={updateDialogOpen}
        onOpenChange={setUpdateDialogOpen}
      />

      {/* Lista do Feed Cronológico */}
      {isInitialLoad ? (
        <Card
          className="p-0 overflow-hidden"
          role="status"
          aria-busy="true"
          aria-live="polite"
        >
          <span className="sr-only">Carregando feed acadêmico...</span>
          <FeedListSkeleton />
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          title={
            showArchived
              ? "Nenhum item arquivado encontrado"
              : "Nenhum item encontrado"
          }
          description={
            showArchived
              ? "Você ainda não arquivou nenhum aviso ou tarefa."
              : 'Não há avisos ou tarefas correspondentes aos filtros selecionados. Clique em "Sincronizar" na barra lateral para atualizar os portais.'
          }
        />
      ) : (
        <div className={isSelecting ? "space-y-4 pb-40 md:pb-0" : "space-y-4"}>
          <Card className="p-0 overflow-hidden">
            {/* Contador do filtro: some quando não há filtro ativo */}
            {hasActiveFilters ? (
              <div className="border-b-2 border-black/10 bg-canvas px-4 py-2 text-xs font-bold text-neutral-600 md:px-5">
                {items.length} de {totalItems}{" "}
                {items.length === 1 ? "resultado" : "resultados"}
              </div>
            ) : null}
            <FeedList
              items={pageItems}
              disciplines={disciplines}
              currentSemester={currentSemester}
              onToggleComplete={toggleTaskCompleted}
              onArchive={handleArchive}
              onRestore={handleRestore}
              onDelete={handleRequestDelete}
              selectionMode={isSelecting}
              selectedIds={selectedIds}
              onToggleSelect={selection.handleToggleSelect}
            />
          </Card>

          <Pagination
            page={safePage}
            pageCount={pageCount}
            onPageChange={setPage}
          />
        </div>
      )}

      <ScrollToTopFab />
    </PageContainer>
  );
};
