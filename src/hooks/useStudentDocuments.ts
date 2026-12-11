import { useCallback, useState } from "react";
import { fetchSigaaDocumentPdf, saveStudentDocumentPdf } from "@/core";
import { useCredentials } from "@/hooks/useCredentials";
import { humanizeError } from "@/lib/error-messages";
import { isMobileDevice } from "@/lib/platform";
import { toast } from "@/components/ui/toast";

export type StudentDocumentKind = "transcript" | "student-card" | "diploma";
export type DownloadableStudentDocumentKind = "transcript" | "student-card";

export interface StudentDocumentOption {
  kind: StudentDocumentKind;
  label: string;
  filename: string;
  saveTitle: string;
  available: boolean;
  unavailableReason?: string;
}

export const STUDENT_DOCUMENT_OPTIONS: readonly StudentDocumentOption[] = [
  {
    kind: "transcript",
    label: "Baixar histórico",
    filename: "historico.pdf",
    saveTitle: "Salvar histórico escolar",
    available: true,
  },
  {
    kind: "student-card",
    label: "Baixar carteirinha",
    filename: "carteirinha.pdf",
    saveTitle: "Salvar carteirinha estudantil",
    available: true,
  },
  {
    kind: "diploma",
    label: "Baixar diploma",
    filename: "diploma.pdf",
    saveTitle: "Salvar diploma",
    available: false,
    unavailableReason: "Indisponível no SIGAA",
  },
] as const;

export function useStudentDocuments() {
  const { allCredentials, isLoading: isCheckingCredentials } = useCredentials();
  const sigaaCreds = allCredentials.sigaa;
  const hasSigaaCredentials = Boolean(
    sigaaCreds?.matricula?.trim() && sigaaCreds?.senha,
  );

  const [downloadingKind, setDownloadingKind] =
    useState<DownloadableStudentDocumentKind | null>(null);
  const [error, setError] = useState<{
    kind: DownloadableStudentDocumentKind;
    message: string;
  } | null>(null);

  const downloadDocument = useCallback(
    async (kind: DownloadableStudentDocumentKind) => {
      if (downloadingKind !== null) return;

      if (!sigaaCreds?.matricula?.trim() || !sigaaCreds?.senha) {
        const message = "Conecte sua conta do SIGAA para baixar documentos.";
        setError({ kind, message });
        toast.add({
          title: "Conta do SIGAA necessária",
          description: message,
          type: "error",
        });
        return;
      }

      const option = STUDENT_DOCUMENT_OPTIONS.find((item) => item.kind === kind);
      if (!option || !option.available) return;

      setError(null);
      setDownloadingKind(kind);

      try {
        const base64Pdf = await fetchSigaaDocumentPdf(
          kind,
          sigaaCreds.matricula.trim(),
          sigaaCreds.senha,
        );

        const saveData = await saveStudentDocumentPdf(
          base64Pdf,
          option.filename,
          option.saveTitle,
        );
        if (saveData.outcome === "cancelled") {
          return;
        }
        if (saveData.outcome === "shared") {
          toast.add({
            title: `${option.label.replace(/^Baixar\s+/i, "")} pronto`,
            description: `Documento ${option.filename} pronto para compartilhar ou salvar.`,
            type: "success",
          });
          return;
        }
        toast.add({
          title: `${option.label.replace(/^Baixar\s+/i, "")} salvo`,
          description: isMobileDevice()
            ? `Arquivo ${option.filename} salvo na pasta Downloads.`
            : `Arquivo ${option.filename} salvo e aberto.`,
          type: "success",
        });
      } catch (err: unknown) {
        const rawMessage = err instanceof Error ? err.message : String(err);
        const message =
          rawMessage.includes("foto") || rawMessage.includes("SIGAA")
            ? rawMessage
            : humanizeError(err);
        setError({ kind, message });
        toast.add({
          title: `Não foi possível ${option.label.toLowerCase()}`,
          description: message,
          type: "error",
        });
      } finally {
        setDownloadingKind(null);
      }
    },
    [downloadingKind, sigaaCreds],
  );

  return {
    hasSigaaCredentials,
    isCheckingCredentials,
    downloadingKind,
    error,
    downloadDocument,
  };
}
