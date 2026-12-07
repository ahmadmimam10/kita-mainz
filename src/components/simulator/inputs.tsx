"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { CITY_NAME, dashboard, years } from "@/lib/data";
import { flex, signed } from "@/lib/format";
import {
  acceptSignedIntegerInput,
  type CohortAge,
  DEFAULT_DEMAND_TARGETS,
  type DemandTargets,
  scenarioCohortImpact,
} from "@/lib/simulator-model";
import { type CapacityAction, capacityEffect, type PopulationAction, populationDelta, sameTargets } from "./scenario";

const districtNames = dashboard.districts.map((district) => district.name);
const percentText = (value: number) => flex(Math.round(value * 1000) / 10);

/* ------------------------------------------------------------------ 1 · Ausbauziele */

const targetRows: { key: keyof DemandTargets; label: string; hint: string }[] = [
  { key: "age0", label: "Kinder im ersten Lebensjahr", hint: "unter 1 Jahr" },
  { key: "age1", label: "Kinder im zweiten Lebensjahr", hint: "1 Jahr alt" },
  { key: "age2Plus", label: "Kinder ab zwei Jahren", hint: "bis zum Schuleintritt" },
];

function parsePercent(text: string) {
  const clean = text.trim().replace(",", ".");
  if (clean === "" || !/^\d{1,3}(\.\d?)?$/.test(clean)) return null;
  return Math.min(100, Math.max(0, Number(clean)));
}

function TargetRow({
  label,
  hint,
  value,
  standard,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  standard: number;
  onChange: (value: number) => void;
}) {
  const percent = Math.round(value * 1000) / 10;
  const [text, setText] = useState(percentText(value));
  const changed = value !== standard;

  // Schieberegler und „Zurücksetzen“ ändern den Wert von außen – das Textfeld zieht nach.
  useEffect(() => {
    setText((current) => (parsePercent(current) === percent ? current : percentText(percent / 100)));
  }, [percent]);

  return (
    <div className="sim-target" data-changed={changed}>
      <div className="sim-target-label">
        <strong>{label}</strong>
        <small>{hint}</small>
      </div>
      <div className="sim-range-wrap">
        <input
          aria-label={`Ausbauziel für ${label} in Prozent`}
          className="sim-range"
          max={100}
          min={0}
          onChange={(event) => onChange(Number(event.target.value) / 100)}
          step={1}
          style={{ "--fill": `${percent}%` } as React.CSSProperties}
          type="range"
          value={percent}
        />
        <i aria-hidden="true" className="sim-range-mark" style={{ left: `${standard * 100}%` }} />
      </div>
      <div className="input-group sim-percent">
        <input
          aria-label={`Ausbauziel für ${label} in Prozent, Zahleneingabe`}
          inputMode="decimal"
          onBlur={() => setText(percentText(percent / 100))}
          onChange={(event) => {
            setText(event.target.value);
            const parsed = parsePercent(event.target.value);
            if (parsed !== null) onChange(parsed / 100);
          }}
          value={text}
        />
        <b>%</b>
      </div>
      <small className="sim-target-standard">
        {changed
          ? <button className="linkish" onClick={() => onChange(standard)} type="button">Bedarfsplan: {percentText(standard)} %</button>
          : <>wie im Bedarfsplan</>}
      </small>
    </div>
  );
}

export function TargetsPanel({
  targets,
  onChange,
}: {
  targets: DemandTargets;
  onChange: (targets: DemandTargets) => void;
}) {
  const custom = !sameTargets(targets);
  return (
    <section aria-labelledby="sim-ziele" className="panel sim-step">
      <div className="panel-head">
        <div>
          <h2 id="sim-ziele"><span aria-hidden="true" className="sim-num">1</span>Ausbauziele</h2>
          <p>Für wie viele Kinder eines Jahrgangs soll es einen Platz geben? Daraus ergibt sich der Bedarf.</p>
        </div>
        <button className="btn btn-quiet btn-small" disabled={!custom} onClick={() => onChange({ ...DEFAULT_DEMAND_TARGETS })} type="button">
          <Icon name="reset" />Werte des Bedarfsplans
        </button>
      </div>
      <div className="panel-body sim-targets">
        {targetRows.map((row) => (
          <TargetRow
            hint={row.hint}
            key={row.key}
            label={row.label}
            onChange={(value) => onChange({ ...targets, [row.key]: value })}
            standard={DEFAULT_DEMAND_TARGETS[row.key]}
            value={targets[row.key]}
          />
        ))}
        <p className="sim-foot">
          Der Bedarfsplan weist nicht aus, wie viele 0- und 1-Jährige in jedem Stadtteil leben. Für die Stadtteile wird
          deshalb das Verhältnis der Gesamtstadt angesetzt.
        </p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ 2 · Plätze */

function CapacityCard({
  action,
  index,
  onUpdate,
  onRemove,
}: {
  action: CapacityAction;
  index: number;
  onUpdate: (patch: Partial<CapacityAction>) => void;
  onRemove: () => void;
}) {
  const effect = capacityEffect(action);
  const reduce = action.direction === "reduce";
  const hasEffect = effect.u2 !== 0 || effect.ue2 !== 0;

  function takeFacility(key: string) {
    const facility = dashboard.facilities.find((item) => `${item.district}::${item.name}` === key);
    if (!facility) return;
    onUpdate({
      name: `Schließung ${facility.name}`,
      district: facility.district,
      u2: String(facility.u2_7h + facility.u2_9h),
      ue2: String(facility.ue2_7h + facility.ue2_9h),
    });
  }

  return (
    <li className="sim-card">
      <header>
        <div aria-label={`Art der Veränderung ${index + 1}`} className="seg" role="group">
          <button aria-pressed={!reduce} onClick={() => onUpdate({ direction: "build" })} type="button">Plätze schaffen</button>
          <button aria-pressed={reduce} onClick={() => onUpdate({ direction: "reduce" })} type="button">Plätze abbauen</button>
        </div>
        <button aria-label={`Veränderung ${index + 1} entfernen`} className="sim-remove" onClick={onRemove} title="Entfernen" type="button">
          <Icon name="trash" />
        </button>
      </header>
      {reduce && (
        <label className="field">
          <span>Plätze einer bestehenden Kita übernehmen (optional)</span>
          <select className="select" onChange={(event) => takeFacility(event.target.value)} value="">
            <option value="">Einrichtung wählen …</option>
            {districtNames.map((district) => (
              <optgroup key={district} label={district}>
                {dashboard.facilities
                  .filter((facility) => facility.district === district)
                  .map((facility) => (
                    <option key={facility.name} value={`${facility.district}::${facility.name}`}>
                      {facility.name} (U2 {facility.u2_7h + facility.u2_9h} · Ü2 {facility.ue2_7h + facility.ue2_9h})
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      <div className="sim-fields">
        <label className="field sim-wide">
          <span>Bezeichnung</span>
          <input className="input" maxLength={80} onChange={(event) => onUpdate({ name: event.target.value })} placeholder={reduce ? "z. B. Schließung Kita …" : "z. B. Neubau Kita …"} value={action.name} />
        </label>
        <label className="field">
          <span>Stadtteil</span>
          <select className="select" onChange={(event) => onUpdate({ district: event.target.value })} value={action.district}>
            {districtNames.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Wirksam ab</span>
          <select className="select" onChange={(event) => onUpdate({ year: Number(event.target.value) })} value={action.year}>
            {years.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="field">
          <span>U2-Plätze</span>
          <input className="input" inputMode="numeric" min={0} onChange={(event) => onUpdate({ u2: event.target.value })} placeholder="0" step={1} type="number" value={action.u2} />
        </label>
        <label className="field">
          <span>Ü2-Plätze</span>
          <input className="input" inputMode="numeric" min={0} onChange={(event) => onUpdate({ ue2: event.target.value })} placeholder="0" step={1} type="number" value={action.ue2} />
        </label>
      </div>
      <p className="sim-effect" data-empty={!hasEffect}>
        {hasEffect
          ? <>Ab {action.year} dauerhaft in {action.district}: <b>U2 {signed(effect.u2)}</b> · <b>Ü2 {signed(effect.ue2)}</b></>
          : "Tragen Sie ein, wie viele Plätze sich ändern."}
      </p>
    </li>
  );
}

export function CapacityPanel({
  actions,
  onAdd,
  onUpdate,
  onRemove,
}: {
  actions: CapacityAction[];
  onAdd: (direction: CapacityAction["direction"]) => void;
  onUpdate: (id: number, patch: Partial<CapacityAction>) => void;
  onRemove: (id: number) => void;
}) {
  return (
    <section aria-labelledby="sim-plaetze" className="panel sim-step">
      <div className="panel-head">
        <div>
          <h2 id="sim-plaetze"><span aria-hidden="true" className="sim-num">2</span>Plätze</h2>
          <p>Zusätzliche Plätze, etwa durch einen Neubau – oder weniger Plätze, etwa durch eine Schließung.</p>
        </div>
      </div>
      <div className="panel-body sim-list-wrap">
        {actions.length > 0 && (
          <ul className="sim-list">
            {actions.map((action, index) => (
              <CapacityCard
                action={action}
                index={index}
                key={action.id}
                onRemove={() => onRemove(action.id)}
                onUpdate={(patch) => onUpdate(action.id, patch)}
              />
            ))}
          </ul>
        )}
        <div className="sim-add">
          <button className="btn btn-small" onClick={() => onAdd("build")} type="button"><Icon name="plus" />Plätze schaffen</button>
          <button className="btn btn-small" onClick={() => onAdd("reduce")} type="button"><Icon name="plus" />Plätze abbauen</button>
          {actions.length === 0 && <span>Noch keine Veränderung – es gelten die Plätze des Bedarfsplans.</span>}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ 3 · Kinderzahlen */

const ageLabels: Record<CohortAge, string> = {
  0: "unter 1 Jahr",
  1: "1 Jahr",
  2: "2 Jahre",
  3: "3 Jahre",
  4: "4 Jahre",
  5: "5 Jahre",
};

function ageRate(age: number, targets: DemandTargets) {
  return age === 0 ? targets.age0 : age === 1 ? targets.age1 : targets.age2Plus;
}

function CohortPath({ action, targets }: { action: PopulationAction; targets: DemandTargets }) {
  const once = action.frequency === "once";
  return (
    <div className="sim-path">
      <span>{once ? "So wächst dieser Jahrgang durch die Kita-Jahre:" : "So summieren sich die Jahrgänge:"}</span>
      <ol>
        {years.filter((item) => item >= action.year).map((item) => {
          const impact = scenarioCohortImpact(action, item, targets);
          let stage = "eingeschult";
          if (impact && "stages" in impact) {
            const ages = impact.stages.map((entry) => entry.age);
            const min = Math.min(...ages);
            const max = Math.max(...ages);
            stage = `${impact.cohortCount} ${impact.cohortCount === 1 ? "Jahrgang" : "Jahrgänge"}, ${min === max ? `${min} J.` : `${min}–${max} J.`}`;
          } else if (impact) {
            stage = `${impact.age} ${impact.age === 1 ? "Jahr" : "Jahre"} alt`;
          }
          return (
            <li data-inactive={!impact} key={item}>
              <b>{item}</b>
              <small>{stage}</small>
              {impact && (
                <em>
                  {impact.u2 !== 0 && <span>U2 {signed(impact.u2, flex)}</span>}
                  {impact.ue2 !== 0 && <span>Ü2 {signed(impact.ue2, flex)}</span>}
                  {impact.u2 === 0 && impact.ue2 === 0 && <span>±0</span>}
                </em>
              )}
            </li>
          );
        })}
      </ol>
      <span className="sim-path-note">Veränderung des Bedarfs je Jahr. Unter Zweijährige zählen nur mit dem Anteil des Ausbauziels.</span>
    </div>
  );
}

function PopulationCard({
  action,
  index,
  targets,
  onUpdate,
  onRemove,
}: {
  action: PopulationAction;
  index: number;
  targets: DemandTargets;
  onUpdate: (patch: Partial<PopulationAction>) => void;
  onRemove: () => void;
}) {
  const once = action.frequency === "once";
  const delta = populationDelta(action);
  return (
    <li className="sim-card">
      <header>
        <div aria-label={`Dauer der Veränderung ${index + 1}`} className="seg" role="group">
          <button aria-pressed={once} onClick={() => onUpdate({ frequency: "once" })} type="button">Einmalig</button>
          <button aria-pressed={!once} onClick={() => onUpdate({ frequency: "recurring" })} type="button">Jedes Jahr</button>
        </div>
        <button aria-label={`Veränderung ${index + 1} entfernen`} className="sim-remove" onClick={onRemove} title="Entfernen" type="button">
          <Icon name="trash" />
        </button>
      </header>
      <div className="sim-fields">
        <label className="field">
          <span>Gebiet</span>
          <select className="select" onChange={(event) => onUpdate({ scope: event.target.value })} value={action.scope}>
            <option>{CITY_NAME}</option>
            {districtNames.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Alter der Kinder</span>
          <select className="select" onChange={(event) => onUpdate({ age: Number(event.target.value) as CohortAge })} value={action.age}>
            {(Object.keys(ageLabels) as unknown as string[]).map((key) => {
              const age = Number(key) as CohortAge;
              return <option key={age} value={age}>{ageLabels[age]} – zählt zu {percentText(ageRate(age, targets))} %</option>;
            })}
          </select>
        </label>
        <label className="field">
          <span>{once ? "Im Jahr" : "Ab dem Jahr"}</span>
          <select className="select" onChange={(event) => onUpdate({ year: Number(event.target.value) })} value={action.year}>
            {years.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{once ? "Kinder mehr (+) oder weniger (−)" : "Kinder pro Jahr mehr (+) oder weniger (−)"}</span>
          <input
            className="input"
            inputMode="text"
            onChange={(event) => {
              const value = event.target.value.replace(/[−–—]/g, "-").replace(/[\s+.]/g, "");
              if (acceptSignedIntegerInput(value)) onUpdate({ delta: value });
            }}
            placeholder="z. B. 50 oder -50"
            value={action.delta}
          />
        </label>
      </div>
      {action.scope === CITY_NAME && (
        <p className="sim-hint">Gilt für die Gesamtstadt und wird nicht auf einzelne Stadtteile verteilt.</p>
      )}
      {delta !== 0
        ? <CohortPath action={action} targets={targets} />
        : <p className="sim-effect" data-empty="true">Tragen Sie die Zahl der Kinder ein – mit Minuszeichen für weniger Kinder.</p>}
    </li>
  );
}

export function PopulationPanel({
  actions,
  targets,
  onAdd,
  onUpdate,
  onRemove,
}: {
  actions: PopulationAction[];
  targets: DemandTargets;
  onAdd: () => void;
  onUpdate: (id: number, patch: Partial<PopulationAction>) => void;
  onRemove: (id: number) => void;
}) {
  return (
    <section aria-labelledby="sim-kinder" className="panel sim-step">
      <div className="panel-head">
        <div>
          <h2 id="sim-kinder"><span aria-hidden="true" className="sim-num">3</span>Kinderzahlen</h2>
          <p>Mehr oder weniger Kinder als prognostiziert, etwa durch ein Neubaugebiet. Die Kinder werden jedes Jahr ein Jahr älter.</p>
        </div>
      </div>
      <div className="panel-body sim-list-wrap">
        {actions.length > 0 && (
          <ul className="sim-list">
            {actions.map((action, index) => (
              <PopulationCard
                action={action}
                index={index}
                key={action.id}
                onRemove={() => onRemove(action.id)}
                onUpdate={(patch) => onUpdate(action.id, patch)}
                targets={targets}
              />
            ))}
          </ul>
        )}
        <div className="sim-add">
          <button className="btn btn-small" onClick={onAdd} type="button"><Icon name="plus" />Kinderzahl verändern</button>
          {actions.length === 0 && <span>Noch keine Veränderung – es gilt die Prognose des Bedarfsplans.</span>}
        </div>
      </div>
    </section>
  );
}
