import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { extractUsernameFromEmail } from "./auth-helpers.js";
import { sanitizePreferencesPatch } from "../sync/sync-helpers.js";

const LAST_LOGIN_PREFIX = "therustiva_last_login_";
const pendingSyncs = new Map();

function isPermissionError(error) {
  const code = error?.code || "";
  const msg = String(error?.message || "").toLowerCase();
  return code === "permission-denied" || msg.includes("permission");
}

function getSessionKey(uid) {
  return `${LAST_LOGIN_PREFIX}${uid}`;
}

export function clearSessionLoginMarker(uid) {
  if (!uid) return;
  try {
    sessionStorage.removeItem(getSessionKey(uid));
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

function hasSessionLoginMarker(uid) {
  try {
    return sessionStorage.getItem(getSessionKey(uid)) === "1";
  } catch {
    return false;
  }
}

function markSessionLogin(uid) {
  try {
    sessionStorage.setItem(getSessionKey(uid), "1");
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

async function updateLastLogin(uid) {
  if (!db || !uid || hasSessionLoginMarker(uid)) return;

  const userRef = doc(db, "users", uid);
  await updateDoc(userRef, {
    lastLogin: serverTimestamp()
  });
  markSessionLogin(uid);
}

/**
 * Ensures `/users/{uid}` exists in Firestore without exposing passwords or sensitive fields.
 * Deduplicates concurrent calls for the same UID across registration and auth state listeners.
 *
 * @param {import("firebase/auth").User | null} user
 * @param {{ retries?: number, delayMs?: number }} [options]
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function ensureUserProfile(user, { retries = 3, delayMs = 400 } = {}) {
  if (!db || !user?.uid) return null;

  if (pendingSyncs.has(user.uid)) {
    return pendingSyncs.get(user.uid);
  }

  const syncPromise = (async () => {
    const userRef = doc(db, "users", user.uid);

    for (let attempt = 1; attempt <= retries; attempt += 1) {
      try {
        const snap = await getDoc(userRef);

        if (!snap.exists()) {
          const username = extractUsernameFromEmail(user.email);
          if (!username) {
            throw new Error("Unable to derive a valid username for this profile.");
          }

          await setDoc(userRef, {
            uid: user.uid,
            username,
            role: "member",
            createdAt: serverTimestamp(),
            lastLogin: serverTimestamp()
          });
          markSessionLogin(user.uid);

          const createdSnap = await getDoc(userRef);
          return createdSnap.exists()
            ? createdSnap.data()
            : { uid: user.uid, username, role: "member" };
        }

        await updateLastLogin(user.uid).catch((err) => {
          console.warn("[Therustiva Auth] Failed to refresh lastLogin:", err);
        });

        return snap.data();
      } catch (error) {
        if (isPermissionError(error) && attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
        throw error;
      }
    }

    return null;
  })();

  pendingSyncs.set(user.uid, syncPromise);
  try {
    return await syncPromise;
  } finally {
    pendingSyncs.delete(user.uid);
  }
}

/**
 * Fetches a user's Firestore profile by Firebase Auth UID.
 *
 * @param {string} uid
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function getUserProfile(uid) {
  if (!db || !uid) return null;
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
}

export { sanitizePreferencesPatch };

/**
 * Updates bounded user preferences inside `/users/{uid}` using field-level merge.
 *
 * @param {string} uid
 * @param {Record<string, unknown>} patch
 * @returns {Promise<Record<string, unknown>>}
 */
export async function updateUserPreferences(uid, patch) {
  const clean = sanitizePreferencesPatch(patch);
  if (!db || !uid || Object.keys(clean).length === 0) return clean;

  const updates = {
    preferencesUpdatedAt: serverTimestamp()
  };
  for (const [key, value] of Object.entries(clean)) {
    updates[`preferences.${key}`] = value;
  }

  await updateDoc(doc(db, "users", uid), updates);
  return clean;
}
