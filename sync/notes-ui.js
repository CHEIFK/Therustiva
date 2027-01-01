import {
  deleteNote,
  loadNotes,
  saveNote
} from "./sync-engine.js";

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

function formatTime(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(d);
}

document.addEventListener("DOMContentLoaded", () => {
  const openNotesBtn = document.getElementById("nav-note-btn");
  const notesDialog = document.getElementById("notes-dialog");
  const notesCloseBtn = document.getElementById("notes-close-btn");
  const notesListEl = document.getElementById("notes-list");
  const notesForm = document.getElementById("notes-editor-form");
  const titleInput = document.getElementById("note-title-input");
  const bodyInput = document.getElementById("note-body-input");
  const newBtn = document.getElementById("notes-new-btn");
  const pinBtn = document.getElementById("notes-pin-btn");
  const deleteBtn = document.getElementById("notes-delete-btn");
  const statusEl = document.getElementById("notes-status");
  const syncBannerText = document.getElementById("notes-sync-banner-text");
  const syncSigninBtn = document.getElementById("notes-signin-cta");

  if (!openNotesBtn || openNotesBtn.tagName === "A" || !notesDialog || !notesListEl || !notesForm) return;

  setupDialogLightDismiss(notesDialog);

  let notes = [];
  let activeId = null;
  let activePinned = false;
  let activeAuthUser = null;
  let activeProfile = null;

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text || "";
  }

  function updateBanner() {
    if (activeAuthUser) {
      const username =
        activeProfile?.username ||
        (activeAuthUser.email ? activeAuthUser.email.split("@")[0] : "") ||
        "member";
      if (syncBannerText) {
        syncBannerText.textContent = `Synced as @${username} across devices and subdomains.`;
      }
      if (syncSigninBtn) syncSigninBtn.hidden = true;
    } else {
      if (syncBannerText) {
        syncBannerText.textContent =
          "Saved locally on this browser. Sign in to sync across devices and subdomains.";
      }
      if (syncSigninBtn) syncSigninBtn.hidden = false;
    }
  }

  function updatePinButton() {
    if (!pinBtn) return;
    pinBtn.setAttribute("aria-pressed", String(activePinned));
    pinBtn.textContent = activePinned ? "Pinned" : "Pin";
  }

  function selectNote(note) {
    if (!note) {
      activeId = null;
      activePinned = false;
      if (titleInput) titleInput.value = "";
      if (bodyInput) bodyInput.value = "";
      if (deleteBtn) deleteBtn.disabled = true;
      updatePinButton();
      renderList();
      return;
    }

    activeId = note.id;
    activePinned = Boolean(note.pinned);
    if (titleInput) titleInput.value = note.title || "";
    if (bodyInput) bodyInput.value = note.body || "";
    if (deleteBtn) deleteBtn.disabled = false;
    updatePinButton();
    renderList();
  }

  function renderList() {
    notesListEl.textContent = "";

    if (notes.length === 0) {
      const empty = document.createElement("p");
      empty.className = "notes-empty";
      empty.textContent = "No notes yet. Write your first note on the right.";
      notesListEl.append(empty);
      return;
    }

    for (const note of notes) {
      const itemBtn = document.createElement("button");
      itemBtn.type = "button";
      itemBtn.className = "notes-item";
      if (note.id === activeId) {
        itemBtn.classList.add("is-active");
        itemBtn.setAttribute("aria-current", "true");
      }

      const titleRow = document.createElement("span");
      titleRow.className = "notes-item-title";
      titleRow.textContent = note.title.trim() || "Untitled note";

      const metaRow = document.createElement("span");
      metaRow.className = "notes-item-meta";
      const prefix = note.pinned ? "Pinned · " : "";
      metaRow.textContent = `${prefix}${formatTime(note.clientUpdatedAt) || "Draft"}`;

      itemBtn.append(titleRow, metaRow);
      itemBtn.addEventListener("click", () => {
        setStatus("");
        selectNote(note);
      });
      notesListEl.append(itemBtn);
    }
  }

  async function refreshNotes({ forceRefresh = false } = {}) {
    updateBanner();
    try {
      notes = await loadNotes({ forceRefresh });
      if (activeId) {
        const match = notes.find((n) => n.id === activeId);
        if (match) {
          selectNote(match);
          return;
        }
      }
      selectNote(notes[0] || null);
    } catch (err) {
      console.warn("[Therustiva Notes] Failed to load notes:", err);
      setStatus("Offline cache loaded; cloud sync will retry automatically.");
    }
  }

  async function persistCurrent({ immediate = false } = {}) {
    const title = titleInput?.value ?? "";
    const body = bodyInput?.value ?? "";
    if (!activeId && !title.trim() && !body.trim()) return;

    setStatus(immediate ? "Saving…" : "Autosaving…");
    try {
      const saved = await saveNote(
        {
          ...(activeId ? { id: activeId } : {}),
          title,
          body,
          pinned: activePinned
        },
        { sourceApp: "home", immediate }
      );
      activeId = saved.id;
      if (deleteBtn) deleteBtn.disabled = false;
      notes = await loadNotes({ forceRefresh: false });
      renderList();
      setStatus(activeAuthUser ? "Saved and synced." : "Saved locally.");
    } catch (err) {
      console.warn("[Therustiva Notes] Save failed:", err);
      setStatus("Could not sync note right now; saved locally.");
    }
  }

  openNotesBtn.addEventListener("click", () => {
    setStatus("");
    if (!notesDialog.open) {
      notesDialog.showModal();
    }
    refreshNotes({ forceRefresh: Boolean(activeAuthUser) });
  });

  notesCloseBtn?.addEventListener("click", () => notesDialog.close());

  notesDialog.addEventListener("close", () => {
    notesDialog.returnValue = "";
    setStatus("");
  });

  newBtn?.addEventListener("click", () => {
    setStatus("");
    selectNote(null);
    titleInput?.focus();
  });

  pinBtn?.addEventListener("click", async () => {
    activePinned = !activePinned;
    updatePinButton();
    await persistCurrent({ immediate: true });
  });

  deleteBtn?.addEventListener("click", async () => {
    if (!activeId) return;
    const targetId = activeId;
    setStatus("Removing…");
    try {
      await deleteNote(targetId, { immediate: true });
      activeId = null;
      await refreshNotes({ forceRefresh: false });
      setStatus("Note deleted.");
    } catch (err) {
      console.warn("[Therustiva Notes] Delete failed:", err);
      setStatus("Could not delete note right now.");
    }
  });

  titleInput?.addEventListener("input", () => {
    persistCurrent({ immediate: false });
  });
  bodyInput?.addEventListener("input", () => {
    persistCurrent({ immediate: false });
  });

  notesForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await persistCurrent({ immediate: true });
  });

  syncSigninBtn?.addEventListener("click", () => {
    notesDialog.close();
    document.getElementById("nav-auth-btn")?.click();
  });

  window.addEventListener("therustiva:authchange", (event) => {
    activeAuthUser = event.detail?.user || null;
    activeProfile = event.detail?.profile || null;
    updateBanner();
    if (notesDialog.open) {
      refreshNotes({ forceRefresh: Boolean(activeAuthUser) });
    }
  });

  updateBanner();
  updatePinButton();
});
