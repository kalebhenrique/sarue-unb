export interface PickedVaultDirectory {
  location: string;
  displayName: string;
}

export interface VaultDirectoryValidation {
  valid: boolean;
  reason?: string;
}

export interface VaultFileEntry {
  filename: string;
  content: string;
}

export interface VaultFileStat {
  dirExists: boolean;
  exists: boolean;
  fingerprint: string | null;
}

/**
 * Porta de I/O para o Vault local (pasta escolhida pelo usuário).
 * Implementada no Desktop via `std::fs` (escrita atômica) e no Android via SAF (`DocumentFile`).
 */
export interface IVaultStoragePort {
  isSupported(): boolean;
  pickDirectory(): Promise<PickedVaultDirectory | null>;
  validateDirectory(location: string): Promise<VaultDirectoryValidation>;
  statFile?(location: string, filename: string): Promise<VaultFileStat | null>;
  readFiles(location: string, filenames: readonly string[]): Promise<VaultFileEntry[]>;
  writeFile(location: string, filename: string, content: string): Promise<void>;
}
