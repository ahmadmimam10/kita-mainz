import catchmentData from "@/data/facility-school-catchments.json";
import schoolData from "@/data/school-locations.json";

export type SchoolCategory = "primary" | "secondary";

export type School = {
  id: number;
  type: string;
  category: SchoolCategory;
  publicCatchmentSchool: boolean;
  name: string;
  officialName: string;
  street: string;
  postcode: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  coordinateSource: string;
};

export type SchoolGroup = {
  id: string;
  category: SchoolCategory | "mixed";
  lat: number;
  lng: number;
  schools: School[];
};

export type FacilityCatchment = {
  district: string;
  name: string;
  schoolCatchment: string;
  schoolId: number | null;
  distanceToBoundaryMeters: number;
};

const byName = (first: School, second: School) => first.officialName.localeCompare(second.officialName, "de");

export const schools = schoolData as School[];
export const primarySchools = schools.filter((school) => school.category === "primary").sort(byName);
export const secondarySchools = schools.filter((school) => school.category === "secondary").sort(byName);
export const schoolById = new Map(schools.map((school) => [school.id, school]));

/** Mehrere Schulen am selben Standort werden zu einem Kartenpunkt zusammengefasst. */
export function groupSchools(items: School[]): SchoolGroup[] {
  const groups = new Map<string, School[]>();
  for (const school of items) {
    const key = `${school.lat.toFixed(6)}::${school.lng.toFixed(6)}`;
    groups.set(key, [...(groups.get(key) ?? []), school]);
  }
  return Array.from(groups.entries()).map(([id, grouped]) => {
    const categories = new Set(grouped.map((school) => school.category));
    return {
      id,
      category: categories.size === 1 ? grouped[0].category : "mixed",
      lat: grouped[0].lat,
      lng: grouped[0].lng,
      schools: grouped.sort(byName),
    };
  });
}

export const catchments = catchmentData as FacilityCatchment[];
const catchmentByFacility = new Map(catchments.map((item) => [`${item.district}::${item.name}`, item]));

export const catchmentNames = Array.from(new Set(catchments.map((item) => item.schoolCatchment)))
  .sort((first, second) => first.localeCompare(second, "de"));

export function catchmentFor(facility: { district: string; name: string }) {
  return catchmentByFacility.get(`${facility.district}::${facility.name}`);
}

/** Kurzer Anzeigename, z. B. „Eisgrubschule“ statt „Grundschule Mainz-Altstadt Eisgrubschule“. */
export function shortSchoolName(name: string) {
  return name.replace(/^Grundschule\s+/u, "").replace(/^Mainz[- ]/u, "").trim() || name;
}

/** Knapper Name für Kartenbeschriftungen, z. B. „Eisgrubschule“, „Am Gleisberg“, „Drais“. */
export function schoolLabel(name: string) {
  let label = name.replace(/^(Ganztagsschule|Grundschule)\s+/u, "").replace(/\s+Mainz$/u, "").replace(/\s+Mainz[- ]\S+$/u, "").replace(/^Mainz[- ]/u, "");
  const parts = /^(\S+)\s+(.*[Ss]chule)$/u.exec(label);
  if (parts && !/^(Dr\.|Erich|Am|An|im)$/u.test(parts[1])) label = parts[2];
  return (label.charAt(0).toLocaleUpperCase("de") + label.slice(1)).trim() || name;
}

/** Amtlicher Kartendienst der Stadt Mainz für die Grenzen der Grundschulbezirke (WMS). */
export const CATCHMENT_WMS = {
  url: "https://gint.mainz.de/gint1-cgi/mapserv?map=/data/mapbender-int/umn-www/client/a40/a40-schulbezirke.map",
  layer: "gs_bezirk_l",
  bounds: [[49.8947, 8.14136], [50.0363, 8.34379]] as [[number, number], [number, number]],
};

/** Feste, gut unterscheidbare Farbe je Grundschulbezirk. */
const CATCHMENT_HUES = [208, 12, 152, 280, 38, 186, 332, 96, 232, 0, 170, 304, 56, 128, 256, 22, 198, 320, 76, 142, 266, 346, 110, 222, 44];
export function catchmentColor(name: string) {
  const index = Math.max(0, catchmentNames.indexOf(name));
  const hue = CATCHMENT_HUES[index % CATCHMENT_HUES.length];
  return `hsl(${hue} 62% ${index % 2 ? 34 : 42}%)`;
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
  })[character] ?? character);
}
