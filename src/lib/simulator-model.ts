export type CohortAge = 0 | 1 | 2 | 3 | 4 | 5;
export type CohortFrequency = "once" | "recurring";
export type CapacityDirection = "build" | "reduce";
export type DemandTargets = {
  age0: number;
  age1: number;
  age2Plus: number;
};

export const DEFAULT_DEMAND_TARGETS: DemandTargets = {
  age0: 0.11,
  age1: 0.55,
  age2Plus: 1,
};

export type CohortAction = {
  age: CohortAge;
  delta: string;
  frequency?: CohortFrequency;
  year: number;
};

export type CohortImpact = {
  age: number;
  children: number;
  demandRate: number;
  u2: number;
  ue2: number;
};

export type RecurringCohortImpact = {
  cohortCount: number;
  children: number;
  stages: Array<CohortImpact & { originYear: number }>;
  u2: number;
  u2Children: number;
  ue2: number;
  ue2Children: number;
};

export function parseSignedInteger(value: string) {
  if (value.trim() === "" || value === "-") return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function acceptSignedIntegerInput(value: string) {
  return value === "" || value === "-" || /^-?\d+$/.test(value);
}

export function signedCapacityChange(direction: CapacityDirection, places: number) {
  const amount = Math.max(0, Number.isFinite(places) ? places : 0);
  if (amount === 0) return 0;
  return direction === "reduce" ? -amount : amount;
}

export function demandRateForAge(
  age: number,
  targets: DemandTargets = DEFAULT_DEMAND_TARGETS,
) {
  if (age === 0) return targets.age0;
  if (age === 1) return targets.age1;
  return targets.age2Plus;
}

export function reweightU2Demand(
  defaultDemand: number,
  totalChildren: number,
  targets: DemandTargets,
) {
  const rateDifference = (
    DEFAULT_DEMAND_TARGETS.age1 - DEFAULT_DEMAND_TARGETS.age0
  );
  const oneYearOldChildren = (
    defaultDemand - DEFAULT_DEMAND_TARGETS.age0 * totalChildren
  ) / rateDifference;
  const zeroYearOldChildren = totalChildren - oneYearOldChildren;
  return (
    zeroYearOldChildren * targets.age0
    + oneYearOldChildren * targets.age1
  );
}

export function cohortImpact(
  action: CohortAction,
  currentYear: number,
  targets: DemandTargets = DEFAULT_DEMAND_TARGETS,
): CohortImpact | null {
  const elapsedYears = currentYear - action.year;
  if (elapsedYears < 0) return null;

  const age = action.age + elapsedYears;
  if (age > 5) return null;

  const children = parseSignedInteger(action.delta);
  const demandRate = demandRateForAge(age, targets);
  const weightedChange = Math.round(children * demandRate * 100) / 100;

  return {
    age,
    children,
    demandRate,
    u2: age <= 1 ? weightedChange : 0,
    ue2: age >= 2 ? weightedChange : 0,
  };
}

export function cohortStageLabel(
  action: CohortAction,
  currentYear: number,
  targets: DemandTargets = DEFAULT_DEMAND_TARGETS,
) {
  if (currentYear < action.year) return "noch nicht wirksam";
  const impact = cohortImpact(action, currentYear, targets);
  if (!impact) return "Schule / nicht mehr kitarelevant";
  const group = impact.age <= 1 ? "U2" : "Ü2";
  return `${impact.age} J. · ${group} ${Math.round(impact.demandRate * 100)} %`;
}

export function recurringCohortImpact(
  action: CohortAction,
  currentYear: number,
  targets: DemandTargets = DEFAULT_DEMAND_TARGETS,
): RecurringCohortImpact | null {
  if (currentYear < action.year) return null;

  const stages = Array.from(
    { length: currentYear - action.year + 1 },
    (_, index) => action.year + index,
  ).flatMap((originYear) => {
    const impact = cohortImpact({ ...action, year: originYear }, currentYear, targets);
    return impact ? [{ ...impact, originYear }] : [];
  });

  if (!stages.length) return null;

  return stages.reduce<RecurringCohortImpact>((sum, stage) => ({
    cohortCount: sum.cohortCount + 1,
    children: sum.children + stage.children,
    stages: [...sum.stages, stage],
    u2: sum.u2 + stage.u2,
    u2Children: sum.u2Children + (stage.age <= 1 ? stage.children : 0),
    ue2: sum.ue2 + stage.ue2,
    ue2Children: sum.ue2Children + (stage.age >= 2 ? stage.children : 0),
  }), {
    cohortCount: 0,
    children: 0,
    stages: [],
    u2: 0,
    u2Children: 0,
    ue2: 0,
    ue2Children: 0,
  });
}

export function recurringCohortStageLabel(
  action: CohortAction,
  currentYear: number,
  targets: DemandTargets = DEFAULT_DEMAND_TARGETS,
) {
  if (currentYear < action.year) return "noch nicht wirksam";
  const impact = recurringCohortImpact(action, currentYear, targets);
  if (!impact) return "keine kitarelevante Kohorte";
  const ages = impact.stages.map((stage) => stage.age);
  const minAge = Math.min(...ages);
  const maxAge = Math.max(...ages);
  const ageLabel = minAge === maxAge ? `${minAge} J.` : `${minAge}–${maxAge} J.`;
  return `${impact.cohortCount} ${impact.cohortCount === 1 ? "Jahrgang" : "Jahrgänge"} · ${ageLabel}`;
}

export function scenarioCohortImpact(
  action: CohortAction,
  currentYear: number,
  targets: DemandTargets = DEFAULT_DEMAND_TARGETS,
) {
  return action.frequency === "once"
    ? cohortImpact(action, currentYear, targets)
    : recurringCohortImpact(action, currentYear, targets);
}

export function scenarioCohortStageLabel(
  action: CohortAction,
  currentYear: number,
  targets: DemandTargets = DEFAULT_DEMAND_TARGETS,
) {
  return action.frequency === "once"
    ? cohortStageLabel(action, currentYear, targets)
    : recurringCohortStageLabel(action, currentYear, targets);
}
