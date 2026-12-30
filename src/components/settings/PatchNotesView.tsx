import React, { useEffect, useState } from "react";
import { ArrowLeft, RotateCwClock } from "lucide-react";
import { Badge, Button, Card, PageContainer, PageHeader } from "@/components/ui";
import { PATCH_NOTES, type PatchNotesEntry } from "@/content/patchNotes";
import { cn } from "@/lib/utils";

const PATCH_NOTES_PAGE_SIZE = 10;

export interface PatchNotesViewProps {
  onBack: () => void;
  currentVersion: string;
}

const versionPillClass =
  "inline-flex items-center rounded-full border-2 border-ink bg-paper px-3.5 py-1 text-sm font-extrabold text-black";

const PatchNotesEntryItem: React.FC<{
  entry: PatchNotesEntry;
  isCurrent: boolean;
}> = ({ entry, isCurrent }) => (
  <section className="border-b-2 border-ink/15 pb-6 last:border-b-0 last:pb-0 space-y-2.5">
    <div className="flex flex-wrap items-center gap-2">
      <span
        className={cn(versionPillClass, isCurrent && "bg-neo-yellow text-ink")}
      >
        v{entry.version}
      </span>
      {isCurrent && (
        <Badge variant="success" size="sm">
          Versão Atual
        </Badge>
      )}
      <span className="ml-auto text-xs font-bold text-neutral-500">
        {entry.date}
      </span>
    </div>

    <h3 className="text-base md:text-lg font-black tracking-tight text-black">
      {entry.title}
    </h3>

    <ul className="space-y-1.5 pt-0.5">
      {entry.items.map((item, index) => (
        <li key={index} className="flex items-start gap-2">
          <span
            aria-hidden="true"
            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-[2px] bg-black"
          />
          <span className="text-xs md:text-sm font-semibold leading-relaxed text-neutral-800">
            {item}
          </span>
        </li>
      ))}
    </ul>
  </section>
);

export const PatchNotesView: React.FC<PatchNotesViewProps> = ({
  onBack,
  currentVersion,
}) => {
  const [visibleCount, setVisibleCount] = useState(PATCH_NOTES_PAGE_SIZE);

  useEffect(() => {
    const mainEl = document.querySelector("main");
    if (mainEl) {
      mainEl.scrollTo({ top: 0, behavior: "instant" });
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  const visibleEntries = PATCH_NOTES.slice(0, visibleCount);
  const remainingCount = Math.max(0, PATCH_NOTES.length - visibleEntries.length);
  const nextBatchCount = Math.min(PATCH_NOTES_PAGE_SIZE, remainingCount);

  return (
    <PageContainer>
      <PageHeader
        icon={RotateCwClock}
        title="Novidades e Patch Notes"
        onBack={onBack}
        backLabel="Voltar para Configurações"
        actions={
          <Button type="button" variant="outline" size="sm" onClick={onBack}>
            <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Voltar</span>
          </Button>
        }
      />

      <Card className="w-full p-4 sm:p-6">
        <div className="space-y-6">
          {visibleEntries.map((entry) => (
            <PatchNotesEntryItem
              key={entry.version}
              entry={entry}
              isCurrent={entry.version === currentVersion}
            />
          ))}
        </div>

        {remainingCount > 0 ? (
          <div className="pt-5 mt-6 border-t-2 border-ink/15 flex flex-col items-center gap-2">
            <p className="text-[11px] font-semibold text-neutral-600 tabular-nums">
              Mostrando {visibleEntries.length} de {PATCH_NOTES.length}{" "}
              atualizações
            </p>
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() =>
                setVisibleCount((prev) => prev + PATCH_NOTES_PAGE_SIZE)
              }
              className="w-full sm:w-auto"
            >
              Mostrar mais {nextBatchCount}
            </Button>
          </div>
        ) : null}
      </Card>
    </PageContainer>
  );
};
