import type { ICredentialsRepository } from './domain/interfaces/credentials-repo.interface';
import type { ISyncRepository } from './domain/interfaces/sync-repo.interface';
import type { IFeedRepository } from './domain/interfaces/feed-repo.interface';
import type { IGradeRepository } from './domain/interfaces/grade-repo.interface';
import type { IAcademicProfileRepository } from './domain/interfaces/academic-profile-repo.interface';
import type { IIraScenarioRepository } from './domain/interfaces/ira-scenario-repo.interface';
import type { IDeadlineNotificationRepository } from './domain/interfaces/deadline-notification-repo.interface';
import type { IOSNotifier } from './domain/interfaces/os-notifier.interface';
import type { IProfessorEvaluationRepository } from './domain/interfaces/professor-evaluation-repo.interface';
import type { IUserEventsRepository } from './domain/interfaces/user-events-repo.interface';
import type { IVaultStoragePort } from './domain/interfaces/vault-storage.interface';
import type { IGoogleCalendarRepository } from './domain/interfaces/google-calendar-repo.interface';

import { SaveCredentialsUseCase } from './application/save-credentials.use-case';
import { GetCredentialsUseCase } from './application/get-credentials.use-case';
import { SyncPlatformsUseCase } from './application/sync-platforms.use-case';
import { GetFeedUseCase } from './application/get-feed.use-case';
import { EvaluateDeadlineNotificationsUseCase } from './application/evaluate-deadline-notifications.use-case';
import { GetCoursesUseCase } from './application/get-courses.use-case';
import { GetDepartmentsUseCase } from './application/get-departments.use-case';
import { GetSemestersUseCase } from './application/get-semesters.use-case';
import { ScrapeClassesUseCase } from './application/scrape-classes.use-case';
import { SolveScheduleUseCase } from './application/solve-schedule.use-case';
import { ManageGradeUseCase } from './application/manage-grade.use-case';
import { ManageAcademicProfileUseCase } from './application/manage-academic-profile.use-case';
import { GetFlowchartUseCase } from './application/get-flowchart.use-case';
import { ParseHistoricoUseCase } from './application/parse-transcript.use-case';
import { GetAcademicCalendarUseCase } from './application/get-academic-calendar.use-case';
import { CalculateIraUseCase } from './application/calculate-ira.use-case';
import { BuildIraScenarioUseCase } from './application/build-ira-scenario.use-case';
import { ManageIraScenarioUseCase } from './application/manage-ira-scenario.use-case';
import { EnterDemoModeUseCase } from './application/enter-demo-mode.use-case';
import { GetProfessorEvaluationsUseCase } from './application/get-professor-evaluations.use-case';
import { ManageUserEventsUseCase } from './application/manage-user-events.use-case';
import { GetUnifiedCalendarEventsUseCase } from './application/get-unified-calendar-events.use-case';
import { ExportCalendarIcsUseCase } from './application/export-calendar-ics.use-case';
import { SyncGoogleCalendarUseCase } from './application/sync-google-calendar.use-case';

import { StrongholdCredentialsRepository } from './infrastructure/stronghold-credentials.repo';
import { TauriSyncRepository } from './infrastructure/tauri-sync.repo';
import { InMemorySyncRepository } from './infrastructure/in-memory-sync.repo';
import { SqliteFeedRepository } from './infrastructure/sqlite-feed.repo';
import { InMemoryFeedRepository } from './infrastructure/in-memory-feed.repo';
import { TauriGradeRepository } from './infrastructure/tauri-grade.repo';
import { InMemoryGradeRepository } from './infrastructure/in-memory-grade.repo';
import { TauriAcademicProfileRepository } from './infrastructure/tauri-academic-profile.repo';
import { InMemoryAcademicProfileRepository } from './infrastructure/in-memory-academic-profile.repo';
import { SqliteIraScenarioRepository } from './infrastructure/sqlite-ira-scenario.repo';
import { InMemoryIraScenarioRepository } from './infrastructure/in-memory-ira-scenario.repo';
import { SqliteDeadlineNotificationRepository } from './infrastructure/sqlite-deadline-notification.repo';
import { InMemoryDeadlineNotificationRepository } from './infrastructure/in-memory-deadline-notification.repo';
import { TauriOSNotifier } from './infrastructure/tauri-os-notifier';
import { NullNotifier } from './infrastructure/tauri-os-notifier';
import { TauriProfessorEvaluationRepository } from './infrastructure/tauri-professor-evaluation.repo';
import { InMemoryProfessorEvaluationRepository } from './infrastructure/in-memory-professor-evaluation.repo';
import { SqliteUserEventsRepository } from './infrastructure/sqlite-user-events.repo';
import { InMemoryUserEventsRepository } from './infrastructure/in-memory-user-events.repo';
import { TauriVaultStorageAdapter } from './infrastructure/tauri-vault-storage.adapter';
import { InMemoryVaultStorageAdapter } from './infrastructure/in-memory-vault-storage.adapter';
import { TauriGoogleCalendarRepository } from './infrastructure/tauri-google-calendar.repo';
import { InMemoryGoogleCalendarRepository } from './infrastructure/in-memory-google-calendar.repo';
import { getNotificationSettings } from './infrastructure/notification-settings.service';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface Repositories {
  credentialsRepo: ICredentialsRepository;
  syncRepo: ISyncRepository;
  feedRepo: IFeedRepository;
  gradeRepo: IGradeRepository;
  academicProfileRepo: IAcademicProfileRepository;
  iraScenarioRepo: IIraScenarioRepository;
  deadlineNotificationRepo: IDeadlineNotificationRepository;
  osNotifier: IOSNotifier;
  professorEvaluationRepo: IProfessorEvaluationRepository;
  userEventsRepo: IUserEventsRepository;
  vaultStorage: IVaultStoragePort;
  googleCalendarRepo: IGoogleCalendarRepository;
}

export interface UseCases {
  saveCredentials: SaveCredentialsUseCase;
  getCredentials: GetCredentialsUseCase;
  syncPlatforms: SyncPlatformsUseCase;
  getFeed: GetFeedUseCase;
  evaluateDeadlines: EvaluateDeadlineNotificationsUseCase;
  getCourses: GetCoursesUseCase;
  getDepartments: GetDepartmentsUseCase;
  getSemesters: GetSemestersUseCase;
  scrapeClasses: ScrapeClassesUseCase;
  solveSchedule: SolveScheduleUseCase;
  manageGrade: ManageGradeUseCase;
  manageAcademicProfile: ManageAcademicProfileUseCase;
  calculateIra: CalculateIraUseCase;
  buildIraScenario: BuildIraScenarioUseCase;
  manageIraScenario: ManageIraScenarioUseCase;
  getFlowchart: GetFlowchartUseCase;
  parseHistorico: ParseHistoricoUseCase;
  getAcademicCalendar: GetAcademicCalendarUseCase;
  getProfessorEvaluations: GetProfessorEvaluationsUseCase;
  manageUserEvents: ManageUserEventsUseCase;
  getUnifiedCalendarEvents: GetUnifiedCalendarEventsUseCase;
  exportCalendarIcs: ExportCalendarIcsUseCase;
  syncGoogleCalendar: SyncGoogleCalendarUseCase;
  enterDemoMode: EnterDemoModeUseCase;
}

export interface Container {
  repos: Repositories;
  useCases: UseCases;
}

export interface ContainerOverrides {
  repos?: Partial<Repositories>;
}

export function createContainer(overrides?: ContainerOverrides): Container {
  const tauri = isTauriRuntime();

  const strongholdCredentialsRepo =
    overrides?.repos?.credentialsRepo instanceof StrongholdCredentialsRepository
      ? overrides.repos.credentialsRepo
      : new StrongholdCredentialsRepository();

  const credentialsRepo: ICredentialsRepository =
    overrides?.repos?.credentialsRepo ?? strongholdCredentialsRepo;

  const syncRepo: ISyncRepository =
    overrides?.repos?.syncRepo ??
    (tauri ? new TauriSyncRepository(credentialsRepo) : new InMemorySyncRepository());

  const feedRepo: IFeedRepository =
    overrides?.repos?.feedRepo ??
    (tauri ? new SqliteFeedRepository() : new InMemoryFeedRepository());

  const gradeRepo: IGradeRepository =
    overrides?.repos?.gradeRepo ??
    (tauri ? new TauriGradeRepository() : new InMemoryGradeRepository());

  const academicProfileRepo: IAcademicProfileRepository =
    overrides?.repos?.academicProfileRepo ??
    (tauri ? new TauriAcademicProfileRepository() : new InMemoryAcademicProfileRepository());

  const iraScenarioRepo: IIraScenarioRepository =
    overrides?.repos?.iraScenarioRepo ??
    (tauri ? new SqliteIraScenarioRepository() : new InMemoryIraScenarioRepository());

  const deadlineNotificationRepo: IDeadlineNotificationRepository =
    overrides?.repos?.deadlineNotificationRepo ??
    (tauri
      ? new SqliteDeadlineNotificationRepository()
      : new InMemoryDeadlineNotificationRepository());

  const osNotifier: IOSNotifier =
    overrides?.repos?.osNotifier ?? (tauri ? new TauriOSNotifier() : new NullNotifier());

  const professorEvaluationRepo: IProfessorEvaluationRepository =
    overrides?.repos?.professorEvaluationRepo ??
    (tauri
      ? new TauriProfessorEvaluationRepository()
      : new InMemoryProfessorEvaluationRepository());

  const userEventsRepo: IUserEventsRepository =
    overrides?.repos?.userEventsRepo ??
    (tauri ? new SqliteUserEventsRepository() : new InMemoryUserEventsRepository());

  const vaultStorage: IVaultStoragePort =
    overrides?.repos?.vaultStorage ??
    (tauri ? new TauriVaultStorageAdapter() : new InMemoryVaultStorageAdapter());

  const googleCalendarRepo: IGoogleCalendarRepository =
    overrides?.repos?.googleCalendarRepo ??
    (tauri
      ? new TauriGoogleCalendarRepository(strongholdCredentialsRepo)
      : new InMemoryGoogleCalendarRepository());

  const repos: Repositories = {
    credentialsRepo,
    syncRepo,
    feedRepo,
    gradeRepo,
    academicProfileRepo,
    iraScenarioRepo,
    deadlineNotificationRepo,
    osNotifier,
    professorEvaluationRepo,
    userEventsRepo,
    vaultStorage,
    googleCalendarRepo,
  };

  const getAcademicCalendar = new GetAcademicCalendarUseCase();
  const getUnifiedCalendarEvents = new GetUnifiedCalendarEventsUseCase(
    userEventsRepo,
    getAcademicCalendar,
    feedRepo,
  );

  const manageGradeUseCase = new ManageGradeUseCase(gradeRepo);

  const useCases: UseCases = {
    saveCredentials: new SaveCredentialsUseCase(credentialsRepo, feedRepo),
    getCredentials: new GetCredentialsUseCase(credentialsRepo),
    syncPlatforms: new SyncPlatformsUseCase(syncRepo, feedRepo),
    getFeed: new GetFeedUseCase(feedRepo, deadlineNotificationRepo),
    evaluateDeadlines: new EvaluateDeadlineNotificationsUseCase(
      feedRepo,
      deadlineNotificationRepo,
      osNotifier,
      () => getNotificationSettings().deadlines,
    ),
    getCourses: new GetCoursesUseCase(feedRepo),
    getDepartments: new GetDepartmentsUseCase(gradeRepo),
    getSemesters: new GetSemestersUseCase(gradeRepo),
    scrapeClasses: new ScrapeClassesUseCase(gradeRepo),
    solveSchedule: new SolveScheduleUseCase(gradeRepo),
    manageGrade: manageGradeUseCase,
    manageAcademicProfile: new ManageAcademicProfileUseCase(
      academicProfileRepo,
      gradeRepo
    ),
    calculateIra: new CalculateIraUseCase(),
    buildIraScenario: new BuildIraScenarioUseCase(),
    manageIraScenario: new ManageIraScenarioUseCase(iraScenarioRepo),
    getFlowchart: new GetFlowchartUseCase(),
    parseHistorico: new ParseHistoricoUseCase(),
    getAcademicCalendar,
    getProfessorEvaluations: new GetProfessorEvaluationsUseCase(
      professorEvaluationRepo,
      gradeRepo,
    ),
    manageUserEvents: new ManageUserEventsUseCase(userEventsRepo),
    getUnifiedCalendarEvents,
    exportCalendarIcs: new ExportCalendarIcsUseCase(getUnifiedCalendarEvents),
    syncGoogleCalendar: new SyncGoogleCalendarUseCase(
      googleCalendarRepo,
      getUnifiedCalendarEvents,
    ),
    enterDemoMode: new EnterDemoModeUseCase(
      feedRepo,
      academicProfileRepo,
      iraScenarioRepo,
      manageGradeUseCase,
    ),
  };

  return {
    repos,
    useCases,
  };
}
