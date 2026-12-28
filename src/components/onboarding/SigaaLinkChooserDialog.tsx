import React, { useState } from "react";
import {
  ChevronRight,
  GraduationCap,
  Loader2,
  UserRound,
} from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import type { SigaaLinkOption } from "@/core";

export type { SigaaLinkOption };

export interface SigaaLinkChooserDialogProps {
  links: SigaaLinkOption[] | null;
  pending?: boolean;
  onChoose: (link: SigaaLinkOption) => void;
  onClose: () => void;
}

export const SigaaLinkChooserDialog: React.FC<SigaaLinkChooserDialogProps> = ({
  links,
  pending = false,
  onChoose,
  onClose,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const handleOpenChange = (open: boolean) => {
    if (!open && !pending) {
      setSelectedId(null);
      onClose();
    }
  };

  const handleSelect = (link: SigaaLinkOption) => {
    if (pending || !link.supported) return;
    setSelectedId(link.id);
    onChoose(link);
  };

  return (
    <Dialog open={links !== null} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={!pending} className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2.5 mb-1">
            <div className="w-9 h-9 rounded-lg bg-neo-blue text-white border-2 border-ink flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5 stroke-[2.5]" />
            </div>
            <DialogTitle>Escolha o seu vínculo</DialogTitle>
          </div>
          <DialogDescription>
            Sua conta tem mais de um vínculo na UnB. Escolha qual deseja usar no
            Saruê. Para trocar depois, saia e entre novamente.
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-2 py-1 px-1 -mx-1 max-h-[60vh] overflow-y-auto">
          {(links ?? []).map((link) => {
            const isDisabled = pending || !link.supported;
            const isChoosing = pending && selectedId === link.id;
            const metaText = [link.kind, link.registration]
              .filter(Boolean)
              .join(" • ");
            const Icon = link.supported ? GraduationCap : UserRound;

            return (
              <li key={link.id}>
                <button
                  type="button"
                  disabled={isDisabled}
                  onClick={() => handleSelect(link)}
                  className={`w-full text-left p-3 rounded-xl border-2 border-ink bg-paper flex items-center gap-3 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 ${
                    isDisabled
                      ? "opacity-60 cursor-not-allowed"
                      : "cursor-pointer hover:bg-pastel-blue/40 dark:hover:bg-white/5 active:translate-y-[1px]"
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-lg border-2 border-ink flex items-center justify-center shrink-0 ${
                      link.supported
                        ? "bg-pastel-blue text-blue-ink"
                        : "bg-paper text-neutral-600"
                    }`}
                  >
                    <Icon className="w-4 h-4 stroke-[2.5]" />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-black text-black leading-snug">
                      {link.description || link.kind}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-neutral-600 tabular-nums">
                        {metaText}
                      </span>
                      {!link.active ? (
                        <Badge variant="yellow" size="sm">
                          Inativo
                        </Badge>
                      ) : null}
                      {!link.supported ? (
                        <Badge variant="neutral" size="sm">
                          Não suportado
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="shrink-0 text-neutral-600">
                    {isChoosing ? (
                      <Loader2 className="w-4 h-4 animate-spin text-blue-ink stroke-[2.5]" />
                    ) : link.supported ? (
                      <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                    ) : null}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="md"
            disabled={pending}
            onClick={() => handleOpenChange(false)}
          >
            Cancelar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
