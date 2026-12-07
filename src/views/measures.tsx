"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ExcelExportButton } from "@/components/excel-export";
import { PageHead } from "@/components/page-head";
import { dashboard, districtPath, MEASURE_YEARS, type Measure } from "@/lib/data";
import { asset } from "@/lib/paths";
import { signed } from "@/lib/format";
import "@/styles/pages.css";

type Order = "district" | "facility" | "total";
const orderLabel: Record<Order, string> = { district: "Stadtteil", facility: "Einrichtung", total: "Platzwirkung" };

const sum = (items: Measure[], pick: (item: Measure) => number) => items.reduce((total, item) => total + pick(item), 0);

function Impact({ label, value }: { label: string; value: number }) {
  if (!value) return null;
  return <span className="impact" data-sign={value < 0 ? "minus" : "plus"}><i>{label}</i>{signed(value)}</span>;
}

export function MeasuresView() {
  const [district, setDistrict] = useState("");
  const [order, setOrder] = useState<Order>("district");

  const filtered = useMemo(
    () => dashboard.measures.filter((measure) => !district || measure.district === district),
    [district],
  );
  const districtsWithMeasures = useMemo(
    () => Array.from(new Set(dashboard.measures.map((measure) => measure.district))).sort((first, second) => first.localeCompare(second, "de")),
    [],
  );

  const groups = MEASURE_YEARS.map((year) => {
    const items = filtered
      .filter((measure) => measure.year === year)
      .sort((first, second) => order === "total"
        ? second.total - first.total
        : first[order].localeCompare(second[order], "de") || first.facility.localeCompare(second.facility, "de"));
    return { year, id: `jahr-${year.slice(0, 4)}`, items, total: sum(items, (item) => item.total) };
  });
  const maxYearTotal = Math.max(1, ...groups.map((group) => Math.abs(group.total)));
  const all = dashboard.measures;

  return (
    <div className="shell page">
      <PageHead
        art="massnahmen"
        aside={(
          <ExcelExportButton
            fileName="Massnahmenplanung"
            rows={filtered.map((measure) => ({
              Jahr: measure.year, Stadtteil: measure.district, Einrichtung: measure.facility, Maßnahme: measure.action,
              U2: measure.u2, "Ü2": measure.ue2, "Ü6": measure.ue6, Gesamt: measure.total,
            }))}
            sheetName="Maßnahmen"
          />
        )}
        facts={[{ label: "Planungsstand", value: dashboard.meta.measuresDate }]}
        lead={(
          <>
            <strong>{all.length} Vorhaben</strong> verändern das Platzangebot zwischen 2026 und 2030 – Neubauten, Erweiterungen,
            Umzüge und angepasste Betriebserlaubnisse. Zusammen bringen sie{" "}
            <strong className="positive">{signed(sum(all, (item) => item.total))} Plätze</strong>.
          </>
        )}
        title="Maßnahmen bis 2030"
      />

      <div className="figure-strip reveal" style={{ "--i": 1 } as React.CSSProperties}>
        <div><span>U2-Plätze</span><strong>{signed(sum(filtered, (item) => item.u2))}</strong><small>Kinder unter zwei Jahren</small></div>
        <div><span>Ü2-Plätze</span><strong>{signed(sum(filtered, (item) => item.ue2))}</strong><small>ab zwei Jahren bis Schuleintritt</small></div>
        <div><span>Ü6-Plätze</span><strong>{signed(sum(filtered, (item) => item.ue6))}</strong><small>Hort</small></div>
        <div>
          <span>Insgesamt</span>
          <strong>{signed(sum(filtered, (item) => item.total))}</strong>
          <small>{filtered.length} {filtered.length === 1 ? "Maßnahme" : "Maßnahmen"}{district ? ` in ${district}` : ""}</small>
        </div>
      </div>

      <div className="toolbar reveal" style={{ "--i": 2 } as React.CSSProperties}>
        <label className="field">
          <span>Stadtteil</span>
          <select className="select" onChange={(event) => setDistrict(event.target.value)} value={district}>
            <option value="">Alle Stadtteile</option>
            {districtsWithMeasures.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <div className="field">
          <span>Sortieren nach</span>
          <div aria-label="Sortierung" className="seg" role="group">
            {(Object.keys(orderLabel) as Order[]).map((key) => (
              <button aria-pressed={order === key} key={key} onClick={() => setOrder(key)} type="button">{orderLabel[key]}</button>
            ))}
          </div>
        </div>
        <nav aria-label="Zum Jahr springen" className="toolbar-jump">
          {groups.filter((group) => group.items.length).map((group) => <a href={`#${group.id}`} key={group.year}>{group.year}</a>)}
        </nav>
      </div>

      <div className="timeline">
        {groups.map((group, groupIndex) => (
          <section aria-labelledby={`${group.id}-titel`} className="timeline-year reveal" id={group.id} key={group.year} style={{ "--i": 3 + groupIndex } as React.CSSProperties}>
            <header>
              <h2 id={`${group.id}-titel`}>{group.year}</h2>
              <p>
                <strong className={group.total < 0 ? "negative" : undefined}>{signed(group.total)} Plätze</strong>
                <span>{group.items.length} {group.items.length === 1 ? "Maßnahme" : "Maßnahmen"}</span>
              </p>
              <i aria-hidden="true" className="gauge gauge-in"><b className={group.total < 0 ? "neg" : undefined} style={{ "--w": `${(Math.abs(group.total) / maxYearTotal) * 100}%` } as React.CSSProperties} /></i>
            </header>
            {group.items.length ? (
              <ol>
                {group.items.map((measure) => (
                  <li key={`${measure.district}-${measure.facility}-${measure.action}`}>
                    <Link className="timeline-district" href={districtPath(measure.district)}>{measure.district}</Link>
                    <div className="timeline-text"><strong>{measure.facility}</strong><small>{measure.action}</small></div>
                    <div className="timeline-impacts">
                      <Impact label="U2" value={measure.u2} />
                      <Impact label="Ü2" value={measure.ue2} />
                      <Impact label="Ü6" value={measure.ue6} />
                    </div>
                    <b className={`timeline-total ${measure.total < 0 ? "negative" : measure.total > 0 ? "positive" : ""}`}>{signed(measure.total)}</b>
                  </li>
                ))}
              </ol>
            ) : <p className="empty">Keine Maßnahme{district ? ` in ${district}` : ""} in diesem Jahr.</p>}
          </section>
        ))}
      </div>

      <p className="note warn">
        <span>
          <strong>Planungshinweis:</strong> Insbesondere Maßnahmen ab 2028 können sich durch Baurecht, Planung und Bauausführung
          verzögern. Einige für 2030 abgebildete Vorhaben werden voraussichtlich erst in den Folgejahren realisiert.
        </span>
      </p>
    </div>
  );
}
