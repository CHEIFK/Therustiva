export const VALID_THEMES = new Set(["light", "dark", "system"]);
export const APP_ID_PATTERN = /^[a-z0-9_-]{2,40}$/;
export const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;

export function createNoteId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  }
  return `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeSourceApp(sourceApp = "home") {
  const clean = String(sourceApp || "home")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  return APP_ID_PATTERN.test(clean) ? clean : "home";
}

export function sanitizePreferencesPatch(patch) {
  if (!patch || typeof patch !== "object") return {};
  const clean = {};
  if (typeof patch.theme === "string" && VALID_THEMES.has(patch.theme)) {
    clean.theme = patch.theme;
  }
  if (typeof patch.reducedMotion === "boolean") {
    clean.reducedMotion = patch.reducedMotion;
  }
  if (typeof patch.defaultApp === "string" && APP_ID_PATTERN.test(patch.defaultApp)) {
    clean.defaultApp = patch.defaultApp;
  }
  return clean;
}

export function toEpochMs(value) {
  if (!value) return 0;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function normalizeNote(input, fallbackSource = "home") {
  const id =
    typeof input?.id === "string" && NOTE_ID_PATTERN.test(input.id)
      ? input.id
      : createNoteId();
  const title = typeof input?.title === "string" ? input.title.slice(0, 120) : "";
  const body = typeof input?.body === "string" ? input.body.slice(0, 20000) : "";
  const now = Date.now();

  return {
    id,
    title,
    body,
    pinned: Boolean(input?.pinned),
    archived: Boolean(input?.archived),
    deleted: Boolean(input?.deleted),
    sourceApp: normalizeSourceApp(input?.sourceApp || fallbackSource),
    revision:
      typeof input?.revision === "number" && input.revision >= 1
        ? Math.floor(input.revision)
        : 1,
    clientUpdatedAt:
      typeof input?.clientUpdatedAt === "number" && input.clientUpdatedAt >= 0
        ? Math.floor(input.clientUpdatedAt)
        : now,
    updatedAtMs: toEpochMs(input?.updatedAt) || Number(input?.updatedAtMs || 0) || now,
    dirty: Boolean(input?.dirty),
    baseRevision:
      typeof input?.baseRevision === "number" && input.baseRevision >= 0
        ? Math.floor(input.baseRevision)
        : 0
  };
}

/**
 * Merges local and cloud preference maps without dropping unset fields.
 */
export function mergePreferences(localPrefs, cloudPrefs, { preferLocal = false } = {}) {
  const localClean = sanitizePreferencesPatch(localPrefs);
  const cloudClean = sanitizePreferencesPatch(cloudPrefs);
  return preferLocal
    ? { ...cloudClean, ...localClean }
    : { ...localClean, ...cloudClean };
}

/**
 * Resolves a local dirty note against a remote note using optimistic revisions,
 * generating a non-destructive conflict copy if both changed independently.
 */
export function resolveNoteConflict(localNote, remoteNote) {
  if (!remoteNote) {
    return { winner: "local", resolved: localNote, conflictCopy: null };
  }
  if (!localNote?.dirty) {
    return { winner: "remote", resolved: remoteNote, conflictCopy: null };
  }
  if (localNote.baseRevision === remoteNote.revision) {
    return { winner: "local", resolved: localNote, conflictCopy: null };
  }

  const sameContent =
    localNote.title === remoteNote.title &&
    localNote.body === remoteNote.body &&
    localNote.deleted === remoteNote.deleted;

  if (sameContent) {
    return {
      winner: "remote",
      resolved: { ...remoteNote, dirty: false, baseRevision: remoteNote.revision },
      conflictCopy: null
    };
  }

  const baseTitle = (localNote.title || "Untitled note").slice(0, 102);
  const conflictCopy = normalizeNote({
    id: createNoteId(),
    title: `${baseTitle} (Conflict copy)`,
    body: localNote.body,
    pinned: false,
    archived: false,
    deleted: false,
    sourceApp: localNote.sourceApp,
    revision: 1,
    clientUpdatedAt: Date.now(),
    dirty: true,
    baseRevision: 0
  });

  return {
    winner: "conflict",
    resolved: { ...remoteNote, dirty: false, baseRevision: remoteNote.revision },
    conflictCopy
  };
}

export function parseStateJson(jsonStr) {
  if (typeof jsonStr !== "string" || !jsonStr) return {};
  try {
    const parsed = JSON.parse(jsonStr);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Merges app state records via field-level merge, LWW timestamp, and max bestScore.
 */
export function mergeAppState(localEntry, remoteEntry) {
  if (!remoteEntry) return localEntry;
  if (!localEntry) return remoteEntry;

  const localState = parseStateJson(localEntry.stateJson);
  const remoteState = parseStateJson(remoteEntry.stateJson);
  const localNewer = (localEntry.clientUpdatedAt || 0) >= (remoteEntry.clientUpdatedAt || 0);
  const mergedState = localNewer
    ? { ...remoteState, ...localState }
    : { ...localState, ...remoteState };

  let bestScore;
  if (typeof localEntry.bestScore === "number" || typeof remoteEntry.bestScore === "number") {
    bestScore = Math.max(
      typeof localEntry.bestScore === "number" ? localEntry.bestScore : 0,
      typeof remoteEntry.bestScore === "number" ? remoteEntry.bestScore : 0
    );
  }

  const mergedJson = JSON.stringify(mergedState).slice(0, 16384);
  const baseRevision = Math.max(localEntry.revision || 1, remoteEntry.revision || 1);

  return {
    appId: remoteEntry.appId || localEntry.appId,
    stateJson: mergedJson,
    ...(typeof bestScore === "number" ? { bestScore } : {}),
    revision: localEntry.dirty ? baseRevision + 1 : baseRevision,
    clientUpdatedAt: Math.max(localEntry.clientUpdatedAt || 0, remoteEntry.clientUpdatedAt || 0),
    dirty: Boolean(localEntry.dirty && localNewer)
  };
}
