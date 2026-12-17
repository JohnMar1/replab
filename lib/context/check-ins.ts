import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { AppDb } from "../db";
import { checkIns, consents, workouts } from "../db/schema";
import type { CheckInFields, MealStatus } from "../types";

/* -------------------------------------------------------------------------- */
/* Validation                                                                 */
/* -------------------------------------------------------------------------- */

const MEAL_STATUSES = ["not_eaten", "light", "regular", "large", "prefer_not_to_say"] as const;

function blankToNull(raw: unknown): unknown {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  return raw;
}

function nullableNumber(options: {
  label: string;
  min: number;
  max: number;
  minMessage: string;
  maxMessage: string;
  integer?: boolean;
}) {
  let numberSchema = z
    .number({ message: `${options.label} must be a number.` })
    .finite(`${options.label} must be a number.`)
    .min(options.min, options.minMessage)
    .max(options.max, options.maxMessage);
  if (options.integer) {
    numberSchema = numberSchema.int(`${options.label} must be a whole number.`);
  }
  return z.preprocess((raw) => {
    const cleaned = blankToNull(raw);
    if (cleaned === null) return null;
    if (typeof cleaned === "string") return Number(cleaned);
    return cleaned;
  }, numberSchema.nullable());
}

function nullableOrdinal(label: string) {
  return nullableNumber({
    label,
    min: 1,
    max: 5,
    minMessage: `${label} must be between 1 and 5.`,
    maxMessage: `${label} must be between 1 and 5.`,
    integer: true,
  });
}

const nullableBoolean = z.preprocess((raw) => {
  if (raw === undefined || raw === null || raw === "") return null;
  if (raw === true || raw === "true") return true;
  if (raw === false || raw === "false") return false;
  return raw;
}, z.boolean({ message: "Choose yes or no." }).nullable());

const mealStatusSchema = z.preprocess(
  (raw) => blankToNull(raw),
  z
    .enum(MEAL_STATUSES, { message: "Choose a valid meal status." })
    .nullable(),
);

const notesSchema = z.preprocess(
  (raw) => blankToNull(raw),
  z.string().trim().max(1000, "Notes must be 1000 characters or fewer.").nullable(),
);

const tagsSchema = z
  .preprocess(
    (raw) => {
      if (raw === undefined || raw === null || raw === "") return [];
      if (typeof raw === "string") {
        return raw
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean);
      }
      return raw;
    },
    z
      .array(
        z
          .string()
          .trim()
          .min(1, "Tags cannot be empty.")
          .max(24, "Tags must be 24 characters or fewer."),
      )
      .max(10, "Up to 10 tags are allowed."),
  )
  .transform((list) => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const tag of list) {
      const key = tag.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(tag);
      }
    }
    return result;
  });

export const checkInInputSchema = z
  .object({
    sleepHours: nullableNumber({
      label: "Sleep duration",
      min: 0,
      max: 24,
      minMessage: "Sleep duration cannot be negative.",
      maxMessage: "Sleep duration cannot exceed 24 hours.",
    }),
    sleepQuality: nullableOrdinal("Sleep quality"),
    energy: nullableOrdinal("Energy"),
    mealTimingMinutes: nullableNumber({
      label: "Meal timing",
      min: 0,
      max: 1440,
      minMessage: "Meal timing cannot be negative.",
      maxMessage: "Meal timing cannot exceed 1440 minutes.",
      integer: true,
    }),
    mealStatus: mealStatusSchema,
    caffeineUsed: nullableBoolean,
    caffeineMg: nullableNumber({
      label: "Caffeine amount",
      min: 0,
      max: 2000,
      minMessage: "Caffeine amount cannot be negative.",
      maxMessage: "Caffeine amount cannot exceed 2000 mg.",
      integer: true,
    }),
    stress: nullableOrdinal("Stress"),
    hydrationFeeling: nullableOrdinal("Hydration"),
    soreness: nullableOrdinal("Soreness"),
    notes: notesSchema,
    tags: tagsSchema,
  })
  .superRefine((value, ctx) => {
    if (value.caffeineMg !== null && value.caffeineUsed !== true) {
      ctx.addIssue({
        code: "custom",
        path: ["caffeineMg"],
        message: "Mark caffeine as used to record an amount.",
      });
    }
  });

export type CheckInInput = z.infer<typeof checkInInputSchema>;

/* -------------------------------------------------------------------------- */
/* Persistence                                                                */
/* -------------------------------------------------------------------------- */

type CheckInRow = typeof checkIns.$inferSelect;

export interface CheckInDTO extends CheckInFields {
  id: string;
  workoutId: string | null;
  capturedAt: string;
  retrospective: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CheckInMutationResult =
  | { ok: true; checkIn: CheckInDTO }
  | { ok: false; code: "validation" | "not_found"; error: string };

export function toCheckInDTO(row: CheckInRow): CheckInDTO {
  return {
    id: row.id,
    workoutId: row.workoutId,
    capturedAt: row.capturedAt.toISOString(),
    sleepHours: row.sleepHours,
    sleepQuality: row.sleepQuality,
    energy: row.energy,
    mealTimingMinutes: row.mealTimingMinutes,
    mealStatus: row.mealStatus,
    caffeineUsed: row.caffeineUsed,
    caffeineMg: row.caffeineMg,
    stress: row.stress,
    hydrationFeeling: row.hydrationFeeling,
    soreness: row.soreness,
    notes: row.notes,
    tags: row.tags,
    retrospective: row.retrospective,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const CONSENT_PURPOSE = "optional_context";
const CONSENT_VERSION = "1";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function ensureContextConsent(db: AppDb, userId: string, now: Date): Promise<void> {
  const [existing] = await db
    .select({ id: consents.id })
    .from(consents)
    .where(
      and(
        eq(consents.userId, userId),
        eq(consents.purpose, CONSENT_PURPOSE),
        isNull(consents.withdrawnAt),
      ),
    )
    .limit(1);
  if (existing) return;
  await db.insert(consents).values({
    id: randomUUID(),
    userId,
    purpose: CONSENT_PURPOSE,
    version: CONSENT_VERSION,
    grantedAt: now,
    withdrawnAt: null,
  });
}

/** Returns the check-in attached to a workout owned by this user, if any. */
export async function getWorkoutCheckIn(
  db: AppDb,
  userId: string,
  workoutId: string,
): Promise<CheckInDTO | null> {
  if (!UUID_PATTERN.test(workoutId)) return null;
  const [row] = await db
    .select()
    .from(checkIns)
    .where(and(eq(checkIns.userId, userId), eq(checkIns.workoutId, workoutId)))
    .limit(1);
  return row ? toCheckInDTO(row) : null;
}

/**
 * Creates or replaces the single check-in attached to an owned active/completed
 * workout. Omitted or blank fields are stored as null (unknown), never zero.
 */
export async function upsertWorkoutCheckIn(
  db: AppDb,
  userId: string,
  workoutId: string,
  rawInput: unknown,
): Promise<CheckInMutationResult> {
  if (!UUID_PATTERN.test(workoutId)) {
    return { ok: false, code: "not_found", error: "Workout not found." };
  }
  const parsed = checkInInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "validation",
      error: parsed.error.issues[0]?.message ?? "Check the check-in values and try again.",
    };
  }

  const [workout] = await db
    .select({ id: workouts.id, status: workouts.status, startAt: workouts.startAt })
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
    .limit(1);
  if (!workout) {
    return { ok: false, code: "not_found", error: "Workout not found." };
  }
  if (workout.status === "abandoned") {
    return {
      ok: false,
      code: "validation",
      error: "Check-ins cannot be added to an abandoned workout.",
    };
  }

  const fields: CheckInFields = parsed.data as CheckInFields;
  const now = new Date();

  try {
    const row = await db.transaction(async (tx) => {
      const tdb = tx as unknown as AppDb;
      const [existing] = await tdb
        .select()
        .from(checkIns)
        .where(and(eq(checkIns.userId, userId), eq(checkIns.workoutId, workoutId)))
        .limit(1);

      let saved: CheckInRow;
      if (existing) {
        const [updated] = await tdb
          .update(checkIns)
          .set({
            sleepHours: fields.sleepHours,
            sleepQuality: fields.sleepQuality,
            energy: fields.energy,
            mealTimingMinutes: fields.mealTimingMinutes,
            mealStatus: fields.mealStatus as MealStatus | null,
            caffeineUsed: fields.caffeineUsed,
            caffeineMg: fields.caffeineMg,
            stress: fields.stress,
            hydrationFeeling: fields.hydrationFeeling,
            soreness: fields.soreness,
            notes: fields.notes,
            tags: fields.tags,
            updatedAt: now,
          })
          .where(and(eq(checkIns.id, existing.id), eq(checkIns.userId, userId)))
          .returning();
        saved = updated;
      } else {
        const retrospective =
          workout.status === "completed" ||
          now.getTime() - workout.startAt.getTime() > 6 * 60 * 60 * 1000;
        const [inserted] = await tdb
          .insert(checkIns)
          .values({
            id: randomUUID(),
            userId,
            workoutId,
            capturedAt: now,
            retrospective,
            sleepHours: fields.sleepHours,
            sleepQuality: fields.sleepQuality,
            energy: fields.energy,
            mealTimingMinutes: fields.mealTimingMinutes,
            mealStatus: fields.mealStatus as MealStatus | null,
            caffeineUsed: fields.caffeineUsed,
            caffeineMg: fields.caffeineMg,
            stress: fields.stress,
            hydrationFeeling: fields.hydrationFeeling,
            soreness: fields.soreness,
            notes: fields.notes,
            tags: fields.tags,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        saved = inserted;
      }

      await ensureContextConsent(tdb, userId, now);
      return saved;
    });

    return { ok: true, checkIn: toCheckInDTO(row) };
  } catch {
    return {
      ok: false,
      code: "validation",
      error: "Unable to save the check-in right now. Please try again.",
    };
  }
}

/** Deletes the check-in for an owned workout. Returns false when there was nothing to delete. */
export async function deleteWorkoutCheckIn(
  db: AppDb,
  userId: string,
  workoutId: string,
): Promise<boolean> {
  if (!UUID_PATTERN.test(workoutId)) return false;
  const deleted = await db
    .delete(checkIns)
    .where(and(eq(checkIns.userId, userId), eq(checkIns.workoutId, workoutId)))
    .returning({ id: checkIns.id });
  return deleted.length > 0;
}
