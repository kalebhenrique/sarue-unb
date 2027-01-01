import React, { useMemo, useState } from "react";
import { Layers, Pencil, Plus, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  toast,
} from "@/components/ui";
import {
  isDisciplineDiscontinued,
  type CurriculumDiscipline,
  type CurriculumElectiveGroup,
} from "@/core";
import {
  formatElectiveGroupName,
  getElectiveGroupColor,
} from "./elective-group-colors";

export interface EditorCatalogItem {
  code: string;
  name: string;
  hours?: number;
  prerequisites?: string[];
  prerequisitesRaw?: string;
  equivalences?: string[];
  equivalencesRaw?: string;
  lastOffered?: string;
}

export interface CurriculumElectiveGroupsEditorProps {
  groups: CurriculumElectiveGroup[];
  createdYear?: string;
  hasOfferHistory: boolean;
  defaultActiveSemester: string;
  onChange: (nextGroups: CurriculumElectiveGroup[]) => void;
  renderCatalogPicker: (
    value: string | null,
    onPick: (item: EditorCatalogItem) => void,
  ) => React.ReactNode;
}

interface GroupFormState {
  name: string;
  minHours: string;
}

interface GroupDisciplineFormState {
  code: string;
  name: string;
  hours: string;
  prerequisites: string;
  equivalences: string;
  lastOffered?: string;
}

const EMPTY_GROUP_FORM: GroupFormState = {
  name: "",
  minHours: "60",
};

const EMPTY_DISC_FORM: GroupDisciplineFormState = {
  code: "",
  name: "",
  hours: "60",
  prerequisites: "",
  equivalences: "",
};

const normalizeCode = (s: string) => s.toUpperCase().trim();

const parseCodes = (input: string): string[] => {
  if (!input) return [];
  const matches = input.match(/[A-Z]{2,5}\d{3,4}/gi);
  if (matches) {
    return Array.from(new Set(matches.map((c) => c.toUpperCase())));
  }
  return input
    .split(/[,;\s]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
};

const recalcTotalHours = (disciplines: CurriculumDiscipline[]): number =>
  disciplines.reduce((acc, d) => acc + (d.workloadHours || 60), 0);

const FieldLabel: React.FC<{ children: React.ReactNode; htmlFor?: string }> = ({
  children,
  htmlFor,
}) => (
  <label
    htmlFor={htmlFor}
    className="text-[11px] font-black uppercase tracking-wider text-neutral-600 block mb-1"
  >
    {children}
  </label>
);

export const CurriculumElectiveGroupsEditor: React.FC<
  CurriculumElectiveGroupsEditorProps
> = ({
  groups,
  createdYear,
  hasOfferHistory,
  defaultActiveSemester,
  onChange,
  renderCatalogPicker,
}) => {
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [editingGroupIdx, setEditingGroupIdx] = useState<number | null>(null);
  const [groupForm, setGroupForm] = useState<GroupFormState>(EMPTY_GROUP_FORM);

  const [discDialogGroupIdx, setDiscDialogGroupIdx] = useState<number | null>(
    null,
  );
  const [editingDiscCode, setEditingDiscCode] = useState<string | null>(null);
  const [discForm, setDiscForm] =
    useState<GroupDisciplineFormState>(EMPTY_DISC_FORM);
  const [pickedLabel, setPickedLabel] = useState<string | null>(null);

  type ConfirmRemove =
    | { kind: "group"; groupIdx: number; label: string }
    | { kind: "disc"; groupIdx: number; code: string; name: string };
  const [confirmRemove, setConfirmRemove] = useState<ConfirmRemove | null>(
    null,
  );

  const orderedGroups = useMemo(
    () =>
      groups
        .map((group, originalIndex) => ({
          group,
          originalIndex,
          displayName: formatElectiveGroupName(group.name),
        }))
        .sort((a, b) =>
          a.displayName.localeCompare(b.displayName, "pt-BR", {
            numeric: true,
            sensitivity: "base",
          }),
        ),
    [groups],
  );

  const openAddGroup = () => {
    setEditingGroupIdx(null);
    setGroupForm(EMPTY_GROUP_FORM);
    setGroupDialogOpen(true);
  };

  const openEditGroup = (originalIndex: number) => {
    const target = groups[originalIndex];
    if (!target) return;
    setEditingGroupIdx(originalIndex);
    setGroupForm({
      name: formatElectiveGroupName(target.name),
      minHours: String(target.minHours ?? 0),
    });
    setGroupDialogOpen(true);
  };

  const closeGroupDialog = () => {
    setGroupDialogOpen(false);
    setEditingGroupIdx(null);
    setGroupForm(EMPTY_GROUP_FORM);
  };

  const handleSaveGroup = (e: React.FormEvent) => {
    e.preventDefault();
    const name = groupForm.name.trim();
    if (!name) {
      toast.add({
        title: "Nome obrigatório",
        description: "Informe o nome da cadeia seletiva.",
        type: "warning",
      });
      return;
    }

    const parsedMin = Math.max(0, parseInt(groupForm.minHours, 10) || 0);
    const next = [...groups];

    if (editingGroupIdx !== null && next[editingGroupIdx]) {
      const current = next[editingGroupIdx];
      next[editingGroupIdx] = {
        ...current,
        name,
        minHours: parsedMin,
      };
      onChange(next);
      toast.add({
        title: "Cadeia atualizada",
        description: `${name} foi atualizada no rascunho.`,
        type: "info",
        timeout: 2000,
      });
    } else {
      next.push({
        name,
        minHours: parsedMin,
        totalHours: 0,
        disciplines: [],
      });
      onChange(next);
      toast.add({
        title: "Cadeia criada",
        description: `${name} foi adicionada ao rascunho.`,
        type: "success",
        timeout: 2000,
      });
    }

    closeGroupDialog();
  };

  const openAddDiscipline = (groupIdx: number) => {
    setDiscDialogGroupIdx(groupIdx);
    setEditingDiscCode(null);
    setDiscForm(EMPTY_DISC_FORM);
    setPickedLabel(null);
  };

  const openEditDiscipline = (groupIdx: number, disc: CurriculumDiscipline) => {
    setDiscDialogGroupIdx(groupIdx);
    setEditingDiscCode(disc.code);
    setDiscForm({
      code: disc.code,
      name: disc.name,
      hours: String(disc.workloadHours ?? 60),
      prerequisites:
        disc.prerequisitesRaw ||
        (disc.prerequisites?.length ? disc.prerequisites.join(", ") : ""),
      equivalences:
        disc.equivalencesRaw ||
        (disc.equivalences?.length ? disc.equivalences.join(", ") : ""),
      lastOffered: disc.lastOffered,
    });
    setPickedLabel(null);
  };

  const closeDiscDialog = () => {
    setDiscDialogGroupIdx(null);
    setEditingDiscCode(null);
    setDiscForm(EMPTY_DISC_FORM);
    setPickedLabel(null);
  };

  const handlePickCatalog = (item: EditorCatalogItem) => {
    const prereqStr =
      item.prerequisitesRaw ||
      (item.prerequisites?.length ? item.prerequisites.join(", ") : "");
    const equivStr =
      item.equivalencesRaw ||
      (item.equivalences?.length ? item.equivalences.join(", ") : "");
    setDiscForm((prev) => ({
      ...prev,
      code: item.code,
      name: item.name,
      ...(item.hours ? { hours: String(item.hours) } : {}),
      prerequisites: prereqStr,
      equivalences: equivStr,
      lastOffered: defaultActiveSemester,
    }));
    setPickedLabel(`${item.code} — ${item.name}`);
  };

  const handleSaveDiscipline = (e: React.FormEvent) => {
    e.preventDefault();
    if (discDialogGroupIdx === null) return;
    const targetGroup = groups[discDialogGroupIdx];
    if (!targetGroup) return;

    const code = normalizeCode(discForm.code);
    const name = discForm.name.trim();
    if (!code || !name) {
      toast.add({
        title: "Campos obrigatórios",
        description: "Preencha o código e o nome da disciplina.",
        type: "warning",
      });
      return;
    }

    const existingInGroup = targetGroup.disciplines.find(
      (d) => d.code === code,
    );
    if (existingInGroup && editingDiscCode !== code) {
      toast.add({
        title: "Disciplina já existe na cadeia",
        description: `${code} já faz parte de ${formatElectiveGroupName(targetGroup.name)}.`,
        type: "warning",
      });
      return;
    }

    const previousDisc = editingDiscCode
      ? targetGroup.disciplines.find((d) => d.code === editingDiscCode)
      : undefined;

    const prereqRaw = discForm.prerequisites.trim() || undefined;
    const equivRaw = discForm.equivalences.trim() || undefined;
    const nextDisc: CurriculumDiscipline = {
      code,
      name,
      workloadHours: parseInt(discForm.hours, 10) || 60,
      level: 0,
      nature: "Optativa",
      prerequisites: parseCodes(discForm.prerequisites),
      ...(prereqRaw ? { prerequisitesRaw: prereqRaw } : {}),
      corequisites: previousDisc?.corequisites,
      equivalences: parseCodes(discForm.equivalences),
      ...(equivRaw ? { equivalencesRaw: equivRaw } : {}),
      lastOffered:
        editingDiscCode && editingDiscCode === code
          ? previousDisc?.lastOffered
          : defaultActiveSemester,
    };

    const nextDisciplines = [...targetGroup.disciplines];
    if (editingDiscCode) {
      const idx = nextDisciplines.findIndex((d) => d.code === editingDiscCode);
      if (idx >= 0) nextDisciplines[idx] = nextDisc;
      else nextDisciplines.push(nextDisc);
    } else {
      nextDisciplines.push(nextDisc);
    }

    const nextGroups = [...groups];
    nextGroups[discDialogGroupIdx] = {
      ...targetGroup,
      disciplines: nextDisciplines,
      totalHours: recalcTotalHours(nextDisciplines),
    };
    onChange(nextGroups);
    toast.add({
      title: editingDiscCode
        ? "Disciplina atualizada"
        : "Disciplina adicionada à cadeia",
      description: `${code} em ${formatElectiveGroupName(targetGroup.name)}.`,
      type: editingDiscCode ? "info" : "success",
      timeout: 2000,
    });
    closeDiscDialog();
  };

  const applyConfirmRemove = () => {
    if (!confirmRemove) return;
    const current = confirmRemove;
    setConfirmRemove(null);

    if (current.kind === "group") {
      const next = groups.filter((_, idx) => idx !== current.groupIdx);
      onChange(next);
      toast.add({
        title: "Cadeia removida",
        description: `${current.label} saiu do rascunho.`,
        type: "info",
        timeout: 2000,
      });
      return;
    }

    const target = groups[current.groupIdx];
    if (!target) return;
    const nextDisciplines = target.disciplines.filter(
      (d) => d.code !== current.code,
    );
    const next = [...groups];
    next[current.groupIdx] = {
      ...target,
      disciplines: nextDisciplines,
      totalHours: recalcTotalHours(nextDisciplines),
    };
    onChange(next);
    toast.add({
      title: "Disciplina removida da cadeia",
      description: `${current.code} saiu de ${formatElectiveGroupName(target.name)}.`,
      type: "info",
      timeout: 2000,
    });
  };

  const activeGroupForDisc =
    discDialogGroupIdx !== null ? groups[discDialogGroupIdx] : null;

  return (
    <section className="space-y-4 pt-2" aria-label="Cadeias seletivas">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers
            className="w-4 h-4 text-black stroke-[2.5] shrink-0"
            aria-hidden
          />
          <h2 className="font-black text-sm uppercase tracking-wider text-black">
            Cadeias Seletivas
          </h2>
          <Badge variant="neutral" size="sm">
            {groups.length}
          </Badge>
        </div>

        <Button variant="outline" size="sm" onClick={openAddGroup}>
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Nova Cadeia</span>
        </Button>
      </div>

      {orderedGroups.length === 0 ? (
        <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-bold text-neutral-600">
            Nenhuma cadeia seletiva cadastrada nesta matriz.
          </p>
          <Button variant="outline" size="sm" onClick={openAddGroup}>
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Criar primeira cadeia</span>
          </Button>
        </Card>
      ) : (
        orderedGroups.map(({ group, originalIndex, displayName }, visualIdx) => {
          const markerColor = getElectiveGroupColor(visualIdx);
          return (
            <Card
              key={`chain-${originalIndex}-${group.name}`}
              className="p-0 overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-neutral-100 border-b-2 border-ink">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    aria-hidden
                    className="w-2.5 h-2.5 rounded-full border-[1.5px] border-ink shrink-0"
                    style={{ backgroundColor: markerColor }}
                  />
                  <span className="font-black text-xs uppercase tracking-wider text-black break-words">
                    {displayName}
                  </span>
                  <Badge variant="neutral" size="sm">
                    {group.disciplines.length}{" "}
                    {group.disciplines.length === 1
                      ? "disciplina"
                      : "disciplinas"}
                  </Badge>
                  {group.minHours > 0 ? (
                    <span className="text-[11px] font-bold text-neutral-600 tabular-nums">
                      {group.minHours}h mínimas
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openAddDiscipline(originalIndex)}
                    title="Adicionar disciplina nesta cadeia"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span className="hidden sm:inline">Disciplina</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => openEditGroup(originalIndex)}
                    title="Editar nome e carga mínima da cadeia"
                    aria-label={`Editar cadeia ${displayName}`}
                    className="w-8 h-8"
                  >
                    <Pencil className="w-3.5 h-3.5 stroke-[2.5]" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() =>
                      setConfirmRemove({
                        kind: "group",
                        groupIdx: originalIndex,
                        label: displayName,
                      })
                    }
                    title="Remover cadeia"
                    aria-label={`Remover cadeia ${displayName}`}
                    className="w-8 h-8 text-neo-danger hover:bg-pastel-red"
                  >
                    <Trash2 className="w-3.5 h-3.5 stroke-[2.5]" />
                  </Button>
                </div>
              </div>

              {group.disciplines.length === 0 ? (
                <div className="px-4 py-4 text-xs font-bold text-neutral-500">
                  Nenhuma disciplina nesta cadeia ainda.
                </div>
              ) : (
                <div className="divide-y divide-black/10">
                  {group.disciplines.map((disc) => {
                    const discontinued = isDisciplineDiscontinued(
                      disc.lastOffered,
                      createdYear,
                      hasOfferHistory,
                    );
                    return (
                      <div
                        key={disc.code}
                        className="flex items-start justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-neutral-50"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-xs font-black ${
                                discontinued ? "text-neutral-500" : "text-black"
                              }`}
                              title={`${disc.code} - ${disc.name}`}
                            >
                              {disc.code} - {disc.name}
                            </span>
                            <span className="text-[11px] font-bold text-neutral-500">
                              {disc.workloadHours}h
                            </span>
                            {discontinued ? (
                              <span className="text-[11px] font-semibold text-neutral-500">
                                • sem oferta recente (oculta no fluxograma)
                              </span>
                            ) : null}
                          </div>

                          {(disc.prerequisites?.length ?? 0) > 0 && (
                            <p className="text-[11px] font-bold text-neutral-600 mt-0.5">
                              Pré-requisitos:{" "}
                              <span className="font-mono">
                                {disc.prerequisites.join(", ")}
                              </span>
                            </p>
                          )}

                          {(disc.equivalences?.length ?? 0) > 0 && (
                            <p className="text-[11px] font-bold text-neutral-500 mt-0.5">
                              Equivalências:{" "}
                              <span className="font-mono">
                                {disc.equivalences.join(", ")}
                              </span>
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="outline"
                            size="icon"
                            onClick={() =>
                              openEditDiscipline(originalIndex, disc)
                            }
                            title="Editar disciplina na cadeia"
                            aria-label={`Editar ${disc.code}`}
                            className="w-8 h-8"
                          >
                            <Pencil className="w-3.5 h-3.5 stroke-[2.5]" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() =>
                              setConfirmRemove({
                                kind: "disc",
                                groupIdx: originalIndex,
                                code: disc.code,
                                name: disc.name,
                              })
                            }
                            title="Remover disciplina da cadeia"
                            aria-label={`Remover ${disc.code} da cadeia`}
                            className="w-8 h-8 text-neo-danger hover:bg-pastel-red"
                          >
                            <Trash2 className="w-3.5 h-3.5 stroke-[2.5]" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          );
        })
      )}

      {groupDialogOpen && (
        <Dialog
          open={groupDialogOpen}
          onOpenChange={(open) => !open && closeGroupDialog()}
        >
          <DialogContent showCloseButton={true} className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {editingGroupIdx !== null
                  ? "Editar Cadeia Seletiva"
                  : "Nova Cadeia Seletiva"}
              </DialogTitle>
              <DialogDescription>
                Defina o nome da cadeia e a carga horária mínima exigida.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSaveGroup} className="space-y-3 py-2">
              <div>
                <FieldLabel htmlFor="chain-name">Nome da Cadeia *</FieldLabel>
                <Input
                  id="chain-name"
                  value={groupForm.name}
                  onChange={(e) =>
                    setGroupForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="Ex: CADEIA 1 ou Eixo Complementar"
                  className="w-full font-bold"
                  required
                />
              </div>

              <div>
                <FieldLabel htmlFor="chain-min-hours">
                  Carga Horária Mínima (h)
                </FieldLabel>
                <Input
                  id="chain-min-hours"
                  type="number"
                  min={0}
                  step={15}
                  value={groupForm.minHours}
                  onChange={(e) =>
                    setGroupForm((prev) => ({
                      ...prev,
                      minHours: e.target.value,
                    }))
                  }
                  placeholder="60"
                  className="w-full font-bold"
                />
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  size="md"
                  type="button"
                  onClick={closeGroupDialog}
                  className="w-full md:w-auto"
                >
                  Cancelar
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  type="submit"
                  className="w-full md:w-auto"
                >
                  {editingGroupIdx !== null ? "Confirmar" : "Criar"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {discDialogGroupIdx !== null && activeGroupForDisc && (
        <Dialog
          open={discDialogGroupIdx !== null}
          onOpenChange={(open) => !open && closeDiscDialog()}
        >
          <DialogContent
            mobileFullscreen
            showCloseButton={true}
            className="md:max-w-lg min-w-0 box-border"
          >
            <DialogHeader className="w-full min-w-0 box-border">
              <DialogTitle>
                {editingDiscCode
                  ? "Editar Disciplina na Cadeia"
                  : "Adicionar Disciplina na Cadeia"}
              </DialogTitle>
              <DialogDescription>
                {formatElectiveGroupName(activeGroupForDisc.name)} — busque no
                catálogo da UnB ou preencha manualmente.
              </DialogDescription>
            </DialogHeader>

            <form
              onSubmit={handleSaveDiscipline}
              className="w-full min-w-0 box-border space-y-3 py-2"
            >
              <div className="w-full min-w-0 box-border pb-4 mb-1 border-b-2 border-ink/10">
                <FieldLabel>Preenchimento rápido — Catálogo da UnB</FieldLabel>
                {renderCatalogPicker(pickedLabel, handlePickCatalog)}
              </div>

              <div className="grid grid-cols-2 gap-3 w-full min-w-0 box-border">
                <div className="w-full min-w-0 box-border">
                  <FieldLabel htmlFor="chain-disc-code">Código *</FieldLabel>
                  <Input
                    id="chain-disc-code"
                    value={discForm.code}
                    onChange={(e) =>
                      setDiscForm((prev) => ({ ...prev, code: e.target.value }))
                    }
                    placeholder="Ex: ENE0058"
                    className="w-full min-w-0 box-border font-mono font-bold uppercase"
                    required
                  />
                </div>

                <div className="w-full min-w-0 box-border">
                  <FieldLabel htmlFor="chain-disc-hours">
                    Carga Horária
                  </FieldLabel>
                  <Input
                    id="chain-disc-hours"
                    type="number"
                    value={discForm.hours}
                    onChange={(e) =>
                      setDiscForm((prev) => ({
                        ...prev,
                        hours: e.target.value,
                      }))
                    }
                    placeholder="60"
                    className="w-full min-w-0 box-border font-bold"
                  />
                </div>
              </div>

              <div className="w-full min-w-0 box-border">
                <FieldLabel htmlFor="chain-disc-name">
                  Nome da Disciplina *
                </FieldLabel>
                <Input
                  id="chain-disc-name"
                  value={discForm.name}
                  onChange={(e) =>
                    setDiscForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="Nome completo da disciplina"
                  className="w-full min-w-0 box-border font-bold"
                  required
                />
              </div>

              <div className="w-full min-w-0 box-border">
                <FieldLabel htmlFor="chain-disc-prereqs">
                  Pré-requisitos (opcional)
                </FieldLabel>
                <Input
                  id="chain-disc-prereqs"
                  value={discForm.prerequisites}
                  onChange={(e) =>
                    setDiscForm((prev) => ({
                      ...prev,
                      prerequisites: e.target.value,
                    }))
                  }
                  placeholder="Ex: ENE0039 E ENE0040"
                  className="w-full min-w-0 box-border font-mono font-bold uppercase"
                />
              </div>

              <div className="w-full min-w-0 box-border">
                <FieldLabel htmlFor="chain-disc-equivs">
                  Equivalências (opcional)
                </FieldLabel>
                <Input
                  id="chain-disc-equivs"
                  value={discForm.equivalences}
                  onChange={(e) =>
                    setDiscForm((prev) => ({
                      ...prev,
                      equivalences: e.target.value,
                    }))
                  }
                  placeholder="Ex: ENE0440 OU ENE0057"
                  className="w-full min-w-0 box-border font-mono font-bold uppercase"
                />
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  size="md"
                  type="button"
                  onClick={closeDiscDialog}
                  className="w-full md:w-auto"
                >
                  Cancelar
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  type="submit"
                  className="w-full md:w-auto"
                >
                  {editingDiscCode ? "Confirmar" : "Adicionar"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {confirmRemove && (
        <Dialog
          open={confirmRemove !== null}
          onOpenChange={(open) => !open && setConfirmRemove(null)}
        >
          <DialogContent showCloseButton={true} className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {confirmRemove.kind === "group"
                  ? `Remover ${confirmRemove.label}?`
                  : `Remover ${confirmRemove.code} da cadeia?`}
              </DialogTitle>
              <DialogDescription>
                {confirmRemove.kind === "group"
                  ? "A cadeia seletiva inteira sai do rascunho até você salvar (ou restaurar a matriz oficial)."
                  : `“${confirmRemove.name}” sai desta cadeia seletiva no rascunho.`}
              </DialogDescription>
            </DialogHeader>

            <DialogFooter>
              <Button
                variant="outline"
                size="md"
                onClick={() => setConfirmRemove(null)}
              >
                Cancelar
              </Button>
              <Button variant="destructive" size="md" onClick={applyConfirmRemove}>
                Remover
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
};
