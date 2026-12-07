"use client";

import { useEffect, useMemo, useState } from "react";
import { type Boundaries, loadDistrictBoundaries } from "@/lib/boundaries";

export type DistrictShape = { name: string; path: string; cx: number; cy: number };

type Ring = number[][];

const mercator = ([lng, lat]: number[]) => {
  const phi = (lat * Math.PI) / 180;
  return [(lng * Math.PI) / 180, Math.log(Math.tan(Math.PI / 4 + phi / 2))];
};

function ringsOf(geometry: GeoJSON.Geometry): Ring[][] {
  if (geometry.type === "Polygon") return [geometry.coordinates as Ring[]];
  if (geometry.type === "MultiPolygon") return geometry.coordinates as Ring[][];
  return [];
}

/** Flächenschwerpunkt eines Rings (bereits projiziert) samt Fläche. */
function centroid(ring: Ring) {
  let area = 0;
  let x = 0;
  let y = 0;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const cross = ring[previous][0] * ring[index][1] - ring[index][0] * ring[previous][1];
    area += cross;
    x += (ring[previous][0] + ring[index][0]) * cross;
    y += (ring[previous][1] + ring[index][1]) * cross;
  }
  if (!area) return { area: 0, x: ring[0]?.[0] ?? 0, y: ring[0]?.[1] ?? 0 };
  return { area: Math.abs(area / 2), x: x / (3 * area), y: y / (3 * area) };
}

function project(collection: Boundaries, width: number, height: number, padding: number): DistrictShape[] {
  const projected = collection.features.map((feature) => ({
    name: String(feature.properties?.name ?? ""),
    polygons: ringsOf(feature.geometry).map((polygon) => polygon.map((ring) => ring.map(mercator))),
  }));
  const points = projected.flatMap((feature) => feature.polygons.flat(2));
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const scale = Math.min((width - padding * 2) / (maxX - minX), (height - padding * 2) / (maxY - minY));
  const offsetX = (width - (maxX - minX) * scale) / 2;
  const offsetY = (height - (maxY - minY) * scale) / 2;
  const place = ([x, y]: number[]) => [offsetX + (x - minX) * scale, offsetY + (maxY - y) * scale];

  return projected.map((feature) => {
    const polygons = feature.polygons.map((polygon) => polygon.map((ring) => ring.map(place)));
    const path = polygons
      .flatMap((polygon) => polygon.map((ring) =>
        `${ring.map((point, index) => `${index ? "L" : "M"}${point[0].toFixed(1)},${point[1].toFixed(1)}`).join("")}Z`))
      .join("");
    const largest = polygons
      .map((polygon) => centroid(polygon[0]))
      .sort((first, second) => second.area - first.area)[0];
    return { name: feature.name, path, cx: largest?.x ?? 0, cy: largest?.y ?? 0 };
  });
}

/** Lädt die Stadtteilgrenzen und rechnet sie in Zeichenpfade für eine SVG-Fläche um. */
export function useDistrictShapes(width: number, height: number, padding = 14) {
  const [collection, setCollection] = useState<Boundaries | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadDistrictBoundaries()
      .then((loaded) => { if (!cancelled) setCollection(loaded); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  const shapes = useMemo(() => (collection ? project(collection, width, height, padding) : null), [collection, height, padding, width]);
  return { shapes, failed };
}
