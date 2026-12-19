import React from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
  useDragControls,
  useReducedMotion,
} from "motion/react";
import { cn } from "@/lib/utils";
import { useBackHandler } from "@/lib/android-back";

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
          style={{
            willChange: "transform",
            bottom: "var(--ime-bottom, 0px)",
            maxHeight:
              "calc(100dvh - var(--ime-bottom, 0px) - env(safe-area-inset-top))",
          }}
          className={cn(
            "fixed inset-x-0 bottom-0 w-full md:hidden flex flex-col overflow-hidden bg-paper border-t-2 border-ink rounded-t-2xl select-none",
            elevated ? "z-[70]" : "z-50",
            dragOnlyOnHandle ? "touch-pan-y" : "touch-pan-x",
            className,
          )}
          {...rest}
        >
          {showHandle && (
            <div
              onPointerDown={
                dragOnlyOnHandle
                  ? (event) => dragControls.start(event)
                  : undefined
              }
              className={cn(
                "w-full shrink-0 pt-2.5 pb-2.5 flex justify-center cursor-grab active:cursor-grabbing",
                dragOnlyOnHandle && "touch-none",
                handleClassName,
              )}
            >
              <div className="w-10 h-1.5 rounded-full bg-neutral-400" />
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
