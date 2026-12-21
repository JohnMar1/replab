"use client";

import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  buildExerciseAnalytics,
  compareTrainingAndRestDays,
  exploreRelationship,
  insightStatements,
  type DailyTimelineDay,
  type ImportDiagnostics,
  type RelationshipFeature,
} from "@/lib/analytics/multisource";

const FEATURES: { id: RelationshipFeature; label: string; unit: string }[] = [
  { id: "sleep_minutes", label: "Sleep duration", unit: "min" },
  { id: "sleep_deep_minutes", label: "Deep sleep", unit: "min" },
  { id: "sleep_rem_minutes", label: "REM sleep", unit: "min" },
  { id: "sleep_light_minutes", label: "Light sleep", unit: "min" },
  { id: "steps", label: "Mi Fitness steps", unit: "steps" },
  { id: "energy_kcal", label: "Energy", unit: "kcal" },
  { id: "protein_g", label: "Protein", unit: "g" },
  { id: "carbs_g", label: "Carbohydrate", unit: "g" },
  { id: "fat_g", label: "Fat", unit: "g" },
  { id: "bodyweight_kg", label: "Bodyweight", unit: "kg" },
];

function number(value: number | null, digits = 0): string {
  return value === null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function sumComplete(values: (number | null)[]): number | null {
  if (!values.length || values.some((value) => value === null || !Number.isFinite(value))) return null;
  let total = 0;
  for (const value of values) {
    total += value!;
    if (!Number.isFinite(total)) return null;
  }
  return total;
}

function MetricCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <article className="surface-card p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 font-mono text-2xl font-bold text-ink">{value}</p>
      <p className="mt-1 text-xs text-muted">{detail}</p>
    </article>
  );
}

export function MultisourceDashboard({
  initialTimeline,
  diagnostics,
}: {
  initialTimeline: DailyTimelineDay[];
  diagnostics: ImportDiagnostics;
}) {
  const [startDate, setStartDate] = useState(initialTimeline[0]?.date ?? "");
  const [endDate, setEndDate] = useState(initialTimeline.at(-1)?.date ?? "");
  const [exerciseName, setExerciseName] = useState("");
  const [feature, setFeature] = useState<RelationshipFeature>("sleep_minutes");
  const [lagDays, setLagDays] = useState(1);
  const [windowDays, setWindowDays] = useState<number | null>(null);

  const timeline = useMemo(
    () => initialTimeline.filter((day) => day.date >= startDate && day.date <= endDate),
    [initialTimeline, startDate, endDate],
  );
  const exerciseAnalytics = useMemo(() => buildExerciseAnalytics(timeline), [timeline]);
  const selectedExercise = exerciseAnalytics.find((exercise) => exercise.name === exerciseName) ?? exerciseAnalytics[0];
  const selectedFeature = FEATURES.find((item) => item.id === feature)!;
  const relation = useMemo(() => selectedExercise
    ? exploreRelationship(initialTimeline, {
        exerciseName: selectedExercise.name,
        exercise: selectedExercise,
        feature,
        lagDays,
        windowDays,
        startDate,
        endDate,
      })
    : null, [initialTimeline, selectedExercise, feature, lagDays, windowDays, startDate, endDate]);
  const heatmap = useMemo(() => FEATURES.map((item) => {
    const result = selectedExercise
      ? exploreRelationship(initialTimeline, {
          exerciseName: selectedExercise.name,
          exercise: selectedExercise,
          feature: item.id,
          lagDays,
          windowDays,
          startDate,
          endDate,
        })
      : null;
    return { feature: item, result };
  }), [initialTimeline, selectedExercise, lagDays, windowDays, startDate, endDate]);
  const comparisons = useMemo(() => compareTrainingAndRestDays(timeline), [timeline]);
  const allExerciseAnalytics = useMemo(() => buildExerciseAnalytics(initialTimeline), [initialTimeline]);
  const statements = insightStatements(diagnostics, allExerciseAnalytics);
  const allWorkouts = timeline.flatMap((day) => day.workouts).sort((a, b) => b.start.localeCompare(a.start));

  const performanceData = selectedExercise?.observations.map((observation) => ({
    label: observation.date.slice(5),
    fullDate: observation.date,
    e1rm: observation.e1rmKg,
    volume: observation.volumeKg,
    load: observation.maxWorkingLoadKg,
    workoutId: observation.workoutId,
    title: observation.title,
  })) ?? [];
  const contextData = timeline.map((day) => ({
    label: day.date.slice(5),
    date: day.date,
    sleep: sumComplete(day.sleep.map((session) => session.asleep_minutes)),
    energy: day.nutrition?.energy_kcal ?? null,
    protein: day.nutrition?.protein_g ?? null,
    steps: day.steps.miFitness,
    weight: day.weightKg,
  }));
  const overview = {
    workoutCount: allWorkouts.length,
    workingSets: allWorkouts.reduce((sum, workout) => sum + workout.sets.filter((set) => set.set_type !== "warmup").length, 0),
    averageSleep: timeline
      .map((day) => sumComplete(day.sleep.map((session) => session.asleep_minutes)))
      .filter((value): value is number => value !== null),
    averageSteps: timeline.map((day) => day.steps.miFitness).filter((v): v is number => v !== null),
    latestWeight: [...timeline].reverse().find((day) => day.weightKg !== null)?.weightKg ?? null,
    averageEnergy: timeline.map((day) => day.nutrition?.energy_kcal ?? null).filter((v): v is number => v !== null),
  };
  const mean = (values: number[]) =>
    values.length ? values.reduce((sum, value) => sum + value / values.length, 0) : null;

  return (
    <div className="grid min-w-0 max-w-full gap-5 overflow-x-clip">
      <section className="surface-card grid min-w-0 gap-3 p-4 md:grid-cols-[1fr_1fr_1.2fr] md:items-end" aria-label="Analytics filters">
        <label className="grid gap-1 text-xs font-semibold text-muted">
          From
          <input
            className="field-input h-11 w-full min-w-0"
            type="date"
            value={startDate}
            min={initialTimeline[0]?.date}
            max={endDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Through
          <input
            className="field-input h-11 w-full min-w-0"
            type="date"
            value={endDate}
            min={startDate}
            max={initialTimeline.at(-1)?.date}
            onChange={(event) => setEndDate(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Exercise
          <select
            className="field-input h-11 w-full min-w-0"
            value={selectedExercise?.name ?? ""}
            onChange={(event) => setExerciseName(event.target.value)}
          >
            {exerciseAnalytics.map((exercise) => (
              <option key={exercise.name} value={exercise.name}>{exercise.name}</option>
            ))}
          </select>
        </label>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Overview">
        <MetricCard
          label="Workouts"
          value={String(overview.workoutCount)}
          detail={`${overview.workingSets.toLocaleString()} non-warmup sets`}
        />
        <MetricCard
          label="Average sleep"
          value={`${number(mean(overview.averageSleep), 0)} min`}
          detail="Per valid wake day; sessions are totaled by date"
        />
        <MetricCard
          label="Average daily steps"
          value={number(mean(overview.averageSteps))}
          detail="Mi Fitness only; phone totals are not added"
        />
        <MetricCard
          label="Latest bodyweight"
          value={`${number(overview.latestWeight, 1)} kg`}
          detail={`Energy average: ${number(mean(overview.averageEnergy))} kcal; historical only`}
        />
      </section>

      <section className="surface-card p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold">Training performance</h2>
            <p className="mt-1 text-sm text-muted">
              {selectedExercise
                ? `${selectedExercise.name} · ${selectedExercise.workoutCount} sessions · ${selectedExercise.frequencyPerWeek.toFixed(1)} sessions per 7 days in range`
                : "No exercise observations"}
              {" · "}Epley estimated 1RM; estimates are not tested maxes.
            </p>
          </div>
          {selectedExercise ? (
            <p className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
              Epley PR {number(selectedExercise.personalBestE1rmKg, 1)} kg · actual single PR {number(selectedExercise.personalBestSingleKg, 1)} kg
            </p>
          ) : null}
        </div>
        <div role="img" aria-label="Estimated one-rep maximum trend" className="mt-4 h-64 min-w-0">
          {performanceData.some((point) => point.e1rm !== null) ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={performanceData}>
                <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" minTickGap={22} tick={{ fill: "var(--muted)", fontSize: 11 }} />
                <YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} />
                <Tooltip
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.fullDate ?? ""}
                  formatter={(value, name) => [
                    typeof value === "number" ? `${number(value, 1)} kg` : "—",
                    String(name),
                  ]}
                />
                <Line type="linear" dataKey="e1rm" name="Epley e1RM" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                <Line type="linear" dataKey="load" name="Heaviest working load" stroke="#7b8490" strokeWidth={1.8} dot={{ r: 2 }} connectNulls={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : <p className="grid h-full place-items-center text-sm text-muted">No valid loaded working-set reps for this exercise and range.</p>}
        </div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <caption className="sr-only">Exercise performance observations</caption>
            <thead className="text-muted">
              <tr>
                <th className="py-2">Date</th>
                <th>Session</th>
                <th>Duration (min)</th>
                <th>Working sets</th>
                <th>Volume (kg·reps)</th>
                <th>Max load (kg)</th>
                <th>Epley e1RM</th>
                <th>Actual single</th>
              </tr>
            </thead>
            <tbody>
              {selectedExercise?.observations.map((row) => (
                <tr key={row.workoutId} className="border-t border-line">
                  <td className="py-2">{row.date}</td>
                  <td>{row.title}</td>
                  <td>{number(row.durationMinutes, 1)}</td>
                  <td>{row.workingSetCount}</td>
                  <td>{number(row.volumeKg)}</td>
                  <td>{number(row.maxWorkingLoadKg, 1)}</td>
                  <td>{number(row.e1rmKg, 1)}</td>
                  <td>{number(row.actualSingleKg, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="surface-card p-4 md:p-5">
        <h2 className="font-display text-xl font-bold">Sleep, nutrition and recovery timeline</h2>
        <p className="mt-1 text-sm text-muted">Daily source measurements; gaps remain gaps. These historical records are not dietary or medical recommendations.</p>
        <div role="img" aria-label="Sleep duration and daily energy timeline" className="mt-4 h-64 min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={contextData}>
              <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" minTickGap={22} tick={{ fill: "var(--muted)", fontSize: 11 }} />
              <YAxis yAxisId="minutes" tick={{ fill: "var(--muted)", fontSize: 10 }} />
              <YAxis yAxisId="energy" orientation="right" tick={{ fill: "var(--muted)", fontSize: 10 }} />
              <Tooltip labelFormatter={(_, payload) => payload?.[0]?.payload?.date ?? ""} />
              <Line yAxisId="minutes" type="linear" dataKey="sleep" name="Sleep (minutes)" stroke="#6f73d2" dot={false} connectNulls={false} isAnimationActive={false} />
              <Line yAxisId="energy" type="linear" dataKey="energy" name="Energy (kcal)" stroke="var(--accent)" dot={false} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <caption className="mb-2 text-left text-sm font-bold">
                Daily and 7-day rolling measurements · nutrition source:{" "}
                {timeline.find((day) => day.nutritionSource)?.nutritionSource ?? "not recorded"}
              </caption>
              <thead className="text-muted">
                <tr>
                  <th className="py-2">Date</th>
                  <th>Energy kcal</th>
                  <th>7d avg kcal</th>
                  <th>Protein g</th>
                  <th>7d avg protein</th>
                  <th>Carbs g</th>
                  <th>Fat g</th>
                  <th>Steps</th>
                  <th>7d avg steps</th>
                  <th>Sleep min</th>
                  <th>7d avg sleep</th>
                  <th>Weight kg</th>
                  <th>7d avg weight</th>
                </tr>
              </thead>
              <tbody>
                {timeline.map((day) => (
                  <tr key={day.date} className="border-t border-line">
                    <td className="py-2">{day.date}</td>
                    <td>{number(day.nutrition?.energy_kcal ?? null)}</td>
                    <td>{number(day.rolling.energyKcal7d)}</td>
                    <td>{number(day.nutrition?.protein_g ?? null, 1)}</td>
                    <td>{number(day.rolling.proteinG7d, 1)}</td>
                    <td>{number(day.nutrition?.carbs_g ?? null, 1)}</td>
                    <td>{number(day.nutrition?.fat_g ?? null, 1)}</td>
                    <td>{number(day.steps.miFitness)}</td>
                    <td>{number(day.rolling.steps7d)}</td>
                    <td>{number(sumComplete(day.sleep.map((session) => session.asleep_minutes)))}</td>
                    <td>{number(day.rolling.sleepMinutes7d)}</td>
                    <td>{number(day.weightKg, 1)}</td>
                    <td>{number(day.rolling.weightKg7d, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid content-start gap-2">
            <h3 className="text-sm font-bold">Sleep stages by wake day</h3>
            {timeline.filter((day) => day.sleep.length).map((day) => <details key={day.date} className="rounded-lg border border-line px-3 py-2"><summary className="cursor-pointer text-xs font-semibold">{day.date} · {number(sumComplete(day.sleep.map((session) => session.asleep_minutes)))} asleep minutes</summary><ul className="mt-2 grid gap-1 text-xs text-muted">{day.sleep.map((session) => <li key={`${session.id}-${session.start}`}>{session.source} · <time dateTime={session.start}>{session.start}</time> to <time dateTime={session.end}>{session.end}</time> · {session.stages.length} stage intervals · stages: {Object.entries(session.stage_minutes).map(([name, value]) => `${name} ${number(value)}m`).join(", ") || "not classified"}</li>)}</ul></details>)}
          </div>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <article className="surface-card p-4 md:p-5">
          <h2 className="font-display text-xl font-bold">Performance relationship explorer</h2>
          <p className="mt-1 text-sm text-muted">Prior-day context paired with one Epley estimate per workout. Same-day values are excluded because their availability time is unknown.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-xs font-semibold text-muted">Prior days<select className="field-input h-10" value={lagDays} onChange={(event) => setLagDays(Number(event.target.value))}>{[1, 2, 3, 4, 5, 6, 7].map((lag) => <option key={lag} value={lag}>{lag} day{lag === 1 ? "" : "s"}</option>)}</select></label>
            <label className="grid gap-1 text-xs font-semibold text-muted">Rolling window<select className="field-input h-10" value={windowDays ?? "all"} onChange={(event) => setWindowDays(event.target.value === "all" ? null : Number(event.target.value))}><option value="all">All filtered dates</option><option value="30">30 days</option><option value="60">60 days</option><option value="90">90 days</option></select></label>
            <label className="grid gap-1 text-xs font-semibold text-muted">Feature<select className="field-input h-10" value={feature} onChange={(event) => setFeature(event.target.value as RelationshipFeature)}>{FEATURES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          </div>
          {relation ? <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2"><p><b>Pearson:</b> {number(relation.pearson, 3)} · <b>Spearman:</b> {number(relation.spearman, 3)}</p><p><b>Time-adjusted Pearson:</b> {number(relation.timeAdjustedPearson, 3)} · n={relation.n}, missing={relation.missing}</p><p><b>95% Fisher interval:</b> {relation.confidence95 ? `${number(relation.confidence95[0], 3)} to ${number(relation.confidence95[1], 3)}` : "not available"}</p><p><b>Effect size:</b> {relation.effectSize}; x-axis {selectedFeature.label} ({selectedFeature.unit})</p></div> : null}
          <div role="img" aria-label={`${selectedFeature.label} versus estimated one-rep maximum scatterplot`} className="mt-3 h-56 min-w-0">
            {relation?.pairs.length ? <ResponsiveContainer width="100%" height="100%"><ScatterChart><CartesianGrid stroke="var(--line)" /><XAxis type="number" dataKey="x" name={selectedFeature.label} label={{ value: `${selectedFeature.label} (${selectedFeature.unit})`, position: "insideBottom", offset: -2 }} tick={{ fill: "var(--muted)", fontSize: 10 }} /><YAxis type="number" dataKey="y" name="Epley e1RM kg" label={{ value: "Epley e1RM kg", angle: -90, position: "insideLeft" }} tick={{ fill: "var(--muted)", fontSize: 10 }} /><Tooltip cursor={{ strokeDasharray: "3 3" }} /><Scatter data={relation.pairs} fill="var(--accent)" /></ScatterChart></ResponsiveContainer> : <p className="grid h-full place-items-center text-sm text-muted">No paired observations for this selection.</p>}
          </div>
          <ul className="mt-2 grid gap-1 text-xs text-muted">{relation?.warnings.map((warning) => <li key={warning}>• {warning}</li>)}</ul>
        </article>

        <article className="surface-card p-4 md:p-5">
          <h2 className="font-display text-xl font-bold">Correlation heatmap</h2>
          <p className="mt-1 text-sm text-muted">Pearson r, prior {lagDays}-day values against the selected exercise. Small samples and multiple comparisons limit interpretation.</p>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {heatmap.map(({ feature: item, result }) => {
              const r = result?.pearson ?? null;
              const alpha = r === null ? 0.06 : 0.12 + Math.abs(r) * 0.35;
              const color = r === null ? "var(--bg)" : r >= 0 ? `rgba(36, 132, 103, ${alpha})` : `rgba(193, 81, 75, ${alpha})`;
              return <button type="button" key={item.id} onClick={() => setFeature(item.id)} className={`min-h-16 rounded-lg border p-2 text-left ${feature === item.id ? "border-accent" : "border-line"}`} style={{ backgroundColor: color }}><span className="block text-xs font-semibold">{item.label}</span><span className="font-mono text-sm">{number(r, 2)} · n={result?.n ?? 0}</span></button>;
            })}
          </div>
          <p className="mt-2 text-xs text-muted">Green = positive Pearson r; red = negative Pearson r; stronger tint = larger absolute r. Each cell shows its paired sample count.</p>
        </article>
      </section>

      <section className="surface-card p-4 md:p-5">
        <h2 className="font-display text-xl font-bold">Training versus rest days</h2>
        <p className="mt-1 text-sm text-muted">Median observed values only; not an estimate of training’s effect.</p>
        <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[600px] text-left text-sm"><thead className="text-xs text-muted"><tr><th className="py-2">Measurement</th><th>Training median (n)</th><th>Rest median (n)</th><th>Difference</th></tr></thead><tbody>{comparisons.map((row) => <tr key={row.metric} className="border-t border-line"><td className="py-2 font-semibold">{row.metric}</td><td>{number(row.trainingMedian, 1)} ({row.trainingN})</td><td>{number(row.restMedian, 1)} ({row.restN})</td><td>{number(row.difference, 1)}</td></tr>)}</tbody></table></div>
      </section>

      <section className="surface-card p-4 md:p-5">
        <h2 className="font-display text-xl font-bold">Verified observations · full dataset</h2>
        <ul className="mt-3 grid gap-2 text-sm">{statements.map((statement) => <li key={statement} className="rounded-lg bg-bg p-3">{statement}</li>)}</ul>
        <p className="mt-3 text-xs text-muted">Import diagnostics: {diagnostics.duplicateDates.length} duplicate dates, {diagnostics.duplicateDateFieldConflicts.length} conflicting duplicate-date aggregates, {diagnostics.duplicateWorkoutKeys.length} duplicate workout keys ({diagnostics.duplicateWorkoutMetadataConflicts.length} metadata conflicts), {diagnostics.duplicateWorkoutSetKeys.length} repeated workout set keys ({diagnostics.duplicateWorkoutSetConflicts.length} conflicts), {diagnostics.overlappingSleepSessionsCollapsed} overlapping sleep sessions collapsed, {diagnostics.duplicateFoodCandidates} possible duplicate food entries, {diagnostics.nutritionEnergyRoundingDays} daily energy rounding differences over 1 kcal. Food candidates and source daily totals are preserved, not silently replaced.</p>
      </section>

      <section className="surface-card p-4 md:p-5">
        <h2 className="font-display text-xl font-bold">Workout drill-down</h2>
        <div className="mt-3 grid gap-2">{allWorkouts.map((workout) => <details key={workout.id} className="rounded-lg border border-line px-3 py-2"><summary className="cursor-pointer text-sm font-semibold">{workout.date} · {workout.title} · {workout.sets.length} sets · {number(workout.durationMinutes)} min</summary><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead className="text-muted"><tr><th className="py-2">Exercise</th><th>Type</th><th>Load kg</th><th>Reps</th><th>Duration sec</th><th>RPE</th><th>Source</th></tr></thead><tbody>{workout.sets.map((set, index) => <tr key={`${workout.id}-${index}`} className="border-t border-line"><td className="py-2">{set.exercise_title}</td><td>{set.set_type}</td><td>{number(set.weight_kg, 1)}</td><td>{number(set.reps, 1)}</td><td>{number(set.duration_seconds, 0)}</td><td>{number(set.rpe, 1)}</td><td>{set.source}</td></tr>)}</tbody></table></div></details>)}</div>
      </section>
    </div>
  );
}
