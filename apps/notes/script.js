(() => {
  'use strict';

  /* -------------------------------------------------------------
     Constants: Curated Classic Palettes, Surfaces, Offline Fonts
     ------------------------------------------------------------- */
  const LEGACY_STORAGE_KEY = 'whiteboard_note_v1';
  const SCOPE_KEY_PREFIX = 'therustiva:v1:';
  const SESSION_HINT_KEY = `${SCOPE_KEY_PREFIX}notes_has_session_hint`;
  const MIN_ZOOM = 0.2;
  const MAX_ZOOM = 3.0;
  const GRID_STEP = 28;
  const MIN_NOTE_W = 160;
  const MIN_NOTE_H = 110;
  const MAX_HISTORY = 60;

  const NOTE_COLORS = [
    { id: 'butter',     name: 'Butter',      bg: '#FFF5B8', fg: '#252319', border: 'rgba(62,56,22,0.14)',   subtle: 'rgba(62,56,22,0.08)',   rule: 'rgba(62,56,22,0.12)' },
    { id: 'ivory',      name: 'Ivory',       bg: '#FCFBF7', fg: '#22221E', border: 'rgba(34,34,30,0.12)',   subtle: 'rgba(34,34,30,0.065)',  rule: 'rgba(34,34,30,0.10)' },
    { id: 'parchment',  name: 'Parchment',   bg: '#F4EBD6', fg: '#2D2518', border: 'rgba(68,52,26,0.15)',   subtle: 'rgba(68,52,26,0.08)',   rule: 'rgba(68,52,26,0.12)' },
    { id: 'apricot',    name: 'Apricot',     bg: '#FFE4C8', fg: '#322114', border: 'rgba(84,48,18,0.14)',   subtle: 'rgba(84,48,18,0.08)',   rule: 'rgba(84,48,18,0.11)' },
    { id: 'rose',       name: 'Dusty Rose',  bg: '#FBE0E4', fg: '#331D22', border: 'rgba(88,36,48,0.14)',   subtle: 'rgba(88,36,48,0.075)',  rule: 'rgba(88,36,48,0.11)' },
    { id: 'lavender',   name: 'Lavender',    bg: '#EBE3FA', fg: '#261E36', border: 'rgba(58,42,92,0.14)',   subtle: 'rgba(58,42,92,0.075)',  rule: 'rgba(58,42,92,0.11)' },
    { id: 'periwinkle', name: 'Periwinkle',  bg: '#DFE9FC', fg: '#1B253B', border: 'rgba(32,54,96,0.14)',   subtle: 'rgba(32,54,96,0.075)',  rule: 'rgba(32,54,96,0.11)' },
    { id: 'mist',       name: 'Mist Blue',   bg: '#DAF0F6', fg: '#182C33', border: 'rgba(22,68,84,0.14)',   subtle: 'rgba(22,68,84,0.075)',  rule: 'rgba(22,68,84,0.11)' },
    { id: 'mint',       name: 'Mint',        bg: '#DAF3E5', fg: '#183024', border: 'rgba(22,72,48,0.14)',   subtle: 'rgba(22,72,48,0.075)',  rule: 'rgba(22,72,48,0.11)' },
    { id: 'sage',       name: 'Sage',        bg: '#E3ECE1', fg: '#202B1E', border: 'rgba(42,60,38,0.14)',   subtle: 'rgba(42,60,38,0.075)',  rule: 'rgba(42,60,38,0.11)' },
    { id: 'pistachio',  name: 'Pistachio',   bg: '#EDF4D5', fg: '#272E16', border: 'rgba(58,72,22,0.14)',   subtle: 'rgba(58,72,22,0.075)',  rule: 'rgba(58,72,22,0.11)' },
    { id: 'sand',       name: 'Warm Sand',   bg: '#EDE1D5', fg: '#2D241C', border: 'rgba(66,50,36,0.15)',   subtle: 'rgba(66,50,36,0.075)',  rule: 'rgba(66,50,36,0.12)' },
    { id: 'pebble',     name: 'Pebble',      bg: '#E9E9E6', fg: '#242422', border: 'rgba(36,36,34,0.14)',   subtle: 'rgba(36,36,34,0.075)',  rule: 'rgba(36,36,34,0.11)' },
    { id: 'white',      name: 'Pure White',  bg: '#FFFFFF', fg: '#1E1E1B', border: 'rgba(28,28,24,0.13)',   subtle: 'rgba(28,28,24,0.06)',   rule: 'rgba(28,28,24,0.09)' },
    { id: 'charcoal',   name: 'Charcoal',    bg: '#23262C', fg: '#F1F2F4', border: 'rgba(255,255,255,0.12)',subtle: 'rgba(255,255,255,0.10)',rule: 'rgba(255,255,255,0.10)', dark: true },
    { id: 'navy',       name: 'Deep Slate',  bg: '#1E2A3A', fg: '#EDF2F7', border: 'rgba(255,255,255,0.14)',subtle: 'rgba(255,255,255,0.10)',rule: 'rgba(255,255,255,0.11)', dark: true }
  ];

  const BOARD_SURFACES = [
    { id: 'warm',    name: 'Warm Paper', bg: '#F6F5F1', dot: 'rgba(45,44,38,0.17)',  line: 'rgba(45,44,38,0.075)',  major: 'rgba(45,44,38,0.14)',  dark: false },
    { id: 'white',   name: 'Pure White', bg: '#FFFFFF', dot: 'rgba(35,35,32,0.16)',  line: 'rgba(35,35,32,0.065)',  major: 'rgba(35,35,32,0.12)',  dark: false },
    { id: 'cream',   name: 'Draft Cream',bg: '#F2EDE2', dot: 'rgba(68,54,32,0.18)',  line: 'rgba(68,54,32,0.08)',   major: 'rgba(68,54,32,0.15)',  dark: false },
    { id: 'mist',    name: 'Cool Mist',  bg: '#EFF3F6', dot: 'rgba(32,54,74,0.18)',  line: 'rgba(32,54,74,0.075)',  major: 'rgba(32,54,74,0.14)',  dark: false },
    { id: 'sage',    name: 'Soft Sage',  bg: '#EFF3EE', dot: 'rgba(42,60,40,0.18)',  line: 'rgba(42,60,40,0.075)',  major: 'rgba(42,60,40,0.14)',  dark: false },
    { id: 'dark',    name: 'Slate Dark', bg: '#16191F', dot: 'rgba(255,255,255,0.15)', line: 'rgba(255,255,255,0.06)', major: 'rgba(255,255,255,0.11)', dark: true }
  ];

  // 100% offline CSS font stacks
  const FONTS = [
    { id: 'sans', name: 'DM Sans', stack: '"DM Sans", "Segoe UI", Arial, sans-serif' },
    { id: 'serif', name: 'Playfair Display', stack: '"Playfair Display", Georgia, serif' },
    { id: 'editorial', name: 'EB Garamond', stack: '"EB Garamond", Georgia, serif' },
    { id: 'humanist', name: 'Nunito', stack: 'Nunito, "Trebuchet MS", sans-serif' },
    { id: 'geometric', name: 'Manrope', stack: 'Manrope, "Segoe UI", sans-serif' },
    { id: 'garamond', name: 'Libre Baskerville', stack: '"Libre Baskerville", Georgia, serif' },
    { id: 'mono', name: 'DM Mono', stack: '"DM Mono", ui-monospace, monospace' },
    { id: 'typewriter', name: 'Fira Code', stack: '"Fira Code", "Courier New", monospace' },
    { id: 'slab', name: 'Roboto Slab', stack: '"Roboto Slab", Georgia, serif' },
    { id: 'hand', name: 'Caveat', stack: 'Caveat, "Comic Sans MS", cursive' }
  ];
  const FONT_SIZES = [
    { id: 's',  label: 'S',  px: 12.5, line: 20 },
    { id: 'm',  label: 'M',  px: 14,   line: 23 },
    { id: 'l',  label: 'L',  px: 16.5, line: 27 },
    { id: 'xl', label: 'XL', px: 20,   line: 32 }
  ];

  const NOTE_STYLES = [
    { id: 'plain',     label: 'Clean' },
    { id: 'lined',     label: 'Ruled' },
    { id: 'accent',    label: 'Bar' },
    { id: 'checklist', label: 'Tasks' }
  ];

  const GRID_STYLES = [
    { id: 'dots',  label: 'Dots' },
    { id: 'lines', label: 'Grid' },
    { id: 'graph', label: 'Graph' },
    { id: 'ruled', label: 'Ruled' },
    { id: 'plain', label: 'Blank' }
  ];

  /* Inline Crisp SVG Icons */
  const ICONS = {
    grip: `<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor"><circle cx="3" cy="3" r="1.1"/><circle cx="7" cy="3" r="1.1"/><circle cx="3" cy="7" r="1.1"/><circle cx="7" cy="7" r="1.1"/><circle cx="3" cy="11" r="1.1"/><circle cx="7" cy="11" r="1.1"/></svg>`,
    burger: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`,
    pin: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`,
    resize: `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M9 3 3 9M9 7 7 9"/></svg>`,
    checkEmpty: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="3" width="18" height="18" rx="5"/></svg>`,
    checkDone: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor" fill-opacity="0.16"/><path d="m8.5 12.2 2.4 2.4 4.8-5.1"/></svg>`,
    plus: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
    x: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
    duplicate: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
    front: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`,
    back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 20c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2"/></svg>`,
    copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>`,
    title: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h16v3M9 20h6M12 4v16"/></svg>`,
    alignLeft: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M3 12h12M3 18h15"/></svg>`,
    alignCenter: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M6 12h12M4.5 18h15"/></svg>`,
    search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
    tidy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
    center: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>`,
    fit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>`,
    grid: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18"/></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0-4-4m4 4 4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>`,
    upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m0 0L8 7m4-4 4 4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>`,
    doc: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>`,
    pinMenu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`,
    checkSmall: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>`
  };

  /* -------------------------------------------------------------
     State & Helpers
     ------------------------------------------------------------- */
  const defaultState = () => ({
    initialized: true,
    notes: [],
    drawings: [],
    deletedNotes: {},
    board: {
      surface: 'warm',
      grid: 'dots',
      snap: false,
      defaultColor: 'butter',
      defaultFont: 'sans',
      defaultFontSize: 'm',
      defaultMode: 'plain'
    },
    camera: { x: 0, y: 0, zoom: 1 },
    hasUserEdits: false,
    boardUpdatedAt: 0,
    cameraUpdatedAt: 0,
    drawingsUpdatedAt: 0,
    lastSaved: Date.now()
  });

  let state = defaultState();
  let activeScope = 'guest';
  let dirtyFlags = { notes: false, drawings: false, board: false, camera: false };
  let lastChangedCategory = 'notes';
  let isAccountPopoverOpen = false;
  let cloudStatus = {
    authenticated: false,
    username: '',
    state: 'local',
    label: 'Saved locally',
    detail: 'Your notes, checklists, and drawings are saved locally in this browser. Sign in or create a Therustiva account to sync across devices.',
    lastSyncedAt: 0,
    hasPendingGuestWorkspace: false,
    hasRecoverableBackup: false
  };
  let authBootPending = false;
  let externalAuthBridge = null;
  const localChangeListeners = new Set();
  const renderedNoteSigs = new Map();
  let selectedNoteId = null;
  let openNoteMenuId = null;
  let isBoardMenuOpen = false;
  let boardTool = 'select'; // 'select' | 'pan' | 'draw'
  let activeStroke = null;
  let drawHoldPanTimer = null;
  let spaceHeld = false;
  let confirmClearBoard = false;
  let searchQuery = '';

  // History stacks (Undo / Redo)
  let undoStack = [];
  let redoStack = [];

  // Runtime DOM maps
  const noteEls = new Map();

  // Smooth "moving in air" physics state for dragged / gliding notes
  const physicsMap = new Map(); // noteId -> { x, y, vx, vy, tx, ty, scale, tScale, rot, tRot, dragging }
  let rafId = null;
  let lastFrameTime = 0;

  // Smooth camera transition target
  let camAnim = null;

  // Active gesture state
  let activeDrag = null;
  let activeResize = null;
  let activePan = null;
  let eraserGesture = null;
  const activePointers = new Map();
  let pinchState = null;

  // DOM References
  const viewport = document.getElementById('board-viewport');
  const world = document.getElementById('world');
  const notesLayer = document.getElementById('notes-layer');
  const emptyHint = document.getElementById('empty-hint');
  const boardBurgerBtn = document.getElementById('board-burger-btn');
  const boardMenu = document.getElementById('board-menu');
  const boardMenuBody = document.getElementById('board-menu-body');
  const noteMenu = document.getElementById('note-menu');
  const noteMenuBody = document.getElementById('note-menu-body');
  const saveDot = document.getElementById('save-dot');
  const menuStatusText = document.getElementById('menu-status-text');
  const addNoteBtn = document.getElementById('add-note-btn');
  const toolSelectBtn = document.getElementById('tool-select-btn');
  const toolPanBtn = document.getElementById('tool-pan-btn');
  const undoBtn = document.getElementById('undo-btn');
  const redoBtn = document.getElementById('redo-btn');
  const zoomOutBtn = document.getElementById('zoom-out-btn');
  const zoomInBtn = document.getElementById('zoom-in-btn');
  const zoomResetBtn = document.getElementById('zoom-reset-btn');
  const quickSearchBtn = document.getElementById('quick-search-btn');
  const quickFitBtn = document.getElementById('quick-fit-btn');
  const toolDrawBtn = document.getElementById('tool-draw-btn');
  const hudTopRight = document.querySelector('.hud-top-right');
  const drawingLayer = document.getElementById('drawing-layer');
  const drawControls = document.getElementById('draw-controls');
  const drawModeHint = document.getElementById('draw-mode-hint');
  const drawSizeInput = document.getElementById('draw-size');
  const eraserSizeInput = document.getElementById('eraser-size');
  const eraserBtn = document.getElementById('draw-eraser-btn');
  const clearDrawingsBtn = document.getElementById('clear-drawings-btn');
  const eraserCursorRing = document.getElementById('eraser-cursor-ring');
  let penSize = 3;
  let eraserSize = 24;
  let drawMode = 'pencil';
  const toastEl = document.getElementById('toast');
  const toastMsg = document.getElementById('toast-msg');
  const toastAction = document.getElementById('toast-action');
  const importInput = document.getElementById('import-input');
  const brandCenterEl = document.getElementById('brand-center');
  const syncStatusChip = document.getElementById('sync-status-chip');
  const syncStatusText = document.getElementById('sync-status-text');
  const accountMenuBtn = document.getElementById('account-menu-btn');
  const accountTriggerDot = document.getElementById('account-trigger-dot');
  const accountTriggerLabel = document.getElementById('account-trigger-label');
  const accountPopover = document.getElementById('account-popover');
  const accountPopTitle = document.getElementById('account-pop-title');
  const accountPopSub = document.getElementById('account-pop-sub');
  const accountPopBadge = document.getElementById('account-pop-badge');
  const accountPopNote = document.getElementById('account-pop-note');
  const accountPopGuestActions = document.getElementById('account-pop-guest-actions');
  const accountPopUserActions = document.getElementById('account-pop-user-actions');
  const accountSigninBtn = document.getElementById('account-signin-btn');
  const accountRegisterBtn = document.getElementById('account-register-btn');
  const accountSyncNowBtn = document.getElementById('account-sync-now-btn');
  const accountReviewGuestBtn = document.getElementById('account-review-guest-btn');
  const accountRestoreBackupBtn = document.getElementById('account-restore-backup-btn');
  const accountSignoutBtn = document.getElementById('account-signout-btn');
  const notesAuthDialog = document.getElementById('notes-auth-dialog');
  const notesTransferDialog = document.getElementById('notes-transfer-dialog');

  const uid = () => 'n_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const getColor = (id) => NOTE_COLORS.find(c => c.id === id) || NOTE_COLORS[0];
  const getSurface = (id) => BOARD_SURFACES.find(s => s.id === id) || BOARD_SURFACES[0];
  const getFont = (id) => FONTS.find(f => f.id === id) || FONTS[0];
  const getFontSize = (id) => FONT_SIZES.find(s => s.id === id) || FONT_SIZES[1];
  const getNote = (id) => state.notes.find(n => n.id === id) || null;
  const maxZ = () => state.notes.reduce((m, n) => Math.max(m, n.z || 1), 0);
  const minZ = () => state.notes.reduce((m, n) => Math.min(m, n.z || 1), 1);

  const snapVal = (v) => state.board.snap ? Math.round(v / GRID_STEP) * GRID_STEP : Math.round(v);

  function formatRelativeTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function formatDateShort(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  /* -------------------------------------------------------------
     Scoped Offline Storage (Guest + Per-UID) & Sync Hooks
     ------------------------------------------------------------- */
  let saveTimer = null;

  function scopeAreaKey(scope, area) {
    const safeScope = typeof scope === 'string' && scope.trim() ? scope.trim() : 'guest';
    return `${SCOPE_KEY_PREFIX}${safeScope}:${area}`;
  }

  function safeReadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }

  function safeWriteJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return localStorage.getItem(key) !== null;
    } catch {
      return false;
    }
  }

  function safeRemoveKey(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore restricted storage errors.
    }
  }

  function readDirtyFlags(scope) {
    const raw = safeReadJson(scopeAreaKey(scope, 'whiteboard_dirty'), null);
    if (!raw || typeof raw !== 'object') {
      return { notes: false, drawings: false, board: false, camera: false };
    }
    return {
      notes: Boolean(raw.notes),
      drawings: Boolean(raw.drawings),
      board: Boolean(raw.board),
      camera: Boolean(raw.camera)
    };
  }

  function writeDirtyFlags(scope, flags) {
    safeWriteJson(scopeAreaKey(scope, 'whiteboard_dirty'), {
      notes: Boolean(flags?.notes),
      drawings: Boolean(flags?.drawings),
      board: Boolean(flags?.board),
      camera: Boolean(flags?.camera)
    });
  }

  function isUntouchedStarter(parsed) {
    if (!parsed || typeof parsed !== 'object') return true;
    if (parsed.hasUserEdits === true) return false;
    if (Array.isArray(parsed.drawings) && parsed.drawings.length > 0) return false;
    if (parsed.deletedNotes && Object.keys(parsed.deletedNotes).length > 0) return false;
    const b = parsed.board || {};
    const defB = defaultState().board;
    if (
      (b.surface && b.surface !== defB.surface) ||
      (b.grid && b.grid !== defB.grid) ||
      Boolean(b.snap) !== defB.snap ||
      (b.defaultColor && b.defaultColor !== defB.defaultColor) ||
      (b.defaultFont && b.defaultFont !== defB.defaultFont) ||
      (b.defaultFontSize && b.defaultFontSize !== defB.defaultFontSize) ||
      (b.defaultMode && b.defaultMode !== defB.defaultMode)
    ) {
      return false;
    }
    if (!Array.isArray(parsed.notes) || parsed.notes.length !== 3) return false;
    const [n0, n1, n2] = parsed.notes;
    return (
      n0?.title === 'Welcome' &&
      n0?.color === 'ivory' &&
      n0?.mode === 'accent' &&
      (
        String(n0?.text || '').startsWith('Welcome to your infinite whiteboard.') ||
        String(n0?.text || '').startsWith('Welcome to your Infinite Board.')
      ) &&
      n1?.title === 'Quick tips' &&
      n1?.color === 'butter' &&
      n1?.mode === 'checklist' &&
      Array.isArray(n1?.items) && n1.items.length === 5 &&
      n2?.title === '' &&
      n2?.color === 'sage' &&
      n2?.mode === 'lined' &&
      String(n2?.text || '').startsWith('N      New note')
    );
  }

  function hasNonDefaultBoard(board) {
    const b = board && typeof board === 'object' ? board : {};
    const defB = defaultState().board;
    return (
      (b.surface && b.surface !== defB.surface) ||
      (b.grid && b.grid !== defB.grid) ||
      (typeof b.snap === 'boolean' && b.snap !== defB.snap) ||
      (b.defaultColor && b.defaultColor !== defB.defaultColor) ||
      (b.defaultFont && b.defaultFont !== defB.defaultFont) ||
      (b.defaultFontSize && b.defaultFontSize !== defB.defaultFontSize) ||
      (b.defaultMode && b.defaultMode !== defB.defaultMode)
    );
  }

  function normalizeLoadedState(parsed) {
    const base = defaultState();
    const deletedNotes = {};
    if (parsed.deletedNotes && typeof parsed.deletedNotes === 'object' && !Array.isArray(parsed.deletedNotes)) {
      for (const [k, v] of Object.entries(parsed.deletedNotes)) {
        if (typeof k === 'string' && k && Number.isFinite(Number(v)) && Number(v) >= 0) {
          deletedNotes[k] = Math.floor(Number(v));
        }
      }
    }
    const rawNotes = Array.isArray(parsed.notes) ? parsed.notes.map(normalizeNote) : [];
    const rawDrawings = Array.isArray(parsed.drawings)
      ? parsed.drawings.filter(d => d && typeof d.d === 'string').slice(0, 20000)
      : [];
    const mergedBoard = Object.assign(base.board, parsed.board || {});
    const hasAnyContent = rawNotes.length > 0 || rawDrawings.length > 0 || hasNonDefaultBoard(mergedBoard);
    const inferredLegacyEdits =
      parsed.hasUserEdits === undefined &&
      hasAnyContent &&
      !isUntouchedStarter(parsed);

    const normalized = {
      initialized: true,
      notes: rawNotes,
      drawings: rawDrawings,
      deletedNotes,
      board: mergedBoard,
      camera: Object.assign(base.camera, parsed.camera || {}),
      hasUserEdits: parsed.hasUserEdits === true || inferredLegacyEdits,
      boardUpdatedAt: Number.isFinite(Number(parsed.boardUpdatedAt)) ? Number(parsed.boardUpdatedAt) : 0,
      cameraUpdatedAt: Number.isFinite(Number(parsed.cameraUpdatedAt)) ? Number(parsed.cameraUpdatedAt) : 0,
      drawingsUpdatedAt: Number.isFinite(Number(parsed.drawingsUpdatedAt)) ? Number(parsed.drawingsUpdatedAt) : 0,
      lastSaved: parsed.lastSaved || Date.now()
    };
    normalized.camera.zoom = clamp(Number(normalized.camera.zoom) || 1, MIN_ZOOM, MAX_ZOOM);
    if (!Number.isFinite(normalized.camera.x)) normalized.camera.x = 0;
    if (!Number.isFinite(normalized.camera.y)) normalized.camera.y = 0;
    return normalized;
  }

  function markChanged(category = 'notes', { edited = true } = {}) {
    const now = Date.now();
    if (category && Object.prototype.hasOwnProperty.call(dirtyFlags, category)) {
      dirtyFlags[category] = true;
    }
    if (category === 'camera') {
      if (!dirtyFlags.notes && !dirtyFlags.drawings && !dirtyFlags.board) {
        lastChangedCategory = 'camera';
      }
    } else if (category) {
      lastChangedCategory = category;
    }
    if (category === 'board') state.boardUpdatedAt = now;
    if (category === 'camera') state.cameraUpdatedAt = now;
    if (category === 'drawings') state.drawingsUpdatedAt = now;
    if (edited) state.hasUserEdits = true;
  }

  function notifyLocalChange(phase, category) {
    for (const listener of localChangeListeners) {
      try {
        listener({ phase, category, scope: activeScope, state, dirtyFlags: { ...dirtyFlags } });
      } catch (err) {
        console.warn('[Therustiva Notes] Sync listener error:', err);
      }
    }
  }

  function renderAccountUi() {
    const statusState = cloudStatus.state || (cloudStatus.authenticated ? 'saved' : 'local');
    const isAuth = Boolean(cloudStatus.authenticated && cloudStatus.username);
    const chipLabel = cloudStatus.label || (isAuth ? 'Saved' : 'Saved locally');

    if (saveDot) {
      saveDot.dataset.state = statusState;
      saveDot.title = cloudStatus.detail || chipLabel;
    }
    if (brandCenterEl) {
      brandCenterEl.title = isAuth
        ? `Signed in as @${cloudStatus.username} · ${chipLabel}`
        : 'Saved locally in this browser';
    }
    if (syncStatusChip) syncStatusChip.dataset.state = statusState;
    if (syncStatusText) syncStatusText.textContent = chipLabel;
    if (syncStatusChip) syncStatusChip.title = cloudStatus.detail || chipLabel;

    if (accountTriggerDot) accountTriggerDot.dataset.state = statusState;
    if (accountMenuBtn) {
      accountMenuBtn.classList.toggle('is-authenticated', isAuth);
      accountMenuBtn.setAttribute(
        'aria-label',
        isAuth ? `Account @${cloudStatus.username}, ${chipLabel}` : `Account menu, ${chipLabel}`
      );
      accountMenuBtn.title = isAuth ? `@${cloudStatus.username} · ${chipLabel}` : 'Saved locally · Sign in or create account';
    }
    if (accountTriggerLabel) {
      accountTriggerLabel.textContent = isAuth ? `@${cloudStatus.username}` : 'Sign in';
    }

    if (accountPopTitle) {
      accountPopTitle.textContent = isAuth ? `@${cloudStatus.username}` : 'Local Infinite Board';
    }
    if (accountPopSub) {
      if (isAuth) {
        accountPopSub.textContent = cloudStatus.lastSyncedAt
          ? `Last synced ${formatRelativeTime(cloudStatus.lastSyncedAt)}`
          : 'Therustiva cloud sync';
      } else {
        accountPopSub.textContent = navigator.onLine === false
          ? 'Offline · Saved on this device'
          : 'Saved locally on this device';
      }
    }
    if (accountPopBadge) {
      accountPopBadge.dataset.state = statusState;
      const badgeMap = {
        local: 'Local',
        saved: 'Synced',
        saving: 'Saving',
        syncing: 'Syncing',
        offline: 'Offline',
        error: 'Attention'
      };
      accountPopBadge.textContent = badgeMap[statusState] || 'Local';
    }
    if (accountPopNote) {
      accountPopNote.textContent = cloudStatus.detail || (
        isAuth
          ? 'Your Infinite Board syncs automatically across devices.'
          : 'Your notes, checklists, and drawings are saved locally in this browser. Sign in or create a Therustiva account to sync across devices.'
      );
    }
    if (accountPopGuestActions) accountPopGuestActions.hidden = isAuth;
    if (accountPopUserActions) accountPopUserActions.hidden = !isAuth;
    if (accountReviewGuestBtn) {
      accountReviewGuestBtn.hidden = !(isAuth && cloudStatus.hasPendingGuestWorkspace);
    }
    if (accountRestoreBackupBtn) {
      accountRestoreBackupBtn.hidden = !(isAuth && cloudStatus.hasRecoverableBackup);
    }
    if (accountSyncNowBtn) {
      accountSyncNowBtn.disabled = statusState === 'syncing' || navigator.onLine === false;
    }
  }

  function updateSaveStatus(saving) {
    if (saving) {
      saveDot.classList.add('is-saving');
      menuStatusText.textContent = 'Saving…';
      if (cloudStatus.authenticated && cloudStatus.state !== 'offline' && cloudStatus.state !== 'error') {
        cloudStatus = {
          ...cloudStatus,
          state: navigator.onLine === false ? 'offline' : 'saving',
          label: navigator.onLine === false ? 'Offline' : 'Saving…'
        };
        renderAccountUi();
      }
    } else {
      saveDot.classList.remove('is-saving');
      const count = state.notes.length;
      const t = formatRelativeTime(state.lastSaved);
      if (cloudStatus.authenticated) {
        menuStatusText.textContent = `${count} note${count === 1 ? '' : 's'} · ${cloudStatus.label || `Saved ${t}`}`;
      } else {
        menuStatusText.textContent = `${count} note${count === 1 ? '' : 's'} · Saved locally ${t}`;
      }
      renderAccountUi();
    }
  }

  function persistNow({ fromRemote = false, triggerCloud = true } = {}) {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (authBootPending && activeScope === 'guest' && !fromRemote) {
      return false;
    }
    state.lastSaved = Date.now();
    const targetKey = scopeAreaKey(activeScope, 'whiteboard_v1');
    const saved = safeWriteJson(targetKey, state);
    if (!saved) {
      if (activeScope === 'guest') {
        menuStatusText.textContent = 'Storage full';
        showToast('Offline storage is full. Export a JSON backup to free space.');
      } else {
        updateSaveStatus(false);
        const persistedCategory = lastChangedCategory;
        lastChangedCategory = 'notes';
        if (!fromRemote && triggerCloud) {
          notifyLocalChange('persisted', persistedCategory);
        }
      }
      return false;
    }
    writeDirtyFlags(activeScope, dirtyFlags);
    updateSaveStatus(false);
    const persistedCategory = lastChangedCategory;
    lastChangedCategory = 'notes';
    if (!fromRemote && triggerCloud) {
      notifyLocalChange('persisted', persistedCategory);
    }
    return true;
  }

  function scheduleSave(delay = 160, category = 'notes', opts = {}) {
    if (authBootPending && activeScope === 'guest') return;
    markChanged(category, opts);
    updateSaveStatus(true);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => persistNow(), delay);
    notifyLocalChange('scheduled', category);
  }

  function loadState(scope = activeScope) {
    activeScope = scope || 'guest';
    const scopedKey = scopeAreaKey(activeScope, 'whiteboard_v1');
    const parsedScoped = safeReadJson(scopedKey, null);
    if (parsedScoped && typeof parsedScoped === 'object' && Array.isArray(parsedScoped.notes)) {
      state = normalizeLoadedState(parsedScoped);
      dirtyFlags = readDirtyFlags(activeScope);
      return;
    }

    if (activeScope === 'guest') {
      const legacyParsed = safeReadJson(LEGACY_STORAGE_KEY, null);
      if (legacyParsed && typeof legacyParsed === 'object' && Array.isArray(legacyParsed.notes)) {
        state = normalizeLoadedState(legacyParsed);
        dirtyFlags = { notes: false, drawings: false, board: false, camera: false };
        if (!authBootPending) {
          // Preserve legacy guest data into scoped guest storage without deleting legacy key prematurely.
          safeWriteJson(scopedKey, state);
        }
        return;
      }
      seedStarterNotes();
      dirtyFlags = { notes: false, drawings: false, board: false, camera: false };
      return;
    }

    state = defaultState();
    state.camera = { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2), zoom: 1 };
    dirtyFlags = { notes: false, drawings: false, board: false, camera: false };
  }

  function normalizeNote(n) {
    return {
      id: n.id || uid(),
      x: Number.isFinite(n.x) ? n.x : 0,
      y: Number.isFinite(n.y) ? n.y : 0,
      w: clamp(Number(n.w) || 248, MIN_NOTE_W, 1200),
      h: clamp(Number(n.h) || 196, MIN_NOTE_H, 1200),
      z: Number.isFinite(n.z) ? n.z : 1,
      title: typeof n.title === 'string' ? n.title : '',
      showTitle: n.showTitle !== false,
      text: typeof n.text === 'string' ? n.text : '',
      mode: NOTE_STYLES.some(s => s.id === n.mode) ? n.mode : 'plain',
      items: Array.isArray(n.items)
        ? n.items.map(it => ({ id: it.id || uid(), text: String(it.text || ''), done: !!it.done }))
        : [],
      color: NOTE_COLORS.some(c => c.id === n.color) ? n.color : 'butter',
      font: FONTS.some(f => f.id === n.font) ? n.font : 'sans',
      fontSize: FONT_SIZES.some(s => s.id === n.fontSize) ? n.fontSize : 'm',
      bold: !!n.bold,
      italic: !!n.italic,
      underline: !!n.underline,
      align: n.align === 'center' ? 'center' : 'left',
      pinned: !!n.pinned,
      createdAt: n.createdAt || Date.now(),
      updatedAt: n.updatedAt || Date.now()
    };
  }

  function buildStarterState() {
    const starter = defaultState();
    const now = Date.now();
    // Center camera nicely around origin
    starter.camera = { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2), zoom: 1 };
    starter.notes = [
      normalizeNote({
        id: uid(),
        x: -425, y: -135, w: 284, h: 256, z: 1,
        title: 'Welcome',
        showTitle: true,
        color: 'ivory',
        font: 'editorial',
        fontSize: 'm',
        mode: 'accent',
        text: 'Welcome to your Infinite Board.\n\nCapture thoughts, plan projects, collect ideas, and keep everything in one calm space.\n\nDouble-click anywhere to create a note. Drag notes to arrange your board, and use the pencil tool to sketch freely. Your work saves automatically in this browser.',
        createdAt: now, updatedAt: now
      }),
      normalizeNote({
        id: uid(),
        x: -105, y: -155, w: 282, h: 278, z: 2,
        title: 'Quick tips',
        showTitle: true,
        color: 'butter',
        font: 'sans',
        fontSize: 'm',
        mode: 'checklist',
        items: [
          { id: uid(), text: 'Double-click the board to add a note', done: false },
          { id: uid(), text: 'Drag notes to organize your ideas', done: false },
          { id: uid(), text: 'Use the pencil and eraser to sketch', done: false },
          { id: uid(), text: 'Scroll or pinch to zoom; hold Space to pan', done: false },
          { id: uid(), text: 'Changes save automatically in this browser', done: true }
        ],
        createdAt: now, updatedAt: now
      }),
      normalizeNote({
        id: uid(),
        x: 215, y: -75, w: 244, h: 204, z: 3,
        title: '',
        showTitle: false,
        color: 'sage',
        font: 'mono',
        fontSize: 's',
        mode: 'lined',
        text: 'N      New note\nSpace  Hold to pan\nCtrl+F Search notes\nCtrl+Z Undo\n\nDelete me when ready.',
        createdAt: now, updatedAt: now
      })
    ];
    return starter;
  }

  function seedStarterNotes() {
    state = buildStarterState();
  }

  /* -------------------------------------------------------------
     Undo / Redo History
     ------------------------------------------------------------- */
  function snapshotNotes() {
    return JSON.stringify({
      notes: state.notes,
      drawings: state.drawings || [],
      deletedNotes: state.deletedNotes || {}
    });
  }

  function pushUndo(prevSnapshot) {
    const snap = prevSnapshot || snapshotNotes();
    if (undoStack.length && undoStack[undoStack.length - 1] === snap) return;
    undoStack.push(snap);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    updateHistoryButtons();
  }

  function restoreHistorySnapshot(snapshot) {
    const prevIds = new Set(state.notes.map(n => n.id));
    const parsed = JSON.parse(snapshot);
    const now = Date.now();
    const restoredNotes = (Array.isArray(parsed) ? parsed : parsed.notes || []).map(normalizeNote);
    const nextDeleted = !Array.isArray(parsed) && parsed.deletedNotes ? { ...parsed.deletedNotes } : { ...(state.deletedNotes || {}) };
    for (const n of restoredNotes) {
      if (!prevIds.has(n.id)) {
        n.updatedAt = Math.max(n.updatedAt || 0, now);
      }
      delete nextDeleted[n.id];
    }
    state.notes = restoredNotes;
    state.drawings = Array.isArray(parsed) ? (state.drawings || []) : (parsed.drawings || []);
    state.deletedNotes = nextDeleted;
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(snapshotNotes());
    restoreHistorySnapshot(undoStack.pop());
    markChanged('notes');
    markChanged('drawings');
    renderDrawings();
    closeNoteMenu();
    syncAllNotesDOM();
    updateHistoryButtons();
    persistNow();
    showToast('Undone');
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshotNotes());
    restoreHistorySnapshot(redoStack.pop());
    markChanged('notes');
    markChanged('drawings');
    renderDrawings();
    closeNoteMenu();
    syncAllNotesDOM();
    updateHistoryButtons();
    persistNow();
    showToast('Redone');
  }

  function updateHistoryButtons() {
    undoBtn.disabled = undoStack.length === 0;
    redoBtn.disabled = redoStack.length === 0;
  }

  /* -------------------------------------------------------------
     Toast Notifications
     ------------------------------------------------------------- */
  let toastTimer = null;
  let toastCallback = null;

  function showToast(message, actionLabel, callback) {
    toastMsg.textContent = message;
    if (actionLabel && typeof callback === 'function') {
      toastAction.textContent = actionLabel;
      toastAction.style.display = 'inline-block';
      toastCallback = callback;
    } else {
      toastAction.style.display = 'none';
      toastCallback = null;
    }
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
    }, actionLabel ? 4200 : 2100);
  }

  toastAction.addEventListener('click', () => {
    if (toastCallback) toastCallback();
    toastEl.classList.remove('is-visible');
  });

  /* -------------------------------------------------------------
     Board Theme, Grid & Camera Transform
     ------------------------------------------------------------- */
  function applyBoardAppearance() {
    const s = getSurface(state.board.surface);
    const root = document.documentElement.style;
    root.setProperty('--board-bg', s.bg);
    root.setProperty('--board-grid-dot', s.dot);
    root.setProperty('--board-grid-line', s.line);
    root.setProperty('--board-grid-major', s.major);
    document.body.classList.toggle('theme-dark', !!s.dark);

    GRID_STYLES.forEach(g => viewport.classList.remove('grid-' + g.id));
    viewport.classList.add('grid-' + state.board.grid);
    updateCameraTransform();
  }

  function updateCameraTransform() {
    const { x, y, zoom } = state.camera;
    world.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${zoom})`;

    // Sync truly infinite crisp background grid with camera pan & zoom
    const step = GRID_STEP * zoom;
    const majorStep = step * 5;
    if (state.board.grid === 'graph') {
      viewport.style.backgroundSize = `${majorStep}px ${majorStep}px, ${majorStep}px ${majorStep}px, ${step}px ${step}px, ${step}px ${step}px`;
      viewport.style.backgroundPosition = `${x}px ${y}px, ${x}px ${y}px, ${x}px ${y}px, ${x}px ${y}px`;
    } else if (state.board.grid === 'dots') {
      viewport.style.backgroundSize = `${step}px ${step}px`;
      viewport.style.backgroundPosition = `${x}px ${y}px`;
    } else if (state.board.grid === 'lines') {
      viewport.style.backgroundSize = `${step}px ${step}px`;
      viewport.style.backgroundPosition = `${x}px ${y}px`;
    } else if (state.board.grid === 'ruled') {
      const rule = Math.max(12, 32 * zoom);
      viewport.style.backgroundSize = `100% ${rule}px`;
      viewport.style.backgroundPosition = `0px ${y}px`;
    } else {
      viewport.style.backgroundSize = '';
      viewport.style.backgroundPosition = '';
    }

    zoomResetBtn.textContent = Math.round(zoom * 100) + '%';

    // Reposition open note burger menu so it hugs the note smoothly
    if (openNoteMenuId) positionNoteMenu(openNoteMenuId);
  }

  function renderDrawings() {
    drawingLayer.innerHTML = '';
    (state.drawings || []).forEach(stroke => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', stroke.d);
      path.setAttribute('stroke', '#000000');
      path.setAttribute('stroke-width', String(stroke.width || 3));
      drawingLayer.appendChild(path);
    });
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - state.camera.x) / state.camera.zoom,
      y: (sy - state.camera.y) / state.camera.zoom
    };
  }

  function zoomAt(factor, sx, sy) {
    camAnim = null;
    const oldZoom = state.camera.zoom;
    const newZoom = clamp(oldZoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (newZoom === oldZoom) return;
    const ratio = newZoom / oldZoom;
    state.camera.x = sx - (sx - state.camera.x) * ratio;
    state.camera.y = sy - (sy - state.camera.y) * ratio;
    state.camera.zoom = newZoom;
    updateCameraTransform();
    scheduleSave(260, 'camera', { edited: false });
  }

  function animateCameraTo(targetX, targetY, targetZoom, duration = 360) {
    camAnim = {
      sx: state.camera.x,
      sy: state.camera.y,
      sz: state.camera.zoom,
      tx: targetX,
      ty: targetY,
      tz: clamp(targetZoom, MIN_ZOOM, MAX_ZOOM),
      start: performance.now(),
      duration
    };
    ensurePhysicsLoop();
  }

  function resetView() {
    animateCameraTo(window.innerWidth / 2, window.innerHeight / 2, 1, 340);
  }

  function fitAllNotes() {
    if (!state.notes.length) {
      resetView();
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of state.notes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    }
    const pad = 96;
    const bw = Math.max(100, maxX - minX);
    const bh = Math.max(100, maxY - minY);
    const vw = window.innerWidth - pad * 2;
    const vh = window.innerHeight - pad * 2 - 40;
    const zoom = clamp(Math.min(vw / bw, vh / bh), MIN_ZOOM, 1.35);
    const cx = minX + bw / 2;
    const cy = minY + bh / 2;
    animateCameraTo(
      window.innerWidth / 2 - cx * zoom,
      window.innerHeight / 2 - cy * zoom - 10,
      zoom,
      380
    );
  }

  function focusNote(noteId) {
    const n = getNote(noteId);
    if (!n) return;
    selectNote(noteId);
    bringNoteToFront(noteId, false);
    const targetZoom = clamp(Math.max(state.camera.zoom, 0.92), 0.75, 1.3);
    const cx = n.x + n.w / 2;
    const cy = n.y + n.h / 2;
    animateCameraTo(
      window.innerWidth / 2 - cx * targetZoom,
      window.innerHeight / 2 - cy * targetZoom,
      targetZoom,
      360
    );
  }

  /* -------------------------------------------------------------
     "Moving in Air" Smooth Physics Engine (rAF)
     ------------------------------------------------------------- */
  function getPhysics(n) {
    let p = physicsMap.get(n.id);
    if (!p) {
      p = { x: n.x, y: n.y, vx: 0, vy: 0, tx: n.x, ty: n.y, scale: 1, tScale: 1, rot: 0, tRot: 0, dragging: false };
      physicsMap.set(n.id, p);
    }
    return p;
  }

  function applyNoteTransform(el, p) {
    const sc = p.scale;
    const rt = p.rot;
    el.style.transform = `translate3d(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px, 0) scale(${sc.toFixed(4)}) rotate(${rt.toFixed(2)}deg)`;
  }

  function ensurePhysicsLoop() {
    if (rafId !== null) return;
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(stepLoop);
  }

  function stepLoop(now) {
    const dt = clamp((now - lastFrameTime) / 1000, 0.001, 0.05);
    lastFrameTime = now;
    let keepRunning = false;

    // 1. Camera smooth easing
    if (camAnim) {
      const t = clamp((now - camAnim.start) / camAnim.duration, 0, 1);
      // easeOutQuart
      const e = 1 - Math.pow(1 - t, 4);
      state.camera.x = camAnim.sx + (camAnim.tx - camAnim.sx) * e;
      state.camera.y = camAnim.sy + (camAnim.ty - camAnim.sy) * e;
      state.camera.zoom = camAnim.sz + (camAnim.tz - camAnim.sz) * e;
      updateCameraTransform();
      if (t >= 1) {
        camAnim = null;
        scheduleSave(200, 'camera', { edited: false });
      } else {
        keepRunning = true;
      }
    }

    // 2. Floating note physics (silky damping + subtle air tilt)
    for (const [id, p] of physicsMap.entries()) {
      const el = noteEls.get(id);
      if (!el) {
        physicsMap.delete(id);
        continue;
      }

      const prevX = p.x;
      const followRate = p.dragging ? 24 : 14;
      const factor = 1 - Math.exp(-followRate * dt);
      const scaleFactor = 1 - Math.exp(-18 * dt);
      const rotFactor = 1 - Math.exp(-12 * dt);

      p.x += (p.tx - p.x) * factor;
      p.y += (p.ty - p.y) * factor;

      // Air tilt proportional to horizontal velocity while moving in air
      const instantVx = (p.x - prevX) / dt;
      if (p.dragging) {
        p.tRot = clamp(instantVx * 0.0042, -4.5, 4.5);
        p.tScale = 1.032;
      } else {
        p.tRot = 0;
        p.tScale = 1;
      }

      p.scale += (p.tScale - p.scale) * scaleFactor;
      p.rot += (p.tRot - p.rot) * rotFactor;

      const settled =
        !p.dragging &&
        Math.abs(p.tx - p.x) < 0.08 &&
        Math.abs(p.ty - p.y) < 0.08 &&
        Math.abs(p.tScale - p.scale) < 0.0008 &&
        Math.abs(p.rot) < 0.04;

      if (settled) {
        p.x = p.tx;
        p.y = p.ty;
        p.scale = 1;
        p.rot = 0;
        applyNoteTransform(el, p);
        physicsMap.delete(id);
      } else {
        applyNoteTransform(el, p);
        if (openNoteMenuId === id) positionNoteMenu(id);
        keepRunning = true;
      }
    }

    if (keepRunning) {
      rafId = requestAnimationFrame(stepLoop);
    } else {
      rafId = null;
    }
  }

  function animateNoteTo(n, tx, ty) {
    const p = getPhysics(n);
    p.tx = tx;
    p.ty = ty;
    n.x = tx;
    n.y = ty;
    ensurePhysicsLoop();
  }

  /* -------------------------------------------------------------
     Note Rendering & Updates
     ------------------------------------------------------------- */
  function updateEmptyHint() {
    emptyHint.classList.toggle('visible', state.notes.length === 0);
  }

  function applyNoteStyles(el, n) {
    const c = getColor(n.color);
    const f = getFont(n.font);
    const fs = getFontSize(n.fontSize);

    el.style.width = n.w + 'px';
    el.style.height = n.h + 'px';
    el.style.zIndex = String(n.z);
    el.style.fontFamily = f.stack;
    el.style.setProperty('--note-bg', c.bg);
    el.style.setProperty('--note-fg', c.fg);
    el.style.setProperty('--note-border', c.border);
    el.style.setProperty('--note-subtle', c.subtle);
    el.style.setProperty('--note-rule', c.rule);
    el.style.setProperty('--note-selected-border', c.dark ? 'rgba(255,255,255,0.42)' : 'rgba(28,28,24,0.34)');
    el.style.setProperty('--note-fs', fs.px + 'px');
    el.style.setProperty('--line-step', fs.line + 'px');
    el.style.setProperty('--note-fw', n.bold ? '650' : '400');
    el.style.setProperty('--note-fst', n.italic ? 'italic' : 'normal');
    el.style.setProperty('--note-td', n.underline ? 'underline' : 'none');
    el.style.setProperty('--note-ta', n.align);

    el.classList.toggle('is-selected', selectedNoteId === n.id);
    el.classList.toggle('is-pinned', !!n.pinned);
    el.classList.toggle('style-lined', n.mode === 'lined');
    el.classList.toggle('style-accent', n.mode === 'accent');

    if (!physicsMap.has(n.id)) {
      el.style.transform = `translate3d(${n.x}px, ${n.y}px, 0)`;
    }

    const burger = el.querySelector('.note-burger-btn');
    if (burger) burger.classList.toggle('is-open', openNoteMenuId === n.id);

    if (n.mode === 'checklist') {
      requestAnimationFrame(() => {
        el.querySelectorAll('.check-input').forEach(t => {
          t.style.height = 'auto';
          t.style.height = t.scrollHeight + 'px';
        });
      });
    }
  }

  function getNoteRenderSignature(n) {
    return JSON.stringify([
      n.w, n.h, n.z, n.title, n.showTitle, n.text, n.mode,
      n.items, n.color, n.font, n.fontSize,
      n.bold, n.italic, n.underline, n.align, n.pinned
    ]);
  }

  function refreshNoteSignature(n) {
    renderedNoteSigs.set(n.id, getNoteRenderSignature(n));
  }

  function renderNoteHeader(el, n) {
    const header = el.querySelector('.note-header');
    header.innerHTML = '';

    const grip = document.createElement('span');
    grip.className = 'note-grip';
    grip.innerHTML = ICONS.grip;
    header.appendChild(grip);

    const pinBadge = document.createElement('span');
    pinBadge.className = 'note-pin-badge';
    pinBadge.title = 'Pinned (locked in place)';
    pinBadge.innerHTML = ICONS.pin;
    header.appendChild(pinBadge);

    if (n.showTitle) {
      const titleInput = document.createElement('input');
      titleInput.className = 'note-title';
      titleInput.type = 'text';
      titleInput.placeholder = 'Title';
      titleInput.value = n.title;
      titleInput.spellcheck = false;
      titleInput.addEventListener('pointerdown', e => e.stopPropagation());
      titleInput.addEventListener('focus', () => selectNote(n.id));
      titleInput.addEventListener('input', () => {
        n.title = titleInput.value;
        n.updatedAt = Date.now();
        refreshNoteSignature(n);
        scheduleSave();
      });
      titleInput.addEventListener('keydown', e => {
        if (e.key === 'Escape') titleInput.blur();
      });
      header.appendChild(titleInput);
    } else {
      const spacer = document.createElement('div');
      spacer.className = 'note-spacer';
      header.appendChild(spacer);
    }

    if (n.mode === 'checklist' && n.items.length) {
      const done = n.items.filter(i => i.done).length;
      const count = document.createElement('span');
      count.className = 'note-meta-count';
      count.textContent = `${done}/${n.items.length}`;
      header.appendChild(count);
    }

    const burger = document.createElement('button');
    burger.className = 'note-burger-btn' + (openNoteMenuId === n.id ? ' is-open' : '');
    burger.type = 'button';
    burger.title = 'Note options';
    burger.setAttribute('aria-label', 'Note options');
    burger.innerHTML = ICONS.burger;
    burger.addEventListener('pointerdown', e => e.stopPropagation());
    burger.addEventListener('click', e => {
      e.stopPropagation();
      toggleNoteMenu(n.id);
    });
    header.appendChild(burger);
  }

  function renderNoteBody(el, n) {
    const body = el.querySelector('.note-body');
    body.innerHTML = '';

    if (n.mode === 'checklist') {
      const list = document.createElement('div');
      list.className = 'note-checklist';

      n.items.forEach((item, idx) => {
        const row = document.createElement('div');
        row.className = 'check-item' + (item.done ? ' is-done' : '');

        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'check-toggle';
        toggle.innerHTML = item.done ? ICONS.checkDone : ICONS.checkEmpty;
        toggle.setAttribute('aria-label', item.done ? 'Mark incomplete' : 'Mark complete');
        toggle.addEventListener('pointerdown', e => e.stopPropagation());
        toggle.addEventListener('click', e => {
          e.stopPropagation();
          item.done = !item.done;
          n.updatedAt = Date.now();
          renderNoteHeader(el, n);
          renderNoteBody(el, n);
          refreshNoteSignature(n);
          scheduleSave();
        });

        const inp = document.createElement('textarea');
        inp.rows = 1;
        inp.className = 'check-input';
        inp.value = item.text;
        inp.placeholder = 'Task…';
        const autoFit = () => {
          inp.style.height = 'auto';
          inp.style.height = inp.scrollHeight + 'px';
        };
        inp.addEventListener('pointerdown', e => e.stopPropagation());
        inp.addEventListener('focus', () => selectNote(n.id));
        inp.addEventListener('input', () => {
          item.text = inp.value;
          n.updatedAt = Date.now();
          autoFit();
          refreshNoteSignature(n);
          scheduleSave();
        });
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            const newItem = { id: uid(), text: '', done: false };
            n.items.splice(idx + 1, 0, newItem);
            n.updatedAt = Date.now();
            renderNoteHeader(el, n);
            renderNoteBody(el, n);
            refreshNoteSignature(n);
            scheduleSave();
            const inputs = el.querySelectorAll('.check-input');
            if (inputs[idx + 1]) inputs[idx + 1].focus();
          } else if (e.key === 'Backspace' && inp.value === '' && n.items.length > 1) {
            e.preventDefault();
            n.items.splice(idx, 1);
            n.updatedAt = Date.now();
            renderNoteHeader(el, n);
            renderNoteBody(el, n);
            refreshNoteSignature(n);
            scheduleSave();
            const inputs = el.querySelectorAll('.check-input');
            const focusIdx = Math.max(0, idx - 1);
            if (inputs[focusIdx]) inputs[focusIdx].focus();
          } else if (e.key === 'Escape') {
            inp.blur();
          }
        });
        requestAnimationFrame(autoFit);

        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'check-del';
        del.innerHTML = ICONS.x;
        del.title = 'Remove item';
        del.addEventListener('pointerdown', e => e.stopPropagation());
        del.addEventListener('click', e => {
          e.stopPropagation();
          n.items.splice(idx, 1);
          n.updatedAt = Date.now();
          renderNoteHeader(el, n);
          renderNoteBody(el, n);
          refreshNoteSignature(n);
          scheduleSave();
        });

        row.appendChild(toggle);
        row.appendChild(inp);
        row.appendChild(del);
        list.appendChild(row);
      });

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'check-add-btn';
      addBtn.innerHTML = `${ICONS.plus}<span>Add item</span>`;
      addBtn.addEventListener('pointerdown', e => e.stopPropagation());
      addBtn.addEventListener('click', e => {
        e.stopPropagation();
        n.items.push({ id: uid(), text: '', done: false });
        n.updatedAt = Date.now();
        renderNoteHeader(el, n);
        renderNoteBody(el, n);
        refreshNoteSignature(n);
        scheduleSave();
        const inputs = el.querySelectorAll('.check-input');
        if (inputs.length) inputs[inputs.length - 1].focus();
      });
      list.appendChild(addBtn);
      body.appendChild(list);
    } else {
      const ta = document.createElement('textarea');
      ta.className = 'note-text';
      ta.placeholder = 'Write a note…';
      ta.value = n.text;
      ta.addEventListener('pointerdown', e => {
        if (boardTool === 'pan' || spaceHeld) return;
        e.stopPropagation();
      });
      ta.addEventListener('focus', () => selectNote(n.id));
      ta.addEventListener('input', () => {
        n.text = ta.value;
        n.updatedAt = Date.now();
        refreshNoteSignature(n);
        scheduleSave();
      });
      ta.addEventListener('keydown', e => {
        if (e.key === 'Escape') ta.blur();
      });
      body.appendChild(ta);
    }
  }

  function createNoteElement(n, animateSpawn = false) {
    const el = document.createElement('article');
    el.className = 'note' + (animateSpawn ? ' is-spawning' : '');
    el.dataset.id = n.id;

    const header = document.createElement('div');
    header.className = 'note-header';
    const body = document.createElement('div');
    body.className = 'note-body';
    const date = document.createElement('div');
    date.className = 'note-date';
    date.textContent = formatDateShort(n.updatedAt);
    const resize = document.createElement('div');
    resize.className = 'note-resize';
    resize.innerHTML = ICONS.resize;
    resize.title = 'Resize';

    el.appendChild(header);
    el.appendChild(body);
    el.appendChild(date);
    el.appendChild(resize);

    applyNoteStyles(el, n);
    renderNoteHeader(el, n);
    renderNoteBody(el, n);

    // Drag start (smooth "moving in air")
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      if (boardTool === 'pan' || spaceHeld) return; // let viewport handle panning
      if (e.target.closest('.note-burger-btn') || e.target.closest('.note-resize')) return;
      if (e.target.closest('.note-text') || e.target.closest('.note-title') || e.target.closest('.check-input') || e.target.closest('button')) return;

      e.stopPropagation();
      selectNote(n.id);
      bringNoteToFront(n.id, false);
      if (n.pinned) return;

      if (openNoteMenuId && openNoteMenuId !== n.id) closeNoteMenu();
      closeBoardMenu();

      const p = getPhysics(n);
      p.dragging = true;
      p.tx = n.x;
      p.ty = n.y;
      el.classList.add('is-dragging');
      el.setPointerCapture(e.pointerId);

      const startWorld = screenToWorld(e.clientX, e.clientY);
      activeDrag = {
        id: n.id,
        el,
        pointerId: e.pointerId,
        offsetX: startWorld.x - n.x,
        offsetY: startWorld.y - n.y,
        startX: n.x,
        startY: n.y,
        prevSnapshot: snapshotNotes(),
        lastClientX: e.clientX,
        lastClientY: e.clientY,
        lastTime: performance.now(),
        vx: 0,
        vy: 0,
        moved: false
      };
      ensurePhysicsLoop();
    });

    // Resize start
    resize.addEventListener('pointerdown', e => {
      if (e.button !== 0 || n.pinned) return;
      e.stopPropagation();
      selectNote(n.id);
      bringNoteToFront(n.id, false);
      resize.setPointerCapture(e.pointerId);
      activeResize = {
        id: n.id,
        el,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startW: n.w,
        startH: n.h,
        prevSnapshot: snapshotNotes(),
        changed: false
      };
    });

    resize.addEventListener('pointermove', e => {
      if (!activeResize || activeResize.id !== n.id || activeResize.pointerId !== e.pointerId) return;
      const dx = (e.clientX - activeResize.startClientX) / state.camera.zoom;
      const dy = (e.clientY - activeResize.startClientY) / state.camera.zoom;
      const nw = snapVal(clamp(activeResize.startW + dx, MIN_NOTE_W, 1200));
      const nh = snapVal(clamp(activeResize.startH + dy, MIN_NOTE_H, 1200));
      if (nw !== n.w || nh !== n.h) {
        activeResize.changed = true;
        n.w = nw;
        n.h = nh;
        el.style.width = nw + 'px';
        el.style.height = nh + 'px';
        el.querySelectorAll('.check-input').forEach(t => {
          t.style.height = 'auto';
          t.style.height = t.scrollHeight + 'px';
        });
        if (openNoteMenuId === n.id) positionNoteMenu(n.id);
      }
    });

    const endResize = e => {
      if (!activeResize || activeResize.id !== n.id || activeResize.pointerId !== e.pointerId) return;
      try { resize.releasePointerCapture(e.pointerId); } catch {}
      if (activeResize.changed) {
        pushUndo(activeResize.prevSnapshot);
        n.updatedAt = Date.now();
        refreshNoteSignature(n);
        const dateEl = el.querySelector('.note-date');
        if (dateEl) dateEl.textContent = formatDateShort(n.updatedAt);
        markChanged('notes');
        persistNow();
      }
      activeResize = null;
    };
    resize.addEventListener('pointerup', endResize);
    resize.addEventListener('pointercancel', endResize);

    if (animateSpawn) {
      const p = getPhysics(n);
      p.scale = 0.88;
      p.tScale = 1;
      p.rot = (Math.random() - 0.5) * 3.5;
      p.tRot = 0;
      applyNoteTransform(el, p);
      ensurePhysicsLoop();
    }

    return el;
  }

  function syncAllNotesDOM({ preserveFocused = false } = {}) {
    const aliveIds = new Set(state.notes.map(n => n.id));
    for (const [id, el] of noteEls.entries()) {
      if (!aliveIds.has(id)) {
        el.remove();
        noteEls.delete(id);
        physicsMap.delete(id);
        renderedNoteSigs.delete(id);
      }
    }
    const activeEl = preserveFocused ? document.activeElement : null;
    const focusedNoteEl = activeEl && activeEl.closest ? activeEl.closest('.note') : null;
    const focusedNoteId = focusedNoteEl ? focusedNoteEl.dataset.id : null;

    for (const n of state.notes) {
      const nextSig = getNoteRenderSignature(n);
      let el = noteEls.get(n.id);
      if (!el) {
        el = createNoteElement(n, false);
        notesLayer.appendChild(el);
        noteEls.set(n.id, el);
        renderedNoteSigs.set(n.id, nextSig);
      } else {
        applyNoteStyles(el, n);
        if (renderedNoteSigs.get(n.id) !== nextSig) {
          if (preserveFocused && focusedNoteId === n.id) {
            const wasTitle = activeEl.classList.contains('note-title');
            const wasText = activeEl.classList.contains('note-text');
            const wasCheck = activeEl.classList.contains('check-input');
            const checkIdx = wasCheck
              ? Array.prototype.indexOf.call(el.querySelectorAll('.check-input'), activeEl)
              : -1;
            const selStart = typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;
            const selEnd = typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null;
            renderNoteHeader(el, n);
            renderNoteBody(el, n);
            const restored = wasTitle
              ? el.querySelector('.note-title')
              : wasText
                ? el.querySelector('.note-text')
                : wasCheck && checkIdx >= 0
                  ? el.querySelectorAll('.check-input')[checkIdx] || null
                  : null;
            if (restored) {
              restored.focus();
              if (selStart !== null && selEnd !== null && typeof restored.setSelectionRange === 'function') {
                const maxLen = restored.value.length;
                restored.setSelectionRange(Math.min(selStart, maxLen), Math.min(selEnd, maxLen));
              }
            }
          } else {
            renderNoteHeader(el, n);
            renderNoteBody(el, n);
          }
          renderedNoteSigs.set(n.id, nextSig);
        }
        const dateEl = el.querySelector('.note-date');
        if (dateEl) dateEl.textContent = formatDateShort(n.updatedAt);
      }
    }
    updateEmptyHint();
  }

  function selectNote(id) {
    if (selectedNoteId === id) return;
    const prevEl = selectedNoteId ? noteEls.get(selectedNoteId) : null;
    if (prevEl) prevEl.classList.remove('is-selected');
    selectedNoteId = id;
    const nextEl = id ? noteEls.get(id) : null;
    if (nextEl) nextEl.classList.add('is-selected');
  }

  function bringNoteToFront(id, record = true) {
    const n = getNote(id);
    if (!n) return;
    const top = maxZ();
    if (n.z >= top && state.notes.filter(x => x.z === top).length === 1) return;
    if (record) pushUndo();
    n.z = top + 1;
    const el = noteEls.get(id);
    if (el) el.style.zIndex = String(n.z);
    if (record) {
      refreshNoteSignature(n);
      markChanged('notes');
      persistNow();
    }
  }

  function sendNoteToBack(id) {
    const n = getNote(id);
    if (!n) return;
    pushUndo();
    const bottom = minZ();
    n.z = Math.max(1, bottom - 1);
    if (bottom <= 1) {
      state.notes.forEach(x => { if (x.id !== id) x.z += 1; });
      n.z = 1;
    }
    state.notes.forEach(x => {
      const el = noteEls.get(x.id);
      if (el) el.style.zIndex = String(x.z);
      refreshNoteSignature(x);
    });
    markChanged('notes');
    persistNow();
  }

  /* -------------------------------------------------------------
     Note CRUD Operations
     ------------------------------------------------------------- */
  function addNoteAt(wx, wy, opts = {}) {
    pushUndo();
    const w = opts.w || 248;
    const h = opts.h || 194;
    const x = snapVal(wx - w / 2);
    const y = snapVal(wy - h / 2);
    const mode = opts.mode || state.board.defaultMode || 'plain';
    const note = normalizeNote({
      id: uid(),
      x, y, w, h,
      z: maxZ() + 1,
      title: opts.title || '',
      showTitle: true,
      text: opts.text || '',
      mode,
      items: mode === 'checklist' ? [{ id: uid(), text: '', done: false }] : [],
      color: opts.color || state.board.defaultColor,
      font: opts.font || state.board.defaultFont,
      fontSize: opts.fontSize || state.board.defaultFontSize,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    state.notes.push(note);
    if (state.deletedNotes) delete state.deletedNotes[note.id];
    const el = createNoteElement(note, true);
    notesLayer.appendChild(el);
    noteEls.set(note.id, el);
    renderedNoteSigs.set(note.id, getNoteRenderSignature(note));
    selectNote(note.id);
    updateEmptyHint();
    markChanged('notes');
    persistNow();

    setTimeout(() => {
      const focusTarget = el.querySelector('.note-text') || el.querySelector('.check-input');
      if (focusTarget) focusTarget.focus();
    }, 30);
    return note;
  }

  function addNoteCenter() {
    const c = screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
    // Gentle cascade so repeated "+ Note" clicks don't stack invisibly
    const jitter = (state.notes.length % 5 - 2) * 20;
    addNoteAt(c.x + jitter, c.y + jitter);
  }

  function duplicateNote(id) {
    const orig = getNote(id);
    if (!orig) return;
    pushUndo();
    const copy = normalizeNote({
      ...JSON.parse(JSON.stringify(orig)),
      id: uid(),
      x: orig.x + 28,
      y: orig.y + 28,
      z: maxZ() + 1,
      pinned: false,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    state.notes.push(copy);
    if (state.deletedNotes) delete state.deletedNotes[copy.id];
    const el = createNoteElement(copy, true);
    notesLayer.appendChild(el);
    noteEls.set(copy.id, el);
    renderedNoteSigs.set(copy.id, getNoteRenderSignature(copy));
    selectNote(copy.id);
    closeNoteMenu();
    markChanged('notes');
    persistNow();
    showToast('Note duplicated');
  }

  function deleteNote(id) {
    const n = getNote(id);
    if (!n) return;
    const prevSnapshot = snapshotNotes();
    pushUndo(prevSnapshot);
    if (openNoteMenuId === id) closeNoteMenu();
    if (selectedNoteId === id) selectedNoteId = null;

    const el = noteEls.get(id);
    state.notes = state.notes.filter(x => x.id !== id);
    if (!state.deletedNotes) state.deletedNotes = {};
    state.deletedNotes[id] = Date.now();
    updateEmptyHint();
    markChanged('notes');
    persistNow();

    if (el) {
      noteEls.delete(id);
      physicsMap.delete(id);
      renderedNoteSigs.delete(id);
      el.classList.add('is-deleting');
      el.style.transform += ' scale(0.92)';
      setTimeout(() => {
        el.remove();
      }, 190);
    }

    showToast('Note deleted', 'Undo', () => undo());
  }

  function switchNoteMode(n, newMode) {
    if (n.mode === newMode) return;
    pushUndo();
    if (newMode === 'checklist' && n.mode !== 'checklist') {
      const lines = n.text.split('\n').map(l => l.trim()).filter(Boolean);
      n.items = lines.length
        ? lines.map(l => ({ id: uid(), text: l.replace(/^[-*\[\]xX\s]+(?=\S)/, '').trim() || l, done: /^\[[xX]\]/.test(l) }))
        : [{ id: uid(), text: '', done: false }];
    } else if (n.mode === 'checklist' && newMode !== 'checklist') {
      n.text = n.items.map(i => i.text).filter(Boolean).join('\n');
    }
    n.mode = newMode;
    n.updatedAt = Date.now();
    const el = noteEls.get(n.id);
    if (el) {
      applyNoteStyles(el, n);
      renderNoteHeader(el, n);
      renderNoteBody(el, n);
      renderedNoteSigs.set(n.id, getNoteRenderSignature(n));
    }
    markChanged('notes');
    persistNow();
    renderNoteMenu(n.id);
  }

  function copyNoteText(n) {
    const content = [];
    if (n.showTitle && n.title.trim()) content.push(n.title.trim());
    if (n.mode === 'checklist') {
      content.push(n.items.map(i => `${i.done ? '[x]' : '[ ]'} ${i.text}`).join('\n'));
    } else if (n.text.trim()) {
      content.push(n.text);
    }
    const text = content.join('\n\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast('Copied to clipboard')).catch(() => fallbackCopy(text));
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast('Copied to clipboard'); } catch {}
    ta.remove();
  }

  function autoTidyNotes() {
    if (!state.notes.length) return;
    pushUndo();
    const sorted = [...state.notes].sort((a, b) => (a.y - b.y) || (a.x - b.x));
    const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(sorted.length))));
    const gap = 28;
    const cellW = 264;
    const startX = -((cols * cellW + (cols - 1) * gap) / 2);
    let yCursor = -Math.max(160, Math.ceil(sorted.length / cols) * 120);

    for (let i = 0; i < sorted.length; i += cols) {
      const row = sorted.slice(i, i + cols);
      let rowH = 0;
      row.forEach((n, colIdx) => {
        if (!n.pinned) {
          animateNoteTo(n, Math.round(startX + colIdx * (cellW + gap)), Math.round(yCursor));
        }
        rowH = Math.max(rowH, n.h);
      });
      yCursor += rowH + gap;
    }
    markChanged('notes');
    persistNow();
    setTimeout(fitAllNotes, 220);
    showToast('Notes tidied');
  }

  /* -------------------------------------------------------------
     Global Pointer Dragging & Canvas Panning
     ------------------------------------------------------------- */
  window.addEventListener('pointermove', e => {
    // Handle dragging a note through the air
    if (activeDrag && activeDrag.pointerId === e.pointerId) {
      const n = getNote(activeDrag.id);
      if (!n) return;
      const p = getPhysics(n);
      const wpt = screenToWorld(e.clientX, e.clientY);
      const tx = wpt.x - activeDrag.offsetX;
      const ty = wpt.y - activeDrag.offsetY;
      p.tx = tx;
      p.ty = ty;
      n.x = tx;
      n.y = ty;
      activeDrag.moved = true;

      const now = performance.now();
      const dt = Math.max(8, now - activeDrag.lastTime);
      activeDrag.vx = ((e.clientX - activeDrag.lastClientX) / state.camera.zoom) / dt * 16.6;
      activeDrag.vy = ((e.clientY - activeDrag.lastClientY) / state.camera.zoom) / dt * 16.6;
      activeDrag.lastClientX = e.clientX;
      activeDrag.lastClientY = e.clientY;
      activeDrag.lastTime = now;
      ensurePhysicsLoop();
    }
  });

  function finishDrag(e) {
    if (!activeDrag || activeDrag.pointerId !== e.pointerId) return;
    const { id, el, prevSnapshot, moved, vx, vy } = activeDrag;
    try { el.releasePointerCapture(e.pointerId); } catch {}
    el.classList.remove('is-dragging');

    const n = getNote(id);
    if (n && moved) {
      const p = getPhysics(n);
      p.dragging = false;
      // Subtle airy momentum glide on release (unless snapped to grid)
      if (state.board.snap) {
        p.tx = snapVal(n.x);
        p.ty = snapVal(n.y);
      } else {
        const momentum = 3.2;
        p.tx = Math.round(n.x + clamp(vx * momentum, -95, 95));
        p.ty = Math.round(n.y + clamp(vy * momentum, -95, 95));
      }
      n.x = p.tx;
      n.y = p.ty;
      n.updatedAt = Date.now();
      pushUndo(prevSnapshot);
      ensurePhysicsLoop();
      markChanged('notes');
      persistNow();
    } else if (n) {
      const p = getPhysics(n);
      p.dragging = false;
      p.tScale = 1;
      p.tRot = 0;
      ensurePhysicsLoop();
    }
    activeDrag = null;
  }

  window.addEventListener('pointerup', finishDrag);
  window.addEventListener('pointercancel', finishDrag);

  /* Pencil and partial-stroke eraser. Both operate in board/world coordinates. */
  function eraseAt(worldPoint) {
    const radius = (eraserSize / 2) / state.camera.zoom;
    let changed = false;
    const kept = [];
    for (const stroke of (state.drawings || [])) {
      const matches = [...stroke.d.matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)];
      if (!matches.length) { kept.push(stroke); continue; }
      const pts = matches.map(m => ({x:Number(m[1]), y:Number(m[2])}));
      let strokeChanged = false;
      let segment = [];
      const flush = () => {
        if (segment.length > 1) kept.push({...stroke, d: segment.map((pt,i) => `${i ? 'L' : 'M'} ${pt.x} ${pt.y}`).join(' ')});
        segment = [];
      };
      for (const pt of pts) {
        if (Math.hypot(pt.x-worldPoint.x, pt.y-worldPoint.y) <= radius + (Number(stroke.width)||3)/2) {
          changed = true; strokeChanged = true; flush();
        } else segment.push(pt);
      }
      flush();
      if (!strokeChanged && pts.length === 1) kept.push(stroke);
    }
    if (changed) {
      if (eraserGesture && !eraserGesture.pushed) {
        pushUndo(eraserGesture.prevSnapshot);
        eraserGesture.pushed = true;
      }
      state.drawings = kept;
      renderDrawings();
      scheduleSave(80, 'drawings');
    }
    return changed;
  }

  viewport.addEventListener('pointerdown', e => {
    if (boardTool !== 'draw' || e.button !== 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const p = screenToWorld(e.clientX, e.clientY);
    if (drawMode === 'eraser') {
      eraserGesture = { pointerId: e.pointerId, prevSnapshot: snapshotNotes(), pushed: false };
      try { viewport.setPointerCapture(e.pointerId); } catch {}
      eraseAt(p);
      return;
    }
    // A stationary tap/click exits drawing; a drag draws. Touch uses the same pointer path.
    activeStroke = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false, startWorld: p, d: '', color: '#000000', width: penSize, element: null };
    const pointerId = e.pointerId, sx = e.clientX, sy = e.clientY;
    clearTimeout(drawHoldPanTimer);
    drawHoldPanTimer = setTimeout(() => {
      if (!activeStroke || activeStroke.pointerId !== pointerId || activeStroke.moved) return;
      activeStroke = null;
      activePan = { pointerId, startX: sx, startY: sy, camX: state.camera.x, camY: state.camera.y };
      viewport.classList.add('is-panning');
    }, 260);
    try { viewport.setPointerCapture(e.pointerId); } catch {}
  }, true);

  viewport.addEventListener('pointermove', e => {
    if (boardTool !== 'draw') return;
    if (drawMode === 'eraser') {
      eraserCursorRing.classList.add('visible');
      const diameter = eraserSize;
      eraserCursorRing.style.width = diameter + 'px';
      eraserCursorRing.style.height = diameter + 'px';
      eraserCursorRing.style.left = e.clientX + 'px';
      eraserCursorRing.style.top = e.clientY + 'px';
      if ((eraserGesture && eraserGesture.pointerId === e.pointerId) || (e.buttons & 1)) {
        eraseAt(screenToWorld(e.clientX, e.clientY));
      }
      return;
    }
    eraserCursorRing.classList.remove('visible');
    if (!activeStroke || activeStroke.pointerId !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - activeStroke.startX, e.clientY - activeStroke.startY);
    if (!activeStroke.moved && moved < 4) return;
    clearTimeout(drawHoldPanTimer);
    if (!activeStroke.moved) {
      activeStroke.moved = true;
      pushUndo();
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      activeStroke.d = `M ${activeStroke.startWorld.x} ${activeStroke.startWorld.y}`;
      path.setAttribute('d', activeStroke.d);
      path.setAttribute('stroke', '#000000');
      path.setAttribute('stroke-width', String(activeStroke.width));
      drawingLayer.appendChild(path);
      activeStroke.element = path;
    }
    const p = screenToWorld(e.clientX, e.clientY);
    activeStroke.d += ` L ${p.x} ${p.y}`;
    activeStroke.element.setAttribute('d', activeStroke.d);
  }, true);

  document.addEventListener('pointermove', e => {
    if (boardTool === 'draw' && drawMode === 'eraser') {
      eraserCursorRing.classList.add('visible');
      eraserCursorRing.style.width = eraserSize + 'px';
      eraserCursorRing.style.height = eraserSize + 'px';
      eraserCursorRing.style.left = e.clientX + 'px';
      eraserCursorRing.style.top = e.clientY + 'px';
    }
  });

  function finishStroke(e) {
    if (eraserGesture && (!e || eraserGesture.pointerId === e.pointerId)) {
      const pid = eraserGesture.pointerId;
      eraserGesture = null;
      try { viewport.releasePointerCapture(pid); } catch {}
      if (e && e.pointerType && e.pointerType !== 'mouse') {
        eraserCursorRing.classList.remove('visible');
      }
    }
    if (!activeStroke || (e && activeStroke.pointerId !== e.pointerId)) return;
    const strokeState = activeStroke;
    activeStroke = null;
    clearTimeout(drawHoldPanTimer);
    try { viewport.releasePointerCapture(strokeState.pointerId); } catch {}
    if (!strokeState.moved) { setTool('select'); return; }
    const { element, pointerId, startX, startY, moved, startWorld, ...stroke } = strokeState;
    if (!state.drawings) state.drawings = [];
    state.drawings.push(stroke);
    scheduleSave(80, 'drawings');
  }
  window.addEventListener('pointerup', finishStroke);
  window.addEventListener('pointercancel', finishStroke);

  viewport.addEventListener('contextmenu', e => {
    if (boardTool === 'draw') {
      e.preventDefault();
      setTool('select');
    }
  });

  /* Canvas Panning & Multi-touch Pinch Zoom */
  viewport.addEventListener('pointerdown', e => {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 2) {
      activePan = null;
      const pts = [...activePointers.values()];
      pinchState = {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
        cx: (pts[0].x + pts[1].x) / 2,
        cy: (pts[0].y + pts[1].y) / 2
      };
      return;
    }

    const isMiddle = e.button === 1;
    const isEmptyClick = e.target === viewport || e.target === world || e.target === notesLayer;
    if (isMiddle || boardTool === 'pan' || spaceHeld || (e.button === 0 && isEmptyClick)) {
      if (isEmptyClick && e.button === 0) {
        selectNote(null);
        closeNoteMenu();
        closeBoardMenu();
      }
      camAnim = null;
      activePan = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        camX: state.camera.x,
        camY: state.camera.y
      };
      viewport.classList.add('is-panning');
      try { viewport.setPointerCapture(e.pointerId); } catch {}
    }
  });

  viewport.addEventListener('pointermove', e => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activePointers.size === 2 && pinchState) {
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const cx = (pts[0].x + pts[1].x) / 2;
      const cy = (pts[0].y + pts[1].y) / 2;
      if (pinchState.dist > 8) {
        state.camera.x += cx - pinchState.cx;
        state.camera.y += cy - pinchState.cy;
        zoomAt(dist / pinchState.dist, cx, cy);
      }
      pinchState = { dist, cx, cy };
      return;
    }
    if (activePan && activePan.pointerId === e.pointerId) {
      state.camera.x = activePan.camX + (e.clientX - activePan.startX);
      state.camera.y = activePan.camY + (e.clientY - activePan.startY);
      updateCameraTransform();
    }
  });

  function endPan(e) {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinchState = null;
    if (activePan && activePan.pointerId === e.pointerId) {
      activePan = null;
      viewport.classList.remove('is-panning');
      try { viewport.releasePointerCapture(e.pointerId); } catch {}
      scheduleSave(280, 'camera', { edited: false });
    }
  }

  viewport.addEventListener('pointerup', endPan);
  viewport.addEventListener('pointercancel', endPan);

  // Double-click empty whiteboard to spawn a new sticky note smoothly
  viewport.addEventListener('dblclick', e => {
    if (e.target !== viewport && e.target !== world && e.target !== notesLayer) return;
    const wpt = screenToWorld(e.clientX, e.clientY);
    addNoteAt(wpt.x, wpt.y);
  });

  // Mouse-wheel zoom (anchored at the pointer)
  viewport.addEventListener('wheel', e => {
    e.preventDefault();
    camAnim = null;
    const wheelDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    const factor = Math.exp(-wheelDelta * 0.0022);
    zoomAt(factor, e.clientX, e.clientY);
  }, { passive: false });

  /* -------------------------------------------------------------
     Per-Note Burger Menu (Rich Features, Clean Popover)
     ------------------------------------------------------------- */
  function toggleNoteMenu(id) {
    if (openNoteMenuId === id) {
      closeNoteMenu();
    } else {
      closeBoardMenu();
      openNoteMenuId = id;
      selectNote(id);
      renderNoteMenu(id);
      noteMenu.classList.add('is-open');
      positionNoteMenu(id);
      const el = noteEls.get(id);
      if (el) el.querySelector('.note-burger-btn')?.classList.add('is-open');
    }
  }

  function closeNoteMenu() {
    if (!openNoteMenuId) return;
    const prevEl = noteEls.get(openNoteMenuId);
    if (prevEl) prevEl.querySelector('.note-burger-btn')?.classList.remove('is-open');
    openNoteMenuId = null;
    noteMenu.classList.remove('is-open');
  }

  function positionNoteMenu(id) {
    const el = noteEls.get(id);
    if (!el) return;
    const burger = el.querySelector('.note-burger-btn') || el;
    const rect = burger.getBoundingClientRect();
    const mw = noteMenu.offsetWidth || 266;
    const pad = 12;
    const padBottom = 70;
    const mh = Math.min(noteMenu.scrollHeight + 4, window.innerHeight - pad - padBottom);

    let left = rect.right + 8;
    if (left + mw > window.innerWidth - pad) {
      left = rect.left - mw - 8;
    }
    if (left < pad) left = clamp(rect.right - mw, pad, window.innerWidth - mw - pad);

    let top = rect.top - 4;
    if (top + mh > window.innerHeight - padBottom) {
      top = Math.max(pad, window.innerHeight - mh - padBottom);
    }
    noteMenu.style.left = `${Math.round(left)}px`;
    noteMenu.style.top = `${Math.round(top)}px`;
  }

  function renderNoteMenu(id) {
    const n = getNote(id);
    if (!n) return;
    noteMenuBody.innerHTML = '';

    // Section 1: Colors (16 swatches)
    const colorSec = document.createElement('div');
    colorSec.className = 'menu-section';
    colorSec.innerHTML = `<div class="section-label"><span>Color</span><span>${getColor(n.color).name}</span></div>`;
    const grid = document.createElement('div');
    grid.className = 'swatch-grid';
    NOTE_COLORS.forEach(c => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch' + (n.color === c.id ? ' is-active' : '');
      btn.style.backgroundColor = c.bg;
      btn.title = c.name;
      btn.setAttribute('aria-label', c.name);
      btn.addEventListener('click', () => {
        pushUndo();
        n.color = c.id;
        n.updatedAt = Date.now();
        const el = noteEls.get(n.id);
        if (el) applyNoteStyles(el, n);
        refreshNoteSignature(n);
        markChanged('notes');
        persistNow();
        renderNoteMenu(id);
      });
      grid.appendChild(btn);
    });
    colorSec.appendChild(grid);
    noteMenuBody.appendChild(colorSec);

    // Section 2: Paper Style
    const styleSec = document.createElement('div');
    styleSec.className = 'menu-section';
    styleSec.innerHTML = `<div class="section-label"><span>Style</span></div>`;
    const styleRow = document.createElement('div');
    styleRow.className = 'seg-row';
    NOTE_STYLES.forEach(s => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn' + (n.mode === s.id ? ' is-active' : '');
      btn.textContent = s.label;
      btn.addEventListener('click', () => switchNoteMode(n, s.id));
      styleRow.appendChild(btn);
    });
    styleSec.appendChild(styleRow);
    noteMenuBody.appendChild(styleSec);

    // Section 3: Typography (Size, B/I/U, Align)
    const fmtSec = document.createElement('div');
    fmtSec.className = 'menu-section';
    fmtSec.innerHTML = `<div class="section-label"><span>Text</span></div>`;

    const sizeRow = document.createElement('div');
    sizeRow.className = 'seg-row';
    FONT_SIZES.forEach(sz => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn' + (n.fontSize === sz.id ? ' is-active' : '');
      btn.textContent = sz.label;
      btn.addEventListener('click', () => {
        pushUndo();
        n.fontSize = sz.id;
        n.updatedAt = Date.now();
        const el = noteEls.get(n.id);
        if (el) applyNoteStyles(el, n);
        refreshNoteSignature(n);
        markChanged('notes');
        persistNow();
        renderNoteMenu(id);
      });
      sizeRow.appendChild(btn);
    });
    fmtSec.appendChild(sizeRow);

    const fmtRow = document.createElement('div');
    fmtRow.className = 'format-row';
    const fmtDefs = [
      { label: 'B', title: 'Bold', active: n.bold, style: 'font-weight:800', run: () => n.bold = !n.bold },
      { label: 'I', title: 'Italic', active: n.italic, style: 'font-style:italic;font-family:Georgia,serif', run: () => n.italic = !n.italic },
      { label: 'U', title: 'Underline', active: n.underline, style: 'text-decoration:underline', run: () => n.underline = !n.underline },
      { html: ICONS.alignLeft, title: 'Align left', active: n.align === 'left', run: () => n.align = 'left' },
      { html: ICONS.alignCenter, title: 'Align center', active: n.align === 'center', run: () => n.align = 'center' }
    ];
    fmtDefs.forEach(fd => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fmt-btn' + (fd.active ? ' is-active' : '');
      btn.title = fd.title;
      if (fd.style) btn.setAttribute('style', fd.style);
      if (fd.html) btn.innerHTML = fd.html; else btn.textContent = fd.label;
      btn.addEventListener('click', () => {
        pushUndo();
        fd.run();
        n.updatedAt = Date.now();
        const el = noteEls.get(n.id);
        if (el) applyNoteStyles(el, n);
        refreshNoteSignature(n);
        markChanged('notes');
        persistNow();
        renderNoteMenu(id);
      });
      fmtRow.appendChild(btn);
    });
    fmtSec.appendChild(fmtRow);
    noteMenuBody.appendChild(fmtSec);

    // Section 4: Fonts (10 classic offline stacks)
    const fontSec = document.createElement('div');
    fontSec.className = 'menu-section';
    fontSec.innerHTML = `<div class="section-label"><span>Font</span></div>`;
    const fontGrid = document.createElement('div');
    fontGrid.className = 'font-grid';
    FONTS.forEach(f => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'font-btn' + (n.font === f.id ? ' is-active' : '');
      btn.style.fontFamily = f.stack;
      btn.innerHTML = `<span>${f.name}</span>${n.font === f.id ? ICONS.checkSmall : ''}`;
      btn.addEventListener('click', () => {
        pushUndo();
        n.font = f.id;
        n.updatedAt = Date.now();
        const el = noteEls.get(n.id);
        if (el) applyNoteStyles(el, n);
        refreshNoteSignature(n);
        markChanged('notes');
        persistNow();
        renderNoteMenu(id);
      });
      fontGrid.appendChild(btn);
    });
    fontSec.appendChild(fontGrid);
    noteMenuBody.appendChild(fontSec);

    // Section 5: Actions
    const actSec = document.createElement('div');
    actSec.className = 'menu-section';

    const addItem = (icon, label, opts, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-item' + (opts?.danger ? ' is-danger' : '') + (opts?.on ? ' is-on' : '');
      btn.innerHTML = `<span class="menu-item-left">${icon}<span>${label}</span></span>${
        opts?.toggle ? `<span class="menu-toggle-pill"></span>` :
        opts?.kbd ? `<span class="menu-item-kbd">${opts.kbd}</span>` : ''
      }`;
      btn.addEventListener('click', onClick);
      actSec.appendChild(btn);
    };

    addItem(ICONS.title, 'Show title', { toggle: true, on: n.showTitle }, () => {
      pushUndo();
      n.showTitle = !n.showTitle;
      n.updatedAt = Date.now();
      const el = noteEls.get(n.id);
      if (el) renderNoteHeader(el, n);
      refreshNoteSignature(n);
      markChanged('notes');
      persistNow();
      renderNoteMenu(id);
    });

    addItem(ICONS.pinMenu, n.pinned ? 'Unpin note' : 'Pin in place', { toggle: true, on: n.pinned }, () => {
      pushUndo();
      n.pinned = !n.pinned;
      n.updatedAt = Date.now();
      const el = noteEls.get(n.id);
      if (el) applyNoteStyles(el, n);
      refreshNoteSignature(n);
      markChanged('notes');
      persistNow();
      renderNoteMenu(id);
      showToast(n.pinned ? 'Note pinned' : 'Note unpinned');
    });

    addItem(ICONS.duplicate, 'Duplicate', { kbd: 'Ctrl+D' }, () => duplicateNote(id));
    addItem(ICONS.front, 'Bring to front', {}, () => { bringNoteToFront(id); closeNoteMenu(); });
    addItem(ICONS.back, 'Send to back', {}, () => { sendNoteToBack(id); closeNoteMenu(); });
    addItem(ICONS.copy, 'Copy text', {}, () => { copyNoteText(n); closeNoteMenu(); });
    addItem(ICONS.trash, 'Delete note', { danger: true, kbd: 'Del' }, () => deleteNote(id));

    noteMenuBody.appendChild(actSec);
  }

  /* -------------------------------------------------------------
     Whole-Whiteboard Burger Menu (Colors, Fonts, Grid, Data)
     ------------------------------------------------------------- */
  function toggleBoardMenu(focusSearch = false) {
    if (isBoardMenuOpen && !focusSearch) {
      closeBoardMenu();
      return;
    }
    closeNoteMenu();
    closeAccountPopover();
    isBoardMenuOpen = true;
    confirmClearBoard = false;
    boardBurgerBtn.classList.add('is-open');
    boardBurgerBtn.setAttribute('aria-expanded', 'true');
    boardMenu.classList.add('is-open');
    renderBoardMenu();
    if (focusSearch) {
      setTimeout(() => document.getElementById('board-search-input')?.focus(), 40);
    }
  }

  function closeBoardMenu() {
    if (!isBoardMenuOpen) return;
    isBoardMenuOpen = false;
    confirmClearBoard = false;
    boardBurgerBtn.classList.remove('is-open');
    boardBurgerBtn.setAttribute('aria-expanded', 'false');
    boardMenu.classList.remove('is-open');
  }

  function renderBoardMenu() {
    updateSaveStatus(false);
    boardMenuBody.innerHTML = '';

    // 1. Quick Search
    const searchWrap = document.createElement('div');
    searchWrap.className = 'menu-section';
    searchWrap.style.paddingTop = '2px';
    searchWrap.innerHTML = `
      <div class="menu-search">
        ${ICONS.search}
        <input id="board-search-input" type="text" placeholder="Search notes…" value="${escapeAttr(searchQuery)}">
      </div>
      <div class="search-results" id="board-search-results"></div>
    `;
    boardMenuBody.appendChild(searchWrap);

    const searchInput = searchWrap.querySelector('#board-search-input');
    const resultsEl = searchWrap.querySelector('#board-search-results');

    const drawSearch = () => {
      const q = searchQuery.trim().toLowerCase();
      resultsEl.innerHTML = '';
      if (!q) return;
      const hits = state.notes.filter(n => {
        const blob = [n.title, n.text, ...n.items.map(i => i.text)].join(' ').toLowerCase();
        return blob.includes(q);
      });
      if (!hits.length) {
        resultsEl.innerHTML = `<div class="search-empty">No matching notes</div>`;
        return;
      }
      hits.slice(0, 8).forEach(n => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'search-hit';
        const preview = (n.title || n.text || n.items[0]?.text || 'Empty note').split('\n')[0];
        btn.innerHTML = `<span class="search-swatch" style="background:${getColor(n.color).bg}"></span><span class="search-hit-text">${escapeHtml(preview)}</span>`;
        btn.addEventListener('click', () => {
          closeBoardMenu();
          focusNote(n.id);
        });
        resultsEl.appendChild(btn);
      });
    };
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      drawSearch();
    });
    drawSearch();

    // 2. Board Surface (Whiteboard Themes)
    const surfaceSec = document.createElement('div');
    surfaceSec.className = 'menu-section';
    surfaceSec.innerHTML = `<div class="section-label"><span>Board Surface</span><span>${getSurface(state.board.surface).name}</span></div>`;
    const surfGrid = document.createElement('div');
    surfGrid.className = 'surface-grid';
    BOARD_SURFACES.forEach(s => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'surface-swatch' + (state.board.surface === s.id ? ' is-active' : '');
      btn.style.backgroundColor = s.bg;
      btn.style.backgroundImage = `radial-gradient(circle, ${s.dot} 1px, transparent 1px)`;
      btn.style.backgroundSize = '7px 7px';
      btn.title = s.name;
      btn.addEventListener('click', () => {
        state.board.surface = s.id;
        applyBoardAppearance();
        markChanged('board');
        persistNow();
        renderBoardMenu();
      });
      surfGrid.appendChild(btn);
    });
    surfaceSec.appendChild(surfGrid);

    const gridRow = document.createElement('div');
    gridRow.className = 'seg-row';
    GRID_STYLES.forEach(g => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn' + (state.board.grid === g.id ? ' is-active' : '');
      btn.textContent = g.label;
      btn.addEventListener('click', () => {
        state.board.grid = g.id;
        applyBoardAppearance();
        markChanged('board');
        persistNow();
        renderBoardMenu();
      });
      gridRow.appendChild(btn);
    });
    surfaceSec.appendChild(gridRow);
    boardMenuBody.appendChild(surfaceSec);

    // 3. Note Colors (16 curated colors + Apply to All)
    const colorSec = document.createElement('div');
    colorSec.className = 'menu-section';
    const colorHeader = document.createElement('div');
    colorHeader.className = 'section-label';
    colorHeader.innerHTML = `<span>Note Colors</span>`;
    const applyAllColorBtn = document.createElement('button');
    applyAllColorBtn.type = 'button';
    applyAllColorBtn.className = 'section-label-link';
    applyAllColorBtn.textContent = 'Apply to all';
    applyAllColorBtn.addEventListener('click', () => {
      if (!state.notes.length) return;
      pushUndo();
      state.notes.forEach(n => { n.color = state.board.defaultColor; n.updatedAt = Date.now(); });
      syncAllNotesDOM();
      markChanged('notes');
      persistNow();
      showToast('Updated all note colors');
    });
    colorHeader.appendChild(applyAllColorBtn);
    colorSec.appendChild(colorHeader);

    const swatchGrid = document.createElement('div');
    swatchGrid.className = 'swatch-grid';
    NOTE_COLORS.forEach(c => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch' + (state.board.defaultColor === c.id ? ' is-active' : '');
      btn.style.backgroundColor = c.bg;
      btn.title = `${c.name} (default for new notes)`;
      btn.addEventListener('click', () => {
        state.board.defaultColor = c.id;
        markChanged('board');
        persistNow();
        renderBoardMenu();
      });
      swatchGrid.appendChild(btn);
    });
    colorSec.appendChild(swatchGrid);
    boardMenuBody.appendChild(colorSec);

    // 4. Fonts (10 offline font stacks + Apply to All)
    const fontSec = document.createElement('div');
    fontSec.className = 'menu-section';
    const fontHeader = document.createElement('div');
    fontHeader.className = 'section-label';
    fontHeader.innerHTML = `<span>Fonts</span>`;
    fontSec.appendChild(fontHeader);

    const fontGrid = document.createElement('div');
    fontGrid.className = 'font-grid';
    FONTS.forEach(f => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'font-btn' + (state.board.defaultFont === f.id ? ' is-active' : '');
      btn.style.fontFamily = f.stack;
      btn.title = `${f.name} (default for new notes)`;
      btn.innerHTML = `<span>${f.name}</span>${state.board.defaultFont === f.id ? ICONS.checkSmall : ''}`;
      btn.addEventListener('click', () => {
        pushUndo();
        state.board.defaultFont = f.id;
        state.notes.forEach(note => { note.font = f.id; note.updatedAt = Date.now(); });
        syncAllNotesDOM();
        markChanged('board');
        markChanged('notes');
        persistNow();
        renderBoardMenu();
      });
      fontGrid.appendChild(btn);
    });
    fontSec.appendChild(fontGrid);
    boardMenuBody.appendChild(fontSec);

    // 5. Canvas Actions
    const canvasSec = document.createElement('div');
    canvasSec.className = 'menu-section';
    const addAction = (icon, label, opts, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-item' + (opts?.danger ? ' is-danger' : '') + (opts?.on ? ' is-on' : '');
      if (opts?.disabled) btn.disabled = true;
      btn.innerHTML = `<span class="menu-item-left">${icon}<span>${label}</span></span>${
        opts?.toggle ? `<span class="menu-toggle-pill"></span>` :
        opts?.kbd ? `<span class="menu-item-kbd">${opts.kbd}</span>` : ''
      }`;
      btn.addEventListener('click', onClick);
      canvasSec.appendChild(btn);
    };

    addAction(ICONS.grid, 'Snap to grid', { toggle: true, on: state.board.snap }, () => {
      state.board.snap = !state.board.snap;
      markChanged('board');
      persistNow();
      renderBoardMenu();
    });
    addAction(ICONS.tidy, 'Tidy notes neatly', { disabled: !state.notes.length }, () => { closeBoardMenu(); autoTidyNotes(); });
    addAction(ICONS.fit, 'Fit all notes', { disabled: !state.notes.length }, () => { closeBoardMenu(); fitAllNotes(); });
    addAction(ICONS.center, 'Reset view', { kbd: 'Ctrl+0' }, () => { closeBoardMenu(); resetView(); });
    boardMenuBody.appendChild(canvasSec);

    // 6. Offline Data & Backup
    const dataSec = document.createElement('div');
    dataSec.className = 'menu-section';
    dataSec.innerHTML = `<div class="section-label"><span>Offline Data</span></div>`;
    const addDataItem = (icon, label, opts, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-item' + (opts?.danger ? ' is-danger' : '');
      btn.innerHTML = `<span class="menu-item-left">${icon}<span>${label}</span></span>`;
      btn.addEventListener('click', onClick);
      dataSec.appendChild(btn);
    };

    addDataItem(ICONS.download, 'Export backup (.json)', {}, () => { exportJSON(); closeBoardMenu(); });
    addDataItem(ICONS.upload, 'Import backup (.json)', {}, () => { importInput.click(); closeBoardMenu(); });
    addDataItem(ICONS.doc, 'Export as Markdown (.md)', {}, () => { exportMarkdown(); closeBoardMenu(); });

    if (confirmClearBoard) {
      const bar = document.createElement('div');
      bar.className = 'confirm-bar';
      const clearPrompt = state.notes.length
        ? `Clear all ${state.notes.length} note${state.notes.length === 1 ? '' : 's'}?`
        : 'Clear all drawings?';
      bar.innerHTML = `<span>${clearPrompt}</span>`;
      const actions = document.createElement('div');
      actions.className = 'confirm-actions';
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'confirm-btn cancel';
      cancel.textContent = 'Cancel';
      cancel.addEventListener('click', () => { confirmClearBoard = false; renderBoardMenu(); });
      const yes = document.createElement('button');
      yes.type = 'button';
      yes.className = 'confirm-btn yes';
      yes.textContent = 'Clear';
      yes.addEventListener('click', () => {
        pushUndo();
        const delTs = Date.now();
        if (!state.deletedNotes) state.deletedNotes = {};
        state.notes.forEach(n => { state.deletedNotes[n.id] = delTs; });
        state.notes = [];
        state.drawings = [];
        selectedNoteId = null;
        confirmClearBoard = false;
        syncAllNotesDOM();
        renderDrawings();
        markChanged('notes');
        markChanged('drawings');
        persistNow();
        closeBoardMenu();
        showToast('Board cleared', 'Undo', () => undo());
      });
      actions.appendChild(cancel);
      actions.appendChild(yes);
      bar.appendChild(actions);
      dataSec.appendChild(bar);
    } else {
      addDataItem(ICONS.trash, 'Clear Infinite Board', { danger: true }, () => {
        if (!state.notes.length && !(state.drawings && state.drawings.length)) return;
        confirmClearBoard = true;
        renderBoardMenu();
      });
    }
    boardMenuBody.appendChild(dataSec);

    // 7. Compact Shortcuts Reference
    const kbdSec = document.createElement('div');
    kbdSec.className = 'menu-section';
    kbdSec.innerHTML = `
      <div class="section-label"><span>Shortcuts</span></div>
      <div class="kbd-list">
        <span>New note</span><kbd>N</kbd>
        <span>Pan board</span><kbd>Space + Drag</kbd>
        <span>Search</span><kbd>Ctrl + F</kbd>
        <span>Duplicate note</span><kbd>Ctrl + D</kbd>
        <span>Undo / Redo</span><kbd>Ctrl + Z</kbd>
        <span>Reset view</span><kbd>Ctrl + 0</kbd>
        <span>Export backup</span><kbd>Ctrl + S</kbd>
      </div>
    `;
    boardMenuBody.appendChild(kbdSec);

    // 8. Account & Sync Summary
    const accSec = document.createElement('div');
    accSec.id = 'board-account-section';
    accSec.className = 'menu-section';
    renderBoardAccountSection(accSec);
    boardMenuBody.appendChild(accSec);
  }

  function renderBoardAccountSection(accSec) {
    if (!accSec) return;
    accSec.innerHTML = `<div class="section-label"><span>Account</span><span>${escapeHtml(cloudStatus.label || 'Saved locally')}</span></div>`;
    const accCard = document.createElement('div');
    accCard.className = 'board-account-card';
    const accTop = document.createElement('div');
    accTop.className = 'board-account-top';
    const accName = document.createElement('span');
    accName.className = 'board-account-name';
    accName.textContent = cloudStatus.authenticated && cloudStatus.username
      ? `@${cloudStatus.username}`
      : 'Local mode (not signed in)';
    accTop.appendChild(accName);
    accCard.appendChild(accTop);

    const accBtns = document.createElement('div');
    accBtns.className = 'board-account-btns';
    if (cloudStatus.authenticated) {
      const signoutBtn = document.createElement('button');
      signoutBtn.type = 'button';
      signoutBtn.className = 'board-account-btn is-danger';
      signoutBtn.textContent = 'Sign out';
      signoutBtn.addEventListener('click', () => {
        closeBoardMenu();
        handleSignOutRequest();
      });
      accBtns.appendChild(signoutBtn);
    } else {
      const signinBtn = document.createElement('button');
      signinBtn.type = 'button';
      signinBtn.className = 'board-account-btn is-primary';
      signinBtn.textContent = 'Sign in';
      signinBtn.addEventListener('click', () => {
        closeBoardMenu();
        handleOpenAuthModal('signin');
      });
      const regBtn = document.createElement('button');
      regBtn.type = 'button';
      regBtn.className = 'board-account-btn';
      regBtn.textContent = 'Create account';
      regBtn.addEventListener('click', () => {
        closeBoardMenu();
        handleOpenAuthModal('register');
      });
      accBtns.appendChild(signinBtn);
      accBtns.appendChild(regBtn);
    }
    accCard.appendChild(accBtns);
    accSec.appendChild(accCard);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function escapeAttr(s) {
    return escapeHtml(s);
  }

  /* -------------------------------------------------------------
     Offline Export / Import
     ------------------------------------------------------------- */
  function triggerDownload(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJSON() {
    if (saveTimer) persistNow();
    const date = new Date().toISOString().slice(0, 10);
    triggerDownload(`infinite-board-backup-${date}.json`, JSON.stringify(state, null, 2), 'application/json');
    showToast('Backup exported');
  }

  function exportMarkdown() {
    const lines = ['# Infinite Board Notes', ''];
    const sorted = [...state.notes].sort((a, b) => (a.y - b.y) || (a.x - b.x));
    sorted.forEach((n, idx) => {
      const heading = n.title.trim() || `Note ${idx + 1}`;
      lines.push(`## ${heading}`);
      if (n.mode === 'checklist') {
        n.items.forEach(i => lines.push(`- [${i.done ? 'x' : ' '}] ${i.text}`));
      } else if (n.text.trim()) {
        lines.push(n.text.trim());
      }
      lines.push('');
    });
    const date = new Date().toISOString().slice(0, 10);
    triggerDownload(`infinite-board-notes-${date}.md`, lines.join('\n'), 'text/markdown');
    showToast('Markdown exported');
  }

  importInput.addEventListener('change', () => {
    const file = importInput.files && importInput.files[0];
    importInput.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.notes)) throw new Error('Invalid');
        pushUndo();
        const prevDeleted = state.deletedNotes || {};
        const now = Date.now();
        const base = defaultState();
        state = normalizeLoadedState({
          initialized: true,
          notes: parsed.notes,
          drawings: Array.isArray(parsed.drawings) ? parsed.drawings : [],
          deletedNotes: parsed.deletedNotes || {},
          board: Object.assign(base.board, parsed.board || {}),
          camera: Object.assign(base.camera, parsed.camera || {}),
          hasUserEdits: true,
          boardUpdatedAt: now,
          cameraUpdatedAt: now,
          drawingsUpdatedAt: now,
          lastSaved: now
        });
        for (const n of state.notes) {
          if (prevDeleted[n.id]) {
            n.updatedAt = Math.max(n.updatedAt || 0, now);
          }
          if (state.deletedNotes) delete state.deletedNotes[n.id];
        }
        applyBoardAppearance();
        syncAllNotesDOM();
        renderDrawings();
        markChanged('notes');
        markChanged('drawings');
        markChanged('board');
        markChanged('camera');
        persistNow();
        fitAllNotes();
        showToast(`Imported ${state.notes.length} notes`);
      } catch {
        showToast('Could not read backup file');
      }
    };
    reader.readAsText(file);
  });

  /* -------------------------------------------------------------
     Tool & HUD Controls
     ------------------------------------------------------------- */
  function setTool(tool) {
    boardTool = tool;
    toolSelectBtn.classList.toggle('is-active', tool === 'select');
    toolPanBtn.classList.toggle('is-active', tool === 'pan');
    toolDrawBtn.classList.toggle('is-active', tool === 'draw');
    hudTopRight?.classList.toggle('is-drawing-hud', tool === 'draw');
    viewport.classList.toggle('mode-select', tool === 'select');
    viewport.classList.toggle('mode-pan', tool === 'pan');
    viewport.classList.toggle('mode-draw', tool === 'draw');
    viewport.style.touchAction = 'none';
    drawControls.hidden = tool !== 'draw';
    drawModeHint.hidden = tool !== 'draw';
    if (tool !== 'draw') {
      eraserCursorRing.classList.remove('visible');
      drawMode = 'pencil';
      eraserBtn.classList.remove('is-active');
      eraserBtn.setAttribute('aria-pressed', 'false');
      clearDrawingsBtn.classList.remove('visible');
      toolDrawBtn.title = 'Draw on board (D)';
    }
    toolDrawBtn.setAttribute('aria-pressed', String(tool === 'draw'));
    if (tool !== 'draw' && activeStroke) finishStroke({pointerId: activeStroke.pointerId});
    if (tool !== 'draw' && eraserGesture) finishStroke({pointerId: eraserGesture.pointerId});
  }

  drawSizeInput.addEventListener('input', () => { penSize = Number(drawSizeInput.value) || 3; });
  eraserSizeInput.addEventListener('input', () => { eraserSize = Number(eraserSizeInput.value) || 24; });
  eraserBtn.addEventListener('click', () => {
    drawMode = drawMode === 'eraser' ? 'pencil' : 'eraser';
    eraserBtn.classList.toggle('is-active', drawMode === 'eraser');
    eraserBtn.setAttribute('aria-pressed', String(drawMode === 'eraser'));
    clearDrawingsBtn.classList.toggle('visible', drawMode === 'eraser');
    if (drawMode !== 'eraser') eraserCursorRing.classList.remove('visible');
    toolDrawBtn.title = drawMode === 'eraser' ? 'Eraser active — click to return to pencil' : 'Draw on board (D)';
  });

  clearDrawingsBtn.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    if (!state.drawings || !state.drawings.length) return;
    pushUndo();
    state.drawings = [];
    renderDrawings();
    scheduleSave(80, 'drawings');
  });

  function handleOpenAuthModal(mode) {
    if (saveTimer) persistNow({ triggerCloud: false });
    if (externalAuthBridge && typeof externalAuthBridge.openAuthModal === 'function') {
      externalAuthBridge.openAuthModal(mode);
      return;
    }
    if (notesAuthDialog && !notesAuthDialog.open) {
      notesAuthDialog.showModal();
    }
  }

  function handleSignOutRequest() {
    if (externalAuthBridge && typeof externalAuthBridge.signOut === 'function') {
      externalAuthBridge.signOut();
    }
  }

  function openAccountPopover() {
    closeNoteMenu();
    closeBoardMenu();
    isAccountPopoverOpen = true;
    renderAccountUi();
    accountPopover?.classList.add('is-open');
    accountMenuBtn?.classList.add('is-open');
    accountMenuBtn?.setAttribute('aria-expanded', 'true');
  }

  function closeAccountPopover({ restoreFocus = false } = {}) {
    if (!isAccountPopoverOpen) return;
    isAccountPopoverOpen = false;
    accountPopover?.classList.remove('is-open');
    accountMenuBtn?.classList.remove('is-open');
    accountMenuBtn?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) accountMenuBtn?.focus();
  }

  function toggleAccountPopover() {
    if (isAccountPopoverOpen) {
      closeAccountPopover();
    } else {
      openAccountPopover();
    }
  }

  accountMenuBtn?.addEventListener('pointerdown', e => e.stopPropagation());
  accountMenuBtn?.addEventListener('click', e => {
    e.stopPropagation();
    toggleAccountPopover();
  });
  accountPopover?.addEventListener('pointerdown', e => e.stopPropagation());
  accountSigninBtn?.addEventListener('click', () => {
    closeAccountPopover();
    handleOpenAuthModal('signin');
  });
  accountRegisterBtn?.addEventListener('click', () => {
    closeAccountPopover();
    handleOpenAuthModal('register');
  });
  accountSyncNowBtn?.addEventListener('click', () => {
    if (externalAuthBridge && typeof externalAuthBridge.syncNow === 'function') {
      externalAuthBridge.syncNow();
    }
  });
  accountReviewGuestBtn?.addEventListener('click', () => {
    closeAccountPopover();
    if (externalAuthBridge && typeof externalAuthBridge.reviewGuestWorkspace === 'function') {
      externalAuthBridge.reviewGuestWorkspace();
    }
  });
  accountRestoreBackupBtn?.addEventListener('click', () => {
    closeAccountPopover();
    if (externalAuthBridge && typeof externalAuthBridge.restoreCloudBackup === 'function') {
      externalAuthBridge.restoreCloudBackup();
    }
  });
  accountSignoutBtn?.addEventListener('click', () => {
    closeAccountPopover();
    handleSignOutRequest();
  });

  boardBurgerBtn.addEventListener('click', e => {
    e.stopPropagation();
    toggleBoardMenu(false);
  });
  quickSearchBtn.addEventListener('click', e => {
    e.stopPropagation();
    toggleBoardMenu(true);
  });
  quickFitBtn.addEventListener('click', () => fitAllNotes());
  addNoteBtn.addEventListener('click', () => addNoteCenter());
  toolSelectBtn.addEventListener('click', () => setTool('select'));
  toolPanBtn.addEventListener('click', () => setTool('pan'));
  toolDrawBtn.addEventListener('click', () => setTool(boardTool === 'draw' ? 'select' : 'draw'));
  undoBtn.addEventListener('click', () => undo());
  redoBtn.addEventListener('click', () => redo());
  document.getElementById('centre-view-btn').addEventListener('click', () => resetView());
  zoomOutBtn.addEventListener('click', () => zoomAt(0.84, window.innerWidth / 2, window.innerHeight / 2));
  zoomInBtn.addEventListener('click', () => zoomAt(1.19, window.innerWidth / 2, window.innerHeight / 2));
  zoomResetBtn.addEventListener('click', () => resetView());
  document.getElementById('brand-center').addEventListener('click', () => toggleBoardMenu(false));

  // Click outside popovers closes them cleanly
  document.addEventListener('pointerdown', e => {
    if (isBoardMenuOpen && !boardMenu.contains(e.target) && !boardBurgerBtn.contains(e.target) && !quickSearchBtn.contains(e.target) && !e.target.closest('#brand-center')) {
      closeBoardMenu();
    }
    if (openNoteMenuId && !noteMenu.contains(e.target) && !e.target.closest('.note-burger-btn')) {
      closeNoteMenu();
    }
    if (isAccountPopoverOpen && accountPopover && !accountPopover.contains(e.target) && !accountMenuBtn?.contains(e.target)) {
      closeAccountPopover();
    }
  });

  /* -------------------------------------------------------------
     Keyboard Shortcuts
     ------------------------------------------------------------- */
  window.addEventListener('keydown', e => {
    if (notesAuthDialog?.open || notesTransferDialog?.open) return;
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA';

    if (e.key === 'Escape') {
      const wasAccountOpen = isAccountPopoverOpen && accountPopover?.contains(document.activeElement);
      closeNoteMenu();
      closeBoardMenu();
      closeAccountPopover({ restoreFocus: Boolean(wasAccountOpen) });
      if (isTyping) document.activeElement.blur();
      return;
    }

    const mod = e.ctrlKey || e.metaKey;
    if (!isTyping && !mod && !e.altKey && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      setTool(boardTool === 'draw' ? 'select' : 'draw');
      return;
    }
    if (!isTyping && !mod && !e.altKey && e.key.toLowerCase() === 'v') {
      setTool('select');
      return;
    }

    // Spacebar temporary pan
    if (e.code === 'Space' && !isTyping) {
      e.preventDefault();
      if (!spaceHeld) {
        spaceHeld = true;
        viewport.classList.add('space-held');
      }
      return;
    }
    if (mod && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      toggleBoardMenu(true);
      return;
    }
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey && !isTyping) {
      e.preventDefault();
      undo();
      return;
    }
    if (mod && ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') && !isTyping) {
      e.preventDefault();
      redo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'd' && selectedNoteId && !isTyping) {
      e.preventDefault();
      duplicateNote(selectedNoteId);
      return;
    }
    if (mod && e.key === '0') {
      e.preventDefault();
      resetView();
      return;
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      exportJSON();
      return;
    }
    if (mod && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      zoomAt(1.16, window.innerWidth / 2, window.innerHeight / 2);
      return;
    }
    if (mod && e.key === '-') {
      e.preventDefault();
      zoomAt(0.86, window.innerWidth / 2, window.innerHeight / 2);
      return;
    }

    if (isTyping || mod || e.altKey) return;

    const k = e.key.toLowerCase();
    if (k === 'n') {
      e.preventDefault();
      addNoteCenter();
    } else if (k === 'v') {
      setTool('select');
    } else if (k === 'h') {
      setTool('pan');
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNoteId) {
      const n = getNote(selectedNoteId);
      if (n && !n.pinned) {
        e.preventDefault();
        deleteNote(selectedNoteId);
      } else if (n && n.pinned) {
        showToast('Unpin note before deleting');
      }
    }
  });

  window.addEventListener('keyup', e => {
    if (e.code === 'Space') {
      spaceHeld = false;
      viewport.classList.remove('space-held');
    }
  });

  window.addEventListener('blur', () => {
    spaceHeld = false;
    viewport.classList.remove('space-held');
    eraserCursorRing.classList.remove('visible');
  });

  document.documentElement.addEventListener('pointerleave', () => {
    eraserCursorRing.classList.remove('visible');
  });

  window.addEventListener('resize', () => {
    if (openNoteMenuId) positionNoteMenu(openNoteMenuId);
  });

  // Always flush pending offline save before tab closes / refreshes
  window.addEventListener('beforeunload', () => {
    if (saveTimer) persistNow();
  });

  /* -------------------------------------------------------------
     Boot & Cloud Bridge
     ------------------------------------------------------------- */
  let authBootTimer = null;
  function clearAuthHydrating() {
    clearTimeout(authBootTimer);
    authBootTimer = null;
    authBootPending = false;
    document.body.classList.remove('auth-hydrating');
  }

  try {
    const hasSessionHint = localStorage.getItem(SESSION_HINT_KEY) === '1';
    const hasSsoStateCookie = /(?:^|;\s*)therustiva_sso_state=([^;]+)/.test(document.cookie || '');
    if (hasSessionHint || hasSsoStateCookie) {
      authBootPending = true;
      document.body.classList.add('auth-hydrating');
      authBootTimer = setTimeout(clearAuthHydrating, 8000);
    }
  } catch {
    // Ignore storage access errors.
  }

  loadState('guest');
  applyBoardAppearance();
  syncAllNotesDOM();
  renderDrawings();
  updateHistoryButtons();
  updateSaveStatus(false);

  window.__therustivaWhiteboard = {
    getScope() {
      return activeScope;
    },
    getState() {
      return structuredClone(state);
    },
    getDirtyFlags() {
      return { ...dirtyFlags };
    },
    clearDirtyFlags() {
      dirtyFlags = { notes: false, drawings: false, board: false, camera: false };
      writeDirtyFlags(activeScope, dirtyFlags);
    },
    flushLocalSave() {
      if (saveTimer) persistNow({ triggerCloud: false });
    },
    createStarterState() {
      return buildStarterState();
    },
    createEmptyState() {
      const empty = defaultState();
      empty.camera = { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2), zoom: 1 };
      return empty;
    },
    isInteracting() {
      return Boolean(activeDrag || activeResize || activeStroke || activePan || eraserGesture);
    },
    readGuestTransferCandidate() {
      const guestKey = scopeAreaKey('guest', 'whiteboard_v1');
      const guestRaw = safeReadJson(guestKey, null);
      if (guestRaw && typeof guestRaw === 'object' && Array.isArray(guestRaw.notes)) {
        const norm = normalizeLoadedState(guestRaw);
        const hasContent =
          norm.notes.length > 0 ||
          norm.drawings.length > 0 ||
          hasNonDefaultBoard(norm.board);
        return {
          state: norm,
          sourceKey: guestKey,
          hasUserEdits: norm.hasUserEdits === true && !isUntouchedStarter(guestRaw) && hasContent
        };
      }
      const legacyRaw = safeReadJson(LEGACY_STORAGE_KEY, null);
      if (legacyRaw && typeof legacyRaw === 'object' && Array.isArray(legacyRaw.notes)) {
        const norm = normalizeLoadedState(legacyRaw);
        const hasContent =
          norm.notes.length > 0 ||
          norm.drawings.length > 0 ||
          hasNonDefaultBoard(norm.board);
        return {
          state: norm,
          sourceKey: LEGACY_STORAGE_KEY,
          hasUserEdits: norm.hasUserEdits === true && !isUntouchedStarter(legacyRaw) && hasContent
        };
      }
      return null;
    },
    readGuestMigrationCandidate() {
      return this.readGuestTransferCandidate();
    },
    clearGuestWorkspace() {
      safeRemoveKey(scopeAreaKey('guest', 'whiteboard_v1'));
      safeRemoveKey(scopeAreaKey('guest', 'whiteboard_dirty'));
      safeRemoveKey(scopeAreaKey('guest', 'whiteboard_watermark'));
      safeRemoveKey(LEGACY_STORAGE_KEY);
    },
    clearUidWorkspaceCache(uid) {
      if (!uid) return;
      safeRemoveKey(scopeAreaKey(uid, 'whiteboard_v1'));
      safeRemoveKey(scopeAreaKey(uid, 'whiteboard_dirty'));
      safeRemoveKey(scopeAreaKey(uid, 'whiteboard_watermark'));
      safeRemoveKey(scopeAreaKey(uid, 'pending_guest_migration'));
    },
    clearLegacyStorageKey() {
      safeRemoveKey(LEGACY_STORAGE_KEY);
    },
    switchScope(newScope, nextState = null, { resetHistory = true, dirty = null } = {}) {
      if (saveTimer) persistNow({ triggerCloud: false });
      activeDrag = null;
      activeResize = null;
      activePan = null;
      activeStroke = null;
      physicsMap.clear();
      camAnim = null;

      activeScope = newScope || 'guest';
      if (resetHistory) {
        undoStack = [];
        redoStack = [];
        selectedNoteId = null;
        confirmClearBoard = false;
        searchQuery = '';
        closeNoteMenu();
        closeBoardMenu();
        closeAccountPopover();
        updateHistoryButtons();
      }

      if (nextState && typeof nextState === 'object') {
        state = normalizeLoadedState(nextState);
        dirtyFlags = dirty && typeof dirty === 'object'
          ? {
              notes: Boolean(dirty.notes),
              drawings: Boolean(dirty.drawings),
              board: Boolean(dirty.board),
              camera: Boolean(dirty.camera)
            }
          : { notes: false, drawings: false, board: false, camera: false };
        persistNow({ fromRemote: true, triggerCloud: false });
      } else {
        loadState(activeScope);
      }

      applyBoardAppearance();
      syncAllNotesDOM({ preserveFocused: !resetHistory });
      renderDrawings();
      updateSaveStatus(false);
    },
    applyRemoteMerge(nextState, { dirty = null } = {}) {
      if (!nextState || typeof nextState !== 'object') return;
      state = normalizeLoadedState(nextState);
      if (dirty && typeof dirty === 'object') {
        dirtyFlags = {
          notes: Boolean(dirty.notes),
          drawings: Boolean(dirty.drawings),
          board: Boolean(dirty.board),
          camera: Boolean(dirty.camera)
        };
      }
      applyBoardAppearance();
      syncAllNotesDOM({ preserveFocused: true });
      renderDrawings();
      persistNow({ fromRemote: true, triggerCloud: false });
      if (isBoardMenuOpen) renderBoardMenu();
    },
    setCloudSyncState(nextStatus) {
      cloudStatus = { ...cloudStatus, ...(nextStatus || {}) };
      updateSaveStatus(Boolean(saveTimer));
      if (isBoardMenuOpen) {
        const accSec = document.getElementById('board-account-section');
        if (accSec) renderBoardAccountSection(accSec);
        else renderBoardMenu();
      }
    },
    setSessionHint(active) {
      try {
        if (active) localStorage.setItem(SESSION_HINT_KEY, '1');
        else localStorage.removeItem(SESSION_HINT_KEY);
      } catch {
        // Ignore storage errors.
      }
    },
    notifyAuthBootReady() {
      clearAuthHydrating();
    },
    showNotice(message) {
      showToast(message);
    },
    onLocalChange(listener) {
      if (typeof listener !== 'function') return () => {};
      localChangeListeners.add(listener);
      return () => localChangeListeners.delete(listener);
    },
    registerAuthBridge(bridge) {
      externalAuthBridge = bridge || null;
    }
  };
})();
