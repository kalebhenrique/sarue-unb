import React, { useImperativeHandle, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ExternalLink, Lock } from 'lucide-react';
import { openExternalUrl } from '@/lib/utils';
import { PlatformAccountsAccordion } from './PlatformAccountsAccordion';

export interface CredentialsStepProps {
  onSuccess: () => void;
  /** Referência imperativa da ação de concluir (o botão Entrar vive no footer do wizard) */
  finishActionRef?: React.Ref<{ finish: () => Promise<void> }>;
  /** Estado do passo para o chrome do wizard: há conta conectada? está ocupado? */
  onActiveChange?: (state: { connected: boolean; busy: boolean }) => void;
}

/**
 * Passo 2 do onboarding: título + accordion de plataformas compartilhado com a Settings.
 */
export const CredentialsStep: React.FC<CredentialsStepProps> = ({
  onSuccess,
  finishActionRef,
  onActiveChange,
}) => {
  const reduced = useReducedMotion();
  const accordionFinishRef = useRef<{ finish: () => Promise<void> } | null>(null);

  useImperativeHandle(finishActionRef, () => ({
    finish: async () => {
      await accordionFinishRef.current?.finish();
      onSuccess();
    },
  }));

  return (
    <div className="w-full">
      {/* Título do passo */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 26, delay: 0.05 }}
        className="mb-4"
      >
        <h2 className="text-2xl font-black tracking-tight text-black">Conecte suas plataformas</h2>
        <p className="text-xs sm:text-sm font-medium text-neutral-600 mt-1 flex items-start gap-1.5 leading-snug">
          <Lock className="w-3.5 h-3.5 stroke-[2.5] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Suas credenciais ficam criptografadas apenas neste dispositivo.{' '}
            <button
              type="button"
              onClick={() =>
                void openExternalUrl(
                  'https://kalebhenrique.github.io/sarue-unb/privacidade/',
                )
              }
              className="cursor-pointer font-bold underline underline-offset-2 hover:text-black focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue rounded-xs"
            >
              Como protegemos seus dados
              <ExternalLink className="inline w-3 h-3 stroke-[2.5] ml-1 -mt-0.5" aria-hidden="true" />
            </button>
          </span>
        </p>
      </motion.div>

      <PlatformAccountsAccordion
        showTeams={false}
        closeWhenAllConnected
        preSyncOnConnect
        finishActionRef={accordionFinishRef}
        onActiveChange={onActiveChange}
      />
    </div>
  );
};
