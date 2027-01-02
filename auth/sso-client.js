import { signInWithCustomToken } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { isSsoEnabledHost, SSO_BROKER_ORIGIN } from "../shared/sso-origins.js";
import {
  clearSsoOptOutSid,
  getSsoOptOutSid,
  setSsoOptOutSid
} from "../sync/local-store.js";

const SSO_STATE_COOKIE_NAME = "therustiva_sso_state";
const ATTEMPTED_SID_PREFIX = "therustiva_sso_attempted_";
let inFlightSso = null;

export function getSsoStateSid(cookieString = typeof document !== "undefined" ? document.cookie : "") {
  if (!cookieString) return "";
  for (const part of cookieString.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === SSO_STATE_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return "";
}

function isSsoRuntimeSupported() {
  return (
    typeof window !== "undefined" &&
    window.location.protocol === "https:" &&
    isSsoEnabledHost(window.location.hostname)
  );
}

function hasAttemptedSid(sid) {
  try {
    return sessionStorage.getItem(`${ATTEMPTED_SID_PREFIX}${sid}`) === "1";
  } catch {
    return false;
  }
}

function markAttemptedSid(sid) {
  try {
    sessionStorage.setItem(`${ATTEMPTED_SID_PREFIX}${sid}`, "1");
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Establishes or refreshes the shared Domain=.therustiva.com SSO cookie after login/signup.
 */
export async function establishSsoSession(user) {
  clearSsoOptOutSid();
  if (!user || !isSsoRuntimeSupported()) return null;

  const idToken = await user.getIdToken();
  const response = await fetch(`${SSO_BROKER_ORIGIN}/api/sso/session`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Authorization": `Bearer ${idToken}`,
      "X-Therustiva-SSO": "1"
    }
  });

  if (!response.ok) return null;
  return response.json().catch(() => null);
}

/**
 * Attempts silent SSO on the current subdomain when signed out locally and not opted out.
 */
export async function attemptCrossSubdomainSso(auth) {
  if (!auth || !isSsoRuntimeSupported()) return false;
  if (auth.currentUser) return true;

  const sid = getSsoStateSid();
  if (!sid) return false;
  if (getSsoOptOutSid() === sid) return false;
  if (hasAttemptedSid(sid)) return false;

  if (inFlightSso) return inFlightSso;

  inFlightSso = (async () => {
    markAttemptedSid(sid);
    try {
      const response = await fetch(`${SSO_BROKER_ORIGIN}/api/sso/token`, {
        method: "POST",
        credentials: "include",
        headers: {
          "X-Therustiva-SSO": "1"
        }
      });
      if (!response.ok) return false;
      const data = await response.json().catch(() => null);
      if (!data?.customToken) return false;

      await signInWithCustomToken(auth, data.customToken);
      clearSsoOptOutSid();
      return true;
    } catch {
      return false;
    } finally {
      inFlightSso = null;
    }
  })();

  return inFlightSso;
}

/**
 * Marks only the current subdomain as signed out without deleting the shared SSO cookie.
 */
export function markSubdomainLoggedOut() {
  const sid = getSsoStateSid();
  if (sid) {
    setSsoOptOutSid(sid);
  }
}
