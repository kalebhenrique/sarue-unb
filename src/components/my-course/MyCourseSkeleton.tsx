import React from 'react';
import { Skeleton } from '@/components/ui';

// Larguras determinísticas — página viva, não fileira de blocos iguais
const SEMESTERS = [
  { rows: 5, codes: ['w-16', 'w-20', 'w-14', 'w-20', 'w-16'] },
  { rows: 4, codes: ['w-20', 'w-14', 'w-16', 'w-20'] },
  { rows: 5, codes: ['w-14', 'w-16', 'w-20', 'w-14', 'w-16'] },
  { rows: 3, codes: ['w-16', 'w-20', 'w-14'] },
] as const;

const FILTER_PILLS = ['w-20', 'w-32', 'w-28', 'w-24', 'w-28'] as const;

/**
 * Placeholder da tela Meu Curso: espelha a geometria exata das seções reais
 * (cabeçalho com botão Menu no desktop e ícone no mobile, métricas, "Cursando agora",
 * barra de controles com busca + Lista/Mapa e lista por semestre)
 * para a troca skeleton → conteúdo acontecer sem salto de layout (@DESIGN.md).
 */
export const MyCourseSkeleton: React.FC = () => {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">Carregando dados do curso...</span>

      {/* Cabeçalho da Página (título + botão Menu no desktop / ícone no mobile) */}
      <div className="flex items-center justify-between gap-3 mb-4 md:mb-6">
        <div className="space-y-1.5 min-w-0">
          <Skeleton className="h-7 w-52 sm:w-64" />
          <Skeleton className="hidden md:block h-3.5 w-24" />
        </div>
        <Skeleton className="md:hidden h-9 w-9 rounded-xl shrink-0" />
        <Skeleton className="hidden md:block h-8 w-24 rounded-xl shrink-0" />
      </div>

      {/* Painel de Métricas e Integralização */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="bg-paper border-2 border-ink rounded-xl p-4 shadow-neo-sm md:shadow-neo"
          >
            <div className="flex items-center justify-between mb-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-8 w-8 rounded-lg" />
            </div>
            <Skeleton className="h-8 w-16 mb-2" />
            <Skeleton className="h-3.5 w-full rounded-full mb-2" />
            <Skeleton className="h-2 w-36" />
          </div>
        ))}
      </div>

      {/* Painel "Cursando agora" */}
      <div className="bg-pastel-blue border-2 border-ink rounded-lg p-4 mb-6 shadow-neo-sm md:shadow-neo">
        <div className="flex items-center gap-2 mb-3">
          <Skeleton className="h-3.5 w-28" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 rounded-lg" />
          ))}
        </div>
      </div>

      {/* Lista de disciplinas: card único com busca + segmented e filtros no desktop */}
      <section className="bg-paper border-2 border-ink rounded-lg shadow-neo-sm md:shadow-neo overflow-hidden">
        <div className="p-4 border-b-2 border-ink md:space-y-5">
          <div className="flex items-center gap-2">
            <Skeleton className="hidden md:block h-10 flex-1 rounded-xl" />
            <Skeleton className="h-9 w-full md:w-40 rounded-xl shrink-0" />
          </div>
          <div className="hidden md:flex md:flex-wrap items-center gap-2">
            {FILTER_PILLS.map((w, i) => (
              <Skeleton key={i} className={`h-9 ${w} rounded-xl`} />
            ))}
          </div>
        </div>
        {SEMESTERS.map((sem, si) => (
          <div key={si} className={si > 0 ? 'border-t-2 border-ink' : ''}>
            <div className="px-4 py-2.5 bg-paper">
              <Skeleton className="h-3 w-32" />
            </div>
            <div className="px-4 py-3 space-y-2.5">
              {sem.codes.slice(0, sem.rows).map((w, ri) => (
                <div key={ri} className="flex items-center gap-3">
                  <Skeleton className={`h-6 ${w} rounded-md shrink-0`} />
                  <Skeleton className={`h-3 flex-1 max-w-xs ${ri % 2 === 0 ? 'max-w-sm' : ''}`} />
                  <Skeleton className="h-6 w-6 rounded-md shrink-0 ml-auto" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
};
