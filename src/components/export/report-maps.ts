/**
 * Kartenbilder für den Bericht: eine unsichtbare Leaflet-Bühne liefert Kartengrund und Grenzen
 * (über `captureMap`), Punkte, Nummern, Namensschilder, Gebietsnamen und Legende werden danach
 * direkt auf die Zeichenfläche gesetzt – so bleiben sie in jeder Größe scharf und gleichmäßig.
 */
import { OPERATOR_COLOURS } from "@/components/maps/facility-map";
import { BASEMAPS } from "@/components/maps/map-frame";
import { type Boundaries, CATCHMENT_LINE, CATCHMENT_LINE_ON_DARK, type CatchmentCollection, loadCatchmentAreas, loadDistrictBoundaries, loadSocialRoomBoundaries } from "@/lib/boundaries";
import { addressFor, dashboard, type Facility, facilityKey } from "@/lib/data";
import { captureMap, type ExportImage, waitForTiles } from "@/lib/export-tools";
import { catchmentColor, catchmentFor, groupSchools, primarySchools, schoolById, schoolLabel, secondarySchools } from "@/lib/schools";
import {
  type Box, dot, drawCredit, drawLegend, font, haloText, INK, layoutNameLabels, type LegendItem, type NameMarker, NEIGHBOUR, numberedDot, overlap, spreadPoints,
  paintFrame, paintLabelBoxes, paintLeaderLines, type Painter, type Point, schoolSign, toImageLabels, VIOLET,
} from "./map-paint";
import type { ReportOptions, ReportPlan, SectionPlan } from "./report-model";

/**
 * Zeichenfläche: 5 Einheiten je Millimeter (A4), darin sind Punkte, Schilder und Legende bemessen.
 * Die Karte selbst steht auf einer um MAP_DENSITY größeren Bühne – so kommen die Kacheln des Kartengrunds
 * fast in ihrer eigenen Auflösung ins Bild, statt auf das Doppelte vergrößert zu werden (das wirkte unscharf).
 * Das fertige Bild hat CAPTURE_SCALE Bildpunkte je Einheit: rund 250 dpi (A3: 220 dpi).
 */
export const STAGE_PX_PER_MM = 5;
const MAP_DENSITY = 1.5;
export const CAPTURE_SCALE = 2;
const JPEG_QUALITY = 0.88;
const LABEL_LIMIT = 60;

const operatorColour = new Map(OPERATOR_COLOURS.map((item) => [item.operator, item.colour]));

type Ring = number[][];

export type MapRenderer = {
  /** `editable`: Namensschilder nicht ins Bild malen, sondern als `labels` mitgeben (für Word-Textfelder) */
  render: (section: SectionPlan, editable?: boolean) => Promise<ExportImage>;
  dispose: () => void;
  source: string;
};

export type MapData = { districts: Boundaries; rooms: Boundaries | null; catchments: CatchmentCollection | null };

/** Lädt die Grenzen, die der Bericht braucht. */
export async function loadMapData(options: ReportOptions): Promise<MapData> {
  const needsRooms = options.grouping === "room" || options.layers.includes("socialRooms");
  const needsCatchments = options.grouping === "catchment" || options.layers.includes("catchments");
  const [districts, rooms, catchments] = await Promise.all([
    loadDistrictBoundaries(),
    needsRooms ? loadSocialRoomBoundaries() : Promise.resolve(null),
    needsCatchments ? loadCatchmentAreas().catch(() => null) : Promise.resolve(null),
  ]);
  return { districts, rooms, catchments };
}

// ---------------------------------------------------------------- Geometrie

function ringArea(ring: Ring) {
  let sum = 0;
  for (let index = 0; index < ring.length - 1; index += 1) sum += ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
  return sum / 2;
}

function insideRing(point: number[], ring: Ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[previous];
    if ((y1 > point[1]) !== (y2 > point[1]) && point[0] < ((x2 - x1) * (point[1] - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

/** Platz für einen Gebietsnamen: Schwerpunkt der größten Teilfläche, notfalls die Mitte der breitesten Stelle. */
function labelPoint(geometry: GeoJSON.Geometry): [number, number] | null {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  if (!polygons.length) return null;
  const outer = polygons.reduce((best, polygon) => (Math.abs(ringArea(polygon[0])) > Math.abs(ringArea(best[0])) ? polygon : best))[0];
  const area = ringArea(outer);
  let x = 0;
  let y = 0;
  for (let index = 0; index < outer.length - 1; index += 1) {
    const cross = outer[index][0] * outer[index + 1][1] - outer[index + 1][0] * outer[index][1];
    x += (outer[index][0] + outer[index + 1][0]) * cross;
    y += (outer[index][1] + outer[index + 1][1]) * cross;
  }
  const centre: [number, number] = area ? [x / (6 * area), y / (6 * area)] : [outer[0][0], outer[0][1]];
  if (insideRing(centre, outer)) return centre;
  const crossings: number[] = [];
  for (let index = 0; index < outer.length - 1; index += 1) {
    const [x1, y1] = outer[index];
    const [x2, y2] = outer[index + 1];
    if ((y1 > centre[1]) !== (y2 > centre[1])) crossings.push(x1 + ((centre[1] - y1) / (y2 - y1)) * (x2 - x1));
  }
  crossings.sort((first, second) => first - second);
  let best = centre;
  let width = 0;
  for (let index = 0; index + 1 < crossings.length; index += 2) {
    if (crossings[index + 1] - crossings[index] > width) {
      width = crossings[index + 1] - crossings[index];
      best = [(crossings[index] + crossings[index + 1]) / 2, centre[1]];
    }
  }
  return best;
}

// ---------------------------------------------------------------- Bühne

export async function createMapRenderer(options: ReportOptions, plan: ReportPlan, data: MapData): Promise<MapRenderer> {
  const L = await import("leaflet");
  const basemap = BASEMAPS.find((item) => item.key === options.basemap) ?? BASEMAPS[0];
  const dark = options.basemap === "luftbild";
  const pxPerMm = STAGE_PX_PER_MM / plan.geometry.scale;
  const family = getComputedStyle(document.body).fontFamily || "Arial, sans-serif";
  await Promise.all([document.fonts.load(`500 14px ${family}`), document.fonts.load(`600 14px ${family}`), document.fonts.load(`700 14px ${family}`)]).catch(() => undefined);

  const stage = document.createElement("div");
  stage.className = "report-stage";
  stage.dataset.basemap = options.basemap;
  const mapElement = document.createElement("div");
  mapElement.className = "report-stage-map";
  stage.appendChild(mapElement);
  document.body.appendChild(stage);
  stage.style.width = "1000px";
  stage.style.height = "800px";

  const map = L.map(mapElement, {
    attributionControl: false, fadeAnimation: false, markerZoomAnimation: false, scrollWheelZoom: false,
    zoomAnimation: false, zoomControl: false, zoomSnap: 0.25, maxZoom: 19,
  }).setView([49.9929, 8.2473], 12);
  const tiles = [basemap.create(L)].flat().map((layer) => layer.addTo(map));
  const overlays = L.layerGroup().addTo(map);
  const allMapped = dashboard.facilities.flatMap((facility) => {
    const address = addressFor(facility);
    return address ? [{ facility, address }] : [];
  });
  const featureBy = (collection: Boundaries | null, property: string, value: string) =>
    collection?.features.find((feature) => String(feature.properties?.[property] ?? "") === value);

  const colourOf = (facility: Facility) => (options.colourBy === "catchment"
    ? catchmentColor(catchmentFor(facility)?.schoolCatchment ?? "")
    : operatorColour.get(facility.operator) ?? INK);

  async function render(section: SectionPlan, editable = false): Promise<ExportImage> {
    const slot = section.map;
    if (!slot) throw new Error("Für diesen Abschnitt ist keine Karte vorgesehen.");
    let density = pxPerMm;
    if (slot.width * density > 2000) density = 2000 / slot.width;
    const width = Math.round(slot.width * density);
    const height = Math.round(slot.height * density);
    stage.style.width = `${Math.round(width * MAP_DENSITY)}px`;
    stage.style.height = `${Math.round(height * MAP_DENSITY)}px`;
    map.invalidateSize(false);
    overlays.clearLayers();

    let focus = L.latLngBounds([]);
    const group = section.group;
    const areaLabels: { text: string; lngLat: [number, number]; colour: string; size: number; weight: number; own: boolean }[] = [];
const highlighted = group?.boundaries ?? (group?.boundary ? [group.boundary] : []);
    // Der Name des eigenen Gebiets steht schon in der Überschrift – bei mehreren hervorgehobenen Gebieten bleibt er stehen.
    const skipLabel = (layer: string, key: string) => highlighted.length === 1 && highlighted[0].layer === layer && highlighted[0].key === key;
    const catchmentLine = dark ? CATCHMENT_LINE_ON_DARK : CATCHMENT_LINE;
    const isMarked = (layer: string, key: string) => highlighted.some((boundary) => boundary.layer === layer && boundary.key === key);
    const addLabel = (feature: GeoJSON.Feature, text: string, colour: string, size: number, own = false) => {
      const point = labelPoint(feature.geometry);
      if (!point || !text) return;
      const geometry = feature.geometry;
      const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
      areaLabels.push({ text, lngLat: point, colour, size, own, weight: Math.max(0, ...polygons.map((polygon) => Math.abs(ringArea(polygon[0])))) });
    };

    // ---- Grenzen als Zusammenhang
    const showDistricts = options.layers.includes("districts") || (section.kind === "overview" && options.grouping === "district");
    const showRooms = options.layers.includes("socialRooms") || (section.kind === "overview" && options.grouping === "room");
    const showCatchments = options.layers.includes("catchments") || options.grouping === "catchment";
    if (showCatchments && data.catchments) {
      L.geoJSON(data.catchments, {
        interactive: false,
        style: { color: catchmentLine, weight: 2.3 * MAP_DENSITY, opacity: 0.95, fillOpacity: 0, lineJoin: "round" },
      }).addTo(overlays);
      for (const feature of data.catchments.features) {
        const name = String(feature.properties?.name ?? "");
        if (!skipLabel("catchment", name)) addLabel(feature, schoolLabel(name), dark ? INK : "#17603c", 12.5, isMarked("catchment", name));
      }
    }
    if (showDistricts) {
      L.geoJSON(data.districts, {
        interactive: false,
        style: { color: dark ? "#ffffff" : INK, weight: (dark ? 2.2 : 1.7) * MAP_DENSITY, opacity: dark ? 0.95 : 0.7, fillOpacity: 0, lineJoin: "round" },
      }).addTo(overlays);
      if (!showCatchments) for (const feature of data.districts.features) {
        const name = String(feature.properties?.name ?? "");
        if (!skipLabel("district", name)) addLabel(feature, name, INK, 13, isMarked("district", name));
      }
    }
    if (showRooms && data.rooms) {
      L.geoJSON(data.rooms, {
        interactive: false,
        style: { color: VIOLET, weight: 3 * MAP_DENSITY, opacity: 0.9, fillOpacity: 0, lineJoin: "round" },
      }).addTo(overlays);
      if (!showDistricts && !showCatchments) for (const feature of data.rooms.features) {
        if (!skipLabel("room", String(feature.properties?.id ?? ""))) addLabel(feature, String(feature.properties?.short ?? ""), "#4a3b85", 14, isMarked("room", String(feature.properties?.id ?? "")));
      }
    }

    // ---- Gebiet des Abschnitts hervorheben
    const markedAreas: { feature: GeoJSON.Feature; colour: string }[] = [];
    for (const boundary of highlighted) {
      const feature = boundary.layer === "district" ? featureBy(data.districts, "name", boundary.key)
        : boundary.layer === "room" ? featureBy(data.rooms, "id", boundary.key)
        : featureBy(data.catchments, "name", boundary.key);
      if (!feature) continue;
      const colour = boundary.layer === "room" ? VIOLET : boundary.layer === "catchment" ? catchmentLine : dark ? "#ffffff" : INK;
      const casing = L.geoJSON(feature, { interactive: false, style: { color: dark ? "#15181b" : "#ffffff", weight: 8 * MAP_DENSITY, opacity: 0.9, fillOpacity: 0, lineJoin: "round" } }).addTo(overlays);
      L.geoJSON(feature, { interactive: false, style: { color: colour, weight: 4 * MAP_DENSITY, opacity: 1, fillOpacity: 0, lineJoin: "round" } }).addTo(overlays);
      focus.extend(casing.getBounds());
      markedAreas.push({ feature, colour });
    }
    if (section.kind === "overview") {
      for (const item of section.groups ?? []) {
        const feature = item.boundary?.layer === "district" ? featureBy(data.districts, "name", item.boundary.key)
          : item.boundary?.layer === "room" ? featureBy(data.rooms, "id", item.boundary.key)
          : item.boundary?.layer === "catchment" ? featureBy(data.catchments, "name", item.boundary.key) : undefined;
        if (feature) focus.extend(L.geoJSON(feature).getBounds());
      }
    }

    const mapped = section.facilities.flatMap((facility, index) => {
      const address = addressFor(facility);
      return address ? [{ facility, address, number: index + 1 }] : [];
    });
    const school = group?.schoolId != null ? schoolById.get(group.schoolId) : undefined;
    // Ein Gebiet, das viel größer ist als die Fläche mit den Kitas (Hafen, Felder, Wald), wird auf deren Umgebung
    // zugeschnitten – sonst drängen sich Punkte und Namen in einer Ecke der Karte.
    const kitaBounds = L.latLngBounds([]);
    mapped.forEach(({ address }) => kitaBounds.extend([address.lat, address.lng]));
    if (school) kitaBounds.extend([school.lat, school.lng]);
    if (section.kind === "group" && kitaBounds.isValid() && focus.isValid()) {
      const centre = kitaBounds.getCenter();
      const halfLat = Math.max((kitaBounds.getNorth() - kitaBounds.getSouth()) / 2, 0.0035) * 1.7;
      const halfLng = Math.max((kitaBounds.getEast() - kitaBounds.getWest()) / 2, 0.0055) * 1.7;
      const south = Math.max(focus.getSouth(), centre.lat - halfLat);
      const north = Math.min(focus.getNorth(), centre.lat + halfLat);
      const west = Math.max(focus.getWest(), centre.lng - halfLng);
      const east = Math.min(focus.getEast(), centre.lng + halfLng);
      if (south < north && west < east) {
        focus = L.latLngBounds([south, west], [north, east]);
      }
    }
    if (kitaBounds.isValid()) focus.extend(kitaBounds);

    const withNames = options.labels === "names" && section.kind === "group" && mapped.length <= LABEL_LIMIT;
    if (focus.isValid()) {
      const padding: [number, number] = withNames ? [Math.min(150, width * 0.14), Math.min(70, height * 0.1)] : [34, 34];
      // Ein einzelner Punkt ohne Gebiet braucht Umgebung, sonst zeigt die Karte nur einen Waldweg.
      const tiny = focus.getNorthEast().distanceTo(focus.getSouthWest()) < 500;
      const pad = (value: number) => Math.round(value * MAP_DENSITY);
      map.fitBounds(focus, { animate: false, maxZoom: tiny ? 15.25 : 16.75, paddingTopLeft: [pad(padding[0]), pad(padding[1])], paddingBottomRight: [pad(padding[0]), pad(padding[1] + 30)] });
    } else {
      map.setView([49.9929, 8.2473], 12, { animate: false });
    }
    await waitForTiles(map, options.basemap === "luftbild" ? 20_000 : 8000);
    const captured = await captureMap(map, stage, CAPTURE_SCALE / MAP_DENSITY);

    // ---- Punkte, Namen und Legende auf die Zeichenfläche
    const bitmap = await createImageBitmap(captured.blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Das Kartenbild konnte nicht erzeugt werden.");
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const painter: Painter = { context, k: canvas.width / width, family, width, height };
    const toPoint = (lat: number, lng: number): Point => { const point = map.latLngToContainerPoint([lat, lng]); return { x: point.x / MAP_DENSITY, y: point.y / MAP_DENSITY }; };
    const visible = (point: Point, margin = 0) => point.x >= -margin && point.y >= -margin && point.x <= width + margin && point.y <= height + margin;

    // ---- Umgebung abblenden: das Gebiet des Abschnitts bleibt klar, außen herum wird die Karte grau und blass.
    const dim = options.dim !== false && section.kind === "group" && markedAreas.length > 0;
    const markedRings = markedAreas.flatMap(({ feature }) => {
      const geometry = feature.geometry;
      return (geometry.type === "Polygon" ? [geometry.coordinates[0]] : geometry.type === "MultiPolygon" ? geometry.coordinates.map((polygon) => polygon[0]) : []) as Ring[];
    });
    if (dim) {
      const k = painter.k;
      const rings = markedAreas.flatMap(({ feature }) => {
        const geometry = feature.geometry;
        return (geometry.type === "Polygon" ? geometry.coordinates : geometry.type === "MultiPolygon" ? geometry.coordinates.flat() : []) as Ring[];
      });
      const trace = (path: Path2D, list: Ring[]) => {
        for (const ring of list) {
          ring.forEach(([lng, lat], index) => {
            const point = toPoint(lat, lng);
            if (index) path.lineTo(point.x * k, point.y * k); else path.moveTo(point.x * k, point.y * k);
          });
          path.closePath();
        }
      };
      const outside = new Path2D();
      outside.rect(0, 0, canvas.width, canvas.height);
      trace(outside, rings);
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      copy.getContext("2d")?.drawImage(canvas, 0, 0);
      context.save();
      context.clip(outside, "evenodd");
      if ("filter" in context) {
        context.filter = "grayscale(1)";
        context.drawImage(copy, 0, 0);
        context.filter = "none";
      }
      context.fillStyle = dark ? "rgba(240,240,236,0.5)" : "rgba(247,247,244,0.62)";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.restore();
      // Grenze des Gebiets neu ziehen – ihre äußere Hälfte wäre sonst mit abgeblendet
      for (const { feature, colour } of markedAreas) {
        const geometry = feature.geometry;
        const own = (geometry.type === "Polygon" ? geometry.coordinates : geometry.type === "MultiPolygon" ? geometry.coordinates.flat() : []) as Ring[];
        const line = new Path2D();
        trace(line, own);
        context.save();
        context.lineJoin = "round";
        context.globalAlpha = 0.9;
        context.strokeStyle = dark ? "#15181b" : "#ffffff";
        context.lineWidth = 8 * k;
        context.stroke(line);
        context.globalAlpha = 1;
        context.strokeStyle = colour;
        context.lineWidth = 4 * k;
        context.stroke(line);
        context.restore();
      }
    }

    const inSection = new Set(section.facilities.map((facility) => facilityKey(facility)));
    const showNeighbours = options.neighbours && section.kind === "group" && options.grouping !== "none";
    if (showNeighbours) {
      for (const { facility, address } of allMapped) {
        if (inSection.has(facilityKey(facility))) continue;
        const point = toPoint(address.lat, address.lng);
        if (visible(point, 8)) dot(painter, point, 5, NEIGHBOUR, { alpha: 0.9, stroke: 1.4 });
      }
    }

    const schoolsOn = { primary: options.layers.includes("primarySchools"), secondary: options.layers.includes("secondarySchools") };
    // Schulzeichen bleiben frei: kein Namensschild legt sich darüber
    const schoolBoxes: Box[] = [];
    const drawSchool = (point: Point, letter: string, primary: boolean) => {
      schoolSign(painter, point, letter, primary);
      schoolBoxes.push({ left: point.x - 11, top: point.y - 11, right: point.x + 11, bottom: point.y + 11 });
    };
    if (schoolsOn.secondary) for (const location of groupSchools(secondarySchools)) {
      const point = toPoint(location.lat, location.lng);
      if (visible(point, 10)) drawSchool(point, "S", false);
    }
    if (schoolsOn.primary) for (const location of groupSchools(primarySchools)) {
      const point = toPoint(location.lat, location.lng);
      if (visible(point, 10)) drawSchool(point, "G", true);
    } else if (school) drawSchool(toPoint(school.lat, school.lng), "G", true);

    const numbered = section.numbered && section.kind === "group";
    const radius = numbered ? (mapped.length > 70 ? 9.5 : 11.5) : 6.5;
const markers = mapped.map(({ facility, address, number }) => ({ id: facilityKey(facility), name: facility.name, number, colour: colourOf(facility), point: toPoint(address.lat, address.lng) }));
    // nummerierte Punkte, die sich überdecken würden, rücken leicht auseinander
    let moved = 0;
    if (numbered) {
      const spread = spreadPoints(markers.map((marker) => marker.point), radius);
      markers.forEach((marker, index) => { marker.point = spread.points[index]; });
      moved = spread.moved;
    }
    const credit = drawCredit(painter, `© ${basemap.source}`);

    // Gebietsnamen: große Flächen zuerst. Ein Name weicht Punkten, Schulzeichen und schon gesetzten Namen
    // nach oben oder unten aus; findet er keinen freien Platz, entfällt er (halb verdeckt wäre er unlesbar).
    const areaBoxes: Box[] = [];
    const areaTexts: { text: string; point: Point; size: number; colour: string }[] = [];
    const taken: Box[] = [
      ...schoolBoxes,
      ...markers.filter((marker) => visible(marker.point, radius)).map(({ point }) => ({ left: point.x - radius, top: point.y - radius, right: point.x + radius, bottom: point.y + radius })),
    ];
    // Namen im Gebiet des Abschnitts stehen zuerst fest (die Kita-Schilder weichen ihnen aus); die Namen der
    // Umgebung kommen nach den Schildern und nehmen, was frei bleibt.
    const isInner = (label: (typeof areaLabels)[number]) => label.own || markedRings.some((ring) => insideRing(label.lngLat, ring));
    const placeAreaNames = (list: typeof areaLabels) => {
    for (const label of list.slice().sort((first, second) => second.weight - first.weight)) {
      const anchor = toPoint(label.lngLat[1], label.lngLat[0]);
      if (!visible(anchor, -24)) continue;
      font(painter, label.size, 600);
      const half = context.measureText(label.text).width / painter.k / 2 + 3;
      for (const shift of [0, -19, 19, -36, 36, -54, 54]) {
        const point = { x: anchor.x, y: anchor.y + shift };
        const box = { left: point.x - half, right: point.x + half, top: point.y - label.size * 0.75, bottom: point.y + label.size * 0.75 };
        if (box.left < 4 || box.right > width - 4 || box.top < 4 || box.bottom > height - 4) continue;
        if (areaBoxes.some((other) => overlap(box, other, 4) > 0) || taken.some((other) => overlap(box, other, 1) > 0)) continue;
        areaBoxes.push(box);
        areaTexts.push({ text: label.text, point, size: label.size, colour: dim && !isInner(label) ? "#6f747a" : label.colour });
        break;
      }
    }
    };
    placeAreaNames(areaLabels.filter(isInner));
    const innerBoxes = areaBoxes.slice();

    const legend: LegendItem[] = [];
    if (options.colourBy === "operator") {
      const present = new Set(section.facilities.map((facility) => facility.operator));
      OPERATOR_COLOURS.filter((item) => present.has(item.operator)).forEach((item) => legend.push({ kind: "dot", colour: item.colour, label: item.label }));
    } else legend.push({ kind: "text", label: "Punktfarbe = Grundschulbezirk der Kita" });
    if (numbered) legend.push({ kind: "number", label: "Nummer = Zeile der Tabelle" });
    if (showNeighbours) legend.push({ kind: "pale", label: "übrige Kitas" });
    if (schoolsOn.primary || school) legend.push({ kind: "primary", label: "Grundschule" });
    if (schoolsOn.secondary) legend.push({ kind: "secondary", label: "weiterführende Schule" });
    // auch die hervorgehobene Grenze des Abschnitts steht in der Legende
    const marked = (layer: string) => highlighted.some((boundary) => boundary.layer === layer);
    if (showRooms || marked("room")) legend.push({ kind: "line", colour: VIOLET, label: "Sozialraum" });
    if (showCatchments || marked("catchment")) legend.push({ kind: "line", colour: catchmentLine, label: "Grundschulbezirk" });
    if (showDistricts || marked("district")) legend.push({ kind: "line", colour: dark ? "#ffffff" : INK, label: "Stadtteil" });
    const legendWidth = Math.max(260, width - 190);
    let legendLift = 0;
    let legendBox = drawLegend(painter, legend, true, legendWidth);
    if (legendBox && legendBox.right + 8 > credit.left) { legendLift = credit.bottom - credit.top + 2; legendBox = drawLegend(painter, legend, true, legendWidth, legendLift); }

    let labels: ExportImage["labels"];
    let remark: string | undefined;
    // Schilder erst anordnen, dann in dieser Reihenfolge zeichnen: Gebietsnamen, Führungslinien, Punkte, Schilder
    const layout = withNames
      ? layoutNameLabels(painter, markers.filter((marker) => visible(marker.point)) as NameMarker[], radius, [...(legendBox ? [legendBox] : []), credit, ...innerBoxes, ...schoolBoxes])
      : null;
    if (layout) taken.push(...layout.labels.map((label) => label.box));
    if (legendBox) taken.push(legendBox);
    taken.push(credit);
    placeAreaNames(areaLabels.filter((label) => !isInner(label)));
    areaTexts.forEach((item) => haloText(painter, item.text, item.point, item.size, item.colour));
    if (layout && !editable) paintLeaderLines(painter, layout.labels);
    // dicht liegende Punkte von Nord nach Süd zeichnen, damit die Nummern lesbar bleiben
    for (const marker of markers.slice().sort((first, second) => first.point.y - second.point.y)) {
      numberedDot(painter, marker.point, radius, marker.colour, numbered ? marker.number : null);
    }
    if (layout) {
      if (editable) labels = toImageLabels(painter, layout.labels, { points: markers.map((marker) => marker.point), radius });
      else paintLabelBoxes(painter, layout.labels);
      if (layout.dropped) remark = `${layout.dropped} ${layout.dropped === 1 ? "Name fand" : "Namen fanden"} auf der Karte keinen freien Platz – die Nummern führen zur Tabelle.`;
    }
    if (moved) remark = [remark, "Dicht beieinanderliegende Punkte sind leicht auseinandergerückt."].filter(Boolean).join(" ");
    drawLegend(painter, legend, false, legendWidth, legendLift);
    if (editable) paintFrame(painter);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Das Kartenbild konnte nicht erzeugt werden."))), "image/jpeg", JPEG_QUALITY);
    });
    return { blob, width: canvas.width, height: canvas.height, format: "jpg", labels, remark };
  }

  return {
    render,
    source: basemap.source,
    dispose: () => {
      tiles.forEach((layer) => layer.remove());
      map.remove();
      stage.remove();
    },
  };
}
