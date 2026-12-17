import { z } from "zod";

export const routineExerciseInputSchema = z
  .object({
    exerciseId: z.string().trim().min(1, "Choose an exercise."),
    sets: z
      .number({ message: "Sets must be a number." })
      .int("Sets must be a whole number.")
      .min(1, "Each exercise needs at least one set.")
      .max(20, "Up to 20 sets per exercise."),
    minReps: z
      .number({ message: "Min reps must be a number." })
      .int("Min reps must be a whole number.")
      .min(1, "Min reps must be at least 1.")
      .max(100, "Reps cannot exceed 100."),
    maxReps: z
      .number({ message: "Max reps must be a number." })
      .int("Max reps must be a whole number.")
      .min(1, "Max reps must be at least 1.")
      .max(100, "Reps cannot exceed 100."),
    load: z
      .number({ message: "Load must be a number." })
      .finite("Load must be a number.")
      .min(0, "Load cannot be negative.")
      .max(5000, "Load is too large.")
      .nullable(),
    rpe: z
      .number({ message: "RPE must be a number." })
      .finite("RPE must be a number.")
      .min(1, "RPE must be between 1 and 10.")
      .max(10, "RPE must be between 1 and 10.")
      .nullable(),
    restSeconds: z
      .number({ message: "Rest must be a number." })
      .int("Rest must be a whole number of seconds.")
      .min(0, "Rest cannot be negative.")
      .max(3600, "Rest cannot exceed 60 minutes.")
      .nullable(),
  })
  .refine((value) => value.maxReps >= value.minReps, {
    message: "Max reps must be at least min reps.",
    path: ["maxReps"],
  });

export const routineInputSchema = z.object({
  title: z.string().trim().min(1, "Give the routine a title.").max(80, "Title must be 80 characters or fewer."),
  description: z
    .string()
    .trim()
    .max(500, "Description must be 500 characters or fewer.")
    .nullable()
    .transform((value) => (value ? value : null)),
  folder: z
    .string()
    .trim()
    .max(60, "Folder must be 60 characters or fewer.")
    .nullable()
    .transform((value) => (value ? value : null)),
  exercises: z
    .array(routineExerciseInputSchema)
    .min(1, "Add at least one exercise.")
    .max(30, "A routine can have up to 30 exercises."),
});

export type RoutineInput = z.infer<typeof routineInputSchema>;
export type RoutineExerciseInput = z.infer<typeof routineExerciseInputSchema>;
