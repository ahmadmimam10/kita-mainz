"use client";

import type * as Leaflet from "leaflet";
import { useCallback, useEffect, useState } from "react";
import { ApiError, geo, type Isoline, type TravelMode } from "@/lib/api";
import { addresses, dashboard, districtPath, facilityKey, googleMapsUrl, operatorLabel } from "@/lib/data";
import { num } from "@/lib/format";
import { BASE_PATH } from "@/lib/paths";
import type { ExportTable } from "@/lib/export-tools";
import { escapeHtml, primarySchools, type School, secondarySchools } from "@/lib/schools";
import { declutterLabels, type MapExportPoint, type MapHandle, type MapLayerState } from "../maps/map-frame";
import { Icon } from "../icons";

// ---------------------------------------------------------------- Daten

export type Kita = {
  key: string;
  name: string;
  district: string;
  operator: string;
  address: string;
  lat: number;
  lng: number;
  u2: number;
  ue2: number;
  ue6: number;
  total: number;
};

const facilityByKey = new Map(dashboard.facilities.map((facility) => [facilityKey(facility), facility]));

/** Alle Kitas mit Standort und Plätzen, nach Stadtteil und Name sortiert. */
export const kitas: Kita[] = addresses
  .flatMap((address) => {
    const facility = facilityByKey.get(facilityKey(address));
    if (!facility || !Number.isFinite(address.lat) || !Number.isFinite(address.lng)) return [];
    return [{
      key: facilityKey(address),
      name: facility.name,
      district: facility.district,
      operator: operatorLabel(facility.operator),
      address: address.address,
      lat: address.lat,
      lng: address.lng,
      u2: facility.u2_7h + facility.u2_9h,
      ue2: facility.ue2_7h + facility.ue2_9h,
      ue6: facility.ue6,
      total: facility.total,
    }];
  })
  .sort((first, second) => first.district.localeCompare(second.district, "de") || first.name.localeCompare(second.name, "de"));

export const kitaByKey = new Map(kitas.map((kita) => [kita.key, kita]));

export const kitasByDistrict = dashboard.districts
  .map((district) => ({ district: district.name, items: kitas.filter((kita) => kita.district === district.name) }))
  .filter((group) => group.items.length > 0);

// ---------------------------------------------------------------- Wegberechnung

const isolineCache = new Map<string, Promise<Isoline>>();

/** Zugang zum Hilfsdienst. Gleiche Flächen werden je Seitenaufruf nur einmal abgefragt (schont das Abfragelimit). */
export const routing = {
  geocode: geo.geocode,
  reverse: geo.reverse,
  autocomplete: geo.autocomplete,
  route: geo.route,
  isoline(point: { lat: number; lng: number }, minutes: number, mode: TravelMode) {
    const key = `${point.lat.toFixed(5)},${point.lng.toFixed(5)},${minutes},${mode}`;
    let pending = isolineCache.get(key);
    if (!pending) {
      pending = geo.isoline(point, minutes, mode);
      isolineCache.set(key, pending);
      pending.catch(() => isolineCache.delete(key));
    }
    return pending;
  },
};

// ---------------------------------------------------------------- Texte und Formate

export const MODE_PHRASE: Record<TravelMode, string> = { walk: "zu Fuß", transit: "mit Bus und Bahn" };
export const MODE_LABEL: Record<TravelMode, string> = { walk: "Zu Fuß", transit: "Bus und Bahn" };
export const TRANSIT_NOTE = "Bus und Bahn: Näherung aus Linien- und Wegenetz, nicht fahrplangenau.";

export function durationLabel(seconds: number) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} Std. ${rest} Min.` : `${hours} Std.`;
}

const km = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function distanceLabel(meters: number) {
  return meters < 1000 ? `${num(Math.round(meters / 10) * 10)} m` : `${km.format(meters / 1000)} km`;
}

/** Luftlinie in Metern. */
export function airDistance(first: { lat: number; lng: number }, second: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const dLat = (second.lat - first.lat) * rad;
  const dLng = (second.lng - first.lng) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(first.lat * rad) * Math.cos(second.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
}

export function validMinutes(value: number) {
  return Number.isFinite(value) && value >= 1 && value <= 120;
}

/** Fehlermeldung des Hilfsdienstes; `notConfigured` heißt: Schlüssel oder Dienst fehlen noch. */
export function readError(caught: unknown, fallback: string) {
  if (caught instanceof ApiError) return { message: caught.message, notConfigured: caught.code === "NOT_CONFIGURED" };
  return { message: caught instanceof Error && caught.message ? caught.message : fallback, notConfigured: false };
}

const coordinate = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

/** Ersatzbezeichnung für einen Kartenpunkt, solange (oder falls) keine Adresse ermittelt ist. */
export function pointLabel(point: { lat: number; lng: number }) {
  return `Punkt auf der Karte (${coordinate.format(point.lat)} · ${coordinate.format(point.lng)})`;
}

export const OUTSIDE_MAINZ = "Dieser Ort liegt außerhalb von Mainz. Bitte einen Punkt oder eine Adresse im Stadtgebiet wählen.";

// ---------------------------------------------------------------- Bedienelemente

export function ModeSwitch({ value, onChange, label = "Verkehrsmittel" }: { value: TravelMode; onChange: (mode: TravelMode) => void; label?: string }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div aria-label={label} className="seg seg-block" role="group">
        {(["walk", "transit"] as const).map((mode) => (
          <button aria-pressed={value === mode} key={mode} onClick={() => onChange(mode)} type="button">
            <Icon name={mode} />{MODE_LABEL[mode]}
          </button>
        ))}
      </div>
    </div>
  );
}

const MINUTE_STEPS = [5, 10, 15, 20, 30];

export function MinutesPicker({ id, value, onChange }: { id: string; value: number; onChange: (minutes: number) => void }) {
  const custom = !MINUTE_STEPS.includes(value);
  return (
    <div className="field">
      <span id={`${id}-label`}>Höchstens so lange unterwegs</span>
      <div aria-labelledby={`${id}-label`} className="chips reach-minutes" role="group">
        {MINUTE_STEPS.map((step) => (
          <button aria-pressed={value === step} className="chip" key={step} onClick={() => onChange(step)} type="button">{step} Min.</button>
        ))}
        <label className="reach-minutes-custom" data-active={custom}>
          <span className="sr-only">Andere Minutenzahl</span>
          <input
            aria-label="Andere Minutenzahl (1 bis 120)"
            id={id}
            inputMode="numeric"
            max={120}
            min={1}
            onChange={(event) => onChange(event.target.value === "" ? Number.NaN : Number(event.target.value))}
            placeholder="andere"
            type="number"
            value={custom && Number.isFinite(value) ? value : ""}
          />
        </label>
      </div>
      {!validMinutes(value) && <small className="negative">Bitte eine Zeit zwischen 1 und 120 Minuten wählen.</small>}
    </div>
  );
}

/** Kennzeichen im Fehlerzustand der Reiter: Dienst oder Schlüssel fehlen noch. */
export const NOT_CONFIGURED = "NOT_CONFIGURED";

export function problemFrom(caught: unknown, fallback: string) {
  const error = readError(caught, fallback);
  return error.notConfigured ? NOT_CONFIGURED : error.message;
}

export function NotConfiguredNote() {
  return (
    <div className="note warn" role="status">
      <div>
        <strong>Die Wegberechnung ist noch nicht eingerichtet.</strong><br />
        Für Erreichbarkeitsflächen, Adresssuche und Wege braucht die Seite einen kleinen Hilfsdienst mit hinterlegtem Schlüssel.
        Sobald er eingerichtet ist, erscheint das Ergebnis hier. Karte, Kita-Standorte, Ebenen und das stadtweite Raster
        funktionieren schon jetzt.
      </div>
    </div>
  );
}

export function BusyCard({ children }: { children: React.ReactNode }) {
  return <div className="map-card reach-busy" role="status">{children}</div>;
}

export function ProblemNote({ problem }: { problem: string | null }) {
  if (!problem) return null;
  if (problem === NOT_CONFIGURED) return <NotConfiguredNote />;
  return <div className="note error" role="alert"><div>{problem}</div></div>;
}

// ---------------------------------------------------------------- Kita-Punkte auf der Karte

export type KitaState = "normal" | "reached" | "dimmed" | "selected" | "hidden";

export type KitaMarkers = {
  setStates: (pick: (kita: Kita) => KitaState) => void;
  /** Namen als feste Schildchen an den Punkten (nicht an blassen oder ausgeblendeten). */
  setNames: (show: boolean) => void;
  /** Fliegt zur Kita und öffnet ihr Popup (falls vorhanden). */
  focus: (key: string) => void;
  remove: () => void;
};

const STATE_STYLE: Record<KitaState, { colour: string; size: string; z: number }> = {
  normal: { colour: "#15181b", size: "13px", z: 0 },
  reached: { colour: "#0f5b68", size: "16px", z: 400 },
  dimmed: { colour: "#8a8f94", size: "11px", z: -200 },
  selected: { colour: "#b3121c", size: "18px", z: 800 },
  hidden: { colour: "#6a6f76", size: "10px", z: -400 },
};

export function kitaPopup(kita: Kita, extraLinks = "") {
  return `<div class="map-popup">
    <strong>${escapeHtml(kita.name)}</strong>
    <span>${escapeHtml(kita.district)} · ${escapeHtml(kita.operator)}</span>
    <p>${escapeHtml(kita.address)}</p>
    <dl>
      <div><dt>U2</dt><dd>${kita.u2}</dd></div>
      <div><dt>Ü2</dt><dd>${kita.ue2}</dd></div>
      <div><dt>Ü6</dt><dd>${kita.ue6}</dd></div>
      <div><dt>Gesamt</dt><dd>${kita.total}</dd></div>
    </dl>
    <div class="map-popup-links">
      ${extraLinks}
      <a href="${BASE_PATH}${districtPath(kita.district)}">Stadtteil ${escapeHtml(kita.district)}</a>
      <a href="${googleMapsUrl(kita.address)}" target="_blank" rel="noreferrer">Google Maps ↗</a>
    </div>
  </div>`;
}

export function createKitaMarkers(
  handle: MapHandle,
  options: { popup?: (kita: Kita) => string; onClick?: (kita: Kita) => void },
): KitaMarkers {
  const { L, map } = handle;
  const group = L.layerGroup().addTo(map);
  const markers = new Map<string, Leaflet.Marker>();
  const states = new Map<string, KitaState>();
  const labelled = new Set<string>();
  let namesOn = false;
  let tidyTimer = 0;

  const hoverTip = (kita: Kita, marker: Leaflet.Marker) => {
    marker.bindTooltip(`${escapeHtml(kita.name)} · ${escapeHtml(kita.district)}`, { direction: "top", offset: [0, -8] });
  };
  /** Feste Namensschildchen setzen oder zurücknehmen – nur dort, wo sich etwas ändert. */
  const applyNames = () => {
    let changed = false;
    for (const kita of kitas) {
      const marker = markers.get(kita.key);
      if (!marker) continue;
      const state = states.get(kita.key) ?? "normal";
      const want = namesOn && state !== "dimmed" && state !== "hidden";
      if (want === labelled.has(kita.key)) continue;
      changed = true;
      marker.unbindTooltip();
      if (want) {
        labelled.add(kita.key);
        marker.bindTooltip(escapeHtml(kita.name), { className: "map-kita-label", direction: "right", offset: [state === "selected" ? 12 : 9, 0], opacity: 1, permanent: true });
      } else {
        labelled.delete(kita.key);
        hoverTip(kita, marker);
      }
    }
    if (changed || namesOn) {
      window.clearTimeout(tidyTimer);
      tidyTimer = window.setTimeout(() => declutterLabels(handle.container), 90);
    }
  };

  for (const kita of kitas) {
    const marker = L.marker([kita.lat, kita.lng], {
      icon: L.divIcon({ className: "map-kita", html: "<span></span>", iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -8] }),
      alt: `${kita.name} (${kita.district})`,
      keyboard: true,
      riseOnHover: true,
    });
    hoverTip(kita, marker);
    if (options.popup) marker.bindPopup(options.popup(kita));
    if (options.onClick) marker.on("click", () => options.onClick?.(kita));
    marker.addTo(group);
    markers.set(kita.key, marker);
  }

  return {
    setStates(pick) {
      for (const kita of kitas) {
        const marker = markers.get(kita.key);
        const element = marker?.getElement();
        if (!marker || !element) continue;
        const state = pick(kita);
        states.set(kita.key, state);
        const style = STATE_STYLE[state];
        element.style.setProperty("--colour", style.colour);
        element.style.setProperty("--size", style.size);
        element.dataset.dimmed = String(state === "dimmed");
        element.dataset.selected = String(state === "selected");
        element.style.display = state === "hidden" ? "none" : "";
        marker.setZIndexOffset(style.z);
      }
      applyNames();
    },
    setNames(show) {
      namesOn = show;
      applyNames();
    },
    focus(key) {
      const kita = kitaByKey.get(key);
      const marker = markers.get(key);
      if (!kita || !marker) return;
      map.flyTo([kita.lat, kita.lng], Math.max(map.getZoom(), 15), { duration: 0.6 });
      if (marker.getPopup()) window.setTimeout(() => marker.openPopup(), 650);
    },
    remove() {
      window.clearTimeout(tidyTimer);
      group.remove();
      markers.clear();
    },
  };
}

/** Start- oder Vergleichspunkt; verschiebbar. */
export function createPointMarker(
  handle: MapHandle,
  point: { lat: number; lng: number },
  kind: "origin" | "compare",
  onMoved: (point: { lat: number; lng: number }) => void,
) {
  const { L, map } = handle;
  const marker = L.marker([point.lat, point.lng], {
    draggable: true,
    icon: L.divIcon({
      className: "map-origin",
      html: "<span></span>",
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    }),
    alt: kind === "origin" ? "Startpunkt" : "Vergleichsadresse",
    zIndexOffset: 1200,
  }).addTo(map);
  marker.bindTooltip(kind === "origin" ? "Startpunkt – zum Verschieben ziehen" : "Vergleichsadresse – zum Verschieben ziehen", { direction: "top", offset: [0, -12] });
  if (kind === "compare") marker.getElement()?.setAttribute("data-kind", "compare");
  marker.on("dragend", () => {
    const position = marker.getLatLng();
    onMoved({ lat: position.lat, lng: position.lng });
  });
  return marker;
}

export const AREA_STYLE = {
  color: "#0f5b68",
  weight: 2,
  opacity: 0.95,
  fillColor: "#0f5b68",
  fillOpacity: 0.18,
  interactive: false,
  pane: "areas",
} as const;

// ---------------------------------------------------------------- Kita-Auswahl auf der Karte und Exporte

/** all: alle Kitas · inside: nur Kitas in der berechneten Fläche · off: keine Kita-Punkte */
export type KitaView = "all" | "inside" | "off";

const KITA_VIEW_LABEL: Record<KitaView, string> = { all: "Alle", inside: "In der Fläche", off: "Aus" };

/** Schalter „Kitas: Alle / In der Fläche / Aus“ – für das Ebenen-Fenster der Karte und die Seitenleiste. */
export function KitaViewSwitch({ value, onChange, title = "Kitas" }: { value: KitaView; onChange: (view: KitaView) => void; title?: string }) {
  return (
    <div className="reach-kitaview">
      <span>{title}</span>
      <div aria-label="Kitas auf der Karte" className="seg" role="group">
        {(["all", "inside", "off"] as const).map((key) => (
          <button aria-pressed={value === key} key={key} onClick={() => onChange(key)} type="button">{KITA_VIEW_LABEL[key]}</button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Namen der Kitas

const NAMES_STORE = "kita-mainz:kita-namen";

/**
 * Schalter „Namen der Kitas“: ohne eigene Wahl sind die Namen an, sobald es ein Ergebnis gibt (`auto`);
 * eine ausdrückliche Wahl gilt für alle Erreichbarkeitskarten und bleibt beim nächsten Besuch erhalten.
 */
export function useKitaNames(auto: boolean): [boolean, (show: boolean) => void] {
  const [choice, setChoice] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(NAMES_STORE);
      if (stored === "an" || stored === "aus") setChoice(stored === "an");
    } catch { /* ohne Speicher gilt die Vorgabe */ }
  }, []);
  const set = useCallback((show: boolean) => {
    setChoice(show);
    try { window.localStorage.setItem(NAMES_STORE, show ? "an" : "aus"); } catch { /* nicht schlimm */ }
  }, []);
  return [choice ?? auto, set];
}

/** Ankreuzfeld „Namen der Kitas“ – für das Ebenen-Fenster, die Karte und die Seitenleiste. */
export function KitaNamesToggle({ value, onChange, disabled, label = "Namen der Kitas", className = "reach-names" }: {
  value: boolean; onChange: (show: boolean) => void; disabled?: boolean; label?: string; className?: string;
}) {
  return (
    <label className={className} data-disabled={disabled || undefined}>
      <input checked={value && !disabled} disabled={disabled} onChange={(event) => onChange(event.target.checked)} type="checkbox" />
      <span>{label}</span>
    </label>
  );
}

// ---------------------------------------------------------------- Schulen auf der Karte

/** all: alle Schulen der eingeschalteten Schul-Ebenen · inside: nur Schulen in der Fläche · off: keine */
export type SchoolView = "all" | "inside" | "off";

const SCHOOL_VIEW_LABEL: Record<SchoolView, string> = { all: "Alle", inside: "In der Fläche", off: "Aus" };

export function SchoolViewSwitch({ value, onChange, title = "Schulen" }: { value: SchoolView; onChange: (view: SchoolView) => void; title?: string }) {
  return (
    <div className="reach-kitaview">
      <span>{title}</span>
      <div aria-label="Schulen auf der Karte" className="seg" role="group">
        {(["all", "inside", "off"] as const).map((key) => (
          <button aria-pressed={value === key} key={key} onClick={() => onChange(key)} type="button">{SCHOOL_VIEW_LABEL[key]}</button>
        ))}
      </div>
    </div>
  );
}

/**
 * Verbindet den Schalter „Schulen: Alle / In der Fläche / Aus“ mit den Schul-Ebenen der Karte:
 * „Alle“ und „In der Fläche“ schalten die Grundschulen ein, falls keine Schul-Ebene an ist; „Aus“ schaltet beide aus.
 * Wird im Ebenen-Fenster eine Schul-Ebene von Hand geschaltet, zeigt der Schalter das an.
 */
export function useSchoolView(handle: () => MapHandle | null) {
  const [mode, setMode] = useState<"all" | "inside">("all");
  const [layers, setLayers] = useState({ primary: false, secondary: false });
  const onLayerState = useCallback((state: MapLayerState) => {
    const primary = state.active.has("primarySchools");
    const secondary = state.active.has("secondarySchools");
    setLayers((current) => (current.primary === primary && current.secondary === secondary ? current : { primary, secondary }));
  }, []);
  const anyLayer = layers.primary || layers.secondary;
  const view: SchoolView = anyLayer ? mode : "off";
  const setView = useCallback((next: SchoolView) => {
    const map = handle();
    if (next === "off") {
      map?.setLayer("primarySchools", false);
      map?.setLayer("secondarySchools", false);
      return;
    }
    setMode(next);
    if (!anyLayer) map?.setLayer("primarySchools", true);
  }, [anyLayer, handle]);
  return { view, setView, layers, onLayerState };
}

/** Schulen der eingeschalteten Schul-Ebenen, die den Test bestehen (z. B. „liegt in der Fläche“). */
export function schoolsShown(layers: { primary: boolean; secondary: boolean }, test: (school: School) => boolean) {
  return [...(layers.primary ? primarySchools : []), ...(layers.secondary ? secondarySchools : [])].filter(test);
}

/** Tabelle „Schulen in der Fläche“ für PDF und Word. `zone` ergänzt bei mehreren Flächen die Spalte „Fläche“. */
export function schoolTable(title: string, items: School[], zone?: (school: School) => string): ExportTable {
  return {
    title,
    columns: ["Schule", "Schulart", "Adresse", ...(zone ? ["Fläche"] : [])],
    widths: [3.4, 2.2, 3.2, ...(zone ? [1] : [])],
    alignRight: [],
    rows: items.map((school) => [school.officialName, school.category === "primary" ? "Grundschule" : `Weiterführende Schule (${school.type})`, school.address, ...(zone ? [zone(school)] : [])]),
    emptyNote: `Schulen: Keine Schule der eingeschalteten Ebenen liegt in ${zone ? "den Flächen" : "der Fläche"}.`,
  };
}

/** Kita als Punkt für die Exporte der Karte. */
export function kitaPoint(kita: Kita, colour: string, muted = false): MapExportPoint {
  return { key: kita.key, lat: kita.lat, lng: kita.lng, name: kita.name, colour, ...(muted ? { muted: true } : {}) };
}

export const KITA_POINT = { reached: "#0f5b68", normal: "#15181b", selected: "#b3121c", muted: "#8a8f94" } as const;

type Polygons = number[][][][];

/** Alle Teilflächen einer Erreichbarkeitsfläche als Liste von Polygonen. */
export function polygonsOf(collection: GeoJSON.FeatureCollection | null | undefined): Polygons {
  const polygons: Polygons = [];
  for (const feature of collection?.features ?? []) {
    const geometry = feature.geometry;
    if (geometry?.type === "Polygon") polygons.push(geometry.coordinates);
    else if (geometry?.type === "MultiPolygon") polygons.push(...geometry.coordinates);
  }
  return polygons;
}

/** Flächeninhalt in km² (für Stadtgröße genau genug: Längengrade mit dem Kosinus der Breite gestaucht). */
export function areaKm2(polygons: Polygons) {
  let total = 0;
  for (const polygon of polygons) {
    polygon.forEach((ring, ringIndex) => {
      let sum = 0;
      const scale = Math.cos(((ring[0]?.[1] ?? 50) * Math.PI) / 180);
      for (let index = 0; index < ring.length - 1; index += 1) {
        sum += ring[index][0] * scale * ring[index + 1][1] - ring[index + 1][0] * scale * ring[index][1];
      }
      const area = Math.abs(sum / 2) * 111.32 * 111.32;
      total += ringIndex === 0 ? area : -area;
    });
  }
  return Math.round(total * 100) / 100;
}

export function areaFeature(polygons: Polygons, properties: Record<string, string | number>): GeoJSON.Feature {
  return { type: "Feature", properties: { ebene: "Erreichbarkeit", ...properties }, geometry: { type: "MultiPolygon", coordinates: polygons } };
}

export function pointFeature(point: { lat: number; lng: number }, properties: Record<string, string | number>): GeoJSON.Feature {
  return { type: "Feature", properties, geometry: { type: "Point", coordinates: [point.lng, point.lat] } };
}

export function kitaFeature(kita: Kita, extra: Record<string, string | number> = {}): GeoJSON.Feature {
  return pointFeature(kita, {
    ebene: "Kita", name: kita.name, stadtteil: kita.district, traeger: kita.operator, adresse: kita.address,
    u2: kita.u2, ue2: kita.ue2, ue6: kita.ue6, plaetze: kita.total, ...extra,
  });
}

export function sumPlaces(items: Kita[]) {
  return items.reduce((sum, kita) => ({ u2: sum.u2 + kita.u2, ue2: sum.ue2 + kita.ue2, ue6: sum.ue6 + kita.ue6, total: sum.total + kita.total }), { u2: 0, ue2: 0, ue6: 0, total: 0 });
}

/** Tabelle „Kitas in der Fläche“ fürs Word-Dokument, mit Summenzeile. */
export function kitaTable(title: string, items: Kita[], extra?: { column: string; value: (kita: Kita) => string | number }): ExportTable {
  const sum = sumPlaces(items);
  return {
    title,
    rowKeys: items.map((kita) => kita.key),
    columns: ["Kita", "Stadtteil", ...(extra ? [extra.column] : []), "U2", "Ü2", "Ü6", "Plätze"],
    widths: [3.4, 2.1, ...(extra ? [1.3] : []), 0.8, 1, 0.8, 1.1],
    alignRight: extra ? [3, 4, 5, 6] : [2, 3, 4, 5],
    rows: [
      ...items.map((kita) => [kita.name, kita.district, ...(extra ? [extra.value(kita)] : []), kita.u2, kita.ue2, kita.ue6, kita.total]),
      [`Summe (${items.length} ${items.length === 1 ? "Kita" : "Kitas"})`, "", ...(extra ? [""] : []), sum.u2, sum.ue2, sum.ue6, sum.total],
    ],
    totalRow: true,
  };
}

export const ISOLINE_NOTE = "Erreichbarkeitsflächen: Isochronen entlang des Wegenetzes (Kartendienst Geoapify), eine Annäherung ohne Ampel- und Wartezeiten.";
