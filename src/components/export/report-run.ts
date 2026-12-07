/**
 * Ablauf eines Exports: Grenzen laden → Seiten planen → Karten zeichnen → PDF oder Word schreiben.
 */
import { BASEMAPS } from "@/components/maps/map-frame";
import { catchmentNote } from "@/lib/boundaries";
import { dashboard, type Facility } from "@/lib/data";
import { createMapRenderer, loadMapData } from "./report-maps";
import { planReport, type ReportFilters, type ReportOptions, type ReportPlan } from "./report-model";
import { type PdfSection, renderPdf } from "./report-pdf";
import { renderWord } from "./report-word";

export type ReportFormat = "pdf" | "word";
export type Progress = { done: number; total: number; label: string };

export class ReportCancelled extends Error {
  constructor() { super("Abgebrochen."); }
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
  const blob = await renderWord(plan, sections, options, { outline: data.districts, sources });
  hooks.onProgress({ done: total, total, label: "Fertig." });
  return { blob, pages: plan.pages, plan };
}
