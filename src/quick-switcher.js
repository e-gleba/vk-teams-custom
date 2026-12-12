// Vim-like Quick Switcher (Ctrl+K / Cmd+K) for VK Teams / VK Workspace web.
// Powered by a passive real-time event-stream chat index (page-tap.js) + live RAPI search/actions + DOM fallback.
// Isolated Shadow DOM UI, Vimium/Slack/VK Teams conflict-free shortcuts (e.code), zero innerHTML.
globalThis.VK_TEAMS_QUICK_SWITCHER = (() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;
  const rapi = globalThis.VK_TEAMS_RAPI;
  const store = globalThis.VK_TEAMS_REACTIONS;
  const INSTANCE = store?.INSTANCE ?? (typeof location?.origin === 'string' && location.origin !== 'null' ? location.origin : 'default');
  const ENABLED_KEY = 'quickSwitcherEnabled';
  const THEME_KEY = 'setupTheme';
  const MRU_KEY = `switcherMru:${INSTANCE}`;
  const INDEX_KEY = `chatIndex:${INSTANCE}`;
  const TAP_CHANNEL = '__vkTeamsCustomTap';
  const TAP_READY = '__vkTeamsCustomTapReady';
  const MRU_LIMIT = 30;
  const INDEX_LIMIT = 400;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SN_RE = /[\w.+-]+@[\w.-]+/;
  const CHAT_SN_ATTRS = ['data-sn', 'data-chat-sn', 'data-dialog-id', 'data-aimid', 'data-contact-sn', 'data-chat-id'];
  const ACTIVE_ITEM_RE = /(?:active|selected|current|opened|focused)/i;
  const MESSAGE_SELECTOR = '.imMessage, .im-message';
  const BADGE_SELECTOR = '[class*="unread" i], [class*="counter" i], [class*="badge" i], [data-unread]';
  const TIME_CLASS_RE = /(?:time|date|stamp|when|clock)/i;
  const NON_CHAT_CLASS_RE = /(?:section-?head|list-?head|group-?head|group-?title|divider|separator|tab-?bar|tabs\b|toolbar|search-?box|search-?bar|folder-?bar)/i;
  const SECTION_LABEL_RE = /^(?:chats|all chats|pinned|unread|important|recent|contacts|messages|threads|channels|direct messages|чаты|все чаты|закрепл[её]нные|непрочитанные|важные|недавние|контакты|сообщения|треды|каналы)$/i;
  const ARCHIVE_LABEL_RE = /^(?:archive|archived|archived chats|архив)$/i;
  const FAVORITES_LABEL_RE = /^(?:favorites|favourites|saved messages|избранное)$/i;

  const TIMESTAMP_RE = new RegExp([
    '^\\d{1,2}:\\d{2}(?:\\s?[ap]m)?$',
    '^(?:yesterday|today|just now|now|вчера|сегодня|только что|сейчас)$',
    '^(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday|пн|вт|ср|чт|пт|сб|вс|понедельник|вторник|среда|четверг|пятница|суббота|воскресенье)\\.?$',
    '^\\d{1,2}[./-]\\d{1,2}(?:[./-]\\d{2,4})?$',
    '^\\d{1,2}\\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|янв|фев|мар|апр|ма[йя]|июн|июл|авг|сен|окт|ноя|дек)[a-zа-яё.]*(?:\\s+\\d{2,4})?$',
    '^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\\s+\\d{1,2}(?:,?\\s+\\d{2,4})?$',
  ].join('|'), 'i');

  const GLUED_TIMESTAMP_RE = /^(.{2,}?)(yesterday|today|вчера|сегодня|\d{1,2}:\d{2}|\d{2}\.\d{2}\.\d{2,4})$/i;

  const TABS = [
    { id: 'all', label: 'All' },
    { id: 'unread', label: 'Unread' },
    { id: 'people', label: 'People' },
    { id: 'archived', label: 'Archived' },
    { id: 'commands', label: 'Commands' },
  ];

  let enabled = true;
  let themePref = 'system';
  let mru = [];
  let mySn = '';
  let hasApiSnapshot = false;
  // Authoritative chat index keyed by SN (populated from page-tap.js buddylist/histDlgState + persisted).
  const apiChats = new Map();
  const personNames = new Map();
  let persistTimer = 0;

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
      ['circle', { cx: '8', cy: '7.5', r: '2.4' }],
      ['path', { d: 'M3.5 15.5a4.5 4.5 0 0 1 9 0' }],
      ['circle', { cx: '14', cy: '8.5', r: '1.8' }],
      ['path', { d: 'M14 12.2a3.2 3.2 0 0 1 3 3.3' }],
    ],
    archive: [
      ['rect', { x: '3.25', y: '4', width: '13.5', height: '3.25', rx: '1' }],
      ['path', { d: 'M4.5 7.25v7.25a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5V7.25' }],
      ['path', { d: 'M8.25 10.75h3.5' }],
    ],
    favorite: [
      ['path', { d: 'm10 3.2 2.05 4.15 4.58.67-3.31 3.23.78 4.55L10 13.65 5.9 15.8l.78-4.55-3.31-3.23 4.58-.67L10 3.2Z' }],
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

  function formatUnixTime(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '';
    const d = new Date(sec * 1000);
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const ms = d.getTime();
    if (ms >= startOfToday) {
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    if (ms >= startOfToday - 86400000) return 'yesterday';
    if (d.getFullYear() === now.getFullYear()) {
      return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    }
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getFullYear()).slice(-2)}`;
  }

  function inferKind(sn, chatType) {
    if (mySn && sn === mySn) return 'favorite';
    if (chatType === 'channel') return 'channel';
    if (sn.endsWith('@chat.agent')) return 'group';
    if (!sn.includes('@') && /^[A-Za-z0-9_.-]{1,64}$/.test(sn)) return 'bot';
    return 'person';
  }

  function schedulePersistIndex() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      const list = [...apiChats.values()]
        .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0))
        .slice(0, INDEX_LIMIT);
      void api.storage?.local?.set({ [INDEX_KEY]: { mySn, hasApiSnapshot, chats: list } }).catch?.(() => {});
    }, 800);
  }

  function applyTapPayload(payload) {
    if (!payload || typeof payload !== 'object') return;
    let changed = false;
    if (typeof payload.mySn === 'string' && payload.mySn) {
      mySn = payload.mySn;
      changed = true;
    }
    if (payload.hasFullSnapshot) {
      hasApiSnapshot = true;
      changed = true;
    }
    if (payload.persons && typeof payload.persons === 'object') {
      for (const [sn, friendly] of Object.entries(payload.persons)) {
        if (sn && typeof friendly === 'string' && friendly) {
          personNames.set(sn, friendly);
          const existing = apiChats.get(sn);
          if (existing && (!existing.name || existing.name === sn)) {
            existing.name = friendly;
            changed = true;
          }
        }
      }
    }
    for (const rec of Array.isArray(payload.chats) ? payload.chats : []) {
      const sn = typeof rec?.sn === 'string' ? rec.sn.trim() : '';
      if (!sn) continue;
      const prev = apiChats.get(sn) || {
        sn,
        name: personNames.get(sn) || sn,
        kind: inferKind(sn, rec.chatType),
        unread: 0,
        attention: false,
        mentions: 0,
        archived: false,
        muted: false,
        pinned: false,
        lastMsgId: '',
        lastAt: 0,
        lastText: '',
      };
      if (rec.name && (rec.name !== sn || !prev.name || prev.name === sn)) prev.name = rec.name;
      if (rec.chatType) prev.kind = inferKind(sn, rec.chatType);
      else if (mySn && sn === mySn) prev.kind = 'favorite';
      if (typeof rec.unread === 'number') prev.unread = Math.max(0, rec.unread);
      if (typeof rec.attention === 'boolean') prev.attention = rec.attention;
      if (typeof rec.mentions === 'number') prev.mentions = Math.max(0, rec.mentions);
      if (typeof rec.archived === 'boolean') prev.archived = rec.archived;
      if (typeof rec.muted === 'boolean') prev.muted = rec.muted;
      if (typeof rec.pinned === 'boolean') prev.pinned = rec.pinned;
      if (rec.lastMsgId) prev.lastMsgId = String(rec.lastMsgId);
      if (typeof rec.lastAt === 'number' && rec.lastAt >= (prev.lastAt || 0)) {
        prev.lastAt = rec.lastAt;
        if (rec.lastText) prev.lastText = rec.lastText;
      } else if (rec.lastText && !prev.lastText) {
        prev.lastText = rec.lastText;
      }
      apiChats.set(sn, prev);
      changed = true;
    }
    for (const sn of Array.isArray(payload.hidden) ? payload.hidden : []) {
      if (apiChats.delete(sn)) changed = true;
    }
    if (Array.isArray(payload.archivedSns)) {
      for (const sn of payload.archivedSns) {
        const entry = apiChats.get(sn);
        if (entry) { entry.archived = true; changed = true; }
      }
    }
    if (Array.isArray(payload.unarchivedSns)) {
      for (const sn of payload.unarchivedSns) {
        const entry = apiChats.get(sn);
        if (entry) { entry.archived = false; changed = true; }
      }
    }
    if (changed) {
      schedulePersistIndex();
      if (modal?.refresh) modal.refresh();
    }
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
    const badges = el.querySelectorAll(BADGE_SELECTOR);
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

  function isSafeImageUrl(url) {
    return typeof url === 'string' && /^(?:https?:\/\/|blob:|data:image\/)/i.test(url);
  }

  function extractAvatar(el) {
    const avatarBox = el.querySelector('[class*="avatar" i], [class*="photo" i]');
    const img = avatarBox?.querySelector('img') || el.querySelector('img');
    if (img) {
      const resolved = img.currentSrc || img.src || '';
      if (isSafeImageUrl(resolved)) return { url: resolved, hasVisual: true };
    }
    if (avatarBox) {
      const inlineBg = avatarBox.style?.backgroundImage || '';
      const bg = inlineBg && inlineBg !== 'none' ? inlineBg : getComputedStyle(avatarBox).backgroundImage;
      const m = bg?.match(/url\(["']?([^"')]+)["']?\)/i);
      if (m && isSafeImageUrl(m[1])) return { url: m[1], hasVisual: true };
      return { url: '', hasVisual: true };
    }
    const hasVisual = Boolean(el.querySelector('canvas, svg'));
    return { url: '', hasVisual };
  }

  // Zero-reflow leaf text walker: separates chat title, timestamp, and preview cleanly.
  function extractStructuredText(el) {
    const nameParts = [];
    const previewParts = [];
    const otherParts = [];
    let time = '';

    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const raw = node.nodeValue?.replace(/\s+/g, ' ').trim();
      if (!raw) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      if (parent.closest('svg, style, script, [hidden], [aria-hidden="true"]')) continue;
      if (parent.closest(BADGE_SELECTOR)) continue;

      const parentCls = typeof parent.className === 'string' ? parent.className : '';
      const timeHost = parent.tagName === 'TIME' || TIME_CLASS_RE.test(parentCls) || Boolean(parent.closest('time, [class*="time" i], [class*="date" i]'));
      if (timeHost || TIMESTAMP_RE.test(raw)) {
        if (!time && raw.length <= 24) time = raw;
        continue;
      }

      if (raw.length <= 2 && parent.closest('[class*="avatar" i], [class*="photo" i]')) continue;

      if (/(?:title|name|friendly|caption)/i.test(parentCls) || parent.tagName === 'STRONG') {
        nameParts.push(raw);
      } else if (/(?:last|preview|message|snippet|sub|draft|body|desc)/i.test(parentCls)) {
        previewParts.push(raw);
      } else {
        otherParts.push(raw);
      }
    }

    let name = nameParts[0] || otherParts[0] || '';
    const extraName = nameParts.slice(1);
    const restOther = nameParts.length ? otherParts : otherParts.slice(1);
    let preview = [...previewParts, ...extraName, ...restOther].join(' ').replace(/\s+/g, ' ').trim();

    const glued = name.match(GLUED_TIMESTAMP_RE);
    if (glued) {
      name = glued[1].trim();
      if (!time) time = glued[2].trim();
    }

    if (preview && normalizeText(preview) === normalizeText(name)) preview = '';

    return { name: name.slice(0, 80), preview: preview.slice(0, 100), time: time.slice(0, 24) };
  }

  function extractChatMeta(el) {
    const tag = el.tagName;
    if (/^H[1-6]$/.test(tag) || tag === 'HEADER' || el.getAttribute('role') === 'heading') return null;
    const cls = typeof el.className === 'string' ? el.className : '';
    if (NON_CHAT_CLASS_RE.test(cls)) return null;

    const sn = extractSnFromElement(el);
    const { name, preview, time } = extractStructuredText(el);
    if (!name) return null;

    const { unread, mentioned } = extractUnread(el);
    const avatar = extractAvatar(el);

    if (!sn && SECTION_LABEL_RE.test(name) && !preview && !time && !unread) return null;
    if (!sn && !avatar.hasVisual && !preview && !time) return null;

    const isArchive = !sn && ARCHIVE_LABEL_RE.test(name);
    const isFavorites = FAVORITES_LABEL_RE.test(name) || Boolean(mySn && sn === mySn);
    const active = ACTIVE_ITEM_RE.test(cls)
      || el.getAttribute('aria-selected') === 'true'
      || el.getAttribute('aria-current') === 'page'
      || el.getAttribute('aria-current') === 'true'
      || Boolean(sn && currentChat?.sn === sn);

    let kind = 'chat';
    if (isArchive) kind = 'archive';
    else if (isFavorites) kind = 'favorite';
    else if (sn.endsWith('@chat.agent')) kind = 'group';

    return {
      sn,
      name,
      subtitle: preview || (sn && sn !== name ? sn : ''),
      time,
      unread,
      mentioned,
      archived: false,
      muted: false,
      active,
      avatar: avatar.url,
      kind,
      source: 'sidebar',
      el,
    };
  }

  function findSidebarRoot() {
    const selectors = [
      '[class*="dialog-list" i]',
      '[class*="dialogs-list" i]',
      '[class*="chat-list" i]',
      '[class*="chats-list" i]',
      '[class*="recents" i]',
      'aside',
    ];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        if (el.closest(MESSAGE_SELECTOR) || el.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width >= 160 && rect.height >= 200 && rect.left < window.innerWidth * 0.45) return el;
      }
    }
    return document.body;
  }

  function scanSidebarChats() {
    const root = findSidebarRoot();
    const candidates = new Set();
    const explicitSelectors = CHAT_SN_ATTRS.map((a) => `[${a}]`).join(',');
    for (const el of root.querySelectorAll(explicitSelectors)) {
      if (el.closest(MESSAGE_SELECTOR) || el.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker')) continue;
      candidates.add(el);
    }

    const listContainers = root.querySelectorAll(
      '[class*="dialog-list" i], [class*="dialogs" i], [class*="chat-list" i], [class*="chats-list" i], [class*="recents" i], [role="listbox"], [role="list"]',
    );
    const containers = listContainers.length ? listContainers : [root];
    for (const box of containers) {
      if (box.closest(MESSAGE_SELECTOR) || box.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker')) continue;
      for (const item of box.querySelectorAll(':scope > *, [role="listitem"], [role="option"], [class*="dialog" i][class*="item" i], [class*="chat" i][class*="item" i], a[href]')) {
        if (item.closest(MESSAGE_SELECTOR)) continue;
        candidates.add(item);
      }
    }

    if (candidates.size < 2) {
      for (const a of root.querySelectorAll('a[href*="@"]')) {
        if (a.closest(MESSAGE_SELECTOR) || a.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker')) continue;
        candidates.add(a);
      }
    }

    const items = [];
    const seenKeys = new Set();
    for (const el of candidates) {
      if (!el.isConnected) continue;
      if (el.querySelector('[role="listitem"], [role="option"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 110 || rect.height < 34 || rect.height > 120) continue;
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

  // Unified chat list: API event-stream index (ALL chats, exact unreads/archive) enriched with live DOM refs.
  function collectAllChats(sidebarSnapshot) {
    const sidebar = sidebarSnapshot ?? scanSidebarChats();
    const byKey = new Map();
    const byName = new Map();
    const mruRank = new Map();
    mru.forEach((item, idx) => {
      const key = item.sn || `name:${normalizeText(item.name)}`;
      mruRank.set(key, MRU_LIMIT - idx);
    });

    // 1. Authoritative API chat index (all chats across the account)
    for (const entry of apiChats.values()) {
      const unread = entry.unread || 0;
      const mentioned = (entry.mentions || 0) > 0;
      const item = {
        sn: entry.sn,
        name: entry.name || personNames.get(entry.sn) || entry.sn,
        subtitle: entry.lastText || (entry.sn !== entry.name ? entry.sn : ''),
        time: formatUnixTime(entry.lastAt),
        lastAt: entry.lastAt || 0,
        lastMsgId: entry.lastMsgId || '',
        unread,
        attention: Boolean(entry.attention),
        mentioned,
        archived: Boolean(entry.archived),
        muted: Boolean(entry.muted),
        pinned: Boolean(entry.pinned),
        active: Boolean(currentChat?.sn && entry.sn === currentChat.sn),
        avatar: '',
        kind: entry.kind || inferKind(entry.sn, ''),
        source: 'api',
        el: null,
        mruBoost: mruRank.get(entry.sn) ?? 0,
      };
      byKey.set(entry.sn, item);
      byName.set(normalizeText(item.name), item);
    }

    // 2. Merge live visible sidebar DOM chats (attaches direct clickable DOM element & avatar)
    for (const domChat of sidebar) {
      const normName = normalizeText(domChat.name);
      const existing = (domChat.sn && byKey.get(domChat.sn)) || byName.get(normName);
      if (existing) {
        existing.el = domChat.el;
        if (domChat.avatar && !existing.avatar) existing.avatar = domChat.avatar;
        if (domChat.active) existing.active = true;
        if (!existing.subtitle && domChat.subtitle) existing.subtitle = domChat.subtitle;
        if (!existing.time && domChat.time) existing.time = domChat.time;
        // If API hasn't delivered a count yet, trust live DOM badge
        if (!hasApiSnapshot && domChat.unread > existing.unread) existing.unread = domChat.unread;
        if (domChat.mentioned) existing.mentioned = true;
      } else {
        const key = domChat.sn || `name:${normName}`;
        byKey.set(key, {
          ...domChat,
          lastAt: 0,
          lastMsgId: '',
          attention: false,
          pinned: false,
          mruBoost: mruRank.get(key) ?? 0,
        });
      }
    }

    // 3. Merge MRU visited chats not already present
    for (const entry of mru) {
      const key = entry.sn || `name:${normalizeText(entry.name)}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          sn: entry.sn,
          name: entry.name,
          subtitle: entry.subtitle || entry.sn || '',
          time: '',
          lastAt: 0,
          lastMsgId: '',
          unread: 0,
          attention: false,
          mentioned: false,
          archived: false,
          muted: false,
          pinned: false,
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

  function getActiveChatRecord() {
    const urlSn = learnRouteFromLocation();
    const sn = urlSn || currentChat?.sn || '';
    if (sn && apiChats.has(sn)) return apiChats.get(sn);
    const activeDom = scanSidebarChats().find((c) => c.active);
    if (activeDom) return activeDom;
    return currentChat;
  }

  function recordVisit(chat) {
    if (!chat || (!chat.sn && !chat.name) || chat.kind === 'archive') return;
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
    if (!sn || currentChat?.sn === sn) return;
    const apiRec = apiChats.get(sn);
    if (apiRec) {
      recordVisit(apiRec);
      return;
    }
    const match = scanSidebarChats().find((item) => item.sn === sn);
    recordVisit(match || { sn, name: personNames.get(sn) || sn, subtitle: '', kind: inferKind(sn, '') });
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

  function scheduleFocusComposer(delayMs = 60) {
    clearTimeout(composerFocusTimer);
    composerFocusTimer = setTimeout(() => {
      composerFocusTimer = 0;
      if (!modal) focusComposer();
    }, delayMs);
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

  function navigateToChat(item) {
    if (!item) return false;
    let targetEl = item.el?.isConnected ? item.el : null;
    if (!targetEl) {
      const sidebar = scanSidebarChats();
      if (item.sn) targetEl = sidebar.find((c) => c.sn === item.sn)?.el ?? null;
      if (!targetEl && item.name) {
        const targetName = normalizeText(item.name);
        targetEl = sidebar.find((c) => normalizeText(c.name) === targetName)?.el ?? null;
      }
    }

    if (targetEl && clickChatElement(targetEl)) {
      recordVisit(item);
      scheduleFocusComposer(60);
      return true;
    }

    if (item.sn) {
      learnRouteFromLocation();
      if (routeTemplate?.kind === 'hash') {
        location.hash = routeTemplate.template.replace('{sn}', encodeURIComponent(item.sn));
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
      if (populateNativeSearch(item.name || item.sn)) {
        showToast(`Searching "${item.name}" in VK Teams`);
        return true;
      }
    }
    showToast(`Could not open "${item.name || item.sn}"`);
    return false;
  }

  function isRealUnread(chat) {
    return chat.kind !== 'archive' && !chat.archived && (chat.unread > 0 || chat.attention || chat.mentioned);
  }

  function jumpUnread(direction = 1) {
    const chats = collectAllChats().filter(isRealUnread);
    if (!chats.length) {
      showToast('All caught up — no unread chats');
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
      navigateToChat({ ...previousChat });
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

  async function markCurrentRead() {
    const active = getActiveChatRecord();
    if (!active?.sn || !rapi?.markChatRead) {
      showToast('Open a chat first to mark it read');
      return;
    }
    const res = await rapi.markChatRead(active.sn, active.lastMsgId);
    if (res.ok) {
      const rec = apiChats.get(active.sn);
      if (rec) { rec.unread = 0; rec.attention = false; rec.mentions = 0; schedulePersistIndex(); }
      showToast(`Marked "${active.name || active.sn}" as read`);
    } else {
      showToast(res.error || 'Could not mark chat as read');
    }
  }

  async function markAllUnreadRead() {
    if (!rapi?.markChatRead) return;
    const unreads = collectAllChats().filter((c) => isRealUnread(c) && c.sn);
    if (!unreads.length) {
      showToast('No unread chats to mark read');
      return;
    }
    showToast(`Marking ${unreads.length} chat${unreads.length === 1 ? '' : 's'} as read…`);
    let done = 0;
    await Promise.all(unreads.slice(0, 25).map(async (chat) => {
      const res = await rapi.markChatRead(chat.sn, chat.lastMsgId).catch(() => ({ ok: false }));
      if (res.ok) {
        done++;
        const rec = apiChats.get(chat.sn);
        if (rec) { rec.unread = 0; rec.attention = false; rec.mentions = 0; }
      }
    }));
    schedulePersistIndex();
    showToast(`Marked ${done} of ${unreads.length} chats as read`);
  }

  async function toggleMuteCurrent() {
    const active = getActiveChatRecord();
    if (!active?.sn || !rapi?.setChatMuted) {
      showToast('Open a chat first to mute/unmute');
      return;
    }
    const nextMuted = !active.muted;
    const res = await rapi.setChatMuted(active.sn, nextMuted);
    if (res.ok) {
      const rec = apiChats.get(active.sn);
      if (rec) { rec.muted = nextMuted; schedulePersistIndex(); }
      showToast(`${nextMuted ? 'Muted' : 'Unmuted'} "${active.name || active.sn}"`);
    } else {
      showToast(res.error || 'Could not update mute state');
    }
  }

  async function toggleArchiveCurrent() {
    const active = getActiveChatRecord();
    if (!active?.sn || !rapi?.setChatArchived) {
      showToast('Open a chat first to archive/unarchive');
      return;
    }
    const nextArchived = !active.archived;
    const res = await rapi.setChatArchived(active.sn, nextArchived);
    if (res.ok) {
      const rec = apiChats.get(active.sn);
      if (rec) { rec.archived = nextArchived; schedulePersistIndex(); }
      showToast(`${nextArchived ? 'Archived' : 'Unarchived'} "${active.name || active.sn}"`);
    } else {
      showToast(res.error || 'Could not update archive state');
    }
  }

  function openFavorites() {
    if (mySn) {
      navigateToChat({ sn: mySn, name: 'Favorites', kind: 'favorite' });
      return;
    }
    const fav = collectAllChats().find((c) => c.kind === 'favorite');
    if (fav) navigateToChat(fav);
    else showToast('Favorites chat not indexed yet');
  }

  async function copyCurrentChatLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      showToast('Copied chat link to clipboard');
    } catch {
      showToast('Could not copy link');
    }
  }

  function openExtensionSettings() {
    try {
      api.runtime?.sendMessage?.({ type: 'setup:open' });
    } catch {
      // ignore
    }
  }

  function buildCommands() {
    const active = getActiveChatRecord();
    const activeLabel = active?.name ? ` (${active.name})` : '';
    return [
      {
        id: 'cmd:next-unread',
        name: 'Jump to next unread chat',
        subtitle: 'Navigate across all unread non-archived chats',
        shortcut: 'Alt+Shift+J',
        kind: 'command',
        run: () => jumpUnread(1),
      },
      {
        id: 'cmd:prev-unread',
        name: 'Jump to previous unread chat',
        subtitle: 'Navigate backward through unread non-archived chats',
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
        id: 'cmd:mark-read',
        name: `Mark current chat as read${activeLabel}`,
        subtitle: 'Clear unread counter via VK Teams API (setDlgState)',
        shortcut: '',
        kind: 'command',
        run: () => void markCurrentRead(),
      },
      {
        id: 'cmd:mark-all-read',
        name: 'Mark all unread chats as read',
        subtitle: 'Clear all non-archived unread chats at once',
        shortcut: '',
        kind: 'command',
        run: () => void markAllUnreadRead(),
      },
      {
        id: 'cmd:toggle-mute',
        name: `${active?.muted ? 'Unmute' : 'Mute'} current chat${activeLabel}`,
        subtitle: 'Toggle notifications for the active chat',
        shortcut: '',
        kind: 'command',
        run: () => void toggleMuteCurrent(),
      },
      {
        id: 'cmd:toggle-archive',
        name: `${active?.archived ? 'Unarchive' : 'Archive'} current chat${activeLabel}`,
        subtitle: 'Move the active chat to or from Archive',
        shortcut: '',
        kind: 'command',
        run: () => void toggleArchiveCurrent(),
      },
      {
        id: 'cmd:favorites',
        name: 'Open Favorites / Saved Messages',
        subtitle: 'Jump to your personal notes chat',
        shortcut: '',
        kind: 'command',
        run: () => openFavorites(),
      },
      {
        id: 'cmd:copy-link',
        name: 'Copy link to current chat',
        subtitle: 'Copy the current VK Teams URL to clipboard',
        shortcut: '',
        kind: 'command',
        run: () => void copyCurrentChatLink(),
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
        id: 'cmd:sync-reload',
        name: 'Sync full chat list (reload VK Teams tab)',
        subtitle: 'Captures complete buddylist + unread counts on load',
        shortcut: '',
        kind: 'command',
        run: () => location.reload(),
      },
      {
        id: 'cmd:settings',
        name: 'Open extension settings',
        subtitle: 'Manage VK Teams servers, Shortcuts, and Appearance',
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
      toastEl.style.cssText = 'position:fixed;bottom:22px;left:50%;transform:translateX(-50%);z-index:10002;padding:8px 16px;border-radius:999px;background:#1d2735;color:#edf1f5;font:500 13.5px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.28);pointer-events:none;transition:opacity .15s;opacity:0';
      document.body.append(toastEl);
    }
    toastEl.textContent = text;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastEl) toastEl.style.opacity = '0';
    }, 2000);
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
        padding: clamp(20px, 9vh, 84px) clamp(8px, 2.5vw, 24px) 20px;
        background: rgba(16, 22, 32, .34);
        backdrop-filter: blur(3px);
        color-scheme: light;
        font: 14px/1.45 var(--page-font, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
        color: #1d2126;
        --bg: #ffffff;
        --surface-alt: #f6f8fa;
        --hover: #f1f5fa;
        --selected: #e8f2fe;
        --text: #1d2126;
        --muted: #7f8a98;
        --sep: #e6e9ee;
        --accent: #3584e4;
        --accent-soft: #edf4fd;
        --icon-bg: #eef4fc;
        --ok: #2c9647;
        --muted-pill: #a9b3c0;
        --mark-bg: rgba(53, 132, 228, .18);
        --kbd-bg: #f1f3f6;
        --kbd-border: #d5dce4;
        --shadow: 0 22px 60px rgba(15, 23, 36, .24), 0 0 0 1px rgba(15, 23, 36, .08);
        -webkit-font-smoothing: antialiased;
        text-rendering: optimizeLegibility;
      }
      :host([data-theme="dark"]) {
        color-scheme: dark;
        color: #edf1f5;
        background: rgba(6, 10, 16, .58);
        --bg: #151d28;
        --surface-alt: #111822;
        --hover: #1c2736;
        --selected: #1f334b;
        --text: #edf1f5;
        --muted: #8696a9;
        --sep: rgba(255, 255, 255, .09);
        --accent: #4c97f0;
        --accent-soft: rgba(76, 151, 240, .18);
        --icon-bg: rgba(76, 151, 240, .16);
        --ok: #4cc46b;
        --muted-pill: #516175;
        --mark-bg: rgba(76, 151, 240, .28);
        --kbd-bg: #1e2a3a;
        --kbd-border: rgba(255, 255, 255, .14);
        --shadow: 0 26px 68px rgba(0, 0, 0, .65), 0 0 0 1px rgba(255, 255, 255, .1);
      }
      *, *::before, *::after { box-sizing: border-box; }
      [hidden] { display: none !important; }
      @keyframes drop {
        from { opacity: 0; transform: translateY(-6px) scale(.988); }
        to { opacity: 1; transform: none; }
      }
      .dialog {
        width: min(700px, 100%);
        max-height: min(640px, calc(100dvh - 48px));
        display: flex;
        flex-direction: column;
        border-radius: 14px;
        background: var(--bg);
        box-shadow: var(--shadow);
        overflow: hidden;
        animation: drop .11s ease-out;
      }
      @media (prefers-reduced-motion: reduce) { .dialog { animation: none; } }

      .search-bar {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 14px 18px;
        border-bottom: 1px solid var(--sep);
      }
      .search-icon {
        width: 20px;
        height: 20px;
        flex: none;
        color: var(--muted);
        display: grid;
        place-items: center;
      }
      .search-icon svg { width: 20px; height: 20px; display: block; }
      .search-input {
        flex: 1;
        min-width: 0;
        border: 0;
        outline: none;
        background: transparent;
        color: var(--text);
        font: inherit;
        font-size: 15.5px;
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
        opacity: .8;
      }

      .tabs {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 0 16px;
        border-bottom: 1px solid var(--sep);
        background: var(--bg);
        overflow-x: auto;
        scrollbar-width: none;
      }
      .tabs::-webkit-scrollbar { display: none; }
      .tab {
        appearance: none;
        border: 0;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: var(--muted);
        font: inherit;
        font-size: 13.5px;
        font-weight: 500;
        padding: 10px 12px 9px;
        cursor: pointer;
        white-space: nowrap;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .tab:hover { color: var(--text); }
      .tab[aria-selected="true"] {
        color: var(--accent);
        border-bottom-color: var(--accent);
        font-weight: 600;
      }
      .tab-count {
        padding: 0 6px;
        min-width: 19px;
        height: 19px;
        border-radius: 999px;
        background: var(--accent-soft);
        color: var(--accent);
        font-size: 11.5px;
        font-weight: 650;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .sync-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 7px 16px;
        border-bottom: 1px solid var(--sep);
        background: var(--accent-soft);
        font-size: 12px;
        color: var(--text);
      }
      .sync-btn {
        appearance: none;
        border: 0;
        border-radius: 6px;
        padding: 4px 10px;
        background: var(--accent);
        color: #fff;
        font: 600 12px/1.2 inherit;
        cursor: pointer;
        flex: none;
      }

      .list {
        flex: 1;
        min-height: 160px;
        max-height: min(468px, 58dvh);
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 8px;
        scrollbar-width: thin;
        contain: layout style;
      }
      .item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 9px 12px;
        border-radius: 10px;
        cursor: pointer;
        min-width: 0;
        user-select: none;
      }
      .item:hover { background: var(--hover); }
      .item[aria-selected="true"] { background: var(--selected); }

      .avatar {
        width: 38px;
        height: 38px;
        border-radius: 50%;
        flex: none;
        display: grid;
        place-items: center;
        background: var(--icon-bg);
        color: var(--accent);
        font-size: 13.5px;
        font-weight: 650;
        overflow: hidden;
      }
      .avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .avatar svg { width: 18px; height: 18px; display: block; }

      .item-body {
        flex: 1;
        min-width: 0;
        display: grid;
        gap: 2px;
      }
      .item-top {
        display: flex;
        align-items: baseline;
        gap: 8px;
        min-width: 0;
      }
      .item-title {
        font-size: 14.5px;
        font-weight: 550;
        color: var(--text);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
      }
      .item-sub {
        font-size: 12.5px;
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
        gap: 8px;
        flex: none;
      }
      .item-time {
        font-size: 12px;
        color: var(--muted);
        white-space: nowrap;
      }
      .unread-pill {
        min-width: 22px;
        height: 22px;
        padding: 0 7px;
        border-radius: 999px;
        background: var(--accent);
        color: #fff;
        font-size: 11.5px;
        font-weight: 650;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .unread-pill.muted {
        background: var(--muted-pill);
      }
      .source-tag {
        padding: 2px 7px;
        border-radius: 6px;
        background: var(--surface-alt);
        color: var(--muted);
        font-size: 11.5px;
        font-weight: 500;
      }
      .kbd {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 22px;
        height: 22px;
        padding: 0 6px;
        border-radius: 6px;
        background: var(--kbd-bg);
        border: 1px solid var(--kbd-border);
        color: var(--muted);
        font: 600 11.5px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }
      .num-hint { display: none; }
      .dialog[data-mode="normal"] .num-hint { display: inline-flex; }

      .empty {
        padding: 40px 16px;
        text-align: center;
        color: var(--muted);
        font-size: 13.5px;
      }

      .help-panel {
        padding: 12px 18px;
        border-top: 1px solid var(--sep);
        background: var(--surface-alt);
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 7px 20px;
        font-size: 12.5px;
      }
      @media (max-width: 560px) {
        .help-panel { grid-template-columns: 1fr; }
        .search-bar { padding: 12px 14px; }
        .item { padding: 8px 10px; gap: 10px; }
        .avatar { width: 34px; height: 34px; }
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
        padding: 9px 16px;
        border-top: 1px solid var(--sep);
        background: var(--surface-alt);
        font-size: 12px;
        color: var(--muted);
      }
      .status-left {
        display: flex;
        align-items: center;
        gap: 9px;
        min-width: 0;
        overflow: hidden;
      }
      .mode-pill {
        flex: none;
        padding: 2px 8px;
        border-radius: 5px;
        font: 700 11px/1.35 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        letter-spacing: 0.04em;
        background: var(--accent);
        color: #fff;
      }
      .dialog[data-mode="normal"] .mode-pill {
        background: var(--ok);
      }
      .pending-key {
        font: 700 11.5px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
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
        width: 26px;
        height: 26px;
        padding: 0;
        border-radius: 6px;
        display: grid;
        place-items: center;
        cursor: pointer;
        flex: none;
      }
      .help-btn:hover { background: var(--hover); color: var(--text); }
      .help-btn svg { width: 16px; height: 16px; display: block; }
    `);
    return styles;
  }

  function initialsFor(name) {
    const parts = String(name ?? '').trim().split(/[\s\-_]+/).filter(Boolean);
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

    // Prevent clicking tabs/rows/buttons inside the dialog from stealing focus from <input>.
    // This fixes both click-inside-dialog handling AND keeps Vimium paused during mouse clicks.
    dialog.addEventListener('pointerdown', (e) => {
      if (e.target !== input) e.preventDefault();
    });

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

    // One-time sync banner when injected into an already-open tab before initial buddylist
    const syncBar = document.createElement('div');
    syncBar.className = 'sync-bar';
    syncBar.hidden = true;
    const syncText = document.createElement('span');
    syncText.textContent = 'Showing visible chats only. Reload this tab once to index all chats & exact unreads.';
    const syncBtn = document.createElement('button');
    syncBtn.type = 'button';
    syncBtn.className = 'sync-btn';
    syncBtn.textContent = 'Reload tab';
    syncBtn.addEventListener('click', () => location.reload());
    syncBar.append(syncText, syncBtn);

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

    dialog.append(searchBar, tabsEl, syncBar, listEl, helpEl, statusline);
    root.append(dialog);

    host.addEventListener('pointerdown', (e) => {
      if (!e.composedPath().includes(dialog)) closeModal({ restoreFocus: true });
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

    function computeItems() {
      const { effectiveTab, text } = parseQuery(input.value);
      const allChats = collectAllChats(sidebarChats);
      const unreadChats = allChats.filter(isRealUnread);
      const archivedChats = allChats.filter((c) => c.archived || c.kind === 'archive');

      unreadBadge.hidden = unreadChats.length === 0;
      unreadBadge.textContent = String(unreadChats.length);

      const archTab = tabButtons.get('archived');
      if (archTab) archTab.hidden = archivedChats.length === 0 && activeTab !== 'archived';

      syncBar.hidden = hasApiSnapshot || apiChats.size > 0 || effectiveTab === 'commands';

      let pool = [];
      if (effectiveTab === 'commands') {
        pool = commands;
      } else if (effectiveTab === 'unread') {
        pool = unreadChats;
      } else if (effectiveTab === 'archived') {
        pool = archivedChats;
      } else if (effectiveTab === 'people') {
        const seen = new Set();
        for (const c of allChats) {
          if (c.kind === 'group' || c.kind === 'channel' || c.kind === 'archive' || c.archived) continue;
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
        // 'all': non-archived chats by default; archived chats still surface when searched explicitly
        const seen = new Set();
        for (const c of allChats) {
          if (!text && (c.archived || c.kind === 'archive')) continue;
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
            score: (item.mentioned ? 220 : 0)
              + (isRealUnread(item) ? (item.muted ? 60 : 140) : 0)
              + (item.pinned ? 30 : 0)
              + (item.mruBoost || 0) * 3
              + (item.lastAt ? Math.min(40, Math.floor(item.lastAt / 86400) % 40) : 0)
              - (item.active ? 25 : 0),
          }))
          .sort((a, b) => b.score - a.score || (b.item.lastAt || 0) - (a.item.lastAt || 0));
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
        const boost = (isRealUnread(item) ? 35 : 0)
          + (item.mruBoost || 0) * 2
          + (item.archived ? -20 : 10);
        ranked.push({
          item,
          ranges: nameMatch?.ranges ?? [],
          score: baseScore + boost,
        });
      }
      ranked.sort((a, b) => b.score - a.score);
      return ranked.slice(0, 50);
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

    function setSelection(nextIndex, { scroll = true } = {}) {
      if (!visibleItems.length) return;
      const clamped = Math.max(0, Math.min(nextIndex, visibleItems.length - 1));
      const nodes = listEl.children;
      if (nodes[selectedIndex]) nodes[selectedIndex].setAttribute('aria-selected', 'false');
      selectedIndex = clamped;
      const target = nodes[selectedIndex];
      if (target) {
        target.setAttribute('aria-selected', 'true');
        if (scroll) target.scrollIntoView({ block: 'nearest' });
      }
    }

    function moveSelection(delta) {
      if (!visibleItems.length) return;
      setSelection((selectedIndex + delta + visibleItems.length) % visibleItems.length);
    }

    function renderList() {
      visibleItems = computeItems();
      if (selectedIndex >= visibleItems.length) selectedIndex = Math.max(0, visibleItems.length - 1);

      if (!visibleItems.length) {
        const { effectiveTab, text } = parseQuery(input.value);
        const empty = document.createElement('div');
        empty.className = 'empty';
        if (effectiveTab === 'unread' && !text) empty.textContent = 'All caught up — no unread chats.';
        else if (effectiveTab === 'archived' && !text) empty.textContent = 'No archived chats indexed.';
        else if (effectiveTab === 'people' && text.length < 2) empty.textContent = 'Type 2+ characters to search VK Teams directory.';
        else empty.textContent = text ? `No matches for "${text}".` : 'No chats indexed yet. Reload the tab once to sync.';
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
        } else if (item.kind === 'archive' || item.archived) {
          avatar.append(createSvg(ICONS.archive));
        } else if (item.kind === 'favorite') {
          avatar.append(createSvg(ICONS.favorite));
        } else if (item.avatar) {
          const img = document.createElement('img');
          img.src = item.avatar;
          img.alt = '';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.addEventListener('error', () => {
            avatar.textContent = initialsFor(item.name);
          }, { once: true });
          avatar.append(img);
        } else if (item.kind === 'group' || item.kind === 'channel') {
          avatar.append(createSvg(ICONS.group));
        } else {
          avatar.textContent = initialsFor(item.name);
        }

        const body = document.createElement('div');
        body.className = 'item-body';
        const top = document.createElement('div');
        top.className = 'item-top';
        const title = document.createElement('div');
        title.className = 'item-title';
        title.append(renderHighlighted(item.name, ranges));
        top.append(title);
        body.append(top);
        if (item.subtitle) {
          const sub = document.createElement('div');
          sub.className = 'item-sub';
          sub.textContent = item.subtitle;
          body.append(sub);
        }

        const right = document.createElement('div');
        right.className = 'item-right';
        if (item.time) {
          const timeEl = document.createElement('span');
          timeEl.className = 'item-time';
          timeEl.textContent = item.time;
          right.append(timeEl);
        }
        if (item.archived) {
          const tag = document.createElement('span');
          tag.className = 'source-tag';
          tag.textContent = 'Archived';
          right.append(tag);
        } else if (item.source === 'directory') {
          const tag = document.createElement('span');
          tag.className = 'source-tag';
          tag.textContent = 'Directory';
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
          pill.className = item.muted ? 'unread-pill muted' : 'unread-pill';
          pill.textContent = item.unread > 99 ? '99+' : String(item.unread);
          right.append(pill);
        } else if (item.attention) {
          const dot = document.createElement('span');
          dot.className = 'unread-pill';
          dot.textContent = '•';
          right.append(dot);
        }
        if (idx < 9) {
          const num = document.createElement('span');
          num.className = 'kbd num-hint';
          num.textContent = String(idx + 1);
          right.append(num);
        }

        row.append(avatar, body, right);
        row.addEventListener('pointerenter', () => {
          if (selectedIndex !== idx) setSelection(idx, { scroll: false });
        });
        row.addEventListener('click', () => activateItem(entry));
        frag.append(row);
      });
      listEl.replaceChildren(frag);
    }

    function scheduleRemoteSearch() {
      clearTimeout(remoteTimer);
      const { effectiveTab, text } = parseQuery(input.value);
      if (effectiveTab === 'commands' || effectiveTab === 'unread' || effectiveTab === 'archived' || text.length < 2 || !rapi) {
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
            rapi.searchPeople(text, { limit: 15, signal }).catch(() => []),
            effectiveTab === 'all' ? rapi.searchDialogs(text, { pagesize: 10, signal }).catch(() => []) : Promise.resolve([]),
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
      }, 200);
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
    // If Vimium's Esc handler explicitly blurs our input (relatedTarget === null),
    // never close on stray clicks (dialog pointerdown already prevents input blur on clicks);
    // handle it cleanly as Esc: INSERT (with query) -> NORMAL, otherwise close.
    input.addEventListener('blur', (e) => {
      if (!modal || document.visibilityState === 'hidden') return;
      if (e.relatedTarget) return;
      if (mode === 'insert' && input.value.trim()) {
        setMode('normal');
        queueMicrotask(() => {
          if (modal) input.focus({ preventScroll: true });
        });
      } else {
        // Reclaim focus instead of unexpectedly closing on non-Esc blurs
        queueMicrotask(() => {
          if (modal && document.hasFocus()) input.focus({ preventScroll: true });
        });
      }
    });

    function visibleTabIds() {
      return TABS.filter((t) => !tabButtons.get(t.id)?.hidden).map((t) => t.id);
    }

    function cycleTab(dir) {
      const ids = visibleTabIds();
      const idx = ids.indexOf(activeTab);
      const next = ids[(idx + dir + ids.length) % ids.length];
      setTab(next);
    }

    function onKeyDown(e) {
      if (!modal || e.isComposing) return;
      const code = e.code;

      if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && code === 'KeyK') {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeModal({ restoreFocus: true });
        return;
      }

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
          setSelection(selectedIndex + 5);
          return;
        }
        if (code === 'KeyU') {
          e.preventDefault();
          e.stopImmediatePropagation();
          setSelection(selectedIndex - 5);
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

      if (mode === 'normal' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();

        if (code === 'KeyG') {
          if (e.shiftKey) {
            setPendingG(false);
            setSelection(visibleItems.length - 1);
          } else if (pendingG) {
            setPendingG(false);
            setSelection(0);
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
    modal = {
      host,
      previousFocus,
      abortController: { abort: () => { clearTimeout(remoteTimer); remoteAbort?.abort(); } },
      onKeyDown,
      refresh: () => {
        if (modal) renderList();
      },
    };
    setMode('insert');
    renderList();
    if (!hasApiSnapshot) void harvestPageStorage();
    if (initialQuery) scheduleRemoteSearch();
  }

  function onGlobalKeyDown(e) {
    if (!enabled || modal || e.isComposing || e.defaultPrevented) return;
    const code = e.code;

    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && code === 'KeyK') {
      e.preventDefault();
      e.stopImmediatePropagation();
      openModal();
      return;
    }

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

  // Bounded, read-only harvester for VK Teams Web's own IndexedDB / localStorage chat cache.
  // Recovers the full chat list even when VK Teams resumes a cached session on reload without
  // re-requesting buddylist over the network.
  function harvestChatObjects(rootVal, outChats, outPersons, deadline, depth = 0) {
    if (!rootVal || depth > 4 || performance.now() > deadline || outChats.length >= INDEX_LIMIT) return;
    if (Array.isArray(rootVal)) {
      const cap = Math.min(rootVal.length, 400);
      for (let i = 0; i < cap; i++) {
        harvestChatObjects(rootVal[i], outChats, outPersons, deadline, depth + 1);
        if (performance.now() > deadline || outChats.length >= INDEX_LIMIT) return;
      }
      return;
    }
    if (typeof rootVal !== 'object') return;

    const rawSn = typeof rootVal.sn === 'string' ? rootVal.sn
      : typeof rootVal.aimId === 'string' ? rootVal.aimId
        : typeof rootVal.chatId === 'string' ? rootVal.chatId
          : '';
    const sn = rawSn.trim();
    const looksLikeSn = sn && (sn.includes('@') || /^\d{4,12}$/.test(sn));
    if (looksLikeSn) {
      const name = String(
        rootVal.friendly || rootVal.name || rootVal.title || rootVal.displayName || rootVal.displayId || '',
      ).trim();
      const unread = typeof rootVal.unreadCnt === 'number' ? rootVal.unreadCnt
        : typeof rootVal.unreadCount === 'number' ? rootVal.unreadCount
          : typeof rootVal.unreads === 'number' ? rootVal.unreads
            : undefined;
      const mentions = rootVal.unreadMentionMeCount ?? rootVal.unreadMentionsMeCount ?? rootVal.unreadMentions;
      const hasMeta = Boolean(
        name
        || typeof unread === 'number'
        || typeof rootVal.archived === 'boolean'
        || typeof rootVal.inArchive === 'boolean'
        || rootVal.lastMsgId != null,
      );
      if (hasMeta) {
        if (name && name !== sn) outPersons[sn] = name;
        const rec = { sn };
        if (name) rec.name = name;
        if (typeof rootVal.chatType === 'string') rec.chatType = rootVal.chatType;
        if (typeof unread === 'number') rec.unread = unread;
        if (typeof mentions === 'number') rec.mentions = mentions;
        if (typeof rootVal.attention === 'boolean') rec.attention = rootVal.attention;
        if (typeof rootVal.archived === 'boolean') rec.archived = rootVal.archived;
        if (typeof rootVal.inArchive === 'boolean') rec.archived = rootVal.inArchive;
        if (typeof rootVal.muted === 'boolean') rec.muted = rootVal.muted;
        if (typeof rootVal.mute === 'boolean') rec.muted = rootVal.mute;
        if (typeof rootVal.pinned === 'boolean') rec.pinned = rootVal.pinned;
        if (rootVal.lastMsgId != null) rec.lastMsgId = String(rootVal.lastMsgId);
        if (typeof rootVal.lastMsgTime === 'number') rec.lastAt = rootVal.lastMsgTime;
        else if (typeof rootVal.time === 'number' && rootVal.time > 1e9 && rootVal.time < 3e9) rec.lastAt = rootVal.time;
        outChats.push(rec);
        return;
      }
    }

    const keys = Object.keys(rootVal);
    const cap = Math.min(keys.length, 250);
    for (let i = 0; i < cap; i++) {
      const val = rootVal[keys[i]];
      if (val && typeof val === 'object') {
        harvestChatObjects(val, outChats, outPersons, deadline, depth + 1);
        if (performance.now() > deadline || outChats.length >= INDEX_LIMIT) return;
      }
    }
  }

  async function harvestPageStorage() {
    const deadline = performance.now() + 80;
    const chats = [];
    const persons = {};

    // 1. Lightweight localStorage JSON scan (only keys mentioning dialog/chat/buddy/contact/recent/store)
    try {
      for (let i = 0; i < localStorage.length && performance.now() < deadline; i++) {
        const key = localStorage.key(i) || '';
        if (!/(?:dialog|chat|buddy|contact|recent|state|store|redux|im)/i.test(key)) continue;
        const raw = localStorage.getItem(key);
        if (!raw || raw.length < 20 || raw.length > 1_500_000 || (raw[0] !== '{' && raw[0] !== '[')) continue;
        try {
          harvestChatObjects(JSON.parse(raw), chats, persons, deadline, 0);
        } catch {
          // ignore non-JSON entries
        }
      }
    } catch {
      // ignore storage access errors
    }

    // 2. Read-only IndexedDB scan via standard indexedDB.databases()
    if (typeof indexedDB?.databases === 'function' && performance.now() < deadline) {
      try {
        const dbs = await indexedDB.databases();
        for (const info of Array.isArray(dbs) ? dbs.slice(0, 6) : []) {
          if (!info?.name || performance.now() >= deadline) break;
          await new Promise((resolve) => {
            let settled = false;
            const done = () => { if (!settled) { settled = true; resolve(); } };
            const timer = setTimeout(done, 45);
            try {
              const req = indexedDB.open(info.name);
              req.onerror = () => { clearTimeout(timer); done(); };
              req.onblocked = () => { clearTimeout(timer); done(); };
              req.onsuccess = () => {
                const db = req.result;
                try {
                  const storeNames = [...db.objectStoreNames].filter((n) => (
                    /(?:dialog|chat|buddy|contact|recent|person|user|state|archive|folder|dlg|cl)/i.test(n)
                  ));
                  if (!storeNames.length) {
                    db.close();
                    clearTimeout(timer);
                    done();
                    return;
                  }
                  const tx = db.transaction(storeNames, 'readonly');
                  tx.oncomplete = () => { db.close(); clearTimeout(timer); done(); };
                  tx.onerror = () => { db.close(); clearTimeout(timer); done(); };
                  tx.onabort = () => { db.close(); clearTimeout(timer); done(); };
                  for (const name of storeNames) {
                    try {
                      const st = tx.objectStore(name);
                      const getReq = typeof st.getAll === 'function' ? st.getAll(undefined, 350) : null;
                      if (getReq) {
                        getReq.onsuccess = () => {
                          harvestChatObjects(getReq.result, chats, persons, deadline, 0);
                        };
                      }
                    } catch {
                      // skip unreadable store
                    }
                  }
                } catch {
                  db.close();
                  clearTimeout(timer);
                  done();
                }
              };
            } catch {
              clearTimeout(timer);
              done();
            }
          });
        }
      } catch {
        // indexedDB.databases() unavailable or blocked
      }
    }

    if (chats.length || Object.keys(persons).length) {
      applyTapPayload({ chats, persons, hasFullSnapshot: chats.length >= 5 });
      log('info', `Harvested ${chats.length} chats from VK Teams local cache`);
    }
  }

  async function init() {
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== location.origin) return;
      if (event.data?.[TAP_CHANNEL] === 1) applyTapPayload(event.data);
    });
    // Ask MAIN-world page-tap.js to replay any buddylist/histDlgState events captured before document_idle.
    try { window.postMessage({ [TAP_READY]: 1 }, location.origin); } catch { /* ignore */ }

    try {
      const stored = await api.storage.local.get([ENABLED_KEY, THEME_KEY, MRU_KEY, INDEX_KEY]);
      if (typeof stored?.[ENABLED_KEY] === 'boolean') enabled = stored[ENABLED_KEY];
      if (typeof stored?.[THEME_KEY] === 'string') themePref = stored[THEME_KEY];
      if (Array.isArray(stored?.[MRU_KEY])) mru = stored[MRU_KEY].slice(0, MRU_LIMIT);
      const cached = stored?.[INDEX_KEY];
      if (cached && typeof cached === 'object') {
        if (typeof cached.mySn === 'string') mySn = cached.mySn;
        if (cached.hasApiSnapshot) hasApiSnapshot = true;
        for (const entry of Array.isArray(cached.chats) ? cached.chats : []) {
          if (entry?.sn) apiChats.set(entry.sn, entry);
        }
      }
    } catch {
      // use defaults
    }

    // Harvest VK Teams Web's own local IndexedDB/localStorage cache asynchronously on startup.
    void harvestPageStorage();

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
    collectAllChats,
    extractStructuredText,
    applyTapPayload,
    isEditableTarget,
  };
})();
