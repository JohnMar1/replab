import { describe, expect, it } from "vitest";
import type { AnalyticsWorkout } from "@/lib/analytics/types";
import { buildWeeklySessionGoalProgress } from "@/lib/goals/weekly-session";

function workout(
  id: string,
  startAt: string,
  status: AnalyticsWorkout["status"] = "completed",
): AnalyticsWorkout {
  return {
    id,
    title: id,
    status,
    sourceRoutineId: null,
    planSnapshot: null,
    startAt,
    endAt: status === "completed" ? new Date(new Date(startAt).getTime() + 60 * 60 * 1000).toISOString() : null,
    timezone: "UTC",
    context: null,
    exercises: [],
    source: "real",
  };
}

describe("weekly session goal progress", () => {
  it("counts completed sessions by the user's current timezone and Monday-based week", () => {
    const result = buildWeeklySessionGoalProgress(
      [
        // Monday in Tokyo, although the UTC date is still Sunday.
        workout("monday-local", "2026-12-20T23:00:00.000Z"),
        // Sunday in Tokyo: belongs to the previous week.
        workout("sunday-local", "2026-12-20T12:00:00.000Z"),
        workout("active", "2026-12-21T00:00:00.000Z", "active"),
        workout("abandoned", "2026-12-20T23:30:00.000Z", "abandoned"),
      ],
      "Asia/Tokyo",
      3,
      new Date("2026-12-20T23:30:00.000Z"),
    );

    expect(result).toEqual({
      weekStart: "2026-12-21",
      weekEnd: "2026-12-27",
      target: 3,
      completedSessions: 1,
      remainingSessions: 2,
      progressPercent: 33,
      achieved: false,
    });
  });

  it("caps visual progress once the self-set goal is met", () => {
    const result = buildWeeklySessionGoalProgress(
      [
        workout("one", "2026-12-21T08:00:00.000Z"),
        workout("two", "2026-12-22T08:00:00.000Z"),
      ],
      "UTC",
      1,
      new Date("2026-12-23T12:00:00.000Z"),
    );

    expect(result).toMatchObject({
      target: 1,
      completedSessions: 2,
      remainingSessions: 0,
      progressPercent: 100,
      achieved: true,
    });
  });

  it("does not render a goal for an unset or invalid target", () => {
    expect(buildWeeklySessionGoalProgress([], "UTC", null)).toBeNull();
    expect(buildWeeklySessionGoalProgress([], "UTC", 0)).toBeNull();
    expect(buildWeeklySessionGoalProgress([], "UTC", 15)).toBeNull();
    expect(buildWeeklySessionGoalProgress([], "UTC", 2.5)).toBeNull();
  });
});
