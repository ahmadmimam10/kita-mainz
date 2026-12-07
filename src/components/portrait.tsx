"use client";

import { useEffect, useRef } from "react";
import { CELL, RED, clamp01, easeInOut, easeOut, fillCell, imageSheet, prefersCalm, sizeCanvas, smooth } from "@/lib/raster-fx";

/** Breite der Wellenfront in Feldern */
const BAND = 6;
const BUILD_MS = 1400;
/** Dauer und halbe Breite (in Feldern) der Welle, die bei Zeiger, Klick oder Tastatur durch das Foto läuft */
const PULSE_MS = 950;
const RING = 3.4;
/** Aufhellung im Lichtschein (Anteil des Wegs nach Weiß) */
const LIFT = 0.34;

/**
 * Bildnis in der Fußzeile. Das Foto selbst steht immer da – scharf, ganz und ohne Skript; die Leinwand darüber ist
 * in Ruhe leer und zeichnet nur, solange sich etwas bewegt:
 *
 * – Bis es ins Blickfeld kommt, steht das Foto gedämpft in Grautönen (CSS, data-fx="wait").
 * – Taucht es beim Blättern auf, kommen Licht und Farbe vom roten Standort in der Mitte aus: Feld für Feld öffnet
 *   sich ein Fenster auf das farbige Foto, die Welle läuft entlang der Straßen nach außen (daher die Raute).
 * – Zeiger, Klick oder Tastatur schicken danach einen schmalen Lichtschein durch das Foto, von der berührten
 *   Stelle aus: In seinem Ring stehen die Felder kurz heller, dahinter ist sofort wieder alles wie zuvor.
 *
 * Das Foto wird dabei nie zerlegt, verschoben oder verzerrt – bewegt wird nur, wo Farbe ist. Kommt die Leinwand
 * nicht zum Zeichnen (kein Bild lesbar, Bewegung reduziert, angehaltene Bildfolge), bleibt das farbige Foto.
 */
export function Portrait({ src, href, label }: { src: string; href: string; label: string }) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const link = linkRef.current;
    const image = imageRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!link || !image || !canvas || !context || prefersCalm()) return;

    let side = 0;
    let ratio = 1;
    let cols = 0;
    let rows = 0;
    let colour: HTMLCanvasElement | null = null;
    let light: HTMLCanvasElement | null = null;
    let frame = 0;
    let timer = 0;
    let buildStart = 0; // 0 = wartet, > 0 = läuft seit, -1 = fertig
    let pulses: { oc: number; or: number; far: number; start: number; mark: boolean }[] = [];

    /** dasselbe Foto, aufgehellt – für den Lichtschein */
    const toLight = (source: HTMLCanvasElement) => {
      const copy = document.createElement("canvas");
      copy.width = source.width;
      copy.height = source.height;
      const target = copy.getContext("2d");
      if (!target) return null;
      target.drawImage(source, 0, 0);
      try {
        const pixels = target.getImageData(0, 0, copy.width, copy.height);
        const { data } = pixels;
        for (let index = 0; index < data.length; index += 4) {
          for (let channel = 0; channel < 3; channel += 1) data[index + channel] += (255 - data[index + channel]) * LIFT;
        }
        target.putImageData(pixels, 0, 0);
      } catch {
        return null;
      }
      return copy;
    };

    const fit = () => {
      const next = Math.round(link.clientWidth);
      if (next === side && colour) return;
      side = next;
      ratio = sizeCanvas(canvas, side, side);
      cols = Math.ceil(side / CELL);
      rows = Math.ceil(side / CELL);
      colour = image.complete ? imageSheet(image, canvas, ratio, side, side, 0.5, 0.5) : null;
      light = colour ? toLight(colour) : null;
    };

    /** Fenster auf eine Vorlage: ein Quadrat mittig im Feld, das Foto dahinter unverschoben und unverkleinert */
    const windowOn = (source: HTMLCanvasElement, col: number, row: number, amount: number) => {
      const left = Math.round(col * CELL * ratio);
      const top = Math.round(row * CELL * ratio);
      const right = Math.min(source.width, Math.round((col + 1) * CELL * ratio));
      const bottom = Math.min(source.height, Math.round((row + 1) * CELL * ratio));
      const width = right - left;
      const height = bottom - top;
      if (width <= 0 || height <= 0) return;
      if (amount >= 1) { context.drawImage(source, left, top, width, height, left, top, width, height); return; }
      const inset = ((1 - amount) * Math.min(width, height)) / 2;
      if (width - 2 * inset < 0.5 || height - 2 * inset < 0.5) return;
      context.drawImage(source, left + inset, top + inset, width - 2 * inset, height - 2 * inset, left + inset, top + inset, width - 2 * inset, height - 2 * inset);
    };

    const mark = (oc: number, or: number, alpha: number) => {
      if (alpha <= 0.02) return;
      context.globalAlpha = alpha;
      context.fillStyle = RED;
      fillCell(context, ratio, Math.max(0, Math.min(cols - 1, Math.floor(oc))) * CELL, Math.max(0, Math.min(rows - 1, Math.floor(or))) * CELL);
      context.globalAlpha = 1;
    };

    /** Aufbau beenden: ab jetzt zeigt das Foto selbst die Farbe, die Leinwand ist wieder leer */
    const settle = () => {
      if (buildStart < 0) return;
      buildStart = -1;
      window.clearTimeout(timer);
      link.dataset.fx = "on";
      context.clearRect(0, 0, canvas.width, canvas.height);
    };

    const draw = (now: number) => {
      frame = 0;
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (!colour || !light) return;

      // Aufbau: Fenster auf das farbige Foto, von der Mitte nach außen (darunter steht das Foto noch grau)
      if (buildStart > 0) {
        const progress = clamp01((now - buildStart) / BUILD_MS);
        if (progress >= 1) { settle(); return; }
        const mid = { c: cols / 2, r: rows / 2 };
        const reach = easeInOut(progress) * (mid.c + mid.r + BAND);
        for (let row = 0; row < rows; row += 1) {
          for (let col = 0; col < cols; col += 1) {
            const shown = smooth((reach - (Math.abs(col + 0.5 - mid.c) + Math.abs(row + 0.5 - mid.r))) / BAND);
            if (shown > 0) windowOn(colour, col, row, shown);
          }
        }
        mark(mid.c - 0.5, mid.r - 0.5, 1 - smooth(progress / 0.3));
        frame = requestAnimationFrame(draw);
        return;
      }

      // Lichtschein: im Ring stehen die Felder kurz heller
      pulses = pulses.filter((pulse) => now - pulse.start < PULSE_MS);
      if (!pulses.length) return;
      const rings = pulses.map((pulse) => {
        const age = clamp01((now - pulse.start) / PULSE_MS);
        return { ...pulse, age, front: easeOut(age) * (pulse.far + RING) - RING * 0.5, strength: Math.min(1, (1 - age) * 1.8) };
      });
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          let amount = 0;
          for (const ring of rings) {
            const distance = Math.abs(col + 0.5 - ring.oc) + Math.abs(row + 0.5 - ring.or);
            amount = Math.max(amount, smooth(1 - Math.abs(distance - ring.front) / RING) * ring.strength);
          }
          if (amount > 0.03) windowOn(light, col, row, amount);
        }
      }
      for (const ring of rings) if (ring.mark) mark(ring.oc, ring.or, 1 - smooth(ring.age / 0.45));
      frame = requestAnimationFrame(draw);
    };
    const wake = () => { if (!frame) frame = requestAnimationFrame(draw); };

    const pulse = (oc: number, or: number, withMark: boolean) => {
      if (buildStart >= 0 || !light) return;
      pulses.push({ oc, or, far: Math.max(oc, cols - oc) + Math.max(or, rows - or), start: performance.now(), mark: withMark });
      if (pulses.length > 3) pulses.shift();
      wake();
    };
    const at = (event: PointerEvent): [number, number] => {
      const box = canvas.getBoundingClientRect();
      const scale = side / Math.max(1, box.width);
      return [Math.max(0, Math.min(side, (event.clientX - box.left) * scale)) / CELL, Math.max(0, Math.min(side, (event.clientY - box.top) * scale)) / CELL];
    };
    const onEnter = (event: PointerEvent) => { if (event.pointerType !== "touch" && !pulses.length) pulse(...at(event), false); };
    const onDown = (event: PointerEvent) => pulse(...at(event), true);
    const onFocus = () => { if (link.matches(":focus-visible")) pulse(cols / 2, rows / 2, false); };

    const begin = () => {
      fit();
      if (!colour || !light) { delete link.dataset.fx; buildStart = -1; return; } // Foto nicht lesbar: schlicht in Farbe
      buildStart = performance.now();
      // läuft die Bildfolge nicht (Fenster im Hintergrund), kommt die Farbe trotzdem
      timer = window.setTimeout(settle, BUILD_MS + 500);
      wake();
    };

    // bis zum Auftauchen gedämpft grau; das Foto selbst bleibt dabei sichtbar
    link.dataset.fx = "wait";
    fit();
    const sizes = new ResizeObserver(() => { fit(); if (buildStart > 0 || pulses.length) wake(); });
    sizes.observe(link);
    const onLoad = () => { colour = null; fit(); };
    image.addEventListener("load", onLoad);
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seen.disconnect();
      if (image.complete) begin();
      else image.addEventListener("load", begin, { once: true });
    }, { threshold: 0.6 });
    seen.observe(link);
    link.addEventListener("pointerenter", onEnter);
    link.addEventListener("pointerdown", onDown);
    link.addEventListener("focus", onFocus);

    return () => {
      sizes.disconnect();
      seen.disconnect();
      window.clearTimeout(timer);
      image.removeEventListener("load", onLoad);
      image.removeEventListener("load", begin);
      link.removeEventListener("pointerenter", onEnter);
      link.removeEventListener("pointerdown", onDown);
      link.removeEventListener("focus", onFocus);
      if (frame) cancelAnimationFrame(frame);
      delete link.dataset.fx;
    };
  }, []);

  return (
    <a aria-label={label} className="footer-portrait" href={href} ref={linkRef} rel="author noopener" target="_blank">
      <img alt="" height="128" ref={imageRef} src={src} width="128" />
      <canvas aria-hidden="true" ref={canvasRef} />
    </a>
  );
}
