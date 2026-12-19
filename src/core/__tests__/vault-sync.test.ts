import { describe, it, expect, beforeEach } from 'vitest';
import {
  BACKUP_APP_ID,
  VAULT_FILENAME,
  disconnectVault,
  filterPortableBackupSettings,
  getVaultConfig,
  inspectVaultDirectory,
  linkVaultDirectory,
  parseUserBackupJson,
  resetDisciplineUserDataCacheForTests,
  syncVault,
  type UserCalendarEvent,
  type VaultFilePayload,
} from '@/core';
import { InMemoryAcademicProfileRepository } from '../infrastructure/in-memory-academic-profile.repo';
import { InMemoryUserEventsRepository } from '../infrastructure/in-memory-user-events.repo';
import { InMemoryIraScenarioRepository } from '../infrastructure/in-memory-ira-scenario.repo';
import { InMemoryFeedRepository } from '../infrastructure/in-memory-feed.repo';
import { InMemoryGradeRepository } from '../infrastructure/in-memory-grade.repo';
import { InMemoryVaultStorageAdapter } from '../infrastructure/in-memory-vault-storage.adapter';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

function createTestRepos() {
  return {
    academicProfileRepo: new InMemoryAcademicProfileRepository(),
    userEventsRepo: new InMemoryUserEventsRepository(),
    iraScenarioRepo: new InMemoryIraScenarioRepository(),
    feedRepo: new InMemoryFeedRepository(),
    gradeRepo: new InMemoryGradeRepository(),
  };
}

function makeEvent(
  id: string,
  title: string,
  updatedAt: string,
): UserCalendarEvent {
  return {
    id,
    title,
    date: '2026-12-10',
    allDay: true,
    category: 'exam',
    notify: true,
    isCompleted: false,
    createdAt: updatedAt,
    updatedAt,
  };
}

describe('vault-sync.service (arquivo único sarue-vault.json)', () => {
  const VAULT_DIR = '/Users/student/Drive/Sarue Vault';

  beforeEach(() => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
    resetDisciplineUserDataCacheForTests();
    disconnectVault();
  });

  it('inicializa uma pasta vazia gravando um único sarue-vault.json compatível com Importar Backup', async () => {
    const repos = createTestRepos();
    await repos.userEventsRepo.saveEvent(
      makeEvent('ev-1', 'Prova de Cálculo 2', '2026-12-05T10:00:00.000Z'),
    );

    const vaultStorage = new InMemoryVaultStorageAdapter({ supported: true });
    vaultStorage.seedDirectory(VAULT_DIR);

    const inspection = await inspectVaultDirectory(vaultStorage, VAULT_DIR);
    expect(inspection.hasExistingData).toBe(false);

    const { config, result } = await linkVaultDirectory(
      { location: VAULT_DIR, displayName: 'Sarue Vault' },
      'use-local',
      { repos, vaultStorage, appVersion: '0.5.3' },
    );

    expect(config.location).toBe(VAULT_DIR);
    expect(getVaultConfig()?.location).toBe(VAULT_DIR);
    expect(result.pushedCategories).toContain('calendarEvents');
    expect(vaultStorage.listRawFilenames(VAULT_DIR)).toEqual([VAULT_FILENAME]);

    const rawVault = vaultStorage.getRawFile(VAULT_DIR, VAULT_FILENAME)!;
    const payload = JSON.parse(rawVault) as VaultFilePayload;
    expect(payload.app).toBe(BACKUP_APP_ID);
    expect(payload.data.calendarEvents).toHaveLength(1);
    expect(payload.data.calendarEvents?.[0].title).toBe('Prova de Cálculo 2');

    // Compatibilidade direta com o parser de Backup Manual!
    const parsedAsManualBackup = parseUserBackupJson(rawVault);
    expect(parsedAsManualBackup.availableCategories).toContain('calendarEvents');
  });

  it('propaga pull e deleções remotas quando apenas o Vault mudou (3-way hash)', async () => {
    const repos = createTestRepos();
    await repos.userEventsRepo.saveEvent(
      makeEvent('ev-1', 'Prova 1', '2026-12-05T10:00:00.000Z'),
    );
    await repos.userEventsRepo.saveEvent(
      makeEvent('ev-2', 'Prova 2', '2026-12-05T10:05:00.000Z'),
    );

    const vaultStorage = new InMemoryVaultStorageAdapter({ supported: true });
    vaultStorage.seedDirectory(VAULT_DIR);

    await linkVaultDirectory(
      { location: VAULT_DIR, displayName: 'Sarue Vault' },
      'use-local',
      { repos, vaultStorage, appVersion: '0.5.3' },
    );

    // Outro dispositivo deletou ev-1 e atualizou ev-2 no arquivo único
    const current = JSON.parse(
      vaultStorage.getRawFile(VAULT_DIR, VAULT_FILENAME)!,
    ) as VaultFilePayload;
    current.exportedAt = '2026-12-05T12:00:00.000Z';
    current.deviceId = 'dev-outro';
    current.data.calendarEvents = [
      makeEvent('ev-2', 'Prova 2 (atualizada)', '2026-12-05T12:00:00.000Z'),
    ];
    await vaultStorage.writeFile(
      VAULT_DIR,
      VAULT_FILENAME,
      JSON.stringify(current, null, 2),
    );

    const syncRes = await syncVault({
      repos,
      vaultStorage,
      appVersion: '0.5.3',
    });

    expect(syncRes?.pulledCategories).toContain('calendarEvents');
    const localAfter = await repos.userEventsRepo.getEvents();
    expect(localAfter).toHaveLength(1);
    expect(localAfter[0].id).toBe('ev-2');
    expect(localAfter[0].title).toBe('Prova 2 (atualizada)');
  });

  it('faz push quando apenas o dispositivo local mudou desde o último sync', async () => {
    const repos = createTestRepos();
    const vaultStorage = new InMemoryVaultStorageAdapter({ supported: true });
    vaultStorage.seedDirectory(VAULT_DIR);

    await linkVaultDirectory(
      { location: VAULT_DIR, displayName: 'Sarue Vault' },
      'use-local',
      { repos, vaultStorage, appVersion: '0.5.3' },
    );

    await repos.userEventsRepo.saveEvent(
      makeEvent('ev-local', 'Trabalho de ED', '2026-12-05T14:00:00.000Z'),
    );

    const syncRes = await syncVault({
      repos,
      vaultStorage,
      appVersion: '0.5.3',
    });

    expect(syncRes?.pushedCategories).toContain('calendarEvents');
    const parsed = JSON.parse(
      vaultStorage.getRawFile(VAULT_DIR, VAULT_FILENAME)!,
    ) as VaultFilePayload;
    expect(parsed.data.calendarEvents?.map((e) => e.id)).toEqual(['ev-local']);
  });

  it('mescla item-a-item por updatedAt quando local e remoto mudam simultaneamente', async () => {
    const repos = createTestRepos();
    await repos.userEventsRepo.saveEvent(
      makeEvent('ev-shared', 'Original', '2026-12-05T09:00:00.000Z'),
    );

    const vaultStorage = new InMemoryVaultStorageAdapter({ supported: true });
    vaultStorage.seedDirectory(VAULT_DIR);

    await linkVaultDirectory(
      { location: VAULT_DIR, displayName: 'Sarue Vault' },
      'use-local',
      { repos, vaultStorage, appVersion: '0.5.3' },
    );

    // Edição local
    await repos.userEventsRepo.saveEvent(
      makeEvent('ev-shared', 'Editado Local', '2026-12-05T10:00:00.000Z'),
    );
    await repos.userEventsRepo.saveEvent(
      makeEvent('ev-only-local', 'Só Local', '2026-12-05T10:30:00.000Z'),
    );

    // Edição remota simultânea no mesmo arquivo
    const remote = JSON.parse(
      vaultStorage.getRawFile(VAULT_DIR, VAULT_FILENAME)!,
    ) as VaultFilePayload;
    remote.exportedAt = '2026-12-05T11:00:00.000Z';
    remote.deviceId = 'dev-android';
    remote.data.calendarEvents = [
      makeEvent('ev-shared', 'Editado Android', '2026-12-05T11:00:00.000Z'),
      makeEvent('ev-only-remote', 'Só Android', '2026-12-05T11:00:00.000Z'),
    ];
    await vaultStorage.writeFile(
      VAULT_DIR,
      VAULT_FILENAME,
      JSON.stringify(remote, null, 2),
    );

    const syncRes = await syncVault({
      repos,
      vaultStorage,
      appVersion: '0.5.3',
    });

    expect(syncRes?.mergedCategories).toContain('calendarEvents');
    const localAfter = await repos.userEventsRepo.getEvents();
    const byId = new Map(localAfter.map((e) => [e.id, e]));
    expect(byId.size).toBe(3);
    expect(byId.get('ev-shared')?.title).toBe('Editado Android');
    expect(byId.get('ev-only-local')?.title).toBe('Só Local');
    expect(byId.get('ev-only-remote')?.title).toBe('Só Android');
  });

  it('filtra preferências específicas de dispositivo em filterPortableBackupSettings', () => {
    const portable = filterPortableBackupSettings({
      theme: 'dark',
      uiZoom: 1.15,
      reduceAnimations: true,
      soundEffects: false,
      hideRuDesktopSidebar: true,
      ruCampus: 'Darcy Ribeiro',
      syncOnlyOnWifi: true,
      backgroundRun: true,
      autostart: true,
      gradeShift: 'matutino',
    });

    expect(portable).toEqual({
      theme: 'dark',
      reduceAnimations: true,
      soundEffects: false,
      ruCampus: 'Darcy Ribeiro',
      gradeShift: 'matutino',
    });
  });

  it('reaproveita cache remoto via statFile sem reler disco ou criar probe no sync no-op', async () => {
    const repos = createTestRepos();
    await repos.userEventsRepo.saveEvent(
      makeEvent('ev-cache', 'Seminário', '2026-12-05T10:00:00.000Z'),
    );

    const vaultStorage = new InMemoryVaultStorageAdapter({ supported: true });
    vaultStorage.seedDirectory(VAULT_DIR);

    await linkVaultDirectory(
      { location: VAULT_DIR, displayName: 'Sarue Vault' },
      'use-local',
      { repos, vaultStorage, appVersion: '0.7.3' },
    );

    const readsBefore = vaultStorage.readFilesCallCount;
    const validatesBefore = vaultStorage.validateDirectoryCallCount;

    const syncRes = await syncVault({
      repos,
      vaultStorage,
      appVersion: '0.7.3',
    });

    expect(syncRes?.pulledCategories).toEqual([]);
    expect(syncRes?.pushedCategories).toEqual([]);
    expect(syncRes?.mergedCategories).toEqual([]);
    expect(vaultStorage.readFilesCallCount).toBe(readsBefore);
    expect(vaultStorage.validateDirectoryCallCount).toBe(validatesBefore);
  });
});
