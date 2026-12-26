import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ArrowLeft, X } from "lucide-react";

import * as React from "react";

import { cn } from "@/lib/utils";
import { useBackHandler } from "@/lib/android-back";
import { HeaderIconButton } from "./page-header";

interface DialogFullscreenContextValue {
  mobileFullscreen: boolean;
  showCloseButton: boolean;
}

const DialogFullscreenContext =
  React.createContext<DialogFullscreenContextValue>({
    mobileFullscreen: false,
    showCloseButton: true,
  });

function Dialog({
  open,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  useBackHandler(
    () => {
      (onOpenChange as ((nextOpen: boolean) => void) | undefined)?.(false);
    },
    Boolean(open && onOpenChange),
    "overlay",
  );

  return (
    <DialogPrimitive.Root
      data-slot="dialog"
      open={open}
      onOpenChange={onOpenChange}
      {...props}
    />
  );
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Backdrop>) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-ink/70 md:bg-ink/10 md:backdrop-blur-xs duration-200 fill-mode-forwards data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0",
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  mobileFullscreen = false,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Popup> & {
  showCloseButton?: boolean;
  /** No mobile (< md), ocupa a tela inteira e troca o botão X por um botão Voltar à esquerda no cabeçalho. */
  mobileFullscreen?: boolean;
}) {
  const fullscreenCtx = React.useMemo(
    () => ({ mobileFullscreen, showCloseButton }),
    [mobileFullscreen, showCloseButton],
  );

  return (
    <DialogPortal>
      <DialogOverlay className={mobileFullscreen ? "hidden md:block" : undefined} />
      <DialogFullscreenContext.Provider value={fullscreenCtx}>
        <div
          style={{ bottom: "var(--ime-bottom, 0px)" }}
          className={cn(
            "fixed inset-0 z-50 flex items-center justify-center pointer-events-none",
            mobileFullscreen ? "p-0 md:p-4" : "p-4",
          )}
        >
          <DialogPrimitive.Popup
            data-slot="dialog-content"
            className={cn(
              mobileFullscreen
                ? "relative pointer-events-auto bg-canvas data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 flex flex-col w-full h-full max-w-none rounded-none border-0 px-3 pt-3 pb-0 gap-4 overflow-y-auto overflow-x-hidden outline-hidden duration-150 [&>form]:flex [&>form]:flex-col [&>form]:flex-1 [&>form]:pb-0 md:[&>form]:block md:h-auto md:max-h-[90vh] md:grid md:max-w-lg md:rounded-lg md:border-2 md:border-ink md:p-6 md:overflow-hidden md:duration-200 md:data-closed:zoom-out-95 md:data-open:zoom-in-95 min-w-0"
                : "relative pointer-events-auto bg-canvas data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 grid w-full max-w-lg gap-4 rounded-lg border-2 border-ink p-6 duration-200 outline-hidden min-w-0 overflow-hidden",
              className,
            )}
            {...props}
          >
            {children}
            {showCloseButton && (
              <DialogPrimitive.Close
                data-slot="dialog-close"
                className={cn(
                  "cursor-pointer absolute right-4 top-4 p-2 md:p-1.5 rounded-xl border-2 border-ink bg-paper hover:bg-neutral-100 text-black shadow-[2px_2px_0px_0px_var(--neo-shadow)] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_var(--neo-shadow)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 transition-[transform,box-shadow,background-color,border-color] duration-150 ease-out",
                  mobileFullscreen && "hidden md:inline-flex",
                )}
              >
                <X className="w-4 h-4 stroke-[2.5]" />
                <span className="sr-only">Fechar</span>
              </DialogPrimitive.Close>
            )}
          </DialogPrimitive.Popup>
        </div>
      </DialogFullscreenContext.Provider>
    </DialogPortal>
  );
}

function DialogHeader({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  const { mobileFullscreen, showCloseButton } = React.useContext(
    DialogFullscreenContext,
  );

  if (mobileFullscreen) {
    return (
      <div
        data-slot="dialog-header"
        className={cn(
          "flex items-start gap-2.5 text-left md:flex-col md:gap-1.5",
          className,
        )}
        {...props}
      >
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-back"
            render={
              <HeaderIconButton aria-label="Voltar" className="md:hidden" />
            }
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
          </DialogPrimitive.Close>
        )}
        <div className="flex flex-col gap-1 min-w-0 flex-1 pt-0.5 md:pt-0 md:gap-1.5">
          {children}
        </div>
      </div>
    );
  }

  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-1.5 text-left", className)}
      {...props}
    >
      {children}
    </div>
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  const { mobileFullscreen } = React.useContext(DialogFullscreenContext);

  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        mobileFullscreen
          ? "sticky bottom-0 z-10 mt-auto -mx-3 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-canvas border-t-2 border-ink/15 grid grid-cols-2 gap-2.5 md:static md:z-auto md:mt-0 md:mx-0 md:px-0 md:pt-2 md:pb-0 md:bg-transparent md:border-t-0 md:flex md:flex-row md:justify-end"
          : "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end pt-2",
        className,
      )}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "text-lg font-black text-black leading-snug tracking-tight",
        className,
      )}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-xs font-semibold text-neutral-600 leading-relaxed",
        className,
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
