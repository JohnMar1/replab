import { randomUUID } from "node:crypto";
import { and, asc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import type { AppDb } from "../db";
import { exercises } from "../db/schema";
import type { ExerciseMetric, ExerciseSnapshot, LoadConvention } from "../types";

export interface ExerciseDTO {
  id: string;
  ownerId: string | null;
  builtIn: boolean;
  slug: string | null;
  name: string;
  aliases: string[];
  metric: ExerciseMetric;
  convention: LoadConvention | null;
  equipment: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string | null;
  archivedAt: Date | null;
}

export interface CreateCustomExerciseInput {
  name: string;
  aliases?: string[];
  metric: ExerciseMetric;
  convention: LoadConvention | null;
  equipment: string;
  primaryMuscles: string[];
  secondaryMuscles?: string[];
  instructions: string | null;
}

type ExerciseRow = typeof exercises.$inferSelect;

export function toExerciseDTO(row: ExerciseRow): ExerciseDTO {
  return {
    id: row.id,
    ownerId: row.ownerId,
    builtIn: row.ownerId === null,
    slug: row.slug,
    name: row.name,
    aliases: row.aliases,
    metric: row.metric,
    convention: row.convention,
    equipment: row.equipment,
    primaryMuscles: row.primaryMuscles,
    secondaryMuscles: row.secondaryMuscles,
    instructions: row.instructions,
    archivedAt: row.archivedAt,
  };
}

export function exerciseSnapshot(row: {
  name: string;
  equipment: string;
  metric: ExerciseMetric;
  convention: LoadConvention | null;
}): ExerciseSnapshot {
  return {
    name: row.name,
    equipment: row.equipment,
    metric: row.metric,
    convention: row.convention,
  };
}

function escapeLike(term: string): string {
  return term.trim().replace(/[%_]/g, "");
}

function accessibleFilter(userId: string) {
  return or(isNull(exercises.ownerId), eq(exercises.ownerId, userId));
}

/**
 * Built-in catalog plus the user's own custom exercises. Optionally filters by
 * search text and metric type. Archived exercises are hidden unless requested.
 */
export async function listAccessibleExercises(
  db: AppDb,
  userId: string,
  options: { search?: string; metric?: string; includeArchived?: boolean } = {},
): Promise<ExerciseDTO[]> {
  const conditions = [accessibleFilter(userId)];
  if (!options.includeArchived) conditions.push(isNull(exercises.archivedAt));
  const term = escapeLike(options.search ?? "");
  if (term) {
    const pattern = `%${term}%`;
    conditions.push(
      or(
        // Case-insensitive match on name, equipment or aliases (stored as jsonb).
        ilike(exercises.name, pattern),
        ilike(exercises.equipment, pattern),
        sql`${exercises.aliases}::text ILIKE ${pattern}`,
      )!,
    );
  }
  if (options.metric && options.metric !== "all") {
    conditions.push(eq(exercises.metric, options.metric as ExerciseMetric));
  }

  const rows = await db
    .select()
    .from(exercises)
    .where(and(...conditions))
    .orderBy(asc(exercises.name));
  return rows.map(toExerciseDTO);
}

/** Returns the exercise if it is a built-in or owned by the user (and not archived). */
export async function getAccessibleExercise(
  db: AppDb,
  userId: string,
  exerciseId: string,
): Promise<ExerciseDTO | null> {
  const [row] = await db
    .select()
    .from(exercises)
    .where(and(eq(exercises.id, exerciseId), accessibleFilter(userId), isNull(exercises.archivedAt)))
    .limit(1);
  return row ? toExerciseDTO(row) : null;
}

export async function createCustomExercise(
  db: AppDb,
  userId: string,
  input: CreateCustomExerciseInput,
): Promise<ExerciseDTO> {
  const [row] = await db
    .insert(exercises)
    .values({
      id: randomUUID(),
      ownerId: userId,
      slug: null,
      name: input.name,
      aliases: input.aliases ?? [],
      metric: input.metric,
      convention: input.convention,
      equipment: input.equipment,
      primaryMuscles: input.primaryMuscles,
      secondaryMuscles: input.secondaryMuscles ?? [],
      instructions: input.instructions,
    })
    .returning();
  return toExerciseDTO(row);
}

/** Archives only a custom exercise owned by the user. Built-ins cannot be archived. */
export async function archiveCustomExercise(
  db: AppDb,
  userId: string,
  exerciseId: string,
): Promise<boolean> {
  const updated = await db
    .update(exercises)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(
      and(eq(exercises.id, exerciseId), eq(exercises.ownerId, userId), isNull(exercises.archivedAt)),
    )
    .returning({ id: exercises.id });
  return updated.length > 0;
}
