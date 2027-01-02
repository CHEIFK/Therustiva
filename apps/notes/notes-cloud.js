import {
  buildCloudPayloadObject,
  buildSyncWatermark,
  clamp,
  computeBoardChecksum,
  createClientId,
  mergeWhiteboardStates,
  normalizeWhiteboardState
} from "./notes-sync-helpers.js";

const META_APP_ID = "wb_meta";
const CHUNK_APP_PREFIX = "wb_c_";
const MAX_STATE_JSON_CHARS = 15200;
const BATCH_OP_LIMIT = 200;
const CONTENT_SYNC_DEBOUNCE_MS = 1200;
const CAMERA_SYNC_DEBOUNCE_MS = 3500;
const SCOPE_KEY_PREFIX = "therustiva:v1:";

const WRITER_ID = createClientId("tab");
const MODULE_BASE = window.location.pathname.startsWith("/apps/notes")
  ? new URL("../..", window.location.href).href.replace(/\/$/, "")
  : "./lib";
const UTF8_ENCODER = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

function utf8ByteLength(str) {
  if (!str) return 0;
  return UTF8_ENCODER ? UTF8_ENCODER.encode(str).length : str.length * 3;
}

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

function isOfflineError(error) {
  const code = String(error?.code || "");
  return !isOnline() || code === "unavailable" || code === "failed-precondition";
}

function formatSyncErrorMessage(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  if (code === "permission-denied") {
    return "Cloud sync permission denied. Please sign in again or check Firestore rules.";
  }
  if (code === "unauthenticated") {
    return "Your session expired. Sign in again to sync to the cloud.";
  }
  if (code === "resource-exhausted") {
    return "Cloud sync quota reached temporarily. Changes remain saved locally.";
  }
  return code
    ? `Cloud sync error (${code}). Changes are saved locally; click Sync now to retry.`
    : "Cloud sync failed. Changes are saved locally; click Sync now to retry.";
}

/**
 * Splits serialized JSON into slices whose wrapped JSON envelope stays under MAX_STATE_JSON_CHARS
 * while preserving UTF-16 surrogate pairs.
 */
function slicePayloadForAppState(payloadJson, epoch) {
  const slices = [];
  let start = 0;
  let index = 0;

  while (start < payloadJson.length) {
    let lo = 1;
    let hi = Math.min(payloadJson.length - start, MAX_STATE_JSON_CHARS);
    let bestEnd = start;

    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      let candidateEnd = start + mid;
      if (candidateEnd < payloadJson.length) {
        const lastCode = payloadJson.charCodeAt(candidateEnd - 1);
        if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
          candidateEnd -= 1;
        }
      }
      if (candidateEnd <= start) {
        lo = mid + 1;
        continue;
      }

      const probe = JSON.stringify({
        e: epoch,
        i: index,
        n: 9999,
        d: payloadJson.slice(start, candidateEnd)
      });

      if (probe.length <= MAX_STATE_JSON_CHARS && utf8ByteLength(probe) <= MAX_STATE_JSON_CHARS) {
        bestEnd = candidateEnd;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (bestEnd <= start) {
      const code = payloadJson.charCodeAt(start);
      bestEnd = code >= 0xd800 && code <= 0xdbff
        ? Math.min(payloadJson.length, start + 2)
        : start + 1;
    }

    slices.push(payloadJson.slice(start, bestEnd));
    start = bestEnd;
    index += 1;
  }

  return slices;
}

async function loadSharedModules() {
  const [
    firebaseAuthSdk,
    firestoreSdk,
    firebaseMod,
    authHelpersMod,
    profileMod,
    ssoClientMod
  ] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js"),
    import("https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js"),
    import(`${MODULE_BASE}/auth/firebase.js`),
    import(`${MODULE_BASE}/auth/auth-helpers.js`),
    import(`${MODULE_BASE}/auth/firestore-profile.js`),
    import(`${MODULE_BASE}/auth/sso-client.js`)
  ]);

  return {
    firebaseAuthSdk,
    firestoreSdk,
    firebaseMod,
    authHelpersMod,
    profileMod,
    ssoClientMod
  };
}

function setupDialogLightDismiss(dialog) {
  if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

  const isOutside = (event) => {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };

  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedOutside = isOutside(event);
  });
  dialog.addEventListener("pointerup", (event) => {
    if (pressedOutside && isOutside(event)) {
      dialog.close();
    }
    pressedOutside = false;
  });
}

function initNotesCloud() {
  const wb = window.__therustivaWhiteboard;
  if (!wb) return;

  const authDialog = document.getElementById("notes-auth-dialog");
  const authCloseBtn = document.getElementById("notes-auth-close-btn");
  const authTitle = document.getElementById("notes-auth-title");
  const authSubtitle = document.getElementById("notes-auth-subtitle");
  const tabSignin = document.getElementById("notes-tab-signin");
  const tabRegister = document.getElementById("notes-tab-register");
  const panelSignin = document.getElementById("notes-panel-signin");
  const panelRegister = document.getElementById("notes-panel-register");
  const signinForm = document.getElementById("notes-signin-form");
  const registerForm = document.getElementById("notes-register-form");
  const signinStatus = document.getElementById("notes-signin-status");
  const registerStatus = document.getElementById("notes-register-status");

  let deps = null;
  let cloudInitPromise = null;
  let activeUser = null;
  let activeProfile = null;
  let activeUid = null;
  let unsubscribeSnapshot = null;
  let cloudSyncTimer = null;
  let deferredMergeTimer = null;
  let syncInFlight = null;
  let pendingSnapshotRecheck = false;
  let needsProfileRefreshOnOnline = false;
  let isSigningOut = false;
  let remoteKnownDoc = null;
  let lastCloudChecksum = "";
  let lastAppliedRemoteChecksum = "";
  let lastSyncedAt = 0;
  let lastErrorNoticeAt = 0;
  let sessionGeneration = 0;
  let isAuthSubmitting = false;

  const interactedFields = new WeakSet();
  setupDialogLightDismiss(authDialog);

  function setStatus(statusEl, message, tone = "neutral") {
    if (!statusEl) return;
    statusEl.textContent = message || "";
    statusEl.dataset.tone = tone;
  }

  function setSubmitBusy(button, busy, idleLabel) {
    if (!button) return;
    const labelEl = button.querySelector(".notes-auth-btn-label");
    button.disabled = busy;
    if (busy) {
      button.setAttribute("aria-busy", "true");
      if (labelEl) labelEl.textContent = "Please wait…";
    } else {
      button.removeAttribute("aria-busy");
      if (labelEl) labelEl.textContent = idleLabel;
    }
  }

  function resetPasswordToggles(root) {
    root?.querySelectorAll(".notes-auth-pw-toggle").forEach((btn) => {
      const input = btn.previousElementSibling;
      if (input && input.tagName === "INPUT") {
        input.type = "password";
      }
      btn.setAttribute("aria-pressed", "false");
      btn.setAttribute("aria-label", "Show password");
      btn.textContent = "Show";
    });
  }

  function setFieldError(input, message) {
    const field = input.closest(".notes-auth-field");
    const errorId = input.dataset.error;
    const errorEl = errorId ? document.getElementById(errorId) : null;

    if (errorEl && message) {
      errorEl.textContent = message;
    }

    const ids = (input.getAttribute("aria-describedby") || "")
      .split(/\s+/)
      .filter((id) => id && id !== errorId);

    if (message) {
      input.setAttribute("aria-invalid", "true");
      if (errorId) ids.push(errorId);
      field?.classList.add("has-error");
    } else {
      input.setAttribute("aria-invalid", "false");
      field?.classList.remove("has-error");
    }

    if (ids.length) {
      input.setAttribute("aria-describedby", ids.join(" "));
    } else {
      input.removeAttribute("aria-describedby");
    }
  }

  function validateAuthInput(input, { isRegistration = false } = {}) {
    if (!deps?.authHelpersMod) {
      if (input.name === "username") {
        const val = input.value.trim().toLowerCase();
        if (!val) return "Please enter a username.";
        if (!/^[a-z0-9_-]{3,20}$/.test(val)) {
          return "Use 3–20 characters with letters, numbers, _ or -.";
        }
        return "";
      }
      if (input.name === "password") {
        const minLen = isRegistration ? 8 : 6;
        if (!input.value) return "Please enter your password.";
        if (input.value.length < minLen) {
          return `Password must be at least ${minLen} characters.`;
        }
        return "";
      }
      return "";
    }
    if (input.name === "username") {
      const result = deps.authHelpersMod.validateUsername(input.value);
      return result.valid ? "" : result.error;
    }
    if (input.name === "password") {
      const result = deps.authHelpersMod.validatePassword(input.value, { isRegistration });
      return result.valid ? "" : result.error;
    }
    return "";
  }

  function clearFormState(form, statusEl) {
    if (!form) return;
    form.reset();
    form.querySelectorAll("input").forEach((input) => {
      interactedFields.delete(input);
      setFieldError(input, "");
    });
    setStatus(statusEl, "", "neutral");
    resetPasswordToggles(form);
  }

  function switchAuthTab(mode, { focusInput = false } = {}) {
    const isRegister = mode === "register";
    tabSignin?.setAttribute("aria-selected", String(!isRegister));
    tabRegister?.setAttribute("aria-selected", String(isRegister));
    if (tabSignin) tabSignin.tabIndex = isRegister ? -1 : 0;
    if (tabRegister) tabRegister.tabIndex = isRegister ? 0 : -1;

    if (panelSignin) panelSignin.hidden = isRegister;
    if (panelRegister) panelRegister.hidden = !isRegister;

    if (authTitle) {
      authTitle.textContent = isRegister ? "Create your Therustiva account" : "Sign in to Infinite Board";
    }
    if (authSubtitle) {
      authSubtitle.textContent = isRegister
        ? "Choose a username and password. Your account works across Infinite Board and Therustiva."
        : "Use your Therustiva username and password to sync across devices.";
    }

    setStatus(signinStatus, "", "neutral");
    setStatus(registerStatus, "", "neutral");

    if (focusInput) {
      const targetInput = isRegister
        ? registerForm?.querySelector("#notes-register-username")
        : signinForm?.querySelector("#notes-signin-username");
      targetInput?.focus();
    }
  }

  async function openAuthModal(mode = "signin") {
    if (!authDialog) return;
    switchAuthTab(mode);
    if (!authDialog.open) {
      authDialog.showModal();
    }
    if (!deps && isOnline()) {
      const activeStatus = mode === "register" ? registerStatus : signinStatus;
      setStatus(activeStatus, "Connecting to authentication service…", "neutral");
      await ensureCloudBoot().catch(() => {});
      if (deps?.firebaseMod?.isConfigured) {
        setStatus(activeStatus, "", "neutral");
      }
    }
    if (!deps?.firebaseMod?.isConfigured) {
      const activeStatus = mode === "register" ? registerStatus : signinStatus;
      setStatus(
        activeStatus,
        isOnline()
          ? "Authentication is temporarily unavailable. Please reload the page."
          : "You are offline. Reconnect to sign in or create an account.",
        "error"
      );
    }
    const targetInput = mode === "register"
      ? registerForm?.querySelector("#notes-register-username")
      : signinForm?.querySelector("#notes-signin-username");
    requestAnimationFrame(() => targetInput?.focus());
  }

  function wireFormValidation(form, { isRegistration }) {
    if (!form) return;
    form.querySelectorAll("input").forEach((input) => {
      input.addEventListener("input", () => {
        interactedFields.add(input);
        if (input.getAttribute("aria-invalid") === "true") {
          const error = validateAuthInput(input, { isRegistration });
          if (!error) setFieldError(input, "");
        }
      });

      input.addEventListener("blur", () => {
        if (input.value.length > 0) interactedFields.add(input);
        if (!interactedFields.has(input)) return;
        if (input.name === "username" && input.value.trim() && deps?.authHelpersMod) {
          input.value = deps.authHelpersMod.normalizeUsername(input.value);
        }
        const error = validateAuthInput(input, { isRegistration });
        setFieldError(input, error);
      });
    });
  }

  function validateFormOnSubmit(form, { isRegistration }) {
    let firstInvalid = null;
    form.querySelectorAll("input").forEach((input) => {
      interactedFields.add(input);
      if (input.name === "username" && input.value.trim() && deps?.authHelpersMod) {
        input.value = deps.authHelpersMod.normalizeUsername(input.value);
      }
      const error = validateAuthInput(input, { isRegistration });
      setFieldError(input, error);
      if (error && !firstInvalid) firstInvalid = input;
    });
    if (firstInvalid) {
      firstInvalid.focus();
      return false;
    }
    return true;
  }

  authCloseBtn?.addEventListener("click", () => authDialog?.close());
  authDialog?.addEventListener("close", () => {
    authDialog.returnValue = "";
    clearFormState(signinForm, signinStatus);
    clearFormState(registerForm, registerStatus);
  });

  [tabSignin, tabRegister].forEach((tab) => {
    tab?.addEventListener("click", () => {
      switchAuthTab(tab.dataset.mode || "signin", { focusInput: false });
    });

    tab?.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const nextMode =
        event.key === "Home"
          ? "signin"
          : event.key === "End"
            ? "register"
            : tab.dataset.mode === "signin"
              ? "register"
              : "signin";
      switchAuthTab(nextMode, { focusInput: false });
      const nextTab = nextMode === "register" ? tabRegister : tabSignin;
      nextTab?.focus();
    });
  });

  authDialog?.querySelectorAll(".notes-auth-pw-toggle").forEach((toggle) => {
    toggle.addEventListener("click", () => {
      const input = toggle.previousElementSibling;
      if (!input || input.tagName !== "INPUT") return;
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      toggle.setAttribute("aria-pressed", String(reveal));
      toggle.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
      toggle.textContent = reveal ? "Hide" : "Show";
    });
  });

  wireFormValidation(signinForm, { isRegistration: false });
  wireFormValidation(registerForm, { isRegistration: true });

  signinForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isAuthSubmitting) return;
    setStatus(signinStatus, "", "neutral");
    if (!deps && isOnline()) {
      await ensureCloudBoot().catch(() => {});
    }
    if (!validateFormOnSubmit(signinForm, { isRegistration: false })) return;

    if (!deps?.firebaseMod?.isConfigured || !deps.firebaseMod.auth) {
      setStatus(
        signinStatus,
        isOnline()
          ? "Firebase authentication failed to initialize. Please reload and try again."
          : "You are offline. Reconnect to sign in.",
        "error"
      );
      return;
    }

    const { auth, persistenceReady } = deps.firebaseMod;
    const { signInWithEmailAndPassword } = deps.firebaseAuthSdk;
    const { toSyntheticEmail, friendlyAuthError } = deps.authHelpersMod;
    const { ensureUserProfile } = deps.profileMod;
    const { establishSsoSession } = deps.ssoClientMod;

    const usernameInput = signinForm.querySelector("#notes-signin-username");
    const passwordInput = signinForm.querySelector("#notes-signin-password");
    const submitBtn = signinForm.querySelector(".notes-auth-submit");
    const idleLabel = submitBtn.dataset.idleLabel || "Sign in";

    isAuthSubmitting = true;
    setSubmitBusy(submitBtn, true, idleLabel);

    try {
      await persistenceReady;
      const syntheticEmail = toSyntheticEmail(usernameInput.value);
      const { user } = await signInWithEmailAndPassword(auth, syntheticEmail, passwordInput.value);
      await ensureUserProfile(user).catch((err) => {
        console.warn("[Therustiva Notes] Profile sync warning after sign-in:", err);
      });
      await establishSsoSession(user).catch(() => {});
      authDialog?.close();
    } catch (error) {
      setStatus(signinStatus, friendlyAuthError(error), "error");
    } finally {
      isAuthSubmitting = false;
      setSubmitBusy(submitBtn, false, idleLabel);
    }
  });

  registerForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isAuthSubmitting) return;
    setStatus(registerStatus, "", "neutral");
    if (!deps && isOnline()) {
      await ensureCloudBoot().catch(() => {});
    }
    if (!validateFormOnSubmit(registerForm, { isRegistration: true })) return;

    if (!deps?.firebaseMod?.isConfigured || !deps.firebaseMod.auth) {
      setStatus(
        registerStatus,
        isOnline()
          ? "Firebase authentication failed to initialize. Please reload and try again."
          : "You are offline. Reconnect to create an account.",
        "error"
      );
      return;
    }

    const { auth, persistenceReady } = deps.firebaseMod;
    const { createUserWithEmailAndPassword, updateProfile } = deps.firebaseAuthSdk;
    const { normalizeUsername, toSyntheticEmail, friendlyAuthError } = deps.authHelpersMod;
    const { ensureUserProfile } = deps.profileMod;
    const { establishSsoSession } = deps.ssoClientMod;

    const usernameInput = registerForm.querySelector("#notes-register-username");
    const passwordInput = registerForm.querySelector("#notes-register-password");
    const submitBtn = registerForm.querySelector(".notes-auth-submit");
    const idleLabel = submitBtn.dataset.idleLabel || "Create account";

    isAuthSubmitting = true;
    setSubmitBusy(submitBtn, true, idleLabel);

    try {
      await persistenceReady;
      const username = normalizeUsername(usernameInput.value);
      const syntheticEmail = toSyntheticEmail(username);
      const { user } = await createUserWithEmailAndPassword(auth, syntheticEmail, passwordInput.value);
      await updateProfile(user, { displayName: username }).catch(() => {});
      await ensureUserProfile(user).catch((err) => {
        console.warn("[Therustiva Notes] Profile creation warning after signup:", err);
      });
      await establishSsoSession(user).catch(() => {});
      authDialog?.close();
    } catch (error) {
      setStatus(registerStatus, friendlyAuthError(error), "error");
    } finally {
      isAuthSubmitting = false;
      setSubmitBusy(submitBtn, false, idleLabel);
    }
  });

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
      error: "Sync failed"
    };
    const defaultDetails = {
      saved: "All notes, drawings, and board settings are synced to your Therustiva account.",
      saving: "Saving changes to your Therustiva cloud workspace…",
      syncing: "Synchronizing Infinite Board with your Therustiva account…",
      offline: dirty
        ? "Offline — changes are saved locally and queued to sync when reconnected."
        : "Offline — viewing your cached Infinite Board. Changes will sync when online.",
      error: "Cloud sync failed. Your edits are still queued locally; click Sync now to retry."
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

  function getAppStatesCol(uid) {
    const { db } = deps.firebaseMod;
    const { collection } = deps.firestoreSdk;
    return collection(db, "users", uid, "appStates");
  }

  function getMetaRef(uid) {
    const { doc } = deps.firestoreSdk;
    return doc(getAppStatesCol(uid), META_APP_ID);
  }

  function getChunkRef(uid, index) {
    const { doc } = deps.firestoreSdk;
    return doc(getAppStatesCol(uid), `${CHUNK_APP_PREFIX}${index}`);
  }

  async function readRemoteBoardFromMetaSnap(uid, metaSnap, { preferServer = false } = {}) {
    if (!metaSnap || !metaSnap.exists()) return null;
    const docData = metaSnap.data();
    let meta;
    try {
      meta = JSON.parse(String(docData.stateJson || "{}"));
    } catch {
      throw new Error("INVALID_CLOUD_META");
    }

    if (!meta || meta.v !== 2) {
      throw new Error("UNSUPPORTED_CLOUD_META");
    }

    let payloadText = "";
    if (meta.mode === "inline") {
      payloadText = typeof meta.inlineData === "string" ? meta.inlineData : "{}";
    } else if (meta.mode === "chunked") {
      const count = Number(meta.chunkCount) || 0;
      const epoch = typeof meta.epoch === "string" ? meta.epoch : "";
      if (count <= 0 || !epoch) {
        throw new Error("INCOMPLETE_REMOTE_CHUNKS");
      }

      const { getDoc, getDocFromServer } = deps.firestoreSdk;
      const indices = Array.from({ length: count }, (_, idx) => idx);
      const chunkSnaps = await Promise.all(
        indices.map((i) => {
          const ref = getChunkRef(uid, i);
          if (preferServer && isOnline()) {
            return getDocFromServer(ref).catch(() => getDoc(ref));
          }
          return getDoc(ref);
        })
      );

      const parts = [];
      for (let i = 0; i < count; i += 1) {
        const snap = chunkSnaps[i];
        if (!snap?.exists()) {
          throw new Error("INCOMPLETE_REMOTE_CHUNKS");
        }
        let parsedChunk;
        try {
          parsedChunk = JSON.parse(String(snap.data().stateJson || "{}"));
        } catch {
          throw new Error("INVALID_REMOTE_CHUNK");
        }
        if (
          parsedChunk?.e !== epoch ||
          parsedChunk?.i !== i ||
          parsedChunk?.n !== count ||
          typeof parsedChunk?.d !== "string"
        ) {
          throw new Error("INCOMPLETE_REMOTE_CHUNKS");
        }
        parts.push(parsedChunk.d);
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
      lastSaved: Number(docData.clientUpdatedAt) || Date.now()
    });

    return { state: remoteState, meta, docData };
  }

  async function writeBoardToFirestore(uid, localState, knownMetaDoc = null) {
    const { db } = deps.firebaseMod;
    const { getDocFromServer, getDocs, query, serverTimestamp, where, writeBatch } = deps.firestoreSdk;
    const appStatesCol = getAppStatesCol(uid);
    const metaRef = getMetaRef(uid);

    let remoteDoc = knownMetaDoc;
    if (!remoteDoc) {
      const snap = await getDocFromServer(metaRef);
      remoteDoc = snap.exists() ? snap.data() : null;
    }

    const norm = normalizeWhiteboardState(localState);
    const checksum = computeBoardChecksum(norm);

    let remoteMetaParsed = null;
    if (remoteDoc?.stateJson) {
      try {
        remoteMetaParsed = JSON.parse(remoteDoc.stateJson);
      } catch {
        remoteMetaParsed = null;
      }
    }

    if (remoteMetaParsed?.checksum === checksum) {
      lastCloudChecksum = checksum;
      lastAppliedRemoteChecksum = checksum;
      lastSyncedAt = Date.now();
      wb.clearDirtyFlags();
      writeJson(watermarkKey(uid), buildSyncWatermark(norm));
      return { docData: remoteDoc, meta: remoteMetaParsed };
    }

    const payloadJson = JSON.stringify(buildCloudPayloadObject(norm));
    const metaBase = {
      v: 2,
      writerId: WRITER_ID,
      mode: "inline",
      inlineData: payloadJson,
      chunkCount: 0,
      epoch: "",
      checksum,
      board: norm.board,
      camera: {
        x: Number.isFinite(norm.camera.x) ? Math.round(norm.camera.x * 100) / 100 : 0,
        y: Number.isFinite(norm.camera.y) ? Math.round(norm.camera.y * 100) / 100 : 0,
        zoom: clamp(Number(norm.camera.zoom) || 1, 0.2, 3.0)
      },
      boardUpdatedAt: Math.max(0, Math.floor(norm.boardUpdatedAt || 0)),
      cameraUpdatedAt: Math.max(0, Math.floor(norm.cameraUpdatedAt || 0)),
      drawingsUpdatedAt: Math.max(0, Math.floor(norm.drawingsUpdatedAt || 0))
    };

    let metaStateJson = JSON.stringify(metaBase);
    let chunkPayloads = [];

    if (metaStateJson.length > MAX_STATE_JSON_CHARS || utf8ByteLength(metaStateJson) > MAX_STATE_JSON_CHARS) {
      const epoch = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const slices = slicePayloadForAppState(payloadJson, epoch);
      chunkPayloads = slices.map((slice, idx) => ({
        appId: `${CHUNK_APP_PREFIX}${idx}`,
        stateJson: JSON.stringify({
          e: epoch,
          i: idx,
          n: slices.length,
          d: slice
        })
      }));
      metaBase.mode = "chunked";
      metaBase.inlineData = "";
      metaBase.chunkCount = chunkPayloads.length;
      metaBase.epoch = epoch;
      metaStateJson = JSON.stringify(metaBase);
    }

    // Fetch existing chunk revisions so create (rev 1) vs update (rev + 1) satisfies firestore.rules.
    const existingChunkRevs = new Map();
    if (chunkPayloads.length > 0) {
      const chunkQuery = query(
        appStatesCol,
        where("appId", ">=", CHUNK_APP_PREFIX),
        where("appId", "<=", `${CHUNK_APP_PREFIX}\uf8ff`)
      );
      const fetchChunkDocs = deps.firestoreSdk.getDocsFromServer || getDocs;
      const existingSnap = await fetchChunkDocs(chunkQuery);
      existingSnap.forEach((docSnap) => {
        const d = docSnap.data();
        if (typeof d?.appId === "string" && typeof d?.revision === "number") {
          existingChunkRevs.set(d.appId, d.revision);
        }
      });
    }

    const now = Date.now();
    const nextMetaRev = remoteDoc ? Math.max(1, (Number(remoteDoc.revision) || 1) + 1) : 1;
    const metaWriteData = {
      appId: META_APP_ID,
      stateJson: metaStateJson,
      revision: nextMetaRev,
      clientUpdatedAt: now,
      updatedAt: serverTimestamp()
    };

    if (chunkPayloads.length <= BATCH_OP_LIMIT - 1) {
      const batch = writeBatch(db);
      for (const chunk of chunkPayloads) {
        const prevRev = existingChunkRevs.get(chunk.appId) || 0;
        batch.set(
          deps.firestoreSdk.doc(appStatesCol, chunk.appId),
          {
            appId: chunk.appId,
            stateJson: chunk.stateJson,
            revision: prevRev > 0 ? prevRev + 1 : 1,
            clientUpdatedAt: now,
            updatedAt: serverTimestamp()
          }
        );
      }
      batch.set(metaRef, metaWriteData);
      await batch.commit();
    } else {
      for (let i = 0; i < chunkPayloads.length; i += BATCH_OP_LIMIT - 1) {
        const slice = chunkPayloads.slice(i, i + BATCH_OP_LIMIT - 1);
        const batch = writeBatch(db);
        for (const chunk of slice) {
          const prevRev = existingChunkRevs.get(chunk.appId) || 0;
          batch.set(
            deps.firestoreSdk.doc(appStatesCol, chunk.appId),
            {
              appId: chunk.appId,
              stateJson: chunk.stateJson,
              revision: prevRev > 0 ? prevRev + 1 : 1,
              clientUpdatedAt: now,
              updatedAt: serverTimestamp()
            }
          );
        }
        const isLastBatch = i + (BATCH_OP_LIMIT - 1) >= chunkPayloads.length;
        if (isLastBatch) {
          batch.set(metaRef, metaWriteData);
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

    remoteKnownDoc = {
      appId: META_APP_ID,
      stateJson: metaStateJson,
      revision: nextMetaRev,
      clientUpdatedAt: now
    };
    return { docData: remoteKnownDoc, meta: metaBase };
  }

  function scheduleCloudSync(delayMs = CONTENT_SYNC_DEBOUNCE_MS) {
    if (!activeUid || !deps?.firebaseMod?.db) return;
    clearTimeout(cloudSyncTimer);
    if (!isOnline()) {
      updateCloudUi("offline");
      return;
    }
    cloudSyncTimer = setTimeout(() => {
      flushCloudSync().catch(() => {});
    }, delayMs);
  }

  async function flushCloudSync({ forceFetch = false, throwOnError = false } = {}) {
    if (!activeUid || !deps?.firebaseMod?.db) return false;
    if (!isOnline()) {
      updateCloudUi("offline");
      return false;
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
        return true;
      }

      updateCloudUi("syncing");

      const { getDocFromServer } = deps.firestoreSdk;
      const metaRef = getMetaRef(uid);
      const metaSnap = await getDocFromServer(metaRef);
      if (gen !== sessionGeneration || activeUid !== uid) return false;

      const remoteLoaded = await readRemoteBoardFromMetaSnap(uid, metaSnap, { preferServer: true });
      if (gen !== sessionGeneration || activeUid !== uid) return false;

      remoteKnownDoc = remoteLoaded ? remoteLoaded.docData : null;

      let workingLocal = localState;
      let workingDirty = { ...dirty };
      let totalConflicts = 0;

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
        wb.applyRemoteMerge(remoteLoaded.state, {
          dirty: { notes: false, drawings: false, board: false, camera: false }
        });
        lastCloudChecksum = remoteLoaded.meta.checksum;
        lastAppliedRemoteChecksum = remoteLoaded.meta.checksum;
        lastSyncedAt = Date.now();
        writeJson(watermarkKey(uid), buildSyncWatermark(remoteLoaded.state));
        wb.clearDirtyFlags();
        updateCloudUi("saved");
        return true;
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
            dirty: mergeResult.needsCloudPush
              ? workingDirty
              : { notes: false, drawings: false, board: false, camera: false }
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
          return true;
        }
      } else if (!workingLocal.hasUserEdits && !hasAnyDirty(workingDirty)) {
        updateCloudUi("saved", "Signed in. Any changes you make will sync across devices.");
        return true;
      }

      await writeBoardToFirestore(uid, workingLocal, remoteKnownDoc);
      if (gen !== sessionGeneration || activeUid !== uid) return false;

      updateCloudUi("saved");
      if (totalConflicts > 0) {
        wb.showNotice(`Synced changes · preserved ${totalConflicts} conflict cop${totalConflicts === 1 ? "y" : "ies"}`);
      }
      return true;
    })();

    try {
      return await syncInFlight;
    } catch (error) {
      if (gen !== sessionGeneration || activeUid !== uid) return false;
      if (isOfflineError(error)) {
        updateCloudUi("offline");
      } else {
        const msg = formatSyncErrorMessage(error);
        console.warn("[Therustiva Notes] Cloud sync failed:", error);
        updateCloudUi("error", msg);
        const now = Date.now();
        if (now - lastErrorNoticeAt > 8000) {
          lastErrorNoticeAt = now;
          wb.showNotice(msg);
        }
      }
      if (throwOnError) throw error;
      return false;
    } finally {
      syncInFlight = null;
      if (pendingSnapshotRecheck) {
        pendingSnapshotRecheck = false;
        if (activeUid === uid && gen === sessionGeneration && isOnline()) {
          scheduleCloudSync(120);
        }
      }
    }
  }

  function attachRealtimeListener(uid, gen) {
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
    const { onSnapshot } = deps.firestoreSdk;
    const metaRef = getMetaRef(uid);

    unsubscribeSnapshot = onSnapshot(
      metaRef,
      { includeMetadataChanges: true },
      async (snap) => {
        if (gen !== sessionGeneration || activeUid !== uid) return;
        if (syncInFlight) {
          if (snap.exists() && !snap.metadata.hasPendingWrites && !snap.metadata.fromCache) {
            pendingSnapshotRecheck = true;
          }
          return;
        }

        if (!snap.exists()) {
          if (!snap.metadata.fromCache) {
            remoteKnownDoc = null;
            if (hasAnyDirty(wb.getDirtyFlags()) || readJson(pendingGuestKey(uid), null)) {
              scheduleCloudSync(150);
            }
          }
          return;
        }

        if (snap.metadata.hasPendingWrites) {
          updateCloudUi(isOnline() ? "saving" : "offline");
          return;
        }

        const docData = snap.data();
        remoteKnownDoc = docData;

        let parsedMeta = null;
        try {
          parsedMeta = JSON.parse(String(docData.stateJson || "{}"));
        } catch {
          return;
        }

        if (parsedMeta.writerId === WRITER_ID && parsedMeta.checksum === lastCloudChecksum) {
          lastSyncedAt = Date.now();
          updateCloudUi("saved");
          return;
        }

        const currentChecksum = computeBoardChecksum(wb.getState());
        if (parsedMeta.checksum === lastAppliedRemoteChecksum || parsedMeta.checksum === currentChecksum) {
          if (parsedMeta.checksum === currentChecksum && !hasAnyDirty(wb.getDirtyFlags())) {
            lastCloudChecksum = parsedMeta.checksum;
            lastSyncedAt = Date.now();
            writeJson(watermarkKey(uid), buildSyncWatermark(wb.getState()));
            updateCloudUi("saved");
          }
          return;
        }

        if (typeof wb.isInteracting === "function" && wb.isInteracting()) {
          clearTimeout(deferredMergeTimer);
          deferredMergeTimer = setTimeout(() => {
            if (gen === sessionGeneration && activeUid === uid && isOnline()) {
              flushCloudSync({ forceFetch: true }).catch(() => {});
            }
          }, 280);
          return;
        }

        try {
          const loaded = await readRemoteBoardFromMetaSnap(uid, snap, { preferServer: !snap.metadata.fromCache });
          if (!loaded || gen !== sessionGeneration || activeUid !== uid) return;
          if (typeof wb.isInteracting === "function" && wb.isInteracting()) {
            clearTimeout(deferredMergeTimer);
            deferredMergeTimer = setTimeout(() => {
              if (gen === sessionGeneration && activeUid === uid && isOnline()) {
                flushCloudSync({ forceFetch: true }).catch(() => {});
              }
            }, 280);
            return;
          }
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
          if (!isOfflineError(err)) {
            console.warn("[Therustiva Notes] Remote snapshot merge failed:", err);
            updateCloudUi("error", formatSyncErrorMessage(err));
          }
        }
      },
      (error) => {
        if (gen !== sessionGeneration || activeUid !== uid) return;
        if (isOfflineError(error)) {
          updateCloudUi("offline");
        } else {
          console.warn("[Therustiva Notes] Snapshot listener error:", error);
          updateCloudUi("error", formatSyncErrorMessage(error));
        }
      }
    );
  }

  async function loadProfileSafely(user, gen, uid) {
    if (!isOnline()) {
      needsProfileRefreshOnOnline = true;
      return deps.profileMod.getUserProfile(uid).catch(() => null);
    }
    needsProfileRefreshOnOnline = false;
    const profilePromise = deps.profileMod.ensureUserProfile(user);
    const timeoutPromise = new Promise((resolve) => {
      setTimeout(() => resolve("__TIMEOUT__"), 4000);
    });
    const result = await Promise.race([profilePromise, timeoutPromise]).catch(() => null);
    if (result === "__TIMEOUT__") {
      needsProfileRefreshOnOnline = true;
      profilePromise
        .then((p) => {
          if (p && gen === sessionGeneration && activeUid === uid) {
            activeProfile = p;
            needsProfileRefreshOnOnline = false;
            updateCloudUi(cloudStatusStateGuess());
          }
        })
        .catch(() => {});
      return deps.profileMod.getUserProfile(uid).catch(() => null);
    }
    return result;
  }

  function cloudStatusStateGuess() {
    if (!isOnline()) return "offline";
    if (syncInFlight) return "syncing";
    if (cloudSyncTimer) return "saving";
    return "saved";
  }

  async function hydrateAuthenticatedSession(user) {
    const uid = user.uid;
    if (activeUid && activeUid !== uid) {
      teardownAuthenticatedSession();
    }
    const gen = ++sessionGeneration;
    activeUser = user;
    activeUid = uid;
    activeProfile = null;
    remoteKnownDoc = null;
    lastCloudChecksum = "";
    lastAppliedRemoteChecksum = "";
    pendingSnapshotRecheck = false;

    wb.setSessionHint(true);
    updateCloudUi(isOnline() ? "syncing" : "offline");

    // Stage guest edits before switching scope so guest data is never lost or confused with UID data.
    const guestCandidate = wb.readGuestMigrationCandidate();
    let migratedGuestNotice = false;

    if (guestCandidate && guestCandidate.hasUserEdits) {
      const savedPending = writeJson(pendingGuestKey(uid), guestCandidate.state);
      if (savedPending) {
        wb.clearGuestWorkspace();
        migratedGuestNotice = true;
      }
    } else if (guestCandidate && !guestCandidate.hasUserEdits) {
      wb.clearGuestWorkspace();
    }

    // Load this UID's local cache (if any); stays empty until cloud fetch completes if new device.
    wb.switchScope(uid, null, { resetHistory: true });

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

    if (!isOnline() && wb.getState().notes.length === 0 && !wb.getState().hasUserEdits) {
      wb.switchScope(uid, wb.createStarterState(), {
        resetHistory: true,
        dirty: { notes: false, drawings: false, board: false, camera: false }
      });
    }

    wb.notifyAuthBootReady();

    try {
      const profile = await loadProfileSafely(user, gen, uid);
      if (gen !== sessionGeneration || activeUid !== uid) return;
      if (profile) activeProfile = profile;
      updateCloudUi(isOnline() ? "syncing" : "offline");
    } catch (err) {
      console.warn("[Therustiva Notes] Profile load warning:", err);
    }

    if (gen !== sessionGeneration || activeUid !== uid) return;

    if (isOnline()) {
      let initialSyncSucceeded = false;
      try {
        initialSyncSucceeded = await flushCloudSync({ forceFetch: true, throwOnError: true });
      } catch {
        // Error UI already surfaced by flushCloudSync; do NOT fall back to starter notes as if empty.
        initialSyncSucceeded = false;
      }
      if (gen !== sessionGeneration || activeUid !== uid) return;

      if (initialSyncSucceeded && !remoteKnownDoc && wb.getState().notes.length === 0 && !wb.getState().hasUserEdits) {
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
    clearTimeout(deferredMergeTimer);
    deferredMergeTimer = null;
    pendingSnapshotRecheck = false;
    needsProfileRefreshOnOnline = false;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
    activeUser = null;
    activeProfile = null;
    activeUid = null;
    remoteKnownDoc = null;
    lastCloudChecksum = "";
    lastAppliedRemoteChecksum = "";
  }

  async function handleSignOut() {
    if (!deps?.firebaseMod?.auth || isSigningOut) return;
    const { auth } = deps.firebaseMod;
    const { signOut } = deps.firebaseAuthSdk;
    const { markSubdomainLoggedOut } = deps.ssoClientMod;
    const { clearSessionLoginMarker } = deps.profileMod;

    const uid = activeUid || auth.currentUser?.uid;
    isSigningOut = true;

    try {
      wb.flushLocalSave();
      if (uid && isOnline()) {
        await flushCloudSync().catch(() => {});
      }
      markSubdomainLoggedOut();
      await signOut(auth);
      clearSessionLoginMarker(uid);
      wb.setSessionHint(false);
      teardownAuthenticatedSession();
      wb.switchScope("guest", null, { resetHistory: true });
      updateCloudUi("local");
      wb.showNotice("Signed out of Infinite Board · Switched to local board");
    } catch (err) {
      console.warn("[Therustiva Notes] Sign-out error:", err);
      wb.showNotice("Could not complete sign out. Please try again.");
    } finally {
      isSigningOut = false;
    }
  }

  wb.registerAuthBridge({
    openAuthModal,
    signOut: handleSignOut,
    syncNow() {
      if (activeUid) {
        flushCloudSync({ forceFetch: true }).catch(() => {});
      }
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
    if (!deps) {
      ensureCloudBoot().catch(() => {});
      return;
    }
    if (activeUid) {
      if (needsProfileRefreshOnOnline && activeUser) {
        const uid = activeUid;
        const gen = sessionGeneration;
        deps.profileMod.ensureUserProfile(activeUser)
          .then((p) => {
            if (p && gen === sessionGeneration && activeUid === uid) {
              activeProfile = p;
              needsProfileRefreshOnOnline = false;
              updateCloudUi(cloudStatusStateGuess());
            }
          })
          .catch(() => {});
      }
      flushCloudSync({ forceFetch: true }).catch(() => {});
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
    } else if (document.visibilityState === "visible" && activeUid && isOnline() && !syncInFlight) {
      flushCloudSync({ forceFetch: true }).catch(() => {});
    }
  });

  window.addEventListener("pagehide", () => {
    wb.flushLocalSave();
    if (activeUid && isOnline() && (hasAnyDirty(wb.getDirtyFlags()) || cloudSyncTimer)) {
      flushCloudSync().catch(() => {});
    }
  });

  function ensureCloudBoot() {
    if (deps) return Promise.resolve(deps);
    if (cloudInitPromise) return cloudInitPromise;

    cloudInitPromise = loadSharedModules()
      .then(async (loaded) => {
        deps = loaded;
        const { auth, isConfigured, persistenceReady } = deps.firebaseMod;
        const { onAuthStateChanged } = deps.firebaseAuthSdk;
        const { attemptCrossSubdomainSso } = deps.ssoClientMod;

        if (!isConfigured || !auth) {
          wb.setSessionHint(false);
          wb.notifyAuthBootReady();
          updateCloudUi("local");
          return deps;
        }

        await persistenceReady;
        if (typeof auth.authStateReady === "function") {
          await auth.authStateReady();
        }

        let ssoAttemptedOnBoot = false;
        onAuthStateChanged(auth, async (user) => {
          const isInitialBootCallback = !ssoAttemptedOnBoot;
          ssoAttemptedOnBoot = true;

          if (!user) {
            if (isInitialBootCallback) {
              const ssoOk = await attemptCrossSubdomainSso(auth).catch(() => false);
              if (ssoOk) return;
            }

            if (isSigningOut) return;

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

        return deps;
      })
      .catch((err) => {
        cloudInitPromise = null;
        console.warn("[Therustiva Notes] Failed to load Firebase/auth modules:", err);
        wb.notifyAuthBootReady();
        updateCloudUi(
          "local",
          isOnline()
            ? "Unable to connect to cloud authentication right now. Working locally."
            : "Offline — working locally on this device."
        );
        return null;
      });

    return cloudInitPromise;
  }

  ensureCloudBoot();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initNotesCloud, { once: true });
} else {
  initNotesCloud();
}
