export const BOARD_DEFAULTS = Object.freeze({
  surface: "warm",
  grid: "dots",
  snap: false,
  defaultColor: "butter",
  defaultFont: "sans",
  defaultFontSize: "m",
  defaultMode: "plain"
});

export const VALID_COLORS = new Set([
  "butter", "ivory", "parchment", "apricot", "rose", "lavender",
  "periwinkle", "mist", "mint", "sage", "pistachio", "sand",
  "pebble", "white", "charcoal", "navy"
]);
export const VALID_SURFACES = new Set(["warm", "white", "cream", "mist", "sage", "dark"]);
export const VALID_GRIDS = new Set(["dots", "lines", "graph", "ruled", "plain"]);
export const VALID_FONTS = new Set([
  "sans", "serif", "editorial", "humanist", "geometric",
  "garamond", "mono", "typewriter", "slab", "hand"
]);
export const VALID_FONT_SIZES = new Set(["s", "m", "l", "xl"]);
export const VALID_NOTE_MODES = new Set(["plain", "lined", "accent", "checklist"]);

const MIN_NOTE_W = 160;
const MIN_NOTE_H = 110;
const MAX_NOTE_SIZE = 1200;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3.0;
const MAX_CHUNK_BYTES = 180000;

const utf8Encoder = new TextEncoder();

export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

export function createClientId(prefix = "n") {
  if (globalThis.crypto?.randomUUID) {
    return `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}

export function normalizeNoteRecord(n) {
  const now = Date.now();
  return {
    id: typeof n?.id === "string" && n.id.trim() ? n.id.trim().slice(0, 64) : createClientId("n"),
    x: Number.isFinite(Number(n?.x)) ? Number(n.x) : 0,
    y: Number.isFinite(Number(n?.y)) ? Number(n.y) : 0,
    w: clamp(Number(n?.w) || 248, MIN_NOTE_W, MAX_NOTE_SIZE),
    h: clamp(Number(n?.h) || 196, MIN_NOTE_H, MAX_NOTE_SIZE),
    z: Number.isFinite(Number(n?.z)) ? Number(n.z) : 1,
    title: typeof n?.title === "string" ? n.title : "",
    showTitle: n?.showTitle !== false,
    text: typeof n?.text === "string" ? n.text : "",
    mode: VALID_NOTE_MODES.has(n?.mode) ? n.mode : "plain",
    items: Array.isArray(n?.items)
      ? n.items.map((it) => ({
          id: typeof it?.id === "string" && it.id.trim() ? it.id.trim().slice(0, 64) : createClientId("i"),
          text: String(it?.text ?? ""),
          done: Boolean(it?.done)
        }))
      : [],
    color: VALID_COLORS.has(n?.color) ? n.color : "butter",
    font: VALID_FONTS.has(n?.font) ? n.font : "sans",
    fontSize: VALID_FONT_SIZES.has(n?.fontSize) ? n.fontSize : "m",
    bold: Boolean(n?.bold),
    italic: Boolean(n?.italic),
    underline: Boolean(n?.underline),
    align: n?.align === "center" ? "center" : "left",
    pinned: Boolean(n?.pinned),
    createdAt: Number.isFinite(Number(n?.createdAt)) && Number(n.createdAt) >= 0 ? Number(n.createdAt) : now,
    updatedAt: Number.isFinite(Number(n?.updatedAt)) && Number(n.updatedAt) >= 0 ? Number(n.updatedAt) : now
  };
}

export function normalizeDrawingRecord(stroke) {
  if (!stroke || typeof stroke.d !== "string") return null;
  const d = stroke.d.trim();
  if (!d) return null;
  const widthNum = Number(stroke.width);
  return {
    d,
    color: typeof stroke.color === "string" && stroke.color.trim() ? stroke.color.trim().slice(0, 32) : "#000000",
    width: Number.isFinite(widthNum) ? clamp(widthNum, 1, 64) : 3
  };
}

export function normalizeBoardSettings(board) {
  const src = board && typeof board === "object" ? board : {};
  return {
    surface: VALID_SURFACES.has(src.surface) ? src.surface : BOARD_DEFAULTS.surface,
    grid: VALID_GRIDS.has(src.grid) ? src.grid : BOARD_DEFAULTS.grid,
    snap: Boolean(src.snap),
    defaultColor: VALID_COLORS.has(src.defaultColor) ? src.defaultColor : BOARD_DEFAULTS.defaultColor,
    defaultFont: VALID_FONTS.has(src.defaultFont) ? src.defaultFont : BOARD_DEFAULTS.defaultFont,
    defaultFontSize: VALID_FONT_SIZES.has(src.defaultFontSize) ? src.defaultFontSize : BOARD_DEFAULTS.defaultFontSize,
    defaultMode: VALID_NOTE_MODES.has(src.defaultMode) ? src.defaultMode : BOARD_DEFAULTS.defaultMode
  };
}

export function normalizeCamera(camera) {
  const src = camera && typeof camera === "object" ? camera : {};
  const x = Number(src.x);
  const y = Number(src.y);
  const zoom = Number(src.zoom);
  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    zoom: Number.isFinite(zoom) ? clamp(zoom, MIN_ZOOM, MAX_ZOOM) : 1
  };
}

export function normalizeDeletedNotesMap(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const entries = Object.entries(raw)
    .filter(([k, v]) => typeof k === "string" && k.length > 0 && k.length <= 64 && Number.isFinite(Number(v)) && Number(v) >= 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, 1000);
  for (const [k, v] of entries) {
    out[k] = Math.floor(Number(v));
  }
  return out;
}

export function normalizeWhiteboardState(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const notes = Array.isArray(src.notes) ? src.notes.map(normalizeNoteRecord) : [];
  const drawings = Array.isArray(src.drawings)
    ? src.drawings.map(normalizeDrawingRecord).filter(Boolean).slice(0, 20000)
    : [];
  const board = normalizeBoardSettings(src.board);
  const camera = normalizeCamera(src.camera);
  const deletedNotes = normalizeDeletedNotesMap(src.deletedNotes);
  const lastSaved = Number.isFinite(Number(src.lastSaved)) && Number(src.lastSaved) > 0
    ? Number(src.lastSaved)
    : Date.now();

  return {
    initialized: true,
    notes,
    drawings,
    deletedNotes,
    board,
    camera,
    hasUserEdits: src.hasUserEdits === true,
    boardUpdatedAt: Number.isFinite(Number(src.boardUpdatedAt)) && Number(src.boardUpdatedAt) >= 0 ? Math.floor(Number(src.boardUpdatedAt)) : 0,
    cameraUpdatedAt: Number.isFinite(Number(src.cameraUpdatedAt)) && Number(src.cameraUpdatedAt) >= 0 ? Math.floor(Number(src.cameraUpdatedAt)) : 0,
    drawingsUpdatedAt: Number.isFinite(Number(src.drawingsUpdatedAt)) && Number(src.drawingsUpdatedAt) >= 0 ? Math.floor(Number(src.drawingsUpdatedAt)) : 0,
    lastSaved
  };
}

/**
 * Checks whether a saved whiteboard contains only the unmodified initial starter template.
 * Used to avoid re-injecting starter notes when syncing an existing cloud account on a new device.
 */
export function isUntouchedStarterBoard(rawState) {
  if (!rawState || typeof rawState !== "object") return true;
  if (rawState.hasUserEdits === true) return false;

  const state = normalizeWhiteboardState(rawState);
  if (state.drawings.length > 0) return false;
  if (Object.keys(state.deletedNotes).length > 0) return false;
  if (
    state.board.surface !== BOARD_DEFAULTS.surface ||
    state.board.grid !== BOARD_DEFAULTS.grid ||
    state.board.snap !== BOARD_DEFAULTS.snap ||
    state.board.defaultColor !== BOARD_DEFAULTS.defaultColor ||
    state.board.defaultFont !== BOARD_DEFAULTS.defaultFont ||
    state.board.defaultFontSize !== BOARD_DEFAULTS.defaultFontSize ||
    state.board.defaultMode !== BOARD_DEFAULTS.defaultMode
  ) {
    return false;
  }

  if (state.notes.length !== 3) return false;
  const [n0, n1, n2] = state.notes;
  const matchesN0 =
    n0.title === "Welcome" &&
    n0.color === "ivory" &&
    n0.mode === "accent" &&
    (
      n0.text.startsWith("Welcome to your infinite whiteboard.") ||
      n0.text.startsWith("Welcome to your Infinite Board.")
    );
  const matchesN1 =
    n1.title === "Quick tips" &&
    n1.color === "butter" &&
    n1.mode === "checklist" &&
    n1.items.length === 5 &&
    n1.items[0]?.text === "Double-click the board to add a note";
  const matchesN2 =
    n2.title === "" &&
    n2.color === "sage" &&
    n2.mode === "lined" &&
    n2.text.startsWith("N      New note");

  return matchesN0 && matchesN1 && matchesN2;
}

/**
 * Fast 64-bit FNV-1a checksum over a string for deterministic change & conflict detection.
 */
export function hashString(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i) & 0xffff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}_${str.length}`;
}

export function computeNoteHash(note) {
  const n = normalizeNoteRecord(note);
  return hashString(
    JSON.stringify([
      n.x, n.y, n.w, n.h, n.z,
      n.title, n.showTitle, n.text, n.mode,
      n.items.map((it) => [it.id, it.text, it.done]),
      n.color, n.font, n.fontSize,
      n.bold, n.italic, n.underline, n.align, n.pinned
    ])
  );
}

export function computeNoteContentHash(note) {
  const n = normalizeNoteRecord(note);
  return hashString(
    JSON.stringify([
      n.title, n.showTitle, n.text, n.mode,
      n.items.map((it) => [it.text, it.done]),
      n.color, n.font, n.fontSize,
      n.bold, n.italic, n.underline, n.align
    ])
  );
}

export function computeDrawingsHash(drawings) {
  if (!Array.isArray(drawings) || drawings.length === 0) return "empty_0";
  return hashString(JSON.stringify(drawings.map((s) => [s.d, s.color, s.width])));
}

export function buildSyncWatermark(state) {
  const norm = normalizeWhiteboardState(state);
  const notes = {};
  for (const note of norm.notes) {
    notes[note.id] = {
      hash: computeNoteHash(note),
      updatedAt: note.updatedAt
    };
  }
  return {
    notes,
    drawingsHash: computeDrawingsHash(norm.drawings),
    drawingsUpdatedAt: norm.drawingsUpdatedAt,
    boardUpdatedAt: norm.boardUpdatedAt,
    cameraUpdatedAt: norm.cameraUpdatedAt
  };
}

export function buildCloudPayloadObject(state) {
  const norm = normalizeWhiteboardState(state);
  const notes = [...norm.notes].sort((a, b) => a.id.localeCompare(b.id));
  const deletedNotes = {};
  for (const key of Object.keys(norm.deletedNotes).sort()) {
    deletedNotes[key] = norm.deletedNotes[key];
  }
  return {
    notes,
    drawings: norm.drawings,
    deletedNotes
  };
}

export function computeBoardChecksum(state) {
  const norm = normalizeWhiteboardState(state);
  const payload = buildCloudPayloadObject(norm);
  return hashString(
    JSON.stringify({
      payload,
      board: norm.board,
      camera: {
        x: Math.round(norm.camera.x * 100) / 100,
        y: Math.round(norm.camera.y * 100) / 100,
        zoom: Math.round(norm.camera.zoom * 1000) / 1000
      },
      boardUpdatedAt: norm.boardUpdatedAt,
      cameraUpdatedAt: norm.cameraUpdatedAt,
      drawingsUpdatedAt: norm.drawingsUpdatedAt
    })
  );
}

export function utf8ByteLength(str) {
  return utf8Encoder.encode(str).byteLength;
}

/**
 * Splits a UTF-16 JS string into chunks whose UTF-8 byte size and JS length stay
 * strictly below `maxBytes`, never splitting a surrogate pair across chunks.
 */
export function splitUtf8Chunks(text, maxBytes = MAX_CHUNK_BYTES) {
  if (!text) return [];
  const chunks = [];
  let start = 0;
  let chunkBytes = 0;
  let i = 0;

  while (i < text.length) {
    const code = text.codePointAt(i);
    const charUnits = code > 0xffff ? 2 : 1;
    const charBytes = code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;

    if (chunkBytes + charBytes > maxBytes || (i - start) + charUnits > maxBytes) {
      if (i > start) {
        chunks.push(text.slice(start, i));
        start = i;
        chunkBytes = 0;
      }
    }

    chunkBytes += charBytes;
    i += charUnits;
  }

  if (start < text.length) {
    chunks.push(text.slice(start));
  }
  return chunks;
}

function deduplicateDrawings(primaryList, secondaryList) {
  const seen = new Set();
  const out = [];
  const pushUnique = (stroke) => {
    const norm = normalizeDrawingRecord(stroke);
    if (!norm) return;
    const key = `${norm.width}:${norm.color}:${norm.d}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(norm);
  };
  for (const s of primaryList || []) pushUnique(s);
  for (const s of secondaryList || []) pushUnique(s);
  return out.slice(0, 20000);
}

function makeConflictCopy(note, label = "Conflict copy", offset = 28) {
  const baseTitle = note.title ? note.title.trim() : "";
  const title = baseTitle
    ? (baseTitle.includes(label) ? baseTitle : `${baseTitle} (${label})`)
    : label;
  return normalizeNoteRecord({
    ...note,
    id: createClientId("n"),
    x: note.x + offset,
    y: note.y + offset,
    z: (note.z || 1) + 1,
    title,
    showTitle: true,
    pinned: false,
    updatedAt: Date.now()
  });
}

export function hasNonDefaultBoardSettings(board) {
  const b = normalizeBoardSettings(board);
  return (
    b.surface !== BOARD_DEFAULTS.surface ||
    b.grid !== BOARD_DEFAULTS.grid ||
    b.snap !== BOARD_DEFAULTS.snap ||
    b.defaultColor !== BOARD_DEFAULTS.defaultColor ||
    b.defaultFont !== BOARD_DEFAULTS.defaultFont ||
    b.defaultFontSize !== BOARD_DEFAULTS.defaultFontSize ||
    b.defaultMode !== BOARD_DEFAULTS.defaultMode
  );
}

export function getWorkspaceLastModifiedMs(state, fallbackMs = 0) {
  const norm = normalizeWhiteboardState(state);
  let latest = 0;
  for (const n of norm.notes) {
    if (Number.isFinite(n.updatedAt) && n.updatedAt > latest) latest = n.updatedAt;
  }
  for (const ts of Object.values(norm.deletedNotes || {})) {
    if (Number.isFinite(ts) && ts > latest) latest = ts;
  }
  if (norm.boardUpdatedAt > latest) latest = norm.boardUpdatedAt;
  if (norm.drawingsUpdatedAt > latest) latest = norm.drawingsUpdatedAt;
  const fb = Number(fallbackMs) || 0;
  if (fb > latest) latest = fb;
  if (!latest && Number.isFinite(norm.lastSaved) && norm.lastSaved > 0) {
    latest = norm.lastSaved;
  }
  return latest;
}

/**
 * Safely merges local and remote whiteboard states without discarding conflicting edits.
 */
export function mergeWhiteboardStates({
  localState,
  remoteState,
  syncWatermark = null,
  dirtyFlags = {},
  isGuestMigration = false
}) {
  const local = normalizeWhiteboardState(localState);
  if (!remoteState) {
    return {
      merged: local,
      needsCloudPush: true,
      conflictCount: 0
    };
  }

  const remote = normalizeWhiteboardState(remoteState);
  const anyDirty = Boolean(dirtyFlags.notes || dirtyFlags.drawings || dirtyFlags.board || dirtyFlags.camera);
  if (!isGuestMigration && !local.hasUserEdits) {
    if (!anyDirty) {
      return {
        merged: remote,
        needsCloudPush: false,
        conflictCount: 0
      };
    }
    const useLocalBoardOnly = Boolean(dirtyFlags.board) && local.boardUpdatedAt > remote.boardUpdatedAt;
    const useLocalCameraOnly = Boolean(dirtyFlags.camera) && local.cameraUpdatedAt > remote.cameraUpdatedAt;
    const mergedUntouched = normalizeWhiteboardState({
      initialized: true,
      notes: remote.notes,
      drawings: remote.drawings,
      deletedNotes: remote.deletedNotes,
      board: useLocalBoardOnly ? local.board : remote.board,
      camera: useLocalCameraOnly ? local.camera : remote.camera,
      hasUserEdits: remote.hasUserEdits || useLocalBoardOnly,
      boardUpdatedAt: Math.max(useLocalBoardOnly ? local.boardUpdatedAt : 0, remote.boardUpdatedAt),
      cameraUpdatedAt: Math.max(useLocalCameraOnly ? local.cameraUpdatedAt : 0, remote.cameraUpdatedAt),
      drawingsUpdatedAt: remote.drawingsUpdatedAt,
      lastSaved: Date.now()
    });
    return {
      merged: mergedUntouched,
      needsCloudPush: useLocalBoardOnly || useLocalCameraOnly,
      conflictCount: 0
    };
  }
  let conflictCount = 0;
  let needsCloudPush = false;

  if (isGuestMigration) {
    const byId = new Map(remote.notes.map((n) => [n.id, n]));
    let maxZ = remote.notes.reduce((m, n) => Math.max(m, n.z || 1), 0);

    for (const gn of local.notes) {
      const existing = byId.get(gn.id);
      if (!existing) {
        maxZ += 1;
        byId.set(gn.id, { ...gn, z: Math.max(gn.z || 1, maxZ) });
        needsCloudPush = true;
      } else if (computeNoteHash(existing) !== computeNoteHash(gn)) {
        const copy = makeConflictCopy(gn, "Local copy", 32);
        maxZ += 1;
        copy.z = maxZ;
        byId.set(copy.id, copy);
        conflictCount += 1;
        needsCloudPush = true;
      }
    }

    const mergedDrawings = deduplicateDrawings(remote.drawings, local.drawings);
    if (computeDrawingsHash(mergedDrawings) !== computeDrawingsHash(remote.drawings)) {
      needsCloudPush = true;
    }

    const useLocalBoard = local.boardUpdatedAt > remote.boardUpdatedAt;
    const useLocalCamera = local.cameraUpdatedAt > remote.cameraUpdatedAt;
    if (useLocalBoard || useLocalCamera) {
      needsCloudPush = true;
    }

    return {
      merged: normalizeWhiteboardState({
        initialized: true,
        notes: [...byId.values()],
        drawings: mergedDrawings,
        deletedNotes: remote.deletedNotes,
        board: useLocalBoard ? local.board : remote.board,
        camera: useLocalCamera ? local.camera : remote.camera,
        hasUserEdits: true,
        boardUpdatedAt: Math.max(local.boardUpdatedAt, remote.boardUpdatedAt),
        cameraUpdatedAt: Math.max(local.cameraUpdatedAt, remote.cameraUpdatedAt),
        drawingsUpdatedAt: Math.max(local.drawingsUpdatedAt, remote.drawingsUpdatedAt),
        lastSaved: Date.now()
      }),
      needsCloudPush,
      conflictCount
    };
  }

  // 3-way merge for authenticated multi-device synchronization
  const baseNotes = syncWatermark?.notes || {};
  const localById = new Map(local.notes.map((n) => [n.id, n]));
  const remoteById = new Map(remote.notes.map((n) => [n.id, n]));
  const localDel = local.deletedNotes || {};
  const remoteDel = remote.deletedNotes || {};
  const hasDirtyNotes = Boolean(dirtyFlags.notes);

  const allIds = new Set([...localById.keys(), ...remoteById.keys()]);
  const mergedNotes = [];
  const mergedDeleted = { ...remoteDel };

  for (const [id, ts] of Object.entries(localDel)) {
    if (!mergedDeleted[id] || ts > mergedDeleted[id]) {
      mergedDeleted[id] = ts;
    }
  }

  for (const id of allIds) {
    const ln = localById.get(id);
    const rn = remoteById.get(id);
    const base = baseNotes[id];

    if (ln && rn) {
      const lh = computeNoteHash(ln);
      const rh = computeNoteHash(rn);

      if (lh === rh) {
        mergedNotes.push(ln.updatedAt >= rn.updatedAt ? ln : rn);
        delete mergedDeleted[id];
        continue;
      }

      if (base) {
        const localChanged = lh !== base.hash;
        const remoteChanged = rh !== base.hash;

        if (!localChanged && remoteChanged) {
          mergedNotes.push(rn);
        } else if (localChanged && !remoteChanged) {
          mergedNotes.push(ln);
          needsCloudPush = true;
        } else {
          // Both devices modified this note independently -> preserve both!
          mergedNotes.push(rn);
          if (computeNoteContentHash(ln) !== computeNoteContentHash(rn)) {
            mergedNotes.push(makeConflictCopy(ln, "Conflict copy", 28));
            conflictCount += 1;
          }
          needsCloudPush = true;
        }
      } else if (!hasDirtyNotes) {
        mergedNotes.push(rn);
      } else {
        mergedNotes.push(rn);
        if (computeNoteContentHash(ln) !== computeNoteContentHash(rn)) {
          mergedNotes.push(makeConflictCopy(ln, "Conflict copy", 28));
          conflictCount += 1;
        }
        needsCloudPush = true;
      }
      delete mergedDeleted[id];
      continue;
    }

    if (ln && !rn) {
      const remoteDelTs = remoteDel[id] || 0;
      const lh = computeNoteHash(ln);
      if (remoteDelTs > 0) {
        if (base && lh !== base.hash) {
          // Edited locally while deleted remotely -> preserve local edits
          mergedNotes.push(ln);
          delete mergedDeleted[id];
          needsCloudPush = true;
        } else if (!base && hasDirtyNotes && ln.updatedAt > remoteDelTs) {
          mergedNotes.push(ln);
          delete mergedDeleted[id];
          needsCloudPush = true;
        } else {
          mergedDeleted[id] = remoteDelTs;
        }
      } else if (!hasDirtyNotes) {
        // Absent on authoritative remote without local pending note edits -> do not resurrect from cache
      } else {
        mergedNotes.push(ln);
        delete mergedDeleted[id];
        needsCloudPush = true;
      }
      continue;
    }

    if (!ln && rn) {
      const localDelTs = localDel[id] || 0;
      const rh = computeNoteHash(rn);
      if (localDelTs > 0 && hasDirtyNotes) {
        if (base && rh !== base.hash) {
          // Edited remotely while deleted locally -> preserve remote edits
          mergedNotes.push(rn);
          delete mergedDeleted[id];
        } else if (!base && rn.updatedAt > localDelTs) {
          mergedNotes.push(rn);
          delete mergedDeleted[id];
        } else {
          mergedDeleted[id] = localDelTs;
          needsCloudPush = true;
        }
      } else {
        mergedNotes.push(rn);
        delete mergedDeleted[id];
      }
    }
  }

  // Merge drawings
  const lDrawHash = computeDrawingsHash(local.drawings);
  const rDrawHash = computeDrawingsHash(remote.drawings);
  const bDrawHash = syncWatermark?.drawingsHash || "";
  let mergedDrawings = remote.drawings;

  if (lDrawHash === rDrawHash) {
    mergedDrawings = remote.drawings;
  } else if (bDrawHash && lDrawHash === bDrawHash) {
    mergedDrawings = remote.drawings;
  } else if (bDrawHash && rDrawHash === bDrawHash) {
    mergedDrawings = local.drawings;
    needsCloudPush = true;
  } else if (!dirtyFlags.drawings) {
    mergedDrawings = remote.drawings;
  } else if (local.drawings.length === 0 && local.drawingsUpdatedAt > remote.drawingsUpdatedAt) {
    mergedDrawings = [];
    needsCloudPush = true;
  } else if (remote.drawings.length === 0 && remote.drawingsUpdatedAt > local.drawingsUpdatedAt) {
    mergedDrawings = [];
  } else {
    mergedDrawings = deduplicateDrawings(remote.drawings, local.drawings);
    if (computeDrawingsHash(mergedDrawings) !== rDrawHash) {
      needsCloudPush = true;
    }
  }

  const useLocalBoard = Boolean(dirtyFlags.board) && local.boardUpdatedAt > remote.boardUpdatedAt;
  const useLocalCamera = Boolean(dirtyFlags.camera) && local.cameraUpdatedAt > remote.cameraUpdatedAt;
  if (useLocalBoard || useLocalCamera) {
    needsCloudPush = true;
  }

  const merged = normalizeWhiteboardState({
    initialized: true,
    notes: mergedNotes,
    drawings: mergedDrawings,
    deletedNotes: normalizeDeletedNotesMap(mergedDeleted),
    board: useLocalBoard ? local.board : remote.board,
    camera: useLocalCamera ? local.camera : remote.camera,
    hasUserEdits: true,
    boardUpdatedAt: Math.max(useLocalBoard ? local.boardUpdatedAt : 0, remote.boardUpdatedAt),
    cameraUpdatedAt: Math.max(useLocalCamera ? local.cameraUpdatedAt : 0, remote.cameraUpdatedAt),
    drawingsUpdatedAt: Math.max(local.drawingsUpdatedAt, remote.drawingsUpdatedAt),
    lastSaved: Date.now()
  });

  if (computeBoardChecksum(merged) !== computeBoardChecksum(remote)) {
    needsCloudPush = true;
  }

  return { merged, needsCloudPush, conflictCount };
}
