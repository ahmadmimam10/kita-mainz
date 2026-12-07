/**
 * Bauwerke für das Stadtmodell der Startseite aufbereiten.
 *
 * Je Stadtteil liegt eine Zeichnung des Bauwerks in Schrägsicht auf weißem Grund in .cache/modell/quelle/<name>.png
 * (KI-erzeugt aus den Stadtansichten, siehe README „Zeichnungen“). Dieses Skript
 *   – stellt das Bauwerk frei: Weiß wird nur von außen her durchsichtig, helle Wände im Inneren bleiben deckend,
 *   – rechnet am Rand den weißen Schein heraus, damit das Bauwerk ohne Saum auf dem Modell steht,
 *   – schneidet auf das Bauwerk zu und speichert es als WebP unter public/images/modell/.
 * In src/data/modell.json stehen je Zeichnung Breite, Höhe und die Standlinie: die Unterkante dort, wo die Zeichnung
 * den Boden berührt. Aus ihr zieht das Modell den Schatten, damit nichts schwebt.
 *
 * Blätter mit mehreren kleinen Zeichnungen nebeneinander (baeume, haeuser, schiffe, flur) werden an den leeren
 * Spalten geteilt: baum-1, baum-2 … haus-1 … schiff-1 … flur-1 …
 *
 *   node scripts/build-modell.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.join(root, ".cache", "modell", "quelle");
const outDir = path.join(root, "public", "images", "modell");
const PAPER = 244; // ab hier gilt ein Bildpunkt als weißer Grund
const SIDE = 440; // längste Seite der fertigen Datei
// Blätter: Name der Teile und Höhe des größten Teils; die anderen behalten ihr Verhältnis dazu
const SHEETS = { baeume: ["baum", 132], haeuser: ["haus", 150], schiffe: ["schiff", 120], flur: ["flur", 150] };

/**
 * Standlinie einer fertigen Zeichnung: je Spaltengruppe der tiefste deckende Bildpunkt, nur im Bodenbereich.
 * Springt die Unterkante steiler, als eine Bodenkante in dieser Schrägsicht laufen kann (überhängender Turm,
 * Tragfläche, Baumkrone), endet das Stück dort – sonst würde der Schatten an Wänden hochklettern.
 */
function standLine(pixels, width, height) {
  const ground = height - width * 0.66;
  const step = Math.max(2, Math.round(width / 26));
  const segments = [];
  let open = null;
  for (let from = 0; from < width; from += step) {
    let low = -1;
    for (let x = from; x < Math.min(width, from + step); x += 1) {
      for (let y = height - 1; y > low; y -= 1) if (pixels[(y * width + x) * 4 + 3] > 110) { low = y; break; }
    }
    if (low >= 0 && low >= ground) {
      const point = [Math.min(width, from + Math.round(step / 2)), low + 1];
      if (!open || Math.abs(point[1] - open[open.length - 1][1]) > step * 0.95 + 3) { open = []; segments.push(open); }
      open.push(point);
    } else open = null;
  }
  return segments.filter((segment) => segment.length > 1);
}

/** Ausschnitt verkleinern, speichern und mit Maßen und Standlinie ins Verzeichnis eintragen */
async function save(rgba, width, height, box, size, name) {
  const image = sharp(rgba, { raw: { width, height, channels: 4 } }).extract(box).resize(size[0], size[1], { fit: "fill" });
  const pixels = await image.clone().raw().toBuffer();
  await image.webp({ quality: 88, alphaQuality: 95, effort: 5 }).toFile(path.join(outDir, `${name}.webp`));
  manifest[name] = [...size, standLine(pixels, size[0], size[1])];
  console.log(`${name}: ${size.join("×")}`);
}

fs.mkdirSync(outDir, { recursive: true });
const manifest = {};

for (const file of fs.readdirSync(sourceDir).filter((name) => name.endsWith(".png")).sort()) {
  const name = file.replace(/\.png$/, "");
  const { data, info } = await sharp(path.join(sourceDir, file)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const light = (index) => Math.min(data[index * 3], data[index * 3 + 1], data[index * 3 + 2]);

  // Grund von den Bildrändern her füllen
  const outside = new Uint8Array(width * height);
  const stack = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * width + x;
    if (outside[index] || light(index) < PAPER) return;
    outside[index] = 1;
    stack.push(index);
  };
  for (let x = 0; x < width; x += 1) { push(x, 0); push(x, height - 1); }
  for (let y = 0; y < height; y += 1) { push(0, y); push(width - 1, y); }
  while (stack.length) {
    const index = stack.pop();
    const x = index % width;
    const y = (index - x) / width;
    push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1);
  }

  // Deckkraft: außen 0, innen 1; in einem Saum von zwei Bildpunkten nach Helligkeit, Farbe gegen Weiß zurückgerechnet
  const near = (x, y) => {
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < width && ny < height && outside[ny * width + nx]) return true;
    }
    return false;
  };
  const rgba = Buffer.alloc(width * height * 4);
  let left = width, right = 0, top = height, bottom = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (outside[index]) continue;
      let alpha = 1;
      if (near(x, y)) alpha = Math.max(0, Math.min(1, (250 - light(index)) / 90));
      if (alpha <= 0.02) continue;
      for (let channel = 0; channel < 3; channel += 1) {
        rgba[index * 4 + channel] = Math.max(0, Math.min(255, Math.round((data[index * 3 + channel] - 255 * (1 - alpha)) / alpha)));
      }
      rgba[index * 4 + 3] = Math.round(alpha * 255);
      if (alpha > 0.3) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    }
  }
  if (SHEETS[name]) {
    const [part, tall] = SHEETS[name];
    // Teile finden: zusammenhängende Flächen der leicht verbreiterten Zeichnung (so bleiben Rebzeilen ein Teil)
    const REACH = 9;
    const solid = new Uint8Array(width * height);
    for (let index = 0; index < width * height; index += 1) solid[index] = rgba[index * 4 + 3] > 76 ? 1 : 0;
    const wide = new Uint8Array(width * height);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      if (!solid[y * width + x]) continue;
      for (let dy = -REACH; dy <= REACH; dy += 1) for (let dx = -REACH; dx <= REACH; dx += 1) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height) wide[ny * width + nx] = 1;
      }
    }
    const label = new Int32Array(width * height);
    const boxes = [];
    for (let start = 0; start < width * height; start += 1) {
      if (!wide[start] || label[start]) continue;
      const id = boxes.length + 1;
      const box = { id, left: width, right: 0, top: height, bottom: 0, count: 0 };
      const queue = [start];
      label[start] = id;
      while (queue.length) {
        const index = queue.pop();
        const x = index % width, y = (index - x) / width;
        if (solid[index]) { box.left = Math.min(box.left, x); box.right = Math.max(box.right, x); box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y); box.count += 1; }
        for (const next of [index + 1, index - 1, index + width, index - width]) {
          if (next < 0 || next >= width * height || label[next] || !wide[next]) continue;
          if (Math.abs((next % width) - x) > 1) continue;
          label[next] = id;
          queue.push(next);
        }
      }
      if (box.count > 400) boxes.push(box);
    }
    boxes.sort((first, second) => first.left - second.left);
    const tallest = Math.max(...boxes.map((item) => item.bottom - item.top + 1));
    for (const [index, item] of boxes.entries()) {
      // nur dieses Teil: was zu einem anderen gehört, wird durchsichtig
      const own = Buffer.from(rgba);
      for (let y = item.top; y <= item.bottom; y += 1) for (let x = item.left; x <= item.right; x += 1) if (label[y * width + x] !== item.id) own[(y * width + x) * 4 + 3] = 0;
      const box = { left: item.left, top: item.top, width: item.right - item.left + 1, height: item.bottom - item.top + 1 };
      await save(own, width, height, box, [Math.round((box.width * tall) / tallest), Math.round((box.height * tall) / tallest)], `${part}-${index + 1}`);
    }
    continue;
  }
  const box = { left, top, width: right - left + 1, height: bottom - top + 1 };
  const scale = SIDE / Math.max(box.width, box.height);
  const size = [Math.round(box.width * scale), Math.round(box.height * scale)];
  await save(rgba, width, height, box, size, name);
}

fs.writeFileSync(path.join(root, "src", "data", "modell.json"), `${JSON.stringify(manifest)}\n`);
