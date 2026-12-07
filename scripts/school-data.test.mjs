// Prüft die fest hinterlegten Schul-, Einzugsgebiets- und Erreichbarkeitsdaten.
// Die früheren Tests auf Quelltext-Schnipsel der alten Server-Seite (API-Routen, Admin, alte
// Komponenten) sind entfallen – geprüft werden jetzt die Daten selbst, die die statische Seite ausliefert.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { SOCIAL_ROOMS, socialRoomForDistrict } from "../src/lib/social-rooms.ts";

const root = new URL("../", import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
const key = (item) => `${item.district}::${item.name}`;

test("school locations are complete and categorized", async () => {
  const schools = await readJson("src/data/school-locations.json");
  assert.equal(schools.length, 58);
  assert.equal(schools.filter((school) => school.category === "primary").length, 25);
  assert.equal(schools.filter((school) => school.category === "secondary").length, 33);
  assert.equal(schools.filter((school) => school.publicCatchmentSchool).length, 22);
  assert.ok(schools.every((school) => Number.isFinite(school.lat) && Number.isFinite(school.lng)));
  assert.equal(new Set(schools.map((school) => school.id)).size, schools.length);
});

test("audited school pins use the official Mainz map locations", async () => {
  const schools = await readJson("src/data/school-locations.json");
  const laubenheim = schools.find((school) => school.id === 15290);
  const theodorHeuss = schools.find((school) => school.id === 10991);
  const peterHaertling = schools.find((school) => school.id === 26930);
  assert.deepEqual(
    [laubenheim.address, laubenheim.lat, laubenheim.lng],
    ["Riedweg 18 B, 55130 Mainz", 49.959964, 8.316617],
  );
  assert.deepEqual(
    [theodorHeuss.address, theodorHeuss.lat, theodorHeuss.lng],
    ["Ringstraße 41 B, 55129 Mainz", 49.960179, 8.275856],
  );
  assert.equal(peterHaertling.address, "Layenhofstraße 26, 55126 Mainz");
});

test("schools on a shared campus share one map position", async () => {
  const schools = await readJson("src/data/school-locations.json");
  const positions = new Set(schools.map((school) => `${school.lat.toFixed(6)}::${school.lng.toFixed(6)}`));
  // 58 Schulen an 52 Standorten: gemeinsame Standorte werden auf der Karte zu einem Punkt.
  assert.equal(positions.size, 52);
});

test("every facility has an audited school-catchment assignment", async () => {
  const dashboard = await readJson("src/data/dashboard-data.json");
  const facilities = await readJson("src/data/facility-addresses.json");
  const catchments = await readJson("src/data/facility-school-catchments.json");
  const schools = await readJson("src/data/school-locations.json");
  assert.equal(catchments.length, 127);
  assert.equal(catchments.length, facilities.length);
  assert.equal(catchments.length, dashboard.facilities.length);
  const facilityKeys = new Set(dashboard.facilities.map(key));
  assert.ok(facilities.every((item) => facilityKeys.has(key(item))));
  assert.ok(catchments.every((item) => facilityKeys.has(key(item))));
  const primaryIds = new Set(schools.filter((school) => school.category === "primary").map((school) => school.id));
  assert.ok(catchments.every((item) => item.schoolId === null || primaryIds.has(item.schoolId)));
  assert.equal(catchments.filter((item) => item.schoolId === null).length, 1);
  assert.equal(catchments.find((item) => item.schoolId === null)?.name, "Die Bäumlinge");
  assert.equal(
    catchments.find((item) => item.schoolId === null)?.schoolCatchment,
    "Außerhalb Mainzer Grundschulbezirke",
  );
});

test("published facility correction is part of all data files", async () => {
  const dashboard = await readJson("src/data/dashboard-data.json");
  const facilities = await readJson("src/data/facility-addresses.json");
  const catchments = await readJson("src/data/facility-school-catchments.json");
  const name = "Kita Altmünster Kindergarten";
  assert.ok(dashboard.facilities.some((item) => item.district === "Altstadt" && item.name === name));
  assert.equal(facilities.find((item) => item.name === name)?.address, "Münsterstraße 25, 55116 Mainz");
  assert.ok(catchments.some((item) => item.name === name));
  assert.ok(!dashboard.facilities.some((item) => item.name === "Altmünster Kindergarten"));
});

test("social rooms bundle all 15 districts exactly once", async () => {
  const dashboard = await readJson("src/data/dashboard-data.json");
  const bundled = SOCIAL_ROOMS.flatMap((room) => room.districts);
  assert.equal(SOCIAL_ROOMS.length, 6);
  assert.equal(bundled.length, 15);
  assert.equal(new Set(bundled).size, 15);
  assert.deepEqual([...bundled].sort(), dashboard.districts.map((district) => district.name).sort());
  assert.equal(socialRoomForDistrict("Mombach")?.name, "Sozialraum 6 – Hartenberg/Münchfeld und Mombach");
});

test("district boundary file covers every district of the plan", async () => {
  const dashboard = await readJson("src/data/dashboard-data.json");
  const boundaries = await readJson("public/data/mainz-stadtteile.geojson");
  const names = boundaries.features.map((feature) =>
    feature.properties.name === "Hartenberg-Münchfeld" ? "Hartenberg/Münchfeld" : feature.properties.name);
  assert.equal(names.length, 15);
  assert.deepEqual([...names].sort(), dashboard.districts.map((district) => district.name).sort());
  assert.ok(boundaries.features.every((feature) => ["Polygon", "MultiPolygon"].includes(feature.geometry.type)));
});

test("precomputed walking distances cover every facility and the school cluster", async () => {
  const dashboard = await readJson("src/data/dashboard-data.json");
  const walking = await readJson("public/data/schulwege.json");
  const higherEducation = await readJson("src/data/higher-education-locations.json");
  assert.equal(walking.version, "mainz-einrichtungscluster-2026-08-05-v1");
  assert.match(walking.method, /walk/);
  assert.equal(walking.items.length, 127);
  const walkingKeys = new Set(walking.items.map((item) => item.key));
  assert.ok(dashboard.facilities.every((facility) => walkingKeys.has(key(facility))));
  assert.ok(walking.items.every((item) =>
    item.nearestPrimarySchool && item.schoolAddress
    && Number.isFinite(item.walkingMinutes) && Number.isFinite(item.walkingDistanceMeters)));
  const byType = Object.groupBy(walking.clusterItems, (item) => item.institutionType);
  assert.equal(byType.Kita.length, 127);
  assert.equal(byType.Grundschule.length, 25);
  assert.equal(byType["Weiterführende Schule"].length, 33);
  assert.equal(byType.Hochschulstandort.length, 11);
  assert.ok(walking.clusterItems.every((item) => item.walkingSeconds > 0 || item.walkingMinutes === 0));
  assert.equal(higherEducation.length, 11);
  assert.equal(new Set(higherEducation.map((location) => location.id)).size, higherEducation.length);
  assert.ok(higherEducation.every((location) => /, 551\d{2} Mainz$/.test(location.address)));
  assert.ok(higherEducation.some((location) => location.name.includes("Katholische Hochschule")));
  assert.ok(higherEducation.some((location) => location.name.includes("CBS University")));
  assert.ok(higherEducation.some((location) => location.name.includes("FOM Hochschule")));
});

test("precomputed transit heatmap is a 200 metre, 15 minute grid inside Mainz", async () => {
  const heatmap = await readJson("public/data/transit-heatmap.json");
  assert.equal(heatmap.gridMeters, 200);
  assert.equal(heatmap.minutes, 15);
  assert.equal(heatmap.mode, "approximated_transit");
  assert.equal(heatmap.quoteMethod, "2sfca");
  assert.equal(heatmap.sourceFacilities, 127);
  assert.equal(heatmap.population.targetPopulation, 223063);
  assert.equal(heatmap.population.currentPopulationDate, "2026-05-31");
  assert.ok(heatmap.cells.length > 2000);
  const [[south, west], [north, east]] = heatmap.bounds;
  assert.ok(heatmap.cells.every((cell) =>
    cell.length === 8
    && cell[0] >= south && cell[0] <= north && cell[1] >= west && cell[1] <= east
    && cell.slice(2).every((value) => Number.isFinite(value) && value >= 0)));
});

test("Grundschulbezirke: 22 Flächen, jede Kita und jede Grundschule liegt in ihrem Bezirk", async () => {
  const areas = await readJson("public/data/grundschulbezirke.geojson");
  const catchments = await readJson("src/data/facility-school-catchments.json");
  const addresses = await readJson("src/data/facility-addresses.json");
  const schools = await readJson("src/data/school-locations.json");
  assert.equal(areas.features.length, 22);
  assert.ok(!areas.approximate, "Die Datei soll die nachgezeichneten Grenzen enthalten, keine Näherung");
  assert.match(areas.source, /Amtsblatt Nr\. 01 vom 09\.01\.2026/);

  const inRing = ([x, y], ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const areaAt = (point) => areas.features.filter((feature) => feature.geometry.coordinates
    .some((polygon) => inRing(point, polygon[0]) && !polygon.slice(1).some((hole) => inRing(point, hole))));
  const byName = new Map(areas.features.map((feature) => [feature.properties.name, feature]));
  const addressByKey = new Map(addresses.map((item) => [key(item), item]));

  let checked = 0;
  for (const item of catchments) {
    if (!byName.has(item.schoolCatchment)) continue;
    const address = addressByKey.get(key(item));
    const found = areaAt([address.lng, address.lat]);
    assert.equal(found.length, 1, `${item.name}: liegt in ${found.length} Flächen`);
    assert.equal(found[0].properties.name, item.schoolCatchment, item.name);
    checked += 1;
  }
  assert.equal(checked, 126);
  assert.equal(new Set(catchments.map((item) => item.schoolCatchment).filter((name) => byName.has(name))).size, 22);

  for (const feature of areas.features) {
    const school = schools.find((item) => item.id === feature.properties.schoolId);
    assert.ok(school, `${feature.properties.name}: Schule fehlt`);
    assert.equal(areaAt([school.lng, school.lat])[0]?.properties.name, feature.properties.name, school.officialName);
  }
});
