"use client";

import { useEffect, useRef } from "react";
import { prefersCalm } from "@/lib/raster-fx";

/**
 * Bildnis in der Fußzeile. Das Foto ist ein gewöhnliches Bild: immer sichtbar, scharf, in Farbe – es wird nie
 * zerlegt, gerastert, verzerrt oder eingefärbt. Bewegt wird nur seine Lage auf dem Blatt (raster.css):
 *
 * – Dahinter steht sein Platz als feine Linie, daran der rote Standort aus dem Zeichen.
 * – Kommt es beim Blättern ins Blickfeld, wird die Linie einmal um das Foto gezogen, das Foto hebt sich aus
 *   seinem Platz und der Standort setzt sich an die Ecke.
 * – Unter dem Zeiger löst sich das Foto ein Stück weiter vom Blatt und folgt ihm leicht; die Linie weicht
 *   in die Gegenrichtung. Beim Drücken legt es sich zurück in seinen Platz.
 *
 * Ohne Skript oder bei reduzierter Bewegung steht alles fertig da.
 */
export function Portrait({ src, href, label }: { src: string; href: string; label: string }) {
  const linkRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const link = linkRef.current;
    if (!link || prefersCalm()) return;

    link.dataset.fx = "wait";
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seen.disconnect();
      link.dataset.fx = "on";
    }, { threshold: 0.6 });
    seen.observe(link);

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const box = link.getBoundingClientRect();
      const share = (value: number, from: number, size: number) => Math.max(-1, Math.min(1, ((value - from) / Math.max(1, size)) * 2 - 1));
      link.style.setProperty("--px", share(event.clientX, box.left, box.width).toFixed(3));
      link.style.setProperty("--py", share(event.clientY, box.top, box.height).toFixed(3));
    };
    const onLeave = () => { link.style.removeProperty("--px"); link.style.removeProperty("--py"); };
    link.addEventListener("pointermove", onMove);
    link.addEventListener("pointerleave", onLeave);

    return () => {
      seen.disconnect();
      link.removeEventListener("pointermove", onMove);
      link.removeEventListener("pointerleave", onLeave);
      onLeave();
      delete link.dataset.fx;
    };
  }, []);

  return (
    <a aria-label={label} className="footer-portrait" href={href} ref={linkRef} rel="author noopener" target="_blank">
      <svg aria-hidden="true" className="portrait-place"><rect pathLength="1" /></svg>
      <i aria-hidden="true" className="portrait-spot" />
      <img alt="" height="128" src={src} width="128" />
    </a>
  );
}
