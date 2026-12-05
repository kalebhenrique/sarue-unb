import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Folder,
  FolderOpen,
  HelpCircle,
  RefreshCw,
  Unlink,
} from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Switch,
  toast,
} from "@/components/ui";
import { useContainer } from "@/context/ContainerContext";
import { resetGradeCache } from "@/hooks/useGrade";
import { resetMyCourseCache } from "@/hooks/useMyCourse";
import {
  disconnectVault,
  getVaultConfig,
  getVaultSyncState,
  inspectVaultDirectory,
  linkVaultDirectory,
  subscribeVaultStateChange,
  syncVault,
  updateVaultConfig,
  type PickedVaultDirectory,
  type UserBackupSettings,
  type VaultConfig,
  type VaultFirstLinkStrategy,
  type VaultInspectionResult,
  type VaultSyncState,
} from "@/core";

function formatSyncDate(iso: string | undefined): string {
  if (!iso) return "Ainda não sincronizado";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Data desconhecida";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export interface VaultSyncCardProps {
  appVersion: string;
  onSettingsRestored: (settings: UserBackupSettings) => void | Promise<void>;
}

export const VaultSyncCard: React.FC<VaultSyncCardProps> = ({
  appVersion,
  onSettingsRestored,
}) => {
  const { repos } = useContainer();
  const isSupported = repos.vaultStorage.isSupported();

  const [config, setConfig] = useState<VaultConfig | null>(() =>
    getVaultConfig(),
  );
  const [syncState, setSyncState] = useState<VaultSyncState>(() =>
    getVaultSyncState(),
  );
  const [isBusy, setIsBusy] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);

  // Dialog de primeiro vínculo quando a pasta já contém arquivos do Saruê
  const [pendingPick, setPendingPick] = useState<{
    picked: PickedVaultDirectory;
    inspection: VaultInspectionResult;
  } | null>(null);
  const [linkStrategy, setLinkStrategy] =
    useState<VaultFirstLinkStrategy>("merge");

  useEffect(() => {
    return subscribeVaultStateChange(() => {
      setConfig(getVaultConfig());
      setSyncState(getVaultSyncState());
    });
  }, []);

  if (!isSupported) {
    return null;
  }

  const completeLink = async (
    picked: PickedVaultDirectory,
    strategy: VaultFirstLinkStrategy,
  ) => {
    setIsBusy(true);
    try {
      const { result } = await linkVaultDirectory(picked, strategy, {
        repos,
        vaultStorage: repos.vaultStorage,
        appVersion,
      });

      const appliedCategories = [
        ...result.pulledCategories,
        ...result.mergedCategories,
      ];
      if (appliedCategories.includes("curriculum")) {
        resetMyCourseCache();
      }
      if (appliedCategories.includes("savedGrades")) {
        resetGradeCache();
      }

      setPendingPick(null);
      toast.add({
        title: "Vault conectado",
        description: `Seus dados agora são espelhados em "${picked.displayName}".`,
        type: "success",
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Não foi possível vincular a pasta do Vault.";
      toast.add({
        title: "Erro ao conectar Vault",
        description: message,
        type: "error",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handlePickFolder = async () => {
    setIsBusy(true);
    try {
      const picked = await repos.vaultStorage.pickDirectory();
      if (!picked) return;

      const validation = await repos.vaultStorage.validateDirectory(
        picked.location,
      );
      if (!validation.valid) {
        toast.add({
          title: "Pasta indisponível",
          description:
            validation.reason ??
            "Não há permissão de leitura/escrita na pasta selecionada.",
          type: "error",
        });
        return;
      }

      const inspection = await inspectVaultDirectory(
        repos.vaultStorage,
        picked.location,
      );

      if (inspection.hasExistingData) {
        setLinkStrategy("merge");
        setPendingPick({ picked, inspection });
        return;
      }

      await completeLink(picked, "use-local");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Não foi possível abrir o seletor de pastas.";
      toast.add({
        title: "Erro ao selecionar pasta",
        description: message,
        type: "error",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleSyncNow = async () => {
    if (!config) return;
    setIsBusy(true);
    try {
      const result = await syncVault({
        repos,
        vaultStorage: repos.vaultStorage,
        appVersion,
      });

      if (!result) return;

      const changedCount =
        result.pulledCategories.length +
        result.pushedCategories.length +
        result.mergedCategories.length;

      if (
        result.pulledCategories.includes("settings") ||
        result.mergedCategories.includes("settings")
      ) {
        await onSettingsRestored({});
      }

      toast.add({
        title: "Vault sincronizado",
        description:
          changedCount === 0
            ? "Tudo já estava atualizado entre o app e a pasta do Vault."
            : `${changedCount} ${changedCount === 1 ? "categoria sincronizada" : "categorias sincronizadas"} com sucesso.`,
        type: "success",
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Não foi possível sincronizar com a pasta do Vault.";
      toast.add({
        title: "Erro ao sincronizar Vault",
        description: message,
        type: "error",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleSyncSettings = (checked: boolean) => {
    updateVaultConfig({ syncSettings: checked });
    toast.add({
      title: checked
        ? "Preferências incluídas no Vault"
        : "Preferências removidas do Vault",
      description: checked
        ? "Tema, campus do RU e notificações serão sincronizados."
        : "Suas preferências ficam apenas neste dispositivo.",
      type: "success",
    });
  };

  const handleConfirmDisconnect = () => {
    disconnectVault();
    setConfirmDisconnectOpen(false);
    toast.add({
      title: "Vault desconectado",
      description:
        "Os arquivos existentes na pasta não foram apagados e continuam intactos.",
      type: "success",
    });
  };

  return (
    <>
      <div className="space-y-3 py-1">
        {config ? (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="max-w-md min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-black text-black">
                    Cofre de Sincronização (Vault)
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-ink-success">
                    <CheckCircle2
                      className="w-3.5 h-3.5 stroke-[2.5]"
                      aria-hidden="true"
                    />
                    Conectado
                  </span>
                </div>
                <p className="text-xs font-semibold text-neutral-600 leading-snug mt-0.5">
                  Último sync: {formatSyncDate(syncState.lastSyncedAt)}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={isBusy}
                  disabled={isBusy}
                  onClick={() => void handleSyncNow()}
                  className="flex-1 sm:flex-initial"
                >
                  <RefreshCw className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Sincronizar</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => void handlePickFolder()}
                  className="flex-1 sm:flex-initial"
                >
                  <FolderOpen className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Trocar</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => setConfirmDisconnectOpen(true)}
                  aria-label="Desconectar Vault"
                  title="Desconectar Vault"
                  className="shrink-0"
                >
                  <Unlink className="w-3.5 h-3.5 stroke-[2.5]" />
                </Button>
              </div>
            </div>

            <div className="rounded-xl border-2 border-ink bg-canvas p-4 space-y-3">
              <div className="min-w-0">
                <span className="text-[11px] font-black uppercase tracking-wide text-neutral-600 block">
                  Pasta vinculada
                </span>
                <p
                  className="text-xs font-bold text-black break-all mt-0.5"
                  title={config.location}
                >
                  {config.platform === "desktop"
                    ? config.location
                    : config.displayName}
                </p>
              </div>

              {syncState.lastError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 text-xs font-bold text-ink-error leading-snug"
                >
                  <AlertTriangle
                    className="w-3.5 h-3.5 stroke-[2.5] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <p>{syncState.lastError}</p>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-black/10 dark:border-white/10">
                <div className="min-w-0">
                  <span className="text-xs font-black text-black block">
                    Sincronizar preferências do app
                  </span>
                  <span className="text-[11px] font-semibold text-neutral-600 block">
                    Tema, campus do RU e notificações (zoom e autostart ficam
                    locais).
                  </span>
                </div>
                <Switch
                  checked={config.syncSettings}
                  onCheckedChange={handleToggleSyncSettings}
                  aria-label="Sincronizar preferências do app no Vault"
                  className="shrink-0"
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="max-w-md min-w-0">
                <span className="text-xs font-black text-black block">
                  Cofre de Sincronização (Vault)
                </span>
                <p className="text-xs font-semibold text-neutral-600 leading-snug mt-0.5">
                  Cria a pasta Sarue Vault com sarue-vault.json para sincronizar
                  entre PC e celular.
                </p>
                <button
                  type="button"
                  aria-expanded={showGuide}
                  onClick={() => setShowGuide((v) => !v)}
                  className="cursor-pointer inline-flex items-center gap-1.5 text-xs font-bold text-neutral-600 hover:text-black underline underline-offset-2 mt-1.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 rounded"
                >
                  <HelpCircle
                    className="w-3.5 h-3.5 stroke-[2.5] shrink-0"
                    aria-hidden="true"
                  />
                  <span>Como sincronizar entre PC e celular?</span>
                  {showGuide ? (
                    <ChevronUp
                      className="w-3.5 h-3.5 stroke-[2.5] shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <ChevronDown
                      className="w-3.5 h-3.5 stroke-[2.5] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>

              <Button
                type="button"
                variant="outline"
                size="md"
                isLoading={isBusy}
                disabled={isBusy}
                onClick={() => void handlePickFolder()}
                className="w-full sm:w-auto shrink-0"
              >
                <Folder className="w-4 h-4 stroke-[2.5]" />
                <span>Escolher Pasta</span>
              </Button>
            </div>

            {showGuide && (
              <div className="rounded-xl border-2 border-ink bg-canvas p-4 text-xs font-semibold text-neutral-700 space-y-2 leading-relaxed">
                <p>
                  <strong className="font-black text-black">
                    No computador (Windows / macOS / Linux):
                  </strong>{" "}
                  escolha uma pasta dentro do seu Google Drive Desktop,
                  OneDrive, iCloud Drive, Dropbox, Syncthing ou repositório Git.
                </p>
                <p>
                  <strong className="font-black text-black">No Android:</strong>{" "}
                  use um app de sincronização de pastas (como{" "}
                  <strong className="font-black text-black">Syncthing</strong>,{" "}
                  <strong className="font-black text-black">DriveSync</strong>{" "}
                  ou{" "}
                  <strong className="font-black text-black">FolderSync</strong>)
                  para espelhar a mesma pasta da nuvem no celular e selecione-a
                  aqui.
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Dialog de primeiro vínculo quando a pasta escolhida já possui dados do Saruê */}
      <Dialog
        open={Boolean(pendingPick)}
        onOpenChange={(open) => {
          if (!open && !isBusy) {
            setPendingPick(null);
          }
        }}
      >
        <DialogContent
          showCloseButton={!isBusy}
          className="sm:max-w-lg max-h-[calc(100dvh-2rem)] flex flex-col"
        >
          <DialogHeader className="pr-8">
            <DialogTitle>Dados encontrados na pasta</DialogTitle>
            <DialogDescription>
              A pasta{" "}
              <strong className="text-black">
                {pendingPick?.picked.displayName}
              </strong>{" "}
              já contém{" "}
              {pendingPick?.inspection.existingCategories.length ?? 0}{" "}
              {(pendingPick?.inspection.existingCategories.length ?? 0) === 1
                ? "categoria salva"
                : "categorias salvas"}{" "}
              de outro dispositivo. Como deseja iniciar?
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2.5 py-2">
            {(
              [
                {
                  id: "merge",
                  title: "Mesclar dados (Recomendado)",
                  desc: "Combina os dados deste dispositivo com os da pasta, mantendo sempre os registros mais recentes.",
                },
                {
                  id: "use-vault",
                  title: "Usar dados da pasta do Vault",
                  desc: "Substitui os dados locais pelos da pasta. Seu histórico oficial do SIGAA permanece intacto.",
                },
                {
                  id: "use-local",
                  title: "Usar dados deste dispositivo",
                  desc: "Sobrescreve os arquivos da pasta com o estado atual deste dispositivo.",
                },
              ] as const
            ).map((opt) => {
              const selected = linkStrategy === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLinkStrategy(opt.id)}
                  className={
                    selected
                      ? "w-full text-left cursor-pointer rounded-xl border-2 border-ink bg-pastel-blue dark:bg-paper px-3.5 py-3 transition-colors"
                      : "w-full text-left cursor-pointer rounded-xl border-2 border-ink bg-paper hover:bg-neutral-100 px-3.5 py-3 transition-colors opacity-85"
                  }
                >
                  <span className="text-xs font-black text-black block">
                    {opt.title}
                  </span>
                  <span className="text-xs font-semibold text-neutral-600 block mt-0.5 leading-snug">
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>

          <DialogFooter className="border-t-2 border-black/10 pt-3">
            <Button
              type="button"
              variant="outline"
              size="md"
              disabled={isBusy}
              onClick={() => setPendingPick(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              isLoading={isBusy}
              disabled={isBusy}
              onClick={() => {
                if (pendingPick) {
                  void completeLink(pendingPick.picked, linkStrategy);
                }
              }}
            >
              Conectar Vault
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog de confirmação ao desconectar */}
      <Dialog
        open={confirmDisconnectOpen}
        onOpenChange={setConfirmDisconnectOpen}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Desconectar Vault?</DialogTitle>
            <DialogDescription>
              O Saruê deixará de sincronizar automaticamente com esta pasta.
              Seus dados locais e o arquivo na pasta continuarão intactos.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => setConfirmDisconnectOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="md"
              onClick={handleConfirmDisconnect}
            >
              Desconectar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
