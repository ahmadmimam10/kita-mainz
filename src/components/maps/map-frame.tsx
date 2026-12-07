"use client";

import type * as Leaflet from "leaflet";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadDistrictBoundaries, loadSocialRoomBoundaries } from "@/lib/boundaries";
import { addresses } from "@/lib/data";
import { MAINZ_BOUNDS } from "@/lib/geo";
import {
  CATCHMENT_WMS, catchmentColor, catchmentNames, catchments, escapeHtml, groupSchools,
  primarySchools, schoolById, secondarySchools, shortSchoolName,
} from "@/lib/schools";
import { Icon } from "../icons";
import "leaflet/dist/leaflet.css";
import "@/styles/maps.css";

export type LayerKey = "districts" | "socialRooms" | "catchments" | "primarySchools" | "secondarySchools";

/** off: aus · checking: Dienst wird geprüft · official: amtliche Grenzen · fallback: Zuordnungslinien statt Grenzen */
export type CatchmentState = "off" | "checking" | "official" | "fallback";

export type MapHandle = {
  map: Leaflet.Map;
  L: typeof Leaflet;
  container: HTMLDivElement;
};

export type MapLayerState = { active: ReadonlySet<LayerKey>; catchments: CatchmentState };

const LAYER_LABEL: Record<LayerKey, string> = {
  districts: "Stadtteilgrenzen",
  socialRooms: "Sozialräume",
  catchments: "Grundschulbezirke",
  primarySchools: "Grundschulen",
  secondarySchools: "Weiterführende Schulen",
};

const ALL_LAYERS: LayerKey[] = ["districts", "socialRooms", "catchments", "primarySchools", "secondarySchools"];

const CATCHMENT_IMAGE = `${CATCHMENT_WMS.url}&SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=${CATCHMENT_WMS.layer}`
  + `&STYLES=&SRS=EPSG:4326&BBOX=${CATCHMENT_WMS.bounds[0][1]},${CATCHMENT_WMS.bounds[0][0]},${CATCHMENT_WMS.bounds[1][1]},${CATCHMENT_WMS.bounds[1][0]}`
  + "&WIDTH=2400&HEIGHT=1800&FORMAT=image/png&TRANSPARENT=TRUE";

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

let catchmentProbe: Promise<boolean> | null = null;

/** Prüft, ob der Kartendienst der Stadt wirklich ein Bild liefert (bei Ausfall kommt eine HTML-Seite). */
function probeCatchmentService() {
  if (!catchmentProbe) {
    catchmentProbe = new Promise<boolean>((resolve) => {
      const image = new Image();
      const timer = window.setTimeout(() => { image.src = ""; resolve(false); }, 9000);
      image.onload = () => { window.clearTimeout(timer); resolve(image.naturalWidth > 1); };
      image.onerror = () => { window.clearTimeout(timer); resolve(false); };
      image.src = CATCHMENT_IMAGE;
    }).then((available) => {
      if (!available) catchmentProbe = null; // beim nächsten Einschalten erneut versuchen
      return available;
    });
  }
  return catchmentProbe;
}

const addressByKey = new Map(addresses.map((address) => [`${address.district}::${address.name}`, address]));

/** Ersatzdarstellung ohne amtliche Grenzen: jede Kita ist mit der Grundschule ihres Bezirks verbunden. */
function buildCatchmentFallback(L: typeof Leaflet) {
  const group = L.layerGroup();
  for (const name of catchmentNames) {
    const members = catchments.filter((item) => item.schoolCatchment === name);
    const school = members[0]?.schoolId != null ? schoolById.get(members[0].schoolId) : undefined;
    const color = catchmentColor(name);
    for (const member of members) {
      const address = addressByKey.get(`${member.district}::${member.name}`);
      if (!address) continue;
      if (school) {
        L.polyline([[school.lat, school.lng], [address.lat, address.lng]], {
          color, weight: 1.6, opacity: 0.8, interactive: false, pane: "areas",
        }).addTo(group);
      }
      L.circleMarker([address.lat, address.lng], {
        radius: 4, color: "#fff", weight: 1, fillColor: color, fillOpacity: 1, interactive: false, pane: "areas",
      }).addTo(group);
    }
    if (school) {
      L.marker([school.lat, school.lng], {
        icon: L.divIcon({
          className: "map-catchment-school",
          html: `<span style="background:${color}"></span>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        }),
        keyboard: false,
      })
        .bindTooltip(escapeHtml(shortSchoolName(name)), { className: "map-catchment-label", direction: "top", offset: [0, -8], permanent: true })
        .bindPopup(`<div class="map-popup"><strong>${escapeHtml(school.officialName)}</strong><span>Grundschulbezirk · ${members.length} ${members.length === 1 ? "Kita" : "Kitas"}</span><p>${escapeHtml(school.address)}</p></div>`)
        .addTo(group);
    }
  }
  return group;
}

function buildSchoolLayer(L: typeof Leaflet, category: "primary" | "secondary") {
  const group = L.layerGroup();
  for (const location of groupSchools(category === "primary" ? primarySchools : secondarySchools)) {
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

/**
 * Gemeinsamer Kartenrahmen: ruhige Grundkarte, Zoom-/Vollbild-Knöpfe, Ebenen-Auswahl.
 * Inhalte (Kitas, Erreichbarkeitsflächen …) zeichnet die aufrufende Komponente über `onReady`.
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
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<MapHandle | null>(null);
  const layerObjects = useRef<Partial<Record<LayerKey, Leaflet.Layer>>>({});
  const callbacks = useRef({ onReady, onMapClick, onLayerState });
  callbacks.current = { onReady, onMapClick, onLayerState };
  const homeRef = useRef(home);
  homeRef.current = home;

  const [ready, setReady] = useState(false);
  const [active, setActive] = useState<ReadonlySet<LayerKey>>(() => new Set(defaultLayers));
  const [catchmentState, setCatchmentState] = useState<CatchmentState>("off");
  const [panelOpen, setPanelOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [colour, setColour] = useState(false);
  const [wheelHint, setWheelHint] = useState(false);

  // ---- Karte anlegen
  useEffect(() => {
    let cancelled = false;
    let map: Leaflet.Map | null = null;
    let cleanup: void | (() => void);
    let observer: ResizeObserver | null = null;
    let hintTimer = 0;
    let visibilityCleanup: (() => void) | null = null;

    void import("leaflet").then((L) => {
      const container = containerRef.current;
      if (cancelled || !container) return;
      map = L.map(container, {
        zoomControl: false,
        scrollWheelZoom: false,
        zoomSnap: 0.5,
        minZoom: 10,
        maxZoom: 19,
        maxBounds: L.latLngBounds(MAINZ_BOUNDS).pad(0.9),
      });
      map.fitBounds(homeRef.current, { padding: [18, 18] });
      map.attributionControl.setPrefix(false);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
        className: "map-basemap",
        crossOrigin: true,
        maxZoom: 19,
      }).addTo(map);
      map.createPane("areas").style.zIndex = "350";
      map.createPane("boundaries").style.zIndex = "380";
      map.getPane("boundaries")!.style.pointerEvents = "none";

      // Mausrad zoomt erst nach einem Klick in die Karte – sonst bleibt man beim Scrollen der Seite hängen.
      map.on("click", (event) => {
        map?.scrollWheelZoom.enable();
        callbacks.current.onMapClick?.({ lat: event.latlng.lat, lng: event.latlng.lng });
      });
      map.on("dragstart zoomstart", () => map?.scrollWheelZoom.enable());
      const onLeave = () => { if (!document.fullscreenElement) map?.scrollWheelZoom.disable(); };
      const onWheel = () => {
        if (map?.scrollWheelZoom.enabled()) return;
        setWheelHint(true);
        window.clearTimeout(hintTimer);
        hintTimer = window.setTimeout(() => setWheelHint(false), 1400);
      };
      container.addEventListener("mouseleave", onLeave);
      container.addEventListener("wheel", onWheel, { passive: true });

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

      const handle: MapHandle = { map, L, container };
      handleRef.current = handle;
      setReady(true);
      cleanup = callbacks.current.onReady?.(handle);
    });

    return () => {
      cancelled = true;
      window.clearTimeout(hintTimer);
      observer?.disconnect();
      visibilityCleanup?.();
      if (typeof cleanup === "function") cleanup();
      map?.remove();
      map = null;
      handleRef.current = null;
      layerObjects.current = {};
      setReady(false);
    };
  }, []);

  // ---- Ebenen ein- und ausschalten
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

    if (active.has("districts") && !objects.districts) {
      void loadDistrictBoundaries().then((collection) => add("districts", L.geoJSON(collection, {
        pane: "boundaries",
        interactive: false,
        style: { color: "#15181b", weight: 1.8, opacity: 0.75, fillOpacity: 0, lineJoin: "round" },
        onEachFeature: (feature, layer) => {
          layer.bindTooltip(escapeHtml(String(feature.properties?.name ?? "")), { className: "map-area-label", direction: "center", permanent: true });
        },
      }))).catch(() => undefined);
    }
    if (active.has("socialRooms") && !objects.socialRooms) {
      void loadSocialRoomBoundaries().then((collection) => add("socialRooms", L.geoJSON(collection, {
        pane: "boundaries",
        interactive: false,
        style: { color: "#5b4a9c", weight: 3.2, opacity: 0.9, fillColor: "#5b4a9c", fillOpacity: 0.05, lineJoin: "round" },
        onEachFeature: (feature, layer) => {
          layer.bindTooltip(escapeHtml(String(feature.properties?.short ?? "")), { className: "map-area-label map-area-label-room", direction: "center", permanent: true });
        },
      }))).catch(() => undefined);
    }
    if (active.has("primarySchools") && !objects.primarySchools) add("primarySchools", buildSchoolLayer(L, "primary"));
    if (active.has("secondarySchools") && !objects.secondarySchools) add("secondarySchools", buildSchoolLayer(L, "secondary"));
    if (active.has("catchments") && !objects.catchments) {
      setCatchmentState("checking");
      void probeCatchmentService().then((available) => {
        if (cancelled) return;
        if (available) {
          add("catchments", L.imageOverlay(CATCHMENT_IMAGE, CATCHMENT_WMS.bounds, { className: "map-catchment-image", opacity: 0.9, interactive: false, pane: "areas" }));
          setCatchmentState("official");
        } else {
          add("catchments", buildCatchmentFallback(L));
          setCatchmentState("fallback");
        }
      });
    }
    return () => { cancelled = true; };
  }, [active, ready]);

  useEffect(() => {
    callbacks.current.onLayerState?.({ active, catchments: catchmentState });
  }, [active, catchmentState]);

  // ---- Vollbild
  useEffect(() => {
    const onChange = () => {
      const isFull = document.fullscreenElement === rootRef.current;
      setExpanded(isFull);
      const map = handleRef.current?.map;
      if (isFull) map?.scrollWheelZoom.enable();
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

  const available = ALL_LAYERS.filter((key) => layers.includes(key));
  const activeCount = available.filter((key) => active.has(key)).length;

  return (
    <div
      className={`mapframe${className ? ` ${className}` : ""}`}
      data-colour={colour}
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
        {available.length > 0 && (
          <div className="mapframe-toolgroup">
            <button aria-expanded={panelOpen} aria-label="Kartenebenen" data-count={activeCount || undefined} onClick={() => setPanelOpen((open) => !open)} title="Kartenebenen" type="button"><Icon name="layers" /></button>
          </div>
        )}
      </div>

      {panelOpen && (
        <div aria-label="Kartenebenen" className="mapframe-panel" role="group">
          <header>
            <strong>Ebenen</strong>
            <button aria-label="Ebenen schließen" onClick={() => setPanelOpen(false)} type="button"><Icon name="close" size={14} /></button>
          </header>
          {available.map((key) => (
            <label key={key}>
              <input checked={active.has(key)} onChange={() => toggleLayer(key)} type="checkbox" />
              <i className={`mapframe-swatch mapframe-swatch-${key}`} />
              <span>{LAYER_LABEL[key]}</span>
              {key === "catchments" && catchmentState === "checking" && <em>wird geladen …</em>}
            </label>
          ))}
          {catchmentState === "fallback" && (
            <p className="mapframe-panel-note">
              Der Kartendienst der Stadt Mainz mit den amtlichen Bezirksgrenzen ist zurzeit nicht erreichbar.
              Ersatzweise verbindet eine Linie jede Kita mit der Grundschule ihres Bezirks.
            </p>
          )}
          {catchmentState === "official" && (
            <p className="mapframe-panel-note">Bezirksgrenzen: Geoinformationssystem der Landeshauptstadt Mainz.</p>
          )}
          <div className="mapframe-panel-base">
            <span>Kartengrund</span>
            <div className="seg">
              <button aria-pressed={!colour} onClick={() => setColour(false)} type="button">Hell</button>
              <button aria-pressed={colour} onClick={() => setColour(true)} type="button">Farbig</button>
            </div>
          </div>
        </div>
      )}

      <div aria-hidden={!wheelHint} className="mapframe-hint" data-visible={wheelHint}>Zum Zoomen einmal in die Karte klicken</div>
    </div>
  );
}
