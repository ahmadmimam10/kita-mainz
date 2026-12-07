"use client";

import { useEffect, useRef, useState } from "react";
import { num } from "@/lib/format";

/** Zählt weich vom bisherigen zum neuen Wert – zeigt, dass sich mit dem Jahr etwas bewegt. */
export function AnimatedNumber({
  value,
  format = num,
  duration = 650,
}: {
  value: number;
  format?: (value: number) => string;
  duration?: number;
}) {
  const [shown, setShown] = useState(value);
  const fromRef = useRef(value);

  useEffect(() => {
    const from = fromRef.current;
    if (from === value) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      fromRef.current = value;
      setShown(value);
      return;
    }
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - (1 - progress) ** 3;
      const current = from + (value - from) * eased;
      fromRef.current = current;
      setShown(current);
      if (progress < 1) frame = window.requestAnimationFrame(tick);
      else fromRef.current = value;
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [duration, value]);

  return <span aria-label={format(value)}>{format(shown)}</span>;
}
