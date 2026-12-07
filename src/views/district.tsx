"use client";

import Link from "next/link";
import { useMemo } from "react";
import { DevelopmentTable, RateChart, SupplyCharts } from "@/components/development";
import { DistrictLocator } from "@/components/district-locator";
import { ExcelExportButton } from "@/components/excel-export";
import { AgeGroupKpis } from "@/components/kpi";
import { PageHead } from "@/components/page-head";
import { useApp } from "@/components/providers";
import { compareValues, SortHeader, useSort } from "@/components/sort";
import { YearScrubber } from "@/components/year-scrubber";
import { addressFor, dashboard, districtPath, districtSlug, googleMapsUrl, operatorLabel, supplyAt, years } from "@/lib/data";
import { asset } from "@/lib/paths";
import { num, pct, signed } from "@/lib/format";
import { catchmentFor, shortSchoolName } from "@/lib/schools";
import { socialRoomForDistrict } from "@/lib/social-rooms";
import "@/styles/pages.css";

export function DistrictView({ name }: { name: string }) {
  const { year, yearIndex } = useApp();
  const [sort, toggleSort] = useSort({ field: "name", direction: "asc" });
  const district = dashboard.districts.find((item) => item.name === name)!;
  const index = dashboard.districts.indexOf(district);
  const previous = dashboard.districts[(index - 1 + dashboard.districts.length) % dashboard.districts.length];
  const next = dashboard.districts[(index + 1) % dashboard.districts.length];
  const measures = dashboard.measures.filter((item) => item.district === name);
  const supply = supplyAt(district, yearIndex);
  const room = socialRoomForDistrict(name);
  const rank = [...dashboard.districts]
    .sort((first, second) => supplyAt(first, yearIndex).total - supplyAt(second, yearIndex).total)
    .indexOf(district) + 1;

  const facilities = useMemo(() => {
    const direction = sort.direction === "asc" ? 1 : -1;
    return dashboard.facilities
      .filter((item) => item.district === name)
      .sort((first, second) => {
        const pick = (item: typeof first): string | number => ({
          name: item.name,
          operator: item.operator,
          address: addressFor(item)?.address ?? "",
          u2: item.u2_7h + item.u2_9h,
          ue2: item.ue2_7h + item.ue2_9h,
          ue6: item.ue6,
          total: item.total,
          hours: item.hours,
        })[sort.field] ?? item.name;
        return compareValues(pick(first), pick(second)) * direction;
      });
  }, [name, sort]);

  const capacity = [
    { label: "U2 ab 7 Stunden", value: district.capacity.u2_7h, color: "var(--amber)" },
    { label: "U2 ab 9 Stunden", value: district.capacity.u2_9h, color: "var(--amber)" },
    { label: "U2 in Tagespflege", value: district.daycare, color: "var(--amber)" },
    { label: "Ü2 ab 7 Stunden", value: district.capacity.ue2_7h, color: "var(--rhein)" },
    { label: "Ü2 ab 9 Stunden", value: district.capacity.ue2_9h, color: "var(--rhein)" },
    { label: "Ü6 / Hort", value: district.capacity.ue6, color: "var(--faint)" },
  ];
  const maxCapacity = Math.max(1, ...capacity.map((item) => item.value));

  return (
    <div className="shell page" key={name}>
      <PageHead
        art={districtSlug(name)}
        aside={<DistrictLocator name={name} />}
        crumbs={[{ label: "Stadtteile", href: "/stadtteile/" }, { label: room?.short ?? "Stadtteil" }]}
        facts={[
          { label: "Einrichtungen", value: district.facilityCount },
          { label: `Rang ${year}`, value: `${rank} von ${dashboard.districts.length}` },
        ]}
        lead={(
          <>
            {year === years[0] ? `${year} stehen` : `Für ${year} sind`} <strong>{num(supply.places)} Plätze</strong> bei
            einem Bedarf von <strong>{num(supply.demand)}</strong> {year === years[0] ? "zur Verfügung" : "geplant"} –
            ein Versorgungsgrad von <strong className={supply.total < 100 ? "negative" : "positive"}>{pct(supply.total)}</strong>.
            {" "}{supply.balance < 0 ? `Es fehlen ${num(-supply.balance)} Plätze.` : `Das sind ${num(supply.balance)} Plätze über dem Bedarf.`}
          </>
        )}
        title={name.replace("/", "/​")}
      />

      <YearScrubber />

      <section aria-label={`Kennzahlen ${year}`} className="kpi-pair reveal" style={{ "--i": 2 } as React.CSSProperties}>
        <AgeGroupKpis demand={district.u2Demand[yearIndex]} demandLabel="Bedarf" hint="Planungsrelevanter Bedarf nach Ausbauziel" places={district.u2Places[yearIndex]} tag="U2" title="Unter 2 Jahre" year={year} />
        <AgeGroupKpis demand={district.ue2Children[yearIndex]} demandLabel="Kinder" hint="Kinder ab zwei Jahren bis zum Schuleintritt" places={district.ue2Places[yearIndex]} tag="Ü2" title="Ab 2 Jahre" year={year} />
      </section>

      <div className="reveal" style={{ "--i": 3 } as React.CSSProperties}><SupplyCharts scope={name} series={district} /></div>
      <RateChart scope={name} series={district} />
      <DevelopmentTable scope={name} series={district} />

      <div className="cols-2">
        <section className="panel">
          <div className="panel-head">
            <div><h2>Genehmigte Plätze nach Betreuungsumfang</h2><p>Stand {dashboard.meta.capacityDate}</p></div>
            <ExcelExportButton
              fileName={`${name}-Kapazitaet`}
              label="Excel"
              rows={capacity.map((item) => ({ Betreuungsumfang: item.label, Plätze: item.value }))}
              sheetName="Kapazität"
              small
            />
          </div>
          <div className="panel-body">
            <div className="bars">
              {capacity.map((item, position) => (
                <div key={item.label}>
                  <span>{item.label}</span>
                  <i className="gauge gauge-large gauge-in"><b style={{ "--w": `${item.value ? Math.max(1.5, (item.value / maxCapacity) * 100) : 0}%`, animationDelay: `${position * 70}ms`, color: item.color } as React.CSSProperties} /></i>
                  <strong>{num(item.value)}</strong>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Maßnahmen im Stadtteil</h2>
              <p>{measures.length ? `${measures.length} Vorhaben bis ${years[years.length - 1]}` : `Planungsstand ${dashboard.meta.measuresDate}`}</p>
            </div>
            {measures.length > 0 && (
              <ExcelExportButton
                fileName={`${name}-Massnahmen`}
                label="Excel"
                rows={measures.map((measure) => ({
                  Jahr: measure.year, Einrichtung: measure.facility, Maßnahme: measure.action,
                  U2: measure.u2, "Ü2": measure.ue2, "Ü6": measure.ue6, Gesamt: measure.total,
                }))}
                sheetName="Maßnahmen"
                small
              />
            )}
          </div>
          <div className="panel-body">
            {measures.length ? (
              <ul className="measure-list">
                {measures.map((measure) => (
                  <li key={`${measure.year}-${measure.facility}-${measure.action}`}>
                    <span className="measure-year">{measure.year}</span>
                    <span className="measure-text"><strong>{measure.facility}</strong><small>{measure.action}</small></span>
                    <b className={measure.total < 0 ? "negative" : "positive"}>{signed(measure.total)}</b>
                  </li>
                ))}
              </ul>
            ) : <p className="empty">Im Bedarfsplan ist für {name} keine Maßnahme ausgewiesen.</p>}
          </div>
        </section>
      </div>

      <section aria-labelledby="kitas-titel" className="stack">
        <div className="section-head">
          <div>
            <h2 id="kitas-titel">{facilities.length} Einrichtungen in {name}</h2>
            <p>Genehmigte Plätze zum {dashboard.meta.capacityDate}. Die Adresse öffnet den Standort in Google Maps.</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link className="btn btn-quiet" href={`/einrichtungen/?stadtteil=${encodeURIComponent(name)}`}>Auf der Karte ansehen</Link>
            <ExcelExportButton
              fileName={`${name}-Einrichtungen`}
              rows={facilities.map((facility) => ({
                Einrichtung: facility.name,
                Adresse: addressFor(facility)?.address ?? "",
                Träger: operatorLabel(facility.operator),
                Grundschulbezirk: catchmentFor(facility)?.schoolCatchment ?? "",
                "U2 · 7h": facility.u2_7h, "U2 · 9h": facility.u2_9h,
                "Ü2 · 7h": facility.ue2_7h, "Ü2 · 9h": facility.ue2_9h,
                "Ü6": facility.ue6, Gesamt: facility.total, Öffnungszeit: facility.hours,
              }))}
              sheetName="Einrichtungen"
            />
          </div>
        </div>
        <div className="table-wrap">
          <table className="data">
            <caption className="sr-only">Einrichtungen und Kapazitäten in {name}</caption>
            <thead>
              <tr>
                <SortHeader field="name" label="Einrichtung" onSort={toggleSort} sort={sort} />
                <SortHeader className="left" field="address" label="Adresse" onSort={toggleSort} sort={sort} />
                <SortHeader className="left" field="operator" label="Träger" onSort={toggleSort} sort={sort} />
                <th className="left" scope="col">Grundschulbezirk</th>
                <SortHeader field="u2" label="U2" onSort={toggleSort} sort={sort} />
                <SortHeader field="ue2" label="Ü2" onSort={toggleSort} sort={sort} />
                <SortHeader field="ue6" label="Ü6" onSort={toggleSort} sort={sort} />
                <SortHeader field="total" label="Gesamt" onSort={toggleSort} sort={sort} />
                <SortHeader field="hours" label="Öffnungszeit" onSort={toggleSort} sort={sort} />
              </tr>
            </thead>
            <tbody>
              {facilities.map((facility) => {
                const address = addressFor(facility);
                const catchment = catchmentFor(facility);
                return (
                  <tr key={facility.name}>
                    <th scope="row">{facility.name}</th>
                    <td className="left">{address ? <a className="linkish" href={googleMapsUrl(address.address)} rel="noreferrer" target="_blank">{address.street}</a> : "–"}</td>
                    <td className="left muted">{operatorLabel(facility.operator)}</td>
                    <td className="left muted">{catchment ? shortSchoolName(catchment.schoolCatchment) : "–"}</td>
                    <td>{facility.u2_7h + facility.u2_9h || "–"}</td>
                    <td>{facility.ue2_7h + facility.ue2_9h || "–"}</td>
                    <td>{facility.ue6 || "–"}</td>
                    <td><b>{num(facility.total)}</b></td>
                    <td>{facility.hours}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <nav aria-label="Weitere Stadtteile" className="pager">
        <Link href={districtPath(previous.name)}><small>Vorheriger Stadtteil</small><strong>← {previous.name}</strong></Link>
        <Link href="/stadtteile/"><small>Übersicht</small><strong>Alle Stadtteile</strong></Link>
        <Link href={districtPath(next.name)}><small>Nächster Stadtteil</small><strong>{next.name} →</strong></Link>
      </nav>
    </div>
  );
}
