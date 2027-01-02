export const SSO_BROKER_ORIGIN = "https://therustiva.com";

export const BASE_SSO_ORIGINS = [
  "https://therustiva.com",
  "https://play.therustiva.com",
  "https://blog.therustiva.com",
  "https://notes.therustiva.com"
];

const EXACT_THERUSTIVA_ORIGIN = /^https:\/\/([a-z0-9-]+\.)?therustiva\.com$/;

/**
 * Builds the centrally controlled Set of exact allowed Therustiva origins.
 * Future subdomains can be added here or via `env.SSO_ALLOWED_ORIGINS`.
 *
 * @param {Record<string, unknown>} [env]
 * @returns {Set<string>}
 */
export function getAllowedSsoOrigins(env) {
  const allowed = new Set(BASE_SSO_ORIGINS);
  const rawExtra = typeof env?.SSO_ALLOWED_ORIGINS === "string" ? env.SSO_ALLOWED_ORIGINS : "";

  for (const part of rawExtra.split(",")) {
    const candidate = part.trim().toLowerCase();
    if (EXACT_THERUSTIVA_ORIGIN.test(candidate)) {
      allowed.add(candidate);
    }
  }

  return allowed;
}

/**
 * Returns the exact request Origin if present in the allowlist, or null.
 *
 * @param {Request} request
 * @param {Record<string, unknown>} [env]
 * @returns {string | null}
 */
export function resolveAllowedOrigin(request, env) {
  const origin = (request.headers.get("Origin") || "").trim().toLowerCase();
  if (!origin) return null;
  return getAllowedSsoOrigins(env).has(origin) ? origin : null;
}

/**
 * Checks whether a hostname supports cross-subdomain `.therustiva.com` SSO cookies.
 *
 * @param {string} hostname
 * @returns {boolean}
 */
export function isSsoEnabledHost(hostname) {
  const host = String(hostname || "").trim().toLowerCase();
  return host === "therustiva.com" || host.endsWith(".therustiva.com");
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isLoopbackOrigin(origin) {
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

/**
 * Validates a post-authentication return URL against explicitly allowed Therustiva origins
 * to prevent open redirects, scheme downgrades, credential-in-URL tricks, or opaque origins.
 *
 * @param {unknown} rawUrl
 * @param {{ currentOrigin?: string, env?: Record<string, unknown> }} [options]
 * @returns {string | null}
 */
export function validateReturnUrl(rawUrl, { currentOrigin = "", env } = {}) {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.origin === "null" || parsed.username || parsed.password) {
    return null;
  }

  const normalizedOrigin = parsed.origin.toLowerCase();
  const allowedOrigins = getAllowedSsoOrigins(env);

  if (parsed.protocol === "https:" && allowedOrigins.has(normalizedOrigin)) {
    return parsed.toString();
  }

  if (
    currentOrigin &&
    isLoopbackOrigin(currentOrigin) &&
    normalizedOrigin === currentOrigin.toLowerCase()
  ) {
    return parsed.toString();
  }

  return null;
}
