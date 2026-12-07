"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import marks from "@/data/modell.json";
import { type Boundaries, loadDistrictBoundaries } from "@/lib/boundaries";
import { dashboard, districtPath, districtSlug, supplyAt } from "@/lib/data";
import { num, pct, signed } from "@/lib/format";
import { asset } from "@/lib/paths";
import { type Metric, METRIC_LABEL, supplyColor } from "@/lib/supply";
import "@/styles/city-model.css";

/** Zeichenfläche, Drehung des Plans (Grad) und Stauchung der Tiefe: Schrägsicht von Süden, ohne Fluchtpunkt */
const WIDTH = 1200;
const HEIGHT = 730;
const TURN = -14;
const DEPTH = 0.58;
const BOX = { left: 30, right: 1170, top: 80, bottom: 712 };
/** Höhe eines Blocks: 100 % Versorgung = LEVEL; je Prozentpunkt PER_POINT dazu oder weg – bewusst flach gehalten */
const LEVEL = 18;
const PER_POINT = 0.14;
const LIFT = 10;
/** Flussseite: Außenkanten dieser Stadtteile, die nach Norden oder Osten zeigen, liegen am Rhein */
const RHINE = new Set(["Mombach", "Neustadt", "Altstadt", "Weisenau", "Laubenheim"]);
const RIVER = 66;
/** Bauwerke: Breite auf dem Plan nach Größe des Stadtteils; die Grundfläche einer Schrägsicht ist 0,58 × Breite tief */
const MARK = { min: 70, max: 122, perRoot: 0.58, foot: 0.29 };
/** je Zeichnung: Breite, Höhe und Standlinie (Unterkante am Boden, in Bildpunkten der Datei) */
const SIZES = marks as unknown as Record<string, [number, number, number[][][]]>;
/** Bäume am Rhein: Zeichnungen aus derselben Hand wie die Bauwerke; Höhe auf dem Plan je nach Baum 17 bis 30 */
const TREES = Object.keys(SIZES).filter((key) => key.startsWith("baum-")).sort();
const TREE = { height: 30, gap: 46, inland: 11 };
/** Feinabstimmung je Stadtteil: Bauwerk und Schrift verschieben (Planmaß), Bauwerk größer oder kleiner */
const PLACE: Record<string, { dx?: number; dy?: number; scale?: number; lx?: number; ly?: number }> = {
  Mombach: { dx: 14, dy: -14 },
  Altstadt: { dx: 6, dy: -2 },
  "Hartenberg/Münchfeld": { dx: -15, dy: 5, scale: 0.92 },
  Gonsenheim: { dx: -10, dy: 14 },
  Oberstadt: { dx: -22, dy: 14 },
  Bretzenheim: { dx: -16, dy: -4 },
  Marienborn: { dx: 30, dy: -10, scale: 0.8 },
  Drais: { dx: -6 },
  Lerchenberg: { dx: -2, dy: 8, scale: 0.86, lx: -8 },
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
const SHIPS = [
  { kind: "schiff-1", w: 27, lane: -25, from: 0.76, to: 0.46, rest: 0.53, seconds: 110 },
  { kind: "schiff-2", w: 44, lane: -15, from: 0.46, to: 0.76, rest: 0.66, seconds: 160 },
];
const TILT = -3;

type Point = [number, number];
type Tree = { x: number; y: number; w: number; h: number; kind: string };
type Wall = { a: Point; b: Point; side: 0 | 1 | 2 };
type Block = {
  name: string; ring: Point[]; top: string; base: string; walls: Wall[]; ends: [Point, Point];
  cx: number; cy: number; mark: { x: number; y: number; w: number; h: number }; label: Point; trees: Tree[];
};
type Model = { blocks: Block[]; river: { band: string; bank: string; flow: string[]; ships: Point[]; from: Point; to: Point } | null; north: Point };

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

/** Punkte, mit denen eine Zeichnung den Boden berührt (auf dem Plan) */
function feet(thing: Tree): Point[] {
  const [width, , segments] = SIZES[thing.kind] ?? [1, 1, []];
  const scale = thing.w / width;
  return (segments ?? []).flat().map(([x, y]): Point => [thing.x + x * scale, thing.y + y * scale]);
}
/** Steht die Zeichnung ganz auf dem Block? Geprüft wird jede Stelle der Standlinie, mit etwas Abstand zum Rand. */
const stands = (thing: Tree, ring: Point[]) => feet(thing).every((point) => inside(point, ring) && inside([point[0], point[1] + 2.5], ring) && inside([point[0] + 2.5, point[1]], ring) && inside([point[0] - 2.5, point[1]], ring));

/**
 * Standlinie und Schlagschatten einer Zeichnung: Der Schatten beginnt genau an ihrer Unterkante und fällt nach rechts –
 * so steht sie auf dem Block, statt darüber zu schweben.
 */
function stand(thing: Tree) {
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
function treeAt(foot: Point, seed: number): Tree | null {
  if (!TREES.length) return null;
  const kind = TREES[seed % TREES.length];
  const [width, height] = SIZES[kind];
  const tallest = Math.max(...TREES.map((key) => SIZES[key][1]));
  const h = (TREE.height * height) / tallest * (0.86 + ((seed * 7) % 5) * 0.06);
  const w = (h * width) / height;
  return { x: foot[0] - w / 2, y: foot[1] - h, w, h, kind };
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

const districtByName = new Map(dashboard.districts.map((district) => [district.name, district]));
const heightFor = (rate: number) => Math.max(10, Math.min(27, LEVEL + (rate - 100) * PER_POINT));
const at = (point: Point) => `${point[0].toFixed(1)},${point[1].toFixed(1)}`;
const line = (points: Point[]) => points.map((point, index) => `${index ? "L" : "M"}${at(point)}`).join("");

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

function build(collection: Boundaries): Model {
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
  const placed = rings.map(({ name, points }) => ({ name, ring: points.map(([x, y]): Point => [ox + (x - minX) * scale, oy + (y - minY) * scale]) }));
  const northTip = flat([mid[0], mid[1] + 0.01]);
  const northFoot = flat([mid[0], mid[1]]);
  const northLength = Math.hypot(northTip[0] - northFoot[0], northTip[1] - northFoot[1]) || 1;

  const shore: Point[] = [];
  const banks: { name: string; at: Point; foot: Point }[] = [];
  const blocks = placed.map(({ name, ring }): Block => {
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
    // Wände: nur Kanten, deren Außenseite zum Betrachter (nach unten) zeigt; drei Helligkeiten nach Richtung
    const walls: Wall[] = [];
    let base = "";
    let open = false;
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
      const a = ring[previous];
      const b = ring[index];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const nx = area > 0 ? dy : -dy;
      const ny = area > 0 ? -dx : dx;
      const length = Math.hypot(nx, ny) || 1;
      // Ufer: Außenkante (kein Nachbar dahinter), die nach Norden oder Osten zeigt
      if (RHINE.has(name) && (nx / length) * 0.6 - (ny / length) * 0.8 > 0.18) {
        const out: Point = [(a[0] + b[0]) / 2 + (nx / length) * 4, (a[1] + b[1]) / 2 + (ny / length) * 4];
        if (!placed.some((other) => other.name !== name && inside(out, other.ring))) {
          const at: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          shore.push(at);
          banks.push({ name, at, foot: [(a[0] + b[0]) / 2 - (nx / length) * TREE.inland, (a[1] + b[1]) / 2 - (ny / length) * TREE.inland] });
        }
      }
      if (ny <= 0.001) { open = false; continue; }
      const lean = nx / length;
      walls.push({ a, b, side: lean < -0.38 ? 0 : lean > 0.38 ? 2 : 1 });
      base += `${open ? "L" : `M${at(a)}L`}${at(b)}`;
      open = true;
    }
    const leftEnd = ring.reduce((best, point) => (point[0] < best[0] ? point : best), ring[0]);
    const rightEnd = ring.reduce((best, point) => (point[0] > best[0] ? point : best), ring[0]);
    const place = PLACE[name] ?? {};
    const [imageWidth, imageHeight] = SIZES[districtSlug(name)] ?? [1, 1];
    let w = Math.max(MARK.min, Math.min(MARK.max, Math.sqrt(Math.abs(area / 2)) * MARK.perRoot)) * (place.scale ?? 1);
    let h = (w * imageHeight) / imageWidth;
    let mx = cx + (place.dx ?? 0);
    let my = cy + (place.dy ?? 0);
    // Das Bauwerk muss ganz auf seinem Block stehen: von der gewünschten Lage aus die nächste passende Stelle
    // suchen; findet sich keine, wird es schrittweise kleiner
    const kind = districtSlug(name);
    const at0: Point = [mx, my];
    settle: for (let shrink = 0; shrink < 6; shrink += 1) {
      for (let radius = 0; radius <= 44; radius += 2) {
        for (let turn = 0; turn < (radius ? 24 : 1); turn += 1) {
          const tx = at0[0] + Math.cos((turn / 24) * Math.PI * 2) * radius;
          const ty = at0[1] + Math.sin((turn / 24) * Math.PI * 2) * radius * 0.7;
          if (stands({ x: tx - w / 2, y: ty + w * MARK.foot * 0.5 - h, w, h, kind }, ring)) { mx = tx; my = ty; break settle; }
        }
      }
      w *= 0.93;
      h = (w * imageHeight) / imageWidth;
    }
    return {
      name, ring, walls, base, cx, cy,
      top: `${line(ring)}Z`,
      ends: [leftEnd, rightEnd],
      // Die Mitte der Grundfläche des Bauwerks steht auf (mx, my)
      mark: { x: mx - w / 2, y: my + w * MARK.foot * 0.5 - h, w, h },
      label: [mx + (place.lx ?? 0), my + w * MARK.foot * 0.5 + 13 + (place.ly ?? 0)],
      trees: [],
    };
  }).sort((first, second) => first.cy - second.cy);


  // Rhein: Uferpunkte von Westen her zu einer Linie reihen, glätten und nach außen versetzen
  let river: Model["river"] = null;
  if (shore.length > 8) {
    const centre: Point = [blocks.reduce((sum, block) => sum + block.cx, 0) / blocks.length, blocks.reduce((sum, block) => sum + block.cy, 0) / blocks.length];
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
    const free = (tree: Tree) => blocks.every((block) => {
      const { x, y, w, h } = block.mark;
      const overMark = tree.x < x + w + 5 && tree.x + tree.w > x - 5 && tree.y < y + h + 4 && tree.y + tree.h > y - 4;
      const overLabel = tree.x < block.label[0] + 44 && tree.x + tree.w > block.label[0] - 44 && tree.y < block.label[1] + 24 && tree.y + tree.h > block.label[1] - 12;
      return !overMark && !overLabel;
    });
    const planted: Point[] = [];
    banks.filter((bank) => chain.includes(bank.at)).sort((first, second) => first.foot[0] - second.foot[0]).forEach(({ name, foot }, index) => {
      const block = blocks.find((item) => item.name === name);
      if (!block || !inside(foot, block.ring) || planted.some((other) => Math.hypot(other[0] - foot[0], other[1] - foot[1]) < TREE.gap)) return;
      const tree = treeAt(foot, index);
      if (!tree || !free(tree) || !stands(tree, block.ring)) return;
      planted.push(foot);
      block.trees.push(tree);
    });
    blocks.forEach((block) => block.trees.sort((first, second) => first.y + first.h - (second.y + second.h)));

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
    const ships = SHIPS.map((ship): Point => middle[Math.round(ship.rest * (middle.length - 1))]);
    river = { band: line(middle), bank: line(offset(RIVER + 2)), flow: [line(offset(RIVER * 0.3 + 2)), line(offset(RIVER * 0.72 + 2))], ships, from: middle[0], to: middle[middle.length - 1] };
  }

  // Beiwerk: je Zeichnung die freieste Stelle des Blocks suchen
  const taken: [number, number, number, number][] = blocks.flatMap((block) => [
    [block.mark.x, block.mark.y, block.mark.w, block.mark.h] as [number, number, number, number],
    [block.label[0] - 46, block.label[1] - 13, 92, 40] as [number, number, number, number],
    ...block.trees.map((tree): [number, number, number, number] => [tree.x, tree.y, tree.w, tree.h]),
  ]);
  for (const block of blocks) {
    const xs = block.ring.map((point) => point[0]);
    const ys = block.ring.map((point) => point[1]);
    for (const [kind, width] of EXTRA[block.name] ?? []) {
      const size = SIZES[kind];
      if (!size) continue;
      const height = (width * size[1]) / size[0];
      let best: { score: number; thing: Tree } | null = null;
      for (let y = Math.min(...ys); y <= Math.max(...ys); y += 6) {
        for (let x = Math.min(...xs); x <= Math.max(...xs); x += 6) {
          const foot: Point = [x, y];
          if (!inside(foot, block.ring)) continue;
          const edge = toRing(foot, block.ring);
          if (edge < width * 0.62) continue;
          const thing: Tree = { x: x - width / 2, y: y + width * MARK.foot * 0.5 - height, w: width, h: height, kind };
          if (!stands(thing, block.ring)) continue;
          if (taken.some(([ox, oy, ow, oh]) => thing.x < ox + ow + 4 && thing.x + thing.w > ox - 4 && thing.y < oy + oh + 4 && thing.y + thing.h > oy - 4)) continue;
          const score = Math.min(edge * 1.2, ...taken.map(([ox, oy, ow, oh]) => toRect(foot, ox, oy, ow, oh)));
          if (!best || score > best.score) best = { score, thing };
        }
      }
      if (!best || best.score < width * 0.7) continue;
      block.trees.push(best.thing);
      taken.push([best.thing.x, best.thing.y, best.thing.w, best.thing.h]);
    }
  }

  return { blocks, river, north: [(northTip[0] - northFoot[0]) / northLength, (northTip[1] - northFoot[1]) / northLength] };
}

const wallPath = (walls: Wall[], side: number, height: number) => walls
  .filter((wall) => wall.side === side)
  .map(({ a, b }) => `M${at(a)}L${at(b)}L${b[0].toFixed(1)},${(b[1] - height).toFixed(1)}L${a[0].toFixed(1)},${(a[1] - height).toFixed(1)}Z`)
  .join("");

/**
 * Mainz als Planmodell: Jeder Stadtteil ist ein Block auf dem Plan. Seine Höhe zeigt den Versorgungsgrad des
 * gewählten Jahres, seine Farbe dasselbe in den Stufen der Karte; darauf steht das Bauwerk des Stadtteils,
 * gezeichnet in derselben Schrägsicht wie das Modell. Die Blöcke stehen ohne Skriptbewegung fertig da –
 * bewegt wird nur beim Jahreswechsel und unter dem Zeiger.
 */
export function CityModel({ yearIndex, metric }: { yearIndex: number; metric: Metric }) {
  const router = useRouter();
  const [collection, setCollection] = useState<Boundaries | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [sailing, setSailing] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const shown = useRef(new Map<string, number>());

  useEffect(() => {
    let cancelled = false;
    loadDistrictBoundaries().then((loaded) => { if (!cancelled) setCollection(loaded); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  // Die Schiffe fahren nur, wenn Bewegung erwünscht ist; sonst liegen sie still auf dem Fluss
  useEffect(() => { setSailing(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);

  const model = useMemo(() => (collection ? build(collection) : null), [collection]);
  const blocks = useMemo(() => model?.blocks ?? [], [model]);
  const targets = useMemo(() => new Map(blocks.map((block) => {
    const district = districtByName.get(block.name);
    return [block.name, district ? heightFor(supplyAt(district, yearIndex)[metric]) : LEVEL];
  })), [blocks, metric, yearIndex]);

  // Höhen setzen: Wände neu ziehen, Deckfläche, Bauwerk und Schrift verschieben. Beim ersten Mal sofort, danach gleitend.
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg || !blocks.length) return;
    const apply = (name: string, height: number) => {
      const key = CSS.escape(name);
      const block = blocks.find((item) => item.name === name);
      const group = svg.querySelector<SVGGElement>(`[data-block="${key}"]`);
      if (!group || !block) return;
      group.querySelectorAll<SVGPathElement>("[data-side]").forEach((path) => path.setAttribute("d", wallPath(block.walls, Number(path.dataset.side), height)));
      group.querySelector<SVGPathElement>("[data-ends]")?.setAttribute("d", block.ends.map((point) => `M${at(point)}v${(-height).toFixed(1)}`).join(""));
      svg.querySelectorAll<SVGGElement>(`[data-rise="${key}"]`).forEach((part) => part.setAttribute("transform", `translate(0 ${(-height).toFixed(2)})`));
      shown.current.set(name, height);
    };
    const from = new Map(blocks.map((block) => [block.name, shown.current.get(block.name) ?? -1]));
    const first = [...from.values()].every((value) => value < 0);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (first || calm) { targets.forEach((height, name) => apply(name, height)); return; }
    const start = performance.now();
    let frame = 0;
    const finish = () => { cancelAnimationFrame(frame); targets.forEach((height, name) => apply(name, height)); };
    const timer = window.setTimeout(finish, 900);
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 620);
      const eased = 1 - (1 - t) ** 3;
      targets.forEach((height, name) => apply(name, (from.get(name) ?? height) + (height - (from.get(name) ?? height)) * eased));
      if (t < 1) frame = requestAnimationFrame(step);
      else window.clearTimeout(timer);
    };
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [blocks, targets]);

  // Schmale Bildschirme: Das Modell ist breiter als das Fenster und beginnt in der Mitte, nicht am linken Rand
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (frame && blocks.length && frame.scrollWidth > frame.clientWidth) frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) * 0.42;
  }, [blocks.length]);

  // Alles, was auf den Blöcken steht, von hinten nach vorn: Bauwerke, Beiwerk und Bäume, je mit Standlinie und Schatten
  const standing = useMemo(() => blocks.flatMap((block, index) => [
    { block: block.name, index, main: true, thing: { ...block.mark, kind: districtSlug(block.name) } as Tree },
    ...block.trees.map((thing) => ({ block: block.name, index, main: false, thing })),
  ]).map((item) => ({ ...item, ...stand(item.thing) })).sort((first, second) => first.thing.y + first.thing.h - (second.thing.y + second.thing.h)), [blocks]);

  const tipBlock = hovered ? blocks.find((block) => block.name === hovered) : undefined;
  const tipDistrict = hovered ? districtByName.get(hovered) : undefined;
  const tip = tipDistrict ? supplyAt(tipDistrict, yearIndex) : null;
  const lift = (name: string, index: number) => ({ "--i": index, "--lift": `${hovered === name ? -LIFT : 0}px` }) as React.CSSProperties;
  const north = model?.north ?? [0, -1];

  return (
    <div className="model" ref={frameRef}>
      <svg aria-label={`Stadtmodell der 15 Mainzer Stadtteile mit Versorgungsgrad ${METRIC_LABEL[metric]}`} ref={svgRef} role="group" viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
        <defs>
          {model?.river && (
            <linearGradient gradientUnits="userSpaceOnUse" id="model-flow" x1={model.river.from[0]} x2={model.river.to[0]} y1={model.river.from[1]} y2={model.river.to[1]}>
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset="0.16" stopColor="#fff" />
              <stop offset="0.84" stopColor="#fff" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
          )}
          <mask id="model-fade" maskUnits="userSpaceOnUse" x="-200" y="-200" width={WIDTH + 400} height={HEIGHT + 400}>
            {model?.river && <path d={model.river.band} fill="none" stroke="url(#model-flow)" strokeLinecap="butt" strokeLinejoin="round" strokeWidth={RIVER * 3} />}
          </mask>
          <filter id="model-near" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.5" /></filter>
        </defs>
        {model?.river && (
          <g aria-hidden="true" className="model-river" mask="url(#model-fade)">
            <path className="model-water" d={model.river.band} strokeWidth={RIVER} />
            <path className="model-flow" d={model.river.flow[0]} />
            <path className="model-flow" d={model.river.flow[1]} strokeDashoffset="46" />
            <path className="model-bank" d={model.river.bank} />
{SHIPS.map((ship, index) => {
              const size = SIZES[ship.kind];
              if (!size) return null;
              const height = (ship.w * size[1]) / size[0];
              const rest = model.river?.ships[index] ?? [0, 0];
              return (
                <g className="model-ship" key={ship.kind} transform={sailing ? undefined : `translate(${at(rest)})`}>
                  <image height={height} href={asset(`/images/modell/${ship.kind}.webp`)} transform={`translate(0 ${ship.lane}) rotate(${TILT})`} width={ship.w} x={-ship.w / 2} y={-height / 2} />
                  {sailing && (
                    <>
                      <animateMotion calcMode="linear" dur={`${ship.seconds}s`} keyPoints={`${ship.from};${ship.to}`} keyTimes="0;1" repeatCount="indefinite"><mpath href="#model-course" /></animateMotion>
                      <animate attributeName="opacity" dur={`${ship.seconds}s`} keyTimes="0;0.07;0.93;1" repeatCount="indefinite" values="0;1;1;0" />
                    </>
                  )}
                </g>
              );
            })}
            <path d={model.river.band} fill="none" id="model-course" />
            <text className="model-rivername" dy="-5"><textPath href="#model-course" startOffset="56%">Rhein</textPath></text>
          </g>
        )}
        <g aria-hidden="true" className="model-ground">
          {blocks.map((block) => <path d={block.top} key={block.name} />)}
        </g>
        {blocks.map((block, index) => {
          const district = districtByName.get(block.name);
          if (!district) return null;
          const rate = supplyAt(district, yearIndex)[metric];
          return (
            <g
              aria-label={`${block.name}: Versorgungsgrad ${METRIC_LABEL[metric]} ${pct(rate)}. Details öffnen`}
              className="model-block"
              data-active={hovered === block.name}
              data-block={block.name}
              key={block.name}
              onBlur={() => setHovered(null)}
              onClick={() => router.push(districtPath(block.name))}
              onFocus={() => setHovered(block.name)}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); router.push(districtPath(block.name)); } }}
              onMouseEnter={() => setHovered(block.name)}
              onMouseLeave={() => setHovered(null)}
              role="link"
              style={{ "--tone": supplyColor(rate), ...lift(block.name, index) } as React.CSSProperties}
              tabIndex={0}
            >
              <g className="model-body">
                <path className="model-wall" data-side="0" />
                <path className="model-wall" data-side="1" />
                <path className="model-wall" data-side="2" />
                <path className="model-line" d={block.base} />
                <path className="model-line" data-ends="" />
                <g data-rise={block.name}>
                  <path className="model-top" d={block.top} />
                </g>
              </g>
            </g>
          );
        })}
        {/* Bauwerke und Beschriftung liegen über allen Blöcken, damit kein vorderer Block sie verdeckt */}
        <g aria-hidden="true">
          {standing.map((item, order) => (
            <g className="model-over" key={order} style={lift(item.block, item.index)}>
              <g data-rise={item.block}>
                <path className="model-shade" d={item.shade} filter="url(#model-near)" />
                <path className="model-foot" d={item.foot} />
                <image
                  className={item.main ? "model-mark" : "model-extra"}
                  height={item.thing.h}
                  href={asset(`/images/modell/${item.thing.kind}.webp`)}
                  preserveAspectRatio="xMidYMax meet"
                  width={item.thing.w}
                  x={item.thing.x}
                  y={item.thing.y}
                />
              </g>
            </g>
          ))}
        </g>
        <g aria-hidden="true">
          {blocks.map((block, index) => {
            const district = districtByName.get(block.name);
            if (!district) return null;
            const rate = supplyAt(district, yearIndex)[metric];
            const [first, second] = block.name.split("/");
            return (
              <g className="model-over" key={block.name} style={lift(block.name, index)}>
                <g data-rise={block.name}>
                  <text className="model-name" textAnchor="middle" x={block.label[0]} y={block.label[1]}>
                    {second ? <><tspan x={block.label[0]}>{first}/</tspan><tspan dy="11.5" x={block.label[0]}>{second}</tspan></> : first}
                  </text>
                  <text className="model-rate" textAnchor="middle" x={block.label[0]} y={block.label[1] + (second ? 25 : 13.5)}>{pct(rate)}</text>
                </g>
              </g>
            );
          })}
        </g>
        <g aria-hidden="true" className="model-north" transform={`translate(46 ${HEIGHT - 128})`}>
          <path d={`M${(-north[0] * 16).toFixed(1)},${(-north[1] * 16).toFixed(1)}L${(north[0] * 22).toFixed(1)},${(north[1] * 22).toFixed(1)}`} />
          <path d={`M${(north[0] * 22 - north[0] * 7 + north[1] * 3.4).toFixed(1)},${(north[1] * 22 - north[1] * 7 - north[0] * 3.4).toFixed(1)}L${(north[0] * 22).toFixed(1)},${(north[1] * 22).toFixed(1)}L${(north[0] * 22 - north[0] * 7 - north[1] * 3.4).toFixed(1)},${(north[1] * 22 - north[1] * 7 + north[0] * 3.4).toFixed(1)}`} />
          <text textAnchor="middle" x={north[0] * 34} y={north[1] * 34 + 3.5}>N</text>
        </g>
      </svg>
      {tipBlock && tipDistrict && tip && (
        <div className="model-tip" role="status" style={{ left: `${((tipBlock.mark.x + tipBlock.mark.w / 2) / WIDTH) * 100}%`, top: `${((tipBlock.mark.y - (shown.current.get(tipBlock.name) ?? LEVEL) - LIFT) / HEIGHT) * 100}%` }}>
          <strong>{tipDistrict.name}</strong>
          <dl>
            <div><dt>Versorgung gesamt</dt><dd className={tip.total < 100 ? "low" : "high"}>{pct(tip.total)}</dd></div>
            <div><dt>U2</dt><dd className={tip.u2 < 100 ? "low" : "high"}>{pct(tip.u2)}</dd></div>
            <div><dt>Ü2</dt><dd className={tip.ue2 < 100 ? "low" : "high"}>{pct(tip.ue2)}</dd></div>
            <div><dt>Plätze / Bedarf</dt><dd>{num(tip.places)} / {num(tip.demand)}</dd></div>
            <div><dt>Saldo</dt><dd>{signed(tip.balance)}</dd></div>
          </dl>
          <small>{tipDistrict.facilityCount} Einrichtungen · Klick öffnet den Stadtteil</small>
        </div>
      )}
    </div>
  );
}
