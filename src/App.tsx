import React, { useState } from 'react';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { CoursesScreen } from './screens/CoursesScreen';
import { GradeBuilderScreen } from './screens/GradeBuilderScreen';
import { CalendarScreen } from './screens/CalendarScreen';
import { MyCourseScreen } from './screens/MyCourseScreen';
import { ProfessorEvaluationsScreen } from './screens/ProfessorEvaluationsScreen';
import { InstitutionalEvaluationScreen } from './screens/InstitutionalEvaluationScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { NotificationsScreen } from './screens/NotificationsScreen';
import { RuScreen } from './screens/RuScreen';
import { WalletScreen } from './screens/WalletScreen';
import { Sidebar, type NavTab } from './components/Sidebar';
import { AppBootSkeleton } from './components/boot/AppBootSkeleton';
import { TooltipProvider, Toaster, ErrorBoundary } from '@/components/ui';
import { useCredentials } from './hooks/useCredentials';
import { useUpdateAvailable } from './hooks/useAppUpdater';
import { useVaultSync } from './hooks/useVaultSync';
import { useDesktopRuSidebar } from './hooks/useDesktopRuSidebar';
import { useMediaQuery } from './hooks/useMediaQuery';
import { SyncProvider, useSync, subscribeToSyncComplete } from './context/SyncContext';
import { DeadlineProvider } from './context/DeadlineContext';
import { InstitutionalEvaluationProvider } from './context/InstitutionalEvaluationContext';
import { WelcomeSyncDialog } from './components/onboarding/WelcomeSyncDialog';
import { FeedbackWidget } from './components/feedback/FeedbackWidget';
import { WithdrawalDeadlineDialog } from './components/notifications/WithdrawalDeadlineDialog';
import { InstitutionalEvaluationReminderDialog } from './components/notifications/InstitutionalEvaluationReminderDialog';
import { useContainer } from './context/ContainerContext';
import {
  setOnboardingNotificationsBlocked,
  isDemoModeActive,
  type AcademicCalendar,
} from './core';
import { NAVIGATE_EVENT } from './lib/utils';
import { initSoundEffectsListener } from './lib/sound-effects';
import { AccessibilityProvider } from './context/AccessibilityContext';
import { ThemeProvider } from './context/ThemeContext';

type AppStep = 'onboarding' | 'main';

/** Nome em pt-BR de cada aba — vai nos dados opt-in do feedback. */
const SCREEN_LABELS: Record<NavTab, string> = {
  home: 'Início',
  courses: 'Disciplinas',
  ru: 'Cardápio RU',
  wallet: 'Documentos',
  grade: 'Minha Grade',
  calendar: 'Calendário',
  evaluations: 'Docentes',
  'institutional-evaluation': 'Avaliação Institucional',
  'my-course': 'Meu Curso',
  notifications: 'Notificações',
  settings: 'Configurações',
};

const AppShell: React.FC = () => {
  const { repos, useCases } = useContainer();
  const { hasCredentials, isLoading: isCheckingAuth, allCredentials } = useCredentials();
  const {
    syncAll,
    reconnectTeams,
    completeOnboardingSync,
    isSyncing,
    isSlowConnection,
    isReconnectingTeams,
    teamsAuthErrorSeq,
    lastSyncedAt,
    steps: syncSteps,
  } = useSync();
  const hasUpdateAvailable = useUpdateAvailable();

  // Plataformas de fato conectadas (ordem do cofre), para o dialog de boas-vindas
  const connectedPlatforms = [
    allCredentials.sigaa ? 'SIGAA' : null,
    allCredentials.aprender3 ? 'Aprender 3' : null,
    allCredentials.teams?.isConnected ? 'Microsoft Teams' : null,
  ].filter((p): p is string => Boolean(p));

  const [step, setStep] = useState<AppStep | null>(null);
  const isMobile = useMediaQuery('(max-width: 767px)');
  const { isHidden: isRuHiddenInDesktop } = useDesktopRuSidebar();
  const [currentTab, setCurrentTab] = useState<NavTab>('home');
  const mainRef = React.useRef<HTMLElement | null>(null);
  const leaveGuardRef = React.useRef<((nextTab: NavTab) => boolean) | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [currentCalendar, setCurrentCalendar] = useState<AcademicCalendar | null>(null);
  // Indica se o app já foi usado antes: perfil acadêmico salvo ou cursos no
  // feed (SQLite persistente) provam uma sessão anterior, mesmo que o cofre
  // de credenciais esteja vazio ou indisponível.
  const [hasLocalData, setHasLocalData] = useState<boolean | null>(null);
  // Ritual pós-cadastro: dialog de boas-vindas abre ao entrar; ao dispensá-lo,
  // o popover de andamento abre ancorado no botão de Sincronização da Sidebar.
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [welcomeMode, setWelcomeMode] = useState<'credentials' | 'transcript' | 'explore'>('credentials');
  const [syncPopoverOpen, setSyncPopoverOpen] = useState(false);
  // Mantém o ícone "Mais" mobile girando continuamente até o fim do primeiro scraping pós-onboarding
  const [isFirstConnectionSync, setIsFirstConnectionSync] = useState(false);
  // Modo Demonstração: entrado pelo botão do onboarding ou restaurado no boot
  // (fast-path de dados locais) para o badge da Sidebar e o banner de Settings.
  const [isDemoMode, setIsDemoMode] = useState(() => isDemoModeActive());

  // Sincronização automática opcional com o Vault local (pasta escolhida pelo usuário)
  useVaultSync(step === 'main' && !isDemoMode);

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

  const transitionStep = React.useCallback((nextStep: AppStep) => {
    setOnboardingNotificationsBlocked(nextStep === 'onboarding');
    setStep(nextStep);
  }, []);

  // Usuário recorrente pula o onboarding na abertura do app: credenciais salvas
  // ou dados locais de uso anterior entram direto em 'main' usando o cache do
  // SQLite, sem forçar sync imediato (confia no ciclo de 6h e no botão manual).
  // Fast-path Tauri 2: se o SQLite já confirmou dados locais (hasLocalData === true),
  // entra em 'main' imediatamente sem ficar preso no AppBootSkeleton esperando o
  // Argon2id do Stronghold terminar. A decisão ocorre no primeiro render elegível,
  // antes de sair do AppBootSkeleton — sem flash de OnboardingScreen e sem efeito.
  if (step === null) {
    if (hasLocalData === true) {
      setStep('main');
    } else if (hasLocalData === false && !isCheckingAuth) {
      setStep(hasCredentials ? 'main' : 'onboarding');
    }
  }

  React.useEffect(() => {
    if (step !== null) {
      setOnboardingNotificationsBlocked(step === 'onboarding');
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

  // Carteirinha é exclusiva do mobile; Cardápio RU pode ser ocultado na sidebar desktop
  const effectiveTab: NavTab =
    !isMobile &&
    (currentTab === 'wallet' || (isRuHiddenInDesktop && currentTab === 'ru'))
      ? 'home'
      : currentTab;

  // Reseta o scroll do container <main> antes do paint sempre que a aba muda
  React.useLayoutEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [effectiveTab, step]);

  const handleSelectTab = React.useCallback(
    (tab: NavTab) => {
      if (tab === effectiveTab) {
        mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (leaveGuardRef.current && !leaveGuardRef.current(tab)) {
        return;
      }
      setCurrentTab(tab);
    },
    [effectiveTab],
  );

  // Navegação disparada por componentes fora da árvore de tabs (ex.: sino de prazos)
  React.useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ tab: string }>).detail;
      if (detail?.tab) {
        const nextTab = detail.tab as NavTab;
        if (nextTab !== effectiveTab && leaveGuardRef.current && !leaveGuardRef.current(nextTab)) {
          return;
        }
        setCurrentTab(nextTab);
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

  // A tela de verificação existe só para o arranque do app. Com o fast-path,
  // se o SQLite já encontrou dados locais (hasLocalData === true), não bloqueia
  // esperando o Argon2id do Stronghold.
  if (step === null) {
    return <AppBootSkeleton />;
  }

  // Fluxo 1: Onboarding animado em 4 passos (bem-vindo, funcionalidades, segurança, login)
  // Sem teste de hasCredentials aqui: conectar uma plataforma dentro do wizard acende
  // hasCredentials e, se o gate testasse, renderizaria o app principal por cima do wizard.
  if (step === 'onboarding') {
    return (
      <OnboardingScreen
        onComplete={() => {
          setIsDemoMode(isDemoModeActive());
          setIsFirstConnectionSync(true);
          setWelcomeMode('credentials');
          transitionStep('main');
          // Ritual pós-cadastro: dialog abre; no desktop o popover abre ao dispensar o dialog
          setWelcomeOpen(true);
          completeOnboardingSync();
        }}
        onCompleteWithTranscript={() => {
          setIsDemoMode(false);
          setIsFirstConnectionSync(false);
          setWelcomeMode('transcript');
          transitionStep('main');
          setWelcomeOpen(true);
        }}
        onExplore={() => {
          setIsDemoMode(isDemoModeActive());
          setIsFirstConnectionSync(false);
          setWelcomeMode('explore');
          transitionStep('main');
          setWelcomeOpen(true);
        }}
      />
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
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
        isSyncing={isSyncing}
        isInitialSync={isFirstConnectionSync && isSyncing}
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
      />

      {/* Área Central de Conteúdo (Sem Header global, títulos direto no corpo) */}
      <div className="order-1 md:order-none flex-1 flex flex-col min-h-0 overflow-hidden">
        <main ref={mainRef} className="flex-1 overflow-y-auto px-2.5 pt-3 pb-6 md:px-4 md:py-8">
          <ErrorBoundary key={effectiveTab} onReset={() => setCurrentTab('home')}>
            {effectiveTab === 'home' && <DashboardScreen />}
            {effectiveTab === 'courses' && <CoursesScreen />}
            {effectiveTab === 'ru' && <RuScreen />}
            {effectiveTab === 'wallet' && isMobile && <WalletScreen />}
            {effectiveTab === 'grade' && (
              <GradeBuilderScreen
                onRegisterLeaveGuard={registerLeaveGuard}
                onConfirmNavigate={(nextTab) => setCurrentTab(nextTab)}
              />
            )}
            {effectiveTab === 'calendar' && <CalendarScreen />}
            {effectiveTab === 'my-course' && <MyCourseScreen onOpenSettings={() => setCurrentTab('settings')} />}
            {effectiveTab === 'evaluations' && <ProfessorEvaluationsScreen />}
            {effectiveTab === 'institutional-evaluation' && (
              <InstitutionalEvaluationScreen
                onBack={() => setCurrentTab('home')}
                onRegisterLeaveGuard={registerLeaveGuard}
                onConfirmNavigate={(nextTab) => setCurrentTab(nextTab)}
              />
            )}
            {effectiveTab === 'notifications' && <NotificationsScreen />}
            {effectiveTab === 'settings' && (
              <SettingsScreen
                onResetCredentials={() => {
                  setSyncPopoverOpen(false);
                  setWelcomeOpen(false);
                  setIsFirstConnectionSync(false);
                  setIsDemoMode(isDemoModeActive());
                  transitionStep('onboarding');
                  setCurrentTab('home');
                }}
              />
            )}
          </ErrorBoundary>
        </main>
      </div>
      {/* Feedback flutuante: adesivo de ação no canto inferior direito */}
      <FeedbackWidget screen={SCREEN_LABELS[effectiveTab]} />
      <WelcomeSyncDialog
        open={welcomeOpen}
        onOpenChange={(open) => {
          setWelcomeOpen(open);
          if (!open && !isMobile && welcomeMode === 'credentials') {
            setSyncPopoverOpen(true);
          }
        }}
        mode={welcomeMode}
        platforms={connectedPlatforms}
        isSyncing={isSyncing}
        hasSyncError={Object.values(syncSteps).some((s) => s.status === 'error')}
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
