"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BASEMAPS } from "@/components/maps/map-frame";
import type { Facility } from "@/lib/data";
import { datedName, downloadBlob } from "@/lib/export-tools";
import { Icon } from "../icons";
import {
  chooseGroups, COLUMNS, type ColumnKey, defaultColumns, defaultOptions, defaultSubtitle, defaultTitle, GROUPINGS, type Grouping,
  type LabelMode, planReport, type ReportFilters, type ReportLayer, type ReportOptions,
} from "./report-model";
import { createReport, type Progress, ReportCancelled, type ReportFormat } from "./report-run";
import "@/styles/report-export.css";

const STORE = "kita-mainz:bericht";

const LAYERS: { key: ReportLayer; label: string }[] = [
  { key: "districts", label: "Stadtteilgrenzen" },
  { key: "socialRooms", label: "Sozialräume" },
  { key: "catchments", label: "Grundschulbezirke" },
  { key: "primarySchools", label: "Grundschulen" },
  { key: "secondarySchools", label: "Weiterführende Schulen" },
];

function megabytes(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("de-DE")} KB`;
}

function Check({ checked, disabled, label, onChange }: { checked: boolean; disabled?: boolean; label: string; onChange: (value: boolean) => void }) {
  return (
    <label className="report-check" data-disabled={disabled || undefined}>
      <input checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} type="checkbox" />
      <span>{label}</span>
    </label>
  );
}

/** Frei einstellbarer Bericht über die gefilterten Einrichtungen – als PDF und als bearbeitbares Word-Dokument. */
export function ReportBuilder({ facilities, filters: currentFilters }: { facilities: Facility[]; filters: ReportFilters }) {
  const filterKey = JSON.stringify(currentFilters);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- gleiche Filterwerte = gleiches Objekt
  const filters = useMemo(() => currentFilters, [filterKey]);
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ReportOptions>(defaultOptions);
  const [columnsTouched, setColumnsTouched] = useState(false);
  const [busy, setBusy] = useState<ReportFormat | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const cancelRef = useRef(false);

  // Einstellungen des letzten Berichts wieder aufgreifen (Titel und Untertitel bewusst nicht).
  useEffect(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(STORE) ?? "null") as (Partial<ReportOptions> & { names?: boolean }) | null;
      if (stored && typeof stored === "object") {
        const { names, ...rest } = stored;
        // frühere Fassung: „Namen an/aus“ statt der dreistufigen Beschriftung
        const labels: LabelMode = rest.labels ?? (names === false ? "numbers" : "names");
        setOptions((current) => ({ ...current, ...rest, labels, selected: Array.isArray(rest.selected) ? rest.selected : [], title: "", subtitle: "" }));
        setColumnsTouched(true);
      }
    } catch { /* ohne Speicher gelten die Vorgaben */ }
  }, []);

  const update = (patch: Partial<ReportOptions>) => {
    setOptions((current) => {
      const next = { ...current, ...patch };
      try { window.localStorage.setItem(STORE, JSON.stringify({ ...next, title: "", subtitle: "" })); } catch { /* nicht schlimm */ }
      return next;
    });
    setResult("");
    setError("");
  };

const setGrouping = (grouping: Grouping) => update({ grouping, selected: [], ...(grouping === "none" ? { combine: false } : {}), ...(columnsTouched ? {} : { columns: defaultColumns(grouping) }) });
  const toggleColumn = (key: ColumnKey) => {
    setColumnsTouched(true);
    update({ columns: options.columns.includes(key) ? options.columns.filter((item) => item !== key) : COLUMNS.map((column) => column.key as ColumnKey).filter((item) => item === key || options.columns.includes(item)) });
  };
  const toggleLayer = (key: ReportLayer) => update({ layers: options.layers.includes(key) ? options.layers.filter((item) => item !== key) : [...options.layers, key] });

  const plan = useMemo(() => planReport(options, facilities, filters), [facilities, filters, options]);
  const choice = useMemo(() => chooseGroups(facilities, options), [facilities, options]);
  const chosenIds = new Set(choice.chosen.map((group) => group.id));
  const toggleGroup = (id: string) => {
    const current = options.selected.length ? options.selected.filter((item) => choice.all.some((group) => group.id === item)) : [];
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    update({ selected: next.length === choice.all.length ? [] : next });
  };
  const sample = plan.sections.find((section) => section.kind === "group") ?? plan.sections[0];
  const grouping = GROUPINGS.find((item) => item.key === options.grouping) ?? GROUPINGS[0];
  const groupCount = plan.sections.filter((section) => section.kind === "group").length;
  const nothing = !facilities.length || (!options.map && !options.table && !options.facts);
const paperLabel = `${options.paper === "a3" ? "A3" : "A4"} ${options.orientation === "portrait" ? "hoch" : "quer"}`;
  const counted = plan.facilities.length;
  const combined = options.combine && options.grouping !== "none";
  const summary = facilities.length
    ? `${counted.toLocaleString("de-DE")} ${counted === 1 ? "Einrichtung" : "Einrichtungen"}${choice.everything ? " der aktuellen Auswahl" : ` in ${choice.chosen.length} ${choice.chosen.length === 1 ? grouping.noun : grouping.plural === "Träger" ? "Trägern" : `${grouping.plural}n`}`}${options.grouping === "none" ? "" : combined ? " · zusammen auf einer Karte" : ` · ${grouping.phrase} (${groupCount})`} · ${paperLabel} · etwa ${plan.pages} ${plan.pages === 1 ? "Seite" : "Seiten"}`
    : "Die aktuelle Auswahl enthält keine Einrichtung.";

  async function run(format: ReportFormat) {
    if (busy || nothing) return;
    cancelRef.current = false;
    setBusy(format);
    setError("");
    setResult("");
    try {
      const { blob, plan: finished } = await createReport(format, options, facilities, filters, {
        onProgress: setProgress,
        cancelled: () => cancelRef.current,
      });
      const name = `${datedName(`${finished.title} ${finished.subtitle}`.slice(0, 90))}-${options.paper}-${options.orientation === "portrait" ? "hoch" : "quer"}.${format === "pdf" ? "pdf" : "docx"}`;
      downloadBlob(blob, name);
      setResult(`${format === "pdf" ? "PDF" : "Word-Dokument"} gespeichert: ${name} (${megabytes(blob.size)}${format === "pdf" ? `, ${finished.pages} ${finished.pages === 1 ? "Seite" : "Seiten"}` : ""}).`);
    } catch (caught) {
      if (!(caught instanceof ReportCancelled)) {
        setError(caught instanceof Error && caught.message ? `Der Bericht konnte nicht erstellt werden: ${caught.message}` : "Der Bericht konnte nicht erstellt werden.");
      }
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  const locked = busy !== null;
  const mapOff = !options.map;

  return (
    <section aria-labelledby="bericht-titel" className="panel report" data-open={open}>
      <header className="report-head">
        <div className="report-intro">
          <h2 id="bericht-titel">Bericht erstellen</h2>
          <p>
            Karten, Kennzahlen und Tabellen der aktuellen Auswahl – frei gegliedert, als PDF zum Drucken oder als Word-Dokument
            zum Weiterbearbeiten. Erst oben filtern, dann hier speichern.
          </p>
          <p className="report-summary">{summary}</p>
        </div>
        <div className="report-actions">
          <button aria-controls="bericht-einstellungen" aria-expanded={open} className="btn btn-quiet" onClick={() => setOpen((value) => !value)} type="button">
            <Icon name="layers" />{open ? "Einstellungen schließen" : "Einstellungen"}
          </button>
          <button className={`btn btn-primary${busy === "pdf" ? " btn-busy" : ""}`} disabled={locked || nothing} onClick={() => void run("pdf")} type="button">
            <Icon name="pdf" />PDF speichern
          </button>
          <button className={`btn${busy === "word" ? " btn-busy" : ""}`} disabled={locked || nothing} onClick={() => void run("word")} type="button">
            <Icon name="doc" />Word speichern <small>bearbeitbar</small>
          </button>
        </div>
      </header>

      {open && (
        <div className="report-body" id="bericht-einstellungen">
          <div className="report-settings">
            <fieldset disabled={locked}>
              <legend><b>1</b>Gliederung</legend>
              <div className="report-field">
                <span>Ein Abschnitt je</span>
                <div aria-label="Gliederung" className="report-chips" role="group">
                  {GROUPINGS.map((item) => (
                    <button aria-pressed={options.grouping === item.key} key={item.key} onClick={() => setGrouping(item.key)} type="button">
                      {item.key === "none" ? "Keine Gliederung" : item.label}
                    </button>
                  ))}
                </div>
              </div>
              {options.grouping !== "none" && (
                <div className="report-field">
                  <span>{grouping.plural} im Bericht <em>{choice.everything ? "alle" : `${choice.chosen.length} von ${choice.all.length}`}</em></span>
                  <div aria-label={`${grouping.plural} im Bericht`} className="report-chips report-chips-small" role="group">
                    <button aria-pressed={choice.everything} onClick={() => update({ selected: [] })} type="button">Alle</button>
                    {choice.all.map((group) => (
                      <button aria-pressed={!choice.everything && chosenIds.has(group.id)} key={group.id} onClick={() => toggleGroup(group.id)} title={`${group.facilities.length} ${group.facilities.length === 1 ? "Kita" : "Kitas"}`} type="button">{group.title}</button>
                    ))}
                  </div>
                </div>
              )}
              <div className="report-checks">
                <Check checked={combined} disabled={options.grouping === "none"} label="Zusammen auf einer Karte statt je ein Abschnitt" onChange={(combine) => update({ combine })} />
                <Check checked={options.cover} label="Deckblatt" onChange={(cover) => update({ cover })} />
                <Check checked={options.overview && options.grouping !== "none" && !combined} disabled={options.grouping === "none" || combined} label="Übersichtsseite mit Summen je Gruppe" onChange={(overview) => update({ overview })} />
              </div>
            </fieldset>

            <fieldset disabled={locked}>
              <legend><b>2</b>Inhalt je Abschnitt</legend>
              <div className="report-checks">
                <Check checked={options.map} label="Karte" onChange={(map) => update({ map })} />
                <Check checked={options.facts} label="Kennzahlen" onChange={(facts) => update({ facts })} />
                <Check checked={options.table} label="Tabelle der Einrichtungen" onChange={(table) => update({ table })} />
                <Check checked={options.totals && options.table} disabled={!options.table} label="Summenzeile" onChange={(totals) => update({ totals })} />
              </div>
              <div className="report-field" data-disabled={!options.table || undefined}>
                <span>Spalten der Tabelle</span>
                <div aria-label="Spalten der Tabelle" className="report-chips report-chips-small" role="group">
                  <button aria-pressed disabled type="button">Einrichtung</button>
                  {COLUMNS.map((column) => (
                    <button aria-pressed={options.columns.includes(column.key as ColumnKey)} disabled={!options.table} key={column.key} onClick={() => toggleColumn(column.key as ColumnKey)} type="button">
                      {column.label}
                    </button>
                  ))}
                </div>
              </div>
            </fieldset>

            <fieldset disabled={locked || mapOff}>
              <legend><b>3</b>Karte</legend>
              <div className="report-field">
                <span>Kartenoptik</span>
                <div aria-label="Kartenoptik" className="report-chips" role="group">
                  {BASEMAPS.map((item) => (
                    <button aria-pressed={options.basemap === item.key} key={item.key} onClick={() => update({ basemap: item.key })} title={item.hint} type="button">{item.label}</button>
                  ))}
                </div>
              </div>
              <div className="report-field">
                <span>Ebenen</span>
                <div className="report-checks">
                  {LAYERS.map((layer) => (
                    <Check
                      checked={options.layers.includes(layer.key) || (layer.key === "catchments" && options.grouping === "catchment")}
                      disabled={mapOff || (layer.key === "catchments" && options.grouping === "catchment")}
                      key={layer.key}
                      label={layer.label}
                      onChange={() => toggleLayer(layer.key)}
                    />
                  ))}
                </div>
              </div>
              <div className="report-field">
                <span>Farbe der Kita-Punkte</span>
                <div aria-label="Farbe der Kita-Punkte" className="report-chips" role="group">
                  <button aria-pressed={options.colourBy === "operator"} onClick={() => update({ colourBy: "operator" })} type="button">nach Träger</button>
                  <button aria-pressed={options.colourBy === "catchment"} onClick={() => update({ colourBy: "catchment" })} type="button">nach Grundschulbezirk</button>
                </div>
              </div>
              <div className="report-field">
                <span>Beschriftung der Kita-Punkte</span>
                <div aria-label="Beschriftung der Kita-Punkte" className="report-chips" role="group">
                  <button aria-pressed={options.labels === "names"} onClick={() => update({ labels: "names" })} title="Namensschild an jedem Punkt; in Word verschiebbar und änderbar" type="button">Namen</button>
                  <button aria-pressed={options.labels === "numbers"} onClick={() => update({ labels: "numbers" })} title="Nur die Nummer – der Name steht in der Tabelle" type="button">Nur Nummern</button>
                  <button aria-pressed={options.labels === "none"} onClick={() => update({ labels: "none" })} title="Schlichte Punkte ohne Nummer und Namen" type="button">Keine</button>
                </div>
                <small>Bei mehr als 42 Kitas auf einer Karte entfallen die Namen, die Nummern bleiben.</small>
              </div>
              <div className="report-checks">
                <Check checked={options.neighbours && options.grouping !== "none"} disabled={mapOff || options.grouping === "none"} label="Übrige Kitas blass zeigen" onChange={(neighbours) => update({ neighbours })} />
                <Check checked={options.dim !== false && options.grouping !== "none"} disabled={mapOff || options.grouping === "none" || options.grouping === "operator"} label="Umgebung des Gebiets abblenden" onChange={(dim) => update({ dim })} />
              </div>
            </fieldset>

            <fieldset disabled={locked}>
              <legend><b>4</b>Titel und Format</legend>
              <label className="report-field">
                <span>Titel</span>
                <input className="input" maxLength={90} onChange={(event) => update({ title: event.target.value })} placeholder={defaultTitle()} type="text" value={options.title} />
              </label>
              <label className="report-field">
                <span>Untertitel</span>
<input className="input" maxLength={140} onChange={(event) => update({ subtitle: event.target.value })} placeholder={plan.subtitle || defaultSubtitle(filters, options.grouping)} type="text" value={options.subtitle} />
              </label>
              <div className="report-field">
                <span>Papierformat</span>
                <div aria-label="Papierformat" className="report-chips" role="group">
                  <button aria-pressed={options.paper === "a4"} onClick={() => update({ paper: "a4" })} type="button">A4</button>
                  <button aria-pressed={options.paper === "a3"} onClick={() => update({ paper: "a3" })} type="button">A3</button>
                </div>
              </div>
              <div className="report-field">
                <span>Ausrichtung</span>
                <div aria-label="Ausrichtung" className="report-chips" role="group">
                  <button aria-pressed={options.orientation === "landscape"} onClick={() => update({ orientation: "landscape" })} type="button">Querformat</button>
                  <button aria-pressed={options.orientation === "portrait"} onClick={() => update({ orientation: "portrait" })} type="button">Hochformat</button>
                </div>
              </div>
            </fieldset>
          </div>

          <aside aria-label="Seitenaufbau" className="report-preview">
            <span className="report-preview-title">So ist eine Seite aufgebaut</span>
            <div className="report-sheet" data-layout={!sample ? "none" : !sample.map ? "table" : !sample.table ? "map" : sample.layout} data-orientation={options.orientation} data-paper={options.paper}>
              <i className="report-sheet-kicker" />
              <b>{sample?.heading ?? "–"}</b>
              <i className="report-sheet-rule" />
              {options.facts && <div className="report-sheet-facts"><i /><i /><i /><i /><i /></div>}
              <div className="report-sheet-body">
                {sample?.map && <div className="report-sheet-map"><span>Karte</span></div>}
                {sample?.table && (
                  <div className="report-sheet-table">
                    <i className="head" />
                    {Array.from({ length: Math.min(sample.layout === "side" ? 9 : 4, Math.max(2, sample.table.rows.length)) }, (_, index) => <i key={index} />)}
                  </div>
                )}
              </div>
            </div>
            <ul>
              <li><b>{plan.pages}</b> {plan.pages === 1 ? "Seite" : "Seiten"} · {paperLabel}</li>
              {options.cover && <li>Deckblatt mit Titel und Stadtumriss</li>}
              {plan.sections.some((section) => section.kind === "overview") && <li>Übersicht: {grouping.plural} mit Summen</li>}
              <li>{groupCount} {groupCount === 1 ? "Abschnitt" : "Abschnitte"}{options.grouping === "none" ? "" : ` ${grouping.phrase}`}</li>
              {sample?.table && <li>Tabelle mit {sample.table.columns.length} Spalten{sample.numbered ? ", Nummern wie auf der Karte" : ""}</li>}
            </ul>
<p>Word: Überschriften, Texte und Tabellen bleiben echte Word-Elemente. Die Namensschilder auf den Karten sind eigene Textfelder – verschieben, umbenennen oder löschen geht direkt in Word.</p>
          </aside>
        </div>
      )}

      {busy && progress && (
        <div aria-live="polite" className="report-progress">
          <div><span>{progress.label}</span><progress max={progress.total} value={progress.done} /></div>
          <button className="btn btn-small btn-quiet" onClick={() => { cancelRef.current = true; setProgress({ ...progress, label: "Wird abgebrochen …" }); }} type="button">Abbrechen</button>
        </div>
      )}
      {result && <p className="report-result" role="status"><Icon name="download" />{result}</p>}
      {error && <p className="note error" role="alert"><span>{error}</span></p>}
    </section>
  );
}
