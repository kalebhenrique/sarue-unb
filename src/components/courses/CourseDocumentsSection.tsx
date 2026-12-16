import React, { useMemo, useState } from "react";
import { Download, FileText, FolderOpen, Loader2 } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { downloadAndSaveCourseDocument, type CourseDocument } from "@/core";
import { useCredentials } from "@/hooks/useCredentials";
import { humanizeError } from "@/lib/error-messages";

interface CourseDocumentsSectionProps {
  courseName: string;
  documents: CourseDocument[];
  unreadDocumentIds?: ReadonlySet<string>;
  onDocumentOpened?: (documentId: string) => void;
}

interface DocumentTopicGroup {
  key: string;
  topicTitle: string;
  topicPeriod?: string | null;
  items: CourseDocument[];
}

export const CourseDocumentsSection: React.FC<CourseDocumentsSectionProps> = ({
  courseName,
  documents,
  unreadDocumentIds,
  onDocumentOpened,
}) => {
  const { allCredentials } = useCredentials();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingStep, setDownloadingStep] = useState<string | null>(null);
  const [downloadingPercent, setDownloadingPercent] = useState<number>(0);

  const groups = useMemo<DocumentTopicGroup[]>(() => {
    const map = new Map<string, DocumentTopicGroup>();
    for (const doc of documents) {
      const topicTitle = doc.topicTitle?.trim() || "Materiais da disciplina";
      const topicPeriod = doc.topicPeriod?.trim() || null;
      const key = `${topicTitle}::${topicPeriod ?? ""}`;
      let group = map.get(key);
      if (!group) {
        group = { key, topicTitle, topicPeriod, items: [] };
        map.set(key, group);
      }
      group.items.push(doc);
    }
    return Array.from(map.values());
  }, [documents]);

  const handleDownload = async (doc: CourseDocument) => {
    if (downloadingId !== null) return;
    const sigaa = allCredentials.sigaa;
    if (!sigaa?.matricula?.trim() || !sigaa?.senha) {
      toast.add({
        title: "Conta do SIGAA necessária",
        description: "Conecte sua conta do SIGAA para baixar arquivos.",
        type: "error",
      });
      return;
    }

    setDownloadingId(doc.id);
    setDownloadingStep("Conectando ao SIGAA...");
    setDownloadingPercent(15);
    try {
      const { exportResult, filename } = await downloadAndSaveCourseDocument({
        turmaId: doc.turmaId,
        courseName,
        sigaaId: doc.sigaaId,
        title: doc.title,
        matricula: sigaa.matricula.trim(),
        senha: sigaa.senha,
        onProgress: (step, percent) => {
          setDownloadingStep(step);
          setDownloadingPercent(percent);
        },
      });

      onDocumentOpened?.(doc.id);

      if (exportResult.outcome === "saved") {
        toast.add({
          title: "Arquivo salvo",
          description: filename,
          type: "success",
        });
      }
    } catch (err) {
      toast.add({
        title: "Erro ao baixar arquivo",
        description: humanizeError(
          err,
          "Não foi possível baixar o arquivo do SIGAA.",
        ),
        type: "error",
      });
    } finally {
      setDownloadingId(null);
      setDownloadingStep(null);
      setDownloadingPercent(0);
    }
  };

  if (documents.length === 0) {
    return (
      <Card className="p-6 text-center space-y-2.5">
        <div className="w-11 h-11 mx-auto bg-paper border-2 border-ink rounded-lg flex items-center justify-center">
          <FolderOpen className="w-5 h-5 stroke-[2.5] text-blue-ink" />
        </div>
        <h3 className="text-sm font-black text-black">
          Nenhum documento disponível
        </h3>
        <p className="text-xs font-medium text-neutral-600 max-w-xs mx-auto leading-relaxed">
          Os arquivos anexados nos tópicos de aula do SIGAA aparecerão aqui após
          a sincronização.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <Card key={group.key} className="p-0 overflow-hidden">
          <div className="p-4 sm:p-5 border-b-2 border-black/10 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-black uppercase tracking-wide text-black">
              {group.topicTitle}
            </h3>
          </div>
          <ul role="list" className="divide-y-2 divide-black/10">
            {group.items.map((doc) => {
              const isNew = unreadDocumentIds?.has(doc.id) ?? false;
              const isDownloading = downloadingId === doc.id;
              return (
                <li
                  key={doc.id}
                  aria-busy={isDownloading}
                  className="relative overflow-hidden flex items-start gap-3 px-4 py-3 sm:px-5 hover:bg-neutral-100/70 dark:hover:bg-white/5 transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-paper border-2 border-ink flex items-center justify-center text-blue-ink shrink-0 mt-0.5">
                    <FileText className="w-4 h-4 stroke-[2.5]" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="text-sm font-bold text-black wrap-break-words">
                        {doc.title}
                      </span>
                      {isNew ? (
                        <Badge
                          variant="sigaa"
                          size="sm"
                          className="bg-neo-blue text-white border-ink"
                        >
                          Novo
                        </Badge>
                      ) : null}
                    </div>
                    {isDownloading && downloadingStep ? (
                      <p className="text-xs font-bold text-blue-ink leading-tight truncate">
                        {downloadingStep}
                      </p>
                    ) : doc.description &&
                      doc.description.toLowerCase() !==
                        doc.title.toLowerCase() ? (
                      <p className="text-xs font-medium text-neutral-600 leading-relaxed wrap-break-words">
                        {doc.description}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={downloadingId !== null}
                    onClick={() => void handleDownload(doc)}
                    aria-label={`Baixar ${doc.title}`}
                    className="shrink-0"
                  >
                    {isDownloading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin stroke-[2.5]" />
                    ) : (
                      <Download className="w-3.5 h-3.5 stroke-[2.5]" />
                    )}
                    <span className="hidden sm:inline">
                      {isDownloading ? "Baixando..." : "Baixar"}
                    </span>
                  </Button>
                  {isDownloading ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-1 bg-black/10 dark:bg-white/10"
                    >
                      <span
                        className="block h-full bg-neo-blue transition-[width] duration-300 ease-out"
                        style={{
                          width: `${Math.max(10, downloadingPercent)}%`,
                        }}
                      />
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </div>
  );
};
