// Vim-like Quick Switcher (Ctrl+K / Cmd+K) for VK Teams / VK Workspace web.
// Isolated Shadow DOM UI, layout-independent Vim keybindings (e.code), zero conflict with VK Teams shortcuts.
globalThis.VK_TEAMS_QUICK_SWITCHER = (() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;
  const rapi = globalThis.VK_TEAMS_RAPI;
  const store = globalThis.VK_TEAMS_REACTIONS;
  const INSTANCE = store?.INSTANCE ?? (typeof location?.origin === 'string' && location.origin !== 'null' ? location.origin : 'default');
  const ENABLED_KEY = 'quickSwitcherEnabled';
  const THEME_KEY = 'setupTheme';
  const MRU_KEY = `switcherMru:${INSTANCE}`;
  const MRU_LIMIT = 30;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SN_RE = /[\w.+-]+@[\w.-]+/;
  const CHAT_SN_ATTRS = ['data-sn', 'data-chat-sn', 'data-dialog-id', 'data-aimid', 'data-contact-sn', 'data-chat-id'];
  const ACTIVE_ITEM_RE = /(?:active|selected|current|opened|focused)/i;
  const MESSAGE_SELECTOR = '.imMessage, .im-message';
  const TABS = [
    { id: 'all', label: 'All' },
    { id: 'unread', label: 'Unread' },
    { id: 'people', label: 'People' },
    { id: 'commands', label: 'Commands' },
  ];

  let enabled = true;
  let themePref = 'system';
  let mru = [];
  let currentChat = null;
  let previousChat = null;
  let routeTemplate = null; // { kind: 'hash' | 'path', template: string }
  let modal = null;
  let styles = null;
  let toastTimer = 0;
  let toastEl = null;
  let composerFocusTimer = 0;

  function log(level, msg) {
    if (store?.log) void store.log(level, 'switcher', msg);
  }

  function createSvg(shapes, { viewBox = '0 0 20 20', strokeWidth = '1.7' } = {}) {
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

  const ICONS = {
    search: [
      ['circle', { cx: '9', cy: '9', r: '5.75' }],
      ['path', { d: 'm13.3 13.3 3.45 3.45' }],
    ],
    group: [
      ['circle', { cx: '8', cy: '7.5', r: '2.5' }],
      ['path', { d: 'M3.5 15.5a4.5 4.5 0 0 1 9 0' }],
      ['circle', { cx: '14', cy: '8.5', r: '1.8' }],
      ['path', { d: 'M14 12.2a3.2 3.2 0 0 1 3 3.3' }],
    ],
    command: [
      ['path', { d: 'm6 7 3.5 3L6 13' }],
      ['path', { d: 'M11 13h3.5' }],
    ],
    help: [
      ['circle', { cx: '10', cy: '10', r: '7.25' }],
      ['path', { d: 'M8.2 8a1.9 1.9 0 0 1 3.6.7c0 1.3-1.8 1.6-1.8 2.8' }],
      ['circle', { cx: '10', cy: '14', r: '.7', fill: 'currentColor', stroke: 'none' }],
    ],
  };

  function normalizeText(value) {
    return String(value ?? '').toLowerCase().replace(/ё/g, 'е').trim();
  }

  // Fuzzy match returning { score, ranges } or null. Supports Cyrillic (ё=е) and multi-word queries.
  function fuzzyMatch(rawQuery, rawTarget) {
    const query = normalizeText(rawQuery);
    if (!query) return { score: 0, ranges: [] };
    const target = normalizeText(rawTarget);
    if (!target) return null;

    const exactIdx = target.indexOf(query);
    if (exactIdx >= 0) {
      let score = 200 - Math.min(exactIdx, 60);
      if (exactIdx === 0) score += 80;
      else if (/[\s._\-/@]/.test(target[exactIdx - 1])) score += 45;
      if (target.length === query.length) score += 50;
      return { score, ranges: [[exactIdx, exactIdx + query.length]] };
    }

    const tokens = query.split(/\s+/).filter(Boolean);
    if (tokens.length > 1) {
      let total = 0;
      const ranges = [];
      for (const tok of tokens) {
        const sub = fuzzyMatch(tok, target);
        if (!sub) return null;
        total += sub.score;
        ranges.push(...sub.ranges);
      }
      return { score: Math.round(total / tokens.length), ranges };
    }

    // Subsequence fuzzy match
    let qi = 0;
    let score = 0;
    let consecutive = 0;
    const indices = [];
    for (let ti = 0; ti < target.length && qi < query.length; ti++) {
      if (target[ti] === query[qi]) {
        indices.push(ti);
        consecutive++;
        score += 10 + consecutive * 4;
        if (ti === 0 || /[\s._\-/@]/.test(target[ti - 1])) score += 16;
        qi++;
      } else {
        consecutive = 0;
      }
    }
    if (qi !== query.length) return null;
    score -= Math.min(target.length - query.length, 40);

    // Collapse adjacent indices into highlight ranges
    const ranges = [];
    for (const idx of indices) {
      const last = ranges[ranges.length - 1];
      if (last && last[1] === idx) last[1] = idx + 1;
      else ranges.push([idx, idx + 1]);
    }
    return { score: Math.max(1, score), ranges };
  }

  function renderHighlighted(text, ranges) {
    const frag = document.createDocumentFragment();
    if (!ranges?.length) {
      frag.append(document.createTextNode(text));
      return frag;
    }
    const sorted = ranges
      .slice()
      .sort((a, b) => a[0] - b[0])
      .reduce((acc, [s, e]) => {
        const prev = acc[acc.length - 1];
        if (prev && s <= prev[1]) prev[1] = Math.max(prev[1], e);
        else acc.push([s, e]);
        return acc;
      }, []);
    let cursor = 0;
    for (const [start, end] of sorted) {
      const s = Math.max(cursor, Math.min(start, text.length));
      const e = Math.max(s, Math.min(end, text.length));
      if (s > cursor) frag.append(document.createTextNode(text.slice(cursor, s)));
      if (e > s) {
        const mark = document.createElement('mark');
        mark.textContent = text.slice(s, e);
        frag.append(mark);
      }
      cursor = e;
    }
    if (cursor < text.length) frag.append(document.createTextNode(text.slice(cursor)));
    return frag;
  }

  function parseRgb(str) {
    const m = str?.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)/);
    if (!m) return null;
    const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4]);
    if (alpha <= 0.2) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }

  function detectTheme() {
    if (themePref === 'dark' || themePref === 'light') return themePref;
    const points = [
      [Math.floor(window.innerWidth * 0.12), Math.floor(window.innerHeight * 0.5)],
      [Math.floor(window.innerWidth * 0.65), 24],
    ];
    let darkVotes = 0;
    let lightVotes = 0;
    for (const [x, y] of points) {
      if (typeof document.elementsFromPoint !== 'function') break;
      for (const el of document.elementsFromPoint(x, y)) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) continue;
        if (el.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker')) continue;
        const rgb = parseRgb(getComputedStyle(el).backgroundColor);
        if (!rgb) continue;
        const [r, g, b] = rgb;
        if (Math.max(r, g, b) - Math.min(r, g, b) > 55) continue;
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (lum < 128) darkVotes++;
        else lightVotes++;
        break;
      }
    }
    if (darkVotes || lightVotes) return darkVotes > lightVotes ? 'dark' : 'light';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function pageFontFamily() {
    return getComputedStyle(document.body).fontFamily || getComputedStyle(document.documentElement).fontFamily || '';
  }

  function isEditableTarget(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  function extractSnFromElement(el) {
    if (!el) return '';
    for (const attr of CHAT_SN_ATTRS) {
      const val = el.getAttribute?.(attr)?.trim();
      if (val) return val;
    }
    const href = el.getAttribute?.('href') || el.querySelector?.('a[href]')?.getAttribute('href') || '';
    if (href) {
      try {
        const decoded = decodeURIComponent(href);
        const m = decoded.match(SN_RE);
        if (m) return m[0];
      } catch {
        // ignore malformed URL
      }
    }
    return '';
  }

  function extractUnread(el) {
    let unread = 0;
    let mentioned = false;
    const badges = el.querySelectorAll('[class*="unread" i], [class*="counter" i], [class*="badge" i], [data-unread]');
    for (const badge of badges) {
      const attr = badge.getAttribute('data-unread');
      if (attr && /^\d+$/.test(attr)) unread = Math.max(unread, Number(attr));
      const text = (badge.textContent ?? '').trim();
      if (!text) continue;
      if (text === '@') {
        mentioned = true;
        continue;
      }
      const m = text.match(/^(\d+)(?:\+)?$/);
      if (m) unread = Math.max(unread, Number(m[1]));
      else if (text.includes('@')) mentioned = true;
    }
    return { unread, mentioned };
  }

  function extractChatMeta(el) {
    const sn = extractSnFromElement(el);
    const titleEl = el.querySelector('[class*="title" i], [class*="name" i], [class*="friendly" i], [class*="caption" i], strong, h3, h4');
    const previewEl = el.querySelector('[class*="last" i], [class*="preview" i], [class*="message" i], [class*="snippet" i], [class*="text" i], [class*="sub" i]');

    let name = (titleEl?.textContent ?? '').replace(/\s+/g, ' ').trim();
    let preview = (previewEl && previewEl !== titleEl ? previewEl.textContent : '')?.replace(/\s+/g, ' ').trim() || '';

    if (!name) {
      const lines = (el.innerText || el.textContent || '')
        .split('\n')
        .map((s) => s.trim())
        .filter((s) => s && !/^\d{1,2}:\d{2}$/.test(s) && !/^\d+\+?$/.test(s));
      name = lines[0] || sn;
      if (!preview && lines.length > 1) preview = lines[1];
    }
    if (!name) return null;

    const { unread, mentioned } = extractUnread(el);
    const img = el.querySelector('img[src]');
    const rawAvatar = img?.getAttribute('src') || '';
    const avatar = /^(?:https?:\/\/|data:image\/)/i.test(rawAvatar) ? rawAvatar : '';
    const cls = typeof el.className === 'string' ? el.className : '';
    const active = ACTIVE_ITEM_RE.test(cls)
      || el.getAttribute('aria-selected') === 'true'
      || el.getAttribute('aria-current') === 'page'
      || el.getAttribute('aria-current') === 'true'
      || Boolean(sn && currentChat?.sn === sn);

    return {
      sn,
      name: name.slice(0, 80),
      subtitle: preview.slice(0, 96) || (sn && sn !== name ? sn : ''),
      unread,
      mentioned,
      active,
      avatar,
      kind: sn.endsWith('@chat.agent') ? 'group' : 'chat',
      source: 'sidebar',
      el,
    };
  }

  // Resilient multi-strategy scanner for VK Teams Web sidebar dialogs.
  function scanSidebarChats() {
    const candidates = new Set();
    const explicitSelectors = CHAT_SN_ATTRS.map((a) => `[${a}]`).join(',');
    for (const el of document.querySelectorAll(explicitSelectors)) {
      if (el.closest(MESSAGE_SELECTOR) || el.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker')) continue;
      candidates.add(el);
    }

    const listContainers = document.querySelectorAll(
      '[class*="dialog-list" i], [class*="dialogs" i], [class*="chat-list" i], [class*="chats-list" i], [class*="recents" i], [role="listbox"], [role="list"]',
    );
    for (const box of listContainers) {
      if (box.closest(MESSAGE_SELECTOR) || box.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker')) continue;
      for (const item of box.querySelectorAll(':scope > *, [role="listitem"], [role="option"], [class*="dialog" i][class*="item" i], [class*="chat" i][class*="item" i], a[href]')) {
        if (item.closest(MESSAGE_SELECTOR)) continue;
        candidates.add(item);
      }
    }

    if (candidates.size < 2) {
      for (const a of document.querySelectorAll('a[href*="@"]')) {
        if (a.closest(MESSAGE_SELECTOR) || a.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker')) continue;
        candidates.add(a);
      }
    }

    const items = [];
    const seenKeys = new Set();
    for (const el of candidates) {
      if (!el.isConnected) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 110 || rect.height < 28 || rect.height > 140) continue;
      // Ignore main message column elements if any slipped in (sidebar lives on left half on desktop)
      if (window.innerWidth >= 760 && rect.left > window.innerWidth * 0.48) continue;
      const meta = extractChatMeta(el);
      if (!meta) continue;
      const key = meta.sn || `name:${normalizeText(meta.name)}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      items.push(meta);
    }
    return items;
  }

  function learnRouteFromLocation() {
    try {
      const hash = decodeURIComponent(location.hash || '');
      const hashMatch = hash.match(SN_RE);
      if (hashMatch) {
        routeTemplate = { kind: 'hash', template: hash.replace(hashMatch[0], '{sn}') };
        return hashMatch[0];
      }
      const path = decodeURIComponent(location.pathname || '');
      const pathMatch = path.match(SN_RE);
      if (pathMatch) {
        routeTemplate = { kind: 'path', template: path.replace(pathMatch[0], '{sn}') };
        return pathMatch[0];
      }
    } catch {
      // ignore malformed URL
    }
    return '';
  }

  function recordVisit(chat) {
    if (!chat || (!chat.sn && !chat.name)) return;
    const key = chat.sn || `name:${normalizeText(chat.name)}`;
    const prevKey = currentChat ? (currentChat.sn || `name:${normalizeText(currentChat.name)}`) : '';
    if (prevKey && prevKey !== key) {
      previousChat = { ...currentChat };
    }
    currentChat = {
      sn: chat.sn || '',
      name: chat.name || chat.sn,
      subtitle: chat.subtitle || '',
      kind: chat.kind || (chat.sn?.endsWith('@chat.agent') ? 'group' : 'chat'),
      ts: Date.now(),
    };
    const next = [
      currentChat,
      ...mru.filter((entry) => (entry.sn || `name:${normalizeText(entry.name)}`) !== key),
    ].slice(0, MRU_LIMIT);
    mru = next;
    void api.storage?.local?.set({ [MRU_KEY]: next }).catch?.(() => {});
  }

  function syncActiveFromLocation() {
    const sn = learnRouteFromLocation();
    if (!sn) return;
    if (currentChat?.sn === sn) return;
    const sidebar = scanSidebarChats();
    const match = sidebar.find((item) => item.sn === sn);
    recordVisit(match || { sn, name: sn, subtitle: '', kind: sn.endsWith('@chat.agent') ? 'group' : 'chat' });
  }

  function focusComposer() {
    if (modal) return false;
    const selectors = [
      '[contenteditable="true"][role="textbox"]',
      '[class*="input" i][contenteditable="true"]',
      'textarea[class*="input" i]',
      'textarea[placeholder]',
      '[contenteditable="true"]',
    ];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        if (el.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width >= 140 && rect.height >= 20) {
          el.focus();
          return true;
        }
      }
    }
    return false;
  }

  function clickChatElement(el) {
    if (!el?.isConnected) return false;
    try {
      el.scrollIntoView({ block: 'nearest' });
      el.click();
      return true;
    } catch {
      return false;
    }
  }

  function populateNativeSearch(query) {
    const selectors = [
      'input[type="search"]',
      'input[placeholder*="Search" i]',
      'input[placeholder*="Поиск" i]',
      '[class*="search" i] input',
    ];
    for (const sel of selectors) {
      for (const input of document.querySelectorAll(sel)) {
        if (input.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker')) continue;
        const rect = input.getBoundingClientRect();
        if (rect.width < 80 || rect.height < 18) continue;
        input.focus();
        const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        if (proto?.set) proto.set.call(input, query);
        else input.value = query;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      }
    }
    return false;
  }

  function scheduleFocusComposer(delayMs = 60) {
    clearTimeout(composerFocusTimer);
    composerFocusTimer = setTimeout(() => {
      composerFocusTimer = 0;
      if (!modal) focusComposer();
    }, delayMs);
  }

  function navigateToChat(item) {
    if (!item) return false;
    const sidebar = scanSidebarChats();
    let targetEl = item.el?.isConnected ? item.el : null;
    if (!targetEl && item.sn) {
      targetEl = sidebar.find((c) => c.sn === item.sn)?.el ?? null;
    }
    if (!targetEl && item.name) {
      const targetName = normalizeText(item.name);
      targetEl = sidebar.find((c) => normalizeText(c.name) === targetName)?.el ?? null;
    }

    if (targetEl && clickChatElement(targetEl)) {
      recordVisit(item);
      scheduleFocusComposer(60);
      return true;
    }

    if (item.sn) {
      learnRouteFromLocation();
      if (routeTemplate?.kind === 'hash') {
        const nextHash = routeTemplate.template.replace('{sn}', encodeURIComponent(item.sn));
        location.hash = nextHash;
        recordVisit(item);
        scheduleFocusComposer(120);
        return true;
      }
      if (routeTemplate?.kind === 'path') {
        const nextPath = routeTemplate.template.replace('{sn}', encodeURIComponent(item.sn));
        history.pushState(null, '', nextPath);
        window.dispatchEvent(new PopStateEvent('popstate'));
        recordVisit(item);
        scheduleFocusComposer(120);
        return true;
      }
      if (populateNativeSearch(item.sn || item.name)) {
        showToast(`Searching "${item.name}" in VK Teams`);
        return true;
      }
    }
    showToast(`Could not open "${item.name || item.sn}"`);
    return false;
  }

  function jumpUnread(direction = 1) {
    const chats = scanSidebarChats().filter((c) => c.unread > 0 || c.mentioned);
    if (!chats.length) {
      showToast('No unread chats');
      return false;
    }
    const activeIdx = chats.findIndex((c) => c.active || (currentChat?.sn && c.sn === currentChat.sn));
    let nextIdx;
    if (activeIdx < 0) nextIdx = direction > 0 ? 0 : chats.length - 1;
    else nextIdx = (activeIdx + direction + chats.length) % chats.length;
    const target = chats[nextIdx];
    navigateToChat(target);
    showToast(`${target.name}${target.unread ? ` (${target.unread})` : ''}`);
    return true;
  }

  function jumpPreviousChat() {
    if (previousChat) {
      const target = { ...previousChat };
      navigateToChat(target);
      return true;
    }
    const fallback = mru.find((item) => item.sn !== currentChat?.sn || item.name !== currentChat?.name);
    if (fallback) {
      navigateToChat(fallback);
      return true;
    }
    showToast('No previous chat yet');
    return false;
  }

  function openExtensionSettings() {
    try {
      api.runtime?.sendMessage?.({ type: 'setup:open' });
    } catch {
      // ignore
    }
  }

  function buildCommands() {
    return [
      {
        id: 'cmd:next-unread',
        name: 'Jump to next unread chat',
        subtitle: 'Navigate to the next chat with unread messages',
        shortcut: 'Alt+Shift+J',
        kind: 'command',
        run: () => jumpUnread(1),
      },
      {
        id: 'cmd:prev-unread',
        name: 'Jump to previous unread chat',
        subtitle: 'Navigate to the previous chat with unread messages',
        shortcut: 'Alt+Shift+K',
        kind: 'command',
        run: () => jumpUnread(-1),
      },
      {
        id: 'cmd:prev-chat',
        name: 'Switch to previous chat',
        subtitle: 'Alternate between your last two chats (Vim Ctrl+^)',
        shortcut: 'Alt+Shift+H',
        kind: 'command',
        run: () => jumpPreviousChat(),
      },
      {
        id: 'cmd:focus-composer',
        name: 'Focus message input',
        subtitle: 'Move cursor straight to the active chat composer',
        shortcut: '',
        kind: 'command',
        run: () => focusComposer(),
      },
      {
        id: 'cmd:settings',
        name: 'Open extension settings',
        subtitle: 'Manage VK Teams servers, Appearance, and Shortcuts',
        shortcut: '',
        kind: 'command',
        run: () => openExtensionSettings(),
      },
    ];
  }

  function showToast(text) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'vk-quick-switcher-toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      toastEl.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:10002;padding:7px 14px;border-radius:999px;background:#1d2735;color:#edf1f5;font:500 13px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.28);pointer-events:none;transition:opacity .15s;opacity:0';
      document.body.append(toastEl);
    }
    toastEl.textContent = text;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastEl) toastEl.style.opacity = '0';
    }, 1800);
  }

  function switcherStyles() {
    if (styles) return styles;
    styles = new CSSStyleSheet();
    styles.replaceSync(`
      :host {
        all: initial;
        position: fixed;
        inset: 0;
        z-index: 10001;
        display: grid;
        place-items: start center;
        padding: min(11vh, 84px) 12px 16px;
        background: rgba(16, 22, 32, .32);
        backdrop-filter: blur(2px);
        color-scheme: light;
        font: 14px/1.4 var(--page-font, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
        color: #1d2126;
        --bg: #ffffff;
        --surface-alt: #f5f7fa;
        --hover: #eef3f9;
        --selected: #e7f1fd;
        --text: #1d2126;
        --muted: #828c99;
        --sep: #e6e9ee;
        --accent: #3584e4;
        --accent-soft: #eef5fd;
        --icon-bg: #f0f5fc;
        --ok: #2a8a43;
        --ok-soft: #e9f7ed;
        --mark-bg: rgba(53, 132, 228, .18);
        --kbd-bg: #f0f2f5;
        --kbd-border: #d5dce4;
        --shadow: 0 18px 48px rgba(15, 23, 36, .22), 0 0 0 1px rgba(15, 23, 36, .08);
        -webkit-font-smoothing: antialiased;
      }
      :host([data-theme="dark"]) {
        color-scheme: dark;
        color: #edf1f5;
        background: rgba(6, 10, 16, .55);
        --bg: #151d28;
        --surface-alt: #121923;
        --hover: #1d2735;
        --selected: #20344c;
        --text: #edf1f5;
        --muted: #8595a8;
        --sep: rgba(255, 255, 255, .09);
        --accent: #4c97f0;
        --accent-soft: rgba(76, 151, 240, .18);
        --icon-bg: rgba(76, 151, 240, .16);
        --ok: #54c973;
        --ok-soft: rgba(84, 201, 115, .18);
        --mark-bg: rgba(76, 151, 240, .28);
        --kbd-bg: #1f2b3b;
        --kbd-border: rgba(255, 255, 255, .14);
        --shadow: 0 22px 54px rgba(0, 0, 0, .62), 0 0 0 1px rgba(255, 255, 255, .1);
      }
      *, *::before, *::after { box-sizing: border-box; }
      [hidden] { display: none !important; }
      @keyframes drop {
        from { opacity: 0; transform: translateY(-6px) scale(.985); }
        to { opacity: 1; transform: none; }
      }
      .dialog {
        width: min(580px, 100%);
        max-height: calc(100dvh - 110px);
        display: flex;
        flex-direction: column;
        border-radius: 12px;
        background: var(--bg);
        box-shadow: var(--shadow);
        overflow: hidden;
        animation: drop .12s ease-out;
      }
      @media (prefers-reduced-motion: reduce) { .dialog { animation: none; } }

      .search-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 11px 14px;
        border-bottom: 1px solid var(--sep);
      }
      .search-icon {
        width: 18px;
        height: 18px;
        flex: none;
        color: var(--muted);
        display: grid;
        place-items: center;
      }
      .search-icon svg { width: 18px; height: 18px; display: block; }
      .search-input {
        flex: 1;
        min-width: 0;
        border: 0;
        outline: none;
        background: transparent;
        color: var(--text);
        font: inherit;
        font-size: 15px;
        line-height: 1.4;
      }
      .search-input::placeholder { color: var(--muted); }
      .dialog[data-mode="normal"] .search-input { caret-color: transparent; }
      .loading-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--accent);
        flex: none;
        opacity: .75;
      }

      .tabs {
        display: flex;
        align-items: center;
        gap: 2px;
        padding: 0 12px;
        border-bottom: 1px solid var(--sep);
        background: var(--bg);
      }
      .tab {
        appearance: none;
        border: 0;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: var(--muted);
        font: inherit;
        font-size: 12.5px;
        font-weight: 500;
        padding: 8px 10px 7px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .tab:hover { color: var(--text); }
      .tab[aria-selected="true"] {
        color: var(--accent);
        border-bottom-color: var(--accent);
        font-weight: 600;
      }
      .tab-count {
        padding: 0 5px;
        min-width: 17px;
        height: 17px;
        border-radius: 999px;
        background: var(--accent-soft);
        color: var(--accent);
        font-size: 11px;
        font-weight: 650;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .list {
        flex: 1;
        min-height: 120px;
        max-height: min(376px, 52dvh);
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 6px;
        scrollbar-width: thin;
      }
      .item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 7px 10px;
        border-radius: 8px;
        cursor: pointer;
        min-width: 0;
        user-select: none;
      }
      .item:hover { background: var(--hover); }
      .item[aria-selected="true"] { background: var(--selected); }

      .avatar {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        flex: none;
        display: grid;
        place-items: center;
        background: var(--icon-bg);
        color: var(--accent);
        font-size: 12.5px;
        font-weight: 650;
        overflow: hidden;
      }
      .avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .avatar svg { width: 16px; height: 16px; display: block; }

      .item-body {
        flex: 1;
        min-width: 0;
        display: grid;
        gap: 1px;
      }
      .item-title {
        font-size: 13.5px;
        font-weight: 500;
        color: var(--text);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .item-sub {
        font-size: 12px;
        color: var(--muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      mark {
        background: var(--mark-bg);
        color: inherit;
        border-radius: 3px;
        padding: 0 1px;
      }

      .item-right {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: none;
      }
      .unread-pill {
        min-width: 20px;
        height: 20px;
        padding: 0 6px;
        border-radius: 999px;
        background: var(--accent);
        color: #fff;
        font-size: 11px;
        font-weight: 650;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .source-tag {
        padding: 1px 6px;
        border-radius: 6px;
        background: var(--surface-alt);
        color: var(--muted);
        font-size: 11px;
        font-weight: 500;
      }
      .kbd {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 20px;
        height: 20px;
        padding: 0 5px;
        border-radius: 5px;
        background: var(--kbd-bg);
        border: 1px solid var(--kbd-border);
        color: var(--muted);
        font: 600 11px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }
      .num-hint { display: none; }
      .dialog[data-mode="normal"] .num-hint { display: inline-flex; }

      .empty {
        padding: 32px 16px;
        text-align: center;
        color: var(--muted);
        font-size: 13px;
      }

      .help-panel {
        padding: 10px 14px;
        border-top: 1px solid var(--sep);
        background: var(--surface-alt);
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px 14px;
        font-size: 12px;
      }
      @media (max-width: 480px) {
        .help-panel { grid-template-columns: 1fr; }
      }
      .help-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        color: var(--muted);
      }
      .help-row strong { color: var(--text); font-weight: 500; }

      .statusline {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 7px 12px;
        border-top: 1px solid var(--sep);
        background: var(--surface-alt);
        font-size: 11.5px;
        color: var(--muted);
      }
      .status-left {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        overflow: hidden;
      }
      .mode-pill {
        flex: none;
        padding: 2px 7px;
        border-radius: 5px;
        font: 700 10.5px/1.3 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        letter-spacing: 0.04em;
        background: var(--accent);
        color: #fff;
      }
      .dialog[data-mode="normal"] .mode-pill {
        background: var(--ok);
      }
      .pending-key {
        font: 700 11px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        color: var(--accent);
      }
      .status-hint {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .help-btn {
        appearance: none;
        border: 0;
        background: transparent;
        color: var(--muted);
        width: 24px;
        height: 24px;
        padding: 0;
        border-radius: 6px;
        display: grid;
        place-items: center;
        cursor: pointer;
        flex: none;
      }
      .help-btn:hover { background: var(--hover); color: var(--text); }
      .help-btn svg { width: 15px; height: 15px; display: block; }
    `);
    return styles;
  }

  function initialsFor(name) {
    const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }

  function closeModal({ restoreFocus = true } = {}) {
    if (!modal) return;
    const { host, previousFocus, abortController, onKeyDown } = modal;
    modal = null;
    abortController?.abort();
    window.removeEventListener('keydown', onKeyDown, true);
    host.remove();
    if (restoreFocus && previousFocus?.isConnected) {
      try { previousFocus.focus(); } catch { /* ignore */ }
    }
  }

  function openModal({ initialTab = 'all', initialQuery = '' } = {}) {
    if (modal) {
      closeModal({ restoreFocus: true });
      return;
    }
    clearTimeout(composerFocusTimer);
    composerFocusTimer = 0;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const host = document.createElement('div');
    host.className = 'vk-quick-switcher-host';
    host.dataset.theme = detectTheme();
    const pageFont = pageFontFamily();
    if (pageFont) host.style.setProperty('--page-font', pageFont);
    const root = host.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [switcherStyles()];

    const dialog = document.createElement('section');
    dialog.className = 'dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Quick Switcher');
    dialog.dataset.mode = 'insert';

    // Search bar
    const searchBar = document.createElement('div');
    searchBar.className = 'search-bar';
    const searchIcon = document.createElement('span');
    searchIcon.className = 'search-icon';
    searchIcon.append(createSvg(ICONS.search));
    const input = document.createElement('input');
    input.className = 'search-input';
    input.type = 'text';
    input.placeholder = 'Jump to chat, @people, !unread, or >command…';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = initialQuery;
    const loadingDot = document.createElement('span');
    loadingDot.className = 'loading-dot';
    loadingDot.hidden = true;
    const escChip = document.createElement('span');
    escChip.className = 'kbd';
    escChip.textContent = 'Esc';
    searchBar.append(searchIcon, input, loadingDot, escChip);

    // Filter tabs
    const tabsEl = document.createElement('div');
    tabsEl.className = 'tabs';
    tabsEl.setAttribute('role', 'tablist');
    const tabButtons = new Map();
    const unreadBadge = document.createElement('span');
    unreadBadge.className = 'tab-count';
    unreadBadge.hidden = true;
    for (const tab of TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tab';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(tab.id === initialTab));
      btn.textContent = tab.label;
      if (tab.id === 'unread') btn.append(unreadBadge);
      btn.addEventListener('click', () => setTab(tab.id));
      tabsEl.append(btn);
      tabButtons.set(tab.id, btn);
    }

    // List
    const listEl = document.createElement('div');
    listEl.className = 'list';
    listEl.setAttribute('role', 'listbox');

    // Help cheatsheet
    const helpEl = document.createElement('div');
    helpEl.className = 'help-panel';
    helpEl.hidden = true;
    const keyHints = [
      ['Move down / up', 'Ctrl+J/K or j/k'],
      ['Top / bottom (Normal)', 'gg / G'],
      ['Half-page down / up', 'Ctrl+D / Ctrl+U'],
      ['Switch scope', 'Tab / h l'],
      ['Insert ↔ Normal', 'Esc / Ctrl+[ / i'],
      ['Jump to #1–9 (Normal)', '1–9'],
      ['Next / prev unread', 'Alt+Shift+J/K or ↓/↑'],
      ['Previous chat', 'Alt+Shift+H'],
    ];
    for (const [label, keys] of keyHints) {
      const row = document.createElement('div');
      row.className = 'help-row';
      const strong = document.createElement('strong');
      strong.textContent = label;
      const kbd = document.createElement('span');
      kbd.className = 'kbd';
      kbd.textContent = keys;
      row.append(strong, kbd);
      helpEl.append(row);
    }

    // Vim statusline
    const statusline = document.createElement('div');
    statusline.className = 'statusline';
    const statusLeft = document.createElement('div');
    statusLeft.className = 'status-left';
    const modePill = document.createElement('span');
    modePill.className = 'mode-pill';
    modePill.textContent = 'INSERT';
    const pendingKeyEl = document.createElement('span');
    pendingKeyEl.className = 'pending-key';
    pendingKeyEl.hidden = true;
    const statusHint = document.createElement('span');
    statusHint.className = 'status-hint';
    statusLeft.append(modePill, pendingKeyEl, statusHint);
    const helpBtn = document.createElement('button');
    helpBtn.type = 'button';
    helpBtn.className = 'help-btn';
    helpBtn.title = 'Keyboard shortcuts (?)';
    helpBtn.setAttribute('aria-label', 'Toggle keyboard shortcuts');
    helpBtn.append(createSvg(ICONS.help));
    helpBtn.addEventListener('click', () => {
      helpEl.hidden = !helpEl.hidden;
    });
    statusline.append(statusLeft, helpBtn);

    dialog.append(searchBar, tabsEl, listEl, helpEl, statusline);
    root.append(dialog);

    host.addEventListener('pointerdown', (e) => {
      if (e.target === host) closeModal({ restoreFocus: true });
    });

    // State
    let mode = 'insert';
    let activeTab = initialTab;
    let selectedIndex = 0;
    let pendingG = false;
    let pendingGTimer = 0;
    let sidebarChats = scanSidebarChats();
    let remoteResults = [];
    let remoteQuery = '';
    let remoteTimer = 0;
    let remoteAbort = null;
    let visibleItems = [];
    const commands = buildCommands();

    function setPendingG(val) {
      pendingG = val;
      clearTimeout(pendingGTimer);
      pendingKeyEl.hidden = !val;
      pendingKeyEl.textContent = val ? 'g' : '';
      if (val) pendingGTimer = setTimeout(() => setPendingG(false), 900);
    }

    function setMode(nextMode) {
      mode = nextMode;
      setPendingG(false);
      dialog.dataset.mode = mode;
      modePill.textContent = mode === 'normal' ? 'NORMAL' : 'INSERT';
      statusHint.textContent = mode === 'normal'
        ? 'j/k move · gg/G ends · 1-9 jump · i search · ? keys · q close'
        : '^J/^K move · ↵ open · Tab scope · Esc normal';
      // Keep focus on the real <input> in BOTH modes (with hidden caret in NORMAL)
      // so extensions like Vimium / Vimium-C see an active editable element and
      // never hijack j/k/gg/G/o/r/u/? while the switcher is open.
      input.focus({ preventScroll: true });
    }

    function setTab(nextTab) {
      activeTab = nextTab;
      for (const [id, btn] of tabButtons) {
        btn.setAttribute('aria-selected', String(id === nextTab));
      }
      selectedIndex = 0;
      renderList();
      scheduleRemoteSearch();
    }

    function parseQuery(raw) {
      const trimmed = raw.trim();
      if (trimmed.startsWith('>')) return { effectiveTab: 'commands', text: trimmed.slice(1).trim() };
      if (trimmed.startsWith('@')) return { effectiveTab: 'people', text: trimmed.slice(1).trim() };
      if (trimmed.startsWith('!')) return { effectiveTab: 'unread', text: trimmed.slice(1).trim() };
      return { effectiveTab: activeTab, text: trimmed };
    }

    function mergedLocalChats() {
      const byKey = new Map();
      const mruRank = new Map();
      mru.forEach((item, idx) => {
        const key = item.sn || `name:${normalizeText(item.name)}`;
        mruRank.set(key, MRU_LIMIT - idx);
      });

      for (const chat of sidebarChats) {
        const key = chat.sn || `name:${normalizeText(chat.name)}`;
        byKey.set(key, { ...chat, mruBoost: mruRank.get(key) ?? 0 });
      }
      for (const entry of mru) {
        const key = entry.sn || `name:${normalizeText(entry.name)}`;
        if (!byKey.has(key)) {
          byKey.set(key, {
            sn: entry.sn,
            name: entry.name,
            subtitle: entry.subtitle || entry.sn || '',
            unread: 0,
            mentioned: false,
            active: Boolean(currentChat?.sn && entry.sn === currentChat.sn),
            avatar: '',
            kind: entry.kind || 'chat',
            source: 'recent',
            el: null,
            mruBoost: mruRank.get(key) ?? 0,
          });
        }
      }
      return [...byKey.values()];
    }

    function computeItems() {
      const { effectiveTab, text } = parseQuery(input.value);
      const localChats = mergedLocalChats();
      const unreadTotal = localChats.filter((c) => c.unread > 0 || c.mentioned).length;
      unreadBadge.hidden = unreadTotal === 0;
      unreadBadge.textContent = String(unreadTotal);

      let pool = [];
      if (effectiveTab === 'commands') {
        pool = commands;
      } else if (effectiveTab === 'unread') {
        pool = localChats.filter((c) => c.unread > 0 || c.mentioned);
      } else if (effectiveTab === 'people') {
        const seen = new Set();
        for (const c of localChats) {
          if (c.kind === 'group') continue;
          const k = c.sn || `name:${normalizeText(c.name)}`;
          seen.add(k);
          pool.push(c);
        }
        for (const r of remoteResults) {
          const k = r.sn || `name:${normalizeText(r.name)}`;
          if (seen.has(k)) continue;
          seen.add(k);
          pool.push(r);
        }
      } else {
        // 'all'
        const seen = new Set();
        for (const c of localChats) {
          const k = c.sn || `name:${normalizeText(c.name)}`;
          seen.add(k);
          pool.push(c);
        }
        if (text.length >= 2) {
          for (const r of remoteResults) {
            const k = r.sn || `name:${normalizeText(r.name)}`;
            if (seen.has(k)) continue;
            seen.add(k);
            pool.push(r);
          }
          for (const cmd of commands) pool.push(cmd);
        }
      }

      if (!text) {
        if (effectiveTab === 'commands') return pool.map((item) => ({ item, ranges: [], score: 0 }));
        return pool
          .map((item) => ({
            item,
            ranges: [],
            score: (item.unread > 0 ? 120 : 0) + (item.mentioned ? 60 : 0) + (item.mruBoost || 0) * 3 - (item.active ? 25 : 0),
          }))
          .sort((a, b) => b.score - a.score);
      }

      const ranked = [];
      for (const item of pool) {
        const nameMatch = fuzzyMatch(text, item.name);
        const subMatch = fuzzyMatch(text, item.subtitle || '');
        const snMatch = item.sn ? fuzzyMatch(text, item.sn) : null;
        if (!nameMatch && !subMatch && !snMatch) continue;
        const baseScore = Math.max(
          nameMatch ? nameMatch.score + 50 : 0,
          subMatch ? subMatch.score : 0,
          snMatch ? snMatch.score + 15 : 0,
        );
        const boost = (item.unread > 0 ? 35 : 0) + (item.mruBoost || 0) * 2 + (item.source === 'sidebar' ? 15 : 0);
        ranked.push({
          item,
          ranges: nameMatch?.ranges ?? [],
          score: baseScore + boost,
        });
      }
      ranked.sort((a, b) => b.score - a.score);
      return ranked.slice(0, 40);
    }

    function activateItem(entry) {
      if (!entry) return;
      const { item } = entry;
      closeModal({ restoreFocus: false });
      if (item.kind === 'command' && typeof item.run === 'function') {
        item.run();
      } else {
        navigateToChat(item);
      }
    }

    function updateSelectionDom() {
      const nodes = listEl.children;
      for (let i = 0; i < nodes.length; i++) {
        const selected = i === selectedIndex;
        nodes[i].setAttribute('aria-selected', String(selected));
        if (selected) nodes[i].scrollIntoView({ block: 'nearest' });
      }
    }

    function moveSelection(delta) {
      if (!visibleItems.length) return;
      selectedIndex = (selectedIndex + delta + visibleItems.length) % visibleItems.length;
      updateSelectionDom();
    }

    function jumpSelection(index) {
      if (!visibleItems.length) return;
      selectedIndex = Math.max(0, Math.min(index, visibleItems.length - 1));
      updateSelectionDom();
    }

    function renderList() {
      visibleItems = computeItems();
      if (selectedIndex >= visibleItems.length) selectedIndex = Math.max(0, visibleItems.length - 1);

      if (!visibleItems.length) {
        const { effectiveTab, text } = parseQuery(input.value);
        const empty = document.createElement('div');
        empty.className = 'empty';
        if (effectiveTab === 'unread' && !text) empty.textContent = 'All caught up — no unread chats.';
        else if (effectiveTab === 'people' && text.length < 2) empty.textContent = 'Type 2+ characters to search VK Teams directory.';
        else empty.textContent = text ? `No matches for "${text}".` : 'No chats found in sidebar yet.';
        listEl.replaceChildren(empty);
        return;
      }

      const frag = document.createDocumentFragment();
      visibleItems.forEach((entry, idx) => {
        const { item, ranges } = entry;
        const row = document.createElement('div');
        row.className = 'item';
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(idx === selectedIndex));

        const avatar = document.createElement('div');
        avatar.className = 'avatar';
        if (item.kind === 'command') {
          avatar.append(createSvg(ICONS.command));
        } else if (item.avatar) {
          const img = document.createElement('img');
          img.src = item.avatar;
          img.alt = '';
          img.loading = 'lazy';
          img.addEventListener('error', () => {
            avatar.textContent = initialsFor(item.name);
          }, { once: true });
          avatar.append(img);
        } else if (item.kind === 'group') {
          avatar.append(createSvg(ICONS.group));
        } else {
          avatar.textContent = initialsFor(item.name);
        }

        const body = document.createElement('div');
        body.className = 'item-body';
        const title = document.createElement('div');
        title.className = 'item-title';
        title.append(renderHighlighted(item.name, ranges));
        body.append(title);
        if (item.subtitle) {
          const sub = document.createElement('div');
          sub.className = 'item-sub';
          sub.textContent = item.subtitle;
          body.append(sub);
        }

        const right = document.createElement('div');
        right.className = 'item-right';
        if (item.source === 'directory') {
          const tag = document.createElement('span');
          tag.className = 'source-tag';
          tag.textContent = 'Directory';
          right.append(tag);
        } else if (item.source === 'recent') {
          const tag = document.createElement('span');
          tag.className = 'source-tag';
          tag.textContent = 'Recent';
          right.append(tag);
        }
        if (item.shortcut) {
          const kbd = document.createElement('span');
          kbd.className = 'kbd';
          kbd.textContent = item.shortcut;
          right.append(kbd);
        }
        if (item.mentioned) {
          const m = document.createElement('span');
          m.className = 'unread-pill';
          m.textContent = '@';
          right.append(m);
        }
        if (item.unread > 0) {
          const pill = document.createElement('span');
          pill.className = 'unread-pill';
          pill.textContent = item.unread > 99 ? '99+' : String(item.unread);
          right.append(pill);
        }
        if (idx < 9) {
          const num = document.createElement('span');
          num.className = 'kbd num-hint';
          num.textContent = String(idx + 1);
          right.append(num);
        }

        row.append(avatar, body, right);
        row.addEventListener('pointerenter', () => {
          if (selectedIndex !== idx) {
            selectedIndex = idx;
            updateSelectionDom();
          }
        });
        row.addEventListener('click', () => activateItem(entry));
        frag.append(row);
      });
      listEl.replaceChildren(frag);
    }

    function scheduleRemoteSearch() {
      clearTimeout(remoteTimer);
      const { effectiveTab, text } = parseQuery(input.value);
      if (effectiveTab === 'commands' || effectiveTab === 'unread' || text.length < 2 || !rapi) {
        remoteAbort?.abort();
        loadingDot.hidden = true;
        if (text.length < 2 && remoteResults.length) {
          remoteResults = [];
          remoteQuery = '';
          renderList();
        }
        return;
      }
      if (text === remoteQuery) return;
      remoteTimer = setTimeout(async () => {
        remoteAbort?.abort();
        remoteAbort = new AbortController();
        const { signal } = remoteAbort;
        loadingDot.hidden = false;
        try {
          const [people, dialogs] = await Promise.all([
            rapi.searchPeople(text, { limit: 12, signal }).catch(() => []),
            effectiveTab === 'all' ? rapi.searchDialogs(text, { pagesize: 8, signal }).catch(() => []) : Promise.resolve([]),
          ]);
          if (signal.aborted || !modal) return;
          const merged = [];
          const seen = new Set();
          for (const entry of [...people, ...dialogs]) {
            if (!entry?.sn || seen.has(entry.sn)) continue;
            seen.add(entry.sn);
            merged.push(entry);
          }
          remoteQuery = text;
          remoteResults = merged;
          renderList();
        } finally {
          if (!signal.aborted) loadingDot.hidden = true;
        }
      }, 220);
    }

    input.addEventListener('beforeinput', (e) => {
      if (mode === 'normal') e.preventDefault();
    });
    input.addEventListener('input', () => {
      if (mode === 'normal') return;
      selectedIndex = 0;
      renderList();
      scheduleRemoteSearch();
    });
    input.addEventListener('pointerdown', () => {
      if (mode !== 'insert') setMode('insert');
    });
    // If another extension (e.g. Vimium's Esc handler) explicitly blurs our input
    // onto document.body (relatedTarget === null) while the modal is open, treat it
    // as Esc and reclaim focus onto the input so Vimium stays dormant in NORMAL mode.
    input.addEventListener('blur', (e) => {
      if (!modal || document.visibilityState === 'hidden') return;
      if (e.relatedTarget) return;
      if (mode === 'insert' && input.value.trim()) {
        setMode('normal');
        queueMicrotask(() => {
          if (modal) input.focus({ preventScroll: true });
        });
      } else {
        closeModal({ restoreFocus: true });
      }
    });

    function cycleTab(dir) {
      const idx = TABS.findIndex((t) => t.id === activeTab);
      const next = TABS[(idx + dir + TABS.length) % TABS.length];
      setTab(next.id);
    }

    function onKeyDown(e) {
      if (!modal || e.isComposing) return;
      const code = e.code;

      // Cmd+K toggles closed on macOS; Ctrl+K moves up like Vim/fzf/Telescope
      if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && code === 'KeyK') {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeModal({ restoreFocus: true });
        return;
      }

      // Shared navigation in both INSERT and NORMAL modes
      if (e.ctrlKey && !e.metaKey && !e.altKey) {
        if (code === 'KeyJ' || code === 'KeyN') {
          e.preventDefault();
          e.stopImmediatePropagation();
          moveSelection(1);
          return;
        }
        if (code === 'KeyK' || code === 'KeyP') {
          e.preventDefault();
          e.stopImmediatePropagation();
          moveSelection(-1);
          return;
        }
        if (code === 'KeyD') {
          e.preventDefault();
          e.stopImmediatePropagation();
          jumpSelection(selectedIndex + 5);
          return;
        }
        if (code === 'KeyU') {
          e.preventDefault();
          e.stopImmediatePropagation();
          jumpSelection(selectedIndex - 5);
          return;
        }
        if (code === 'BracketLeft') {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (mode === 'insert') setMode('normal');
          else closeModal({ restoreFocus: true });
          return;
        }
      }

      if (code === 'ArrowDown') {
        e.preventDefault();
        e.stopImmediatePropagation();
        moveSelection(1);
        return;
      }
      if (code === 'ArrowUp') {
        e.preventDefault();
        e.stopImmediatePropagation();
        moveSelection(-1);
        return;
      }
      if (code === 'Tab') {
        e.preventDefault();
        e.stopImmediatePropagation();
        cycleTab(e.shiftKey ? -1 : 1);
        return;
      }
      if (code === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        activateItem(visibleItems[selectedIndex]);
        return;
      }
      if (code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (mode === 'insert' && input.value.trim()) {
          setMode('normal');
        } else {
          closeModal({ restoreFocus: true });
        }
        return;
      }

      // NORMAL mode Vim motions (physical e.code so EN + RU layouts behave identically!)
      if (mode === 'normal' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();

        if (code === 'KeyG') {
          if (e.shiftKey) {
            setPendingG(false);
            jumpSelection(visibleItems.length - 1);
          } else if (pendingG) {
            setPendingG(false);
            jumpSelection(0);
          } else {
            setPendingG(true);
          }
          return;
        }
        if (pendingG) setPendingG(false);

        if (code === 'KeyJ') return moveSelection(1);
        if (code === 'KeyK') return moveSelection(-1);
        if (code === 'KeyH') return cycleTab(-1);
        if (code === 'KeyL') return cycleTab(1);
        if (code === 'KeyO') return activateItem(visibleItems[selectedIndex]);
        if (code === 'KeyQ') return closeModal({ restoreFocus: true });
        if (code === 'KeyI' || code === 'KeyA' || code === 'Slash') {
          if (code === 'Slash' && e.shiftKey) {
            helpEl.hidden = !helpEl.hidden;
            return;
          }
          setMode('insert');
          input.select();
          return;
        }
        if (code === 'KeyC') {
          input.value = '';
          selectedIndex = 0;
          setMode('insert');
          renderList();
          scheduleRemoteSearch();
          return;
        }
        if (code === 'KeyU') return setTab(activeTab === 'unread' ? 'all' : 'unread');
        if (code === 'KeyP') return setTab('people');
        if (code === 'KeyR') {
          sidebarChats = scanSidebarChats();
          renderList();
          return;
        }
        if (code === 'Semicolon' && e.shiftKey) {
          setTab('commands');
          setMode('insert');
          return;
        }
        if (/^Digit[1-9]$/.test(code)) {
          const idx = Number(code.slice(5)) - 1;
          if (visibleItems[idx]) activateItem(visibleItems[idx]);
        }
      }
    }

    window.addEventListener('keydown', onKeyDown, true);
    document.body.append(host);
    modal = { host, previousFocus, abortController: { abort: () => { clearTimeout(remoteTimer); remoteAbort?.abort(); } }, onKeyDown };
    setMode('insert');
    renderList();
    if (initialQuery) scheduleRemoteSearch();
  }

  // Global non-conflicting shortcuts (layout-independent via e.code).
  // Deliberately avoids all bare keys (used by Vimium / Vimium-C), browser tab/devtools
  // shortcuts (Ctrl+T/W/L/R/Shift+K), and VK Teams formatting/call hotkeys (Ctrl+B/I/U/F/Shift+A).
  function onGlobalKeyDown(e) {
    if (!enabled || modal || e.isComposing || e.defaultPrevented) return;
    const code = e.code;

    // Ctrl+K / Cmd+K -> Open Quick Switcher (Slack standard; unused by VK Teams & Vimium)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && code === 'KeyK') {
      e.preventDefault();
      e.stopImmediatePropagation();
      openModal();
      return;
    }

    // Alt+Shift+J/K (Vim) & Alt+Shift+ArrowDown/Up (Slack) -> Unread navigation
    // Alt+Shift+H -> Previous chat (Vim Ctrl+^ alternate buffer)
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (code === 'KeyJ' || code === 'ArrowDown') {
        e.preventDefault();
        e.stopImmediatePropagation();
        jumpUnread(1);
      } else if (code === 'KeyK' || code === 'ArrowUp') {
        e.preventDefault();
        e.stopImmediatePropagation();
        jumpUnread(-1);
      } else if (code === 'KeyH') {
        e.preventDefault();
        e.stopImmediatePropagation();
        jumpPreviousChat();
      }
    }
  }

  async function init() {
    try {
      const stored = await api.storage.local.get([ENABLED_KEY, THEME_KEY, MRU_KEY]);
      if (typeof stored?.[ENABLED_KEY] === 'boolean') enabled = stored[ENABLED_KEY];
      if (typeof stored?.[THEME_KEY] === 'string') themePref = stored[THEME_KEY];
      if (Array.isArray(stored?.[MRU_KEY])) mru = stored[MRU_KEY].slice(0, MRU_LIMIT);
    } catch {
      // use defaults
    }

    api.storage?.onChanged?.addListener((changes, area) => {
      if (area !== 'local') return;
      if (Object.hasOwn(changes, ENABLED_KEY)) {
        enabled = changes[ENABLED_KEY].newValue !== false;
        if (!enabled && modal) closeModal({ restoreFocus: true });
      }
      if (Object.hasOwn(changes, THEME_KEY)) {
        themePref = changes[THEME_KEY].newValue || 'system';
      }
      if (Object.hasOwn(changes, MRU_KEY) && Array.isArray(changes[MRU_KEY].newValue)) {
        mru = changes[MRU_KEY].newValue.slice(0, MRU_LIMIT);
      }
    });

    document.addEventListener('keydown', onGlobalKeyDown, true);
    window.addEventListener('hashchange', syncActiveFromLocation);
    window.addEventListener('popstate', syncActiveFromLocation);
    document.addEventListener('click', (e) => {
      if (!e.target || e.target.nodeType !== Node.ELEMENT_NODE) return;
      if (e.target.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker, .imMessage, .im-message')) return;
      const item = e.target.closest(CHAT_SN_ATTRS.map((a) => `[${a}]`).join(',') || 'a[href*="@"]');
      if (item) {
        const meta = extractChatMeta(item);
        if (meta) recordVisit(meta);
      }
    }, true);

    syncActiveFromLocation();
    log('info', 'Vim Quick Switcher ready (Ctrl+K / Alt+Shift+J/K/H)');
  }

  void init();

  return {
    open: openModal,
    close: closeModal,
    jumpUnread,
    jumpPreviousChat,
    fuzzyMatch,
    scanSidebarChats,
    isEditableTarget,
  };
})();
