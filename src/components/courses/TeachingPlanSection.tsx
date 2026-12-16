import { BookOpen, CalendarDays, ClipboardCheck, Library } from "lucide-react";
import { Card } from "@/components/ui";
import type {
  TeachingPlan,
  TeachingPlanReference,
} from "@/core";

export function hasTeachingPlanData(plan?: TeachingPlan | null): boolean {
  if (!plan) return false;
  return Boolean(
    plan.methodology?.trim() ||
      plan.assessmentProcedures?.trim() ||
      plan.officeHours?.trim() ||
      (plan.schedule && plan.schedule.length > 0) ||
      (plan.assessments && plan.assessments.length > 0) ||
      (plan.basicReferences && plan.basicReferences.length > 0) ||
      (plan.complementaryReferences && plan.complementaryReferences.length > 0),
  );
}

interface TeachingPlanSectionProps {
  plan: TeachingPlan;
}

export function TeachingPlanSection({ plan }: TeachingPlanSectionProps) {
  const hasMethodologyBlock = Boolean(
    plan.methodology?.trim() ||
      plan.assessmentProcedures?.trim() ||
      plan.officeHours?.trim(),
  );
  const schedule = (plan.schedule ?? []).filter(
    (entry) =>
      entry.startDate?.trim() ||
      entry.endDate?.trim() ||
      entry.description?.trim(),
  );
  const assessments = (plan.assessments ?? []).filter(
    (entry) => entry.date?.trim() || entry.description?.trim(),
  );
  const basicReferences = (plan.basicReferences ?? []).filter(
    (entry) => entry.materialType?.trim() || entry.description?.trim(),
  );
  const complementaryReferences = (plan.complementaryReferences ?? []).filter(
    (entry) => entry.materialType?.trim() || entry.description?.trim(),
  );
  const hasReferences =
    basicReferences.length > 0 || complementaryReferences.length > 0;

  return (
    <div className="space-y-4">
      {hasMethodologyBlock && (
        <Card className="p-4 sm:p-5">
          <div className="flex items-center gap-2 pb-3 border-b border-black/10">
            <BookOpen className="w-4 h-4 text-blue-ink shrink-0" />
            <h2 className="text-xs sm:text-sm font-black uppercase tracking-wide text-black">
              Metodologia, Avaliação e Atendimento
            </h2>
          </div>

          <div className="mt-4 space-y-4">
            {plan.methodology?.trim() && (
              <div className="space-y-1">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-500">
                  Metodologia
                </h3>
                <p className="text-sm text-black whitespace-pre-line leading-relaxed">
                  {plan.methodology.trim()}
                </p>
              </div>
            )}

            {plan.assessmentProcedures?.trim() && (
              <div className="space-y-1">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-500">
                  Critérios de Avaliação
                </h3>
                <p className="text-sm text-black whitespace-pre-line leading-relaxed">
                  {plan.assessmentProcedures.trim()}
                </p>
              </div>
            )}

            {plan.officeHours?.trim() && (
              <div className="space-y-1">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-500">
                  Horário de Atendimento
                </h3>
                <p className="text-sm text-black whitespace-pre-line leading-relaxed">
                  {plan.officeHours.trim()}
                </p>
              </div>
            )}
          </div>
        </Card>
      )}

      {schedule.length > 0 && (
        <Card className="p-4 sm:p-5">
          <div className="flex items-center gap-2 pb-3 border-b border-black/10">
            <CalendarDays className="w-4 h-4 text-blue-ink shrink-0" />
            <h2 className="text-xs sm:text-sm font-black uppercase tracking-wide text-black">
              Cronograma de Aulas
            </h2>
          </div>

          {/* Desktop: tabela limpa */}
          <div className="hidden md:block mt-2 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-black/10 text-xs font-extrabold uppercase tracking-wide text-neutral-500">
                  <th scope="col" className="py-2.5 pr-4 w-28">
                    Início
                  </th>
                  <th scope="col" className="py-2.5 pr-4 w-28">
                    Fim
                  </th>
                  <th scope="col" className="py-2.5">
                    Descrição
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/10">
                {schedule.map((entry, idx) => (
                  <tr key={`${entry.startDate}-${entry.endDate}-${idx}`}>
                    <td className="py-2.5 pr-4 align-top font-bold tabular-nums text-black whitespace-nowrap">
                      {entry.startDate || "—"}
                    </td>
                    <td className="py-2.5 pr-4 align-top font-bold tabular-nums text-black whitespace-nowrap">
                      {entry.endDate || "—"}
                    </td>
                    <td className="py-2.5 align-top text-neutral-700 leading-relaxed">
                      {entry.description?.trim() || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile: lista compacta com divisores sutis */}
          <ul className="md:hidden mt-1 divide-y divide-black/10">
            {schedule.map((entry, idx) => (
              <li
                key={`${entry.startDate}-${entry.endDate}-${idx}`}
                className="py-3 first:pt-2 last:pb-0 space-y-1"
              >
                <div className="text-xs font-extrabold tabular-nums text-blue-ink">
                  {entry.startDate || "—"}
                  {entry.endDate && entry.endDate !== entry.startDate
                    ? ` – ${entry.endDate}`
                    : ""}
                </div>
                {entry.description?.trim() && (
                  <p className="text-sm text-black leading-relaxed">
                    {entry.description.trim()}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {assessments.length > 0 && (
        <Card className="p-4 sm:p-5">
          <div className="flex items-center gap-2 pb-3 border-b border-black/10">
            <ClipboardCheck className="w-4 h-4 text-blue-ink shrink-0" />
            <h2 className="text-xs sm:text-sm font-black uppercase tracking-wide text-black">
              Avaliações
            </h2>
          </div>

          <ul className="mt-1 divide-y divide-black/10">
            {assessments.map((entry, idx) => (
              <li
                key={`${entry.date}-${idx}`}
                className="py-3 first:pt-2.5 last:pb-0 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4"
              >
                <span className="sm:w-28 shrink-0 text-xs sm:text-sm font-extrabold tabular-nums text-blue-ink">
                  {entry.date || "—"}
                </span>
                <span className="text-sm text-black leading-relaxed">
                  {entry.description?.trim() || "—"}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {hasReferences && (
        <Card className="p-4 sm:p-5">
          <div className="flex items-center gap-2 pb-3 border-b border-black/10">
            <Library className="w-4 h-4 text-blue-ink shrink-0" />
            <h2 className="text-xs sm:text-sm font-black uppercase tracking-wide text-black">
              Referências Bibliográficas
            </h2>
          </div>

          <div className="mt-4 space-y-5">
            {basicReferences.length > 0 && (
              <ReferenceGroup title="Básicas" items={basicReferences} />
            )}
            {complementaryReferences.length > 0 && (
              <ReferenceGroup
                title="Complementares"
                items={complementaryReferences}
              />
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

function ReferenceGroup({
  title,
  items,
}: {
  title: string;
  items: TeachingPlanReference[];
}) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-500">
        {title}
      </h3>
      <ul className="divide-y divide-black/10">
        {items.map((item, idx) => (
          <li
            key={`${title}-${idx}`}
            className="py-2.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3"
          >
            {item.materialType?.trim() && (
              <span className="sm:w-28 shrink-0 text-xs font-extrabold uppercase tracking-wide text-blue-ink">
                {item.materialType.trim()}
              </span>
            )}
            <span className="text-sm text-black leading-relaxed">
              {item.description?.trim() || "—"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
