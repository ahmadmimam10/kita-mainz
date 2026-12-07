// Bereitet die Datendateien für die statische Seite auf.
//
// 1. Übernimmt die im alten Admin-Bereich veröffentlichten Korrekturen fest in die Quelldaten
//    (es gibt keinen Admin-Bereich und keine Datenbank mehr).
// 2. Schneidet die vorberechnete ÖPNV-Heatmap auf das Stadtgebiet zu.
// 3. Legt die vorberechneten Schulwege als statische Datei ab.
//
// Aufruf:  node scripts/prepare-data.mjs <ordner-mit-live-daten>
// Der Ordner enthält transit-heatmap.json und facility-school-walking.json
// (einmalig von der bisherigen Seite gesichert).

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "src", "data");
const publicData = join(root, "public", "data");
const liveDir = process.argv[2];

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const write = (file, value, pretty = true) =>
  writeFileSync(file, pretty ? `${JSON.stringify(value, null, 2)}\n` : JSON.stringify(value));

// ---------------------------------------------------------------- 1. Korrekturen
const overrides = [
  {
    district: "Altstadt",
    originalName: "Altmünster Kindergarten",
    name: "Kita Altmünster Kindergarten",
    address: "Münsterstraße 25, 55116 Mainz",
    lat: 49.9987922,
    lng: 8.2628949,
  },
];

const dashboard = read(join(dataDir, "dashboard-data.json"));
const addresses = read(join(dataDir, "facility-addresses.json"));
const catchments = read(join(dataDir, "facility-school-catchments.json"));

for (const override of overrides) {
  const match = (item) => item.district === override.district && item.name === override.originalName;
  const facility = dashboard.facilities.find(match);
  const address = addresses.find(match);
  const catchment = catchments.find(match);
  if (facility) facility.name = override.name;
  if (address) {
    address.name = override.name;
    address.address = override.address;
    const [street, rest] = override.address.split(", ");
    address.street = street;
    address.postcode = rest.split(" ")[0];
    address.lat = override.lat;
    address.lng = override.lng;
  }
  if (catchment) catchment.name = override.name;
  console.log(`Korrektur übernommen: ${override.originalName} → ${override.name}`, {
    facility: Boolean(facility), address: Boolean(address), catchment: Boolean(catchment),
  });
}

write(join(dataDir, "dashboard-data.json"), dashboard);
write(join(dataDir, "facility-addresses.json"), addresses);
write(join(dataDir, "facility-school-catchments.json"), catchments);

// ---------------------------------------------------------------- 2. Heatmap
function pointInRing([lng, lat], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (((yi > lat) !== (yj > lat)) && lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || Number.EPSILON) + xi) inside = !inside;
  }
  return inside;
}
function pointInGeometry(point, geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some((polygon) => polygon[0] && pointInRing(point, polygon[0])
    && !polygon.slice(1).some((hole) => pointInRing(point, hole)));
}

if (liveDir && existsSync(join(liveDir, "transit-heatmap.json"))) {
  const heatmap = read(join(liveDir, "transit-heatmap.json"));
  const boundaries = read(join(publicData, "mainz-stadtteile.geojson"));
  const geometries = boundaries.features.map((feature) => feature.geometry);
  const before = heatmap.cells.length;
  heatmap.cells = heatmap.cells
    .filter(([lat, lng]) => geometries.some((geometry) => pointInGeometry([lng, lat], geometry)))
    .map(([lat, lng, u2, ue2, count, qU2, qUe2, qTotal]) => [
      Number(lat.toFixed(5)), Number(lng.toFixed(5)), u2, ue2, count,
      Number(qU2.toFixed(2)), Number(qUe2.toFixed(2)), Number(qTotal.toFixed(2)),
    ]);
  delete heatmap.status;
  write(join(publicData, "transit-heatmap.json"), heatmap, false);
  console.log(`Heatmap: ${before} → ${heatmap.cells.length} Rasterzellen im Stadtgebiet`);
}

// ---------------------------------------------------------------- 3. Schulwege
if (liveDir && existsSync(join(liveDir, "facility-school-walking.json"))) {
  const walking = read(join(liveDir, "facility-school-walking.json"));
  for (const override of overrides) {
    const oldKey = `${override.district}::${override.originalName}`;
    const newKey = `${override.district}::${override.name}`;
    for (const item of walking.items) {
      if (item.key === oldKey) { item.key = newKey; item.facility = override.name; item.facilityAddress = override.address; }
    }
    for (const item of walking.clusterItems) {
      if (item.key === `kita::${oldKey}`) { item.key = `kita::${newKey}`; item.institution = override.name; item.address = override.address; }
    }
  }
  write(join(publicData, "schulwege.json"), walking, false);
  console.log(`Schulwege: ${walking.items.length} Kitas, ${walking.clusterItems.length} Einrichtungen`);
}
