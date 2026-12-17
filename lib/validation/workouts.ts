import { z } from "zod";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const itemIdSchema = z.string().regex(UUID_PATTERN, "Invalid item identifier.");

const setTypeSchema = z.enum(["warmup", "normal", "drop", "failure"], {
  message: "Choose a valid set type.",
});

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .nullable()
    .default(null)
    .transform((value) => (value ? value : null));

export const workoutSetInputSchema = z
  .object({
    id: itemIdSchema,
    setType: setTypeSchema.default("normal"),
    targetRepsMin: z.number().int("Min reps must be a whole number.").min(1).max(100).nullable().default(null),
    targetRepsMax: z.number().int("Max reps must be a whole number.").min(1).max(100).nullable().default(null),
    targetLoadKg: z.number().finite().min(0, "Target load cannot be negative.").max(5000).nullable().default(null),
    targetRpe: z.number().finite().min(1, "Target RPE must be between 1 and 10.").max(10, "Target RPE must be between 1 and 10.").nullable().default(null),
    targetDurationSeconds: z.number().int().min(0).max(86400).nullable().default(null),
    targetDistanceM: z.number().finite().min(0).max(1_000_000).nullable().default(null),
    actualLoadKg: z.number().finite().min(0, "Load cannot be negative.").max(2000, "Load is too large.").nullable().default(null),
    actualReps: z.number().int("Reps must be a whole number.").min(0, "Reps cannot be negative.").max(999, "Reps cannot exceed 999.").nullable().default(null),
    actualRpe: z.number().finite().min(1, "RPE must be between 1 and 10.").max(10, "RPE must be between 1 and 10.").nullable().default(null),
    durationSeconds: z.number().int("Duration must be a whole number of seconds.").min(0, "Duration cannot be negative.").max(86400).nullable().default(null),
    distanceM: z.number().finite().min(0, "Distance cannot be negative.").max(1_000_000).nullable().default(null),
    completedAt: z.iso.datetime({ offset: true }).nullable().default(null),
    note: optionalText(300, "Set note"),
  })
  .superRefine((value, ctx) => {
    if (
      value.targetRepsMin !== null &&
      value.targetRepsMax !== null &&
      value.targetRepsMax < value.targetRepsMin
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["targetRepsMax"],
        message: "Max reps must be at least min reps.",
      });
    }
  });

export const workoutExerciseInputSchema = z.object({
  id: itemIdSchema,
  exerciseId: z.string().trim().min(1, "Choose an exercise.").max(100),
  restSeconds: z.number().int().min(0).max(3600).nullable().default(null),
  notes: optionalText(500, "Exercise note"),
  sets: z
    .array(workoutSetInputSchema)
    .min(1, "Each exercise needs at least one set.")
    .max(30, "An exercise can have up to 30 sets."),
});

export const workoutSyncSchema = z
  .object({
    version: z.number().int("Version must be a whole number.").min(1),
    mutationId: itemIdSchema,
    title: z
      .string()
      .trim()
      .min(1, "Give the workout a title.")
      .max(80, "Title must be 80 characters or fewer."),
    exercises: z.array(workoutExerciseInputSchema).max(30, "A workout can have up to 30 exercises."),
  })
  .superRefine((value, ctx) => {
    const exerciseIds = new Set<string>();
    const setIds = new Set<string>();
    let totalSets = 0;

    value.exercises.forEach((exercise, exerciseIndex) => {
      if (exerciseIds.has(exercise.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["exercises", exerciseIndex, "id"],
          message: "Duplicate exercise entry.",
        });
      }
      exerciseIds.add(exercise.id);
      totalSets += exercise.sets.length;

      exercise.sets.forEach((set, setIndex) => {
        if (setIds.has(set.id)) {
          ctx.addIssue({
            code: "custom",
            path: ["exercises", exerciseIndex, "sets", setIndex, "id"],
            message: "Duplicate set entry.",
          });
        }
        setIds.add(set.id);
      });
    });

    if (totalSets > 300) {
      ctx.addIssue({
        code: "custom",
        path: ["exercises"],
        message: "A workout can have up to 300 sets.",
      });
    }
  });

export type WorkoutSetInput = z.infer<typeof workoutSetInputSchema>;
export type WorkoutExerciseInput = z.infer<typeof workoutExerciseInputSchema>;
export type WorkoutSyncInput = z.infer<typeof workoutSyncSchema>;
