import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  buildDailyTimeline,
  buildExerciseAnalytics,
  parseMultisourceDataset,
} from "../lib/analytics/multisource";

const file = path.resolve(process.argv[2] ?? "data/local/replab-locked-in-2026.json");
const parsedJson: unknown = JSON.parse(await readFile(file, "utf8"));
const result = parseMultisourceDataset(parsedJson);
if (!result.ok) {
  console.error(`Invalid dataset (${result.issues.length} issue(s)):`);
  for (const issue of result.issues.slice(0, 30)) console.error(`${issue.path || "root"}: ${issue.message}`);
  process.exitCode = 1;
} else {
  const timeline = buildDailyTimeline(result.dataset);
  const exercises = buildExerciseAnalytics(timeline);
  const { diagnostics } = result;
  console.log(JSON.stringify({
    period: result.dataset.period,
    diagnostics: {
      dayCount: diagnostics.dayCount,
      workoutCount: diagnostics.workoutCount,
      setCount: diagnostics.setCount,
      workingSetCount: diagnostics.workingSetCount,
      warmupSetCount: diagnostics.warmupSetCount,
      foodEntryCount: diagnostics.foodEntryCount,
      miFitnessSteps: diagnostics.miFitnessSteps,
      phoneSeparateDays: diagnostics.phoneSeparateDays,
      validSleepDays: diagnostics.validSleepDays,
      sleepSessionCount: diagnostics.sleepSessionCount,
      bodyweightCount: diagnostics.bodyweightCount,
      duplicateDateCount: diagnostics.duplicateDates.length,
      duplicateDateConflictCount: diagnostics.duplicateDateFieldConflicts.length,
      duplicateWorkoutCount: diagnostics.duplicateWorkoutKeys.length,
      duplicateWorkoutMetadataConflictCount: diagnostics.duplicateWorkoutMetadataConflicts.length,
      duplicateWorkoutSetCount: diagnostics.duplicateWorkoutSetKeys.length,
      duplicateWorkoutSetConflictCount: diagnostics.duplicateWorkoutSetConflicts.length,
      duplicateSleepIntervalCount: diagnostics.duplicateSleepIntervals.length,
      overlappingSleepSessionsCollapsed: diagnostics.overlappingSleepSessionsCollapsed,
      duplicateFoodCandidates: diagnostics.duplicateFoodCandidates,
      nutritionEnergyRoundingDays: diagnostics.nutritionEnergyRoundingDays,
      maxNutritionEnergyRoundingDifferenceKcal: diagnostics.maxNutritionEnergyRoundingDifferenceKcal,
      warnings: diagnostics.warnings,
    },
    timelineDays: timeline.length,
    exerciseCount: exercises.length,
  }, null, 2));
}
