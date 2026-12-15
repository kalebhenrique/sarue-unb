import { Progress as ProgressPrimitive } from "@base-ui/react/progress";
import * as React from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ProgressProps
  extends React.ComponentProps<typeof ProgressPrimitive.Root> {
  /** Quantidade de etapas para exibir ícones de check contínuos ao longo da barra. */
  stepsCount?: number;
  /** Quantidade de etapas concluídas sequencialmente (da esquerda para a direita). */
  completedSteps?: number;
  /** Indica que o processo está em andamento (suaviza feedback visual na barra). */
  isActive?: boolean;
  /** Segmento adicional estimado (ex.: cursando no semestre atual), exibido em azul após a barra verde. */
  secondaryValue?: number;
}

/**
 * Progress do design system Saruê (adaptado do registro neobrutalism.dev):
 * trilho-cavidade com borda preta de 2px, preenchimento Verde Giz (`bg-neo-green`)
 * e marcos opcionais de check posicionados ao final de cada etapa (`(i + 1) / N`).
 */
function Progress({
  className,
  value,
  stepsCount,
  completedSteps = 0,
  isActive = false,
  secondaryValue = 0,
  ...props
}: ProgressProps) {
  const clamped = Math.max(0, Math.min(100, value ?? 0));
  const secondaryClamped = Math.max(
    0,
    Math.min(100 - clamped, secondaryValue ?? 0),
  );
  const totalClamped = clamped + secondaryClamped;
  const showTipBorder = clamped > 0 && clamped < 100;
  const showSecondaryTipBorder = secondaryClamped > 0 && totalClamped < 100;

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={clamped}
      className={cn("relative w-full", className)}
      {...props}
    >
      <div
        className={cn(
          "relative flex items-center w-full py-1.5",
          stepsCount && stepsCount > 0 && "pr-2.5",
        )}
      >
        <ProgressPrimitive.Track
          data-slot="progress-track"
          className="relative isolate h-3.5 w-full overflow-hidden rounded-full border-2 border-ink bg-paper"
        >
          {secondaryClamped > 0 ? (
            <div
              aria-hidden="true"
              data-slot="progress-secondary-indicator"
              className={cn(
                "absolute inset-y-0 left-0 h-full bg-neo-blue transition-[width] duration-500 ease-out",
                showSecondaryTipBorder && "border-r-2 border-ink",
              )}
              style={{
                width: `${totalClamped}%`,
              }}
            />
          ) : null}
          <ProgressPrimitive.Indicator
            data-slot="progress-indicator"
            className={cn(
              "relative z-10 h-full w-full flex-1 bg-neo-green transition-transform duration-500 ease-out",
              showTipBorder && "border-r-2 border-ink",
              isActive && showTipBorder && "motion-safe:animate-pulse",
            )}
            style={{
              transform: `translateX(-${100 - clamped}%)`,
              width: "100%",
            }}
          />
        </ProgressPrimitive.Track>

        {stepsCount && stepsCount > 0 ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 right-2.5 z-10"
          >
            {Array.from({ length: stepsCount }, (_, index) => {
              const isDone = index < completedSteps;
              const positionPercent = ((index + 1) / stepsCount) * 100;
              return (
                <span
                  key={index}
                  style={{ left: `${positionPercent}%` }}
                  className={cn(
                    "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 border-ink flex items-center justify-center transition-colors duration-300",
                    isDone
                      ? "bg-neo-green text-ink shadow-neo-xs"
                      : "bg-paper text-neutral-400",
                  )}
                >
                  <Check
                    className={cn(
                      "w-3 h-3 stroke-[3] transition-opacity duration-200",
                      isDone ? "opacity-100" : "opacity-35",
                    )}
                  />
                </span>
              );
            })}
          </div>
        ) : null}
      </div>
    </ProgressPrimitive.Root>
  );
}

export { Progress };
