/**
 * Zeichenwerkzeuge für Kartenbilder in Berichten und Kartenexporten: Punkte, Nummern, Schulzeichen,
 * Gebietsnamen, Legende und die Namensschilder der Kitas. Alles wird direkt auf die Zeichenfläche gesetzt –
 * so bleibt es in jeder Größe scharf. Die Namensschilder werden zuerst nur angeordnet (`layoutNameLabels`);
 * gemalt (`paintNameLabels`) werden sie für PDF und Bild, für Word gehen sie als verschiebbare Textfelder
 * ins Dokument (`toImageLabels`).
 */
import type { ImageLabel } from "@/lib/export-tools";

export const INK = "#15181b";
export const VIOLET = "#5b4a9c";
export const NEIGHBOUR = "#7d8288";

export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };

export type Painter = {
  context: CanvasRenderingContext2D;
  /** Bühnen-Bildpunkte → Bildpunkte der Zeichenfläche */
  k: number;
  family: string;
  /** Größe der Bühne in Bühnen-Bildpunkten */
  width: number;
  height: number;
};

export function font(painter: Painter, size: number, weight = 500) {
  painter.context.font = `${weight} ${size * painter.k}px ${painter.family}`;
}

export function overlap(first: Box, second: Box, padding = 3) {
  const width = Math.max(0, Math.min(first.right + padding, second.right) - Math.max(first.left - padding, second.left));
  const height = Math.max(0, Math.min(first.bottom + padding, second.bottom) - Math.max(first.top - padding, second.top));
  return width * height;
}

export function haloText(painter: Painter, text: string, point: Point, size: number, colour: string, weight = 600) {
  const { context, k } = painter;
  font(painter, size, weight);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.strokeStyle = "rgba(255,255,255,0.92)";
  context.lineWidth = 4 * k;
  context.strokeText(text, point.x * k, point.y * k);
  context.fillStyle = colour;
  context.fillText(text, point.x * k, point.y * k);
}

export function dot(painter: Painter, point: Point, radius: number, colour: string, options: { alpha?: number; stroke?: number; shadow?: boolean } = {}) {
  const { context, k } = painter;
  context.save();
  context.globalAlpha = options.alpha ?? 1;
  if (options.shadow) { context.shadowColor = "rgba(21,24,27,0.35)"; context.shadowBlur = 4 * k; context.shadowOffsetY = 1 * k; }
  context.beginPath();
  context.arc(point.x * k, point.y * k, radius * k, 0, Math.PI * 2);
  context.fillStyle = colour;
  context.fill();
  context.shadowColor = "transparent";
  context.lineWidth = (options.stroke ?? 2) * k;
  context.strokeStyle = "#ffffff";
  context.stroke();
  context.restore();
}

/** Punkt mit weißer Nummer. */
export function numberedDot(painter: Painter, point: Point, radius: number, colour: string, number: number | null) {
  dot(painter, point, radius, colour, { stroke: number == null ? 1.8 : 2.2, shadow: true });
  if (number == null) return;
  const { context, k } = painter;
  font(painter, number > 99 ? radius * 0.78 : radius * 0.98, 700);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#ffffff";
  context.fillText(String(number), point.x * k, point.y * k + 0.6 * k);
}

/** Startpunkt einer Erreichbarkeitsfläche: heller Ring mit Nummer – deutlich anders als die gefüllten Kita-Punkte. */
export function originSign(painter: Painter, point: Point, colour: string, text: string) {
  const { context, k } = painter;
  context.save();
  context.beginPath();
  context.arc(point.x * k, point.y * k, 13 * k, 0, Math.PI * 2);
  context.fillStyle = "rgba(255,255,255,0.95)";
  context.fill();
  context.beginPath();
  context.arc(point.x * k, point.y * k, 10 * k, 0, Math.PI * 2);
  context.fillStyle = "#ffffff";
  context.fill();
  context.strokeStyle = colour;
  context.lineWidth = 3.4 * k;
  context.stroke();
  if (text) {
    font(painter, 11.5, 700);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = colour;
    context.fillText(text, point.x * k, point.y * k + 0.6 * k);
  } else {
    context.beginPath();
    context.arc(point.x * k, point.y * k, 3.6 * k, 0, Math.PI * 2);
    context.fillStyle = colour;
    context.fill();
  }
  context.restore();
}

/**
 * Rückt dicht beieinanderliegende Punkte so weit auseinander, dass ihre Nummern lesbar bleiben –
 * höchstens knapp zwei Halbmesser weit vom wahren Ort. Gibt die neuen Orte in gleicher Reihenfolge zurück.
 */
export function spreadPoints(points: Point[], radius: number): { points: Point[]; moved: number } {
  const result = points.map((point) => ({ ...point }));
  const target = radius * 1.8;
  const limit = radius * 1.9;
  for (let round = 0; round < 60; round += 1) {
    let touched = false;
    for (let first = 0; first < result.length; first += 1) {
      for (let second = first + 1; second < result.length; second += 1) {
        let dx = result[second].x - result[first].x;
        let dy = result[second].y - result[first].y;
        let distance = Math.hypot(dx, dy);
        if (distance >= target) continue;
        if (distance < 0.01) { const angle = (first + 1) * 2.399963; dx = Math.cos(angle); dy = Math.sin(angle); distance = 1; }
        const push = ((target - distance) / 2) * 0.55;
        result[first].x -= (dx / distance) * push;
        result[first].y -= (dy / distance) * push;
        result[second].x += (dx / distance) * push;
        result[second].y += (dy / distance) * push;
        touched = true;
      }
    }
    result.forEach((point, index) => {
      const dx = point.x - points[index].x;
      const dy = point.y - points[index].y;
      const distance = Math.hypot(dx, dy);
      if (distance > limit) { point.x = points[index].x + (dx / distance) * limit; point.y = points[index].y + (dy / distance) * limit; }
    });
    if (!touched) break;
  }
  const moved = result.filter((point, index) => Math.hypot(point.x - points[index].x, point.y - points[index].y) > radius * 0.6).length;
  return { points: result, moved };
}

export function schoolSign(painter: Painter, point: Point, letter: string, primary: boolean, size = 19) {
  const { context, k } = painter;
  const half = (size / 2) * k;
  context.save();
  context.shadowColor = "rgba(21,24,27,0.3)";
  context.shadowBlur = 3 * k;
  context.fillStyle = primary ? INK : "#ffffff";
  context.fillRect(point.x * k - half, point.y * k - half, half * 2, half * 2);
  context.shadowColor = "transparent";
  context.lineWidth = 1.5 * k;
  context.strokeStyle = primary ? "#ffffff" : INK;
  context.strokeRect(point.x * k - half, point.y * k - half, half * 2, half * 2);
  font(painter, size * 0.6, 700);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = primary ? "#ffffff" : INK;
  context.fillText(letter, point.x * k, point.y * k + 0.5 * k);
  context.restore();
}

// ---------------------------------------------------------------- Namensschilder

const LABEL_SIZE = 12.5;
const LABEL_LINE = 15;
const LABEL_PAD_X = 6;
const LABEL_PAD_Y = 3.5;
const LABEL_MAX_WIDTH = 184;

function wrapName(painter: Painter, name: string, maxWidth: number) {
  const { context, k } = painter;
  if (context.measureText(name).width / k <= maxWidth) return [name];
  const words = name.split(/(?<=[\s\-/])/u);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && context.measureText(line + word).width / k > maxWidth) { lines.push(line.trimEnd()); line = word; } else line += word;
  }
  if (line) lines.push(line.trimEnd());
  if (lines.length > 2) {
    let last = lines.slice(1).join(" ");
    while (last.length > 4 && context.measureText(`${last}…`).width / k > maxWidth) last = last.slice(0, -1);
    return [lines[0], `${last.trimEnd()}…`];
  }
  return lines;
}

export type NameMarker = { id: string; name: string; point: Point; colour: string };
export type NameLabel = {
  marker: NameMarker;
  lines: string[];
  box: Box;
  /** Führungslinie vom Punktrand zum Schild – nur wenn das Schild Abstand zum Punkt hat */
  line?: { x1: number; y1: number; x2: number; y2: number };
};

/**
 * Ordnet die Namensschilder so an, dass sie weder einander noch die Punkte, die Legende oder andere
 * Beschriftungen verdecken. Findet ein Schild keinen freien Platz, entfällt es (`dropped`) –
 * Nummer und Tabelle verbinden den Punkt dann trotzdem mit seinem Namen.
 * In dichten Gruppen weichen die Schilder nach außen aus (weg von der Mitte der Nachbarn), und keine
 * Führungslinie läuft über einen anderen Punkt. `crowded` meldet, dass trotzdem zu viele Schilder weit
 * von ihrem Punkt stehen – dann ist die Karte mit Nummern allein besser lesbar.
 */
export function layoutNameLabels(painter: Painter, markers: NameMarker[], radius: number, obstacles: Box[]): { labels: NameLabel[]; dropped: number; crowded: boolean } {
  const { context, k, width, height } = painter;
  font(painter, LABEL_SIZE, 500);
  const entries = markers
    .filter((marker) => marker.point.x >= 0 && marker.point.y >= 0 && marker.point.x <= width && marker.point.y <= height)
    .map((marker) => {
      const lines = wrapName(painter, marker.name, LABEL_MAX_WIDTH);
      const textWidth = Math.max(...lines.map((line) => context.measureText(line).width / k));
      const near = markers.filter((other) => Math.hypot(other.point.x - marker.point.x, other.point.y - marker.point.y) < 130);
      const centreX = near.reduce((sum, other) => sum + other.point.x, 0) / near.length;
      const centreY = near.reduce((sum, other) => sum + other.point.y, 0) / near.length;
      const offset = Math.hypot(marker.point.x - centreX, marker.point.y - centreY);
      return {
        marker, lines,
        width: textWidth + LABEL_PAD_X * 2,
        height: lines.length * LABEL_LINE + LABEL_PAD_Y * 2,
        crowd: markers.filter((other) => Math.hypot(other.point.x - marker.point.x, other.point.y - marker.point.y) < 90).length,
        // Richtung weg von der Mitte der Nachbarn – nur wenn der Punkt nicht selbst die Mitte ist
        outward: near.length > 2 && offset > radius * 0.8 ? Math.atan2(marker.point.y - centreY, marker.point.x - centreX) : null as number | null,
        offset,
      };
    })
    // einsame Punkte zuerst (sie bekommen ihr Schild direkt nebenan), die dichten Gruppen füllen die Lücken
    .sort((first, second) => first.crowd - second.crowd || second.offset - first.offset || first.marker.point.y - second.marker.point.y);

  const markerBoxes = markers.map(({ point }) => ({ left: point.x - radius - 1, top: point.y - radius - 1, right: point.x + radius + 1, bottom: point.y + radius + 1 }));
  const placed: Box[] = obstacles.slice();
  const steps = 16;
  const angles = Array.from({ length: steps }, (_, index) => {
    // rechts, links, oben, unten zuerst, dann die Zwischenrichtungen
    const order = [0, 8, 12, 4, 14, 2, 10, 6, 15, 1, 9, 7, 13, 3, 11, 5][index];
    return (order / steps) * Math.PI * 2;
  });
  const distances = [radius + 4, radius + 14, radius + 28, radius + 46, radius + 68, radius + 94, radius + 124, radius + 158, radius + 196, radius + 240];
  const labels: NameLabel[] = [];
  let dropped = 0;
  let far = 0;
  const turn = (first: number, second: number) => Math.abs(Math.atan2(Math.sin(first - second), Math.cos(first - second)));
  // Abstand eines Punkts zur Strecke – für Führungslinien, die keinen anderen Punkt kreuzen sollen
  const toSegment = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const span = dx * dx + dy * dy;
    const t = span ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / span)) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };

  for (const entry of entries) {
    const { point } = entry.marker;
    let found: Box | null = null;
    const outward = entry.outward;
    const order = outward == null ? angles : angles.slice().sort((first, second) => turn(first, outward) - turn(second, outward));
    search: for (const distance of distances) {
      for (const angle of order) {
        const horizontal = Math.cos(angle);
        const vertical = Math.sin(angle);
        const left = point.x + horizontal * distance - (horizontal < -0.25 ? entry.width : horizontal > 0.25 ? 0 : entry.width / 2);
        const top = point.y + vertical * distance - (vertical < -0.25 ? entry.height : vertical > 0.25 ? 0 : entry.height / 2);
        const box = { left, top, right: left + entry.width, bottom: top + entry.height };
        if (box.left < 5 || box.top < 5 || box.right > width - 5 || box.bottom > height - 5) continue;
        if (placed.some((other) => overlap(box, other, 2) > 0)) continue;
        if (markerBoxes.some((other) => overlap(box, other, 1) > 0)) continue;
        const endX = Math.max(box.left, Math.min(point.x, box.right));
        const endY = Math.max(box.top, Math.min(point.y, box.bottom));
        if (Math.hypot(endX - point.x, endY - point.y) > radius + 7
          && markers.some((other) => other !== entry.marker && toSegment(other.point.x, other.point.y, point.x, point.y, endX, endY) < radius * 0.85)) continue;
        found = box;
        break search;
      }
    }
    if (!found) { dropped += 1; continue; }
    placed.push(found);
    const targetX = Math.max(found.left, Math.min(point.x, found.right));
    const targetY = Math.max(found.top, Math.min(point.y, found.bottom));
    const length = Math.hypot(targetX - point.x, targetY - point.y);
    const label: NameLabel = { marker: entry.marker, lines: entry.lines, box: found };
    if (length > radius + 62) far += 1;
    if (length > radius + 7) {
      label.line = {
        x1: point.x + ((targetX - point.x) / length) * radius,
        y1: point.y + ((targetY - point.y) / length) * radius,
        x2: targetX, y2: targetY,
      };
    }
    labels.push(label);
  }
  const total = entries.length;
  return { labels, dropped, crowded: total >= 10 && dropped + far > Math.max(3, total * 0.3) };
}

/** Malt die angeordneten Namensschilder: erst alle Führungslinien, dann die Schilder. */
export function paintNameLabels(painter: Painter, labels: NameLabel[]) {
  const { context, k } = painter;
  context.save();
  context.lineCap = "round";
  for (const { line } of labels) {
    if (!line) continue;
    context.beginPath();
    context.moveTo(line.x1 * k, line.y1 * k);
    context.lineTo(line.x2 * k, line.y2 * k);
    context.strokeStyle = "rgba(255,255,255,0.9)";
    context.lineWidth = 3 * k;
    context.stroke();
    context.strokeStyle = "rgba(21,24,27,0.7)";
    context.lineWidth = 1.1 * k;
    context.stroke();
  }
  for (const { box, lines } of labels) {
    const boxWidth = box.right - box.left;
    const boxHeight = box.bottom - box.top;
    context.fillStyle = "rgba(255,255,255,0.97)";
    context.fillRect(box.left * k, box.top * k, boxWidth * k, boxHeight * k);
    context.strokeStyle = "rgba(21,24,27,0.3)";
    context.lineWidth = 0.8 * k;
    context.strokeRect(box.left * k, box.top * k, boxWidth * k, boxHeight * k);
    font(painter, LABEL_SIZE, 500);
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.fillStyle = INK;
    lines.forEach((line, index) => context.fillText(line, (box.left + LABEL_PAD_X) * k, (box.top + LABEL_PAD_Y + LABEL_LINE * (index + 0.5)) * k + 0.5 * k));
  }
  context.restore();
}

/** Namensschilder als Anteile der Bildgröße – daraus werden in Word verschiebbare Textfelder. */
export function toImageLabels(painter: Painter, labels: NameLabel[]): ImageLabel[] {
  const { width, height } = painter;
  return labels.map(({ marker, lines, box, line }) => ({
    text: marker.name,
    x: box.left / width,
    y: box.top / height,
    width: (box.right - box.left) / width,
    height: (box.bottom - box.top) / height,
    wrap: lines.length > 1,
    line: line ? { x1: line.x1 / width, y1: line.y1 / height, x2: line.x2 / width, y2: line.y2 / height } : undefined,
  }));
}

/** Quellenangabe unten rechts; gibt die belegte Fläche zurück. */
export function drawCredit(painter: Painter, text: string): Box {
  const { context, k, width, height } = painter;
  context.save();
  font(painter, 9.5, 400);
  let shown = text;
  const limit = width * 0.62;
  while (shown.length > 12 && context.measureText(shown).width / k > limit) shown = `${shown.slice(0, -2).trimEnd()}…`;
  const textWidth = context.measureText(shown).width / k;
  const box: Box = { left: width - textWidth - 12, top: height - 17, right: width, bottom: height };
  context.fillStyle = "rgba(255,255,255,0.82)";
  context.fillRect(box.left * k, box.top * k, (box.right - box.left) * k, (box.bottom - box.top) * k);
  context.fillStyle = "#3a3f45";
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillText(shown, (box.left + 6) * k, (box.top + 8.5) * k);
  context.restore();
  return box;
}

// ---------------------------------------------------------------- Legende

function isLight(colour: string) {
  const hex = /^#([0-9a-f]{6})$/i.exec(colour)?.[1];
  if (!hex) return false;
  const [red, green, blue] = [0, 2, 4].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return 0.299 * red + 0.587 * green + 0.114 * blue > 170;
}

export type LegendItem = { kind: "dot" | "pale" | "ring" | "primary" | "secondary" | "number" | "text" | "line" | "area"; colour?: string; label: string };

const LEGEND_SIZE = 12;
const LEGEND_ROW = 20;

/**
 * Legende unten links, bei Bedarf mehrzeilig; gibt die belegte Fläche zurück, damit Namensschilder ihr ausweichen.
 * `maxWidth`: größte Breite in Bühnen-Bildpunkten.
 */
export function drawLegend(painter: Painter, items: LegendItem[], measureOnly = false, maxWidth = painter.width - 20, lift = 0): Box | null {
  if (!items.length) return null;
  const { context, k, height } = painter;
  font(painter, LEGEND_SIZE, 500);
  const gap = 16;
  const widths = items.map((item) => (item.kind === "text" ? 0 : 20) + context.measureText(item.label).width / k);
  // Zeilen füllen
  const rows: number[][] = [[]];
  let rowWidth = 0;
  widths.forEach((itemWidth, index) => {
    const needed = itemWidth + (rows[rows.length - 1].length ? gap : 0);
    if (rows[rows.length - 1].length && rowWidth + needed > maxWidth - 22) { rows.push([]); rowWidth = 0; }
    rowWidth += itemWidth + (rows[rows.length - 1].length ? gap : 0);
    rows[rows.length - 1].push(index);
  });
  const total = Math.max(...rows.map((row) => row.reduce((sum, index) => sum + widths[index], 0) + gap * (row.length - 1))) + 22;
  const boxHeight = rows.length * LEGEND_ROW + 8;
  const box = { left: 10, top: height - boxHeight - 10 - lift, right: 10 + total, bottom: height - 10 - lift };
  if (measureOnly) return box;
  context.save();
  context.fillStyle = "rgba(255,255,255,0.97)";
  context.fillRect(box.left * k, box.top * k, total * k, boxHeight * k);
  context.strokeStyle = INK;
  context.lineWidth = 1 * k;
  context.strokeRect(box.left * k, box.top * k, total * k, boxHeight * k);
  rows.forEach((row, rowIndex) => {
    let x = box.left + 11;
    const y = box.top + 4 + LEGEND_ROW * (rowIndex + 0.5);
    for (const index of row) {
      const item = items[index];
      if (item.kind === "dot") dot(painter, { x: x + 6, y }, 5.5, item.colour ?? INK, { stroke: 1.5 });
      if (item.kind === "pale") dot(painter, { x: x + 6, y }, 4.5, item.colour ?? NEIGHBOUR, { stroke: 1.2, alpha: 0.85 });
      if (item.kind === "ring") {
        context.beginPath();
        context.arc((x + 6) * k, y * k, 5 * k, 0, Math.PI * 2);
        context.fillStyle = "#ffffff";
        context.fill();
        context.strokeStyle = item.colour ?? INK;
        context.lineWidth = 2.4 * k;
        context.stroke();
      }
      if (item.kind === "primary") schoolSign(painter, { x: x + 6, y }, "G", true, 13);
      if (item.kind === "secondary") schoolSign(painter, { x: x + 6, y }, "S", false, 13);
      if (item.kind === "line") {
        context.beginPath();
        context.moveTo(x * k, y * k);
        context.lineTo((x + 13) * k, y * k);
        // helle Linien (Grenzen auf dem Luftbild) bekommen im weißen Legendenfeld einen dunklen Rand
        if (isLight(item.colour ?? INK)) {
          context.strokeStyle = INK;
          context.lineWidth = 4.6 * k;
          context.stroke();
        }
        context.strokeStyle = item.colour ?? INK;
        context.lineWidth = 2.6 * k;
        context.stroke();
      }
      if (item.kind === "area") {
        context.globalAlpha = 0.28;
        context.fillStyle = item.colour ?? INK;
        context.fillRect(x * k, (y - 5) * k, 13 * k, 10 * k);
        context.globalAlpha = 1;
        context.strokeStyle = item.colour ?? INK;
        context.lineWidth = 1.6 * k;
        context.strokeRect(x * k, (y - 5) * k, 13 * k, 10 * k);
      }
      if (item.kind === "number") {
        dot(painter, { x: x + 6, y }, 6.5, INK, { stroke: 1.5 });
        font(painter, 8, 700);
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillStyle = "#ffffff";
        context.fillText("1", (x + 6) * k, y * k + 0.5 * k);
      }
      font(painter, LEGEND_SIZE, 500);
      context.textAlign = "left";
      context.textBaseline = "middle";
      context.fillStyle = INK;
      context.fillText(item.label, (x + (item.kind === "text" ? 0 : 20)) * k, y * k + 0.5 * k);
      x += widths[index] + gap;
    }
  });
  context.restore();
  return box;
}
