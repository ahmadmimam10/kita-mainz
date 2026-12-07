export type Position = [number, number];
type PolygonLike = { type: string; coordinates?: unknown };

function pointInRing([lng, lat]: Position, ring: Position[]) {
  let inside = false;
  for (let current = 0, previous = ring.length - 1; current < ring.length; previous = current, current += 1) {
    const [currentLng, currentLat] = ring[current];
    const [previousLng, previousLat] = ring[previous];
    const intersects = ((currentLat > lat) !== (previousLat > lat))
      && lng < ((previousLng - currentLng) * (lat - currentLat)) / ((previousLat - currentLat) || Number.EPSILON) + currentLng;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygon(point: Position, polygon: Position[][]) {
  if (!polygon?.[0] || !pointInRing(point, polygon[0])) return false;
  return !polygon.slice(1).some((hole) => pointInRing(point, hole));
}

/** point = [Längengrad, Breitengrad] */
export function pointInGeometry(point: Position, geometry: PolygonLike | null | undefined) {
  if (!geometry) return false;
  if (geometry.type === "Polygon") return pointInPolygon(point, geometry.coordinates as Position[][]);
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates as Position[][][]).some((polygon) => pointInPolygon(point, polygon));
  }
  return false;
}

export function pointInCollection(point: Position, collection: GeoJSON.FeatureCollection | null | undefined) {
  return Boolean(collection?.features?.some((feature) => pointInGeometry(point, feature.geometry as PolygonLike)));
}

export const MAINZ_CENTER: [number, number] = [49.9929, 8.2473];
export const MAINZ_BOUNDS: [[number, number], [number, number]] = [[49.8954762, 8.1430883], [50.0352817, 8.3431435]];

export function insideMainzBox(lat: number, lng: number) {
  return lat >= 49.88 && lat <= 50.06 && lng >= 8.12 && lng <= 8.38;
}
