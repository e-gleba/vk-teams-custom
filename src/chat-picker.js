// In-chat picker and exact 6-slot visible preset settings, isolated from VK Teams styles.
globalThis.VK_TEAMS_CHAT_PICKER = (() => {
  'use strict';

  const store = globalThis.VK_TEAMS_REACTIONS;
  const emoji = globalThis.VK_TEAMS_EMOJI;
  const { NATIVE_SLOTS, base, sameList } = store;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function createSvg(shapes, { viewBox = '0 0 20 20', strokeWidth = '1.8' } = {}) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', strokeWidth);
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (const [tag, attrs] of shapes) {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.append(el);
    }
    return svg;
  }
  const GEAR_SHAPES = [
    ['circle', { cx: '12', cy: '12', r: '3' }],
    ['path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z' }],
  ];
  const BACK_SHAPES = [['path', { d: 'M12.5 4.5 7 10l5.5 5.5' }]];
  const ERR_SHAPES = [
    ['circle', { cx: '10', cy: '10', r: '7.5' }],
    ['path', { d: 'M10 6.5v4.2' }],
    ['circle', { cx: '10', cy: '13.7', r: '.8', fill: 'currentColor', stroke: 'none' }],
  ];
  const WARN_SHAPES = [
    ['path', { d: 'M9.1 3.6 2.5 15a1 1 0 0 0 .9 1.5h13.2a1 1 0 0 0 .9-1.5L10.9 3.6a1 1 0 0 0-1.8 0z' }],
    ['path', { d: 'M10 8v3.5' }],
    ['circle', { cx: '10', cy: '14', r: '.75', fill: 'currentColor', stroke: 'none' }],
  ];
  const DISMISS_SHAPES = [['path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7' }]];
  let active;
  let styles;
  let posFrame = 0;

  function parseRgb(str) {
    const m = str?.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)/);
    if (!m) return null;
    const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4]);
    if (alpha <= 0.2) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }

  // Detect whether VK Workspace / VK Teams is currently in light or dark/black mode
  // by sampling the app shell's neutral surfaces rather than message bubbles.
  function detectTheme() {
    const points = [
      [Math.floor(window.innerWidth * 0.22), Math.floor(window.innerHeight * 0.5)],
      [Math.floor(window.innerWidth * 0.65), 24],
      [Math.floor(window.innerWidth * 0.65), Math.max(24, window.innerHeight - 28)],
    ];
    let darkVotes = 0;
    let lightVotes = 0;
    for (const [x, y] of points) {
      if (typeof document.elementsFromPoint !== 'function') break;
      for (const el of document.elementsFromPoint(x, y)) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) continue;
        if (el.closest('.vk-custom-emoji-picker, .vk-custom-emoji-toast')) continue;
        const rgb = parseRgb(getComputedStyle(el).backgroundColor);
        if (!rgb) continue;
        const [r, g, b] = rgb;
        // Skip saturated accent elements (e.g. blue banners or badges).
        if (Math.max(r, g, b) - Math.min(r, g, b) > 55) continue;
        const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (luminance < 128) darkVotes++;
        else lightVotes++;
        break;
      }
    }
    if (darkVotes || lightVotes) return darkVotes > lightVotes ? 'dark' : 'light';

    for (const el of [document.body, document.documentElement]) {
      if (!el) continue;
      const rgb = parseRgb(getComputedStyle(el).backgroundColor);
      if (!rgb) continue;
      const [r, g, b] = rgb;
      if (Math.max(r, g, b) - Math.min(r, g, b) > 55) continue;
      return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128 ? 'dark' : 'light';
    }
    const fg = parseRgb(getComputedStyle(document.body).color);
    if (fg) {
      const lum = 0.2126 * fg[0] + 0.7152 * fg[1] + 0.0722 * fg[2];
      if (lum < 110) return 'light';
      if (lum > 160) return 'dark';
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function pageFontFamily() {
    return getComputedStyle(document.body).fontFamily || getComputedStyle(document.documentElement).fontFamily || '';
  }

  function pickerStyles() {
    if (styles) return styles;
    styles = new CSSStyleSheet();
    styles.replaceSync(`
      :host {
        all: initial;
        position: fixed;
        z-index: 10000;
        width: min(392px, calc(100vw - 16px));
        color-scheme: light;
        font: 14px/1.4 var(--page-font, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
        color: #1c1e21;
        --text: #1c1e21;
        --surface: #ffffff;
        --surface-alt: #f5f6f8;
        --raised: #f0f2f5;
        --hover: #e5e8ec;
        --muted: #818c99;
        --border: rgba(0, 0, 0, .09);
        --border-strong: rgba(0, 0, 0, .16);
        --accent: #0077ff;
        --accent-hover: #0066dd;
        --accent-soft: rgba(0, 119, 255, .12);
        --ok: #2e9d4f;
        --ok-soft: rgba(46, 157, 79, .12);
        --warn: #b86e00;
        --warn-soft: rgba(199, 119, 0, .12);
        --danger: #e64646;
        --danger-soft: rgba(230, 70, 70, .12);
        --shadow: 0 8px 28px rgba(0, 0, 0, .14), 0 0 0 1px rgba(0, 0, 0, .06);
        --scrollbar: rgba(129, 140, 153, .42);
        --emoji-font: "VK Teams Picker Emoji", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif;
        --mode-btn: 36px;
        --mode-icon: 22px;
        --cat-btn: 36px;
        --cat-icon: 20px;
        --search-h: 40px;
        --chip-btn: 34px;
        --chip-icon: 21px;
        -webkit-font-smoothing: antialiased;
        touch-action: manipulation;
      }
      @media (pointer: coarse), (max-width: 480px) {
        :host {
          --mode-btn: 40px;
          --mode-icon: 24px;
          --cat-btn: 40px;
          --cat-icon: 22px;
          --search-h: 44px;
          --chip-btn: 38px;
          --chip-icon: 23px;
        }
      }
      :host([data-theme="dark"]) {
        color-scheme: dark;
        color: #f0f1f3;
        --text: #f0f1f3;
        --surface: #141416;
        --surface-alt: #0b0b0c;
        --raised: #222226;
        --hover: #2d2d32;
        --muted: #8b949e;
        --border: rgba(255, 255, 255, .1);
        --border-strong: rgba(255, 255, 255, .18);
        --accent: #529ef4;
        --accent-hover: #6ab0ff;
        --accent-soft: rgba(82, 158, 244, .18);
        --ok: #4bb34b;
        --ok-soft: rgba(75, 179, 75, .18);
        --warn: #f0a830;
        --warn-soft: rgba(240, 168, 48, .16);
        --danger: #ff5c5c;
        --danger-soft: rgba(255, 92, 92, .16);
        --shadow: 0 12px 34px rgba(0, 0, 0, .65), 0 0 0 1px rgba(255, 255, 255, .1);
        --scrollbar: rgba(255, 255, 255, .24);
      }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      h2, p { margin: 0; }
      h2 { font-size: 14px; font-weight: 600; }
      @keyframes pop {
        from { opacity: 0; transform: scale(.97) translateY(-4px); }
        to { opacity: 1; transform: none; }
      }
      .panel {
        display: flex;
        flex-direction: column;
        gap: 8px;
        height: min(444px, calc(100dvh - 16px));
        overflow: hidden;
        overscroll-behavior: contain;
        padding: 10px 12px 12px;
        border-radius: 14px;
        background: var(--surface);
        box-shadow: var(--shadow);
        animation: pop .14s ease-out;
      }
      @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
      .section, .browser { display: grid; gap: 8px; min-width: 0; }
      #reaction-browser { display: flex; flex: 1; flex-direction: column; min-height: 0; gap: 6px; }
      #reaction-browser > :not(.emoji-scroll), .header, .notice { flex-shrink: 0; }
      #settings {
        flex: 1;
        align-content: start;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding-right: 2px;
        scrollbar-width: thin;
        scrollbar-color: var(--scrollbar) transparent;
      }
      .header, .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .row { flex-wrap: wrap; }
      .hint { color: var(--muted); font-size: 12px; line-height: 1.35; }
      .notice {
        display: flex;
        align-items: flex-start;
        gap: 7px;
        padding: 7px 10px;
        background: var(--raised);
        border: 1px solid transparent;
        border-radius: 9px;
        font-size: 12.5px;
        line-height: 1.35;
        color: var(--text);
      }
      .notice-icon { width: 16px; height: 16px; flex: none; margin-top: 1px; }
      .notice-text { flex: 1; min-width: 0; }
      .notice-close {
        flex: none;
        display: grid;
        place-items: center;
        width: 20px;
        height: 20px;
        min-height: 20px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        opacity: .75;
      }
      .notice-close:hover { opacity: 1; background: rgba(0, 0, 0, .08); }
      .notice-close svg { width: 13px; height: 13px; }
      .notice[data-error] {
        background: var(--danger-soft);
        border-color: rgba(230, 70, 70, .35);
        color: var(--danger);
        font-weight: 500;
      }
      .log-box {
        max-height: 136px;
        overflow-y: auto;
        padding: 8px;
        border: 1px solid var(--border);
        border-radius: 8px;
        background: var(--surface);
        font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        color: var(--muted);
        white-space: pre-wrap;
        word-break: break-word;
        scrollbar-width: thin;
        scrollbar-color: var(--scrollbar) transparent;
      }
      .log-line { display: block; padding-block: 1px; }
      .log-line[data-level="ok"] { color: var(--ok); }
      .log-line[data-level="err"] { color: var(--danger); }
      .field { display: grid; gap: 5px; font-size: 13px; font-weight: 600; }
      .switch-row {
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
        min-height: 44px; padding: 6px 12px; border-radius: 9px;
        background: var(--raised); font-size: 14px; cursor: pointer;
      }
      .switch-row input[type="checkbox"] {
        appearance: none; -webkit-appearance: none; flex: none;
        width: 44px; height: 24px; min-height: 0; margin: 0; padding: 0; border: 0;
        border-radius: 999px; background: var(--border-strong); position: relative; cursor: pointer;
        transition: background-color .15s;
      }
      .switch-row input[type="checkbox"]::after {
        content: ""; position: absolute; top: 2px; left: 2px;
        width: 20px; height: 20px; border-radius: 50%; background: #fff;
        box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform .15s;
      }
      .switch-row input[type="checkbox"]:checked { background: var(--accent); }
      .switch-row input[type="checkbox"]:checked::after { transform: translateX(20px); }
      .switch-row input[type="checkbox"]:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .card {
        display: grid;
        gap: 8px;
        padding: 10px;
        border: 1px solid var(--border);
        border-radius: 12px;
        background: var(--surface-alt);
      }
      .card h2 { font-size: 13px; }
      button, input, select {
        min-width: 0;
        min-height: 32px;
        padding: 4px 10px;
        border: 1px solid var(--border-strong);
        border-radius: 8px;
        color: inherit;
        background: var(--surface);
        font: inherit;
        font-size: 13px;
        transition: background-color .12s, color .12s, border-color .12s;
      }
      button, select { cursor: pointer; }
      button:not(:disabled):hover { background: var(--raised); }
      button:disabled, input:disabled, select:disabled { cursor: default; opacity: .5; }
      input:focus, select:focus { outline: none; border-color: var(--accent); }
      .primary {
        border-color: transparent;
        background: var(--accent);
        color: #fff;
        font-weight: 500;
      }
      .primary:not(:disabled):hover { background: var(--accent-hover); }
      .danger { color: var(--danger); border-color: transparent; background: transparent; }
      .danger:not(:disabled):hover, .danger[data-confirm] { background: var(--danger-soft); }
      #mode {
        display: grid;
        place-items: center;
        width: var(--mode-btn);
        height: var(--mode-btn);
        min-height: var(--mode-btn);
        padding: 0;
        border-color: transparent;
        border-radius: 10px;
        background: transparent;
        color: var(--muted);
      }
      #mode svg { width: var(--mode-icon); height: var(--mode-icon); display: block; }
      #mode:not(:disabled):hover { background: var(--raised); color: var(--text); }
      :focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
      .emoji-scroll {
        position: relative;
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        overflow-anchor: none;
        overscroll-behavior: contain;
        scrollbar-gutter: stable;
        scrollbar-width: thin;
        scrollbar-color: var(--scrollbar) transparent;
        padding: 2px 2px 4px;
      }
      .emoji-scroll::-webkit-scrollbar, #settings::-webkit-scrollbar { width: 6px; }
      .emoji-scroll::-webkit-scrollbar-thumb, #settings::-webkit-scrollbar-thumb {
        border-radius: 999px;
        background: var(--scrollbar);
      }
      .emoji-scroll::-webkit-scrollbar-track, #settings::-webkit-scrollbar-track { background: transparent; }
      #editor-browser {
        padding: 6px;
        border: 1px solid var(--border);
        border-radius: 10px;
        background: var(--surface);
      }
      #editor-browser .emoji-scroll { height: min(176px, 28dvh); }
      .empty { display: grid; place-content: center; min-height: 100%; padding: 14px 8px; text-align: center; }
      .slots {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: 6px;
      }
      .slots .slot {
        display: grid;
        place-items: center;
        height: 38px;
        min-height: 38px;
        padding: 0;
        border-radius: 10px;
        background: var(--surface);
        border: 1px solid var(--border);
        font: 21px/1 var(--emoji-font);
      }
      .slots button.slot:not(:disabled):hover {
        background: var(--danger-soft);
        border-color: var(--danger);
        transform: none;
      }
      .slots .empty-slot {
        border-style: dashed;
        border-color: var(--border-strong);
        background: transparent;
        color: var(--muted);
        font: 12px/1 inherit;
        user-select: none;
      }
      .badge {
        display: inline-flex;
        align-items: center;
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--raised);
        color: var(--muted);
        font-size: 12px;
        font-weight: 600;
      }
      .badge[data-ready] { background: var(--ok-soft); color: var(--ok); }
      .badge[data-beta] { background: var(--warn-soft); color: var(--warn); }
      .beta-note {
        display: flex;
        align-items: flex-start;
        gap: 7px;
        padding: 7px 9px;
        border: 1px solid rgba(199, 119, 0, .26);
        border-radius: 9px;
        background: var(--warn-soft);
        color: var(--warn);
        font-size: 11.5px;
        line-height: 1.4;
      }
      .beta-note svg { width: 15px; height: 15px; flex: none; margin-top: 1px; }
      .actions { display: flex; flex-wrap: wrap; gap: 6px; }
    `);
    return styles;
  }

  function close(restoreFocus = false) {
    if (!active) return;
    const { host, anchor, observer, cleanup } = active;
    active = null;
    if (posFrame) {
      cancelAnimationFrame(posFrame);
      posFrame = 0;
    }
    cleanup();
    observer.disconnect();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('scroll', reposition, true);
    window.removeEventListener('resize', schedulePosition);
    host.remove();
    anchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus && anchor.isConnected) anchor.focus();
  }

  function outside(event) {
    const path = event.composedPath();
    if (active && !path.includes(active.host) && !path.includes(active.anchor)) close();
  }

  function schedulePosition() {
    if (!active || posFrame) return;
    posFrame = requestAnimationFrame(() => {
      posFrame = 0;
      position();
    });
  }

  function reposition(event) {
    if (active && !event.composedPath().includes(active.host)) schedulePosition();
  }

  function position() {
    if (!active) return;
    const { host, anchor } = active;
    if (!anchor.isConnected) return close();
    const rect = anchor.getBoundingClientRect();
    if (rect.width && rect.height) active.anchorRect = rect;
    const { width, height } = host.getBoundingClientRect();
    const maxLeft = window.innerWidth - width - 8;
    const edge = active.anchorRect;
    const left = edge.right + 8 <= maxLeft ? edge.right + 8 : edge.left - width - 8;
    host.style.left = `${Math.max(8, Math.min(left, maxLeft))}px`;
    host.style.top = `${Math.max(8, Math.min(edge.top, window.innerHeight - height - 8))}px`;
  }

  function toggle(anchor, send, { activeReaction = null, onClose = null } = {}) {
    const alreadyOpen = active?.anchor === anchor;
    close();
    if (alreadyOpen) return null;
    void emoji.loadFont();

    let currentActiveReaction = activeReaction ?? null;
    const hostLabel = store.INSTANCE.replace(/^https?:\/\//, '');

    const host = document.createElement('div');
    host.className = 'vk-custom-emoji-picker';
    host.dataset.theme = detectTheme();
    const pageFont = pageFontFamily();
    if (pageFont) host.style.setProperty('--page-font', pageFont);
    const root = host.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [pickerStyles()];
    root.innerHTML = `
      <section id="panel" class="panel" role="dialog" aria-labelledby="title" tabindex="-1">
        <header class="header">
          <h2 id="title">Emoji reactions</h2>
          <button id="mode" type="button" title="Settings" aria-label="Settings" disabled></button>
        </header>
        <div id="status" class="notice" role="status">
          <span id="status-icon" class="notice-icon" hidden></span>
          <span id="status-text" class="notice-text">Loading reactions…</span>
          <button id="status-close" class="notice-close" type="button" aria-label="Dismiss" hidden></button>
        </div>
        <div id="reaction-browser" class="browser" hidden></div>
        <div id="settings" class="section" hidden>
          <section class="card" aria-label="Visible shortcuts in VK Teams">
            <div class="row">
              <h2>Visible preset (6 shortcuts)</h2>
              <span class="badge" data-beta>β Beta</span>
            </div>
            <select id="visible" aria-label="Visible preset"></select>
            <div id="native-preview" class="slots" aria-label="Active 6 shortcuts"></div>
            <p class="hint">Saved for <strong id="instance-host"></strong>.</p>
            <div class="beta-note" role="note">
              <span id="beta-icon" aria-hidden="true"></span>
              <span>Beta: only applies on the first reaction to a message (existing reactions lock the message’s set). Shown in VK Teams apps; the web client keeps its stock picker.</span>
            </div>
          </section>
          <section class="card" aria-labelledby="presets-title">
            <div class="row"><h2 id="presets-title">Presets</h2><button id="new" type="button">+ New</button></div>
            <select id="manage" aria-label="Preset to edit"></select>
            <div id="default-pack" class="section">
              <div id="default-preview" class="slots"></div>
              <p class="hint">Built-in preset. Create a new preset to customize all 6 shortcuts.</p>
            </div>
            <div id="editor" class="section" hidden>
              <input id="name" type="text" aria-label="Preset name" placeholder="Preset name" maxlength="48">
              <div class="row">
                <span id="draft-count" class="badge">0 / 6</span>
                <span class="hint">Pick exactly 6 emoji · click a slot to remove</span>
              </div>
              <div id="draft-preview" class="slots"></div>
              <div class="row">
                <button id="delete" type="button" class="danger">Delete</button>
                <div class="actions">
                  <button id="clear" type="button">Clear</button>
                  <button id="discard" type="button">Discard</button>
                  <button id="save" type="button" class="primary">Save</button>
                </div>
              </div>
              <div id="editor-browser" class="browser"></div>
            </div>
          </section>
          <section class="card" aria-labelledby="emoji-data-title">
            <div class="row">
              <h2 id="emoji-data-title">Emoji data</h2>
              <span id="emoji-data-badge" class="badge">Built-in</span>
            </div>
            <p id="emoji-data-info" class="hint">Checking local cache…</p>
            <div class="actions">
              <button id="check-updates" type="button">Check for updates</button>
              <button id="rebuild-cache" type="button">Rebuild cache</button>
            </div>
          </section>
          <section class="card" aria-labelledby="history-title">
            <div class="row">
              <div><h2 id="history-title">Reaction history</h2><p class="hint">Saved only in this browser.</p></div>
              <button id="clear-history" type="button">Clear</button>
            </div>
          </section>
          <section class="card" aria-labelledby="debug-title">
            <div class="row">
              <h2 id="debug-title">Debug log</h2>
              <div class="actions" id="debug-actions" hidden>
                <button id="test-error" type="button">Test error</button>
                <button id="copy-logs" type="button">Copy</button>
                <button id="clear-logs" type="button">Clear</button>
              </div>
            </div>
            <label class="switch-row"><span>Enable debug logging</span><input id="debug-toggle" type="checkbox" aria-label="Enable debug logging"/></label>
            <div id="debug-log" class="log-box" role="log" aria-live="off" hidden>No log entries yet.</div>
          </section>
        </div>
      </section>`;

    const $ = (id) => root.getElementById(id);
    const gearIcon = createSvg(GEAR_SHAPES, { viewBox: '0 0 24 24' });
    const backIcon = createSvg(BACK_SHAPES);
    const panel = $('panel');
    const mode = $('mode');
    mode.append(gearIcon.cloneNode(true));
    $('status-icon').append(createSvg(ERR_SHAPES));
    $('status-close').append(createSvg(DISMISS_SHAPES, { viewBox: '0 0 16 16' }));
    $('beta-icon').append(createSvg(WARN_SHAPES, { strokeWidth: '1.75' }));
    const visible = $('visible');
    const manage = $('manage');
    const name = $('name');
    const status = $('status');
    $('instance-host').textContent = hostLabel;
    let state = store.value;
    let settings = false;
    let busy = false;
    let managedId = base.id;
    let draft = new Set();
    let confirmingDelete = false;
    let syncingData = false;
    let reactions;
    let catalog;
    let unsubData = () => {};
    let unsubLogs = () => {};

    const presets = () => [base, ...state.presets];
    const find = (id) => state.presets.find((preset) => preset.id === id) ?? base;
    const nativePreset = () => find(state.visibleId);
    const managedPreset = () => find(managedId);
    const modified = () => settings && (managedId === null || name.value.trim() !== managedPreset().name || !sameList([...draft], managedPreset().emojis));

    function formatLogLine(entry) {
      const d = new Date(entry.ts || Date.now());
      const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
      return `${t} [${entry.scope || 'app'}] ${entry.msg}`;
    }

    function syncDebugVisibility() {
      const enabled = store.debugLogging;
      $('debug-toggle').checked = enabled;
      $('debug-actions').hidden = !enabled;
      $('debug-log').hidden = !enabled;
    }

    function renderLogs() {
      const box = $('debug-log');
      const items = store.logs;
      $('copy-logs').disabled = busy || !items.length;
      $('clear-logs').disabled = busy || !items.length;
      if (!items.length) {
        box.textContent = 'No log entries yet.';
        return;
      }
      box.replaceChildren(...items.slice().reverse().map((entry) => {
        const line = document.createElement('span');
        line.className = 'log-line';
        if (entry.level) line.dataset.level = entry.level;
        line.textContent = formatLogLine(entry);
        return line;
      }));
    }

    function formatRelativeTime(ts) {
      if (!ts) return '';
      const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
      if (mins < 1) return 'just now';
      if (mins < 60) return `${mins}m ago`;
      const hrs = Math.floor(mins / 60);
      if (hrs < 24) return `${hrs}h ago`;
      const days = Math.floor(hrs / 24);
      return `${days}d ago`;
    }

    function renderEmojiData() {
      const { meta, totalEmojis } = emoji.getCacheMeta();
      const badge = $('emoji-data-badge');
      const info = $('emoji-data-info');
      if (syncingData) {
        badge.textContent = 'Updating…';
        badge.toggleAttribute('data-ready', false);
        info.textContent = 'Fetching Unicode CLDR keywords (EN + RU) and caching locally…';
        return;
      }
      if (meta?.version) {
        badge.textContent = `CLDR v${meta.version}`;
        badge.toggleAttribute('data-ready', true);
        const extra = meta.extraCount ? ` (+${meta.extraCount} new)` : '';
        const when = formatRelativeTime(meta.updatedAt);
        info.textContent = `${totalEmojis.toLocaleString()} emoji${extra} · EN + RU cached${when ? ` · updated ${when}` : ''}.`;
      } else {
        badge.textContent = 'Built-in';
        badge.toggleAttribute('data-ready', false);
        info.textContent = `${totalEmojis.toLocaleString()} emoji · English names offline. Sync to cache EN + RU CLDR keywords.`;
      }
    }

    function notify(text = '', error = false) {
      $('status-text').textContent = text;
      status.hidden = !text;
      status.setAttribute('role', error ? 'alert' : 'status');
      status.toggleAttribute('data-error', error);
      $('status-icon').hidden = !error;
      $('status-close').hidden = !error;
    }

    function updateControls() {
      const dirty = modified();
      const complete = draft.size === NATIVE_SLOTS;
      mode.disabled = busy || dirty;
      visible.disabled = manage.disabled = $('new').disabled = busy || dirty;
      name.disabled = busy;
      $('save').disabled = busy || !dirty || !name.value.trim() || !complete;
      $('discard').disabled = busy || !dirty;
      $('clear').disabled = busy || !draft.size;
      $('clear-history').disabled = busy || !store.history.length;
      $('copy-logs').disabled = busy || !store.logs.length;
      $('clear-logs').disabled = busy || !store.logs.length;
      $('check-updates').disabled = busy || syncingData;
      $('rebuild-cache').disabled = busy || syncingData;
      $('delete').hidden = managedId === null;
      $('delete').disabled = busy || dirty;
      $('delete').textContent = confirmingDelete ? 'Confirm delete' : 'Delete';
      $('delete').toggleAttribute('data-confirm', confirmingDelete);
      $('draft-count').textContent = `${draft.size} / ${NATIVE_SLOTS}`;
      $('draft-count').toggleAttribute('data-ready', complete);
    }

    function options(select, choices, selected) {
      select.replaceChildren(...choices.map(({ id, name: label }) => new Option(label, id, false, selected === id)));
    }

    function renderSlots(container, items) {
      container.replaceChildren(...items.slice(0, NATIVE_SLOTS).map((item) => {
        const span = document.createElement('span');
        span.className = 'slot';
        span.textContent = item;
        return span;
      }));
    }

    function renderChoices() {
      const pack = nativePreset();
      options(visible, presets(), pack.id);
      renderSlots($('native-preview'), pack.emojis);
    }

    function renderDraft() {
      const items = [...draft];
      const cells = [];
      for (let i = 0; i < NATIVE_SLOTS; i++) {
        const item = items[i];
        if (item) {
          const button = emoji.button(item, `Remove ${item}`);
          button.classList.add('slot');
          button.addEventListener('click', () => {
            if (busy) return;
            toggleEmoji(item);
            ($('draft-preview').querySelectorAll('button')[i] ?? $('draft-preview').querySelector('button:last-of-type') ?? catalog.search).focus();
          });
          cells.push(button);
        } else {
          const placeholder = document.createElement('span');
          placeholder.className = 'slot empty-slot';
          placeholder.setAttribute('aria-hidden', 'true');
          placeholder.textContent = String(i + 1);
          cells.push(placeholder);
        }
      }
      $('draft-preview').replaceChildren(...cells);
      catalog?.refreshSelection();
      updateControls();
    }

    function selectManaged(id) {
      managedId = id;
      const preset = id === null ? nativePreset() : managedPreset();
      name.value = id === null ? '' : preset.name;
      draft = new Set(preset.emojis.slice(0, NATIVE_SLOTS));
      confirmingDelete = false;
      const list = presets();
      if (id === null) list.push({ id: '', name: 'New preset' });
      options(manage, list, id ?? '');
      const editable = id !== base.id;
      $('editor').hidden = !editable;
      $('default-pack').hidden = editable;
      if (editable && !catalog) {
        catalog = emoji.mount($('editor-browser'), {
          label: 'Search emoji to add to the preset', onPick: toggleEmoji, isSelected: (item) => draft.has(item),
        });
        catalog.setPack([]);
      }
      if (editable) renderDraft();
      else updateControls();
    }

    function toggleEmoji(item) {
      if (busy) return;
      if (draft.delete(item)) {
        confirmingDelete = false;
        notify();
        renderDraft();
        return;
      }
      if (draft.size >= NATIVE_SLOTS) {
        notify(`Presets hold exactly ${NATIVE_SLOTS} emoji. Click a slot to remove one first.`);
        return;
      }
      draft.add(item);
      confirmingDelete = false;
      notify();
      renderDraft();
    }

    function renderReactions() {
      reactions.setPack(nativePreset().emojis, { name: 'Quick reactions', history: store.history, activeReaction: currentActiveReaction });
    }

    async function persist(patch, message, nextManaged) {
      busy = true;
      updateControls();
      try {
        state = await store.save({ ...store.value, ...patch });
        if (active?.host !== host) return;
        renderChoices();
        if (nextManaged !== undefined) selectManaged(nextManaged);
        renderReactions();
        notify(message);
      } catch {
        renderChoices();
        notify('Could not save settings. Try again.', true);
      } finally {
        busy = false;
        updateControls();
      }
    }

    async function pick(item) {
      if (busy || settings) return;
      // Payload is the full catalog ordered preset-first (see withCatalog):
      // content.js derives the 6-emoji preset from its head and uses the
      // whole list only as a logged last-resort probe palette.
      const payload = emoji.withCatalog(nativePreset().emojis);
      busy = true;
      updateControls();
      notify(`Sending ${item}…`);
      let result;
      try {
        result = await send(item, payload);
      } catch {
        result = 'Couldn’t send the reaction. Try again.';
      }
      const failure = typeof result === 'string' ? result : null;
      if (!failure && !result?.removed) await store.recordUsage(item).catch(() => {});
      if (active?.host !== host) return;
      busy = false;
      if (!failure) close(true);
      else {
        updateControls();
        notify(failure, true);
      }
    }

    function setSettingsView(open, { keepNotice = false } = {}) {
      settings = open;
      $('title').textContent = settings ? 'Settings' : 'Emoji reactions';
      mode.replaceChildren((settings ? backIcon : gearIcon).cloneNode(true));
      const modeLabel = settings ? 'Back to emoji' : 'Settings';
      mode.title = modeLabel;
      mode.setAttribute('aria-label', modeLabel);
      $('settings').hidden = !settings;
      $('reaction-browser').hidden = settings;
      confirmingDelete = false;
      if (!keepNotice) notify();
      updateControls();
    }

    mode.addEventListener('click', () => setSettingsView(!settings));
    $('status-close').addEventListener('click', () => notify());
    syncDebugVisibility();
    $('debug-toggle').addEventListener('change', async () => {
      const enabled = await store.setDebugLogging($('debug-toggle').checked);
      if (enabled) void store.log('info', 'debug', 'Debug logging enabled');
      syncDebugVisibility();
      renderLogs();
    });
    $('test-error').addEventListener('click', () => {
      void store.log('err', 'test', 'Simulated error: reaction/add -> HTTP 200 code=40000');
      if (settings && !modified()) setSettingsView(false, { keepNotice: true });
      notify('VK Teams didn’t confirm 🔥 (40000 — simulated error).', true);
    });
    async function triggerEmojiUpdate(force) {
      if (syncingData || busy) return;
      syncingData = true;
      renderEmojiData();
      updateControls();
      notify(force ? 'Rebuilding emoji cache…' : 'Checking for emoji updates…');
      const res = await emoji.updateData({ force });
      if (active?.host !== host) return;
      syncingData = false;
      renderEmojiData();
      updateControls();
      if (res?.ok) {
        const ver = res.meta?.version ? `v${res.meta.version}` : 'latest';
        notify(res.status === 'updated'
          ? `Emoji data updated to CLDR ${ver}.`
          : `Emoji data is already up to date (${ver}).`);
      } else {
        notify(res?.error || 'Could not update emoji data.', true);
      }
    }

    $('check-updates').addEventListener('click', () => void triggerEmojiUpdate(false));
    $('rebuild-cache').addEventListener('click', () => void triggerEmojiUpdate(true));
    $('copy-logs').addEventListener('click', async () => {
      const text = store.logs.map(formatLogLine).join('\n');
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        notify('Debug log copied.');
      } catch {
        notify('Could not copy to clipboard.', true);
      }
    });
    $('clear-logs').addEventListener('click', async () => {
      await store.clearLogs().catch(() => {});
      if (active?.host === host) {
        renderLogs();
        notify('Debug log cleared.');
      }
    });
    $('clear-history').addEventListener('click', async () => {
      busy = true;
      updateControls();
      try {
        await store.clearHistory();
        if (active?.host === host) {
          renderReactions();
          notify('Reaction history cleared.');
        }
      } catch {
        notify('Could not clear reaction history. Try again.', true);
      } finally {
        busy = false;
        updateControls();
      }
    });
    visible.addEventListener('change', () => void persist({ visibleId: visible.value }));
    manage.addEventListener('change', () => { selectManaged(manage.value); notify(); });
    $('new').addEventListener('click', () => { selectManaged(null); notify(); name.focus(); });
    name.addEventListener('input', () => { confirmingDelete = false; notify(); updateControls(); });
    $('clear').addEventListener('click', () => { draft.clear(); confirmingDelete = false; notify(); renderDraft(); });
    $('discard').addEventListener('click', () => { selectManaged(managedId ?? base.id); notify(); });
    $('save').addEventListener('click', () => {
      if (draft.size !== NATIVE_SLOTS) return;
      const id = managedId ?? crypto.randomUUID();
      const list = new Map(store.value.presets.map((preset) => [preset.id, preset]));
      list.set(id, { id, name: name.value.trim(), emojis: [...draft] });
      void persist({ presets: [...list.values()] }, 'Preset saved.', id);
    });
    $('delete').addEventListener('click', () => {
      if (!confirmingDelete) {
        confirmingDelete = true;
        updateControls();
        notify(`Delete “${managedPreset().name}”? Click Confirm delete to proceed.`);
        return;
      }
      void persist({ presets: store.value.presets.filter(({ id }) => id !== managedId) }, 'Preset deleted.', base.id);
    });

    host.addEventListener('click', (event) => event.stopPropagation());
    host.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    });
    document.body.append(host);
    const observer = new ResizeObserver(schedulePosition);
    active = {
      host,
      anchor,
      observer,
      anchorRect: anchor.getBoundingClientRect(),
      cleanup() {
        onClose?.();
        unsubData();
        unsubLogs();
        reactions?.disconnect();
        catalog?.disconnect();
      },
    };
    anchor.setAttribute('aria-expanded', 'true');
    observer.observe(host);
    position();
    panel.focus({ preventScroll: true });
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', reposition, { capture: true, passive: true });
    window.addEventListener('resize', schedulePosition, { passive: true });

    void Promise.all([store.ready, emoji.ready]).then(() => {
      if (active?.host !== host) return;
      state = store.value;
      reactions = emoji.mount($('reaction-browser'), { label: 'Search emoji', onPick: pick, showHistory: true });
      $('reaction-browser').hidden = false;
      unsubData = emoji.onDataChange(renderEmojiData);
      unsubLogs = store.onLogsChange(renderLogs);
      renderReactions();
      renderChoices();
      renderEmojiData();
      syncDebugVisibility();
      renderLogs();
      renderSlots($('default-preview'), base.emojis);
      selectManaged(base.id);
      notify();
    });

    return {
      setActiveReaction(nextEmoji) {
        if (active?.host !== host) return;
        const normalized = nextEmoji || null;
        if (normalized === currentActiveReaction) return;
        currentActiveReaction = normalized;
        if (reactions) reactions.setActiveReaction(normalized);
      },
    };
  }

  return { toggle, detectTheme, pageFontFamily };
})();
