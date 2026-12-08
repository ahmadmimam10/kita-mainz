"use client";

import { useState } from "react";
import { CityModel } from "@/components/city-model";
import type { Model } from "@/lib/city-model";
import { dashboard, supplyAt } from "@/lib/data";
import { pct } from "@/lib/format";
import { useApp } from "@/components/providers";
import { YearScrubber } from "@/components/year-scrubber";
import { type Metric, METRIC_LABEL, SUPPLY_BINS } from "@/lib/supply";

const metricHint: Record<Metric, string> = {
  total: "alle Kinder bis zum Schuleintritt",
  u2: "Kinder unter zwei Jahren",
  ue2: "Kinder ab zwei Jahren",
};

/**
 * Startseite: Das Stadtmodell ist der ganze Öffner – ohne Titelzeile, ohne Kennzahlenkacheln.
 * Zahlen und Listen stehen auf den Unterseiten; hier wählt man nur Jahr und Altersgruppe.
 * Jahreswahl und Legende stehen wie das Schriftfeld eines Plans in den freien Ecken des Blatts. Der Versorgungsgrad
 * der ganzen Stadt steht leise auf der Farbskala: ein feiner Strich an seiner Stelle, die Zahl darüber.
 */
export function OverviewView({ model }: { model: Model }) {
  const { year, yearIndex } = useApp();
  const [metric, setMetric] = useState<Metric>("total");
  const city = supplyAt(dashboard.city, yearIndex)[metric];
  // Lage auf der Skala: die Grenzen 80, 90, 100 und 110 % stehen bei einem, zwei, drei und vier Fünfteln
  const place = Math.max(0.02, Math.min(0.98, (city - 70) / 50));

  return (
    <div className="shell page stage-page">
      <h1 className="sr-only">Kitabedarfsplan Mainz: Versorgung der 15 Stadtteile {year}</h1>
      <section aria-label={`Stadtmodell ${year}`} className="stage">
        <CityModel metric={metric} model={model} yearIndex={yearIndex} />
        <div className="stage-year">
          <YearScrubber hint="" />
        </div>
        <div className="stage-side">
          <span className="stage-cap">Versorgungsgrad {year}</span>
          <div aria-label="Altersgruppe" className="seg" role="group">
            {(Object.keys(METRIC_LABEL) as Metric[]).map((key) => (
              <button aria-pressed={metric === key} key={key} onClick={() => setMetric(key)} title={metricHint[key]} type="button">{METRIC_LABEL[key]}</button>
            ))}
          </div>
          <div aria-label={`Farbstufen: ${SUPPLY_BINS.map((bin) => bin.label).join(", ")}. Mainz gesamt: ${pct(city)}`} className="stage-scale" role="img">
            {SUPPLY_BINS.map((bin) => <i key={bin.label} style={{ "--tone": bin.color } as React.CSSProperties} />)}
            {SUPPLY_BINS.map((bin) => <span key={bin.label}>{Number.isFinite(bin.below) ? bin.below : "%"}</span>)}
            <b className="stage-city" data-end={place > 0.5 ? "" : undefined} style={{ "--at": place.toFixed(3) } as React.CSSProperties}><em>Mainz</em> {pct(city)}</b>
          </div>
          <span className="stage-note">Höhe und Farbe der Blöcke</span>
        </div>
      </section>
    </div>
  );
}
