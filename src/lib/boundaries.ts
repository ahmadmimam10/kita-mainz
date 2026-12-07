import { asset } from "./paths";
import { SOCIAL_ROOMS } from "./social-rooms";

export type Boundaries = GeoJSON.FeatureCollection;

let districtPromise: Promise<Boundaries> | null = null;
let socialPromise: Promise<Boundaries> | null = null;

/** Name aus der Grenzdatei → Schreibweise im Bedarfsplan. */
export function canonicalDistrictName(name: string) {
  return name === "Hartenberg-Münchfeld" ? "Hartenberg/Münchfeld" : name;
}

export function loadDistrictBoundaries() {
  if (!districtPromise) {
    districtPromise = fetch(asset("/data/mainz-stadtteile.geojson"))
      .then((response) => {
        if (!response.ok) throw new Error("Stadtteilgrenzen konnten nicht geladen werden.");
        return response.json() as Promise<Boundaries>;
      })
      .then((collection) => ({
        ...collection,
        features: collection.features.map((feature) => ({
          ...feature,
          properties: { ...feature.properties, name: canonicalDistrictName(String(feature.properties?.name ?? "")) },
        })),
      }))
      .catch((error) => { districtPromise = null; throw error; });
  }
  return districtPromise;
}

/** Sozialräume entstehen durch Verschmelzen der zugehörigen Stadtteilflächen. */
export function loadSocialRoomBoundaries() {
  if (!socialPromise) {
    socialPromise = Promise.all([loadDistrictBoundaries(), import("polygon-clipping")])
      .then(([districts, clipping]) => ({
        type: "FeatureCollection" as const,
        features: SOCIAL_ROOMS.map((room) => {
          const polygons = districts.features
            .filter((feature) => room.districts.includes(String(feature.properties?.name ?? "")))
            .flatMap((feature) => {
              if (feature.geometry.type === "Polygon") return [feature.geometry.coordinates];
              if (feature.geometry.type === "MultiPolygon") return feature.geometry.coordinates;
              return [];
            }) as [number, number][][][];
          const coordinates = polygons.length ? clipping.default.union(polygons[0], ...polygons.slice(1)) : [];
          return {
            type: "Feature" as const,
            properties: { id: room.id, name: room.name, short: room.short, districts: room.districts },
            geometry: { type: "MultiPolygon" as const, coordinates },
          };
        }),
      }))
      .catch((error) => { socialPromise = null; throw error; });
  }
  return socialPromise;
}

/** Linienfarbe der Grundschulbezirke – eine Farbe für alle, unterscheidbar von Stadtteilen (Tinte) und Sozialräumen (Violett). */
export const CATCHMENT_LINE = "#1f7a4d";
/** dieselbe Linie auf dunklem Grund (Luftbild) */
export const CATCHMENT_LINE_ON_DARK = "#8ff0b5";

let catchmentPromise: Promise<CatchmentCollection> | null = null;

/** Hinweis zur Herkunft der Bezirksgrenzen – steht auch in der Datei selbst (Feld „note“). */
export const CATCHMENT_NOTE = "Grundschulbezirke: nachgezeichnet nach der Bekanntmachung im Amtsblatt der Stadt Mainz Nr. 01/2026 (Straßenverlauf: OpenStreetMap). Maßgeblich im Einzelfall ist die Auskunft des Schulamts.";

export type CatchmentCollection = Boundaries & { note?: string; source?: string; approximate?: boolean };

export function catchmentNote(collection: CatchmentCollection | null | undefined) {
  return collection?.note ? `Grundschulbezirke: ${collection.note}` : CATCHMENT_NOTE;
}

/**
 * Flächen der 22 Grundschulbezirke, nachgezeichnet nach der Bekanntmachung des Schulamts
 * im Amtsblatt 01/2026 (siehe scripts/build-catchments.mjs).
 * Eigenschaften je Fläche: nr, name (wie in den Kita-Daten), amtsblatt, grundlage, schoolId, school, areaKm2, kitas.
 */
export function loadCatchmentAreas(): Promise<CatchmentCollection> {
  if (!catchmentPromise) {
    catchmentPromise = fetch(asset("/data/grundschulbezirke.geojson"))
      .then((response) => {
        if (!response.ok) throw new Error("Grundschulbezirke konnten nicht geladen werden.");
        return response.json() as Promise<CatchmentCollection>;
      })
      .catch((error) => { catchmentPromise = null; throw error; });
  }
  return catchmentPromise;
}
