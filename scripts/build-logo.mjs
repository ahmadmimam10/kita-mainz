/**
 * Zeichen der Seite: Baublöcke im Stadtraster um einen roten Standort.
 *
 * Jedes Quadrat ist ein Baublock im Raster der Stadt, das rote in der Mitte der Standort. Je weiter ein Block
 * vom Standort entfernt ist – gezählt in Blöcken entlang der Straßen, nicht in Luftlinie –, desto kleiner ist
 * er gezeichnet; nach vier Blöcken endet das Zeichen. So entsteht die Raute, die eine Erreichbarkeitsfläche
 * in einem Straßenraster hat. Eine einzige Regel bestimmt alle Maße:
 *
 *   Rastermaß 6; der rote Standort füllt sein Feld (6), danach in Zweierschritten 4, 4, 2, 2
 *
 * Feld und Kanten sind gerade, also liegt jede Kante auf einem ganzen Pixel – das Zeichen ist bei 42 px
 * pixelgenau scharf. Im Seitenkopf wird es als SVG im Dokument gezeichnet (src/components/zeichen.tsx, gleiche Regel).
 *
 * Das Favicon ist der Kern desselben Zeichens (5 × 5 Felder, drei Blöcke weit) auf Papiergrund.
 * Alles ist gerechnet, es gibt keine Bilddatei als Vorlage:
 *
 *   node scripts/build-logo.mjs            schreibt public/zeichen.svg, public/favicon.svg, public/favicon.png
 *   node scripts/build-logo.mjs <ordner>   legt zusätzlich eine Probeansicht in <ordner> ab
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INK = "#15181b";
const RED = "#b3121c";
const PAPER = "#f3f3ef";
const PITCH = 6;

/**
 * @param {object} plan  cells: Felder je Seite (ungerade), reach: Entfernung des äußersten Blocks,
 *                       margin: Rand um das Raster, paper: Blattfarbe als Grund (nur fürs Favicon –
 *                       im Seitenkopf steht das Zeichen auf dem Papier der Seite)
 */
function mark({ cells, reach, margin = 0, paper = null }) {
  const side = cells * PITCH + margin * 2;
  const mid = (cells - 1) / 2;
  let ink = "";
  let red = "";
  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      const distance = Math.abs(col - mid) + Math.abs(row - mid);
      if (distance > reach) continue;
      const edge = PITCH - 2 * Math.ceil(distance / 2);
      const x = margin + col * PITCH + (PITCH - edge) / 2;
      const y = margin + row * PITCH + (PITCH - edge) / 2;
      const block = `M${x} ${y}h${edge}v${edge}h${-edge}z`;
      if (distance === 0) red += block;
      else ink += block;
    }
  }
  const ground = paper ? `<path fill="${paper}" d="M0 0h${side}v${side}H0z"/>` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" width="${side}" height="${side}" shape-rendering="crispEdges">${ground}<path fill="${INK}" d="${ink}"/><path fill="${RED}" d="${red}"/></svg>`;
  return { side, svg };
}

// Seitenkopf: 7 × 7 Felder = 42 Einheiten, im Kopf 42 px groß (eine Einheit = ein Pixel)
const full = mark({ cells: 7, reach: 4 });
// Favicon: der Kern des Zeichens auf Papiergrund, 32 Einheiten
const small = mark({ cells: 5, reach: 3, margin: 1, paper: PAPER });

fs.writeFileSync(path.join(root, "public", "zeichen.svg"), full.svg);
fs.writeFileSync(path.join(root, "public", "favicon.svg"), small.svg);
const png = (logo, size) => sharp(Buffer.from(logo.svg), { density: (72 * size) / logo.side }).resize(size, size).png();
await png(small, 96).toFile(path.join(root, "public", "favicon.png"));
console.log(`zeichen.svg ${full.svg.length} Zeichen · favicon.svg ${small.svg.length} Zeichen`);

// Probeansicht: beide Fassungen in den Größen, in denen sie gebraucht werden, auf dem Papierton der Seite
const proof = process.argv[2];
if (proof) {
  const sizes = [[full, 336], [full, 84], [full, 42], [small, 96], [small, 32], [small, 16]];
  let x = 28;
  const parts = [];
  for (const [logo, size] of sizes) {
    parts.push({ input: await png(logo, size).toBuffer(), left: x, top: 28 });
    x += size + 32;
  }
  await sharp({ create: { width: x, height: 392, channels: 4, background: PAPER } }).composite(parts).png().toFile(path.join(proof, "logo-probe.png"));
  console.log("Probe:", path.join(proof, "logo-probe.png"));
}
