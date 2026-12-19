import type {
  IVaultStoragePort,
  PickedVaultDirectory,
  VaultDirectoryValidation,
  VaultFileEntry,
  VaultFileStat,
} from '../domain/interfaces/vault-storage.interface';

/**
 * Adapter em memória para testes unitários e preview fora do Tauri.
 */
export class InMemoryVaultStorageAdapter implements IVaultStoragePort {
  private readonly dirs = new Map<string, Map<string, string>>();
  private readonly fileRevisions = new Map<string, number>();
  private revisionCounter = 0;
  private nextPicked: PickedVaultDirectory | null = null;
  private supported: boolean;
  public readFilesCallCount = 0;
  public validateDirectoryCallCount = 0;

  constructor(options?: { supported?: boolean }) {
    this.supported = options?.supported ?? false;
  }

  private bumpRevision(location: string, filename: string): void {
    this.revisionCounter += 1;
    this.fileRevisions.set(`${location}\0${filename}`, this.revisionCounter);
  }

  seedDirectory(location: string, files: Record<string, string> = {}): void {
    const map = new Map<string, string>(Object.entries(files));
    this.dirs.set(location, map);
    for (const filename of map.keys()) {
      this.bumpRevision(location, filename);
    }
  }

  setNextPickedDirectory(picked: PickedVaultDirectory | null): void {
    this.nextPicked = picked;
    if (picked && !this.dirs.has(picked.location)) {
      this.dirs.set(picked.location, new Map());
    }
  }

  getRawFile(location: string, filename: string): string | undefined {
    return this.dirs.get(location)?.get(filename);
  }

  listRawFilenames(location: string): string[] {
    return Array.from(this.dirs.get(location)?.keys() ?? []);
  }

  isSupported(): boolean {
    return this.supported;
  }

  async pickDirectory(): Promise<PickedVaultDirectory | null> {
    return this.nextPicked;
  }

  async validateDirectory(location: string): Promise<VaultDirectoryValidation> {
    this.validateDirectoryCallCount += 1;
    if (!this.dirs.has(location)) {
      return { valid: false, reason: 'Pasta do Vault não encontrada.' };
    }
    return { valid: true };
  }

  async statFile(
    location: string,
    filename: string,
  ): Promise<VaultFileStat | null> {
    const dir = this.dirs.get(location);
    if (!dir) {
      return { dirExists: false, exists: false, fingerprint: null };
    }
    const content = dir.get(filename);
    if (typeof content !== 'string') {
      return { dirExists: true, exists: false, fingerprint: null };
    }
    const rev = this.fileRevisions.get(`${location}\0${filename}`) ?? 0;
    return {
      dirExists: true,
      exists: true,
      fingerprint: `${content.length}:${rev}`,
    };
  }

  async readFiles(
    location: string,
    filenames: readonly string[],
  ): Promise<VaultFileEntry[]> {
    this.readFilesCallCount += 1;
    const dir = this.dirs.get(location);
    if (!dir) {
      throw new Error('Pasta do Vault indisponível.');
    }
    const out: VaultFileEntry[] = [];
    for (const filename of filenames) {
      const content = dir.get(filename);
      if (typeof content === 'string') {
        out.push({ filename, content });
      }
    }
    return out;
  }

  async writeFile(
    location: string,
    filename: string,
    content: string,
  ): Promise<void> {
    const dir = this.dirs.get(location);
    if (!dir) {
      throw new Error('Pasta do Vault indisponível.');
    }
    dir.set(filename, content);
    this.bumpRevision(location, filename);
  }
}
