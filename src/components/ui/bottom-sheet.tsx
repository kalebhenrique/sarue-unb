import React from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
  useDragControls,
  useReducedMotion,
} from "motion/react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useBackHandler } from "@/lib/android-back";
import { Button } from "./button";

export interface BottomSheetProps extends Omit<
  React.ComponentPropsWithoutRef<"div">,
  | "onDrag"
  | "onDragStart"
  | "onDragEnd"
  | "onAnimationStart"
  | "onAnimationComplete"
  | "onUpdate"
> {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  showHandle?: boolean;
  showCloseButton?: boolean;
  dragOnlyOnHandle?: boolean;
  backdrop?: boolean;
  /** Eleva a camada (backdrop z-[60], sheet z-[70]) para sheets sobre outros modais/sheets. */
  elevated?: boolean;
  closeDistance?: number;
  closeVelocity?: number;
  className?: string;
  handleClassName?: string;
  backdropClassName?: string;
  onExitComplete?: () => void;
  portal?: boolean;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  children,
  showHandle = true,
  showCloseButton = false,
  dragOnlyOnHandle = true,
  backdrop = true,
  elevated = false,
  closeDistance = 60,
  closeVelocity = 300,
  className,
  handleClassName,
  backdropClassName,
  onExitComplete,
  portal = true,
  role = "dialog",
  ...rest
}) => {
  const shouldReduceMotion = useReducedMotion();
  const dragControls = useDragControls();

  useBackHandler(onClose, open, "overlay");

  const content = (
    <AnimatePresence onExitComplete={onExitComplete}>
      {open && backdrop && (
        <motion.div
          key="backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={onClose}
          aria-hidden="true"
          className={cn(
            "fixed inset-0 bg-ink/70 md:bg-ink/10 md:backdrop-blur-xs md:hidden",
            elevated ? "z-[60]" : "z-40",
            backdropClassName,
          )}
        />
      )}
      {open && (
        <motion.div
          key="sheet"
          role={role}
          drag="y"
          dragListener={!dragOnlyOnHandle}
          dragControls={dragOnlyOnHandle ? dragControls : undefined}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.65 }}
          onDragEnd={(_, info) => {
            if (
              info.offset.y > closeDistance ||
              info.velocity.y > closeVelocity
            ) {
              onClose();
            }
          }}
          initial={
            shouldReduceMotion ? { opacity: 0 } : { y: "100%", opacity: 0 }
          }
          animate={{ y: 0, opacity: 1 }}
          exit={shouldReduceMotion ? { opacity: 0 } : { y: "100%", opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          style={{ willChange: "transform" }}
          className={cn(
            "fixed inset-x-0 bottom-[var(--ime-bottom,0px)] max-h-[calc(100dvh-var(--ime-bottom,0px)-env(safe-area-inset-top))] w-full md:hidden flex flex-col overflow-hidden bg-paper border-t-2 border-ink rounded-t-2xl select-none",
            elevated ? "z-[70]" : "z-50",
            dragOnlyOnHandle ? "touch-pan-y" : "touch-pan-x",
            className,
          )}
          {...rest}
        >
          {(showHandle || showCloseButton) && (
            <div
              onPointerDown={
                showHandle && dragOnlyOnHandle
                  ? (event) => dragControls.start(event)
                  : undefined
              }
              className={cn(
                "relative w-full shrink-0 flex items-center justify-center",
                showHandle && "cursor-grab active:cursor-grabbing",
                showCloseButton ? "min-h-12 px-3 py-2" : "pt-2.5 pb-2.5",
                showHandle && dragOnlyOnHandle && "touch-none",
                handleClassName,
              )}
            >
              {showHandle && (
                <div className="w-10 h-1.5 rounded-full bg-neutral-400" />
              )}
              {showCloseButton && (
                <div className="absolute right-3 inset-y-0 flex items-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={onClose}
                    aria-label="Fechar"
                    className="relative h-8 w-8 p-0 rounded-xl after:content-[''] after:absolute after:-inset-2"
                  >
                    <X className="w-4 h-4 stroke-[2.5]" />
                  </Button>
                </div>
              )}
            </div>
          )}
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (portal) {
    return typeof document !== "undefined"
      ? createPortal(content, document.body)
      : null;
  }

  return content;
};
