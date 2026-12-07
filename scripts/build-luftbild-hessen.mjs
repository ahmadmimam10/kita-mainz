/**
 * Luftbild rechts des Rheins als fertige Kacheln.
 *
 * Der Luftbild-Dienst des Landes Hessen antwortet mit rund einer Sekunde je Kachel – live geladen baut sich
 * die Karte dort Stück für Stück auf. Dieses Skript holt die Bilder einmal ab und legt sie als WebP-Kacheln
 * unter public/luftbild-hessen/{z}/{x}/{y}.webp ab; die Seite lädt sie dann wie jede andere Datei.
 *
 *   node scripts/build-luftbild-hessen.mjs
 *
 * Übersicht (Zoom 10–13) für den ganzen verschiebbaren Kartenbereich, Detail (Zoom 14–16) für Mainz und
 * rund 2,5 km Umgebung. Kacheln, die ganz in Mainz liegen oder beim hessischen Dienst leer sind
 * (Rheinland-Pfalz), entfallen – dort liefert der rheinland-pfälzische Dienst das Bild.
 * Welche Kacheln es gibt, steht in src/data/luftbild-hessen.json: `ranges` nennt je Zoomstufe den geprüften
 * Bereich [xMin, xMax, yMin, yMax], `tiles` die darin vorhandenen Kacheln als Zoom → x → Liste der y.
 *
 * Quelle: Hessische Verwaltung für Bodenmanagement und Geoinformation (HVBG), Digitale Orthophotos.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "public", "luftbild-hessen");
const manifestPath = path.join(root, "src", "data", "luftbild-hessen.json");
const blankPath = path.join(root, ".cache", "luftbild-hessen-leer.json");
const SERVICE = "https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows";
const HALF = 20037508.342789244;

// [Süd, West, Nord, Ost]
const OVERVIEW = { zooms: [10, 11, 12, 13], box: [49.7697, 7.9631, 50.1611, 8.5231] };
const DETAIL = { zooms: [14, 15, 16], box: [49.873, 8.108, 50.058, 8.378] };

const tileX = (lng, z) => Math.floor(((lng + 180) / 360) * 2 ** z);
const tileY = (lat, z) => {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z);
};
const bounds3857 = (z, x, y) => {
  const size = (HALF * 2) / 2 ** z;
  return [-HALF + x * size, HALF - (y + 1) * size, -HALF + (x + 1) * size, HALF - y * size];
};
const toLngLat = (mx, my) => [(mx / HALF) * 180, (Math.atan(Math.exp((my / HALF) * Math.PI)) * 360) / Math.PI - 90];

// ---- Stadtgebiet Mainz: Kacheln, die ganz darin liegen, braucht der hessische Dienst nicht zu liefern
const districts = JSON.parse(fs.readFileSync(path.join(root, "public", "data", "mainz-stadtteile.geojson"), "utf8"));
const rings = districts.features.flatMap((feature) => {
  const geometry = feature.geometry;
  return geometry.type === "Polygon" ? [geometry.coordinates[0]] : geometry.type === "MultiPolygon" ? geometry.coordinates.map((polygon) => polygon[0]) : [];
});
const insideRing = (point, ring) => {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[previous];
    if ((y1 > point[1]) !== (y2 > point[1]) && point[0] < ((x2 - x1) * (point[1] - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
};
const inMainz = (point) => rings.some((ring) => insideRing(point, ring));
const whollyInMainz = (z, x, y) => {
  const [left, bottom, right, top] = bounds3857(z, x, y);
  const steps = [0, 0.25, 0.5, 0.75, 1];
  return steps.every((fx) => steps.every((fy) => inMainz(toLngLat(left + (right - left) * fx, bottom + (top - bottom) * fy))));
};

const jobs = [];
const ranges = {};
for (const { zooms, box } of [OVERVIEW, DETAIL]) {
  for (const z of zooms) {
    ranges[z] = [tileX(box[1], z), tileX(box[3], z), tileY(box[2], z), tileY(box[0], z)];
    for (let x = tileX(box[1], z); x <= tileX(box[3], z); x += 1) {
      for (let y = tileY(box[2], z); y <= tileY(box[0], z); y += 1) {
        if (!whollyInMainz(z, x, y)) jobs.push({ z, x, y });
      }
    }
  }
}

fs.mkdirSync(path.dirname(blankPath), { recursive: true });
const blank = new Set(fs.existsSync(blankPath) ? JSON.parse(fs.readFileSync(blankPath, "utf8")) : []);
const kept = [];
let fetched = 0;
let failed = 0;

async function load(job) {
  const key = `${job.z}/${job.x}/${job.y}`;
  const file = path.join(outDir, String(job.z), String(job.x), `${job.y}.webp`);
  if (fs.existsSync(file)) { kept.push(job); return; }
  if (blank.has(key)) return;
  const url = `${SERVICE}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=he_dop_rgb&STYLES=&FORMAT=image/jpeg&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX=${bounds3857(job.z, job.x, job.y).join(",")}`;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(40_000) });
      if (!response.ok || !(response.headers.get("content-type") ?? "").startsWith("image/")) throw new Error(`Antwort ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      const { data } = await sharp(buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      let white = 0;
      for (let index = 0; index < data.length; index += 3) if (data[index] > 244 && data[index + 1] > 244 && data[index + 2] > 244) white += 1;
      fetched += 1;
      // (fast) leer: außerhalb Hessens
      if (white / (data.length / 3) > 0.985) { blank.add(key); return; }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await sharp(buffer).webp({ quality: 68, effort: 5 }).toFile(file);
      kept.push(job);
      return;
    } catch (error) {
      if (attempt === 3) { failed += 1; console.log(`  Fehler ${key}: ${error.message}`); }
      else await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
}

console.log(`${jobs.length} Kacheln zu prüfen …`);
let next = 0;
const started = Date.now();
await Promise.all(Array.from({ length: 5 }, async () => {
  while (next < jobs.length) {
    const job = jobs[next];
    next += 1;
    await load(job);
    if (next % 200 === 0) {
      fs.writeFileSync(blankPath, JSON.stringify([...blank]));
      console.log(`  ${next} von ${jobs.length} · ${kept.length} gespeichert · ${Math.round((Date.now() - started) / 1000)} s`);
    }
  }
}));
fs.writeFileSync(blankPath, JSON.stringify([...blank]));

// ---- Verzeichnis: geprüfter Bereich je Zoomstufe und die vorhandenen Kacheln
const manifest = {};
for (const { z, x, y } of kept.sort((first, second) => first.z - second.z || first.x - second.x || first.y - second.y)) {
  ((manifest[z] ??= {})[x] ??= []).push(y);
}
fs.writeFileSync(manifestPath, `${JSON.stringify({ ranges, tiles: manifest })}\n`);
let bytes = 0;
for (const { z, x, y } of kept) bytes += fs.statSync(path.join(outDir, String(z), String(x), `${y}.webp`)).size;
console.log(`Fertig: ${kept.length} Kacheln, ${(bytes / 1048576).toFixed(1)} MB, ${fetched} abgerufen, ${failed} Fehler.`);
if (failed) process.exitCode = 1;
