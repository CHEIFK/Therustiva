export const SSO_COOKIE_NAME = "therustiva_sso";
export const SSO_STATE_COOKIE_NAME = "therustiva_sso_state";
export const SSO_SLIDING_TTL_SECONDS = 14 * 24 * 60 * 60;
export const SSO_RENEW_THRESHOLD_SECONDS = 7 * 24 * 60 * 60;
export const SSO_MAX_LIFETIME_SECONDS = 30 * 24 * 60 * 60;
export const FIREBASE_CUSTOM_TOKEN_TTL_SECONDS = 5 * 60;

const IDENTITY_TOOLKIT_AUD =
  "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function base64UrlEncodeBytes(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlEncodeJson(obj) {
  return base64UrlEncodeBytes(encoder.encode(JSON.stringify(obj)));
}

export function base64UrlDecodeBytes(str) {
  if (typeof str !== "string" || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error("Invalid base64url segment.");
  }
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function base64UrlDecodeJson(str) {
  return JSON.parse(decoder.decode(base64UrlDecodeBytes(str)));
}

export function generateOpaqueSessionId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function importHmacKey(secret, usage) {
  if (typeof secret !== "string" || secret.length < 16) {
    throw new Error("SSO cookie secret is missing or too short.");
  }
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage]
  );
}

export function buildSsoPayload({
  uid,
  sid = generateOpaqueSessionId(),
  authAt,
  nowSec = Math.floor(Date.now() / 1000)
}) {
  const safeAuthAt =
    typeof authAt === "number" && Number.isFinite(authAt) ? Math.floor(authAt) : nowSec;
  const maxExp = safeAuthAt + SSO_MAX_LIFETIME_SECONDS;
  const exp = Math.min(nowSec + SSO_SLIDING_TTL_SECONDS, maxExp);
  return {
    v: 1,
    uid,
    sid,
    iat: nowSec,
    authAt: safeAuthAt,
    exp,
    maxExp
  };
}

export function renewSsoPayload(payload, nowSec = Math.floor(Date.now() / 1000)) {
  const exp = Math.min(nowSec + SSO_SLIDING_TTL_SECONDS, payload.maxExp);
  return {
    ...payload,
    iat: nowSec,
    exp
  };
}

export async function signSsoCookiePayload(payload, secret) {
  const body = base64UrlEncodeJson(payload);
  const key = await importHmacKey(secret, "sign");
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return `${body}.${base64UrlEncodeBytes(new Uint8Array(sig))}`;
}

export async function verifySsoCookie(
  cookieValue,
  { currentSecret, previousSecret = "", nowSec = Math.floor(Date.now() / 1000) }
) {
  if (typeof cookieValue !== "string") {
    return { valid: false, reason: "missing-cookie" };
  }
  const parts = cookieValue.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: "malformed-cookie" };
  }

  const [body, sigB64] = parts;
  let sigBytes;
  try {
    sigBytes = base64UrlDecodeBytes(sigB64);
  } catch {
    return { valid: false, reason: "malformed-signature" };
  }

  const secrets = [currentSecret];
  if (previousSecret && previousSecret !== currentSecret) {
    secrets.push(previousSecret);
  }

  let signatureValid = false;
  for (const secret of secrets) {
    if (!secret) continue;
    try {
      const key = await importHmacKey(secret, "verify");
      if (await crypto.subtle.verify("HMAC", key, sigBytes, encoder.encode(body))) {
        signatureValid = true;
        break;
      }
    } catch {
      // Ignore misconfigured fallback secret.
    }
  }

  if (!signatureValid) {
    return { valid: false, reason: "invalid-signature" };
  }

  let payload;
  try {
    payload = base64UrlDecodeJson(body);
  } catch {
    return { valid: false, reason: "invalid-payload" };
  }

  if (
    !payload ||
    payload.v !== 1 ||
    typeof payload.uid !== "string" ||
    payload.uid.length === 0 ||
    payload.uid.length > 128 ||
    typeof payload.sid !== "string" ||
    !/^[a-f0-9]{32}$/.test(payload.sid) ||
    typeof payload.authAt !== "number" ||
    typeof payload.exp !== "number" ||
    typeof payload.maxExp !== "number"
  ) {
    return { valid: false, reason: "invalid-claims" };
  }

  if (payload.authAt > nowSec + 60) {
    return { valid: false, reason: "future-auth-time" };
  }
  if (nowSec >= payload.exp || nowSec >= payload.maxExp) {
    return { valid: false, reason: "expired" };
  }

  const remaining = payload.exp - nowSec;
  const needsRenewal = remaining < SSO_RENEW_THRESHOLD_SECONDS && nowSec < payload.maxExp;

  return { valid: true, payload, needsRenewal };
}

function pemToArrayBuffer(pem) {
  const normalized = String(pem || "").replace(/\\n/g, "\n");
  const base64 = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function signRs256Jwt(payload, privateKeyPem) {
  const header = { alg: "RS256", typ: "JWT" };
  const signingInput = `${base64UrlEncodeJson(header)}.${base64UrlEncodeJson(payload)}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(signingInput));
  return `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(sig))}`;
}

export async function createFirebaseCustomToken({
  clientEmail,
  privateKeyPem,
  uid,
  nowSec = Math.floor(Date.now() / 1000)
}) {
  return signRs256Jwt(
    {
      iss: clientEmail,
      sub: clientEmail,
      aud: IDENTITY_TOOLKIT_AUD,
      iat: nowSec,
      exp: nowSec + FIREBASE_CUSTOM_TOKEN_TTL_SECONDS,
      uid
    },
    privateKeyPem
  );
}

export async function createGoogleAccessAssertion({
  clientEmail,
  privateKeyPem,
  nowSec = Math.floor(Date.now() / 1000)
}) {
  return signRs256Jwt(
    {
      iss: clientEmail,
      scope: "https://www.googleapis.com/auth/identitytoolkit",
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 300
    },
    privateKeyPem
  );
}

export async function verifyFirebaseIdToken(
  idToken,
  { projectId = "therustiva", jwks, nowSec = Math.floor(Date.now() / 1000) }
) {
  if (typeof idToken !== "string") {
    throw new Error("Missing ID token.");
  }
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed ID token.");
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = base64UrlDecodeJson(headerB64);
  const payload = base64UrlDecodeJson(payloadB64);

  if (header?.alg !== "RS256" || typeof header?.kid !== "string") {
    throw new Error("Unsupported ID token algorithm or missing key ID.");
  }

  const keys = Array.isArray(jwks?.keys) ? jwks.keys : [];
  const matchingJwk = keys.find((k) => k.kid === header.kid);
  if (!matchingJwk) {
    throw new Error("Unknown Firebase signing key.");
  }

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    matchingJwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );

  const verified = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    base64UrlDecodeBytes(sigB64),
    encoder.encode(`${headerB64}.${payloadB64}`)
  );
  if (!verified) {
    throw new Error("Invalid ID token signature.");
  }

  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload.sub !== "string" ||
    payload.sub.length === 0 ||
    payload.sub.length > 128 ||
    typeof payload.exp !== "number" ||
    payload.exp <= nowSec ||
    typeof payload.iat !== "number" ||
    payload.iat > nowSec + 60 ||
    typeof payload.auth_time !== "number" ||
    payload.auth_time > nowSec + 60
  ) {
    throw new Error("Invalid ID token claims.");
  }

  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (!email.endsWith("@therustiva.local")) {
    throw new Error("Unsupported account domain.");
  }

  return {
    uid: payload.sub,
    email,
    authTime: payload.auth_time
  };
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (typeof cookieHeader !== "string" || !cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[name] = decodeURIComponent(val);
    } catch {
      out[name] = val;
    }
  }
  return out;
}

export function buildSsoCookieHeaders({ cookieValue, sid, maxAgeSeconds }) {
  const maxAge = Math.max(0, Math.floor(maxAgeSeconds));
  const common = `Domain=.therustiva.com; Path=/; Secure; SameSite=Lax; Max-Age=${maxAge}`;
  return [
    `${SSO_COOKIE_NAME}=${encodeURIComponent(cookieValue)}; ${common}; HttpOnly`,
    `${SSO_STATE_COOKIE_NAME}=${encodeURIComponent(sid)}; ${common}`
  ];
}
