import { resolveAllowedOrigin } from "../../../shared/sso-origins.js";
import {
  buildSsoCookieHeaders,
  buildSsoPayload,
  signSsoCookiePayload,
  verifyFirebaseIdToken
} from "../../../shared/sso-crypto.js";

const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

function corsHeaders(origin) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type, X-Therustiva-SSO"
    );
  }
  return headers;
}

function jsonResponse(data, status, origin, extraCookies = []) {
  const headers = corsHeaders(origin);
  for (const cookie of extraCookies) {
    headers.append("Set-Cookie", cookie);
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export async function onRequestOptions({ request, env }) {
  const origin = resolveAllowedOrigin(request, env);
  if (!origin) {
    return new Response(null, { status: 403 });
  }
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}

export async function onRequestPost({ request, env }) {
  const origin = resolveAllowedOrigin(request, env);
  if (!origin) {
    return jsonResponse({ error: "Origin not allowed." }, 403, null);
  }
  if (request.headers.get("X-Therustiva-SSO") !== "1") {
    return jsonResponse({ error: "Missing SSO request header." }, 400, origin);
  }
  if (!env.SSO_COOKIE_SECRET) {
    return jsonResponse({ error: "SSO service is not configured." }, 503, origin);
  }

  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse({ error: "Missing Bearer token." }, 401, origin);
  }
  const idToken = authHeader.slice(7).trim();

  try {
    const jwksRes = await fetch(FIREBASE_JWKS_URL, {
      cf: { cacheEverything: true, cacheTtl: 3600 }
    });
    if (!jwksRes.ok) {
      return jsonResponse({ error: "Unable to verify signing keys." }, 502, origin);
    }
    const jwks = await jwksRes.json();

    const nowSec = Math.floor(Date.now() / 1000);
    const verified = await verifyFirebaseIdToken(idToken, {
      projectId: "therustiva",
      jwks,
      nowSec
    });

    const payload = buildSsoPayload({
      uid: verified.uid,
      authAt: verified.authTime,
      nowSec
    });
    const cookieValue = await signSsoCookiePayload(payload, env.SSO_COOKIE_SECRET);
    const setCookies = buildSsoCookieHeaders({
      cookieValue,
      sid: payload.sid,
      maxAgeSeconds: payload.exp - nowSec
    });

    return jsonResponse(
      { ok: true, sid: payload.sid, exp: payload.exp },
      200,
      origin,
      setCookies
    );
  } catch {
    return jsonResponse({ error: "Invalid or expired Firebase session." }, 401, origin);
  }
}
