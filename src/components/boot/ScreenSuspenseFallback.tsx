import React from 'react';
import { Card, PageContainer, Skeleton } from '@/components/ui';
import { FeedListSkeleton } from '@/components/feed/FeedListSkeleton';
import { MyCourseSkeleton } from '@/components/my-course/MyCourseSkeleton';
import { NotificationsSkeleton } from '@/components/notifications/NotificationsSkeleton';
import { WalletSkeleton } from '@/components/wallet/WalletSkeleton';
import { RuMenuSkeleton } from '@/components/ru/RuMenuSkeleton';
import type { NavTab } from '@/components/Sidebar';

interface ScreenSuspenseFallbackProps {
  tab: NavTab;
}

/**
 * Placeholder padronizado do PageHeader (espelha page-header.tsx em mobile e desktop).
 */
const PageHeaderSkeleton: React.FC<{
  titleWidth?: string;
  withIcon?: boolean;
  desktopAction?: React.ReactNode;
  mobileAction?: React.ReactNode;
}> = ({
  titleWidth = 'w-36',
  withIcon = true,
  desktopAction,
  mobileAction,
}) => (
  <div
    aria-hidden="true"
    className="flex items-center justify-between gap-2 md:gap-4 min-h-10 md:min-h-0"
  >
    <div className="flex items-center gap-2 min-w-0 flex-1">
      {withIcon ? (
        <Skeleton className="hidden md:block size-4 rounded shrink-0" />
      ) : null}
      <Skeleton className={`h-6 md:h-7 ${titleWidth}`} />
    </div>
    {desktopAction ? (
      <div className="hidden md:flex items-center gap-2 shrink-0">
        {desktopAction}
      </div>
    ) : null}
    {mobileAction ? (
      <div className="flex md:hidden items-center gap-1.5 shrink-0">
        {mobileAction}
      </div>
    ) : null}
  </div>
);

/**
 * Fallback de Suspense mapeado para o skeleton fiel de cada tela,
 * evitando salto de layout e placeholders genéricos durante o carregamento lazy.
 */
export const ScreenSuspenseFallback: React.FC<ScreenSuspenseFallbackProps> = ({
  tab,
}) => {
  switch (tab) {
    case 'home':
      return (
        <PageContainer>
          <FeedListSkeleton />
        </PageContainer>
      );

    case 'my-course':
      return (
        <PageContainer>
          <MyCourseSkeleton />
        </PageContainer>
      );

    case 'notifications':
      return (
        <PageContainer>
          <PageHeaderSkeleton titleWidth="w-36" />
          <NotificationsSkeleton />
        </PageContainer>
      );

    case 'wallet':
      return (
        <div className="max-w-4xl mx-auto pb-4 md:pb-12 space-y-5">
          <PageHeaderSkeleton titleWidth="w-32" withIcon={false} />
          <WalletSkeleton />
        </div>
      );

    case 'courses':
      return (
        <PageContainer>
          <PageHeaderSkeleton titleWidth="w-32" />

          {/* Toolbar unificada full-width (espelha CoursesScreen) */}
          <div
            aria-hidden="true"
            className="bg-paper border-2 border-ink rounded-xl p-2.5 md:p-4 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow)"
          >
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
              <div className="inline-flex items-center h-9 px-1">
                <Skeleton className="h-4 w-48 sm:w-56" />
              </div>
              <Skeleton className="h-9 w-full sm:w-64 rounded-lg" />
            </div>
          </div>

          <div
            role="status"
            aria-busy="true"
            className="grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            <span className="sr-only">Carregando disciplinas...</span>
            {[1, 2, 3, 4].map((i) => (
              <Card
                key={i}
                className="bg-paper rounded-lg p-5 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center gap-1.5 mb-2.5">
                    <Skeleton className="h-5 w-14 rounded-full" />
                    <Skeleton className="h-5 w-20 rounded-full" />
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                  <Skeleton className="h-5 w-4/5 rounded-md mb-3" />
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <Skeleton className="size-3.5 rounded shrink-0" />
                      <Skeleton className="h-3.5 w-44" />
                    </div>
                    <div className="flex items-center gap-2">
                      <Skeleton className="size-3.5 rounded shrink-0" />
                      <Skeleton className="h-3.5 w-32" />
                    </div>
                    <div className="flex items-center gap-2">
                      <Skeleton className="size-3.5 rounded shrink-0" />
                      <Skeleton className="h-3.5 w-28" />
                    </div>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t-2 border-black/10 flex justify-between items-center">
                  <Skeleton className="h-4 w-28 rounded-md" />
                  <Skeleton className="h-4 w-16 rounded-md" />
                </div>
              </Card>
            ))}
          </div>
        </PageContainer>
      );

    case 'evaluations':
      return (
        <PageContainer>
          <PageHeaderSkeleton titleWidth="w-28" />
          <div role="status" aria-busy="true" className="space-y-4">
            <span className="sr-only">Carregando avaliações de professores...</span>
            <Card className="p-6 space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-2/3" />
            </Card>
            {[1, 2, 3].map((i) => (
              <Card key={i} className="p-6 space-y-4">
                <div className="flex justify-between">
                  <div className="space-y-2 w-2/3">
                    <Skeleton className="h-5 w-32" />
                    <Skeleton className="h-6 w-3/4" />
                  </div>
                  <Skeleton className="h-12 w-20" />
                </div>
                <Skeleton className="h-20 w-full" />
              </Card>
            ))}
          </div>
        </PageContainer>
      );

    case 'institutional-evaluation':
      return (
        <PageContainer>
          <PageHeaderSkeleton titleWidth="w-52" />
          <div
            role="status"
            aria-busy="true"
            className="lg:flex lg:items-start lg:gap-5 space-y-4 lg:space-y-0"
          >
            <span className="sr-only">Carregando avaliação institucional...</span>
            <Card className="hidden lg:block w-72 shrink-0 p-4 space-y-3">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-2 w-full" />
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-10 w-full rounded-lg" />
              ))}
            </Card>
            <Card className="flex-1 p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-2">
                  <Skeleton className="h-5 w-48" />
                  <Skeleton className="h-3.5 w-28" />
                </div>
                <Skeleton className="h-5 w-12" />
              </div>
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="pt-3 border-t-2 border-black/15 space-y-2.5"
                >
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-9 w-full rounded-lg" />
                </div>
              ))}
            </Card>
          </div>
        </PageContainer>
      );

    case 'ru':
      return (
        <PageContainer>
          <PageHeaderSkeleton
            titleWidth="w-36"
            desktopAction={<Skeleton className="h-9 w-40 rounded-xl" />}
            mobileAction={<Skeleton className="h-10 w-10 rounded-xl" />}
          />
          <RuMenuSkeleton />
          <div
            aria-hidden="true"
            className="bg-paper border-2 border-ink rounded-lg p-4 sm:p-5 shadow-neo-sm md:shadow-neo space-y-3"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b-2 border-black/15">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-5 w-16 rounded-lg" />
            </div>
            <Skeleton className="h-8 w-28" />
          </div>
        </PageContainer>
      );

    case 'grade':
      return (
        <PageContainer>
          <PageHeaderSkeleton titleWidth="w-36" />

          {/* GradeToolbar unificada (espelha GradeToolbar.tsx) */}
          <div
            aria-hidden="true"
            className="bg-paper border-2 border-ink rounded-xl p-2.5 md:p-4 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow)"
          >
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
              <div className="inline-flex items-center h-9 px-1">
                <Skeleton className="h-4 w-44 sm:w-56" />
              </div>
              <Skeleton className="h-9 w-full sm:w-64 rounded-lg" />
            </div>
          </div>

          {/* ScheduleTimetable (mesma grade semanal no mobile e no desktop + legenda) */}
          <Card
            role="status"
            aria-busy="true"
            className="bg-paper rounded-lg p-3 md:p-5 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) space-y-3 md:space-y-4"
          >
            <span className="sr-only">Carregando grade horária...</span>

            {/* Cabeçalho Desktop */}
            <div className="hidden md:flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <Skeleton className="size-8 rounded-lg shrink-0" />
                <div className="space-y-1">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
              <Skeleton className="h-8 w-28 rounded-lg" />
            </div>

            {/* Cabeçalho Mobile */}
            <div className="flex md:hidden items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-5 w-12 rounded-md" />
              </div>
              <Skeleton className="h-8 w-8 rounded-lg" />
            </div>

            {/* Grade semanal (Horário + 5 dias, igual ao ScheduleTimetable) */}
            <div className="space-y-1.5 overflow-hidden">
              <div className="grid grid-cols-[66px_repeat(5,minmax(0,1fr))] sm:grid-cols-[88px_repeat(5,minmax(0,1fr))] gap-1.5">
                {[0, 1, 2, 3, 4, 5].map((col) => (
                  <Skeleton key={col} className="h-6 w-full rounded-md" />
                ))}
              </div>
              {[0, 1, 2, 3, 4, 5].map((row) => (
                <div
                  key={row}
                  className="grid grid-cols-[66px_repeat(5,minmax(0,1fr))] sm:grid-cols-[88px_repeat(5,minmax(0,1fr))] gap-1.5"
                >
                  {[0, 1, 2, 3, 4, 5].map((col) => (
                    <Skeleton
                      key={col}
                      className="h-10 sm:h-12 w-full rounded-md"
                    />
                  ))}
                </div>
              ))}
            </div>

            {/* Legenda das disciplinas */}
            <div className="pt-2.5 border-t-2 border-black/10 space-y-2">
              <Skeleton className="h-3 w-36" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2">
                {[1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-9 w-full rounded-lg" />
                ))}
              </div>
            </div>
          </Card>
        </PageContainer>
      );

    case 'calendar':
      return (
        <PageContainer>
          <PageHeaderSkeleton
            titleWidth="w-32"
            desktopAction={<Skeleton className="h-9 w-32 rounded-xl" />}
            mobileAction={
              <>
                <Skeleton className="h-10 w-10 rounded-xl" />
                <Skeleton className="h-10 w-10 rounded-xl" />
              </>
            }
          />

          <div role="status" aria-busy="true" className="space-y-3 md:space-y-6">
            <span className="sr-only">Carregando calendário...</span>

            {/* CalendarToolbar (espelha CalendarToolbar.tsx) */}
            <div className="bg-paper border-2 border-ink rounded-xl p-2 md:p-4 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) md:space-y-4">
              <div className="flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2 md:gap-3">
                <div className="flex items-center gap-1 sm:gap-2">
                  <Skeleton className="h-8 sm:h-9 w-36 sm:w-56 rounded-xl" />
                  <Skeleton className="h-8 sm:h-9 w-12 sm:w-16 rounded-xl" />
                </div>
                <Skeleton className="h-8 sm:h-9 w-24 sm:w-36 rounded-xl" />
              </div>
              <div className="hidden md:flex items-center justify-between gap-2 pt-3 border-t-2 border-black/10">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-7 w-28 rounded-full" />
                  <Skeleton className="h-7 w-24 rounded-full" />
                  <Skeleton className="h-7 w-24 rounded-full" />
                </div>
                <Skeleton className="h-8 w-44 rounded-lg" />
              </div>
            </div>

            {/* Grade Mensal (h-11 no mobile, md:min-h-[104px] no desktop) + Agenda do Dia */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <Card className="lg:col-span-7 xl:col-span-8 p-2.5 md:p-4 space-y-2">
                <div className="grid grid-cols-7 gap-1 md:gap-2">
                  {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                    <Skeleton key={d} className="h-4 w-7 mx-auto rounded" />
                  ))}
                </div>
                <div className="space-y-1 md:space-y-2">
                  {[0, 1, 2, 3, 4].map((week) => (
                    <div
                      key={week}
                      className="grid grid-cols-7 gap-1 md:gap-2"
                    >
                      {[0, 1, 2, 3, 4, 5, 6].map((day) => (
                        <Skeleton
                          key={day}
                          className="h-11 md:min-h-[104px] w-full rounded-lg"
                        />
                      ))}
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="lg:col-span-5 xl:col-span-4 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b-2 border-black/10">
                  <Skeleton className="h-5 w-36" />
                  <Skeleton className="h-8 w-8 rounded-lg" />
                </div>
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="p-3 rounded-lg border-2 border-black/10 space-y-1.5"
                  >
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                ))}
              </Card>
            </div>
          </div>
        </PageContainer>
      );

    case 'settings':
    default:
      return (
        <PageContainer>
          <PageHeaderSkeleton titleWidth="w-40" />
          <div role="status" aria-busy="true" className="space-y-4 md:space-y-6">
            <span className="sr-only">Carregando configurações...</span>
            {[1, 2, 3].map((i) => (
              <Card key={i} className="p-5 space-y-3">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-4 w-2/3" />
                <div className="pt-2 space-y-2.5">
                  <Skeleton className="h-10 w-full rounded-lg" />
                  <Skeleton className="h-10 w-full rounded-lg" />
                </div>
              </Card>
            ))}
          </div>
        </PageContainer>
      );
  }
};

export const PatchNotesSkeleton: React.FC = () => (
  <PageContainer>
    <PageHeaderSkeleton
      titleWidth="w-56"
      desktopAction={<Skeleton className="h-8 w-28 rounded-xl" />}
      mobileAction={<Skeleton className="h-10 w-10 rounded-xl" />}
    />
    <div role="status" aria-busy="true">
      <span className="sr-only">Carregando novidades e patch notes...</span>
      <Card className="w-full p-4 sm:p-6">
        <div className="space-y-6">
          {[1, 2, 3].map((entry) => (
            <section
              key={entry}
              className="border-b-2 border-ink/15 pb-6 last:border-b-0 last:pb-0 space-y-2.5"
            >
              <div className="flex items-center gap-2">
                <Skeleton className="h-8 w-16 rounded-full" />
                <Skeleton className="ml-auto h-3.5 w-20" />
              </div>
              <Skeleton className="h-6 w-3/4" />
              <div className="space-y-1.5 pt-0.5">
                {[0, 1, 2, 3, 4, 5].map((item) => (
                  <div key={item} className="flex items-start gap-2">
                    <Skeleton className="mt-1.5 size-1.5 shrink-0 rounded-[2px]" />
                    <Skeleton
                      className={`h-4 ${item % 3 === 2 ? "w-2/3" : "w-full"}`}
                    />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </Card>
    </div>
  </PageContainer>
);
