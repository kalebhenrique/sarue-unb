import React from "react";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui";

const DOWNLOAD_BUTTON_WIDTHS = ["w-28", "w-32", "w-24"] as const;

/**
 * Placeholder dos cartões e dos botões de download da tela Documentos:
 * espelha a geometria exata da pilha de cartões (altura h-52) e dos
 * 3 botões de PDF para a troca skeleton → conteúdo acontecer sem salto
 * de layout. O cromo dos cards leva a borda preta; blocos de skeleton
 * nunca levam borda nem sombra — A Regra do Bloco Sem Borda.
 */
export const WalletSkeleton: React.FC = () => (
  <div role="status" aria-busy="true" className="space-y-5">
    <span className="sr-only">Carregando documentos...</span>

    {/* Pilha de Cartões Horizontais */}
    <section
      aria-hidden="true"
      className="grid grid-cols-1 lg:grid-cols-2 gap-5"
    >
      {/* Cartão 1: Carteirinha Estudantil */}
      <div className="w-full bg-paper border-2 border-ink rounded-lg shadow-neo-sm md:shadow-neo overflow-hidden flex flex-col justify-between">
        <div className="px-4 py-2.5 border-b-2 border-ink flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Skeleton className="w-4 h-4 rounded-sm" />
            <Skeleton className="h-3.5 w-24" />
          </div>
          <Skeleton className="h-5 w-20 rounded-md" />
        </div>

        <div className="h-52 p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3 min-w-0">
            <div className="min-w-0 flex-1 space-y-2.5">
              <div>
                <Skeleton className="h-2.5 w-16" />
                <Skeleton className="mt-1.5 h-4 w-3/4" />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Skeleton className="h-2.5 w-16" />
                  <Skeleton className="mt-1.5 h-3.5 w-20" />
                </div>
                <div>
                  <Skeleton className="h-2.5 w-14" />
                  <Skeleton className="mt-1.5 h-3.5 w-24" />
                </div>
              </div>

              <div>
                <Skeleton className="h-2.5 w-28" />
                <Skeleton className="mt-1.5 h-3.5 w-4/5" />
              </div>
            </div>

            <Skeleton className="w-14 h-14 rounded-xl shrink-0" />
          </div>

          <Skeleton className="h-8 w-full rounded-lg" />
        </div>
      </div>

      {/* Cartão 2: QR Code BCE */}
      <div className="w-full bg-paper border-2 border-ink rounded-lg shadow-neo-sm md:shadow-neo overflow-hidden flex flex-col justify-between">
        <div className="px-4 py-2.5 border-b-2 border-ink flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Skeleton className="w-4 h-4 rounded-sm" />
            <Skeleton className="h-3.5 w-28" />
          </div>
          <Skeleton className="h-5 w-20 rounded-md" />
        </div>

        <div className="h-52 p-4 flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <Skeleton className="h-2.5 w-28" />
              <Skeleton className="mt-1.5 h-4 w-4/5" />
            </div>

            <div>
              <Skeleton className="h-2.5 w-24" />
              <Skeleton className="mt-1.5 h-3.5 w-20" />
            </div>

            <div>
              <Skeleton className="h-2.5 w-28" />
              <Skeleton className="mt-1.5 h-3.5 w-3/4" />
            </div>
          </div>

          <div className="shrink-0 flex flex-col items-center gap-1.5">
            <Skeleton className="w-[112px] h-[112px] rounded-xl" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
      </div>
    </section>

    {/* Seção Emitir e baixar PDFs */}
    <section aria-hidden="true" className="space-y-3 pt-1">
      <div className="flex items-baseline justify-between gap-2">
        <Skeleton className="h-5 w-40" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {DOWNLOAD_BUTTON_WIDTHS.map((labelWidth, index) => (
          <div
            key={index}
            className="w-full h-12 px-4 bg-paper border-2 border-ink rounded-2xl shadow-neo-xs flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Skeleton className="w-4 h-4 rounded-sm shrink-0" />
              <Skeleton className={`h-3.5 ${labelWidth}`} />
            </div>
            <Skeleton className="w-4 h-4 rounded-sm shrink-0" />
          </div>
        ))}
      </div>
    </section>
  </div>
);

/**
 * Skeleton de página inteira para a tela Documentos (primeira carga e Suspense).
 */
export const WalletPageSkeleton: React.FC = () => (
  <div className="max-w-4xl mx-auto pb-4 md:pb-12 space-y-5">
    <PageHeader title="Documentos" />
    <WalletSkeleton />
  </div>
);
