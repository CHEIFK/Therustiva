import {
  buildCloudPayloadObject,
  buildSyncWatermark,
  clamp,
  computeBoardChecksum,
  createClientId,
  mergeWhiteboardStates,
  normalizeWhiteboardState,
  splitUtf8Chunks,
  utf8ByteLength
} from "./notes-sync-helpers.js";

const BOARD_ID = "main";
const INLINE_THRESHOLD_BYTES = 180000;
const MAX_CHUNKS = 200;
const BATCH_CHUNK_LIMIT = 15;
const CONTENT_SYNC_DEBOUNCE_MS = 1500;
const CAMERA_SYNC_DEBOUNCE_MS = 3800;
const SCOPE_KEY_PREFIX = "therustiva:v1:";

const WRITER_ID = createClientId("tab");
const MODULE_BASE = window.location.pathname.startsWith("/apps/notes")
  ? new URL("../..", window.location.href).href.replace(/\/$/, "")
  : "https://therustiva.com";

function readJson(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function removeKey(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

function watermarkKey(uid) {
  return `${SCOPE_KEY_PREFIX}${uid}:whiteboard_watermark`;
}

function pendingGuestKey(uid) {
  return `${SCOPE_KEY_PREFIX}${uid}:pending_guest_migration`;
}

function hasAnyDirty(flags) {
  return Boolean(flags && (flags.notes || flags.drawings || flags.board || flags.camera));
}

function isOnline() {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

async function loadSharedModules() {
  const [
    firebaseAuthSdk,
    firestoreSdk,
    firebaseMod,
    authHelpersMod,
    profileMod,
    ssoClientMod,
    ssoOriginsMod
  ] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js"),
    import("https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js"),
    import(`${MODULE_BASE}/auth/firebase.js`),
    import(`${MODULE_BASE}/auth/auth-helpers.js`),
    import(`${MODULE_BASE}/auth/firestore-profile.js`),
    import(`${MODULE_BASE}/auth/sso-client.js`),
    import(`${MODULE_BASE}/shared/sso-origins.js`)
  ]);

  return {
    firebaseAuthSdk,
    firestoreSdk,
    firebaseMod,
    authHelpersMod,
    profileMod,
    ssoClientMod,
    ssoOriginsMod
  };
}

function initNotesCloud() {
  const wb = window.__therustivaWhiteboard;
  if (!wb) return;

  let deps = null;
  let activeUser = null;
  let activeProfile = null;
  let activeUid = null;
  let unsubscribeSnapshot = null;
  let cloudSyncTimer = null;
  let syncInFlight = null;
  let remoteKnownMeta = null;
  let lastCloudChecksum = "";
  let lastAppliedRemoteChecksum = "";
  let lastSyncedAt = 0;
  let initialRemoteSettled = false;
  let sessionGeneration = 0;

  function resolveUsername(user, profile) {
    if (typeof profile?.username === "string" && profile.username.trim()) {
      return profile.username.trim();
    }
    const extracted = deps?.authHelpersMod?.extractUsernameFromEmail?.(user?.email) || "";
    if (extracted) return extracted;
    if (typeof user?.displayName === "string" && user.displayName.trim() && !user.displayName.includes("@")) {
      return user.displayName.trim();
    }
    return "member";
  }

  function buildAuthUrl(mode) {
    const isLocalPath = window.location.pathname.startsWith("/apps/notes");
    const brokerOrigin = isLocalPath
      ? window.location.origin
      : deps?.ssoOriginsMod?.SSO_BROKER_ORIGIN || "https://therustiva.com";
    const url = new URL("/", brokerOrigin);
    url.searchParams.set("auth", mode === "register" ? "register" : "signin");
    url.searchParams.set("returnTo", window.location.href);
    return url.toString();
  }

  function updateCloudUi(state, customDetail) {
    if (!activeUser || !activeUid) {
      const offline = !isOnline();
      wb.setCloudSyncState({
        authenticated: false,
        username: "",
        state: offline ? "offline" : "local",
        label: offline ? "Offline · Local" : "Saved locally",
        detail:
          customDetail ||
          "Your notes, checklists, and drawings are saved locally in this browser. Sign in or create a Therustiva account to sync across devices.",
        lastSyncedAt: 0
      });
      return;
    }

    const username = resolveUsername(activeUser, activeProfile);
    const dirty = hasAnyDirty(wb.getDirtyFlags()) || Boolean(readJson(pendingGuestKey(activeUid), null));
    const labels = {
      saved: "Saved",
      saving: "Saving…",
      syncing: "Syncing…",
      offline: "Offline",
      error: "Sync paused"
    };
    const defaultDetails = {
      saved: "All notes, drawings, and board settings are synced to your Therustiva account.",
      saving: "Saving local changes and preparing cloud sync…",
      syncing: "Synchronizing whiteboard with your Therustiva account…",
      offline: dirty
        ? "Offline — changes are safely saved locally and will sync when you reconnect."
        : "Offline — viewing your cached whiteboard. Edits will sync when back online.",
      error: "Changes are saved locally. Cloud sync will retry automatically when ready."
    };

    wb.setCloudSyncState({
      authenticated: true,
      username,
      state,
      label: labels[state] || "Saved",
      detail: customDetail || defaultDetails[state] || defaultDetails.saved,
      lastSyncedAt
    });
  }

  function getBoardRef(uid) {
    const { db } = deps.firebaseMod;
    const { doc } = deps.firestoreSdk;
    return doc(db, "users", uid, "whiteboards", BOARD_ID);
  }

  function getChunksCol(uid) {
    const { db } = deps.firebaseMod;
    const { collection } = deps.firestoreSdk;
    return collection(db, "users", uid, "whiteboards", BOARD_ID, "chunks");
  }

  async function readRemoteBoardFromSnap(uid, boardSnap) {
    if (!boardSnap || !boardSnap.exists()) return null;
    const meta = boardSnap.data();
    const { getDocs, query, where } = deps.firestoreSdk;

    let payloadText = "";
    if (meta.storageMode === "inline") {
      payloadText = typeof meta.inlineData === "string" ? meta.inlineData : "{}";
    } else if (meta.storageMode === "chunked") {
      const expectedCount = Number(meta.chunkCount) || 0;
      const epoch = typeof meta.chunkEpoch === "string" ? meta.chunkEpoch : "";
      if (expectedCount <= 0 || !epoch) {
        throw new Error("INCOMPLETE_REMOTE_CHUNKS");
      }
      const chunkQuery = query(getChunksCol(uid), where("epoch", "==", epoch));
      const chunkSnap = await getDocs(chunkQuery);
      const chunksByIndex = new Map();
      chunkSnap.forEach((docItem) => {
        const d = docItem.data();
        if (typeof d?.index === "number" && typeof d?.data === "string") {
          chunksByIndex.set(d.index, d.data);
        }
      });
      if (chunksByIndex.size < expectedCount) {
        throw new Error("INCOMPLETE_REMOTE_CHUNKS");
      }
      const parts = [];
      for (let i = 0; i < expectedCount; i += 1) {
        if (!chunksByIndex.has(i)) {
          throw new Error("INCOMPLETE_REMOTE_CHUNKS");
        }
        parts.push(chunksByIndex.get(i));
      }
      payloadText = parts.join("");
    } else {
      throw new Error("UNSUPPORTED_WHITEBOARD_MODE");
    }

    let payload = {};
    try {
      payload = JSON.parse(payloadText || "{}");
    } catch {
      payload = {};
    }

    const remoteState = normalizeWhiteboardState({
      initialized: true,
      notes: Array.isArray(payload.notes) ? payload.notes : [],
      drawings: Array.isArray(payload.drawings) ? payload.drawings : [],
      deletedNotes: payload.deletedNotes || {},
      board: meta.board || {},
      camera: meta.camera || {},
      hasUserEdits: true,
      boardUpdatedAt: Number(meta.boardUpdatedAt) || 0,
      cameraUpdatedAt: Number(meta.cameraUpdatedAt) || 0,
      drawingsUpdatedAt: Number(meta.drawingsUpdatedAt) || 0,
      lastSaved: Number(meta.clientUpdatedAt) || Date.now()
    });

    return { state: remoteState, meta };
  }

  async function cleanupSupersededChunks(uid, oldEpoch, currentEpoch) {
    if (!oldEpoch || oldEpoch === currentEpoch) return;
    const { getDocs, query, where, writeBatch } = deps.firestoreSdk;
    try {
      const staleSnap = await getDocs(query(getChunksCol(uid), where("epoch", "==", oldEpoch)));
      if (staleSnap.empty) return;
      const docs = staleSnap.docs;
      for (let i = 0; i < docs.length; i += 200) {
        const batch = writeBatch(deps.firebaseMod.db);
        for (const d of docs.slice(i, i + 200)) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
    } catch {
      // Non-critical cleanup; ignore transient errors.
    }
  }

  async function writeBoardToFirestore(uid, localState, knownMeta = null) {
    const { db } = deps.firebaseMod;
    const { doc, getDoc, getDocFromServer, serverTimestamp, writeBatch } = deps.firestoreSdk;
    const boardRef = getBoardRef(uid);

    let remoteMeta = knownMeta;
    if (!remoteMeta) {
      try {
        const snap = await getDocFromServer(boardRef);
        remoteMeta = snap.exists() ? snap.data() : null;
      } catch {
        const snap = await getDoc(boardRef);
        remoteMeta = snap.exists() ? snap.data() : null;
      }
    }

    const norm = normalizeWhiteboardState(localState);
    const checksum = computeBoardChecksum(norm);
    if (remoteMeta?.checksum === checksum && lastCloudChecksum === checksum) {
      wb.clearDirtyFlags();
      writeJson(watermarkKey(uid), buildSyncWatermark(norm));
      return remoteMeta;
    }

    const payloadJson = JSON.stringify(buildCloudPayloadObject(norm));
    const payloadBytes = utf8ByteLength(payloadJson);

    let storageMode = "inline";
    let inlineData = payloadJson;
    let chunkEpoch = "";
    let chunks = [];

    if (payloadBytes > INLINE_THRESHOLD_BYTES || payloadJson.length > INLINE_THRESHOLD_BYTES) {
      storageMode = "chunked";
      inlineData = "";
      chunkEpoch = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      chunks = splitUtf8Chunks(payloadJson, INLINE_THRESHOLD_BYTES);
      if (chunks.length > MAX_CHUNKS) {
        throw new Error("WHITEBOARD_EXCEEDS_MAX_CLOUD_CHUNKS");
      }
    }

    const isCreate = !remoteMeta;
    const previousEpoch = typeof remoteMeta?.chunkEpoch === "string" ? remoteMeta.chunkEpoch : "";
    const nextRevision = isCreate ? 1 : Math.max(1, (Number(remoteMeta.revision) || 1) + 1);

    const metaPayload = {
      boardId: BOARD_ID,
      schemaVersion: 1,
      writerId: WRITER_ID,
      storageMode,
      inlineData,
      chunkCount: chunks.length,
      chunkEpoch,
      noteCount: norm.notes.length,
      drawingCount: norm.drawings.length,
      checksum,
      board: norm.board,
      camera: {
        x: Number.isFinite(norm.camera.x) ? Math.round(norm.camera.x * 100) / 100 : 0,
        y: Number.isFinite(norm.camera.y) ? Math.round(norm.camera.y * 100) / 100 : 0,
        zoom: clamp(Number(norm.camera.zoom) || 1, 0.2, 3.0)
      },
      boardUpdatedAt: Math.max(0, Math.floor(norm.boardUpdatedAt || 0)),
      cameraUpdatedAt: Math.max(0, Math.floor(norm.cameraUpdatedAt || 0)),
      drawingsUpdatedAt: Math.max(0, Math.floor(norm.drawingsUpdatedAt || 0)),
      revision: nextRevision,
      clientUpdatedAt: Date.now(),
      createdAt: isCreate ? serverTimestamp() : remoteMeta.createdAt,
      updatedAt: serverTimestamp()
    };

    const chunksCol = getChunksCol(uid);
    if (chunks.length <= BATCH_CHUNK_LIMIT) {
      const batch = writeBatch(db);
      chunks.forEach((chunkData, index) => {
        const chunkId = `${chunkEpoch}_${index}`;
        batch.set(doc(chunksCol, chunkId), {
          chunkId,
          epoch: chunkEpoch,
          index,
          totalChunks: chunks.length,
          data: chunkData,
          updatedAt: serverTimestamp()
        });
      });
      batch.set(boardRef, metaPayload);
      await batch.commit();
    } else {
      for (let i = 0; i < chunks.length; i += BATCH_CHUNK_LIMIT) {
        const slice = chunks.slice(i, i + BATCH_CHUNK_LIMIT);
        const batch = writeBatch(db);
        slice.forEach((chunkData, offset) => {
          const index = i + offset;
          const chunkId = `${chunkEpoch}_${index}`;
          batch.set(doc(chunksCol, chunkId), {
            chunkId,
            epoch: chunkEpoch,
            index,
            totalChunks: chunks.length,
            data: chunkData,
            updatedAt: serverTimestamp()
          });
        });
        const isLastBatch = i + BATCH_CHUNK_LIMIT >= chunks.length;
        if (isLastBatch) {
          batch.set(boardRef, metaPayload);
        }
        await batch.commit();
      }
    }

    lastCloudChecksum = checksum;
    lastAppliedRemoteChecksum = checksum;
    lastSyncedAt = Date.now();
    writeJson(watermarkKey(uid), buildSyncWatermark(norm));

    const currentLiveChecksum = computeBoardChecksum(wb.getState());
    if (currentLiveChecksum === checksum) {
      wb.clearDirtyFlags();
    } else {
      scheduleCloudSync(CONTENT_SYNC_DEBOUNCE_MS);
    }

    if (isCreate) {
      try {
        const fresh = await getDocFromServer(boardRef);
        remoteKnownMeta = fresh.exists() ? fresh.data() : null;
      } catch {
        remoteKnownMeta = null;
      }
    } else {
      remoteKnownMeta = { ...metaPayload, createdAt: remoteMeta.createdAt };
    }

    if (previousEpoch && previousEpoch !== chunkEpoch) {
      cleanupSupersededChunks(uid, previousEpoch, chunkEpoch);
    }

    return remoteKnownMeta;
  }

  function scheduleCloudSync(delayMs = CONTENT_SYNC_DEBOUNCE_MS) {
    if (!activeUid || !deps?.firebaseMod?.db) return;
    clearTimeout(cloudSyncTimer);
    if (!isOnline()) {
      updateCloudUi("offline");
      return;
    }
    cloudSyncTimer = setTimeout(() => {
      flushCloudSync().catch((err) => {
        console.warn("[Therustiva Notes] Cloud sync deferred:", err);
      });
    }, delayMs);
  }

  async function flushCloudSync({ forceFetch = false } = {}) {
    if (!activeUid || !deps?.firebaseMod?.db) return;
    if (!isOnline()) {
      updateCloudUi("offline");
      return;
    }
    if (syncInFlight) return syncInFlight;

    const uid = activeUid;
    const gen = sessionGeneration;

    syncInFlight = (async () => {
      clearTimeout(cloudSyncTimer);
      cloudSyncTimer = null;
      wb.flushLocalSave();

      const pendingGuest = readJson(pendingGuestKey(uid), null);
      const localState = wb.getState();
      const dirty = wb.getDirtyFlags();
      const localChecksum = computeBoardChecksum(localState);

      if (!forceFetch && !hasAnyDirty(dirty) && !pendingGuest && localChecksum === lastCloudChecksum) {
        updateCloudUi("saved");
        return;
      }

      updateCloudUi("syncing");

      const { getDoc, getDocFromServer } = deps.firestoreSdk;
      const boardRef = getBoardRef(uid);
      let boardSnap;
      try {
        boardSnap = await getDocFromServer(boardRef);
      } catch {
        boardSnap = await getDoc(boardRef);
      }

      if (gen !== sessionGeneration || activeUid !== uid) return;

      const remoteLoaded = await readRemoteBoardFromSnap(uid, boardSnap);
      if (gen !== sessionGeneration || activeUid !== uid) return;

      remoteKnownMeta = remoteLoaded ? remoteLoaded.meta : null;

      let workingLocal = localState;
      let workingDirty = { ...dirty };
      let totalConflicts = 0;

      // Apply any deferred offline guest migration safely before final cloud merge.
      if (pendingGuest && typeof pendingGuest === "object") {
        const guestNorm = normalizeWhiteboardState(pendingGuest);
        const guestMerge = mergeWhiteboardStates({
          localState: guestNorm,
          remoteState: remoteLoaded ? remoteLoaded.state : workingLocal,
          isGuestMigration: true
        });
        const secondMerge = remoteLoaded
          ? mergeWhiteboardStates({
              localState: workingLocal,
              remoteState: guestMerge.merged,
              syncWatermark: readJson(watermarkKey(uid), null),
              dirtyFlags: workingDirty,
              isGuestMigration: false
            })
          : { merged: guestMerge.merged, needsCloudPush: true, conflictCount: 0 };

        workingLocal = secondMerge.merged;
        workingDirty = { notes: true, drawings: true, board: true, camera: true };
        totalConflicts += guestMerge.conflictCount + secondMerge.conflictCount;
        wb.applyRemoteMerge(workingLocal, { dirty: workingDirty });
        removeKey(pendingGuestKey(uid));
      } else if (remoteLoaded && !workingLocal.hasUserEdits && !hasAnyDirty(workingDirty)) {
        // Untouched local placeholder/starter board: adopt remote cloud board directly without injecting starter notes.
        wb.applyRemoteMerge(remoteLoaded.state, {
          dirty: { notes: false, drawings: false, board: false, camera: false }
        });
        lastCloudChecksum = remoteLoaded.meta.checksum;
        lastAppliedRemoteChecksum = remoteLoaded.meta.checksum;
        lastSyncedAt = Date.now();
        writeJson(watermarkKey(uid), buildSyncWatermark(remoteLoaded.state));
        wb.clearDirtyFlags();
        updateCloudUi("saved");
        return;
      } else if (remoteLoaded) {
        const watermark = readJson(watermarkKey(uid), null);
        const mergeResult = mergeWhiteboardStates({
          localState: workingLocal,
          remoteState: remoteLoaded.state,
          syncWatermark: watermark,
          dirtyFlags: workingDirty,
          isGuestMigration: false
        });
        totalConflicts += mergeResult.conflictCount;
        const mergedChecksum = computeBoardChecksum(mergeResult.merged);
        if (mergedChecksum !== computeBoardChecksum(workingLocal)) {
          wb.applyRemoteMerge(mergeResult.merged, {
            dirty: mergeResult.needsCloudPush ? workingDirty : { notes: false, drawings: false, board: false, camera: false }
          });
          workingLocal = mergeResult.merged;
        }
        if (!mergeResult.needsCloudPush) {
          lastCloudChecksum = remoteLoaded.meta.checksum;
          lastAppliedRemoteChecksum = remoteLoaded.meta.checksum;
          lastSyncedAt = Date.now();
          writeJson(watermarkKey(uid), buildSyncWatermark(workingLocal));
          wb.clearDirtyFlags();
          updateCloudUi("saved");
          if (totalConflicts > 0) {
            wb.showNotice(`Synced changes · preserved ${totalConflicts} conflict cop${totalConflicts === 1 ? "y" : "ies"}`);
          }
          return;
        }
      } else if (!workingLocal.hasUserEdits && !hasAnyDirty(workingDirty)) {
        // Brand-new account with untouched starter board: avoid unnecessary write until edited.
        updateCloudUi("saved", "Ready to sync across your Therustiva devices.");
        return;
      }

      await writeBoardToFirestore(uid, workingLocal, remoteKnownMeta);
      if (gen !== sessionGeneration || activeUid !== uid) return;

      updateCloudUi("saved");
      if (totalConflicts > 0) {
        wb.showNotice(`Synced changes · preserved ${totalConflicts} conflict cop${totalConflicts === 1 ? "y" : "ies"}`);
      }
    })();

    try {
      await syncInFlight;
    } catch (error) {
      if (gen !== sessionGeneration || activeUid !== uid) return;
      const code = error?.code || "";
      if (!isOnline() || code === "unavailable" || code === "failed-precondition") {
        updateCloudUi("offline");
      } else {
        console.warn("[Therustiva Notes] Sync failed:", error);
        updateCloudUi("error", "Changes are saved locally. Cloud sync paused — click Sync now or try again shortly.");
      }
    } finally {
      syncInFlight = null;
    }
  }

  function attachRealtimeListener(uid, gen) {
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
    const { onSnapshot } = deps.firestoreSdk;
    const boardRef = getBoardRef(uid);

    unsubscribeSnapshot = onSnapshot(
      boardRef,
      { includeMetadataChanges: true },
      async (snap) => {
        if (gen !== sessionGeneration || activeUid !== uid) return;
        if (syncInFlight) return;

        if (!snap.exists()) {
          if (!snap.metadata.fromCache) {
            initialRemoteSettled = true;
            remoteKnownMeta = null;
            if (hasAnyDirty(wb.getDirtyFlags()) || readJson(pendingGuestKey(uid), null)) {
              scheduleCloudSync(150);
            }
          }
          return;
        }

        const meta = snap.data();
        if (!snap.metadata.hasPendingWrites) {
          remoteKnownMeta = meta;
          initialRemoteSettled = true;
        }

        if (snap.metadata.hasPendingWrites) {
          updateCloudUi(isOnline() ? "saving" : "offline");
          return;
        }

        if (meta.writerId === WRITER_ID && meta.checksum === lastCloudChecksum) {
          lastSyncedAt = Date.now();
          updateCloudUi("saved");
          return;
        }

        const currentChecksum = computeBoardChecksum(wb.getState());
        if (meta.checksum === lastAppliedRemoteChecksum || meta.checksum === currentChecksum) {
          if (meta.checksum === currentChecksum && !hasAnyDirty(wb.getDirtyFlags())) {
            lastCloudChecksum = meta.checksum;
            lastSyncedAt = Date.now();
            writeJson(watermarkKey(uid), buildSyncWatermark(wb.getState()));
            updateCloudUi("saved");
          }
          return;
        }

        try {
          const loaded = await readRemoteBoardFromSnap(uid, snap);
          if (!loaded || gen !== sessionGeneration || activeUid !== uid) return;
          lastAppliedRemoteChecksum = loaded.meta.checksum;

          const currentDirty = wb.getDirtyFlags();
          const mergeResult = mergeWhiteboardStates({
            localState: wb.getState(),
            remoteState: loaded.state,
            syncWatermark: readJson(watermarkKey(uid), null),
            dirtyFlags: currentDirty,
            isGuestMigration: false
          });

          wb.applyRemoteMerge(mergeResult.merged, {
            dirty: mergeResult.needsCloudPush
              ? currentDirty
              : { notes: false, drawings: false, board: false, camera: false }
          });

          if (mergeResult.needsCloudPush) {
            scheduleCloudSync(400);
          } else {
            lastCloudChecksum = loaded.meta.checksum;
            lastSyncedAt = Date.now();
            writeJson(watermarkKey(uid), buildSyncWatermark(mergeResult.merged));
            wb.clearDirtyFlags();
            updateCloudUi("saved");
          }

          if (mergeResult.conflictCount > 0) {
            wb.showNotice(`Synced changes · preserved ${mergeResult.conflictCount} conflict cop${mergeResult.conflictCount === 1 ? "y" : "ies"}`);
          }
        } catch (err) {
          console.warn("[Therustiva Notes] Remote snapshot merge deferred:", err);
        }
      },
      (error) => {
        if (gen !== sessionGeneration || activeUid !== uid) return;
        console.warn("[Therustiva Notes] Snapshot listener error:", error);
        if (!isOnline()) {
          updateCloudUi("offline");
        }
      }
    );
  }

  async function hydrateAuthenticatedSession(user) {
    const uid = user.uid;
    const gen = ++sessionGeneration;
    activeUser = user;
    activeUid = uid;
    activeProfile = null;
    remoteKnownMeta = null;
    lastCloudChecksum = "";
    lastAppliedRemoteChecksum = "";
    initialRemoteSettled = false;

    wb.setSessionHint(true);
    updateCloudUi(isOnline() ? "syncing" : "offline");

    // 1. Capture any guest edits BEFORE switching scope so nothing is ever lost.
    const guestCandidate = wb.readGuestMigrationCandidate();
    let migratedGuestNotice = false;

    if (guestCandidate && guestCandidate.hasUserEdits) {
      const savedPending = writeJson(pendingGuestKey(uid), guestCandidate.state);
      if (savedPending) {
        wb.clearGuestWorkspace();
        migratedGuestNotice = true;
      }
    } else if (guestCandidate && !guestCandidate.hasUserEdits) {
      // Untouched starter template in guest storage does not contain user edits.
      wb.clearGuestWorkspace();
    }

    // 2. Switch whiteboard scope cleanly to this UID's isolated local cache.
    wb.switchScope(uid, null, { resetHistory: true });

    // If offline with pending guest migration, merge immediately into UID's local cache so user sees their guest notes right away!
    const pendingOfflineGuest = readJson(pendingGuestKey(uid), null);
    if (!isOnline() && pendingOfflineGuest) {
      const localExisting = wb.getState();
      const baseState = localExisting.notes.length > 0 || localExisting.hasUserEdits
        ? localExisting
        : null;
      const mergedOffline = mergeWhiteboardStates({
        localState: normalizeWhiteboardState(pendingOfflineGuest),
        remoteState: baseState,
        isGuestMigration: true
      });
      wb.applyRemoteMerge(mergedOffline.merged, {
        dirty: { notes: true, drawings: true, board: true, camera: true }
      });
    }

    // Ensure starter notes are shown if UID cache is completely empty and offline.
    if (!isOnline() && wb.getState().notes.length === 0 && !wb.getState().hasUserEdits) {
      wb.switchScope(uid, wb.createStarterState(), { resetHistory: true });
    }

    wb.notifyAuthBootReady();

    // 3. Load Firestore profile (for display username without ever showing synthetic email).
    try {
      const profile = await deps.profileMod.ensureUserProfile(user);
      if (gen !== sessionGeneration || activeUid !== uid) return;
      activeProfile = profile;
      updateCloudUi(isOnline() ? "syncing" : "offline");
    } catch (err) {
      console.warn("[Therustiva Notes] Profile load deferred:", err);
    }

    if (gen !== sessionGeneration || activeUid !== uid) return;

    // 4. Perform initial server sync & merge if online, then attach real-time listener.
    if (isOnline()) {
      await flushCloudSync({ forceFetch: true });
      if (gen !== sessionGeneration || activeUid !== uid) return;

      // If brand new account had no cloud doc and no guest edits, seed classic starter board locally.
      if (!remoteKnownMeta && wb.getState().notes.length === 0 && !wb.getState().hasUserEdits) {
        wb.switchScope(uid, wb.createStarterState(), {
          resetHistory: true,
          dirty: { notes: false, drawings: false, board: false, camera: false }
        });
      }
    }

    if (gen !== sessionGeneration || activeUid !== uid) return;

    attachRealtimeListener(uid, gen);

    if (migratedGuestNotice) {
      wb.showNotice(`Migrated local notes to @${resolveUsername(user, activeProfile)}`);
    }
  }

  function teardownAuthenticatedSession() {
    sessionGeneration += 1;
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
    activeUser = null;
    activeProfile = null;
    activeUid = null;
    remoteKnownMeta = null;
    lastCloudChecksum = "";
    lastAppliedRemoteChecksum = "";
    initialRemoteSettled = false;
  }

  async function handleSignOut() {
    if (!deps?.firebaseMod?.auth) return;
    const { auth } = deps.firebaseMod;
    const { signOut } = deps.firebaseAuthSdk;
    const { markSubdomainLoggedOut } = deps.ssoClientMod;
    const { clearSessionLoginMarker } = deps.profileMod;

    const uid = activeUid || auth.currentUser?.uid;

    try {
      wb.flushLocalSave();
      if (uid && isOnline()) {
        await flushCloudSync().catch(() => {});
      }
      // Record per-subdomain opt-out SID so Notes does not silently re-authenticate on reload,
      // while leaving therustiva.com and other subdomains signed in.
      markSubdomainLoggedOut();
      await signOut(auth);
      clearSessionLoginMarker(uid);
      wb.setSessionHint(false);
      teardownAuthenticatedSession();
      wb.switchScope("guest", null, { resetHistory: true });
      updateCloudUi("local");
      wb.showNotice("Signed out of Notes · Switched to local board");
    } catch (err) {
      console.warn("[Therustiva Notes] Sign-out error:", err);
      wb.showNotice("Could not complete sign out. Please try again.");
    }
  }

  loadSharedModules()
    .then(async (loaded) => {
      deps = loaded;
      const { auth, isConfigured, persistenceReady } = deps.firebaseMod;
      const { onAuthStateChanged } = deps.firebaseAuthSdk;
      const { attemptCrossSubdomainSso } = deps.ssoClientMod;

      wb.registerAuthBridge({
        redirectToAuth(mode) {
          wb.flushLocalSave();
          window.location.assign(buildAuthUrl(mode));
        },
        signOut: handleSignOut,
        syncNow() {
          if (activeUid) flushCloudSync({ forceFetch: true });
        }
      });

      wb.onLocalChange(({ phase, category, scope }) => {
        if (!activeUid || scope !== activeUid) return;
        if (!isOnline()) {
          updateCloudUi("offline");
          return;
        }
        if (phase === "scheduled") {
          updateCloudUi("saving");
          return;
        }
        if (phase === "persisted") {
          const delay = category === "camera" ? CAMERA_SYNC_DEBOUNCE_MS : CONTENT_SYNC_DEBOUNCE_MS;
          updateCloudUi("saving");
          scheduleCloudSync(delay);
        }
      });

      window.addEventListener("online", () => {
        if (activeUid) {
          flushCloudSync({ forceFetch: true });
        } else {
          updateCloudUi("local");
        }
      });

      window.addEventListener("offline", () => {
        updateCloudUi(activeUid ? "offline" : "local");
      });

      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          wb.flushLocalSave();
          if (activeUid && isOnline() && (hasAnyDirty(wb.getDirtyFlags()) || cloudSyncTimer)) {
            flushCloudSync().catch(() => {});
          }
        }
      });

      window.addEventListener("pagehide", () => {
        wb.flushLocalSave();
        if (activeUid && isOnline() && (hasAnyDirty(wb.getDirtyFlags()) || cloudSyncTimer)) {
          flushCloudSync().catch(() => {});
        }
      });

      if (!isConfigured || !auth) {
        wb.setSessionHint(false);
        wb.notifyAuthBootReady();
        updateCloudUi("local");
        return;
      }

      // Wait for Firebase Auth persistence before checking local session or attempting SSO.
      await persistenceReady;
      if (typeof auth.authStateReady === "function") {
        await auth.authStateReady();
      }

      let ssoAttemptedOnBoot = false;
      onAuthStateChanged(auth, async (user) => {
        if (!user) {
          if (!ssoAttemptedOnBoot) {
            ssoAttemptedOnBoot = true;
            const ssoOk = await attemptCrossSubdomainSso(auth).catch(() => false);
            if (ssoOk) return;
          }

          const wasAuthenticated = Boolean(activeUid);
          teardownAuthenticatedSession();
          wb.setSessionHint(false);
          if (wasAuthenticated) {
            wb.switchScope("guest", null, { resetHistory: true });
          }
          wb.notifyAuthBootReady();
          updateCloudUi("local");
          return;
        }

        if (user.uid === activeUid) return;
        await hydrateAuthenticatedSession(user);
      });
    })
    .catch((err) => {
      console.warn("[Therustiva Notes] Running in offline/local mode:", err);
      wb.notifyAuthBootReady();
      updateCloudUi("local");
    });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initNotesCloud, { once: true });
} else {
  initNotesCloud();
}
