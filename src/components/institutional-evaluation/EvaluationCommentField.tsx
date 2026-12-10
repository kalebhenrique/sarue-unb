import React, { useId, useState } from 'react';
import { ChevronDown, ChevronUp, MessageSquarePlus, MessageSquareText } from 'lucide-react';
import {
  countSigaaCommentBytes,
  getCommentAllRecipientValue,
  getFieldValue,
  MAX_EVALUATION_COMMENT_BYTES,
  type EvaluationAnswers,
  type InstitutionalEvaluationComment,
  type InstitutionalEvaluationTarget,
} from '@/core';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui';
import { cn } from '@/lib/utils';

export interface EvaluationCommentFieldProps {
  comment: InstitutionalEvaluationComment;
  target?: InstitutionalEvaluationTarget;
  edits: EvaluationAnswers;
  onChange: (patch: EvaluationAnswers) => void;
  disabled: boolean;
}

export const EvaluationCommentField: React.FC<EvaluationCommentFieldProps> = ({
  comment,
  target,
  edits,
  onChange,
  disabled,
}) => {
  const id = useId();
  const value = getFieldValue(edits, comment.field, comment.text);
  const hasText = value.trim().length > 0;
  const [expanded, setExpanded] = useState(false);

  const byteCount = countSigaaCommentBytes(value);
  const isOverLimit = byteCount > MAX_EVALUATION_COMMENT_BYTES;
  const instructorField = comment.instructorField;
  const isGeneral = !target && comment.label === 'Comentários gerais';

  const handleTextChange = (nextText: string) => {
    const patch: EvaluationAnswers = { [comment.field]: nextText };
    const allRecipient = getCommentAllRecipientValue(comment);
    if (target && instructorField && allRecipient !== undefined) {
      patch[instructorField] = allRecipient;
    }
    onChange(patch);
  };

  const toggleLabel = target
    ? hasText
      ? 'Comentário adicionado'
      : 'Adicionar comentário opcional'
    : hasText
      ? `${comment.label} (adicionado)`
      : `Adicionar ${comment.label.toLowerCase()}`;

  return (
    <div className="px-4 py-3.5 sm:px-5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-controls={`${id}-panel`}
        className="w-full flex items-center justify-between gap-2 text-left py-1 rounded-lg text-xs font-bold text-neutral-600 hover:text-black transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neo-blue"
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          {hasText ? (
            <MessageSquareText className="w-4 h-4 shrink-0 text-blue-ink stroke-[2.25]" />
          ) : (
            <MessageSquarePlus className="w-4 h-4 shrink-0 text-neutral-500 stroke-[2.25]" />
          )}
          <span className={cn('truncate', hasText && 'text-black')}>
            {toggleLabel}
          </span>
        </span>
        {expanded ? (
          <ChevronUp className="w-4 h-4 shrink-0 text-neutral-500" />
        ) : (
          <ChevronDown className="w-4 h-4 shrink-0 text-neutral-500" />
        )}
      </button>

      {expanded && (
        <div id={`${id}-panel`} className="mt-3 space-y-2.5">
          {target ? (
            <p id={`${id}-hint`} className="text-xs font-medium text-neutral-500">
              {instructorField
                ? 'Este comentário será compartilhado com todos os docentes da turma.'
                : `Este comentário será direcionado a ${target.instructor}.`}
            </p>
          ) : isGeneral ? (
            <p id={`${id}-hint`} className="text-xs font-medium text-neutral-500">
              Deixe sugestões ou observações gerais sobre o semestre, se desejar.
            </p>
          ) : null}

          <textarea
            id={id}
            rows={3}
            disabled={disabled}
            value={value}
            aria-label={target ? 'Comentário opcional sobre a turma' : comment.label}
            aria-describedby={target || isGeneral ? `${id}-hint` : undefined}
            aria-invalid={isOverLimit}
            placeholder="Escreva aqui seu comentário (opcional)..."
            onChange={(e) => handleTextChange(e.currentTarget.value)}
            className={cn(
              'w-full rounded-lg border-2 border-ink bg-canvas px-3 py-2.5 text-sm font-medium text-black placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neo-blue disabled:opacity-50 resize-y',
              isOverLimit && 'border-neo-danger focus-visible:ring-neo-danger',
            )}
          />

          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
            {isOverLimit ? (
              <span className="text-ink-error">
                Limite de 600 bytes do SIGAA excedido (emojis ocupam mais espaço).
              </span>
            ) : (
              <span className="text-neutral-500">Opcional</span>
            )}
            <span
              className={cn(
                'tabular-nums',
                isOverLimit ? 'text-ink-error font-bold' : 'text-neutral-500',
              )}
            >
              {byteCount}/{MAX_EVALUATION_COMMENT_BYTES}
            </span>
          </div>

          {!target && instructorField && comment.instructorChoices.length > 0 && (
            <div className="pt-1 space-y-1.5">
              <label
                id={`${id}-recipient`}
                htmlFor={`${id}-select`}
                className="block text-xs font-bold text-black"
              >
                Docente referente ao comentário
              </label>
              <Select
                disabled={disabled}
                value={getFieldValue(edits, instructorField, comment.instructorAnswer)}
                onValueChange={(next) => {
                  if (next !== null) onChange({ [instructorField]: next });
                }}
              >
                <SelectTrigger
                  id={`${id}-select`}
                  aria-labelledby={`${id}-recipient`}
                  className="w-full"
                >
                  <SelectValue placeholder="Selecione um docente" />
                </SelectTrigger>
                <SelectContent>
                  {comment.instructorChoices.map((choice) => (
                    <SelectItem key={choice.value} value={choice.value}>
                      {choice.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
