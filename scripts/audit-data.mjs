// Prüft das Datenmodell der Seite auf innere Stimmigkeit.
// Aufruf: npm run audit:data   (Exit-Code 1 bei Fehlern)

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));

const dashboard = read("src/data/dashboard-data.json");
const addresses = read("src/data/facility-addresses.json");
const catchments = read("src/data/facility-school-catchments.json");
const schools = read("src/data/school-locations.json");
const boundaries = read("public/data/mainz-stadtteile.geojson");

const errors = [];
const warnings = [];
const notes = [];
const key = (item) => `${item.district}::${item.name}`;
const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);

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

const { city, districts, facilities, measures } = dashboard;
const years = city.years;

// ---- Struktur
if (districts.length !== 15) errors.push(`Erwartet 15 Stadtteile, gefunden ${districts.length}`);
for (const series of ["children", "places", "u2Demand", "ue2Children", "u2Places", "ue2Places"]) {
  if (city[series].length !== years.length) errors.push(`city.${series}: ${city[series].length} Werte für ${years.length} Jahre`);
}
for (const district of districts) {
  for (const series of ["u2Demand", "ue2Children", "u2Places", "ue2Places"]) {
    if (district[series].length !== years.length) errors.push(`${district.name}.${series}: falsche Länge`);
    if (district[series].some((value) => !Number.isFinite(value) || value < 0)) errors.push(`${district.name}.${series}: ungültiger Wert`);
  }
}

// ---- Stadt = Summe der Stadtteile?
for (const series of ["u2Demand", "ue2Children", "u2Places", "ue2Places"]) {
  years.forEach((year, index) => {
    const total = sum(districts, (district) => district[series][index]);
    const difference = city[series][index] - total;
    if (difference !== 0) {
      (Math.abs(difference) > 5 ? warnings : notes).push(
        `${series} ${year}: Mainz ${city[series][index]} ≠ Summe Stadtteile ${total} (Differenz ${difference})`);
    }
  });
}
years.forEach((year, index) => {
  if (city.children[index] !== city.u2Demand[index] + city.ue2Children[index]) {
    warnings.push(`city.children ${year}: ${city.children[index]} ≠ U2-Bedarf + Ü2-Kinder (${city.u2Demand[index] + city.ue2Children[index]})`);
  }
  if (city.places[index] !== city.u2Places[index] + city.ue2Places[index]) {
    warnings.push(`city.places ${year}: ${city.places[index]} ≠ U2- + Ü2-Plätze (${city.u2Places[index] + city.ue2Places[index]})`);
  }
});
if (city.historicYears.length !== city.historicChildren.length || city.historicYears.length !== city.historicPlaces.length) {
  errors.push("Historische Reihen haben unterschiedliche Längen");
}

// ---- Einrichtungen
const facilityKeys = new Set();
for (const facility of facilities) {
  if (facilityKeys.has(key(facility))) errors.push(`Doppelte Einrichtung: ${key(facility)}`);
  facilityKeys.add(key(facility));
  if (!districts.some((district) => district.name === facility.district)) errors.push(`Unbekannter Stadtteil bei ${key(facility)}`);
  const parts = facility.u2_7h + facility.u2_9h + facility.ue2_7h + facility.ue2_9h + facility.ue6;
  if (parts !== facility.total) errors.push(`${key(facility)}: Teilplätze ${parts} ≠ Gesamt ${facility.total}`);
}
for (const district of districts) {
  const own = facilities.filter((facility) => facility.district === district.name);
  if (own.length !== district.facilityCount) errors.push(`${district.name}: facilityCount ${district.facilityCount} ≠ ${own.length} Einrichtungen`);
  for (const field of ["u2_7h", "u2_9h", "ue2_7h", "ue2_9h", "ue6"]) {
    const total = sum(own, (facility) => facility[field]);
    if (total !== district.capacity[field]) warnings.push(`${district.name}: Kapazität ${field} ${district.capacity[field]} ≠ Summe Einrichtungen ${total}`);
  }
  // Planungsplätze 2025 gegen genehmigte Kapazität (U2 inkl. Tagespflege)
  const u2Capacity = district.capacity.u2_7h + district.capacity.u2_9h + district.daycare;
  if (u2Capacity !== district.u2Places[0]) notes.push(`${district.name}: U2-Plätze 2025 ${district.u2Places[0]} vs. Kapazität+Tagespflege ${u2Capacity}`);
  const ue2Capacity = district.capacity.ue2_7h + district.capacity.ue2_9h;
  if (ue2Capacity !== district.ue2Places[0]) notes.push(`${district.name}: Ü2-Plätze 2025 ${district.ue2Places[0]} vs. Kapazität ${ue2Capacity}`);
}

// ---- Adressen & Koordinaten
const addressKeys = new Set(addresses.map(key));
const districtGeometry = new Map(boundaries.features.map((feature) => [
  feature.properties.name === "Hartenberg-Münchfeld" ? "Hartenberg/Münchfeld" : feature.properties.name,
  feature.geometry,
]));
for (const district of districts) {
  if (!districtGeometry.has(district.name)) errors.push(`Keine Grenze für Stadtteil ${district.name}`);
}
for (const facility of facilities) {
  if (!addressKeys.has(key(facility))) errors.push(`Keine Adresse für ${key(facility)}`);
}
for (const address of addresses) {
  if (!facilityKeys.has(key(address))) errors.push(`Adresse ohne Einrichtung: ${key(address)}`);
  if (!Number.isFinite(address.lat) || !Number.isFinite(address.lng)) { errors.push(`Keine Koordinate: ${key(address)}`); continue; }
  const geometry = districtGeometry.get(address.district);
  if (geometry && !pointInGeometry([address.lng, address.lat], geometry)) {
    const actual = [...districtGeometry.entries()].find(([, item]) => pointInGeometry([address.lng, address.lat], item))?.[0];
    warnings.push(`${key(address)} (${address.address}): Koordinate liegt in ${actual ?? "keinem Stadtteil"}, nicht in ${address.district}`);
  }
}

// ---- Grundschuleinzugsgebiete
const catchmentKeys = new Set(catchments.map(key));
const primaryIds = new Set(schools.filter((school) => school.category === "primary").map((school) => school.id));
for (const facility of facilities) {
  if (!catchmentKeys.has(key(facility))) errors.push(`Kein Grundschuleinzugsgebiet für ${key(facility)}`);
}
for (const item of catchments) {
  if (!facilityKeys.has(key(item))) errors.push(`Einzugsgebiet ohne Einrichtung: ${key(item)}`);
  if (item.schoolId !== null && !primaryIds.has(item.schoolId)) errors.push(`${key(item)}: Schul-ID ${item.schoolId} ist keine Grundschule`);
  const school = schools.find((entry) => entry.id === item.schoolId);
  if (school && school.officialName !== item.schoolCatchment) warnings.push(`${key(item)}: Bezirksname „${item.schoolCatchment}“ ≠ Schulname „${school.officialName}“`);
}
const usedSchools = new Set(catchments.map((item) => item.schoolId));
for (const school of schools.filter((entry) => entry.category === "primary" && entry.publicCatchmentSchool)) {
  if (!usedSchools.has(school.id)) notes.push(`Grundschule ohne zugeordnete Kita: ${school.officialName}`);
}
const schoolIds = new Set();
for (const school of schools) {
  if (schoolIds.has(school.id)) errors.push(`Doppelte Schul-ID ${school.id}`);
  schoolIds.add(school.id);
  if (school.lat < 49.89 || school.lat > 50.04 || school.lng < 8.14 || school.lng > 8.35) warnings.push(`Schule außerhalb von Mainz: ${school.officialName}`);
}

// ---- Maßnahmen
const measureYears = new Set(["2026", "2027", "2028", "2029", "2030 ff."]);
for (const measure of measures) {
  if (!measureYears.has(measure.year)) errors.push(`Maßnahme mit unbekanntem Jahr: ${measure.year} · ${measure.facility}`);
  if (!districts.some((district) => district.name === measure.district)) errors.push(`Maßnahme mit unbekanntem Stadtteil: ${measure.district}`);
  if (measure.u2 + measure.ue2 + measure.ue6 !== measure.total) errors.push(`Maßnahme ${measure.facility} (${measure.year}): U2+Ü2+Ü6 = ${measure.u2 + measure.ue2 + measure.ue6} ≠ Gesamt ${measure.total}`);
}
// Maßnahmen gegen Platzentwicklung der Stadtteile
for (const district of districts) {
  const own = measures.filter((measure) => measure.district === district.name);
  const expectedU2 = sum(own, (measure) => measure.u2);
  const expectedUe2 = sum(own, (measure) => measure.ue2);
  const actualU2 = district.u2Places.at(-1) - district.u2Places[0];
  const actualUe2 = district.ue2Places.at(-1) - district.ue2Places[0];
  if (expectedU2 !== actualU2 || expectedUe2 !== actualUe2) {
    notes.push(`${district.name}: Platzentwicklung 2025→2030 U2 ${actualU2 >= 0 ? "+" : ""}${actualU2} / Ü2 ${actualUe2 >= 0 ? "+" : ""}${actualUe2}, Maßnahmensumme U2 ${expectedU2 >= 0 ? "+" : ""}${expectedU2} / Ü2 ${expectedUe2 >= 0 ? "+" : ""}${expectedUe2}`);
  }
}

// ---- Bericht
const print = (title, list) => { console.log(`\n${title} (${list.length})`); list.forEach((line) => console.log(`  - ${line}`)); };
console.log(`Geprüft: ${districts.length} Stadtteile · ${facilities.length} Einrichtungen · ${addresses.length} Adressen · ${measures.length} Maßnahmen · ${schools.length} Schulen`);
print("FEHLER", errors);
print("WARNUNGEN", warnings);
print("HINWEISE", notes);
process.exit(errors.length ? 1 : 0);
