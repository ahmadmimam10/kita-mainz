/**
 * PDF des Berichts: echter Text und Vektorlinien (jsPDF), die Karten als JPEG.
 * Schriften der Seite (IBM Plex Sans, Source Serif 4) werden eingebettet; fehlen sie, greifen die Standardschriften.
 */
import type { jsPDF as JsPdf } from "jspdf";
import { addressFor, type Facility } from "@/lib/data";
import type { ExportCell, ExportImage } from "@/lib/export-tools";
import { loadFontBytes } from "./report-fonts";
import { bodyTop, factsTop, type Geometry, type PlannedTable, type ReportPlan, type SectionPlan, TABLE_GAP, TABLE_TITLE_ROOM } from "./report-model";

type Rgb = [number, number, number];
const INK: Rgb = [21, 24, 27];
const INK2: Rgb = [58, 63, 69];
const MUTED: Rgb = [106, 111, 118];
const RULE: Rgb = [214, 214, 207];
const PAPER: Rgb = [243, 243, 239];
const RED: Rgb = [179, 18, 28];

type FontRole = "sans" | "bold" | "serif";
type Fonts = Record<FontRole, [string, string]>;

const FONT_FILES: { file: string; family: string; style: string }[] = [
  { file: "IBMPlexSans-Regular.ttf", family: "Plex", style: "normal" },
  { file: "IBMPlexSans-SemiBold.ttf", family: "Plex", style: "bold" },
  { file: "SourceSerif4-SemiBold.ttf", family: "SourceSerif", style: "bold" },
];


function toBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

/** Die Schriftdateien für jsPDF; bei einem Fehler entsteht das PDF mit Standardschriften. */
async function loadFonts() {
  const bytes = await loadFontBytes();
  return bytes ? bytes.map(toBase64) : null;
}

/** Meldet die Schriften im PDF an; ohne Schriftdateien bleiben die Standardschriften von jsPDF. */
function registerFonts(pdf: JsPdf, fontData: string[] | null): Fonts {
  if (!fontData) return { sans: ["helvetica", "normal"], bold: ["helvetica", "bold"], serif: ["times", "bold"] };
  FONT_FILES.forEach((font, index) => {
    pdf.addFileToVFS(font.file, fontData[index]);
    pdf.addFont(font.file, font.family, font.style);
  });
  return { sans: ["Plex", "normal"], bold: ["Plex", "bold"], serif: ["SourceSerif", "bold"] };
}

/**
 * Textbreite in mm, gemessen wie im PDF. Der Word-Export rechnet damit, damit Zeilenumbrüche und Kürzungen
 * in beiden Formaten an derselben Stelle liegen.
 */
export async function createPdfMeasure(): Promise<(text: string, pt: number, role?: FontRole) => number> {
  const [{ jsPDF }, fontData] = await Promise.all([import("jspdf"), loadFonts()]);
  const pdf = new jsPDF({ unit: "mm" });
  const fonts = registerFonts(pdf, fontData);
  return (text, pt, role = "sans") => {
    pdf.setFont(fonts[role][0], fonts[role][1]);
    pdf.setFontSize(pt);
    return pdf.getTextWidth(text);
  };
}

export type PdfSection = SectionPlan & { image?: ExportImage };

type Pen = {
  pdf: JsPdf;
  geo: Geometry;
  fonts: Fonts;
  s: number;
};

function setFont(pen: Pen, role: FontRole, size: number, colour: Rgb = INK) {
  pen.pdf.setFont(pen.fonts[role][0], pen.fonts[role][1]);
  pen.pdf.setFontSize(size * pen.s);
  pen.pdf.setTextColor(colour[0], colour[1], colour[2]);
}

function rule(pen: Pen, x1: number, y: number, x2: number, colour: Rgb = INK, width = 0.35) {
  pen.pdf.setDrawColor(colour[0], colour[1], colour[2]);
  pen.pdf.setLineWidth(width);
  pen.pdf.line(x1, y, x2, y);
}

function fitText(pen: Pen, text: string, width: number) {
  if (pen.pdf.getTextWidth(text) <= width) return text;
  let cut = text;
  while (cut.length > 3 && pen.pdf.getTextWidth(`${cut}…`) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** Zeilenumbruch für Tabellenzellen: an Leerzeichen, bei langen Wörtern auch nach „/“ und „-“ – nie mitten im Wort, solange es anders geht. */
function wrapCell(pen: Pen, text: string, width: number): string[] {
  const { pdf } = pen;
  const fits = (value: string) => pdf.getTextWidth(value) <= width;
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word;
    if (fits(joined)) { line = joined; continue; }
    const parts = fits(word) ? [word] : word.split(/(?<=[/-])/);
    parts.forEach((part, index) => {
      const candidate = !line ? part : index === 0 ? `${line} ${part}` : `${line}${part}`;
      if (!line || fits(candidate)) line = candidate;
      else { lines.push(line); line = part; }
    });
  }
  if (line) lines.push(line);
  return lines.flatMap((entry) => (fits(entry) ? [entry] : (pdf.splitTextToSize(entry, width) as string[])));
}

function cellText(value: ExportCell) {
  return typeof value === "number" ? value.toLocaleString("de-DE") : String(value);
}

// ---------------------------------------------------------------- Seitenkopf

type Continued = false | "Einrichtungen" | "Summen" | "Fortsetzung" | "Tabellen";

function sectionHead(pen: Pen, section: { kicker: string; heading: string; lead?: string; facts: { label: string; value: string }[] }, continued: Continued = false) {
  const { pdf, geo, s } = pen;
  const x = geo.margin;
  setFont(pen, "bold", 6.8, RED);
  pdf.text(section.kicker.toLocaleUpperCase("de"), x, geo.margin + 3 * s, { charSpace: 0.25 });
  setFont(pen, "serif", continued ? 14 : 19);
  const heading = fitText(pen, continued ? `${section.heading} – ${continued}` : section.heading, geo.contentWidth);
  pdf.text(heading, x, geo.margin + 11 * s);
  rule(pen, x, geo.ruleY, x + geo.contentWidth, INK, 0.45);
  if (continued) return;
  if (section.lead) {
    setFont(pen, "sans", 8.6, MUTED);
    pdf.text(fitText(pen, section.lead, geo.contentWidth), x, geo.ruleY + 5.2 * s);
  }
  if (section.facts.length) {
    const top = factsTop(geo, Boolean(section.lead));
    const width = Math.min(44 * s, geo.contentWidth / section.facts.length);
    section.facts.forEach((fact, index) => {
      const left = x + index * width;
      if (index) {
        pdf.setDrawColor(RULE[0], RULE[1], RULE[2]);
        pdf.setLineWidth(0.2);
        pdf.line(left, top + 0.5 * s, left, top + 11.5 * s);
      }
      setFont(pen, "sans", 6.8, MUTED);
      pdf.text(fact.label, left + (index ? 4 * s : 0), top + 3.2 * s);
      setFont(pen, "serif", 15.5);
      pdf.text(fact.value, left + (index ? 4 * s : 0), top + 10.4 * s);
    });
  }
}

// ---------------------------------------------------------------- Tabelle

type TableRun = { x: number; y: number; bottom: number; newPage: () => { y: number; bottom: number } };

function drawTable(pen: Pen, table: PlannedTable, run: TableRun) {
  const { pdf, geo, s } = pen;
  const padX = 1.6 * s;
  const lineHeight = geo.tableFont * 0.3528 * 1.22;
  const lefts: number[] = [];
  table.mm.reduce((sum, width, index) => { lefts[index] = run.x + sum; return sum + width; }, 0);
  const right = run.x + table.widthMm;
  const alignRight = new Set(table.alignRight ?? []);
  let y = run.y;
  let bottom = run.bottom;

  const header = () => {
    pdf.setFillColor(PAPER[0], PAPER[1], PAPER[2]);
    pdf.rect(run.x, y, table.widthMm, geo.headRowHeight, "F");
    rule(pen, run.x, y, right, INK, 0.35);
    rule(pen, run.x, y + geo.headRowHeight, right, INK, 0.35);
    setFont(pen, "bold", 6.6, MUTED);
    table.columns.forEach((column, index) => {
      const text = fitText(pen, column, table.mm[index] - padX * 1.2);
      if (alignRight.has(index)) pdf.text(text, lefts[index] + table.mm[index] - padX, y + geo.headRowHeight * 0.64, { align: "right" });
      else pdf.text(text, lefts[index] + padX, y + geo.headRowHeight * 0.64);
    });
    y += geo.headRowHeight;
  };
  header();

  table.rows.forEach((row, rowIndex) => {
    const total = Boolean(table.totalRow) && rowIndex === table.rows.length - 1;
    setFont(pen, total ? "bold" : "sans", geo.tableFont / s);
    const wrapped = row.map((value, index) => {
      const text = cellText(value);
      if (!table.textColumns.includes(index)) return [text];
      const lines = wrapCell(pen, text, table.mm[index] - padX * 2);
      if (lines.length <= 2) return lines;
      return [lines[0], fitText(pen, lines.slice(1).join(" "), table.mm[index] - padX * 2)];
    });
    const lines = Math.max(...wrapped.map((item) => item.length));
    const height = geo.rowHeight + (lines - 1) * lineHeight;
    if (y + height > bottom + 0.2) {
      const next = run.newPage();
      y = next.y;
      bottom = next.bottom;
      header();
    }
    if (total) rule(pen, run.x, y, right, INK, 0.45);
    const baseline = y + (geo.rowHeight - lineHeight) / 2 + lineHeight * 0.78;
    wrapped.forEach((cell, index) => {
      const isNumber = table.columns[index] === "Nr.";
      const dash = cell[0] === "–";
      setFont(pen, total || isNumber ? "bold" : "sans", geo.tableFont / s, dash ? [170, 173, 178] : isNumber ? MUTED : INK);
      cell.forEach((line, lineIndex) => {
        if (alignRight.has(index)) pdf.text(line, lefts[index] + table.mm[index] - padX, baseline + lineIndex * lineHeight, { align: "right" });
        else pdf.text(line, lefts[index] + padX, baseline + lineIndex * lineHeight);
      });
    });
    y += height;
    if (!total) rule(pen, run.x, y, right, RULE, 0.15);
    else rule(pen, run.x, y, right, INK, 0.2);
  });
  return y;
}

/** Mehrere Tabellen untereinander, jede mit ihrem Titel; bricht bei Bedarf auf neue Seiten um. */
function drawTables(pen: Pen, tables: PlannedTable[], run: TableRun) {
  const { pdf, geo, s } = pen;
  let y = run.y;
  let bottom = run.bottom;
  tables.forEach((table, index) => {
    if (index) y += TABLE_GAP * s;
    // Titel, Kopfzeile und zwei Zeilen sollen zusammenbleiben
    const needed = (table.title ? TABLE_TITLE_ROOM * s : 0) + geo.headRowHeight + geo.rowHeight * Math.min(2, table.rows.length);
    if (y + needed > bottom) ({ y, bottom } = run.newPage());
    if (table.title) {
      setFont(pen, "bold", 8.6);
      pdf.text(table.title, run.x, y + 3.4 * s);
      y += TABLE_TITLE_ROOM * s;
    }
    y = drawTable(pen, table, { x: run.x, y, bottom, newPage: () => { const next = run.newPage(); bottom = next.bottom; return next; } });
  });
  return y;
}

// ---------------------------------------------------------------- Karte und Hinweise

async function drawImage(pen: Pen, image: ExportImage, x: number, y: number, maxWidth: number, maxHeight: number, alias: string) {
  const ratio = image.width / image.height;
  let width = maxWidth;
  let height = width / ratio;
  if (height > maxHeight) { height = maxHeight; width = height * ratio; }
  const data = new Uint8Array(await image.blob.arrayBuffer());
  pen.pdf.addImage(data, image.format === "jpg" ? "JPEG" : "PNG", x, y, width, height, alias, "FAST");
  pen.pdf.setDrawColor(INK[0], INK[1], INK[2]);
  pen.pdf.setLineWidth(0.25);
  pen.pdf.rect(x, y, width, height, "S");
  return { width, height };
}

function drawNotes(pen: Pen, notes: string[], x: number, y: number, width: number) {
  let cursor = y;
  setFont(pen, "sans", 6.6, MUTED);
  for (const note of notes) {
    const lines = pen.pdf.splitTextToSize(note, width) as string[];
    lines.forEach((line) => { pen.pdf.text(line, x, cursor); cursor += 3.1 * pen.s; });
    cursor += 0.5 * pen.s;
  }
  return cursor;
}

// ---------------------------------------------------------------- Deckblatt

function drawCover(pen: Pen, plan: ReportPlan, outline: GeoJSON.FeatureCollection | null, facilities: Facility[]) {
  const { pdf, geo, s } = pen;
  const portrait = geo.height > geo.width;
  const left = geo.margin + 2 * s;
  const textWidth = geo.contentWidth * (portrait ? 0.86 : 0.52);

  // Stadtumriss mit den Standorten der Auswahl – rechts, als ruhige Strichzeichnung
  if (outline) {
    // Querformat: rechts neben dem Titel · Hochformat: unter dem Titelblock
    const box = portrait
      ? { x: geo.margin + geo.contentWidth * 0.14, y: geo.height * 0.5, width: geo.contentWidth * 0.72, height: geo.height * 0.5 - geo.margin - 14 * s }
      : { x: geo.margin + geo.contentWidth * 0.58, y: geo.margin + 10 * s, width: geo.contentWidth * 0.42, height: geo.height - geo.margin * 2 - 26 * s };
    const rings: number[][][] = [];
    for (const feature of outline.features) {
      const geometry = feature.geometry;
      const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
      polygons.forEach((polygon) => rings.push(polygon[0]));
    }
    const all = rings.flat();
    if (all.length) {
      const minLng = Math.min(...all.map((point) => point[0]));
      const maxLng = Math.max(...all.map((point) => point[0]));
      const minLat = Math.min(...all.map((point) => point[1]));
      const maxLat = Math.max(...all.map((point) => point[1]));
      const stretch = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
      const spanX = (maxLng - minLng) * stretch;
      const spanY = maxLat - minLat;
      const factor = Math.min(box.width / spanX, box.height / spanY);
      const offsetX = box.x + (box.width - spanX * factor) / 2;
      const offsetY = box.y + (box.height - spanY * factor) / 2;
      const project = (lng: number, lat: number): [number, number] => [offsetX + (lng - minLng) * stretch * factor, offsetY + (maxLat - lat) * factor];
      pdf.setDrawColor(176, 178, 172);
      pdf.setFillColor(250, 250, 247);
      pdf.setLineWidth(0.25);
      pdf.setLineJoin("round");
      for (const ring of rings) {
        const step = Math.max(1, Math.floor(ring.length / 400));
        const points = ring.filter((_, index) => index % step === 0).map(([lng, lat]) => project(lng, lat));
        const deltas = points.slice(1).map((point, index) => [point[0] - points[index][0], point[1] - points[index][1]]);
        pdf.lines(deltas, points[0][0], points[0][1], [1, 1], "FD", true);
      }
      pdf.setFillColor(INK[0], INK[1], INK[2]);
      for (const facility of facilities) {
        const address = addressFor(facility);
        if (!address) continue;
        const [x, y] = project(address.lng, address.lat);
        pdf.setDrawColor(255, 255, 255);
        pdf.setLineWidth(0.2);
        pdf.circle(x, y, 0.95 * s, "FD");
      }
    }
  }

  const top = geo.height * (portrait ? 0.16 : 0.3);
  setFont(pen, "bold", 8, RED);
  pdf.text("KITA-BEDARFSPLAN MAINZ", left, top - 2 * s, { charSpace: 0.35 });
  setFont(pen, "serif", 33);
  const titleLines = (pdf.splitTextToSize(plan.title, textWidth) as string[]).slice(0, 3);
  let y = top + 13 * s;
  titleLines.forEach((line) => { pdf.text(line, left, y); y += 13.5 * s; });
  setFont(pen, "sans", 13, INK2);
  const subtitleLines = (pdf.splitTextToSize(plan.subtitle, textWidth) as string[]).slice(0, 3);
  y += 0.5 * s;
  subtitleLines.forEach((line) => { pdf.text(line, left, y); y += 6.4 * s; });
  y += 5 * s;
  rule(pen, left, y, left + textWidth * 0.7, INK, 0.5);
  y += 7 * s;
  setFont(pen, "sans", 9, MUTED);
  plan.coverLines.forEach((line) => {
    (pdf.splitTextToSize(line, textWidth) as string[]).forEach((part) => { pdf.text(part, left, y); y += 4.9 * s; });
  });
}

// ---------------------------------------------------------------- Dokument

export async function renderPdf(
  plan: ReportPlan,
  sections: PdfSection[],
  options: { cover: boolean },
  extra: { outline?: GeoJSON.FeatureCollection | null; sources: string[]; onPages?: (count: number) => void },
): Promise<Blob> {
  const [{ jsPDF }, fontData] = await Promise.all([import("jspdf"), loadFonts()]);
  const geo = plan.geometry;
  const pdf = new jsPDF({ compress: true, format: geo.paper, orientation: geo.orientation, unit: "mm" });
  const fonts = registerFonts(pdf, fontData);
  pdf.setProperties({ title: plan.title, subject: plan.subtitle, creator: "Kita-Bedarfsplan Mainz" });
  const pen: Pen = { pdf, geo, fonts, s: geo.scale };
  let first = true;
  const page = () => { if (first) first = false; else pdf.addPage(geo.paper, geo.orientation); };
  const unnumbered = new Set<number>();

  if (options.cover) {
    page();
    drawCover(pen, plan, extra.outline ?? null, plan.facilities);
    unnumbered.add(pdf.getNumberOfPages());
  }

  for (const [index, section] of sections.entries()) {
    page();
    sectionHead(pen, section);
    const top = bodyTop(geo, { lead: Boolean(section.lead), facts: section.facts.length > 0 });
    const continuedTop = geo.ruleY + 4.5 * geo.scale;
    const newPage = (label: Exclude<Continued, false> = "Fortsetzung") => {
      pdf.addPage(geo.paper, geo.orientation);
      sectionHead(pen, section, label);
      return { y: continuedTop, bottom: geo.bodyBottom };
    };
    const x = geo.margin;

    const tables = section.tables ?? (section.table ? [section.table] : []);
    if (section.layout === "side" && section.image && tables.length && section.map) {
      const drawn = await drawImage(pen, section.image, x, top, section.map.width, section.map.height, `karte-${index}`);
      if (section.notes.length) drawNotes(pen, section.notes, x, top + drawn.height + 3.6 * geo.scale, section.map.width);
      drawTables(pen, tables, { x: x + geo.contentWidth - tables[0].widthMm, y: top, bottom: geo.bodyBottom, newPage });
      continue;
    }

    let y = top;
    if (section.image && section.map) {
      const drawn = await drawImage(pen, section.image, x, y, section.map.width, section.map.height, `karte-${index}`);
      y += drawn.height;
      if (section.notes.length) y = drawNotes(pen, section.notes, x, y + 3.6 * geo.scale, geo.contentWidth) - 1.5 * geo.scale;
      y += geo.gap;
    }
    if (tables.length) {
      let bottom = geo.bodyBottom;
      if (section.image && section.tableOnNewPage) ({ y, bottom } = newPage(section.kind === "overview" ? "Summen" : "Einrichtungen"));
      const end = drawTables(pen, tables, { x, y, bottom, newPage });
      if (!section.image && section.notes.length && end + 8 * geo.scale < geo.bodyBottom) drawNotes(pen, section.notes, x, end + 5 * geo.scale, geo.contentWidth);
    }
  }

  // Fußzeilen erst zum Schluss – dann steht die Gesamtzahl der Seiten fest
  const count = pdf.getNumberOfPages();
  for (let number = 1; number <= count; number += 1) {
    if (unnumbered.has(number)) continue;
    pdf.setPage(number);
    rule(pen, geo.margin, geo.footerRuleY, geo.margin + geo.contentWidth, RULE, 0.2);
    setFont(pen, "sans", 6.6, MUTED);
    const pageText = `Seite ${number} von ${count}`;
    pdf.text(pageText, geo.margin + geo.contentWidth, geo.footerY, { align: "right" });
    const room = geo.contentWidth - pdf.getTextWidth(pageText) - 8;
    pdf.text(fitText(pen, [plan.footer, ...extra.sources].join(" · "), room), geo.margin, geo.footerY);
  }
  extra.onPages?.(count);
  return pdf.output("blob");
}
