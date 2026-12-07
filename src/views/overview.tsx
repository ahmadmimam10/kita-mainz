"use client";

import Link from "next/link";
import { useState } from "react";
import { Choropleth } from "@/components/choropleth";
import { DistrictRanking } from "@/components/district-ranking";
import { AgeGroupKpis } from "@/components/kpi";
import { PageHead } from "@/components/page-head";
import { useApp } from "@/components/providers";
import { YearScrubber } from "@/components/year-scrubber";
import { dashboard, supplyAt, years } from "@/lib/data";
import { num, pct, signed } from "@/lib/format";
import { asset } from "@/lib/paths";
import { type Metric, METRIC_LABEL } from "@/lib/supply";

const { city } = dashboard;
const last = years.length - 1;

const metricHint: Record<Metric, string> = {
  total: "U2 und Ü2 zusammen",
  u2: "Kinder unter zwei Jahren",
  ue2: "Kinder ab zwei Jahren bis zum Schuleintritt",
};

function Lead({ yearIndex, year }: { yearIndex: number; year: number }) {
  const supply = supplyAt(city, yearIndex);
  const u2 = supply.u2Balance;
  const ue2 = supply.ue2Balance;
  return (
    <>
      {year === years[0] ? `${year} stehen` : `Für ${year} sind`} <strong>{num(supply.places)} Plätze</strong>{" "}
      {year === years[0] ? "einem Bedarf von" : "bei einem Bedarf von"} <strong>{num(supply.demand)}</strong>{" "}
      {year === years[0] ? "gegenüber." : "geplant."}{" "}
      {u2 < 0
        ? <>Für Kinder unter zwei Jahren fehlen <strong className="negative">{num(-u2)} Plätze</strong>; </>
        : <>Für Kinder unter zwei Jahren reicht das Angebot (<strong className="positive">{signed(u2)}</strong>); </>}
      {ue2 < 0
        ? <>ab zwei Jahren fehlen <strong className="negative">{num(-ue2)}</strong>.</>
        : <>ab zwei Jahren gibt es <strong className="positive">{num(ue2)} Plätze mehr</strong> als Kinder.</>}
    </>
  );
}

export function OverviewView() {
  const { year, yearIndex } = useApp();
  const [metric, setMetric] = useState<Metric>("total");
  const [hovered, setHovered] = useState<string | null>(null);

  const short = dashboard.districts.filter((district) => supplyAt(district, yearIndex)[metric] < 100).length;
  const start = supplyAt(city, 0);
  const end = supplyAt(city, last);
  const measurePlaces = dashboard.measures.reduce((sum, measure) => sum + measure.u2 + measure.ue2, 0);

  return (
    <div className="shell page">
      <PageHead
        aside={<img alt="" className="pagehead-figure" height={560} src={asset("/images/start.svg")} width={2048} />}
        facts={[
          { label: "Stadtteile", value: dashboard.districts.length },
          { label: "Einrichtungen", value: dashboard.facilities.length },
          { label: "Maßnahmen bis 2030", value: dashboard.measures.length },
        ]}
        lead={<Lead year={year} yearIndex={yearIndex} />}
        title="Kindertagesbetreuung in Mainz"
      />

      <YearScrubber />

      <section aria-label={`Kennzahlen ${year}`} className="kpi-pair reveal" style={{ "--i": 2 } as React.CSSProperties}>
        <AgeGroupKpis
          demand={city.u2Demand[yearIndex]}
          demandLabel="Bedarf"
          hint="Planungsrelevanter Bedarf nach Ausbauziel"
          places={city.u2Places[yearIndex]}
          tag="U2"
          title="Unter 2 Jahre"
          year={year}
        />
        <AgeGroupKpis
          demand={city.ue2Children[yearIndex]}
          demandLabel="Kinder"
          hint="Kinder ab zwei Jahren bis zum Schuleintritt"
          places={city.ue2Places[yearIndex]}
          tag="Ü2"
          title="Ab 2 Jahre"
          year={year}
        />
      </section>

      <section aria-labelledby="karte-titel" className="panel reveal" style={{ "--i": 3 } as React.CSSProperties}>
        <div className="overview-map-head">
          <div>
            <h2 id="karte-titel">Versorgung nach Stadtteil {year}</h2>
            <p>
              {short === 0
                ? `In allen Stadtteilen reicht das Angebot (${metricHint[metric]}).`
                : `In ${short} von ${dashboard.districts.length} Stadtteilen liegt das Angebot unter dem Bedarf (${metricHint[metric]}).`}
            </p>
          </div>
          <div aria-label="Altersgruppe" className="seg" role="group">
            {(Object.keys(METRIC_LABEL) as Metric[]).map((key) => (
              <button aria-pressed={metric === key} key={key} onClick={() => setMetric(key)} type="button">{METRIC_LABEL[key]}</button>
            ))}
          </div>
        </div>
        <div className="overview-map">
          <div><Choropleth hovered={hovered} metric={metric} onHover={setHovered} yearIndex={yearIndex} /></div>
          <div>
            <div aria-hidden="true" className="ranking-head">
              <span /><span>Stadtteil</span><span>Versorgungsgrad</span><span /><span>Saldo</span>
            </div>
            <DistrictRanking hovered={hovered} metric={metric} onHover={setHovered} yearIndex={yearIndex} />
          </div>
        </div>
      </section>

      <section aria-labelledby="ausblick-titel" className="stack reveal" style={{ "--i": 4 } as React.CSSProperties}>
        <div className="section-head">
          <div>
            <h2 id="ausblick-titel">Was sich bis {years[last]} ändert</h2>
            <p>Planungsstand gegenüber dem Bestand {years[0]}, Gesamtstadt.</p>
          </div>
          <Link className="arrow-link" href="/mainz/">Entwicklung der Gesamtstadt</Link>
        </div>
        <div className="figure-strip">
          <div>
            <span>Plätze U2 und Ü2</span>
            <strong className={end.places - start.places < 0 ? "negative" : undefined}>{signed(end.places - start.places)}</strong>
            <small>{num(start.places)} → {num(end.places)}</small>
          </div>
          <div>
            <span>Bedarf</span>
            <strong>{signed(end.demand - start.demand)}</strong>
            <small>{num(start.demand)} → {num(end.demand)}</small>
          </div>
          <div>
            <span>Versorgungsgrad U2</span>
            <strong className={end.u2 < 100 ? "negative" : "positive"}>{pct(end.u2)}</strong>
            <small>{years[0]}: {pct(start.u2)}</small>
          </div>
          <div>
            <span>Versorgungsgrad Ü2</span>
            <strong className={end.ue2 < 100 ? "negative" : "positive"}>{pct(end.ue2)}</strong>
            <small>{years[0]}: {pct(start.ue2)}</small>
          </div>
          <div>
            <span>Geplante Maßnahmen</span>
            <strong>{dashboard.measures.length}</strong>
            <small>{signed(measurePlaces)} Plätze U2 und Ü2</small>
          </div>
        </div>
      </section>

      <nav aria-labelledby="weiter-titel" className="doorways reveal" style={{ "--i": 5 } as React.CSSProperties}>
        <h2 id="weiter-titel">Weiter im Bedarfsplan</h2>
        <ul>
        {[
          { href: "/stadtteile/", title: "Stadtteile vergleichen", text: "Bedarf, Plätze und Versorgungsgrad aller 15 Stadtteile in einer Tabelle." },
          { href: "/einrichtungen/", title: "Einrichtungen finden", text: `${dashboard.facilities.length} Kitas mit Plätzen, Trägern, Öffnungszeiten und Karte.` },
          { href: "/massnahmen/", title: "Maßnahmen ansehen", text: "Neubauten, Erweiterungen und Anpassungen von 2026 bis 2030." },
          { href: "/erreichbarkeit/", title: "Wege prüfen", text: "Welche Kitas sind von einer Adresse aus zu Fuß oder mit Bus und Bahn erreichbar?" },
          { href: "/simulator/", title: "Szenarien rechnen", text: "Was passiert, wenn Plätze, Kinderzahlen oder Ausbauziele sich ändern?" },
        ].map((item) => (
          <li key={item.href}>
            <Link href={item.href}>
              <strong>{item.title}</strong>
              <span>{item.text}</span>
              <i aria-hidden="true">→</i>
            </Link>
          </li>
        ))}
        </ul>
      </nav>
    </div>
  );
}
