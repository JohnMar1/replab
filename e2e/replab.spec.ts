import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "E2e-strength-pass-123";

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

async function signUp(page: Page, name: string, email: string): Promise<void> {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole("heading", { name: new RegExp(`Welcome back, ${name.split(" ")[0]}`) })).toBeVisible();
}

async function downloadText(page: Page, linkName: string): Promise<string> {
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: linkName }).click();
  const download = await downloadPromise;
  const filePath = await download.path();
  if (!filePath) throw new Error(`No download path for ${linkName}`);
  return readFileSync(filePath, "utf8");
}

test("full training journey: routine, workout, offline draft recovery, analytics, export and deletion", async ({
  page,
}) => {
  // Accept beforeunload confirmation when intentionally reloading with unsaved work.
  page.on("dialog", (dialog) => void dialog.accept());

  const email = uniqueEmail("journey");
  await signUp(page, "Alex Lifter", email);

  // Keyboard users get a skip link as the first focus target in the app shell.
  await page.keyboard.press("Tab");
  const skipLink = page.getByRole("link", { name: "Skip to main content" });
  await expect(skipLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);

  // Build a routine with two sets of bench press.
  await page.getByRole("link", { name: "Train", exact: true }).click();
  await expect(page).toHaveURL(/\/train$/);
  await page.getByRole("link", { name: "New routine" }).click();
  await expect(page).toHaveURL(/\/routines\/new$/);
  await page.getByLabel("Title").fill("Upper A");
  await page.getByRole("button", { name: "Add exercise" }).click();
  const exerciseSelect = page.getByRole("combobox", { name: "Exercise", exact: true });
  const benchValue = await exerciseSelect.evaluate((select) => {
    const options = Array.from((select as HTMLSelectElement).options);
    return options.find((option) => option.textContent?.includes("Barbell bench press"))?.value ?? null;
  });
  if (!benchValue) throw new Error("Bench press option not found");
  await exerciseSelect.selectOption(benchValue);
  await page.getByLabel("Sets").fill("2");
  await page.getByLabel("Min reps").fill("5");
  await page.getByLabel("Max reps").fill("8");
  await page.getByLabel("Rest (s)").fill("120");
  await page.getByRole("button", { name: "Save routine" }).click();
  await expect(page).toHaveURL(/\/train\?saved=/);
  await expect(page.getByText("Routine saved.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Upper A" })).toBeVisible();

  // Start the routine workout; the one-time check-in sheet opens automatically.
  await page.getByRole("button", { name: "Start workout" }).click();
  const checkInDialog = page.getByRole("dialog");
  await expect(checkInDialog.getByRole("heading", { name: "How are you starting this session?" })).toBeVisible();
  await checkInDialog.getByLabel("Sleep duration (hours)").fill("7.5");
  await checkInDialog.getByRole("button", { name: "Energy: 4 of 5" }).click();
  await checkInDialog.getByRole("button", { name: "Yes", exact: true }).click();
  await checkInDialog.getByRole("button", { name: "Save check-in" }).click();
  await expect(checkInDialog).toBeHidden();
  await expect(page.getByRole("button", { name: /Check-in/ })).toContainText("3 details");

  const workoutUrl = page.url();
  const workoutId = new URL(workoutUrl).pathname.split("/").pop();
  if (!workoutId) throw new Error("Workout id missing from the active workout URL");
  const draftKey = `replab:workout-draft:${workoutId}`;

  const bench = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Barbell bench press" }) });
  await expect(bench).toBeVisible();
  const setRows = bench.locator("ol > li");
  await expect(setRows).toHaveCount(2);

  // Log set 1 and let autosave finish.
  await setRows.nth(0).getByLabel("Load (kg)").fill("80");
  await setRows.nth(0).getByLabel("Reps").fill("5");
  await setRows.nth(0).getByLabel("RPE").fill("8");
  await setRows.nth(0).getByRole("button", { name: "Mark set 1 complete" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();

  // Completing a set starts the rest timer with one-tap +30s, +1m and skip controls.
  const restTimer = page.getByRole("timer");
  await expect(restTimer).toBeVisible();
  await expect(restTimer).toContainText("Resting");
  await restTimer.getByRole("button", { name: "Add 30 seconds to rest timer" }).click();
  await restTimer.getByRole("button", { name: "Add 1 minute to rest timer" }).click();
  await restTimer.getByRole("button", { name: "Skip rest" }).click();
  await expect(page.getByRole("timer")).toBeHidden();
  await page.getByRole("button", { name: "Start rest timer for Barbell bench press" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await page.getByRole("timer").getByRole("button", { name: "Skip rest" }).click();
  await expect(page.getByRole("timer")).toBeHidden();

  // Simulate a connection drop while editing set 2. The edit must stay in a local draft.
  const patchPattern = `**/api/workouts/${workoutId}`;
  const failPatch = async (route: import("@playwright/test").Route) => {
    if (route.request().method() === "PATCH") await route.abort("failed");
    else await route.continue();
  };
  await page.route(patchPattern, failPatch);

  await setRows.nth(1).getByLabel("Load (kg)").fill("82.5");
  await setRows.nth(1).getByLabel("Reps").fill("6");
  await setRows.nth(1).getByLabel("RPE").fill("9");
  await setRows.nth(1).getByRole("button", { name: "Mark set 2 complete" }).click();
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), draftKey))
    .not.toBeNull();
  await expect(page.getByText("Save failed")).toBeVisible();

  // Reloading restores the device draft against the matching server version and retries saving.
  await page.reload();
  const recoveredBench = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Barbell bench press" }) });
  await expect(recoveredBench.locator("ol > li").nth(1).getByLabel("Load (kg)")).toHaveValue("82.5");
  await expect(page.getByText(/Unsaved changes from this device were restored/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry save" })).toBeVisible();

  await page.unroute(patchPattern, failPatch);
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), draftKey)).toBeNull();

  // A clean reload shows the saved values and no leftover draft.
  await page.reload();
  const savedBench = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Barbell bench press" }) });
  await expect(savedBench.locator("ol > li").nth(1).getByLabel("Load (kg)")).toHaveValue("82.5");
  await expect(savedBench.locator("ol > li").nth(1).getByLabel("Reps")).toHaveValue("6");
  await expect(page.getByText("All changes saved")).toBeVisible();

  // Finish the workout and verify the saved summary and history.
  await page.getByRole("button", { name: "Finish workout" }).first().click();
  const finishDialog = page.getByRole("dialog");
  await expect(finishDialog.getByRole("heading", { name: "Finish this workout?" })).toBeVisible();
  await finishDialog.getByRole("button", { name: "Finish workout" }).click();
  await expect(page).toHaveURL(new RegExp(`/workouts/${workoutId}\\?finished=1$`));
  await expect(page.getByText("Workout finished and saved to your history.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Compared with previous session" })).toBeVisible();
  await expect(page.getByText("First recorded session for this exercise")).toBeVisible();

  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page).toHaveURL(/\/history$/);
  await expect(page.getByRole("heading", { name: "Workout history" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Upper A" }).first()).toBeVisible();
  await expect(page.getByText("3 fields")).toBeVisible();

  // Progress and the context explorer show real values plus honest small-sample caveats.
  await page.getByRole("link", { name: "Progress", exact: true }).click();
  await expect(page).toHaveURL(/\/progress$/);
  await expect(page.getByRole("heading", { name: "Performance & context explorer" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Estimated 1RM trend" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Session-by-session values" })).toBeVisible();
  await expect(page.getByRole("table").first()).toContainText("Upper A");
  await expect(page.getByText("All rows: Your log (no sample data)")).toBeVisible();
  await expect(page.getByText("Insufficient observations").first()).toBeVisible();
  await expect(page.getByText("fewer than 3 per group = insufficient")).toBeVisible();

  // Traceable insights and the new M9 surfaces label small samples honestly.
  await expect(page.getByRole("heading", { name: "Insights from your logs" })).toBeVisible();
  const signedInInsights = page.locator('section[aria-labelledby="insights-heading"]');
  const consistencyInsight = signedInInsights
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Training consistency", exact: true }) });
  await expect(consistencyInsight).toContainText("n = 1");
  await expect(consistencyInsight.getByText("Insufficient observations").first()).toBeVisible();
  await consistencyInsight.locator("summary").click();
  await expect(consistencyInsight.locator("ul > li")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Session duration trend" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Repeat-load rep performance" })).toBeVisible();
  await expect(
    page.getByText("Latest vs earliest needs at least 3 sessions at this load").first(),
  ).toBeVisible();
  const signedInRepeatLoad = page.locator('section[aria-labelledby="repeat-load-heading"]');
  const benchRepeatLoad = signedInRepeatLoad
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Barbell bench press" }) });
  const group80 = benchRepeatLoad.locator("details").filter({ hasText: "80 kg" }).first();
  await group80.locator("summary").click();
  await expect(group80).toContainText("Earliest vs latest is withheld");
  await expect(group80).toContainText("1 session at this exact load so far");

  // Date-range presets filter the exercise charts without changing observation rules.
  await expect(page.getByLabel("Date range")).toHaveValue("all");
  await page.getByLabel("Date range").selectOption("30");
  await page.getByRole("button", { name: "View exercise" }).click();
  await expect(page).toHaveURL(/\/progress\?exercise=[^&]+&range=30$/);
  await expect(page.getByLabel("Date range")).toHaveValue("30");
  await expect(page.getByText(/Last 30 days · one observation per workout/)).toBeVisible();
  await expect(page.getByRole("table").first()).toContainText("Upper A");

  // Define and inspect a versioned observational experiment.
  await page.getByRole("link", { name: "Experiments", exact: true }).click();
  await expect(page).toHaveURL(/\/experiments$/);
  await page.getByRole("link", { name: "Create experiment" }).click();
  await expect(page).toHaveURL(/\/experiments\/new$/);
  await page.getByLabel("Title").fill("Sleep and bench strength");
  await page.getByLabel(/Question/).fill("Do I lift more after longer sleep?");
  await page.getByLabel(/Target observations/).fill("8");
  await page.getByRole("button", { name: "Create experiment" }).click();
  await expect(page).toHaveURL(/\/experiments\/[^/]+\?saved=1$/);
  await expect(
    page.getByText(/Experiment saved\. Criteria version 1 is current/),
  ).toBeVisible();
  await expect(page.getByText("Included observations").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Registered comparison" })).toBeVisible();
  await expect(page.getByText("Criteria v1").first()).toBeVisible();
  await expect(page.getByText("n = 1 vs 0")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Observation membership" })).toBeVisible();
  await expect(page.getByRole("table").last()).toContainText("Included");
  await expect(page.getByText("Insufficient observations").first()).toBeVisible();

  // Settings: consent history can be withdrawn and granted again.
  await page.getByRole("link", { name: "Settings", exact: true }).first().click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByText("Consent active").first()).toBeVisible();
  await page.getByRole("button", { name: "Withdraw consent" }).click();
  await expect(page.getByText("Optional context consent withdrawn.")).toBeVisible();
  await expect(page.getByText("Consent withdrawn").first()).toBeVisible();
  await page.getByRole("button", { name: "Grant consent" }).click();
  await expect(page.getByText("Optional context consent granted.")).toBeVisible();
  await expect(page.getByText("Consent active").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Consent history" })).toBeVisible();

  // Download a complete JSON backup and a CSV dataset, checking content and secret exclusion.
  const jsonText = await downloadText(page, "Full JSON backup");
  const bundle = JSON.parse(jsonText) as {
    app: string;
    schemaVersion: string;
    counts: { routines: number; workouts: number; checkIns: number; experiments: number; consents: number };
    workouts: { title: string; exercises: { sets: { actualLoadKg: number | null }[] }[] }[];
    experiments: { versions: unknown[]; observations: unknown[] }[];
    user: { email: string };
  };
  expect(bundle.app).toBe("RepLab");
  expect(bundle.schemaVersion).toBe("1");
  expect(bundle.user.email).toBe(email);
  expect(bundle.counts.routines).toBe(1);
  expect(bundle.counts.workouts).toBe(1);
  expect(bundle.counts.checkIns).toBe(1);
  expect(bundle.counts.experiments).toBe(1);
  expect(bundle.workouts[0].title).toBe("Upper A");
  expect(bundle.workouts[0].exercises[0].sets.map((set) => set.actualLoadKg)).toEqual([80, 82.5]);
  expect(bundle.experiments[0].versions.length).toBe(1);
  expect(bundle.experiments[0].observations.length).toBe(1);
  expect(jsonText).not.toContain(PASSWORD);
  expect(jsonText).not.toMatch(/passwordHash|sessionToken|accessToken|refreshToken/i);

  const csvText = await downloadText(page, "Workouts and sets CSV");
  expect(csvText.split("\n")[0]).toContain("workout_title");
  expect(csvText).toContain("Upper A");
  expect(csvText).not.toContain(PASSWORD);

  // Delete optional check-in context without deleting the completed workout.
  await page.getByRole("button", { name: "Delete check-in data" }).click();
  const deleteCheckInsDialog = page.getByRole("dialog");
  await deleteCheckInsDialog.getByRole("checkbox").check();
  await deleteCheckInsDialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page).toHaveURL(/\/settings\?privacy=checkins-deleted&count=1$/);
  await expect(page.getByText("Deleted 1 check-in. Workouts and routines were kept.")).toBeVisible();
  await expect(page.getByRole("button", { name: "No check-ins to delete" })).toBeDisabled();

  // Signing out removes device-local drafts and requires a fresh sign-in.
  await page.evaluate(() => localStorage.setItem("replab:workout-draft:fake", "{}"));
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("replab:workout-draft:"))))
    .toBe(false);

  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/today$/);

  // Account deletion clears drafts and cascades the account to the sign-in notice.
  await page.goto("/settings");
  await page.evaluate(() => localStorage.setItem("replab:workout-draft:another", "{}"));
  await page.getByRole("button", { name: "Delete account" }).click();
  const deleteAccountDialog = page.getByRole("dialog");
  await expect(deleteAccountDialog.getByRole("heading", { name: "Delete your RepLab account?" })).toBeVisible();
  await deleteAccountDialog.getByLabel("Confirm your password").fill(PASSWORD);
  await deleteAccountDialog.getByLabel("Type DELETE to confirm").fill("DELETE");
  await deleteAccountDialog.getByRole("button", { name: "Delete account permanently" }).click();
  await expect(page).toHaveURL(/\/sign-in\?deleted=1$/);
  await expect(
    page.getByText("Your account and all associated data were permanently deleted."),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).some((key) => key.startsWith("replab:workout-draft:")),
    ),
  ).toBe(false);

  // Deleted credentials cannot sign in again.
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Invalid email or password" })).toBeVisible();
});

test("mobile active workout applies last time to empty sets and keeps rest controls usable at 320px", async ({
  page,
}) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await page.setViewportSize({ width: 320, height: 568 });
  await signUp(page, "Mobile Lifter", uniqueEmail("apply"));

  await page.getByRole("link", { name: "Train", exact: true }).click();
  await page.getByRole("link", { name: "New routine" }).click();
  await page.getByLabel("Title").fill("Apply Test");
  await page.getByRole("button", { name: "Add exercise" }).click();
  const exerciseSelect = page.getByRole("combobox", { name: "Exercise", exact: true });
  const benchValue = await exerciseSelect.evaluate((select) => {
    const options = Array.from((select as HTMLSelectElement).options);
    return options.find((option) => option.textContent?.includes("Barbell bench press"))?.value ?? null;
  });
  if (!benchValue) throw new Error("Bench press option not found");
  await exerciseSelect.selectOption(benchValue);
  await page.getByLabel("Sets").fill("2");
  await page.getByLabel("Min reps").fill("5");
  await page.getByLabel("Max reps").fill("8");
  await page.getByLabel("Rest (s)").fill("120");
  await page.getByRole("button", { name: "Save routine" }).click();
  await expect(page).toHaveURL(/\/train\?saved=/);
  await expectNoHorizontalOverflow(page, "/train routine saved @ 320px");

  // First session records one working set at 100 kg x 5.
  await page.getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const firstBench = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Barbell bench press" }) });
  const firstRows = firstBench.locator("ol > li");
  await firstRows.nth(0).getByLabel("Load (kg)").fill("100");
  await firstRows.nth(0).getByLabel("Reps").fill("5");
  await firstRows.nth(0).getByRole("button", { name: "Mark set 1 complete" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await expectNoHorizontalOverflow(page, "active workout with rest timer @ 320px");
  await page.getByRole("timer").getByRole("button", { name: "Skip rest" }).click();
  await page.getByRole("button", { name: "Finish workout" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Finish workout" }).click();
  await expect(page).toHaveURL(/\/workouts\/[^?]+\?finished=1$/);

  // Next session starts blank, then applies last time's working set as editable hints only.
  await page.getByRole("link", { name: "Train", exact: true }).click();
  await page.getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const nextBench = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Barbell bench press" }) });
  await expect(nextBench).toContainText("Last time");
  await nextBench.getByRole("button", { name: "Apply last time to empty sets" }).click();
  const nextRows = nextBench.locator("ol > li");
  await expect(nextRows.nth(0).getByLabel("Load (kg)")).toHaveValue("100");
  await expect(nextRows.nth(0).getByLabel("Reps")).toHaveValue("5");
  await expect(nextRows.nth(1).getByLabel("Load (kg)")).toHaveValue("");
  await expect(nextRows.nth(0).getByRole("button", { name: "Mark set 1 complete" })).toBeVisible();
  await expect(page.getByText(/Applied last session to 1 empty set/)).toBeVisible();
  await expectNoHorizontalOverflow(page, "active workout after apply last time @ 320px");
});

async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return Math.max(doc.scrollWidth, document.body.scrollWidth) - window.innerWidth;
  });
  expect(overflow, `${label} overflows a 320px viewport horizontally`).toBeLessThanOrEqual(1);
}

test("public demo explorer tabs are interactive, fictional and fit a 320px viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/demo");
  await expect(page.getByText("Public demo / fictional records only")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Today" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "A complete training block, read like your own" })).toBeVisible();

  // M9 sample insights are fictional, gated and traceable to the 33 synthetic sessions.
  await expect(page.getByRole("heading", { name: "Insights from the fictional log" })).toBeVisible();
  const demoInsights = page.locator('section[aria-labelledby="insights-heading"]');
  const demoConsistencyInsight = demoInsights
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Training consistency", exact: true }) });
  await expect(demoConsistencyInsight).toContainText("n = 33");
  await expect(demoConsistencyInsight.getByText("Descriptive", { exact: true }).first()).toBeVisible();
  await demoConsistencyInsight.locator("summary").click();
  await expect(demoConsistencyInsight.locator("ul > li")).toHaveCount(33);
  await expect(demoConsistencyInsight).toContainText("Supporting sessions (33 observations)");
  await expectNoHorizontalOverflow(page, "/demo Today with insights @ 320px");

  // Today's shortcut buttons open the matching tabs.
  await page.getByRole("button", { name: "Explore sample progress" }).click();
  await expect(page.getByRole("tab", { name: "Progress" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Exercise trends" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Session-by-session values" })).toBeVisible();
  await expect(page.getByText("Estimated 1RM by session (kg)")).toBeVisible();
  await expectNoHorizontalOverflow(page, "/demo Progress @ 320px");

  // M9 session duration, consistency and repeat-load sections render tables/details at 320px.
  await expect(page.getByRole("heading", { name: "Session duration trend" })).toBeVisible();
  const demoDuration = page.locator('section[aria-labelledby="duration-trend-heading"]');
  await expect(demoDuration).toContainText("n = 33");
  await expect(demoDuration.getByRole("table")).toContainText("Lower A");
  const demoConsistency = page.locator('section[aria-labelledby="consistency-heading"]');
  await expect(demoConsistency).toContainText("Current streak");
  await expect(demoConsistency).toContainText("Longest streak");
  await demoConsistency.getByText("Per-week counts and definitions").click();
  await expect(demoConsistency.getByRole("table")).toContainText("2026-");
  await expect(demoConsistency).toContainText("Monday through Sunday");
  const demoRepeatLoad = page.locator('section[aria-labelledby="repeat-load-heading"]');
  const demoBenchCard = demoRepeatLoad
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Barbell bench press" }) });
  const demoGroup90 = demoBenchCard.locator("details").filter({ hasText: "90 kg" }).first();
  await expect(demoGroup90).toContainText("n = 3");
  await expect(demoGroup90).toContainText("Exploratory");
  await expect(demoGroup90).toContainText("6 → 7 reps (+1)");
  await demoGroup90.locator("summary").click();
  await expect(demoGroup90).toContainText("Earliest:");
  await expect(demoGroup90).toContainText("Change:");
  await expect(demoGroup90.locator("ol > li")).toHaveCount(3);
  await expectNoHorizontalOverflow(page, "/demo Progress M9 sections @ 320px");

  // Selecting a duration exercise switches the primary chart and volume support.
  const progressExercise = page.getByLabel("Demo exercise");
  const plankValue = await progressExercise.evaluate((select) => {
    const options = Array.from((select as HTMLSelectElement).options);
    return options.find((option) => option.textContent?.includes("Plank"))?.value ?? null;
  });
  if (!plankValue) throw new Error("Plank option not found in demo progress");
  await progressExercise.selectOption(plankValue);
  await expect(page.getByText("Total working-set hold time by session (minutes)")).toBeVisible();
  await expect(
    page.getByText("Working-set volume load is only computed for weight + reps exercises."),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page, "/demo Progress (Plank) @ 320px");

  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByRole("heading", { name: "Session log" })).toBeVisible();
  await expect(page.getByText("Showing 33 of 33 sample sessions.")).toBeVisible();
  await expectNoHorizontalOverflow(page, "/demo History @ 320px");
  await page.getByLabel("Filter sample sessions by routine").selectOption({ label: "Lower A" });
  await expect(page.getByRole("status")).not.toContainText("Showing 33 of 33 sample sessions.");
  await expect(page.getByRole("status")).toContainText("of 33 sample sessions.");

  await page.getByRole("tab", { name: "Context explorer" }).click();
  await expect(page.getByRole("heading", { name: "Compare sessions by context factor" })).toBeVisible();
  await expect(page.getByText("Descriptive comparison").first()).toBeVisible();
  await expect(page.getByText(/never causal effects/i)).toBeVisible();
  await expectNoHorizontalOverflow(page, "/demo Context @ 320px");

  // Squat / sleep has only 3-7 observations per group, so it must stay exploratory.
  const contextExercise = page.getByLabel("Context demo exercise");
  const squatValue = await contextExercise.evaluate((select) => {
    const options = Array.from((select as HTMLSelectElement).options);
    return options.find((option) => option.textContent?.includes("Barbell back squat"))?.value ?? null;
  });
  if (!squatValue) throw new Error("Squat option not found in demo context explorer");
  await contextExercise.selectOption(squatValue);
  await expect(page.getByText("Exploratory comparison").first()).toBeVisible();
  await expectNoHorizontalOverflow(page, "/demo Context (squat) @ 320px");
});

test("CSV import and JSON backup import into another account with duplicate protection", async ({
  page,
}) => {
  const sourceEmail = uniqueEmail("import-source");
  await signUp(page, "Source Lifter", sourceEmail);
  await page.goto("/settings");

  const csv = [
    "date,time,timezone,workout_title,exercise,metric,convention,load_kg,reps,sleep_hours,energy,caffeine_used,notes",
    '2026-11-02,18:30,Europe/Prague,Imported CSV day,Zercher carry,load,total,60,10,7.5,4,true,"Quoted, ""note"" with comma"',
    '2026-11-02,18:30,Europe/Prague,Imported CSV day,Barbell bench press,load,total,80,5,7.5,4,true,"Quoted, ""note"" with comma"',
  ].join("\n");
  await page.getByLabel("Import file").setInputFiles({
    name: "tracker.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByText("Import preview")).toBeVisible();
  await expect(page.getByText("New custom exercises: Zercher carry.")).toBeVisible();
  await expect(page.getByText(/Importing 1 check-in will record optional-context consent/)).toBeVisible();
  await expect(page.getByText("Imported CSV day").first()).toBeVisible();
  await page.getByRole("button", { name: "Import records" }).click();
  await expect(page.getByText("Import complete")).toBeVisible();
  await expect(page.getByText("Created 1 workout, 1 check-in.")).toBeVisible();
  await expect(page.getByText("New custom exercises: Zercher carry.")).toBeVisible();

  await page.goto("/history");
  await expect(page.getByRole("link", { name: "Imported CSV day" }).first()).toBeVisible();

  // Export a complete backup from the source account, then sign out.
  await page.goto("/settings");
  const jsonText = await downloadText(page, "Full JSON backup");
  const exported = JSON.parse(jsonText) as { counts: { workouts: number; checkIns: number } };
  expect(exported.counts.workouts).toBe(1);
  expect(exported.counts.checkIns).toBe(1);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);

  // Import into a second account: preview writes nothing, commit creates everything.
  const targetEmail = uniqueEmail("import-target");
  await signUp(page, "Target Lifter", targetEmail);
  await page.goto("/settings");
  const uploadJson = async (filename: string) => {
    await page.getByLabel("Import file").setInputFiles({
      name: filename,
      mimeType: "application/json",
      buffer: Buffer.from(jsonText, "utf8"),
    });
  };
  await uploadJson("backup.json");
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByText("Import preview")).toBeVisible();
  await expect(page.getByText("Imported CSV day").first()).toBeVisible();
  await expect(page.getByText("New custom exercises: Zercher carry.")).toBeVisible();
  await expect(page.getByText(/Importing 1 check-in will record optional-context consent/)).toBeVisible();
  await expect(page.getByText("Not imported")).toBeVisible();
  await page.getByRole("button", { name: "Import records" }).click();
  await expect(page.getByText("Import complete")).toBeVisible();
  await expect(page.getByText("Created 1 workout, 1 check-in.")).toBeVisible();

  await page.goto("/history");
  await expect(page.getByRole("link", { name: "Imported CSV day" }).first()).toBeVisible();

  // Re-importing the same content is previewed as duplicates and cannot be committed.
  await page.goto("/settings");
  await uploadJson("backup-copy.json");
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByText("Import preview")).toBeVisible();
  await expect(page.getByText("Nothing new to import. Every supported record is either already present or skipped.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import records" })).toBeDisabled();
});

test("public pages fit a narrow 320px mobile viewport and PWA fallback is served", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const route of ["/", "/demo", "/sign-in", "/sign-up", "/offline"]) {
    await page.goto(route);
    await expectNoHorizontalOverflow(page, route);
  }
  await page.goto("/offline");
  await expect(page.getByRole("heading", { name: "You are offline" })).toBeVisible();

  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  expect(await manifest.text()).toContain("RepLab");

  const worker = await request.get("/sw.js");
  expect(worker.ok()).toBe(true);
  expect(worker.headers()["content-type"] ?? "").toContain("javascript");
  expect(await worker.text()).toContain("replab-v1");

  await page.goto("/");
  await expect
    .poll(() =>
      page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
    )
    .toBeGreaterThan(0);
});

test("signed-in tabs fit mobile 320px and tablet 768px viewports", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signUp(page, "Mobile Tester", uniqueEmail("mobile"));
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 768, height: 1024 },
  ]) {
    await page.setViewportSize(viewport);
    for (const route of ["/today", "/train", "/history", "/progress", "/experiments", "/settings", "/exercises"]) {
      await page.goto(route);
      await expectNoHorizontalOverflow(page, `${route} @ ${viewport.width}px`);
    }
  }
});
