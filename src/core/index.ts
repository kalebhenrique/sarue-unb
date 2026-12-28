// Entities
export * from './domain/entities/feed-item';
export * from './domain/entities/credential';
export * from './domain/entities/course';
export * from './domain/entities/grade';
export * from './domain/entities/academic-profile';
export * from './domain/entities/ira-scenario';
export * from './domain/entities/academic-calendar';
export * from './domain/entities/deadline-notification';
export * from './domain/entities/professor-evaluation';
export * from './domain/entities/user-calendar-event';
export * from './domain/entities/google-calendar-sync';
export * from './domain/entities/notification-settings';
export * from './domain/entities/user-backup';
export * from './domain/entities/vault';
export * from './domain/entities/institutional-evaluation';
// Domain Utils
export * from './domain/utils/grade-acronym';
export * from './domain/utils/course-shift';
export * from './domain/utils/absence-calculator';
export * from './domain/utils/grade-formula-calculator';
export * from './domain/utils/semester';
export * from './domain/utils/profanity-filter';
export * from './domain/utils/ru-menu-formatter';
export * from './domain/utils/ru-menu-notification';
export * from './domain/utils/ru-statement';
export * from './domain/utils/semester-history';
export * from './domain/utils/discipline-mention';
export * from './domain/utils/icalendar';
export * from './domain/utils/institutional-evaluation';
export * from './domain/utils/schedule-filter';
export * from './domain/utils/schedule-suggester';

// Interfaces / Ports
export * from './domain/interfaces/credentials-repo.interface';
export * from './domain/interfaces/sync-repo.interface';
export * from './domain/interfaces/feed-repo.interface';
export * from './domain/interfaces/deadline-notification-repo.interface';
export * from './domain/interfaces/os-notifier.interface';
export * from './domain/interfaces/grade-repo.interface';
export * from './domain/interfaces/academic-profile-repo.interface';
export * from './domain/interfaces/ira-scenario-repo.interface';
export * from './domain/interfaces/professor-evaluation-repo.interface';
export * from './domain/interfaces/user-events-repo.interface';
export * from './domain/interfaces/vault-storage.interface';
export * from './domain/interfaces/google-calendar-repo.interface';

// Use Cases
export * from './application/save-credentials.use-case';
export * from './application/get-credentials.use-case';
export * from './application/sync-platforms.use-case';
export * from './application/get-feed.use-case';
export * from './application/evaluate-deadline-notifications.use-case';
export * from './application/get-courses.use-case';
export * from './application/get-departments.use-case';
export * from './application/get-semesters.use-case';
export * from './application/scrape-classes.use-case';
export * from './application/solve-schedule.use-case';
export * from './application/manage-grade.use-case';
export * from './application/manage-academic-profile.use-case';
export * from './application/get-flowchart.use-case';
export * from './application/parse-transcript.use-case';
export * from './application/calculate-ira.use-case';
export * from './application/build-ira-scenario.use-case';
export * from './application/manage-ira-scenario.use-case';
export * from './application/get-academic-calendar.use-case';
export * from './application/get-professor-evaluations.use-case';
export * from './application/manage-user-events.use-case';
export * from './application/get-unified-calendar-events.use-case';
export * from './application/export-calendar-ics.use-case';
export * from './application/sync-google-calendar.use-case';
export * from './application/enter-demo-mode.use-case';

// DI Container
// Nota: repositórios concretos (adapters) não são exportados aqui de propósito.
// O único lugar que os conhece é o container.
export * from './container';

// Seeds
export * from './seeds/academic-profile.seed';
export * from './seeds/demo-data.seed';
export * from './infrastructure/demo-mode.service';
export * from './infrastructure/ru-wallet.service';
export * from './infrastructure/network-sync-settings.service';
export * from './infrastructure/notification-settings.service';
export * from './infrastructure/discipline-grades.service';
export * from './infrastructure/ru-notification.service';
export * from './infrastructure/user-backup.service';
export * from './infrastructure/vault-sync.service';
export * from './infrastructure/student-documents.service';
export * from './infrastructure/sigaa-enrollment.service';
export * from './infrastructure/sigaa-links.service';
export * from './infrastructure/google-calendar-sync-settings.service';
export * from './infrastructure/calendar-export.service';
export * from './infrastructure/institutional-evaluation.service';
export {
  isOnboardingNotificationsBlocked,
  setOnboardingNotificationsBlocked,
  subscribeOnboardingNotificationsGate,
} from './infrastructure/tauri-os-notifier';

