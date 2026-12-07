/**
 * Ablauf eines Exports: Grenzen laden → Seiten planen → Karten zeichnen → PDF oder Word schreiben.
 */
import { BASEMAPS } from "@/components/maps/map-frame";
import { catchmentNote } from "@/lib/boundaries";
import { dashboard, type Facility } from "@/lib/data";
import { buildWordDocument, type ExportImage, type WordSection } from "@/lib/export-tools";
import { createMapRenderer, loadMapData } from "./report-maps";
import { bodyTop, planReport, type ReportFilters, type ReportOptions, type ReportPlan } from "./report-model";
import { type PdfSection, renderPdf } from "./report-pdf";

export type ReportFormat = "pdf" | "word";
export type Progress = { done: number; total: number; label: string };

export class ReportCancelled extends Error {
  constructor() { super("Abgebrochen."); }
}

function wordSections(plan: ReportPlan, sections: PdfSection[], options: ReportOptions): WordSection[] {
  const geo = plan.geometry;
  // Word setzt etwas großzügiger als das PDF – Bilder deshalb eine Spur kleiner halten.
  const wordBody = geo.height - (options.paper === "a3" ? 18 : 15) * 2 - 12;
  return sections.flatMap((section, index): WordSection[] => {
    const headRoom = 21 + (section.lead ? 10 : 0) + (section.facts.length ? 20 : 0) + (!options.cover && index === 0 ? 22 : 0);
    // Lange Hinweise brechen in Word auf A4 in zwei Zeilen um.
    const noteRoom = section.notes.reduce((sum, note) => sum + (note.length > 140 ? 9 : 5), 0);
    const room = wordBody - headRoom - noteRoom - 6;
    const image: ExportImage | undefined = section.image;
    const table = section.table ? { ...section.table, compact: true } : undefined;
    const base: WordSection = {
      kicker: section.kicker,
      heading: section.heading,
      lead: section.lead,
      facts: section.facts.length ? section.facts : undefined,
      image,
      tables: table ? [table] : undefined,
      notes: section.notes,
    };
    if (section.layout === "side" && image && table && section.map) {
      return [{ ...base, layout: "side" as const, sideRatio: (section.map.width + geo.gap) / geo.contentWidth, imageMaxHeightMm: Math.min(room, section.map.height) }];
    }
    if (image && section.map && table && section.tableOnNewPage) {
      // Wie im PDF: die Karte füllt die erste Seite, die Tabelle beginnt sauber auf der nächsten.
      return [
        { ...base, tables: undefined, notes: [], layout: "stack" as const, imageMaxHeightMm: Math.max(50, room + noteRoom), imageMaxWidthMm: section.map.width },
        { kicker: section.kicker, heading: `${section.heading} – ${section.kind === "overview" ? "Summen" : "Einrichtungen"}`, tables: [table], notes: section.notes, layout: "stack" as const },
      ];
    }
    if (image && section.map) {
      const top = bodyTop(geo, { lead: Boolean(section.lead), facts: section.facts.length > 0 });
      const share = section.map.height / (geo.bodyBottom - top);
      return [{ ...base, layout: "stack" as const, imageMaxHeightMm: Math.max(50, room * Math.min(1, share) - 4), imageMaxWidthMm: section.map.width }];
    }
    return [{ ...base, layout: "stack" as const }];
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
  const plan = planReport(options, facilities, filters, { catchmentNote: catchmentNote(data.catchments) });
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
        section.image = await renderer.render(section);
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
    orientation: "landscape",
    cover: options.cover ? { kicker: "Kita-Bedarfsplan Mainz", lines: [...plan.coverLines, ...sources.slice(1)] } : undefined,
    footer: [plan.footer, ...sources].join(" · "),
    sections: wordSections(plan, sections, options),
  });
  hooks.onProgress({ done: total, total, label: "Fertig." });
  return { blob, pages: plan.pages, plan };
}
