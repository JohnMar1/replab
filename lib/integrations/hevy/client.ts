import type {
  HevyBodyMeasurement,
  HevyCredentials,
  HevyExerciseTemplate,
  HevyPage,
  HevyRoutine,
  HevyRoutineFolder,
  HevyTokenResponse,
  HevyUserInfo,
  HevyWorkout,
  HevyWorkoutEvent,
} from "./types";

const API_BASE = "https://api.hevyapp.com";
const TOKEN_URL = "https://hevy.com/api/token";
const REQUEST_TIMEOUT_MS = 15_000;

export class HevyApiError extends Error {
  readonly retryAt: Date | null;

  constructor(
    readonly status: number | null,
    readonly code: "rate_limited" | "unauthorized" | "unavailable" | "invalid_response",
    message: string,
    retryAt: Date | null = null,
  ) {
    super(message);
    this.name = "HevyApiError";
    this.retryAt = retryAt;
  }
}

function safeError(status: number): HevyApiError {
  if (status === 401 || status === 403) {
    return new HevyApiError(status, "unauthorized", "Hevy rejected the connection. Reconnect it and try again.");
  }
  if (status === 429) {
    return new HevyApiError(
      status,
      "rate_limited",
      "Hevy's request limit was reached. Sync will be available again after the five-minute limit window.",
      new Date(Date.now() + 5 * 60_000),
    );
  }
  return new HevyApiError(
    status,
    "unavailable",
    status >= 500
      ? "Hevy is temporarily unavailable. Try syncing again shortly."
      : "Hevy could not complete this read request.",
  );
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function parseResponse(response: Response): Promise<unknown> {
  if (!response.ok) throw safeError(response.status);
  try {
    return await response.json();
  } catch {
    throw new HevyApiError(response.status, "invalid_response", "Hevy returned an unreadable response.");
  }
}

async function request(
  url: URL,
  credentials: HevyCredentials,
  fetcher: typeof fetch,
): Promise<unknown> {
  const headers = new Headers({ Accept: "application/json" });
  if (credentials.kind === "api_key") {
    headers.set("api-key", credentials.apiKey);
  } else {
    headers.set("Authorization", `Bearer ${credentials.accessToken}`);
  }
  try {
    const response = await fetcher(url, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return await parseResponse(response);
  } catch (error) {
    if (error instanceof HevyApiError) throw error;
    throw new HevyApiError(null, "unavailable", "Could not reach Hevy. Check the connection and try again.");
  }
}

function pageResult<T>(
  payload: unknown,
  collectionKey: string,
  requestedPage: number,
): HevyPage<T> {
  const root = record(payload);
  const items = root?.[collectionKey];
  const page = root?.page;
  const pageCount = root?.page_count;
  if (
    !root ||
    !Array.isArray(items) ||
    typeof page !== "number" ||
    !Number.isInteger(page) ||
    typeof pageCount !== "number" ||
    !Number.isInteger(pageCount) ||
    page < 1 ||
    pageCount < 0 ||
    page !== requestedPage
  ) {
    throw new HevyApiError(null, "invalid_response", "Hevy returned an unexpected paginated response.");
  }
  return { items: items as T[], page, pageCount };
}

export async function getHevyUserInfo(
  credentials: HevyCredentials,
  fetcher: typeof fetch = fetch,
): Promise<HevyUserInfo> {
  const payload = await request(new URL("/v1/user/info", API_BASE), credentials, fetcher);
  const root = record(payload);
  const data = record(root?.data) ?? root;
  const id = typeof data?.id === "string"
    ? data.id
    : typeof data?.user_id === "string"
      ? data.user_id
      : null;
  const username = typeof data?.username === "string" ? data.username : null;
  const profilePicture =
    typeof data?.profile_pic === "string"
      ? data.profile_pic
      : typeof data?.profile_picture === "string"
        ? data.profile_picture
        : null;
  if (!data || !id) {
    throw new HevyApiError(null, "invalid_response", "Hevy did not return a usable account identity.");
  }
  return { id, username, profilePicture };
}

export async function getHevyPage(
  type: "workouts" | "exercise_templates" | "routines" | "routine_folders" | "body_measurements",
  page: number,
  credentials: HevyCredentials,
  fetcher: typeof fetch = fetch,
): Promise<
  HevyPage<
    HevyWorkout | HevyExerciseTemplate | HevyRoutine | HevyRoutineFolder | HevyBodyMeasurement
  >
> {
  const url = new URL(`/v1/${type}`, API_BASE);
  const pageSize = type === "exercise_templates" ? 100 : type === "workouts" ? 10 : 10;
  url.searchParams.set("page", String(page));
  url.searchParams.set("pageSize", String(pageSize));
  const key =
    type === "workouts"
      ? "workouts"
      : type === "exercise_templates"
        ? "exercise_templates"
        : type === "routines"
          ? "routines"
          : type === "routine_folders"
            ? "routine_folders"
            : "body_measurements";
  return pageResult(await request(url, credentials, fetcher), key, page);
}

export async function getHevyWorkoutEvents(
  page: number,
  since: Date,
  credentials: HevyCredentials,
  fetcher: typeof fetch = fetch,
): Promise<HevyPage<HevyWorkoutEvent>> {
  const url = new URL("/v1/workouts/events", API_BASE);
  url.searchParams.set("page", String(page));
  url.searchParams.set("pageSize", "10");
  url.searchParams.set("since", since.toISOString());
  const payload = await request(url, credentials, fetcher);
  const root = record(payload);
  const events = root?.events;
  const responsePage = root?.page;
  const pageCount = root?.page_count;
  if (
    !root ||
    !Array.isArray(events) ||
    typeof responsePage !== "number" ||
    responsePage !== page ||
    typeof pageCount !== "number" ||
    !Number.isInteger(pageCount)
  ) {
    throw new HevyApiError(null, "invalid_response", "Hevy returned an unexpected workout-events response.");
  }
  return { items: events as HevyWorkoutEvent[], page, pageCount };
}

export async function exchangeHevyAuthorizationCode(
  code: string,
  config: { clientId: string; clientSecret: string },
  redirectUri: string,
  fetcher: typeof fetch = fetch,
): Promise<HevyTokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: redirectUri,
  });
  const response = await fetcher(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    redirect: "error",
  });
  const payload = record(await parseResponse(response));
  if (
    !payload ||
    typeof payload.access_token !== "string" ||
    typeof payload.refresh_token !== "string" ||
    !payload.access_token ||
    !payload.refresh_token ||
    typeof payload.expires_in !== "number" ||
    !Number.isFinite(payload.expires_in) ||
    payload.expires_in <= 0
  ) {
    throw new HevyApiError(null, "invalid_response", "Hevy did not return valid OAuth tokens.");
  }
  return payload as unknown as HevyTokenResponse;
}

export async function refreshHevyToken(
  credentials: Extract<HevyCredentials, { kind: "oauth" }>,
  config: { clientId: string; clientSecret: string },
  fetcher: typeof fetch = fetch,
): Promise<Extract<HevyCredentials, { kind: "oauth" }>> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: credentials.refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });
  const response = await fetcher(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    redirect: "error",
  });
  const payload = record(await parseResponse(response));
  if (
    !payload ||
    typeof payload.access_token !== "string" ||
    typeof payload.refresh_token !== "string" ||
    !payload.access_token ||
    !payload.refresh_token ||
    typeof payload.expires_in !== "number" ||
    !Number.isFinite(payload.expires_in) ||
    payload.expires_in <= 0
  ) {
    throw new HevyApiError(null, "invalid_response", "Hevy did not return valid refreshed tokens.");
  }
  return {
    kind: "oauth",
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt: Date.now() + payload.expires_in * 1000,
  };
}

export function hevyApiBaseForTests(): string {
  return API_BASE;
}
