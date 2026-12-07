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
  names: boolean;
  neighbours: boolean;
  title: string;
  subtitle: string;
  paper: Paper;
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
    names: true,
    neighbours: true,
    title: "",
    subtitle: "",
    paper: "a3",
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

export function defaultSubtitle(filters: ReportFilters, grouping: Grouping) {
  const phrase = GROUPINGS.find((item) => item.key === grouping)?.phrase ?? "";
  return [describeFilters(filters) || "Alle Einrichtungen", phrase].filter(Boolean).join(" · ");
}

// ---------------------------------------------------------------- Gruppen

export type GroupBoundary = { layer: "district" | "room" | "catchment"; key: string };

export type ReportGroup = {
  id: string;
  title: string;
  lead?: string;
  facilities: Facility[];
  boundary?: GroupBoundary;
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

export function geometry(paper: Paper): Geometry {
  const scale = paper === "a3" ? 1.16 : 1;
  const [width, height, margin] = paper === "a3" ? [420, 297, 18] : [297, 210, 14];
  const footerRuleY = height - margin - 4 * scale;
  return {
    paper, width, height, margin, scale,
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
  kind: "overview" | "group";
  kicker: string;
  heading: string;
  lead?: string;
  facts: { label: string; value: string }[];
  /** Einrichtungen in der Reihenfolge der Tabelle; Nummer = Position + 1 */
  facilities: Facility[];
  numbered: boolean;
  table?: PlannedTable;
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
function estimateLines(text: string, widthMm: number, fontPt: number) {
  const perChar = fontPt * 0.3528 * 0.5;
  return Math.min(2, Math.max(1, Math.ceil((text.length * perChar) / Math.max(4, widthMm - 3))));
}

function tableHeight(table: PlannedTable, geo: Geometry) {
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

/** Verteilt freie Breite auf die Textspalten (höchstens das 1,6-Fache der Grundbreite). */
function widen(table: PlannedTable, target: number) {
  const extra = Math.min(target, table.widthMm * 1.6) - table.widthMm;
  if (extra <= 0 || !table.textColumns.length) return table;
  const base = table.textColumns.reduce((sum, index) => sum + table.mm[index], 0);
  const mm = table.mm.map((value, index) => (table.textColumns.includes(index) ? value + (extra * value) / base : value));
  return { ...table, mm, widths: mm, widthMm: mm.reduce((sum, value) => sum + value, 0) };
}

function arrange(section: SectionPlan, options: ReportOptions, geo: Geometry, wantMap: boolean) {
  const top = bodyTop(geo, { lead: Boolean(section.lead), facts: section.facts.length > 0 });
  const body = geo.bodyBottom - top;
  // Platz für die Hinweise unter Karte oder Tabelle – längere Hinweise brechen um (Schätzung: 1,26 mm je Zeichen).
  const noteRoomFor = (width: number) => {
    if (!section.notes.length) return 0;
    const lines = section.notes.reduce((sum, note) => sum + Math.max(1, Math.ceil((note.length * 1.26 * geo.scale) / width)), 0);
    return (2.5 + lines * 3.1 + section.notes.length * 0.5) * geo.scale;
  };
  const noteRoom = noteRoomFor(geo.contentWidth);
  const table = section.table;

  if (!wantMap) {
    if (table) section.table = widen(table, geo.contentWidth);
    const height = section.table ? tableHeight(section.table, geo) : 0;
    section.layout = "stack";
    section.pages = Math.max(1, Math.ceil((height + noteRoom) / body));
    return;
  }
  if (!table) {
    section.layout = "stack";
    section.map = { width: geo.contentWidth, height: body - noteRoom };
    section.pages = 1;
    return;
  }
  const height = tableHeight(table, geo);
  const sideTable = Math.max(table.widthMm, geo.contentWidth * 0.36);
  if (table.widthMm <= geo.contentWidth * 0.52 && height <= body - 1) {
    section.layout = "side";
    section.table = widen(table, sideTable);
    const mapWidth = geo.contentWidth - section.table.widthMm - geo.gap;
    section.map = { width: mapWidth, height: body - noteRoomFor(mapWidth) };
    section.pages = 1;
    return;
  }
  section.layout = "stack";
  section.table = widen(table, geo.contentWidth);
  const wide = tableHeight(section.table, geo);
  const minMap = body * 0.46;
  if (wide + geo.gap + minMap + noteRoom <= body) {
    const mapHeight = body - wide - geo.gap - noteRoom;
    // Karte und Tabelle möglichst gleich breit, ohne dass die Karte zum schmalen Band wird.
    section.map = { width: Math.min(geo.contentWidth, Math.max(mapHeight * 2.3, Math.min(section.table.widthMm, mapHeight * 2.8))), height: mapHeight };
    section.pages = 1;
    return;
  }
  section.tableOnNewPage = true;
  section.map = { width: geo.contentWidth, height: body - noteRoom };
  const continued = geo.bodyBottom - (geo.ruleY + 4.5 * geo.scale);
  section.pages = 1 + Math.max(1, Math.ceil(wide / continued));
  void options;
}

export function planReport(options: ReportOptions, facilities: Facility[], filters: ReportFilters, extra: { catchmentNote?: string } = {}): ReportPlan {
  const geo = geometry(options.paper);
  const groups = groupFacilities(facilities, options.grouping);
  const grouping = GROUPINGS.find((item) => item.key === options.grouping) ?? GROUPINGS[0];
  const title = options.title.trim() || defaultTitle();
  const subtitle = options.subtitle.trim() || defaultSubtitle(filters, options.grouping);
  const filterText = describeFilters(filters);
  // Herkunft der Bezirksgrenzen: immer nennen, sobald Grundschulbezirke in einer Karte oder als Gliederung vorkommen.
  const showsCatchments = options.grouping === "catchment" || (options.map && options.layers.includes("catchments"));
  const mapNotes = showsCatchments ? [extra.catchmentNote ?? catchmentNote(null)] : [];
  const missing = (list: Facility[]) => {
    const count = list.filter((facility) => !addressFor(facility)).length;
    return options.map && count ? [`${count} ${count === 1 ? "Einrichtung" : "Einrichtungen"} ohne Koordinate – in der Tabelle enthalten, auf der Karte nicht.`] : [];
  };

  const sections: SectionPlan[] = [];
  if (options.grouping !== "none" && options.overview && groups.length > 1) {
    const section: SectionPlan = {
      id: "uebersicht", kind: "overview", kicker: "Übersicht", heading: `${grouping.plural} im Überblick`,
      lead: filterText || `Alle ${facilities.length} Einrichtungen`,
      facts: options.facts ? factsFor(facilities) : [],
      facilities: facilities.slice().sort(byName), numbered: false,
      table: groupTable(groups, options.grouping, geo),
      layout: "stack", tableOnNewPage: false, notes: [...mapNotes, ...missing(facilities)], groups, pages: 1,
    };
    arrange(section, options, geo, options.map);
    sections.push(section);
  }
  groups.forEach((group, index) => {
    // Nummern verbinden Karte und Tabelle – bei sehr vielen Punkten wären sie nicht mehr lesbar.
    const numbered = options.map && options.table && group.facilities.length <= NUMBER_LIMIT;
    const section: SectionPlan = {
      id: group.id, kind: "group",
      kicker: options.grouping === "none" ? (filterText ? "Auswahl" : "Gesamtstadt") : `${grouping.noun} ${index + 1} von ${groups.length}`,
      heading: group.title,
      lead: options.grouping === "none" ? (filterText || `Alle ${facilities.length} Einrichtungen in Mainz`) : group.lead,
      facts: options.facts ? factsFor(group.facilities) : [],
      facilities: group.facilities, numbered,
      table: options.table ? facilityTable(group.facilities, options, geo, numbered) : undefined,
      layout: "stack", tableOnNewPage: false,
      notes: [...(options.grouping === "catchment" || options.layers.includes("catchments") ? mapNotes : []), ...missing(group.facilities)],
      group, pages: 1,
    };
    arrange(section, options, geo, options.map);
    sections.push(section);
  });

  const totals = sums(facilities);
  const coverLines = [
    filterText ? `Auswahl: ${filterText}` : "Auswahl: alle Einrichtungen",
    options.grouping === "none" ? `${fmt(facilities.length)} Einrichtungen · ${fmt(totals.total)} Plätze` : `${fmt(facilities.length)} Einrichtungen · ${fmt(totals.total)} Plätze · ${groups.length} ${groups.length === 1 ? "Abschnitt" : "Abschnitte"} ${grouping.phrase}`,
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
