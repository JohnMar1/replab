import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Plus, Search, Trash2 } from "lucide-react";
import { archiveCustomExerciseAction } from "@/app/actions/exercises";
import { ExerciseCreateForm } from "@/components/exercise-create-form";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { listAccessibleExercises, type ExerciseDTO } from "@/lib/exercises/repository";

export const metadata: Metadata = { title: "Exercise library" };
export const dynamic = "force-dynamic";

const metricLabels: Record<string, string> = {
  load: "Weight + reps",
  reps: "Bodyweight reps",
  weighted_bodyweight: "Weighted bodyweight",
  assisted_bodyweight: "Assisted bodyweight",
  duration: "Duration",
  distance_duration: "Distance + duration",
  distance_load: "Distance + load",
};

const conventionLabels: Record<string, string> = {
  total: "Total load",
  per_side: "Per side",
  per_dumbbell: "Per dumbbell",
};

function ExerciseFacts({ exercise }: { exercise: ExerciseDTO }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[0.68rem] font-medium text-muted">
      <span className="rounded-full border border-line bg-bg px-2 py-0.5">
        {metricLabels[exercise.metric] ?? exercise.metric}
      </span>
      {exercise.convention ? (
        <span className="rounded-full border border-line bg-bg px-2 py-0.5">
          {conventionLabels[exercise.convention] ?? exercise.convention}
        </span>
      ) : null}
      {exercise.equipment ? (
        <span className="rounded-full border border-line bg-bg px-2 py-0.5">{exercise.equipment}</span>
      ) : null}
    </div>
  );
}

export default async function ExercisesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; metric?: string }>;
}) {
  const user = await requireUser();
  const { q = "", metric = "all" } = await searchParams;
  const search = q.trim().slice(0, 80);
  const exercises = await listAccessibleExercises(getDb(), user.id, { search, metric });
  const builtIns = exercises.filter((exercise) => exercise.builtIn);
  const custom = exercises.filter((exercise) => !exercise.builtIn);
  const filtering = search !== "" || metric !== "all";

  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Library"
        title="Exercise library"
        description="Browse the built-in catalog, search by name or equipment, and add private custom exercises."
        actions={
          <Link href="/train" className={buttonVariants({ variant: "secondary" })}>
            Back to Train
          </Link>
        }
      />

      <form method="get" className="surface-card mb-5 grid gap-3 p-4 sm:grid-cols-[1fr_200px_auto]">
        <label className="field-label">
          Search
          <span className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              className="field-input pl-9"
              type="search"
              name="q"
              defaultValue={search}
              placeholder="Bench, dumbbell, cable…"
              maxLength={80}
            />
          </span>
        </label>
        <label className="field-label">
          Exercise type
          <select className="field-input" name="metric" defaultValue={metric}>
            <option value="all">All types</option>
            {Object.entries(metricLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end gap-2">
          <Button type="submit" variant="secondary">
            Filter
          </Button>
          {filtering ? (
            <Link href="/exercises" className={buttonVariants({ variant: "ghost" })}>
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      <details className="surface-card mb-5 p-4 md:p-5">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-bold">
          <span className="grid size-7 place-items-center rounded-lg bg-accent-soft text-accent">
            <Plus aria-hidden="true" className="size-4" />
          </span>
          Create a custom exercise
        </summary>
        <div className="mt-4 border-t border-line pt-4">
          <ExerciseCreateForm />
        </div>
      </details>

      {!filtering && custom.length > 0 ? (
        <section className="mb-6" aria-labelledby="custom-heading">
          <h2 id="custom-heading" className="mb-3 text-base font-bold">
            Your exercises <span className="font-mono text-xs font-normal text-muted">({custom.length})</span>
          </h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {custom.map((exercise) => (
              <li key={exercise.id} className="surface-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold">{exercise.name}</h3>
                    <ExerciseFacts exercise={exercise} />
                  </div>
                  <form action={archiveCustomExerciseAction}>
                    <input type="hidden" name="exerciseId" value={exercise.id} />
                    <Button type="submit" variant="ghost" size="sm" aria-label={`Archive ${exercise.name}`}>
                      <Trash2 aria-hidden="true" className="size-4" />
                      Archive
                    </Button>
                  </form>
                </div>
                {exercise.primaryMuscles.length ? (
                  <p className="mt-2.5 text-xs text-muted">
                    Primary: {exercise.primaryMuscles.join(", ")}
                  </p>
                ) : null}
                {exercise.instructions ? (
                  <p className="mt-1.5 text-xs leading-relaxed text-muted">{exercise.instructions}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="library-heading">
        <h2 id="library-heading" className="mb-3 text-base font-bold">
          {filtering ? "Matching exercises" : "Built-in catalog"}{" "}
          <span className="font-mono text-xs font-normal text-muted">
            ({builtIns.length + (filtering ? custom.length : 0)})
          </span>
        </h2>

        {builtIns.length + custom.length === 0 ? (
          <EmptyState
            icon={<BookOpen aria-hidden="true" className="size-5" />}
            title="No exercises match those filters"
            description="Try a different search term or clear the filters to see the full library."
            action={
              <Link href="/exercises" className={buttonVariants({ variant: "primary" })}>
                Clear filters
              </Link>
            }
          />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {filtering
              ? [...custom, ...builtIns].map((exercise) => (
                  <li key={exercise.id} className="surface-card p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold">{exercise.name}</h3>
                      {!exercise.builtIn ? (
                        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[0.66rem] font-semibold text-accent">
                          Custom
                        </span>
                      ) : null}
                    </div>
                    <ExerciseFacts exercise={exercise} />
                    {exercise.primaryMuscles.length ? (
                      <p className="mt-2.5 text-xs text-muted">Primary: {exercise.primaryMuscles.join(", ")}</p>
                    ) : null}
                    {exercise.instructions ? (
                      <p className="mt-1.5 text-xs leading-relaxed text-muted">{exercise.instructions}</p>
                    ) : null}
                  </li>
                ))
              : builtIns.map((exercise) => (
                  <li key={exercise.id} className="surface-card p-4">
                    <h3 className="text-sm font-bold">{exercise.name}</h3>
                    <ExerciseFacts exercise={exercise} />
                    {exercise.primaryMuscles.length ? (
                      <p className="mt-2.5 text-xs text-muted">Primary: {exercise.primaryMuscles.join(", ")}</p>
                    ) : null}
                    {exercise.instructions ? (
                      <p className="mt-1.5 text-xs leading-relaxed text-muted">{exercise.instructions}</p>
                    ) : null}
                  </li>
                ))}
          </ul>
        )}
      </section>
    </div>
  );
}
