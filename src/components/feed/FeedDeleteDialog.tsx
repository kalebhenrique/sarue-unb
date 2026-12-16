import React from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";

export interface FeedDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  count: number;
  itemTitle?: string;
  onConfirm: () => Promise<void>;
  isDeleting?: boolean;
}

export const FeedDeleteDialog: React.FC<FeedDeleteDialogProps> = ({
  open,
  onOpenChange,
  count,
  itemTitle,
  onConfirm,
  isDeleting = false,
}) => {
  if (count <= 0) return null;

  const isSingle = count === 1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-correction-red-strong">
            {isSingle
              ? "Apagar item permanentemente"
              : `Apagar ${count} itens permanentemente`}
          </DialogTitle>
          <DialogDescription>
            {isSingle && itemTitle ? (
              <>
                Tem certeza de que deseja apagar{" "}
                <span className="font-extrabold text-black">
                  "{itemTitle}"
                </span>{" "}
                permanentemente? Esta ação não pode ser desfeita.
              </>
            ) : (
              <>
                Tem certeza de que deseja apagar{" "}
                <span className="font-extrabold text-black">
                  {count} {isSingle ? "item" : "itens"}
                </span>{" "}
                de semestres anteriores permanentemente? Esta ação não pode ser
                desfeita.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="pt-4">
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => onOpenChange(false)}
            disabled={isDeleting}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="md"
            onClick={onConfirm}
            disabled={isDeleting}
          >
            {isDeleting ? "Apagando..." : "Sim, apagar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
