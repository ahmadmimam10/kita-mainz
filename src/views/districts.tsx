"use client";

import Link from "next/link";
import { useMemo } from "react";
import { ExcelExportButton } from "@/components/excel-export";
import { Meter } from "@/components/kpi";
import { PageHead } from "@/components/page-head";
import { useApp } from "@/components/providers";
import { compareValues, SortHeader, useSort } from "@/components/sort";
import { Sparkline } from "@/components/sparkline";
import { YearScrubber } from "@/components/year-scrubber";
import { dashboard, districtPath, districtSlug, supplyAt, years } from "@/lib/data";
import { asset } from "@/lib/paths";
import { num, pct, signed } from "@/lib/format";
import { socialRoomForDistrict } from "@/lib/social-rooms";
import "@/styles/pages.css";

export function DistrictsView() {
  const { year, yearIndex } = useApp();
  const [sort, toggleSort] = useSort({ field: "total", direction: "asc" });

  const rows = useMemo(() => {
    const direction = sort.direction === "asc" ? 1 : -1;
    return dashboard.districts
      .map((district) => ({
        district,
        supply: supplyAt(district, yearIndex),
        trend: years.map((_, index) => supplyAt(district, index).total),
        room: socialRoomForDistrict(district.name)?.short ?? "",
      }))
      .sort((first, second) => {
        const pick = (row: typeof first): string | number => ({
          name: row.district.name,
          room: `${row.room} ${row.district.name}`,
          facilities: row.district.facilityCount,
          u2Demand: row.district.u2Demand[yearIndex],
          u2Places: row.district.u2Places[yearIndex],
          u2: row.supply.u2,
          ue2Children: row.district.ue2Children[yearIndex],
          ue2Places: row.district.ue2Places[yearIndex],
          ue2: row.supply.ue2,
          total: row.supply.total,
          balance: row.supply.balance,
          trend: row.trend[row.trend.length - 1] - row.trend[0],
        })[sort.field] ?? row.supply.total;
        return compareValues(pick(first), pick(second)) * direction;
      });
  }, [sort, yearIndex]);

  const city = supplyAt(dashboard.city, yearIndex);
  const short = rows.filter((row) => row.supply.total < 100);
  const weakest = [...rows].sort((first, second) => first.supply.total - second.supply.total)[0];

  return (
    <div className="shell page">
      <PageHead
        aside={(
          <ExcelExportButton
            fileName={`Stadtteilvergleich-${year}`}
            rows={rows.map((row) => ({
              Stadtteil: row.district.name,
              Sozialraum: row.room,
              Kitas: row.district.facilityCount,
              "U2-Bedarf": row.district.u2Demand[yearIndex],
              "U2-Plätze": row.district.u2Places[yearIndex],
              "U2-Grad (%)": Number(row.supply.u2.toFixed(1)),
              "Ü2-Kinder": row.district.ue2Children[yearIndex],
              "Ü2-Plätze": row.district.ue2Places[yearIndex],
              "Ü2-Grad (%)": Number(row.supply.ue2.toFixed(1)),
              "Gesamt (%)": Number(row.supply.total.toFixed(1)),
              Saldo: row.supply.balance,
            }))}
            sheetName={`Stadtteile ${year}`}
          />
        )}
        lead={(
          <>
            {year}: In <strong>{short.length} von {rows.length}</strong> Stadtteilen liegt das Angebot unter dem Bedarf.
            Am größten ist die Lücke in <strong>{weakest.district.name}</strong> mit {pct(weakest.supply.total)}.
          </>
        )}
        title="15 Stadtteile im Vergleich"
      />

      <YearScrubber />

      <div className="table-wrap reveal" style={{ "--i": 2 } as React.CSSProperties}>
        <table className="data">
          <caption className="sr-only">Versorgungskennzahlen nach Stadtteil für {year}</caption>
          <thead>
            <tr>
              <SortHeader field="name" label="Stadtteil" onSort={toggleSort} sort={sort} />
              <SortHeader className="left" field="room" label="Sozialraum" onSort={toggleSort} sort={sort} />
              <SortHeader field="facilities" label="Kitas" onSort={toggleSort} sort={sort} />
              <SortHeader field="u2Demand" label="U2-Bedarf" onSort={toggleSort} sort={sort} />
              <SortHeader field="u2Places" label="U2-Plätze" onSort={toggleSort} sort={sort} />
              <SortHeader field="u2" label="U2-Grad" onSort={toggleSort} sort={sort} />
              <SortHeader field="ue2Children" label="Ü2-Kinder" onSort={toggleSort} sort={sort} />
              <SortHeader field="ue2Places" label="Ü2-Plätze" onSort={toggleSort} sort={sort} />
              <SortHeader field="ue2" label="Ü2-Grad" onSort={toggleSort} sort={sort} />
              <SortHeader field="total" label="Gesamt" onSort={toggleSort} sort={sort} />
              <SortHeader field="balance" label="Saldo" onSort={toggleSort} sort={sort} />
              <SortHeader field="trend" label={`Verlauf bis ${years[years.length - 1]}`} onSort={toggleSort} sort={sort} title="Nach Veränderung des Versorgungsgrads sortieren" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.district.name}>
                <th scope="row"><span className="district-name"><img alt="" className="district-sign" height={52} loading="lazy" src={asset(`/images/ansicht/klein/${districtSlug(row.district.name)}.webp`)} width={52} /><Link className="linkish" href={districtPath(row.district.name)}>{row.district.name}</Link></span></th>
                <td className="left muted">{row.room}</td>
                <td>{row.district.facilityCount}</td>
                <td>{num(row.district.u2Demand[yearIndex])}</td>
                <td>{num(row.district.u2Places[yearIndex])}</td>
                <td className={`rate ${row.supply.u2 < 100 ? "negative" : "positive"}`}>{pct(row.supply.u2)}</td>
                <td>{num(row.district.ue2Children[yearIndex])}</td>
                <td>{num(row.district.ue2Places[yearIndex])}</td>
                <td className={`rate ${row.supply.ue2 < 100 ? "negative" : "positive"}`}>{pct(row.supply.ue2)}</td>
                <td><Meter rate={row.supply.total} /></td>
                <td className={row.supply.balance < 0 ? "negative" : "positive"}>{signed(row.supply.balance)}</td>
                <td><Sparkline activeIndex={yearIndex} label={`Versorgungsgrad ${row.district.name}: ${row.trend.map((value) => pct(value)).join(", ")}`} values={row.trend} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row"><Link className="linkish" href="/mainz/">Mainz gesamt</Link></th>
              <td />
              <td>{dashboard.facilities.length}</td>
              <td>{num(dashboard.city.u2Demand[yearIndex])}</td>
              <td>{num(dashboard.city.u2Places[yearIndex])}</td>
              <td className={city.u2 < 100 ? "negative" : "positive"}>{pct(city.u2)}</td>
              <td>{num(dashboard.city.ue2Children[yearIndex])}</td>
              <td>{num(dashboard.city.ue2Places[yearIndex])}</td>
              <td className={city.ue2 < 100 ? "negative" : "positive"}>{pct(city.ue2)}</td>
              <td><Meter rate={city.total} /></td>
              <td className={city.balance < 0 ? "negative" : "positive"}>{signed(city.balance)}</td>
              <td><Sparkline activeIndex={yearIndex} label="Versorgungsgrad Mainz gesamt" values={years.map((_, index) => supplyAt(dashboard.city, index).total)} /></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p className="note">
        <span>
          <strong>So lesen Sie die Tabelle:</strong> Der Versorgungsgrad setzt die Plätze ins Verhältnis zum Bedarf; der senkrechte
          Strich im Balken markiert 100 %. Der Saldo ist die Zahl der Plätze, die fehlen (rot) oder über den Bedarf hinaus vorhanden
          sind. Ein Klick auf eine Spaltenüberschrift sortiert, ein Klick auf den Stadtteil öffnet das Profil.
        </span>
      </p>
    </div>
  );
}
