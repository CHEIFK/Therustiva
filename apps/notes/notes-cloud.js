import {
  buildCloudPayloadObject,
  buildSyncWatermark,
  clamp,
  computeBoardChecksum,
  createClientId,
  getWorkspaceLastModifiedMs,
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
const BACKUP_DB_NAME = "therustiva_notes_backups";
const BACKUP_STORE_NAME = "cloud_backups";
const GUEST_DEFERRED_SESSION_PREFIX = "therustiva_guest_transfer_deferred_";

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

function backupMetaKey(uid) {
  return `${SCOPE_KEY_PREFIX}${uid}:cloud_backup_meta`;
}

function backupFallbackKey(uid) {
  return `${SCOPE_KEY_PREFIX}${uid}:cloud_backup_data`;
}

function deferredGuestSessionKey(uid) {
  return `${GUEST_DEFERRED_SESSION_PREFIX}${uid}`;
}

function getDeferredGuestChecksum(uid) {
  if (!uid) return "";
  try {
    return sessionStorage.getItem(deferredGuestSessionKey(uid)) || "";
  } catch {
    return "";
  }
}

function setDeferredGuestChecksum(uid, checksum) {
  if (!uid || !checksum) return;
  try {
    sessionStorage.setItem(deferredGuestSessionKey(uid), checksum);
  } catch {
    // Ignore restricted sessionStorage errors.
  }
}

function clearDeferredGuestChecksum(uid) {
  if (!uid) return;
  try {
    sessionStorage.removeItem(deferredGuestSessionKey(uid));
  } catch {
    // Ignore restricted sessionStorage errors.
  }
}

function formatWorkspaceDate(ms) {
  const num = Number(ms);
  if (!Number.isFinite(num) || num <= 0) return "Unknown date";
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(num));
  } catch {
    return new Date(num).toLocaleString();
  }
}

function formatWorkspaceSummary(state) {
  const norm = normalizeWhiteboardState(state);
  const noteCount = norm.notes.length;
  const drawCount = norm.drawings.length;
  const parts = [
    `${noteCount} note${noteCount === 1 ? "" : "s"}`,
    `${drawCount} drawing${drawCount === 1 ? "" : "s"}`
  ];
  return parts.join(" · ");
}

function downloadWorkspaceJsonFile(state, filenamePrefix = "infinite-board-backup") {
  const date = new Date().toISOString().slice(0, 10);
  const cleanPrefix = String(filenamePrefix || "infinite-board-backup")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "infinite-board-backup";
  const payload = JSON.stringify(normalizeWhiteboardState(state), null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${cleanPrefix}-${date}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openBackupDb() {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("INDEXEDDB_UNAVAILABLE"));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(BACKUP_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BACKUP_STORE_NAME)) {
        db.createObjectStore(BACKUP_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("INDEXEDDB_OPEN_FAILED"));
  });
}

async function idbPutBackup(uid, record) {
  const idb = await openBackupDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = idb.transaction(BACKUP_STORE_NAME, "readwrite");
      tx.objectStore(BACKUP_STORE_NAME).put(record, uid);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("INDEXEDDB_WRITE_FAILED"));
      tx.onabort = () => reject(tx.error || new Error("INDEXEDDB_WRITE_ABORTED"));
    });
    const readBack = await new Promise((resolve, reject) => {
      const tx = idb.transaction(BACKUP_STORE_NAME, "readonly");
      const req = tx.objectStore(BACKUP_STORE_NAME).get(uid);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error("INDEXEDDB_VERIFY_FAILED"));
    });
    return readBack;
  } finally {
    idb.close();
  }
}

async function idbGetBackup(uid) {
  const idb = await openBackupDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = idb.transaction(BACKUP_STORE_NAME, "readonly");
      const req = tx.objectStore(BACKUP_STORE_NAME).get(uid);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error("INDEXEDDB_READ_FAILED"));
    });
  } finally {
    idb.close();
  }
}

async function saveRecoverableCloudBackup(uid, username, remoteLoaded) {
  if (!uid || !remoteLoaded?.state) {
    throw new Error("NO_CLOUD_DATA_TO_BACKUP");
  }
  const normalizedState = normalizeWhiteboardState(remoteLoaded.state);
  const checksum = remoteLoaded.meta?.checksum || computeBoardChecksum(normalizedState);
  const record = {
    version: 1,
    uid,
    username: username || "member",
    backedUpAt: Date.now(),
    updatedAtMs: remoteLoaded.updatedAtMs || getWorkspaceLastModifiedMs(normalizedState),
    checksum,
    state: normalizedState
  };

  let verifiedSaved = false;
  try {
    const readBack = await idbPutBackup(uid, record);
    if (readBack && readBack.uid === uid && readBack.checksum === checksum) {
      verifiedSaved = true;
      removeKey(backupFallbackKey(uid));
    }
  } catch {
    verifiedSaved = false;
  }

  if (!verifiedSaved) {
    if (writeJson(backupFallbackKey(uid), record)) {
      const readBackLocal = readJson(backupFallbackKey(uid), null);
      if (readBackLocal && readBackLocal.uid === uid && readBackLocal.checksum === checksum) {
        verifiedSaved = true;
      }
    }
  }

  if (!verifiedSaved) {
    throw new Error("BACKUP_VERIFICATION_FAILED");
  }

  writeJson(backupMetaKey(uid), {
    backedUpAt: record.backedUpAt,
    updatedAtMs: record.updatedAtMs,
    checksum: record.checksum,
    noteCount: normalizedState.notes.length,
    drawingCount: normalizedState.drawings.length,
    username: record.username
  });
  activeHasRecoverableBackupUid = uid;

  // Also download a portable JSON backup file for offline recovery.
  try {
    downloadWorkspaceJsonFile(normalizedState, `infinite-board-cloud-backup-${record.username}`);
  } catch {
    // Browser storage backup is already verified; ignore download blocker errors.
  }

  return record;
}

async function readRecoverableCloudBackup(uid) {
  if (!uid) return null;
  try {
    const fromIdb = await idbGetBackup(uid);
    if (fromIdb && fromIdb.uid === uid && fromIdb.state) {
      return fromIdb;
    }
  } catch {
    // Fallback to localStorage backup record.
  }
  const fromLocal = readJson(backupFallbackKey(uid), null);
  if (fromLocal && fromLocal.uid === uid && fromLocal.state) {
    return fromLocal;
  }
  return null;
}

let activeHasRecoverableBackupUid = null;

function hasRecoverableBackupMeta(uid) {
  if (!uid) return false;
  if (activeHasRecoverableBackupUid === uid) return true;
  const meta = readJson(backupMetaKey(uid), null);
  return Boolean(meta && typeof meta === "object" && meta.checksum);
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

  const transferDialog = document.getElementById("notes-transfer-dialog");
  const transferCloseBtn = document.getElementById("notes-transfer-close-btn");
  const transferEyebrow = document.getElementById("notes-transfer-eyebrow");
  const transferTitle = document.getElementById("notes-transfer-title");
  const transferSubtitle = document.getElementById("notes-transfer-subtitle");
  const transferSummary = document.getElementById("notes-transfer-summary");
  const transferGuestCard = document.getElementById("notes-transfer-guest-card");
  const transferGuestDate = document.getElementById("notes-transfer-guest-date");
  const transferGuestCounts = document.getElementById("notes-transfer-guest-counts");
  const transferCloudCard = document.getElementById("notes-transfer-cloud-card");
  const transferCloudLabel = document.getElementById("notes-transfer-cloud-label");
  const transferCloudDate = document.getElementById("notes-transfer-cloud-date");
  const transferCloudCounts = document.getElementById("notes-transfer-cloud-counts");
  const transferStatusEl = document.getElementById("notes-transfer-status");
  const transferViewEmpty = document.getElementById("notes-transfer-view-empty");
  const transferViewConflict = document.getElementById("notes-transfer-view-conflict");
  const transferViewConfirmReplace = document.getElementById("notes-transfer-view-confirm-replace");
  const transferViewConfirmDiscard = document.getElementById("notes-transfer-view-confirm-discard");
  const transferViewRestoreBackup = document.getElementById("notes-transfer-view-restore-backup");
  const transferSaveBtn = document.getElementById("notes-transfer-save-btn");
  const transferKeepLocalBtn = document.getElementById("notes-transfer-keep-local-btn");
  const transferDownloadBtn = document.getElementById("notes-transfer-download-btn");
  const transferReplaceBtn = document.getElementById("notes-transfer-replace-btn");
  const transferKeepCloudBtn = document.getElementById("notes-transfer-keep-cloud-btn");
  const transferCancelBtn = document.getElementById("notes-transfer-cancel-btn");
  const transferReplaceBackBtn = document.getElementById("notes-transfer-replace-back-btn");
  const transferReplaceConfirmBtn = document.getElementById("notes-transfer-replace-confirm-btn");
  const transferDiscardKeepBtn = document.getElementById("notes-transfer-discard-keep-btn");
  const transferDiscardConfirmBtn = document.getElementById("notes-transfer-discard-confirm-btn");
  const transferRestoreDesc = document.getElementById("notes-transfer-restore-desc");
  const transferRestoreCancelBtn = document.getElementById("notes-transfer-restore-cancel-btn");
  const transferRestoreConfirmBtn = document.getElementById("notes-transfer-restore-confirm-btn");

  let deps = null;
  let cloudInitPromise = null;
  let activeUser = null;
  let activeProfile = null;
  let activeUid = null;
  let unsubscribeSnapshot = null;
  let cloudSyncTimer = null;
  let deferredMergeTimer = null;
  let syncInFlight = null;
  let syncInFlightMeta = null;
  let pendingSnapshotRecheck = false;
  let needsProfileRefreshOnOnline = false;
  let isSigningOut = false;
  let remoteKnownDoc = null;
  let remoteLoadedSnapshot = null;
  let lastCloudChecksum = "";
  let lastAppliedRemoteChecksum = "";
  let lastSyncedAt = 0;
  let lastErrorNoticeAt = 0;
  let sessionGeneration = 0;
  let isAuthSubmitting = false;

  let transferModalState = {
    mode: null,
    view: null,
    uid: null,
    gen: 0,
    guestCandidate: null,
    remoteLoaded: null,
    backupRecord: null,
    busy: false
  };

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
        lastSyncedAt: 0,
        hasPendingGuestWorkspace: false,
        hasRecoverableBackup: false
      });
      return;
    }

    const username = resolveUsername(activeUser, activeProfile);
    const dirty = hasAnyDirty(wb.getDirtyFlags());
    const guestCandidate = wb.readGuestTransferCandidate();
    const hasPendingGuestWorkspace = Boolean(guestCandidate?.hasUserEdits);
    const hasRecoverableBackup = hasRecoverableBackupMeta(activeUid);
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
        ? "Offline — changes are saved locally in your account cache and queued to sync when reconnected."
        : "Offline — viewing your cached Infinite Board. Changes will sync when online.",
      error: "Cloud sync failed. Your edits are queued in your account cache; click Sync now to retry."
    };

    wb.setCloudSyncState({
      authenticated: true,
      username,
      state,
      label: labels[state] || "Saved",
      detail: customDetail || defaultDetails[state] || defaultDetails.saved,
      lastSyncedAt,
      hasPendingGuestWorkspace,
      hasRecoverableBackup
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

  async function readRemoteBoardFromMetaSnap(uid, metaSnap, { preferServer = false, strictServer = false } = {}) {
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
          if (strictServer) {
            return getDocFromServer(ref);
          }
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

    const docUpdatedAtMs =
      (typeof docData.updatedAt?.toMillis === "function" ? docData.updatedAt.toMillis() : 0) ||
      Number(docData.clientUpdatedAt) ||
      0;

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
      lastSaved: docUpdatedAtMs || Date.now()
    });

    const updatedAtMs = getWorkspaceLastModifiedMs(remoteState, docUpdatedAtMs);
    return { state: remoteState, meta, docData, updatedAtMs };
  }

  async function readCachedFirestoreBoard(uid) {
    if (!deps?.firebaseMod?.db || !uid) return null;
    try {
      const { getDoc } = deps.firestoreSdk;
      const snap = await getDoc(getMetaRef(uid));
      if (!snap.exists()) return null;
      return await readRemoteBoardFromMetaSnap(uid, snap, { preferServer: false });
    } catch {
      return null;
    }
  }

  async function verifyRemoteBoardSaved(uid, expectedChecksum) {
    const { getDocFromServer } = deps.firestoreSdk;
    const metaSnap = await getDocFromServer(getMetaRef(uid));
    if (!metaSnap.exists()) {
      throw new Error("CLOUD_VERIFICATION_FAILED");
    }
    const verified = await readRemoteBoardFromMetaSnap(uid, metaSnap, {
      preferServer: true,
      strictServer: true
    });
    if (
      !verified ||
      verified.meta?.checksum !== expectedChecksum ||
      computeBoardChecksum(verified.state) !== expectedChecksum
    ) {
      throw new Error("CLOUD_VERIFICATION_FAILED");
    }
    return verified;
  }

  async function writeBoardToFirestore(uid, localState, knownMetaDoc = null, { skipLiveSyncCheck = false } = {}) {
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

    if (!skipLiveSyncCheck) {
      const currentLiveChecksum = computeBoardChecksum(wb.getState());
      if (currentLiveChecksum === checksum) {
        wb.clearDirtyFlags();
      } else {
        scheduleCloudSync(CONTENT_SYNC_DEBOUNCE_MS);
      }
    }

    remoteKnownDoc = {
      appId: META_APP_ID,
      stateJson: metaStateJson,
      revision: nextMetaRev,
      clientUpdatedAt: now
    };
    remoteLoadedSnapshot = {
      state: norm,
      meta: metaBase,
      docData: remoteKnownDoc,
      updatedAtMs: getWorkspaceLastModifiedMs(norm, now)
    };
    return { docData: remoteKnownDoc, meta: metaBase, state: norm };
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

    const uid = activeUid;
    const gen = sessionGeneration;

    while (syncInFlight) {
      if (syncInFlightMeta?.uid === uid && syncInFlightMeta?.gen === gen) {
        return syncInFlight;
      }
      await syncInFlight.catch(() => {});
      if (gen !== sessionGeneration || activeUid !== uid) return false;
    }

    syncInFlightMeta = { uid, gen };
    syncInFlight = (async () => {
      clearTimeout(cloudSyncTimer);
      cloudSyncTimer = null;
      wb.flushLocalSave();

      const localState = wb.getState();
      const dirty = wb.getDirtyFlags();
      const localChecksum = computeBoardChecksum(localState);

      if (!forceFetch && !hasAnyDirty(dirty) && localChecksum === lastCloudChecksum) {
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
      remoteLoadedSnapshot = remoteLoaded || null;

      let workingLocal = localState;
      const workingDirty = { ...dirty };
      let totalConflicts = 0;

      if (remoteLoaded && !workingLocal.hasUserEdits && !hasAnyDirty(workingDirty)) {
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
          dirtyFlags: workingDirty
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
      } else if (!workingLocal.hasUserEdits && !workingDirty.notes && !workingDirty.drawings && !workingDirty.board) {
        // Keep new/empty account completely clean; do not create a cloud doc just for camera panning.
        if (workingDirty.camera) wb.clearDirtyFlags();
        updateCloudUi("saved", "Signed in. Your board is empty; any changes you make will sync across devices.");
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
      syncInFlightMeta = null;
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
            remoteLoadedSnapshot = null;
            const d = wb.getDirtyFlags();
            if (d.notes || d.drawings || d.board) {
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
        if (parsedMeta.checksum === currentChecksum) {
          if (!hasAnyDirty(wb.getDirtyFlags())) {
            lastCloudChecksum = parsedMeta.checksum;
            lastAppliedRemoteChecksum = parsedMeta.checksum;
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
          remoteLoadedSnapshot = loaded;
          lastAppliedRemoteChecksum = loaded.meta.checksum;
          if (transferDialog?.open && transferModalState.mode === "conflict" && !transferModalState.busy) {
            transferModalState.remoteLoaded = loaded;
            populateCloudSummary(loaded, resolveUsername(activeUser, activeProfile));
          }

          const currentDirty = wb.getDirtyFlags();
          const mergeResult = mergeWhiteboardStates({
            localState: wb.getState(),
            remoteState: loaded.state,
            syncWatermark: readJson(watermarkKey(uid), null),
            dirtyFlags: currentDirty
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

  function setTransferStatus(message = "", tone = "neutral") {
    if (!transferStatusEl) return;
    transferStatusEl.textContent = message;
    transferStatusEl.dataset.tone = tone;
  }

  function setTransferDialogBusy(busy, activeButton = null, busyLabel = "Please wait…") {
    transferModalState.busy = Boolean(busy);
    if (!transferDialog) return;
    transferDialog.querySelectorAll("button").forEach((btn) => {
      if (!btn.dataset.idleHtml) {
        btn.dataset.idleHtml = btn.innerHTML;
      }
      btn.disabled = Boolean(busy);
      if (busy && activeButton && btn === activeButton) {
        btn.textContent = busyLabel;
      } else if (!busy && btn.dataset.idleHtml) {
        btn.innerHTML = btn.dataset.idleHtml;
      }
    });
  }

  function setTransferView(viewName) {
    transferModalState.view = viewName;
    if (transferViewEmpty) transferViewEmpty.hidden = viewName !== "empty";
    if (transferViewConflict) transferViewConflict.hidden = viewName !== "conflict";
    if (transferViewConfirmReplace) transferViewConfirmReplace.hidden = viewName !== "confirm-replace";
    if (transferViewConfirmDiscard) transferViewConfirmDiscard.hidden = viewName !== "confirm-discard";
    if (transferViewRestoreBackup) transferViewRestoreBackup.hidden = viewName !== "restore-backup";

    const focusTargets = {
      empty: transferKeepLocalBtn,
      conflict: transferCancelBtn,
      "confirm-replace": transferReplaceBackBtn,
      "confirm-discard": transferDiscardKeepBtn,
      "restore-backup": transferRestoreCancelBtn
    };
    const target = focusTargets[viewName];
    if (target) {
      requestAnimationFrame(() => target.focus());
    }
  }

  function closeTransferDialog() {
    if (!transferDialog) return;
    setTransferDialogBusy(false);
    setTransferStatus("", "neutral");
    transferModalState = {
      mode: null,
      view: null,
      uid: null,
      gen: 0,
      guestCandidate: null,
      remoteLoaded: null,
      backupRecord: null,
      busy: false
    };
    if (transferDialog.open) {
      transferDialog.close();
    }
  }

  function populateGuestSummary(guestCandidate) {
    const guestTs = getWorkspaceLastModifiedMs(guestCandidate.state);
    if (transferGuestDate) {
      transferGuestDate.textContent = formatWorkspaceDate(guestTs);
    }
    if (transferGuestCounts) {
      transferGuestCounts.textContent = formatWorkspaceSummary(guestCandidate.state);
    }
  }

  function populateCloudSummary(remoteLoaded, username) {
    if (transferCloudLabel) {
      transferCloudLabel.textContent = username
        ? `Cloud workspace (@${username})`
        : "Existing cloud workspace";
    }
    if (transferCloudDate) {
      transferCloudDate.textContent = formatWorkspaceDate(remoteLoaded?.updatedAtMs || 0);
    }
    if (transferCloudCounts) {
      transferCloudCounts.textContent = remoteLoaded?.state
        ? formatWorkspaceSummary(remoteLoaded.state)
        : "";
    }
  }

  function openEmptyCloudTransferDialog(uid, gen, guestCandidate) {
    if (!transferDialog || !activeUser || activeUid !== uid || gen !== sessionGeneration) return;
    const username = resolveUsername(activeUser, activeProfile);
    setTransferDialogBusy(false);
    setTransferStatus("", "neutral");

    transferModalState = {
      mode: "empty",
      view: "empty",
      uid,
      gen,
      guestCandidate,
      remoteLoaded: null,
      backupRecord: null,
      busy: false
    };

    if (transferEyebrow) transferEyebrow.textContent = `Account @${username}`;
    if (transferTitle) {
      transferTitle.textContent = "Would you like to save your guest workspace to your account?";
    }
    if (transferSubtitle) {
      transferSubtitle.textContent =
        "You have notes or drawings saved in guest mode on this browser, and your cloud account does not have an Infinite Board yet.";
    }
    if (transferSummary) transferSummary.hidden = false;
    if (transferGuestCard) transferGuestCard.hidden = false;
    if (transferCloudCard) transferCloudCard.hidden = true;
    populateGuestSummary(guestCandidate);
    setTransferView("empty");

    if (authDialog?.open) authDialog.close();
    if (!transferDialog.open) {
      transferDialog.showModal();
    }
  }

  function openConflictResolutionDialog(uid, gen, guestCandidate, remoteLoaded) {
    if (!transferDialog || !activeUser || activeUid !== uid || gen !== sessionGeneration) return;
    const username = resolveUsername(activeUser, activeProfile);
    setTransferDialogBusy(false);
    setTransferStatus("", "neutral");

    transferModalState = {
      mode: "conflict",
      view: "conflict",
      uid,
      gen,
      guestCandidate,
      remoteLoaded,
      backupRecord: null,
      busy: false
    };

    if (transferEyebrow) transferEyebrow.textContent = `Account @${username}`;
    if (transferTitle) {
      transferTitle.textContent = "Your account already has an Infinite Board";
    }
    if (transferSubtitle) {
      transferSubtitle.textContent =
        "Choose how to handle your local guest workspace. Replacing the cloud workspace will overwrite your existing cloud board (a recoverable backup will be created first). Workspaces are never merged automatically.";
    }
    if (transferSummary) transferSummary.hidden = false;
    if (transferGuestCard) transferGuestCard.hidden = false;
    if (transferCloudCard) transferCloudCard.hidden = false;
    populateGuestSummary(guestCandidate);
    populateCloudSummary(remoteLoaded, username);
    setTransferView("conflict");

    if (authDialog?.open) authDialog.close();
    if (!transferDialog.open) {
      transferDialog.showModal();
    }
  }

  async function openRestoreCloudBackupDialog() {
    if (!transferDialog || !activeUid || !activeUser) return;
    const uid = activeUid;
    const gen = sessionGeneration;
    const username = resolveUsername(activeUser, activeProfile);
    const backup = await readRecoverableCloudBackup(uid);

    if (gen !== sessionGeneration || activeUid !== uid) return;
    if (!backup || !backup.state) {
      removeKey(backupMetaKey(uid));
      if (activeHasRecoverableBackupUid === uid) activeHasRecoverableBackupUid = null;
      updateCloudUi(cloudStatusStateGuess());
      wb.showNotice("No recoverable cloud backup was found in this browser.");
      return;
    }

    setTransferDialogBusy(false);
    setTransferStatus("", "neutral");

    transferModalState = {
      mode: "restore-backup",
      view: "restore-backup",
      uid,
      gen,
      guestCandidate: null,
      remoteLoaded: remoteLoadedSnapshot,
      backupRecord: backup,
      busy: false
    };

    if (transferEyebrow) transferEyebrow.textContent = `Account @${username}`;
    if (transferTitle) transferTitle.textContent = "Restore backed-up cloud workspace";
    if (transferSubtitle) {
      transferSubtitle.textContent =
        "Restore the cloud board backup that was saved before your previous replacement.";
    }
    if (transferSummary) transferSummary.hidden = true;
    if (transferRestoreDesc) {
      const backupDate = formatWorkspaceDate(backup.backedUpAt || backup.updatedAtMs);
      const summary = formatWorkspaceSummary(backup.state);
      transferRestoreDesc.textContent =
        `Backup saved on ${backupDate} (${summary}). Restoring will replace your current cloud board for @${username}.`;
    }
    setTransferView("restore-backup");

    if (authDialog?.open) authDialog.close();
    if (!transferDialog.open) {
      transferDialog.showModal();
    }
  }

  function handleDeferGuestDecision(noticeText = "") {
    if (transferModalState.busy) return;
    const { uid, gen, guestCandidate } = transferModalState;
    if (uid && uid === activeUid && gen === sessionGeneration && guestCandidate?.state) {
      setDeferredGuestChecksum(uid, computeBoardChecksum(guestCandidate.state));
    }
    closeTransferDialog();
    updateCloudUi(cloudStatusStateGuess());
    if (noticeText) {
      wb.showNotice(noticeText);
    }
  }

  async function maybePromptGuestTransfer({ forcePrompt = false } = {}) {
    if (!activeUid || !activeUser || !deps?.firebaseMod?.db) return;
    const uid = activeUid;
    const gen = sessionGeneration;
    const guestCandidate = wb.readGuestTransferCandidate();

    if (!guestCandidate || !guestCandidate.hasUserEdits) {
      updateCloudUi(cloudStatusStateGuess());
      return;
    }

    if (!isOnline()) {
      updateCloudUi(cloudStatusStateGuess());
      if (forcePrompt) {
        wb.showNotice("Reconnect to the internet to review or transfer your guest workspace.");
      }
      return;
    }

    const guestChecksum = computeBoardChecksum(guestCandidate.state);
    if (!forcePrompt && getDeferredGuestChecksum(uid) === guestChecksum) {
      updateCloudUi(cloudStatusStateGuess());
      return;
    }

    try {
      const { getDocFromServer } = deps.firestoreSdk;
      const metaSnap = await getDocFromServer(getMetaRef(uid));
      if (gen !== sessionGeneration || activeUid !== uid) return;

      if (!metaSnap.exists()) {
        remoteKnownDoc = null;
        remoteLoadedSnapshot = null;
        openEmptyCloudTransferDialog(uid, gen, guestCandidate);
        return;
      }

      const remoteLoaded = await readRemoteBoardFromMetaSnap(uid, metaSnap, {
        preferServer: true,
        strictServer: true
      });
      if (gen !== sessionGeneration || activeUid !== uid) return;

      remoteKnownDoc = remoteLoaded?.docData || metaSnap.data();
      remoteLoadedSnapshot = remoteLoaded;
      openConflictResolutionDialog(uid, gen, guestCandidate, remoteLoaded);
    } catch (err) {
      if (gen !== sessionGeneration || activeUid !== uid) return;
      if (forcePrompt) {
        wb.showNotice(
          isOfflineError(err)
            ? "You are offline. Reconnect to transfer your guest workspace."
            : formatSyncErrorMessage(err)
        );
      }
    }
  }

  async function runSaveGuestToEmptyCloud() {
    if (transferModalState.busy) return;
    const { uid, gen } = transferModalState;
    if (!uid || uid !== activeUid || gen !== sessionGeneration) {
      closeTransferDialog();
      return;
    }

    const liveGuest = wb.readGuestTransferCandidate();
    if (!liveGuest || !liveGuest.hasUserEdits) {
      closeTransferDialog();
      updateCloudUi(cloudStatusStateGuess());
      wb.showNotice("No local guest workspace was found to transfer.");
      return;
    }

    if (!isOnline()) {
      setTransferStatus("You are offline. Reconnect to save your guest workspace to your account.", "error");
      return;
    }

    const guestSnapshot = normalizeWhiteboardState(liveGuest.state);
    const expectedChecksum = computeBoardChecksum(guestSnapshot);
    const username = resolveUsername(activeUser, activeProfile);

    setTransferDialogBusy(true, transferSaveBtn, "Saving to cloud…");
    setTransferStatus("Checking account status and uploading workspace…", "neutral");

    try {
      const { getDocFromServer } = deps.firestoreSdk;
      const metaSnap = await getDocFromServer(getMetaRef(uid));
      if (gen !== sessionGeneration || activeUid !== uid) return;

      // Safety check: if a cloud board was created concurrently, switch to conflict resolution instead of overwriting.
      if (metaSnap.exists()) {
        const latestRemote = await readRemoteBoardFromMetaSnap(uid, metaSnap, {
          preferServer: true,
          strictServer: true
        });
        if (gen !== sessionGeneration || activeUid !== uid) return;
        remoteKnownDoc = latestRemote?.docData || metaSnap.data();
        remoteLoadedSnapshot = latestRemote;
        setTransferDialogBusy(false);
        openConflictResolutionDialog(uid, gen, liveGuest, latestRemote);
        setTransferStatus(
          "An existing cloud workspace was detected on your account. Please choose how to resolve the conflict.",
          "error"
        );
        return;
      }

      await writeBoardToFirestore(uid, guestSnapshot, null, { skipLiveSyncCheck: true });
      if (gen !== sessionGeneration || activeUid !== uid) return;

      const verified = await verifyRemoteBoardSaved(uid, expectedChecksum);
      if (gen !== sessionGeneration || activeUid !== uid) return;

      remoteKnownDoc = verified.docData;
      remoteLoadedSnapshot = verified;
      lastCloudChecksum = expectedChecksum;
      lastAppliedRemoteChecksum = expectedChecksum;
      lastSyncedAt = Date.now();
      writeJson(watermarkKey(uid), buildSyncWatermark(verified.state));

      wb.switchScope(uid, verified.state, {
        resetHistory: true,
        dirty: { notes: false, drawings: false, board: false, camera: false }
      });
      wb.clearGuestWorkspace();
      clearDeferredGuestChecksum(uid);
      closeTransferDialog();
      updateCloudUi("saved");
      wb.showNotice(`Guest workspace saved to @${username}`);
    } catch (err) {
      if (gen !== sessionGeneration || activeUid !== uid) return;
      setTransferDialogBusy(false);
      setTransferStatus(
        isOfflineError(err)
          ? "Connection lost during upload. Your guest workspace is safely preserved locally; try again when online."
          : `${formatSyncErrorMessage(err)} Your guest workspace remains untouched locally.`,
        "error"
      );
    }
  }

  async function runReplaceCloudWithGuest() {
    if (transferModalState.busy) return;
    const { uid, gen } = transferModalState;
    if (!uid || uid !== activeUid || gen !== sessionGeneration) {
      closeTransferDialog();
      return;
    }

    const liveGuest = wb.readGuestTransferCandidate();
    if (!liveGuest || !liveGuest.hasUserEdits) {
      closeTransferDialog();
      updateCloudUi(cloudStatusStateGuess());
      wb.showNotice("No local guest workspace was found. Your cloud workspace was not changed.");
      return;
    }

    if (!isOnline()) {
      setTransferStatus("You are offline. Reconnect to back up and replace your cloud workspace.", "error");
      return;
    }

    const guestSnapshot = normalizeWhiteboardState(liveGuest.state);
    const expectedChecksum = computeBoardChecksum(guestSnapshot);
    const username = resolveUsername(activeUser, activeProfile);

    setTransferDialogBusy(true, transferReplaceConfirmBtn, "Creating backup & replacing…");
    setTransferStatus("Creating recoverable backup of your existing cloud workspace…", "neutral");

    try {
      const { getDocFromServer } = deps.firestoreSdk;
      const metaSnap = await getDocFromServer(getMetaRef(uid));
      if (gen !== sessionGeneration || activeUid !== uid) return;

      let latestRemote = transferModalState.remoteLoaded;
      if (metaSnap.exists()) {
        latestRemote = await readRemoteBoardFromMetaSnap(uid, metaSnap, {
          preferServer: true,
          strictServer: true
        });
      }
      if (gen !== sessionGeneration || activeUid !== uid) return;

      if (latestRemote?.state) {
        await saveRecoverableCloudBackup(uid, username, latestRemote);
        if (gen !== sessionGeneration || activeUid !== uid) return;
      }

      setTransferStatus("Uploading guest workspace to your account and verifying…", "neutral");
      await writeBoardToFirestore(uid, guestSnapshot, latestRemote?.docData || null, {
        skipLiveSyncCheck: true
      });
      if (gen !== sessionGeneration || activeUid !== uid) return;

      const verified = await verifyRemoteBoardSaved(uid, expectedChecksum);
      if (gen !== sessionGeneration || activeUid !== uid) return;

      remoteKnownDoc = verified.docData;
      remoteLoadedSnapshot = verified;
      lastCloudChecksum = expectedChecksum;
      lastAppliedRemoteChecksum = expectedChecksum;
      lastSyncedAt = Date.now();
      writeJson(watermarkKey(uid), buildSyncWatermark(verified.state));

      wb.switchScope(uid, verified.state, {
        resetHistory: true,
        dirty: { notes: false, drawings: false, board: false, camera: false }
      });
      wb.clearGuestWorkspace();
      clearDeferredGuestChecksum(uid);
      closeTransferDialog();
      updateCloudUi("saved");
      wb.showNotice(`Replaced cloud board with guest workspace · Backup saved for @${username}`);
    } catch (err) {
      if (gen !== sessionGeneration || activeUid !== uid) return;
      setTransferDialogBusy(false);
      const errMsg = err?.message === "BACKUP_VERIFICATION_FAILED"
        ? "Could not verify the backup of your existing cloud board. Replacement aborted; both workspaces are untouched."
        : isOfflineError(err)
          ? "Connection lost while replacing the cloud workspace. Your guest workspace is preserved locally."
          : `${formatSyncErrorMessage(err)} Your guest workspace is preserved locally.`;
      setTransferStatus(errMsg, "error");
    }
  }

  async function runDiscardGuestKeepCloud() {
    if (transferModalState.busy) return;
    const { uid, gen, remoteLoaded } = transferModalState;
    if (!uid || uid !== activeUid || gen !== sessionGeneration) {
      closeTransferDialog();
      return;
    }

    setTransferDialogBusy(true, transferDiscardConfirmBtn, "Applying…");
    try {
      let cloudData = remoteLoaded || remoteLoadedSnapshot;
      if (!cloudData && isOnline()) {
        const { getDocFromServer } = deps.firestoreSdk;
        const snap = await getDocFromServer(getMetaRef(uid));
        if (gen !== sessionGeneration || activeUid !== uid) return;
        if (snap.exists()) {
          cloudData = await readRemoteBoardFromMetaSnap(uid, snap, { preferServer: true });
        }
      }
      if (gen !== sessionGeneration || activeUid !== uid) return;

      if (cloudData?.state) {
        remoteKnownDoc = cloudData.docData;
        remoteLoadedSnapshot = cloudData;
        lastCloudChecksum = cloudData.meta.checksum;
        lastAppliedRemoteChecksum = cloudData.meta.checksum;
        writeJson(watermarkKey(uid), buildSyncWatermark(cloudData.state));
        wb.switchScope(uid, cloudData.state, {
          resetHistory: true,
          dirty: { notes: false, drawings: false, board: false, camera: false }
        });
      }

      wb.clearGuestWorkspace();
      clearDeferredGuestChecksum(uid);
      closeTransferDialog();
      updateCloudUi(cloudStatusStateGuess());
      wb.showNotice("Kept cloud workspace · Local guest workspace discarded");
    } catch (err) {
      if (gen !== sessionGeneration || activeUid !== uid) return;
      setTransferDialogBusy(false);
      setTransferStatus(formatSyncErrorMessage(err), "error");
    }
  }

  async function runRestoreCloudBackup() {
    if (transferModalState.busy) return;
    const { uid, gen, backupRecord } = transferModalState;
    if (!uid || uid !== activeUid || gen !== sessionGeneration || !backupRecord?.state) {
      closeTransferDialog();
      return;
    }

    if (!isOnline()) {
      setTransferStatus("You are offline. Reconnect to restore your backed-up cloud workspace.", "error");
      return;
    }

    const restoreState = normalizeWhiteboardState({ ...backupRecord.state, hasUserEdits: true });
    const expectedChecksum = computeBoardChecksum(restoreState);

    setTransferDialogBusy(true, transferRestoreConfirmBtn, "Restoring backup…");
    setTransferStatus("Uploading cloud backup and verifying…", "neutral");

    try {
      const { getDocFromServer } = deps.firestoreSdk;
      const metaSnap = await getDocFromServer(getMetaRef(uid));
      if (gen !== sessionGeneration || activeUid !== uid) return;
      const currentMetaDoc = metaSnap.exists() ? metaSnap.data() : null;

      await writeBoardToFirestore(uid, restoreState, currentMetaDoc, { skipLiveSyncCheck: true });
      if (gen !== sessionGeneration || activeUid !== uid) return;

      const verified = await verifyRemoteBoardSaved(uid, expectedChecksum);
      if (gen !== sessionGeneration || activeUid !== uid) return;

      remoteKnownDoc = verified.docData;
      remoteLoadedSnapshot = verified;
      lastCloudChecksum = expectedChecksum;
      lastAppliedRemoteChecksum = expectedChecksum;
      lastSyncedAt = Date.now();
      writeJson(watermarkKey(uid), buildSyncWatermark(verified.state));

      wb.switchScope(uid, verified.state, {
        resetHistory: true,
        dirty: { notes: false, drawings: false, board: false, camera: false }
      });
      closeTransferDialog();
      updateCloudUi("saved");
      wb.showNotice("Restored previous cloud workspace backup");
    } catch (err) {
      if (gen !== sessionGeneration || activeUid !== uid) return;
      setTransferDialogBusy(false);
      setTransferStatus(formatSyncErrorMessage(err), "error");
    }
  }

  transferDialog?.addEventListener("cancel", (event) => {
    if (transferModalState.busy) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    handleDeferGuestDecision("Kept guest workspace locally");
  });

  transferDialog?.addEventListener("close", () => {
    transferDialog.returnValue = "";
  });

  transferCloseBtn?.addEventListener("click", () => {
    handleDeferGuestDecision("Kept guest workspace locally");
  });

  transferSaveBtn?.addEventListener("click", () => {
    runSaveGuestToEmptyCloud();
  });

  transferKeepLocalBtn?.addEventListener("click", () => {
    handleDeferGuestDecision("Guest workspace kept locally in this browser");
  });

  transferDownloadBtn?.addEventListener("click", async () => {
    if (transferModalState.busy) return;
    const { uid, gen } = transferModalState;
    const username = resolveUsername(activeUser, activeProfile);

    try {
      let cloudData = transferModalState.remoteLoaded;
      if (!cloudData && uid && isOnline()) {
        setTransferDialogBusy(true, transferDownloadBtn, "Preparing download…");
        const { getDocFromServer } = deps.firestoreSdk;
        const snap = await getDocFromServer(getMetaRef(uid));
        if (gen !== sessionGeneration || activeUid !== uid) return;
        if (snap.exists()) {
          cloudData = await readRemoteBoardFromMetaSnap(uid, snap, {
            preferServer: true,
            strictServer: true
          });
          transferModalState.remoteLoaded = cloudData;
        }
        setTransferDialogBusy(false);
      }
      if (!cloudData?.state) {
        setTransferStatus("Could not load cloud workspace data for download.", "error");
        return;
      }
      downloadWorkspaceJsonFile(cloudData.state, `infinite-board-cloud-backup-${username}`);
      setTransferStatus("Existing cloud workspace downloaded (.json). You can now choose how to proceed.", "success");
    } catch (err) {
      setTransferDialogBusy(false);
      setTransferStatus(formatSyncErrorMessage(err), "error");
    }
  });

  transferReplaceBtn?.addEventListener("click", () => {
    if (transferModalState.busy) return;
    setTransferStatus("", "neutral");
    setTransferView("confirm-replace");
  });

  transferReplaceBackBtn?.addEventListener("click", () => {
    if (transferModalState.busy) return;
    setTransferStatus("", "neutral");
    setTransferView("conflict");
  });

  transferReplaceConfirmBtn?.addEventListener("click", () => {
    runReplaceCloudWithGuest();
  });

  transferKeepCloudBtn?.addEventListener("click", () => {
    if (transferModalState.busy) return;
    setTransferStatus("", "neutral");
    setTransferView("confirm-discard");
  });

  transferDiscardKeepBtn?.addEventListener("click", () => {
    handleDeferGuestDecision("Cloud workspace loaded · Guest workspace kept locally");
  });

  transferDiscardConfirmBtn?.addEventListener("click", () => {
    runDiscardGuestKeepCloud();
  });

  transferCancelBtn?.addEventListener("click", () => {
    handleDeferGuestDecision("Kept guest workspace locally · Decide later via Account menu");
  });

  transferRestoreCancelBtn?.addEventListener("click", () => {
    if (transferModalState.busy) return;
    closeTransferDialog();
  });

  transferRestoreConfirmBtn?.addEventListener("click", () => {
    runRestoreCloudBackup();
  });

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
    remoteLoadedSnapshot = null;
    lastCloudChecksum = "";
    lastAppliedRemoteChecksum = "";
    lastSyncedAt = 0;
    pendingSnapshotRecheck = false;

    wb.setSessionHint(true);
    updateCloudUi(isOnline() ? "syncing" : "offline");

    // Leave local guest workspace completely untouched during sign-in; load this UID's cache or clean board.
    wb.switchScope(uid, null, { resetHistory: true });

    if (!isOnline()) {
      const localDirty = wb.getDirtyFlags();
      if (!hasAnyDirty(localDirty)) {
        const cachedCloud = await readCachedFirestoreBoard(uid);
        if (gen !== sessionGeneration || activeUid !== uid) return;
        if (cachedCloud?.state) {
          remoteKnownDoc = cachedCloud.docData;
          remoteLoadedSnapshot = cachedCloud;
          wb.switchScope(uid, cachedCloud.state, {
            resetHistory: true,
            dirty: { notes: false, drawings: false, board: false, camera: false }
          });
        }
      }
      wb.notifyAuthBootReady();
    }

    try {
      const profile = await loadProfileSafely(user, gen, uid);
      if (gen !== sessionGeneration || activeUid !== uid) return;
      if (profile) activeProfile = profile;
      updateCloudUi(isOnline() ? "syncing" : "offline");
    } catch (err) {
      console.warn("[Therustiva Notes] Profile load warning:", err);
    }

    if (gen !== sessionGeneration || activeUid !== uid) return;

    let initialSyncSucceeded = false;
    if (isOnline()) {
      try {
        initialSyncSucceeded = await flushCloudSync({ forceFetch: true, throwOnError: true });
      } catch (err) {
        if (gen !== sessionGeneration || activeUid !== uid) return;
        if (isOfflineError(err) && !hasAnyDirty(wb.getDirtyFlags())) {
          const cachedCloud = await readCachedFirestoreBoard(uid);
          if (gen !== sessionGeneration || activeUid !== uid) return;
          if (cachedCloud?.state) {
            remoteKnownDoc = cachedCloud.docData;
            remoteLoadedSnapshot = cachedCloud;
            wb.switchScope(uid, cachedCloud.state, {
              resetHistory: true,
              dirty: { notes: false, drawings: false, board: false, camera: false }
            });
          }
        }
        initialSyncSucceeded = false;
      }
      if (gen !== sessionGeneration || activeUid !== uid) return;
      wb.notifyAuthBootReady();
    }

    if (gen !== sessionGeneration || activeUid !== uid) return;

    attachRealtimeListener(uid, gen);
    readRecoverableCloudBackup(uid)
      .then((backup) => {
        if (gen !== sessionGeneration || activeUid !== uid) return;
        activeHasRecoverableBackupUid = backup?.state ? uid : null;
        updateCloudUi(cloudStatusStateGuess());
      })
      .catch(() => {});
    updateCloudUi(cloudStatusStateGuess());

    if (initialSyncSucceeded) {
      await maybePromptGuestTransfer({ forcePrompt: false });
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
    closeTransferDialog();
    activeHasRecoverableBackupUid = null;
    activeUser = null;
    activeProfile = null;
    activeUid = null;
    remoteKnownDoc = null;
    remoteLoadedSnapshot = null;
    lastCloudChecksum = "";
    lastAppliedRemoteChecksum = "";
    lastSyncedAt = 0;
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
      let syncedAll = false;
      if (uid && isOnline()) {
        syncedAll = await flushCloudSync().catch(() => false);
      }
      const remainingDirty = hasAnyDirty(wb.getDirtyFlags());
      markSubdomainLoggedOut();
      await signOut(auth);
      clearSessionLoginMarker(uid);
      wb.setSessionHint(false);
      if (uid && (!remainingDirty || syncedAll)) {
        wb.clearUidWorkspaceCache(uid);
      }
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
    },
    reviewGuestWorkspace() {
      if (activeUid) {
        maybePromptGuestTransfer({ forcePrompt: true }).catch(() => {});
      }
    },
    restoreCloudBackup() {
      if (activeUid) {
        openRestoreCloudBackupDialog().catch(() => {});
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
      flushCloudSync({ forceFetch: true })
        .then((ok) => {
          if (ok && activeUid && !transferDialog?.open) {
            maybePromptGuestTransfer({ forcePrompt: false }).catch(() => {});
          }
        })
        .catch(() => {});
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

            const prevUid = activeUid;
            const wasAuthenticated = Boolean(prevUid);
            const prevDirty = wasAuthenticated ? hasAnyDirty(wb.getDirtyFlags()) : false;
            teardownAuthenticatedSession();
            wb.setSessionHint(false);
            if (wasAuthenticated) {
              if (prevUid && !prevDirty) {
                wb.clearUidWorkspaceCache(prevUid);
              }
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
