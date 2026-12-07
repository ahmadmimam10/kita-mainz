"use client";

import type * as Leaflet from "leaflet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { districtPath, type Facility, type FacilityAddress, facilityKey, googleMapsUrl, operatorLabel } from "@/lib/data";
import { num } from "@/lib/format";
import { BASE_PATH } from "@/lib/paths";
import { catchmentColor, catchmentFor, escapeHtml, shortSchoolName } from "@/lib/schools";
import { declutterLabels, type MapExportConfig, MapFrame, type MapHandle, type MapLayerState } from "./map-frame";

export type MappedFacility = { facility: Facility; address: FacilityAddress };
export type ColourBy = "operator" | "catchment";

export const OPERATOR_COLOURS: { operator: string; label: string; colour: string }[] = [
  { operator: "Städtisch", label: "Städtisch", colour: "#15181b" },
  { operator: "Katholisch", label: "Katholisch", colour: "#a5670f" },
  { operator: "Evangelisch", label: "Evangelisch", colour: "#5b4a9c" },
  { operator: "Freier/sonstiger Träger", label: "Sonstiger freier Träger", colour: "#0f5b68" },
];
const operatorColour = new Map(OPERATOR_COLOURS.map((item) => [item.operator, item.colour]));
const NAMES_STORE = "kita-mainz:einrichtungen-namen";

/** „07.00 h - 17.30 h“ → „7:00–17:30 Uhr“ */
export function formatHours(hours: string) {
  const match = /^(\d\d)\.(\d\d) h - (\d\d)\.(\d\d) h$/.exec(hours);
  return match ? `${Number(match[1])}:${match[2]}–${Number(match[3])}:${match[4]} Uhr` : "keine Angabe";
}

function markerSize(total: number) {
  return Math.round(12 + Math.min(1, total / 150) * 10);
}

function colourOf(facility: Facility, colourBy: ColourBy) {
  return colourBy === "catchment"
    ? catchmentColor(catchmentFor(facility)?.schoolCatchment ?? "")
    : operatorColour.get(facility.operator) ?? "#15181b";
}

function popupHtml({ facility, address }: MappedFacility) {
  const catchment = catchmentFor(facility);
  const key = encodeURIComponent(facilityKey(facility));
  return `
    <div class="map-popup">
      <strong>${escapeHtml(facility.name)}</strong>
      <span>${escapeHtml(facility.district)} · ${escapeHtml(operatorLabel(facility.operator))}</span>
      <p>${escapeHtml(address.address)}<br>${escapeHtml(formatHours(facility.hours))}</p>
      <dl>
        <div><dt>U2</dt><dd>${num(facility.u2_7h + facility.u2_9h)}</dd></div>
        <div><dt>Ü2</dt><dd>${num(facility.ue2_7h + facility.ue2_9h)}</dd></div>
        <div><dt>Ü6</dt><dd>${num(facility.ue6)}</dd></div>
        <div><dt>Plätze</dt><dd>${num(facility.total)}</dd></div>
      </dl>
      ${catchment ? `<span>Grundschulbezirk: ${escapeHtml(shortSchoolName(catchment.schoolCatchment))}</span>` : ""}
      <div class="map-popup-links">
        <a href="${BASE_PATH}${districtPath(facility.district)}">Stadtteil</a>
        <a href="${BASE_PATH}/erreichbarkeit/?ansicht=kita&amp;kita=${key}">Erreichbarkeit</a>
        <a href="${googleMapsUrl(address.address)}" target="_blank" rel="noreferrer">Google Maps ↗</a>
      </div>
    </div>`;
}

export function FacilityMap({
  items,
  focus,
  hoverKey,
  onHover,
  onSelect,
}: {
  items: MappedFacility[];
  /** Kita, zu der die Karte fliegen soll; `tick` löst bei gleichem Schlüssel erneut aus */
  focus: { key: string; tick: number } | null;
  hoverKey: string | null;
  onHover: (key: string | null) => void;
  onSelect: (key: string) => void;
}) {
  const handleRef = useRef<MapHandle | null>(null);
  const groupRef = useRef<Leaflet.LayerGroup | null>(null);
  const markersRef = useRef(new Map<string, Leaflet.Marker>());
  const fittedRef = useRef("");
  const callbacks = useRef({ onHover, onSelect });
  callbacks.current = { onHover, onSelect };

  const [ready, setReady] = useState(false);
  const [colourBy, setColourBy] = useState<ColourBy>("operator");
  const [names, setNames] = useState(true);
  const [catchmentsOn, setCatchmentsOn] = useState(false);
  const [showKitas, setShowKitas] = useState(true);

  const onReady = useCallback((handle: MapHandle) => {
    handleRef.current = handle;
    groupRef.current = handle.L.layerGroup().addTo(handle.map);
    setReady(true);
    return () => {
      handleRef.current = null;
      groupRef.current = null;
      markersRef.current.clear();
      setReady(false);
    };
  }, []);

  const onLayerState = useCallback((state: MapLayerState) => setCatchmentsOn(state.active.has("catchments")), []);

  // Einstellung „Namen der Kitas“ beim nächsten Besuch wieder aufgreifen
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(NAMES_STORE);
      if (stored === "an" || stored === "aus") setNames(stored === "an");
    } catch { /* ohne Speicher bleiben die Namen an */ }
  }, []);
  const chooseNames = (show: boolean) => {
    setNames(show);
    try { window.localStorage.setItem(NAMES_STORE, show ? "an" : "aus"); } catch { /* nicht schlimm */ }
  };

  // ---- Punkte zeichnen
  useEffect(() => {
    const handle = handleRef.current;
    const group = groupRef.current;
    if (!ready || !handle || !group) return;
    const { L, map } = handle;
    group.clearLayers();
    markersRef.current.clear();

    for (const item of showKitas ? items : []) {
      const key = facilityKey(item.facility);
      const size = markerSize(item.facility.total);
      const colour = colourOf(item.facility, colourBy);
      const marker = L.marker([item.address.lat, item.address.lng], {
        icon: L.divIcon({
          className: "map-kita",
          html: `<span style="--size:${size}px;--colour:${colour}"></span>`,
          iconSize: [size + 6, size + 6],
          iconAnchor: [(size + 6) / 2, (size + 6) / 2],
          popupAnchor: [0, -size / 2],
        }),
        title: item.facility.name,
        riseOnHover: true,
      })
        .bindTooltip(escapeHtml(item.facility.name), { className: "map-kita-label", direction: "right", offset: [size / 2 + 2, 0], opacity: 1, permanent: true })
        .bindPopup(popupHtml(item), { maxWidth: 300 })
        .on("mouseover", () => callbacks.current.onHover(key))
        .on("mouseout", () => callbacks.current.onHover(null))
        .on("click", () => callbacks.current.onSelect(key))
        .addTo(group);
      markersRef.current.set(key, marker);
    }

    // Nur neu einpassen, wenn sich die Auswahl geändert hat – nicht beim Umfärben.
    const signature = items.map((item) => facilityKey(item.facility)).join("|");
    if (signature !== fittedRef.current) {
      fittedRef.current = signature;
      const points = items.map((item) => [item.address.lat, item.address.lng] as [number, number]);
      if (points.length) map.fitBounds(points, { maxZoom: 16, padding: [44, 44] });
    }
    window.setTimeout(() => declutterLabels(handle.container), 120);
  }, [colourBy, items, ready, showKitas]);

  // ---- Hervorhebung aus der Liste
  useEffect(() => {
    for (const [key, marker] of markersRef.current) {
      const element = marker.getElement();
      if (element) element.dataset.hover = String(key === hoverKey);
    }
  }, [hoverKey, items, colourBy, ready, showKitas]);

  // ---- Zu einer Kita fliegen
  useEffect(() => {
    const handle = handleRef.current;
    if (!ready || !handle || !focus) return;
    const marker = markersRef.current.get(focus.key);
    if (!marker) return;
    handle.map.flyTo(marker.getLatLng(), Math.max(handle.map.getZoom(), 16), { duration: 0.7 });
    const timer = window.setTimeout(() => marker.openPopup(), 760);
    return () => window.clearTimeout(timer);
  }, [focus, ready, items]);

  useEffect(() => {
    const container = handleRef.current?.container;
    if (ready && container && names) window.requestAnimationFrame(() => declutterLabels(container));
  }, [names, ready]);

  // ---- Export: Bild, Word-Dokument mit Tabelle der gezeigten Kitas, GeoJSON mit Punkten
  const exports = useMemo<MapExportConfig>(() => ({
    fileName: "kitas-mainz-karte",
    title: "Kindertagesstätten in Mainz",
    subtitle: `${items.length} ${items.length === 1 ? "Einrichtung" : "Einrichtungen"} · ${num(items.reduce((sum, item) => sum + item.facility.total, 0))} genehmigte Plätze`,
    features: () => (showKitas ? items : []).map(({ facility, address }) => ({
      type: "Feature" as const,
      properties: {
        ebene: "Kita", name: facility.name, stadtteil: facility.district, traeger: operatorLabel(facility.operator),
        adresse: address.address, grundschulbezirk: catchmentFor(facility)?.schoolCatchment ?? null,
        u2: facility.u2_7h + facility.u2_9h, ue2: facility.ue2_7h + facility.ue2_9h, ue6: facility.ue6, plaetze: facility.total,
      },
      geometry: { type: "Point" as const, coordinates: [address.lng, address.lat] },
    })),
    tables: () => (items.length ? [{
      title: "Einrichtungen auf der Karte",
      columns: ["Kita", "Stadtteil", "Träger", "U2", "Ü2", "Ü6", "Plätze"],
      widths: [3.2, 1.9, 1.8, 0.75, 0.95, 0.75, 1],
      alignRight: [3, 4, 5, 6],
      totalRow: true,
      rowKeys: items.map(({ facility }) => facilityKey(facility)),
      rows: [
        ...items.map(({ facility }) => [
          facility.name, facility.district, operatorLabel(facility.operator),
          facility.u2_7h + facility.u2_9h, facility.ue2_7h + facility.ue2_9h, facility.ue6, facility.total,
        ]),
        [
          `Summe (${items.length})`, "", "",
          items.reduce((sum, item) => sum + item.facility.u2_7h + item.facility.u2_9h, 0),
          items.reduce((sum, item) => sum + item.facility.ue2_7h + item.facility.ue2_9h, 0),
          items.reduce((sum, item) => sum + item.facility.ue6, 0),
          items.reduce((sum, item) => sum + item.facility.total, 0),
        ],
      ],
    }] : []),
    notes: () => ["Quelle: Kita-Bedarfsplan Mainz, genehmigte Plätze der Einrichtungen."],
    points: () => (showKitas ? items : []).map(({ facility, address }) => ({
      key: facilityKey(facility), lat: address.lat, lng: address.lng, name: facility.name, colour: colourOf(facility, colourBy),
    })),
    legend: () => {
      if (!showKitas) return [];
      if (colourBy === "catchment") return [{ colour: "#15181b", label: "Punktfarbe = Grundschulbezirk der Kita" }];
      const present = new Set(items.map((item) => item.facility.operator));
      return OPERATOR_COLOURS.filter((item) => present.has(item.operator)).map((item) => ({ colour: item.colour, label: item.label }));
    },
  }), [colourBy, items, showKitas]);

  return (
      <MapFrame
        ariaLabel={`Karte mit ${items.length} Kindertagesstätten`}
        bottomLeft={(
          <div className="map-card map-legend">
            {colourBy === "operator"
              ? OPERATOR_COLOURS.map((item) => <span key={item.operator}><i style={{ background: item.colour }} />{item.label}</span>)
              : <span>Farbe = Grundschulbezirk der Kita{catchmentsOn ? "" : " (Ebene „Grundschulbezirke“ zeigt die Grenzen)"}</span>}
            <span><i style={{ width: 8, height: 8, background: "var(--faint)" }} /><i style={{ width: 14, height: 14, background: "var(--faint)", marginLeft: -2 }} />Größe = Plätze</span>
          </div>
        )}
        className={names ? undefined : "mapframe-no-names"}
        exports={exports}
        onLayerState={onLayerState}
        panelExtra={(
          <>
            <label><input checked={showKitas} onChange={(event) => setShowKitas(event.target.checked)} type="checkbox" /><i className="mapframe-swatch mapframe-swatch-kitas" /><span>Kitas der Auswahl</span></label>
            <label><input checked={names} disabled={!showKitas} onChange={(event) => chooseNames(event.target.checked)} type="checkbox" /><i className="mapframe-swatch mapframe-swatch-names" /><span>Namen der Kitas</span></label>
          </>
        )}
        onReady={onReady}
        topLeft={(
          <div className="map-card map-options">
            <div className="seg" role="group" aria-label="Farbe der Punkte">
              <button aria-pressed={colourBy === "operator"} onClick={() => setColourBy("operator")} type="button">Träger</button>
              <button aria-pressed={colourBy === "catchment"} onClick={() => setColourBy("catchment")} type="button">Grundschulbezirk</button>
            </div>
            <label><input checked={names && showKitas} disabled={!showKitas} onChange={(event) => chooseNames(event.target.checked)} type="checkbox" />Kita-Namen</label>
          </div>
        )}
      />
  );
}
