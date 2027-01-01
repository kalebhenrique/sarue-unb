import { formatElectiveGroupName, type FlowchartElectiveGroup } from "@/core";

export { formatElectiveGroupName };

const CHAIN_MARKER_COLORS = [
  "#2563EB",
  "#16A34A",
  "#DB2777",
  "#DC2626",
  "#EA580C",
  "#9333EA",
  "#475569",
  "#0D9488",
] as const;

export interface ElectiveGroupBadgeMeta {
  rawName: string;
  label: string;
  color: string;
  index: number;
}

export function getElectiveGroupColor(index: number): string {
  return CHAIN_MARKER_COLORS[Math.abs(index) % CHAIN_MARKER_COLORS.length];
}

export function buildElectiveGroupMetaMap(
  groups?: FlowchartElectiveGroup[],
): Map<string, ElectiveGroupBadgeMeta> {
  const map = new Map<string, ElectiveGroupBadgeMeta>();
  if (!groups || groups.length === 0) return map;

  groups.forEach((group, index) => {
    map.set(group.name, {
      rawName: group.name,
      label: formatElectiveGroupName(group.name),
      color: getElectiveGroupColor(index),
      index,
    });
  });

  return map;
}
