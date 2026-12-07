"use client";

import { type PlanningSeries, supplyAt, years } from "@/lib/data";
import { num, pct, signed } from "@/lib/format";
import { ExcelExportButton } from "./excel-export";
import { LineChart } from "./line-chart";
import { useApp } from "./providers";

export const SERIES_COLOR = {
  places: "var(--rhein)",
  demand: "var(--ink)",
  u2: "var(--amber)",
  ue2: "var(--rhein)",
};

/** Zwei Diagramme nebeneinander: Plätze und Bedarf für U2 und Ü2. */
export function SupplyCharts({ series, scope }: { series: PlanningSeries; scope: string }) {
  const { yearIndex, setYear } = useApp();
  const select = (index: number) => setYear(years[index]);
  return (
    <div className="cols-2">
      <section className="panel">
        <div className="panel-head">
          <div><h2><span className="tag tag-u2">U2</span> Plätze und Bedarf</h2><p>Kinder unter zwei Jahren, {years[0]} bis {years[years.length - 1]}</p></div>
          <ExcelExportButton
            fileName={`${scope}-U2-Entwicklung`}
            label="Excel"
            rows={years.map((year, index) => ({ Jahr: year, "U2-Plätze": series.u2Places[index], "U2-Bedarf": series.u2Demand[index] }))}
            small
          />
        </div>
        <div className="panel-body">
          <LineChart
            activeIndex={yearIndex}
            ariaLabel={`${scope}: U2-Plätze und U2-Bedarf ${years[0]} bis ${years[years.length - 1]}`}
            forecastFrom={1}
            labels={years}
            onSelect={select}
            series={[
              { name: "U2-Bedarf", color: SERIES_COLOR.demand, values: series.u2Demand },
              { name: "U2-Plätze", color: SERIES_COLOR.places, values: series.u2Places, area: true },
            ]}
          />
        </div>
      </section>
      <section className="panel">
        <div className="panel-head">
          <div><h2><span className="tag tag-ue2">Ü2</span> Plätze und Kinder</h2><p>Kinder ab zwei Jahren bis zum Schuleintritt</p></div>
          <ExcelExportButton
            fileName={`${scope}-UE2-Entwicklung`}
            label="Excel"
            rows={years.map((year, index) => ({ Jahr: year, "Ü2-Plätze": series.ue2Places[index], "Ü2-Kinder": series.ue2Children[index] }))}
            small
          />
        </div>
        <div className="panel-body">
          <LineChart
            activeIndex={yearIndex}
            ariaLabel={`${scope}: Ü2-Plätze und Ü2-Kinder ${years[0]} bis ${years[years.length - 1]}`}
            forecastFrom={1}
            labels={years}
            onSelect={select}
            series={[
              { name: "Ü2-Kinder", color: SERIES_COLOR.demand, values: series.ue2Children },
              { name: "Ü2-Plätze", color: SERIES_COLOR.places, values: series.ue2Places, area: true },
            ]}
          />
        </div>
      </section>
    </div>
  );
}

export function RateChart({ series, scope }: { series: PlanningSeries; scope: string }) {
  const { yearIndex, setYear } = useApp();
  const u2 = years.map((_, index) => supplyAt(series, index).u2);
  const ue2 = years.map((_, index) => supplyAt(series, index).ue2);
  const total = years.map((_, index) => supplyAt(series, index).total);
  return (
    <section className="panel">
      <div className="panel-head">
        <div><h2>Versorgungsgrad</h2><p>Plätze im Verhältnis zum Bedarf. Bei 100 % gibt es rechnerisch für jedes Kind einen Platz.</p></div>
        <ExcelExportButton
          fileName={`${scope}-Versorgungsgrade`}
          label="Excel"
          rows={years.map((year, index) => ({
            Jahr: year,
            "U2 (%)": Number(u2[index].toFixed(1)),
            "Ü2 (%)": Number(ue2[index].toFixed(1)),
            "Gesamt (%)": Number(total[index].toFixed(1)),
          }))}
          small
        />
      </div>
      <div className="panel-body">
        <LineChart
          activeIndex={yearIndex}
          ariaLabel={`${scope}: Versorgungsgrad U2, Ü2 und gesamt`}
          forecastFrom={1}
          format={pct}
          height={280}
          labels={years}
          onSelect={(index) => setYear(years[index])}
          refLine={{ value: 100, label: "100 % – Bedarf gedeckt" }}
          series={[
            { name: "Gesamt", color: "var(--faint)", values: total, dashed: true },
            { name: "U2", color: SERIES_COLOR.u2, values: u2 },
            { name: "Ü2", color: SERIES_COLOR.ue2, values: ue2 },
          ]}
        />
      </div>
    </section>
  );
}

/** Jahrestabelle; das gewählte Planungsjahr ist markiert und per Klick wählbar. */
export function DevelopmentTable({ series, scope }: { series: PlanningSeries; scope: string }) {
  const { year: selected, setYear } = useApp();
  const rows = years.map((year, index) => ({ year, index, supply: supplyAt(series, index) }));
  return (
    <section className="panel">
      <div className="panel-head">
        <div><h2>Alle Jahre im Vergleich</h2><p>{years[0]} ist der Bestand, die Folgejahre sind Planungswerte. Eine Zeile anklicken, um das Jahr zu wählen.</p></div>
        <ExcelExportButton
          fileName={`${scope}-Entwicklung-${years[0]}-${years[years.length - 1]}`}
          label="Excel"
          rows={rows.map(({ year, index, supply }) => ({
            Jahr: year,
            "U2-Bedarf": series.u2Demand[index],
            "U2-Plätze": series.u2Places[index],
            "U2-Grad (%)": Number(supply.u2.toFixed(1)),
            "Ü2-Kinder": series.ue2Children[index],
            "Ü2-Plätze": series.ue2Places[index],
            "Ü2-Grad (%)": Number(supply.ue2.toFixed(1)),
            "Gesamt (%)": Number(supply.total.toFixed(1)),
            Gesamtsaldo: supply.balance,
          }))}
          sheetName="Entwicklung"
          small
        />
      </div>
      <div className="table-wrap flush" style={{ marginTop: 16 }}>
        <table className="data year-table">
          <caption className="sr-only">Bedarf, Plätze und Versorgungsgrad je Jahr für {scope}</caption>
          <thead>
            <tr>
              <th scope="col">Jahr</th>
              <th scope="col">U2-Bedarf</th><th scope="col">U2-Plätze</th><th scope="col">U2-Saldo</th><th scope="col">U2-Grad</th>
              <th scope="col">Ü2-Kinder</th><th scope="col">Ü2-Plätze</th><th scope="col">Ü2-Saldo</th><th scope="col">Ü2-Grad</th>
              <th scope="col">Gesamt</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ year, index, supply }) => (
              <tr aria-selected={year === selected} key={year} onClick={() => setYear(year)}>
                <th scope="row">{year}</th>
                <td>{num(series.u2Demand[index])}</td>
                <td>{num(series.u2Places[index])}</td>
                <td className={supply.u2Balance < 0 ? "negative" : "positive"}>{signed(supply.u2Balance)}</td>
                <td className={`rate ${supply.u2 < 100 ? "negative" : "positive"}`}>{pct(supply.u2)}</td>
                <td>{num(series.ue2Children[index])}</td>
                <td>{num(series.ue2Places[index])}</td>
                <td className={supply.ue2Balance < 0 ? "negative" : "positive"}>{signed(supply.ue2Balance)}</td>
                <td className={`rate ${supply.ue2 < 100 ? "negative" : "positive"}`}>{pct(supply.ue2)}</td>
                <td className={`rate ${supply.total < 100 ? "negative" : "positive"}`}>{pct(supply.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
