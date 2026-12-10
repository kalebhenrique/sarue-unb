import React, { useId } from 'react';
import {
  cleanQuestionPrompt,
  extractRatingScale,
  type EvaluationAnswers,
  type InstitutionalEvaluationQuestion,
} from '@/core';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui';
import { cn } from '@/lib/utils';

export interface EvaluationQuestionCardProps {
  question: InstitutionalEvaluationQuestion;
  index: number;
  value: string;
  onChange: (patch: EvaluationAnswers) => void;
  disabled: boolean;
  /** Exibe rótulos de extremos ("0 · Muito insatisfeito" / "10 · Excelente") apenas na 1ª pergunta. */
  showScaleLegend?: boolean;
}

export const EvaluationQuestionCard: React.FC<EvaluationQuestionCardProps> = ({
  question,
  index,
  value,
  onChange,
  disabled,
  showScaleLegend = false,
}) => {
  const id = useId();
  const prompt = cleanQuestionPrompt(question.prompt);
  const scale = extractRatingScale(question);

  const setAnswer = (nextValue: string) => {
    if (disabled) return;
    onChange({ [question.field]: nextValue });
  };

  return (
    <div className="px-4 py-4 sm:px-5 sm:py-4 space-y-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 text-xs font-extrabold text-neutral-500 tabular-nums shrink-0 w-5">
          {index + 1}.
        </span>
        <p id={id} className="flex-1 text-sm font-semibold leading-snug text-black">
          {prompt}
        </p>
      </div>

      {scale ? (
        <div className="space-y-1.5 sm:pl-7">
          <div
            role="radiogroup"
            aria-labelledby={id}
            className="grid grid-cols-6 sm:grid-cols-12 gap-1.5"
          >
            {[...scale.numbers].reverse().map((choice) => {
              const selected = value === choice.value;
              return (
                <button
                  key={choice.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => setAnswer(choice.value)}
                  className={cn(
                    'h-10 sm:h-9 rounded-md border-2 border-ink text-xs font-extrabold tabular-nums shadow-none transition-[transform,background-color,color] duration-100 active:translate-y-[1px] cursor-pointer select-none',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-1',
                    'disabled:opacity-50 disabled:cursor-not-allowed',
                    selected
                      ? 'bg-neo-blue text-white hover:bg-neo-blueHover'
                      : 'bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-200 dark:hover:bg-neutral-300 text-black dark:text-slate-50',
                  )}
                >
                  {choice.label}
                </button>
              );
            })}

            {(() => {
              const naChoice = scale.notApplicable;
              const selected = value === naChoice.value;
              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label="Não se aplica"
                  disabled={disabled}
                  onClick={() => setAnswer(naChoice.value)}
                  className={cn(
                    'h-10 sm:h-9 rounded-md border-2 border-ink text-[11px] font-extrabold shadow-none transition-[transform,background-color,color] duration-100 active:translate-y-[1px] cursor-pointer select-none',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-1',
                    'disabled:opacity-50 disabled:cursor-not-allowed',
                    selected
                      ? 'bg-neutral-800 text-canvas'
                      : 'bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-200 dark:hover:bg-neutral-300 text-neutral-600 dark:text-slate-50',
                  )}
                >
                  N/A
                </button>
              );
            })()}
          </div>

          {showScaleLegend && (
            <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5 pt-0.5">
              <div className="col-span-5 sm:col-span-11 flex items-center justify-between gap-2 text-[11px] font-medium text-neutral-500">
                <span>10 · Excelente</span>
                <span>0 · Muito insatisfeito</span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="sm:pl-7">
          <Select
            disabled={disabled}
            value={value}
            onValueChange={(next) => {
              if (next !== null) setAnswer(next);
            }}
          >
            <SelectTrigger aria-labelledby={id} className="w-full">
              <SelectValue placeholder="Selecione uma resposta" />
            </SelectTrigger>
            <SelectContent>
              {question.choices.map((choice) => (
                <SelectItem key={choice.value} value={choice.value}>
                  {choice.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
};
