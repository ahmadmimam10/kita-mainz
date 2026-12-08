/**
 * Stadtmodell der Startseite: Geometrie und Zeichnung der Blöcke, ohne React.
 *
 * build() läuft beim Bauen der Seite, nicht im Browser: Es projiziert die Stadtteilgrenzen in die Schrägsicht, stellt
 * Bauwerke, Straßenschilder, Bäume und Beiwerk, legt den Rhein an und merkt sich für jede Kante, welcher Stadtteil davor liegt. Das
 * fertige Modell geht als Daten an die Seite – so steht die Karte schon im ausgelieferten HTML.
 *
 * massMarkup() zeichnet aus dem Modell die Blöcke für beliebige Höhen: beim Bauen für das HTML und im Browser bei
 * jedem Schritt einer Bewegung. Die Verdeckung ist dabei so genau wie in einem 3D-Programm (siehe dort).
 */
import marks from "@/data/modell.json";
import type { Boundaries } from "@/lib/boundaries";
import { dashboard, districtSlug, supplyAt, years } from "@/lib/data";
import { pct } from "@/lib/format";
import type { Metric } from "@/lib/supply";

/** Zeichenfläche, Drehung des Plans (Grad) und Stauchung der Tiefe: Schrägsicht von Süden, ohne Fluchtpunkt */
export const WIDTH = 1200;
export const HEIGHT = 730;
const TURN = -14;
const DEPTH = 0.58;
const BOX = { left: 30, right: 1170, top: 80, bottom: 712 };
/** Höhe eines Blocks: 100 % Versorgung = LEVEL; je Prozentpunkt PER_POINT dazu oder weg – bewusst flach gehalten */
export const LEVEL = 18;
const PER_POINT = 0.14;
/** So weit wächst ein Block unter dem Zeiger */
export const LIFT = 10;
/** Flussseite: Außenkanten dieser Stadtteile, die nach Norden oder Osten zeigen, liegen am Rhein */
const RHINE = new Set(["Mombach", "Neustadt", "Altstadt", "Weisenau", "Laubenheim"]);
export const RIVER = 66;
/** Bauwerke: Breite auf dem Plan nach Größe des Stadtteils; die Grundfläche einer Schrägsicht ist 0,58 × Breite tief */
const MARK = { min: 70, max: 122, perRoot: 0.58, foot: 0.29 };
/** je Zeichnung: Breite, Höhe und Standlinie (Unterkante am Boden, in Bildpunkten der Datei) */
export const SIZES = marks as unknown as Record<string, [number, number, number[][][]]>;
/** Bäume am Rhein: Zeichnungen aus derselben Hand wie die Bauwerke; Höhe auf dem Plan je nach Baum 17 bis 30 */
const TREES = Object.keys(SIZES).filter((key) => key.startsWith("baum-")).sort();
const TREE = { height: 30, gap: 46, inland: 11 };
/** Feinabstimmung je Stadtteil: Bauwerk und Wunschort des Straßenschilds verschieben (Planmaß), Bauwerk größer oder kleiner */
const PLACE: Record<string, { dx?: number; dy?: number; scale?: number; lx?: number; ly?: number }> = {
  Mombach: { dx: 14, dy: -14 },
  Altstadt: { dx: 6, dy: -2 },
  "Hartenberg/Münchfeld": { dx: -15, dy: 5, scale: 0.92 },
  Gonsenheim: { dx: -10, dy: 14 },
  Oberstadt: { dx: -22, dy: 14 },
  Bretzenheim: { dx: -16, dy: -4 },
  Marienborn: { dx: 30, dy: -10, scale: 0.8 },
  Drais: { dx: -6 },
  Lerchenberg: { dx: -2, dy: 8, scale: 0.86 },
  Ebersheim: { scale: 0.62, dy: 10 },
  Neustadt: { dx: 16, dy: -5, scale: 1.12, lx: 14 },
};

/**
 * Beiwerk: wenige kleine Zeichnungen je Stadtteil – [Art, Breite auf dem Plan]. Den Platz sucht das Modell selbst:
 * die Mitte der größten freien Stelle des Blocks, mit Abstand zu Rand, Bauwerk und Schrift.
 * haus-1 Dorfhäuser · haus-2 Wohnblöcke · haus-3 Reihenhäuser · haus-4 Einfamilienhäuser ·
 * flur-1 Reben · flur-2 Obstbäume · flur-3 Wald · flur-4 Gewächshaus
 */
const EXTRA: Record<string, [string, number][]> = {
  Mombach: [["haus-3", 27]],
  Neustadt: [["haus-2", 24]],
  Gonsenheim: [["flur-3", 34], ["flur-4", 22]],
  Oberstadt: [["haus-2", 24]],
  Bretzenheim: [["haus-4", 27], ["flur-2", 24]],
  Finthen: [["flur-2", 27], ["haus-1", 26]],
  Laubenheim: [["flur-1", 32], ["haus-1", 24]],
  Hechtsheim: [["flur-1", 32], ["haus-4", 27]],
  Lerchenberg: [["flur-3", 26]],
  Ebersheim: [["flur-1", 30], ["haus-1", 25]],
};
/**
 * Schiffe auf dem Rhein: Art, Länge auf dem Plan, Fahrspur (senkrecht versetzt, negativ = zum fernen Ufer hin),
 * Strecke als Anteil des Laufs, Dauer. Die Blöcke stehen höher als das Wasser und verdecken die Mainzer Hälfte des
 * Flusses; frei und gerade genug ist er nur zwischen etwa 46 % und 76 % seines Laufs – nur dort fahren die Schiffe,
 * und zwar in der fernen Hälfte. TILT dreht sie ein wenig in die Richtung dieser Strecke.
 */
export const SHIPS = [
  { kind: "schiff-1", w: 27, lane: -25, from: 0.76, to: 0.46, rest: 0.53, seconds: 110 },
  { kind: "schiff-2", w: 44, lane: -15, from: 0.46, to: 0.76, rest: 0.66, seconds: 160 },
];
export const TILT = -3;
/** Wie weit vor einer Kante ein anderer Stadtteil sie noch verdecken kann: höchster Block samt Anheben, mit Rand */
const REACH = 38;

/**
 * Straßenschilder am Mast in Mainzer Art: oben ein Schild mit dem Namen des Stadtteils, darunter eines mit dem
 * Versorgungsgrad, beide blau und bei allen Stadtteilen auf derselben Seite des Mastes (side: −1 links, 1 rechts) –
 * weiße Schrift mit feiner weißer Randlinie auf Emaille, in einem schmalen verzinkten Rahmen, hoch oben an einem
 * schlanken Mast. Maße auf dem Plan: Schriftgröße, Innenabstand der Schrift, Höhe eines Schilds samt Rahmen,
 * Rahmenstärke, Mastbreite, Abstand zwischen Mast und Rahmen, Höhe des Mastes, Abstand der beiden Schilder; edge ist
 * der kleinste Abstand des Mastfußes zum Rand des Blocks. Ein Name, dessen Schild länger als long würde, steht in zwei
 * Zeilen im Abstand pitch; Schild und Mast werden dafür höher. Wird die Karte klein gezeigt (Handy, Tablet), wachsen
 * die Schilder um ihre Aufhängung oben am Mast, damit die Schrift lesbar bleibt – höchstens um grow; der Mast bleibt,
 * wie er ist. Platz dafür hält schon die Suche nach dem Standort frei.
 */
export const SIGN = { size: 9.5, pad: 3.3, height: 13, frame: 0.7, pole: 1.4, gap: 0.3, mast: 68, step: 2, edge: 5, long: 70, pitch: 10, grow: 1.4, side: -1 as -1 | 1 };
/**
 * Zeichenbreiten von Big Shoulders (Gewicht 500) in em, im Browser bei Schriftgröße 9,5 gemessen – die Schrift passt
 * ihre Form der Größe an und läuft klein etwas breiter. Daraus ergibt sich die Länge der Schilder.
 */
const GLYPH: Record<string, number> = {
  a: 0.433, b: 0.453, c: 0.424, d: 0.453, e: 0.422, f: 0.31, g: 0.453, h: 0.462, i: 0.211, j: 0.213, k: 0.408,
  l: 0.211, m: 0.691, n: 0.462, o: 0.437, p: 0.453, q: 0.453, r: 0.318, s: 0.401, t: 0.307, u: 0.46, v: 0.395,
  w: 0.659, x: 0.375, y: 0.404, z: 0.359, ä: 0.433, ö: 0.437, ü: 0.46, ß: 0.44, A: 0.435, B: 0.446, C: 0.455,
  D: 0.458, E: 0.388, F: 0.384, G: 0.455, H: 0.464, I: 0.22, J: 0.417, K: 0.442, L: 0.361, M: 0.722, N: 0.547,
  O: 0.46, P: 0.433, Q: 0.46, R: 0.444, S: 0.442, T: 0.375, U: 0.458, V: 0.444, W: 0.729, X: 0.413, Y: 0.404,
  Z: 0.363, Ä: 0.435, Ö: 0.46, Ü: 0.458, "0": 0.455, "1": 0.256, "2": 0.44, "3": 0.44, "4": 0.451, "5": 0.451,
  "6": 0.451, "7": 0.397, "8": 0.446, "9": 0.451, "/": 0.386, "-": 0.399, ",": 0.235, "%": 0.606, " ": 0.211,
};

export type Point = [number, number];
export type Thing = { x: number; y: number; w: number; h: number; kind: string };
/**
 * Eine Wand: [k, Seite, davor, …]. Sie steht auf der Kante von ring[k − 1] nach ring[k], deren Außenseite zum
 * Betrachter zeigt; Seite 0/1/2 nach Richtung (hell, mittel, dunkel). „davor“ ist der Stadtteil jenseits der Kante
 * (−1: freies Papier). Danach folgen Paare [Stadtteil, Abstand] für weitere Stadtteile, die so nah davor liegen, dass
 * sie einen Teil der Wand verdecken könnten.
 */
export type Wall = number[];
/** Straßenschild eines Stadtteils: Fuß des Mastes (Planmaß), Länge der beiden Schilder samt Rahmen, Zeilen des Namens */
export type Sign = { x: number; y: number; name: number; rate: number; lines: string[] };
/** Rechteck [x, y, Breite, Höhe] */
type Box = [number, number, number, number];
export type Block = { name: string; ring: Point[]; walls: Wall[]; mark: { x: number; y: number; w: number; h: number }; sign: Sign; trees: Thing[] };
export type River = { band: string; bank: string; flow: string[]; ships: Point[]; from: Point; to: Point };
/** ends: die beiden äußersten Ecken der ganzen Stadt (links, rechts) mit ihrem Stadtteil – dort steht eine Kantenlinie */
export type Model = { blocks: Block[]; river: River | null; north: Point; ends: [number, Point][] };

const round = (value: number) => Math.round(value * 100) / 100;
const fix = (value: number) => value.toFixed(1);

const districtByName = new Map(dashboard.districts.map((district) => [district.name, district]));
const METRICS: Metric[] = ["total", "u2", "ue2"];
/** Versorgungsgrad eines Stadtteils im gewählten Planungsjahr (Index) für Gesamt, U2 oder Ü2 */
export function rateOf(name: string, yearIndex: number, metric: Metric) {
  const district = districtByName.get(name);
  return district ? supplyAt(district, yearIndex)[metric] : 100;
}

/** Länge eines Straßenschilds samt Rahmen für seinen Text */
const plate = (text: string) => [...text].reduce((sum, char) => sum + (GLYPH[char] ?? 0.47), 0) * SIGN.size + 2 * (SIGN.pad + SIGN.frame);
/** Zeilen auf dem Namensschild: Ein langer Name bricht nach „/“ oder „-“ um, sonst am Leerzeichen nahe der Mitte */
function nameLines(name: string) {
  if (plate(name) <= SIGN.long) return [name];
  const mark = Math.max(name.indexOf("/"), name.indexOf("-"));
  if (mark > 0) return [name.slice(0, mark + 1), name.slice(mark + 1)];
  const spaces = [...name].flatMap((char, index) => (char === " " ? [index] : []));
  if (!spaces.length) return [name];
  const cut = spaces.reduce((best, index) => (Math.abs(index - name.length / 2) < Math.abs(best - name.length / 2) ? index : best));
  return [name.slice(0, cut), name.slice(cut + 1)];
}
/** Mast und Schilder relativ zum Fuß des Mastes; nach oben ist y negativ. Die Schilder hängen oben am Mast. */
export function signParts(sign: Pick<Sign, "name" | "rate" | "lines">) {
  const { pole, gap, height, step, pitch, side } = SIGN;
  const tall = height + pitch * (sign.lines.length - 1);
  const mast = SIGN.mast + tall - height;
  const top = -mast + 1.2;
  const at = (length: number) => (side < 0 ? -pole / 2 - gap - length : pole / 2 + gap);
  const parts: Record<"pole" | "name" | "rate", Box> = {
    pole: [-pole / 2, -mast, pole, mast],
    name: [at(sign.name), top, sign.name, tall],
    rate: [at(sign.rate), top + tall + step, sign.rate, height],
  };
  return parts;
}
export const at = (point: Point) => `${fix(point[0])},${fix(point[1])}`;
export const line = (points: Point[]) => points.map((point, index) => `${index ? "L" : "M"}${at(point)}`).join("");
export const heightFor = (rate: number) => Math.max(10, Math.min(27, LEVEL + (rate - 100) * PER_POINT));

/** Abstand eines Punkts zu einem Rechteck (0, wenn er darin liegt) und zum Rand eines Rings */
const toRect = (point: Point, x: number, y: number, w: number, h: number) => Math.hypot(Math.max(x - point[0], 0, point[0] - x - w), Math.max(y - point[1], 0, point[1] - y - h));
function toRing(point: Point, ring: Point[]) {
  let best = Infinity;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const a = ring[previous];
    const b = ring[index];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const along = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(point[0] - a[0] - dx * along, point[1] - a[1] - dy * along));
  }
  return best;
}

function inside(point: Point, ring: Point[]) {
  let hit = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const a = ring[index];
    const b = ring[previous];
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/** Punkte, mit denen eine Zeichnung den Boden berührt (auf dem Plan) */
function feet(thing: Thing): Point[] {
  const [width, , segments] = SIZES[thing.kind] ?? [1, 1, []];
  const scale = thing.w / width;
  return (segments ?? []).flat().map(([x, y]): Point => [thing.x + x * scale, thing.y + y * scale]);
}
/** Steht die Zeichnung ganz auf dem Block? Geprüft wird jede Stelle der Standlinie, mit etwas Abstand zum Rand. */
const stands = (thing: Thing, ring: Point[]) => feet(thing).every((point) => inside(point, ring) && inside([point[0], point[1] + 2.5], ring) && inside([point[0] + 2.5, point[1]], ring) && inside([point[0] - 2.5, point[1]], ring));

/**
 * Standlinie und Schlagschatten einer Zeichnung: Der Schatten beginnt genau an ihrer Unterkante und fällt nach rechts –
 * so steht sie auf dem Block, statt darüber zu schweben.
 */
export function stand(thing: Thing) {
  const [width, , segments] = SIZES[thing.kind] ?? [1, 1, []];
  const scale = thing.w / width;
  const reach = Math.min(6.5, Math.max(2, thing.w * 0.085));
  let foot = "";
  let shade = "";
  for (const segment of segments ?? []) {
    const points = segment.map(([x, y]): Point => [thing.x + x * scale, thing.y + y * scale]);
    foot += line(points);
    shade += `${line(points)}${[...points].reverse().map((point) => `L${at([point[0] + reach, point[1] + reach * 0.36])}`).join("")}Z`;
  }
  return { foot, shade };
}

/** Baum mit dem Fuß auf einem Punkt; Art und Größe wechseln nach einer festen Zahl, nicht nach Zufall */
function treeAt(foot: Point, seed: number): Thing | null {
  if (!TREES.length) return null;
  const kind = TREES[seed % TREES.length];
  const [width, height] = SIZES[kind];
  const tallest = Math.max(...TREES.map((key) => SIZES[key][1]));
  const h = (TREE.height * height) / tallest * (0.86 + ((seed * 7) % 5) * 0.06);
  const w = (h * width) / height;
  return { x: foot[0] - w / 2, y: foot[1] - h, w, h, kind };
}

/** Gleitender Mittelwert über eine Punktfolge – glättet das gezackte Ufer zu einer ruhigen Linie */
function smooth(points: Point[], reach: number) {
  return points.map((_, index) => {
    const from = Math.max(0, index - reach);
    const to = Math.min(points.length - 1, index + reach);
    let x = 0;
    let y = 0;
    for (let cursor = from; cursor <= to; cursor += 1) { x += points[cursor][0]; y += points[cursor][1]; }
    return [x / (to - from + 1), y / (to - from + 1)] as Point;
  });
}

export function build(collection: Boundaries): Model {
  const turn = (TURN * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const mid = (collection.bbox ?? [8.14, 49.89, 8.35, 50.04]) as number[];
  const lat0 = ((mid[1] + mid[3]) / 2) * (Math.PI / 180);
  const flat = ([lng, lat]: number[]): Point => {
    const x = lng * Math.cos(lat0);
    const y = -lat;
    return [x * cos - y * sin, (x * sin + y * cos) * DEPTH];
  };
  const rings = collection.features.map((feature) => {
    const geometry = feature.geometry;
    const outer = geometry.type === "Polygon" ? geometry.coordinates[0] : geometry.type === "MultiPolygon" ? [...geometry.coordinates].sort((first, second) => second[0].length - first[0].length)[0][0] : [];
    return { name: String(feature.properties?.name ?? ""), points: (outer as number[][]).map(flat) };
  });
  const all = rings.flatMap((ring) => ring.points);
  const minX = Math.min(...all.map((point) => point[0]));
  const maxX = Math.max(...all.map((point) => point[0]));
  const minY = Math.min(...all.map((point) => point[1]));
  const maxY = Math.max(...all.map((point) => point[1]));
  const scale = Math.min((BOX.right - BOX.left) / (maxX - minX), (BOX.bottom - BOX.top) / (maxY - minY));
  const ox = (BOX.left + BOX.right) / 2 - ((maxX - minX) * scale) / 2;
  const oy = BOX.bottom - (maxY - minY) * scale;
  // Die Grenzdatei endet jeden Ring mit seinem Anfangspunkt; hier ist jeder Ring ohne diese Wiederholung geschlossen
  const placed = rings.map(({ name, points }) => {
    const ring = points.map(([x, y]): Point => [round(ox + (x - minX) * scale), round(oy + (y - minY) * scale)]);
    const last = ring[ring.length - 1];
    if (ring.length > 1 && last[0] === ring[0][0] && last[1] === ring[0][1]) ring.pop();
    return { name, ring };
  });
  const northTip = flat([mid[0], mid[1] + 0.01]);
  const northFoot = flat([mid[0], mid[1]]);
  const northLength = Math.hypot(northTip[0] - northFoot[0], northTip[1] - northFoot[1]) || 1;

  const shore: Point[] = [];
  const banks: { name: string; at: Point; foot: Point }[] = [];
  const drafts = placed.map(({ name, ring }) => {
    let area = 0;
    let cx = 0;
    let cy = 0;
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
      const cross = ring[previous][0] * ring[index][1] - ring[index][0] * ring[previous][1];
      area += cross;
      cx += (ring[previous][0] + ring[index][0]) * cross;
      cy += (ring[previous][1] + ring[index][1]) * cross;
    }
    cx /= 3 * area;
    cy /= 3 * area;
    // Ufer: Außenkanten (kein Nachbar dahinter), die nach Norden oder Osten zeigen
    if (RHINE.has(name)) {
      for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
        const a = ring[previous];
        const b = ring[index];
        const nx = area > 0 ? b[1] - a[1] : a[1] - b[1];
        const ny = area > 0 ? a[0] - b[0] : b[0] - a[0];
        const length = Math.hypot(nx, ny) || 1;
        if ((nx / length) * 0.6 - (ny / length) * 0.8 <= 0.18) continue;
        const out: Point = [(a[0] + b[0]) / 2 + (nx / length) * 4, (a[1] + b[1]) / 2 + (ny / length) * 4];
        if (placed.some((other) => other.name !== name && inside(out, other.ring))) continue;
        const at: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        shore.push(at);
        banks.push({ name, at, foot: [(a[0] + b[0]) / 2 - (nx / length) * TREE.inland, (a[1] + b[1]) / 2 - (ny / length) * TREE.inland] });
      }
    }
    const place = PLACE[name] ?? {};
    const kind = districtSlug(name);
    const [imageWidth, imageHeight] = SIZES[kind] ?? [1, 1];
    let w = Math.max(MARK.min, Math.min(MARK.max, Math.sqrt(Math.abs(area / 2)) * MARK.perRoot)) * (place.scale ?? 1);
    let h = (w * imageHeight) / imageWidth;
    let mx = cx + (place.dx ?? 0);
    let my = cy + (place.dy ?? 0);
    // Das Bauwerk muss ganz auf seinem Block stehen: von der gewünschten Lage aus die nächste passende Stelle
    // suchen; findet sich keine, wird es schrittweise kleiner
    const at0: Point = [mx, my];
    settle: for (let shrink = 0; shrink < 6; shrink += 1) {
      for (let radius = 0; radius <= 44; radius += 2) {
        for (let step = 0; step < (radius ? 24 : 1); step += 1) {
          const tx = at0[0] + Math.cos((step / 24) * Math.PI * 2) * radius;
          const ty = at0[1] + Math.sin((step / 24) * Math.PI * 2) * radius * 0.7;
          if (stands({ x: tx - w / 2, y: ty + w * MARK.foot * 0.5 - h, w, h, kind }, ring)) { mx = tx; my = ty; break settle; }
        }
      }
      w *= 0.93;
      h = (w * imageHeight) / imageWidth;
    }
    return {
      name, ring, area, cx, cy,
      // Die Mitte der Grundfläche des Bauwerks steht auf (mx, my)
      mark: { x: mx - w / 2, y: my + w * MARK.foot * 0.5 - h, w, h },
      // Wunschort des Straßenschilds: vor dem Bauwerk; den genauen Platz sucht das Schild weiter unten selbst
      want: [mx + (place.lx ?? 0), my + w * MARK.foot * 0.5 + 8 + (place.ly ?? 0)] as Point,
      sign: { x: mx, y: my + w * MARK.foot * 0.5 + 8, name: 0, rate: 0, lines: [] } as Sign,
      signBox: [mx - 40, my - 30, 80, 40] as [number, number, number, number],
      trees: [] as Thing[],
    };
  }).sort((first, second) => first.cy - second.cy);

  // Wände: Für jede Kante, die zum Betrachter zeigt, steht fest, welcher Stadtteil davor liegt und welche weiteren so
  // nah davor liegen, dass sie die Wand teilweise verdecken könnten. Die Höhen kommen erst beim Zeichnen dazu.
  const boxes = drafts.map(({ ring }) => [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))]);
  const owner = (point: Point, skip: number) => {
    for (let index = 0; index < drafts.length; index += 1) {
      const box = boxes[index];
      if (index === skip || point[0] < box[0] || point[0] > box[2] || point[1] < box[1] || point[1] > box[3]) continue;
      if (inside(point, drafts[index].ring)) return index;
    }
    return -1;
  };
  const walls = drafts.map(({ ring, area }, self) => {
    const list: Wall[] = [];
    for (let index = 0; index < ring.length; index += 1) {
      const a = ring[(index - 1 + ring.length) % ring.length];
      const b = ring[index];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const nx = area > 0 ? dy : -dy;
      const ny = area > 0 ? -dx : dx;
      if (ny <= 0.001) continue;
      const length = Math.hypot(nx, ny) || 1;
      const lean = nx / length;
      const front = owner([(a[0] + b[0]) / 2 + (nx / length) * 1.2, (a[1] + b[1]) / 2 + (ny / length) * 1.2], self);
      // Blickrichtung: Ein Punkt der Wand in Höhe z und ein Punkt d weiter vorn in Höhe z + d fallen zusammen
      const near = new Map<number, number>();
      for (const share of [0.12, 0.5, 0.88]) {
        const foot: Point = [a[0] + dx * share, a[1] + dy * share];
        for (let distance = 1; distance <= REACH; distance += 1) {
          const other = owner([foot[0], foot[1] + distance], self);
          if (other >= 0 && other !== front && (near.get(other) ?? Infinity) > distance) near.set(other, distance);
        }
      }
      list.push([index, lean < -0.38 ? 0 : lean > 0.38 ? 2 : 1, front, ...[...near].flatMap(([other, distance]) => [other, distance - 1])]);
    }
    return list;
  });

  // Straßenschilder: Der Mast steht auf dem Block, mit Abstand zum Rand. Mast und Schilder stehen vor keinem Bauwerk und
  // keinem Schlagschatten und hinter keinem fremden Bauwerk oder Schild – bei jeder Höhe, die die Blöcke in einem Jahr
  // und einer Altersgruppe haben. Am liebsten hängen die Schilder ganz über dem eigenen Block und nah am Bauwerk.
  const states = years.flatMap((_, yearIndex) => METRICS.map((metric) => drafts.map((block) => heightFor(rateOf(block.name, yearIndex, metric)))));
  // Was ein Bauwerk samt Schlagschatten verdeckt: je Spalte alles vom oberen Bildrand bis zur Standlinie, dazu der
  // Schatten rechts davon. Ohne Standlinie in einer Spalte gilt die Unterkante des Bildes.
  const shelters = drafts.map((block) => {
    const [width, , segments] = SIZES[districtSlug(block.name)] ?? [1, 1, []];
    const { x, y, w, h } = block.mark;
    const reach = Math.min(6.5, Math.max(2, w * 0.085));
    const lines = (segments ?? []).map((segment) => segment.map(([px, py]): Point => [x + (px * w) / width, y + (py * w) / width]));
    const footAt = (column: number) => {
      let lowest = -Infinity;
      for (const points of lines) {
        for (let index = 1; index < points.length; index += 1) {
          const a = points[index - 1];
          const b = points[index];
          if ((column - a[0]) * (column - b[0]) > 0) continue;
          lowest = Math.max(lowest, a[0] === b[0] ? Math.max(a[1], b[1]) : a[1] + ((b[1] - a[1]) * (column - a[0])) / (b[0] - a[0]));
        }
      }
      return lowest;
    };
    const left = Math.floor(x) - 2;
    const right = Math.ceil(x + w + reach) + 2;
    const depth = new Float64Array(right - left + 1);
    for (let column = left; column <= right; column += 1) {
      const probe = Math.min(Math.max(column, x), x + w + reach);
      const deepest = Math.max(footAt(probe), footAt(probe - reach) + reach * 0.36);
      depth[column - left] = Number.isFinite(deepest) ? deepest : probe <= x + w ? y + h : -Infinity;
    }
    return { left, right, top: y, bottom: y + h + reach * 0.36, depth };
  });
  // Liegt ein Punkt (Bild des Blocks, auf dem das Schild steht) im Bild eines Bauwerks, dessen Block um shift höher ist?
  const covered = (shelter: (typeof shelters)[number], point: Point, shift: number) => {
    const column = Math.round(point[0]);
    if (column < shelter.left || column > shelter.right) return false;
    const y = point[1] + shift;
    return y > shelter.top - 3 && y < shelter.depth[column - shelter.left] + 3;
  };
  const offsets: Point[] = [];
  for (let dy = -70; dy <= 150; dy += 2) for (let dx = -150; dx <= 150; dx += 2) offsets.push([dx, dy]);
  const cost = ([dx, dy]: Point) => Math.hypot(dx, dy * 1.4) + (dy < 0 ? 20 - dy : 0);
  offsets.sort((first, second) => cost(first) - cost(second));
  const hung: { block: number; boxes: Box[][] }[] = [];
  // Kleine Blöcke suchen zuerst, große haben mehr Auswahl
  const area = (ring: Point[]) => Math.abs(ring.reduce((sum, [x, y], index) => {
    const [nx, ny] = ring[(index + 1) % ring.length];
    return sum + x * ny - nx * y;
  }, 0)) / 2;
  const order = drafts.map((_, index) => index).sort((first, second) => area(drafts[first].ring) - area(drafts[second].ring));
  const frames = drafts.map(({ ring }) => [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))]);
  // Prüfpunkte auf Rechtecken, höchstens 4 Einheiten auseinander
  const probesOf = (boxes: Box[]) => boxes.flatMap(([x, y, w, h]) => {
    const columns = Math.max(1, Math.ceil(w / 4));
    const rows = Math.max(1, Math.ceil(h / 4));
    const list: Point[] = [];
    for (let row = 0; row <= rows; row += 1) for (let column = 0; column <= columns; column += 1) list.push([x + (w * column) / columns, y + (h * row) / rows]);
    return list;
  });
  for (const self of order) {
    const block = drafts[self];
    const texts = years.flatMap((_, yearIndex) => METRICS.map((metric) => pct(rateOf(block.name, yearIndex, metric))));
    const lines = nameLines(block.name);
    const size = { name: round(Math.max(...lines.map(plate))), rate: round(Math.max(...texts.map(plate))), lines };
    const { pole, name, rate } = signParts(size);
    const parts = [pole, name, rate];
    // Dasselbe, wie es auf kleinen Bildschirmen aussieht: die Schilder um ihre Aufhängung gewachsen, der Mast gleich
    const anchor = name[1];
    const grow = ([x, y, w, h]: Box): Box => [x * SIGN.grow, anchor + (y - anchor) * SIGN.grow, w * SIGN.grow, h * SIGN.grow];
    const grown = [pole, grow(name), grow(rate)];
    const probes = probesOf(parts);
    const big = probesOf(grown);
    const plates = probesOf([name, rate]);
    const left = Math.min(...grown.map((part) => part[0]));
    const right = Math.max(...grown.map((part) => part[0] + part[2]));
    const top = Math.min(...grown.map((part) => part[1]));
    const { ring } = block;
    const shifts = drafts.map((_, other) => (other === self ? [0] : [...new Set(states.map((heights) => heights[other] - heights[self]))]));
    // Wie viele Prüfpunkte ein Bauwerk samt Schatten treffen, in normaler Größe vierfach, gewachsen einfach gezählt; ein
    // schon gesetztes Schild zählt viel mehr. Gezählt wird nur bis limit.
    const clash = (foot: Point, limit: number) => {
      let count = 0;
      const sets = [probes, big].map((list) => list.map(([px, py]): Point => [foot[0] + px, foot[1] + py]));
      for (let other = 0; other < drafts.length && count < limit; other += 1) {
        const shelter = shelters[other];
        if (foot[0] + right < shelter.left || foot[0] + left > shelter.right) continue;
        if (shifts[other].every((shift) => foot[1] + shift < shelter.top - 3 || foot[1] + top + shift > shelter.bottom + 3)) continue;
        sets.forEach((points, index) => {
          for (const point of points) if (shifts[other].some((shift) => covered(shelter, point, shift))) count += index ? 1 : 4;
        });
      }
      for (const { block: other, boxes } of hung) {
        if (count >= limit) break;
        [parts, grown].forEach((list, index) => {
          for (const [x, y, w, h] of list) {
            if (boxes[index].some(([ox, oy, ow, oh]) => foot[0] + x < ox + ow + 3 && foot[0] + x + w > ox - 3 && shifts[other].some((shift) => foot[1] + y + shift < oy + oh + 3 && foot[1] + y + h + shift > oy - 3))) count += index ? 25 : 100;
          }
        });
      }
      return count;
    };
    // Wo die Schilder hängen: Anteil über dem eigenen Block und über einem fremden – dort gehörten sie scheinbar zu dessen
    // Bauwerk. Über Rhein und Papier zu hängen ist kein Fehler.
    const hangs = (foot: Point) => {
      let own = 0;
      let alien = 0;
      for (const [px, py] of plates) {
        const point: Point = [foot[0] + px, foot[1] + py];
        if (inside(point, ring)) own += 1;
        else if (drafts.some((other, index) => index !== self && point[0] >= frames[index][0] && point[0] <= frames[index][2] && point[1] >= frames[index][1] && point[1] <= frames[index][3] && inside(point, other.ring))) alien += 1;
      }
      return { own: own / plates.length, alien: alien / plates.length };
    };
    // Bewertung: Weg vom Wunschort, Schilder nicht über dem eigenen Block (wenig) oder über einem fremden (so teuer wie
    // ein Treffer); jeder Treffer kostet 250
    let best: { score: number; bad: number; foot: Point } | null = null;
    for (const edge of [SIGN.edge, 2]) {
      for (const offset of offsets) {
        const base = cost(offset);
        if (best && base >= best.score) break;
        const foot: Point = [block.want[0] + offset[0], block.want[1] + offset[1]];
        if (!inside(foot, ring) || toRing(foot, ring) < edge) continue;
        const bad = clash(foot, best ? Math.ceil((best.score - base) / 250) : 1e6);
        if (best && base + bad * 250 >= best.score) continue;
        const { own, alien } = hangs(foot);
        const score = base + bad * 250 + (1 - own) * 40 + alien * 250;
        if (!best || score < best.score) best = { score, bad, foot };
      }
      if (best && best.bad === 0) break;
    }
    if (!best || best.bad > 0) console.warn(`Stadtmodell: kein freier Platz für das Straßenschild von ${block.name} (${best?.bad ?? "–"})`);
    const foot = best?.foot ?? block.want;
    block.sign = { x: round(foot[0]), y: round(foot[1]), ...size };
    block.signBox = [foot[0] + left, foot[1] + top, right - left, -top];
    const place = (list: Box[]) => list.map(([x, y, w, h]): Box => [foot[0] + x, foot[1] + y, w, h]);
    hung.push({ block: self, boxes: [place(parts), place(grown)] });
  }

  // Rhein: Uferpunkte von Westen her zu einer Linie reihen, glätten und nach außen versetzen
  let river: River | null = null;
  if (shore.length > 8) {
    const centre: Point = [drafts.reduce((sum, block) => sum + block.cx, 0) / drafts.length, drafts.reduce((sum, block) => sum + block.cy, 0) / drafts.length];
    // Kette: beim westlichsten Punkt beginnen, immer den nächsten freien nehmen; ein weiter Sprung beendet das Ufer
    const rest = [...shore];
    const chain: Point[] = [rest.splice(rest.reduce((best, point, index) => (point[0] < rest[best][0] ? index : best), 0), 1)[0]];
    while (rest.length) {
      const last = chain[chain.length - 1];
      let next = 0;
      let reach = Infinity;
      rest.forEach((point, index) => { const gap = Math.hypot(point[0] - last[0], point[1] - last[1]); if (gap < reach) { reach = gap; next = index; } });
      if (reach > 70) break;
      chain.push(rest.splice(next, 1)[0]);
    }
    const ordered = smooth(chain, 9);
    // Bäume am diesseitigen Ufer: in lockerem Abstand, nie vor einem Bauwerk oder einer Beschriftung
    const free = (tree: Thing) => drafts.every((block) => {
      const { x, y, w, h } = block.mark;
      const overMark = tree.x < x + w + 5 && tree.x + tree.w > x - 5 && tree.y < y + h + 4 && tree.y + tree.h > y - 4;
      const [sx, sy, sw, sh] = block.signBox;
      const overSign = tree.x < sx + sw + 4 && tree.x + tree.w > sx - 4 && tree.y < sy + sh + 3 && tree.y + tree.h > sy - 3;
      return !overMark && !overSign;
    });
    const planted: Point[] = [];
    banks.filter((bank) => chain.includes(bank.at)).sort((first, second) => first.foot[0] - second.foot[0]).forEach(({ name, foot }, index) => {
      const block = drafts.find((item) => item.name === name);
      if (!block || !inside(foot, block.ring) || planted.some((other) => Math.hypot(other[0] - foot[0], other[1] - foot[1]) < TREE.gap)) return;
      const tree = treeAt(foot, index);
      if (!tree || !free(tree) || !stands(tree, block.ring)) return;
      planted.push(foot);
      block.trees.push(tree);
    });
    drafts.forEach((block) => block.trees.sort((first, second) => first.y + first.h - (second.y + second.h)));

    const offset = (distance: number) => {
      const moved = ordered.map((point, index): Point => {
        const before = ordered[Math.max(0, index - 3)];
        const after = ordered[Math.min(ordered.length - 1, index + 3)];
        let nx = after[1] - before[1];
        let ny = -(after[0] - before[0]);
        const length = Math.hypot(nx, ny) || 1;
        // nach außen: weg von der Stadtmitte
        if (nx * (point[0] - centre[0]) + ny * (point[1] - centre[1]) < 0) { nx = -nx; ny = -ny; }
        return [point[0] + (nx / length) * distance, point[1] + (ny / length) * distance];
      });
      const calm = smooth(moved, 6);
      // an beiden Enden in Laufrichtung verlängern, damit der Fluss auslaufen kann
      const head = calm[0];
      const neck = calm[Math.min(8, calm.length - 1)];
      const tail = calm[calm.length - 1];
      const hip = calm[Math.max(0, calm.length - 9)];
      const stretch = (from: Point, to: Point, by: number): Point => {
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
        return [to[0] + ((to[0] - from[0]) / length) * by, to[1] + ((to[1] - from[1]) / length) * by];
      };
      return [stretch(neck, head, 120), ...calm, stretch(hip, tail, 120)];
    };
    const middle = offset(RIVER / 2 + 2);
    // Ruhelage der Schiffe: ein Punkt auf der Flussmitte
    const ships = SHIPS.map((ship): Point => middle[Math.round(ship.rest * (middle.length - 1))].map(round) as Point);
    const from = middle[0].map(round) as Point;
    const to = middle[middle.length - 1].map(round) as Point;
    river = { band: line(middle), bank: line(offset(RIVER + 2)), flow: [line(offset(RIVER * 0.3 + 2)), line(offset(RIVER * 0.72 + 2))], ships, from, to };
  }

  // Beiwerk: je Zeichnung die freieste Stelle des Blocks suchen
  const taken: [number, number, number, number][] = drafts.flatMap((block) => [
    [block.mark.x, block.mark.y, block.mark.w, block.mark.h] as [number, number, number, number],
    block.signBox,
    ...block.trees.map((tree): [number, number, number, number] => [tree.x, tree.y, tree.w, tree.h]),
  ]);
  for (const block of drafts) {
    const xs = block.ring.map((point) => point[0]);
    const ys = block.ring.map((point) => point[1]);
    for (const [kind, width] of EXTRA[block.name] ?? []) {
      const size = SIZES[kind];
      if (!size) continue;
      const height = (width * size[1]) / size[0];
      let best: { score: number; thing: Thing } | null = null;
      for (let y = Math.min(...ys); y <= Math.max(...ys); y += 6) {
        for (let x = Math.min(...xs); x <= Math.max(...xs); x += 6) {
          const foot: Point = [x, y];
          if (!inside(foot, block.ring)) continue;
          const edge = toRing(foot, block.ring);
          if (edge < width * 0.62) continue;
          const thing: Thing = { x: x - width / 2, y: y + width * MARK.foot * 0.5 - height, w: width, h: height, kind };
          if (!stands(thing, block.ring)) continue;
          if (taken.some(([ox2, oy2, ow, oh]) => thing.x < ox2 + ow + 4 && thing.x + thing.w > ox2 - 4 && thing.y < oy2 + oh + 4 && thing.y + thing.h > oy2 - 4)) continue;
          const score = Math.min(edge * 1.2, ...taken.map(([ox2, oy2, ow, oh]) => toRect(foot, ox2, oy2, ow, oh)));
          if (!best || score > best.score) best = { score, thing };
        }
      }
      if (!best || best.score < width * 0.7) continue;
      block.trees.push(best.thing);
      taken.push([best.thing.x, best.thing.y, best.thing.w, best.thing.h]);
    }
  }

  // Die äußersten Ecken der Stadt bekommen eine senkrechte Kantenlinie, wie die Ecken eines Modells
  const corners = drafts.flatMap(({ ring }, index) => ring.map((point) => ({ index, point })));
  const leftmost = corners.reduce((best, item) => (item.point[0] < best.point[0] ? item : best), corners[0]);
  const rightmost = corners.reduce((best, item) => (item.point[0] > best.point[0] ? item : best), corners[0]);

  const thing = (item: Thing): Thing => ({ x: round(item.x), y: round(item.y), w: round(item.w), h: round(item.h), kind: item.kind });
  return {
    blocks: drafts.map((block, index) => ({
      name: block.name,
      ring: block.ring,
      walls: walls[index],
      mark: { x: round(block.mark.x), y: round(block.mark.y), w: round(block.mark.w), h: round(block.mark.h) },
      sign: block.sign,
      trees: block.trees.map(thing),
    })),
    river,
    north: [round((northTip[0] - northFoot[0]) / northLength), round((northTip[1] - northFoot[1]) / northLength)],
    ends: [[leftmost.index, leftmost.point], [rightmost.index, rightmost.point]],
  };
}

type Piece = { block: number; side: number; k: number; za: number; zt: number; crease: boolean; ax: number; ay: number; bx: number; by: number; layer: number };

/** Überdecken sich zwei Wandstücke auf dem Bild? (Sie stehen senkrecht; geprüft an drei Stellen ihres gemeinsamen Abschnitts) */
function overlaps(first: Piece, second: Piece) {
  const low = Math.max(Math.min(first.ax, first.bx), Math.min(second.ax, second.bx));
  const high = Math.min(Math.max(first.ax, first.bx), Math.max(second.ax, second.bx));
  if (high - low < 0.3) return false;
  const yAt = (piece: Piece, x: number) => piece.ay + (piece.by - piece.ay) * ((x - piece.ax) / (piece.bx - piece.ax || 1));
  for (const x of [low + 0.1, (low + high) / 2, high - 0.1]) {
    const one = yAt(first, x);
    const two = yAt(second, x);
    if (Math.min(one - first.za, two - second.za) - Math.max(one - first.zt, two - second.zt) > 0.3) return true;
  }
  return false;
}

/**
 * Die Blöcke als SVG-Markup für die gegebenen Höhen – mit derselben Verdeckung wie in einem 3D-Programm.
 *
 * Die Stadt ist ein Höhenfeld: Jeder Stadtteil ist flach und gleich hoch. Gezeichnet wird von unten nach oben, Höhe
 * für Höhe: zuerst die Wände, die bis zu dieser Höhe reichen (von hinten nach vorn), dann die Deckflächen auf dieser
 * Höhe. Eine Wand steht nur dort, wo ein Stadtteil höher ist als das, was vor ihm liegt, und reicht nur von dessen
 * Höhe bis zur eigenen – nie bis zum Boden. Liegt ein weiterer Stadtteil so nah davor, dass er ihr unteres Stück
 * verdeckt, wird die Wand an seiner Höhe geteilt. So ist die Reihenfolge an jeder Stelle richtig, auch wenn Stadtteile
 * ineinandergreifen oder während einer Bewegung aneinander vorbeiwachsen.
 */
export function massMarkup(model: Model, heights: number[], tones: string[], active = -1) {
  const { blocks } = model;
  const pieces = new Map<number, Piece[]>();
  const level = (height: number) => Math.round(height * 100);
  blocks.forEach((block, index) => {
    const { ring } = block;
    const top = heights[index];
    for (const wall of block.walls) {
      const k = wall[0];
      const front = wall[2];
      const bottom = front >= 0 ? heights[front] : 0;
      if (top - bottom < 0.05) continue;
      const a = ring[(k - 1 + ring.length) % ring.length];
      const b = ring[k];
      const cuts: number[] = [];
      for (let cursor = 3; cursor < wall.length; cursor += 2) {
        const cut = heights[wall[cursor]];
        if (cut > bottom + wall[cursor + 1] && cut > bottom + 0.05 && cut < top - 0.05) cuts.push(cut);
      }
      cuts.sort((first, second) => first - second);
      let za = bottom;
      for (const zt of [...cuts, top]) {
        if (zt - za < 0.05) continue;
        const key = level(zt);
        const list = pieces.get(key) ?? [];
        list.push({ block: index, side: wall[1], k, za, zt, crease: za === bottom, ax: a[0], ay: a[1], bx: b[0], by: b[1], layer: 0 });
        pieces.set(key, list);
        za = zt;
      }
    }
  });
  const tops = new Map<number, number[]>();
  heights.forEach((height, index) => tops.set(level(height), [...(tops.get(level(height)) ?? []), index]));

  let markup = "";
  for (const key of [...new Set([...pieces.keys(), ...tops.keys()])].sort((first, second) => first - second)) {
    const list = (pieces.get(key) ?? []).sort((first, second) => first.ay + first.by - second.ay - second.by);
    // Schichten: Ein Stück kommt über jedes Stück, das es überdeckt und das weiter hinten steht
    const buckets = new Map<number, Piece[]>();
    let layers = 0;
    for (const piece of list) {
      const from = Math.floor(Math.min(piece.ax, piece.bx) / 12);
      const to = Math.floor(Math.max(piece.ax, piece.bx) / 12);
      for (let bucket = from; bucket <= to; bucket += 1) {
        for (const other of buckets.get(bucket) ?? []) if (other.layer >= piece.layer && overlaps(piece, other)) piece.layer = other.layer + 1;
      }
      for (let bucket = from; bucket <= to; bucket += 1) {
        const held = buckets.get(bucket);
        if (held) held.push(piece);
        else buckets.set(bucket, [piece]);
      }
      layers = Math.max(layers, piece.layer + 1);
    }
    for (let layer = 0; layer < layers; layer += 1) {
      const groups = new Map<number, Piece[]>();
      for (const piece of list) {
        if (piece.layer !== layer) continue;
        const held = groups.get(piece.block * 3 + piece.side);
        if (held) held.push(piece);
        else groups.set(piece.block * 3 + piece.side, [piece]);
      }
      let creases = "";
      for (const group of groups.values()) {
        group.sort((first, second) => first.k - second.k);
        const { block, side } = group[0];
        const ring = blocks[block].ring;
        let shape = "";
        let run: Piece[] = [];
        const close = () => {
          if (!run.length) return;
          const { za, zt } = run[0];
          const points: Point[] = [ring[(run[0].k - 1 + ring.length) % ring.length], ...run.map((piece) => ring[piece.k])];
          shape += `M${points.map((point) => `${fix(point[0])},${fix(point[1] - za)}`).join("L")}L${points.reverse().map((point) => `${fix(point[0])},${fix(point[1] - zt)}`).join("L")}Z`;
          run = [];
        };
        for (const piece of group) {
          const last = run[run.length - 1];
          if (last && (piece.k !== last.k + 1 || piece.za !== last.za || piece.zt !== last.zt)) close();
          run.push(piece);
          if (piece.crease) creases += `M${fix(piece.ax)},${fix(piece.ay - piece.za)}L${fix(piece.bx)},${fix(piece.by - piece.za)}`;
        }
        close();
        markup += `<path class="model-wall" data-block="${block}" data-side="${side}" style="--tone:${tones[block]}" d="${shape}"/>`;
      }
      if (creases) markup += `<path class="model-line" d="${creases}"/>`;
    }
    for (const index of tops.get(key) ?? []) {
      markup += `<use class="model-top" data-block="${index}"${index === active ? ' data-active="true"' : ""} href="#model-top-${index}" style="--tone:${tones[index]}" transform="translate(0 ${fix(-heights[index])})"/>`;
    }
  }
  for (const [index, point] of model.ends) markup += `<path class="model-line" d="M${at(point)}v${fix(-heights[index])}"/>`;
  return markup;
}
