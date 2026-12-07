/**
 * Raster unter dem Zeiger – gemeinsame Werkzeuge für die Bewegungen der Seite.
 *
 * Leitgedanke: In Ruhe ist die Seite ein Planwerk. Wo der Zeiger steht, zeigt sie ihr Raster – und zwar nach der
 * Regel des Zeichens (src/components/zeichen.tsx): Vom Zeiger als Standort aus ändert sich das Maß der Felder mit
 * der Entfernung, gezählt entlang der Straßen (daher die Raute). Bilder zerfallen dabei selbst in Kacheln – die
 * mittlere rückt näher, die um sie weichen zurück –, Knöpfe füllen sich vom Zeiger aus.
 */

/** Rastermaß in CSS-Pixeln, wie im Zeichen */
export const CELL = 6;
export const RED = "#b3121c";

export const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
export const smooth = (value: number) => { const t = clamp01(value); return t * t * (3 - 2 * t); };
export const easeOut = (value: number) => 1 - (1 - clamp01(value)) ** 3;
export const easeInOut = (value: number) => { const t = clamp01(value); return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; };

export function prefersCalm() {
  return typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Ein Bild, in Felder zerlegt: je Feld die mittlere Farbe (RGBA). Ursprung des Rasters im Bildkasten: ox, oy. */
export type Grid = { cols: number; rows: number; ox: number; oy: number; data: Uint8ClampedArray };

/**
 * Zerlegt ein Bild so in Felder, wie es im Kasten (width × height) mit object-fit: cover steht. ax/ay sind der Anker
 * (0 = links/oben, 1 = rechts/unten); das Raster schließt am Anker bündig ab, damit die Felder auf der Grundlinie
 * bzw. am Rand stehen.
 */
export function sampleImage(image: HTMLImageElement, width: number, height: number, ax: number, ay: number): Grid | null {
  if (!image.naturalWidth || width < CELL || height < CELL) return null;
  const cols = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const ox = Math.round((width - cols * CELL) * ax);
  const oy = Math.round((height - rows * CELL) * ay);
  // Lage des ganzen Bildes im Kasten (object-fit: cover). Gezeichnet wird ohne Quellausschnitt: dessen Maße
  // zählt der Browser bei srcset-Bildern in Dateipixeln, naturalWidth dagegen in CSS-Pixeln.
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const shownWidth = image.naturalWidth * scale;
  const shownHeight = image.naturalHeight * scale;
  const left = (width - shownWidth) * ax;
  const top = (height - shownHeight) * ay;
  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  try {
    context.drawImage(image, (left - ox) / CELL, (top - oy) / CELL, shownWidth / CELL, shownHeight / CELL);
    return { cols, rows, ox, oy, data: context.getImageData(0, 0, cols, rows).data };
  } catch {
    return null;
  }
}

/** Leinwand auf Gerätepixel einstellen; gibt den Maßstab zurück */
export function sizeCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  return ratio;
}

/** Ein Feld ganz füllen (Gerätepixel, lückenlos zum Nachbarfeld) */
export function fillCell(context: CanvasRenderingContext2D, ratio: number, x: number, y: number) {
  const left = Math.round(x * ratio);
  const top = Math.round(y * ratio);
  context.fillRect(left, top, Math.round((x + CELL) * ratio) - left, Math.round((y + CELL) * ratio) - top);
}

/** Einen Block mit Kantenlänge edge mittig ins Feld setzen – auf ganze Gerätepixel, damit er scharf bleibt */
export function fillBlock(context: CanvasRenderingContext2D, ratio: number, x: number, y: number, edge: number) {
  const size = Math.round(edge * ratio);
  if (size <= 0) return;
  const inset = Math.floor((Math.round(CELL * ratio) - size) / 2);
  context.fillRect(Math.round(x * ratio) + inset, Math.round(y * ratio) + inset, size, size);
}

/* ---------------------------------------------------------------------------------------------------------------
   Lupe: Das Bild selbst zerfällt in Kacheln. Unter dem Zeiger rückt die mittlere Kachel leicht näher (sie wird
   größer), die Kacheln um sie weichen zurück (sie werden kleiner, dazwischen erscheint der Grund) und kommen mit
   der Entfernung wellenförmig auf ihr Maß zurück – weiter weg ist das Bild unverändert.
   --------------------------------------------------------------------------------------------------------------- */

/** Kacheln über einem Kasten (size = Kachelmaß, ein Vielfaches des Rasterfelds); das Raster schließt am Anker bündig ab */
export type Tiles = { size: number; cols: number; rows: number; ox: number; oy: number };

export function tileGrid(width: number, height: number, ax: number, ay: number, size: number): Tiles {
  const cols = Math.ceil(width / size);
  const rows = Math.ceil(height / size);
  return { size, cols, rows, ox: Math.round((width - cols * size) * ax), oy: Math.round((height - rows * size) * ay) };
}

/**
 * Das Bild so auf eine eigene Leinwand gezeichnet, wie es im Kasten (boxWidth × boxHeight, object-fit: cover, Anker
 * ax/ay) steht – in Gerätepixeln der Zielleinwand. Aus ihr werden die Kacheln geschnitten. mask kann danach noch
 * einen Auslauf anbringen (Titelbild).
 */
export function imageSheet(image: HTMLImageElement, target: HTMLCanvasElement, ratio: number, boxWidth: number, boxHeight: number, ax: number, ay: number, mask?: (context: CanvasRenderingContext2D, width: number, height: number) => void): HTMLCanvasElement | null {
  if (!image.naturalWidth || !image.complete) return null;
  const sheet = document.createElement("canvas");
  sheet.width = target.width;
  sheet.height = target.height;
  const context = sheet.getContext("2d");
  if (!context) return null;
  const scale = Math.max(boxWidth / image.naturalWidth, boxHeight / image.naturalHeight);
  const shownWidth = image.naturalWidth * scale;
  const shownHeight = image.naturalHeight * scale;
  context.imageSmoothingQuality = "high";
  try {
    // ohne Quellausschnitt, siehe sampleImage
    context.drawImage(image, (boxWidth - shownWidth) * ax * ratio, (boxHeight - shownHeight) * ay * ratio, shownWidth * ratio, shownHeight * ratio);
  } catch {
    return null;
  }
  mask?.(context, sheet.width, sheet.height);
  return sheet;
}

/**
 * Maßänderung einer Kachel unter der Lupe. distance = Entfernung vom Zeiger in Kacheln, entlang der Straßen gezählt;
 * reach = wo die Welle ausläuft. Mitte +0,36 (näher), erster Ring −0,34 (zurück), dann weich auf 0.
 */
export function lensDelta(distance: number, reach: number) {
  if (distance >= reach) return 0;
  const lift = smooth(1 - distance);
  const trough = smooth((distance - 0.35) / 1.1) * (1 - smooth((distance - 1.45) / (reach - 1.45)));
  return 0.36 * lift - 0.34 * trough;
}

/** Maßänderung durch eine Welle, deren Kamm gerade bei reach steht (Klick): ein schmaler Ring weicht zurück */
export function waveDelta(distance: number, reach: number, strength: number) {
  const offset = Math.abs(distance - reach) / 1.7;
  return offset >= 1 ? 0 : -0.36 * smooth(1 - offset) * strength;
}

/**
 * Zeichnet alle Kacheln neu, deren Maß sich ändert: erst den Grund über ihre Fläche, dann die Kachel aus sheet,
 * um ihre Mitte vergrößert oder verkleinert – zurückweichende zuerst, nähere obenauf. Eine nähere Kachel liegt wie
 * ein Kärtchen auf dem Blatt: eigener Grund, darunter ein leiser Schatten.
 */
export function paintTiles(context: CanvasRenderingContext2D, sheet: HTMLCanvasElement, ratio: number, tiles: Tiles, ground: string, range: [number, number, number, number], delta: (col: number, row: number) => number) {
  const changed: [number, number, number][] = [];
  for (let row = Math.max(0, range[2]); row <= Math.min(tiles.rows - 1, range[3]); row += 1) {
    for (let col = Math.max(0, range[0]); col <= Math.min(tiles.cols - 1, range[1]); col += 1) {
      const change = delta(col, row);
      if (Math.abs(change) > 0.004) changed.push([col, row, change]);
    }
  }
  if (!changed.length) return;
  changed.sort((a, b) => a[2] - b[2]);
  const { size } = tiles;
  const box = (col: number, row: number) => {
    const left = Math.max(0, Math.round((tiles.ox + col * size) * ratio));
    const top = Math.max(0, Math.round((tiles.oy + row * size) * ratio));
    const right = Math.min(sheet.width, Math.round((tiles.ox + (col + 1) * size) * ratio));
    const bottom = Math.min(sheet.height, Math.round((tiles.oy + (row + 1) * size) * ratio));
    return [left, top, right - left, bottom - top];
  };
  context.globalAlpha = 1;
  context.fillStyle = ground;
  for (const [col, row] of changed) {
    const [left, top, width, height] = box(col, row);
    if (width > 0 && height > 0) context.fillRect(left, top, width, height);
  }
  context.imageSmoothingQuality = "high";
  for (const [col, row, change] of changed) {
    const [left, top, width, height] = box(col, row);
    if (width <= 0 || height <= 0) continue;
    const scale = 1 + change;
    const cx = (tiles.ox + (col + 0.5) * size) * ratio;
    const cy = (tiles.oy + (row + 0.5) * size) * ratio;
    const x = cx + (left - cx) * scale;
    const y = cy + (top - cy) * scale;
    if (change > 0.02) {
      const lift = Math.min(1, change / 0.3);
      context.shadowColor = `rgba(21,24,27,${(0.3 * lift).toFixed(3)})`;
      context.shadowBlur = 7 * ratio * lift;
      context.shadowOffsetY = 2.5 * ratio * lift;
      context.fillRect(x, y, width * scale, height * scale);
      context.shadowColor = "transparent";
      context.shadowBlur = 0;
      context.shadowOffsetY = 0;
    }
    context.drawImage(sheet, left, top, width, height, x, y, width * scale, height * scale);
  }
}
