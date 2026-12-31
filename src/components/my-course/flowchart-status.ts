import {
  Check,
  CircleDotDashed,
  Lock,
  Unlock,
  type LucideIcon,
} from "lucide-react";
import type { DisciplineStatus } from "./flowchart-layout";

export type ToggleFn = (code: string, isEffectivelyCompleted: boolean) => void;

export type FlowchartColorMode = "status" | "department";

export const SUPPORTS_HOVER =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(hover: hover)").matches
    : true;

export const STATUS_STYLE: Record<
  DisciplineStatus,
  {
    sticker: string;
    name: string;
    meta: string;
    Icon: LucideIcon;
    iconClass: string;
    label: string;
  }
> = {
  completed: {
    sticker: "bg-neo-green",
    name: "text-ink",
    meta: "text-ink/70",
    Icon: Check,
    iconClass: "text-ink stroke-[3]",
    label: "Concluída",
  },
  in_progress: {
    sticker: "bg-neo-blue",
    name: "text-white",
    meta: "text-white/90",
    Icon: CircleDotDashed,
    iconClass: "text-white stroke-[2.5]",
    label: "Cursando neste semestre",
  },
  available: {
    sticker: "bg-neo-yellow",
    name: "text-ink",
    meta: "text-ink/70",
    Icon: Unlock,
    iconClass: "text-ink stroke-[2.5]",
    label: "Pronta: pré-requisitos concluídos",
  },
  locked: {
    sticker: "bg-neutral-100",
    name: "text-neutral-600",
    meta: "text-neutral-500",
    Icon: Lock,
    iconClass: "text-neutral-500 stroke-[2.5]",
    label: "Bloqueada",
  },
};
