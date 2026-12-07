"use client";

import type * as Leaflet from "leaflet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mapLimited, type Isoline, type TravelMode } from "@/lib/api";
import { insideMainzBox, pointInCollection } from "@/lib/geo";
import { num } from "@/lib/format";
import { BASE_PATH } from "@/lib/paths";
import { escapeHtml, primarySchools, shortSchoolName, type School } from "@/lib/schools";
import { ExcelExportButton } from "../excel-export";
import { Icon } from "../icons";
import { MapFrame, type MapHandle } from "../maps/map-frame";
import {
  AREA_STYLE, BusyCard, MODE_LABEL, MODE_PHRASE, MinutesPicker, ModeSwitch, NOT_CONFIGURED, OUTSIDE_MAINZ, ProblemNote,
  TRANSIT_NOTE, airDistance, createKitaMarkers, createPointMarker, distanceLabel, kitaPopup, kitas, pointLabel,
  problemFrom, routing, validMinutes, type Kita, type KitaMarkers,
} from "./shared";
import { AddressField, type AddressPick } from "./suggest-field";

type Origin = AddressPick;
type Hit = Kita & { distance: number | null; from: string[] };
type Area = { collection: Isoline; school?: School; colour?: string };
type Result = {
  kind: "address" | "schools";
  label: string;
  minutes: number;
  mode: TravelMode;
  approximated: boolean;
  hits: Hit[];
  /** Grundschulen, für die keine Fläche berechnet werden konnte */
  failed: string[];
  failReason: string;
  analysed: number;
};

const schoolColour = (index: number) => `hsl(${Math.round((index * 137.508) % 360)} 58% 40%)`;

export function AddressSearch() {
  const handleRef = useRef<MapHandle | null>(null);
  const markersRef = useRef<KitaMarkers | null>(null);
  const originMarker = useRef<Leaflet.Marker | null>(null);
  const areaLayer = useRef<Leaflet.LayerGroup | null>(null);
  const popupClosedAt = useRef(0);
  const run = useRef(0);
  const originRef = useRef<Origin | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [text, setText] = useState("");
  const [origin, setOriginState] = useState<Origin | null>(null);
  const [minutes, setMinutes] = useState(15);
  const [mode, setMode] = useState<TravelMode>("walk");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [others, setOthers] = useState<"pale" | "hidden">("pale");

  const setOrigin = (next: Origin | null) => { originRef.current = next; setOriginState(next); };
  const minutesRef = useRef(minutes);
  minutesRef.current = minutes;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const pickRef = useRef<(point: { lat: number; lng: number }) => Promise<void>>(async () => undefined);

  // ---- Karte
  const clearAreas = () => areaLayer.current?.clearLayers();

  const drawAreas = useCallback((areas: Area[]) => {
    const handle = handleRef.current;
    if (!handle || !areaLayer.current) return;
    const { L, map } = handle;
    areaLayer.current.clearLayers();
    map.closePopup();
    const bounds = L.latLngBounds([]);
    for (const area of areas) {
      const layer = L.geoJSON(area.collection, {
        pane: "areas",
        style: area.colour
          ? { color: area.colour, weight: 1.6, opacity: 0.9, fillColor: area.colour, fillOpacity: 0.1 }
          : AREA_STYLE,
        interactive: Boolean(area.school),
      }).addTo(areaLayer.current);
      if (area.school) {
        layer.bindTooltip(escapeHtml(shortSchoolName(area.school.name)), { sticky: true });
        L.marker([area.school.lat, area.school.lng], {
          alt: area.school.officialName,
          icon: L.divIcon({ className: "map-school map-school-primary", html: "<span>G</span>", iconSize: [20, 20], iconAnchor: [10, 10], popupAnchor: [0, -10] }),
        })
          .bindPopup(`<div class="map-popup"><strong>${escapeHtml(area.school.officialName)}</strong><span>Startpunkt mit eigener Erreichbarkeitsfläche</span><p>${escapeHtml(area.school.address)}</p></div>`)
          .addTo(areaLayer.current);
      }
      const layerBounds = layer.getBounds();
      if (layerBounds.isValid()) bounds.extend(layerBounds);
    }
    if (bounds.isValid()) map.flyToBounds(bounds, { padding: [28, 28], maxZoom: 16, duration: 0.7 });
  }, []);

  const removeOriginMarker = () => { originMarker.current?.remove(); originMarker.current = null; };

  // ---- Berechnung
  const calculate = useCallback(async (from: Origin, forMinutes: number, forMode: TravelMode) => {
    if (!validMinutes(forMinutes)) return;
    const current = ++run.current;
    setProblem(null);
    setBusy("Erreichbarkeitsfläche wird berechnet …");
    try {
      const area = await routing.isoline(from, forMinutes, forMode);
      if (current !== run.current) return;
      const hits = kitas
        .filter((kita) => pointInCollection([kita.lng, kita.lat], area))
        .map((kita) => ({ ...kita, distance: airDistance(from, kita), from: [] as string[] }))
        .sort((first, second) => (first.distance ?? 0) - (second.distance ?? 0));
      setResult({
        kind: "address",
        label: from.school ?? from.label,
        minutes: forMinutes,
        mode: forMode,
        approximated: area.modeUsed === "approximated_transit",
        hits,
        failed: [],
        failReason: "",
        analysed: 1,
      });
      drawAreas([{ collection: area }]);
    } catch (caught) {
      if (current !== run.current) return;
      setResult(null);
      clearAreas();
      setProblem(problemFrom(caught, "Die Erreichbarkeitsfläche konnte nicht berechnet werden."));
    } finally {
      if (current === run.current) setBusy(null);
    }
  }, [drawAreas]);

  /** Punkt aus der Karte (Klick oder verschobene Markierung): Markierung sofort, Adresse nachladen, dann rechnen. */
  const pickMapPoint = useCallback(async (point: { lat: number; lng: number }) => {
    if (!insideMainzBox(point.lat, point.lng)) {
      setProblem(OUTSIDE_MAINZ);
      const previous = originRef.current;
      if (previous) originMarker.current?.setLatLng([previous.lat, previous.lng]);
      return;
    }
    const handle = handleRef.current;
    if (!handle) return;
    if (originMarker.current) originMarker.current.setLatLng([point.lat, point.lng]);
    else originMarker.current = createPointMarker(handle, point, "origin", (moved) => void pickRef.current(moved));

    const current = ++run.current;
    const provisional: Origin = { ...point, label: pointLabel(point) };
    setOrigin(provisional);
    setText(provisional.label);
    setProblem(null);
    setBusy("Adresse wird ermittelt …");
    let label = provisional.label;
    try {
      const place = await routing.reverse(point.lat, point.lng);
      if (current !== run.current) return;
      if (place.formatted) label = place.formatted;
    } catch (caught) {
      if (current !== run.current) return;
      if (problemFrom(caught, "") === NOT_CONFIGURED) {
        setResult(null);
        clearAreas();
        setProblem(NOT_CONFIGURED);
        setBusy(null);
        return;
      }
      // Adresse nicht ermittelbar: mit dem Kartenpunkt weiterrechnen.
    }
    const resolved: Origin = { ...point, label };
    setOrigin(resolved);
    setText(label);
    await calculate(resolved, minutesRef.current, modeRef.current);
  }, [calculate]);

  pickRef.current = pickMapPoint;

  function applyAddress(pick: Origin) {
    const handle = handleRef.current;
    setOrigin(pick);
    setText(pick.label);
    if (handle) {
      if (originMarker.current) originMarker.current.setLatLng([pick.lat, pick.lng]);
      else originMarker.current = createPointMarker(handle, pick, "origin", (moved) => void pickRef.current(moved));
    }
    void calculate(pick, minutes, mode);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const query = text.trim();
    if (!validMinutes(minutes)) return;
    if (!query) {
      setProblem("Bitte eine Adresse eingeben oder den Startpunkt in der Karte anklicken.");
      return;
    }
    if (origin && origin.label === query) {
      void calculate(origin, minutes, mode);
      return;
    }
    const current = ++run.current;
    setProblem(null);
    setBusy("Adresse wird gesucht …");
    try {
      const place = await routing.geocode(query);
      if (current !== run.current) return;
      if (!insideMainzBox(place.lat, place.lng)) {
        setProblem(OUTSIDE_MAINZ);
        setBusy(null);
        return;
      }
      applyAddress({ lat: place.lat, lng: place.lng, label: place.formatted || query });
    } catch (caught) {
      if (current !== run.current) return;
      setResult(null);
      clearAreas();
      setProblem(problemFrom(caught, "Die Adresse konnte nicht gesucht werden."));
      setBusy(null);
    }
  }

  /** Zusatzauswertung: jede Grundschule als eigener Startpunkt. */
  async function analyseSchools() {
    if (!validMinutes(minutes)) return;
    const current = ++run.current;
    const forMinutes = minutes;
    const forMode = mode;
    const total = primarySchools.length;
    setProblem(null);
    setBusy(`Grundschulen: 0 von ${total} berechnet …`);
    try {
      // Die erste Abfrage zeigt, ob die Wegberechnung überhaupt eingerichtet ist.
      await routing.isoline(primarySchools[0], forMinutes, forMode);
    } catch (caught) {
      if (current !== run.current) return;
      if (problemFrom(caught, "") === NOT_CONFIGURED) {
        setProblem(NOT_CONFIGURED);
        setBusy(null);
        return;
      }
    }
    const settled = await mapLimited(
      primarySchools,
      3,
      (school) => routing.isoline(school, forMinutes, forMode),
      (done) => { if (current === run.current) setBusy(`Grundschulen: ${done} von ${total} berechnet …`); },
    );
    if (current !== run.current) return;

    const areas: Area[] = [];
    const failed: string[] = [];
    let failReason = "";
    settled.forEach((outcome, index) => {
      if (outcome.status === "fulfilled") areas.push({ collection: outcome.value, school: primarySchools[index], colour: schoolColour(index) });
      else {
        failed.push(shortSchoolName(primarySchools[index].name));
        failReason ||= problemFrom(outcome.reason, "");
      }
    });
    setBusy(null);
    if (!areas.length) {
      setProblem(failReason && failReason !== NOT_CONFIGURED ? failReason : "Für keine Grundschule konnte eine Fläche berechnet werden.");
      return;
    }
    const hits = kitas
      .map((kita) => ({
        ...kita,
        distance: null,
        from: areas.filter((area) => pointInCollection([kita.lng, kita.lat], area.collection)).map((area) => area.school!.officialName),
      }))
      .filter((hit) => hit.from.length > 0);
    removeOriginMarker();
    setOrigin(null);
    setText("");
    setResult({
      kind: "schools",
      label: "alle Grundschulen",
      minutes: forMinutes,
      mode: forMode,
      approximated: areas.some((area) => area.collection.modeUsed === "approximated_transit"),
      hits,
      failed,
      failReason,
      analysed: areas.length,
    });
    drawAreas(areas);
  }

  function reset() {
    run.current += 1;
    removeOriginMarker();
    clearAreas();
    setOrigin(null);
    setText("");
    setResult(null);
    setProblem(null);
    setBusy(null);
    handleRef.current?.map.closePopup();
  }

  // Zeit oder Verkehrsmittel geändert: für einen gesetzten Startpunkt gleich neu rechnen.
  const hasAddressResult = result?.kind === "address" || problem !== null;
  useEffect(() => {
    const from = originRef.current;
    if (!from || !hasAddressResult || !validMinutes(minutes)) return;
    if (result?.kind === "address" && result.minutes === minutes && result.mode === mode) return;
    const timer = window.setTimeout(() => void calculate(from, minutes, mode), 380);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minutes, mode]);

  // Kita-Punkte einfärben
  const hitKeys = useMemo(() => new Set(result?.hits.map((hit) => hit.key)), [result]);
  useEffect(() => {
    if (!mapReady) return;
    markersRef.current?.setStates((kita) => {
      if (!result) return "normal";
      if (hitKeys.has(kita.key)) return "reached";
      return others === "pale" ? "dimmed" : "hidden";
    });
  }, [mapReady, result, hitKeys, others]);

  const onReady = useCallback((handle: MapHandle) => {
    handleRef.current = handle;
    areaLayer.current = handle.L.layerGroup().addTo(handle.map);
    markersRef.current = createKitaMarkers(handle, {
      popup: (kita) => kitaPopup(kita, `<a href="${BASE_PATH}/erreichbarkeit/?ansicht=kita&amp;kita=${encodeURIComponent(kita.key)}">Rund um diese Kita</a>`),
    });
    handle.map.on("popupclose", () => { popupClosedAt.current = performance.now(); });
    setMapReady(true);
    return () => {
      markersRef.current?.remove();
      markersRef.current = null;
      areaLayer.current = null;
      originMarker.current = null;
      handleRef.current = null;
    };
  }, []);

  const onMapClick = useCallback((point: { lat: number; lng: number }) => {
    // Ein Klick, der nur ein offenes Kita-Fenster schließt, setzt keinen neuen Startpunkt.
    if (performance.now() - popupClosedAt.current < 120) return;
    void pickRef.current(point);
  }, []);

  const totals = useMemo(() => ({
    u2: result?.hits.reduce((sum, hit) => sum + hit.u2, 0) ?? 0,
    ue2: result?.hits.reduce((sum, hit) => sum + hit.ue2, 0) ?? 0,
  }), [result]);
  const stale = result?.kind === "schools" && (result.minutes !== minutes || result.mode !== mode);

  return (
    <div className="reach-work">
      <form className="panel panel-pad reach-form" onSubmit={(event) => void submit(event)}>
        <div>
          <h2>Welche Kitas sind von hier erreichbar?</h2>
          <p>Adresse eintippen – oder einfach den Startpunkt in der Karte anklicken.</p>
        </div>
        <AddressField
          busy={busy === "Adresse wird ermittelt …" || busy === "Adresse wird gesucht …"}
          hint={origin?.school ? `Startpunkt: ${origin.school}` : undefined}
          label="Startadresse"
          onChange={setText}
          onPick={applyAddress}
          value={text}
        />
        <MinutesPicker id="reach-address-minutes" onChange={setMinutes} value={minutes} />
        <ModeSwitch onChange={setMode} value={mode} />
        <div className="reach-actions">
          <button className={`btn btn-primary btn-block${busy ? " btn-busy" : ""}`} disabled={Boolean(busy) || !validMinutes(minutes)} type="submit">
            Erreichbare Kitas zeigen
          </button>
          {(origin || result) && (
            <button className="btn btn-quiet" onClick={reset} title="Startpunkt und Ergebnis entfernen" type="button"><Icon name="reset" />Zurücksetzen</button>
          )}
        </div>
      </form>

      <div className="reach-map">
        <MapFrame
          ariaLabel="Karte: Startpunkt wählen und erreichbare Kitas ansehen"
          bottomLeft={(
            <div className="map-card map-legend">
              {result ? (
                <>
                  <span><i style={{ background: "#0f5b68" }} />erreichbar</span>
                  {others === "pale" && <span><i style={{ background: "#b4b8bc" }} />übrige Kitas</span>}
                  {result.kind === "address"
                    ? <span><i className="area" style={{ background: "rgb(15 91 104 / 0.3)", outline: "1.5px solid #0f5b68" }} />{result.minutes} Min. {MODE_PHRASE[result.mode]}</span>
                    : <span><i className="square" style={{ background: "#15181b" }} />Grundschule mit eigener Fläche</span>}
                </>
              ) : <span><i style={{ background: "#15181b" }} />Kita</span>}
              {origin && <span><i style={{ background: "#b3121c" }} />Startpunkt</span>}
            </div>
          )}
          crosshair
          onMapClick={onMapClick}
          onReady={onReady}
          topLeft={busy
            ? <BusyCard>{busy}</BusyCard>
            : <div className="map-card reach-tip">{origin ? "Markierung ziehen oder neu klicken, um den Startpunkt zu ändern." : "In die Karte klicken, um den Startpunkt zu setzen."}</div>}
        />
      </div>

      <div className="reach-result">
        <ProblemNote problem={problem} />

        {result && (
          <section aria-live="polite" className="panel reach-hits">
            <header className="reach-hits-head">
              <div>
                <h3>{num(result.hits.length)} {result.hits.length === 1 ? "Kita" : "Kitas"} in {result.minutes} Minuten {MODE_PHRASE[result.mode]}</h3>
                <p>{result.kind === "address" ? `ab ${result.label}` : `ab mindestens einer von ${result.analysed} Grundschulen`}</p>
              </div>
              <dl className="reach-totals">
                <div><dt>Kitas</dt><dd>{num(result.hits.length)}</dd></div>
                <div><dt>U2-Plätze</dt><dd>{num(totals.u2)}</dd></div>
                <div><dt>Ü2-Plätze</dt><dd>{num(totals.ue2)}</dd></div>
              </dl>
            </header>

            {stale && (
              <p className="reach-stale">
                Zeit oder Verkehrsmittel wurden geändert.{" "}
                <button className="linkish" onClick={() => void analyseSchools()} type="button">Grundschulen neu berechnen</button>
              </p>
            )}
            {result.failed.length > 0 && (
              <p className="reach-stale">
                Für {result.failed.length} {result.failed.length === 1 ? "Grundschule" : "Grundschulen"} gab es keine Fläche ({result.failed.join(", ")}).
                {result.failReason && result.failReason !== NOT_CONFIGURED ? ` ${result.failReason}` : ""}
              </p>
            )}

            {result.hits.length > 0 ? (
              <ol className="reach-list">
                {result.hits.map((hit) => (
                  <li key={hit.key}>
                    <button onClick={() => markersRef.current?.focus(hit.key)} title="In der Karte zeigen" type="button">
                      <span>
                        <strong>{hit.name}</strong>
                        <small>{hit.district} · {hit.operator}</small>
                        <small>U2 {num(hit.u2)} · Ü2 {num(hit.ue2)} Plätze</small>
                      </span>
                      {hit.distance != null
                        ? <b title="Luftlinie zum Startpunkt">{distanceLabel(hit.distance)}</b>
                        : <b title={hit.from.join(", ")}>{hit.from.length} {hit.from.length === 1 ? "Schule" : "Schulen"}</b>}
                    </button>
                  </li>
                ))}
              </ol>
            ) : <p className="empty">In der gewählten Zeit liegt keine Kita aus dem Bestand. Mehr Minuten oder ein anderes Verkehrsmittel wählen.</p>}

            <footer className="reach-hits-foot">
              <div aria-label="Übrige Kitas in der Karte" className="seg" role="group">
                <button aria-pressed={others === "pale"} onClick={() => setOthers("pale")} type="button">Übrige blass</button>
                <button aria-pressed={others === "hidden"} onClick={() => setOthers("hidden")} type="button">Nur erreichbare</button>
              </div>
              <ExcelExportButton
                fileName={`Kitas-Erreichbarkeit-${result.label}-${result.minutes}-Minuten`}
                label="Liste als Excel"
                rows={result.hits.map((hit) => ({
                  Kita: hit.name,
                  Stadtteil: hit.district,
                  Adresse: hit.address,
                  Träger: hit.operator,
                  "U2-Plätze": hit.u2,
                  "Ü2-Plätze": hit.ue2,
                  "Plätze gesamt": hit.total,
                  "Erreichbar von": result.kind === "schools" ? hit.from.join(", ") : result.label,
                  ...(hit.distance != null ? { "Luftlinie (m)": Math.round(hit.distance) } : {}),
                  Verkehrsmittel: MODE_LABEL[result.mode],
                  Minuten: result.minutes,
                }))}
                sheetName="Erreichbare Kitas"
                small
              />
            </footer>
            <p className="reach-small">
              Entfernung = Luftlinie. U2/Ü2 = Plätze mit 7 und 9 Stunden zusammen.
              {result.approximated ? ` ${TRANSIT_NOTE}` : ""}
            </p>
          </section>
        )}

        <details className="panel reach-more">
          <summary>Zusatzauswertung: alle Grundschulen als Startpunkte</summary>
          <div>
            <p>
              Berechnet für jede der {primarySchools.length} Mainzer Grundschulen eine eigene Fläche mit der oben gewählten Zeit
              und zeigt, welche Kitas von mindestens einer Schule aus erreichbar sind. Das sind {primarySchools.length} Berechnungen
              und dauert einen Moment.
            </p>
            <button className={`btn${busy?.startsWith("Grundschulen") ? " btn-busy" : ""}`} disabled={Boolean(busy) || !validMinutes(minutes)} onClick={() => void analyseSchools()} type="button">
              Für alle Grundschulen berechnen
            </button>
          </div>
        </details>
      </div>
    </div>
  );
}
