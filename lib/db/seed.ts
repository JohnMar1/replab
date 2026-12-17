import { isNull } from "drizzle-orm";
import { builtInExercises } from "../exercises/builtin";
import type { AppDb } from "./index";
import { exercises } from "./schema";

/** Idempotently upserts the public built-in exercise catalog (ownerId = null). */
export async function seedBuiltInExercises(db: AppDb): Promise<void> {
  for (const exercise of builtInExercises) {
    const values = {
      id: exercise.id,
      ownerId: null,
      slug: exercise.slug,
      name: exercise.name,
      aliases: exercise.aliases,
      metric: exercise.metric,
      convention: exercise.convention,
      equipment: exercise.equipment,
      primaryMuscles: exercise.primaryMuscles,
      secondaryMuscles: exercise.secondaryMuscles,
      instructions: exercise.instructions,
      archivedAt: null,
      updatedAt: new Date(),
    };
    await db
      .insert(exercises)
      .values(values)
      .onConflictDoUpdate({
        target: exercises.id,
        set: {
          slug: values.slug,
          name: values.name,
          aliases: values.aliases,
          metric: values.metric,
          convention: values.convention,
          equipment: values.equipment,
          primaryMuscles: values.primaryMuscles,
          secondaryMuscles: values.secondaryMuscles,
          instructions: values.instructions,
          updatedAt: values.updatedAt,
        },
        // Never let the public seed overwrite a user-owned custom exercise with a colliding id.
        where: isNull(exercises.ownerId),
      });
  }
}
