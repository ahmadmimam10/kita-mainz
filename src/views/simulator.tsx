"use client";

import { useMemo, useRef, useState } from "react";
import { AnimatedNumber } from "@/components/animated-number";
import { ExcelExportButton, type ExcelRow } from "@/components/excel-export";
import { Icon } from "@/components/icons";
import { SupplyBar } from "@/components/kpi";
import { type ChartSeries, LineChart } from "@/components/line-chart";
import { PageHead } from "@/components/page-head";
import { useApp } from "@/components/providers";
import { CapacityPanel, PopulationPanel, TargetsPanel } from "@/components/simulator/inputs";
import {
  buildTrajectories,
  type CapacityAction,
  capacityEffect,
  differs,
  type PopulationAction,
  populationDelta,
  sameTargets,
  type ScenarioPoint,
  type Trajectory,
} from "@/components/simulator/scenario";
import { YearScrubber } from "@/components/year-scrubber";
import { CITY_NAME, dashboard, years } from "@/lib/data";
import { asset } from "@/lib/paths";
import { dec, flex, pct, signed } from "@/lib/format";
import { DEFAULT_DEMAND_TARGETS, type DemandTargets } from "@/lib/simulator-model";
import "@/styles/pages.css";
import "@/styles/simulator.css";

const firstYear = years[0];
const lastYear = years[years.length - 1];
const districtNames = dashboard.districts.map((district) => district.name);

/** Hellere Variante einer Linienfarbe für die gestrichelte Ausgangslage. */
const soft = (color: string) => `color-mix(in srgb, ${color} 50%, white)`;
const COLOR = { places: "var(--rhein)", demand: "var(--ink)", u2: "var(--amber)", ue2: "var(--rhein)" };

/** Eine Kennlinie: ohne Abweichung nur die Planlinie, sonst Plan (gestrichelt) und Szenario. */
function linePair(label: string, color: string, before: number[], after: number[], area = false): ChartSeries[] {
  if (!differs(before, after)) return [{ name: label, color, values: before, area }];
  return [
    { name: `${label} laut Bedarfsplan`, color: soft(color), values: before, dashed: true },
    { name: `${label} im Szenario`, color, values: after, area },
  ];
}

function trajectoryChanged(trajectory: Trajectory) {
  const points = trajectory.points;
  return differs(points.map((point) => point.u2Before), points.map((point) => point.u2After))
    || differs(points.map((point) => point.ue2Before), points.map((point) => point.ue2After))
    || differs(points.map((point) => point.u2PlacesBefore), points.map((point) => point.u2PlacesAfter))
    || differs(points.map((point) => point.ue2PlacesBefore), points.map((point) => point.ue2PlacesAfter))
    || differs(points.map((point) => point.u2DemandBefore), points.map((point) => point.u2DemandAfter))
    || differs(points.map((point) => point.ue2ChildrenBefore), points.map((point) => point.ue2DemandAfter));
}

function Change({ value, format = flex, unit = "" }: { value: number; format?: (value: number) => string; unit?: string }) {
  if (Math.abs(value) < 0.05) return null;
  return <span className="sim-delta">{signed(value, format)}{unit}</span>;
}

function ResultBlock({
  tag,
  title,
  demandLabel,
  rateBefore,
  rateAfter,
  placesBefore,
  placesAfter,
  demandBefore,
  demandAfter,
}: {
  tag: "U2" | "Ü2";
  title: string;
  demandLabel: string;
  rateBefore: number;
  rateAfter: number;
  placesBefore: number;
  placesAfter: number;
  demandBefore: number;
  demandAfter: number;
}) {
  const rateChange = rateAfter - rateBefore;
  const changed = Math.abs(rateChange) >= 0.05;
  const balance = placesAfter - demandAfter;
  return (
    <div className="sim-kpi">
      <header><span className={`tag ${tag === "U2" ? "tag-u2" : "tag-ue2"}`}>{tag}</span><span>{title}</span></header>
      <p className="sim-kpi-label">Versorgungsgrad</p>
      <strong className={`sim-kpi-value ${rateAfter < 100 ? "negative" : "positive"}`}><AnimatedNumber format={pct} value={rateAfter} /></strong>
      <p className="sim-kpi-diff">
        {changed
          ? <>Bedarfsplan {pct(rateBefore)} · <b className={rateChange < 0 ? "negative" : "positive"}>{signed(rateChange, dec)} Prozentpunkte</b></>
          : "wie im Bedarfsplan"}
      </p>
      <SupplyBar label={`Versorgungsgrad ${tag} im Szenario ${pct(rateAfter)}`} rate={rateAfter} />
      <dl>
        <div><dt>Plätze</dt><dd>{flex(placesAfter)}</dd><dd><Change value={placesAfter - placesBefore} /></dd></div>
        <div><dt>{demandLabel}</dt><dd>{flex(demandAfter)}</dd><dd><Change value={demandAfter - demandBefore} /></dd></div>
        <div>
          <dt>{balance < 0 ? "Es fehlen" : "Über Bedarf"}</dt>
          <dd className={balance < 0 ? "negative" : "positive"}>{flex(Math.abs(balance))}</dd>
          {/* Vorzeichen passend zur Zeile: bei „Es fehlen“ heißt +, dass mehr Plätze fehlen als im Bedarfsplan. */}
          <dd><Change value={(balance - (placesBefore - demandBefore)) * (balance < 0 ? -1 : 1)} /></dd>
        </div>
      </dl>
    </div>
  );
}

function Cell({ after, before, format = flex }: { after: number; before: number; format?: (value: number) => string }) {
  const changed = Math.abs(after - before) >= 0.05;
  return <td>{changed ? <b>{format(after)}</b> : format(after)}{changed && <small>Plan {format(before)}</small>}</td>;
}

function RateCell({ after, before }: { after: number; before: number }) {
  const changed = Math.abs(after - before) >= 0.05;
  return (
    <td className={`rate ${after < 100 ? "negative" : "positive"}`}>
      {pct(after)}{changed && <small>Plan {pct(before)}</small>}
    </td>
  );
}

function exportRows(trajectories: Trajectory[], targets: DemandTargets): ExcelRow[] {
  return trajectories.flatMap((trajectory) => trajectory.points.map((point) => ({
    Gebiet: point.name,
    Jahr: point.year,
    "U2-Plätze Bedarfsplan": point.u2PlacesBefore,
    "U2-Plätze Szenario": point.u2PlacesAfter,
    "U2-Bedarf Bedarfsplan": point.u2DemandBefore,
    "U2-Bedarf Szenario": Number(point.u2DemandAfter.toFixed(1)),
    "U2-Bedarf Veränderung": Number((point.u2DemandAfter - point.u2DemandBefore).toFixed(1)),
    "U2-Kinder Veränderung (Anzahl)": point.u2ChildrenChange,
    "U2-Versorgungsgrad Bedarfsplan (%)": Number(point.u2Before.toFixed(1)),
    "U2-Versorgungsgrad Szenario (%)": Number(point.u2After.toFixed(1)),
    "Ü2-Plätze Bedarfsplan": point.ue2PlacesBefore,
    "Ü2-Plätze Szenario": point.ue2PlacesAfter,
    "Ü2-Kinder Bedarfsplan": point.ue2ChildrenBefore,
    "Ü2-Kinder Szenario": Number(point.ue2ChildrenAfter.toFixed(1)),
    "Ü2-Kinder Veränderung (Anzahl)": point.ue2ChildrenChange,
    "Ü2-Bedarf Szenario": Number(point.ue2DemandAfter.toFixed(1)),
    "Ü2-Versorgungsgrad Bedarfsplan (%)": Number(point.ue2Before.toFixed(1)),
    "Ü2-Versorgungsgrad Szenario (%)": Number(point.ue2After.toFixed(1)),
    "Ausbauziel 1. Lebensjahr (%)": Number((targets.age0 * 100).toFixed(1)),
    "Ausbauziel 2. Lebensjahr (%)": Number((targets.age1 * 100).toFixed(1)),
    "Ausbauziel ab 2 Jahren (%)": Number((targets.age2Plus * 100).toFixed(1)),
  })));
}

function assumptionRows(targets: DemandTargets, capacity: CapacityAction[], population: PopulationAction[]): ExcelRow[] {
  const percent = (value: number) => `${flex(Math.round(value * 1000) / 10)} %`;
  return [
    { Art: "Ausbauziel", Bezeichnung: "Kinder im ersten Lebensjahr", Gebiet: CITY_NAME, "Ab Jahr": firstYear, Szenario: percent(targets.age0), Bedarfsplan: percent(DEFAULT_DEMAND_TARGETS.age0) },
    { Art: "Ausbauziel", Bezeichnung: "Kinder im zweiten Lebensjahr", Gebiet: CITY_NAME, "Ab Jahr": firstYear, Szenario: percent(targets.age1), Bedarfsplan: percent(DEFAULT_DEMAND_TARGETS.age1) },
    { Art: "Ausbauziel", Bezeichnung: "Kinder ab zwei Jahren", Gebiet: CITY_NAME, "Ab Jahr": firstYear, Szenario: percent(targets.age2Plus), Bedarfsplan: percent(DEFAULT_DEMAND_TARGETS.age2Plus) },
    ...capacity.map((action) => {
      const effect = capacityEffect(action);
      return {
        Art: action.direction === "reduce" ? "Plätze abbauen" : "Plätze schaffen",
        Bezeichnung: action.name || "(ohne Bezeichnung)",
        Gebiet: action.district,
        "Ab Jahr": action.year,
        Szenario: `U2 ${signed(effect.u2)} · Ü2 ${signed(effect.ue2)}`,
        Bedarfsplan: "",
      };
    }),
    ...population.map((action) => ({
      Art: action.frequency === "once" ? "Kinderzahl einmalig" : "Kinderzahl jedes Jahr",
      Bezeichnung: `Kinder im Alter von ${action.age} ${action.age === 1 ? "Jahr" : "Jahren"}`,
      Gebiet: action.scope,
      "Ab Jahr": action.year,
      Szenario: `${signed(populationDelta(action))} Kinder${action.frequency === "once" ? "" : " pro Jahr"}`,
      Bedarfsplan: "",
    })),
  ];
}

export function SimulatorView() {
  const { year, yearIndex, setYear } = useApp();
  const [targets, setTargets] = useState<DemandTargets>({ ...DEFAULT_DEMAND_TARGETS });
  const [capacity, setCapacity] = useState<CapacityAction[]>([]);
  const [population, setPopulation] = useState<PopulationAction[]>([]);
  const [area, setArea] = useState<string>(CITY_NAME);
  const nextId = useRef(1);

  const trajectories = useMemo(() => buildTrajectories(targets, capacity, population), [capacity, population, targets]);
  const selected = trajectories.find((trajectory) => trajectory.name === area) ?? trajectories[0];
  const point: ScenarioPoint = selected.points[yearIndex];
  const points = selected.points;
  const customTargets = !sameTargets(targets);
  const cityChanged = trajectoryChanged(trajectories[0]);
  const changedDistricts = trajectories.slice(1).filter(trajectoryChanged);
  const hasInput = customTargets || capacity.length > 0 || population.length > 0;
  const hasEffect = cityChanged || changedDistricts.length > 0;
  const selectedChanged = trajectoryChanged(selected);
  const cityOnlyPopulation = population.some((action) => action.scope === CITY_NAME && populationDelta(action) !== 0);
  const defaultDistrict = area === CITY_NAME ? districtNames[0] : area;

  function reset() {
    setTargets({ ...DEFAULT_DEMAND_TARGETS });
    setCapacity([]);
    setPopulation([]);
  }

  const column = <K extends keyof ScenarioPoint>(key: K) => points.map((item) => item[key] as number);
  const ue2DemandLabel = targets.age2Plus === 1 ? "Ü2-Kinder" : "Ü2-Bedarf";

  return (
    <div className="shell page">
      <PageHead
        art={asset("/images/simulator.svg")}
        aside={(
          <div className="sim-head-actions">
            <ExcelExportButton
              fileName={`Szenario-Mainz-${firstYear}-${lastYear}`}
              label="Szenario als Excel"
              sheets={[
                { name: "Szenario", rows: exportRows(trajectories, targets) },
                { name: "Annahmen", rows: assumptionRows(targets, capacity, population) },
              ]}
            />
            <button className="btn btn-quiet" disabled={!hasInput} onClick={reset} type="button"><Icon name="reset" />Alles zurücksetzen</button>
          </div>
        )}
        lead={(
          <>
            Was passiert, wenn eine Kita schließt, ein Neubau früher fertig wird oder mehr Kinder zuziehen? Verändern Sie
            Ausbauziele, Plätze und Kinderzahlen – das Ergebnis zeigt sofort, wie sich Bedarf und Versorgung bis {lastYear} verschieben.
          </>
        )}
        title="Szenarien durchrechnen"
      />

      <a className="sim-mini" href="#ergebnis">
        <span>{area === CITY_NAME ? "Mainz" : area} {year}</span>
        <b className={point.u2After < 100 ? "negative" : "positive"}>U2 {pct(point.u2After)}</b>
        <b className={point.ue2After < 100 ? "negative" : "positive"}>Ü2 {pct(point.ue2After)}</b>
        <i aria-hidden="true">Ergebnis ↓</i>
      </a>

      <div className="sim-layout">
        <div className="sim-inputs reveal" style={{ "--i": 1 } as React.CSSProperties}>
          <TargetsPanel onChange={setTargets} targets={targets} />
          <CapacityPanel
            actions={capacity}
            onAdd={(direction) => setCapacity((current) => [...current, {
              id: nextId.current++, direction, district: defaultDistrict, name: "", u2: "", ue2: "", year: Math.max(year, years[1]),
            }])}
            onRemove={(id) => setCapacity((current) => current.filter((item) => item.id !== id))}
            onUpdate={(id, patch) => setCapacity((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)))}
          />
          <PopulationPanel
            actions={population}
            onAdd={() => setPopulation((current) => [...current, {
              id: nextId.current++, age: 0, delta: "", frequency: "recurring", scope: area, year: Math.max(year, years[1]),
            }])}
            onRemove={(id) => setPopulation((current) => current.filter((item) => item.id !== id))}
            onUpdate={(id, patch) => setPopulation((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)))}
            targets={targets}
          />
        </div>

        <section aria-labelledby="ergebnis-titel" className="panel sim-result reveal" id="ergebnis" style={{ "--i": 2 } as React.CSSProperties}>
          <div className="sim-result-head">
            <div>
              <h2 id="ergebnis-titel">Ergebnis {year}</h2>
              <p aria-live="polite">
                {!hasEffect
                  ? "Noch nichts verändert – Sie sehen die Zahlen des Bedarfsplans."
                  : selectedChanged
                    ? "Ihr Szenario im Vergleich zum Bedarfsplan."
                    : `Ihr Szenario verändert ${area} nicht.`}
              </p>
            </div>
            <label className="field">
              <span>Gebiet</span>
              <select className="select" onChange={(event) => setArea(event.target.value)} value={area}>
                <option>{CITY_NAME}</option>
                {districtNames.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
          </div>
          <YearScrubber hint="" />
          <div className="sim-kpis">
            <ResultBlock
              demandBefore={point.u2DemandBefore}
              demandAfter={point.u2DemandAfter}
              demandLabel="Bedarf"
              placesAfter={point.u2PlacesAfter}
              placesBefore={point.u2PlacesBefore}
              rateAfter={point.u2After}
              rateBefore={point.u2Before}
              tag="U2"
              title="Unter 2 Jahre"
            />
            <ResultBlock
              demandBefore={point.ue2ChildrenBefore}
              demandAfter={point.ue2DemandAfter}
              demandLabel={targets.age2Plus === 1 ? "Kinder" : "Bedarf"}
              placesAfter={point.ue2PlacesAfter}
              placesBefore={point.ue2PlacesBefore}
              rateAfter={point.ue2After}
              rateBefore={point.ue2Before}
              tag="Ü2"
              title="Ab 2 Jahre"
            />
          </div>
          <div className="sim-result-chart">
            <LineChart
              activeIndex={yearIndex}
              ariaLabel={`Versorgungsgrad U2 und Ü2 in ${area}, Bedarfsplan und Szenario`}
              format={pct}
              height={230}
              labels={years}
              onSelect={(index) => setYear(years[index])}
              refLine={{ value: 100, label: "100 %" }}
              series={[
                ...linePair("U2", COLOR.u2, column("u2Before"), column("u2After")),
                ...linePair("Ü2", COLOR.ue2, column("ue2Before"), column("ue2After")),
              ]}
            />
          </div>
        </section>
      </div>

      <section aria-labelledby="verlauf-titel" className="stack">
        <div className="section-head">
          <div>
            <h2 id="verlauf-titel">Verlauf {firstYear} bis {lastYear}: {area}</h2>
            <p>{selectedChanged ? "Gestrichelt: Bedarfsplan. Durchgezogen: Ihr Szenario." : "Solange das Szenario dieses Gebiet nicht verändert, sehen Sie die Werte des Bedarfsplans."}</p>
          </div>
        </div>
        <div className="cols-2">
          <section className="panel">
            <div className="panel-head"><div><h2><span className="tag tag-u2">U2</span> Plätze und Bedarf</h2><p>Kinder unter zwei Jahren</p></div></div>
            <div className="panel-body">
              <LineChart
                activeIndex={yearIndex}
                ariaLabel={`U2-Plätze und U2-Bedarf in ${area}`}
                format={flex}
                height={280}
                labels={years}
                onSelect={(index) => setYear(years[index])}
                series={[
                  ...linePair("U2-Bedarf", COLOR.demand, column("u2DemandBefore"), column("u2DemandAfter")),
                  ...linePair("U2-Plätze", COLOR.places, column("u2PlacesBefore"), column("u2PlacesAfter")),
                ]}
              />
            </div>
          </section>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2><span className="tag tag-ue2">Ü2</span> Plätze und {targets.age2Plus === 1 ? "Kinder" : "Bedarf"}</h2>
                <p>{targets.age2Plus === 1 ? "Kinder ab zwei Jahren bis zum Schuleintritt" : `Bedarf: ${flex(targets.age2Plus * 100)} % der Kinder ab zwei Jahren`}</p>
              </div>
            </div>
            <div className="panel-body">
              <LineChart
                activeIndex={yearIndex}
                ariaLabel={`Ü2-Plätze und ${ue2DemandLabel} in ${area}`}
                format={flex}
                height={280}
                labels={years}
                onSelect={(index) => setYear(years[index])}
                series={[
                  ...(differs(column("ue2ChildrenBefore"), column("ue2DemandAfter"))
                    ? [
                      { name: "Ü2-Kinder laut Bedarfsplan", color: soft(COLOR.demand), values: column("ue2ChildrenBefore"), dashed: true },
                      { name: `${ue2DemandLabel} im Szenario`, color: COLOR.demand, values: column("ue2DemandAfter") },
                    ]
                    : [{ name: "Ü2-Kinder", color: COLOR.demand, values: column("ue2ChildrenBefore") }]),
                  ...linePair("Ü2-Plätze", COLOR.places, column("ue2PlacesBefore"), column("ue2PlacesAfter")),
                ]}
              />
            </div>
          </section>
        </div>

        <div className="table-wrap">
          <table className="data year-table">
            <caption className="sr-only">Szenario je Jahr für {area}</caption>
            <thead>
              <tr>
                <th scope="col">Jahr</th>
                <th scope="col">U2-Plätze</th><th scope="col">U2-Bedarf</th><th scope="col">U2-Grad</th>
                <th scope="col">Ü2-Plätze</th><th scope="col">{ue2DemandLabel}</th><th scope="col">Ü2-Grad</th>
              </tr>
            </thead>
            <tbody>
              {points.map((item) => (
                <tr aria-selected={item.year === year} key={item.year} onClick={() => setYear(item.year)}>
                  <th scope="row">{item.year}</th>
                  <Cell after={item.u2PlacesAfter} before={item.u2PlacesBefore} />
                  <Cell after={item.u2DemandAfter} before={item.u2DemandBefore} />
                  <RateCell after={item.u2After} before={item.u2Before} />
                  <Cell after={item.ue2PlacesAfter} before={item.ue2PlacesBefore} />
                  <Cell after={item.ue2DemandAfter} before={item.ue2ChildrenBefore} />
                  <RateCell after={item.ue2After} before={item.ue2Before} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="stadtteile-titel" className="stack">
        <div className="section-head">
          <div>
            <h2 id="stadtteile-titel">Wirkung in den Stadtteilen {year}</h2>
            <p>
              Alle Stadtteile, in denen Ihr Szenario etwas verändert. Ein Klick auf den Namen zeigt den Stadtteil oben im Ergebnis.
              {cityOnlyPopulation && " Kinderzahlen für „Mainz insgesamt“ wirken nur auf die Gesamtstadt."}
            </p>
          </div>
        </div>
        {changedDistricts.length ? (
          <div className="table-wrap">
            <table className="data">
              <caption className="sr-only">Versorgungsgrad der betroffenen Stadtteile {year}, Bedarfsplan und Szenario</caption>
              <thead>
                <tr>
                  <th scope="col">Stadtteil</th>
                  <th scope="col">U2 Bedarfsplan</th><th scope="col">U2 Szenario</th><th scope="col">Veränderung</th>
                  <th scope="col">Ü2 Bedarfsplan</th><th scope="col">Ü2 Szenario</th><th scope="col">Veränderung</th>
                </tr>
              </thead>
              <tbody>
                {changedDistricts.map((trajectory) => {
                  const item = trajectory.points[yearIndex];
                  const u2Change = item.u2After - item.u2Before;
                  const ue2Change = item.ue2After - item.ue2Before;
                  return (
                    <tr data-current={trajectory.name === area} key={trajectory.name}>
                      <th scope="row"><button className="linkish" onClick={() => { setArea(trajectory.name); document.getElementById("ergebnis")?.scrollIntoView({ block: "start" }); }} type="button">{trajectory.name}</button></th>
                      <td>{pct(item.u2Before)}</td>
                      <td className={`rate ${item.u2After < 100 ? "negative" : "positive"}`}>{pct(item.u2After)}</td>
                      <td className={Math.abs(u2Change) < 0.05 ? "muted" : u2Change < 0 ? "negative" : "positive"}>{Math.abs(u2Change) < 0.05 ? "–" : `${signed(u2Change, dec)} Pp.`}</td>
                      <td>{pct(item.ue2Before)}</td>
                      <td className={`rate ${item.ue2After < 100 ? "negative" : "positive"}`}>{pct(item.ue2After)}</td>
                      <td className={Math.abs(ue2Change) < 0.05 ? "muted" : ue2Change < 0 ? "negative" : "positive"}>{Math.abs(ue2Change) < 0.05 ? "–" : `${signed(ue2Change, dec)} Pp.`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty sim-empty">
            {hasEffect
              ? "Ihr Szenario wirkt bisher nur auf die Gesamtstadt."
              : "Sobald Sie ein Ausbauziel, Plätze oder Kinderzahlen verändern, erscheinen hier die betroffenen Stadtteile."}
          </p>
        )}
        {changedDistricts.length > 0 && <p className="section-note">Pp. = Prozentpunkte, Unterschied zwischen Szenario und Bedarfsplan.</p>}
      </section>

      <p className="note">
        <span>
          <strong>So rechnet das Szenario:</strong> Plätze gelten ab ihrem Startjahr dauerhaft; mehr als die vorhandenen Plätze
          können nicht abgebaut werden. Zusätzliche oder fehlende Kinder werden jedes Jahr ein Jahr älter und zählen mit dem
          Ausbauziel ihres Alters zum Bedarf, bis sie eingeschult werden. „Jedes Jahr“ erzeugt in jedem Folgejahr einen weiteren
          Jahrgang. Die Simulation ist ein Planungswerkzeug – sie verändert keine Daten des Bedarfsplans und ersetzt keine
          fachliche Detailplanung.
        </span>
      </p>
    </div>
  );
}
