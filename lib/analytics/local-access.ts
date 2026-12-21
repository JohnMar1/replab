function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1";
}

function hostnameFromHostHeader(hostHeader: string | null): string | null {
  if (
    !hostHeader ||
    hostHeader.trim() !== hostHeader ||
    /[\s\\/@?#]/.test(hostHeader)
  ) return null;
  try {
    const url = new URL(`http://${hostHeader}`);
    if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) return null;
    return url.hostname;
  } catch {
    return null;
  }
}

function hostnameFromBaseUrl(baseUrl: string | null | undefined): string | null {
  if (!baseUrl) return null;
  try {
    const url = new URL(baseUrl);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      url.username ||
      url.password
    ) return null;
    return url.hostname;
  } catch {
    return null;
  }
}

/**
 * Fail closed unless explicitly enabled and both the request host and
 * canonical auth origin are loopback. The canonical-origin check prevents a
 * forged `Host: localhost` header from enabling this on a normal public
 * deployment.
 */
export function isLocalAnalyticsRequestAllowed(
  enabled: boolean,
  hostHeader: string | null,
  authBaseUrl: string | null | undefined,
  production = false,
): boolean {
  if (!enabled || production) return false;
  const requestHostname = hostnameFromHostHeader(hostHeader);
  const authHostname = hostnameFromBaseUrl(authBaseUrl);
  return Boolean(
    requestHostname &&
    authHostname &&
    isLoopbackHostname(requestHostname) &&
    isLoopbackHostname(authHostname),
  );
}

/**
 * The production E2E server may read only the checked-in synthetic fixture.
 * Comparing already-resolved paths prevents this exception from unlocking a
 * user-configured file when the test flag is accidentally present elsewhere.
 */
export function isE2eSyntheticDatasetAllowed(
  enabled: boolean,
  production: boolean,
  testFlag: string | undefined,
  configuredDatasetPath: string,
  syntheticFixturePath: string,
): boolean {
  return (
    enabled &&
    production &&
    testFlag === "true" &&
    configuredDatasetPath === syntheticFixturePath
  );
}
