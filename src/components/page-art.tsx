"use client";

import { useEffect, useRef } from "react";
import { asset } from "@/lib/paths";
import { CELL, type Grid, type Tiles, clamp01, fillBlock, imageSheet, lensDelta, paintTiles, prefersCalm, sampleImage, sizeCanvas, smooth, tileGrid, waveDelta } from "@/lib/raster-fx";

const PAPER = "#f3f3ef";
/** Kachelmaß der Lupe (drei Rasterfelder) und ihre Reichweite in Kacheln, entlang der Straßen gezählt */
const TILE = 18;
const REACH = 5;
/** Dauer und Weite der Welle nach einem Klick */
const WAVE_MS = 1300;
const WAVE_REACH = 16;
/** Deckung der Zeichnung hinter dem Text: am linken Rand (GHOST) zart, bis zum Textende (GHOST_TO) kräftiger;
    danach steigt sie über RISE % der Bildbreite auf volle Farbe. LEAD: Auslauf ins Papier am linken Rand.
    Wie in globals.css (.pagehead-art). */
const GHOST = 0.45;
const GHOST_TO = 0.6;
const RISE = 12;
const LEAD = 6;

/**
 * Stadtansicht im Seitenkopf.
 *
 * – Sie zieht sich über die ganze Breite des Kopfs. Rechts vom Text steht sie in voller Farbe; hinter dem Text
 *   wird sie nach links stetig zarter und läuft am Rand ins Papier aus (globals.css, .pagehead-art). Wo die volle
 *   Farbe beginnt, richtet sich nach dem Text, den sie tatsächlich berühren würde: Zeilen, hinter denen nur Himmel
 *   ist, zählen nicht.
 * – Über ihr liegt eine Leinwand für das Raster (src/lib/raster-fx.ts): Beim Laden wächst die Zeichnung aus
 *   Baublöcken ihrer eigenen Farben. Unter dem Zeiger zerfällt die Zeichnung selbst in Kacheln: Die mittlere rückt
 *   leicht näher, die um sie weichen zurück und kommen wellenförmig auf ihr Maß zurück; weiter weg bleibt das Bild
 *   unverändert. Ein Klick schickt eine solche Welle durch das ganze Bild.
 */
export function PageArt({ name, size }: { name: string; size: number[] }) {
  const imageRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const image = imageRef.current;
    const canvas = canvasRef.current;
    const head = image?.closest<HTMLElement>(".pagehead");
    const context = canvas?.getContext("2d");
    if (!image || !canvas || !head || !context) return;

    const calm = prefersCalm();
    const born = performance.now();
    let width = 0;
    let height = 0;
    let boxHeight = 0;
    let ratio = 1;
    let from = 34;
    let ghost = GHOST;
    let ghostTo = GHOST_TO;
    let lead = LEAD;
    let grid: Grid | null = null; // Baublöcke für den Aufbau
    let tiles: Tiles | null = null; // Kacheln der Lupe
    let sheet: HTMLCanvasElement | null = null; // die Zeichnung, wie sie steht – daraus werden die Kacheln geschnitten
    let sheetFrom = -1;
    let frame = 0;
    // Zeiger: Ziel und nachgezogene Lage, Stärke der Lupe
    const target = { x: 0, y: 0, on: 0 };
    const lens = { x: 0, y: 0, power: 0 };
    let waves: { x: number; y: number; start: number }[] = [];

    /** Deckung der Zeichnung an der Stelle u (0 … 1 der Bildbreite): dieselben Stützpunkte wie die CSS-Maske */
    const stops = (): [number, number][] => [[0, lead > 0 ? 0 : ghost], [lead, ghost], [from, ghostTo], [from + RISE, 1]];
    const cover = (u: number) => {
      const points = stops();
      const at = u * 100;
      for (let index = 1; index < points.length; index += 1) {
        if (at <= points[index][0]) {
          const [x0, y0] = points[index - 1];
          const [x1, y1] = points[index];
          return x1 > x0 ? y0 + ((at - x0) / (x1 - x0)) * (y1 - y0) : y1;
        }
      }
      return 1;
    };

    /** derselbe Auslauf wie die CSS-Maske, auf die Kachelvorlage angewandt */
    const fade = (target2d: CanvasRenderingContext2D, sheetWidth: number, sheetHeight: number) => {
      const gradient = target2d.createLinearGradient(0, 0, sheetWidth, 0);
      for (const [at, alpha] of stops()) gradient.addColorStop(clamp01(at / 100), `rgba(0,0,0,${alpha})`);
      target2d.globalCompositeOperation = "destination-in";
      target2d.fillStyle = gradient;
      target2d.fillRect(0, 0, sheetWidth, sheetHeight);
      target2d.globalCompositeOperation = "source-over";
    };
    const ensureSheet = () => {
      if (sheet && sheetFrom === from) return sheet;
      sheet = width && height ? imageSheet(image, canvas, ratio, width, boxHeight, 1, 1, fade) : null;
      sheetFrom = from;
      return sheet;
    };

    /** Zeilen und Bedienelemente des Kopfs (je Textzeile ein Kasten) */
    const textRects = () => {
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(head, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue;
        range.selectNodeContents(node);
        rects.push(...Array.from(range.getClientRects()));
      }
      for (const element of Array.from(head.querySelectorAll(".btn, svg, img:not(.pagehead-art), select, input"))) rects.push(element.getBoundingClientRect());
      return rects;
    };
    /** Zeigt die Zeichnung hinter diesem Kasten (mit etwas Luft) überhaupt etwas? Ohne Raster vorsichtshalber: ja. */
    const drawnBehind = (rect: DOMRect, box: DOMRect) => {
      if (!grid) return true;
      const { cols, rows, ox, oy, data } = grid;
      const c0 = Math.max(0, Math.floor((rect.left - 10 - box.left - ox) / CELL));
      const c1 = Math.min(cols - 1, Math.ceil((rect.right + 10 - box.left - ox) / CELL));
      const r0 = Math.max(0, Math.floor((rect.top - 6 - box.top - oy) / CELL));
      const r1 = Math.min(rows - 1, Math.ceil((rect.bottom + 6 - box.top - oy) / CELL));
      for (let row = r0; row <= r1; row += 1) {
        for (let col = c0; col <= c1; col += 1) if (data[(row * cols + col) * 4 + 3] > 36) return true;
      }
      return false;
    };

    const fit = () => {
      let refit = false;
      const box = image.getBoundingClientRect();
      const frameBox = head.getBoundingClientRect();
      const stacked = getComputedStyle(image).position !== "absolute";
      if (stacked) {
        // schmale Bildschirme: die Zeichnung steht als eigener Streifen unter dem Text
        from = 0;
        ghost = 1;
        ghostTo = 1;
        lead = 0;
      } else {
        // rechte Kante des Textes, hinter dem die Zeichnung wirklich etwas zeigt
        let edge = box.left;
        for (const rect of textRects()) {
          if (rect.width < 1 || rect.bottom < box.top || rect.top > box.bottom || rect.right < box.left) continue;
          if (drawnBehind(rect, box)) edge = Math.max(edge, rect.right);
        }
        lead = LEAD;
        from = Math.round(Math.max(lead, Math.min(62, ((edge + 12 - box.left) / box.width) * 100)) * 10) / 10;
        // steht kein Text vor der Zeichnung, bleibt sie bis auf den Auslauf am Rand in voller Farbe
        const covered = from > lead + 0.5;
        ghost = covered ? GHOST : 1;
        ghostTo = covered ? GHOST_TO : 1;
      }
      image.style.setProperty("--art-from", `${from}%`);
      image.style.setProperty("--art-ghost", String(ghost));
      image.style.setProperty("--art-ghost-to", String(ghostTo));
      image.style.setProperty("--art-lead", `${lead}%`);
      // Leinwand deckungsgleich über die Zeichnung (dieselben, auch gebrochenen Maße: der Browser richtet beide
      // gleich am Pixelraster aus), eine Zeile über der Grundlinie endend
      const nextWidth = box.width;
      const nextHeight = Math.max(0, box.height - 1);
      canvas.style.left = `${box.left - frameBox.left}px`;
      canvas.style.top = `${box.top - frameBox.top}px`;
      if (nextWidth !== width || nextHeight !== height || !grid) {
        width = nextWidth;
        height = nextHeight;
        boxHeight = box.height;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ratio = sizeCanvas(canvas, width, height);
        grid = image.complete ? sampleImage(image, width, height, 1, 1) : null;
        tiles = tileGrid(width, height, 1, 1, TILE);
        sheet = null;
        // erst mit dem Raster ist bekannt, wo die Zeichnung etwas zeigt: Beginn noch einmal bestimmen
        if (grid && !stacked) refit = true;
      }
      if (refit) fit();
    };

    const draw = (now: number) => {
      frame = 0;
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (!grid || !width) return;

      lens.x += (target.x - lens.x) * 0.2;
      lens.y += (target.y - lens.y) * 0.2;
      lens.power += (target.on - lens.power) * (target.on > lens.power ? 0.12 : 0.09);
      waves = waves.filter((wave) => now - wave.start < WAVE_MS);

      // Aufbau: Die Zeichnung entsteht von rechts nach links (--art-in läuft von 64 % auf 0). Vor ihrer Kante
      // stehen kurz die Baublöcke, aus denen sie wird.
      const incoming = calm || now - born > 2400 ? 0 : parseFloat(getComputedStyle(image).getPropertyValue("--art-in")) || 0;
      const building = incoming > 0.05 ? clamp01(incoming / 9) : 0;
      if (building > 0) {
        const { cols, rows, ox, oy, data } = grid;
        const front = (from + incoming) / 100;
        for (let row = 0; row < rows; row += 1) {
          for (let col = 0; col < cols; col += 1) {
            const x = ox + col * CELL;
            const u = (x + CELL / 2) / width;
            const shown = cover(u);
            if (shown < 0.03) continue;
            const rising = Math.max(0, 1 - Math.abs(u - (front + 0.02)) / 0.1) * building;
            if (rising <= 0) continue;
            const index = (row * cols + col) * 4;
            const alpha = data[index + 3] / 255;
            if (alpha < 0.05) continue;
            const amount = smooth(rising);
            context.globalAlpha = Math.min(1, alpha * 1.7) * shown * Math.min(1, amount * 1.6);
            context.fillStyle = `rgb(${data[index]},${data[index + 1]},${data[index + 2]})`;
            fillBlock(context, ratio, x, oy + row * CELL, Math.max(1, 4 * amount));
          }
        }
        context.globalAlpha = 1;
      }

      // Lupe und Wellen: Die Zeichnung selbst zerfällt in Kacheln (erst wenn sie ganz steht)
      const active = lens.power > 0.01 || waves.length > 0;
      const source = active && building === 0 && tiles ? ensureSheet() : null;
      if (source && tiles) {
        const grid2 = tiles;
        const tx = (lens.x - grid2.ox) / TILE;
        const ty = (lens.y - grid2.oy) / TILE;
        const rings = waves.map((wave) => {
          const age = clamp01((now - wave.start) / WAVE_MS);
          return { x: (wave.x - grid2.ox) / TILE, y: (wave.y - grid2.oy) / TILE, reach: (1 - (1 - age) ** 2) * WAVE_REACH, strength: (1 - age) ** 1.15 };
        });
        const range: [number, number, number, number] = rings.length
          ? [0, grid2.cols - 1, 0, grid2.rows - 1]
          : [Math.floor(tx - REACH), Math.ceil(tx + REACH), Math.floor(ty - REACH), Math.ceil(ty + REACH)];
        paintTiles(context, source, ratio, grid2, PAPER, range, (col, row) => {
          let change = lens.power > 0.01 ? lensDelta(Math.abs(col + 0.5 - tx) + Math.abs(row + 0.5 - ty), REACH) * lens.power : 0;
          for (const ring of rings) change += waveDelta(Math.abs(col + 0.5 - ring.x) + Math.abs(row + 0.5 - ring.y), ring.reach, ring.strength);
          return Math.max(-0.6, change);
        });
      }

      const moving = Math.abs(target.x - lens.x) + Math.abs(target.y - lens.y) > 0.4 || Math.abs(target.on - lens.power) > 0.004;
      if (moving || waves.length > 0 || (!calm && now - born < 2400)) frame = requestAnimationFrame(draw);
      else if (lens.power < 0.01) context.clearRect(0, 0, canvas.width, canvas.height);
    };
    const wake = () => { if (!frame) frame = requestAnimationFrame(draw); };

    const locate = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top, inside: event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom };
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const point = locate(event);
      const wasOff = target.on === 0 && lens.power < 0.02;
      target.x = point.x;
      target.y = point.y;
      // die Lupe gilt der kräftigen Zeichnung, nicht dem blassen Entwurf hinter dem Text
      const over = point.inside && width > 0 && (point.x / width) * 100 >= from;
      target.on = over ? 1 : 0;
      // beim Eintritt nicht von der alten Stelle herüberwandern
      if (wasOff && over) { lens.x = point.x; lens.y = point.y; }
      if (over || lens.power > 0.01) wake();
    };
    const onLeave = () => { target.on = 0; wake(); };
    const onDown = (event: PointerEvent) => {
      const point = locate(event);
      if (!point.inside || (point.x / Math.max(1, width)) * 100 < from || (event.target as HTMLElement).closest("a, button, input, select")) return;
      waves.push({ x: point.x, y: point.y, start: performance.now() });
      wake();
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(head);
    const onLoad = () => { grid = null; fit(); wake(); };
    image.addEventListener("load", onLoad);
    if (!calm) {
      head.addEventListener("pointermove", onMove);
      head.addEventListener("pointerleave", onLeave);
      head.addEventListener("pointerdown", onDown);
      wake();
    }
    return () => {
      observer.disconnect();
      image.removeEventListener("load", onLoad);
      head.removeEventListener("pointermove", onMove);
      head.removeEventListener("pointerleave", onLeave);
      head.removeEventListener("pointerdown", onDown);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      <img
        alt=""
        className="pagehead-art"
        height={size[1]}
        ref={imageRef}
        sizes="(max-width: 860px) 640px, 92vw"
        src={asset(`/images/ansicht/${name}.webp`)}
        srcSet={`${asset(`/images/ansicht/${name}-1100.webp`)} 1100w, ${asset(`/images/ansicht/${name}.webp`)} 2000w`}
        width={size[0]}
      />
      <canvas aria-hidden="true" className="pagehead-fx" ref={canvasRef} />
    </>
  );
}
