import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "../auth/firebase.js";
import { updateUserPreferences } from "../auth/firestore-profile.js";
import {
  clearGuestData,
  getLocalAppStates,
  getLocalNotes,
  getLocalPreferences,
  getNotesLastSyncAt,
  isGuestMigrated,
  markGuestMigrated,
  setLocalAppStates,
  setLocalNotes,
  setLocalPreferences,
  setNotesLastSyncAt
} from "./local-store.js";
import {
  createNoteId,
  mergeAppState,
  mergePreferences,
  normalizeNote,
  normalizeSourceApp,
  parseStateJson,
  resolveNoteConflict,
  sanitizePreferencesPatch
} from "./sync-helpers.js";

export {
  createNoteId,
  mergeAppState,
  mergePreferences,
  normalizeNote,
  normalizeSourceApp,
  resolveNoteConflict
};

const DEBOUNCE_MS = 1200;

let activeUid = null;
let flushTimer = null;
let activeStorage = null;
let syncInFlight = null;

function currentScope() {
  return activeUid || "guest";
}

function sortNotes(notes) {
  return [...notes]
    .filter((n) => !n.deleted)
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (b.clientUpdatedAt || 0) - (a.clientUpdatedAt || 0);
    });
}

function upsertCachedNote(scope, note, storage = activeStorage) {
  const existing = getLocalNotes(scope, storage).map((n) => normalizeNote(n));
  const idx = existing.findIndex((n) => n.id === note.id);
  if (idx >= 0) existing[idx] = note;
  else existing.unshift(note);
  setLocalNotes(scope, existing, storage);
  return existing;
}

export function setSyncStorage(customStorage) {
  activeStorage = customStorage;
}

export function setActiveSyncUser(user, profile = null) {
  clearTimeout(flushTimer);
  flushTimer = null;
  activeUid = user?.uid || null;

  if (activeUid && profile?.preferences) {
    const merged = mergePreferences(
      getLocalPreferences(activeUid, activeStorage),
      profile.preferences
    );
    setLocalPreferences(activeUid, merged, activeStorage);
  }
}

export function getCachedPreferences() {
  return getLocalPreferences(currentScope(), activeStorage);
}

export async function savePreferences(patch) {
  const clean = sanitizePreferencesPatch(patch);
  if (Object.keys(clean).length === 0) return getCachedPreferences();

  const scope = currentScope();
  const next = { ...getLocalPreferences(scope, activeStorage), ...clean };
  setLocalPreferences(scope, next, activeStorage);

  if (activeUid && db) {
    await updateUserPreferences(activeUid, clean);
  }
  return next;
}

export async function loadNotes({ forceRefresh = false } = {}) {
  const scope = currentScope();
  const cached = getLocalNotes(scope, activeStorage).map((n) => normalizeNote(n));

  if (!activeUid || !db) {
    return sortNotes(cached);
  }

  const notesCol = collection(db, "users", activeUid, "notes");
  const lastSyncMs = forceRefresh ? 0 : getNotesLastSyncAt(activeUid, activeStorage);

  const q =
    lastSyncMs > 0
      ? query(
          notesCol,
          where("updatedAt", ">", Timestamp.fromMillis(Math.max(0, lastSyncMs - 5000))),
          orderBy("updatedAt", "asc"),
          limit(100)
        )
      : query(notesCol, orderBy("updatedAt", "desc"), limit(100));

  const snap = await getDocs(q);
  const byId = new Map(cached.map((n) => [n.id, n]));
  const conflictsToPush = [];
  let maxUpdatedMs = lastSyncMs;

  snap.forEach((docSnap) => {
    const remote = normalizeNote({ ...docSnap.data(), id: docSnap.id, dirty: false });
    remote.baseRevision = remote.revision;
    if (remote.updatedAtMs > maxUpdatedMs) maxUpdatedMs = remote.updatedAtMs;

    const local = byId.get(remote.id);
    const resolution = resolveNoteConflict(local, remote);
    byId.set(remote.id, resolution.resolved);
    if (resolution.conflictCopy) {
      byId.set(resolution.conflictCopy.id, resolution.conflictCopy);
      conflictsToPush.push(resolution.conflictCopy);
    }
  });

  const mergedAll = [...byId.values()];
  setLocalNotes(activeUid, mergedAll, activeStorage);
  if (maxUpdatedMs > 0) {
    setNotesLastSyncAt(activeUid, maxUpdatedMs, activeStorage);
  }

  if (conflictsToPush.length > 0) {
    await flushDirtyNotes();
  }

  return sortNotes(mergedAll);
}

async function pushNoteToFirestore(uid, note) {
  const noteRef = doc(db, "users", uid, "notes", note.id);
  const existingSnap = await getDoc(noteRef);

  if (!existingSnap.exists()) {
    const payload = {
      id: note.id,
      title: note.title,
      body: note.body,
      pinned: note.pinned,
      archived: note.archived,
      deleted: note.deleted,
      sourceApp: note.sourceApp,
      revision: 1,
      clientUpdatedAt: note.clientUpdatedAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    await setDoc(noteRef, payload);
    return normalizeNote({ ...note, revision: 1, dirty: false, baseRevision: 1 });
  }

  const remote = normalizeNote({ ...existingSnap.data(), id: existingSnap.id, dirty: false });
  const resolution = resolveNoteConflict(note, remote);

  if (resolution.winner === "remote") {
    return resolution.resolved;
  }

  if (resolution.winner === "conflict" && resolution.conflictCopy) {
    const conflict = resolution.conflictCopy;
    await setDoc(doc(db, "users", uid, "notes", conflict.id), {
      id: conflict.id,
      title: conflict.title,
      body: conflict.body,
      pinned: false,
      archived: false,
      deleted: false,
      sourceApp: conflict.sourceApp,
      revision: 1,
      clientUpdatedAt: conflict.clientUpdatedAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    upsertCachedNote(uid, { ...conflict, dirty: false, baseRevision: 1 });
    return resolution.resolved;
  }

  const nextRevision = remote.revision + 1;
  await setDoc(noteRef, {
    id: note.id,
    title: note.title,
    body: note.body,
    pinned: note.pinned,
    archived: note.archived,
    deleted: note.deleted,
    sourceApp: note.sourceApp,
    revision: nextRevision,
    clientUpdatedAt: note.clientUpdatedAt,
    createdAt: existingSnap.data().createdAt,
    updatedAt: serverTimestamp()
  });

  return normalizeNote({ ...note, revision: nextRevision, dirty: false, baseRevision: nextRevision });
}

export async function flushDirtyNotes() {
  if (!activeUid || !db) return;
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const uid = activeUid;
    const notes = getLocalNotes(uid, activeStorage).map((n) => normalizeNote(n));
    const dirtyNotes = notes.filter((n) => n.dirty);
    if (dirtyNotes.length === 0) return;

    const byId = new Map(notes.map((n) => [n.id, n]));
    for (const dirty of dirtyNotes) {
      const synced = await pushNoteToFirestore(uid, dirty);
      byId.set(synced.id, synced);
    }

    setLocalNotes(uid, [...byId.values()], activeStorage);
    setNotesLastSyncAt(uid, Date.now(), activeStorage);
  })();

  try {
    await syncInFlight;
  } finally {
    syncInFlight = null;
  }
}

function scheduleFlush() {
  if (!activeUid || !db) return;
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushDirtyNotes().catch((err) => {
      console.warn("[Therustiva Sync] Deferred note flush failed:", err);
    });
  }, DEBOUNCE_MS);
}

export async function saveNote(noteInput, { sourceApp = "home", immediate = false } = {}) {
  const scope = currentScope();
  const cached = getLocalNotes(scope, activeStorage).map((n) => normalizeNote(n));
  const existing = noteInput?.id ? cached.find((n) => n.id === noteInput.id) : null;

  const baseRevision = existing
    ? existing.baseRevision || existing.revision
    : 0;
  const nextRevision = existing ? Math.max(1, existing.revision) : 1;

  const nextNote = normalizeNote({
    ...(existing || {}),
    ...noteInput,
    sourceApp: noteInput?.sourceApp || existing?.sourceApp || sourceApp,
    revision: nextRevision,
    clientUpdatedAt: Date.now(),
    dirty: true,
    baseRevision
  });

  upsertCachedNote(scope, nextNote);

  if (activeUid && db) {
    if (immediate) {
      clearTimeout(flushTimer);
      await flushDirtyNotes();
    } else {
      scheduleFlush();
    }
  }

  return nextNote;
}

export async function deleteNote(noteId, { immediate = true } = {}) {
  const scope = currentScope();
  const cached = getLocalNotes(scope, activeStorage).map((n) => normalizeNote(n));
  const existing = cached.find((n) => n.id === noteId);
  if (!existing) return;

  await saveNote(
    { ...existing, deleted: true },
    { sourceApp: existing.sourceApp, immediate }
  );
}

export async function loadAppState(appId) {
  const safeId = normalizeSourceApp(appId);
  const scope = currentScope();
  const localMap = getLocalAppStates(scope, activeStorage);
  const local = localMap[safeId] || null;

  if (!activeUid || !db) {
    return local ? { ...local, state: parseStateJson(local.stateJson) } : null;
  }

  const snap = await getDoc(doc(db, "users", activeUid, "appStates", safeId));
  if (!snap.exists()) {
    return local ? { ...local, state: parseStateJson(local.stateJson) } : null;
  }

  const remote = snap.data();
  const merged = mergeAppState(local, remote);
  localMap[safeId] = merged;
  setLocalAppStates(activeUid, localMap, activeStorage);

  return { ...merged, state: parseStateJson(merged.stateJson) };
}

export async function saveAppState(appId, { state = {}, bestScore } = {}) {
  const safeId = normalizeSourceApp(appId);
  const scope = currentScope();
  const localMap = getLocalAppStates(scope, activeStorage);
  const existing = localMap[safeId];

  const stateJson = JSON.stringify(state && typeof state === "object" ? state : {});
  if (stateJson.length > 16384) {
    throw new Error("App state exceeds the 16 KB synchronization limit.");
  }

  const entry = {
    appId: safeId,
    stateJson,
    ...(typeof bestScore === "number" && bestScore >= 0 ? { bestScore } : {}),
    revision: existing ? (existing.revision || 1) + 1 : 1,
    clientUpdatedAt: Date.now(),
    dirty: true
  };

  localMap[safeId] = entry;
  setLocalAppStates(scope, localMap, activeStorage);

  if (activeUid && db) {
    const ref = doc(db, "users", activeUid, "appStates", safeId);
    const snap = await getDoc(ref);
    const remote = snap.exists() ? snap.data() : null;
    const merged = mergeAppState(entry, remote);

    await setDoc(ref, {
      appId: safeId,
      stateJson: merged.stateJson,
      ...(typeof merged.bestScore === "number" ? { bestScore: merged.bestScore } : {}),
      revision: remote ? Math.max(merged.revision, (remote.revision || 1) + 1) : 1,
      clientUpdatedAt: merged.clientUpdatedAt,
      updatedAt: serverTimestamp()
    });

    localMap[safeId] = { ...merged, dirty: false };
    setLocalAppStates(activeUid, localMap, activeStorage);
  }

  return entry;
}

/**
 * Idempotently migrates unauthenticated local guest data into `/users/{uid}` upon sign-in.
 */
export async function migrateGuestDataToUid(user, profile = null) {
  if (!user?.uid || !db) return;
  if (isGuestMigrated(user.uid, activeStorage)) return;

  const guestPrefs = sanitizePreferencesPatch(getLocalPreferences("guest", activeStorage));
  const guestNotes = getLocalNotes("guest", activeStorage)
    .map((n) => normalizeNote(n))
    .filter((n) => !n.deleted);
  const guestStates = getLocalAppStates("guest", activeStorage);

  const hasPrefs = Object.keys(guestPrefs).length > 0;
  const hasNotes = guestNotes.length > 0;
  const stateEntries = Object.values(guestStates);

  if (!hasPrefs && !hasNotes && stateEntries.length === 0) {
    markGuestMigrated(user.uid, activeStorage);
    return;
  }

  const batch = writeBatch(db);
  let hasBatchWrites = false;

  if (hasPrefs) {
    const cloudPrefs = sanitizePreferencesPatch(profile?.preferences);
    const mergedPrefs = mergePreferences(guestPrefs, cloudPrefs, { preferLocal: false });
    if (Object.keys(mergedPrefs).length > Object.keys(cloudPrefs).length) {
      const updates = { preferencesUpdatedAt: serverTimestamp() };
      for (const [k, v] of Object.entries(mergedPrefs)) {
        updates[`preferences.${k}`] = v;
      }
      batch.update(doc(db, "users", user.uid), updates);
      hasBatchWrites = true;
    }
  }

  for (const note of guestNotes.slice(0, 50)) {
    const noteRef = doc(db, "users", user.uid, "notes", note.id);
    const existing = await getDoc(noteRef);
    if (!existing.exists()) {
      batch.set(noteRef, {
        id: note.id,
        title: note.title,
        body: note.body,
        pinned: note.pinned,
        archived: note.archived,
        deleted: false,
        sourceApp: note.sourceApp,
        revision: 1,
        clientUpdatedAt: note.clientUpdatedAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      hasBatchWrites = true;
    }
  }

  for (const stateEntry of stateEntries.slice(0, 20)) {
    const safeId = normalizeSourceApp(stateEntry.appId);
    const stateRef = doc(db, "users", user.uid, "appStates", safeId);
    const existing = await getDoc(stateRef);
    if (!existing.exists()) {
      batch.set(stateRef, {
        appId: safeId,
        stateJson: String(stateEntry.stateJson || "{}").slice(0, 16384),
        ...(typeof stateEntry.bestScore === "number" ? { bestScore: stateEntry.bestScore } : {}),
        revision: 1,
        clientUpdatedAt: stateEntry.clientUpdatedAt || Date.now(),
        updatedAt: serverTimestamp()
      });
      hasBatchWrites = true;
    }
  }

  if (hasBatchWrites) {
    await batch.commit();
  }

  markGuestMigrated(user.uid, activeStorage);
  clearGuestData(activeStorage);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushDirtyNotes().catch(() => {});
    }
  });
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    flushDirtyNotes().catch(() => {});
  });
}
