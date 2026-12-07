"use client";

import { useEffect, useState } from "react";
import { years } from "@/lib/data";
import { Icon } from "./icons";
import { useApp } from "./providers";

/** Jahreswahl für alle Seiten. Der Abspielknopf läuft einmal von 2025 bis 2030 durch. */
export function YearScrubber({ hint = "2025 Bestand · ab 2026 Prognose" }: { hint?: string }) {
  const { year, setYear } = useApp();
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const index = years.indexOf(year);
    if (index >= years.length - 1) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setYear(years[index + 1]), 1150);
    return () => window.clearTimeout(timer);
  }, [playing, setYear, year]);

  function toggle() {
    if (playing) { setPlaying(false); return; }
    if (year === years[years.length - 1]) setYear(years[0]);
    setPlaying(true);
  }

  return (
    <div aria-label="Planungsjahr wählen" className="yearbar reveal" role="group" style={{ "--i": 1 } as React.CSSProperties}>
      <button
        aria-label={playing ? "Zeitverlauf anhalten" : "Zeitverlauf 2025 bis 2030 abspielen"}
        className="yearbar-play"
        onClick={toggle}
        title={playing ? "Anhalten" : "Verlauf abspielen"}
        type="button"
      >
        <Icon name={playing ? "pause" : "play"} size={12} />
      </button>
      <span className="yearbar-label">Planungsjahr</span>
      <div className="yearbar-track" style={{ "--at": years.indexOf(year), "--n": years.length } as React.CSSProperties}>
        {years.map((item) => (
          <button
            aria-pressed={item === year}
            className="yearbar-year"
            key={item}
            onClick={() => { setPlaying(false); setYear(item); }}
            type="button"
          >
            {item}
          </button>
        ))}
        <i aria-hidden="true" className="yearbar-marker" />
      </div>
      <span className="yearbar-hint">{hint}</span>
    </div>
  );
}
