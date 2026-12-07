"use client";

import type * as Leaflet from "leaflet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dec, num } from "@/lib/format";
import { asset } from "@/lib/paths";
import { MapFrame, type MapExportConfig, type MapHandle } from "../maps/map-frame";
import { KITA_POINT, KitaNamesToggle, createKitaMarkers, kitaFeature, kitaPoint, kitaPopup, kitas, useKitaNames, type KitaMarkers } from "./shared";

/** [Breite, Länge, U2-Plätze, Ü2-Plätze, erreichbare Kitas, Quote U2, Quote Ü2, Quote gesamt] */
type Cell = [number, number, number, number, number, number, number, number];
type GridData = {
  cells: Cell[];
  gridMeters: number;
  minutes: number;
  mode: string;
  quoteMethod: string;
  sourceFacilities: number;
  calculatedAt: string;
  population?: {
    currentPopulationDate?: string;
    currentPopulationSource?: string;
    sourceGridDate?: string;
    sourceGridPublisher?: string;
    targetPopulation?: number;
  };
};
type Metric = "u2" | "ue2" | "total";
type Scale = "absolute" | "quote";
type HeatClass = { max: number; label: string; colour: string };

const METRIC_LABEL: Record<Metric, string> = { u2: "U2", ue2: "Ü2", total: "Alle Plätze" };

/** Helle bis dunkle Stufen einer Farbe: mehr erreichbare Plätze = dunkler. Null bleibt grau. */
const ZERO_COLOUR = "#b9bcb6";
const STEPS = ["#efe6bf", "#c9dcb6", "#93c4ab", "#559f98", "#22727e", "#0a3f4a"];

const ABSOLUTE_LIMITS: Record<Metric, number[]> = {
  u2: [25, 75, 150, 300, 500],
  ue2: [100, 300, 600, 1200, 2500],
  total: [100, 300, 600, 1200, 2500],
};

function cellValue(cell: Cell, metric: Metric, scale: Scale) {
  if (scale === "absolute") return metric === "u2" ? cell[2] : metric === "ue2" ? cell[3] : cell[2] + cell[3];
  return metric === "u2" ? cell[5] : metric === "ue2" ? cell[6] : cell[7];
}

function buildClasses(cells: Cell[], metric: Metric, scale: Scale): HeatClass[] {
  const unit = scale === "absolute" ? "Plätze" : "je 1.000";
  const show = scale === "absolute" ? num : dec;
  let limits = ABSOLUTE_LIMITS[metric];
  if (scale === "quote") {
    // Sechs gleich stark besetzte Klassen über alle Zellen mit erreichbaren Plätzen
    const values = cells.map((cell) => cellValue(cell, metric, scale)).filter((value) => value > 0).sort((a, b) => a - b);
    limits = [1, 2, 3, 4, 5]
      .map((step) => Math.round(values[Math.min(values.length - 1, Math.floor((values.length * step) / 6))] * 10) / 10)
      .filter((limit, index, all) => Number.isFinite(limit) && limit > 0 && all.indexOf(limit) === index);
  }
  const classes: HeatClass[] = [{ max: 0, label: scale === "absolute" ? "keine Plätze" : "0 je 1.000", colour: ZERO_COLOUR }];
  limits.forEach((limit, index) => {
    const previous = limits[index - 1];
    const from = scale === "absolute"
      ? `${show(index === 0 ? 1 : previous + 1)} – `
      : index === 0 ? "bis " : `${show(previous)} – `;
    classes.push({ max: limit, label: `${from}${show(limit)} ${unit}`, colour: STEPS[index] });
  });
  const last = limits[limits.length - 1] ?? 0;
  classes.push({ max: Number.POSITIVE_INFINITY, label: `über ${show(last)} ${unit}`, colour: STEPS[Math.min(limits.length, STEPS.length - 1)] });
  return classes;
}

const classOf = (classes: HeatClass[], value: number) => classes.find((item) => value <= item.max) ?? classes[classes.length - 1];

function germanDate(value: string | undefined) {
  if (!value) return "";
  const date = new Date(value.replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" });
}

let gridPromise: Promise<GridData> | null = null;
function loadGrid() {
  gridPromise ??= fetch(asset("/data/transit-heatmap.json"))
    .then((response) => {
      if (!response.ok) throw new Error("Rasterdaten fehlen");
      return response.json() as Promise<GridData>;
    })
    .catch((error) => { gridPromise = null; throw error; });
  return gridPromise;
}

export function TransitGrid() {
  const handleRef = useRef<MapHandle | null>(null);
  const rectangles = useRef<Leaflet.Rectangle[]>([]);
  const outline = useRef<Leaflet.Rectangle | null>(null);
  const markersRef = useRef<KitaMarkers | null>(null);
  const cellAt = useRef<(lat: number, lng: number) => number>(() => -1);
  const pinned = useRef(false);

  const [mapReady, setMapReady] = useState(false);
  const [grid, setGrid] = useState<GridData | null>(null);
  const [failed, setFailed] = useState(false);
  const [metric, setMetric] = useState<Metric>("total");
  const [scale, setScale] = useState<Scale>("absolute");
  const [focus, setFocus] = useState<{ index: number; pinned: boolean } | null>(null);
  const [showKitas, setShowKitas] = useState(false);
  const focusIndex = useRef(-1);
  focusIndex.current = focus?.index ?? -1;

  useEffect(() => {
    let cancelled = false;
    loadGrid().then((data) => { if (!cancelled) setGrid(data); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  const classes = useMemo(() => (grid ? buildClasses(grid.cells, metric, scale) : []), [grid, metric, scale]);
  const counts = useMemo(() => {
    if (!grid) return [];
    const result = classes.map(() => 0);
    for (const cell of grid.cells) result[classes.indexOf(classOf(classes, cellValue(cell, metric, scale)))] += 1;
    return result;
  }, [grid, classes, metric, scale]);
  const emptyCells = useMemo(() => grid?.cells.filter((cell) => cell[4] === 0).length ?? 0, [grid]);

  // ---- Zellen einmal anlegen (eine Zeichenfläche statt tausender Einzelelemente)
  useEffect(() => {
    const handle = handleRef.current;
    if (!mapReady || !handle || !grid) return;
    const { L, map } = handle;
    const renderer = L.canvas({ pane: "areas", padding: 0.4 });
    const group = L.layerGroup().addTo(map);
    const latHalf = grid.gridMeters / 111_320 / 2;
    const lngHalf = (lat: number) => grid.gridMeters / (111_320 * Math.cos((lat * Math.PI) / 180)) / 2;
    const boundsOf = (cell: Cell): Leaflet.LatLngBoundsExpression => [
      [cell[0] - latHalf, cell[1] - lngHalf(cell[0])],
      [cell[0] + latHalf, cell[1] + lngHalf(cell[0])],
    ];

    rectangles.current = grid.cells.map((cell) => L.rectangle(boundsOf(cell), { renderer, interactive: false, stroke: false, fillOpacity: 0.8 }).addTo(group));
    outline.current = L.rectangle(boundsOf(grid.cells[0]), { pane: "boundaries", interactive: false, color: "#15181b", weight: 2.5, fill: false, opacity: 0 }).addTo(group);

    // Zellen zeilenweise ablegen, damit die Zelle unter dem Zeiger ohne Durchsuchen aller Zellen gefunden wird
    const lat0 = Math.min(...grid.cells.map((cell) => cell[0]));
    const step = latHalf * 2;
    const rows = new Map<number, number[]>();
    grid.cells.forEach((cell, index) => {
      const row = Math.round((cell[0] - lat0) / step);
      const list = rows.get(row);
      if (list) list.push(index); else rows.set(row, [index]);
    });
    cellAt.current = (lat, lng) => {
      const row = Math.round((lat - lat0) / step);
      for (const candidate of [row, row - 1, row + 1]) {
        for (const index of rows.get(candidate) ?? []) {
          const cell = grid.cells[index];
          if (Math.abs(cell[0] - lat) <= latHalf && Math.abs(cell[1] - lng) <= lngHalf(cell[0])) return index;
        }
      }
      return -1;
    };

    const show = (index: number, pin: boolean) => {
      if (index < 0) {
        outline.current?.setStyle({ opacity: 0 });
        setFocus(null);
        return;
      }
      outline.current?.setBounds(boundsOf(grid.cells[index]));
      outline.current?.setStyle({ opacity: 1 });
      setFocus((current) => (current?.index === index && current.pinned === pin ? current : { index, pinned: pin }));
    };
    const onMove = (event: Leaflet.LeafletMouseEvent) => { if (!pinned.current) show(cellAt.current(event.latlng.lat, event.latlng.lng), false); };
    const onOut = () => { if (!pinned.current) show(-1, false); };
    // Antippen hält eine Zelle fest (für Bildschirme ohne Mauszeiger); ein zweiter Klick daneben löst sie wieder.
    const onClick = (event: Leaflet.LeafletMouseEvent) => {
      const index = cellAt.current(event.latlng.lat, event.latlng.lng);
      pinned.current = index >= 0 && !(pinned.current && focusIndex.current === index);
      show(pinned.current ? index : -1, pinned.current);
    };
    map.on("mousemove", onMove);
    map.on("mouseout", onOut);
    map.on("click", onClick);

    return () => {
      map.off("mousemove", onMove);
      map.off("mouseout", onOut);
      map.off("click", onClick);
      group.remove();
      renderer.remove();
      rectangles.current = [];
      outline.current = null;
      cellAt.current = () => -1;
    };
  }, [mapReady, grid]);

  // ---- Einfärben nach gewählter Kennzahl
  useEffect(() => {
    if (!grid || !rectangles.current.length) return;
    grid.cells.forEach((cell, index) => {
      const value = cellValue(cell, metric, scale);
      rectangles.current[index]?.setStyle({ fillColor: classOf(classes, value).colour, fillOpacity: value > 0 ? 0.8 : 0.3 });
    });
  }, [mapReady, grid, classes, metric, scale]);

  // ---- Kita-Standorte ein- und ausblenden
  useEffect(() => {
    const handle = handleRef.current;
    if (!mapReady || !handle || !showKitas) return;
    markersRef.current = createKitaMarkers(handle, { popup: (kita) => kitaPopup(kita) });
    markersRef.current.setNames(namesRef.current);
    return () => { markersRef.current?.remove(); markersRef.current = null; };
  }, [mapReady, showKitas]);

  // ---- Namen der Kitas (hier nur auf ausdrücklichen Wunsch – das Raster soll lesbar bleiben)
  const [names, setNames] = useKitaNames(false);
  const namesRef = useRef(names);
  namesRef.current = names;
  useEffect(() => { markersRef.current?.setNames(names); }, [names]);

  const onReady = useCallback((handle: MapHandle) => {
    handleRef.current = handle;
    setMapReady(true);
    return () => { handleRef.current = null; };
  }, []);

  // ---- Export (Bild, Word, GeoJSON über die Karte)
  const exportsConfig: MapExportConfig = {
    fileName: `Erreichbarkeitsraster-${metric === "total" ? "alle" : METRIC_LABEL[metric]}-${scale === "absolute" ? "Plaetze" : "je-1000-Einwohner"}`,
    title: "Erreichbare Kita-Plätze im Raster",
    subtitle: grid ? `${METRIC_LABEL[metric]} · ${scale === "absolute" ? "Anzahl Plätze" : "je 1.000 Einwohner"} · ${grid.minutes} Minuten mit Bus und Bahn · ${num(grid.gridMeters)}-Meter-Raster` : undefined,
    features: () => {
      if (!grid) return [];
      const latHalf = grid.gridMeters / 111_320 / 2;
      const round = (value: number) => Math.round(value * 1e6) / 1e6;
      const features: GeoJSON.Feature[] = grid.cells.map((item) => {
        const lngHalf = grid.gridMeters / (111_320 * Math.cos((item[0] * Math.PI) / 180)) / 2;
        const [south, north, west, east] = [round(item[0] - latHalf), round(item[0] + latHalf), round(item[1] - lngHalf), round(item[1] + lngHalf)];
        return {
          type: "Feature",
          properties: {
            ebene: "Erreichbarkeitsraster", u2_plaetze: item[2], ue2_plaetze: item[3], plaetze: item[2] + item[3], kitas: item[4],
            u2_je_1000: item[5], ue2_je_1000: item[6], plaetze_je_1000: item[7], stufe: classOf(classes, cellValue(item, metric, scale)).label,
          },
          geometry: { type: "Polygon", coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] },
        };
      });
      if (showKitas) features.push(...kitas.map((kita) => kitaFeature(kita)));
      return features;
    },
    tables: () => (grid ? [{
      title: scale === "absolute" ? "Stufen: erreichbare Plätze" : "Stufen: Plätze je 1.000 Einwohner",
      columns: ["Stufe", "Quadrate", "Anteil"],
      widths: [3, 1.2, 1.2],
      alignRight: [1, 2],
      rows: [
        ...classes.map((item, index) => [item.label, counts[index] ?? 0, `${dec(((counts[index] ?? 0) / grid.cells.length) * 100)} %`]),
        ["Summe", grid.cells.length, "100,0 %"],
      ],
      totalRow: true,
    }] : []),
    notes: () => (grid ? [
      `Raster: ${num(grid.gridMeters)} × ${num(grid.gridMeters)} Meter; je Quadratmitte die in ${grid.minutes} Minuten mit Bus und Bahn erreichbare Fläche (Näherung aus Linien- und Wegenetz, nicht fahrplangenau). Vorab berechnet am ${germanDate(grid.calculatedAt)} für ${num(grid.sourceFacilities)} Kita-Standorte.`,
      ...(scale === "quote" ? ["Je 1.000 Einwohner: Zwei-Schritt-Einzugsbereichsverfahren (2SFCA) mit Bevölkerung aus dem Zensus-Gitter, hochgerechnet auf das Mainzer Melderegister."] : []),
      "Die Karte ist eine Planungshilfe und sagt nichts über freie Plätze.",
    ] : []),
    points: () => (showKitas ? kitas.map((kita) => kitaPoint(kita, KITA_POINT.normal)) : []),
    legend: () => (showKitas ? [{ colour: KITA_POINT.normal, label: "Kita" }] : []),
  };

  const cell = grid && focus ? grid.cells[focus.index] : null;
  const unit = scale === "absolute" ? "Plätze" : "Plätze je 1.000 Einwohner";
  const heading = scale === "absolute"
    ? `${metric === "total" ? "Kita-Plätze" : `${METRIC_LABEL[metric]}-Plätze`} in ${grid?.minutes ?? 15} Minuten mit Bus und Bahn`
    : `${metric === "total" ? "Kita-Plätze" : `${METRIC_LABEL[metric]}-Plätze`} je 1.000 Einwohner im Umkreis`;

  return (
    <div className="reach-work">
      <div className="panel panel-pad reach-form">
        <div>
          <h2>Wo liegen viele Kita-Plätze in Reichweite?</h2>
          <p>
            Jedes Quadrat steht für {grid ? num(grid.gridMeters) : "200"} × {grid ? num(grid.gridMeters) : "200"} Meter. Es zeigt, wie viele Kita-Plätze
            von seiner Mitte aus in {grid?.minutes ?? 15} Minuten mit Bus und Bahn erreichbar sind.
          </p>
        </div>
        <div className="field">
          <span>Darstellung</span>
          <div aria-label="Darstellung" className="seg seg-block" role="group">
            <button aria-pressed={scale === "absolute"} onClick={() => setScale("absolute")} type="button">Anzahl Plätze</button>
            <button aria-pressed={scale === "quote"} onClick={() => setScale("quote")} type="button">Je 1.000 Einwohner</button>
          </div>
          {scale === "quote" && <small>Setzt die erreichbaren Plätze ins Verhältnis zu den Menschen, die im selben Umkreis wohnen und sie mitnutzen.</small>}
        </div>
        <div className="field">
          <span>Altersgruppe</span>
          <div aria-label="Altersgruppe" className="seg seg-block" role="group">
            {(["u2", "ue2", "total"] as const).map((key) => (
              <button aria-pressed={metric === key} key={key} onClick={() => setMetric(key)} type="button">{METRIC_LABEL[key]}</button>
            ))}
          </div>
        </div>
        <label className="reach-check">
          <input checked={showKitas} onChange={(event) => setShowKitas(event.target.checked)} type="checkbox" />
          Kita-Standorte einblenden
        </label>
        {showKitas && <KitaNamesToggle className="reach-check" onChange={setNames} value={names} />}
      </div>

      <div className="reach-map">
        <MapFrame
          ariaLabel="Karte: erreichbare Kita-Plätze im 200-Meter-Raster"
          bottomLeft={grid && (
            <div className="map-card reach-cell" data-empty={!cell}>
              {cell ? (
                <>
                  <strong>{scale === "absolute" ? num(cellValue(cell, metric, scale)) : dec(cellValue(cell, metric, scale))} {unit}</strong>
                  <span>
                    {num(cell[4])} {cell[4] === 1 ? "Kita" : "Kitas"} erreichbar · U2 {num(cell[2])} · Ü2 {num(cell[3])}
                    {scale === "absolute" ? ` · ${dec(cell[7])} je 1.000 Einw.` : ` · ${num(cell[2] + cell[3])} Plätze`}
                  </span>
                  {focus?.pinned && <span>Festgehalten – erneut antippen löst die Auswahl.</span>}
                </>
              ) : <span data-export-hide>Mit dem Zeiger über ein Quadrat fahren oder es antippen.</span>}
              <small className="reach-cell-caption">{heading}</small>
              <div aria-hidden="true" className="reach-cell-scale">
                <small>wenig</small>
                {classes.slice(1).map((item) => <i key={item.label} style={{ background: item.colour }} title={item.label} />)}
                <small>viel</small>
              </div>
            </div>
          )}
          defaultLayers={["districts"]}
          exports={exportsConfig}
          onReady={onReady}
          panelExtra={(
            <>
              <label className="reach-panel-check">
                <input checked={showKitas} onChange={(event) => setShowKitas(event.target.checked)} type="checkbox" />
                <i />
                <span>Kita-Standorte</span>
              </label>
              <KitaNamesToggle className="reach-panel-check" disabled={!showKitas} onChange={setNames} value={names} />
            </>
          )}
          topLeft={!grid && !failed ? <div className="map-card reach-busy" role="status">Raster wird geladen …</div> : undefined}
        />
      </div>

      <div className="reach-result">
        {failed && <div className="note error" role="alert"><div>Die Rasterdaten konnten nicht geladen werden. Bitte die Seite neu laden.</div></div>}

        {grid && (
          <section className="panel reach-hits">
            <header className="reach-hits-head">
              <div>
                <h3>{heading}</h3>
                <p>Je dunkler, desto mehr. Graue Quadrate: keine Kita in dieser Zeit erreichbar.</p>
              </div>
            </header>
            <ol className="reach-scale">
              {classes.map((item, index) => (
                <li key={item.label}>
                  <i style={{ background: item.colour, opacity: index === 0 ? 0.55 : 1 }} />
                  <span>{item.label}</span>
                  <b>{num(counts[index] ?? 0)}</b>
                </li>
              ))}
            </ol>
            <p className="reach-small">
              Rechts steht die Zahl der Quadrate je Stufe. Insgesamt {num(grid.cells.length)} Quadrate im Stadtgebiet, davon {num(emptyCells)} ohne
              erreichbare Kita.{scale === "quote" ? " Die Stufen sind so gewählt, dass in jeder etwa gleich viele Quadrate liegen." : ""}
            </p>
          </section>
        )}

        {grid && (
          <details className="panel reach-more" open>
            <summary>So ist das Raster berechnet</summary>
            <div>
              <p>
                Vorab berechnet am {germanDate(grid.calculatedAt)} für {num(grid.sourceFacilities)} Kita-Standorte; im Browser wird nichts neu gerechnet.
                Für jede Quadratmitte wurde die Fläche ermittelt, die in {grid.minutes} Minuten mit Bus und Bahn erreichbar ist –
                als Näherung aus Linien- und Wegenetz, nicht fahrplangenau. Gezählt sind die Plätze aller Kitas in dieser Fläche
                (U2 und Ü2, jeweils 7 und 9 Stunden).
              </p>
              <p>
                „Je 1.000 Einwohner“ teilt die Plätze jeder Kita auf alle Menschen auf, die sie in {grid.minutes} Minuten erreichen, und zählt
                für jedes Quadrat zusammen, was davon bei ihm ankommt (Zwei-Schritt-Einzugsbereichsverfahren, 2SFCA).
                Bevölkerung: Zensus {grid.population?.sourceGridDate?.slice(0, 4) ?? "2022"} im 100-Meter-Gitter
                ({grid.population?.sourceGridPublisher ?? "Statistische Ämter des Bundes und der Länder"}), je Stadtteil hochgerechnet auf den
                Stand des Mainzer Melderegisters vom {germanDate(grid.population?.currentPopulationDate)}
                {grid.population?.targetPopulation ? ` (${num(grid.population.targetPopulation)} Einwohner mit Hauptwohnsitz)` : ""}.
              </p>
              <p>Die Karte ist eine Planungshilfe. Sie ersetzt keine Fahrplanauskunft und sagt nichts über freie Plätze.</p>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
