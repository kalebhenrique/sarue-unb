import React, { Suspense, lazy, useState } from "react";
import { DashboardScreen } from "./screens/DashboardScreen";
import { Sidebar, type NavTab } from "./components/Sidebar";
import { AppBootSkeleton } from "./components/boot/AppBootSkeleton";
import {
  PatchNotesSkeleton,
  ScreenSuspenseFallback,
} from "./components/boot/ScreenSuspenseFallback";
import { TooltipProvider, Toaster, ErrorBoundary, toast } from "@/components/ui";

const SCREEN_LOADERS: Partial<Record<NavTab, () => Promise<unknown>>> = {
  courses: () => import("./screens/CoursesScreen"),
  grade: () => import("./screens/GradeBuilderScreen"),
  calendar: () => import("./screens/CalendarScreen"),
  "my-course": () => import("./screens/MyCourseScreen"),
  evaluations: () => import("./screens/ProfessorEvaluationsScreen"),
  "institutional-evaluation": () =>
    import("./screens/InstitutionalEvaluationScreen"),
  settings: () => import("./screens/SettingsScreen"),
  notifications: () => import("./screens/NotificationsScreen"),
  ru: () => import("./screens/RuScreen"),
  wallet: () => import("./screens/WalletScreen"),
};

const preloadedTabs = new Set<NavTab>();

function preloadTab(tab: NavTab): void {
  if (preloadedTabs.has(tab)) return;
  const loader = SCREEN_LOADERS[tab];
  if (!loader) return;
  preloadedTabs.add(tab);
  void loader().catch(() => {
    preloadedTabs.delete(tab);
  });
}

const IDLE_PRELOAD_TABS: NavTab[] = [
  "courses",
  "ru",
  "notifications",
  "calendar",
  "my-course",
  "grade",
  "evaluations",
];

const OnboardingScreen = lazy(() =>
  import("./screens/OnboardingScreen").then((m) => ({
    default: m.OnboardingScreen,
  })),
);
const CoursesScreen = lazy(() =>
  import("./screens/CoursesScreen").then((m) => ({ default: m.CoursesScreen })),
);
const GradeBuilderScreen = lazy(() =>
  import("./screens/GradeBuilderScreen").then((m) => ({
    default: m.GradeBuilderScreen,
  })),
);
const CalendarScreen = lazy(() =>
  import("./screens/CalendarScreen").then((m) => ({
    default: m.CalendarScreen,
  })),
);
const MyCourseScreen = lazy(() =>
  import("./screens/MyCourseScreen").then((m) => ({
    default: m.MyCourseScreen,
  })),
);
const ProfessorEvaluationsScreen = lazy(() =>
  import("./screens/ProfessorEvaluationsScreen").then((m) => ({
    default: m.ProfessorEvaluationsScreen,
  })),
);
const InstitutionalEvaluationScreen = lazy(() =>
  import("./screens/InstitutionalEvaluationScreen").then((m) => ({
    default: m.InstitutionalEvaluationScreen,
  })),
);
const SettingsScreen = lazy(() =>
  import("./screens/SettingsScreen").then((m) => ({
    default: m.SettingsScreen,
  })),
);
const NotificationsScreen = lazy(() =>
  import("./screens/NotificationsScreen").then((m) => ({
    default: m.NotificationsScreen,
  })),
);
const RuScreen = lazy(() =>
  import("./screens/RuScreen").then((m) => ({ default: m.RuScreen })),
);
const WalletScreen = lazy(() =>
  import("./screens/WalletScreen").then((m) => ({ default: m.WalletScreen })),
);
const PatchNotesView = lazy(() =>
  import("./components/settings/PatchNotesView").then((m) => ({
    default: m.PatchNotesView,
  })),
);
import { useCredentials } from "./hooks/useCredentials";
import { useAppVersion, useUpdateAvailable } from "./hooks/useAppUpdater";
import { useVaultSync } from "./hooks/useVaultSync";
import { useDesktopRuSidebar } from "./hooks/useDesktopRuSidebar";
import { useMediaQuery } from "./hooks/useMediaQuery";
import {
  SyncProvider,
  useSync,
  subscribeToSyncComplete,
} from "./context/SyncContext";
import { DeadlineProvider } from "./context/DeadlineContext";
import { InstitutionalEvaluationProvider } from "./context/InstitutionalEvaluationContext";
import { WelcomeSyncDialog } from "./components/onboarding/WelcomeSyncDialog";
import { FeedbackWidget } from "./components/feedback/FeedbackWidget";
import { WithdrawalDeadlineDialog } from "./components/notifications/WithdrawalDeadlineDialog";
import { InstitutionalEvaluationReminderDialog } from "./components/notifications/InstitutionalEvaluationReminderDialog";
import { useContainer } from "./context/ContainerContext";
import {
  setOnboardingNotificationsBlocked,
  isDemoModeActive,
  type AcademicCalendar,
} from "./core";
import { NAVIGATE_EVENT } from "./lib/utils";
import { initSoundEffectsListener } from "./lib/sound-effects";
import { installAndroidBackBridge } from "./lib/android-back";
import { AccessibilityProvider } from "./context/AccessibilityContext";
import { ThemeProvider } from "./context/ThemeContext";

type AppStep = "onboarding" | "main";

/** Nome em pt-BR de cada aba — vai nos dados opt-in do feedback. */
const SCREEN_LABELS: Record<NavTab, string> = {
  home: "Início",
  courses: "Disciplinas",
  ru: "Cardápio RU",
  wallet: "Documentos",
  grade: "Minha Grade",
  calendar: "Calendário",
  evaluations: "Docentes",
  "institutional-evaluation": "Avaliação Institucional",
  "my-course": "Meu Curso",
  notifications: "Notificações",
  settings: "Configurações",
};

const AppShell: React.FC = () => {
  const { repos, useCases } = useContainer();
  const {
    hasCredentials,
    isLoading: isCheckingAuth,
    allCredentials,
  } = useCredentials();
  const {
    syncAll,
    reconnectTeams,
    completeOnboardingSync,
    isSyncing,
    isSlowConnection,
    isReconnectingTeams,
    teamsAuthErrorSeq,
    syncSuccessSeq,
    lastSyncedAt,
    steps: syncSteps,
  } = useSync();
  const hasUpdateAvailable = useUpdateAvailable();
  const appVersion = useAppVersion();
  const [changelogOpen, setChangelogOpen] = useState(false);
  const openChangelog = React.useCallback(() => setChangelogOpen(true), []);

  const connectedPlatforms = [
    allCredentials.sigaa ? "SIGAA" : null,
    allCredentials.aprender3 ? "Aprender 3" : null,
    allCredentials.teams?.isConnected ? "Microsoft Teams" : null,
  ].filter((p): p is string => Boolean(p));

  const [step, setStep] = useState<AppStep | null>(null);
  const isMobile = useMediaQuery("(max-width: 767px)");
  const { isHidden: isRuHiddenInDesktop } = useDesktopRuSidebar();
  const [currentTab, setCurrentTab] = useState<NavTab>("home");
  const mainRef = React.useRef<HTMLElement | null>(null);
  const leaveGuardRef = React.useRef<((nextTab: NavTab) => boolean) | null>(
    null,
  );
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [currentCalendar, setCurrentCalendar] =
    useState<AcademicCalendar | null>(null);
  const [hasLocalData, setHasLocalData] = useState<boolean | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [welcomeMode, setWelcomeMode] = useState<
    "credentials" | "transcript" | "explore"
  >("credentials");
  const [syncPopoverOpen, setSyncPopoverOpen] = useState(false);
  const [isFirstConnectionSync, setIsFirstConnectionSync] = useState(false);
  const [isDemoMode, setIsDemoMode] = useState(() => isDemoModeActive());

  useVaultSync(step === "main" && !isDemoMode);

  const handledTeamsAuthErrorSeqRef = React.useRef(0);
  React.useEffect(() => {
    if (
      teamsAuthErrorSeq > 0 &&
      teamsAuthErrorSeq !== handledTeamsAuthErrorSeqRef.current &&
      !isMobile
    ) {
      handledTeamsAuthErrorSeqRef.current = teamsAuthErrorSeq;
      setSyncPopoverOpen(true);
    }
  }, [teamsAuthErrorSeq, isMobile]);

  // Inicializa o feedback sonoro de cliques mecânicos
  React.useEffect(() => {
    return initSoundEffectsListener();
  }, []);

  // Botão voltar do Android: fecha overlays/subtelas ou exige toque duplo com toast para sair
  React.useEffect(() => {
    const EXIT_CONFIRM_WINDOW_MS = 2200;
    let lastRootBackAt = 0;
    let exitToastId: string | null = null;

    const clearExitPrompt = () => {
      lastRootBackAt = 0;
      if (exitToastId) {
        toast.close(exitToastId);
        exitToastId = null;
      }
    };

    return installAndroidBackBridge(
      () => {
        const now = Date.now();
        if (now - lastRootBackAt < EXIT_CONFIRM_WINDOW_MS) {
          clearExitPrompt();
          return false;
        }
        lastRootBackAt = now;
        if (exitToastId) {
          toast.close(exitToastId);
        }
        exitToastId = toast.add({
          title: "Pressione voltar novamente para sair",
          type: "info",
          timeout: EXIT_CONFIRM_WINDOW_MS,
        });
        return true;
      },
      clearExitPrompt,
    );
  }, []);

  // Preload gentil em idle das abas principais após o boot: mantém cold-start
  // rápido e elimina o flash de skeleton ao navegar entre abas no uso diário.
  React.useEffect(() => {
    if (step !== "main") return;
    let cancelled = false;
    let index = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;

    const scheduleNext = () => {
      if (cancelled || index >= IDLE_PRELOAD_TABS.length) return;
      const run = () => {
        if (cancelled) return;
        const tab = IDLE_PRELOAD_TABS[index++];
        if (tab) preloadTab(tab);
        timerId = setTimeout(scheduleNext, 120);
      };
      if (typeof window !== "undefined" && "requestIdleCallback" in window) {
        idleId = window.requestIdleCallback(run, { timeout: 1500 });
      } else {
        timerId = setTimeout(run, 120);
      }
    };

    timerId = setTimeout(scheduleNext, 900);
    return () => {
      cancelled = true;
      if (timerId !== null) clearTimeout(timerId);
      if (
        idleId !== null &&
        typeof window !== "undefined" &&
        "cancelIdleCallback" in window
      ) {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [step]);

  const transitionStep = React.useCallback((nextStep: AppStep) => {
    setOnboardingNotificationsBlocked(nextStep === "onboarding");
    setStep(nextStep);
  }, []);

  if (step === null) {
    if (hasLocalData === true) {
      setStep("main");
    } else if (hasLocalData === false && !isCheckingAuth) {
      setStep(hasCredentials ? "main" : "onboarding");
    }
  }

  React.useEffect(() => {
    if (step !== null) {
      setOnboardingNotificationsBlocked(step === "onboarding");
    }
  }, [step]);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [calendars, profile] = await Promise.all([
          useCases.getAcademicCalendar.execute(),
          repos.academicProfileRepo.getProfile(),
        ]);
        if (cancelled) return;
        if (calendars.length > 0) {
          const current = calendars.find((c) => c.isCurrent) || calendars[0];
          setCurrentCalendar(current);
        }

        if (profile) {
          setHasLocalData(true);
          return;
        }
        const courses = await repos.feedRepo.getCourses();
        if (!cancelled) setHasLocalData(courses.length > 0);
      } catch {
        if (!cancelled) setHasLocalData(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repos, useCases.getAcademicCalendar]);

  React.useEffect(() => {
    if (!isFirstConnectionSync) return;
    return subscribeToSyncComplete(() => {
      setIsFirstConnectionSync(false);
    });
  }, [isFirstConnectionSync]);

  const effectiveTab: NavTab =
    !isMobile &&
    (currentTab === "wallet" || (isRuHiddenInDesktop && currentTab === "ru"))
      ? "home"
      : currentTab;

  React.useLayoutEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [effectiveTab, step]);

  const handleSelectTab = React.useCallback(
    (tab: NavTab) => {
      setChangelogOpen(false);
      if (tab === effectiveTab) {
        mainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (leaveGuardRef.current && !leaveGuardRef.current(tab)) {
        return;
      }
      React.startTransition(() => {
        setCurrentTab(tab);
      });
    },
    [effectiveTab],
  );

  // Navegação disparada por componentes fora da árvore de tabs (ex.: sino de prazos)
  React.useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ tab: string }>).detail;
      if (detail?.tab) {
        const nextTab = detail.tab as NavTab;
        if (
          nextTab !== effectiveTab &&
          leaveGuardRef.current &&
          !leaveGuardRef.current(nextTab)
        ) {
          return;
        }
        React.startTransition(() => {
          setCurrentTab(nextTab);
        });
      }
    };
    window.addEventListener(NAVIGATE_EVENT, handler);
    return () => window.removeEventListener(NAVIGATE_EVENT, handler);
  }, [effectiveTab]);

  const registerLeaveGuard = React.useCallback(
    (guard: ((nextTab: NavTab) => boolean) | null) => {
      leaveGuardRef.current = guard;
    },
    [],
  );

  if (step === null) {
    return <AppBootSkeleton />;
  }

  // Fluxo 1: Onboarding animado em 4 passos (bem-vindo, funcionalidades, segurança, login)
  // Sem teste de hasCredentials aqui: conectar uma plataforma dentro do wizard acende
  // hasCredentials e, se o gate testasse, renderizaria o app principal por cima do wizard.
  if (step === "onboarding") {
    return (
      <Suspense fallback={<AppBootSkeleton />}>
        <OnboardingScreen
          onComplete={() => {
            setIsDemoMode(isDemoModeActive());
            setIsFirstConnectionSync(true);
            setWelcomeMode("credentials");
            transitionStep("main");
            // Ritual pós-cadastro: dialog abre; no desktop o popover abre ao dispensar o dialog
            setWelcomeOpen(true);
            completeOnboardingSync();
          }}
          onCompleteWithTranscript={() => {
            setIsDemoMode(false);
            setIsFirstConnectionSync(false);
            setWelcomeMode("transcript");
            transitionStep("main");
            setWelcomeOpen(true);
          }}
          onExplore={() => {
            setIsDemoMode(isDemoModeActive());
            setIsFirstConnectionSync(false);
            setWelcomeMode("explore");
            transitionStep("main");
            setWelcomeOpen(true);
          }}
        />
      </Suspense>
    );
  }

  // Fluxo 3: Aplicação Principal (Dashboard com Sidebar Colapsável)
  return (
    <DeadlineProvider>
      <InstitutionalEvaluationProvider>
        <Toaster />
        <div className="flex flex-col md:flex-row h-full bg-canvas bg-grid overflow-hidden">
          {/* Sidebar Colapsável com Botão de Sincronização no Canto Inferior */}
          <Sidebar
            currentTab={effectiveTab}
            onSelectTab={handleSelectTab}
            onPreloadTab={preloadTab}
            isCollapsed={isSidebarCollapsed}
            onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
            isSyncing={isSyncing}
            isInitialSync={isFirstConnectionSync && isSyncing}
            syncSuccessSeq={syncSuccessSeq}
            isSlowConnection={isSlowConnection}
            onSync={syncAll}
            lastSyncedAt={lastSyncedAt}
            hasConnectedAccounts={Boolean(hasCredentials) || isDemoMode}
            hasUpdateAvailable={hasUpdateAvailable}
            syncSteps={syncSteps}
            syncPopoverOpen={!isMobile && syncPopoverOpen}
            onSyncPopoverOpenChange={setSyncPopoverOpen}
            onReconnectTeams={reconnectTeams}
            isReconnectingTeams={isReconnectingTeams}
            onOpenChangelog={openChangelog}
          />

          {/* Área Central de Conteúdo (Sem Header global, títulos direto no corpo) */}
          <div className="order-1 md:order-none flex-1 flex flex-col min-h-0 overflow-hidden">
            <main
              ref={mainRef}
              className="flex-1 overflow-y-auto px-2.5 pt-3 pb-6 md:px-4 md:py-8"
            >
              <ErrorBoundary
                key={effectiveTab}
                onReset={() => setCurrentTab("home")}
              >
                <Suspense
                  fallback={
                    changelogOpen ? (
                      <PatchNotesSkeleton />
                    ) : (
                      <ScreenSuspenseFallback tab={effectiveTab} />
                    )
                  }
                >
                  {changelogOpen ? (
                    <PatchNotesView
                      currentVersion={appVersion}
                      onBack={() => setChangelogOpen(false)}
                    />
                  ) : (
                    <>
                  {effectiveTab === "home" && <DashboardScreen />}
                  {effectiveTab === "courses" && <CoursesScreen />}
                  {effectiveTab === "ru" && <RuScreen />}
                  {effectiveTab === "wallet" && isMobile && <WalletScreen />}
                  {effectiveTab === "grade" && (
                    <GradeBuilderScreen
                      onRegisterLeaveGuard={registerLeaveGuard}
                      onConfirmNavigate={(nextTab) => setCurrentTab(nextTab)}
                    />
                  )}
                  {effectiveTab === "calendar" && <CalendarScreen />}
                  {effectiveTab === "my-course" && (
                    <MyCourseScreen
                      onOpenSettings={() => setCurrentTab("settings")}
                      onOpenGrade={() => setCurrentTab("grade")}
                    />
                  )}
                  {effectiveTab === "evaluations" && (
                    <ProfessorEvaluationsScreen />
                  )}
                  {effectiveTab === "institutional-evaluation" && (
                    <InstitutionalEvaluationScreen
                      onBack={() => setCurrentTab("home")}
                      onRegisterLeaveGuard={registerLeaveGuard}
                      onConfirmNavigate={(nextTab) => setCurrentTab(nextTab)}
                    />
                  )}
                  {effectiveTab === "notifications" && (
                    <NotificationsScreen onOpenChangelog={openChangelog} />
                  )}
                  {effectiveTab === "settings" && (
                    <SettingsScreen
                      onResetCredentials={() => {
                        setSyncPopoverOpen(false);
                        setWelcomeOpen(false);
                        setIsFirstConnectionSync(false);
                        setIsDemoMode(isDemoModeActive());
                        transitionStep("onboarding");
                        setCurrentTab("home");
                      }}
                    />
                  )}
                    </>
                  )}
                </Suspense>
              </ErrorBoundary>
            </main>
          </div>
          {/* Feedback flutuante: adesivo de ação no canto inferior direito */}
          <FeedbackWidget screen={SCREEN_LABELS[effectiveTab]} />
          <WelcomeSyncDialog
            open={welcomeOpen}
            onOpenChange={(open) => {
              setWelcomeOpen(open);
              if (!open && !isMobile && welcomeMode === "credentials") {
                setSyncPopoverOpen(true);
              }
            }}
            mode={welcomeMode}
            platforms={connectedPlatforms}
            isSyncing={isSyncing}
            hasSyncError={Object.values(syncSteps).some(
              (s) => s.status === "error",
            )}
          />
          <WithdrawalDeadlineDialog calendar={currentCalendar} />
          <InstitutionalEvaluationReminderDialog blocked={welcomeOpen} />
        </div>
      </InstitutionalEvaluationProvider>
    </DeadlineProvider>
  );
};

const App: React.FC = () => (
  <AccessibilityProvider>
    <ThemeProvider>
      <SyncProvider>
        <TooltipProvider delay={150}>
          <AppShell />
        </TooltipProvider>
      </SyncProvider>
    </ThemeProvider>
  </AccessibilityProvider>
);

export { App };
