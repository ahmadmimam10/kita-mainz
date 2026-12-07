import dashboardJson from "@/data/dashboard-data.json";
import addressJson from "@/data/facility-addresses.json";

export type Dashboard = typeof dashboardJson;
export type District = Dashboard["districts"][number];
export type Facility = Dashboard["facilities"][number];
export type Measure = Dashboard["measures"][number];
export type FacilityAddress = (typeof addressJson)[number];

export const dashboard: Dashboard = dashboardJson;
export const addresses: FacilityAddress[] = addressJson;
export const years = dashboard.city.years;
export const MEASURE_YEARS = ["2026", "2027", "2028", "2029", "2030 ff."] as const;
export const CITY_NAME = "Mainz insgesamt";

export function facilityKey(item: { district: string; name: string }) {
  return `${item.district}::${item.name}`;
}

const addressByKey = new Map(addresses.map((address) => [facilityKey(address), address]));

export function addressFor(facility: { district: string; name: string }) {
  return addressByKey.get(facilityKey(facility));
}

export function districtSlug(name: string) {
  return name
    .toLocaleLowerCase("de")
    .replaceAll("ä", "ae")
    .replaceAll("ö", "oe")
    .replaceAll("ü", "ue")
    .replaceAll("ß", "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function districtPath(name: string) {
  return `/stadtteil/${districtSlug(name)}/`;
}

export function districtBySlug(slug: string) {
  return dashboard.districts.find((district) => districtSlug(district.name) === slug);
}

export type PlanningSeries = Pick<District, "u2Demand" | "ue2Children" | "u2Places" | "ue2Places">;

/** Kennzahlen eines Gebiets für ein Planungsjahr. */
export function supplyAt(series: PlanningSeries, index: number) {
  const demand = series.u2Demand[index] + series.ue2Children[index];
  const places = series.u2Places[index] + series.ue2Places[index];
  return {
    demand,
    places,
    balance: places - demand,
    total: (places / demand) * 100,
    u2: (series.u2Places[index] / series.u2Demand[index]) * 100,
    ue2: (series.ue2Places[index] / series.ue2Children[index]) * 100,
    u2Balance: series.u2Places[index] - series.u2Demand[index],
    ue2Balance: series.ue2Places[index] - series.ue2Children[index],
  };
}

export function operatorLabel(operator: string) {
  return operator === "Freier/sonstiger Träger" ? "Sonstiger freier Träger" : operator;
}

export function googleMapsUrl(address: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

export const content = {
  title: "Kita-Bedarfsplan Mainz",
  edition: "2026",
  subtitle: "Interaktive Arbeitsansicht für Steuerung und Planung",
  footer: "Datenquelle: Landeshauptstadt Mainz, Kindertagesstättenbedarfsplan 2026. Prognosen sind Planungswerte, keine rechtsverbindlichen Zusagen.",
  disclaimer: "Unabhängige Aufbereitung – kein offizielles Angebot der Landeshauptstadt Mainz.",
} as const;
