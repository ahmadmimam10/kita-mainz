// Zeichnet die Mainzer Grundschulbezirke nach der amtlichen Bekanntmachung nach und schreibt
// public/data/grundschulbezirke.geojson.
//
// Quelle der Grenzen: Landeshauptstadt Mainz, Schulamt – „Anmeldung der Schulneulinge“,
// Amtsblatt Nr. 01 vom 09.01.2026, Seiten 6–9. Dort ist jeder der 22 Bezirke beschrieben:
// 8 als ganzer Stadtteil (Hechtsheim nur südlich der A 60), 14 als Abfolge von Straßen,
// Bahnlinien und Gemarkungsgrenzen.
//
// Verfahren:
//  1. Straßen- und Schienennetz aus OpenStreetMap (Overpass, Zwischenspeicher .cache/osm-mainz.json).
//  2. Für jeden beschriebenen Bezirk sucht ein Wegfinder den kürzesten geschlossenen Umlauf, der die
//     genannten Straßen in der genannten Reihenfolge abfährt. Lücken zwischen zwei Straßen überbrückt
//     er auf dem übrigen Netz (teurer), Rhein- und Gemarkungsgrenzen laufen über Hilfspunkte außerhalb
//     der Stadt und werden anschließend an der Stadtgrenze abgeschnitten.
//  3. Die Umläufe werden zu einer lückenlosen Aufteilung der Stadtfläche zusammengesetzt; Stadtteil-
//     Bezirke haben Vorrang, Restflächen gehen an den Bezirk, den die Bekanntmachung dort nennt.
//  4. Prüfung gegen die 127 Kita-Zuordnungen und die 22 Schulstandorte, die aus dem amtlichen
//     Kartendienst der Stadt stammen (samt damals gemessenem Abstand zur Bezirksgrenze).
//
// Aufruf: node scripts/build-catchments.mjs [--debug]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import polygonClipping from "polygon-clipping";

const root = new URL("../", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const DEBUG = process.argv.includes("--debug");

const stadtteile = read("public/data/mainz-stadtteile.geojson");
const addresses = read("src/data/facility-addresses.json");
const catchments = read("src/data/facility-school-catchments.json");
const schools = read("src/data/school-locations.json");
const OUTSIDE = "Außerhalb Mainzer Grundschulbezirke";

// ---------------------------------------------------------------- Geometrie in Metern
const LAT0 = 49.98;
const LNG0 = 8.25;
const MX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const MY = 110540;
const toXY = ([lng, lat]) => [(lng - LNG0) * MX, (lat - LAT0) * MY];
const toLngLat = ([x, y]) => [Number((x / MX + LNG0).toFixed(6)), Number((y / MY + LAT0).toFixed(6))];
const P = (lat, lng) => toXY([lng, lat]);

function pointInRing(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > point[1]) !== (yj > point[1]) && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const pointInPolygon = (point, polygon) => pointInRing(point, polygon[0]) && !polygon.slice(1).some((hole) => pointInRing(point, hole));
const pointInMulti = (point, multi) => multi.some((polygon) => pointInPolygon(point, polygon));
const ringArea = (ring) => Math.abs(ring.reduce((sum, point, index) => {
  const next = ring[(index + 1) % ring.length];
  return sum + point[0] * next[1] - next[0] * point[1];
}, 0)) / 2;
const multiArea = (multi) => multi.reduce((sum, polygon) => sum + ringArea(polygon[0]) - polygon.slice(1).reduce((holes, ring) => holes + ringArea(ring), 0), 0);
function distanceToSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function distanceToMultiEdge(point, multi) {
  let best = Infinity;
  for (const polygon of multi) for (const ring of polygon) for (let i = 0; i < ring.length - 1; i += 1) best = Math.min(best, distanceToSegment(point, ring[i], ring[i + 1]));
  return best;
}
const round = (multi) => multi.map((polygon) => polygon.map((ring) => ring.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10])));
const clean = (multi) => round(multi).filter((polygon) => polygon[0].length >= 4 && ringArea(polygon[0]) > 1);
const union = (...parts) => { const list = parts.filter((part) => part.length); return list.length ? clean(polygonClipping.union(...list)) : []; };
const intersection = (a, b) => (a.length && b.length ? clean(polygonClipping.intersection(a, b)) : []);
const difference = (a, ...b) => { const list = b.filter((part) => part.length); return a.length ? (list.length ? clean(polygonClipping.difference(a, ...list)) : a) : []; };

// ---------------------------------------------------------------- Stadtteile
const area = Object.fromEntries(stadtteile.features.map((feature) => {
  const name = feature.properties.name === "Hartenberg-Münchfeld" ? "Hartenberg/Münchfeld" : feature.properties.name;
  const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  return [name, round(polygons.map((polygon) => polygon.map((ring) => ring.map(toXY))))];
}));
const CITY = union(...Object.values(area));
const cityBox = CITY.flat(2).reduce((box, [x, y]) => [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);

// ---------------------------------------------------------------- OpenStreetMap laden
const cacheFile = new URL(".cache/osm-mainz.json", root);
if (!existsSync(cacheFile)) {
  console.log("Lade Straßen- und Schienennetz aus OpenStreetMap …");
  const query = '[out:json][timeout:150];(way["highway"](49.885,8.13,50.045,8.36);way["railway"~"^(rail|light_rail)$"](49.885,8.13,50.045,8.36););out body;>;out skel qt;';
  const response = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "kita-bedarfsplan-karte/1.0" },
    body: `data=${encodeURIComponent(query)}`,
  });
  if (!response.ok) throw new Error(`Overpass antwortet mit ${response.status}. Bitte später erneut versuchen.`);
  mkdirSync(new URL(".cache/", root), { recursive: true });
  writeFileSync(cacheFile, await response.text());
}
const osm = JSON.parse(readFileSync(cacheFile, "utf8"));

// ---------------------------------------------------------------- Netz aufbauen
const MARGIN = 600;
const rawNode = new Map();
for (const element of osm.elements) if (element.type === "node") rawNode.set(element.id, toXY([element.lon, element.lat]));
const inBox = ([x, y]) => x > cityBox[0] - MARGIN && x < cityBox[2] + MARGIN && y > cityBox[1] - MARGIN && y < cityBox[3] + MARGIN;

const nodeIndex = new Map(); // OSM-Knoten → laufende Nummer
const nodeXY = [];
const adjacency = []; // je Knoten: [Nachbar, Länge, Namensnummer, Art, Kennung]
const nameId = new Map();
const nodesByName = new Map();
const KIND = { road: 0, rail: 1, link: 2, motorway: 3 };
const idOf = (name) => { if (!nameId.has(name)) nameId.set(name, nameId.size + 1); return nameId.get(name); };
function nodeNumber(id) {
  if (!nodeIndex.has(id)) { nodeIndex.set(id, nodeXY.length); nodeXY.push(rawNode.get(id)); adjacency.push([]); }
  return nodeIndex.get(id);
}
const SKIP_HIGHWAY = new Set(["proposed", "construction", "platform", "elevator", "corridor", "bus_stop", "rest_area", "services", "raceway"]);
let edgeCount = 0;
for (const way of osm.elements) {
  if (way.type !== "way" || !way.tags) continue;
  const rail = Boolean(way.tags.railway);
  if (!rail && SKIP_HIGHWAY.has(way.tags.highway)) continue;
  if (rail && (way.tags.service === "yard" || way.tags.service === "siding" || way.tags.service === "spur")) continue;
  const kind = rail ? KIND.rail : /^motorway/.test(way.tags.highway) ? KIND.motorway : KIND.road;
  const name = way.tags.name ? idOf(way.tags.name) : 0;
  const ref = way.tags.ref ? idOf(`ref:${way.tags.ref.split(";")[0].trim()}`) : 0;
  for (let i = 0; i < way.nodes.length - 1; i += 1) {
    const a = rawNode.get(way.nodes[i]);
    const b = rawNode.get(way.nodes[i + 1]);
    if (!a || !b || (!inBox(a) && !inBox(b))) continue;
    const from = nodeNumber(way.nodes[i]);
    const to = nodeNumber(way.nodes[i + 1]);
    const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
    adjacency[from].push([to, length, name, kind, ref]);
    adjacency[to].push([from, length, name, kind, ref]);
    edgeCount += 1;
    for (const key of [name, ref]) {
      if (!key) continue;
      if (!nodesByName.has(key)) nodesByName.set(key, new Set());
      nodesByName.get(key).add(from).add(to);
    }
    if (rail) { if (!nodesByName.has(-1)) nodesByName.set(-1, new Set()); nodesByName.get(-1).add(from).add(to); }
  }
}
// Schiene und Straße haben in OpenStreetMap kaum gemeinsame Knoten: kurze Übergänge ergänzen.
{
  const CELL = 80;
  const grid = new Map();
  const cell = ([x, y]) => `${Math.floor(x / CELL)}:${Math.floor(y / CELL)}`;
  const isRail = adjacency.map((list) => list.length > 0 && list.every((edge) => edge[3] === KIND.rail));
  nodeXY.forEach((xy, index) => { if (!isRail[index]) { const key = cell(xy); if (!grid.has(key)) grid.set(key, []); grid.get(key).push(index); } });
  let links = 0;
  nodeXY.forEach((xy, index) => {
    if (!isRail[index]) return;
    let best = -1;
    let bestDistance = 70;
    for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) {
      for (const other of grid.get(`${Math.floor(xy[0] / CELL) + dx}:${Math.floor(xy[1] / CELL) + dy}`) ?? []) {
        const distance = Math.hypot(xy[0] - nodeXY[other][0], xy[1] - nodeXY[other][1]);
        if (distance < bestDistance) { bestDistance = distance; best = other; }
      }
    }
    if (best >= 0) { adjacency[index].push([best, bestDistance, 0, KIND.link, 0]); adjacency[best].push([index, bestDistance, 0, KIND.link, 0]); links += 1; }
  });
  if (DEBUG) console.log(`Netz: ${nodeXY.length} Knoten, ${edgeCount} Kanten, ${links} Übergänge Schiene–Straße`);
}

// ---------------------------------------------------------------- Wegfinder
const OFF = 7; // Aufschlag für Strecken abseits der genannten Straße
const JUMP = 3; // Aufschlag für Luftlinien zu Hilfspunkten

class Heap {
  constructor() { this.keys = []; this.values = []; }
  get size() { return this.keys.length; }
  push(key, value) {
    const { keys, values } = this;
    let i = keys.length;
    keys.push(key); values.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent]; values[i] = values[parent]; i = parent;
    }
    keys[i] = key; values[i] = value;
  }
  pop() {
    const { keys, values } = this;
    const top = [keys[0], values[0]];
    const key = keys.pop();
    const value = values.pop();
    const n = keys.length;
    if (n) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1] < keys[child]) child += 1;
        if (keys[child] >= key) break;
        keys[i] = keys[child]; values[i] = values[child]; i = child;
      }
      keys[i] = key; values[i] = value;
    }
    return top;
  }
}

/** Schritt der Beschreibung: Straßenname(n), { rail }, { ref }, { pt: [x, y] } */
function normalise(step) {
  if (typeof step === "string") step = { names: [step] };
  if (step.name) step = { ...step, names: [step.name] };
  if (step.names) {
    const ids = step.names.map((name) => nameId.get(name)).filter(Boolean);
    if (!ids.length) throw new Error(`Straße nicht im Netz: ${step.names.join(" / ")}`);
    return { type: "name", ids: new Set(ids), label: step.names[0], nodes: [...new Set(ids.flatMap((id) => [...nodesByName.get(id)]))] };
  }
  if (step.ref) {
    const id = nameId.get(`ref:${step.ref}`);
    if (!id) throw new Error(`Kennung nicht im Netz: ${step.ref}`);
    return { type: "ref", id, label: step.ref, nodes: [...nodesByName.get(id)] };
  }
  if (step.rail) return { type: "rail", label: "Bahnlinie", nodes: [...nodesByName.get(-1)] };
  if (step.pt) return { type: "pt", xy: step.pt, label: "Hilfspunkt" };
  throw new Error("Unbekannter Schritt");
}
const matches = (step, edge) => (step.type === "name" ? step.ids.has(edge[2]) : step.type === "ref" ? edge[4] === step.id : step.type === "rail" ? edge[3] === KIND.rail : false);

/**
 * Kürzester Weg, der die Schritte der Reihe nach abarbeitet.
 * Zustand = (Knoten, Schritt, benutzt?). Hilfspunkte sind eigene Zustände ohne Knoten.
 * Rückgabe: Punktfolge in Metern (offen) samt Kosten.
 */
function route(rawSteps, label) {
  const steps = rawSteps.map(normalise);
  const N = nodeXY.length;
  const S = steps.length;
  const size = N * S * 2;
  const dist = new Float64Array(size + S).fill(Infinity);
  const prev = new Int32Array(size + S).fill(-1);
  const heap = new Heap();
  const state = (node, stage, used) => (stage * N + node) * 2 + used;
  const ptState = (stage) => size + stage;
  const relax = (target, cost, from) => { if (cost < dist[target]) { dist[target] = cost; prev[target] = from; heap.push(cost, target); } };
  const xyOf = (s) => (s >= size ? steps[s - size].xy : nodeXY[(s >> 1) % N]);

  if (steps[0].type === "pt") relax(ptState(0), 0, -2);
  else for (const node of steps[0].nodes) relax(state(node, 0, 0), 0, -2);

  let end = -1;
  while (heap.size) {
    const [cost, current] = heap.pop();
    if (cost > dist[current]) continue;
    if (current >= size) {
      const stage = current - size;
      if (stage === S - 1) { end = current; break; }
      const next = steps[stage + 1];
      const here = steps[stage].xy;
      if (next.type === "pt") relax(ptState(stage + 1), cost + JUMP * Math.hypot(here[0] - next.xy[0], here[1] - next.xy[1]), current);
      else for (const node of next.nodes) relax(state(node, stage + 1, 0), cost + JUMP * Math.hypot(here[0] - nodeXY[node][0], here[1] - nodeXY[node][1]), current);
      continue;
    }
    const used = current & 1;
    const index = current >> 1;
    const stage = Math.floor(index / N);
    const node = index - stage * N;
    const step = steps[stage];
    if (used) {
      if (stage === S - 1) { end = current; break; }
      const next = steps[stage + 1];
      if (next.type === "pt") relax(ptState(stage + 1), cost + JUMP * Math.hypot(nodeXY[node][0] - next.xy[0], nodeXY[node][1] - next.xy[1]), current);
      else relax(state(node, stage + 1, 0), cost, current);
    }
    for (const edge of adjacency[node]) {
      const on = matches(step, edge);
      // Abseits der genannten Straße: nur Straßen und Übergänge, keine Autobahn und keine Schiene
      if (!on && (edge[3] === KIND.rail || edge[3] === KIND.motorway)) continue;
      relax(state(edge[0], stage, on ? 1 : used), cost + edge[1] * (on ? 1 : OFF), current);
    }
  }
  if (end < 0) throw new Error(`${label}: kein Weg gefunden`);

  const points = [];
  const trace = [];
  for (let s = end; s >= 0; s = prev[s]) {
    const xy = xyOf(s);
    const last = points[points.length - 1];
    if (!last || last[0] !== xy[0] || last[1] !== xy[1]) points.push(xy);
    trace.push(s);
  }
  points.reverse();
  if (DEBUG) {
    // Welche Strecke wurde je Schritt auf der genannten Straße zurückgelegt?
    const per = steps.map(() => 0);
    trace.reverse();
    for (let i = 1; i < trace.length; i += 1) {
      const a = trace[i - 1]; const b = trace[i];
      if (a >= size || b >= size) continue;
      const stageA = Math.floor((a >> 1) / N); const stageB = Math.floor((b >> 1) / N);
      if (stageA !== stageB) continue;
      const na = (a >> 1) % N; const nb = (b >> 1) % N;
      if (na === nb) continue;
      const edge = adjacency[na].filter((item) => item[0] === nb).find((item) => matches(steps[stageA], item));
      if (edge) per[stageA] += edge[1];
    }
    console.log(`  ${label}: ${Math.round(dist[end])} · ` + steps.map((step, i) => `${step.label}${step.type === "pt" ? "" : ` ${Math.round(per[i])} m`}`).join(" → "));
  }
  return points;
}

/** Hin- und Rückwege auf derselben Strecke (Stichwege) entfernen. */
function removeSpurs(points) {
  const result = [];
  for (const point of points) {
    const before = result[result.length - 2];
    if (before && before[0] === point[0] && before[1] === point[1]) result.pop();
    else result.push(point);
  }
  return result;
}

/** Geschlossener Umlauf → Fläche. Beginnt und endet die Beschreibung mit derselben Straße, schließt der Wegfinder die Lücke auf ihr. */
function loop(steps, label) {
  let points = route(steps, label);
  if (typeof steps[0] === "string" || steps[0].names || steps[0].name) {
    const first = points[0];
    const last = points[points.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      const closing = route([{ pt: last }, steps[0], { pt: first }], `${label} (Schluss)`);
      points = points.concat(closing.slice(1));
    }
  }
  points = removeSpurs(points);
  if (points.length < 4) throw new Error(`${label}: Umlauf zu kurz`);
  const ring = points.concat([points[0]]);
  // Überschneidungen des Umlaufs bereinigt die Vereinigung mit sich selbst.
  return union([[ring.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10])]]);
}

// ---------------------------------------------------------------- Hilfspunkte außerhalb der Stadt (Rhein, Umland)
const OUT = {
  rheinSued: P(49.9935, 8.3005), // Rhein vor dem Winterhafen
  rheinSchloss: P(50.0100, 8.2790), // Rhein vor dem Schlosstor
  rheinNord: P(50.0420, 8.2400), // Rhein nördlich der Ingelheimer Aue
  nordwest: P(50.0450, 8.1500),
  west: P(49.9900, 8.1300),
  suedwest: P(49.8900, 8.1500),
  suedost: P(49.8900, 8.3500),
  ost: P(49.9700, 8.3600),
};

/** Nächster Knoten einer Straße/Kennung zu einem Punkt – für Schnittlinien quer durch einen Stadtteil. */
function nearestOn(key, [x, y]) {
  let best = null;
  let bestDistance = Infinity;
  for (const node of nodesByName.get(nameId.get(key)) ?? []) {
    const distance = Math.hypot(nodeXY[node][0] - x, nodeXY[node][1] - y);
    if (distance < bestDistance) { bestDistance = distance; best = nodeXY[node]; }
  }
  if (!best) throw new Error(`Nicht im Netz: ${key}`);
  return best;
}
const boxOf = (multi) => multi.flat(2).reduce((box, [x, y]) => [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);

// ---------------------------------------------------------------- Bezirke laut Amtsblatt
const NAME = {
  1: "Grundschule Mainz-Altstadt Eisgrubschule",
  2: "Ganztagsschule Ludwig-Schwamb-Schule Mainz",
  3: "Grundschule Mainz Leibniz-Schule",
  4: "Grundschule Mainz Goetheschule",
  5: "Grundschule Feldbergschule Mainz",
  6: "Grundschule Mainz-Mombach Pestalozzi-Schule",
  7: "Grundschule Mainz-Mombach-West",
  8: "Grundschule Am Gleisberg Mainz-Gonsenheim",
  9: "Grundschule Mainz-Hartenberg-Münchfeld",
  10: "Grundschule Dr. Martin-Luther-King-Schule Mainz",
  11: "Grundschule Mainz-Gonsenheim Maler-Becker-Schule",
  12: "Grundschule An den Römersteinen Mainz-Zahlbach",
  13: "Grundschule Mainz-Bretzenheim Heinrich-Mumbächer-Schule",
  14: "Grundschule Erich Kästner Schule Mainz Bretzenheim-Süd",
  15: "Grundschule Mainz-Lerchenberg",
  16: "Grundschule Mainz-Weisenau Schillerschule",
  17: "Grundschule Mainz Finthen Peter-Härtling-Schule",
  18: "Grundschule Theodor-Heuss-Schule Mainz",
  19: "Grundschule Mainz-Laubenheim",
  20: "Grundschule Mainz-Drais",
  21: "Grundschule Mainz-Marienborn",
  22: "Grundschule im Feldgarten Mainz-Ebersheim",
};
const GAZETTE = {
  1: "Eisgrubschule / Mainz-Altstadt", 2: "Ludwig-Schwamb-Schule / Mainz-Oberstadt", 3: "Leibnizschule / Mainz-Neustadt",
  4: "Goetheschule / Mainz-Neustadt", 5: "Feldbergschule / Mainz-Neustadt", 6: "Pestalozzischule / Mainz-Mombach",
  7: "Am Lemmchen / Mainz-Mombach", 8: "Am Gleisberg / Mainz-Gonsenheim", 9: "Münchfeldschule / Mainz-Hartenberg/Münchfeld",
  10: "Dr.-Martin-Luther-King-Schule / Mainz-Hartenberg/Münchfeld", 11: "Maler-Becker-Schule / Mainz-Gonsenheim",
  12: "An den Römersteinen / Mainz-Oberstadt", 13: "Heinrich-Mumbächer-Schule / Mainz-Bretzenheim",
  14: "Erich Kästner Schule / Mainz-Bretzenheim-Süd", 15: "Grundschule im Carl-Zuckmayer-Schulzentrum / Mainz-Lerchenberg",
  16: "Schillerschule / Mainz-Weisenau", 17: "Peter-Härtling-Schule / Mainz-Finthen", 18: "Theodor-Heuss-Schule / Mainz-Hechtsheim",
  19: "Grundschule Mainz-Laubenheim", 20: "Marc-Chagall-Schule / Mainz-Drais", 21: "Grundschule Mainz-Marienborn",
  22: "Im Feldgarten / Mainz-Ebersheim",
};
const BASIS = { street: "Straßenzug laut Bekanntmachung", district: "ganzer Stadtteil laut Bekanntmachung", mixed: "Stadtteil mit Teilungslinie laut Bekanntmachung", plus: "Stadtteil laut Bekanntmachung mit angrenzender Restfläche" };

const run = (number, build) => { try { return build(); } catch (error) { console.error(`Bezirk ${number}: ${error.message}`); process.exitCode = 1; return []; } };

// --- Hechtsheim: die A 60 trennt den Norden (Ludwig-Schwamb-Schule) vom Süden (Theodor-Heuss-Schule)
const hechtsheimBox = boxOf(area.Hechtsheim);
const a60West = nearestOn("ref:A 60", [hechtsheimBox[0] - 900, (hechtsheimBox[1] + hechtsheimBox[3]) / 2 + 2500]);
const a60East = nearestOn("ref:A 60", [hechtsheimBox[2] + 900, hechtsheimBox[3]]);
const southOfA60 = run(18, () => loop([{ pt: a60West }, { ref: "A 60" }, { pt: a60East }, { pt: OUT.ost }, { pt: OUT.suedost }, { pt: OUT.suedwest }, { pt: a60West }], "Südlich der A 60"));

// --- Mombach: die Kreuzstraße trennt Ost (Pestalozzischule) und West (Am Lemmchen)
const mombachBox = boxOf(area.Mombach);
const mombachWest = run(7, () => {
  const south = [(mombachBox[0] + mombachBox[2]) / 2, mombachBox[1] - 200];
  const start = nearestOn("Kreuzstraße", south);
  const north = [start[0], mombachBox[3] + 1500];
  return loop([{ pt: [start[0], start[1] - 400] }, "Kreuzstraße", { pt: north }, { pt: OUT.nordwest }, { pt: OUT.west }, { pt: [start[0], start[1] - 400] }], "Mombach West");
});

// --- Stellen, an denen die Bekanntmachung keinen durchgehenden Straßennamen nennt
// Kisselberg: zwischen dem Ende von „Im Niedergarten“ und der Saarstraße verläuft die Grenze geradlinig nach Süden.
const KISSEL = [P(49.9942, 8.2203), P(49.9917, 8.2208)];
// Bretzenheim-Süd: Beginn an der Anschlussstelle Mainz-Lerchenberg (K 3 / A 60) …
const LERCHENBERG = nearestOn("ref:K 3", P(49.9672, 8.2240));
// … und „Südring bis zur Kreuzung mit dem Elsterweg – in dessen Verlängerung über Roten Weg und A 63 bis zur A 60“.
const SUEDRING = P(49.97358, 8.24605);
const A60_SUEDRING = nearestOn("ref:A 60", P(49.9672, 8.2559));

const traced = {
  1: () => loop(["Am Pulverturm", "Fichteplatz", "Drususwall", "Hechtsheimer Straße", "Bretzenheimer Weg", "Heinrich-von-Gagern-Straße", "Göttelmannstraße", "Am Michelsberg",
    { pt: OUT.rheinSued }, { pt: OUT.rheinSchloss }, "Große Bleiche", "Münsterplatz", "Bilhildisstraße", "Münsterstraße", "Alicenplatz", "Binger Straße", "Augustusstraße", "Trajanstraße", "Germanikusstraße", "Bastion Martin", "Am Pulverturm"], "1 Eisgrub"),
  "2a": () => loop(["Am Pulverturm", "Fichteplatz", "Drususwall", "Hechtsheimer Straße", "Martin-Luther-Straße", "Adelungstraße", "Landwehrweg", "Pariser Straße", "Am Fort Mariaborn", "Weichselstraße",
    "Milchpfad", "Zahlbacher Steig", "Obere Zahlbacher Straße", "Langenbeckstraße", "Am Linsenberg", "Augustusstraße", "Trajanstraße", "Germanikusstraße", "Bastion Martin", "Am Pulverturm"], "2a Ludwig-Schwamb Nord"),
  3: () => loop(["Große Bleiche", "Kaiser-Friedrich-Straße", "117er Ehrenhof", "Forsterstraße", "Josefsstraße", { rail: true }, "Osteinunterführung", "Mombacher Straße", "Binger Straße", "Alicenplatz", "Münsterstraße", "Bilhildisstraße", "Münsterplatz", "Große Bleiche"], "3 Leibniz"),
  4: () => loop(["Josefsstraße", { rail: true }, "Rheinallee", "Kaiser-Karl-Ring", "Mozartstraße", "Sömmerringstraße", "Sömmerringplatz", "Forsterstraße", "Josefsstraße"], "4 Goethe"),
  5: () => loop([{ pt: OUT.rheinSchloss }, "Große Bleiche", "Kaiser-Friedrich-Straße", "117er Ehrenhof", "Forsterstraße", "Sömmerringstraße", "Mozartstraße", "Kaiser-Karl-Ring", "Rheinallee", { pt: OUT.rheinNord }, { pt: OUT.rheinSchloss }], "5 Feldberg"),
  8: () => loop(["Kurt-Schumacher-Straße", "Mainzer Straße", "Im Niedergarten", { rail: true }, "An der Bruchspitze", "Erzbergerstraße",
    { pt: [(mombachBox[0] + mombachBox[2]) / 2, mombachBox[1] + 500] }, "Kreuzstraße", "An der Krimm", "Kurt-Schumacher-Straße"], "8 Am Gleisberg"),
  9: () => loop(["Dr.-Martin-Luther-King-Weg", "Am Gonsenheimer Spieß", "Rektor-Plum-Weg", "Am Fort Gonsenheim", "Ludwigsburger Straße", "Jakob-Steffan-Straße", "Am Judensand", { rail: true }, "Im Niedergarten", { pt: KISSEL[0] }, { pt: KISSEL[1] }, "Saarstraße", "Dr.-Martin-Luther-King-Weg"], "9 Münchfeld"),
  10: () => loop(["Binger Straße", "Saarstraße", "Dr.-Martin-Luther-King-Weg", "Am Gonsenheimer Spieß", "Rektor-Plum-Weg", "Am Fort Gonsenheim", "Ludwigsburger Straße", "Jakob-Steffan-Straße", "Am Judensand", { rail: true }, "Osteinunterführung", "Mombacher Straße", "Binger Straße"], "10 Martin-Luther-King"),
  12: () => loop(["Binger Straße", "Saarstraße", "Staudingerweg", "Dalheimer Weg", "Albert-Schweitzer-Straße", "Backhaushohl", "Lantelweg", "Draiser Straße", "St.-Sebastian-Straße", "Lantelweg", "Bahnstraße", "Mühlweg", "Kaninchenpfad",
    "Pariser Straße", "Am Fort Mariaborn", "Weichselstraße", "Zahlbacher Steig", "Obere Zahlbacher Straße", "Langenbeckstraße", "Am Linsenberg", "Binger Straße"], "12 Römersteinen"),
  14: () => loop([{ pt: LERCHENBERG }, { ref: "K 3" }, "Vor der Frecht", "Marienborner Straße", "Südring", { pt: SUEDRING }, { pt: A60_SUEDRING }, { ref: "A 60" }, { pt: LERCHENBERG }], "14 Erich Kästner"),
  schott: () => loop(["Erzbergerstraße", "Karlsbader Straße", "Pfarrer-Brantzen-Straße", "Erzbergerstraße"], "Sportgelände Karlsbader Straße"),
};

const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7).split(",");
const rings = {};
for (const [key, build] of Object.entries(traced)) {
  if (only && !only.includes(key)) continue;
  rings[key] = run(key, build);
}

// ---------------------------------------------------------------- Aufteilung der Stadtfläche
const district = {}; // Nummer → Fläche
const basis = {};
const put = (number, multi, kind) => { district[number] = union(district[number] ?? [], multi); basis[number] = kind; };

// 1. Stadtteil-Bezirke
put(15, area.Lerchenberg, "district");
put(16, area.Weisenau, "district");
put(17, area.Finthen, "district");
put(19, area.Laubenheim, "district");
put(20, area.Drais, "district");
put(21, area.Marienborn, "district");
put(22, area.Ebersheim, "district");
put(18, intersection(area.Hechtsheim, southOfA60), "mixed");
put(7, intersection(area.Mombach, mombachWest), "mixed");
put(6, difference(area.Mombach, district[7]), "mixed");

// 2. Nachgezeichnete Bezirke – was schon vergeben ist, bleibt vergeben
const taken = () => union(...Object.values(district));
const hechtsheimNord = difference(area.Hechtsheim, district[18]);
// Das Sportgelände an der Karlsbader Straße zählt zur Gemarkung Mombach (Bezirk Pestalozzischule).
if (rings.schott?.length && multiArea(rings.schott) < 400000) put(6, difference(intersection(rings.schott, CITY), taken()), "mixed");
const order = [["3", 3], ["4", 4], ["5", 5], ["1", 1], ["2a", 2], ["12", 12], ["14", 14], ["9", 9], ["10", 10], ["8", 8]];
for (const [key, number] of order) {
  if (!rings[key]?.length) continue;
  put(number, difference(intersection(rings[key], CITY), taken()), "street");
}
// Laut Bekanntmachung reicht die Ludwig-Schwamb-Schule in Hechtsheim bis an die A 60.
put(2, difference(hechtsheimNord, taken()), "street");

// 3. Restflächen: an den Bezirk, den die Bekanntmachung für diesen Stadtteil nennt,
//    sonst an den nächstgelegenen Bezirk aus der Auswahl.
const fallback = {
  Bretzenheim: [13], Gonsenheim: [11], "Hartenberg/Münchfeld": [10, 9], Neustadt: [5, 3, 4], Altstadt: [1, 3, 5], Oberstadt: [2, 12, 1],
};
basis[13] = "mixed"; basis[11] = "street";
/** Wie viele Eckpunkte eines Stücks liegen auf der Grenze eines Bezirks? */
function touching(piece, number) {
  const target = district[number];
  if (!target?.length) return 0;
  let count = 0;
  for (const polygon of piece) for (const point of polygon[0]) if (distanceToMultiEdge(point, target) < 1.5) count += 1;
  return count;
}
if (!only) {
  for (const [name, candidates] of Object.entries(fallback)) {
    const rest = difference(area[name], taken());
    for (const polygon of rest) {
      const piece = [polygon];
      let target = candidates[0];
      if (candidates.length > 1 && multiArea(piece) < 60000) {
        const inner = polygon[0].reduce((sum, point) => [sum[0] + point[0] / polygon[0].length, sum[1] + point[1] / polygon[0].length], [0, 0]);
        let best = Infinity;
        for (const candidate of candidates) {
          if (!district[candidate]?.length) continue;
          const distance = distanceToMultiEdge(inner, district[candidate]);
          if (distance < best) { best = distance; target = candidate; }
        }
      }
      // Oberstadt: Stücke, die die Ludwig-Schwamb-Schule nicht berühren, liegen jenseits eines beschriebenen
      // Umlaufs – östlich der Eisgrubschule (Kettelersiedlung, schließt an Weisenau an) oder westlich des
      // Staudingerwegs (Campus, laut Bekanntmachung Bretzenheimer Seite der Grenze).
      if (name === "Oberstadt" && multiArea(piece) >= 60000 && touching(piece, 2) === 0) {
        target = touching(piece, 16) > touching(piece, 13) ? 16 : 13;
        if (target === 16) basis[16] = "plus";
      }
      district[target] = union(district[target] ?? [], piece);
      basis[target] ??= "street";
    }
  }
  // Splitter (unter 2 ha, vom Hauptteil getrennt) gehen an den Nachbarn mit der längsten gemeinsamen Grenze.
  for (const number of Object.keys(district)) {
    const parts = district[number].map((polygon) => ({ polygon, size: ringArea(polygon[0]) })).sort((a, b) => b.size - a.size);
    for (const part of parts.slice(1)) {
      if (part.size >= 20000) continue;
      let best = null;
      let bestCount = 0;
      for (const other of Object.keys(district)) {
        if (other === number) continue;
        const count = touching([part.polygon], other);
        if (count > bestCount) { bestCount = count; best = other; }
      }
      if (!best) continue;
      district[number] = difference(district[number], [part.polygon]);
      district[best] = union(district[best], [part.polygon]);
    }
  }
}

// ---------------------------------------------------------------- Prüfung gegen Kitas und Schulen
const numberByName = Object.fromEntries(Object.entries(NAME).map(([number, name]) => [name, Number(number)]));
const addressByKey = new Map(addresses.map((item) => [`${item.district}::${item.name}`, item]));
const districtAt = (point) => Number(Object.keys(district).find((number) => pointInMulti(point, district[number])) ?? 0);
const report = { ok: 0, wrong: [], kitaCount: {}, deviations: [] };
const checkPoints = [];
for (const item of catchments) {
  if (item.schoolCatchment === OUTSIDE) continue;
  const expected = numberByName[item.schoolCatchment];
  const address = addressByKey.get(`${item.district}::${item.name}`);
  if (!address || !expected) continue;
  const point = toXY([address.lng, address.lat]);
  const found = districtAt(point);
  checkPoints.push({ name: item.name, lat: address.lat, lng: address.lng, expected, found, stored: item.distanceToBoundaryMeters });
  report.kitaCount[expected] = (report.kitaCount[expected] ?? 0) + 1;
  if (found === expected) {
    report.ok += 1;
    if (typeof item.distanceToBoundaryMeters === "number") report.deviations.push({ name: item.name, expected, stored: item.distanceToBoundaryMeters, now: Math.round(distanceToMultiEdge(point, district[expected])) });
  } else report.wrong.push({ name: item.name, expected, found, stored: item.distanceToBoundaryMeters, off: found ? Math.round(distanceToMultiEdge(point, district[expected] ?? [])) : null });
}
const schoolById = new Map(schools.map((school) => [school.id, school]));
const schoolOf = {};
for (const item of catchments) if (numberByName[item.schoolCatchment] && item.schoolId != null) schoolOf[numberByName[item.schoolCatchment]] = schoolById.get(item.schoolId);
const schoolWrong = [];
for (const [number, school] of Object.entries(schoolOf)) {
  if (!school) continue;
  const found = districtAt(toXY([school.lng, school.lat]));
  if (found !== Number(number)) schoolWrong.push(`${school.officialName}: erwartet ${number}, liegt in ${found}`);
}

const covered = multiArea(taken());
console.log(`Bezirke: ${Object.keys(district).filter((number) => district[number].length).length} · Stadtfläche abgedeckt: ${(100 * covered / multiArea(CITY)).toFixed(2)} %`);
console.log(`Kitas im beschriebenen Bezirk: ${report.ok} von ${report.ok + report.wrong.length}`);
for (const item of report.wrong) console.log(`  ✗ ${item.name}: erwartet ${item.expected}, liegt in ${item.found} (${item.off} m vom erwarteten Bezirk; früherer Grenzabstand ${item.stored} m)`);
console.log(`Schulen im eigenen Bezirk: ${Object.keys(schoolOf).length - schoolWrong.length} von ${Object.keys(schoolOf).length}`);
for (const line of schoolWrong) console.log(`  ✗ ${line}`);
const differences = report.deviations.map((item) => Math.abs(item.now - item.stored)).sort((a, b) => a - b);
const median = differences[Math.floor(differences.length / 2)] ?? 0;
console.log(`Grenzabstand je Kita, neu gegen früheren amtlichen Wert: Median der Abweichung ${median} m, ${differences.filter((value) => value <= 30).length} von ${differences.length} innerhalb 30 m, ${differences.filter((value) => value <= 100).length} innerhalb 100 m`);
if (DEBUG) for (const item of report.deviations.filter((entry) => Math.abs(entry.now - entry.stored) > 100).sort((a, b) => Math.abs(b.now - b.stored) - Math.abs(a.now - a.stored))) console.log(`    ${item.name} (Bezirk ${item.expected}): früher ${item.stored} m, jetzt ${item.now} m`);

// ---------------------------------------------------------------- Ausgabe
const toGeo = (multi) => multi.map((polygon) => polygon.map((ring) => ring.map(toLngLat)));
const features = Object.keys(NAME).map(Number).filter((number) => district[number]?.length).map((number) => {
  const school = schoolOf[number];
  return {
    type: "Feature",
    properties: {
      nr: number,
      name: NAME[number],
      amtsblatt: GAZETTE[number],
      grundlage: BASIS[basis[number] ?? "street"],
      schoolId: school?.id ?? null,
      school: school?.officialName ?? null,
      areaKm2: Number((multiArea(district[number]) / 1e6).toFixed(2)),
      kitas: report.kitaCount[number] ?? 0,
    },
    geometry: { type: "MultiPolygon", coordinates: toGeo(district[number]) },
  };
});
const output = {
  type: "FeatureCollection",
  name: "Grundschulbezirke Mainz",
  source: "Landeshauptstadt Mainz, Schulamt: Anmeldung der Schulneulinge, Amtsblatt Nr. 01 vom 09.01.2026, S. 6–9",
  sourceUrl: "https://www.mainz.de/medien/internet/downloads/amtsblatt-2026/Amtsblatt-01-2026_09.01.2026.pdf",
  method: "Grenzen nach den Beschreibungen der Bekanntmachung nachgezeichnet: Straßen, Bahnlinien und Autobahnen aus OpenStreetMap, Stadtteilgrenzen aus OpenStreetMap. Keine amtliche Geometrie; maßgeblich ist die Auskunft des Schulamts.",
  note: "nachgezeichnet nach der Bekanntmachung im Amtsblatt der Stadt Mainz Nr. 01/2026 (Straßenverlauf: OpenStreetMap). Maßgeblich im Einzelfall ist die Auskunft des Schulamts.",
  hinweise: [
    "Bretzenheim-Süd: Die Bekanntmachung nennt „Südring bis zur Kreuzung mit dem Elsterweg“ und dessen Verlängerung bis zur A 60. Die Stelle am Südring ist so gewählt, dass der frühere amtliche Grenzabstand der Kita Bretzenheim-Süd (287 m) passt.",
    "Kisselberg: Zwischen dem Ende der Straße Im Niedergarten und der Saarstraße verläuft die Grenze geradlinig nach Süden (östlich der Isaac-Fulda-Allee 18).",
    "Sportgelände an der Karlsbader Straße: zählt zur Gemarkung Mombach und damit zum Bezirk der Pestalozzischule.",
    "Kettelersiedlung und Fort Weisenau: liegen außerhalb des beschriebenen Umlaufs der Eisgrubschule und schließen an Weisenau an (Schillerschule).",
    "Universitätsgelände westlich des Staudingerwegs: Bretzenheimer Seite der beschriebenen Grenze (Heinrich-Mumbächer-Schule).",
    "Mombach: Teilungslinie ist die Kreuzstraße, nach Norden und Süden geradlinig bis zur Stadtteilgrenze verlängert.",
    "Flächen ohne Wohnbebauung (Rhein, Wald, Feld, Gewerbe) sind dem Bezirk zugeordnet, in dessen Beschreibung sie fallen.",
  ],
  check: `${report.ok} von ${report.ok + report.wrong.length} Kitas und ${Object.keys(schoolOf).length - schoolWrong.length} von ${Object.keys(schoolOf).length} Grundschulen liegen im beschriebenen Bezirk.`,
  license: "Geometrie: © OpenStreetMap-Mitwirkende (ODbL)",
  generatedAt: new Date().toISOString().slice(0, 10),
  features,
};
if (!only && process.exitCode !== 1) {
  writeFileSync(new URL("public/data/grundschulbezirke.geojson", root), JSON.stringify(output));
  console.log(`Geschrieben: public/data/grundschulbezirke.geojson (${features.length} Bezirke)`);
}
if (DEBUG) {
  mkdirSync(new URL(".cache/", root), { recursive: true });
  writeFileSync(new URL(".cache/pruefung.json", root), JSON.stringify({ kitas: checkPoints, schools: Object.entries(schoolOf).map(([number, school]) => ({ nr: Number(number), name: school.officialName, lat: school.lat, lng: school.lng })) }));
  writeFileSync(new URL(".cache/bezirke-entwurf.geojson", root), JSON.stringify(output));
  writeFileSync(new URL(".cache/umlaeufe.geojson", root), JSON.stringify({
    type: "FeatureCollection",
    features: Object.entries(rings).map(([key, multi]) => ({ type: "Feature", properties: { key }, geometry: { type: "MultiPolygon", coordinates: toGeo(multi) } })),
  }));
}
