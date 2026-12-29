import { useCallback, useState } from "react";
import {
  buildOpenFileToastProps,
  fetchSigaaDocumentPdf,
  saveStudentDocumentPdf,
} from "@/core";
import { useCredentials } from "@/hooks/useCredentials";
import { humanizeError } from "@/lib/error-messages";
import { isMobileDevice } from "@/lib/platform";
import { toast } from "@/components/ui/toast";

export type StudentDocumentKind =
  | "transcript"
  | "student-card"
  | "enrollment-certificate"
  | "grades-report"
  | "diploma";
export type DownloadableStudentDocumentKind =
  | "transcript"
  | "student-card"
  | "enrollment-certificate"
  | "grades-report";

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
    kind: "enrollment-certificate",
    label: "Baixar atestado de matrícula",
    filename: "atestado-matricula.pdf",
    saveTitle: "Salvar atestado de matrícula",
    available: true,
  },
  {
    kind: "grades-report",
    label: "Baixar relatório de notas",
    filename: "relatorio-notas.pdf",
    saveTitle: "Salvar relatório de notas",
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

function formatDocumentTitle(label: string): string {
  const withoutVerb = label.replace(/^Baixar\s+/i, "").trim();
  const lowercaseWords = new Set(["de", "da", "do", "das", "dos", "e"]);
  return withoutVerb
    .split(/\s+/)
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && lowercaseWords.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export function useStudentDocuments() {
  const { allCredentials, isLoading: isCheckingCredentials } = useCredentials();
  const sigaaCreds = allCredentials.sigaa;
  const hasSigaaCredentials = Boolean(
    sigaaCreds?.matricula?.trim() && sigaaCreds?.senha,
  );

  const [downloadingKind, setDownloadingKind] =
    useState<DownloadableStudentDocumentKind | null>(null);
  const [downloadingStep, setDownloadingStep] = useState<string | null>(null);
  const [downloadingPercent, setDownloadingPercent] = useState<number>(0);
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
      setDownloadingStep("Conectando ao SIGAA...");
      setDownloadingPercent(15);

      let unlisten: (() => void) | null = null;
      if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
        try {
          const { listen } = await import("@tauri-apps/api/event");
          unlisten = await listen<{
            kind?: string;
            step?: string;
            percent?: number;
          }>("student-document-progress", (event) => {
            if (event.payload?.kind && event.payload.kind !== kind) return;
            if (event.payload?.step) {
              setDownloadingStep(event.payload.step);
            }
            if (typeof event.payload?.percent === "number") {
              setDownloadingPercent(event.payload.percent);
            }
          });
        } catch {
          // Segue sem listener de progresso se indisponível
        }
      }

      try {
        const base64Pdf = await fetchSigaaDocumentPdf(
          kind,
          sigaaCreds.matricula.trim(),
          sigaaCreds.senha,
        );

        setDownloadingStep("Salvando arquivo...");
        setDownloadingPercent(92);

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
            title: `${formatDocumentTitle(option.label)} pronto`,
            description: `Documento ${option.filename} pronto para compartilhar ou salvar.`,
            type: "success",
          });
          return;
        }
        toast.add({
          title: `${formatDocumentTitle(option.label)} salvo`,
          description: isMobileDevice()
            ? `Arquivo ${option.filename} salvo na pasta Downloads.`
            : `Arquivo ${option.filename} salvo e aberto.`,
          type: "success",
          ...buildOpenFileToastProps(saveData.uri),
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
        unlisten?.();
        setDownloadingKind(null);
        setDownloadingStep(null);
        setDownloadingPercent(0);
      }
    },
    [downloadingKind, sigaaCreds],
  );

  return {
    hasSigaaCredentials,
    isCheckingCredentials,
    downloadingKind,
    downloadingStep,
    downloadingPercent,
    error,
    downloadDocument,
  };
}
