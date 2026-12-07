"use client";

import type * as Leaflet from "leaflet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Isoline, TravelMode } from "@/lib/api";
import type { ExportTable } from "@/lib/export-tools";
import { insideMainzBox, pointInCollection } from "@/lib/geo";
import { num } from "@/lib/format";
import { BASE_PATH } from "@/lib/paths";
import { ExcelExportButton } from "../excel-export";
import { Icon } from "../icons";
import { MapFrame, type MapExportConfig, type MapHandle, type SchoolFilter } from "../maps/map-frame";
import {
  AREA_STYLE, BusyCard, ISOLINE_NOTE, KITA_POINT, KitaNamesToggle, KitaViewSwitch, MODE_LABEL, MODE_PHRASE, MinutesPicker, ModeSwitch,
  NOT_CONFIGURED, NotConfiguredNote, OUTSIDE_MAINZ, SchoolViewSwitch, TRANSIT_NOTE, airDistance, areaFeature, areaKm2, createKitaMarkers,
  distanceLabel, kitaFeature, kitaPoint, kitaPopup, kitaTable, kitas, pointFeature, pointLabel, polygonsOf, problemFrom, routing,
  schoolTable, schoolsShown, sumPlaces, useKitaNames, useSchoolView, validMinutes, type Kita, type KitaMarkers, type KitaView,
} from "./shared";
import { AddressField, type AddressPick } from "./suggest-field";

const MAX_ZONES = 30;

/** Ruhige, gut unterscheidbare Farben; ab der 13. Fläche wird der Farbkreis gleichmäßig weitergezählt. */
const ZONE_COLOURS = [
  "#0f5b68", "#a5670f", "#5b4a9c", "#2f7d4f", "#b3121c", "#1f5fa8",
  "#8a3f7c", "#6b6f1d", "#c2571a", "#3d4a57", "#0e8f8f", "#9c2f55",
];
const zoneColour = (slot: number) => ZONE_COLOURS[slot] ?? `hsl(${Math.round((slot * 137.508 + 20) % 360)} 50% 38%)`;

type Origin = AddressPick;
type Zone = {
  id: number;
  /** Platz in der Farbreihe – bleibt, auch wenn andere Flächen entfernt werden */
  slot: number;
  text: string;
  origin: Origin | null;
  minutes: number;
  mode: TravelMode;
  area: Isoline | null;
  /** wofür `area` berechnet wurde bzw. wofür die Berechnung zuletzt scheiterte */
  areaKey: string;
  failedKey: string;
  locating: boolean;
  calculating: boolean;
  problem: string | null;
};
type View = "single" | "union";
type Polygons = number[][][][];

const newZone = (id: number, slot: number, minutes = 15, mode: TravelMode = "walk"): Zone => ({
  id, slot, text: "", origin: null, minutes, mode, area: null, areaKey: "", failedKey: "", locating: false, calculating: false, problem: null,
});

/** Schlüssel der Berechnung: gleicher Startpunkt, gleiche Zeit, gleiches Verkehrsmittel = gleiche Fläche. */
const zoneKey = (zone: Zone) => (zone.origin && validMinutes(zone.minutes)
  ? `${zone.origin.lat.toFixed(5)},${zone.origin.lng.toFixed(5)},${zone.minutes},${zone.mode}`
  : "");
const zoneLabel = (zone: Zone) => zone.origin?.school ?? zone.origin?.label ?? "";

const hitCache = new WeakMap<Isoline, Kita[]>();
/** Kitas in einer Fläche – je Fläche nur einmal ermittelt. */
function hitsOf(area: Isoline | null) {
  if (!area) return [];
  let hits = hitCache.get(area);
  if (!hits) {
    hits = kitas.filter((kita) => pointInCollection([kita.lng, kita.lat], area));
    hitCache.set(area, hits);
  }
  return hits;
}

function zoneIcon(L: typeof Leaflet, index: number, colour: string, active: boolean) {
  return L.divIcon({
    className: `map-origin reach-zone-marker${active ? " is-active" : ""}`,
    html: `<span style="--zone:${colour}">${index + 1}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export function AddressSearch() {
  const handleRef = useRef<MapHandle | null>(null);
  const markersRef = useRef<KitaMarkers | null>(null);
  const zoneMarkers = useRef(new Map<number, { marker: Leaflet.Marker; signature: string }>());
  const areaLayer = useRef<Leaflet.LayerGroup | null>(null);
  const popupClosedAt = useRef(0);
  const calcToken = useRef(new Map<number, number>());
  const locateToken = useRef(new Map<number, number>());
  const pendingKey = useRef(new Map<number, string>());
  const nextId = useRef(2);
  const lastFit = useRef("");

  const [mapReady, setMapReady] = useState(false);
  const [zones, setZones] = useState<Zone[]>(() => [newZone(1, 0)]);
  const [activeId, setActiveId] = useState(1);
  const [view, setView] = useState<View>("single");
  const [kitaView, setKitaView] = useState<KitaView>("all");
  const [searching, setSearching] = useState(false);
  const [formProblem, setFormProblem] = useState<string | null>(null);
  const [union, setUnion] = useState<{ key: string; polygons: Polygons } | null>(null);

  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  const activeRef = useRef(activeId);
  activeRef.current = activeId;

  const active = zones.find((zone) => zone.id === activeId) ?? zones[0];
  const activeIndex = zones.indexOf(active);

  const patch = useCallback((id: number, change: Partial<Zone>) => {
    setZones((current) => current.map((zone) => (zone.id === id ? { ...zone, ...change } : zone)));
  }, []);

  // ---- Berechnung einer Fläche
  const calculate = useCallback(async (id: number) => {
    const zone = zonesRef.current.find((item) => item.id === id);
    const key = zone ? zoneKey(zone) : "";
    if (!zone?.origin || !key) return;
    const token = (calcToken.current.get(id) ?? 0) + 1;
    calcToken.current.set(id, token);
    pendingKey.current.set(id, key);
    patch(id, { calculating: true, problem: null });
    try {
      const area = await routing.isoline(zone.origin, zone.minutes, zone.mode);
      if (calcToken.current.get(id) !== token) return;
      patch(id, { area, areaKey: key, failedKey: "", calculating: false });
    } catch (caught) {
      if (calcToken.current.get(id) !== token) return;
      patch(id, { area: null, areaKey: "", failedKey: key, calculating: false, problem: problemFrom(caught, "Die Erreichbarkeitsfläche konnte nicht berechnet werden.") });
    } finally {
      if (calcToken.current.get(id) === token) pendingKey.current.delete(id);
    }
  }, [patch]);

  // Startpunkt, Zeit oder Verkehrsmittel geändert: betroffene Flächen kurz darauf neu rechnen – jede nur einmal.
  const signature = zones.map((zone) => `${zone.id}:${zoneKey(zone)}`).join("|");
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const zone of zonesRef.current) {
        const key = zoneKey(zone);
        if (!key || key === zone.areaKey || key === zone.failedKey || pendingKey.current.get(zone.id) === key) continue;
        void calculate(zone.id);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [signature, calculate]);

  /** Punkt aus der Karte (Klick oder verschobene Markierung): Markierung sofort, Adresse nachladen; gerechnet wird selbsttätig. */
  const pickPoint = useCallback(async (id: number, point: { lat: number; lng: number }) => {
    const zone = zonesRef.current.find((item) => item.id === id);
    if (!zone) return;
    if (!insideMainzBox(point.lat, point.lng)) {
      patch(id, { problem: OUTSIDE_MAINZ });
      if (zone.origin) zoneMarkers.current.get(id)?.marker.setLatLng([zone.origin.lat, zone.origin.lng]);
      return;
    }
    const token = (locateToken.current.get(id) ?? 0) + 1;
    locateToken.current.set(id, token);
    const provisional = pointLabel(point);
    setFormProblem(null);
    patch(id, { origin: { ...point, label: provisional }, text: provisional, problem: null, locating: true });
    let label = provisional;
    try {
      const place = await routing.reverse(point.lat, point.lng);
      if (place.formatted) label = place.formatted;
    } catch (caught) {
      if (locateToken.current.get(id) === token && problemFrom(caught, "") === NOT_CONFIGURED) {
        patch(id, { locating: false, problem: NOT_CONFIGURED });
        return;
      }
      // Adresse nicht ermittelbar: der Kartenpunkt genügt für die Berechnung.
    }
    if (locateToken.current.get(id) !== token) return;
    patch(id, { origin: { ...point, label }, text: label, locating: false });
  }, [patch]);

  const pickRef = useRef(pickPoint);
  pickRef.current = pickPoint;

  function applyAddress(pick: Origin) {
    locateToken.current.set(active.id, (locateToken.current.get(active.id) ?? 0) + 1);
    setFormProblem(null);
    patch(active.id, { origin: pick, text: pick.label, problem: null, locating: false });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const zone = active;
    const query = zone.text.trim();
    if (!validMinutes(zone.minutes)) return;
    if (!query) {
      setFormProblem("Bitte eine Adresse eingeben oder den Startpunkt in der Karte anklicken.");
      return;
    }
    setFormProblem(null);
    if (zone.origin && zone.origin.label === query) {
      // Unverändert: nur dann neu rechnen, wenn noch keine gültige Fläche da ist.
      if (zoneKey(zone) !== zone.areaKey) void calculate(zone.id);
      return;
    }
    setSearching(true);
    try {
      const place = await routing.geocode(query);
      if (!insideMainzBox(place.lat, place.lng)) setFormProblem(OUTSIDE_MAINZ);
      else if (zonesRef.current.some((item) => item.id === zone.id)) {
        patch(zone.id, { origin: { lat: place.lat, lng: place.lng, label: place.formatted || query }, text: place.formatted || query, problem: null });
      }
    } catch (caught) {
      setFormProblem(problemFrom(caught, "Die Adresse konnte nicht gesucht werden."));
    } finally {
      setSearching(false);
    }
  }

  function addZone() {
    const current = zonesRef.current;
    if (current.length >= MAX_ZONES) return;
    const open = current.find((zone) => !zone.origin);
    if (open) { setActiveId(open.id); return; }
    const used = new Set(current.map((zone) => zone.slot));
    let slot = 0;
    while (used.has(slot)) slot += 1;
    const id = nextId.current++;
    setZones([...current, newZone(id, slot, validMinutes(active.minutes) ? active.minutes : 15, active.mode)]);
    setActiveId(id);
    setFormProblem(null);
  }

  function removeZone(id: number) {
    const current = zonesRef.current;
    calcToken.current.set(id, (calcToken.current.get(id) ?? 0) + 1);
    locateToken.current.set(id, (locateToken.current.get(id) ?? 0) + 1);
    pendingKey.current.delete(id);
    if (current.length === 1) { reset(); return; }
    const index = current.findIndex((zone) => zone.id === id);
    const rest = current.filter((zone) => zone.id !== id);
    setZones(rest);
    if (activeRef.current === id) setActiveId(rest[Math.min(index, rest.length - 1)].id);
  }

  function reset() {
    for (const zone of zonesRef.current) {
      calcToken.current.set(zone.id, (calcToken.current.get(zone.id) ?? 0) + 1);
      locateToken.current.set(zone.id, (locateToken.current.get(zone.id) ?? 0) + 1);
    }
    pendingKey.current.clear();
    const id = nextId.current++;
    setZones([newZone(id, 0)]);
    setActiveId(id);
    setView("single");
    setFormProblem(null);
    setSearching(false);
    handleRef.current?.map.closePopup();
  }

  // ---- Auswertung
  const computed = useMemo(() => zones.filter((zone) => zone.area), [zones]);
  const areaSignature = computed.map((zone) => `${zone.id}:${zone.areaKey}`).join("|");
  const showUnion = view === "union" && computed.length > 1;

  // Gesamtfläche: Vereinigung aller Flächen
  useEffect(() => {
    const sources = zonesRef.current.filter((zone) => zone.area).map((zone) => polygonsOf(zone.area)).filter((polygons) => polygons.length > 0);
    if (sources.length < 2) { setUnion(null); return; }
    let cancelled = false;
    void import("polygon-clipping").then((clipping) => {
      if (cancelled) return;
      try {
        type Geom = Parameters<typeof clipping.default.union>[0];
        const merged = clipping.default.union(sources[0] as Geom, ...(sources.slice(1) as Geom[]));
        setUnion({ key: areaSignature, polygons: merged as Polygons });
      } catch {
        setUnion(null); // dann werden die Flächen ohne Umriss übereinandergelegt
      }
    });
    return () => { cancelled = true; };
  }, [areaSignature]);
  const unionPolygons = union && union.key === areaSignature ? union.polygons : null;

  /** Alle Kitas in mindestens einer Fläche, je Kita mit den Nummern ihrer Flächen – ohne Doppelzählung. */
  const combined = useMemo(() => {
    const byKey = new Map<string, { kita: Kita; zones: number[] }>();
    zones.forEach((zone, index) => {
      for (const kita of hitsOf(zone.area)) {
        const entry = byKey.get(kita.key);
        if (entry) entry.zones.push(index + 1); else byKey.set(kita.key, { kita, zones: [index + 1] });
      }
    });
    return Array.from(byKey.values()).sort((first, second) =>
      first.kita.district.localeCompare(second.kita.district, "de") || first.kita.name.localeCompare(second.kita.name, "de"));
  }, [zones]);

  // Liste rechts: eine Fläche (mit Entfernung zum Startpunkt) oder alle zusammen
  const focusZone = computed.length === 1 ? computed[0] : !showUnion && active.area ? active : null;
  const listed = useMemo(() => {
    if (!focusZone?.origin) return combined.map((entry) => ({ ...entry, distance: null as number | null }));
    const from = focusZone.origin;
    return hitsOf(focusZone.area)
      .map((kita) => ({ kita, zones: [] as number[], distance: airDistance(from, kita) as number | null }))
      .sort((first, second) => (first.distance ?? 0) - (second.distance ?? 0));
  }, [combined, focusZone]);
  const listedSum = useMemo(() => sumPlaces(listed.map((entry) => entry.kita)), [listed]);
  const combinedSum = useMemo(() => sumPlaces(combined.map((entry) => entry.kita)), [combined]);

  // ---- Karte: Flächen
  useEffect(() => {
    const handle = handleRef.current;
    const layer = areaLayer.current;
    if (!mapReady || !handle || !layer) return;
    const { L, map } = handle;
    layer.clearLayers();
    const bounds = L.latLngBounds([]);
    if (showUnion && unionPolygons) {
      const shape = L.geoJSON(areaFeature(unionPolygons, {}), { pane: "areas", style: AREA_STYLE, interactive: false }).addTo(layer);
      if (shape.getBounds().isValid()) bounds.extend(shape.getBounds());
    } else {
      for (const zone of computed) {
        const colour = showUnion ? AREA_STYLE.color : zoneColour(zone.slot);
        const shape = L.geoJSON(zone.area!, {
          pane: "areas",
          interactive: false,
          style: showUnion
            ? { stroke: false, fillColor: colour, fillOpacity: 0.18 }
            : { color: colour, weight: zone.id === activeId && computed.length > 1 ? 3 : 2, opacity: 0.95, fillColor: colour, fillOpacity: computed.length > 1 ? 0.14 : 0.18 },
        }).addTo(layer);
        if (shape.getBounds().isValid()) bounds.extend(shape.getBounds());
      }
    }
    // Nur bei neuen Flächen neu einpassen – nicht beim Umschalten der Darstellung.
    if (areaSignature !== lastFit.current) {
      lastFit.current = areaSignature;
      if (bounds.isValid()) map.flyToBounds(bounds, { padding: [28, 28], maxZoom: 16, duration: 0.7 });
    }
  }, [mapReady, computed, areaSignature, showUnion, unionPolygons, activeId]);

  // ---- Karte: Startpunkte (je Fläche eine verschiebbare, nummerierte Markierung)
  useEffect(() => {
    const handle = handleRef.current;
    if (!mapReady || !handle) return;
    const { L, map } = handle;
    const seen = new Set<number>();
    zones.forEach((zone, index) => {
      if (!zone.origin) return;
      seen.add(zone.id);
      const isActive = zone.id === activeId;
      const signatureNow = `${index}|${zone.slot}|${isActive}`;
      let entry = zoneMarkers.current.get(zone.id);
      if (!entry) {
        const marker = L.marker([zone.origin.lat, zone.origin.lng], {
          draggable: true, icon: zoneIcon(L, index, zoneColour(zone.slot), isActive), alt: `Startpunkt Fläche ${index + 1}`, zIndexOffset: 1200,
        }).addTo(map);
        marker.bindTooltip("", { direction: "top", offset: [0, -12] });
        marker.on("click", () => setActiveId(zone.id));
        marker.on("dragstart", () => setActiveId(zone.id));
        marker.on("dragend", () => {
          const position = marker.getLatLng();
          void pickRef.current(zone.id, { lat: position.lat, lng: position.lng });
        });
        entry = { marker, signature: "" };
        zoneMarkers.current.set(zone.id, entry);
      } else {
        const position = entry.marker.getLatLng();
        if (position.lat !== zone.origin.lat || position.lng !== zone.origin.lng) entry.marker.setLatLng([zone.origin.lat, zone.origin.lng]);
      }
      if (entry.signature !== signatureNow) {
        entry.signature = signatureNow;
        entry.marker.setIcon(zoneIcon(L, index, zoneColour(zone.slot), isActive));
        entry.marker.setZIndexOffset(isActive ? 1400 : 1200);
        entry.marker.setTooltipContent(`Startpunkt Fläche ${index + 1} – zum Verschieben ziehen`);
      }
    });
    for (const [id, entry] of zoneMarkers.current) {
      if (!seen.has(id)) { entry.marker.remove(); zoneMarkers.current.delete(id); }
    }
  }, [mapReady, zones, activeId]);

  // ---- Karte: Kita-Punkte
  const reachedKeys = useMemo(() => new Set(combined.map((entry) => entry.kita.key)), [combined]);
  useEffect(() => {
    if (!mapReady) return;
    markersRef.current?.setStates((kita) => {
      if (kitaView === "off") return "hidden";
      if (!computed.length) return "normal";
      if (reachedKeys.has(kita.key)) return "reached";
      return kitaView === "all" ? "dimmed" : "hidden";
    });
  }, [mapReady, computed.length, reachedKeys, kitaView]);

  // ---- Namen der Kitas (an, sobald eine Fläche berechnet ist – oder wie zuletzt gewählt)
  const [names, setNames] = useKitaNames(computed.length > 0);
  useEffect(() => {
    if (mapReady) markersRef.current?.setNames(names && kitaView !== "off");
  }, [mapReady, names, kitaView]);

  // ---- Schulen: alle, nur in der Fläche oder aus
  const getHandle = useCallback(() => handleRef.current, []);
  const school = useSchoolView(getHandle);
  const inAnyArea = useCallback((point: { lat: number; lng: number }) => computed.some((zone) => pointInCollection([point.lng, point.lat], zone.area)), [computed]);
  const schoolFilter = useMemo<SchoolFilter | null>(
    () => (school.view === "inside" && computed.length ? { key: `in:${areaSignature}`, test: inAnyArea } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- die Flächen zählen über ihre Signatur
    [school.view, areaSignature],
  );

  const onReady = useCallback((handle: MapHandle) => {
    handleRef.current = handle;
    areaLayer.current = handle.L.layerGroup().addTo(handle.map);
    markersRef.current = createKitaMarkers(handle, {
      popup: (kita) => kitaPopup(kita, `<a href="${BASE_PATH}/erreichbarkeit/?ansicht=kita&amp;kita=${encodeURIComponent(kita.key)}">Rund um diese Kita</a>`),
    });
    handle.map.on("popupclose", () => { popupClosedAt.current = performance.now(); });
    const markers = zoneMarkers.current;
    setMapReady(true);
    return () => {
      markersRef.current?.remove();
      markersRef.current = null;
      areaLayer.current = null;
      markers.clear();
      lastFit.current = "";
      handleRef.current = null;
    };
  }, []);

  const onMapClick = useCallback((point: { lat: number; lng: number }) => {
    // Ein Klick, der nur ein offenes Kita-Fenster schließt, setzt keinen neuen Startpunkt.
    if (performance.now() - popupClosedAt.current < 120) return;
    void pickRef.current(activeRef.current, point);
  }, []);

  // ---- Texte, Meldungen
  const several = zones.length > 1;
  const locating = zones.some((zone) => zone.locating);
  const calculating = zones.filter((zone) => zone.calculating).length;
  const busy = locating ? "Adresse wird ermittelt …"
    : searching ? "Adresse wird gesucht …"
      : calculating > 1 ? `${calculating} Flächen werden berechnet …`
        : calculating ? "Erreichbarkeitsfläche wird berechnet …" : null;
  const notConfigured = formProblem === NOT_CONFIGURED || zones.some((zone) => zone.problem === NOT_CONFIGURED);
  const problems = notConfigured ? [] : [
    ...(formProblem ? [formProblem] : []),
    ...zones.flatMap((zone, index) => (zone.problem ? [several ? `Fläche ${index + 1}: ${zone.problem}` : zone.problem] : [])),
  ];
  const approximated = computed.some((zone) => zone.area?.modeUsed === "approximated_transit");
  const everyOrigin = zones.every((zone) => zone.origin);
  const zoneSummary = (zone: Zone) => `${zone.minutes} Min. ${MODE_PHRASE[zone.mode]}`;

  const heading = focusZone
    ? `${num(listed.length)} ${listed.length === 1 ? "Kita" : "Kitas"} in ${focusZone.minutes} Minuten ${MODE_PHRASE[focusZone.mode]}`
    : `${num(listed.length)} ${listed.length === 1 ? "Kita" : "Kitas"} in der Gesamtfläche`;
  const subheading = focusZone
    ? `${computed.length > 1 ? `Fläche ${zones.indexOf(focusZone) + 1} · ` : ""}ab ${zoneLabel(focusZone)}`
    : `${computed.length} Flächen zusammen, jede Kita nur einmal gezählt`;

  // ---- Exporte
  const overviewRows = () => computed.map((zone) => {
    const hits = hitsOf(zone.area);
    const sum = sumPlaces(hits);
    return {
      Fläche: zones.indexOf(zone) + 1,
      Startpunkt: zoneLabel(zone),
      Minuten: zone.minutes,
      Verkehrsmittel: MODE_LABEL[zone.mode],
      "Fläche (km²)": areaKm2(polygonsOf(zone.area)),
      Kitas: hits.length,
      "U2-Plätze": sum.u2,
      "Ü2-Plätze": sum.ue2,
      "Ü6-Plätze": sum.ue6,
      "Plätze gesamt": sum.total,
    };
  });
  const totalRow = () => ({
    Fläche: "Gesamt",
    Startpunkt: "alle Flächen zusammen (jede Kita einmal)",
    Minuten: "",
    Verkehrsmittel: "",
    "Fläche (km²)": unionPolygons ? areaKm2(unionPolygons) : "",
    Kitas: combined.length,
    "U2-Plätze": combinedSum.u2,
    "Ü2-Plätze": combinedSum.ue2,
    "Ü6-Plätze": combinedSum.ue6,
    "Plätze gesamt": combinedSum.total,
  });
  const fileBase = computed.length === 1 ? `Erreichbarkeit-${zoneLabel(computed[0])}-${computed[0].minutes}-Minuten` : computed.length ? `Erreichbarkeit-${computed.length}-Flaechen` : "Kitas-Mainz-Karte";

  const exportsConfig: MapExportConfig = {
    fileName: fileBase,
    title: "Erreichbarkeit von Kitas",
    subtitle: !computed.length ? "Noch keine Fläche berechnet"
      : computed.length === 1 ? `${zoneSummary(computed[0])} ab ${zoneLabel(computed[0])}`
        : `${computed.length} Flächen · ${showUnion ? "als Gesamtfläche" : "einzeln dargestellt"} · ${num(combined.length)} Kitas, ${num(combinedSum.total)} Plätze`,
    features: () => {
      const features: GeoJSON.Feature[] = [];
      if (showUnion && unionPolygons) {
        features.push(areaFeature(unionPolygons, {
          art: "Gesamtfläche", flaechen: computed.length, flaeche_km2: areaKm2(unionPolygons), kitas: combined.length,
          u2: combinedSum.u2, ue2: combinedSum.ue2, ue6: combinedSum.ue6, plaetze: combinedSum.total,
        }));
      } else {
        for (const zone of computed) {
          const hits = hitsOf(zone.area);
          const sum = sumPlaces(hits);
          const polygons = polygonsOf(zone.area);
          features.push(areaFeature(polygons, {
            art: "Einzelfläche", nummer: zones.indexOf(zone) + 1, adresse: zoneLabel(zone), minuten: zone.minutes, verkehrsmittel: MODE_LABEL[zone.mode],
            flaeche_km2: areaKm2(polygons), kitas: hits.length, u2: sum.u2, ue2: sum.ue2, ue6: sum.ue6, plaetze: sum.total, farbe: zoneColour(zone.slot),
          }));
        }
      }
      zones.forEach((zone, index) => {
        if (zone.origin) features.push(pointFeature(zone.origin, { ebene: "Startpunkt", nummer: index + 1, adresse: zoneLabel(zone), minuten: zone.minutes, verkehrsmittel: MODE_LABEL[zone.mode] }));
      });
      for (const entry of combined) features.push(kitaFeature(entry.kita, { in_flaeche: entry.zones.join(", ") }));
      return features;
    },
    tables: () => {
      if (!computed.length) return [];
      const overview = [...overviewRows(), ...(computed.length > 1 ? [totalRow()] : [])];
      const tables: ExportTable[] = [{
        title: computed.length > 1 ? "Flächen" : "Fläche",
        columns: ["Nr.", "Startpunkt", "Min.", "Verkehrsmittel", "km²", "Kitas", "Plätze"],
        widths: [0.7, 3.6, 0.8, 1.9, 0.9, 0.9, 1.1],
        alignRight: [2, 4, 5, 6],
        rows: overview.map((row) => [row.Fläche === "Gesamt" ? "" : row.Fläche, row.Fläche === "Gesamt" ? "Gesamt (jede Kita einmal)" : row.Startpunkt, row.Minuten, row.Verkehrsmittel, typeof row["Fläche (km²)"] === "number" ? row["Fläche (km²)"].toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : row["Fläche (km²)"], row.Kitas, row["Plätze gesamt"]]),
        totalRow: computed.length > 1,
      }];
      tables.push(computed.length > 1
        ? kitaTable("Kitas in den Flächen", combined.map((entry) => entry.kita), { column: "Fläche", value: (kita) => combined.find((entry) => entry.kita === kita)?.zones.join(", ") ?? "" })
        : kitaTable("Kitas in der Fläche", combined.map((entry) => entry.kita)));
      if (school.view !== "off") {
        const zonesOf = (point: { lat: number; lng: number }) => zones.flatMap((zone, index) => (zone.area && pointInCollection([point.lng, point.lat], zone.area) ? [index + 1] : []));
        const inside = schoolsShown(school.layers, (item) => zonesOf(item).length > 0);
        tables.push(schoolTable(computed.length > 1 ? "Schulen in den Flächen" : "Schulen in der Fläche", inside, computed.length > 1 ? (item) => zonesOf(item).join(", ") : undefined));
      }
      return tables;
    },
    // Punkte wie auf der Karte: Kitas in der Fläche zuerst (Reihenfolge der Tabelle), bei „Alle“ die übrigen blass
    points: () => {
      if (kitaView === "off") return [];
      if (!computed.length) return kitas.map((kita) => kitaPoint(kita, KITA_POINT.normal));
      return [
        ...combined.map((entry) => kitaPoint(entry.kita, KITA_POINT.reached)),
        ...(kitaView === "all" ? kitas.filter((kita) => !reachedKeys.has(kita.key)).map((kita) => kitaPoint(kita, KITA_POINT.muted, true)) : []),
      ];
    },
    legend: () => {
      const items: { colour: string; label: string; kind?: "dot" | "area" | "line" }[] = [];
      if (kitaView !== "off") {
        if (!computed.length) items.push({ colour: KITA_POINT.normal, label: "Kita" });
        else {
          items.push({ colour: KITA_POINT.reached, label: computed.length > 1 ? "Kita in einer Fläche" : "Kita in der Fläche" });
          if (kitaView === "all") items.push({ colour: KITA_POINT.muted, label: "übrige Kitas" });
        }
      }
      if (showUnion) items.push({ colour: AREA_STYLE.color, label: `Gesamtfläche aus ${computed.length} Flächen`, kind: "area" });
      else if (computed.length <= 8) computed.forEach((zone) => items.push({ colour: zoneColour(zone.slot), label: `${computed.length > 1 ? `${zones.indexOf(zone) + 1} · ` : ""}${zoneSummary(zone)}`, kind: "area" }));
      else items.push({ colour: AREA_STYLE.color, label: `${computed.length} Flächen, je eigene Farbe`, kind: "area" });
      return items;
    },
    notes: () => [
      ISOLINE_NOTE,
      ...(approximated ? [TRANSIT_NOTE] : []),
      "Plätze: genehmigte Plätze laut Kita-Bedarfsplan Mainz; U2 und Ü2 jeweils mit 7 und 9 Stunden zusammen.",
    ],
  };

  const legendZones = computed.length > 1 && !showUnion;

  return (
    <div className="reach-work">
      <form className="panel panel-pad reach-form" onSubmit={(event) => void submit(event)}>
        <div>
          <h2>Welche Kitas sind von hier erreichbar?</h2>
          <p>Adresse eintippen – oder einfach den Startpunkt in der Karte anklicken. Über „Weitere Fläche“ lassen sich bis zu {MAX_ZONES} Flächen vergleichen.</p>
        </div>
        {several && (
          <p className="reach-editing">
            <i style={{ background: zoneColour(active.slot) }}>{activeIndex + 1}</i>
            Fläche {activeIndex + 1} wird bearbeitet
          </p>
        )}
        <AddressField
          busy={active.locating || searching}
          hint={active.origin?.school ? `Startpunkt: ${active.origin.school}` : undefined}
          label="Startadresse"
          onChange={(text) => patch(active.id, { text })}
          onPick={applyAddress}
          value={active.text}
        />
        <MinutesPicker id="reach-address-minutes" onChange={(minutes) => patch(active.id, { minutes })} value={active.minutes} />
        <ModeSwitch onChange={(mode) => patch(active.id, { mode })} value={active.mode} />
        <div className="reach-actions">
          <button className={`btn btn-primary btn-block${searching || active.calculating ? " btn-busy" : ""}`} disabled={searching || active.calculating || !validMinutes(active.minutes)} type="submit">
            {several ? `Fläche ${activeIndex + 1} berechnen` : "Erreichbare Kitas zeigen"}
          </button>
          {(several || active.origin) && (
            <button className="btn btn-quiet" onClick={reset} title={several ? "Alle Flächen entfernen" : "Startpunkt und Ergebnis entfernen"} type="button"><Icon name="reset" />Zurücksetzen</button>
          )}
        </div>

        {(several || active.origin) && (
          <div className="reach-zones">
            <div className="reach-zones-head">
              <strong>{several ? "Flächen" : "Fläche"} <span>{zones.length} von {MAX_ZONES}</span></strong>
              {computed.length > 1 && (
                <div aria-label="Darstellung der Flächen" className="seg" role="group">
                  <button aria-pressed={view === "single"} onClick={() => setView("single")} title="Jede Fläche in eigener Farbe" type="button">Einzeln</button>
                  <button aria-pressed={view === "union"} onClick={() => setView("union")} title="Alle Flächen zu einer vereinigt" type="button">Gesamtfläche</button>
                </div>
              )}
            </div>
            <ol className="reach-zone-list">
              {zones.map((zone, index) => {
                const hits = hitsOf(zone.area);
                const places = sumPlaces(hits).total;
                const stale = Boolean(zone.area) && zoneKey(zone) !== zone.areaKey;
                return (
                  <li data-active={zone.id === activeId} key={zone.id}>
                    <button aria-pressed={zone.id === activeId} className="reach-zone-pick" onClick={() => setActiveId(zone.id)} title={several ? "Diese Fläche bearbeiten" : undefined} type="button">
                      <i style={{ background: zoneColour(zone.slot) }}>{index + 1}</i>
                      <span>
                        <strong>{zoneLabel(zone) || "Startpunkt noch offen"}</strong>
                        <small>
                          {validMinutes(zone.minutes) ? zoneSummary(zone) : "Zeit fehlt"}
                          {zone.calculating || zone.locating ? " · wird berechnet …" : zone.problem ? " · nicht berechnet" : stale ? " · wird aktualisiert" : !zone.origin ? " · in die Karte klicken" : ""}
                        </small>
                      </span>
                      {zone.area && <b>{num(hits.length)} {hits.length === 1 ? "Kita" : "Kitas"}<small>{num(places)} Plätze</small></b>}
                    </button>
                    <button aria-label={`Fläche ${index + 1} entfernen`} className="reach-zone-remove" onClick={() => removeZone(zone.id)} title="Fläche entfernen" type="button"><Icon name="trash" size={15} /></button>
                  </li>
                );
              })}
            </ol>
            <div className="reach-zones-foot">
              <button className="btn btn-small" disabled={zones.length >= MAX_ZONES || !everyOrigin} onClick={addZone} type="button"><Icon name="plus" />Weitere Fläche</button>
              {zones.length >= MAX_ZONES
                ? <small>Mehr als {MAX_ZONES} Flächen sind nicht möglich.</small>
                : !everyOrigin ? <small>Erst den Startpunkt der offenen Fläche setzen.</small>
                  : computed.length > 1 ? <small>Zusammen {num(combined.length)} Kitas · {num(combinedSum.total)} Plätze</small> : null}
            </div>
          </div>
        )}
      </form>

      <div className="reach-map">
        <MapFrame
          ariaLabel="Karte: Startpunkte wählen und erreichbare Kitas ansehen"
          bottomLeft={(
            <div className="map-card map-legend">
              {computed.length > 0 && kitaView !== "off" ? (
                <>
                  <span><i style={{ background: "#0f5b68" }} />erreichbar</span>
                  {kitaView === "all" && <span><i style={{ background: "#b4b8bc" }} />übrige Kitas</span>}
                </>
              ) : kitaView !== "off" ? <span><i style={{ background: "#15181b" }} />Kita</span> : null}
              {legendZones && computed.length <= 6 && computed.map((zone) => (
                <span key={zone.id}><i className="area" style={{ background: zoneColour(zone.slot), opacity: 0.75 }} />{zones.indexOf(zone) + 1} · {zoneSummary(zone)}</span>
              ))}
              {legendZones && computed.length > 6 && <span><i className="area reach-rainbow" />{computed.length} Flächen, je eigene Farbe</span>}
              {computed.length === 1 && <span><i className="area" style={{ background: "rgb(15 91 104 / 0.3)", outline: "1.5px solid #0f5b68" }} />{zoneSummary(computed[0])}</span>}
              {showUnion && <span><i className="area" style={{ background: "rgb(15 91 104 / 0.3)", outline: "1.5px solid #0f5b68" }} />Gesamtfläche aus {computed.length} Flächen</span>}
              {zones.some((zone) => zone.origin) && <span><i className="reach-legend-start" />Startpunkt</span>}
            </div>
          )}
          crosshair
          exports={exportsConfig}
          onLayerState={school.onLayerState}
          onMapClick={onMapClick}
          onReady={onReady}
          schoolFilter={schoolFilter}
          panelExtra={(
            <>
              <KitaViewSwitch onChange={setKitaView} value={kitaView} />
              <KitaNamesToggle className="reach-panel-check" disabled={kitaView === "off"} onChange={setNames} value={names} />
              <SchoolViewSwitch onChange={school.setView} value={school.view} />
              {computed.length > 1 && (
                <div className="reach-kitaview">
                  <span>Flächen</span>
                  <div aria-label="Darstellung der Flächen" className="seg" role="group">
                    <button aria-pressed={view === "single"} onClick={() => setView("single")} type="button">Einzeln</button>
                    <button aria-pressed={view === "union"} onClick={() => setView("union")} type="button">Gesamtfläche</button>
                  </div>
                </div>
              )}
            </>
          )}
          topLeft={(
            <>
              {busy
                ? <BusyCard>{busy}</BusyCard>
                : (
                  <div className="map-card reach-tip">
                    {several
                      ? `Klick in die Karte setzt den Startpunkt von Fläche ${activeIndex + 1}. Markierungen lassen sich ziehen.`
                      : active.origin ? "Markierung ziehen oder neu klicken, um den Startpunkt zu ändern." : "In die Karte klicken, um den Startpunkt zu setzen."}
                  </div>
                )}
              {kitaView !== "off" && <div className="map-card map-options"><KitaNamesToggle className="" label="Kita-Namen" onChange={setNames} value={names} /></div>}
            </>
          )}
        />
      </div>

      <div className="reach-result">
        {notConfigured && <NotConfiguredNote />}
        {problems.map((problem) => <div className="note error" key={problem} role="alert"><div>{problem}</div></div>)}

        {computed.length > 0 && (
          <section aria-live="polite" className="panel reach-hits">
            <header className="reach-hits-head">
              <div>
                <h3>{heading}</h3>
                <p>{subheading}</p>
              </div>
              <dl className="reach-totals reach-totals-4">
                <div><dt>Kitas</dt><dd>{num(listed.length)}</dd></div>
                <div><dt>U2-Plätze</dt><dd>{num(listedSum.u2)}</dd></div>
                <div><dt>Ü2-Plätze</dt><dd>{num(listedSum.ue2)}</dd></div>
                <div><dt>Ü6-Plätze</dt><dd>{num(listedSum.ue6)}</dd></div>
              </dl>
            </header>

            {computed.length > 1 && focusZone && (
              <p className="reach-stale">
                Alle {computed.length} Flächen zusammen: {num(combined.length)} Kitas mit {num(combinedSum.total)} Plätzen (jede Kita einmal gezählt).{" "}
                <button className="linkish" onClick={() => setView("union")} type="button">Als Gesamtfläche zeigen</button>
              </p>
            )}
            {computed.length > 1 && !focusZone && !showUnion && (
              <p className="reach-stale">Die gewählte Fläche ist noch nicht berechnet – die Liste zeigt alle Flächen zusammen.</p>
            )}

            {listed.length > 0 ? (
              <ol className="reach-list">
                {listed.map(({ kita, zones: inZones, distance }) => (
                  <li key={kita.key}>
                    <button onClick={() => markersRef.current?.focus(kita.key)} title="In der Karte zeigen" type="button">
                      <span>
                        <strong>{kita.name}</strong>
                        <small>{kita.district} · {kita.operator}</small>
                        <small>U2 {num(kita.u2)} · Ü2 {num(kita.ue2)}{kita.ue6 ? ` · Ü6 ${num(kita.ue6)}` : ""} Plätze</small>
                      </span>
                      {distance != null
                        ? <b title="Luftlinie zum Startpunkt">{distanceLabel(distance)}</b>
                        : <b title={`In Fläche ${inZones.join(", ")}`}>{inZones.length === 1 ? `Fläche ${inZones[0]}` : `${inZones.length} Flächen`}</b>}
                    </button>
                  </li>
                ))}
              </ol>
            ) : <p className="empty">In der gewählten Zeit liegt keine Kita aus dem Bestand. Mehr Minuten oder ein anderes Verkehrsmittel wählen.</p>}

            <footer className="reach-hits-foot">
              <div className="reach-viewset">
                <KitaViewSwitch onChange={setKitaView} title="Kitas in der Karte" value={kitaView} />
                <SchoolViewSwitch onChange={school.setView} title="Schulen in der Karte" value={school.view} />
                <KitaNamesToggle disabled={kitaView === "off"} onChange={setNames} value={names} />
              </div>
              <ExcelExportButton
                fileName={fileBase}
                label="Liste als Excel"
                sheets={[
                  { name: computed.length > 1 ? "Flächen" : "Fläche", rows: [...overviewRows(), ...(computed.length > 1 ? [totalRow()] : [])] },
                  {
                    name: "Erreichbare Kitas",
                    rows: combined.map(({ kita, zones: inZones }) => {
                      const sources = inZones.map((number) => zones[number - 1]).filter((zone) => zone?.origin);
                      const nearest = sources.length ? Math.min(...sources.map((zone) => airDistance(zone.origin!, kita))) : null;
                      return {
                        Kita: kita.name,
                        Stadtteil: kita.district,
                        Adresse: kita.address,
                        Träger: kita.operator,
                        "U2-Plätze": kita.u2,
                        "Ü2-Plätze": kita.ue2,
                        "Ü6-Plätze": kita.ue6,
                        "Plätze gesamt": kita.total,
                        "In Fläche": inZones.join(", "),
                        "Erreichbar von": sources.map((zone) => `${zoneLabel(zone)} (${zoneSummary(zone)})`).join("; "),
                        ...(nearest != null ? { "Luftlinie zum nächsten Startpunkt (m)": Math.round(nearest) } : {}),
                      };
                    }),
                  },
                ]}
                small
              />
            </footer>
            <p className="reach-small">
              {focusZone ? "Entfernung = Luftlinie zum Startpunkt. " : ""}U2/Ü2 = Plätze mit 7 und 9 Stunden zusammen. Karte, Tabellen und Flächen lassen sich über das
              Export-Symbol rechts in der Karte als Bild, Word-Dokument oder GeoJSON speichern.
              {approximated ? ` ${TRANSIT_NOTE}` : ""}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
