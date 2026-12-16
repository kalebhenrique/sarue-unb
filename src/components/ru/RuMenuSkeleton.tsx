import React from 'react';
import { Skeleton } from '@/components/ui';

const MAIN_DISH_WIDTHS = ['w-36', 'w-44', 'w-32'] as const;
const BENTO_CARDS = [
  { title: 'w-20', lines: ['w-4/5', 'w-3/5'] },
  { title: 'w-24', lines: ['w-3/4', 'w-2/3'] },
  { title: 'w-16', lines: ['w-5/6', 'w-1/2'] },
  { title: 'w-20', lines: ['w-2/3', 'w-4/5'] },
] as const;

/**
 * Skeleton fiel ao layout atual do cardápio do RU:
 * - Mobile: card unificado de pratos principais (3 linhas divididas) + bento grid 2 colunas.
 * - Desktop: 3 colunas de refeição (Café, Almoço, Jantar) com pratos principais e acompanhamentos.
 */
export const RuMenuSkeleton: React.FC = () => (
  <div role="status" aria-busy="true">
    <span className="sr-only">Carregando cardápio do RU...</span>

    {/* Mobile: Card unificado de Pratos Principais + Bento Grid 2 colunas */}
    <div className="md:hidden space-y-3">
      <div className="border-2 border-ink rounded-lg shadow-neo-sm overflow-hidden divide-y-2 divide-ink bg-paper">
        {MAIN_DISH_WIDTHS.map((width, idx) => (
          <div
            key={idx}
            className="px-3.5 py-3 flex items-center justify-between gap-3"
          >
            <Skeleton className="h-6 w-20 rounded-lg shrink-0" />
            <Skeleton className={`h-4 ${width}`} />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {BENTO_CARDS.map((card, idx) => (
          <div
            key={idx}
            className="bg-paper border-2 border-ink rounded-lg p-3 shadow-neo-sm space-y-2.5"
          >
            <Skeleton className={`h-3 ${card.title}`} />
            <div className="space-y-1.5">
              {card.lines.map((w, lIdx) => (
                <Skeleton key={lIdx} className={`h-4 ${w}`} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>

    {/* Desktop: 3 colunas de refeições */}
    <div className="hidden md:grid grid-cols-1 lg:grid-cols-3 gap-4">
      {[0, 1, 2].map((colIdx) => (
        <div
          key={colIdx}
          className="bg-paper border-2 border-ink rounded-lg p-4 shadow-neo space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <Skeleton className="w-9 h-9 rounded-lg shrink-0" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>

          <div className="border-2 border-ink/15 rounded-lg divide-y divide-ink/10 overflow-hidden">
            {MAIN_DISH_WIDTHS.map((w, idx) => (
              <div
                key={idx}
                className="px-3 py-2.5 flex items-center justify-between gap-2"
              >
                <Skeleton className="h-5 w-16 rounded-md shrink-0" />
                <Skeleton className={`h-4 ${w}`} />
              </div>
            ))}
          </div>

          <div className="space-y-3 pt-1">
            {[0, 1].map((gIdx) => (
              <div key={gIdx} className="space-y-1.5">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  </div>
);
