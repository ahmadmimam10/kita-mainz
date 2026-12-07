export type Metric = "total" | "u2" | "ue2";

export const METRIC_LABEL: Record<Metric, string> = { total: "Gesamt", u2: "U2", ue2: "Ü2" };

export const SUPPLY_BINS = [
  { below: 80, label: "unter 80 %", color: "var(--supply-1)" },
  { below: 90, label: "80–90 %", color: "var(--supply-2)" },
  { below: 100, label: "90–100 %", color: "var(--supply-3)" },
  { below: 110, label: "100–110 %", color: "var(--supply-4)" },
  { below: Infinity, label: "ab 110 %", color: "var(--supply-5)" },
] as const;

/** Farbe für einen Versorgungsgrad: unter 100 % rot abgestuft, ab 100 % blaugrün. */
export function supplyColor(rate: number) {
  return (SUPPLY_BINS.find((bin) => rate < bin.below) ?? SUPPLY_BINS[SUPPLY_BINS.length - 1]).color;
}
