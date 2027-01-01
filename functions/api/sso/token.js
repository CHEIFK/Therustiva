import { resolveAllowedOrigin } from "../../../shared/sso-origins.js";
import {
  buildSsoCookieHeaders,
  createFirebaseCustomToken,
  createGoogleAccessAssertion,
  parseCookies,
  renewSsoPayload,
  signSsoCookiePayload,
  SSO_COOKIE_NAME,
  verifySsoCookie
} from "../../../shared/sso-crypto.js";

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
    headers.set("Access-Control-Allow-Headers", "Content-Type, X-Therustiva-SSO");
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

async function fetchActiveAccountStatus({ clientEmail, privateKeyPem, uid, nowSec }) {
  const assertion = await createGoogleAccessAssertion({
    clientEmail,
    privateKeyPem,
    nowSec
  });

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  if (!tokenRes.ok) {
    throw new Error("UPSTREAM_AUTH_TOKEN_ERROR");
  }
  const { access_token: accessToken } = await tokenRes.json();

  const lookupRes = await fetch(
    "https://identitytoolkit.googleapis.com/v1/projects/therustiva/accounts:lookup",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ localId: [uid] })
    }
  );
  if (!lookupRes.ok) {
    throw new Error("UPSTREAM_LOOKUP_ERROR");
  }
  const lookupData = await lookupRes.json();
  const user = Array.isArray(lookupData.users) ? lookupData.users[0] : null;
  if (!user || user.disabled) {
    return { active: false };
  }
  const email = typeof user.email === "string" ? user.email.toLowerCase() : "";
  if (!email.endsWith("@therustiva.local")) {
    return { active: false };
  }
  return { active: true };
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
  if (!env.SSO_COOKIE_SECRET || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    return jsonResponse({ error: "SSO service is not configured." }, 503, origin);
  }

  const cookies = parseCookies(request.headers.get("Cookie"));
  const ssoCookie = cookies[SSO_COOKIE_NAME];
  const nowSec = Math.floor(Date.now() / 1000);

  const verification = await verifySsoCookie(ssoCookie, {
    currentSecret: env.SSO_COOKIE_SECRET,
    previousSecret: env.SSO_COOKIE_SECRET_PREVIOUS || "",
    nowSec
  });

  if (!verification.valid) {
    return jsonResponse({ error: "No valid SSO session." }, 401, origin);
  }

  try {
    const account = await fetchActiveAccountStatus({
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKeyPem: env.FIREBASE_PRIVATE_KEY,
      uid: verification.payload.uid,
      nowSec
    });
    if (!account.active) {
      return jsonResponse({ error: "Account is unavailable." }, 401, origin);
    }
  } catch {
    return jsonResponse({ error: "Unable to verify account status." }, 502, origin);
  }

  try {
    const customToken = await createFirebaseCustomToken({
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKeyPem: env.FIREBASE_PRIVATE_KEY,
      uid: verification.payload.uid,
      nowSec
    });

    const responseCookies = [];
    let renewed = false;
    if (verification.needsRenewal) {
      const nextPayload = renewSsoPayload(verification.payload, nowSec);
      const nextValue = await signSsoCookiePayload(nextPayload, env.SSO_COOKIE_SECRET);
      responseCookies.push(
        ...buildSsoCookieHeaders({
          cookieValue: nextValue,
          sid: nextPayload.sid,
          maxAgeSeconds: nextPayload.exp - nowSec
        })
      );
      renewed = true;
    }

    return jsonResponse(
      {
        customToken,
        sid: verification.payload.sid,
        renewed
      },
      200,
      origin,
      responseCookies
    );
  } catch {
    return jsonResponse({ error: "Unable to issue session token." }, 500, origin);
  }
}
