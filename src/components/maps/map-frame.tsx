"use client";

import type * as Leaflet from "leaflet";
import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { type Boundaries, CATCHMENT_LINE, CATCHMENT_LINE_ON_DARK, catchmentNote, loadCatchmentAreas, loadDistrictBoundaries, loadSocialRoomBoundaries } from "@/lib/boundaries";
import { datedName, downloadGeoJson, type ExportTable } from "@/lib/export-tools";
import luftbildHessen from "@/data/luftbild-hessen.json";
import { MAINZ_BOUNDS } from "@/lib/geo";
import { asset } from "@/lib/paths";
import { escapeHtml, groupSchools, primarySchools, type School, schoolLabel, secondarySchools } from "@/lib/schools";
import type { SheetContext } from "../export/sheet-run";
import { Icon } from "../icons";
import { MapExportDialog } from "./map-export";
import "leaflet/dist/leaflet.css";
import "@/styles/maps.css";

export type LayerKey = "districts" | "socialRooms" | "catchments" | "primarySchools" | "secondarySchools";

/** off: aus · loading: wird geladen · approx: Näherung · exact: nach der amtlichen Bekanntmachung nachgezeichnet */
export type CatchmentState = "off" | "loading" | "approx" | "exact";

export type MapHandle = {
  map: Leaflet.Map;
  L: typeof Leaflet;
  container: HTMLDivElement;
  /** äußerer Rahmen samt Legende – für Bildexporte */
  frame: HTMLDivElement;
  /** Ebene von außen ein- oder ausschalten (z. B. Schalter „Schulen: Alle / In der Fläche / Aus“) */
  setLayer: (key: LayerKey, on: boolean) => void;
  /** Flächen und Punkte der gerade eingeschalteten Ebenen – mit dem aktuellen Schulfilter */
  layerFeatures: () => Promise<GeoJSON.Feature[]>;
};

/** Schränkt die Schul-Ebenen ein (z. B. auf Schulen in einer Erreichbarkeitsfläche). `key` ändert sich, wenn sich die Auswahl ändert. */
export type SchoolFilter = { key: string; test: (school: School) => boolean };

export type MapLayerState = { active: ReadonlySet<LayerKey>; catchments: CatchmentState };

/** Ein Punkt der Karte für die Exporte: wird dort einheitlich gezeichnet, nummeriert und auf Wunsch beschriftet. */
export type MapExportPoint = {
  /** eindeutiger Schlüssel; verbindet den Punkt mit einer Tabellenzeile (`ExportTable.rowKeys`) */
  key: string;
  lat: number;
  lng: number;
  name: string;
  colour: string;
  /** blasser Nebenpunkt (z. B. „übrige Kitas“): klein, ohne Nummer und ohne Namen */
  muted?: boolean;
};

/** Was eine Karte zusätzlich zu Bild und Ebenen in die Exporte gibt. */
export type MapExportConfig = {
  /** Dateiname ohne Endung und Datum, z. B. „erreichbarkeit-karcherweg“ */
  fileName: string;
  title: string;
  subtitle?: string;
  /** eigene Flächen und Punkte der Karte (z. B. Erreichbarkeitsflächen, Kitas) für GeoJSON */
  features?: () => GeoJSON.Feature[];
  /** Tabellen für PDF und Word (in Word bearbeitbar) */
  tables?: () => ExportTable[];
  /** Punkte, die gerade auf der Karte zu sehen sind (Kitas …) – in der Reihenfolge der Tabelle */
  points?: () => MapExportPoint[];
  /** Erklärung der Punktfarben für die Legende im Export, z. B. [{ colour: "#0f5b68", label: "Kita in der Fläche" }] */
  legend?: () => { colour: string; label: string; kind?: "dot" | "area" | "line" }[];
  notes?: () => string[];
};

const LAYER_LABEL: Record<LayerKey, string> = {
  districts: "Stadtteilgrenzen",
  socialRooms: "Sozialräume",
  catchments: "Grundschulbezirke",
  primarySchools: "Grundschulen",
  secondarySchools: "Weiterführende Schulen",
};

const ALL_LAYERS: LayerKey[] = ["districts", "socialRooms", "catchments", "primarySchools", "secondarySchools"];

// ---------------------------------------------------------------- Kartengrund

export type BasemapKey = "hell" | "farbig" | "amtlich" | "schlicht" | "luftbild";

type Basemap = {
  key: BasemapKey;
  label: string;
  hint: string;
  source: string;
  /** Kachelebenen des Kartengrunds, die unterste zuerst */
  create: (L: typeof Leaflet) => Leaflet.TileLayer[];
};

const OSM_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const BKG_ATTRIBUTION = '© <a href="https://www.bkg.bund.de" target="_blank" rel="noreferrer">GeoBasis-DE / BKG</a>';

const osm = (L: typeof Leaflet) => [L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  attribution: OSM_ATTRIBUTION, className: "map-basemap", crossOrigin: true, maxZoom: 19,
})];

export const BASEMAPS: Basemap[] = [
  { key: "hell", label: "Hell", hint: "Ruhige graue Straßenkarte", source: "OpenStreetMap-Mitwirkende", create: osm },
  { key: "farbig", label: "Farbig", hint: "Straßenkarte in Farbe", source: "OpenStreetMap-Mitwirkende", create: osm },
  {
    key: "amtlich", label: "Amtlich", hint: "Amtliche Karte basemap.de", source: "basemap.de, GeoBasis-DE / BKG (CC BY 4.0)",
    create: (L) => [L.tileLayer("https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png", {
      attribution: `${BKG_ATTRIBUTION} · basemap.de`, className: "map-basemap", crossOrigin: true, maxNativeZoom: 18, maxZoom: 19,
    })],
  },
  {
    key: "schlicht", label: "Schlicht", hint: "Sehr zurückhaltend, wenig Beschriftung", source: "TopPlusOpen, GeoBasis-DE / BKG (dl-de/by-2-0)",
    create: (L) => [L.tileLayer("https://sgx.geodatenzentrum.de/wmts_topplus_open/tile/1.0.0/web_light/default/WEBMERCATOR/{z}/{y}/{x}.png", {
      attribution: `${BKG_ATTRIBUTION} · TopPlusOpen`, className: "map-basemap", crossOrigin: true, maxNativeZoom: 18, maxZoom: 19,
    })],
  },
  {
    key: "luftbild", label: "Luftbild", hint: "Luftbilder der Länder Rheinland-Pfalz und Hessen",
    source: "Luftbilder: GeoBasis-DE / LVermGeoRP (dl-de/by-2-0) und Hessische Verwaltung für Bodenmanagement und Geoinformation",
    // Rheinland-Pfalz endet am Rhein: darunter liegt das hessische Luftbild, das rheinland-pfälzische ist außerhalb des Landes durchsichtig.
    create: (L) => [
      hessenLayer(L),
      L.tileLayer.wms("https://geo4.service24.rlp.de/wms/rp_dop20.fcgi", {
        attribution: '© <a href="https://lvermgeo.rlp.de" target="_blank" rel="noreferrer">GeoBasis-DE / LVermGeoRP</a>',
        className: "map-basemap", crossOrigin: true, format: "image/png", layers: "rp_dop20", maxZoom: 19, transparent: true, version: "1.1.1",
      }),
    ],
  },
];

/**
 * Hessisches Luftbild (rechts des Rheins). Der Dienst des Landes braucht rund eine Sekunde je Kachel – bis Zoom 16
 * kommen die Bilder deshalb als fertige Dateien von dieser Seite (scripts/build-luftbild-hessen.mjs). Kacheln im
 * vorbereiteten Bereich, die es nicht gibt, liegen in Rheinland-Pfalz und bleiben leer; nur weit außerhalb oder
 * ganz nah herangezoomt (ab Zoom 17) wird der Dienst direkt gefragt.
 */
const HESSEN = luftbildHessen as unknown as { ranges: Record<string, number[]>; tiles: Record<string, Record<string, number[]>> };
const HESSEN_MAX_ZOOM = Math.max(...Object.keys(HESSEN.ranges).map(Number));
const EMPTY_TILE = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

function hessenLayer(L: typeof Leaflet): Leaflet.TileLayer {
  const prepared = (z: number, x: number, y: number): "file" | "empty" | "live" => {
    const range = HESSEN.ranges[z];
    if (!range || x < range[0] || x > range[1] || y < range[2] || y > range[3]) return "live";
    return HESSEN.tiles[z]?.[x]?.includes(y) ? "file" : "empty";
  };
  const Layer = L.TileLayer.WMS.extend({
    getTileUrl(this: Leaflet.TileLayer.WMS, coords: Leaflet.Coords) {
      const { x, y, z } = coords;
      if (z <= HESSEN_MAX_ZOOM) {
        const state = prepared(z, x, y);
        if (state === "file") return asset(`/luftbild-hessen/${z}/${x}/${y}.webp`);
        if (state === "empty") return EMPTY_TILE;
      } else {
        // ganz nah: liegt die Kachel in einem Feld, das in Rheinland-Pfalz liegt, braucht es keine Anfrage
        const shift = z - HESSEN_MAX_ZOOM;
        if (prepared(HESSEN_MAX_ZOOM, x >> shift, y >> shift) === "empty") return EMPTY_TILE;
      }
      return L.TileLayer.WMS.prototype.getTileUrl.call(this, coords);
    },
  }) as unknown as new (url: string, options: Leaflet.WMSOptions) => Leaflet.TileLayer;
  return new Layer("https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows", {
    attribution: '© <a href="https://hvbg.hessen.de" target="_blank" rel="noreferrer">HVBG Hessen</a>',
    className: "map-basemap", crossOrigin: true, format: "image/jpeg", layers: "he_dop_rgb", maxZoom: 19, version: "1.1.1",
  });
}

const BASEMAP_STORE = "kita-mainz:kartengrund";

/**
 * Mausrad über einer Karte zoomt die Karte, überall sonst scrollt es die Seite. Eine Ausnahme verhindert, dass man
 * beim Scrollen der Seite an einer Karte hängen bleibt: Beginnt eine Drehung außerhalb der Karte und gerät der
 * Zeiger dabei nur durch das Scrollen über die Karte, scrollt die Seite weiter, bis das Rad kurz ruht.
 */
const WHEEL_PAUSE = 260;
let wheelWatched = false;
let wheelLast = 0;
let wheelScrollsPage = false;
function watchWheel() {
  if (wheelWatched) return;
  wheelWatched = true;
  window.addEventListener("wheel", (event) => {
    if (event.timeStamp - wheelLast > WHEEL_PAUSE) wheelScrollsPage = !(event.target instanceof Element && event.target.closest(".mapframe"));
    wheelLast = event.timeStamp;
  }, { capture: true, passive: true });
}

// ---------------------------------------------------------------- Beschriftungen

function boxesOverlap(first: DOMRect, second: DOMRect, padding = 3) {
  return !(first.right + padding < second.left || first.left > second.right + padding
    || first.bottom + padding < second.top || first.top > second.bottom + padding);
}

/**
 * Hält die Beschriftungen lesbar: Gebietsnamen bleiben immer stehen, danach kommen die Schulen,
 * zuletzt die Kitas. Was eine wichtigere Beschriftung verdecken würde, wird ausgeblendet –
 * beim Hineinzoomen erscheinen mehr Namen.
 */
export function declutterLabels(container: HTMLElement) {
  const frame = container.getBoundingClientRect();
  const kept: DOMRect[] = [];
  const place = (selector: string, always = false) => {
    const labels = Array.from(container.querySelectorAll<HTMLElement>(selector));
    labels.forEach((label) => { label.style.visibility = "visible"; });
    for (const label of labels.sort((first, second) => first.getBoundingClientRect().top - second.getBoundingClientRect().top)) {
      const box = label.getBoundingClientRect();
      if (always) { kept.push(box); continue; }
      const outside = box.left < frame.left || box.right > frame.right || box.top < frame.top || box.bottom > frame.bottom;
      if (outside || kept.some((other) => boxesOverlap(box, other))) label.style.visibility = "hidden";
      else kept.push(box);
    }
  };
  place(".map-area-label", true);
  place(".map-catchment-label");
  place(".map-kita-label");
}

// ---------------------------------------------------------------- Grundschulbezirke

type Ring = number[][];

function ringArea(ring: Ring) {
  let sum = 0;
  for (let index = 0; index < ring.length - 1; index += 1) sum += ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
  return sum / 2;
}

function ringCentroid(ring: Ring): [number, number] {
  const area = ringArea(ring);
  if (!area) return [ring[0][0], ring[0][1]];
  let x = 0;
  let y = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const cross = ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
    x += (ring[index][0] + ring[index + 1][0]) * cross;
    y += (ring[index][1] + ring[index + 1][1]) * cross;
  }
  return [x / (6 * area), y / (6 * area)];
}

function insideRing(point: [number, number], ring: Ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[previous];
    if ((y1 > point[1]) !== (y2 > point[1]) && point[0] < ((x2 - x1) * (point[1] - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

/** Platz für den Namen: Schwerpunkt der größten Teilfläche; liegt er außerhalb, die Mitte der breitesten Stelle auf seiner Höhe. */
function labelPoint(geometry: GeoJSON.Geometry): [number, number] | null {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  if (!polygons.length) return null;
  const largest = polygons.reduce((best, polygon) => (Math.abs(ringArea(polygon[0])) > Math.abs(ringArea(best[0])) ? polygon : best));
  const outer = largest[0];
  const centre = ringCentroid(outer);
  if (insideRing(centre, outer) && !largest.slice(1).some((hole) => insideRing(centre, hole))) return centre;
  const crossings: number[] = [];
  for (let index = 0; index < outer.length - 1; index += 1) {
    const [x1, y1] = outer[index];
    const [x2, y2] = outer[index + 1];
    if ((y1 > centre[1]) !== (y2 > centre[1])) crossings.push(x1 + ((centre[1] - y1) / (y2 - y1)) * (x2 - x1));
  }
  crossings.sort((first, second) => first - second);
  let best: [number, number] | null = null;
  let width = 0;
  for (let index = 0; index + 1 < crossings.length; index += 2) {
    if (crossings[index + 1] - crossings[index] > width) {
      width = crossings[index + 1] - crossings[index];
      best = [(crossings[index] + crossings[index + 1]) / 2, centre[1]];
    }
  }
  return best ?? centre;
}

/** Grundschulbezirke als reine Grenzlinien in einer Farbe – wie die Stadtteilgrenzen, nur grün. */
function buildCatchmentLayer(L: typeof Leaflet, collection: Boundaries, onDark: boolean) {
  const group = L.layerGroup();
  L.geoJSON(collection, {
    pane: "boundaries",
    interactive: false,
    style: { color: onDark ? CATCHMENT_LINE_ON_DARK : CATCHMENT_LINE, weight: onDark ? 2.6 : 2.4, opacity: 0.95, fillOpacity: 0, lineJoin: "round" },
  }).addTo(group);
  for (const feature of collection.features) {
    const point = labelPoint(feature.geometry);
    if (!point) continue;
    const name = String(feature.properties?.name ?? "");
    L.tooltip({ className: "map-catchment-label map-catchment-area", direction: "center", permanent: true })
      .setLatLng([point[1], point[0]])
      .setContent(escapeHtml(schoolLabel(name)))
      .addTo(group);
  }
  return group;
}

function buildSchoolLayer(L: typeof Leaflet, category: "primary" | "secondary", test?: (school: School) => boolean) {
  const group = L.layerGroup();
  const shown = (category === "primary" ? primarySchools : secondarySchools).filter((school) => !test || test(school));
  for (const location of groupSchools(shown)) {
    const details = location.schools.map((school) => `
      <div class="map-popup-entry">
        <strong>${escapeHtml(school.officialName)}</strong>
        <span>${school.category === "primary" ? "Grundschule" : "Weiterführende Schule"} · ${escapeHtml(school.type)}</span>
        <p>${escapeHtml(school.address)}</p>
      </div>`).join("");
    L.marker([location.lat, location.lng], {
      icon: L.divIcon({
        className: `map-school map-school-${category}`,
        html: `<span>${category === "primary" ? "G" : "S"}</span>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10],
        popupAnchor: [0, -10],
      }),
      title: location.schools.map((school) => school.officialName).join(", "),
    })
      .bindPopup(`<div class="map-popup">${location.schools.length > 1 ? `<span>${location.schools.length} Schulen an diesem Standort</span>` : ""}${details}</div>`)
      .addTo(group);
  }
  return group;
}

// ---------------------------------------------------------------- Ebenen als GeoJSON

function tagged(collection: Boundaries, ebene: string): GeoJSON.Feature[] {
  return collection.features.map((feature) => ({ ...feature, properties: { ebene, ...feature.properties } }));
}

function schoolFeature(school: School): GeoJSON.Feature {
  return {
    type: "Feature",
    properties: {
      ebene: school.category === "primary" ? "Grundschule" : "Weiterführende Schule",
      name: school.officialName, schulart: school.type, adresse: school.address,
    },
    geometry: { type: "Point", coordinates: [school.lng, school.lat] },
  };
}

/** Flächen und Punkte der eingeschalteten Ebenen – so, wie sie auf der Karte liegen. `schoolTest` schränkt die Schulen ein. */
export async function layerFeatures(active: ReadonlySet<LayerKey>, schoolTest?: (school: School) => boolean): Promise<GeoJSON.Feature[]> {
  const keep = (school: School) => !schoolTest || schoolTest(school);
  const features: GeoJSON.Feature[] = [];
  if (active.has("districts")) features.push(...tagged(await loadDistrictBoundaries(), "Stadtteil"));
  if (active.has("socialRooms")) features.push(...tagged(await loadSocialRoomBoundaries(), "Sozialraum"));
  if (active.has("catchments")) features.push(...tagged(await loadCatchmentAreas(), "Grundschulbezirk"));
  if (active.has("primarySchools")) features.push(...primarySchools.filter(keep).map(schoolFeature));
  if (active.has("secondarySchools")) features.push(...secondarySchools.filter(keep).map(schoolFeature));
  return features;
}

type Menu = "layers" | "export" | null;

/**
 * Gemeinsamer Kartenrahmen: Grundkarte in mehreren Optiken, Zoom-/Vollbild-Knöpfe, Ebenen-Auswahl
 * und Export (Bild, Word, GeoJSON). Inhalte (Kitas, Erreichbarkeitsflächen …) zeichnet die
 * aufrufende Komponente über `onReady`.
 */
export function MapFrame({
  ariaLabel,
  onReady,
  onMapClick,
  onLayerState,
  layers = ALL_LAYERS,
  defaultLayers = [],
  home = MAINZ_BOUNDS,
  crosshair = false,
  topLeft,
  bottomLeft,
  panelExtra,
  schoolFilter = null,
  exports,
  className,
}: {
  ariaLabel: string;
  /** Wird einmal aufgerufen, sobald die Karte bereit ist. Rückgabewert: optionale Aufräumfunktion. */
  onReady?: (handle: MapHandle) => void | (() => void);
  onMapClick?: (point: { lat: number; lng: number }) => void;
  onLayerState?: (state: MapLayerState) => void;
  layers?: LayerKey[];
  defaultLayers?: LayerKey[];
  home?: [[number, number], [number, number]];
  /** Fadenkreuz-Zeiger, wenn ein Klick in die Karte etwas auswählt */
  crosshair?: boolean;
  topLeft?: React.ReactNode;
  bottomLeft?: React.ReactNode;
  /** zusätzliche Schalter im Ebenen-Fenster, z. B. „Kitas: alle / nur in der Fläche / aus“ */
  panelExtra?: React.ReactNode;
  /** zeigt in den Schul-Ebenen (und im GeoJSON-Export) nur Schulen, die den Test bestehen */
  schoolFilter?: SchoolFilter | null;
  exports?: MapExportConfig;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<MapHandle | null>(null);
  const layerObjects = useRef<Partial<Record<LayerKey, Leaflet.Layer>>>({});
  const tileRef = useRef<Leaflet.TileLayer[]>([]);
  const lineTheme = useRef(false);
  const schoolFilterRef = useRef<SchoolFilter | null>(schoolFilter);
  schoolFilterRef.current = schoolFilter;
  const schoolKeyRef = useRef(schoolFilter?.key ?? "");
  const activeRef = useRef<ReadonlySet<LayerKey>>(new Set(defaultLayers));
  const callbacks = useRef({ onReady, onMapClick, onLayerState, exports });
  callbacks.current = { onReady, onMapClick, onLayerState, exports };
  const homeRef = useRef(home);
  homeRef.current = home;

  const [ready, setReady] = useState(false);
  const [active, setActive] = useState<ReadonlySet<LayerKey>>(() => new Set(defaultLayers));
  const [catchmentState, setCatchmentState] = useState<CatchmentState>("off");
  const [catchmentInfo, setCatchmentInfo] = useState("");
  const [menu, setMenu] = useState<Menu>(null);
  const [expanded, setExpanded] = useState(false);
  const [basemap, setBasemap] = useState<BasemapKey>("hell");

  // Die gewählte Kartenoptik gilt für alle Karten der Seite und bleibt beim nächsten Besuch erhalten.
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(BASEMAP_STORE);
      if (BASEMAPS.some((item) => item.key === stored)) setBasemap(stored as BasemapKey);
    } catch { /* ohne Speicher bleibt es bei „Hell“ */ }
  }, []);

  const chooseBasemap = (key: BasemapKey) => {
    setBasemap(key);
    try { window.localStorage.setItem(BASEMAP_STORE, key); } catch { /* nicht schlimm */ }
  };

  // ---- Karte anlegen
  useEffect(() => {
    let cancelled = false;
    let map: Leaflet.Map | null = null;
    let cleanup: void | (() => void);
    let observer: ResizeObserver | null = null;
    let visibilityCleanup: (() => void) | null = null;
    let wheelCleanup: (() => void) | null = null;

    void import("leaflet").then((L) => {
      const container = containerRef.current;
      const frame = rootRef.current;
      if (cancelled || !container || !frame) return;
      map = L.map(container, {
        zoomControl: false,
        scrollWheelZoom: true,
        zoomSnap: 0.5,
        minZoom: 10,
        maxZoom: 19,
        maxBounds: L.latLngBounds(MAINZ_BOUNDS).pad(0.9),
      });
      map.fitBounds(homeRef.current, { padding: [18, 18] });
      map.attributionControl.setPrefix(false);
      map.createPane("areas").style.zIndex = "350";
      map.createPane("boundaries").style.zIndex = "380";
      map.getPane("boundaries")!.style.pointerEvents = "none";

      map.on("click", (event) => {
        callbacks.current.onMapClick?.({ lat: event.latlng.lat, lng: event.latlng.lng });
      });
      // Mausrad: Steht der Zeiger in der Karte, zoomt sie – ohne Klick. Nur wer gerade die Seite scrollt und dabei
      // mit dem Zeiger über die Karte gerät, scrollt weiter die Seite (siehe wheelBelongsToPage).
      watchWheel();
      const onWheel = (event: WheelEvent) => { if (wheelScrollsPage && !document.fullscreenElement) event.stopPropagation(); };
      frame.addEventListener("wheel", onWheel, { capture: true, passive: true });
      wheelCleanup = () => frame.removeEventListener("wheel", onWheel, { capture: true });

      // Zoomstufe als Merkmal am Rahmen: weit herausgezoomt werden die Punkte kleiner gezeichnet.
      const markZoom = () => {
        const zoom = map?.getZoom() ?? 12;
        if (rootRef.current) rootRef.current.dataset.zoom = zoom < 11.75 ? "far" : zoom < 13 ? "mid" : "near";
      };
      map.on("zoomend", markZoom);
      markZoom();
      const tidyLabels = () => window.requestAnimationFrame(() => declutterLabels(container));
      map.on("zoomend moveend resize", tidyLabels);
      // Offene Kita-Fenster: Hinweise über der Karte ausblenden und Abstand zu den Knöpfen rechts halten.
      L.Popup.mergeOptions({ autoPanPaddingTopLeft: [16, 16], autoPanPaddingBottomRight: [64, 16] });
      map.on("popupopen", () => { if (rootRef.current) rootRef.current.dataset.popup = "open"; });
      map.on("popupclose", () => { if (rootRef.current) delete rootRef.current.dataset.popup; });

      observer = new ResizeObserver(() => map?.invalidateSize());
      observer.observe(container);
      // Sicherheitsnetz: Größe nach dem ersten Layout und beim Zurückkehren in den Tab neu messen.
      window.setTimeout(() => map?.invalidateSize(), 250);
      const onVisible = () => { if (document.visibilityState === "visible") map?.invalidateSize(); };
      document.addEventListener("visibilitychange", onVisible);
      visibilityCleanup = () => document.removeEventListener("visibilitychange", onVisible);

      const handle: MapHandle = {
        map, L, container, frame,
        setLayer: (key, on) => setActive((current) => {
          if (current.has(key) === on) return current;
          const next = new Set(current);
          if (on) next.add(key); else next.delete(key);
          return next;
        }),
        layerFeatures: () => layerFeatures(activeRef.current, schoolFilterRef.current?.test),
      };
      handleRef.current = handle;
      setReady(true);
      cleanup = callbacks.current.onReady?.(handle);
    });

    return () => {
      cancelled = true;
      wheelCleanup?.();
      observer?.disconnect();
      visibilityCleanup?.();
      if (typeof cleanup === "function") cleanup();
      map?.remove();
      map = null;
      handleRef.current = null;
      layerObjects.current = {};
      tileRef.current = [];
      setReady(false);
    };
  }, []);

  // ---- Kartengrund wechseln
  useEffect(() => {
    const handle = handleRef.current;
    if (!ready || !handle) return;
    const definition = BASEMAPS.find((item) => item.key === basemap) ?? BASEMAPS[0];
    const next = definition.create(handle.L);
    next.forEach((layer) => layer.addTo(handle.map));
    // Reihenfolge sichern: die oberste zuerst nach hinten, die unterste zuletzt – dann liegt sie ganz unten.
    next.slice().reverse().forEach((layer) => layer.bringToBack());
    const previous = tileRef.current;
    tileRef.current = next;
    // Die alte Karte bleibt kurz liegen, bis die neue geladen ist – so blitzt kein leerer Grund auf.
    if (previous.length) {
      let waiting = next.length;
      const drop = () => previous.forEach((layer) => layer.remove());
      next.forEach((layer) => layer.once("load", () => { waiting -= 1; if (waiting <= 0) drop(); }));
      window.setTimeout(drop, 2500);
    }
  }, [basemap, ready]);

  // ---- Ebenen ein- und ausschalten
  const onDark = basemap === "luftbild";
  useEffect(() => {
    const handle = handleRef.current;
    if (!ready || !handle) return;
    const { L, map } = handle;
    let cancelled = false;
    const objects = layerObjects.current;

    const tidy = () => window.setTimeout(() => { if (handleRef.current) declutterLabels(handleRef.current.container); }, 80);
    const remove = (key: LayerKey) => {
      if (objects[key]) tidy();
      objects[key]?.remove();
      delete objects[key];
    };
    const add = (key: LayerKey, layer: Leaflet.Layer) => {
      if (cancelled || !handleRef.current) return;
      remove(key);
      objects[key] = layer.addTo(map);
      tidy();
    };

    for (const key of ALL_LAYERS) if (!active.has(key) && objects[key]) remove(key);
    if (!active.has("catchments")) setCatchmentState("off");
    // Auf dem Luftbild brauchen die Grenzen helle Linien.
    if (lineTheme.current !== onDark) { lineTheme.current = onDark; remove("districts"); remove("socialRooms"); remove("catchments"); }
    // Geänderter Schulfilter: Schul-Ebenen neu aufbauen.
    const schoolKey = schoolFilter?.key ?? "";
    if (schoolKeyRef.current !== schoolKey) { schoolKeyRef.current = schoolKey; remove("primarySchools"); remove("secondarySchools"); }
    const schoolTest = schoolFilter?.test;

    if (active.has("districts") && !objects.districts) {
      void loadDistrictBoundaries().then((collection) => add("districts", L.geoJSON(collection, {
        pane: "boundaries",
        interactive: false,
        style: { color: onDark ? "#ffffff" : "#15181b", weight: onDark ? 2.2 : 1.8, opacity: onDark ? 0.95 : 0.75, fillOpacity: 0, lineJoin: "round" },
        onEachFeature: (feature, layer) => {
          layer.bindTooltip(escapeHtml(String(feature.properties?.name ?? "")), { className: "map-area-label", direction: "center", permanent: true });
        },
      }))).catch(() => undefined);
    }
    if (active.has("socialRooms") && !objects.socialRooms) {
      void loadSocialRoomBoundaries().then((collection) => add("socialRooms", L.geoJSON(collection, {
        pane: "boundaries",
        interactive: false,
        style: { color: onDark ? "#cdbfff" : "#5b4a9c", weight: 3.2, opacity: onDark ? 0.95 : 0.9, fillOpacity: 0, lineJoin: "round" },
        onEachFeature: (feature, layer) => {
          layer.bindTooltip(escapeHtml(String(feature.properties?.short ?? "")), { className: "map-area-label map-area-label-room", direction: "center", permanent: true });
        },
      }))).catch(() => undefined);
    }
    if (active.has("primarySchools") && !objects.primarySchools) add("primarySchools", buildSchoolLayer(L, "primary", schoolTest));
    if (active.has("secondarySchools") && !objects.secondarySchools) add("secondarySchools", buildSchoolLayer(L, "secondary", schoolTest));
    if (active.has("catchments") && !objects.catchments) {
      setCatchmentState("loading");
      void loadCatchmentAreas().then((collection) => {
        if (cancelled) return;
        add("catchments", buildCatchmentLayer(L, collection, onDark));
        setCatchmentInfo(catchmentNote(collection));
        setCatchmentState(collection.approximate ? "approx" : "exact");
      }).catch(() => { if (!cancelled) setCatchmentState("off"); });
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- der Filter zählt über seinen Schlüssel
  }, [active, ready, onDark, schoolFilter?.key]);

  activeRef.current = active;
  useEffect(() => {
    callbacks.current.onLayerState?.({ active, catchments: catchmentState });
  }, [active, catchmentState]);

  // ---- Vollbild
  useEffect(() => {
    const onChange = () => {
      const isFull = document.fullscreenElement === rootRef.current;
      setExpanded(isFull);
      const map = handleRef.current?.map;
      window.setTimeout(() => map?.invalidateSize(), 120);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (!expanded || document.fullscreenElement) return;
    // Ersatz-Vollbild (wenn der Browser echtes Vollbild nicht erlaubt): Esc schließt.
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    window.setTimeout(() => handleRef.current?.map.invalidateSize(), 60);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      window.setTimeout(() => handleRef.current?.map.invalidateSize(), 60);
    };
  }, [expanded]);

  const toggleFullscreen = useCallback(async () => {
    const root = rootRef.current;
    if (!root) return;
    if (document.fullscreenElement === root) { await document.exitFullscreen(); return; }
    if (expanded) { setExpanded(false); return; }
    try {
      await root.requestFullscreen();
    } catch {
      setExpanded(true);
    }
  }, [expanded]);

  const toggleLayer = (key: LayerKey) => setActive((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  // ---- Export: Der Dialog (Format, Papier, Ausrichtung, Beschriftung) erledigt Bild, PDF und Word; GeoJSON kommt von hier.
  const exportGeoJson = useCallback(async () => {
    const config = callbacks.current.exports;
    const features = [...(config?.features?.() ?? []), ...await layerFeatures(activeRef.current, schoolFilterRef.current?.test)];
    if (!features.length) throw new Error("Die Karte enthält noch keine Flächen oder Punkte. Schalten Sie eine Ebene ein.");
    downloadGeoJson({ type: "FeatureCollection", features }, datedName(config?.fileName ?? "karte-kita-mainz"));
  }, []);
  const exportNotes = useMemo(() => (active.has("catchments") && catchmentInfo ? [catchmentInfo] : []), [active, catchmentInfo]);
  const exportContext = useCallback((): SheetContext | null => {
    const handle = handleRef.current;
    if (!handle) return null;
    return {
      handle,
      config: callbacks.current.exports,
      fallbackTitle: ariaLabel,
      active: activeRef.current,
      source: (BASEMAPS.find((item) => item.key === basemap) ?? BASEMAPS[0]).source,
      dark: basemap === "luftbild",
      extraNotes: exportNotes,
    };
  }, [ariaLabel, basemap, exportNotes]);
  const closeMenu = useCallback(() => setMenu(null), []);

  const available = ALL_LAYERS.filter((key) => layers.includes(key));
  const activeCount = available.filter((key) => active.has(key)).length;
  const toggleMenu = (next: Exclude<Menu, null>) => {
    // Der Exportdialog liegt über der ganzen Seite – im Vollbild der Karte wäre er nicht zu sehen.
    if (next === "export" && document.fullscreenElement) void document.exitFullscreen();
    setMenu((current) => (current === next ? null : next));
  };

  return (
    <div
      className={`mapframe${className ? ` ${className}` : ""}`}
      data-basemap={basemap}
      data-crosshair={crosshair}
      data-expanded={expanded}
      ref={rootRef}
    >
      <div aria-label={ariaLabel} className="mapframe-map" ref={containerRef} role="application" />

      {topLeft && <div className="mapframe-topleft">{topLeft}</div>}
      {bottomLeft && <div className="mapframe-bottomleft">{bottomLeft}</div>}

      <div className="mapframe-tools">
        <div className="mapframe-toolgroup">
          <button aria-label="Hineinzoomen" onClick={() => handleRef.current?.map.zoomIn()} title="Hineinzoomen" type="button"><Icon name="plus" /></button>
          <button aria-label="Herauszoomen" onClick={() => handleRef.current?.map.zoomOut()} title="Herauszoomen" type="button"><svg aria-hidden="true" fill="none" height="16" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" viewBox="0 0 24 24" width="16"><path d="M5 12h14" /></svg></button>
        </div>
        <div className="mapframe-toolgroup">
          <button aria-label="Ganz Mainz zeigen" onClick={() => handleRef.current?.map.flyToBounds(homeRef.current, { padding: [18, 18], duration: 0.6 })} title="Ganz Mainz zeigen" type="button"><Icon name="home" /></button>
          <button aria-label={expanded ? "Vollbild schließen" : "Vollbild"} aria-pressed={expanded} onClick={() => void toggleFullscreen()} title={expanded ? "Vollbild schließen" : "Vollbild"} type="button"><Icon name={expanded ? "collapse" : "expand"} /></button>
        </div>
        <div className="mapframe-toolgroup">
          <button aria-expanded={menu === "layers"} aria-label="Ebenen und Kartenoptik" data-count={activeCount || undefined} onClick={() => toggleMenu("layers")} title="Ebenen und Kartenoptik" type="button"><Icon name="layers" /></button>
          <button aria-expanded={menu === "export"} aria-label="Karte exportieren" onClick={() => toggleMenu("export")} title="Karte exportieren" type="button"><Icon name="download" /></button>
        </div>
      </div>

      {menu === "layers" && (
        <div aria-label="Ebenen und Kartenoptik" className="mapframe-panel" role="group">
          <header>
            <strong>Ebenen</strong>
            <button aria-label="Ebenen schließen" onClick={() => setMenu(null)} type="button"><Icon name="close" size={14} /></button>
          </header>
          {available.map((key) => (
            <label key={key}>
              <input checked={active.has(key)} onChange={() => toggleLayer(key)} type="checkbox" />
              <i className={`mapframe-swatch mapframe-swatch-${key}`} />
              <span>{LAYER_LABEL[key]}</span>
              {key === "catchments" && catchmentState === "loading" && <em>wird geladen …</em>}
            </label>
          ))}
          {active.has("catchments") && catchmentInfo && <p className="mapframe-panel-note">{catchmentInfo}</p>}
          {panelExtra && <div className="mapframe-panel-extra">{panelExtra}</div>}
          <div className="mapframe-panel-base">
            <span>Kartenoptik</span>
            <div className="mapframe-basemaps" role="group" aria-label="Kartenoptik">
              {BASEMAPS.map((item) => (
                <button aria-pressed={basemap === item.key} key={item.key} onClick={() => chooseBasemap(item.key)} title={item.hint} type="button">{item.label}</button>
              ))}
            </div>
          </div>
        </div>
      )}

      {menu === "export" && (
        <MapExportDialog
          config={exports}
          context={exportContext}
          extraNotes={exportNotes}
          fallbackTitle={ariaLabel}
          onClose={closeMenu}
          onGeoJson={exportGeoJson}
        />
      )}

    </div>
  );
}
