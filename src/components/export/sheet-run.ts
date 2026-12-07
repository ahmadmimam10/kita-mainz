/**
 * Kartenexport aus einer Live-Karte: Die Karte wird für einen Augenblick unsichtbar auf das Seitenverhältnis
 * des Blatts gebracht, abgegriffen und wieder zurückgestellt. Punkte, Nummern, Namensschilder und Legende
 * werden danach einheitlich aufgetragen; daraus entsteht ein PDF, ein Word-Dokument oder ein Bild.
 * Wird erst beim Export nachgeladen.
 */
import type { LayerKey, MapExportConfig, MapExportPoint, MapHandle } from "@/components/maps/map-frame";
import { CATCHMENT_LINE, CATCHMENT_LINE_ON_DARK } from "@/lib/boundaries";
import { captureMap, datedName, type ExportImage, type ExportTable, waitForTiles } from "@/lib/export-tools";
import {
  type Box, dot, drawCredit, drawLegend, INK, layoutNameLabels, type LegendItem, type NameMarker, NEIGHBOUR, numberedDot, originSign, paintLabelBoxes, paintLeaderLines, schoolSign, type Painter, spreadPoints,
  paintFrame, toImageLabels, VIOLET,
} from "./map-paint";
import { type LabelMode, type Orientation, type Paper, planSheet, type ReportPlan } from "./report-model";
import type { PdfSection } from "./report-pdf";

export type SheetFormat = "pdf" | "word" | "png";
export type PictureShape = "landscape" | "portrait" | "square";
/** Ausschnitt: wie auf dem Bildschirm oder auf den Inhalt der Karte (Punkte, Flächen) zugeschnitten */
export type SheetExtent = "view" | "content";

export type SheetOptions = {
  format: SheetFormat;
  paper: Paper;
  orientation: Orientation;
  /** nur Bild: Seitenverhältnis */
  shape: PictureShape;
  title: string;
  subtitle: string;
  labels: LabelMode;
  tables: boolean;
  /** Tabellen auf eigene Seiten statt neben oder unter die Karte */
  separate: boolean;
  extent: SheetExtent;
};

export type SheetContext = {
  handle: MapHandle;
  config?: MapExportConfig;
  fallbackTitle: string;
  active: ReadonlySet<LayerKey>;
  /** Quelle des Kartengrunds */
  source: string;
  dark: boolean;
  /** zusätzliche Hinweise der Karte, z. B. zur Herkunft der Grundschulbezirke */
  extraNotes: string[];
};

const STAGE_PX_PER_MM = 5;
/** Die Karte wird um diesen Faktor größer aufgebaut als die Zeichenfläche – der Kartengrund bleibt so scharf (siehe report-maps.ts). */
const MAP_DENSITY = 1.5;
const CAPTURE_SCALE = 2;
const PICTURE_SCALE = 1.4;
const NAME_LIMIT = 60;
const NUMBER_LIMIT = 160;
const PICTURE_SIZE: Record<PictureShape, [number, number]> = { landscape: [1500, 1000], portrait: [1000, 1400], square: [1250, 1250] };

/** Punkte mit Nummer: Reihenfolge der ersten Tabelle mit Zeilenschlüsseln, sonst die der Punkte. */
function numbering(points: MapExportPoint[], tables: ExportTable[]) {
  const main = points.filter((point) => !point.muted);
  const keyed = tables.find((table) => table.rowKeys?.length);
  const order = keyed?.rowKeys?.filter((key) => main.some((point) => point.key === key)) ?? main.map((point) => point.key);
  const numbers = new Map<string, number>();
  for (const key of order) if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
  for (const point of main) if (!numbers.has(point.key)) numbers.set(point.key, numbers.size + 1);
  return numbers;
}

/** Spalte „Nr.“ vor die Tabellen setzen, deren Zeilen zu Kartenpunkten gehören. */
function withNumberColumn(table: ExportTable, numbers: Map<string, number>): ExportTable {
  if (!table.rowKeys?.length) return table;
  const weights = table.widths?.length === table.columns.length ? table.widths : table.columns.map(() => 1);
  return {
    ...table,
    columns: ["Nr.", ...table.columns],
    widths: [0.62, ...weights],
    alignRight: table.alignRight?.map((index) => index + 1),
    rows: table.rows.map((row, index) => [numbers.get(table.rowKeys?.[index] ?? "") ?? "", ...row]),
  };
}

type Capture = { image: ExportImage; dropped: number; shown: number; total: number; named: boolean; moved: number };

/**
 * Greift die Live-Karte im gewünschten Seitenverhältnis ab. `stage`: Größe in Bildpunkten, auf die der
 * Kartenrahmen dafür unsichtbar gebracht wird.
 */
async function captureSheet(
  context: SheetContext,
  stage: { width: number; height: number },
  options: { labels: LabelMode; numbers: Map<string, number> | null; editable: boolean; format: "png" | "jpg"; extent: SheetExtent; scale: number },
): Promise<Capture> {
  const { handle, config } = context;
  const { map, frame } = handle;
  const points = config?.points?.() ?? [];
  const ownLegend = config?.legend?.();
  const centre = map.getCenter();
  const zoom = map.getZoom();
  const bounds = map.getBounds();
  const before = frame.getBoundingClientRect();
  const previousStyle = frame.getAttribute("style");
  const previousSnap = map.options.zoomSnap;

  // Platzhalter hält die Seite ruhig, solange die Karte außerhalb des Bildschirms aufbereitet wird.
  const placeholder = document.createElement("div");
  placeholder.className = "mapframe mapframe-placeholder";
  placeholder.style.height = `${before.height}px`;
  placeholder.textContent = "Die Karte wird für den Export aufbereitet …";
  frame.parentElement?.insertBefore(placeholder, frame);

  try {
    map.closePopup();
    // eine laufende Kartenbewegung (etwa nach einem Filterwechsel) würde den Ausschnitt nach dem Einpassen wieder verschieben
    map.stop();
    frame.dataset.exporting = points.length ? "points" : "plain";
    if (ownLegend) frame.dataset.exportLegend = "own";
    Object.assign(frame.style, { position: "fixed", left: "-30000px", top: "0px", width: `${Math.round(stage.width * MAP_DENSITY)}px`, height: `${Math.round(stage.height * MAP_DENSITY)}px`, zIndex: "1" });
    map.options.zoomSnap = 0.25;
    map.invalidateSize(false);
    const content = options.extent === "content" ? contentBounds(config) : null;
    if (content) map.fitBounds(content, { animate: false, padding: [Math.round(stage.width * MAP_DENSITY * 0.07), Math.round(stage.height * MAP_DENSITY * 0.07)], maxZoom: 17.5 });
    else map.fitBounds(bounds, { animate: false, padding: [0, 0] });
    await new Promise((resolve) => window.setTimeout(resolve, 60));
    await waitForTiles(map, context.dark ? 20_000 : 9000);
    const captured = await captureMap(map, frame, options.scale / MAP_DENSITY, MAP_DENSITY);

    const bitmap = await createImageBitmap(captured.blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const canvasContext = canvas.getContext("2d");
    if (!canvasContext) throw new Error("Das Kartenbild konnte nicht erzeugt werden.");
    canvasContext.drawImage(bitmap, 0, 0);
    bitmap.close();

    const family = getComputedStyle(document.body).fontFamily || "Arial, sans-serif";
    const painter: Painter = { context: canvasContext, k: canvas.width / stage.width, family, width: stage.width, height: stage.height };
    const box = frame.getBoundingClientRect();
    const rectOf = (element: Element): Box => {
      const rect = element.getBoundingClientRect();
      return { left: (rect.left - box.left) / MAP_DENSITY, top: (rect.top - box.top) / MAP_DENSITY, right: (rect.right - box.left) / MAP_DENSITY, bottom: (rect.bottom - box.top) / MAP_DENSITY };
    };
    const toPoint = (point: { lat: number; lng: number }) => { const pixel = map.latLngToContainerPoint([point.lat, point.lng]); return { x: pixel.x / MAP_DENSITY, y: pixel.y / MAP_DENSITY }; };
    const visible = (point: { x: number; y: number }, margin = 0) => point.x >= -margin && point.y >= -margin && point.x <= stage.width + margin && point.y <= stage.height + margin;

    // ---- Schulen (auf der Live-Karte HTML-Marken) einheitlich neu zeichnen
    for (const element of Array.from(frame.querySelectorAll<HTMLElement>(".map-school"))) {
      const rect = rectOf(element);
      const centre = { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
      if (!visible(centre, 10)) continue;
      const primary = element.classList.contains("map-school-primary");
      schoolSign(painter, centre, element.textContent?.trim().slice(0, 1) || (primary ? "G" : "S"), primary, 17);
    }

    // ---- Punkte
    const main = points.filter((point) => !point.muted).map((point) => ({ ...point, pixel: toPoint(point) }));
    const muted = points.filter((point) => point.muted).map((point) => toPoint(point));
    for (const pixel of muted) if (visible(pixel, 8)) dot(painter, pixel, 4.5, NEIGHBOUR, { alpha: 0.85, stroke: 1.3 });
    const numbered = Boolean(options.numbers);
    const radius = numbered ? (main.length > 99 ? 10.5 : main.length > 70 ? 9.5 : 11) : 6.5;
    // nummerierte Punkte, die sich überdecken würden, rücken leicht auseinander
    let moved = 0;
    if (numbered) {
      const inside = main.filter((point) => visible(point.pixel, radius));
      const spread = spreadPoints(inside.map((point) => point.pixel), radius);
      inside.forEach((point, index) => { point.pixel = spread.points[index]; });
      moved = spread.moved;
    }
    const shown = main.filter((point) => visible(point.pixel));
    const drawPoints = () => {
      for (const point of main.slice().sort((first, second) => first.pixel.y - second.pixel.y)) {
        if (visible(point.pixel, radius)) numberedDot(painter, point.pixel, radius, point.colour, numbered ? options.numbers?.get(point.key) ?? null : null);
      }
      for (const origin of origins) originSign(painter, origin, origin.colour, origin.text);
    };

    // ---- Startpunkte (auf der Live-Karte HTML-Marken) als heller Ring mit Nummer
    const origins = Array.from(frame.querySelectorAll<HTMLElement>(".map-origin")).map((element) => {
      const rect = rectOf(element);
      const span = element.querySelector("span");
      return { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2, colour: span ? getComputedStyle(span).backgroundColor : INK, text: span?.textContent?.trim() ?? "" };
    }).filter((origin) => visible(origin, 14));
    const inFrame = (selector: string) => Array.from(frame.querySelectorAll(selector)).some((element) => { const rect = rectOf(element); return rect.right > 0 && rect.bottom > 0 && rect.left < stage.width && rect.top < stage.height; });

    // ---- Legende: eigene Angaben der Karte, dazu die eingeschalteten Ebenen
    let legendBox: Box | null = null;
    let legendLift = 0;
    // ---- Quellenangabe des Kartengrunds, unten rechts im Bild
    const creditBox = drawCredit(painter, `© ${context.source}`);
    const legendWidth = Math.max(260, stage.width - 200);
    const legend: LegendItem[] = [];
    if (ownLegend) {
      for (const item of ownLegend) legend.push({ kind: item.kind ?? "dot", colour: item.colour, label: item.label });
      if (origins.length) legend.push({ kind: "ring", colour: INK, label: "Startpunkt" });
      if (numbered) legend.push({ kind: "number", label: "Nummer = Zeile der Tabelle" });
      if (context.active.has("primarySchools") && inFrame(".map-school-primary")) legend.push({ kind: "primary", label: "Grundschule" });
      if (context.active.has("secondarySchools") && inFrame(".map-school-secondary")) legend.push({ kind: "secondary", label: "weiterführende Schule" });
      if (context.active.has("districts")) legend.push({ kind: "line", colour: context.dark ? "#ffffff" : INK, label: "Stadtteil" });
      if (context.active.has("socialRooms")) legend.push({ kind: "line", colour: VIOLET, label: "Sozialraum" });
      if (context.active.has("catchments")) legend.push({ kind: "line", colour: context.dark ? CATCHMENT_LINE_ON_DARK : CATCHMENT_LINE, label: "Grundschulbezirk" });
      legendBox = drawLegend(painter, legend, true, legendWidth);
      // lange Quellenangabe (Luftbild): die Legende rückt darüber
      if (legendBox && legendBox.right + 8 > creditBox.left) { legendLift = creditBox.bottom - creditBox.top + 2; legendBox = drawLegend(painter, legend, true, legendWidth, legendLift); }
    } else {
      const element = frame.querySelector(".mapframe-bottomleft");
      if (element) legendBox = rectOf(element);
    }

    // ---- Namensschilder
    let labels: ExportImage["labels"];
    let dropped = 0;
    const named = options.labels === "names" && shown.length > 0 && shown.length <= NAME_LIMIT;
    if (named) {
      const obstacles: Box[] = [
        ...(legendBox ? [legendBox] : []),
        ...(creditBox ? [creditBox] : []),
        ...Array.from(frame.querySelectorAll(".leaflet-tooltip-permanent, .map-origin, .map-school")).map(rectOf)
          .filter((rect) => rect.right > 0 && rect.bottom > 0 && rect.left < stage.width && rect.top < stage.height),
      ];
      const markers: NameMarker[] = shown.map((point) => ({ id: point.key, name: point.name, point: point.pixel, colour: point.colour }));
      const layout = layoutNameLabels(painter, markers, radius, obstacles);
      dropped = layout.dropped;
      // Reihenfolge: Führungslinien, Punkte, Schilder
      if (!options.editable) paintLeaderLines(painter, layout.labels);
      drawPoints();
      if (options.editable) labels = toImageLabels(painter, layout.labels, { points: main.filter((point) => visible(point.pixel, radius)).map((point) => point.pixel), radius });
      else paintLabelBoxes(painter, layout.labels);
    } else drawPoints();
    if (ownLegend) drawLegend(painter, legend, false, legendWidth, legendLift);
    if (options.editable) paintFrame(painter);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Das Kartenbild konnte nicht erzeugt werden."))), options.format === "jpg" ? "image/jpeg" : "image/png", 0.86);
    });
    return { image: { blob, width: canvas.width, height: canvas.height, format: options.format, labels }, dropped, shown: shown.length, total: main.length, named, moved };
  } finally {
    delete frame.dataset.exporting;
    delete frame.dataset.exportLegend;
    if (previousStyle == null) frame.removeAttribute("style"); else frame.setAttribute("style", previousStyle);
    map.options.zoomSnap = previousSnap;
    placeholder.remove();
    map.invalidateSize(false);
    map.setView(centre, zoom, { animate: false });
    window.requestAnimationFrame(() => { try { if (frame.isConnected) map.invalidateSize(false); } catch { /* Karte inzwischen geschlossen */ } });
  }
}

export type SheetPreview = { plan: ReportPlan; tables: ExportTable[]; numbered: boolean };

/** Tabellen und Seitenplan für die gewählten Einstellungen – auch für die Vorschau im Dialog. */
export function prepareSheet(options: SheetOptions, config: MapExportConfig | undefined, fallbackTitle: string, extraNotes: string[] = []): SheetPreview & { numbers: Map<string, number> | null; notes: string[] } {
  const points = config?.points?.() ?? [];
  const main = points.filter((point) => !point.muted);
  const allTables = options.format !== "png" && options.tables ? (config?.tables?.() ?? []) : [];
  const rawTables = allTables.filter((table) => table.rows.length > 0);
  const emptyNotes = allTables.filter((table) => table.rows.length === 0 && table.emptyNote).map((table) => table.emptyNote as string);
  const keyed = rawTables.some((table) => table.rowKeys?.length);
  const wantNumbers = main.length > 0 && main.length <= NUMBER_LIMIT && (options.labels === "numbers" || (options.labels === "names" && keyed));
  const numbers = wantNumbers ? numbering(points, rawTables) : null;
  const tables = numbers ? rawTables.map((table) => withNumberColumn(table, numbers)) : rawTables.map((table) => ({ ...table }));
  const notes = [...(config?.notes?.() ?? []), ...emptyNotes, ...extraNotes];
  const plan = planSheet({
    title: options.title.trim() || config?.title || fallbackTitle,
    subtitle: options.subtitle.trim() || config?.subtitle,
    paper: options.paper,
    orientation: options.orientation,
    tables,
    notes,
    reserveLine: main.length > 0,
    separate: options.separate,
  });
  return { plan, tables, numbered: Boolean(numbers), numbers, notes };
}

/** Grenzen des Karteninhalts: hervorgehobene Punkte und Flächen; `null`, wenn die Karte keinen eigenen Inhalt hat. */
export function contentBounds(config: MapExportConfig | undefined): [[number, number], [number, number]] | null {
  let south = 90, west = 180, north = -90, east = -180, count = 0;
  const add = (lat: number, lng: number) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    south = Math.min(south, lat); north = Math.max(north, lat); west = Math.min(west, lng); east = Math.max(east, lng); count += 1;
  };
  const walk = (value: unknown) => {
    if (!Array.isArray(value)) return;
    if (typeof value[0] === "number" && typeof value[1] === "number") add(value[1] as number, value[0] as number);
    else for (const item of value) walk(item);
  };
  const points = (config?.points?.() ?? []).filter((point) => !point.muted);
  for (const point of points) add(point.lat, point.lng);
  for (const feature of config?.features?.() ?? []) {
    const geometry = feature.geometry;
    if (!geometry || geometry.type === "GeometryCollection") continue;
    if (geometry.type === "Point" && points.length) continue;
    walk(geometry.coordinates);
  }
  if (!count) return null;
  // ein einzelner Punkt bekommt etwas Umgebung
  const padLat = Math.max(0.0025 - (north - south) / 2, 0);
  const padLng = Math.max(0.004 - (east - west) / 2, 0);
  return [[south - padLat, west - padLng], [north + padLat, east + padLng]];
}

export async function runSheetExport(
  options: SheetOptions,
  context: SheetContext,
  onProgress: (label: string) => void,
): Promise<{ blob: Blob; fileName: string; pages: number }> {
  const { config } = context;
  const base = datedName(config?.fileName ?? "karte-kita-mainz");
  await Promise.all([500, 600, 700].map((weight) => document.fonts.load(`${weight} 14px ${getComputedStyle(document.body).fontFamily}`))).catch(() => undefined);

  if (options.format === "png") {
    onProgress("Die Karte wird aufbereitet …");
    const [width, height] = PICTURE_SIZE[options.shape];
    const points = config?.points?.() ?? [];
    const main = points.filter((point) => !point.muted);
    const numbers = options.labels === "numbers" && main.length && main.length <= NUMBER_LIMIT ? numbering(points, []) : null;
    const { image } = await captureSheet(context, { width, height }, { labels: options.labels, numbers, editable: false, format: "png", extent: options.extent, scale: PICTURE_SCALE });
    return { blob: image.blob, fileName: `${base}.png`, pages: 1 };
  }

  const prepared = prepareSheet(options, config, context.fallbackTitle, context.extraNotes);
  const { plan } = prepared;
  const geo = plan.geometry;
  const sections: PdfSection[] = plan.sections.map((section) => ({ ...section }));
  const first = sections[0];
  if (first?.map) {
    onProgress("Die Karte wird aufbereitet …");
    let density = STAGE_PX_PER_MM / geo.scale;
    if (first.map.width * density > 2000) density = 2000 / first.map.width;
    const stage = { width: Math.round(first.map.width * density), height: Math.round(first.map.height * density) };
    const { image, dropped, shown, total, named, moved } = await captureSheet(context, stage, { labels: options.labels, numbers: prepared.numbers, editable: options.format === "word", format: "jpg", extent: options.extent, scale: CAPTURE_SCALE });
    first.image = image;
    const remarks = [
      ...(options.labels === "names" && !named && shown > 0 ? [`Bei mehr als ${NAME_LIMIT} Punkten im Ausschnitt stehen ${prepared.numbered ? "Nummern statt Namen" : "keine Namen"} auf der Karte.`] : []),
      ...(shown < total && prepared.tables.length ? [`Im Kartenausschnitt ${shown === 1 ? "liegt" : "liegen"} ${shown} von ${total} Einrichtungen der Tabelle.`] : []),
      ...(moved ? ["Dicht beieinanderliegende Punkte sind leicht auseinandergerückt."] : []),
      ...(dropped ? [`${dropped} ${dropped === 1 ? "Name fand" : "Namen fanden"} keinen freien Platz${prepared.numbered ? " – siehe Nummer" : ""}.`] : []),
    ];
    if (remarks.length) first.notes = [...first.notes, remarks.join(" ")];
  }
  const sources = [`Kartengrund: ${context.source}`, `Stand ${new Date().toLocaleDateString("de-DE")}`];
  const suffix = `${options.paper}-${options.orientation === "portrait" ? "hoch" : "quer"}`;

  if (options.format === "pdf") {
    onProgress("Das PDF wird geschrieben …");
    const { renderPdf } = await import("./report-pdf");
    let pages = plan.pages;
    const blob = await renderPdf(plan, sections, { cover: false }, { sources, onPages: (count) => { pages = count; } });
    return { blob, fileName: `${base}-${suffix}.pdf`, pages };
  }
  onProgress("Das Word-Dokument wird geschrieben …");
  const { renderWord } = await import("./report-word");
  const blob = await renderWord(plan, sections, { cover: false }, { sources });
  return { blob, fileName: `${base}-${suffix}.docx`, pages: 0 };
}
