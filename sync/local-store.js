const KEY_PREFIX = "therustiva:v1:";

function getStorage(customStorage) {
  if (customStorage) return customStorage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function readJson(storage, key, fallback) {
  const store = getStorage(storage);
  if (!store) return fallback;
  try {
    const raw = store.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(storage, key, value) {
  const store = getStorage(storage);
  if (!store) return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function removeKey(storage, key) {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.removeItem(key);
  } catch {
    // Ignore restricted storage errors.
  }
}

export function scopeKey(scope, area) {
  const safeScope = typeof scope === "string" && scope.trim() ? scope.trim() : "guest";
  return `${KEY_PREFIX}${safeScope}:${area}`;
}

export function getLocalPreferences(scope, storage) {
  const prefs = readJson(storage, scopeKey(scope, "preferences"), {});
  return prefs && typeof prefs === "object" && !Array.isArray(prefs) ? prefs : {};
}

export function setLocalPreferences(scope, prefs, storage) {
  return writeJson(storage, scopeKey(scope, "preferences"), prefs || {});
}

export function getLocalNotes(scope, storage) {
  const notes = readJson(storage, scopeKey(scope, "notes"), []);
  return Array.isArray(notes) ? notes : [];
}

export function setLocalNotes(scope, notes, storage) {
  return writeJson(storage, scopeKey(scope, "notes"), Array.isArray(notes) ? notes : []);
}

export function getLocalAppStates(scope, storage) {
  const states = readJson(storage, scopeKey(scope, "appStates"), {});
  return states && typeof states === "object" && !Array.isArray(states) ? states : {};
}

export function setLocalAppStates(scope, states, storage) {
  return writeJson(storage, scopeKey(scope, "appStates"), states || {});
}

export function getNotesLastSyncAt(scope, storage) {
  const raw = readJson(storage, scopeKey(scope, "notesLastSyncAt"), 0);
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
}

export function setNotesLastSyncAt(scope, ms, storage) {
  return writeJson(storage, scopeKey(scope, "notesLastSyncAt"), Number(ms) || 0);
}

export function isGuestMigrated(uid, storage) {
  if (!uid) return false;
  const store = getStorage(storage);
  if (!store) return false;
  try {
    return store.getItem(`${KEY_PREFIX}migrated:${uid}`) === "1";
  } catch {
    return false;
  }
}

export function markGuestMigrated(uid, storage) {
  if (!uid) return;
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(`${KEY_PREFIX}migrated:${uid}`, "1");
  } catch {
    // Ignore storage errors.
  }
}

export function clearGuestData(storage) {
  for (const area of ["preferences", "notes", "appStates", "notesLastSyncAt"]) {
    removeKey(storage, scopeKey("guest", area));
  }
}

export function getSsoOptOutSid(storage) {
  const store = getStorage(storage);
  if (!store) return "";
  try {
    return store.getItem(`${KEY_PREFIX}sso_opted_out_sid`) || "";
  } catch {
    return "";
  }
}

export function setSsoOptOutSid(sid, storage) {
  if (!sid) return;
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(`${KEY_PREFIX}sso_opted_out_sid`, sid);
  } catch {
    // Ignore storage errors.
  }
}

export function clearSsoOptOutSid(storage) {
  removeKey(storage, `${KEY_PREFIX}sso_opted_out_sid`);
}
