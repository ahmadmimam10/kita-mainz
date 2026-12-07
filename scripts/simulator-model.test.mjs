import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSignedIntegerInput,
  cohortImpact,
  cohortStageLabel,
  demandRateForAge,
  parseSignedInteger,
  reweightU2Demand,
  recurringCohortImpact,
  recurringCohortStageLabel,
  scenarioCohortImpact,
  scenarioCohortStageLabel,
  signedCapacityChange,
} from "../src/lib/simulator-model.ts";

test("capacity direction applies a clear positive or negative sign", () => {
  assert.equal(signedCapacityChange("build", 40), 40);
  assert.equal(signedCapacityChange("reduce", 40), -40);
  assert.equal(signedCapacityChange("reduce", -40), 0);
});

test("editable demand targets change every cohort stage", () => {
  const targets = { age0: 0.2, age1: 0.7, age2Plus: 0.9 };
  const action = { age: 0, delta: "100", frequency: "once", year: 2026 };

  assert.equal(demandRateForAge(0, targets), 0.2);
  assert.equal(demandRateForAge(1, targets), 0.7);
  assert.equal(demandRateForAge(4, targets), 0.9);
  assert.equal(scenarioCohortImpact(action, 2026, targets)?.u2, 20);
  assert.equal(scenarioCohortImpact(action, 2027, targets)?.u2, 70);
  assert.equal(scenarioCohortImpact(action, 2028, targets)?.ue2, 90);
  assert.equal(scenarioCohortStageLabel(action, 2028, targets), "2 J. · Ü2 90 %");
});

test("editable targets reweight the published U2 baseline consistently", () => {
  assert.equal(
    Math.round(reweightU2Demand(1271, 3808, {
      age0: 0.11,
      age1: 0.55,
      age2Plus: 1,
    })),
    1271,
  );
  assert.equal(
    Math.round(reweightU2Demand(1271, 3808, {
      age0: 0,
      age1: 0,
      age2Plus: 1,
    })),
    0,
  );
  assert.equal(
    Math.round(reweightU2Demand(1271, 3808, {
      age0: 1,
      age1: 1,
      age2Plus: 1,
    })),
    3808,
  );
});

test("a one-year-old cohort moves from 55 percent U2 to 100 percent Ü2", () => {
  const action = { age: 1, delta: "-500", year: 2027 };

  assert.equal(cohortImpact(action, 2026), null);
  assert.deepEqual(cohortImpact(action, 2027), {
    age: 1,
    children: -500,
    demandRate: 0.55,
    u2: -275,
    ue2: 0,
  });
  assert.deepEqual(cohortImpact(action, 2028), {
    age: 2,
    children: -500,
    demandRate: 1,
    u2: 0,
    ue2: -500,
  });
  assert.equal(cohortImpact(action, 2030)?.age, 4);
  assert.equal(cohortStageLabel(action, 2028), "2 J. · Ü2 100 %");
});

test("a newborn cohort follows 11, 55 and 100 percent through school entry", () => {
  const action = { age: 0, delta: "200", year: 2025 };

  assert.equal(cohortImpact(action, 2025)?.u2, 22);
  assert.equal(cohortImpact(action, 2026)?.u2, 110);
  assert.equal(cohortImpact(action, 2027)?.ue2, 200);
  assert.equal(cohortImpact(action, 2030)?.age, 5);
  assert.equal(cohortImpact(action, 2031), null);
});

test("a five-year-old cohort leaves the model in the following year", () => {
  const action = { age: 5, delta: "-80", year: 2027 };

  assert.equal(cohortImpact(action, 2027)?.ue2, -80);
  assert.equal(cohortImpact(action, 2028), null);
});

test("the signed input accepts an intermediate minus sign", () => {
  assert.equal(acceptSignedIntegerInput("-"), true);
  assert.equal(acceptSignedIntegerInput("-500"), true);
  assert.equal(acceptSignedIntegerInput("500"), true);
  assert.equal(acceptSignedIntegerInput("5x"), false);
  assert.equal(parseSignedInteger("-"), 0);
  assert.equal(parseSignedInteger("-500"), -500);
});

test("a recurring newborn change creates a new cohort every year", () => {
  const action = { age: 0, delta: "-100", year: 2026 };

  assert.equal(recurringCohortImpact(action, 2025), null);
  assert.deepEqual(recurringCohortImpact(action, 2026), {
    cohortCount: 1,
    children: -100,
    stages: [{
      age: 0,
      children: -100,
      demandRate: 0.11,
      originYear: 2026,
      u2: -11,
      ue2: 0,
    }],
    u2: -11,
    u2Children: -100,
    ue2: 0,
    ue2Children: 0,
  });

  const impact2027 = recurringCohortImpact(action, 2027);
  assert.equal(impact2027?.cohortCount, 2);
  assert.equal(impact2027?.u2, -66);
  assert.equal(impact2027?.u2Children, -200);
  assert.equal(impact2027?.ue2, 0);

  const impact2028 = recurringCohortImpact(action, 2028);
  assert.equal(impact2028?.cohortCount, 3);
  assert.equal(impact2028?.u2, -66);
  assert.equal(impact2028?.ue2, -100);
  assert.equal(impact2028?.ue2Children, -100);

  const impact2030 = recurringCohortImpact(action, 2030);
  assert.equal(impact2030?.cohortCount, 5);
  assert.equal(impact2030?.u2, -66);
  assert.equal(impact2030?.ue2, -300);
  assert.equal(recurringCohortStageLabel(action, 2030), "5 Jahrgänge · 0–4 J.");
});

test("a recurring one-year-old change keeps adding future U2 and Ü2 effects", () => {
  const action = { age: 1, delta: "100", year: 2026 };

  assert.equal(recurringCohortImpact(action, 2026)?.u2, 55);
  assert.equal(recurringCohortImpact(action, 2027)?.u2, 55);
  assert.equal(recurringCohortImpact(action, 2027)?.ue2, 100);
  assert.equal(recurringCohortImpact(action, 2030)?.ue2, 400);
});

test("the selected frequency switches between one cohort and annual cohorts", () => {
  const once = { age: 3, delta: "100", frequency: "once", year: 2028 };
  const recurring = { ...once, frequency: "recurring" };

  assert.equal(scenarioCohortImpact(once, 2028)?.ue2, 100);
  assert.equal(scenarioCohortImpact(once, 2029)?.ue2, 100);
  assert.equal(scenarioCohortImpact(once, 2030)?.ue2, 100);
  assert.equal(scenarioCohortStageLabel(once, 2029), "4 J. · Ü2 100 %");

  assert.equal(scenarioCohortImpact(recurring, 2028)?.ue2, 100);
  assert.equal(scenarioCohortImpact(recurring, 2029)?.ue2, 200);
  assert.equal(scenarioCohortImpact(recurring, 2030)?.ue2, 300);
  assert.equal(scenarioCohortStageLabel(recurring, 2030), "3 Jahrgänge · 3–5 J.");
});
