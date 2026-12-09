import React, { useState } from "react";
import {
  PageContainer,
  PageHeader,
  Button,
  Card,
  Badge,
  Pagination,
  SegmentedControl,
} from "@/components/ui";
import {
  ArrowLeft,
  MapPin,
  ThumbsUp,
  CheckCircle2,
  HelpCircle,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { normalizeDepartmentDisplay } from "@/core";
import { PAGE_SIZE, hasConsensusSeal, type DrillDownSummary } from "./types";
import { ConsensusSeal } from "./ConsensusSeal";
import {
  hasAcademicProfileData,
  ProfessorSigaaProfileSection,
} from "./ProfessorSigaaProfileSection";
import { ReviewCard } from "./ReviewCard";
import { ScrollToTopFab } from "./ScrollToTopFab";

export interface EvaluationDrillDownProps {
  icon: LucideIcon;
  title: string;
  relatedLabel: string;
  relatedItems: string[];
  summary: DrillDownSummary;
  onBack: () => void;
}

/**
 * Drill-down de professor: resumo das médias em todas as matérias
 * e lista paginada de relatos sinceros.
 */
export const EvaluationDrillDown: React.FC<EvaluationDrillDownProps> = ({
  icon,
  title,
  relatedLabel,
  relatedItems,
  summary,
  onBack,
}) => {
  const reviews = summary.evaluations;
  const showAcademicProfileTab = hasAcademicProfileData(summary.sigaaProfile);
  const [activeTab, setActiveTab] = useState<"reviews" | "profile">("reviews");
  const currentTab = showAcademicProfileTab ? activeTab : "reviews";
  const pageCount = Math.max(1, Math.ceil(reviews.length / PAGE_SIZE));
  const [page, setPage] = useState(1);
  const safePage = Math.min(page, pageCount);
  const pageItems = reviews.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  // Ao abrir o drill-down de relatos, posiciona o scroll no topo
  React.useEffect(() => {
    const mainEl = document.querySelector("main");
    if (mainEl) {
      mainEl.scrollTo({ top: 0, behavior: "instant" });
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    const mainEl = document.querySelector("main");
    if (mainEl) {
      mainEl.scrollTo({ top: 0, behavior: "smooth" });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const avgDisplay =
    summary.averageDidatica !== null
      ? summary.averageDidatica.toLocaleString("pt-BR", {
          maximumFractionDigits: 1,
        })
      : "N/A";

  return (
    <PageContainer>
      <PageHeader
        icon={icon}
        title={title}
        count={reviews.length}
        onBack={onBack}
        backLabel="Voltar para avaliações"
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onBack}
            className="cursor-pointer flex items-center gap-1.5 font-bold"
          >
            <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Voltar</span>
          </Button>
        }
      />

      {/* Resumo do Professor */}
      <Card className="bg-paper rounded-lg p-6 shadow-neo-sm md:shadow-neo space-y-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {summary.campuses.map((c) => (
            <Badge key={c} variant="outline" size="sm">
              <MapPin className="w-3 h-3 stroke-[2.5] mr-1" />
              {c}
            </Badge>
          ))}
          {summary.departments.slice(0, 3).map((dept) => (
            <Badge
              key={dept}
              variant="neutral"
              size="sm"
              className="bg-pastel-blue"
            >
              {normalizeDepartmentDisplay(dept)}
            </Badge>
          ))}
          {hasConsensusSeal(summary) && (
            <ConsensusSeal count={summary.evaluationsCount} />
          )}
        </div>

        {/* Indicadores centralizados: faixa única, colunas com divisores.
            Mobile estreito: 2 colunas (Relatos vive na badge do PageHeader). */}
        <div className="grid grid-cols-2 sm:grid-cols-3">
          <div className="min-w-0 px-2 flex flex-col items-center justify-center">
            <span className="block text-[11px] font-semibold uppercase tracking-normal text-neutral-600">
              Didática Média
            </span>
            <span className="flex items-center justify-center gap-1 text-2xl font-black text-black tabular-nums">
              {avgDisplay}
              {summary.averageDidatica !== null && (
                <span className="text-sm font-bold text-neutral-600">/10</span>
              )}
            </span>
          </div>

          <div className="min-w-0 px-2 border-l-2 border-black/10 flex flex-col items-center justify-center">
            <span className="block text-[11px] font-semibold uppercase tracking-normal text-neutral-600">
              Recomendação
            </span>
            <span className="flex items-center justify-center gap-1 text-2xl font-black text-black tabular-nums">
              <ThumbsUp className="w-4 h-4 stroke-[2.5] text-ink-success shrink-0" />
              {summary.recommendationRate}%
            </span>
          </div>

          <div className="hidden sm:flex min-w-0 px-2 border-l-2 border-black/10 flex-col items-center justify-center">
            <span className="block text-[11px] font-semibold uppercase tracking-normal text-neutral-600">
              Relatos
            </span>
            <span className="flex items-center justify-center text-2xl font-black text-black tabular-nums">
              {summary.evaluationsCount}
            </span>
          </div>
        </div>

        {/* Disciplinas avaliadas */}
        <div className="pt-3 border-t border-black/10">
          <p className="text-xs font-black uppercase tracking-wider text-neutral-600 mb-1.5">
            {relatedLabel} ({relatedItems.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {relatedItems.map((item) => (
              <span
                key={item}
                className="text-xs font-bold bg-neutral-100 px-2.5 py-1 border-2 border-ink rounded-lg"
              >
                {item}
              </span>
            ))}
          </div>
        </div>

        <div className="pt-3 border-t-2 border-black/10 flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:gap-x-4 text-xs font-bold">
            <span className="inline-flex items-center gap-1.5 text-ink-success">
              <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
              {summary.recommendYesCount}{" "}
              {summary.recommendYesCount === 1 ? "recomenda" : "recomendam"}
            </span>
            <span className="inline-flex items-center gap-1.5 text-neutral-700">
              <HelpCircle className="w-4 h-4 stroke-[2.5]" />
              {summary.recommendDependeCount}{" "}
              {summary.recommendDependeCount === 1
                ? 'responde "depende"'
                : 'respondem "depende"'}
            </span>
            <span className="inline-flex items-center gap-1.5 text-ink-error">
              <XCircle className="w-4 h-4 stroke-[2.5]" />
              {summary.recommendNoCount}{" "}
              {summary.recommendNoCount === 1
                ? "não recomenda"
                : "não recomendam"}
            </span>
          </div>

          {showAcademicProfileTab && (
            <SegmentedControl
              ariaLabel="Alternar entre relatos e perfil acadêmico"
              size="sm"
              className="w-full md:w-fit shrink-0"
              value={currentTab}
              onValueChange={setActiveTab}
              options={[
                {
                  value: "reviews",
                  label: (
                    <span className="whitespace-nowrap">
                      Relatos ({reviews.length})
                    </span>
                  ),
                },
                {
                  value: "profile",
                  label: (
                    <span className="whitespace-nowrap">Perfil Acadêmico</span>
                  ),
                },
              ]}
            />
          )}
        </div>
      </Card>

      {currentTab === "profile" ? (
        <ProfessorSigaaProfileSection profile={summary.sigaaProfile} />
      ) : (
        <div className="space-y-4">
          {pageItems.map((ev) => (
            <ReviewCard key={ev.id} evaluation={ev} detailed />
          ))}

          <Pagination
            page={safePage}
            pageCount={pageCount}
            onPageChange={handlePageChange}
          />
        </div>
      )}

      {/* Botão de redundância para navegação no final da tela (desktop) */}
      <div className="hidden md:flex items-center justify-end pt-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onBack}
          className="cursor-pointer flex items-center gap-1.5 font-bold"
        >
          <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Voltar</span>
        </Button>
      </div>

      <ScrollToTopFab />
    </PageContainer>
  );
};
