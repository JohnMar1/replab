import { z } from "zod";
import { explorerOutcomes, contextFactors, type FactorId, type OutcomeId } from "@/lib/analytics/context";
import { isValidDateKey } from "@/lib/analytics/dates";

const FACTOR_IDS = contextFactors.map((factor) => factor.id) as [FactorId, ...FactorId[]];
const OUTCOME_IDS = explorerOutcomes.map((outcome) => outcome.id) as [OutcomeId, ...OutcomeId[]];

const blankToNull = (raw: unknown) => {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  return raw;
};

function nullableNumber(options: {
  label: string;
  min: number;
  max: number;
  integer?: boolean;
}) {
  let schema = z
    .number({ message: `${options.label} must be a number.` })
    .finite(`${options.label} must be a number.`)
    .min(options.min, `${options.label} must be at least ${options.min}.`)
    .max(options.max, `${options.label} must be at most ${options.max}.`);
  if (options.integer) {
    schema = schema.int(`${options.label} must be a whole number.`);
  }
  return z.preprocess((raw) => {
    const cleaned = blankToNull(raw);
    if (cleaned === null) return null;
    if (typeof cleaned === "string") return Number(cleaned);
    return cleaned;
  }, schema.nullable());
}

const dateKeySchema = z.preprocess(
  (raw) => blankToNull(raw),
  z
    .string()
    .refine((value) => isValidDateKey(value), "Use a valid date (YYYY-MM-DD).")
    .nullable(),
);

const filtersSchema = z.preprocess(
  (raw) => (raw && typeof raw === "object" ? raw : {}),
  z.object({
    routine: z.preprocess(
      (raw) => (typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 200) : "all"),
      z.string(),
    ),
    position: z.preprocess(
      (raw) => (raw === "first" || raw === "later" ? raw : "all"),
      z.enum(["all", "first", "later"]),
    ),
    repMin: nullableNumber({ label: "Minimum reps", min: 0, max: 999, integer: true }),
    repMax: nullableNumber({ label: "Maximum reps", min: 0, max: 999, integer: true }),
    rpeMin: nullableNumber({ label: "Minimum RPE", min: 1, max: 10 }),
    rpeMax: nullableNumber({ label: "Maximum RPE", min: 1, max: 10 }),
  }),
);

export const experimentInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Give the experiment a title.")
      .max(100, "Title must be 100 characters or fewer."),
    question: z.preprocess(
      blankToNull,
      z.string().trim().max(500, "Question must be 500 characters or fewer.").nullable(),
    ),
    factor: z.enum(FACTOR_IDS, { message: "Choose a valid context factor." }),
    exerciseKey: z
      .string()
      .trim()
      .min(1, "Choose an exercise.")
      .max(300, "Exercise reference is too long."),
    outcome: z.enum(OUTCOME_IDS, { message: "Choose a valid outcome." }),
    filters: filtersSchema,
    targetN: nullableNumber({ label: "Target observations", min: 1, max: 1000, integer: true }),
    dateRangeStart: dateKeySchema,
    dateRangeEnd: dateKeySchema,
  })
  .superRefine((value, ctx) => {
    if (
      value.filters.repMin !== null &&
      value.filters.repMax !== null &&
      value.filters.repMin > value.filters.repMax
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["filters", "repMax"],
        message: "Maximum reps must be at least minimum reps.",
      });
    }
    if (
      value.filters.rpeMin !== null &&
      value.filters.rpeMax !== null &&
      value.filters.rpeMin > value.filters.rpeMax
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["filters", "rpeMax"],
        message: "Maximum RPE must be at least minimum RPE.",
      });
    }
    if (
      value.dateRangeStart !== null &&
      value.dateRangeEnd !== null &&
      value.dateRangeStart > value.dateRangeEnd
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["dateRangeEnd"],
        message: "End date must be on or after the start date.",
      });
    }
  });

export type ExperimentInput = z.infer<typeof experimentInputSchema>;
