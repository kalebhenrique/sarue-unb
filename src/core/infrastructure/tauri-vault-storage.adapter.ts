import type {
  IVaultStoragePort,
  PickedVaultDirectory,
  VaultDirectoryValidation,
  VaultFileEntry,
  VaultFileStat,
} from '../domain/interfaces/vault-storage.interface';

export class TauriVaultStorageAdapter implements IVaultStoragePort {
  isSupported(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  }

  async pickDirectory(): Promise<PickedVaultDirectory | null> {
    const { commands } = await import('./bindings');
    const res = await commands.pickVaultDirectory();
    if (res.status === 'error') {
      throw new Error(res.error);
    }
    return res.data ?? null;
  }

  async validateDirectory(location: string): Promise<VaultDirectoryValidation> {
    const { commands } = await import('./bindings');
    const res = await commands.validateVaultDirectory(location);
    if (res.status === 'error') {
      return { valid: false, reason: res.error };
    }
    return {
      valid: res.data.valid,
      reason: res.data.reason ?? undefined,
    };
  }

  async statFile(
    location: string,
    filename: string,
  ): Promise<VaultFileStat | null> {
    const { commands } = await import('./bindings');
    const res = await commands.statVaultFile(location, filename);
    if (res.status === 'error') {
      throw new Error(res.error);
    }
    return res.data ?? null;
  }

  async readFiles(
    location: string,
    filenames: readonly string[],
  ): Promise<VaultFileEntry[]> {
    const { commands } = await import('./bindings');
    const res = await commands.readVaultFiles(location, [...filenames]);
    if (res.status === 'error') {
      throw new Error(res.error);
    }
    return res.data;
  }

  async writeFile(
    location: string,
    filename: string,
    content: string,
  ): Promise<void> {
    const { commands } = await import('./bindings');
    const res = await commands.writeVaultFile(location, filename, content);
    if (res.status === 'error') {
      throw new Error(res.error);
    }
  }
}
