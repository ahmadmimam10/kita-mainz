/**
 * Stadtansichten für die Seitenköpfe aufbereiten.
 *
 * Die Zeichnungen (flache Ansichten wie auf einem Planblatt, KI-erzeugt, siehe README „Zeichnungen“) liegen
 * als große PNG auf weißem Grund in .cache/ansichten/<name>.png. Dieses Skript
 *   – schneidet oben den leeren Himmel und unten alles unter der Grundlinie ab,
 *   – macht den weißen Grund durchsichtig (Weiß → Alpha), damit die Zeichnung auf dem Papierton der Seite steht,
 *   – speichert zwei Breiten als WebP unter public/images/ansicht/ und
 *   – schneidet für Listen ein kleines Quadrat um das höchste Bauwerk aus (public/images/ansicht/klein/).
 * Die Maße stehen in src/data/ansichten.json. Aus .cache/zeichen.png entstehen außerdem das Zeichen im
 * Seitenkopf (public/zeichen.webp) und das Favicon (public/favicon.png).
 *
 *   node scripts/build-ansichten.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.join(root, ".cache", "ansichten");
const outDir = path.join(root, "public", "images", "ansicht");
const smallDir = path.join(outDir, "klein");
const WIDTHS = [2000, 1100];
const WHITE = 244; // ab hier gilt ein Bildpunkt als Papier

fs.mkdirSync(smallDir, { recursive: true });
const manifest = {};

for (const file of fs.readdirSync(sourceDir).filter((name) => name.endsWith(".png")).sort()) {
  const name = file.replace(/\.png$/, "");
  const { data, info } = await sharp(path.join(sourceDir, file)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const ink = (x, y) => Math.min(data[(y * width + x) * 3], data[(y * width + x) * 3 + 1], data[(y * width + x) * 3 + 2]);

  // Zeilen mit Zeichnung: oben die erste, unten die letzte mit deutlichem Strich (Grundlinie oder Wasser)
  const rowInk = new Array(height).fill(0);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (ink(x, y) < 200) rowInk[y] += 1;
  const first = rowInk.findIndex((count) => count > 2);
  let last = height - 1;
  while (last > 0 && rowInk[last] < width * 0.2) last -= 1;
  const top = Math.max(0, first - Math.round(height * 0.02));
  const cropHeight = last + 1 - top;

  // Weiß → durchsichtig; die Farbe wird so zurückgerechnet, dass das Bild auf Weiß unverändert aussähe
  const rgba = Buffer.alloc(width * cropHeight * 4);
  for (let y = 0; y < cropHeight; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const source = ((y + top) * width + x) * 3;
      const target = (y * width + x) * 4;
      const scale = 255 / WHITE;
      const r = Math.min(255, data[source] * scale);
      const g = Math.min(255, data[source + 1] * scale);
      const b = Math.min(255, data[source + 2] * scale);
      const light = Math.min(r, g, b);
      const alpha = 255 - light;
      if (alpha < 3) continue;
      rgba[target] = Math.round(((r - light) * 255) / alpha);
      rgba[target + 1] = Math.round(((g - light) * 255) / alpha);
      rgba[target + 2] = Math.round(((b - light) * 255) / alpha);
      rgba[target + 3] = alpha;
    }
  }
  const cut = sharp(rgba, { raw: { width, height: cropHeight, channels: 4 } });
  for (const target of WIDTHS) {
    await cut.clone().resize({ width: target }).webp({ quality: 84, alphaQuality: 92, effort: 5 })
      .toFile(path.join(outDir, target === WIDTHS[0] ? `${name}.webp` : `${name}-${target}.webp`));
  }
  manifest[name] = [WIDTHS[0], Math.round((cropHeight / width) * WIDTHS[0])];

  // Kleines Zeichen: Quadrat um das höchste Bauwerk der rechten Bildhälfte, unten auf der Grundlinie
  let peakX = Math.round(width * 0.75);
  search: for (let y = first; y < last; y += 1) {
    for (let x = Math.round(width * 0.4); x < width; x += 1) if (ink(x, y) < 170) { peakX = x; break search; }
  }
  const side = Math.min(cropHeight, Math.round((last - first) * 1.04));
  const left = Math.max(0, Math.min(width - side, Math.round(peakX - side / 2)));
  await cut.clone().extract({ left, top: cropHeight - side, width: side, height: side }).resize(168, 168)
    .webp({ quality: 86, alphaQuality: 92 }).toFile(path.join(smallDir, `${name}.webp`));
  console.log(`${name}: ${width}×${cropHeight} → ${manifest[name].join("×")}`);
}

// ---- Zeichen im Seitenkopf und Favicon: .cache/zeichen.png (Haus, Baum und Rutsche in derselben Zeichenart)
const markPath = path.join(root, ".cache", "zeichen.png");
if (fs.existsSync(markPath)) {
  const { data, info } = await sharp(markPath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 3;
      if (Math.min(data[index], data[index + 1], data[index + 2]) < 215) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    }
  }
  const pad = 6;
  [x0, y0, x1, y1] = [Math.max(0, x0 - pad), Math.max(0, y0 - pad), Math.min(width - 1, x1 + pad), Math.min(height - 1, y1 + pad)];
  const boxWidth = x1 - x0 + 1;
  const boxHeight = y1 - y0 + 1;
  const rgba = Buffer.alloc(boxWidth * boxHeight * 4);
  for (let y = 0; y < boxHeight; y += 1) {
    for (let x = 0; x < boxWidth; x += 1) {
      const source = ((y + y0) * width + x + x0) * 3;
      const target = (y * boxWidth + x) * 4;
      const scale = 255 / WHITE;
      const r = Math.min(255, data[source] * scale);
      const g = Math.min(255, data[source + 1] * scale);
      const b = Math.min(255, data[source + 2] * scale);
      const light = Math.min(r, g, b);
      const alpha = 255 - light;
      if (alpha < 3) continue;
      rgba[target] = Math.round(((r - light) * 255) / alpha);
      rgba[target + 1] = Math.round(((g - light) * 255) / alpha);
      rgba[target + 2] = Math.round(((b - light) * 255) / alpha);
      rgba[target + 3] = alpha;
    }
  }
  const mark = sharp(rgba, { raw: { width: boxWidth, height: boxHeight, channels: 4 } });
  const markHeight = 132;
  await mark.clone().resize({ height: markHeight }).webp({ quality: 90, alphaQuality: 95 }).toFile(path.join(root, "public", "zeichen.webp"));
  const clear = { r: 0, g: 0, b: 0, alpha: 0 };
  await mark.clone().resize(88, 88, { fit: "contain", background: clear }).extend({ top: 4, bottom: 4, left: 4, right: 4, background: clear }).png().toFile(path.join(root, "public", "favicon.png"));
  manifest.zeichen = [Math.round((boxWidth / boxHeight) * markHeight), markHeight];
  console.log(`Zeichen: ${manifest.zeichen.join("×")}`);
}

fs.writeFileSync(path.join(root, "src", "data", "ansichten.json"), `${JSON.stringify(manifest)}\n`);
