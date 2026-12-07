/**
 * Seitenmodell für den frei einstellbaren Bericht (PDF und Word):
 * Einstellungen → Gruppen → Abschnitte mit Kennzahlen, Tabelle und Platz für die Karte.
 * Reine Datenlogik ohne Browser – beide Ausgabeformate bauen auf demselben Plan auf.
 */
import { catchmentNote } from "@/lib/boundaries";
import { addressFor, dashboard, type Facility, operatorLabel } from "@/lib/data";
import type { ExportCell, ExportTable } from "@/lib/export-tools";
import { catchmentFor, catchmentNames, shortSchoolName } from "@/lib/schools";
import { SOCIAL_ROOMS, socialRoomForDistrict } from "@/lib/social-rooms";

export type Grouping = "none" | "catchment" | "district" | "room" | "operator";
export type Paper = "a4" | "a3";
export type Orientation = "landscape" | "portrait";
/** names: Namensschilder an den Punkten · numbers: nur Nummern (Namen stehen in der Tabelle) · none: schlichte Punkte */
export type LabelMode = "names" | "numbers" | "none";
export type ReportLayer = "districts" | "socialRooms" | "catchments" | "primarySchools" | "secondarySchools";
export type ReportBasemap = "hell" | "farbig" | "amtlich" | "schlicht" | "luftbild";
export type ColumnKey =
  | "address" | "district" | "operator" | "catchment"
  | "u2" | "u2_7h" | "u2_9h" | "ue2" | "ue2_7h" | "ue2_9h" | "ue6" | "total" | "hours";

export type ReportOptions = {
  grouping: Grouping;
  cover: boolean;
  overview: boolean;
  map: boolean;
  facts: boolean;
  table: boolean;
  totals: boolean;
  columns: ColumnKey[];
  basemap: ReportBasemap;
  layers: ReportLayer[];
  colourBy: "operator" | "catchment";
  labels: LabelMode;
  neighbours: boolean;
  /** Umgebung des gezeigten Gebiets auf der Karte abblenden */
  dim: boolean;
  title: string;
  subtitle: string;
  paper: Paper;
  orientation: Orientation;
  /** nur diese Gebiete bzw. Gruppen (Kennungen aus `groupFacilities`); leer = alle */
  selected: string[];
  /** die gewählten Gebiete zusammen auf einer Karte und in einer Tabelle statt je Gebiet ein Abschnitt */
  combine: boolean;
};

export type ReportFilters = { query: string; district: string; room: string; operator: string; catchment: string };

export const GROUPINGS: { key: Grouping; label: string; noun: string; plural: string; phrase: string }[] = [
  { key: "none", label: "Keine", noun: "Auswahl", plural: "Einrichtungen", phrase: "" },
  { key: "catchment", label: "Grundschulbezirk", noun: "Grundschulbezirk", plural: "Grundschulbezirke", phrase: "nach Grundschulbezirken" },
  { key: "district", label: "Stadtteil", noun: "Stadtteil", plural: "Stadtteile", phrase: "nach Stadtteilen" },
  { key: "room", label: "Sozialraum", noun: "Sozialraum", plural: "Sozialräume", phrase: "nach Sozialräumen" },
  { key: "operator", label: "Träger", noun: "Träger", plural: "Träger", phrase: "nach Trägern" },
];

type ColumnDef = {
  key: ColumnKey | "nr" | "name";
  label: string;
  head: string;
  /** Breite in mm bei A4 */
  width: number;
  text?: boolean;
  value: (facility: Facility) => ExportCell;
};

const places = (value: number): ExportCell => (value ? value : "–");

/** „07.00 h - 17.30 h“ → „7:00–17:30 Uhr“ */
function hoursText(hours: string) {
  const match = /^(\d\d)\.(\d\d) h - (\d\d)\.(\d\d) h$/.exec(hours);
  return match ? `${Number(match[1])}:${match[2]}–${Number(match[3])}:${match[4]} Uhr` : "–";
}

export const COLUMNS: ColumnDef[] = [
  { key: "address", label: "Adresse", head: "Adresse", width: 44, text: true, value: (facility) => addressFor(facility)?.street ?? "–" },
  { key: "district", label: "Stadtteil", head: "Stadtteil", width: 30, text: true, value: (facility) => facility.district },
  { key: "operator", label: "Träger", head: "Träger", width: 37, text: true, value: (facility) => operatorLabel(facility.operator) },
  { key: "catchment", label: "Grundschulbezirk", head: "Grundschulbezirk", width: 36, text: true, value: (facility) => { const item = catchmentFor(facility); return item ? shortSchoolName(item.schoolCatchment) : "–"; } },
  { key: "u2", label: "U2 gesamt", head: "U2", width: 11.5, value: (facility) => places(facility.u2_7h + facility.u2_9h) },
  { key: "u2_7h", label: "U2 · 7 Stunden", head: "U2 7 h", width: 13.5, value: (facility) => places(facility.u2_7h) },
  { key: "u2_9h", label: "U2 · 9 Stunden", head: "U2 9 h", width: 13.5, value: (facility) => places(facility.u2_9h) },
  { key: "ue2", label: "Ü2 gesamt", head: "Ü2", width: 11.5, value: (facility) => places(facility.ue2_7h + facility.ue2_9h) },
  { key: "ue2_7h", label: "Ü2 · 7 Stunden", head: "Ü2 7 h", width: 13.5, value: (facility) => places(facility.ue2_7h) },
  { key: "ue2_9h", label: "Ü2 · 9 Stunden", head: "Ü2 9 h", width: 13.5, value: (facility) => places(facility.ue2_9h) },
  { key: "ue6", label: "Ü6 (Hort)", head: "Ü6", width: 11.5, value: (facility) => places(facility.ue6) },
  { key: "total", label: "Plätze gesamt", head: "Gesamt", width: 15, value: (facility) => facility.total },
  { key: "hours", label: "Öffnungszeit", head: "Öffnungszeit", width: 28, text: true, value: (facility) => hoursText(facility.hours) },
];

const NR_WIDTH = 8;
const NUMBER_LIMIT = 60;
const NAME_WIDTH = 46;

export function defaultColumns(grouping: Grouping): ColumnKey[] {
  if (grouping === "operator") return ["district", "u2", "ue2", "ue6", "total"];
  if (grouping === "district") return ["operator", "u2", "ue2", "ue6", "total"];
  return ["operator", "u2", "ue2", "ue6", "total"];
}

export function defaultOptions(): ReportOptions {
  return {
    grouping: "catchment",
    cover: true,
    overview: true,
    map: true,
    facts: true,
    table: true,
    totals: true,
    columns: defaultColumns("catchment"),
    basemap: "hell",
    layers: ["districts"],
    colourBy: "operator",
    labels: "names",
    neighbours: true,
    dim: true,
    title: "",
    subtitle: "",
    paper: "a4",
    orientation: "landscape",
    selected: [],
    combine: false,
  };
}

const OPERATOR_FILTER_TEXT: Record<string, string> = {
  frei: "alle freien Träger",
  "Städtisch": "städtische Kitas",
  Katholisch: "katholische Träger",
  Evangelisch: "evangelische Träger",
  "Freier/sonstiger Träger": "sonstige freie Träger",
};

/** Lesbare Beschreibung der aktiven Filter, z. B. „Alle freien Träger · Stadtteil Neustadt“. */
export function describeFilters(filters: ReportFilters) {
  const parts: string[] = [];
  if (filters.operator) parts.push(OPERATOR_FILTER_TEXT[filters.operator] ?? filters.operator);
  if (filters.district) parts.push(`Stadtteil ${filters.district}`);
  if (filters.room) parts.push(SOCIAL_ROOMS.find((room) => room.id === filters.room)?.short ?? "Sozialraum");
  if (filters.catchment) parts.push(`Grundschulbezirk ${shortSchoolName(filters.catchment)}`);
  if (filters.query.trim()) parts.push(`Suche „${filters.query.trim()}“`);
  if (!parts.length) return "";
  const text = parts.join(" · ");
  return text.charAt(0).toLocaleUpperCase("de") + text.slice(1);
}

export function defaultTitle() {
  return "Kindertagesstätten in Mainz";
}

export function defaultSubtitle(filters: ReportFilters, grouping: Grouping, chosen?: { titles: string[]; all: boolean; combine: boolean }) {
  const item = GROUPINGS.find((entry) => entry.key === grouping);
  const filterText = describeFilters(filters);
  if (chosen && !chosen.all && grouping !== "none") {
    const names = chosen.titles.length <= 4 ? chosen.titles.join(", ") : `${chosen.titles.length} ${item?.plural ?? "Gebiete"}`;
    // „Sozialraum 5“ nennt seine Art schon selbst – dann steht sie nicht noch einmal davor
    const selfNamed = Boolean(item?.noun) && chosen.titles.every((title) => title.startsWith(item?.noun ?? ""));
    const lead = chosen.titles.length <= 4 && !selfNamed ? `${chosen.titles.length === 1 ? item?.noun : item?.plural} ${names}` : names;
    return [filterText, lead].filter(Boolean).join(" · ");
  }
  return [filterText || "Alle Einrichtungen", chosen?.combine ? "" : item?.phrase ?? ""].filter(Boolean).join(" · ");
}

// ---------------------------------------------------------------- Gruppen

export type GroupBoundary = { layer: "district" | "room" | "catchment"; key: string };

export type ReportGroup = {
  id: string;
  title: string;
  lead?: string;
  facilities: Facility[];
  boundary?: GroupBoundary;
  /** zusammengefasste Auswahl: alle Gebiete, die hervorgehoben werden */
  boundaries?: GroupBoundary[];
  schoolId?: number | null;
};

const byName = (first: Facility, second: Facility) => first.name.localeCompare(second.name, "de");
const OPERATOR_ORDER = ["Städtisch", "Katholisch", "Evangelisch", "Freier/sonstiger Träger"];

export function groupFacilities(facilities: Facility[], grouping: Grouping): ReportGroup[] {
  const sorted = facilities.slice().sort(byName);
  if (grouping === "none") return [{ id: "alle", title: "Alle Einrichtungen der Auswahl", facilities: sorted }];

  if (grouping === "district") {
    return dashboard.districts.map((district) => ({
      id: district.name,
      title: district.name,
      lead: socialRoomForDistrict(district.name)?.short,
      boundary: { layer: "district" as const, key: district.name },
      facilities: sorted.filter((facility) => facility.district === district.name),
    })).filter((group) => group.facilities.length);
  }
  if (grouping === "room") {
    return SOCIAL_ROOMS.map((room) => ({
      id: room.id,
      title: room.short,
      lead: room.districts.join(", "),
      boundary: { layer: "room" as const, key: room.id },
      facilities: sorted.filter((facility) => socialRoomForDistrict(facility.district)?.id === room.id),
    })).filter((group) => group.facilities.length);
  }
  if (grouping === "operator") {
    const known = OPERATOR_ORDER.map((operator) => ({
      id: operator,
      title: operatorLabel(operator),
      facilities: sorted.filter((facility) => facility.operator === operator),
    }));
    const rest = sorted.filter((facility) => !OPERATOR_ORDER.includes(facility.operator));
    return [...known, ...(rest.length ? [{ id: "sonstige", title: "Weitere Träger", facilities: rest }] : [])]
      .filter((group) => group.facilities.length);
  }
  const groups: ReportGroup[] = catchmentNames.map((name) => {
    const members = sorted.filter((facility) => catchmentFor(facility)?.schoolCatchment === name);
    const districts = Array.from(new Set(members.map((facility) => facility.district)));
    return {
      id: name,
      title: shortSchoolName(name),
      lead: districts.length ? `Kitas in ${districts.join(", ")}` : undefined,
      boundary: { layer: "catchment" as const, key: name },
      schoolId: members.length ? catchmentFor(members[0])?.schoolId ?? null : null,
      facilities: members,
    };
  });
  const outside = (group: ReportGroup) => (group.id.startsWith("Außerhalb") ? 1 : 0);
  groups.sort((first, second) => outside(first) - outside(second) || first.title.localeCompare(second.title, "de"));
  const unassigned = sorted.filter((facility) => !catchmentFor(facility));
  if (unassigned.length) groups.push({ id: "ohne", title: "Ohne Zuordnung zu einem Grundschulbezirk", facilities: unassigned });
  return groups.filter((group) => group.facilities.length);
}

// ---------------------------------------------------------------- Seitenmaße

export type Geometry = {
  paper: Paper;
  orientation: Orientation;
  width: number;
  height: number;
  margin: number;
  /** Maßstab für Schrift und Abstände (A4 = 1) */
  scale: number;
  contentWidth: number;
  ruleY: number;
  bodyBottom: number;
  footerRuleY: number;
  footerY: number;
  gap: number;
  rowHeight: number;
  headRowHeight: number;
  tableFont: number;
};

export function geometry(paper: Paper, orientation: Orientation = "landscape"): Geometry {
  const scale = paper === "a3" ? 1.16 : 1;
  const [long, short, margin] = paper === "a3" ? [420, 297, 18] : [297, 210, 14];
  const [width, height] = orientation === "landscape" ? [long, short] : [short, long];
  const footerRuleY = height - margin - 4 * scale;
  return {
    paper, orientation, width, height, margin, scale,
    contentWidth: width - margin * 2,
    ruleY: margin + 14.5 * scale,
    bodyBottom: footerRuleY - 4 * scale,
    footerRuleY,
    footerY: height - margin,
    gap: 7 * scale,
    rowHeight: 5.3 * scale,
    headRowHeight: 6.2 * scale,
    tableFont: 8 * scale,
  };
}

/** Oberkante des Inhalts unter Überschrift, Vorspann und Kennzahlen. */
export function bodyTop(geo: Geometry, parts: { lead: boolean; facts: boolean }) {
  const afterLead = geo.ruleY + (parts.lead ? 9 : 4.5) * geo.scale;
  return parts.facts ? afterLead + 16.5 * geo.scale : afterLead + (parts.lead ? 1 : 0.5) * geo.scale;
}

export function factsTop(geo: Geometry, lead: boolean) {
  return geo.ruleY + (lead ? 9 : 4.5) * geo.scale;
}

// ---------------------------------------------------------------- Abschnitte

export type PlannedTable = ExportTable & {
  /** Spaltenbreiten in mm */
  mm: number[];
  /** Index der Spalten mit Fließtext (dürfen umbrechen) */
  textColumns: number[];
  widthMm: number;
};

export type SectionPlan = {
  id: string;
  /** overview: Übersicht aller Gruppen · group: ein Abschnitt des Berichts · sheet: Blatt eines Kartenexports */
  kind: "overview" | "group" | "sheet";
  kicker: string;
  heading: string;
  lead?: string;
  facts: { label: string; value: string }[];
  /** Einrichtungen in der Reihenfolge der Tabelle; Nummer = Position + 1 */
  facilities: Facility[];
  numbered: boolean;
  table?: PlannedTable;
  /** Kartenexport: mehrere Tabellen mit eigenen Titeln (statt `table`) */
  tables?: PlannedTable[];
  /** Platz für die Karte in mm */
  map?: { width: number; height: number };
  /** side: Karte links, Tabelle rechts · stack: Karte oben, Tabelle darunter oder auf Folgeseiten */
  layout: "side" | "stack";
  /** bei „stack“: Tabelle beginnt auf einer neuen Seite */
  tableOnNewPage: boolean;
  notes: string[];
  group?: ReportGroup;
  /** nur Übersicht: alle Gruppen, deren Grenzen gezeigt werden */
  groups?: ReportGroup[];
  pages: number;
};

export type ReportPlan = {
  title: string;
  subtitle: string;
  coverLines: string[];
  footer: string;
  geometry: Geometry;
  sections: SectionPlan[];
  pages: number;
  facilities: Facility[];
};

const fmt = (value: number) => value.toLocaleString("de-DE");

function sums(facilities: Facility[]) {
  return facilities.reduce((sum, facility) => ({
    u2: sum.u2 + facility.u2_7h + facility.u2_9h,
    u2_7h: sum.u2_7h + facility.u2_7h,
    u2_9h: sum.u2_9h + facility.u2_9h,
    ue2: sum.ue2 + facility.ue2_7h + facility.ue2_9h,
    ue2_7h: sum.ue2_7h + facility.ue2_7h,
    ue2_9h: sum.ue2_9h + facility.ue2_9h,
    ue6: sum.ue6 + facility.ue6,
    total: sum.total + facility.total,
  }), { u2: 0, u2_7h: 0, u2_9h: 0, ue2: 0, ue2_7h: 0, ue2_9h: 0, ue6: 0, total: 0 });
}

function factsFor(facilities: Facility[]) {
  const total = sums(facilities);
  return [
    { label: facilities.length === 1 ? "Kita" : "Kitas", value: fmt(facilities.length) },
    { label: "U2-Plätze", value: fmt(total.u2) },
    { label: "Ü2-Plätze", value: fmt(total.ue2) },
    { label: "Ü6-Plätze", value: fmt(total.ue6) },
    { label: "Plätze gesamt", value: fmt(total.total) },
  ];
}

/** Grobe Zeilenzahl eines Textes in einer Spalte (für die Planung; gezeichnet wird später genau). */
let measure: CanvasRenderingContext2D | null | undefined;

/** Textbreite in mm – im Browser mit der Schrift der Seite gemessen, sonst geschätzt. */
function textWidthMm(text: string, fontPt: number) {
  if (measure === undefined) {
    try { measure = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d"); } catch { measure = null; }
  }
  if (!measure) return text.length * fontPt * 0.3528 * 0.5;
  measure.font = `400 100px ${getComputedStyle(document.body).fontFamily || "Arial, sans-serif"}`;
  return (measure.measureText(text).width / 100) * fontPt * 0.3528;
}

/** Zeilen einer Tabellenzelle: eine oder zwei (mehr schreibt das PDF nicht). */
function estimateLines(text: string, widthMm: number, fontPt: number) {
  return textWidthMm(text, fontPt) <= Math.max(4, widthMm - 3.3) ? 1 : 2;
}

export function tableHeight(table: PlannedTable, geo: Geometry) {
  let height = geo.headRowHeight;
  const lineHeight = geo.tableFont * 0.3528 * 1.22;
  table.rows.forEach((row) => {
    const lines = Math.max(...table.textColumns.map((index) => estimateLines(String(row[index] ?? ""), table.mm[index], geo.tableFont)), 1);
    height += geo.rowHeight + (lines - 1) * lineHeight;
  });
  return height;
}

function facilityTable(facilities: Facility[], options: ReportOptions, geo: Geometry, numbered: boolean): PlannedTable {
  const chosen = COLUMNS.filter((column) => options.columns.includes(column.key as ColumnKey));
  const defs: ColumnDef[] = [
    ...(numbered ? [{ key: "nr" as const, label: "Nr.", head: "Nr.", width: NR_WIDTH, value: () => "" }] : []),
    { key: "name", label: "Einrichtung", head: "Einrichtung", width: NAME_WIDTH, text: true, value: (facility) => facility.name },
    ...chosen,
  ];
  const rows: ExportCell[][] = facilities.map((facility, index) => defs.map((column) => (column.key === "nr" ? index + 1 : column.value(facility))));
  if (options.totals && facilities.length > 1) {
    const total = sums(facilities);
    rows.push(defs.map((column) => {
      if (column.key === "name") return `Summe · ${facilities.length} Kitas`;
      if (column.key in total) return total[column.key as keyof typeof total] || "–";
      return "";
    }));
  }
  const mm = defs.map((column) => column.width * geo.scale);
  return {
    columns: defs.map((column) => column.head),
    rows,
    widths: mm,
    mm,
    alignRight: defs.map((column, index) => (column.text || column.key === "nr" ? -1 : index)).filter((index) => index >= 0),
    textColumns: defs.map((column, index) => (column.text ? index : -1)).filter((index) => index >= 0),
    totalRow: options.totals && facilities.length > 1,
    widthMm: mm.reduce((sum, value) => sum + value, 0),
  };
}

function groupTable(groups: ReportGroup[], grouping: Grouping, geo: Geometry): PlannedTable {
  const noun = GROUPINGS.find((item) => item.key === grouping)?.noun ?? "Gruppe";
  const rows: ExportCell[][] = groups.map((group) => {
    const total = sums(group.facilities);
    return [group.title, group.facilities.length, total.u2 || "–", total.ue2 || "–", total.ue6 || "–", total.total];
  });
  const all = sums(groups.flatMap((group) => group.facilities));
  rows.push(["Summe", groups.reduce((sum, group) => sum + group.facilities.length, 0), all.u2 || "–", all.ue2 || "–", all.ue6 || "–", all.total]);
  const mm = [50, 13, 13, 13, 13, 16].map((value) => value * geo.scale);
  return {
    columns: [noun, "Kitas", "U2", "Ü2", "Ü6", "Gesamt"],
    rows, widths: mm, mm, alignRight: [1, 2, 3, 4, 5], textColumns: [0], totalRow: true,
    widthMm: mm.reduce((sum, value) => sum + value, 0),
  };
}

/**
 * Passt die Tabelle an die verfügbare Breite an: freie Breite geht an die Textspalten (höchstens das 1,6-Fache der
 * Grundbreite); ist die Tabelle zu breit, geben zuerst die Textspalten nach, erst dann alle Spalten.
 */
function widen(table: PlannedTable, target: number) {
  if (table.widthMm > target + 0.01) {
    const text = table.textColumns.reduce((sum, index) => sum + table.mm[index], 0);
    const factor = text > 0 ? Math.min(1, Math.max(0.62, (target - (table.widthMm - text)) / text)) : 1;
    let mm = table.mm.map((value, index) => (table.textColumns.includes(index) ? value * factor : value));
    const sum = mm.reduce((total, value) => total + value, 0);
    if (sum > target) mm = mm.map((value) => (value * target) / sum);
    return { ...table, mm, widths: mm, widthMm: Math.min(sum, target) };
  }
  const extra = Math.min(target, table.widthMm * 1.6) - table.widthMm;
  if (extra <= 0 || !table.textColumns.length) return table;
  const base = table.textColumns.reduce((sum, index) => sum + table.mm[index], 0);
  const mm = table.mm.map((value, index) => (table.textColumns.includes(index) ? value + (extra * value) / base : value));
  return { ...table, mm, widths: mm, widthMm: mm.reduce((sum, value) => sum + value, 0) };
}

/** Platz für die Hinweise unter Karte oder Tabelle – längere Hinweise brechen um (Schätzung: 1,26 mm je Zeichen). */
function noteRoomFor(notes: string[], width: number, geo: Geometry, reserveLine = false) {
  const lines = notes.reduce((sum, note) => sum + Math.max(1, Math.ceil((note.length * 1.26 * geo.scale) / width)), 0) + (reserveLine ? Math.max(1, Math.ceil((115 * 1.26 * geo.scale) / width)) : 0);
  if (!lines) return 0;
  return (2.5 + lines * 3.1 + (notes.length + (reserveLine ? 1 : 0)) * 0.5) * geo.scale;
}

/** Seitenaufbau eines Abschnitts mit Karte und Tabelle – in dieser Reihenfolge wird er „größer“. */
type Arrangement = "side" | "stack" | "split";
const ARRANGEMENTS: Arrangement[] = ["side", "stack", "split"];

/**
 * Legt Karte und Tabelle eines Abschnitts auf die Seite. `atLeast` erzwingt einen Aufbau, der mindestens so
 * groß ist – damit alle Abschnitte eines Berichts gleich aussehen (siehe planReport).
 */
function arrange(section: SectionPlan, geo: Geometry, wantMap: boolean, reserveLine: boolean, atLeast: Arrangement = "side"): Arrangement | null {
  const top = bodyTop(geo, { lead: Boolean(section.lead), facts: section.facts.length > 0 });
  const body = geo.bodyBottom - top;
  const landscape = geo.width > geo.height;
  const noteRoom = noteRoomFor(section.notes, geo.contentWidth, geo, reserveLine && wantMap);
  const table = section.table;
  section.tableOnNewPage = false;

  if (!wantMap) {
    if (table) section.table = widen(table, geo.contentWidth);
    const height = section.table ? tableHeight(section.table, geo) : 0;
    section.layout = "stack";
    section.pages = Math.max(1, Math.ceil((height + noteRoom) / body));
    return null;
  }
  if (!table) {
    section.layout = "stack";
    section.map = { width: geo.contentWidth, height: body - noteRoom };
    section.pages = 1;
    return null;
  }
  // Querformat: Karte links, Tabelle rechts – wenn die Tabelle schmal genug ist und auf die Seite passt.
  const height = tableHeight(table, geo);
  if (atLeast === "side" && landscape && table.widthMm <= geo.contentWidth * 0.56 && height <= body - 1) {
    section.layout = "side";
    section.table = widen(table, Math.max(table.widthMm, geo.contentWidth * 0.36));
    const mapWidth = geo.contentWidth - section.table.widthMm - geo.gap;
    section.map = { width: mapWidth, height: body - noteRoomFor(section.notes, mapWidth, geo, reserveLine) };
    section.pages = 1;
    return "side";
  }
  // Sonst: Karte über die ganze Breite, Tabelle darunter – solange die Karte dabei groß genug bleibt.
  section.layout = "stack";
  section.table = widen(table, geo.contentWidth);
  const wide = tableHeight(section.table, geo);
  const minMap = body * (landscape ? 0.58 : 0.38);
  if (atLeast !== "split" && wide + geo.gap + minMap + noteRoom <= body) {
    section.map = { width: geo.contentWidth, height: body - wide - geo.gap - noteRoom };
    section.pages = 1;
    return "stack";
  }
  section.tableOnNewPage = true;
  section.map = { width: geo.contentWidth, height: body - noteRoom };
  const continued = geo.bodyBottom - (geo.ruleY + 4.5 * geo.scale);
  section.pages = 1 + Math.max(1, Math.ceil(wide / continued));
  return "split";
}

/** Gruppen der Gliederung nach der Auswahl: nur gewählte Gebiete, auf Wunsch zu einem Abschnitt zusammengefasst. */
export function chooseGroups(facilities: Facility[], options: Pick<ReportOptions, "grouping" | "selected" | "combine">) {
  const all = groupFacilities(facilities, options.grouping);
  if (options.grouping === "none") return { all, chosen: all, groups: all, everything: true };
  const picked = options.selected.length ? all.filter((group) => options.selected.includes(group.id)) : all;
  const chosen = picked.length ? picked : all;
  const everything = chosen.length === all.length;
  if (!options.combine) return { all, chosen, groups: chosen, everything };
  const item = GROUPINGS.find((entry) => entry.key === options.grouping) ?? GROUPINGS[0];
  const title = everything ? `Alle ${item.plural}` : chosen.length <= 3 ? chosen.map((group) => group.title).join(", ") : `${chosen.length} ${item.plural}`;
  const combined: ReportGroup = {
    id: "auswahl",
    title,
    lead: !everything && chosen.length > 3 ? chosen.map((group) => group.title).join(", ") : undefined,
    facilities: chosen.flatMap((group) => group.facilities).sort(byName),
    boundaries: chosen.flatMap((group) => (group.boundary ? [group.boundary] : [])),
  };
  return { all, chosen, groups: [combined], everything };
}

export function planReport(options: ReportOptions, allFacilities: Facility[], filters: ReportFilters, extra: { catchmentNote?: string } = {}): ReportPlan {
  const geo = geometry(options.paper, options.orientation);
  const { chosen, groups, everything } = chooseGroups(allFacilities, options);
  // Mit einer Auswahl von Gebieten zählt nur, was in diesen Gebieten liegt.
  const facilities = everything ? allFacilities : chosen.flatMap((group) => group.facilities);
  const grouping = GROUPINGS.find((item) => item.key === options.grouping) ?? GROUPINGS[0];
  const combined = options.combine && options.grouping !== "none";
  const title = options.title.trim() || defaultTitle();
  const subtitle = options.subtitle.trim() || defaultSubtitle(filters, options.grouping, { titles: chosen.map((group) => group.title), all: everything, combine: combined });
  const filterText = [describeFilters(filters), !everything && options.grouping !== "none" ? `${chosen.length} von ${grouping.plural === "Träger" ? "allen Trägern" : `allen ${grouping.plural}n`}` : ""].filter(Boolean).join(" · ");
  const reserveLine = options.map && options.labels === "names";
  // Herkunft der Bezirksgrenzen: immer nennen, sobald Grundschulbezirke in einer Karte oder als Gliederung vorkommen.
  const showsCatchments = options.grouping === "catchment" || (options.map && options.layers.includes("catchments"));
  const mapNotes = showsCatchments ? [extra.catchmentNote ?? catchmentNote(null)] : [];
  const missing = (list: Facility[]) => {
    const count = list.filter((facility) => !addressFor(facility)).length;
    return options.map && count ? [`${count} ${count === 1 ? "Einrichtung" : "Einrichtungen"} ohne Koordinate – in der Tabelle enthalten, auf der Karte nicht.`] : [];
  };

  const sections: SectionPlan[] = [];
  if (options.grouping !== "none" && !combined && options.overview && groups.length > 1) {
    const section: SectionPlan = {
      id: "uebersicht", kind: "overview", kicker: "Übersicht", heading: `${grouping.plural} im Überblick`,
      lead: filterText || `Alle ${facilities.length} Einrichtungen`,
      facts: options.facts ? factsFor(facilities) : [],
      facilities: facilities.slice().sort(byName), numbered: false,
      table: groupTable(groups, options.grouping, geo),
      layout: "stack", tableOnNewPage: false, notes: [...mapNotes, ...missing(facilities)], groups, pages: 1,
    };
    arrange(section, geo, options.map, false);
    sections.push(section);
  }
  const grouped: { section: SectionPlan; table?: PlannedTable }[] = [];
  groups.forEach((group, index) => {
    // Nummern verbinden Karte und Tabelle – bei sehr vielen Punkten wären sie nicht mehr lesbar.
    const numbered = options.map && options.table && options.labels !== "none" && group.facilities.length <= NUMBER_LIMIT;
    const single = options.grouping === "none" || combined;
    const section: SectionPlan = {
      id: group.id, kind: "group",
      kicker: single ? (filterText || combined ? "Auswahl" : "Gesamtstadt") : `${grouping.noun} ${index + 1} von ${groups.length}`,
      heading: group.title,
      lead: options.grouping === "none" ? (filterText || `Alle ${facilities.length} Einrichtungen in Mainz`) : group.lead,
      facts: options.facts ? factsFor(group.facilities) : [],
      facilities: group.facilities, numbered,
      table: options.table ? facilityTable(group.facilities, options, geo, numbered) : undefined,
      layout: "stack", tableOnNewPage: false,
      notes: [...(options.grouping === "catchment" || options.layers.includes("catchments") ? mapNotes : []), ...missing(group.facilities)],
      group, pages: 1,
    };
    grouped.push({ section, table: section.table });
    sections.push(section);
  });
  // Alle Abschnitte bekommen denselben Seitenaufbau: Der Abschnitt mit dem größten Platzbedarf gibt ihn vor –
  // sonst stünde die Karte einmal neben der Tabelle und im nächsten Abschnitt allein auf der Seite.
  const layOut = (atLeast?: Arrangement) => grouped.map(({ section, table }) => {
    section.table = table;
    return arrange(section, geo, options.map, reserveLine, atLeast);
  });
  let arrangements = layOut();
  for (let round = 0; round < 2; round += 1) {
    const present = arrangements.filter((item): item is Arrangement => item != null);
    if (!present.length) break;
    const largest = ARRANGEMENTS[Math.max(...present.map((item) => ARRANGEMENTS.indexOf(item)))];
    if (present.every((item) => item === largest)) break;
    arrangements = layOut(largest);
  }

  const totals = sums(facilities);
  const coverLines = [
    filterText ? `Auswahl: ${filterText}` : "Auswahl: alle Einrichtungen",
    options.grouping === "none" || combined ? `${fmt(facilities.length)} Einrichtungen · ${fmt(totals.total)} Plätze` : `${fmt(facilities.length)} Einrichtungen · ${fmt(totals.total)} Plätze · ${groups.length} ${groups.length === 1 ? "Abschnitt" : "Abschnitte"} ${grouping.phrase}`,
    `Kapazitätsstand ${dashboard.meta.capacityDate} · erstellt am ${new Date().toLocaleDateString("de-DE")}`,
  ];
  return {
    title, subtitle, coverLines,
    footer: `Kita-Bedarfsplan Mainz · ${title}`,
    geometry: geo, sections,
    pages: (options.cover ? 1 : 0) + sections.reduce((sum, section) => sum + section.pages, 0),
    facilities,
  };
}

// ---------------------------------------------------------------- Kartenexport: ein Blatt mit Karte, Tabellen und Hinweisen

export type SheetInput = {
  title: string;
  subtitle?: string;
  kicker?: string;
  paper: Paper;
  orientation: Orientation;
  tables: ExportTable[];
  notes: string[];
  /** eine Zeile für den Hinweis „… Namen fanden keinen Platz“ freihalten */
  reserveLine?: boolean;
  /** Tabellen immer auf eigene Seiten, die Karte füllt das erste Blatt */
  separate?: boolean;
};

const MM_PER_WEIGHT = 12.5;

function isNumber(value: ExportCell) {
  return typeof value === "number" || /^[-−+]?\d[\d.,]*\s*(%|m|km|Min\.?)?$/.test(String(value).trim());
}

function plannedFrom(table: ExportTable, widthMm: number): PlannedTable {
  const count = table.columns.length;
  const weights = table.widths?.length === count ? table.widths : table.columns.map(() => 1);
  const sum = weights.reduce((total, value) => total + value, 0);
  const mm = weights.map((weight) => (weight / sum) * widthMm);
  const body = table.totalRow ? table.rows.slice(0, -1) : table.rows;
  const right = table.alignRight ?? table.columns.map((_, index) => index).filter((index) => body.length > 0 && body.every((row) => row[index] === "" || row[index] === "–" || isNumber(row[index])));
  return {
    ...table, widths: mm, mm, alignRight: right,
    textColumns: table.columns.map((_, index) => index).filter((index) => !right.includes(index)),
    widthMm,
  };
}

function naturalWidth(table: ExportTable, geo: Geometry) {
  const weights = table.widths?.length === table.columns.length ? table.widths : table.columns.map(() => 1.4);
  return weights.reduce((total, value) => total + value, 0) * MM_PER_WEIGHT * geo.scale;
}

/** Höhe mehrerer Tabellen untereinander, mit Titeln und Abständen. */
export function tablesHeight(tables: PlannedTable[], geo: Geometry) {
  return tables.reduce((sum, table, index) => sum + tableHeight(table, geo) + (table.title ? TABLE_TITLE_ROOM * geo.scale : 0) + (index ? TABLE_GAP * geo.scale : 0), 0);
}

export const TABLE_TITLE_ROOM = 6.5;
export const TABLE_GAP = 6;

/**
 * Plant das Blatt eines Kartenexports: Karte so groß wie möglich, Tabellen daneben (Querformat),
 * darunter (kurze Tabellen) oder auf eigenen Seiten (lange Tabellen).
 */
export function planSheet(input: SheetInput): ReportPlan {
  const geo = geometry(input.paper, input.orientation);
  const landscape = geo.width > geo.height;
  const lead = input.subtitle?.trim() || undefined;
  const top = bodyTop(geo, { lead: Boolean(lead), facts: false });
  const body = geo.bodyBottom - top;
  const base = {
    kind: "sheet" as const, kicker: input.kicker ?? "Karte", heading: input.title, lead,
    facts: [], facilities: [], numbered: false, tableOnNewPage: false,
  };
  const tables = input.tables.filter((table) => table.rows.length > 0);
  const natural = Math.min(geo.contentWidth, Math.max(0, ...tables.map((table) => naturalWidth(table, geo))));
  const sections: SectionPlan[] = [];
  const noteRoom = (width: number) => noteRoomFor(input.notes, width, geo, input.reserveLine);

  const sideWidth = Math.max(natural, geo.contentWidth * 0.34);
  const sideTables = tables.map((table) => plannedFrom(table, sideWidth));
  const fullWidth = Math.min(geo.contentWidth, Math.max(natural * 1.35, geo.contentWidth * 0.6));
  const fullTables = tables.map((table) => plannedFrom(table, fullWidth));
  const fullHeight = tablesHeight(fullTables, geo);
  // auf eigenen Seiten dürfen die Tabellen breiter werden – weniger Umbrüche, weniger Seiten
  const pageWidth = Math.min(geo.contentWidth, Math.max(natural * 1.6, geo.contentWidth * 0.78));
  const pageTables = tables.map((table) => plannedFrom(table, pageWidth));
  const pageHeight = tablesHeight(pageTables, geo);

  if (!tables.length) {
    sections.push({ ...base, id: "karte", layout: "stack", notes: input.notes, map: { width: geo.contentWidth, height: body - noteRoom(geo.contentWidth) }, pages: 1 });
  } else if (!input.separate && landscape && natural <= geo.contentWidth * 0.56 && tablesHeight(sideTables, geo) <= body - 1) {
    const mapWidth = geo.contentWidth - sideWidth - geo.gap;
    sections.push({ ...base, id: "karte", layout: "side", notes: input.notes, tables: sideTables, map: { width: mapWidth, height: body - noteRoom(mapWidth) }, pages: 1 });
  } else if (!input.separate && fullHeight + geo.gap + noteRoom(geo.contentWidth) <= body * (landscape ? 0.36 : 0.48)) {
    sections.push({ ...base, id: "karte", layout: "stack", notes: input.notes, tables: fullTables, map: { width: geo.contentWidth, height: body - fullHeight - geo.gap - noteRoom(geo.contentWidth) }, pages: 1 });
  } else {
    sections.push({ ...base, id: "karte", layout: "stack", notes: input.notes, map: { width: geo.contentWidth, height: body - noteRoom(geo.contentWidth) }, pages: 1 });
    const continued = geo.bodyBottom - (geo.ruleY + 4.5 * geo.scale);
    sections.push({ ...base, id: "tabellen", kicker: "Zur Karte", heading: `${input.title} – Tabellen`, lead: undefined, layout: "stack", notes: [], tables: pageTables, pages: Math.max(1, Math.ceil(pageHeight / continued)) });
  }
  return {
    title: input.title, subtitle: lead ?? "", coverLines: [],
    footer: `Kita-Bedarfsplan Mainz · ${input.title}`,
    geometry: geo, sections,
    pages: sections.reduce((sum, section) => sum + section.pages, 0),
    facilities: [],
  };
}
