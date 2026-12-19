import React, { useState, useMemo } from "react";
import type { Course, Discipline } from "@/core";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Link2, EyeOff, BookOpen } from "lucide-react";

const OTHERS_VALUE = "__others__";

export interface UnmatchedCourseDialogProps {
  course: Course | null;
  disciplines: Discipline[];
  isOpen: boolean;
  /** Total de turmas externas pendentes de associação (exibe contador quando > 1). */
  pendingTotal?: number;
  onAssociate: (aprenderCourseId: string, sigaaCourseId: string) => void;
  onIgnore: (aprenderCourseId: string) => void;
  onClose: () => void;
}

export const UnmatchedCourseDialog: React.FC<UnmatchedCourseDialogProps> = ({
  course,
  disciplines,
  isOpen,
  pendingTotal = 1,
  onAssociate,
  onIgnore,
  onClose,
}) => {
  const [selectedDisciplineId, setSelectedDisciplineId] = useState<string>(
    () => disciplines[0]?.id ?? OTHERS_VALUE,
  );
  const [prevCourseId, setPrevCourseId] = useState<string | undefined>(course?.id);
  if (course?.id !== prevCourseId) {
    setPrevCourseId(course?.id);
    setSelectedDisciplineId(disciplines[0]?.id ?? OTHERS_VALUE);
  }

  const selectedLabel = useMemo(() => {
    if (selectedDisciplineId === OTHERS_VALUE) {
      return "Outros (monitorias, projetos e equipes)";
    }
    const found = disciplines.find((d) => d.id === selectedDisciplineId);
    if (!found) return "Selecione uma disciplina";
    return found.code && found.code !== found.name
      ? `${found.code} - ${found.name}`
      : found.name;
  }, [disciplines, selectedDisciplineId]);

  if (!course) return null;

  const platformName =
    course.platform === "teams" ? "Microsoft Teams" : "Aprender 3";
  const platformShort = course.platform === "teams" ? "Teams" : "Aprender 3";

  const handleAssociate = () => {
    if (!selectedDisciplineId) return;
    onAssociate(course.id, selectedDisciplineId);
  };

  const handleIgnore = () => {
    onIgnore(course.id);
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent mobileFullscreen showCloseButton={true} className="sm:max-w-lg">
        <DialogHeader className="md:pr-10">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-neo-yellow border-2 border-ink flex items-center justify-center text-ink shrink-0">
              <Link2 className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle>Associar turma externa</DialogTitle>
                {pendingTotal > 1 ? (
                  <Badge variant="yellow" size="sm">
                    {pendingTotal} pendentes
                  </Badge>
                ) : null}
              </div>
            </div>
          </div>
          <DialogDescription>
            Esta turma do {platformName} não foi vinculada automaticamente a
            nenhuma disciplina do seu semestre no SIGAA.
          </DialogDescription>
        </DialogHeader>

        {/* Card de destaque da turma externa (bg-paper sobre bg-canvas do Dialog, sem sombra) */}
        <div className="bg-paper border-2 border-ink rounded-lg p-4 space-y-2">
          <div>
            <Badge variant={course.platform}>{platformShort}</Badge>
          </div>
          <p className="text-sm font-black text-black leading-snug">
            {course.name}
          </p>
          {course.code && course.code !== course.name ? (
            <p className="text-xs font-medium text-neutral-600 truncate">
              {course.code}
            </p>
          ) : null}
        </div>

        {/* Seleção de disciplina destino ou Outros */}
        <div className="space-y-1.5">
          <label
            htmlFor="discipline-select"
            className="text-xs font-black uppercase tracking-wider text-neutral-700 flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5 stroke-[2.5] text-blue-ink shrink-0" />
            <span>Associar à disciplina</span>
          </label>
          <Select
            value={selectedDisciplineId}
            onValueChange={(value) => {
              if (value) setSelectedDisciplineId(String(value));
            }}
          >
            <SelectTrigger id="discipline-select" className="h-12 md:h-10 bg-paper">
              <SelectValue>{selectedLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent
              sheetTitle="Associar disciplina"
              sheetIcon={
                <BookOpen className="w-4 h-4 stroke-[2.5] text-neo-blue shrink-0" />
              }
            >
              {disciplines.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.code && d.code !== d.name
                    ? `${d.code} - ${d.name}`
                    : d.name}
                </SelectItem>
              ))}
              {disciplines.length > 0 ? <SelectSeparator /> : null}
              <SelectItem value={OTHERS_VALUE}>
                Outros (monitorias, projetos e equipes)
              </SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs font-medium text-neutral-600 leading-relaxed">
            {selectedDisciplineId === OTHERS_VALUE
              ? "Esta turma aparecerá na seção Outros (ideal para monitorias, projetos e equipes)."
              : "Os avisos e tarefas desta turma aparecerão no feed exclusivo da disciplina escolhida."}
          </p>
        </div>

        {/* Ações do rodapé no padrão DESIGN.md */}
        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={handleIgnore}
            className="w-full sm:w-auto"
          >
            <EyeOff className="w-4 h-4 stroke-[2.5]" />
            <span>Ignorar turma</span>
          </Button>

          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={handleAssociate}
            disabled={!selectedDisciplineId}
            className="w-full sm:w-auto"
          >
            <Link2 className="w-4 h-4 stroke-[2.5]" />
            <span>Associar turma</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
