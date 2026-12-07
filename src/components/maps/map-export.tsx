"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { downloadBlob } from "@/lib/export-tools";
import { Icon } from "../icons";
import type { LabelMode, Orientation, Paper } from "../export/report-model";
import { contentBounds, prepareSheet, type PictureShape, type SheetContext, type SheetExtent, type SheetFormat, type SheetOptions } from "../export/sheet-run";
import type { MapExportConfig } from "./map-frame";
import "@/styles/report-export.css";
import "@/styles/map-export.css";

const STORE = "kita-mainz:kartenexport";
type Format = SheetFormat | "geojson";

const FORMATS: { key: Format; label: string; hint: string }[] = [
  { key: "pdf", label: "PDF", hint: "Fertiges Blatt zum Drucken und Weitergeben" },
  { key: "word", label: "Word", hint: "Bearbeitbar: Texte, Tabellen und Namensschilder" },
  { key: "png", label: "Bild", hint: "Nur die Karte als PNG, z. B. für Folien" },
  { key: "geojson", label: "GeoJSON", hint: "Flächen und Punkte für QGIS und andere Programme" },
];

function megabytes(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("de-DE")} KB`;
}

type Stored = Pick<SheetOptions, "paper" | "orientation" | "shape" | "labels" | "tables" | "separate" | "extent"> & { format: Format };
const DEFAULTS: Stored = { format: "pdf", paper: "a4", orientation: "landscape", shape: "landscape", labels: "names", tables: true, separate: false, extent: "content" };

/**
 * Exportdialog einer Karte: Format, Papier, Hoch- oder Querformat, Titel, Beschriftung der Punkte und Tabellen.
 * Die Karte wird im Seitenverhältnis des Blatts neu aufbereitet – sie füllt den Platz, statt als Bildschirmfoto
 * irgendwo auf der Seite zu stehen.
 */
export function MapExportDialog({
  config,
  fallbackTitle,
  context,
  extraNotes,
  onGeoJson,
  onClose,
}: {
  config?: MapExportConfig;
  fallbackTitle: string;
  /** Zustand der Karte im Augenblick des Exports */
  context: () => SheetContext | null;
  extraNotes: string[];
  onGeoJson: () => Promise<void>;
  onClose: () => void;
}) {
  const [settings, setSettings] = useState<Stored>(DEFAULTS);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(STORE) ?? "null") as Partial<Stored> | null;
      if (stored && typeof stored === "object") setSettings((current) => ({ ...current, ...stored }));
    } catch { /* ohne Speicher gelten die Vorgaben */ }
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busyRef.current) onClose(); };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [onClose]);

  const update = (patch: Partial<Stored>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      try { window.localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* nicht schlimm */ }
      return next;
    });
    setResult("");
    setError("");
  };

  const { format } = settings;
  const sheetFormat: SheetFormat = format === "geojson" ? "pdf" : format;
  const options: SheetOptions = useMemo(
    () => ({ format: sheetFormat, paper: settings.paper, orientation: settings.orientation, shape: settings.shape, labels: settings.labels, tables: settings.tables, separate: settings.separate, extent: settings.extent, title, subtitle }),
    [settings.separate, settings.extent, settings.labels, settings.orientation, settings.paper, settings.shape, settings.tables, sheetFormat, subtitle, title],
  );
  const pointCount = useMemo(() => (config?.points?.() ?? []).filter((point) => !point.muted).length, [config]);
  const hasContent = useMemo(() => contentBounds(config) !== null, [config]);
  const tableCount = useMemo(() => (config?.tables?.() ?? []).filter((table) => table.rows.length > 0).length, [config]);
  const preview = useMemo(() => prepareSheet(options, config, fallbackTitle, extraNotes), [config, extraNotes, fallbackTitle, options]);
  const first = preview.plan.sections[0];
  const paged = format === "pdf" || format === "word";
  const layout = !first ? "map" : first.layout === "side" && first.tables?.length ? "side" : first.tables?.length ? "stack" : "map";
  const paperLabel = `${settings.paper === "a3" ? "A3" : "A4"} ${settings.orientation === "portrait" ? "hoch" : "quer"}`;

  async function run() {
    if (busyRef.current) return;
    busyRef.current = true;
    setError("");
    setResult("");
    try {
      if (format === "geojson") {
        setBusy("GeoJSON wird geschrieben …");
        await onGeoJson();
        setResult("GeoJSON gespeichert.");
        return;
      }
      const current = context();
      if (!current) throw new Error("Die Karte ist noch nicht bereit.");
      setBusy("Die Karte wird aufbereitet …");
      const { runSheetExport } = await import("../export/sheet-run");
      const { blob, fileName, pages } = await runSheetExport(options, current, setBusy);
      downloadBlob(blob, fileName);
      setResult(`Gespeichert: ${fileName} (${megabytes(blob.size)}${pages > 0 ? `, ${pages} ${pages === 1 ? "Seite" : "Seiten"}` : ""}).`);
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : "Der Export ist nicht gelungen.");
    } finally {
      busyRef.current = false;
      setBusy("");
    }
  }

  const locked = Boolean(busy);
  const chips = <Key extends string>(label: string, value: Key, items: { key: Key; label: string; title?: string }[], onPick: (key: Key) => void) => (
    <div className="report-field">
      <span>{label}</span>
      <div aria-label={label} className="report-chips" role="group">
        {items.map((item) => (
          <button aria-pressed={value === item.key} key={item.key} onClick={() => onPick(item.key)} title={item.title} type="button">{item.label}</button>
        ))}
      </div>
    </div>
  );

  return createPortal(
    <div className="mapexport-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !locked) onClose(); }}>
      <div aria-labelledby="mapexport-titel" aria-modal="true" className="mapexport" ref={dialogRef} role="dialog" tabIndex={-1}>
        <header className="mapexport-head">
          <div>
            <h2 id="mapexport-titel">Karte exportieren</h2>
            <p>Die Karte wird für das gewählte Format neu aufbereitet und füllt das Blatt. Gezeigt wird der Ausschnitt, der gerade zu sehen ist.</p>
          </div>
          <button aria-label="Export schließen" className="mapexport-close" disabled={locked} onClick={onClose} type="button"><Icon name="close" size={16} /></button>
        </header>

        <div className="mapexport-body">
          <fieldset className="mapexport-settings" disabled={locked}>
            <div className="report-field">
              <span>Format</span>
              <div aria-label="Format" className="mapexport-formats" role="group">
                {FORMATS.map((item) => (
                  <button aria-pressed={format === item.key} key={item.key} onClick={() => update({ format: item.key })} type="button">
                    <b>{item.label}</b><small>{item.hint}</small>
                  </button>
                ))}
              </div>
            </div>

            {paged && (
              <>
                <div className="mapexport-row">
                  {chips<Paper>("Papier", settings.paper, [{ key: "a4", label: "A4" }, { key: "a3", label: "A3" }], (paper) => update({ paper }))}
                  {chips<Orientation>("Ausrichtung", settings.orientation, [{ key: "landscape", label: "Querformat" }, { key: "portrait", label: "Hochformat" }], (orientation) => update({ orientation }))}
                </div>
                <label className="report-field">
                  <span>Titel</span>
                  <input className="input" maxLength={90} onChange={(event) => setTitle(event.target.value)} placeholder={config?.title ?? fallbackTitle} type="text" value={title} />
                </label>
                <label className="report-field">
                  <span>Untertitel</span>
                  <input className="input" maxLength={160} onChange={(event) => setSubtitle(event.target.value)} placeholder={config?.subtitle ?? "ohne Untertitel"} type="text" value={subtitle} />
                </label>
              </>
            )}
            {format === "png" && chips<PictureShape>("Seitenverhältnis", settings.shape, [
              { key: "landscape", label: "Quer (3 : 2)" }, { key: "portrait", label: "Hoch (5 : 7)" }, { key: "square", label: "Quadrat" },
            ], (shape) => update({ shape }))}

            {format !== "geojson" && hasContent && (
              <div className="report-field">
                <span>Ausschnitt</span>
                <div aria-label="Ausschnitt" className="report-chips" role="group">
                  <button aria-pressed={settings.extent === "content"} onClick={() => update({ extent: "content" })} type="button">Auf den Inhalt zuschneiden</button>
                  <button aria-pressed={settings.extent === "view"} onClick={() => update({ extent: "view" })} type="button">Wie auf dem Bildschirm</button>
                </div>
                <small>
                  {settings.extent === "view" ? "Die Mitte bleibt; an den Rändern kommt dazu, was das Format braucht." : "Punkte und Flächen der Karte füllen das Blatt, mit etwas Rand."}
                </small>
              </div>
            )}

            {format !== "geojson" && pointCount > 0 && (
              <div className="report-field">
                <span>Beschriftung der Kita-Punkte</span>
                <div aria-label="Beschriftung der Kita-Punkte" className="report-chips" role="group">
                  <button aria-pressed={settings.labels === "names"} onClick={() => update({ labels: "names" })} type="button">Namen</button>
                  <button aria-pressed={settings.labels === "numbers"} onClick={() => update({ labels: "numbers" })} type="button">Nur Nummern</button>
                  <button aria-pressed={settings.labels === "none"} onClick={() => update({ labels: "none" })} type="button">Keine</button>
                </div>
                <small>
                  {settings.labels === "names" && format === "word" && "Jeder Name ist in Word ein eigenes Textfeld: verschieben, ändern oder löschen."}
                  {settings.labels === "names" && format !== "word" && (pointCount > 45 ? `${pointCount} Punkte sind zu viele für Namen – es werden Nummern gesetzt.` : "Namen weichen einander aus; wo kein Platz ist, bleibt die Nummer.")}
                  {settings.labels === "numbers" && "Die Nummer steht auch in der Tabelle (Spalte „Nr.“)."}
                  {settings.labels === "none" && "Schlichte Punkte ohne Nummer und Namen."}
                </small>
              </div>
            )}
            {paged && tableCount > 0 && (
              <div className="report-field">
                <span>{tableCount === 1 ? "Tabelle zur Karte" : `${tableCount} Tabellen zur Karte`}</span>
                <div aria-label="Tabellen zur Karte" className="report-chips" role="group">
                  <button aria-pressed={settings.tables && !settings.separate} onClick={() => update({ tables: true, separate: false })} type="button">Bei der Karte</button>
                  <button aria-pressed={settings.tables && settings.separate} onClick={() => update({ tables: true, separate: true })} type="button">Eigene Seite</button>
                  <button aria-pressed={!settings.tables} onClick={() => update({ tables: false })} type="button">Ohne Tabelle</button>
                </div>
                <small>
                  {settings.tables && !settings.separate && "Passt die Tabelle neben oder unter die Karte, steht alles auf einem Blatt – sonst folgt sie auf der nächsten Seite."}
                  {settings.tables && settings.separate && "Die Karte füllt das erste Blatt, die Tabelle folgt danach."}
                  {!settings.tables && "Nur das Kartenblatt."}
                </small>
              </div>
            )}
            {format === "geojson" && <p className="mapexport-hint">Enthält die eingeschalteten Ebenen sowie die Flächen und Punkte dieser Karte – ohne Kartengrund.</p>}
          </fieldset>

          <aside aria-label="Vorschau des Blatts" className="mapexport-preview">
            {paged ? (
              <>
                <div className="report-sheet" data-layout={layout} data-orientation={settings.orientation} data-paper={settings.paper}>
                  <i className="report-sheet-kicker" />
                  <b>{preview.plan.title}</b>
                  <i className="report-sheet-rule" />
                  <div className="report-sheet-body">
                    <div className="report-sheet-map"><span>Karte</span></div>
                    {layout !== "map" && (
                      <div className="report-sheet-table">
                        <i className="head" />
                        {Array.from({ length: layout === "side" ? 9 : 4 }, (_, index) => <i key={index} />)}
                      </div>
                    )}
                  </div>
                </div>
                <ul>
                  <li><b>{preview.plan.pages}</b> {preview.plan.pages === 1 ? "Seite" : "Seiten"} · {paperLabel}</li>
                  <li>{layout === "side" ? "Karte links, Tabellen rechts" : layout === "stack" ? "Karte oben, Tabellen darunter" : preview.plan.sections.length > 1 ? "Karte auf Seite 1, Tabellen ab Seite 2" : "Karte über das ganze Blatt"}</li>
                  {preview.numbered && <li>Nummern verbinden Karte und Tabelle</li>}
                </ul>
              </>
            ) : format === "png" ? (
              <div className="mapexport-picture" data-shape={settings.shape}><span>Karte</span></div>
            ) : (
              <div className="mapexport-picture" data-shape="landscape"><span>Geodaten</span></div>
            )}
          </aside>
        </div>

        <footer className="mapexport-foot">
          <div aria-live="polite" className="mapexport-status">
            {busy && <span className="mapexport-busy">{busy}</span>}
            {!busy && result && <span className="mapexport-done"><Icon name="download" size={15} />{result}</span>}
            {!busy && error && <span className="mapexport-error" role="alert">{error}</span>}
          </div>
          <button className="btn btn-quiet" disabled={locked} onClick={onClose} type="button">Schließen</button>
          <button className={`btn btn-primary${locked ? " btn-busy" : ""}`} disabled={locked} onClick={() => void run()} type="button">
            <Icon name="download" />{FORMATS.find((item) => item.key === format)?.label} speichern
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
