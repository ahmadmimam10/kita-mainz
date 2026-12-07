import { CITY_NAME, dashboard, years } from "@/lib/data";
import {
  type CapacityDirection,
  type CohortAge,
  type CohortFrequency,
  DEFAULT_DEMAND_TARGETS,
  type DemandTargets,
  parseSignedInteger,
  reweightU2Demand,
  scenarioCohortImpact,
  signedCapacityChange,
} from "@/lib/simulator-model";

export type CapacityAction = {
  id: number;
  direction: CapacityDirection;
  district: string;
  name: string;
  /** Eingabefelder bleiben Text, damit sie sich leeren lassen. */
  u2: string;
  ue2: string;
  year: number;
};

export type PopulationAction = {
  id: number;
  age: CohortAge;
  delta: string;
  frequency: CohortFrequency;
  scope: string;
  year: number;
};

export type ScenarioPoint = {
  name: string;
  year: number;
  u2PlacesBefore: number;
  u2PlacesAfter: number;
  u2DemandBefore: number;
  u2DemandAfter: number;
  u2Before: number;
  u2After: number;
  u2ChildrenChange: number;
  ue2PlacesBefore: number;
  ue2PlacesAfter: number;
  ue2ChildrenBefore: number;
  ue2ChildrenAfter: number;
  ue2DemandAfter: number;
  ue2Before: number;
  ue2After: number;
  ue2ChildrenChange: number;
};

export type Trajectory = { name: string; points: ScenarioPoint[] };

/**
 * Kinder unter zwei Jahren in Mainz (absolut), 2025–2030.
 * Quelle: Kindertagesstättenbedarfsplan 2026, Kap. 2.2.2 „Prognose zum künftigen Betreuungsbedarf“ (S. 8).
 * Diese Reihe steht nicht in dashboard-data.json; sie wird gebraucht, um aus dem veröffentlichten
 * U2-Bedarf die Aufteilung in 0- und 1-Jährige zurückzurechnen, wenn Ausbauziele verändert werden.
 */
export const CITY_U2_CHILDREN = [3808, 3812, 3933, 3970, 4007, 4025];

export function sameTargets(first: DemandTargets, second: DemandTargets = DEFAULT_DEMAND_TARGETS) {
  return first.age0 === second.age0 && first.age1 === second.age1 && first.age2Plus === second.age2Plus;
}

/** Ganze, nicht negative Platzzahl aus einem Eingabefeld. */
export function placeCount(value: string) {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function capacityEffect(action: CapacityAction) {
  return {
    u2: signedCapacityChange(action.direction, placeCount(action.u2)),
    ue2: signedCapacityChange(action.direction, placeCount(action.ue2)),
  };
}

export function supplyPercent(places: number, demand: number) {
  return demand <= 0 ? 100 : (places / demand) * 100;
}

/**
 * U2-Bedarf eines Gebiets mit veränderten Ausbauzielen. Für Stadtteile wird die Altersstruktur
 * der Gesamtstadt (Verhältnis 0- zu 1-Jährige) angesetzt, weil der Plan sie je Stadtteil nicht ausweist.
 */
function u2DemandWithTargets(defaultDemand: number, yearIndex: number, targets: DemandTargets) {
  const cityDefault = dashboard.city.u2Demand[yearIndex];
  const cityTargeted = reweightU2Demand(cityDefault, CITY_U2_CHILDREN[yearIndex], targets);
  return defaultDemand * (cityTargeted / cityDefault);
}

function calculate(
  name: string,
  yearIndex: number,
  targets: DemandTargets,
  capacityActions: CapacityAction[],
  populationActions: PopulationAction[],
): ScenarioPoint {
  const year = years[yearIndex];
  const isCity = name === CITY_NAME;
  const source = isCity ? dashboard.city : dashboard.districts.find((district) => district.name === name)!;
  const custom = !sameTargets(targets);

  const capacity = capacityActions
    .filter((action) => action.year <= year && (isCity || action.district === name))
    .reduce((sum, action) => {
      const effect = capacityEffect(action);
      return { u2: sum.u2 + effect.u2, ue2: sum.ue2 + effect.ue2 };
    }, { u2: 0, ue2: 0 });

  const population = populationActions
    .filter((action) => isCity || action.scope === name)
    .reduce((sum, action) => {
      const impact = scenarioCohortImpact(action, year, targets);
      if (!impact) return sum;
      const u2Children = "u2Children" in impact ? impact.u2Children : impact.age <= 1 ? impact.children : 0;
      const ue2Children = "ue2Children" in impact ? impact.ue2Children : impact.age >= 2 ? impact.children : 0;
      return {
        u2: sum.u2 + impact.u2,
        ue2: sum.ue2 + impact.ue2,
        u2Children: sum.u2Children + u2Children,
        ue2Children: sum.ue2Children + ue2Children,
      };
    }, { u2: 0, ue2: 0, u2Children: 0, ue2Children: 0 });

  const u2PlacesBefore = source.u2Places[yearIndex];
  const u2DemandBefore = source.u2Demand[yearIndex];
  const ue2PlacesBefore = source.ue2Places[yearIndex];
  const ue2ChildrenBefore = source.ue2Children[yearIndex];

  // Ohne geänderte Ausbauziele bleibt der veröffentlichte Bedarf exakt erhalten (keine Rundungsreste).
  const u2Targeted = custom ? u2DemandWithTargets(u2DemandBefore, yearIndex, targets) : u2DemandBefore;
  const ue2Targeted = ue2ChildrenBefore * targets.age2Plus;

  const u2PlacesAfter = Math.max(0, u2PlacesBefore + capacity.u2);
  const u2DemandAfter = Math.max(0, u2Targeted + population.u2);
  const ue2PlacesAfter = Math.max(0, ue2PlacesBefore + capacity.ue2);
  const ue2ChildrenAfter = Math.max(0, ue2ChildrenBefore + population.ue2Children);
  const ue2DemandAfter = Math.max(0, ue2Targeted + population.ue2);

  return {
    name,
    year,
    u2PlacesBefore,
    u2PlacesAfter,
    u2DemandBefore,
    u2DemandAfter,
    u2Before: supplyPercent(u2PlacesBefore, u2DemandBefore),
    u2After: supplyPercent(u2PlacesAfter, u2DemandAfter),
    u2ChildrenChange: population.u2Children,
    ue2PlacesBefore,
    ue2PlacesAfter,
    ue2ChildrenBefore,
    ue2ChildrenAfter,
    ue2DemandAfter,
    ue2Before: supplyPercent(ue2PlacesBefore, ue2ChildrenBefore),
    ue2After: supplyPercent(ue2PlacesAfter, ue2DemandAfter),
    ue2ChildrenChange: population.ue2Children,
  };
}

/** Zeitreihen für die Gesamtstadt und alle Stadtteile. */
export function buildTrajectories(
  targets: DemandTargets,
  capacityActions: CapacityAction[],
  populationActions: PopulationAction[],
): Trajectory[] {
  return [CITY_NAME, ...dashboard.districts.map((district) => district.name)].map((name) => ({
    name,
    points: years.map((_, index) => calculate(name, index, targets, capacityActions, populationActions)),
  }));
}

export function populationDelta(action: PopulationAction) {
  return parseSignedInteger(action.delta);
}

/** Weicht das Szenario irgendwo sichtbar vom Bedarfsplan ab? */
export function differs(first: number[], second: number[]) {
  return first.some((value, index) => Math.abs(value - second[index]) > 0.049);
}
