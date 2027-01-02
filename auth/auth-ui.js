import {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { auth, isConfigured, persistenceReady } from "./firebase.js";
import {
  normalizeUsername,
  validateUsername,
  validatePassword,
  toSyntheticEmail,
  extractUsernameFromEmail,
  friendlyAuthError
} from "./auth-helpers.js";
import {
  ensureUserProfile,
  getUserProfile,
  clearSessionLoginMarker
} from "./firestore-profile.js";
import {
  flushDirtyNotes,
  migrateGuestDataToUid,
  setActiveSyncUser
} from "../sync/sync-engine.js";
import {
  attemptCrossSubdomainSso,
  establishSsoSession,
  markSubdomainLoggedOut
} from "./sso-client.js";

const CONFIG_NOTICE =
  "Firebase Web App credentials for project therustiva have not been added to auth/firebase-config.js yet.";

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

function formatFirestoreDate(value) {
  if (!value) return "Just now";
  const date = typeof value.toDate === "function" ? value.toDate() : new Date(value);
  if (Number.isNaN(date.getTime())) return "Just now";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function createLiveAnnouncer() {
  const el = document.createElement("div");
  el.setAttribute("aria-live", "polite");
  el.className = "visually-hidden";
  document.body.append(el);

  let timer;
  let lastField = null;

  const announce = (field, message) => {
    if (!message) return;
    const labelText = field.labels?.[0]?.textContent?.trim() || "";
    const prefix = labelText ? `${labelText}: ` : "";
    clearTimeout(timer);
    el.textContent = "";
    lastField = field;
    timer = setTimeout(() => {
      el.textContent = `${prefix}${message}`;
    }, 500);
  };

  const clear = (field) => {
    if (lastField && field && lastField !== field) return;
    clearTimeout(timer);
    el.textContent = "";
  };

  return { announce, clear };
}

function setFieldError(input, message) {
  const field = input.closest(".auth-field");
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
  if (input.name === "username") {
    const result = validateUsername(input.value);
    return result.valid ? "" : result.error;
  }
  if (input.name === "password") {
    const result = validatePassword(input.value, { isRegistration });
    return result.valid ? "" : result.error;
  }
  return "";
}

function setStatus(statusEl, message, tone = "neutral") {
  if (!statusEl) return;
  statusEl.textContent = message || "";
  statusEl.dataset.tone = tone;
}

function setSubmitBusy(button, busy, idleLabel) {
  if (!button) return;
  const labelEl = button.querySelector(".auth-btn-label");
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
  root.querySelectorAll(".auth-pw-toggle").forEach((btn) => {
    const input = btn.previousElementSibling;
    if (input && input.tagName === "INPUT") {
      input.type = "password";
    }
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("aria-label", "Show password");
    btn.textContent = "Show";
  });
}

document.addEventListener("DOMContentLoaded", () => {
  const openAuthBtn = document.getElementById("nav-auth-btn");
  const openAccountBtn = document.getElementById("nav-account-btn");
  const accountUsernameNavEl = document.getElementById("nav-account-username");

  const authDialog = document.getElementById("auth-dialog");
  const authCloseBtn = document.getElementById("auth-close-btn");
  const authTitle = document.getElementById("auth-dialog-title");
  const authSubtitle = document.getElementById("auth-dialog-subtitle");

  const tabSignin = document.getElementById("tab-signin");
  const tabRegister = document.getElementById("tab-register");
  const panelSignin = document.getElementById("panel-signin");
  const panelRegister = document.getElementById("panel-register");

  const signinForm = document.getElementById("signin-form");
  const registerForm = document.getElementById("register-form");
  const signinStatus = document.getElementById("signin-status");
  const registerStatus = document.getElementById("register-status");

  const accountDialog = document.getElementById("account-dialog");
  const accountCloseBtn = document.getElementById("account-close-btn");
  const accountHeadingUsername = document.getElementById("account-heading-username");
  const accountMetaUsername = document.getElementById("account-meta-username");
  const accountMetaRole = document.getElementById("account-meta-role");
  const accountMetaCreated = document.getElementById("account-meta-created");
  const accountMetaLogin = document.getElementById("account-meta-login");
  const accountStatus = document.getElementById("account-status");
  const logoutBtn = document.getElementById("auth-logout-btn");

  if (!authDialog || !accountDialog || !signinForm || !registerForm) return;

  const announcer = createLiveAnnouncer();
  const interactedFields = new WeakSet();
  let currentUser = null;
  let currentProfile = null;
  let isSubmitting = false;

  setupDialogLightDismiss(authDialog);
  setupDialogLightDismiss(accountDialog);

  function clearFormState(form, statusEl) {
    form.reset();
    form.querySelectorAll("input").forEach((input) => {
      interactedFields.delete(input);
      setFieldError(input, "");
    });
    setStatus(statusEl, "", "neutral");
    resetPasswordToggles(form);
    announcer.clear();
  }

  function switchTab(mode, { focusInput = false } = {}) {
    const isRegister = mode === "register";

    tabSignin?.setAttribute("aria-selected", String(!isRegister));
    tabRegister?.setAttribute("aria-selected", String(isRegister));
    if (tabSignin) tabSignin.tabIndex = isRegister ? -1 : 0;
    if (tabRegister) tabRegister.tabIndex = isRegister ? 0 : -1;

    if (panelSignin) panelSignin.hidden = isRegister;
    if (panelRegister) panelRegister.hidden = !isRegister;

    if (authTitle) {
      authTitle.textContent = "";
      authTitle.append(
        document.createTextNode(isRegister ? "Create your " : "Sign in to ")
      );
      const em = document.createElement("em");
      em.textContent = isRegister ? "account." : "Therustiva.";
      authTitle.append(em);
    }
    if (authSubtitle) {
      authSubtitle.textContent = isRegister
        ? "Choose a unique username and password to get started."
        : "Access your Therustiva account using your username and password.";
    }

    setStatus(signinStatus, "", "neutral");
    setStatus(registerStatus, "", "neutral");

    if (focusInput) {
      const targetInput = isRegister
        ? registerForm.querySelector("#register-username")
        : signinForm.querySelector("#signin-username");
      targetInput?.focus();
    }
  }

  function openAuthModal(mode = "signin") {
    switchTab(mode);
    if (!authDialog.open) {
      authDialog.showModal();
    }
    if (!isConfigured) {
      const activeStatus = mode === "register" ? registerStatus : signinStatus;
      setStatus(activeStatus, CONFIG_NOTICE, "error");
    }
  }

  function populateAccountDialog(user, profile) {
    const fallbackUsername = extractUsernameFromEmail(user?.email);
    const username = typeof profile?.username === "string" && profile.username
      ? profile.username
      : fallbackUsername || "member";
    const role = profile?.role === "admin" ? "Administrator" : "Member";

    if (accountHeadingUsername) accountHeadingUsername.textContent = `@${username}`;
    if (accountMetaUsername) accountMetaUsername.textContent = `@${username}`;
    if (accountMetaRole) accountMetaRole.textContent = role;
    if (accountMetaCreated) {
      accountMetaCreated.textContent = profile?.createdAt
        ? formatFirestoreDate(profile.createdAt)
        : "Pending sync";
    }
    if (accountMetaLogin) {
      accountMetaLogin.textContent = profile?.lastLogin
        ? formatFirestoreDate(profile.lastLogin)
        : "Active session";
    }
  }

  function updateHeaderAuthState(user, profile = null) {
    if (user) {
      const username =
        (typeof profile?.username === "string" && profile.username) ||
        extractUsernameFromEmail(user.email) ||
        user.displayName ||
        "account";

      if (openAuthBtn) openAuthBtn.hidden = true;
      if (openAccountBtn) {
        openAccountBtn.hidden = false;
        openAccountBtn.setAttribute("aria-label", `Account menu for @${username}`);
      }
      if (accountUsernameNavEl) accountUsernameNavEl.textContent = `@${username}`;

      populateAccountDialog(user, profile);
    } else {
      if (openAuthBtn) openAuthBtn.hidden = false;
      if (openAccountBtn) openAccountBtn.hidden = true;
      if (accountUsernameNavEl) accountUsernameNavEl.textContent = "Account";
    }
  }

  function wireFormValidation(form, { isRegistration }) {
    form.querySelectorAll("input").forEach((input) => {
      input.addEventListener("input", () => {
        interactedFields.add(input);
        if (input.getAttribute("aria-invalid") === "true") {
          const error = validateAuthInput(input, { isRegistration });
          if (!error) {
            setFieldError(input, "");
            announcer.clear(input);
          }
        }
      });

      input.addEventListener("blur", () => {
        if (input.value.length > 0) {
          interactedFields.add(input);
        }
        if (!interactedFields.has(input)) return;

        if (input.name === "username" && input.value.trim()) {
          input.value = normalizeUsername(input.value);
        }
        const error = validateAuthInput(input, { isRegistration });
        setFieldError(input, error);
        if (error) {
          announcer.announce(input, error);
        } else {
          announcer.clear(input);
        }
      });
    });
  }

  function validateFormOnSubmit(form, { isRegistration }) {
    let firstInvalid = null;
    form.querySelectorAll("input").forEach((input) => {
      interactedFields.add(input);
      if (input.name === "username" && input.value.trim()) {
        input.value = normalizeUsername(input.value);
      }
      const error = validateAuthInput(input, { isRegistration });
      setFieldError(input, error);
      if (error && !firstInvalid) {
        firstInvalid = input;
      }
    });

    if (firstInvalid) {
      firstInvalid.focus();
      return false;
    }
    return true;
  }

  wireFormValidation(signinForm, { isRegistration: false });
  wireFormValidation(registerForm, { isRegistration: true });

  openAuthBtn?.addEventListener("click", () => openAuthModal("signin"));

  openAccountBtn?.addEventListener("click", async () => {
    if (!currentUser) {
      openAuthModal("signin");
      return;
    }
    setStatus(accountStatus, "", "neutral");
    populateAccountDialog(currentUser, currentProfile);
    if (!accountDialog.open) {
      accountDialog.showModal();
    }
    if (!currentProfile) {
      try {
        const loaded = await getUserProfile(currentUser.uid);
        if (loaded) {
          currentProfile = loaded;
          updateHeaderAuthState(currentUser, currentProfile);
        }
      } catch (err) {
        setStatus(accountStatus, friendlyAuthError(err), "error");
      }
    }
  });

  authCloseBtn?.addEventListener("click", () => authDialog.close());
  accountCloseBtn?.addEventListener("click", () => accountDialog.close());

  authDialog.addEventListener("close", () => {
    authDialog.returnValue = "";
    clearFormState(signinForm, signinStatus);
    clearFormState(registerForm, registerStatus);
  });

  accountDialog.addEventListener("close", () => {
    accountDialog.returnValue = "";
    setStatus(accountStatus, "", "neutral");
  });

  [tabSignin, tabRegister].forEach((tab) => {
    tab?.addEventListener("click", () => {
      switchTab(tab.dataset.mode || "signin", { focusInput: false });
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
      switchTab(nextMode, { focusInput: false });
      const nextTab = nextMode === "register" ? tabRegister : tabSignin;
      nextTab?.focus();
    });
  });

  document.querySelectorAll(".auth-pw-toggle").forEach((toggle) => {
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

  signinForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isSubmitting) return;

    setStatus(signinStatus, "", "neutral");
    if (!validateFormOnSubmit(signinForm, { isRegistration: false })) return;

    if (!isConfigured || !auth) {
      setStatus(signinStatus, CONFIG_NOTICE, "error");
      return;
    }

    const usernameInput = signinForm.querySelector("#signin-username");
    const passwordInput = signinForm.querySelector("#signin-password");
    const submitBtn = signinForm.querySelector(".auth-submit");
    const idleLabel = submitBtn.dataset.idleLabel || "Sign in";

    isSubmitting = true;
    setSubmitBusy(submitBtn, true, idleLabel);

    try {
      await persistenceReady;
      const syntheticEmail = toSyntheticEmail(usernameInput.value);
      const { user } = await signInWithEmailAndPassword(
        auth,
        syntheticEmail,
        passwordInput.value
      );

      try {
        currentProfile = await ensureUserProfile(user);
      } catch (profileErr) {
        console.warn("[Therustiva Auth] Profile sync failed after sign-in:", profileErr);
      }

      await establishSsoSession(user).catch((ssoErr) => {
        console.warn("[Therustiva SSO] Session cookie sync skipped:", ssoErr);
      });

      updateHeaderAuthState(user, currentProfile);
      authDialog.close();
    } catch (error) {
      setStatus(signinStatus, friendlyAuthError(error), "error");
    } finally {
      isSubmitting = false;
      setSubmitBusy(submitBtn, false, idleLabel);
    }
  });

  registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isSubmitting) return;

    setStatus(registerStatus, "", "neutral");
    if (!validateFormOnSubmit(registerForm, { isRegistration: true })) return;

    if (!isConfigured || !auth) {
      setStatus(registerStatus, CONFIG_NOTICE, "error");
      return;
    }

    const usernameInput = registerForm.querySelector("#register-username");
    const passwordInput = registerForm.querySelector("#register-password");
    const submitBtn = registerForm.querySelector(".auth-submit");
    const idleLabel = submitBtn.dataset.idleLabel || "Create account";

    isSubmitting = true;
    setSubmitBusy(submitBtn, true, idleLabel);

    try {
      await persistenceReady;
      const username = normalizeUsername(usernameInput.value);
      const syntheticEmail = toSyntheticEmail(username);

      const { user } = await createUserWithEmailAndPassword(
        auth,
        syntheticEmail,
        passwordInput.value
      );

      await updateProfile(user, { displayName: username }).catch(() => {});

      try {
        currentProfile = await ensureUserProfile(user);
      } catch (profileErr) {
        console.warn("[Therustiva Auth] Profile creation failed after signup:", profileErr);
      }

      await establishSsoSession(user).catch((ssoErr) => {
        console.warn("[Therustiva SSO] Session cookie sync skipped:", ssoErr);
      });

      updateHeaderAuthState(user, currentProfile);
      authDialog.close();
    } catch (error) {
      setStatus(registerStatus, friendlyAuthError(error), "error");
    } finally {
      isSubmitting = false;
      setSubmitBusy(submitBtn, false, idleLabel);
    }
  });

  logoutBtn?.addEventListener("click", async () => {
    if (!auth) {
      accountDialog.close();
      return;
    }
    const uid = currentUser?.uid;
    const idleLabel = logoutBtn.dataset.idleLabel || "Sign out";
    setSubmitBusy(logoutBtn, true, idleLabel);

    try {
      markSubdomainLoggedOut();
      await flushDirtyNotes().catch(() => {});
      await signOut(auth);
      clearSessionLoginMarker(uid);
      setActiveSyncUser(null, null);
      currentUser = null;
      currentProfile = null;
      updateHeaderAuthState(null, null);
      window.dispatchEvent(
        new CustomEvent("therustiva:authchange", {
          detail: { user: null, profile: null }
        })
      );
      accountDialog.close();
    } catch (error) {
      setStatus(accountStatus, friendlyAuthError(error), "error");
    } finally {
      setSubmitBusy(logoutBtn, false, idleLabel);
    }
  });

  if (isConfigured && auth) {
    onAuthStateChanged(auth, async (user) => {
      currentUser = user;
      if (!user) {
        const ssoSignedIn = await attemptCrossSubdomainSso(auth).catch(() => false);
        if (ssoSignedIn) return;

        currentProfile = null;
        setActiveSyncUser(null, null);
        updateHeaderAuthState(null, null);
        window.dispatchEvent(
          new CustomEvent("therustiva:authchange", {
            detail: { user: null, profile: null }
          })
        );
        return;
      }

      setActiveSyncUser(user, currentProfile);
      updateHeaderAuthState(user, currentProfile);
      try {
        currentProfile = await ensureUserProfile(user);
        setActiveSyncUser(user, currentProfile);
        await migrateGuestDataToUid(user, currentProfile).catch((err) => {
          console.warn("[Therustiva Sync] Guest migration deferred:", err);
        });
        updateHeaderAuthState(user, currentProfile);
        window.dispatchEvent(
          new CustomEvent("therustiva:authchange", {
            detail: { user, profile: currentProfile }
          })
        );
      } catch (error) {
        console.warn("[Therustiva Auth] Unable to load Firestore profile:", error);
      }
    });
  } else {
    setActiveSyncUser(null, null);
    updateHeaderAuthState(null, null);
  }
});
