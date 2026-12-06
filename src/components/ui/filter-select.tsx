import React from "react";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui";
import { cn } from "@/lib/utils";

export interface FilterSelectProps {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  /** Filtro engajado (valor diferente do padrão): trigger vira azul cheio. */
  active?: boolean;
  /** Alinhamento horizontal do menu suspenso em relação ao trigger. */
  align?: "start" | "center" | "end";
  /** Exibe o label inline dentro do trigger em linha única (sem label flutuante acima). */
  inlineLabel?: boolean;
  /** Classes extras aplicadas ao trigger. */
  triggerClassName?: string;
}

/**
 * Select compacto do mural (@DESIGN.md "Filtro Select"): trigger em linha única
 * com prefixo contextual (`h-9`, 36px) para alinhar ao centro com botões e
 * switches. Com filtro ativo, segue o padrão de cor cheia da família.
 */
export const FilterSelect: React.FC<FilterSelectProps> = ({
  label,
  value,
  options,
  onChange,
  active = false,
  align = "center",
  inlineLabel = true,
  triggerClassName,
}) => {
  const selectedLabel =
    options.find((option) => option.value === value)?.label ?? value;

  const selectEl = (
    <Select
      value={value}
      items={options}
      onValueChange={(next) => {
        if (!next) return;
        onChange(next);
      }}
    >
      <SelectTrigger
        className={cn(
          "h-9 w-auto px-3",
          active
            ? "bg-neo-blue text-white hover:bg-neo-blueHover"
            : "bg-neutral-100 hover:bg-neutral-200",
          triggerClassName,
        )}
      >
        <SelectValue>
          {inlineLabel ? (
            <span className="inline-flex items-center gap-1 truncate">
              <span className="text-neutral-500 font-bold">
                {label}
              </span>
              <span className="font-extrabold">{selectedLabel}</span>
            </span>
          ) : (
            selectedLabel
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        align={align}
        sheetTitle={label.replace(/:$/, "")}
        className="md:max-w-[calc(100vw-2rem)]"
      >
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  if (inlineLabel) {
    return selectEl;
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-bold text-neutral-700">{label}</span>
      {selectEl}
    </div>
  );
};
