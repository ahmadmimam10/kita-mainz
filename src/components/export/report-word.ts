/**
 * Word-Fassung von Bericht und Kartenblatt – nach demselben Seitenplan wie das PDF (report-pdf.ts):
 * gleiche Maße, gleiche Schriften (im Dokument eingebettet), gleiche Tabellen. Alles bleibt bearbeitbar:
 * Überschriften und Texte sind Absätze, Tabellen echte Word-Tabellen, Namensschilder der Karten eigene Textfelder.
 *
 * Damit die Lage stimmt, haben alle Absätze eine feste Zeilenhöhe. Word setzt die Grundlinie dann auf 80 % der
 * Zeilenhöhe – daraus wird für jede Zeile berechnet, wo der Absatz beginnen muss (siehe `Flow`).
 */
import { addressFor, type Facility } from "@/lib/data";
import type { ExportCell, ExportImage, ImageLabel } from "@/lib/export-tools";
import { FONT_FILES, loadFontBytes } from "./report-fonts";
import { bodyTop, factsTop, type PlannedTable, type ReportPlan, TABLE_GAP, TABLE_TITLE_ROOM } from "./report-model";
import { createPdfMeasure, type PdfSection } from "./report-pdf";

type Docx = typeof import("docx");
type Paragraph = InstanceType<Docx["Paragraph"]>;
type Table = InstanceType<Docx["Table"]>;
type Run = InstanceType<Docx["TextRun"]> | InstanceType<Docx["ImageRun"]>;
type Role = "sans" | "bold" | "serif";

const INK = "15181B";
const INK2 = "3A3F45";
const MUTED = "6A6F76";
const FAINT = "AAADB2";
const RULE = "D6D6CF";
const PAPER = "F3F3EF";
const RED = "B3121C";

const TWIPS_PER_MM = 1440 / 25.4;
const PT_PER_MM = 72 / 25.4;
/** Word setzt die Grundlinie bei fester Zeilenhöhe auf diesen Anteil der Zeile. */
const BASELINE = 0.8;
/** Die Kopfzeile der Folgeseiten beginnt so viel über dem Seitenrand – die leere Kopfzeile der ersten Seite bleibt darüber. */
const HEADER_LEAD = 2;
/** So weit zieht Word die Linie über oder unter einem Absatz links und rechts über den Text hinaus (mm). */
const BORDER_REACH = 0.5;
/** Luft am Seitenende, damit Rundungen keine zusätzliche Seite auslösen. */
const PAGE_SLACK = 1.2;

const tw = (mm: number) => Math.round(mm * TWIPS_PER_MM);
const escapeXml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cellText = (value: ExportCell) => (typeof value === "number" ? value.toLocaleString("de-DE") : String(value));

// ---------------------------------------------------------------- Textbreiten

type Measure = (text: string, pt: number, role?: Role) => number;

function fitText(measure: Measure, text: string, width: number, pt: number, role: Role = "sans") {
  if (measure(text, pt, role) <= width) return text;
  let cut = text;
  while (cut.length > 3 && measure(`${cut}…`, pt, role) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** Zeilenumbruch einer Tabellenzelle wie im PDF: an Leerzeichen, bei langen Wörtern auch nach „/“ und „-“. */
function wrapCell(measure: Measure, text: string, width: number, pt: number, role: Role) {
  const fits = (value: string) => measure(value, pt, role) <= width;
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
  return lines;
}

// ---------------------------------------------------------------- Namensschilder der Karte (VML)

const VML_NAMESPACES = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
let shapeCounter = 0;

/**
 * Namensschilder und Führungslinien als Word-Formen, verankert im Absatz des Kartenbilds (Maße in Punkt ab der
 * linken oberen Bildecke). Die Schilder haben genau die Größe und Lage wie im PDF, lassen sich in Word aber
 * verschieben, ändern und löschen. Eine Führungslinie besteht wie im PDF aus heller Unterlage und dunklem Strich –
 * beide sind gruppiert und bewegen sich gemeinsam.
 */
function labelRuns(docx: Docx, labels: ImageLabel[], widthPt: number, heightPt: number, font: string) {
  const pt = (value: number) => (Math.round(value * 100) / 100).toString();
  const runs: Run[] = [];
  const position = "mso-position-horizontal-relative:text;mso-position-vertical-relative:text";
  const add = (xml: string) => { runs.push(docx.ImportedXmlComponent.fromXmlString(`<w:r ${VML_NAMESPACES}><w:pict>${xml}</w:pict></w:r>`) as unknown as Run); };

  for (const label of labels) {
    if (!label.line) continue;
    shapeCounter += 1;
    const [x1, y1, x2, y2] = [label.line.x1 * widthPt, label.line.y1 * heightPt, label.line.x2 * widthPt, label.line.y2 * heightPt];
    const pad = 2;
    const left = Math.min(x1, x2) - pad;
    const top = Math.min(y1, y2) - pad;
    const boxWidth = Math.abs(x2 - x1) + pad * 2;
    const boxHeight = Math.abs(y2 - y1) + pad * 2;
    const unit = (value: number) => Math.round(value * 100);
    // Stücke der Linie zwischen den Aussparungen (fremde Punkte, die sie kreuzt)
    const pieces: [number, number][] = [];
    let start = 0;
    for (const [cutFrom, cutTo] of label.line.cuts ?? []) {
      if (cutFrom - start > 0.004) pieces.push([start, cutFrom]);
      start = Math.max(start, cutTo);
    }
    if (1 - start > 0.004) pieces.push([start, 1]);
    const at = (share: number) => `${unit(x1 + (x2 - x1) * share - left)},${unit(y1 + (y2 - y1) * share - top)}`;
    // Die Linien einer Gruppe brauchen selbst „position:absolute“ – sonst setzt Word die Gruppe als Zeichen in die Zeile.
    const stroke = (colour: string, weight: string, opacity: string) => pieces.map(([a, b]) =>
      `<v:line style="position:absolute" from="${at(a)}" to="${at(b)}" strokecolor="${colour}" strokeweight="${weight}"><v:stroke opacity="${opacity}" endcap="round"/></v:line>`).join("");
    if (!pieces.length) continue;
    add(
      `<v:group id="kitalinie${shapeCounter}" o:allowincell="t" style="position:absolute;margin-left:${pt(left)}pt;margin-top:${pt(top)}pt;width:${pt(boxWidth)}pt;height:${pt(boxHeight)}pt;z-index:${251650000 + shapeCounter};${position}" coordorigin="0,0" coordsize="${unit(boxWidth)},${unit(boxHeight)}">`
      + stroke("white", "1.7pt", "58982f")
      + stroke("#15181b", ".65pt", "51118f")
      + "</v:group>",
    );
  }

  for (const label of labels) {
    shapeCounter += 1;
    const lines = label.lines?.length ? label.lines : [label.text];
    const sizePt = (label.size ?? 0) * widthPt || 7;
    const pitchPt = (label.pitch ?? 0) * heightPt || sizePt * 1.2;
    const padX = (label.padX ?? 0) * widthPt || 3.4;
    const padY = (label.padY ?? 0) * heightPt || 2;
    // im PDF steht der Text mittig in der Zeile; Word setzt die Grundlinie auf 80 % der Zeilenhöhe
    const insetTop = Math.max(0, padY + pitchPt * 0.5 + sizePt * 0.33 - pitchPt * BASELINE);
    const style = [
      "position:absolute",
      `margin-left:${pt(label.x * widthPt)}pt`,
      `margin-top:${pt(label.y * heightPt)}pt`,
      `width:${pt(label.width * widthPt)}pt`,
      `height:${pt(label.height * heightPt)}pt`,
      `z-index:${251700000 + shapeCounter}`,
      "mso-wrap-style:square",
      position,
    ].join(";");
    const half = Math.max(8, Math.round(sizePt * 2));
    const runProps = `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/><w:color w:val="${INK}"/><w:sz w:val="${half}"/><w:szCs w:val="${half}"/></w:rPr>`;
    const text = lines.map((line, index) => `<w:r>${runProps}${index ? "<w:br/>" : ""}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`).join("");
    add(
      `<v:rect id="kitaname${shapeCounter}" o:allowincell="t" style="${style}" fillcolor="white" strokecolor="#15181b" strokeweight=".45pt"><v:stroke opacity="19661f"/>`
      + `<v:textbox inset="${pt(padX)}pt,${pt(insetTop)}pt,0,0"><w:txbxContent><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.round(pitchPt * 20)}" w:lineRule="exact"/></w:pPr>${text}</w:p></w:txbxContent></v:textbox></v:rect>`,
    );
  }
  return runs;
}

// ---------------------------------------------------------------- Dokument

export async function renderWord(
  plan: ReportPlan,
  sections: PdfSection[],
  options: { cover: boolean },
  extra: { outline?: GeoJSON.FeatureCollection | null; sources: string[] },
): Promise<Blob> {
  // Textbreiten wie im PDF gemessen – so liegen Umbrüche und Kürzungen an derselben Stelle
  const [docx, fontBytes, measure] = await Promise.all([import("docx"), loadFontBytes(), createPdfMeasure()]);
  const {
    AlignmentType, BorderStyle, Document, Footer, Header, HeightRule, HorizontalPositionRelativeFrom, ImageRun, LineRuleType, Packer,
    PageNumber, PageOrientation, Paragraph, ShadingType, Tab, TabStopType, Table, TableCell, TableLayoutType, TableRow, TextRun,
    TextWrappingType, VerticalAlign, VerticalPositionRelativeFrom, WidthType,
  } = docx;

  const geo = plan.geometry;
  const s = geo.scale;
  const margin = geo.margin;
  // eingebettete Schriften; fehlen die Dateien, greifen Schriften, die jedes Word kennt
  const faces: Record<Role, { font: string; bold?: boolean }> = fontBytes
    ? { sans: { font: FONT_FILES[0].family }, bold: { font: FONT_FILES[1].family }, serif: { font: FONT_FILES[2].family } }
    : { sans: { font: "Calibri" }, bold: { font: "Calibri", bold: true }, serif: { font: "Georgia", bold: true } };
  /** Schriftgröße, wie Word sie setzt (halbe Punkt), in Punkt */
  const sized = (pt: number) => Math.max(2, Math.round(pt * s * 2)) / 2;
  const text = (value: string, role: Role, pt: number, colour = INK, more: { characterSpacing?: number } = {}) => new TextRun({
    text: value, font: faces[role].font, bold: faces[role].bold, size: sized(pt) * 2, color: colour, ...more,
  });
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const noBorders = { top: none, bottom: none, left: none, right: none };
  const single = (size: number, color: string, space = 0) => ({ style: BorderStyle.SINGLE, size, color, space });

  // ---- Absätze und Tabellen mit berechneter Lage -------------------------------------------------------------

  type ParagraphSpec = {
    runs: (Run | InstanceType<Docx["Tab"]>)[];
    /** Zeilenhöhe in mm; ohne Angabe richtet sie sich nach dem Inhalt (Bild) */
    line?: number;
    before?: number;
    after?: number;
    heading?: boolean;
    keepNext?: boolean;
    right?: number;
    left?: number;
    border?: { top?: ReturnType<typeof single>; bottom?: ReturnType<typeof single> };
    tabs?: number[];
    /** Absatzlinie um so viel kürzen (links und rechts); der Text bleibt, wo er ist */
    inset?: number;
    /** winzige Absatzmarke – unter einem Bild bleibt sonst die Unterlänge der Schrift als Lücke */
    tiny?: boolean;
  };
  const paragraph = (spec: ParagraphSpec) => new Paragraph({
    style: spec.heading ? "Heading1" : undefined,
    keepNext: spec.keepNext,
    spacing: spec.line != null
      ? { before: tw(spec.before ?? 0), after: tw(spec.after ?? 0), line: Math.max(14, tw(spec.line)), lineRule: LineRuleType.EXACT }
      : { before: tw(spec.before ?? 0), after: tw(spec.after ?? 0), line: 240, lineRule: LineRuleType.AUTO },
    indent: spec.inset
      ? { left: tw(spec.inset), right: tw(spec.inset), hanging: tw(spec.inset) }
      : spec.left || spec.right ? { left: tw(spec.left ?? 0), right: tw(spec.right ?? 0) } : undefined,
    border: spec.border,
    tabStops: spec.tabs?.map((position) => ({ type: TabStopType.RIGHT, position: tw(position) })),
    run: spec.tiny ? { size: 2 } : undefined,
    children: spec.runs as Run[],
  });

  /** Reiht Absätze und Tabellen untereinander und rechnet mit, wo die nächste Oberkante liegt (mm ab Blattanfang). */
  class Flow {
    private items: ({ kind: "p"; spec: ParagraphSpec } | { kind: "t"; table: Table })[] = [];
    private gap = 0;
    constructor(public y: number) {}

    /** Abstand bis zur gewünschten Oberkante */
    to(top: number) { if (top > this.y) { this.gap += top - this.y; this.y = top; } }
    private push(spec: ParagraphSpec) {
      spec.before = (spec.before ?? 0) + this.gap;
      this.gap = 0;
      this.items.push({ kind: "p", spec });
    }
    /** Absatz, dessen (erste) Grundlinie auf `baseline` liegt; `lines` Zeilen der Höhe `line` */
    text(baseline: number, line: number, spec: Omit<ParagraphSpec, "line">, lines = 1) {
      this.to(baseline - line * BASELINE);
      this.push({ ...spec, line });
      this.y += line * lines;
    }
    /** Absatz direkt unter dem Bisherigen: die Zeile ist so hoch, dass die Grundlinie auf `baseline` liegt */
    fill(baseline: number, spec: Omit<ParagraphSpec, "line">) {
      const line = (baseline - this.y) / BASELINE;
      this.push({ ...spec, line });
      this.y += line;
    }
    /** Abstand davor nicht am neuen Element, sondern am Absatz darüber (oder als leerer Absatz) */
    private gapAbove() {
      const last = this.items.at(-1);
      if (this.gap > 0.02) {
        if (last?.kind === "p") last.spec.after = (last.spec.after ?? 0) + this.gap;
        else this.items.push({ kind: "p", spec: { runs: [], line: this.gap } });
      } else if (last?.kind === "t") this.items.push({ kind: "p", spec: { runs: [], line: 0.25 } });
      this.gap = 0;
    }
    /**
     * Absatz mit dem Kartenbild; seine Höhe richtet sich nach dem Bild. Er bekommt keinen Abstand davor:
     * die Formen über dem Bild (Namensschilder) sind am Absatz verankert und säßen sonst um den Abstand zu hoch.
     */
    block(top: number, height: number, spec: ParagraphSpec) {
      this.to(top);
      this.gapAbove();
      this.items.push({ kind: "p", spec });
      this.y += height;
    }
    table(top: number, height: number, table: Table) {
      this.to(top);
      this.gapAbove();
      this.items.push({ kind: "t", table });
      this.y += height;
    }
    get empty() { return this.items.length === 0; }
    build(): (Paragraph | Table)[] {
      const built = this.items.map((item) => (item.kind === "p" ? paragraph(item.spec) : item.table));
      // eine Zelle oder ein Abschnitt darf nicht mit einer Tabelle enden
      if (this.items.at(-1)?.kind === "t") built.push(paragraph({ runs: [], line: 0.25 }));
      return built;
    }
  }

  // ---- Seitenkopf ---------------------------------------------------------------------------------------------

  const RULE_HEAD = 10; // Achtelpunkt: 0,44 mm wie im PDF
  const ruleMm = RULE_HEAD / 8 / PT_PER_MM;

  function head(flow: Flow, section: { kicker: string; heading: string; lead?: string; facts: { label: string; value: string }[] }, continued: string | false, afterRule: number) {
    flow.fill(margin + 3 * s, { runs: [text(section.kicker.toLocaleUpperCase("de"), "bold", 6.8, RED, { characterSpacing: Math.round(0.25 * PT_PER_MM * 20) })] });
    // Überschrift: Grundlinie und Linie darunter liegen fest; der Abstand der Linie zum Absatz ist in ganzen Punkt wählbar
    const baseline = margin + 11 * s;
    const size = continued ? 14 : 19;
    let space = 1;
    let line = 0;
    for (; space <= 31; space += 1) {
      line = (geo.ruleY - ruleMm / 2 - space / PT_PER_MM - baseline) / (1 - BASELINE);
      if (baseline - line * BASELINE >= flow.y) break;
    }
    const heading = fitText(measure, continued ? `${section.heading} – ${continued}` : section.heading, geo.contentWidth, sized(size), "serif");
    flow.text(baseline, line, { runs: [text(heading, "serif", size)], heading: !continued, keepNext: true, border: { bottom: single(RULE_HEAD, INK, space) }, inset: BORDER_REACH });
    flow.y = geo.ruleY + ruleMm / 2;
    if (continued) { flow.to(geo.ruleY + afterRule); return; }
    if (section.lead) {
      flow.text(geo.ruleY + 5.2 * s, 4.4 * s, { runs: [text(fitText(measure, section.lead, geo.contentWidth, sized(8.6)), "sans", 8.6, MUTED)] });
    }
    if (section.facts.length) {
      const top = factsTop(geo, Boolean(section.lead)) + 0.5 * s;
      const width = Math.min(44 * s, geo.contentWidth / section.facts.length);
      const labelLine = (2.7 * s) / BASELINE;
      const valueLine = 5.5 * s;
      flow.table(top, 11 * s, new Table({
        width: { size: tw(width) * section.facts.length, type: WidthType.DXA },
        columnWidths: section.facts.map(() => tw(width)),
        layout: TableLayoutType.FIXED,
        borders: { ...noBorders, insideHorizontal: none, insideVertical: none },
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        rows: [new TableRow({
          height: { value: tw(11 * s), rule: HeightRule.EXACT },
          children: section.facts.map((fact, index) => new TableCell({
            width: { size: tw(width), type: WidthType.DXA },
            verticalAlign: VerticalAlign.TOP,
            margins: { top: 0, bottom: 0, left: index ? tw(4 * s) : 0, right: 0 },
            borders: { ...noBorders, left: index ? single(4, RULE) : none },
            children: [
              paragraph({ runs: [text(fact.label, "sans", 6.8, MUTED)], line: labelLine }),
              paragraph({ runs: [text(fact.value, "serif", 15.5)], line: valueLine, before: 9.9 * s - valueLine * BASELINE - labelLine }),
            ],
          })),
        })],
      }));
    }
  }

  // ---- Tabellen -----------------------------------------------------------------------------------------------

  const tablePt = sized(geo.tableFont / s);
  const lineHeight = geo.tableFont * 0.3528 * 1.22;
  const padX = 1.6 * s;
  /** Word bekommt in der Zelle etwas mehr Breite als das PDF – so bricht es nie früher um als dort. */
  const WRAP_SLACK = 0.3;
  // Linien zwischen den Zeilen (Achtelpunkt). Word rechnet die Linie über einer Zeile zu deren Höhe hinzu und
  // schiebt den Text um ihre Stärke nach unten – beides wird unten abgezogen.
  const LINE_HEAD = 8;
  const LINE_ROW = 4;
  const LINE_TOTAL = 10;
  const lineMm = (eighths: number) => eighths / 8 / PT_PER_MM;

  function buildTable(table: PlannedTable): { table: Table; height: number } {
    const widths = table.mm.map(tw);
    const alignRight = new Set(table.alignRight ?? []);
    let height = geo.headRowHeight;

    const headLine = 3.2 * s;
    const header = new TableRow({
      tableHeader: true,
      cantSplit: true,
      height: { value: tw(geo.headRowHeight), rule: HeightRule.EXACT },
      children: table.columns.map((column, index) => new TableCell({
        width: { size: widths[index], type: WidthType.DXA },
        verticalAlign: VerticalAlign.TOP,
        margins: { top: 0, bottom: 0, left: tw(alignRight.has(index) ? 0 : padX), right: tw(alignRight.has(index) ? padX : 0) },
        shading: { type: ShadingType.CLEAR, color: "auto", fill: PAPER },
        borders: { top: single(LINE_HEAD, INK), bottom: single(LINE_HEAD, INK), left: none, right: none },
        children: [new Paragraph({
          alignment: alignRight.has(index) ? AlignmentType.RIGHT : AlignmentType.LEFT,
          spacing: { before: tw(geo.headRowHeight * 0.64 - headLine * BASELINE - lineMm(LINE_HEAD)), after: 0, line: tw(headLine), lineRule: LineRuleType.EXACT },
          children: [text(fitText(measure, column, table.mm[index] - padX * 1.2, sized(6.6), "bold"), "bold", 6.6, MUTED)],
        })],
      })),
    });

    let carry = 0;
    const rows = table.rows.map((row, rowIndex) => {
      const total = Boolean(table.totalRow) && rowIndex === table.rows.length - 1;
      const cells = table.columns.map((column, index) => {
        const value = cellText(row[index] ?? "");
        const isNumber = column === "Nr.";
        const role: Role = total || isNumber ? "bold" : "sans";
        if (!table.textColumns.includes(index)) return { value: [value], role, isNumber };
        const room = table.mm[index] - padX * 2;
        const wrapped = wrapCell(measure, value, room, tablePt, role);
        if (wrapped.length < 2) return { value: [value], role, isNumber };
        // wie im PDF: höchstens zwei Zeilen, der Rest wird gekürzt
        const lines = wrapped.length === 2 ? wrapped : [wrapped[0], fitText(measure, wrapped.slice(1).join(" "), room, tablePt, role)];
        // Bräche Word von selbst an derselben Stelle um, bleibt der Text ein Stück (er fließt dann mit, wenn jemand
        // die Spalte ändert); sonst steht der Zeilenwechsel fest im Text.
        const natural = wrapped.length === 2 && !/[/-]/.test(value) && wrapCell(measure, value, room + WRAP_SLACK, tablePt, role).join("\n") === wrapped.join("\n");
        return { value: natural ? [value] : lines, wrapped: 2, role, isNumber };
      });
      const lines = Math.max(1, ...cells.map((cell) => cell.wrapped ?? 1));
      const rowHeight = geo.rowHeight + (lines - 1) * lineHeight;
      // Linie über dieser Zeile: unter dem Tabellenkopf, über der Summe oder zwischen zwei Zeilen
      const above = lineMm(rowIndex === 0 ? LINE_HEAD : total ? LINE_TOTAL : LINE_ROW);
      height += rowHeight;
      const exact = (rowHeight - above) * TWIPS_PER_MM + carry;
      const rowTwips = Math.round(exact);
      carry = exact - rowTwips;
      return new TableRow({
        cantSplit: true,
        height: { value: rowTwips, rule: HeightRule.ATLEAST },
        children: cells.map((cell, index) => new TableCell({
          width: { size: widths[index], type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          margins: {
            top: 0, bottom: 0,
            left: tw(alignRight.has(index) ? 0 : padX),
            right: tw(alignRight.has(index) ? padX : Math.max(0, padX - WRAP_SLACK)),
          },
          borders: total
            ? { top: single(LINE_TOTAL, INK), bottom: single(LINE_ROW, INK), left: none, right: none }
            : { top: none, bottom: single(LINE_ROW, RULE), left: none, right: none },
          children: [new Paragraph({
            alignment: alignRight.has(index) ? AlignmentType.RIGHT : AlignmentType.LEFT,
            spacing: { before: tw((geo.rowHeight - lineHeight) / 2 + lineHeight * (0.78 - BASELINE) - above), after: 0, line: tw(lineHeight), lineRule: LineRuleType.EXACT },
            children: cell.value.map((line, lineIndex) => new TextRun({
              text: line.replace(/(\p{L})\/(\p{L})/gu, "$1/\u200b$2"), break: lineIndex ? 1 : undefined,
              font: faces[cell.role].font, bold: faces[cell.role].bold, size: tablePt * 2,
              color: line === "–" ? FAINT : cell.isNumber && !total ? MUTED : INK,
            })),
          })],
        })),
      });
    });

    return {
      height: height + lineMm(LINE_ROW),
      table: new Table({
        width: { size: widths.reduce((sum, value) => sum + value, 0), type: WidthType.DXA },
        columnWidths: widths,
        layout: TableLayoutType.FIXED,
        borders: { ...noBorders, insideHorizontal: none, insideVertical: none },
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        rows: [header, ...rows],
      }),
    };
  }

  /** Mehrere Tabellen untereinander, jede mit ihrem Titel. */
  function tables(flow: Flow, list: PlannedTable[], top: number) {
    let y = top;
    list.forEach((table, index) => {
      if (index) y += TABLE_GAP * s;
      if (table.title) {
        flow.text(y + 3.4 * s, 4.2 * s, { runs: [text(table.title, "bold", 8.6)], keepNext: true });
        y += TABLE_TITLE_ROOM * s;
      }
      const built = buildTable(table);
      flow.table(y, built.height, built.table);
      y += built.height;
    });
    return y;
  }

  // ---- Karte und Hinweise -------------------------------------------------------------------------------------

  const notePt = sized(6.6);

  async function image(flow: Flow, picture: ExportImage, top: number, maxWidth: number, maxHeight: number) {
    const ratio = picture.width / picture.height;
    let width = maxWidth;
    let height = width / ratio;
    if (height > maxHeight) { height = maxHeight; width = height * ratio; }
    const data = new Uint8Array(await picture.blob.arrayBuffer());
    const overlays = picture.labels?.length ? labelRuns(docx, picture.labels, width * PT_PER_MM, height * PT_PER_MM, faces.sans.font) : [];
    flow.block(top, height, {
      runs: [
        // erst die Formen (im selben Absatz verankert), dann das Bild
        ...overlays,
        new ImageRun({
          type: picture.format ?? "png", data,
          transformation: { width: (width * 96) / 25.4, height: (height * 96) / 25.4 },
        }),
      ],
      tiny: true,
    });
    return { width, height };
  }

  function notes(flow: Flow, list: string[], firstBaseline: number, width: number, indentRight: number) {
    let cursor = firstBaseline;
    const pitch = 3.1 * s;
    for (const note of list) {
      const lines = Math.max(1, wrapCell(measure, note, width, notePt, "sans").length);
      flow.text(cursor, pitch, { runs: [text(note, "sans", 6.6, MUTED)], right: indentRight }, lines);
      cursor += lines * pitch + 0.5 * s;
    }
    return cursor;
  }

  // ---- Kopf- und Fußzeilen ------------------------------------------------------------------------------------

  const footerPt = sized(6.6);
  // Linie 4 mm über der Grundlinie; ihr Abstand zum Absatz ist in ganzen Punkt wählbar, die Zeilenhöhe gleicht aus
  const footerSpace = Math.max(1, Math.round(1.2 * s * PT_PER_MM));
  const footerLine = (4 * s - footerSpace / PT_PER_MM) / BASELINE;
  const pageText = "Seite 00 von 00";
  const footer = () => new Footer({
    children: [paragraph({
      line: footerLine,
      border: { top: single(4, RULE, footerSpace) },
      tabs: [geo.contentWidth],
      runs: [
        text(fitText(measure, [plan.footer, ...extra.sources].join(" · "), geo.contentWidth - measure(pageText, footerPt) - 8, footerPt), "sans", 6.6, MUTED),
        new TextRun({ children: [new Tab(), "Seite ", PageNumber.CURRENT, " von ", PageNumber.TOTAL_PAGES], font: faces.sans.font, size: footerPt * 2, color: MUTED }),
      ],
    })],
  });
  const footerDistance = margin - footerLine * (1 - BASELINE);
  const emptyHeader = () => new Header({ children: [paragraph({ runs: [], line: 0.3 })] });
  const continuedHeader = (section: PdfSection, label: string) => {
    const flow = new Flow(margin - HEADER_LEAD);
    head(flow, section, label, 4.5 * s);
    const built = flow.build() as Paragraph[];
    // der Abstand unter der Linie gehört noch zur Kopfzeile – der Text der Seite beginnt direkt darunter
    built.push(paragraph({ runs: [], line: Math.max(0.3, 4.5 * s - ruleMm / 2) }));
    return new Header({ children: built });
  };

  const page = {
    size: {
      // docx erwartet die Hochformat-Maße und dreht bei LANDSCAPE selbst
      width: tw(Math.min(geo.width, geo.height)),
      height: tw(Math.max(geo.width, geo.height)),
      orientation: geo.width > geo.height ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
    },
    margin: {
      top: tw(margin), bottom: tw(geo.height - geo.bodyBottom - PAGE_SLACK), left: tw(margin), right: tw(margin),
      header: tw(margin - HEADER_LEAD), footer: tw(footerDistance),
    },
  };
  type WordSection = { properties: object; headers?: object; footers?: object; children: (Paragraph | Table)[] };
  const wordSections: WordSection[] = [];
  const addSection = (section: PdfSection, children: (Paragraph | Table)[], firstHeader?: InstanceType<Docx["Header"]>) => {
    wordSections.push({
      properties: { page, titlePage: true },
      headers: { first: firstHeader ?? emptyHeader(), default: continuedHeader(section, "Fortsetzung") },
      footers: { first: footer(), default: footer() },
      children,
    });
  };

  // ---- Deckblatt ----------------------------------------------------------------------------------------------

  if (options.cover) {
    const portrait = geo.height > geo.width;
    const left = 2 * s;
    const textWidth = geo.contentWidth * (portrait ? 0.86 : 0.52);
    const right = geo.contentWidth - left - textWidth;
    const top = geo.height * (portrait ? 0.16 : 0.3);
    const flow = new Flow(margin);
    const runs: Run[] = [];
    const drawing = extra.outline ? await coverDrawing(extra.outline, plan.facilities, portrait
      ? { x: margin + geo.contentWidth * 0.14, y: geo.height * 0.5, width: geo.contentWidth * 0.72, height: geo.height * 0.5 - margin - 14 * s }
      : { x: margin + geo.contentWidth * 0.58, y: margin + 10 * s, width: geo.contentWidth * 0.42, height: geo.height - margin * 2 - 26 * s }, s) : null;
    if (drawing) {
      runs.push(new ImageRun({
        type: "png", data: drawing.data,
        transformation: { width: (drawing.box.width * 96) / 25.4, height: (drawing.box.height * 96) / 25.4 },
        floating: {
          horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: Math.round(drawing.box.x * 36000) },
          verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: Math.round(drawing.box.y * 36000) },
          behindDocument: true,
          allowOverlap: true,
          wrap: { type: TextWrappingType.NONE },
        },
      }));
    }
    flow.text(top - 2 * s, 4 * s, { runs: [...runs, text("KITA-BEDARFSPLAN MAINZ", "bold", 8, RED, { characterSpacing: Math.round(0.35 * PT_PER_MM * 20) })], left, right });
    const titlePt = sized(33);
    const titleLines = Math.min(3, Math.max(1, wrapCell(measure, plan.title, textWidth, titlePt, "serif").length));
    flow.text(top + 13 * s, 13.5 * s, { runs: [text(plan.title, "serif", 33)], heading: true, left, right }, titleLines);
    let y = top + 13 * s + titleLines * 13.5 * s + 0.5 * s;
    if (plan.subtitle) {
      const subtitleLines = Math.min(3, Math.max(1, wrapCell(measure, plan.subtitle, textWidth, sized(13), "sans").length));
      flow.text(y, 6.4 * s, { runs: [text(plan.subtitle, "sans", 13, INK2)], left, right }, subtitleLines);
      y += subtitleLines * 6.4 * s;
    }
    y += 5 * s;
    // Linie über 70 % der Textbreite
    flow.to(y - 0.25);
    flow.text(y - 0.25 + 1 * BASELINE, 1, { runs: [], left: left + BORDER_REACH, right: right + textWidth * 0.3 + BORDER_REACH, border: { top: single(11, INK) } });
    flow.y += 11 / 8 / PT_PER_MM;
    y += 7 * s;
    for (const line of plan.coverLines) {
      const lines = Math.max(1, wrapCell(measure, line, textWidth, sized(9), "sans").length);
      flow.text(y, 4.9 * s, { runs: [text(line, "sans", 9, MUTED)], left, right }, lines);
      y += lines * 4.9 * s;
    }
    wordSections.push({ properties: { page: { ...page, margin: { ...page.margin, header: tw(4), footer: tw(4) } } }, children: flow.build() });
  }

  // ---- Abschnitte ---------------------------------------------------------------------------------------------

  for (const section of sections) {
    const flow = new Flow(margin);
    head(flow, section, false, 0);
    const top = bodyTop(geo, { lead: Boolean(section.lead), facts: section.facts.length > 0 });
    const list = section.tables ?? (section.table ? [section.table] : []);

    if (section.layout === "side" && section.image && list.length && section.map) {
      // Karte links mit den Hinweisen darunter, Tabellen rechts – als zweispaltige Tabelle ohne Linien
      const leftFlow = new Flow(top);
      const drawn = await image(leftFlow, section.image, top, section.map.width, section.map.height);
      if (section.notes.length) notes(leftFlow, section.notes, top + drawn.height + 3.6 * s, section.map.width, 0);
      const rightFlow = new Flow(top);
      const end = tables(rightFlow, list, top);
      const rightWidth = list[0].widthMm;
      const leftWidth = geo.contentWidth - rightWidth;
      const cell = (width: number, children: (Paragraph | Table)[]) => new TableCell({
        width: { size: tw(width), type: WidthType.DXA },
        verticalAlign: VerticalAlign.TOP,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        borders: noBorders,
        children,
      });
      flow.table(top, Math.max(leftFlow.y, end) - top, new Table({
        width: { size: tw(leftWidth) + tw(rightWidth), type: WidthType.DXA },
        columnWidths: [tw(leftWidth), tw(rightWidth)],
        layout: TableLayoutType.FIXED,
        borders: { ...noBorders, insideHorizontal: none, insideVertical: none },
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        rows: [new TableRow({ children: [cell(leftWidth, leftFlow.build()), cell(rightWidth, rightFlow.build())] })],
      }));
      addSection(section, flow.build());
      continue;
    }

    let y = top;
    if (section.image && section.map) {
      const drawn = await image(flow, section.image, y, section.map.width, section.map.height);
      y += drawn.height;
      if (section.notes.length) y = notes(flow, section.notes, y + 3.6 * s, geo.contentWidth, 0) - 1.5 * s;
      y += geo.gap;
    }
    if (list.length && section.image && section.tableOnNewPage) {
      // wie im PDF: die Karte füllt die erste Seite, die Tabelle beginnt mit eigenem Kopf auf der nächsten
      addSection(section, flow.build());
      const next = new Flow(geo.ruleY + 4.5 * s);
      tables(next, list, next.y);
      addSection(section, next.build(), continuedHeader(section, section.kind === "overview" ? "Summen" : "Einrichtungen"));
      continue;
    }
    if (list.length) {
      const end = tables(flow, list, y);
      if (!section.image && section.notes.length) notes(flow, section.notes, end + 5 * s, geo.contentWidth, 0);
    }
    addSection(section, flow.build());
  }

  const document = new Document({
    creator: "Kita-Bedarfsplan Mainz",
    title: plan.title,
    description: plan.subtitle,
    fonts: fontBytes ? FONT_FILES.map(({ family }, index) => ({ name: family, data: new Uint8Array(fontBytes[index]) as unknown as Buffer })) : undefined,
    // (mit `fonts` setzt docx auch die Einstellung, dass Word die Schriften beim Speichern eingebettet lässt)
    compatibility: { version: 15 },
    styles: {
      default: { document: { run: { font: faces.sans.font, size: tablePt * 2, color: INK }, paragraph: { spacing: { before: 0, after: 0, line: 240 } } } },
      paragraphStyles: [{
        id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: faces.serif.font, bold: faces.serif.bold, size: sized(19) * 2, color: INK },
        paragraph: { outlineLevel: 0 },
      }],
    },
    sections: wordSections as unknown as ConstructorParameters<Docx["Document"]>[0]["sections"],
  });
  return Packer.toBlob(document);
}

// ---------------------------------------------------------------- Deckblatt: Stadtumriss mit den Standorten

type CoverBox = { x: number; y: number; width: number; height: number };

/** Dieselbe Strichzeichnung wie im PDF, als durchsichtiges Bild. */
async function coverDrawing(outline: GeoJSON.FeatureCollection, facilities: Facility[], box: CoverBox, s: number): Promise<{ data: Uint8Array; box: CoverBox } | null> {
  const rings: number[][][] = [];
  for (const feature of outline.features) {
    const geometry = feature.geometry;
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
    polygons.forEach((polygon) => rings.push(polygon[0]));
  }
  const all = rings.flat();
  if (!all.length) return null;
  const minLng = Math.min(...all.map((point) => point[0]));
  const maxLng = Math.max(...all.map((point) => point[0]));
  const minLat = Math.min(...all.map((point) => point[1]));
  const maxLat = Math.max(...all.map((point) => point[1]));
  const stretch = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
  const spanX = (maxLng - minLng) * stretch;
  const spanY = maxLat - minLat;
  const factor = Math.min(box.width / spanX, box.height / spanY);
  const k = 12; // Bildpunkte je mm
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(box.width * k);
  canvas.height = Math.round(box.height * k);
  const context = canvas.getContext("2d");
  if (!context) return null;
  const offsetX = (box.width - spanX * factor) / 2;
  const offsetY = (box.height - spanY * factor) / 2;
  const project = (lng: number, lat: number): [number, number] => [(offsetX + (lng - minLng) * stretch * factor) * k, (offsetY + (maxLat - lat) * factor) * k];
  context.lineJoin = "round";
  context.strokeStyle = "rgb(176,178,172)";
  context.fillStyle = "rgb(250,250,247)";
  context.lineWidth = 0.25 * k;
  for (const ring of rings) {
    context.beginPath();
    ring.forEach(([lng, lat], index) => { const [x, y] = project(lng, lat); if (index) context.lineTo(x, y); else context.moveTo(x, y); });
    context.closePath();
    context.fill();
    context.stroke();
  }
  for (const facility of facilities) {
    const address = addressFor(facility);
    if (!address) continue;
    const [x, y] = project(address.lng, address.lat);
    context.beginPath();
    context.arc(x, y, 0.95 * s * k, 0, Math.PI * 2);
    context.fillStyle = `#${INK}`;
    context.fill();
    context.strokeStyle = "#ffffff";
    context.lineWidth = 0.2 * k;
    context.stroke();
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return null;
  return { data: new Uint8Array(await blob.arrayBuffer()), box };
}
