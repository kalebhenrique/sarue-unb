import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, CalendarClock, ClipboardCheck } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui';
import { formatIsoDateBr, getEvaluationDaysLeft } from '@/core';
import { useInstitutionalEvaluation } from '@/context/InstitutionalEvaluationContext';

export interface InstitutionalEvaluationReminderDialogProps {
  /** Impede empilhamento com outros dialogs de boot (ex.: boas-vindas). */
  blocked?: boolean;
}

export const InstitutionalEvaluationReminderDialog: React.FC<
  InstitutionalEvaluationReminderDialogProps
> = ({ blocked = false }) => {
  const {
    primaryPending,
    shouldShowReminderModal,
    openEvaluation,
    dismissReminder,
  } = useInstitutionalEvaluation();
  const reduced = useReducedMotion();

  if (blocked || !shouldShowReminderModal || !primaryPending) {
    return null;
  }

  const springy = reduced
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 320, damping: 20 };

  const daysLeft = getEvaluationDaysLeft(primaryPending.responseEndsOn);
  const isUrgent = daysLeft <= 2;
  const deadlineLabel =
    daysLeft === 0
      ? 'Último dia hoje'
      : daysLeft === 1
        ? 'Resta 1 dia'
        : `Até ${formatIsoDateBr(primaryPending.responseEndsOn)}`;

  return (
    <Dialog
      open={true}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          dismissReminder(primaryPending.sigaaId);
        }
      }}
    >
      <DialogContent showCloseButton={true} className="sm:max-w-md text-center">
        <DialogHeader className="items-center text-center">
          <div
            className="relative mx-auto flex items-center justify-center"
            aria-hidden
          >
            <motion.div
              initial={
                reduced ? false : { scale: 0.4, rotate: -10, opacity: 0 }
              }
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={springy}
            >
              <img
                src="/sarue-hi.png"
                alt="Mascote Saruê lembrando da Avaliação Institucional"
                className="size-40 md:size-44 object-contain select-none pointer-events-none"
              />
            </motion.div>
          </div>

          <DialogTitle className="text-2xl font-black">
            Avaliação Institucional aberta!
          </DialogTitle>

          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <motion.span
              initial={reduced ? false : { scale: 0, y: 8, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={reduced ? { duration: 0 } : { ...springy, delay: 0.25 }}
              className="px-3 py-1 bg-platform-sigaa text-ink font-bold text-xs border-2 border-ink rounded-full shadow-[2px_2px_0px_0px_var(--neo-shadow)] inline-flex items-center gap-1.5"
            >
              <ClipboardCheck className="w-3.5 h-3.5 stroke-[2.5] shrink-0" aria-hidden />
              <span>SIGAA · {primaryPending.semester}</span>
            </motion.span>

            <motion.span
              initial={reduced ? false : { scale: 0, y: 8, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={reduced ? { duration: 0 } : { ...springy, delay: 0.33 }}
              className={`px-3 py-1 ${
                isUrgent ? 'bg-neo-danger text-white' : 'bg-neo-yellow text-ink'
              } font-bold text-xs border-2 border-ink rounded-full shadow-[2px_2px_0px_0px_var(--neo-shadow)] inline-flex items-center gap-1.5 tabular-nums`}
            >
              <CalendarClock className="w-3.5 h-3.5 stroke-[2.5] shrink-0" aria-hidden />
              <span>{deadlineLabel}</span>
            </motion.span>
          </div>

          <DialogDescription className="text-sm font-medium text-neutral-600 leading-relaxed pt-1">
            Suas respostas são anônimas e ajudam a melhorar as disciplinas e o ensino na UnB. Dá para responder tudo por aqui em etapas rápidas — e se quiser deixar para depois, o lembrete fica nas suas Notificações.
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => dismissReminder(primaryPending.sigaaId)}
            className="w-full sm:w-auto"
          >
            <span>Lembrar depois</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => openEvaluation(primaryPending.sigaaId)}
            className="w-full sm:w-auto sm:min-w-40"
          >
            <span>Responder agora</span>
            <ArrowRight className="w-4 h-4 stroke-[2.5]" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
