import fs from "node:fs";
import path from "node:path";
import { type Boundaries, canonicalDistrictName } from "@/lib/boundaries";
import { build, type Model } from "@/lib/city-model";
import { OverviewView } from "@/views/overview";

let cached: Model | undefined;

/**
 * Das Stadtmodell entsteht beim Bauen der Seite aus der Grenzdatei – nicht im Browser. So steht die Karte schon im
 * ausgelieferten HTML und erscheint mit dem ersten Bild, statt erst nach Skript, Nachladen und Rechnen.
 */
function cityModel() {
  if (cached) return cached;
  const collection = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public", "data", "mainz-stadtteile.geojson"), "utf8")) as Boundaries;
  cached = build({
    ...collection,
    features: collection.features.map((feature) => ({ ...feature, properties: { ...feature.properties, name: canonicalDistrictName(String(feature.properties?.name ?? "")) } })),
  });
  return cached;
}

export default function Page() {
  return <OverviewView model={cityModel()} />;
}
