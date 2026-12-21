import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

const PASSWORD = "E2e-ui-audit-pass-123";
const VIEWPORTS = [360, 390, 430, 768, 1024, 1440, 1920] as const;
const REPRESENTATIVE_VIEWPORTS = [360, 768, 1440] as const;
const THEMES = ["light", "dark"] as const;
const PHASE = process.env.UI_AUDIT_PHASE === "verified" ? "verified" : "baseline";

function uniqueEmail(): string {
  return `ui-audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

async function signUp(page: Page): Promise<void> {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill("UI Audit Lifter");
  await page.getByLabel("Email").fill(uniqueEmail());
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/today$/);
}

async function expectNoOverflow(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return Math.max(root.scrollWidth, document.body.scrollWidth) - window.innerWidth;
  });
  expect(overflow, `${label} has horizontal page overflow`).toBeLessThanOrEqual(1);
}

async function captureScreen(
  page: Page,
  info: TestInfo,
  name: string,
  screenshotWidths: readonly number[] = VIEWPORTS,
): Promise<void> {
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: width < 600 ? 800 : 960 });
      await expectNoOverflow(page, `${name} / ${theme} / ${width}px`);
      if (!screenshotWidths.includes(width)) continue;
      await page.evaluate(() => document.fonts.ready);
      const file = info.outputPath(
        path.join("screenshots", `${PHASE}-${name}-${theme}-${width}.png`),
      );
      mkdirSync(path.dirname(file), { recursive: true });
      await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
    }
  }
}

test("UI audit captures public and demo screens across themes and target widths", async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  page.setDefaultTimeout(10_000);
  for (const route of ["/", "/sign-in", "/sign-up"]) {
    await page.goto(route);
    await captureScreen(page, testInfo, route === "/" ? "landing" : route.slice(1));
  }

  await page.goto("/demo");
  for (const [tab, slug] of [
    ["Today", "demo-today", true],
    ["History", "demo-history", false],
    ["Progress", "demo-progress", false],
    ["Context explorer", "demo-context", true],
  ] as const) {
    if (tab !== "Today") await page.getByRole("tab", { name: tab }).click();
    await captureScreen(
      page,
      testInfo,
      slug,
      tab === "Today" || tab === "Context explorer" ? VIEWPORTS : REPRESENTATIVE_VIEWPORTS,
    );
  }
});

test("UI audit covers authenticated empty states and the synthetic Hevy journey", async ({ page }, testInfo) => {
  test.setTimeout(360_000);
  page.setDefaultTimeout(10_000);
  await signUp(page);

  const emptyRoutes = [
    ["/today", "today-empty"],
    ["/train", "train-empty"],
    ["/history", "history-empty"],
    ["/progress", "progress-empty"],
    ["/experiments", "experiments-empty"],
    ["/experiments/new", "experiment-builder-empty"],
    ["/settings", "settings"],
    ["/exercises", "exercise-library"],
    ["/routines/new", "routine-builder"],
    ["/local-analytics", "local-analytics"],
    ["/integrations", "integrations-empty"],
  ] as const;
  const matrixRoutes = new Set(["/today", "/train", "/progress", "/settings", "/integrations"]);
  for (const [route, slug] of emptyRoutes) {
    await page.goto(route);
    await captureScreen(
      page,
      testInfo,
      slug,
      matrixRoutes.has(route) ? VIEWPORTS : REPRESENTATIVE_VIEWPORTS,
    );
  }

  let syncStep = 0;
  let connectionExists = false;
  let connectionStatus: "syncing" | "error" | "connected" = "syncing";
  let deletedImportedData: boolean | null = null;
  const connected = {
    id: "synthetic-connection",
    authType: "api_key",
    username: "ui_audit",
    status: "connected",
    syncPhase: "complete",
    syncPage: 1,
    syncMode: null,
    syncStartedAt: null,
    lastSyncAt: "2026-12-21T12:00:00.000Z",
    retryAfterAt: null,
    lastSyncError: null,
    counts: {
      workout: 24,
      exercise_template: 18,
      routine: 3,
      routine_folder: 1,
      body_measurement: 4,
    },
  };
  await page.route("**/api/integrations/hevy", async (route) => {
    await route.fulfill({
      json: {
        ok: true,
        connection: connectionExists
          ? {
              ...connected,
              status: connectionStatus,
              syncPhase: connectionStatus === "connected" ? "complete" : "workouts",
              lastSyncError: connectionStatus === "error" ? "Synthetic temporary provider pause." : null,
            }
          : null,
      },
    });
  });
  await page.route("**/api/integrations/hevy/connect", async (route) => {
    const request = route.request();
    expect(request.method()).toBe("POST");
    expect(request.postDataJSON()).toEqual({ apiKey: "synthetic-ui-only-key-123456" });
    connectionExists = true;
    await route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/integrations/hevy/sync", async (route) => {
    syncStep += 1;
    if (syncStep === 1) {
      connectionStatus = "error";
      await route.fulfill({
        status: 502,
        json: { ok: false, error: "Synthetic Hevy sync pause. Your saved progress is safe; try again." },
      });
      return;
    }
    connectionStatus = syncStep > 2 ? "connected" : "syncing";
    await route.fulfill({
      json: {
        ok: true,
        complete: syncStep > 2,
        busy: false,
        phase: syncStep > 2 ? "complete" : "workouts",
        page: syncStep,
        pageCount: 2,
        counts: connected.counts,
        retryAfterAt: null,
      },
    });
  });
  await page.route("**/api/integrations/hevy/disconnect", async (route) => {
    deletedImportedData = route.request().postDataJSON().deleteImportedData;
    await route.fulfill({ json: { ok: true } });
  });

  await page.goto("/integrations");
  await expect(page.getByText("OAuth is currently unavailable.")).toBeVisible();
  await page.getByLabel("Hevy personal API key").fill("synthetic-ui-only-key-123456");
  await page.getByRole("button", { name: "Connect Hevy" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Synthetic Hevy sync pause" }),
  ).toBeVisible();
  await expect(page.getByText("Needs attention")).toBeVisible();
  await captureScreen(page, testInfo, "integrations-sync-error", REPRESENTATIVE_VIEWPORTS);

  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByRole("heading", { name: "@ui_audit" })).toBeVisible();
  await expect(page.getByText(/Hevy sync complete/)).toBeVisible();
  await expect(page.getByText("24", { exact: true })).toBeVisible();
  await captureScreen(page, testInfo, "integrations-connected", REPRESENTATIVE_VIEWPORTS);

  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByRole("heading", { name: "What should happen to imported data?" })).toBeVisible();
  await captureScreen(page, testInfo, "integrations-disconnect", REPRESENTATIVE_VIEWPORTS);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Disconnect and delete" }).click();
  await expect(page.getByText(/Imported workout data was removed/)).toBeVisible();
  expect(deletedImportedData).toBe(true);
});

test("UI audit covers populated training and experiment states", async ({ page }, testInfo) => {
  test.setTimeout(360_000);
  page.setDefaultTimeout(10_000);
  await signUp(page);

  await page.goto("/routines/new");
  await page.getByLabel("Title").fill("UI audit strength day");
  await page.getByRole("button", { name: "Add exercise" }).click();
  const exerciseSelect = page.getByRole("combobox", { name: "Exercise", exact: true });
  const benchValue = await exerciseSelect.evaluate((select) => {
    const options = Array.from((select as HTMLSelectElement).options);
    return options.find((option) => option.textContent?.includes("Barbell bench press"))?.value ?? null;
  });
  if (!benchValue) throw new Error("Bench press option missing from routine exercise picker");
  await exerciseSelect.selectOption(benchValue);
  await page.getByLabel("Sets").fill("1");
  await page.getByLabel("Min reps").fill("5");
  await page.getByLabel("Max reps").fill("8");
  await captureScreen(page, testInfo, "routine-builder-populated", REPRESENTATIVE_VIEWPORTS);
  await page.getByRole("button", { name: "Save routine" }).click();
  await expect(page).toHaveURL(/\/train\?saved=/);
  await captureScreen(page, testInfo, "train-populated", REPRESENTATIVE_VIEWPORTS);

  const routineHref = await page.getByRole("link", { name: "UI audit strength day" }).first().getAttribute("href");
  if (!routineHref) throw new Error("Saved routine link missing");
  await page.goto(routineHref);
  await captureScreen(page, testInfo, "routine-detail", REPRESENTATIVE_VIEWPORTS);

  await page.goto("/train");
  const routineCard = page.locator("article").filter({ hasText: "UI audit strength day" });
  await routineCard.getByRole("button", { name: "Start workout" }).click();
  const checkIn = page.getByRole("dialog");
  await expect(checkIn.getByRole("heading", { name: "How are you starting this session?" })).toBeVisible();
  await captureScreen(page, testInfo, "preworkout-checkin", REPRESENTATIVE_VIEWPORTS);
  await checkIn.getByRole("button", { name: "Skip" }).click();

  const workoutId = new URL(page.url()).pathname.split("/").pop();
  if (!workoutId) throw new Error("Active workout id missing");
  await captureScreen(page, testInfo, "active-workout", REPRESENTATIVE_VIEWPORTS);

  const bench = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Barbell bench press" }) });
  await bench.getByLabel("Load (kg)").fill("60");
  await bench.getByLabel("Reps").fill("8");
  await bench.getByRole("button", { name: "Mark set 1 complete" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await captureScreen(page, testInfo, "active-workout-rest-timer", REPRESENTATIVE_VIEWPORTS);

  await page.getByRole("button", { name: "Finish workout" }).first().click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Finish this workout?" })).toBeVisible();
  await captureScreen(page, testInfo, "finish-confirmation", REPRESENTATIVE_VIEWPORTS);
  await page.getByRole("dialog").getByRole("button", { name: "Finish workout" }).click();
  await expect(page).toHaveURL(new RegExp(`/workouts/${workoutId}\\?finished=1$`));
  await captureScreen(page, testInfo, "workout-detail", REPRESENTATIVE_VIEWPORTS);

  await page.goto(`/workouts/${workoutId}/edit`);
  await captureScreen(page, testInfo, "workout-edit", REPRESENTATIVE_VIEWPORTS);
  await page.goto("/history");
  await captureScreen(page, testInfo, "history-populated", REPRESENTATIVE_VIEWPORTS);
  await page.goto("/progress");
  await captureScreen(page, testInfo, "progress-populated", REPRESENTATIVE_VIEWPORTS);

  await page.goto("/experiments/new");
  await page.getByLabel("Title").fill("UI audit sleep and bench");
  await page.getByLabel(/Question/).fill("How does sleep compare with bench performance?");
  await page.getByRole("button", { name: "Create experiment" }).click();
  await expect(page).toHaveURL(/\/experiments\/[^/]+\?saved=1$/);
  const experimentHref = new URL(page.url()).pathname;
  await captureScreen(page, testInfo, "experiment-results", REPRESENTATIVE_VIEWPORTS);
  await page.goto(`${experimentHref}/edit`);
  await captureScreen(page, testInfo, "experiment-edit", REPRESENTATIVE_VIEWPORTS);
});
