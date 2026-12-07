/**
 * Gemeinsame Bausteine für alle Exporte der Seite:
 *  – Kartenbild (PNG) aus einer Leaflet-Karte oder einem beliebigen Element
 *  – GeoJSON-Datei
 *  – Word-Dokument (.docx), bewusst aus echten Überschriften, Absätzen, Bildern und Tabellen
 *    aufgebaut, damit sich alles in Word weiterbearbeiten lässt.
 * Die schweren Bibliotheken (html2canvas, docx) werden erst beim Export geladen.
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
  /** kleinere Schrift und engere Zellen (Word), für Tabellen neben einer Karte */
  compact?: boolean;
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
  /** zweizeiliges Schild: feste Breite mit Umbruch; sonst passt sich das Feld dem Text an */
  wrap?: boolean;
  /** Führungslinie vom Punkt zum Schild */
  line?: { x1: number; y1: number; x2: number; y2: number };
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

export type WordSection = {
  /** Abschnittsüberschrift (Formatvorlage „Überschrift 1“) */
  heading?: string;
  /** kleine Zeile über der Überschrift, z. B. „Grundschulbezirk 3 von 22“ */
  kicker?: string;
  lead?: string;
  /** Kennzahlen als Reihe: [{ label: "Kitas", value: "12" }, …] */
  facts?: { label: string; value: string }[];
  image?: ExportImage;
  tables?: ExportTable[];
  notes?: string[];
  /** Bild links, Tabellen rechts (zweispaltig) statt untereinander */
  layout?: "stack" | "side";
  /** bei „side“: Anteil der Bildspalte an der Breite (Standard 0,6) */
  sideRatio?: number;
  /** größte Bildhöhe in mm (Standard: was auf die Seite passt) */
  imageMaxHeightMm?: number;
  /** Breite der Tabellen in mm bei „stack“ (Standard: Satzspiegel) */
  tableWidthMm?: number;
  /** größte Bildbreite in mm bei „stack“ (Standard: Satzspiegel) */
  imageMaxWidthMm?: number;
  pageBreakBefore?: boolean;
};

export type WordSpec = {
  title: string;
  subtitle?: string;
  paper?: "a4" | "a3";
  orientation?: "landscape" | "portrait";
  /** Titelseite mit großem Titel; die Abschnitte beginnen dann auf Seite 2 */
  cover?: { kicker?: string; lines?: string[] };
  sections: WordSection[];
  /** Text der Fußzeile links; rechts steht die Seitenzahl */
  footer?: string;
  /** Seitenrand in mm (Standard: 15, bei A3 18) */
  marginMm?: number;
  /** ohne Titelblock beginnen – wenn die Abschnitte ihre Überschriften selbst mitbringen */
  plainStart?: boolean;
};

const INK = "15181B";
const MUTED = "5F666D";
const RULE = "D6D6CF";
const PAPER = "F3F3EF";
const RED = "B3121C";
const FONT = "Calibri";
const FONT_HEAD = "Georgia";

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

// ------------------------------------------------------------------ Word

type Docx = typeof import("docx");

const escapeXml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const VML_NAMESPACES = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
let shapeCounter = 0;

/**
 * Namensschilder als Word-Textfelder (VML), verankert im Absatz des Kartenbilds: Maße in Punkt ab der
 * linken oberen Bildecke. Die Felder liegen vor dem Bild und lassen sich in Word frei verschieben und bearbeiten.
 */
function labelRuns(docx: Docx, labels: ImageLabel[], widthPt: number, heightPt: number) {
  const pt = (value: number) => (Math.round(value * 100) / 100).toString();
  const runs: InstanceType<Docx["ImportedXmlComponent"]>[] = [];
  const position = "mso-position-horizontal-relative:text;mso-position-vertical-relative:text";
  for (const label of labels) {
    if (!label.line) continue;
    shapeCounter += 1;
    runs.push(docx.ImportedXmlComponent.fromXmlString(
      `<w:r ${VML_NAMESPACES}><w:pict><v:line id="kitalinie${shapeCounter}" style="position:absolute;z-index:${251650000 + shapeCounter};${position}" from="${pt(label.line.x1 * widthPt)}pt,${pt(label.line.y1 * heightPt)}pt" to="${pt(label.line.x2 * widthPt)}pt,${pt(label.line.y2 * heightPt)}pt" strokecolor="#3a3f45" strokeweight=".6pt"/></w:pict></w:r>`,
    ) as InstanceType<Docx["ImportedXmlComponent"]>);
  }
  for (const label of labels) {
    shapeCounter += 1;
    const boxWidth = Math.max(18, label.width * widthPt);
    const boxHeight = Math.max(9, label.height * heightPt);
    const style = [
      "position:absolute",
      `margin-left:${pt(label.x * widthPt)}pt`,
      `margin-top:${pt(label.y * heightPt)}pt`,
      `width:${pt(boxWidth)}pt`,
      `height:${pt(boxHeight)}pt`,
      `z-index:${251700000 + shapeCounter}`,
      label.wrap ? "mso-wrap-style:square" : "mso-wrap-style:none",
      position,
    ].join(";");
    runs.push(docx.ImportedXmlComponent.fromXmlString(
      `<w:r ${VML_NAMESPACES}><w:pict><v:rect id="kitaname${shapeCounter}" o:allowincell="t" style="${style}" fillcolor="white" strokecolor="#8a8f94" strokeweight=".5pt"><v:textbox style="mso-fit-shape-to-text:t" inset="2.4pt,.9pt,2.4pt,.9pt"><w:txbxContent><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="180" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/><w:color w:val="${INK}"/><w:sz w:val="14"/><w:szCs w:val="14"/></w:rPr><w:t xml:space="preserve">${escapeXml(label.text)}</w:t></w:r></w:p></w:txbxContent></v:textbox></v:rect></w:pict></w:r>`,
    ) as InstanceType<Docx["ImportedXmlComponent"]>);
  }
  return runs;
}

function isNumeric(value: ExportCell) {
  return typeof value === "number" || /^[-−+]?\d[\d.,]*\s*(%|m|km|Min\.?)?$/.test(String(value).trim());
}

function buildTable(docx: Docx, table: ExportTable, totalWidth: number) {
  const { AlignmentType, BorderStyle, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType } = docx;
  const count = table.columns.length;
  const weights = table.widths?.length === count ? table.widths : table.columns.map(() => 1);
  const weightSum = weights.reduce((sum, value) => sum + value, 0);
  const widths = weights.map((weight) => Math.round((weight / weightSum) * totalWidth));
  const right = new Set(table.alignRight ?? table.columns.map((_, index) => index).filter((index) => table.rows.length > 0 && table.rows.every((row) => row[index] === "" || row[index] === "–" || isNumeric(row[index]))));
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const hair = { style: BorderStyle.SINGLE, size: 4, color: RULE };
  const strong = { style: BorderStyle.SINGLE, size: 8, color: INK };

  const cell = (text: ExportCell, index: number, kind: "head" | "body" | "total") => new TableCell({
    width: { size: widths[index], type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    margins: table.compact ? { top: 36, bottom: 36, left: 50, right: 50 } : { top: 50, bottom: 50, left: 80, right: 80 },
    shading: kind === "head" ? { type: ShadingType.CLEAR, color: "auto", fill: PAPER } : undefined,
    borders: {
      top: kind === "head" || kind === "total" ? strong : none,
      bottom: kind === "head" ? strong : hair,
      left: none,
      right: none,
    },
    children: [new Paragraph({
      alignment: right.has(index) ? AlignmentType.RIGHT : AlignmentType.LEFT,
      spacing: { before: 0, after: 0 },
      children: [new TextRun({
        // nach einem Schrägstrich darf Word umbrechen (unsichtbares Trennzeichen)
        text: typeof text === "number" ? text.toLocaleString("de-DE") : String(text).replace(/(\p{L})\/(\p{L})/gu, "$1/\u200b$2"),
        font: FONT,
        size: table.compact ? (kind === "head" ? 14 : 16) : (kind === "head" ? 16 : 18),
        bold: kind !== "body",
        color: kind === "head" ? MUTED : INK,
      })],
    })],
  });

  return new Table({
    width: { size: totalWidth, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({ tableHeader: true, children: table.columns.map((column, index) => cell(column, index, "head")) }),
      ...table.rows.map((row, rowIndex) => new TableRow({
        cantSplit: true,
        children: table.columns.map((_, index) => cell(row[index] ?? "", index, table.totalRow && rowIndex === table.rows.length - 1 ? "total" : "body")),
      })),
    ],
  });
}

/** Baut ein bearbeitbares Word-Dokument. Alle Texte sind echte Absätze, Tabellen echte Word-Tabellen. */
export async function buildWordDocument(spec: WordSpec): Promise<Blob> {
  const docx = await import("docx");
  const {
AlignmentType, BorderStyle, Document, Footer, ImageRun, LineRuleType, Packer, PageBreak, PageNumber, PageOrientation, Paragraph,
    TabStopType, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType, convertMillimetersToTwip,
  } = docx;

  const landscape = (spec.orientation ?? "landscape") === "landscape";
  const [shortSide, longSide] = spec.paper === "a3" ? [297, 420] : [210, 297];
  const pageWidthMm = landscape ? longSide : shortSide;
  const pageHeightMm = landscape ? shortSide : longSide;
  const marginMm = spec.marginMm ?? (spec.paper === "a3" ? 18 : 15);
  const contentWidth = convertMillimetersToTwip(pageWidthMm - marginMm * 2);
  const contentHeightMm = pageHeightMm - marginMm * 2 - 12;
  const pxPerMm = 96 / 25.4;
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };

  const text = (value: string, options: { size?: number; bold?: boolean; color?: string; font?: string; italics?: boolean } = {}) => new TextRun({
    text: value, font: options.font ?? FONT, size: options.size ?? 20, bold: options.bold, color: options.color ?? INK, italics: options.italics,
  });

  async function imageParagraphs(image: ExportImage, maxWidthMm: number, maxHeightMm: number) {
    const ratio = image.width / image.height;
    let widthMm = maxWidthMm;
    let heightMm = widthMm / ratio;
    if (heightMm > maxHeightMm) { heightMm = maxHeightMm; widthMm = heightMm * ratio; }
    const data = new Uint8Array(await image.blob.arrayBuffer());
    const ptPerMm = 72 / 25.4;
    const overlays = image.labels?.length ? labelRuns(docx, image.labels, widthMm * ptPerMm, heightMm * ptPerMm) : [];
    const paragraphs = [new Paragraph({
      spacing: { before: 0, after: image.caption ? 60 : 140 },
      children: [
        // erst die Textfelder (im selben Absatz verankert), dann das Bild
        ...(overlays as unknown as InstanceType<Docx["ImageRun"]>[]),
        new ImageRun({ type: image.format ?? "png", data, transformation: { width: Math.round(widthMm * pxPerMm), height: Math.round(heightMm * pxPerMm) }, outline: { type: "solidFill", solidFillType: "rgb", value: INK, width: 6350 } }),
      ],
    })];
    if (image.caption) paragraphs.push(new Paragraph({ spacing: { before: 0, after: 140 }, children: [text(image.caption, { size: 16, color: MUTED })] }));
    return paragraphs;
  }

  function tableBlocks(tables: ExportTable[], width: number) {
    return tables.flatMap((table) => [
      ...(table.title ? [new Paragraph({ spacing: { before: 120, after: 70 }, keepNext: true, children: [text(table.title, { size: 20, bold: true })] })] : []),
      buildTable(docx, table, width),
      new Paragraph({ spacing: { before: 0, after: 0, line: 160, lineRule: LineRuleType.EXACT }, children: [] }),
    ]);
  }

  const children: (InstanceType<Docx["Paragraph"]> | InstanceType<Docx["Table"]>)[] = [];

  if (spec.cover) {
    children.push(
      new Paragraph({ spacing: { before: convertMillimetersToTwip(pageHeightMm * 0.22), after: 160 }, children: [text((spec.cover.kicker ?? "").toUpperCase(), { size: 18, bold: true, color: RED })] }),
      new Paragraph({ spacing: { before: 0, after: 200 }, children: [text(spec.title, { size: spec.paper === "a3" ? 84 : 64, bold: true, font: FONT_HEAD })] }),
      ...(spec.subtitle ? [new Paragraph({ spacing: { before: 0, after: 400 }, children: [text(spec.subtitle, { size: 28, color: MUTED })] })] : []),
      new Paragraph({ border: { top: { style: BorderStyle.SINGLE, size: 12, color: INK, space: 8 } }, spacing: { before: 0, after: 80 }, children: [] }),
      ...(spec.cover.lines ?? []).map((line) => new Paragraph({ spacing: { before: 0, after: 60 }, children: [text(line, { size: 20, color: MUTED })] })),
    );
  } else if (!spec.plainStart) {
    children.push(
      new Paragraph({ spacing: { before: 0, after: spec.subtitle ? 40 : 160 }, children: [text(spec.title, { size: 40, bold: true, font: FONT_HEAD })] }),
      ...(spec.subtitle ? [new Paragraph({ spacing: { before: 0, after: 160 }, children: [text(spec.subtitle, { size: 20, color: MUTED })] })] : []),
    );
  }

  for (const [index, section] of spec.sections.entries()) {
    const breakBefore = section.pageBreakBefore ?? (Boolean(spec.cover) || index > 0);
    const first = new Paragraph({
      spacing: { before: 0, after: section.kicker ? 30 : 0 },
      children: [
        ...(breakBefore ? [new PageBreak()] : []),
        ...(section.kicker ? [text(section.kicker.toUpperCase(), { size: 15, bold: true, color: RED })] : []),
      ],
    });
    if (breakBefore || section.kicker) children.push(first);
    if (section.heading) {
      children.push(new Paragraph({
        style: "Heading1",
        keepNext: true,
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: INK, space: 6 } },
        spacing: { before: 0, after: 140 },
        children: [text(section.heading, { size: 34, bold: true, font: FONT_HEAD })],
      }));
    }
    if (section.lead) children.push(new Paragraph({ spacing: { before: 0, after: 140 }, children: [text(section.lead, { size: 20, color: MUTED })] }));

    if (section.facts?.length) {
      const width = Math.min(Math.floor(contentWidth / section.facts.length), convertMillimetersToTwip(46));
      children.push(new Table({
        width: { size: width * section.facts.length, type: WidthType.DXA },
        columnWidths: section.facts.map(() => width),
        layout: TableLayoutType.FIXED,
        rows: [new TableRow({
          children: section.facts.map((fact, factIndex) => new TableCell({
            width: { size: width, type: WidthType.DXA },
            margins: { top: 40, bottom: 60, left: factIndex ? 140 : 0, right: 80 },
            borders: { top: none, bottom: none, right: none, left: factIndex ? { style: BorderStyle.SINGLE, size: 4, color: RULE } : none },
            children: [
              new Paragraph({ spacing: { before: 0, after: 0 }, children: [text(fact.label, { size: 15, color: MUTED })] }),
              new Paragraph({ spacing: { before: 0, after: 0 }, children: [text(fact.value, { size: 30, bold: true, font: FONT_HEAD })] }),
            ],
          })),
        })],
      }), new Paragraph({ spacing: { before: 0, after: 0, line: 150, lineRule: LineRuleType.EXACT }, children: [] }));
    }

    // Platz, den Titel, Überschrift, Kennzahlen, Bildunterschrift und Anmerkungen auf der Seite brauchen
    const titleRoomMm = !spec.cover && !spec.plainStart && index === 0 && !breakBefore ? (spec.subtitle ? 24 : 18) : 0;
    // Sind Breite und Höhe des Bilds vorgegeben (geplantes Seitenlayout), gelten sie unverändert.
    const planned = section.imageMaxWidthMm != null && section.imageMaxHeightMm != null;
    const noteRoomMm = (section.notes?.length ?? 0) * 7 + (section.image?.caption ? 7 : 0);
    const headRoomMm = titleRoomMm + noteRoomMm + (section.heading ? 16 : 0) + (section.lead ? 10 : 0) + (section.facts?.length ? 20 : 0) + (section.kicker ? 5 : 0);
    if (section.layout === "side" && section.image && section.tables?.length) {
      const gap = convertMillimetersToTwip(6);
      const ratio = Math.min(0.75, Math.max(0.3, section.sideRatio ?? 0.6));
      const leftWidth = Math.round(contentWidth * ratio);
      const rightWidth = contentWidth - leftWidth;
      const leftMm = (pageWidthMm - marginMm * 2) * ratio - 6;
      children.push(new Table({
        width: { size: contentWidth, type: WidthType.DXA },
        columnWidths: [leftWidth, rightWidth],
        layout: TableLayoutType.FIXED,
        rows: [new TableRow({
          children: [
            new TableCell({
              width: { size: leftWidth, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP,
              margins: { top: 0, bottom: 0, left: 0, right: gap },
              borders: { top: none, bottom: none, left: none, right: none },
              children: await imageParagraphs(section.image, Math.min(leftMm, section.imageMaxWidthMm ?? Infinity), planned ? (section.imageMaxHeightMm as number) : Math.min(section.imageMaxHeightMm ?? Infinity, contentHeightMm - headRoomMm - 6)),
            }),
            new TableCell({
              width: { size: rightWidth, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP,
              margins: { top: 0, bottom: 0, left: 0, right: 0 },
              borders: { top: none, bottom: none, left: none, right: none },
              children: tableBlocks(section.tables, rightWidth),
            }),
          ],
        })],
      }));
    } else {
      if (section.image) {
        children.push(...await imageParagraphs(
          section.image,
          Math.min(section.imageMaxWidthMm ?? Infinity, pageWidthMm - marginMm * 2),
          planned ? (section.imageMaxHeightMm as number) : Math.min(section.imageMaxHeightMm ?? Infinity, Math.max(60, contentHeightMm - headRoomMm - (section.tables?.length && !section.imageMaxHeightMm ? 70 : 8))),
        ));
      }
      if (section.tables?.length) children.push(...tableBlocks(section.tables, section.tableWidthMm ? Math.min(contentWidth, convertMillimetersToTwip(section.tableWidthMm)) : contentWidth));
    }
    for (const note of section.notes ?? []) {
      children.push(new Paragraph({ spacing: { before: 60, after: 40 }, children: [text(note, { size: 16, color: MUTED })] }));
    }
  }

  const document = new Document({
    creator: "Kita-Bedarfsplan Mainz",
    title: spec.title,
    description: spec.subtitle,
    styles: {
      default: { document: { run: { font: FONT, size: 20, color: INK }, paragraph: { spacing: { line: 276 } } } },
      paragraphStyles: [{
        id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT_HEAD, size: 34, bold: true, color: INK },
        paragraph: { spacing: { before: 0, after: 140 }, outlineLevel: 0 },
      }],
    },
    sections: [{
      properties: {
        page: {
          size: {
            // docx erwartet die Hochformat-Maße und dreht bei LANDSCAPE selbst
            width: convertMillimetersToTwip(shortSide),
            height: convertMillimetersToTwip(longSide),
            orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
          },
          margin: {
            top: convertMillimetersToTwip(marginMm), bottom: convertMillimetersToTwip(marginMm + 4),
            left: convertMillimetersToTwip(marginMm), right: convertMillimetersToTwip(marginMm),
          },
        },
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            tabStops: [{ type: TabStopType.RIGHT, position: contentWidth }],
            border: { top: { style: BorderStyle.SINGLE, size: 4, color: RULE, space: 6 } },
            alignment: AlignmentType.LEFT,
            children: [
              text(spec.footer ?? "Kita-Bedarfsplan Mainz", { size: 15, color: MUTED }),
              new TextRun({ children: ["\tSeite ", PageNumber.CURRENT, " von ", PageNumber.TOTAL_PAGES], font: FONT, size: 15, color: MUTED }),
            ],
          })],
        }),
      },
      children,
    }],
  });

  return Packer.toBlob(document);
}

/** Dateiname mit Datum, z. B. „kitas-nach-traeger-2026-12-07“. */
export function datedName(base: string) {
  return `${slugify(base)}-${new Date().toISOString().slice(0, 10)}`;
}
