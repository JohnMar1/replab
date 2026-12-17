import { z } from "zod";
import { MUSCLE_GROUPS } from "../exercises/builtin";

export const exerciseMetricSchema = z.enum([
  "load",
  "reps",
  "weighted_bodyweight",
  "assisted_bodyweight",
  "duration",
  "distance_duration",
  "distance_load",
]);

export const loadConventionSchema = z.enum(["total", "per_side", "per_dumbbell"]);

export const customExerciseSchema = z
  .object({
    name: z.string().trim().min(1, "Enter an exercise name.").max(80, "Name must be 80 characters or fewer."),
    equipment: z.string().trim().max(60, "Equipment must be 60 characters or fewer."),
    metric: exerciseMetricSchema,
    convention: z.union([loadConventionSchema, z.literal("")])
      .optional()
      .transform((value) => (value ? value : null)),
    primaryMuscles: z
      .array(z.enum(MUSCLE_GROUPS))
      .max(6, "Choose up to 6 primary muscles.")
      .optional()
      .default([]),
    instructions: z
      .string()
      .trim()
      .max(1000, "Instructions must be 1000 characters or fewer.")
      .optional()
      .transform((value) => (value ? value : null)),
  })
  .superRefine((value, ctx) => {
    if (value.metric === "load" && !value.convention) {
      ctx.addIssue({
        code: "custom",
        path: ["convention"],
        message: "Choose a load convention for weighted exercises.",
      });
    }
    if (value.metric !== "load" && value.convention) {
      ctx.addIssue({
        code: "custom",
        path: ["convention"],
        message: "Load convention applies only to weight + reps exercises.",
      });
    }
  });

export type CustomExerciseInput = z.infer<typeof customExerciseSchema>;
