export function departmentPrefix(code: string): string {
  const match = /^[A-Za-z]+/.exec(code.trim());
  if (match && match[0].length > 0) {
    return match[0].toUpperCase();
  }
  return code.trim().slice(0, 2).toUpperCase();
}

export interface DepartmentStyle {
  sticker: string;
  edge: string;
  name: string;
  meta: string;
  icon: string;
}

function style(
  sticker: string,
  edge: string,
  ink: "ink" | "white",
): DepartmentStyle {
  if (ink === "white") {
    return {
      sticker,
      edge,
      name: "text-white",
      meta: "text-white/90",
      icon: "text-white stroke-[2.5]",
    };
  }
  return {
    sticker,
    edge,
    name: "text-ink",
    meta: "text-ink/70",
    icon: "text-ink stroke-[2.5]",
  };
}

const PALETTE: DepartmentStyle[] = [
  style("var(--color-neo-purple)", "var(--color-ink-disc-purple)", "ink"),
  style("#fb923c", "var(--color-ink-disc-orange)", "ink"),
  style("var(--color-neo-blue)", "var(--color-ink-disc-blue)", "white"),
  style("var(--color-neo-coral)", "var(--color-neo-dangerHover)", "ink"),
  style("var(--color-dept-sky)", "var(--color-dept-sky-edge)", "ink"),
  style("var(--color-dept-teal)", "var(--color-dept-teal-edge)", "ink"),
  style("var(--color-dept-lime)", "var(--color-dept-lime-edge)", "ink"),
  style("var(--color-dept-pink)", "var(--color-dept-pink-edge)", "ink"),
  style("var(--color-dept-indigo)", "var(--color-dept-indigo-edge)", "ink"),
  style("var(--color-dept-fuchsia)", "var(--color-dept-fuchsia-edge)", "ink"),
  style("var(--color-neo-yellow)", "var(--color-ink-disc-yellow)", "ink"),
  style("var(--color-neo-green)", "var(--color-ink-disc-green)", "ink"),
];

/**
 * Distribui a paleta entre os departamentos da matriz, em ordem alfabética
 * de prefixo; com mais departamentos que cores, cicla a paleta.
 */
export function assignDepartmentColors(
  prefixes: Iterable<string>,
): Map<string, DepartmentStyle> {
  const sorted = [...new Set(prefixes)].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
  return new Map(sorted.map((p, i) => [p, PALETTE[i % PALETTE.length]]));
}
