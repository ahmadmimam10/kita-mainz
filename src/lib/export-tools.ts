/**
 * Gemeinsame Bausteine für alle Exporte der Seite:
 *  – Kartenbild (PNG) aus einer Leaflet-Karte oder einem beliebigen Element
 *  – GeoJSON-Datei
 * Die schwere Bibliothek (html2canvas) wird erst beim Export geladen. PDF und Word entstehen in
 * components/export (report-pdf.ts, report-word.ts).
 */
import type * as Leaflet from "leaflet";

export type ExportCell = string | number;

export type ExportTable = {
  title?: string;
  columns: string[];
  rows: ExportCell[][];
  /** relative Spaltenbreiten, z. B. [3, 1, 1]; Standard: gleich breit */
  widths?: number[];
  /** Hinweis, der statt einer leeren Tabelle unter der Karte steht */
  emptyNote?: string;
  /** Spalten (Index), die rechtsbündig gesetzt werden; Standard: alle Zahlenspalten */
  alignRight?: number[];
  /** letzte Zeile als Summenzeile hervorheben */
  totalRow?: boolean;
  /** Schlüssel der Kartenpunkte je Zeile (ohne Summenzeile) – daraus entsteht die Spalte „Nr.“ passend zur Karte */
  rowKeys?: string[];
};

/**
 * Namensschild auf einem Kartenbild; Lage und Größe als Anteile (0 bis 1) der Bildbreite und -höhe.
 * Im Word-Dokument wird daraus ein eigenes Textfeld, das sich verschieben, ändern und löschen lässt.
 */
export type ImageLabel = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Zeilen des Schilds, wie sie im PDF umbrochen sind */
  lines?: string[];
  /** Schriftgröße und Innenabstand links als Anteil der Bildbreite, Zeilenhöhe und Innenabstand oben als Anteil der Bildhöhe */
  size?: number;
  pitch?: number;
  padX?: number;
  padY?: number;
  /** Führungslinie vom Punkt zum Schild */
  line?: { x1: number; y1: number; x2: number; y2: number; cuts?: [number, number][] };
};

export type ExportImage = {
  blob: Blob;
  width: number;
  height: number;
  caption?: string;
  /** Bildformat des Blobs; Standard: png */
  format?: "png" | "jpg";
  /** Namensschilder, die nicht ins Bild gemalt sind, sondern in Word als Textfelder darüberliegen */
  labels?: ImageLabel[];
  /** Hinweis zum Bild, z. B. „3 Namen fanden keinen Platz“ */
  remark?: string;
};

export function slugify(value: string) {
  return value
    .toLocaleLowerCase("de")
    .replaceAll("ä", "ae").replaceAll("ö", "oe").replaceAll("ü", "ue").replaceAll("ß", "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "export";
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadGeoJson(collection: GeoJSON.FeatureCollection, fileName: string) {
  const blob = new Blob([JSON.stringify(collection, null, 1)], { type: "application/geo+json" });
  downloadBlob(blob, fileName.endsWith(".geojson") ? fileName : `${fileName}.geojson`);
}

function canvasToBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Das Bild konnte nicht erzeugt werden."))), "image/png");
  });
}

/** Rendert ein Element als PNG. `ignore` blendet Bedienelemente aus (CSS-Selektor). */
export async function captureElement(element: HTMLElement, options: { scale?: number; ignore?: string; background?: string } = {}): Promise<ExportImage> {
  const html2canvas = (await import("html2canvas")).default;
  const canvas = await html2canvas(element, {
    allowTaint: false,
    backgroundColor: options.background ?? "#ffffff",
    imageTimeout: 12_000,
    logging: false,
    scale: options.scale ?? 2,
    useCORS: true,
    ignoreElements: options.ignore ? (node) => node instanceof Element && node.matches(options.ignore as string) : undefined,
  });
  return { blob: await canvasToBlob(canvas), width: canvas.width, height: canvas.height };
}

/** Wandelt ein Bild in JPEG um (deutlich kleiner als PNG – für Berichte mit vielen Karten). */
export async function toJpeg(image: ExportImage, quality = 0.85): Promise<ExportImage> {
  const bitmap = await createImageBitmap(image.blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Das Bild konnte nicht umgewandelt werden.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Das Bild konnte nicht umgewandelt werden."))), "image/jpeg", quality);
  });
  return { ...image, blob, format: "jpg" };
}

/**
 * Wartet, bis die Kartenkacheln geladen sind (höchstens `timeout` ms). Schlägt eine Kachel fehl
 * (langsamer Luftbild-Dienst), wird die betroffene Ebene einmal neu angefordert, solange Zeit bleibt –
 * sonst bliebe im Bild ein weißes Feld.
 */
export async function waitForTiles(map: Leaflet.Map, timeout = 3500) {
  const started = Date.now();
  type Tiles = Leaflet.TileLayer & { isLoading?: () => boolean };
  const round = (limit: number) => new Promise<Tiles[]>((resolve) => {
    let pending = 0;
    let done = false;
    const failed = new Set<Tiles>();
    const cleanup: (() => void)[] = [];
    const finish = () => {
      if (done) return;
      done = true;
      cleanup.forEach((off) => off());
      resolve([...failed]);
    };
    map.eachLayer((layer) => {
      const tiles = layer as Tiles;
      if (typeof tiles.isLoading !== "function") return;
      const onError = () => { failed.add(tiles); };
      tiles.on("tileerror", onError);
      cleanup.push(() => tiles.off("tileerror", onError));
      if (tiles.isLoading()) {
        pending += 1;
        const onLoad = () => { pending -= 1; if (pending <= 0) finish(); };
        tiles.once("load", onLoad);
        cleanup.push(() => tiles.off("load", onLoad));
      }
    });
    if (!pending) finish();
    window.setTimeout(finish, Math.max(0, limit));
  });
  const failed = await round(timeout);
  const left = timeout - (Date.now() - started);
  if (failed.length && left > 1500) {
    failed.forEach((tiles) => tiles.redraw());
    await round(left);
  }
  await new Promise<void>((resolve) => window.setTimeout(resolve, 180));
}


const MAP_CHROME = ".mapframe-tools, .mapframe-panel, .mapframe-hint, .mapframe-topleft, .map-busy, .leaflet-control-zoom, [data-export-hide]";

/** Grauton von Hand, falls der Browser `ctx.filter` nicht kennt (Safari). */
function greyOut(context: CanvasRenderingContext2D, width: number, height: number) {
  const image = context.getImageData(0, 0, width, height);
  const data = image.data;
  for (let index = 0; index < data.length; index += 4) {
    const grey = 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
    for (let channel = 0; channel < 3; channel += 1) {
      const mixed = data[index + channel] * 0.08 + grey * 0.92;
      data[index + channel] = Math.min(255, ((mixed - 128) * 0.92 + 128) * 1.06);
    }
  }
  context.putImageData(image, 0, 0);
}

/**
 * Bild der Karte, wie sie gerade zu sehen ist – ohne Knöpfe, mit Legende und Quellenangabe.
 * `frame` ist das äußere Element der Karte (bei MapFrame: `.mapframe`).
 * Die Kacheln der Grundkarte werden selbst gezeichnet (samt Grauton), alles Übrige legt html2canvas darüber.
 */
export async function captureMap(map: Leaflet.Map, frame: HTMLElement, scale = 2, strokeScale = 1): Promise<ExportImage> {
  await waitForTiles(map);
  const box = frame.getBoundingClientRect();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(box.width * scale);
  canvas.height = Math.round(box.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Das Bild konnte nicht erzeugt werden.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  const tiles = Array.from(frame.querySelectorAll<HTMLImageElement>(".leaflet-tile-pane img.leaflet-tile"))
    .filter((tile) => tile.complete && tile.naturalWidth > 0);
  const layer = tiles[0]?.closest<HTMLElement>(".leaflet-layer");
  const filter = layer ? getComputedStyle(layer).filter : "none";
  const wantsFilter = Boolean(filter && filter !== "none");
  const canFilter = "filter" in context;
  if (wantsFilter && canFilter) context.filter = filter;
  for (const tile of tiles) {
    const rect = tile.getBoundingClientRect();
    context.drawImage(tile, (rect.left - box.left) * scale, (rect.top - box.top) * scale, rect.width * scale, rect.height * scale);
  }
  if (wantsFilter && canFilter) context.filter = "none";
  else if (wantsFilter) greyOut(context, canvas.width, canvas.height);

  // Flächen und Linien (SVG/Canvas der Karte) in der Reihenfolge ihrer Ebenen selbst zeichnen –
  // html2canvas setzt verschobene SVG-Ebenen von Leaflet sonst an die falsche Stelle.
  const vectors = Array.from(frame.querySelectorAll<SVGSVGElement | HTMLCanvasElement>(".leaflet-pane > svg, .leaflet-pane > canvas"))
    .map((node) => ({ node, order: Number(getComputedStyle(node.parentElement as HTMLElement).zIndex) || 0 }))
    .sort((first, second) => first.order - second.order);
  for (const { node } of vectors) {
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const target = [(rect.left - box.left) * scale, (rect.top - box.top) * scale, rect.width * scale, rect.height * scale] as const;
    if (node instanceof HTMLCanvasElement) { context.drawImage(node, ...target); continue; }
    const copy = node.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", String(rect.width * scale));
    copy.setAttribute("height", String(rect.height * scale));
    copy.removeAttribute("style");
    // Ist die Karte für den Export größer aufgebaut als gewohnt, wachsen die Linien mit (sonst wirkten sie dünn).
    if (strokeScale !== 1) {
      copy.querySelectorAll("path").forEach((path) => {
        const weight = Number.parseFloat(path.getAttribute("stroke-width") ?? "");
        if (weight) path.setAttribute("stroke-width", String(weight * strokeScale));
        const dash = path.getAttribute("stroke-dasharray");
        if (dash) path.setAttribute("stroke-dasharray", dash.split(/[ ,]+/).map((part) => String((Number.parseFloat(part) || 0) * strokeScale)).join(" "));
      });
    }
    const picture = new Image();
    const source = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
    await new Promise<void>((resolve) => { picture.onload = () => resolve(); picture.onerror = () => resolve(); picture.src = source; });
    if (picture.naturalWidth) context.drawImage(picture, ...target);
  }

  const html2canvas = (await import("html2canvas")).default;
  const overlay = await html2canvas(frame, {
    allowTaint: false,
    backgroundColor: null,
    imageTimeout: 12_000,
    logging: false,
    scale,
    useCORS: true,
    ignoreElements: (node) => node instanceof Element
      && (node.classList.contains("leaflet-tile-pane") || node.matches(MAP_CHROME) || node.matches(".leaflet-pane > svg, .leaflet-pane > canvas")),
    onclone: (_document, element) => {
      // Der Kartengrund ist schon gezeichnet – Hintergründe der Kopie dürfen ihn nicht überdecken.
      element.style.background = "transparent";
      element.style.borderColor = "transparent";
      element.querySelectorAll<HTMLElement>(".mapframe-map, .leaflet-container").forEach((node) => { node.style.background = "transparent"; });
    },
  });
  context.drawImage(overlay, 0, 0, canvas.width, canvas.height);
  return { blob: await canvasToBlob(canvas), width: canvas.width, height: canvas.height };
}

/** Dateiname mit Datum, z. B. „kitas-nach-traeger-2026-12-07“. */
export function datedName(base: string) {
  return `${slugify(base)}-${new Date().toISOString().slice(0, 10)}`;
}
