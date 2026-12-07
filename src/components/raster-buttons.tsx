"use client";

import { useEffect } from "react";
import { CELL, clamp01, fillBlock, prefersCalm, sizeCanvas, smooth } from "@/lib/raster-fx";

/** Knöpfe, die sich beim Überfahren füllen (Farbe: --fill, sonst Tusche) */
const FILLS = ".btn, .mainnav-actions a, .yearbar-play, .assistant-launch";
/** Schalter, die beim Drücken eine Welle zeigen */
const TAPS = ".btn, .seg button, .chip, .yearbar-year, .yearbar-play, .mainnav-links a, .assistant-launch, .reach-tabs button";
const BAND = 5;
const IN_MS = 420;
const OUT_MS = 360;

type Fill = {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  ratio: number;
  cols: number;
  rows: number;
  amounts: Float32Array;
  colour: string;
  entering: boolean;
  oc: number;
  or: number;
  far: number;
  start: number;
  frame: number;
};

/**
 * Bewegung der Knöpfe auf der ganzen Seite (einmal im Layout eingebunden, hört auf Zeigerereignisse am Dokument):
 *
 * – Füllung: Ein Knopf füllt sich von der Stelle aus, an der der Zeiger ihn betritt – als Welle aus Blöcken, die
 *   entlang der Straßen nach außen läuft und sich zur Fläche schließt. Beim Verlassen zieht sie sich zur
 *   Austrittsstelle zurück.
 * – Welle: Ein Druck auf einen Knopf oder Schalter schickt einen Ring kleiner Quadrate vom Druckpunkt nach außen.
 *
 * Ohne Skript und bei „Bewegung reduzieren“ gilt die schlichte Füllung aus raster.css.
 */
export function RasterButtons() {
  useEffect(() => {
    if (prefersCalm()) return;
    const root = document.documentElement;
    root.dataset.fx = "";
    const fills = new WeakMap<HTMLElement, Fill>();

    const origin = (fill: Fill, element: HTMLElement, event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      fill.oc = Math.max(0, Math.min(box.width, event.clientX - box.left)) / CELL;
      fill.or = Math.max(0, Math.min(box.height, event.clientY - box.top)) / CELL;
      fill.far = Math.max(fill.oc, fill.cols - fill.oc) + Math.max(fill.or, fill.rows - fill.or);
      fill.start = performance.now();
    };

    const run = (element: HTMLElement, fill: Fill) => {
      const step = (now: number) => {
        fill.frame = 0;
        if (!element.isConnected) return;
        const { context, ratio, cols, rows, amounts } = fill;
        const progress = clamp01((now - fill.start) / (fill.entering ? IN_MS : OUT_MS));
        // die Front läuft gleichmäßig los und kommt weich an
        const reach = (1 - (1 - progress) ** 2) * (fill.far + BAND);
        let full = true;
        let empty = true;
        context.clearRect(0, 0, fill.canvas.width, fill.canvas.height);
        context.fillStyle = fill.colour;
        for (let row = 0; row < rows; row += 1) {
          for (let col = 0; col < cols; col += 1) {
            const distance = Math.abs(col + 0.5 - fill.oc) + Math.abs(row + 0.5 - fill.or);
            const index = row * cols + col;
            const wave = fill.entering ? clamp01((reach - distance) / BAND) : 1 - clamp01((reach - (fill.far - distance)) / BAND);
            const amount = fill.entering ? Math.max(amounts[index], wave) : Math.min(amounts[index], wave);
            amounts[index] = amount;
            if (amount < 1) full = false;
            if (amount > 0) empty = false;
            if (amount <= 0) continue;
            if (amount >= 1) {
              const left = Math.round(col * CELL * ratio);
              const top = Math.round(row * CELL * ratio);
              context.fillRect(left, top, Math.round((col + 1) * CELL * ratio) - left, Math.round((row + 1) * CELL * ratio) - top);
            } else {
              fillBlock(context, ratio, col * CELL, row * CELL, Math.max(1, CELL * smooth(amount)));
            }
          }
        }
        if (fill.entering ? !full : !empty) { fill.frame = requestAnimationFrame(step); return; }
        if (!fill.entering) { fill.canvas.remove(); fills.delete(element); }
      };
      if (!fill.frame) fill.frame = requestAnimationFrame(step);
    };

    const enter = (element: HTMLElement, event: PointerEvent) => {
      let fill = fills.get(element);
      if (!fill) {
        const canvas = document.createElement("canvas");
        canvas.className = "fx-fill";
        canvas.setAttribute("aria-hidden", "true");
        const context = canvas.getContext("2d");
        if (!context) return;
        const width = element.clientWidth;
        const height = element.clientHeight;
        const cols = Math.ceil(width / CELL);
        const rows = Math.ceil(height / CELL);
        fill = {
          canvas, context, cols, rows,
          ratio: sizeCanvas(canvas, width, height),
          amounts: new Float32Array(cols * rows),
          colour: getComputedStyle(element).getPropertyValue("--fill").trim() || "#15181b",
          entering: true, oc: 0, or: 0, far: 0, start: 0, frame: 0,
        };
        element.prepend(canvas);
        fills.set(element, fill);
      }
      fill.entering = true;
      origin(fill, element, event);
      run(element, fill);
    };

    const leave = (element: HTMLElement, event: PointerEvent) => {
      const fill = fills.get(element);
      if (!fill) return;
      fill.entering = false;
      origin(fill, element, event);
      run(element, fill);
    };

    const onOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const element = (event.target as Element | null)?.closest<HTMLElement>(FILLS);
      if (!element || element.matches(":disabled, .btn-busy")) return;
      if (event.relatedTarget instanceof Node && element.contains(event.relatedTarget)) return;
      enter(element, event);
    };
    const onOut = (event: PointerEvent) => {
      const element = (event.target as Element | null)?.closest<HTMLElement>(FILLS);
      if (!element) return;
      if (event.relatedTarget instanceof Node && element.contains(event.relatedTarget)) return;
      leave(element, event);
    };

    // Welle beim Drücken: ein Ring aus Quadraten, der vom Druckpunkt nach außen läuft und verklingt
    const onDown = (event: PointerEvent) => {
      const element = (event.target as Element | null)?.closest<HTMLElement>(TAPS);
      if (!element || element.matches(":disabled")) return;
      const box = element.getBoundingClientRect();
      const canvas = document.createElement("canvas");
      canvas.className = "fx-tap";
      canvas.setAttribute("aria-hidden", "true");
      const context = canvas.getContext("2d");
      if (!context) return;
      const ratio = sizeCanvas(canvas, box.width, box.height);
      const cols = Math.ceil(box.width / CELL);
      const rows = Math.ceil(box.height / CELL);
      const oc = (event.clientX - box.left) / CELL;
      const or = (event.clientY - box.top) / CELL;
      const far = Math.min(26, Math.max(oc, cols - oc) + Math.max(or, rows - or));
      canvas.style.width = `${box.width}px`;
      canvas.style.height = `${box.height}px`;
      canvas.style.left = `${box.left}px`;
      canvas.style.top = `${box.top}px`;
      document.body.append(canvas);
      const start = performance.now();
      const step = (now: number) => {
        const age = clamp01((now - start) / 560);
        if (age >= 1 || !element.isConnected) { canvas.remove(); return; }
        // Farbe erst jetzt lesen: der Schalter kann mit dem Druck seinen Zustand gewechselt haben
        const place = element.getBoundingClientRect();
        canvas.style.left = `${place.left}px`;
        canvas.style.top = `${place.top}px`;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = getComputedStyle(element).color;
        const reach = (1 - (1 - age) ** 2) * (far + 2);
        for (let row = 0; row < rows; row += 1) {
          for (let col = 0; col < cols; col += 1) {
            const ring = 1 - Math.abs(Math.abs(col + 0.5 - oc) + Math.abs(row + 0.5 - or) - reach) / 2.4;
            if (ring <= 0) continue;
            context.globalAlpha = 0.42 * (1 - age) ** 1.4;
            fillBlock(context, ratio, col * CELL, row * CELL, Math.max(1, 4 * smooth(ring)));
          }
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("pointerdown", onDown);
      delete root.dataset.fx;
    };
  }, []);

  return null;
}
