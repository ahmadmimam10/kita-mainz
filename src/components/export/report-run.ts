/**
 * Ablauf eines Exports: Grenzen laden → Seiten planen → Karten zeichnen → PDF oder Word schreiben.
 */
import { BASEMAPS } from "@/components/maps/map-frame";
import { catchmentNote } from "@/lib/boundaries";
import { dashboard, type Facility } from "@/lib/data";
import { buildWordDocument, type WordSection } from "@/lib/export-tools";
import { createMapRenderer, loadMapData } from "./report-maps";
import { planReport, type ReportFilters, type ReportOptions, type ReportPlan } from "./report-model";
import { type PdfSection, renderPdf } from "./report-pdf";

export type ReportFormat = "pdf" | "word";
export type Progress = { done: number; total: number; label: string };

export class ReportCancelled extends Error {
  constructor() { super("Abgebrochen."); }
}

/** Abschnitte des Seitenplans als Word-Abschnitte – Karten in genau der geplanten Größe. */
export function wordSections(plan: ReportPlan, sections: PdfSection[]): WordSection[] {
  const geo = plan.geometry;
  return sections.flatMap((section): WordSection[] => {
    const tables = (section.tables ?? (section.table ? [section.table] : [])).map((table) => ({ ...table, compact: true }));
    const base: WordSection = {
      kicker: section.kicker,
      heading: section.heading,
      lead: section.lead,
      facts: section.facts.length ? section.facts : undefined,
      image: section.image,
      tables: tables.length ? tables : undefined,
      notes: section.notes,
      layout: "stack",
      tableWidthMm: tables.length ? Math.max(...tables.map((table) => table.widthMm)) : undefined,
    };
    if (!section.image || !section.map) return [base];
    const size = { imageMaxWidthMm: section.map.width, imageMaxHeightMm: section.map.height };
    if (section.layout === "side" && tables.length) {
      return [{ ...base, ...size, layout: "side", sideRatio: (section.map.width + geo.gap) / geo.contentWidth }];
    }
    if (tables.length && section.tableOnNewPage) {
      // Wie im PDF: die Karte füllt die erste Seite, die Tabelle beginnt sauber auf der nächsten.
      return [
        { ...base, ...size, tables: undefined },
        { kicker: section.kicker, heading: `${section.heading} – ${section.kind === "overview" ? "Summen" : "Einrichtungen"}`, tables, notes: [], layout: "stack", tableWidthMm: base.tableWidthMm },
      ];
    }
    return [{ ...base, ...size }];
  });
}

export async function createReport(
  format: ReportFormat,
  options: ReportOptions,
  facilities: Facility[],
  filters: ReportFilters,
  hooks: { onProgress: (progress: Progress) => void; cancelled: () => boolean },
): Promise<{ blob: Blob; pages: number; plan: ReportPlan }> {
  const check = () => { if (hooks.cancelled()) throw new ReportCancelled(); };
  hooks.onProgress({ done: 0, total: 1, label: "Grenzen und Daten werden geladen …" });
  const data = await loadMapData(options);
  check();
  const plan = planReport(options, facilities, filters, { catchmentNote: catchmentNote(data.catchments), format });
  const withMap = plan.sections.filter((section) => section.map);
  const total = withMap.length + 1;
  const sections: PdfSection[] = plan.sections.map((section) => ({ ...section }));
  const basemap = BASEMAPS.find((item) => item.key === options.basemap) ?? BASEMAPS[0];

  if (withMap.length) {
    const renderer = await createMapRenderer(options, plan, data);
    try {
      let done = 0;
      for (const section of sections) {
        if (!section.map) continue;
        check();
        hooks.onProgress({ done, total, label: `Karte ${done + 1} von ${withMap.length}: ${section.heading}` });
        section.image = await renderer.render(section, format === "word");
        if (section.image.remark) section.notes = [...section.notes, section.image.remark];
        done += 1;
      }
    } finally {
      renderer.dispose();
    }
  }
  check();
  hooks.onProgress({ done: total - 1, total, label: format === "pdf" ? "PDF wird geschrieben …" : "Word-Dokument wird geschrieben …" });
  const sources = [
    `Kapazitätsstand ${dashboard.meta.capacityDate}`,
    ...(withMap.length ? [`Kartengrund: ${basemap.source}`] : []),
  ];

  if (format === "pdf") {
    const blob = await renderPdf(plan, sections, options, { outline: data.districts, sources });
    hooks.onProgress({ done: total, total, label: "Fertig." });
    return { blob, pages: plan.pages, plan };
  }
  const blob = await buildWordDocument({
    title: plan.title,
    subtitle: plan.subtitle,
    paper: options.paper,
    orientation: options.orientation,
    marginMm: plan.geometry.margin,
    plainStart: true,
    cover: options.cover ? { kicker: "Kita-Bedarfsplan Mainz", lines: [...plan.coverLines, ...sources.slice(1)] } : undefined,
    footer: [plan.footer, ...sources].join(" · "),
    sections: wordSections(plan, sections),
  });
  hooks.onProgress({ done: total, total, label: "Fertig." });
  return { blob, pages: plan.pages, plan };
}
