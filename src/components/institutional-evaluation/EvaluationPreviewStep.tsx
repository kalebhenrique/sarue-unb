import React from "react";
import { AlertCircle, CheckCircle2, Pencil } from "lucide-react";
import {
  cleanQuestionPrompt,
  countAnsweredQuestions,
  getAnswerLabel,
  type EvaluationAnswers,
  type InstitutionalEvaluationComment,
  type InstitutionalQuestionnaire,
} from "@/core";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Button,
} from "@/components/ui";
import { cn } from "@/lib/utils";
import { EvaluationCommentField } from "./EvaluationCommentField";

export interface EvaluationPreviewStepProps {
  questionnaire: InstitutionalQuestionnaire;
  generalComments: InstitutionalEvaluationComment[];
  edits: EvaluationAnswers;
  onChange: (patch: EvaluationAnswers) => void;
  onJumpToTarget: (targetIndex: number) => void;
  resolveDisciplineName?: (classroomLabel: string) => string | undefined;
  disabled: boolean;
}

export const EvaluationPreviewStep: React.FC<EvaluationPreviewStepProps> = ({
  questionnaire,
  generalComments,
  edits,
  onChange,
  onJumpToTarget,
  resolveDisciplineName,
  disabled,
}) => {
  const totalQuestions = questionnaire.targets.reduce(
    (sum, t) => sum + t.questions.length,
    0,
  );
  const totalAnswered = questionnaire.targets.reduce(
    (sum, t) => sum + countAnsweredQuestions(t, edits),
    0,
  );
  const missingCount = totalQuestions - totalAnswered;

  return (
    <div>
      {/* Cabeçalho da revisão */}
      <div className="px-4 py-4 sm:px-5 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-base font-extrabold tracking-tight text-black">
            Revisão das respostas
          </h2>
          <p className="text-xs font-medium text-neutral-600">
            Confira cada docente antes de enviar. Abra um item para ver suas
            notas ou voltar e editar.
          </p>
        </div>
        <span
          className={cn(
            "text-xs font-extrabold tabular-nums shrink-0",
            missingCount === 0 ? "text-ink-success" : "text-neutral-600",
          )}
        >
          {totalAnswered}/{totalQuestions} respondidas
        </span>
      </div>

      {missingCount > 0 && (
        <div
          role="status"
          className="px-4 py-3 sm:px-5 flex items-start gap-2.5 bg-pastel-yellow border-2 border-t border-x-0 border-b border-black/15 text-xs font-semibold text-black"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 stroke-[2.25]" />
          <span>
            Falta responder{" "}
            <strong className="font-extrabold">
              {missingCount} {missingCount === 1 ? "pergunta" : "perguntas"}
            </strong>{" "}
            antes de habilitar o envio definitivo.
          </span>
        </div>
      )}

      {/* Lista expansível flat sem cards aninhados */}
      <Accordion multiple className="divide-y-2 divide-black/15">
        {questionnaire.targets.map((target, index) => {
          const answered = countAnsweredQuestions(target, edits);
          const isComplete = answered === target.questions.length;
          const disciplineName = resolveDisciplineName?.(target.classroomLabel);

          return (
            <AccordionItem
              key={`${target.classroomSigaaId}-${target.instructor}-${index}`}
              value={String(index)}
              className="border-0 rounded-none bg-transparent"
            >
              <AccordionTrigger className="gap-3 px-4 py-3.5 sm:px-5 hover:bg-neutral-100/70">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <span className="block truncate text-sm font-bold text-black">
                    {disciplineName ?? target.instructor}
                  </span>
                  <span className="block truncate text-xs font-medium text-neutral-500">
                    {disciplineName
                      ? `${target.instructor} · ${target.classroomLabel}`
                      : target.classroomLabel}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={cn(
                      "text-xs font-bold tabular-nums",
                      isComplete ? "text-ink-success" : "text-neutral-500",
                    )}
                  >
                    {answered}/{target.questions.length}
                  </span>
                  {isComplete ? (
                    <CheckCircle2
                      className="w-4 h-4 text-ink-success stroke-[2.25]"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertCircle
                      className="w-4 h-4 text-neutral-500 stroke-[2.25]"
                      aria-hidden="true"
                    />
                  )}
                </div>
              </AccordionTrigger>

              <AccordionContent className="px-4 py-3 sm:px-5 space-y-3">
                <ul>
                  {target.questions.map((question, qIndex) => {
                    const label = getAnswerLabel(question, edits);
                    return (
                      <li
                        key={question.field}
                        className="flex items-baseline gap-2.5 py-2 first:pt-0 last:pb-0"
                      >
                        <span className="text-[11px] font-bold text-neutral-500 tabular-nums shrink-0 w-4">
                          {qIndex + 1}.
                        </span>
                        <span className="min-w-0 flex-1 text-xs font-medium leading-snug text-black">
                          {cleanQuestionPrompt(question.prompt)}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 text-xs font-extrabold tabular-nums",
                            label ? "text-blue-ink" : "text-ink-error",
                          )}
                        >
                          {label ?? "Pendente"}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                <div className="pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    onClick={() => onJumpToTarget(index)}
                  >
                    <Pencil className="w-3.5 h-3.5 stroke-[2.25]" />
                    <span>Editar respostas</span>
                  </Button>
                </div>
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>

      {generalComments.length > 0 && (
        <div className="divide-y-2 divide-black/15">
          {generalComments.map((comment) => (
            <EvaluationCommentField
              key={comment.field}
              comment={comment}
              edits={edits}
              onChange={onChange}
              disabled={disabled}
            />
          ))}
        </div>
      )}
    </div>
  );
};
