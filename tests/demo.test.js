import { test } from "vitest";
import assert from "node:assert/strict";
import { catalog, starterRoutine } from "../lib/exercises/catalog.js";
import { optionalNumber, startWorkout, validSet } from "../lib/workouts/workout.js";
import { compareGroups, estimateOneRepMax, exerciseObservations } from "../lib/analytics/metrics.js";
import { syntheticWorkouts } from "../fixtures/workouts.js";

test("empty numeric input stays unknown and explicit zero is a valid load", () => {
  for (const input of ["", " ", null, undefined, "Infinity", -1, false]) {
    assert.equal(optionalNumber(input), null);
  }
  assert.equal(optionalNumber("0"), 0);
  assert.equal(validSet({ load: "", reps: "5" }, "load"), false);
  assert.equal(validSet({ load: "0", reps: "5" }, "load"), true);
  assert.equal(validSet({ reps: "5" }, "reps"), true);
  assert.equal(validSet({ reps: "3.5" }, "reps"), false);
});

test("routine targets are snapshots and never populate actual performance", () => {
  let index = 0;
  const routine = structuredClone(starterRoutine);
  const draft = startWorkout({ routine, id: () => String(index++), now: "2026-12-17T17:00:00Z", timezone: "Europe/Prague" });
  routine.title = "Renamed";
  routine.exercises[0].minReps = 15;

  assert.equal(draft.title, "Full body");
  assert.equal(draft.timezone, "Europe/Prague");
  assert.equal(draft.exercises[0].sets[0].target.min, 5);
  assert.equal(draft.exercises[0].sets[0].reps, "");
  assert.equal(draft.exercises[0].sets[0].completedAt, null);
});

test("Epley requires a completed comparable working set with one to ten reps", () => {
  const set = { load: "90", reps: "5", type: "normal", completedAt: "2026-12-17T17:00:00Z" };
  assert.equal(estimateOneRepMax(set, catalog.bench), 105);
  assert.equal(estimateOneRepMax({ ...set, reps: "1" }, catalog.bench), 90);
  for (const change of [{ completedAt: null }, { type: "warmup" }, { type: "drop" }, { reps: "11" }, { load: "0" }]) {
    assert.equal(estimateOneRepMax({ ...set, ...change }, catalog.bench), null);
  }
  assert.equal(estimateOneRepMax(set, catalog.pullup), null);
  assert.equal(estimateOneRepMax(set, { ...catalog.bench, convention: null }), null);
});

test("every completed workout contributes at most one observation", () => {
  const original = syntheticWorkouts[0];
  const duplicate = { ...original, exercises: [...original.exercises, ...original.exercises] };
  const draft = { ...original, id: "in-progress", endAt: null };
  const observations = exerciseObservations([draft, duplicate], "bench");
  assert.equal(observations.length, 1);
  assert.equal(observations[0].id, original.id);
});

test("missing caffeine stays outside both groups and small groups suppress the difference", () => {
  const classify = (context) => typeof context?.caffeineUsed === "boolean" ? Number(!context.caffeineUsed) : null;
  const observations = exerciseObservations(syntheticWorkouts, "bench");
  const comparison = compareGroups(observations, classify);
  assert.deepEqual(comparison.groups.map(({ n }) => n), [6, 5]);
  assert.equal(comparison.missing, 1);
  assert.equal(comparison.status, "Exploratory comparison");
  assert.ok(comparison.difference > 0);
  assert.equal(compareGroups(observations.slice(0, 3), classify).difference, null);
});
