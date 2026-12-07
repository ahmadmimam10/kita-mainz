/**
 * Kartenbilder für den Bericht: eine unsichtbare Leaflet-Bühne liefert Kartengrund und Grenzen
 * (über `captureMap`), Punkte, Nummern, Namensschilder, Gebietsnamen und Legende werden danach
 * direkt auf die Zeichenfläche gesetzt – so bleiben sie in jeder Größe scharf und gleichmäßig.
 */
import type * as Leaflet from "leaflet";
import { OPERATOR_COLOURS } from "@/components/maps/facility-map";
import { BASEMAPS } from "@/components/maps/map-frame";
import { type Boundaries, type CatchmentCollection, loadCatchmentAreas, loadDistrictBoundaries, loadSocialRoomBoundaries } from "@/lib/boundaries";
import { addressFor, dashboard, type Facility, facilityKey } from "@/lib/data";
import { captureMap, type ExportImage, waitForTiles } from "@/lib/export-tools";
import { catchmentColor, catchmentFor, groupSchools, primarySchools, schoolById, schoolLabel, secondarySchools } from "@/lib/schools";
import type { ReportOptions, ReportPlan, SectionPlan } from "./report-model";

const INK = "#15181b";
const VIOLET = "#5b4a9c";
const NEIGHBOUR = "#7d8288";
/** Bildpunkte je Millimeter auf der Bühne (A4) und Vergrößerung beim Abgreifen: zusammen rund 180 dpi (A3: 155 dpi). */
const STAGE_PX_PER_MM = 5;
const CAPTURE_SCALE = 1.4;
const JPEG_QUALITY = 0.8;
const LABEL_LIMIT = 42;

const operatorColour = new Map(OPERATOR_COLOURS.map((item) => [item.operator, item.colour]));

type Point = { x: number; y: number };
type Box = { left: number; top: number; right: number; bottom: number };
type Ring = number[][];

export type MapRenderer = {
  render: (section: SectionPlan) => Promise<ExportImage>;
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

function overlap(first: Box, second: Box, padding = 3) {
  const width = Math.max(0, Math.min(first.right + padding, second.right) - Math.max(first.left - padding, second.left));
  const height = Math.max(0, Math.min(first.bottom + padding, second.bottom) - Math.max(first.top - padding, second.top));
  return width * height;
}

// ---------------------------------------------------------------- Zeichnen

type Painter = {
  context: CanvasRenderingContext2D;
  /** Bühnen-Bildpunkte → Bildpunkte der Zeichenfläche */
  k: number;
  family: string;
  width: number;
  height: number;
};

function font(painter: Painter, size: number, weight = 500) {
  painter.context.font = `${weight} ${size * painter.k}px ${painter.family}`;
}

function haloText(painter: Painter, text: string, point: Point, size: number, colour: string, weight = 600) {
  const { context, k } = painter;
  font(painter, size, weight);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.strokeStyle = "rgba(255,255,255,0.92)";
  context.lineWidth = 4 * k;
  context.strokeText(text, point.x * k, point.y * k);
  context.fillStyle = colour;
  context.fillText(text, point.x * k, point.y * k);
}

function dot(painter: Painter, point: Point, radius: number, colour: string, options: { alpha?: number; stroke?: number; shadow?: boolean } = {}) {
  const { context, k } = painter;
  context.save();
  context.globalAlpha = options.alpha ?? 1;
  if (options.shadow) { context.shadowColor = "rgba(21,24,27,0.35)"; context.shadowBlur = 4 * k; context.shadowOffsetY = 1 * k; }
  context.beginPath();
  context.arc(point.x * k, point.y * k, radius * k, 0, Math.PI * 2);
  context.fillStyle = colour;
  context.fill();
  context.shadowColor = "transparent";
  context.lineWidth = (options.stroke ?? 2) * k;
  context.strokeStyle = "#ffffff";
  context.stroke();
  context.restore();
}

function schoolSign(painter: Painter, point: Point, letter: string, primary: boolean, size = 19) {
  const { context, k } = painter;
  const half = (size / 2) * k;
  context.save();
  context.shadowColor = "rgba(21,24,27,0.3)";
  context.shadowBlur = 3 * k;
  context.fillStyle = primary ? INK : "#ffffff";
  context.fillRect(point.x * k - half, point.y * k - half, half * 2, half * 2);
  context.shadowColor = "transparent";
  context.lineWidth = 1.5 * k;
  context.strokeStyle = primary ? "#ffffff" : INK;
  context.strokeRect(point.x * k - half, point.y * k - half, half * 2, half * 2);
  font(painter, size * 0.6, 700);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = primary ? "#ffffff" : INK;
  context.fillText(letter, point.x * k, point.y * k + 0.5 * k);
  context.restore();
}

function wrapName(painter: Painter, name: string, maxWidth: number) {
  const { context, k } = painter;
  if (context.measureText(name).width / k <= maxWidth) return [name];
  const words = name.split(/(?<=[\s\-/])/u);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && context.measureText(line + word).width / k > maxWidth) { lines.push(line.trimEnd()); line = word; } else line += word;
  }
  if (line) lines.push(line.trimEnd());
  if (lines.length > 2) {
    let last = lines.slice(1).join(" ");
    while (last.length > 4 && context.measureText(`${last}…`).width / k > maxWidth) last = last.slice(0, -1);
    return [lines[0], `${last.trimEnd()}…`];
  }
  return lines;
}

type Marker = { facility: Facility; point: Point; colour: string; number: number };

/** Namensschilder so setzen, dass sie weder einander noch die Punkte verdecken; dünne Linien führen zum Punkt. */
function drawNameLabels(painter: Painter, markers: Marker[], radius: number, obstacles: Box[]) {
  const { context, k, width, height } = painter;
  const size = 12.5;
  const lineHeight = 15;
  font(painter, size, 500);
  const entries = markers.map((marker) => {
    const lines = wrapName(painter, marker.facility.name, 178);
    const textWidth = Math.max(...lines.map((line) => context.measureText(line).width / k));
    return {
      marker, lines,
      width: textWidth + 14,
      height: lines.length * lineHeight + 8,
      crowd: markers.filter((other) => Math.hypot(other.point.x - marker.point.x, other.point.y - marker.point.y) < 90).length,
    };
  }).sort((first, second) => second.crowd - first.crowd);

  const markerBoxes = markers.map(({ point }) => ({ left: point.x - radius - 1, top: point.y - radius - 1, right: point.x + radius + 1, bottom: point.y + radius + 1 }));
  const placed: Box[] = obstacles.slice();
  const angles = [0, Math.PI, -Math.PI / 2, Math.PI / 2, -Math.PI / 4, Math.PI / 4, (-3 * Math.PI) / 4, (3 * Math.PI) / 4, -Math.PI / 8, Math.PI / 8, (7 * Math.PI) / 8, (-7 * Math.PI) / 8];
  const results: { entry: (typeof entries)[number]; box: Box }[] = [];

  for (const entry of entries) {
    const { point } = entry.marker;
    let best: { box: Box; score: number } | null = null;
    search: for (const distance of [radius + 5, radius + 16, radius + 30, radius + 48, radius + 70, radius + 96, radius + 126, radius + 160, radius + 200]) {
      for (const angle of angles) {
        const horizontal = Math.cos(angle);
        const vertical = Math.sin(angle);
        const left = point.x + horizontal * distance - (horizontal < -0.25 ? entry.width : horizontal > 0.25 ? 0 : entry.width / 2);
        const top = point.y + vertical * distance - (vertical < -0.25 ? entry.height : vertical > 0.25 ? 0 : entry.height / 2);
        const box = { left, top, right: left + entry.width, bottom: top + entry.height };
        const outside = Math.max(0, 6 - box.left) + Math.max(0, box.right - width + 6) + Math.max(0, 6 - box.top) + Math.max(0, box.bottom - height + 6);
        const score = outside * 10_000
          + placed.reduce((sum, other) => sum + overlap(box, other), 0) * 120
          + markerBoxes.reduce((sum, other) => sum + overlap(box, other, 1), 0) * 40
          + distance;
        if (!best || score < best.score) best = { box, score };
        if (score === distance) break search;
      }
    }
    if (!best) continue;
    placed.push(best.box);
    results.push({ entry, box: best.box });
  }

  // erst alle Linien, dann die Schilder – so liegt keine Linie über einem Namen
  context.save();
  context.lineCap = "round";
  for (const { entry, box } of results) {
    const { point } = entry.marker;
    const targetX = Math.max(box.left, Math.min(point.x, box.right));
    const targetY = Math.max(box.top, Math.min(point.y, box.bottom));
    const length = Math.hypot(targetX - point.x, targetY - point.y);
    if (length <= radius + 2) continue;
    const startX = point.x + ((targetX - point.x) / length) * radius;
    const startY = point.y + ((targetY - point.y) / length) * radius;
    context.beginPath();
    context.moveTo(startX * k, startY * k);
    context.lineTo(targetX * k, targetY * k);
    context.strokeStyle = "rgba(255,255,255,0.9)";
    context.lineWidth = 3 * k;
    context.stroke();
    context.strokeStyle = "rgba(21,24,27,0.62)";
    context.lineWidth = 1.1 * k;
    context.stroke();
  }
  for (const { entry, box } of results) {
    context.fillStyle = "rgba(255,255,255,0.96)";
    context.fillRect(box.left * k, box.top * k, entry.width * k, entry.height * k);
    context.strokeStyle = "rgba(21,24,27,0.28)";
    context.lineWidth = 1 * k;
    context.strokeRect(box.left * k, box.top * k, entry.width * k, entry.height * k);
    context.fillStyle = entry.marker.colour;
    context.fillRect(box.left * k, box.top * k, 3 * k, entry.height * k);
    font(painter, size, 500);
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.fillStyle = INK;
    entry.lines.forEach((line, index) => context.fillText(line, (box.left + 9) * k, (box.top + 4 + lineHeight * (index + 0.5)) * k + 0.5 * k));
  }
  context.restore();
}

type LegendItem = { kind: "dot" | "pale" | "primary" | "secondary" | "number" | "text" | "line"; colour?: string; label: string };

/** Legende unten links; gibt die belegte Fläche zurück, damit Namensschilder ihr ausweichen. */
function drawLegend(painter: Painter, items: LegendItem[], measureOnly = false): Box | null {
  if (!items.length) return null;
  const { context, k, height } = painter;
  const size = 12;
  font(painter, size, 500);
  const widths = items.map((item) => (item.kind === "text" ? 0 : 20) + context.measureText(item.label).width / k);
  const gap = 16;
  const total = widths.reduce((sum, value) => sum + value, 0) + gap * (items.length - 1) + 22;
  const boxHeight = 28;
  const box = { left: 10, top: height - boxHeight - 10, right: 10 + total, bottom: height - 10 };
  if (measureOnly) return box;
  context.save();
  context.shadowColor = "rgba(21,24,27,0.18)";
  context.shadowBlur = 6 * k;
  context.fillStyle = "#ffffff";
  context.fillRect(box.left * k, box.top * k, total * k, boxHeight * k);
  context.shadowColor = "transparent";
  context.strokeStyle = INK;
  context.lineWidth = 1 * k;
  context.strokeRect(box.left * k, box.top * k, total * k, boxHeight * k);
  let x = box.left + 11;
  const y = box.top + boxHeight / 2;
  items.forEach((item, index) => {
    if (item.kind === "dot") dot(painter, { x: x + 6, y }, 5.5, item.colour ?? INK, { stroke: 1.5 });
    if (item.kind === "pale") dot(painter, { x: x + 6, y }, 4.5, NEIGHBOUR, { stroke: 1.2, alpha: 0.85 });
    if (item.kind === "primary") schoolSign(painter, { x: x + 6, y }, "G", true, 13);
    if (item.kind === "secondary") schoolSign(painter, { x: x + 6, y }, "S", false, 13);
    if (item.kind === "line") {
      context.strokeStyle = item.colour ?? INK;
      context.lineWidth = 2.6 * k;
      context.beginPath();
      context.moveTo(x * k, y * k);
      context.lineTo((x + 13) * k, y * k);
      context.stroke();
    }
    if (item.kind === "number") {
      dot(painter, { x: x + 6, y }, 6.5, INK, { stroke: 1.5 });
      font(painter, 8, 700);
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillStyle = "#ffffff";
      context.fillText("1", (x + 6) * k, y * k + 0.5 * k);
    }
    font(painter, size, 500);
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.fillStyle = INK;
    context.fillText(item.label, (x + (item.kind === "text" ? 0 : 20)) * k, y * k + 0.5 * k);
    x += widths[index] + gap;
  });
  context.restore();
  return box;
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
    attributionControl: true, fadeAnimation: false, markerZoomAnimation: false, scrollWheelZoom: false,
    zoomAnimation: false, zoomControl: false, zoomSnap: 0.25, maxZoom: 19,
  }).setView([49.9929, 8.2473], 12);
  map.attributionControl.setPrefix(false);
  const tiles = basemap.create(L).addTo(map);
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

  async function render(section: SectionPlan): Promise<ExportImage> {
    const slot = section.map;
    if (!slot) throw new Error("Für diesen Abschnitt ist keine Karte vorgesehen.");
    let density = pxPerMm;
    if (slot.width * density > 2000) density = 2000 / slot.width;
    const width = Math.round(slot.width * density);
    const height = Math.round(slot.height * density);
    stage.style.width = `${width}px`;
    stage.style.height = `${height}px`;
    map.invalidateSize(false);
    overlays.clearLayers();

    const focus = L.latLngBounds([]);
    const group = section.group;
    const areaLabels: { text: string; lngLat: [number, number]; colour: string; size: number; weight: number }[] = [];
    const skipLabel = (layer: string, key: string) => group?.boundary?.layer === layer && group.boundary.key === key;
    const addLabel = (feature: GeoJSON.Feature, text: string, colour: string, size: number) => {
      const point = labelPoint(feature.geometry);
      if (!point || !text) return;
      const geometry = feature.geometry;
      const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
      areaLabels.push({ text, lngLat: point, colour, size, weight: Math.max(0, ...polygons.map((polygon) => Math.abs(ringArea(polygon[0])))) });
    };

    // ---- Grenzen als Zusammenhang
    const showDistricts = options.layers.includes("districts") || (section.kind === "overview" && options.grouping === "district");
    const showRooms = options.layers.includes("socialRooms") || (section.kind === "overview" && options.grouping === "room");
    const showCatchments = options.layers.includes("catchments") || options.grouping === "catchment";
    if (showCatchments && data.catchments) {
      L.geoJSON(data.catchments, {
        interactive: false,
        style: (feature) => {
          const name = String(feature?.properties?.name ?? "");
          const colour = catchmentColor(name);
          const current = skipLabel("catchment", name);
          const quiet = section.kind === "group" && options.grouping === "catchment" && !current;
          return { color: colour, weight: current ? 4.5 : quiet ? 1.6 : 2.6, opacity: quiet ? 0.7 : 0.95, fillColor: colour, fillOpacity: current ? 0.14 : quiet ? 0.03 : 0.09, lineJoin: "round" };
        },
      }).addTo(overlays);
      for (const feature of data.catchments.features) {
        const name = String(feature.properties?.name ?? "");
        if (!skipLabel("catchment", name)) addLabel(feature, schoolLabel(name), catchmentColor(name), 12.5);
      }
    }
    if (showDistricts) {
      L.geoJSON(data.districts, {
        interactive: false,
        style: { color: dark ? "#ffffff" : INK, weight: dark ? 2.2 : 1.7, opacity: dark ? 0.95 : 0.7, fillOpacity: 0, lineJoin: "round" },
      }).addTo(overlays);
      if (!showCatchments) for (const feature of data.districts.features) {
        const name = String(feature.properties?.name ?? "");
        if (!skipLabel("district", name)) addLabel(feature, name, INK, 13);
      }
    }
    if (showRooms && data.rooms) {
      L.geoJSON(data.rooms, {
        interactive: false,
        style: { color: VIOLET, weight: 3.4, opacity: 0.9, fillColor: VIOLET, fillOpacity: 0.04, lineJoin: "round" },
      }).addTo(overlays);
      if (!showDistricts && !showCatchments) for (const feature of data.rooms.features) {
        if (!skipLabel("room", String(feature.properties?.id ?? ""))) addLabel(feature, String(feature.properties?.short ?? ""), "#4a3b85", 14);
      }
    }

    // ---- Gebiet des Abschnitts hervorheben
    let highlight: GeoJSON.Feature | undefined;
    if (group?.boundary?.layer === "district") highlight = featureBy(data.districts, "name", group.boundary.key);
    if (group?.boundary?.layer === "room") highlight = featureBy(data.rooms, "id", group.boundary.key);
    if (group?.boundary?.layer === "catchment") highlight = featureBy(data.catchments, "name", group.boundary.key);
    if (highlight) {
      const colour = group?.boundary?.layer === "room" ? VIOLET : group?.boundary?.layer === "catchment" ? catchmentColor(group.boundary.key) : INK;
      const casing = L.geoJSON(highlight, { interactive: false, style: { color: "#ffffff", weight: 8, opacity: 0.95, fillOpacity: 0, lineJoin: "round" } }).addTo(overlays);
      if (group?.boundary?.layer !== "catchment") {
        L.geoJSON(highlight, { interactive: false, style: { color: colour, weight: 3.6, opacity: 1, fillColor: colour, fillOpacity: 0.06, lineJoin: "round" } }).addTo(overlays);
      } else {
        L.geoJSON(highlight, { interactive: false, style: { color: colour, weight: 4.2, opacity: 1, fillOpacity: 0, lineJoin: "round" } }).addTo(overlays);
      }
      focus.extend(casing.getBounds());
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
    mapped.forEach(({ address }) => focus.extend([address.lat, address.lng]));
    const school = group?.schoolId != null ? schoolById.get(group.schoolId) : undefined;
    if (school) focus.extend([school.lat, school.lng]);

    const withNames = options.names && section.kind === "group" && mapped.length <= LABEL_LIMIT;
    if (focus.isValid()) {
      const padding: [number, number] = withNames ? [Math.min(150, width * 0.14), Math.min(70, height * 0.1)] : [34, 34];
      // Ein einzelner Punkt ohne Gebiet braucht Umgebung, sonst zeigt die Karte nur einen Waldweg.
      const tiny = focus.getNorthEast().distanceTo(focus.getSouthWest()) < 500;
      map.fitBounds(focus, { animate: false, maxZoom: tiny ? 14.75 : 16.25, paddingTopLeft: padding, paddingBottomRight: [padding[0], padding[1] + 30] });
    } else {
      map.setView([49.9929, 8.2473], 12, { animate: false });
    }
    await waitForTiles(map, options.basemap === "luftbild" ? 14_000 : 8000);
    const captured = await captureMap(map, stage, CAPTURE_SCALE);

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
    const toPoint = (lat: number, lng: number): Point => { const point = map.latLngToContainerPoint([lat, lng]); return { x: point.x, y: point.y }; };
    const visible = (point: Point, margin = 0) => point.x >= -margin && point.y >= -margin && point.x <= width + margin && point.y <= height + margin;

    // Gebietsnamen: große Flächen zuerst; was einen schon gesetzten Namen berühren würde, entfällt
    const areaBoxes: Box[] = [];
    const areaTexts: { text: string; point: Point; size: number; colour: string }[] = [];
    for (const label of areaLabels.slice().sort((first, second) => second.weight - first.weight)) {
      const point = toPoint(label.lngLat[1], label.lngLat[0]);
      if (!visible(point, -24)) continue;
      font(painter, label.size, 600);
      const half = context.measureText(label.text).width / painter.k / 2 + 3;
      const box = { left: point.x - half, right: point.x + half, top: point.y - label.size * 0.75, bottom: point.y + label.size * 0.75 };
      if (box.left < 4 || box.right > width - 4 || areaBoxes.some((other) => overlap(box, other, 4) > 0)) continue;
      areaBoxes.push(box);
      areaTexts.push({ text: label.text, point, size: label.size, colour: label.colour });
    }
    const drawAreaTexts = () => areaTexts.forEach((item) => haloText(painter, item.text, item.point, item.size, item.colour));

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
    if (schoolsOn.secondary) for (const location of groupSchools(secondarySchools)) {
      const point = toPoint(location.lat, location.lng);
      if (visible(point, 10)) schoolSign(painter, point, "S", false);
    }
    if (schoolsOn.primary) for (const location of groupSchools(primarySchools)) {
      const point = toPoint(location.lat, location.lng);
      if (visible(point, 10)) schoolSign(painter, point, "G", true);
    } else if (school) schoolSign(painter, toPoint(school.lat, school.lng), "G", true);

    const numbered = section.numbered && section.kind === "group";
    const radius = numbered ? (mapped.length > 70 ? 9.5 : 11.5) : 6.5;
    const markers: Marker[] = mapped.map(({ facility, address, number }) => ({ facility, number, colour: colourOf(facility), point: toPoint(address.lat, address.lng) }));

    const legend: LegendItem[] = [];
    if (options.colourBy === "operator") {
      const present = new Set(section.facilities.map((facility) => facility.operator));
      OPERATOR_COLOURS.filter((item) => present.has(item.operator)).forEach((item) => legend.push({ kind: "dot", colour: item.colour, label: item.label }));
    } else legend.push({ kind: "text", label: "Punktfarbe = Grundschulbezirk der Kita" });
    if (numbered) legend.push({ kind: "number", label: "Nummer = Zeile der Tabelle" });
    if (showNeighbours) legend.push({ kind: "pale", label: "übrige Kitas" });
    if (schoolsOn.primary || school) legend.push({ kind: "primary", label: "Grundschule" });
    if (schoolsOn.secondary) legend.push({ kind: "secondary", label: "weiterführende Schule" });
    if (showRooms) legend.push({ kind: "line", colour: VIOLET, label: "Sozialraum" });
    while (legend.length > 2 && (drawLegend(painter, legend, true)?.right ?? 0) > width - 150) legend.pop();
    const legendBox = drawLegend(painter, legend, true);

    if (withNames) {
      const attribution: Box = { left: width - 250, top: height - 22, right: width, bottom: height };
      drawAreaTexts();
      drawNameLabels(painter, markers, radius, [...(legendBox ? [legendBox] : []), attribution, ...areaBoxes]);
    }
    // dicht liegende Punkte von Nord nach Süd zeichnen, damit die Nummern lesbar bleiben
    for (const marker of markers.slice().sort((first, second) => first.point.y - second.point.y)) {
      dot(painter, marker.point, radius, marker.colour, { stroke: numbered ? 2.2 : 1.8, shadow: true });
      if (numbered) {
        font(painter, marker.number > 99 ? radius * 0.78 : radius * 0.98, 700);
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillStyle = "#ffffff";
        context.fillText(String(marker.number), marker.point.x * painter.k, marker.point.y * painter.k + 0.6 * painter.k);
      }
    }
    if (!withNames) drawAreaTexts();
    drawLegend(painter, legend);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Das Kartenbild konnte nicht erzeugt werden."))), "image/jpeg", JPEG_QUALITY);
    });
    return { blob, width: canvas.width, height: canvas.height, format: "jpg" };
  }

  return {
    render,
    source: basemap.source,
    dispose: () => {
      tiles.remove();
      map.remove();
      stage.remove();
    },
  };
}
