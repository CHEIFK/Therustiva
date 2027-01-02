export const SYNTHETIC_EMAIL_DOMAIN = "therustiva.local";

export const USERNAME_PATTERN = /^[a-z0-9_-]{3,20}$/;

export const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "root",
  "owner",
  "support",
  "system",
  "firebase",
  "api",
  "mod",
  "moderator",
  "staff",
  "help",
  "info",
  "contact",
  "therustiva",
  "team",
  "hello",
  "null",
  "undefined"
]);

/**
 * Normalizes a username to lowercase with surrounding whitespace removed.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeUsername(raw) {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

/**
 * Validates a username against Therustiva's case-insensitive uniqueness rules.
 *
 * @param {unknown} raw
 * @returns {{ valid: boolean, username: string, error: string | null }}
 */
export function validateUsername(raw) {
  const username = normalizeUsername(raw);

  if (!username) {
    return { valid: false, username, error: "Please enter a username." };
  }
  if (username.includes("@")) {
    return {
      valid: false,
      username,
      error: "Enter a username only (3–20 letters, numbers, _ or -), not an email address."
    };
  }
  if (username.length < 3) {
    return { valid: false, username, error: "Username must be at least 3 characters." };
  }
  if (username.length > 20) {
    return { valid: false, username, error: "Username cannot exceed 20 characters." };
  }
  if (!USERNAME_PATTERN.test(username)) {
    return {
      valid: false,
      username,
      error: "Use only letters, numbers, underscores (_), and hyphens (-)."
    };
  }
  if (RESERVED_USERNAMES.has(username)) {
    return {
      valid: false,
      username,
      error: "This username is reserved. Please choose another one."
    };
  }

  return { valid: true, username, error: null };
}

/**
 * Converts a valid username into its synthetic Firebase Authentication email.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function toSyntheticEmail(raw) {
  const result = validateUsername(raw);
  if (!result.valid) {
    const err = new Error(result.error || "Invalid username.");
    err.code = "auth/invalid-username";
    throw err;
  }
  return `${result.username}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

/**
 * Extracts the lowercase username from a synthetic `@therustiva.local` email.
 *
 * @param {unknown} email
 * @returns {string}
 */
export function extractUsernameFromEmail(email) {
  if (typeof email !== "string") return "";
  const normalized = email.trim().toLowerCase();
  const suffix = `@${SYNTHETIC_EMAIL_DOMAIN}`;
  if (!normalized.endsWith(suffix)) return "";
  const username = normalized.slice(0, -suffix.length);
  return USERNAME_PATTERN.test(username) ? username : "";
}

/**
 * Validates password length constraints without blocking any character types.
 *
 * @param {unknown} password
 * @param {{ isRegistration?: boolean }} [options]
 * @returns {{ valid: boolean, error: string | null }}
 */
export function validatePassword(password, { isRegistration = false } = {}) {
  if (typeof password !== "string" || password.length === 0) {
    return { valid: false, error: "Please enter your password." };
  }
  if (password.length > 128) {
    return { valid: false, error: "Password cannot exceed 128 characters." };
  }
  const minLength = isRegistration ? 8 : 6;
  if (password.length < minLength) {
    return {
      valid: false,
      error: `Password must be at least ${minLength} characters.`
    };
  }
  return { valid: true, error: null };
}

/**
 * Maps Firebase Auth and Firestore errors to safe, username-only messages.
 *
 * @param {unknown} err
 * @returns {string}
 */
export function friendlyAuthError(err) {
  if (!err || typeof err !== "object") {
    return "Something went wrong. Please try again.";
  }

  const code = typeof err.code === "string" ? err.code : "";
  if (code === "auth/invalid-username" && typeof err.message === "string") {
    return err.message;
  }

  const errorMap = {
    "auth/invalid-credential": "Incorrect username or password. Please try again.",
    "auth/user-not-found": "Incorrect username or password. Please try again.",
    "auth/wrong-password": "Incorrect username or password. Please try again.",
    "auth/email-already-in-use": "This username is already taken. Try signing in instead.",
    "auth/weak-password": "Password is too weak. Use at least 8 characters.",
    "auth/invalid-email": "Invalid username format.",
    "auth/operation-not-allowed": "Username/password authentication is not enabled for this Firebase project.",
    "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
    "auth/network-request-failed": "Network error. Check your connection and try again.",
    "auth/user-disabled": "This account has been disabled.",
    "auth/invalid-api-key": "Firebase Web App configuration is incomplete or invalid.",
    "auth/app-not-authorized": "This domain is not authorized for Firebase Authentication.",
    "auth/configuration-not-found": "Firebase Authentication is not configured yet for this project.",
    "permission-denied": "Unable to access your profile due to Firestore security rules.",
    "unavailable": "Service is temporarily unavailable. Please try again."
  };

  return errorMap[code] || "Something went wrong. Please try again.";
}
