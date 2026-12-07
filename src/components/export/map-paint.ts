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

/** Startpunkt einer Erreichbarkeitsfläche: helles Quadrat mit farbigem Rand und Nummer – der „Standort“ der Seite,
 *  deutlich anders als die runden Kita-Punkte. */
export function originSign(painter: Painter, point: Point, colour: string, text: string) {
  const { context, k } = painter;
  context.save();
  context.fillStyle = "rgba(255,255,255,0.95)";
  context.fillRect((point.x - 12.5) * k, (point.y - 12.5) * k, 25 * k, 25 * k);
  context.fillStyle = "#ffffff";
  context.fillRect((point.x - 9.5) * k, (point.y - 9.5) * k, 19 * k, 19 * k);
  context.strokeStyle = colour;
  context.lineWidth = 3.4 * k;
  context.strokeRect((point.x - 9.5) * k, (point.y - 9.5) * k, 19 * k, 19 * k);
  if (text) {
    font(painter, 11.5, 700);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = colour;
    context.fillText(text, point.x * k, point.y * k + 0.6 * k);
  } else {
    context.fillStyle = colour;
    context.fillRect((point.x - 3.5) * k, (point.y - 3.5) * k, 7 * k, 7 * k);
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
 * Beschriftungen verdecken. Regeln:
 *  – Ein Schild steht direkt am Punkt oder ist mit einer Führungslinie verbunden (immer, sobald eine Lücke bleibt).
 *  – Keine Führungslinie läuft unter einem Schild hindurch.
 *  – Linien meiden andere Punkte und kreuzen einander nicht; nur wenn ein Punkt mitten in einer dichten Gruppe
 *    sonst gar kein Schild bekäme, darf seine Linie an einem Nachbarpunkt vorbeiführen (sie wird unter den
 *    Punkten gezeichnet).
 *  – In dichten Gruppen weichen die Schilder nach außen aus (weg von der Mitte der Nachbarn).
 * Jedes Schild nimmt den günstigsten freien Platz (kurze Linie, keine Berührung); die Anordnung wird in mehreren
 * Reihenfolgen versucht, die beste gewinnt. Findet ein Schild trotzdem keinen Platz, entfällt es (`dropped`).
 */
export function layoutNameLabels(painter: Painter, markers: NameMarker[], radius: number, obstacles: Box[]): { labels: NameLabel[]; dropped: number } {
  const { context, k, width, height } = painter;
  font(painter, LABEL_SIZE, 500);
  type Entry = { marker: NameMarker; lines: string[]; width: number; height: number; crowd: number; outward: number | null; offset: number };
  type Line = { x1: number; y1: number; x2: number; y2: number };
  const inside = markers.filter((marker) => marker.point.x >= 0 && marker.point.y >= 0 && marker.point.x <= width && marker.point.y <= height);
  const entries: Entry[] = inside.map((marker) => {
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
      outward: near.length > 2 && offset > radius * 0.8 ? Math.atan2(marker.point.y - centreY, marker.point.x - centreX) : null,
      offset,
    };
  });

  const markerBoxes = markers.map(({ point }) => ({ left: point.x - radius - 1, top: point.y - radius - 1, right: point.x + radius + 1, bottom: point.y + radius + 1 }));
  const steps = 16;
  // rechts, links, oben, unten zuerst, dann die Zwischenrichtungen
  const angles = [0, 8, 12, 4, 14, 2, 10, 6, 15, 1, 9, 7, 13, 3, 11, 5].map((order) => (order / steps) * Math.PI * 2);
  const distances = [radius + 4, radius + 12, radius + 22, radius + 36, radius + 54, radius + 76, radius + 102, radius + 132, radius + 168, radius + 210, radius + 260, radius + 320];
  const turn = (first: number, second: number) => Math.abs(Math.atan2(Math.sin(first - second), Math.cos(first - second)));
  const toSegment = (px: number, py: number, line: Line) => {
    const dx = line.x2 - line.x1;
    const dy = line.y2 - line.y1;
    const span = dx * dx + dy * dy;
    const t = span ? Math.max(0, Math.min(1, ((px - line.x1) * dx + (py - line.y1) * dy) / span)) : 0;
    return Math.hypot(px - (line.x1 + t * dx), py - (line.y1 + t * dy));
  };
  const side = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const cross = (first: Line, second: Line) => {
    const d1 = side(second.x1, second.y1, second.x2, second.y2, first.x1, first.y1);
    const d2 = side(second.x1, second.y1, second.x2, second.y2, first.x2, first.y2);
    const d3 = side(first.x1, first.y1, first.x2, first.y2, second.x1, second.y1);
    const d4 = side(first.x1, first.y1, first.x2, first.y2, second.x2, second.y2);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  };
  const hitsBox = (line: Line, box: Box, pad: number) => {
    const left = box.left - pad;
    const top = box.top - pad;
    const right = box.right + pad;
    const bottom = box.bottom + pad;
    const within = (x: number, y: number) => x > left && x < right && y > top && y < bottom;
    if (within(line.x1, line.y1) || within(line.x2, line.y2)) return true;
    return cross(line, { x1: left, y1: top, x2: right, y2: top }) || cross(line, { x1: right, y1: top, x2: right, y2: bottom })
      || cross(line, { x1: right, y1: bottom, x2: left, y2: bottom }) || cross(line, { x1: left, y1: bottom, x2: left, y2: top });
  };

  // ---- Dichte Gruppen: Punkte, die so eng stehen, dass kein Schild dazwischen passt. Ihre Schilder kommen in
  // Spalten links und rechts der Gruppe – untereinander, bündig, mit Linie zum Punkt (wie eine Randbeschriftung).
  const link = radius * 2 + 26;
  const groupOf = new Map<NameMarker, number>();
  inside.forEach((marker, index) => groupOf.set(marker, index));
  for (let changed = true; changed;) {
    changed = false;
    for (const first of inside) for (const second of inside) {
      if (first === second || groupOf.get(first) === groupOf.get(second)) continue;
      if (Math.hypot(first.point.x - second.point.x, first.point.y - second.point.y) < link) {
        const target = Math.min(groupOf.get(first) as number, groupOf.get(second) as number);
        const source = Math.max(groupOf.get(first) as number, groupOf.get(second) as number);
        inside.forEach((marker) => { if (groupOf.get(marker) === source) groupOf.set(marker, target); });
        changed = true;
      }
    }
  }
  const step = LABEL_LINE + LABEL_PAD_Y * 2 + 3;
  type Placed = { entry: Entry; box: Box; line?: Line; cost: number };
  const entryOf = new Map(entries.map((entry) => [entry.marker, entry]));
  const leaderTo = (point: Point, box: Box): { line?: Line; gap: number } => {
    const endX = Math.max(box.left, Math.min(point.x, box.right));
    const endY = Math.max(box.top, Math.min(point.y, box.bottom));
    const length = Math.hypot(endX - point.x, endY - point.y);
    const gap = Math.max(0, length - radius);
    if (gap <= 5.5) return { gap };
    return { gap, line: { x1: point.x + ((endX - point.x) / length) * radius, y1: point.y + ((endY - point.y) / length) * radius, x2: endX, y2: endY } };
  };
  // Eine Spalte: Schilder in der Höhenfolge ihrer Punkte untereinander, möglichst auf Höhe des Punkts;
  // kreuzen sich zwei Linien, tauschen die beiden Schilder den Platz.
  const column = (members: NameMarker[], align: "left" | "right", x: number, shift: number): Placed[] => {
    let order = members.slice().sort((first, second) => first.point.y - second.point.y);
    let result: Placed[] = [];
    for (let round = 0; round < 40; round += 1) {
      const items = order.map((marker) => entryOf.get(marker) as Entry);
      const centres: number[] = [];
      items.forEach((entry, index) => {
        const wanted = entry.marker.point.y;
        centres.push(index ? Math.max(wanted, centres[index - 1] + (items[index - 1].height + entry.height) / 2 + 3) : wanted);
      });
      const drift = centres.reduce((sum, centre, index) => sum + centre - items[index].marker.point.y, 0) / Math.max(1, centres.length);
      let move = -drift + shift * step;
      const first = centres[0] + move - items[0].height / 2;
      const last = centres[centres.length - 1] + move + items[items.length - 1].height / 2;
      if (first < 6) move += 6 - first;
      else if (last > height - 6) move -= last - (height - 6);
      result = items.map((entry, index) => {
        const centre = centres[index] + move;
        const left = align === "right" ? x - entry.width : x;
        const box = { left, top: centre - entry.height / 2, right: left + entry.width, bottom: centre + entry.height / 2 };
        const { line, gap } = leaderTo(entry.marker.point, box);
        return { entry, box, line, cost: gap };
      });
      let swapped = false;
      outer: for (let a = 0; a < result.length; a += 1) for (let b = a + 1; b < result.length; b += 1) {
        const one = result[a].line;
        const two = result[b].line;
        if (one && two && cross(one, two)) { [order[a], order[b]] = [order[b], order[a]]; swapped = true; break outer; }
      }
      if (!swapped) break;
    }
    return result;
  };

  const fixed: Placed[] = [];
  const columnsOf = new Map<number, Column[]>();
  type Column = { x: number; align: "left" | "right"; ys: number[] };
  const groupIds = [...new Set(groupOf.values())]
    .map((id) => ({ id, members: inside.filter((marker) => groupOf.get(marker) === id) }))
    .filter((group) => group.members.length >= 5)
    .sort((first, second) => second.members.length - first.members.length);
  for (const { id, members } of groupIds) {
    const left = Math.min(...members.map((marker) => marker.point.x));
    const right = Math.max(...members.map((marker) => marker.point.x));
    const byX = members.slice().sort((first, second) => first.point.x - second.point.x);
    const half = Math.ceil(byX.length / 2);
    const splits: [NameMarker[], NameMarker[]][] = [[byX.slice(0, half), byX.slice(half)], [byX.slice(0, half - 1), byX.slice(half - 1)], [byX.slice(0, half + 1), byX.slice(half + 1)], [[], byX], [byX, []]];
    const others = markers.filter((marker) => !members.includes(marker));
    // Alle Anordnungen durchgehen und die ruhigste nehmen. Fest steht: Schilder im Bild, nichts verdeckt, keine Linie
    // unter einem Schild. Weich gewertet wird, wie nah die Schilder an ihren Punkten stehen und ob eine Linie an
    // einem fremden Punkt vorbeiführt oder eine Linie einer anderen Gruppe kreuzt.
    let done: Placed[] | null = null;
    let bestCost = Infinity;
    for (const [leftSide, rightSide] of splits) {
      for (const offset of [0, 24, 54, 92, 140, 200]) {
        for (const shift of [0, -1, 1, -2, 2, -3, 3, -5, 5, -7, 7, -10, 10]) {
          const result = [
            ...(leftSide.length ? column(leftSide, "right", left - radius - 22 - offset, shift) : []),
            ...(rightSide.length ? column(rightSide, "left", right + radius + 22 + offset, shift) : []),
          ];
          const valid = result.every(({ box, line }) => box.left >= 5 && box.top >= 5 && box.right <= width - 5 && box.bottom <= height - 5
            && !obstacles.some((other) => overlap(box, other, 2) > 0)
            && !fixed.some((other) => overlap(box, other.box, 3) > 0 || (other.line && hitsBox(other.line, box, 1.5)))
            && !markerBoxes.some((other) => overlap(box, other, 1) > 0)
            && (!line || (!fixed.some((other) => hitsBox(line, other.box, 1))
              && !obstacles.some((other) => hitsBox(line, other, 0))
              && !result.some((other) => other.box !== box && hitsBox(line, other.box, 1)))));
          if (!valid) continue;
          let cost = offset * result.length * 0.5;
          for (const { line, cost: gap } of result) {
            cost += gap;
            if (!line) continue;
            cost += others.filter((other) => toSegment(other.point.x, other.point.y, line) < radius + 1).length * 70;
            cost += fixed.filter((other) => other.line && cross(line, other.line)).length * 160;
            cost += result.filter((other) => other.line && other.line !== line && cross(line, other.line)).length * 80;
          }
          if (cost < bestCost) { bestCost = cost; done = result; }
        }
      }
    }
    if (done) { fixed.push(...done); continue; }
    // kein freier Platz für geordnete Spalten: Die Schilder suchen sich einzeln Plätze, auch in Spalten neben der Gruppe
    const top = Math.min(...members.map((marker) => marker.point.y));
    const bottom = Math.max(...members.map((marker) => marker.point.y));
    const middle = (top + bottom) / 2;
    const rows = members.length + 3;
    const ys = Array.from({ length: rows * 2 + 1 }, (_, index) => middle + (index - rows) * step);
    const columns: Column[] = [];
    for (const shift of [0, LABEL_MAX_WIDTH * 0.62 + 12, LABEL_MAX_WIDTH * 1.24 + 24]) {
      columns.push({ x: left - radius - 24 - shift, align: "right", ys });
      columns.push({ x: right + radius + 24 + shift, align: "left", ys });
    }
    columnsOf.set(id, columns);
  }
  const isFixed = new Set(fixed.map((item) => item.entry.marker));

  const attempt = (order: Entry[]) => {
    const boxes: Box[] = fixed.map((item) => item.box);
    const lines: Line[] = fixed.flatMap((item) => (item.line ? [item.line] : []));
    const placed: Placed[] = fixed.slice();
    let dropped = 0;
    for (const entry of order) {
      if (isFixed.has(entry.marker)) continue;
      const { point } = entry.marker;
      const outward = entry.outward;
      const columns = columnsOf.get(groupOf.get(entry.marker) as number);
      const candidates: { box: Box; bias: number }[] = [];
      // rund um den Punkt – in einer dichten Gruppe nur direkt daneben, sonst auch mit Abstand
      for (const distance of columns ? distances.slice(0, 2) : distances) {
        for (const angle of angles) {
          const horizontal = Math.cos(angle);
          const vertical = Math.sin(angle);
          const left = point.x + horizontal * distance - (horizontal < -0.25 ? entry.width : horizontal > 0.25 ? 0 : entry.width / 2);
          const top = point.y + vertical * distance - (vertical < -0.25 ? entry.height : vertical > 0.25 ? 0 : entry.height / 2);
          candidates.push({ box: { left, top, right: left + entry.width, bottom: top + entry.height }, bias: outward == null ? 0 : turn(angle, outward) * 5 });
        }
      }
      for (const column of columns ?? []) {
        for (const y of column.ys) {
          const left = column.align === "right" ? column.x - entry.width : column.x;
          candidates.push({ box: { left, top: y - entry.height / 2, right: left + entry.width, bottom: y + entry.height / 2 }, bias: 0 });
        }
      }
      let found: Placed | null = null;
      for (const { box, bias } of candidates) {
        if (box.left < 5 || box.top < 5 || box.right > width - 5 || box.bottom > height - 5) continue;
        const endX = Math.max(box.left, Math.min(point.x, box.right));
        const endY = Math.max(box.top, Math.min(point.y, box.bottom));
        const length = Math.hypot(endX - point.x, endY - point.y);
        const gap = Math.max(0, length - radius);
        if (found && gap + bias >= found.cost) continue;
        if (obstacles.some((other) => overlap(box, other, 2) > 0)) continue;
        if (boxes.some((other) => overlap(box, other, 3) > 0)) continue;
        if (markerBoxes.some((other) => overlap(box, other, 1) > 0)) continue;
        if (lines.some((other) => hitsBox(other, box, 1.5))) continue;
        let line: Line | undefined;
        let cost = gap + bias;
        if (gap > 5.5) {
          line = { x1: point.x + ((endX - point.x) / length) * radius, y1: point.y + ((endY - point.y) / length) * radius, x2: endX, y2: endY };
          const own = line;
          if (boxes.some((other) => hitsBox(own, other, 1)) || obstacles.some((other) => hitsBox(own, other, 0))) continue;
          cost += markers.filter((other) => other !== entry.marker && toSegment(other.point.x, other.point.y, own) < radius + 1).length * 110;
          cost += lines.filter((other) => cross(own, other)).length * 320;
        }
        if (!found || cost < found.cost) found = { entry, box, line, cost };
      }
      if (!found) { dropped += 1; continue; }
      boxes.push(found.box);
      if (found.line) lines.push(found.line);
      placed.push(found);
    }
    const score = dropped * 100_000 + placed.reduce((sum, item) => sum + item.cost, 0);
    return { placed, dropped, score };
  };

  const orders: Entry[][] = [
    // einsame Punkte zuerst (Schild direkt nebenan), dichte Gruppen von außen nach innen
    entries.slice().sort((first, second) => first.crowd - second.crowd || second.offset - first.offset || first.marker.point.y - second.marker.point.y),
    // dichte Gruppen zuerst, von außen nach innen
    entries.slice().sort((first, second) => second.crowd - first.crowd || second.offset - first.offset),
    // dichte Gruppen zuerst, von innen nach außen
    entries.slice().sort((first, second) => second.crowd - first.crowd || first.offset - second.offset),
    entries.slice().sort((first, second) => first.marker.point.y - second.marker.point.y),
    entries.slice().sort((first, second) => first.marker.point.x - second.marker.point.x),
  ];
  let best = attempt(orders[0]);
  for (const order of orders.slice(1)) {
    const next = attempt(order);
    if (next.score < best.score) best = next;
  }
  const labels: NameLabel[] = best.placed.map((item) => ({ marker: item.entry.marker, lines: item.entry.lines, box: item.box, line: item.line }));
  return { labels, dropped: best.dropped };
}

/** Malt die angeordneten Namensschilder: erst alle Führungslinien, dann die Schilder. */
export function paintNameLabels(painter: Painter, labels: NameLabel[]) {
  paintLeaderLines(painter, labels);
  paintLabelBoxes(painter, labels);
}

/** Nur die Führungslinien – vor den Punkten gezeichnet, liegen sie darunter. */
export function paintLeaderLines(painter: Painter, labels: NameLabel[]) {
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
    context.strokeStyle = "rgba(21,24,27,0.78)";
    context.lineWidth = 1.15 * k;
    context.stroke();
  }
  context.restore();
}

/** Nur die Schilder (ohne Linien). */
export function paintLabelBoxes(painter: Painter, labels: NameLabel[]) {
  const { context, k } = painter;
  context.save();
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

/**
 * Rahmen am Bildrand – für Word. Dort bekommt das Bild keinen eigenen Umriss: Word rückt ein Bild mit Umriss
 * um dessen Breite ein, die Karte stünde dann nicht mehr bündig.
 */
export function paintFrame(painter: Painter) {
  const { context, k, width, height } = painter;
  const line = 1.3 * k;
  context.save();
  context.strokeStyle = INK;
  context.lineWidth = line;
  context.strokeRect(line / 2, line / 2, width * k - line, height * k - line);
  context.restore();
}

/**
 * Namensschilder als Anteile der Bildgröße – daraus werden in Word verschiebbare Textfelder.
 * Im Bild liegen die Führungslinien unter den Punkten; in Word liegen sie als Formen darüber. Deshalb wird jede
 * Linie dort ausgespart, wo sie einen fremden Punkt kreuzt (`cuts`, Anteile der Linienlänge).
 */
export function toImageLabels(painter: Painter, labels: NameLabel[], dots?: { points: Point[]; radius: number }): ImageLabel[] {
  const { width, height } = painter;
  const cutsOf = (line: { x1: number; y1: number; x2: number; y2: number }, own: Point) => {
    if (!dots) return undefined;
    const reach = dots.radius + 1.3;
    const dx = line.x2 - line.x1;
    const dy = line.y2 - line.y1;
    const squared = dx * dx + dy * dy;
    if (squared < 1) return undefined;
    const cuts: [number, number][] = [];
    for (const point of dots.points) {
      if (Math.hypot(point.x - own.x, point.y - own.y) < 0.5) continue;
      const along = ((point.x - line.x1) * dx + (point.y - line.y1) * dy) / squared;
      const off = Math.hypot(line.x1 + dx * along - point.x, line.y1 + dy * along - point.y);
      if (off >= reach) continue;
      const half = Math.sqrt(reach * reach - off * off) / Math.sqrt(squared);
      const from = Math.max(0, along - half);
      const to = Math.min(1, along + half);
      if (to - from > 0.002) cuts.push([from, to]);
    }
    if (!cuts.length) return undefined;
    cuts.sort((first, second) => first[0] - second[0]);
    const merged: [number, number][] = [];
    for (const cut of cuts) {
      const last = merged[merged.length - 1];
      if (last && cut[0] <= last[1] + 0.01) last[1] = Math.max(last[1], cut[1]);
      else merged.push([cut[0], cut[1]]);
    }
    return merged;
  };
  return labels.map(({ marker, lines, box, line }) => ({
    text: marker.name,
    x: box.left / width,
    y: box.top / height,
    width: (box.right - box.left) / width,
    height: (box.bottom - box.top) / height,
    lines,
    size: LABEL_SIZE / width,
    pitch: LABEL_LINE / height,
    padX: LABEL_PAD_X / width,
    padY: LABEL_PAD_Y / height,
    line: line ? { x1: line.x1 / width, y1: line.y1 / height, x2: line.x2 / width, y2: line.y2 / height, cuts: cutsOf(line, marker.point) } : undefined,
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
        context.fillStyle = "#ffffff";
        context.fillRect((x + 1.5) * k, (y - 4.5) * k, 9 * k, 9 * k);
        context.strokeStyle = item.colour ?? INK;
        context.lineWidth = 2.4 * k;
        context.strokeRect((x + 1.5) * k, (y - 4.5) * k, 9 * k, 9 * k);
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
