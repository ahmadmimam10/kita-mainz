"use client";

import Link from "next/link";
import { DevelopmentTable, RateChart, SERIES_COLOR, SupplyCharts } from "@/components/development";
import { ExcelExportButton } from "@/components/excel-export";
import { AgeGroupKpis } from "@/components/kpi";
import { LineChart } from "@/components/line-chart";
import { PageHead } from "@/components/page-head";
import { useApp } from "@/components/providers";
import { YearScrubber } from "@/components/year-scrubber";
import { dashboard, districtPath, districtSlug, MEASURE_YEARS, supplyAt, years } from "@/lib/data";
import { asset } from "@/lib/paths";
import { num, pct, signed } from "@/lib/format";
import "@/styles/pages.css";

const { city } = dashboard;

export function MainzView() {
  const { year, yearIndex } = useApp();
  const impacts = MEASURE_YEARS.map((label) => {
    const items = dashboard.measures.filter((measure) => measure.year === label);
    return { label, count: items.length, total: items.reduce((sum, item) => sum + item.total, 0) };
  });
  const maxImpact = Math.max(...impacts.map((item) => Math.abs(item.total)), 1);
  const firstHistoric = city.historicYears[0];
  const lastHistoric = city.historicYears[city.historicYears.length - 1];
  const historicGrowth = city.historicPlaces[city.historicPlaces.length - 1] - city.historicPlaces[0];

  return (
    <div className="shell page">
      <PageHead
        art="mainz"
        facts={[
          { label: "Kinder mit Rechtsanspruch (30.09.2025)", value: num(city.entitledChildren) },
          { label: `Plätze ${years[0]}`, value: num(city.places[0]) },
          { label: `Plätze ${years[years.length - 1]}`, value: num(city.places[years.length - 1]) },
        ]}
        lead={`Bedarf, Plätze und Versorgung der Gesamtstadt – vom Bestand ${years[0]} bis zur Planung ${years[years.length - 1]}, mit Rückblick bis ${firstHistoric}.`}
        title="Mainz gesamt"
      />

      <YearScrubber />

      <section aria-label={`Kennzahlen ${year}`} className="kpi-pair reveal" style={{ "--i": 2 } as React.CSSProperties}>
        <AgeGroupKpis demand={city.u2Demand[yearIndex]} demandLabel="Bedarf" hint="Planungsrelevanter Bedarf nach Ausbauziel" places={city.u2Places[yearIndex]} tag="U2" title="Unter 2 Jahre" year={year} />
        <AgeGroupKpis demand={city.ue2Children[yearIndex]} demandLabel="Kinder" hint="Kinder ab zwei Jahren bis zum Schuleintritt" places={city.ue2Places[yearIndex]} tag="Ü2" title="Ab 2 Jahre" year={year} />
      </section>

      <div className="reveal" style={{ "--i": 3 } as React.CSSProperties}><SupplyCharts scope="Mainz" series={city} /></div>
      <RateChart scope="Mainz" series={city} />
      <DevelopmentTable scope="Mainz" series={city} />

      <div className="cols-2">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Rückblick {firstHistoric} bis {lastHistoric}</h2>
              <p>In {lastHistoric - firstHistoric} Jahren kamen {num(historicGrowth)} Plätze hinzu.</p>
            </div>
            <ExcelExportButton
              fileName="Mainz-historische-Entwicklung"
              label="Excel"
              rows={city.historicYears.map((item, index) => ({
                Jahr: item, Plätze: city.historicPlaces[index], "Kinder mit Rechtsanspruch": city.historicChildren[index],
              }))}
              small
            />
          </div>
          <div className="panel-body">
            <LineChart
              ariaLabel={`Plätze und Kinder mit Rechtsanspruch ${firstHistoric} bis ${lastHistoric}`}
              labels={city.historicYears}
              series={[
                { name: "Kinder mit Rechtsanspruch", color: SERIES_COLOR.demand, values: city.historicChildren },
                { name: "Plätze", color: SERIES_COLOR.places, values: city.historicPlaces, area: true },
              ]}
            />
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><h2>Platzwirkung der Maßnahmen</h2><p>Summe aller geplanten Veränderungen je Jahr, einschließlich Hortplätzen (Ü6).</p></div>
            <ExcelExportButton
              fileName="Mainz-Platzwirkung-nach-Jahr"
              label="Excel"
              rows={impacts.map((item) => ({ Jahr: item.label, Maßnahmen: item.count, Platzwirkung: item.total }))}
              small
            />
          </div>
          <div className="panel-body stack">
            <div className="bars">
              {impacts.map((item, index) => (
                <div key={item.label}>
                  <span>{item.label}</span>
                  <i className="gauge gauge-large gauge-in"><b className={item.total < 0 ? "neg" : undefined} style={{ "--w": `${Math.max(1.5, (Math.abs(item.total) / maxImpact) * 100)}%`, animationDelay: `${index * 80}ms` } as React.CSSProperties} /></i>
                  <strong>{signed(item.total)}</strong>
                  <small>{item.count} {item.count === 1 ? "Maßnahme" : "Maßnahmen"}</small>
                </div>
              ))}
            </div>
            <p><Link className="arrow-link" href="/massnahmen/">Alle Maßnahmen ansehen</Link></p>
          </div>
        </section>
      </div>

      <section aria-labelledby="stadtteile-titel" className="stack">
        <div className="section-head">
          <div><h2 id="stadtteile-titel">Die 15 Stadtteile {year}</h2><p>Versorgungsgrad gesamt (U2 und Ü2) im gewählten Jahr.</p></div>
          <Link className="arrow-link" href="/stadtteile/">Stadtteile vergleichen</Link>
        </div>
        <div className="district-grid">
          {dashboard.districts.map((district) => {
            const supply = supplyAt(district, yearIndex);
            return (
              <Link href={districtPath(district.name)} key={district.name}>
                <img alt="" height={56} loading="lazy" src={asset(`/images/ansicht/klein/${districtSlug(district.name)}.webp`)} width={56} />
                <span><strong>{district.name.replace("/", "/​")}</strong><small>{district.facilityCount} Einrichtungen</small></span>
                <b className={supply.total < 100 ? "negative" : "positive"}>{pct(supply.total)}</b>
              </Link>
            );
          })}
        </div>
      </section>

      <p className="note">
        <span>
          <strong>Zur Einordnung:</strong> Der U2-Bedarf ist ein Planungswert – die Zahl der Kinder unter zwei Jahren,
          gewichtet mit dem Ausbauziel. Ü2 zählt alle Kinder ab zwei Jahren bis zum Schuleintritt. Prognosen sind
          Planungswerte; langfristige Maßnahmen können sich verzögern und teilweise erst nach {years[years.length - 1]} wirksam werden.
        </span>
      </p>
    </div>
  );
}
