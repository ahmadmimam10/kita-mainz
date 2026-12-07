"use client";

import type * as Leaflet from "leaflet";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Isoline, Route, TravelMode } from "@/lib/api";
import { insideMainzBox, pointInCollection } from "@/lib/geo";
import { num } from "@/lib/format";
import { Icon } from "../icons";
import { MapFrame, type MapExportConfig, type MapHandle } from "../maps/map-frame";
import {
  AREA_STYLE, BusyCard, ISOLINE_NOTE, KitaViewSwitch, MODE_LABEL, MODE_PHRASE, MinutesPicker, ModeSwitch, NOT_CONFIGURED, OUTSIDE_MAINZ,
  ProblemNote, TRANSIT_NOTE, airDistance, areaFeature, areaKm2, createKitaMarkers, createPointMarker, distanceLabel, durationLabel,
  kitaByKey, kitaFeature, kitaTable, kitas, pointFeature, pointLabel, polygonsOf, problemFrom, routing, validMinutes,
  type Kita, type KitaMarkers, type KitaView,
} from "./shared";
import { AddressField, KitaField, type AddressPick } from "./suggest-field";

type AreaInfo = { kitaKey: string; minutes: number; mode: TravelMode; approximated: boolean; inside: number; places: number; collection: Isoline; insideKeys: string[] };
type Routes = { walk: Route | null; transit: Route | null; air: number; from: string; kitaKey: string };

const ROUTE_COLOUR = "#5b4a9c";
const kitaLabel = (kita: Kita) => `${kita.name} · ${kita.district}`;

function RouteCard({ title, icon, route, note }: { title: string; icon: "walk" | "transit"; route: Route | null; note?: string }) {
  return (
    <div className="reach-route" data-kind={icon}>
      <span><Icon name={icon} />{title}</span>
      {route ? (
        <>
          <strong>{durationLabel(route.durationSeconds)}</strong>
          <small>{distanceLabel(route.distanceMeters)}{note ? ` · ${note}` : ""}</small>
        </>
      ) : (
        <>
          <strong className="reach-route-none">kein Weg</strong>
          <small>Für diese Verbindung nicht verfügbar</small>
        </>
      )}
    </div>
  );
}

export function KitaAnalysis({ initialKita }: { initialKita: string | null }) {
  const handleRef = useRef<MapHandle | null>(null);
  const markersRef = useRef<KitaMarkers | null>(null);
  const compareMarker = useRef<Leaflet.Marker | null>(null);
  const areaLayer = useRef<Leaflet.LayerGroup | null>(null);
  const routeLayer = useRef<Leaflet.LayerGroup | null>(null);
  const areaRun = useRef(0);
  const routeRun = useRef(0);
  const kitaRef = useRef<Kita | null>(null);
  const pickRef = useRef<(point: { lat: number; lng: number }) => Promise<void>>(async () => undefined);

  const [mapReady, setMapReady] = useState(false);
  const [kita, setKitaState] = useState<Kita | null>(() => (initialKita ? kitaByKey.get(initialKita) ?? null : null));
  const [kitaText, setKitaText] = useState(() => (kita ? kitaLabel(kita) : ""));
  const [minutes, setMinutes] = useState(15);
  const [mode, setMode] = useState<TravelMode>("walk");
  const [areaBusy, setAreaBusy] = useState(false);
  const [areaProblem, setAreaProblem] = useState<string | null>(null);
  const [area, setArea] = useState<AreaInfo | null>(null);
  const [kitaView, setKitaView] = useState<KitaView>("all");

  const [compareText, setCompareText] = useState("");
  const [compare, setCompare] = useState<AddressPick | null>(null);
  const [routeBusy, setRouteBusy] = useState<string | null>(null);
  const [routeProblem, setRouteProblem] = useState<string | null>(null);
  const [routes, setRoutes] = useState<Routes | null>(null);

  kitaRef.current = kita;

  const selectKita = useCallback((next: Kita) => {
    setKitaState(next);
    setKitaText(kitaLabel(next));
  }, []);

  // Vorauswahl über die Adresse der Seite (?kita=Stadtteil::Name), z. B. aus der Einrichtungskarte
  useEffect(() => {
    const preset = initialKita ? kitaByKey.get(initialKita) : undefined;
    if (preset) selectKita(preset);
  }, [initialKita, selectKita]);

  // ---- Einzugsbereich der gewählten Kita
  useEffect(() => {
    if (!mapReady) return;
    const handle = handleRef.current;
    const current = ++areaRun.current;
    areaLayer.current?.clearLayers();
    setArea(null);
    setAreaProblem(null);
    if (!kita || !handle || !validMinutes(minutes)) { setAreaBusy(false); return; }

    setAreaBusy(true);
    const timer = window.setTimeout(() => {
      routing.isoline(kita, minutes, mode)
        .then((collection) => {
          if (current !== areaRun.current || !areaLayer.current) return;
          const layer = handle.L.geoJSON(collection, { pane: "areas", style: AREA_STYLE, interactive: false }).addTo(areaLayer.current);
          const bounds = layer.getBounds();
          if (bounds.isValid()) handle.map.flyToBounds(bounds, { padding: [28, 28], maxZoom: 16, duration: 0.7 });
          const inside = kitas.filter((item) => item.key !== kita.key && pointInCollection([item.lng, item.lat], collection));
          setArea({
            kitaKey: kita.key,
            minutes,
            mode,
            approximated: collection.modeUsed === "approximated_transit",
            inside: inside.length,
            places: inside.reduce((sum, item) => sum + item.total, 0),
            collection,
            insideKeys: inside.map((item) => item.key),
          });
        })
        .catch((caught: unknown) => {
          if (current !== areaRun.current) return;
          handle.map.flyTo([kita.lat, kita.lng], Math.max(handle.map.getZoom(), 14), { duration: 0.6 });
          setAreaProblem(problemFrom(caught, "Die Erreichbarkeitsfläche konnte nicht berechnet werden."));
        })
        .finally(() => { if (current === areaRun.current) setAreaBusy(false); });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [mapReady, kita, minutes, mode]);

  // ---- Kita-Punkte: gewählte Kita rot, Kitas in der Fläche dunkel, übrige je nach Auswahl blass oder ausgeblendet
  useEffect(() => {
    if (!mapReady) return;
    const inside = new Set(area && area.kitaKey === kita?.key ? area.insideKeys : []);
    markersRef.current?.setStates((item) => {
      if (!kita) return "normal"; // ohne Auswahl bleiben alle Punkte anklickbar
      if (item.key === kita.key) return "selected";
      if (kitaView === "off") return "hidden";
      if (inside.has(item.key)) return "normal";
      return kitaView === "all" ? "dimmed" : "hidden";
    });
  }, [mapReady, kita, area, kitaView]);

  // ---- Wegevergleich Adresse → Kita
  useEffect(() => {
    const handle = handleRef.current;
    const current = ++routeRun.current;
    routeLayer.current?.clearLayers();
    setRoutes(null);
    if (!mapReady || !handle || !kita || !compare) { setRouteBusy(null); return; }

    setRouteProblem(null);
    setRouteBusy("Wege werden berechnet …");
    void Promise.allSettled([routing.route(compare, kita, "walk"), routing.route(compare, kita, "transit")]).then(([walk, transit]) => {
      if (current !== routeRun.current || !routeLayer.current) return;
      setRouteBusy(null);
      if (walk.status === "rejected" && transit.status === "rejected") {
        setRouteProblem(problemFrom(walk.reason, "Für diese Verbindung konnte kein Weg berechnet werden."));
        return;
      }
      const { L, map } = handle;
      const bounds = L.latLngBounds([[kita.lat, kita.lng], [compare.lat, compare.lng]]);
      if (transit.status === "fulfilled") {
        const layer = L.geoJSON(transit.value.geojson, { pane: "areas", interactive: false, style: { color: ROUTE_COLOUR, weight: 4, opacity: 0.85, dashArray: "2 9", lineCap: "round" } }).addTo(routeLayer.current);
        if (layer.getBounds().isValid()) bounds.extend(layer.getBounds());
      }
      if (walk.status === "fulfilled") {
        const layer = L.geoJSON(walk.value.geojson, { pane: "areas", interactive: false, style: { color: ROUTE_COLOUR, weight: 4, opacity: 0.95, lineCap: "round", lineJoin: "round" } }).addTo(routeLayer.current);
        if (layer.getBounds().isValid()) bounds.extend(layer.getBounds());
      }
      map.flyToBounds(bounds, { padding: [40, 40], maxZoom: 16, duration: 0.7 });
      setRoutes({
        walk: walk.status === "fulfilled" ? walk.value : null,
        transit: transit.status === "fulfilled" ? transit.value : null,
        air: airDistance(compare, kita),
        from: compare.label,
        kitaKey: kita.key,
      });
    });
  }, [mapReady, kita, compare]);

  const placeCompare = (point: { lat: number; lng: number }) => {
    const handle = handleRef.current;
    if (!handle) return;
    if (compareMarker.current) compareMarker.current.setLatLng([point.lat, point.lng]);
    else compareMarker.current = createPointMarker(handle, point, "compare", (moved) => void pickRef.current(moved));
  };

  /** Vergleichspunkt aus der Karte: Markierung sofort, Adresse nachladen. */
  const pickMapPoint = useCallback(async (point: { lat: number; lng: number }) => {
    if (!kitaRef.current) {
      setAreaProblem("Bitte zuerst eine Kita wählen – in der Liste oder durch Klick auf einen Kita-Punkt.");
      return;
    }
    if (!insideMainzBox(point.lat, point.lng)) {
      setRouteProblem(OUTSIDE_MAINZ);
      return;
    }
    placeCompare(point);
    const provisional = { ...point, label: pointLabel(point) };
    setCompareText(provisional.label);
    setRouteProblem(null);
    setRouteBusy("Adresse wird ermittelt …");
    const current = ++routeRun.current;
    let label = provisional.label;
    try {
      const place = await routing.reverse(point.lat, point.lng);
      if (place.formatted) label = place.formatted;
    } catch (caught) {
      if (problemFrom(caught, "") === NOT_CONFIGURED) {
        if (current === routeRun.current) { setRouteBusy(null); setRouteProblem(NOT_CONFIGURED); }
        return;
      }
    }
    if (current !== routeRun.current) return;
    setCompareText(label);
    setCompare({ ...point, label });
  }, []);
  pickRef.current = pickMapPoint;

  function applyCompare(pick: AddressPick) {
    placeCompare(pick);
    setCompareText(pick.label);
    setCompare(pick);
  }

  async function submitCompare(event: React.FormEvent) {
    event.preventDefault();
    const query = compareText.trim();
    if (!query) { setRouteProblem("Bitte eine Adresse eingeben oder einen Punkt in der Karte anklicken."); return; }
    if (!kita) { setRouteProblem("Bitte zuerst eine Kita wählen."); return; }
    if (compare && compare.label === query) { setCompare({ ...compare }); return; }
    const current = ++routeRun.current;
    setRouteProblem(null);
    setRouteBusy("Adresse wird gesucht …");
    try {
      const place = await routing.geocode(query);
      if (current !== routeRun.current) return;
      if (!insideMainzBox(place.lat, place.lng)) { setRouteProblem(OUTSIDE_MAINZ); setRouteBusy(null); return; }
      applyCompare({ lat: place.lat, lng: place.lng, label: place.formatted || query });
    } catch (caught) {
      if (current !== routeRun.current) return;
      setRouteBusy(null);
      setRouteProblem(problemFrom(caught, "Die Adresse konnte nicht gesucht werden."));
    }
  }

  function clearCompare() {
    routeRun.current += 1;
    compareMarker.current?.remove();
    compareMarker.current = null;
    setCompare(null);
    setCompareText("");
    setRouteProblem(null);
    setRouteBusy(null);
  }

  const onReady = useCallback((handle: MapHandle) => {
    handleRef.current = handle;
    areaLayer.current = handle.L.layerGroup().addTo(handle.map);
    routeLayer.current = handle.L.layerGroup().addTo(handle.map);
    markersRef.current = createKitaMarkers(handle, { onClick: selectKita });
    setMapReady(true);
    return () => {
      markersRef.current?.remove();
      markersRef.current = null;
      areaLayer.current = null;
      routeLayer.current = null;
      compareMarker.current = null;
      handleRef.current = null;
    };
  }, [selectKita]);

  const onMapClick = useCallback((point: { lat: number; lng: number }) => void pickRef.current(point), []);

  const busy = routeBusy ?? (areaBusy ? "Erreichbarkeitsfläche wird berechnet …" : null);

  // ---- Export (Bild, Word, GeoJSON über die Karte)
  const shownArea = kita && area && area.kitaKey === kita.key ? area : null;
  const shownRoutes = kita && routes && routes.kitaKey === kita.key ? routes : null;
  const insideKitas = shownArea ? shownArea.insideKeys.flatMap((key) => kitaByKey.get(key) ?? []) : [];
  const exportsConfig: MapExportConfig = {
    fileName: kita ? `Einzugsbereich-${kita.name}${shownArea ? `-${shownArea.minutes}-Minuten` : ""}` : "Einzugsbereich-Kita",
    title: kita ? `Einzugsbereich der Kita ${kita.name}` : "Einzugsbereich einer Kita",
    subtitle: kita ? `${kita.district} · ${kita.address}${shownArea ? ` · ${shownArea.minutes} Minuten ${MODE_PHRASE[shownArea.mode]}` : ""}` : undefined,
    features: () => {
      const features: GeoJSON.Feature[] = [];
      if (kita && shownArea) {
        const polygons = polygonsOf(shownArea.collection);
        features.push(areaFeature(polygons, {
          art: "Einzugsbereich", kita: kita.name, minuten: shownArea.minutes, verkehrsmittel: MODE_LABEL[shownArea.mode],
          flaeche_km2: areaKm2(polygons), weitere_kitas: shownArea.inside, deren_plaetze: shownArea.places,
        }));
      }
      if (kita) features.push(kitaFeature(kita, { rolle: "gewählte Kita" }));
      for (const item of insideKitas) features.push(kitaFeature(item, { rolle: "in der Fläche" }));
      if (kita && compare && shownRoutes) {
        features.push(pointFeature(compare, { ebene: "Vergleichsadresse", adresse: compare.label }));
        for (const [mode, route] of [["walk", shownRoutes.walk], ["transit", shownRoutes.transit]] as const) {
          for (const feature of route?.geojson.features ?? []) {
            features.push({ ...feature, properties: { ebene: "Weg", verkehrsmittel: MODE_LABEL[mode], minuten: Math.round(route!.durationSeconds / 60), meter: Math.round(route!.distanceMeters), von: compare.label, nach: kita.name } });
          }
        }
      }
      return features;
    },
    tables: () => {
      if (!kita) return [];
      const tables = [{
        title: "Gewählte Kita",
        columns: ["Kita", "Stadtteil", "Träger", "Plätze"],
        widths: [3, 2, 2.4, 1],
        alignRight: [3],
        rows: [[kita.name, kita.district, kita.operator, kita.total]],
      }, ...(shownArea ? [kitaTable(`Weitere Kitas in ${shownArea.minutes} Minuten ${MODE_PHRASE[shownArea.mode]}`, insideKitas)] : [])];
      if (shownRoutes) {
        tables.push({
          title: `Weg von ${shownRoutes.from}`,
          columns: ["Verkehrsmittel", "Dauer", "Strecke"],
          widths: [2, 1.2, 1.2],
          alignRight: [1, 2],
          rows: [
            ["Zu Fuß", shownRoutes.walk ? durationLabel(shownRoutes.walk.durationSeconds) : "kein Weg", shownRoutes.walk ? distanceLabel(shownRoutes.walk.distanceMeters) : "–"],
            ["Bus und Bahn", shownRoutes.transit ? durationLabel(shownRoutes.transit.durationSeconds) : "kein Weg", shownRoutes.transit ? distanceLabel(shownRoutes.transit.distanceMeters) : "–"],
            ["Luftlinie", "", distanceLabel(shownRoutes.air)],
          ],
        });
      }
      return tables;
    },
    notes: () => [ISOLINE_NOTE, ...(shownArea?.approximated ? [TRANSIT_NOTE] : []), "Plätze: genehmigte Plätze laut Kita-Bedarfsplan Mainz."],
  };
  const transitNote = routes?.transit?.modeUsed === "approximated_transit" ? "Näherung" : undefined;

  return (
    <div className="reach-work">
      <div className="panel panel-pad reach-form">
        <div>
          <h2>Wie weit reicht der Weg zu einer Kita?</h2>
          <p>Kita in der Liste suchen oder ihren Punkt in der Karte anklicken.</p>
        </div>
        <KitaField
          hint={kita ? `${kita.address} · ${kita.operator}` : undefined}
          onChange={setKitaText}
          onPick={selectKita}
          value={kitaText}
        />
        <MinutesPicker id="reach-kita-minutes" onChange={setMinutes} value={minutes} />
        <ModeSwitch onChange={setMode} value={mode} />
      </div>

      <div className="reach-map">
        <MapFrame
          ariaLabel="Karte: Einzugsbereich einer Kita und Wege dorthin"
          bottomLeft={(
            <div className="map-card map-legend">
              {kita
                ? <span><i style={{ background: "#b3121c" }} />gewählte Kita</span>
                : <span><i style={{ background: "#15181b" }} />Kita</span>}
              {area && <span><i className="area" style={{ background: "rgb(15 91 104 / 0.3)", outline: "1.5px solid #0f5b68" }} />{area.minutes} Min. {MODE_PHRASE[area.mode]}</span>}
              {compare && <span><i style={{ background: ROUTE_COLOUR }} />Vergleichsadresse</span>}
              {routes && <span><i className="area" style={{ background: ROUTE_COLOUR, height: 3 }} />zu Fuß</span>}
              {routes?.transit && <span><i className="area reach-dashed" />Bus und Bahn</span>}
            </div>
          )}
          crosshair={Boolean(kita)}
          exports={exportsConfig}
          onMapClick={onMapClick}
          panelExtra={<KitaViewSwitch onChange={setKitaView} title={kita ? "Übrige Kitas" : "Kitas (nach Auswahl einer Kita)"} value={kitaView} />}
          onReady={onReady}
          topLeft={busy
            ? <BusyCard>{busy}</BusyCard>
            : <div className="map-card reach-tip">{kita ? "Kita-Punkt anklicken wählt eine andere Kita. Ein Klick daneben setzt die Vergleichsadresse." : "Einen Kita-Punkt anklicken, um ihn auszuwählen."}</div>}
        />
      </div>

      <div className="reach-result">
        <ProblemNote problem={areaProblem} />

        {kita && area && area.kitaKey === kita.key && (
          <section aria-live="polite" className="panel reach-hits">
            <header className="reach-hits-head">
              <div>
                <h3>{area.minutes} Minuten {MODE_PHRASE[area.mode]} bis {kita.name}</h3>
                <p>Wer in der eingefärbten Fläche wohnt, erreicht die Kita in dieser Zeit.</p>
              </div>
              <dl className="reach-totals">
                <div><dt>Plätze der Kita</dt><dd>{num(kita.total)}</dd></div>
                <div><dt>Weitere Kitas in der Fläche</dt><dd>{num(area.inside)}</dd></div>
                <div><dt>deren Plätze</dt><dd>{num(area.places)}</dd></div>
              </dl>
            </header>
            {area.approximated && <p className="reach-small">{TRANSIT_NOTE}</p>}
          </section>
        )}

        <form className="panel panel-pad reach-form reach-compare" onSubmit={(event) => void submitCompare(event)}>
          <div>
            <h3>Weg von einer Adresse zu dieser Kita</h3>
            <p>Vergleicht den Fußweg mit Bus und Bahn. Die Adresse lässt sich auch in der Karte anklicken.</p>
          </div>
          <AddressField
            busy={routeBusy === "Adresse wird ermittelt …" || routeBusy === "Adresse wird gesucht …"}
            label="Vergleichsadresse"
            onChange={setCompareText}
            onPick={applyCompare}
            placeholder="Straße und Hausnummer"
            value={compareText}
          />
          <div className="reach-actions">
            <button className={`btn btn-block${routeBusy ? " btn-busy" : ""}`} disabled={Boolean(routeBusy) || !kita} type="submit">Wege vergleichen</button>
            {(compare || compareText) && (
              <button className="btn btn-quiet" onClick={clearCompare} title="Vergleichsadresse entfernen" type="button"><Icon name="reset" />Entfernen</button>
            )}
          </div>
          {!kita && <small className="reach-small">Dafür zuerst oben eine Kita wählen.</small>}
          <ProblemNote problem={routeProblem} />
          {routes && kita && routes.kitaKey === kita.key && (
            <div aria-live="polite" className="reach-routes">
              <RouteCard icon="walk" route={routes.walk} title="Zu Fuß" />
              <RouteCard icon="transit" note={transitNote} route={routes.transit} title="Bus und Bahn" />
              <p className="reach-small">
                Luftlinie {distanceLabel(routes.air)}.
                {transitNote
                  ? " Für diese Verbindung gab es keine direkte Auskunft für Bus und Bahn; der Weg ist deshalb angenähert und nicht fahrplangenau."
                  : routes.transit ? " Bus und Bahn ohne Echtzeit-Fahrplan; Wartezeiten können abweichen." : ""}
              </p>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
