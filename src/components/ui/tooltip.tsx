import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";

import * as React from "react";

import { cn } from "@/lib/utils";

function TooltipProvider({
  delay = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delay={delay}
      {...props}
    />
  );
}

function Tooltip({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

function TooltipContent({
  className,
  side = "top",
  sideOffset = 4,
  align = "center",
  alignOffset = 0,
  positionMethod = "fixed",
  showArrow = false,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Popup> &
  Pick<
    React.ComponentProps<typeof TooltipPrimitive.Positioner>,
    "align" | "alignOffset" | "side" | "sideOffset" | "positionMethod"
  > & {
    showArrow?: boolean;
  }) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        positionMethod={positionMethod}
        className="isolate z-50"
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            "z-50 rounded-lg border-2 border-ink bg-canvas px-3 py-2 text-xs font-semibold text-black origin-(--transform-origin) data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
            showArrow ? "overflow-visible" : "overflow-hidden",
            className,
          )}
          {...props}
        >
          {showArrow ? (
            <TooltipPrimitive.Arrow className="w-2.5 h-2.5 bg-canvas border-ink rotate-45 data-[side=right]:-left-[6px] data-[side=right]:border-b-2 data-[side=right]:border-l-2 data-[side=left]:-right-[6px] data-[side=left]:border-t-2 data-[side=left]:border-r-2 data-[side=top]:-bottom-[6px] data-[side=top]:border-b-2 data-[side=top]:border-r-2 data-[side=bottom]:-top-[6px] data-[side=bottom]:border-t-2 data-[side=bottom]:border-l-2" />
          ) : null}
          {children}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
