// Vim-like Quick Switcher & Workspace Map (Ctrl+K / Cmd+K) for VK Teams / VK Workspace web.
// Powered by a passive real-time event-stream + WebSocket tap (page-tap.js), read-only local cache
// harvester, live RAPI name/info resolution & search, and live VK Teams DOM workspace map.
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
  const INSPECTOR_KEY = 'switcherInspectorOpen';
  const TAP_CHANNEL = '__vkTeamsCustomTap';
  const TAP_READY = '__vkTeamsCustomTapReady';
  const MRU_LIMIT = 40;
  const INDEX_LIMIT = 2500;
  const RENDER_BATCH = 80;
  const RESOLVE_CONCURRENCY = 4;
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

  const BOT_SN_RE = /(?:^|[._-])bot(?:$|[._@-])|@bot\.|(?:^|[._-])(?:service|notify|notification|alert|alerts|support|helpdesk|servicedesk|jira|gitlab|github|jenkins|grafana|calendar|remind|reminder|poll|metabot|vkteams|myteam|hr[-_]?bot|it[-_]?desk|system|noreply|no-reply)(?:$|[._@-])/i;
  const BOT_NAME_RE = /(?:\bbot\b|\bбот\b|сервис|уведомлен|оповещен|поддержк|help\s*desk|service\s*desk|jira|gitlab|github|grafana|jenkins|metabot|календар|напоминан|ассистент|помощник)/i;
  const SKIP_IDB_STORE_RE = /(?:message|msgs?\b|media|files?\b|blob|sticker|emoji|avatar.*blob|draft|analytics|telemetry|crash)/i;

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
    { id: 'bots', label: 'Bots' },
    { id: 'map', label: 'Map' },
    { id: 'archived', label: 'Archived' },
    { id: 'commands', label: 'Commands' },
  ];

  const MAP_SECTION_PATTERNS = [
    { id: 'chats', label: 'Chats', group: 'Workspace', icon: 'chat', re: /^(?:chats?|messages?|dialogs?|чаты|сообщения|диалоги)$/i },
    { id: 'calls', label: 'Calls & Meetings', group: 'Workspace', icon: 'call', re: /^(?:calls?|meetings?|video\s*calls?|звонки|встречи|видеозвонки)$/i },
    { id: 'contacts', label: 'Contacts & Directory', group: 'Workspace', icon: 'group', re: /^(?:contacts?|people|directory|адресная книга|контакты|люди)$/i },
    { id: 'tasks', label: 'Tasks', group: 'Workspace', icon: 'task', re: /^(?:tasks?|to-?do|задачи)$/i },
    { id: 'calendar', label: 'Calendar', group: 'Workspace', icon: 'calendar', re: /^(?:calendar|schedule|календарь)$/i },
    { id: 'mail', label: 'Mail', group: 'Workspace', icon: 'mail', re: /^(?:mail|email|inbox|почта)$/i },
    { id: 'files', label: 'Files & Cloud', group: 'Workspace', icon: 'folder', re: /^(?:files?|cloud|drive|файлы|облако|диск)$/i },
    { id: 'threads', label: 'Threads', group: 'Workspace', icon: 'chat', re: /^(?:threads?|треды|обсуждения)$/i },
    { id: 'services', label: 'Services & Mini-apps', group: 'Workspace', icon: 'bot', re: /^(?:services?|apps?|mini-?apps?|bots?|сервисы|приложения|мини-?приложения|боты)$/i },
    { id: 'settings', label: 'VK Teams Settings', group: 'Workspace', icon: 'settings', re: /^(?:settings?|preferences|настройки|параметры)$/i },
    { id: 'profile', label: 'My Profile', group: 'Workspace', icon: 'person', re: /^(?:profile|account|my profile|профиль|аккаунт)$/i },
    { id: 'new-chat', label: 'New Chat / Group', group: 'Create', icon: 'plus', re: /^(?:new chat|new group|new channel|create|compose|новый чат|создать|новая группа|новый канал)$/i },
  ];

  let enabled = true;
  let themePref = 'system';
  let inspectorOpen = true;
  let mru = [];
  let mySn = '';
  let hasApiSnapshot = false;
  // Authoritative chat index keyed by SN (populated from page-tap.js + IndexedDB/localStorage + persisted).
  const apiChats = new Map();
  const personNames = new Map();
  const apiFolders = new Map();
  const resolvedAttempted = new Set();
  const resolveQueue = [];
  let resolveInFlight = 0;
  let archiveSynced = false;
  let harvestInFlight = false;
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
    channel: [
      ['path', { d: 'M4 11.5V8.5l8.5-3.5v10L4 11.5Z' }],
      ['path', { d: 'M12.5 8.2a2.5 2.5 0 0 1 0 3.6' }],
      ['path', { d: 'M6.2 12.4 7 15.8' }],
    ],
    bot: [
      ['rect', { x: '4', y: '6.5', width: '12', height: '9', rx: '2.5' }],
      ['path', { d: 'M10 3.5v3' }],
      ['circle', { cx: '7.8', cy: '10.8', r: '.8', fill: 'currentColor', stroke: 'none' }],
      ['circle', { cx: '12.2', cy: '10.8', r: '.8', fill: 'currentColor', stroke: 'none' }],
      ['path', { d: 'M8 13.4h4' }],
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
    map: [
      ['path', { d: 'M3.5 5.5 7.8 4l4.4 1.5L16.5 4v10.5L12.2 16l-4.4-1.5L3.5 16V5.5Z' }],
      ['path', { d: 'M7.8 4v10.5M12.2 5.5V16' }],
    ],
    chat: [
      ['path', { d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h9A1.5 1.5 0 0 1 16 5.5v7A1.5 1.5 0 0 1 14.5 14H8l-4 2.5V5.5Z' }],
    ],
    call: [
      ['path', { d: 'M6.2 4.5h2.2l1 2.8-1.4 1.2a8.4 8.4 0 0 0 3.5 3.5l1.2-1.4 2.8 1v2.2a1.2 1.2 0 0 1-1.2 1.2A10.8 10.8 0 0 1 5 5.7 1.2 1.2 0 0 1 6.2 4.5Z' }],
    ],
    task: [
      ['rect', { x: '4', y: '4', width: '12', height: '12', rx: '2.5' }],
      ['path', { d: 'm7.5 10.2 1.8 1.8 3.5-4' }],
    ],
    calendar: [
      ['rect', { x: '3.5', y: '5', width: '13', height: '11.5', rx: '2' }],
      ['path', { d: 'M3.5 8.8h13M7 3.5v3M13 3.5v3' }],
    ],
    mail: [
      ['rect', { x: '3.5', y: '5', width: '13', height: '10', rx: '1.8' }],
      ['path', { d: 'm4.5 6.2 5.5 4.3 5.5-4.3' }],
    ],
    folder: [
      ['path', { d: 'M3.5 6.2a1.5 1.5 0 0 1 1.5-1.5h3.2l1.5 1.6H15a1.5 1.5 0 0 1 1.5 1.5v6.4a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V6.2Z' }],
    ],
    settings: [
      ['circle', { cx: '10', cy: '10', r: '2.6' }],
      ['path', { d: 'M10 3.4v1.7M10 14.9v1.7M3.4 10h1.7M14.9 10h1.7M5.3 5.3l1.2 1.2M13.5 13.5l1.2 1.2M14.7 5.3l-1.2 1.2M6.5 13.5l-1.2 1.2' }],
    ],
    person: [
      ['circle', { cx: '10', cy: '7.2', r: '2.8' }],
      ['path', { d: 'M4.5 16a5.5 5.5 0 0 1 11 0' }],
    ],
    plus: [
      ['path', { d: 'M10 4.5v11M4.5 10h11' }],
    ],
    info: [
      ['circle', { cx: '10', cy: '10', r: '7.25' }],
      ['path', { d: 'M10 9v4.2' }],
      ['circle', { cx: '10', cy: '6.5', r: '.7', fill: 'currentColor', stroke: 'none' }],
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

  function isBotOrService(chat) {
    if (!chat) return false;
    if (chat.bot || chat.service || chat.kind === 'bot') return true;
    const sn = String(chat.sn || '');
    const name = String(chat.name || '');
    if (chat.official && !sn.endsWith('@chat.agent')) return true;
    if (sn && !sn.endsWith('@chat.agent') && BOT_SN_RE.test(sn)) return true;
    if (name && name !== sn && !sn.endsWith('@chat.agent') && BOT_NAME_RE.test(name)) return true;
    return false;
  }

  function inferKind(sn, chatType, { bot = false, official = false, name = '' } = {}) {
    if (mySn && sn === mySn) return 'favorite';
    if (bot || (!sn.endsWith('@chat.agent') && (official || BOT_SN_RE.test(sn) || (name && name !== sn && BOT_NAME_RE.test(name))))) {
      return 'bot';
    }
    if (chatType === 'channel') return 'channel';
    if (sn.endsWith('@chat.agent')) return 'group';
    if (sn && !sn.includes('@') && /^[A-Za-z][A-Za-z0-9_.-]{1,63}$/.test(sn)) return 'bot';
    return 'person';
  }

  function isUnresolvedName(chat) {
    if (!chat?.sn) return false;
    const name = String(chat.name || '').trim();
    if (!name || name === chat.sn) return true;
    if (/@chat\.agent$/i.test(name)) return true;
    return false;
  }

  function formatDisplayTitle(item) {
    if (!item) return '';
    if (item.sn && isUnresolvedName(item)) {
      if (item.sn.endsWith('@chat.agent')) {
        const shortId = item.sn.slice(0, item.sn.indexOf('@'));
        return `Group #${shortId.slice(-6)}`;
      }
      return item.sn;
    }
    return item.name || item.sn || '';
  }

  function kindLabel(item) {
    if (!item) return '';
    if (item.kind === 'command') return 'Command';
    if (item.kind === 'map') return item.mapGroup || 'Section';
    if (item.kind === 'favorite') return 'Favorites';
    if (item.kind === 'archive' || item.archived) return 'Archived';
    if (item.kind === 'bot' || isBotOrService(item)) return item.official ? 'Official Bot' : 'Bot / Service';
    if (item.kind === 'channel') return 'Channel';
    if (item.kind === 'group') return 'Group';
    return 'Direct';
  }

  function schedulePersistIndex() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      const list = [...apiChats.values()]
        .sort((a, b) => {
          const scoreA = (a.unread ? 2 : 0) + (a.pinned ? 1 : 0);
          const scoreB = (b.unread ? 2 : 0) + (b.pinned ? 1 : 0);
          return scoreB - scoreA || (b.lastAt || 0) - (a.lastAt || 0);
        })
        .slice(0, INDEX_LIMIT);
      void api.storage?.local?.set({
        [INDEX_KEY]: {
          mySn,
          hasApiSnapshot,
          folders: [...apiFolders.values()],
          chats: list,
        },
      }).catch?.(() => {});
    }, 900);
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
    if (Array.isArray(payload.folders)) {
      for (const f of payload.folders) {
        if (f?.name) {
          apiFolders.set(f.id || f.name, { id: f.id || f.name, name: f.name, count: f.count || 0 });
          changed = true;
        }
      }
    }
    if (payload.persons && typeof payload.persons === 'object') {
      for (const [sn, friendly] of Object.entries(payload.persons)) {
        if (sn && typeof friendly === 'string' && friendly) {
          personNames.set(sn, friendly);
          const existing = apiChats.get(sn);
          if (existing && isUnresolvedName(existing)) {
            existing.name = friendly;
            existing.kind = inferKind(sn, existing.chatType || '', existing);
            changed = true;
          }
        }
      }
    }
    if (payload.personMeta && typeof payload.personMeta === 'object') {
      for (const [sn, meta] of Object.entries(payload.personMeta)) {
        const existing = apiChats.get(sn);
        if (!existing || !meta) continue;
        if (meta.bot) { existing.bot = true; existing.kind = 'bot'; changed = true; }
        if (meta.official) { existing.official = true; changed = true; }
        if (meta.about && !existing.about) { existing.about = meta.about; changed = true; }
      }
    }
    for (const rec of Array.isArray(payload.chats) ? payload.chats : []) {
      const sn = typeof rec?.sn === 'string' ? rec.sn.trim() : '';
      if (!sn) continue;
      const prev = apiChats.get(sn) || {
        sn,
        name: personNames.get(sn) || sn,
        chatType: '',
        kind: inferKind(sn, rec.chatType || '', { bot: Boolean(rec.bot), official: Boolean(rec.official), name: rec.name || '' }),
        about: '',
        membersCount: 0,
        bot: false,
        official: false,
        folder: '',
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
      if (rec.name && !/@chat\.agent$/i.test(rec.name) && (rec.name !== sn || isUnresolvedName(prev))) {
        prev.name = rec.name;
      }
      if (rec.chatType) prev.chatType = rec.chatType;
      if (rec.bot) prev.bot = true;
      if (rec.official) prev.official = true;
      if (typeof rec.about === 'string' && rec.about.trim()) prev.about = rec.about.trim();
      if (typeof rec.membersCount === 'number' && rec.membersCount > 0) prev.membersCount = rec.membersCount;
      if (typeof rec.folder === 'string' && rec.folder.trim()) prev.folder = rec.folder.trim();
      prev.kind = inferKind(sn, prev.chatType, prev);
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
        if (entry) {
          entry.archived = true;
          changed = true;
        } else if (typeof sn === 'string' && sn.trim()) {
          apiChats.set(sn, {
            sn,
            name: personNames.get(sn) || sn,
            chatType: '',
            kind: inferKind(sn, ''),
            about: '',
            membersCount: 0,
            bot: false,
            official: false,
            folder: '',
            unread: 0,
            attention: false,
            mentions: 0,
            archived: true,
            muted: false,
            pinned: false,
            lastMsgId: '',
            lastAt: 0,
            lastText: '',
          });
          changed = true;
        }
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

  // Background throttled RAPI metadata resolver: turns raw `@chat.agent` and unknown SNs into
  // real chat names, descriptions, member counts, and bot/official flags without hammering the API.
  async function runResolveWorker() {
    if (!rapi || resolveInFlight >= RESOLVE_CONCURRENCY) return;
    while (resolveInFlight < RESOLVE_CONCURRENCY && resolveQueue.length) {
      const sn = resolveQueue.shift();
      if (!sn) continue;
      resolveInFlight++;
      (async () => {
        try {
          if (sn.endsWith('@chat.agent')) {
            const info = await rapi.getChatInfo?.(sn, { memberLimit: 1 });
            if (info && typeof info === 'object') {
              applyTapPayload({
                chats: [{
                  sn,
                  name: info.name || info.friendly || '',
                  about: info.about || '',
                  chatType: info.chatType || 'group',
                  membersCount: typeof info.membersCount === 'number' ? info.membersCount : 0,
                  official: Boolean(info.official),
                  bot: Boolean(info.bot),
                }],
              });
            }
          } else {
            const info = await rapi.getUserInfo?.(sn);
            if (info && typeof info === 'object') {
              const anketa = info.anketa && typeof info.anketa === 'object' ? info.anketa : info;
              const fullName = [anketa.firstName, anketa.lastName].filter(Boolean).join(' ').trim();
              const name = String(anketa.friendly || info.friendly || fullName || anketa.nick || '').trim();
              const about = String(anketa.about || info.about || anketa.position || anketa.jobTitle || '').trim();
              applyTapPayload({
                chats: [{
                  sn,
                  name,
                  about,
                  bot: Boolean(info.bot || anketa.bot || anketa.userType === 'bot'),
                  official: Boolean(info.official || anketa.official),
                }],
              });
            }
          }
        } catch {
          // silent; cached in resolvedAttempted for this session
        } finally {
          resolveInFlight--;
          if (resolveQueue.length) void runResolveWorker();
        }
      })();
    }
  }

  function enqueueResolve(items, { priority = false, limit = 24 } = {}) {
    if (!rapi?.getAimsid?.()) return;
    let added = 0;
    for (const item of items) {
      if (added >= limit) break;
      const sn = item?.sn;
      if (!sn || resolvedAttempted.has(sn)) continue;
      const needsName = isUnresolvedName(item);
      const needsRichInfo = priority && sn.endsWith('@chat.agent') && !item.membersCount && !item.about;
      if (!needsName && !needsRichInfo) continue;
      resolvedAttempted.add(sn);
      if (priority) resolveQueue.unshift(sn);
      else resolveQueue.push(sn);
      added++;
    }
    if (added) void runResolveWorker();
  }

  async function syncArchiveFromRapi() {
    if (archiveSynced || !rapi?.getArchive || !rapi?.getAimsid?.()) return;
    archiveSynced = true;
    try {
      const archived = await rapi.getArchive();
      if (Array.isArray(archived) && archived.length) {
        applyTapPayload({ archivedSns: archived });
        const unresolved = archived
          .map((sn) => apiChats.get(sn))
          .filter((c) => c && isUnresolvedName(c));
        enqueueResolve(unresolved, { limit: 20 });
      }
    } catch {
      // optional RAPI endpoint on some servers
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
    else kind = inferKind(sn, '', { name });

    return {
      sn,
      name,
      subtitle: preview || (sn && sn !== name ? sn : ''),
      time,
      unread,
      mentioned,
      archived: false,
      muted: false,
      bot: kind === 'bot',
      official: false,
      about: '',
      membersCount: 0,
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

  // Live VK Teams Workspace Map scanner: discovers the actual navigation rail, folders,
  // sections (Chats, Calls, Contacts, Tasks, Calendar, Mail, Services, Settings), and create actions.
  function scanWorkspaceMap(allChats = []) {
    const entries = [];
    const seen = new Set();
    const addEntry = (entry) => {
      const key = `${entry.mapGroup}:${normalizeText(entry.name)}`;
      if (seen.has(key)) return;
      seen.add(key);
      entries.push(entry);
    };

    // 1. Live DOM scan of navigation rail, header, and folder tabs
    const navSelector = 'nav a, nav button, [role="navigation"] a, [role="navigation"] button, [role="tablist"] [role="tab"], [class*="sidebar" i] button, [class*="sidebar" i] a, [class*="nav" i] button, [class*="nav" i] a, [class*="folder" i] button, [class*="folder" i] [role="tab"], [class*="rail" i] button, [class*="rail" i] a';
    for (const el of document.querySelectorAll(navSelector)) {
      if (!el.isConnected || el.closest('.vk-quick-switcher-host, .vk-custom-emoji-picker') || el.closest(MESSAGE_SELECTOR)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 18 || rect.height < 18) continue;
      if (rect.left > window.innerWidth * 0.45 && rect.top > 84) continue;

      const rawLabel = (
        el.getAttribute('aria-label')
        || el.getAttribute('title')
        || el.getAttribute('data-tooltip')
        || el.textContent
        || ''
      ).replace(/\s+/g, ' ').trim();
      if (!rawLabel || rawLabel.length > 48 || /^\d+$/.test(rawLabel)) continue;
      // Strip trailing badge numbers like "Chats 4"
      const label = rawLabel.replace(/\s+\d+\+?$/, '').trim();
      if (!label) continue;

      const matchedSection = MAP_SECTION_PATTERNS.find((p) => p.re.test(label));
      const { unread } = extractUnread(el);
      const active = ACTIVE_ITEM_RE.test(String(el.className || ''))
        || el.getAttribute('aria-selected') === 'true'
        || el.getAttribute('aria-current') === 'page'
        || el.getAttribute('aria-current') === 'true';

      if (matchedSection) {
        addEntry({
          id: `map:${matchedSection.id}`,
          name: matchedSection.label,
          subtitle: `${label}${active ? ' · Current section' : ' · Open section'}`,
          kind: 'map',
          mapGroup: matchedSection.group,
          mapIcon: matchedSection.icon,
          unread,
          active,
          run: () => clickChatElement(el),
        });
      } else if (el.getAttribute('role') === 'tab' || /folder|tab/i.test(String(el.className || ''))) {
        addEntry({
          id: `map:folder:${normalizeText(label)}`,
          name: label,
          subtitle: active ? 'Active chat folder' : 'Switch chat folder',
          kind: 'map',
          mapGroup: 'Folders',
          mapIcon: 'folder',
          unread,
          active,
          run: () => clickChatElement(el),
        });
      }
    }

    // 2. API-discovered folders not already listed
    for (const folder of apiFolders.values()) {
      addEntry({
        id: `map:api-folder:${folder.id}`,
        name: folder.name,
        subtitle: folder.count ? `${folder.count} chats in folder` : 'VK Teams folder',
        kind: 'map',
        mapGroup: 'Folders',
        mapIcon: 'folder',
        run: () => {
          const domFolder = [...document.querySelectorAll('[role="tab"], [class*="folder" i] button')].find(
            (b) => normalizeText(b.textContent) === normalizeText(folder.name),
          );
          if (domFolder) clickChatElement(domFolder);
          else showToast(`Folder "${folder.name}"`);
        },
      });
    }

    // 3. Built-in high-value workspace destinations (always available)
    const unreadCount = allChats.filter(isRealUnread).length;
    const botCount = allChats.filter((c) => !c.archived && isBotOrService(c)).length;
    const archCount = allChats.filter((c) => c.archived || c.kind === 'archive').length;

    addEntry({
      id: 'map:favorites',
      name: 'Favorites / Saved Messages',
      subtitle: 'Jump to your personal notes & bookmarks',
      kind: 'map',
      mapGroup: 'Views',
      mapIcon: 'favorite',
      run: () => openFavorites(),
    });
    addEntry({
      id: 'map:unread-view',
      name: 'Unread Inbox',
      subtitle: unreadCount ? `${unreadCount} unread non-archived chat${unreadCount === 1 ? '' : 's'}` : 'All caught up',
      kind: 'map',
      mapGroup: 'Views',
      mapIcon: 'chat',
      unread: unreadCount,
      switchTab: 'unread',
    });
    addEntry({
      id: 'map:bots-view',
      name: 'Bots & Service Chats',
      subtitle: botCount ? `${botCount} bot${botCount === 1 ? '' : 's'} & automated services indexed` : 'Filter bots, alerts & service desks',
      kind: 'map',
      mapGroup: 'Views',
      mapIcon: 'bot',
      switchTab: 'bots',
    });
    addEntry({
      id: 'map:people-view',
      name: 'People & Company Directory',
      subtitle: 'Search colleagues & contacts across VK Teams',
      kind: 'map',
      mapGroup: 'Views',
      mapIcon: 'person',
      switchTab: 'people',
    });
    addEntry({
      id: 'map:archive-view',
      name: 'Archived Chats',
      subtitle: archCount ? `${archCount} archived chat${archCount === 1 ? '' : 's'}` : 'Browse archived dialogs',
      kind: 'map',
      mapGroup: 'Views',
      mapIcon: 'archive',
      switchTab: 'archived',
    });
    addEntry({
      id: 'map:global-search',
      name: 'VK Teams Native Search',
      subtitle: 'Focus the built-in global message & file search bar',
      kind: 'map',
      mapGroup: 'Tools',
      mapIcon: 'search',
      run: () => {
        if (!populateNativeSearch('')) showToast('Native search box not found');
      },
    });
    addEntry({
      id: 'map:sync-index',
      name: 'Re-scan & Sync Full Chat Index',
      subtitle: `Indexed ${apiChats.size} chats · Re-read local cache & resolve names`,
      kind: 'map',
      mapGroup: 'Tools',
      mapIcon: 'map',
      run: () => void forceFullResync(),
    });
    addEntry({
      id: 'map:ext-settings',
      name: 'Extension Settings',
      subtitle: 'Configure servers, Shortcuts, and Appearance',
      kind: 'map',
      mapGroup: 'Tools',
      mapIcon: 'settings',
      run: () => openExtensionSettings(),
    });

    return entries;
  }

  // Unified chat list: API event-stream + harvested cache index enriched with live DOM refs.
  function collectAllChats(sidebarSnapshot) {
    const sidebar = sidebarSnapshot ?? scanSidebarChats();
    const byKey = new Map();
    const byName = new Map();
    const mruRank = new Map();
    mru.forEach((item, idx) => {
      const key = item.sn || `name:${normalizeText(item.name)}`;
      mruRank.set(key, MRU_LIMIT - idx);
    });

    // 1. Authoritative API + cache chat index (all chats across the account)
    for (const entry of apiChats.values()) {
      const unread = entry.unread || 0;
      const mentioned = (entry.mentions || 0) > 0;
      const rawName = entry.name || personNames.get(entry.sn) || entry.sn;
      const kind = entry.kind || inferKind(entry.sn, entry.chatType || '', entry);
      const bot = Boolean(entry.bot || kind === 'bot' || isBotOrService(entry));
      const infoParts = [];
      if (entry.lastText) {
        infoParts.push(entry.lastText);
      } else {
        if (entry.membersCount > 0) infoParts.push(`${entry.membersCount} members`);
        if (entry.about) infoParts.push(entry.about);
        else if (entry.sn && entry.sn !== rawName) infoParts.push(entry.sn);
      }
      const item = {
        sn: entry.sn,
        name: rawName,
        subtitle: infoParts.join(' · '),
        about: entry.about || '',
        membersCount: entry.membersCount || 0,
        bot,
        official: Boolean(entry.official),
        folder: entry.folder || '',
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
        kind: bot ? 'bot' : kind,
        source: 'api',
        el: null,
        mruBoost: mruRank.get(entry.sn) ?? 0,
      };
      byKey.set(entry.sn, item);
      if (rawName && !isUnresolvedName(item)) byName.set(normalizeText(rawName), item);
    }

    // 2. Merge live visible sidebar DOM chats (attaches direct clickable DOM element, real visible name & avatar)
    for (const domChat of sidebar) {
      const normName = normalizeText(domChat.name);
      const existing = (domChat.sn && byKey.get(domChat.sn)) || byName.get(normName);
      if (existing) {
        existing.el = domChat.el;
        if (domChat.name && isUnresolvedName(existing)) {
          existing.name = domChat.name;
          const stored = existing.sn ? apiChats.get(existing.sn) : null;
          if (stored && isUnresolvedName(stored)) {
            stored.name = domChat.name;
            schedulePersistIndex();
          }
        }
        if (domChat.avatar && !existing.avatar) existing.avatar = domChat.avatar;
        if (domChat.active) existing.active = true;
        if (!existing.subtitle && domChat.subtitle) existing.subtitle = domChat.subtitle;
        if (!existing.time && domChat.time) existing.time = domChat.time;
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
          folder: '',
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
          about: '',
          membersCount: 0,
          bot: entry.kind === 'bot',
          official: false,
          folder: '',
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
    if (!chat || (!chat.sn && !chat.name) || chat.kind === 'archive' || chat.kind === 'map' || chat.kind === 'command') return;
    const key = chat.sn || `name:${normalizeText(chat.name)}`;
    const prevKey = currentChat ? (currentChat.sn || `name:${normalizeText(currentChat.name)}`) : '';
    if (prevKey && prevKey !== key) {
      previousChat = { ...currentChat };
    }
    currentChat = {
      sn: chat.sn || '',
      name: formatDisplayTitle(chat) || chat.sn,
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
      if (populateNativeSearch(formatDisplayTitle(item) || item.sn)) {
        showToast(`Searching "${formatDisplayTitle(item)}" in VK Teams`);
        return true;
      }
    }
    showToast(`Could not open "${formatDisplayTitle(item) || item.sn}"`);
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
    showToast(`${formatDisplayTitle(target)}${target.unread ? ` (${target.unread})` : ''}`);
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

  async function markChatReadAction(chat) {
    const target = chat || getActiveChatRecord();
    if (!target?.sn || !rapi?.markChatRead) {
      showToast('Open or select a chat first');
      return;
    }
    const res = await rapi.markChatRead(target.sn, target.lastMsgId);
    if (res.ok) {
      const rec = apiChats.get(target.sn);
      if (rec) { rec.unread = 0; rec.attention = false; rec.mentions = 0; schedulePersistIndex(); }
      if (modal?.refresh) modal.refresh();
      showToast(`Marked "${formatDisplayTitle(target)}" as read`);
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
    if (modal?.refresh) modal.refresh();
    showToast(`Marked ${done} of ${unreads.length} chats as read`);
  }

  async function toggleMuteAction(chat) {
    const target = chat || getActiveChatRecord();
    if (!target?.sn || !rapi?.setChatMuted) {
      showToast('Open or select a chat first');
      return;
    }
    const nextMuted = !target.muted;
    const res = await rapi.setChatMuted(target.sn, nextMuted);
    if (res.ok) {
      const rec = apiChats.get(target.sn);
      if (rec) { rec.muted = nextMuted; schedulePersistIndex(); }
      if (modal?.refresh) modal.refresh();
      showToast(`${nextMuted ? 'Muted' : 'Unmuted'} "${formatDisplayTitle(target)}"`);
    } else {
      showToast(res.error || 'Could not update mute state');
    }
  }

  async function toggleArchiveAction(chat) {
    const target = chat || getActiveChatRecord();
    if (!target?.sn || !rapi?.setChatArchived) {
      showToast('Open or select a chat first');
      return;
    }
    const nextArchived = !target.archived;
    const res = await rapi.setChatArchived(target.sn, nextArchived);
    if (res.ok) {
      const rec = apiChats.get(target.sn);
      if (rec) { rec.archived = nextArchived; schedulePersistIndex(); }
      if (modal?.refresh) modal.refresh();
      showToast(`${nextArchived ? 'Archived' : 'Unarchived'} "${formatDisplayTitle(target)}"`);
    } else {
      showToast(res.error || 'Could not update archive state');
    }
  }

  async function forceFullResync() {
    showToast('Syncing chats, archive & resolving names…');
    archiveSynced = false;
    await Promise.all([
      harvestPageStorage({ budgetMs: 600 }),
      syncArchiveFromRapi(),
    ]);
    const unresolved = [...apiChats.values()].filter(isUnresolvedName);
    for (const c of unresolved) resolvedAttempted.delete(c.sn);
    enqueueResolve(unresolved, { limit: 60 });
    if (modal?.refresh) modal.refresh();
    showToast(`Indexed ${apiChats.size} chats${unresolved.length ? ` · resolving ${Math.min(60, unresolved.length)} names` : ''}`);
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

  async function copyText(text, label = 'Copied') {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label);
    } catch {
      showToast('Could not copy to clipboard');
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
    const activeLabel = active?.name ? ` (${formatDisplayTitle(active)})` : '';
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
        run: () => void markChatReadAction(active),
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
        run: () => void toggleMuteAction(active),
      },
      {
        id: 'cmd:toggle-archive',
        name: `${active?.archived ? 'Unarchive' : 'Archive'} current chat${activeLabel}`,
        subtitle: 'Move the active chat to or from Archive',
        shortcut: '',
        kind: 'command',
        run: () => void toggleArchiveAction(active),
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
        run: () => void copyText(location.href, 'Copied chat link'),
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
        id: 'cmd:sync-index',
        name: 'Sync & resolve all chats (IndexedDB + RAPI)',
        subtitle: 'Re-harvest local cache, sync archive, and resolve @chat.agent names',
        shortcut: '',
        kind: 'command',
        run: () => void forceFullResync(),
      },
      {
        id: 'cmd:sync-reload',
        name: 'Reload VK Teams tab (fresh session sync)',
        subtitle: 'Captures fresh full buddylist + unread counts from server',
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
    }, 2200);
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
        padding: clamp(16px, 7vh, 72px) clamp(8px, 2.5vw, 24px) 16px;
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
        --muted: #768291;
        --sep: #e6e9ee;
        --accent: #3584e4;
        --accent-soft: #edf4fd;
        --icon-bg: #eef4fc;
        --bot-bg: #efeafd;
        --bot-fg: #6b4ce6;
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
        --bot-bg: rgba(139, 111, 247, .2);
        --bot-fg: #b19cff;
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
        width: min(740px, 100%);
        max-height: min(680px, calc(100dvh - 36px));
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
        padding: 13px 18px;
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
        opacity: .85;
      }

      .tabs {
        display: flex;
        align-items: center;
        gap: 2px;
        padding: 0 14px;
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
        font-size: 13px;
        font-weight: 500;
        padding: 9px 11px 8px;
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
        min-width: 18px;
        height: 18px;
        border-radius: 999px;
        background: var(--accent-soft);
        color: var(--accent);
        font-size: 11px;
        font-weight: 650;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .tab-count.subtle {
        background: var(--surface-alt);
        color: var(--muted);
      }

      .sync-bar, .map-stats {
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
      .map-stats {
        background: var(--surface-alt);
        color: var(--muted);
      }
      .map-stats strong { color: var(--text); font-weight: 600; }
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
        max-height: min(440px, 52dvh);
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 6px 8px;
        scrollbar-width: thin;
        contain: layout style;
      }
      .group-label {
        padding: 8px 12px 4px;
        font-size: 11px;
        font-weight: 650;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--muted);
      }
      .item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 12px;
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
        font-size: 13px;
        font-weight: 650;
        overflow: hidden;
      }
      .avatar.bot {
        background: var(--bot-bg);
        color: var(--bot-fg);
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
        align-items: center;
        gap: 6px;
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
        gap: 7px;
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
        font-size: 11px;
        font-weight: 550;
        flex: none;
      }
      .source-tag.bot {
        background: var(--bot-bg);
        color: var(--bot-fg);
      }
      .source-tag.accent {
        background: var(--accent-soft);
        color: var(--accent);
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

      .load-more-row {
        padding: 8px 12px;
        text-align: center;
      }
      .load-more-btn {
        appearance: none;
        border: 1px solid var(--sep);
        background: var(--surface-alt);
        color: var(--accent);
        font: 550 12.5px/1.2 inherit;
        padding: 6px 14px;
        border-radius: 8px;
        cursor: pointer;
      }
      .load-more-btn:hover { background: var(--hover); }

      .empty {
        padding: 36px 16px;
        text-align: center;
        color: var(--muted);
        font-size: 13.5px;
      }

      /* Live Info Inspector */
      .inspector {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 9px 16px;
        border-top: 1px solid var(--sep);
        background: var(--bg);
        min-height: 44px;
      }
      .inspector-main {
        flex: 1;
        min-width: 0;
        display: grid;
        gap: 2px;
      }
      .inspector-top {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 12px;
        color: var(--muted);
      }
      .inspector-id {
        font: 500 11.5px/1.2 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        color: var(--text);
        opacity: .85;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 280px;
      }
      .inspector-about {
        font-size: 12px;
        color: var(--muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .inspector-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: none;
      }
      .chip-btn {
        appearance: none;
        border: 1px solid var(--sep);
        background: var(--surface-alt);
        color: var(--text);
        font: 500 11.5px/1.2 inherit;
        padding: 4px 9px;
        border-radius: 7px;
        cursor: pointer;
        white-space: nowrap;
      }
      .chip-btn:hover {
        background: var(--hover);
        border-color: var(--accent);
        color: var(--accent);
      }

      .help-panel {
        padding: 11px 16px;
        border-top: 1px solid var(--sep);
        background: var(--surface-alt);
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px 20px;
        font-size: 12px;
      }
      @media (max-width: 580px) {
        .help-panel { grid-template-columns: 1fr; }
        .search-bar { padding: 11px 14px; }
        .item { padding: 7px 10px; gap: 10px; }
        .avatar { width: 34px; height: 34px; }
        .inspector { flex-direction: column; align-items: stretch; gap: 8px; }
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
        padding: 8px 16px;
        border-top: 1px solid var(--sep);
        background: var(--surface-alt);
        font-size: 12px;
        color: var(--muted);
      }
      .status-left, .status-right {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .status-left { overflow: hidden; }
      .status-right { flex: none; }
      .status-count {
        font-size: 11.5px;
        color: var(--muted);
        white-space: nowrap;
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
      .icon-btn {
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
      .icon-btn:hover, .icon-btn[aria-pressed="true"] {
        background: var(--hover);
        color: var(--accent);
      }
      .icon-btn svg { width: 16px; height: 16px; display: block; }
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

    // Keep focus on <input> across all mouse clicks inside dialog so Vimium stays dormant.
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
    input.placeholder = 'Search all chats, @people, ~bots, #groups, /map, !unread, >cmd…';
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
    const botsBadge = document.createElement('span');
    botsBadge.className = 'tab-count subtle';
    botsBadge.hidden = true;
    for (const tab of TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tab';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(tab.id === initialTab));
      btn.textContent = tab.label;
      if (tab.id === 'unread') btn.append(unreadBadge);
      if (tab.id === 'bots') btn.append(botsBadge);
      btn.addEventListener('click', () => setTab(tab.id));
      tabsEl.append(btn);
      tabButtons.set(tab.id, btn);
    }

    // One-time sync banner when no API/cache chats have arrived yet
    const syncBar = document.createElement('div');
    syncBar.className = 'sync-bar';
    syncBar.hidden = true;
    const syncText = document.createElement('span');
    syncText.textContent = 'Showing visible chats only. Sync cache or reload tab once to index all chats.';
    const syncBtn = document.createElement('button');
    syncBtn.type = 'button';
    syncBtn.className = 'sync-btn';
    syncBtn.textContent = 'Sync now';
    syncBtn.addEventListener('click', () => void forceFullResync());
    syncBar.append(syncText, syncBtn);

    // Workspace stats strip (shown on Map tab)
    const mapStatsEl = document.createElement('div');
    mapStatsEl.className = 'map-stats';
    mapStatsEl.hidden = true;

    // List
    const listEl = document.createElement('div');
    listEl.className = 'list';
    listEl.setAttribute('role', 'listbox');

    // Live Info Inspector
    const inspectorEl = document.createElement('div');
    inspectorEl.className = 'inspector';
    inspectorEl.hidden = !inspectorOpen;

    // Help cheatsheet
    const helpEl = document.createElement('div');
    helpEl.className = 'help-panel';
    helpEl.hidden = true;
    const keyHints = [
      ['Move down / up', 'Ctrl+J/K or j/k'],
      ['Top / bottom (Normal)', 'gg / G'],
      ['Half-page down / up', 'Ctrl+D / Ctrl+U'],
      ['Switch tab', 'Tab / h l / u p b m'],
      ['Prefix filters', '@ ! ~ # / >'],
      ['Toggle Info Inspector', 'Ctrl+I'],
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

    const statusRight = document.createElement('div');
    statusRight.className = 'status-right';
    const statusCount = document.createElement('span');
    statusCount.className = 'status-count';
    const infoBtn = document.createElement('button');
    infoBtn.type = 'button';
    infoBtn.className = 'icon-btn';
    infoBtn.title = 'Toggle Info Inspector (Ctrl+I)';
    infoBtn.setAttribute('aria-label', 'Toggle Info Inspector');
    infoBtn.setAttribute('aria-pressed', String(inspectorOpen));
    infoBtn.append(createSvg(ICONS.info));
    infoBtn.addEventListener('click', () => {
      inspectorOpen = !inspectorOpen;
      infoBtn.setAttribute('aria-pressed', String(inspectorOpen));
      void api.storage?.local?.set({ [INSPECTOR_KEY]: inspectorOpen }).catch?.(() => {});
      renderInspector();
    });
    const helpBtn = document.createElement('button');
    helpBtn.type = 'button';
    helpBtn.className = 'icon-btn';
    helpBtn.title = 'Keyboard shortcuts (?)';
    helpBtn.setAttribute('aria-label', 'Toggle keyboard shortcuts');
    helpBtn.append(createSvg(ICONS.help));
    helpBtn.addEventListener('click', () => {
      helpEl.hidden = !helpEl.hidden;
    });
    statusRight.append(statusCount, infoBtn, helpBtn);
    statusline.append(statusLeft, statusRight);

    dialog.append(searchBar, tabsEl, syncBar, mapStatsEl, listEl, inspectorEl, helpEl, statusline);
    root.append(dialog);

    // Close ONLY when clicking outside the dialog (composedPath handles Shadow DOM retargeting).
    host.addEventListener('pointerdown', (e) => {
      if (!e.composedPath().includes(dialog)) closeModal({ restoreFocus: true });
    });

    // State
    let mode = 'insert';
    let activeTab = initialTab;
    let selectedIndex = 0;
    let renderedCount = 0;
    let rowElements = [];
    let pendingG = false;
    let pendingGTimer = 0;
    let sidebarChats = scanSidebarChats();
    let workspaceMap = [];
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
        ? 'j/k move · gg/G ends · 1-9 jump · u/p/b/m tabs · i search · q close'
        : '^J/^K move · ↵ open · Tab scope · ^I info · Esc normal';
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
      if (trimmed.startsWith('>')) return { effectiveTab: 'commands', groupFilter: false, text: trimmed.slice(1).trim() };
      if (trimmed.startsWith('@')) return { effectiveTab: 'people', groupFilter: false, text: trimmed.slice(1).trim() };
      if (trimmed.startsWith('!')) return { effectiveTab: 'unread', groupFilter: false, text: trimmed.slice(1).trim() };
      if (trimmed.startsWith('~')) return { effectiveTab: 'bots', groupFilter: false, text: trimmed.slice(1).trim() };
      if (trimmed.startsWith('/')) return { effectiveTab: 'map', groupFilter: false, text: trimmed.slice(1).trim() };
      if (trimmed.startsWith('#')) return { effectiveTab: 'all', groupFilter: true, text: trimmed.slice(1).trim() };
      return { effectiveTab: activeTab, groupFilter: false, text: trimmed };
    }

    function updateMapStats(allChats) {
      const total = allChats.length;
      const groups = allChats.filter((c) => !c.archived && (c.kind === 'group' || c.kind === 'channel')).length;
      const bots = allChats.filter((c) => !c.archived && isBotOrService(c)).length;
      const unread = allChats.filter(isRealUnread).length;
      const archived = allChats.filter((c) => c.archived || c.kind === 'archive').length;
      const endpoint = rapi?.resolveEndpoint?.();

      const left = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = `${total} chats`;
      left.append(strong, document.createTextNode(` · ${groups} groups · ${bots} bots · ${unread} unread · ${archived} archived`));

      const right = document.createElement('span');
      let hostLabel = INSTANCE;
      if (endpoint?.url) {
        try { hostLabel = `${new URL(endpoint.url).hostname} · v${endpoint.version}`; } catch { hostLabel = endpoint.url; }
      }
      right.textContent = hostLabel;

      mapStatsEl.replaceChildren(left, right);
    }

    function computeItems() {
      const { effectiveTab, groupFilter, text } = parseQuery(input.value);
      const allChats = collectAllChats(sidebarChats);
      const unreadChats = allChats.filter(isRealUnread);
      const botChats = allChats.filter((c) => !c.archived && isBotOrService(c));
      const archivedChats = allChats.filter((c) => c.archived || c.kind === 'archive');
      workspaceMap = scanWorkspaceMap(allChats);

      unreadBadge.hidden = unreadChats.length === 0;
      unreadBadge.textContent = String(unreadChats.length);

      botsBadge.hidden = botChats.length === 0;
      botsBadge.textContent = String(botChats.length);

      const archTab = tabButtons.get('archived');
      if (archTab) archTab.hidden = archivedChats.length === 0 && activeTab !== 'archived';

      syncBar.hidden = hasApiSnapshot || apiChats.size > 0 || effectiveTab === 'commands' || effectiveTab === 'map';
      mapStatsEl.hidden = effectiveTab !== 'map';
      if (effectiveTab === 'map') updateMapStats(allChats);

      let pool = [];
      if (effectiveTab === 'commands') {
        pool = commands;
      } else if (effectiveTab === 'map') {
        pool = workspaceMap;
      } else if (effectiveTab === 'unread') {
        pool = unreadChats;
      } else if (effectiveTab === 'bots') {
        const seen = new Set();
        for (const c of botChats) {
          const k = c.sn || `name:${normalizeText(c.name)}`;
          seen.add(k);
          pool.push(c);
        }
        for (const r of remoteResults) {
          if (!isBotOrService(r)) continue;
          const k = r.sn || `name:${normalizeText(r.name)}`;
          if (seen.has(k)) continue;
          seen.add(k);
          pool.push(r);
        }
      } else if (effectiveTab === 'archived') {
        pool = archivedChats;
      } else if (effectiveTab === 'people') {
        const seen = new Set();
        for (const c of allChats) {
          if (c.kind === 'group' || c.kind === 'channel' || c.kind === 'archive' || c.archived || isBotOrService(c)) continue;
          const k = c.sn || `name:${normalizeText(c.name)}`;
          seen.add(k);
          pool.push(c);
        }
        for (const r of remoteResults) {
          if (r.kind === 'group' || r.kind === 'channel') continue;
          const k = r.sn || `name:${normalizeText(r.name)}`;
          if (seen.has(k)) continue;
          seen.add(k);
          pool.push(r);
        }
      } else {
        // 'all' (or '#' groups/channels filter): all non-archived chats; archived chats & map/commands also surface on search
        const seen = new Set();
        for (const c of allChats) {
          if (groupFilter && c.kind !== 'group' && c.kind !== 'channel') continue;
          if (!text && !groupFilter && (c.archived || c.kind === 'archive')) continue;
          const k = c.sn || `name:${normalizeText(c.name)}`;
          seen.add(k);
          pool.push(c);
        }
        if (text.length >= 2) {
          for (const r of remoteResults) {
            if (groupFilter && r.kind !== 'group' && r.kind !== 'channel') continue;
            const k = r.sn || `name:${normalizeText(r.name)}`;
            if (seen.has(k)) continue;
            seen.add(k);
            pool.push(r);
          }
          if (!groupFilter) {
            for (const m of workspaceMap) pool.push(m);
            for (const cmd of commands) pool.push(cmd);
          }
        }
      }

      if (!text) {
        if (effectiveTab === 'commands' || effectiveTab === 'map') {
          return pool.map((item) => ({ item, ranges: [], score: 0 }));
        }
        return pool
          .map((item) => ({
            item,
            ranges: [],
            score: (item.mentioned ? 220 : 0)
              + (isRealUnread(item) ? (item.muted ? 60 : 140) : 0)
              + (item.pinned ? 30 : 0)
              + (item.mruBoost || 0) * 3
              + (item.lastAt ? Math.min(40, Math.floor(item.lastAt / 86400) % 40) : 0)
              - (isUnresolvedName(item) ? 12 : 0)
              - (item.active ? 25 : 0),
          }))
          .sort((a, b) => b.score - a.score || (b.item.lastAt || 0) - (a.item.lastAt || 0));
      }

      const ranked = [];
      for (const item of pool) {
        const displayName = formatDisplayTitle(item);
        const nameMatch = fuzzyMatch(text, displayName);
        const subMatch = fuzzyMatch(text, item.subtitle || '');
        const aboutMatch = item.about ? fuzzyMatch(text, item.about) : null;
        const snMatch = item.sn ? fuzzyMatch(text, item.sn) : null;
        if (!nameMatch && !subMatch && !aboutMatch && !snMatch) continue;
        const baseScore = Math.max(
          nameMatch ? nameMatch.score + 55 : 0,
          aboutMatch ? aboutMatch.score + 10 : 0,
          subMatch ? subMatch.score : 0,
          snMatch ? snMatch.score + 15 : 0,
        );
        const boost = (isRealUnread(item) ? 35 : 0)
          + (item.mruBoost || 0) * 2
          + (item.kind === 'map' || item.kind === 'command' ? -5 : 0)
          + (item.archived ? -20 : 10);
        ranked.push({
          item,
          ranges: nameMatch?.ranges ?? [],
          score: baseScore + boost,
        });
      }
      ranked.sort((a, b) => b.score - a.score);
      return ranked.slice(0, 120);
    }

    function activateItem(entry) {
      if (!entry) return;
      const { item } = entry;
      if (item.switchTab) {
        input.value = '';
        setTab(item.switchTab);
        return;
      }
      closeModal({ restoreFocus: false });
      if ((item.kind === 'command' || item.kind === 'map') && typeof item.run === 'function') {
        item.run();
      } else {
        navigateToChat(item);
      }
    }

    function renderInspector() {
      const entry = visibleItems[selectedIndex];
      if (!inspectorOpen || !entry) {
        inspectorEl.hidden = true;
        return;
      }
      const { item } = entry;
      inspectorEl.hidden = false;

      // Trigger priority metadata fetch if selected chat has no name/info yet
      if (item.sn) enqueueResolve([item], { priority: true, limit: 1 });

      const main = document.createElement('div');
      main.className = 'inspector-main';

      const top = document.createElement('div');
      top.className = 'inspector-top';
      const kindTag = document.createElement('span');
      kindTag.className = item.kind === 'bot' ? 'source-tag bot' : 'source-tag accent';
      kindTag.textContent = kindLabel(item);
      top.append(kindTag);

      if (item.sn) {
        const idEl = document.createElement('span');
        idEl.className = 'inspector-id';
        idEl.textContent = item.sn;
        top.append(idEl);
      }

      const metaBits = [];
      if (item.membersCount > 0) metaBits.push(`${item.membersCount} members`);
      if (item.unread > 0) metaBits.push(`${item.unread} unread`);
      if (item.mentioned) metaBits.push('@mentioned');
      if (item.muted) metaBits.push('Muted');
      if (item.pinned) metaBits.push('Pinned');
      if (item.folder) metaBits.push(`Folder: ${item.folder}`);
      if (metaBits.length) {
        const metaSpan = document.createElement('span');
        metaSpan.textContent = `· ${metaBits.join(' · ')}`;
        top.append(metaSpan);
      }
      main.append(top);

      const descText = item.about || (item.kind === 'map' || item.kind === 'command' ? item.subtitle : '');
      if (descText) {
        const aboutEl = document.createElement('div');
        aboutEl.className = 'inspector-about';
        aboutEl.textContent = descText;
        main.append(aboutEl);
      }

      const actions = document.createElement('div');
      actions.className = 'inspector-actions';
      if (item.sn) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'chip-btn';
        copyBtn.textContent = 'Copy ID';
        copyBtn.addEventListener('click', () => void copyText(item.sn, `Copied ${item.sn}`));
        actions.append(copyBtn);

        if (isRealUnread(item)) {
          const readBtn = document.createElement('button');
          readBtn.type = 'button';
          readBtn.className = 'chip-btn';
          readBtn.textContent = 'Mark read';
          readBtn.addEventListener('click', () => void markChatReadAction(item));
          actions.append(readBtn);
        }

        const muteBtn = document.createElement('button');
        muteBtn.type = 'button';
        muteBtn.className = 'chip-btn';
        muteBtn.textContent = item.muted ? 'Unmute' : 'Mute';
        muteBtn.addEventListener('click', () => void toggleMuteAction(item));
        actions.append(muteBtn);

        const archBtn = document.createElement('button');
        archBtn.type = 'button';
        archBtn.className = 'chip-btn';
        archBtn.textContent = item.archived ? 'Unarchive' : 'Archive';
        archBtn.addEventListener('click', () => void toggleArchiveAction(item));
        actions.append(archBtn);
      } else {
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'chip-btn';
        openBtn.textContent = item.switchTab ? 'Open view' : 'Run';
        openBtn.addEventListener('click', () => activateItem(entry));
        actions.append(openBtn);
      }

      inspectorEl.replaceChildren(main, actions);
    }

    function buildRow(entry, idx) {
      const { item, ranges } = entry;
      const displayName = formatDisplayTitle(item);
      const row = document.createElement('div');
      row.className = 'item';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(idx === selectedIndex));

      const avatar = document.createElement('div');
      avatar.className = item.kind === 'bot' ? 'avatar bot' : 'avatar';
      if (item.kind === 'command') {
        avatar.append(createSvg(ICONS.command));
      } else if (item.kind === 'map') {
        avatar.append(createSvg(ICONS[item.mapIcon] || ICONS.map));
      } else if (item.kind === 'archive' || item.archived) {
        avatar.append(createSvg(ICONS.archive));
      } else if (item.kind === 'favorite') {
        avatar.append(createSvg(ICONS.favorite));
      } else if (item.kind === 'bot') {
        avatar.append(createSvg(ICONS.bot));
      } else if (item.avatar) {
        const img = document.createElement('img');
        img.src = item.avatar;
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.addEventListener('error', () => {
          avatar.textContent = initialsFor(displayName);
        }, { once: true });
        avatar.append(img);
      } else if (item.kind === 'channel') {
        avatar.append(createSvg(ICONS.channel));
      } else if (item.kind === 'group') {
        avatar.append(createSvg(ICONS.group));
      } else {
        avatar.textContent = initialsFor(displayName);
      }

      const body = document.createElement('div');
      body.className = 'item-body';
      const top = document.createElement('div');
      top.className = 'item-top';
      const title = document.createElement('div');
      title.className = 'item-title';
      title.append(renderHighlighted(displayName, ranges));
      top.append(title);
      if (item.kind === 'bot') {
        const bTag = document.createElement('span');
        bTag.className = 'source-tag bot';
        bTag.textContent = item.official ? 'Official' : 'Bot';
        top.append(bTag);
      } else if (item.kind === 'channel') {
        const cTag = document.createElement('span');
        cTag.className = 'source-tag';
        cTag.textContent = 'Channel';
        top.append(cTag);
      }
      body.append(top);
      const subText = item.subtitle || (isUnresolvedName(item) ? 'Resolving chat info…' : '');
      if (subText) {
        const sub = document.createElement('div');
        sub.className = 'item-sub';
        sub.textContent = subText;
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
      } else if (item.muted && !item.unread) {
        const tag = document.createElement('span');
        tag.className = 'source-tag';
        tag.textContent = 'Muted';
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
      return row;
    }

    function appendBatch(upTo) {
      const targetEnd = Math.min(visibleItems.length, upTo);
      if (targetEnd <= renderedCount) return;
      const oldMore = listEl.querySelector('.load-more-row');
      if (oldMore) oldMore.remove();

      const { effectiveTab, text } = parseQuery(input.value);
      const showMapGroups = effectiveTab === 'map' && !text;
      let lastGroup = renderedCount > 0 ? visibleItems[renderedCount - 1]?.item?.mapGroup : '';

      const frag = document.createDocumentFragment();
      const newlyRendered = [];
      for (let idx = renderedCount; idx < targetEnd; idx++) {
        const entry = visibleItems[idx];
        if (showMapGroups && entry.item.mapGroup && entry.item.mapGroup !== lastGroup) {
          lastGroup = entry.item.mapGroup;
          const lbl = document.createElement('div');
          lbl.className = 'group-label';
          lbl.textContent = lastGroup;
          frag.append(lbl);
        }
        const row = buildRow(entry, idx);
        rowElements[idx] = row;
        frag.append(row);
        newlyRendered.push(entry.item);
      }
      renderedCount = targetEnd;

      if (renderedCount < visibleItems.length) {
        const moreRow = document.createElement('div');
        moreRow.className = 'load-more-row';
        const moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'load-more-btn';
        const remaining = visibleItems.length - renderedCount;
        moreBtn.textContent = `Show ${Math.min(RENDER_BATCH, remaining)} more (${remaining} left)`;
        moreBtn.addEventListener('click', () => appendBatch(renderedCount + RENDER_BATCH));
        moreRow.append(moreBtn);
        frag.append(moreRow);
      }

      listEl.append(frag);
      enqueueResolve(newlyRendered, { limit: 24 });
    }

    function setSelection(nextIndex, { scroll = true } = {}) {
      if (!visibleItems.length) return;
      const clamped = Math.max(0, Math.min(nextIndex, visibleItems.length - 1));
      if (clamped >= renderedCount) appendBatch(clamped + 20);
      if (rowElements[selectedIndex]) rowElements[selectedIndex].setAttribute('aria-selected', 'false');
      selectedIndex = clamped;
      const target = rowElements[selectedIndex];
      if (target) {
        target.setAttribute('aria-selected', 'true');
        if (scroll) target.scrollIntoView({ block: 'nearest' });
      }
      renderInspector();
    }

    function moveSelection(delta) {
      if (!visibleItems.length) return;
      setSelection((selectedIndex + delta + visibleItems.length) % visibleItems.length);
    }

    function renderList() {
      visibleItems = computeItems();
      if (selectedIndex >= visibleItems.length) selectedIndex = Math.max(0, visibleItems.length - 1);
      rowElements = [];
      renderedCount = 0;

      const { effectiveTab, text } = parseQuery(input.value);
      statusCount.textContent = text
        ? `${visibleItems.length} match${visibleItems.length === 1 ? '' : 'es'}`
        : `${visibleItems.length} ${effectiveTab === 'commands' ? 'commands' : effectiveTab === 'map' ? 'places' : 'chats'}`;

      if (!visibleItems.length) {
        const empty = document.createElement('div');
        empty.className = 'empty';
        if (effectiveTab === 'unread' && !text) empty.textContent = 'All caught up — no unread chats.';
        else if (effectiveTab === 'bots' && !text) empty.textContent = 'No bots or service chats indexed yet. Type 2+ chars to search directory.';
        else if (effectiveTab === 'archived' && !text) empty.textContent = 'No archived chats indexed.';
        else if (effectiveTab === 'people' && text.length < 2) empty.textContent = 'Type 2+ characters to search VK Teams directory.';
        else empty.textContent = text ? `No matches for "${text}".` : 'No chats indexed yet. Click Sync now or reload the tab.';
        listEl.replaceChildren(empty);
        renderInspector();
        return;
      }

      listEl.replaceChildren();
      appendBatch(Math.max(RENDER_BATCH, selectedIndex + 10));
      renderInspector();
    }

    listEl.addEventListener('scroll', () => {
      if (renderedCount < visibleItems.length && listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 160) {
        appendBatch(renderedCount + RENDER_BATCH);
      }
    }, { passive: true });

    function scheduleRemoteSearch() {
      clearTimeout(remoteTimer);
      const { effectiveTab, text } = parseQuery(input.value);
      if (effectiveTab === 'commands' || effectiveTab === 'map' || effectiveTab === 'unread' || effectiveTab === 'archived' || text.length < 2 || !rapi) {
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
            rapi.searchPeople(text, { limit: 20, signal }).catch(() => []),
            effectiveTab === 'all' || effectiveTab === 'bots'
              ? rapi.searchDialogs(text, { pagesize: 20, signal }).catch(() => [])
              : Promise.resolve([]),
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
    input.addEventListener('blur', (e) => {
      if (!modal || document.visibilityState === 'hidden') return;
      if (e.relatedTarget) return;
      if (mode === 'insert' && input.value.trim()) {
        setMode('normal');
        queueMicrotask(() => {
          if (modal) input.focus({ preventScroll: true });
        });
      } else {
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
        if (code === 'KeyI') {
          e.preventDefault();
          e.stopImmediatePropagation();
          inspectorOpen = !inspectorOpen;
          infoBtn.setAttribute('aria-pressed', String(inspectorOpen));
          void api.storage?.local?.set({ [INSPECTOR_KEY]: inspectorOpen }).catch?.(() => {});
          renderInspector();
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
        if (code === 'KeyB') return setTab(activeTab === 'bots' ? 'all' : 'bots');
        if (code === 'KeyM') return setTab(activeTab === 'map' ? 'all' : 'map');
        if (code === 'KeyR') {
          sidebarChats = scanSidebarChats();
          void harvestPageStorage({ budgetMs: 450 });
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
    if (!hasApiSnapshot) void harvestPageStorage({ budgetMs: 450 });
    void syncArchiveFromRapi();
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
  // Handles both array-of-objects and map-keyed dictionaries ({ [sn]: chatObj }), plus bots without '@'.
  function isLikelySnKey(str) {
    if (typeof str !== 'string') return false;
    const s = str.trim();
    if (s.length < 3 || s.length > 120 || /\s/.test(s)) return false;
    return s.includes('@') || /^\d{5,14}$/.test(s);
  }

  function harvestChatObjects(rootVal, outChats, outPersons, deadline, depth = 0, hintSn = '') {
    if (!rootVal || depth > 5 || performance.now() > deadline || outChats.length >= INDEX_LIMIT) return;
    if (Array.isArray(rootVal)) {
      const cap = Math.min(rootVal.length, INDEX_LIMIT);
      for (let i = 0; i < cap; i++) {
        harvestChatObjects(rootVal[i], outChats, outPersons, deadline, depth + 1, '');
        if (performance.now() > deadline || outChats.length >= INDEX_LIMIT) return;
      }
      return;
    }
    if (typeof rootVal !== 'object') return;

    const rawSn = typeof rootVal.sn === 'string' ? rootVal.sn
      : typeof rootVal.aimId === 'string' ? rootVal.aimId
        : typeof rootVal.chatId === 'string' ? rootVal.chatId
          : hintSn;
    const sn = String(rawSn || '').trim();
    const hasBotFlag = Boolean(rootVal.bot === true || rootVal.isBot === true || rootVal.userType === 'bot' || rootVal.official === true);
    const name = String(
      rootVal.friendly || rootVal.name || rootVal.title || rootVal.chatName || rootVal.displayName || rootVal.displayId || '',
    ).trim();
    const unread = typeof rootVal.unreadCnt === 'number' ? rootVal.unreadCnt
      : typeof rootVal.unreadCount === 'number' ? rootVal.unreadCount
        : typeof rootVal.unreads === 'number' ? rootVal.unreads
          : undefined;
    const mentions = rootVal.unreadMentionMeCount ?? rootVal.unreadMentionsMeCount ?? rootVal.unreadMentions;
    const hasChatMeta = Boolean(
      (name && name.length <= 120)
      || typeof unread === 'number'
      || hasBotFlag
      || typeof rootVal.chatType === 'string'
      || typeof rootVal.archived === 'boolean'
      || typeof rootVal.inArchive === 'boolean'
      || rootVal.lastMsgId != null,
    );
    const looksLikeSn = sn && (
      isLikelySnKey(sn)
      || (hasBotFlag && /^[A-Za-z0-9_.-]{2,64}$/.test(sn))
      || (typeof rootVal.aimId === 'string' && rootVal.aimId.trim() === sn && hasChatMeta)
    );

    if (looksLikeSn && hasChatMeta) {
      if (name && name !== sn && !/@chat\.agent$/i.test(name)) outPersons[sn] = name;
      const rec = { sn };
      if (name && !/@chat\.agent$/i.test(name)) rec.name = name;
      if (typeof rootVal.chatType === 'string') rec.chatType = rootVal.chatType;
      if (hasBotFlag) rec.bot = Boolean(rootVal.bot || rootVal.isBot || rootVal.userType === 'bot');
      if (rootVal.official === true) rec.official = true;
      if (typeof rootVal.about === 'string' && rootVal.about.trim()) rec.about = rootVal.about.trim().slice(0, 160);
      if (typeof rootVal.membersCount === 'number' && rootVal.membersCount > 0) rec.membersCount = rootVal.membersCount;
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

    const keys = Object.keys(rootVal);
    // Allow full traversal on SN-keyed dictionaries (up to INDEX_LIMIT), keep cap modest on arbitrary objects
    const isSnDict = keys.length > 0 && isLikelySnKey(keys[0]);
    const cap = Math.min(keys.length, isSnDict ? INDEX_LIMIT : 500);
    for (let i = 0; i < cap; i++) {
      const k = keys[i];
      const val = rootVal[k];
      if (val && typeof val === 'object') {
        harvestChatObjects(val, outChats, outPersons, deadline, depth + 1, isLikelySnKey(k) ? k : '');
        if (performance.now() > deadline || outChats.length >= INDEX_LIMIT) return;
      } else if (isLikelySnKey(k) && typeof val === 'string' && val.trim() && val.length <= 100 && !/@chat\.agent$/i.test(val)) {
        outPersons[k] = val.trim();
      }
    }
  }

  async function harvestPageStorage({ budgetMs = 450 } = {}) {
    if (harvestInFlight) return;
    harvestInFlight = true;
    const deadline = performance.now() + budgetMs;
    const chats = [];
    const persons = {};

    try {
      // 1. Lightweight localStorage JSON scan
      try {
        for (let i = 0; i < localStorage.length && performance.now() < deadline; i++) {
          const key = localStorage.key(i) || '';
          if (SKIP_IDB_STORE_RE.test(key)) continue;
          const raw = localStorage.getItem(key);
          if (!raw || raw.length < 20 || raw.length > 4_000_000 || (raw[0] !== '{' && raw[0] !== '[')) continue;
          try {
            harvestChatObjects(JSON.parse(raw), chats, persons, deadline, 0);
          } catch {
            // ignore non-JSON entries
          }
        }
      } catch {
        // ignore storage access errors
      }

      // 2. Read-only IndexedDB scan across all non-message/non-media object stores
      if (typeof indexedDB?.databases === 'function' && performance.now() < deadline) {
        try {
          const dbs = await indexedDB.databases();
          for (const info of Array.isArray(dbs) ? dbs.slice(0, 12) : []) {
            if (!info?.name || performance.now() >= deadline) break;
            await new Promise((resolve) => {
              let settled = false;
              const done = () => { if (!settled) { settled = true; resolve(); } };
              const timer = setTimeout(done, 180);
              try {
                const req = indexedDB.open(info.name);
                req.onerror = () => { clearTimeout(timer); done(); };
                req.onblocked = () => { clearTimeout(timer); done(); };
                req.onsuccess = () => {
                  const db = req.result;
                  try {
                    const storeNames = [...db.objectStoreNames].filter((n) => !SKIP_IDB_STORE_RE.test(n));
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
                        if (typeof st.getAll === 'function' && typeof st.getAllKeys === 'function') {
                          const valsReq = st.getAll(undefined, INDEX_LIMIT);
                          const keysReq = st.getAllKeys(undefined, INDEX_LIMIT);
                          let vals = null;
                          let keys = null;
                          const maybeProcess = () => {
                            if (vals === null || keys === null) return;
                            for (let i = 0; i < vals.length && performance.now() < deadline && chats.length < INDEX_LIMIT; i++) {
                              const k = typeof keys[i] === 'string' && isLikelySnKey(keys[i]) ? keys[i] : '';
                              harvestChatObjects(vals[i], chats, persons, deadline, 0, k);
                            }
                          };
                          valsReq.onsuccess = () => { vals = valsReq.result || []; maybeProcess(); };
                          keysReq.onsuccess = () => { keys = keysReq.result || []; maybeProcess(); };
                        } else if (typeof st.getAll === 'function') {
                          const getReq = st.getAll(undefined, INDEX_LIMIT);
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
            // Yield briefly between databases so the UI remains responsive
            await new Promise((r) => setTimeout(r, 0));
          }
        } catch {
          // indexedDB.databases() unavailable or blocked
        }
      }

      if (chats.length || Object.keys(persons).length) {
        applyTapPayload({ chats, persons, hasFullSnapshot: chats.length >= 10 });
        log('info', `Harvested ${chats.length} chats, ${Object.keys(persons).length} names from VK Teams local cache`);
      }
    } finally {
      harvestInFlight = false;
    }
  }

  async function init() {
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== location.origin) return;
      if (event.data?.[TAP_CHANNEL] === 1) applyTapPayload(event.data);
    });
    // Signal page-tap.js to replay any buffered early buddylist/histDlgState events
    try {
      window.postMessage({ [TAP_READY]: 1 }, location.origin);
    } catch {
      // ignore
    }

    try {
      const stored = await api.storage?.local?.get([ENABLED_KEY, THEME_KEY, INSPECTOR_KEY, MRU_KEY, INDEX_KEY]);
      if (stored && typeof stored[ENABLED_KEY] === 'boolean') enabled = stored[ENABLED_KEY];
      if (stored && typeof stored[THEME_KEY] === 'string') themePref = stored[THEME_KEY];
      if (stored && typeof stored[INSPECTOR_KEY] === 'boolean') inspectorOpen = stored[INSPECTOR_KEY];
      if (Array.isArray(stored?.[MRU_KEY])) mru = stored[MRU_KEY];
      const savedIndex = stored?.[INDEX_KEY];
      if (savedIndex && typeof savedIndex === 'object') {
        if (typeof savedIndex.mySn === 'string' && savedIndex.mySn && !mySn) mySn = savedIndex.mySn;
        if (Array.isArray(savedIndex.folders)) {
          for (const f of savedIndex.folders) {
            if (f?.name && !apiFolders.has(f.id || f.name)) apiFolders.set(f.id || f.name, f);
          }
        }
        if (Array.isArray(savedIndex.chats)) {
          for (const c of savedIndex.chats) {
            if (c?.sn && !apiChats.has(c.sn)) apiChats.set(c.sn, c);
          }
        }
      }
    } catch {
      // ignore storage load errors
    }

    api.storage?.onChanged?.addListener((changes, area) => {
      if (area !== 'local') return;
      if (Object.hasOwn(changes, ENABLED_KEY)) enabled = changes[ENABLED_KEY].newValue !== false;
      if (Object.hasOwn(changes, THEME_KEY)) themePref = changes[THEME_KEY].newValue || 'system';
    });

    window.addEventListener('keydown', onGlobalKeyDown, true);
    window.addEventListener('hashchange', syncActiveFromLocation, true);
    window.addEventListener('popstate', syncActiveFromLocation, true);
    syncActiveFromLocation();
    // Always run one background read-only harvest + archive sync so the complete chat mass is ready immediately
    setTimeout(() => {
      void harvestPageStorage({ budgetMs: 450 });
      void syncArchiveFromRapi();
    }, 350);
    log('info', 'Quick Switcher & Workspace Map initialized');
  }

  void init();

  return {
    open: openModal,
    close: closeModal,
    jumpUnread,
    jumpPreviousChat,
    forceFullResync,
    fuzzyMatch,
    extractStructuredText,
    scanSidebarChats,
    scanWorkspaceMap,
    collectAllChats,
    applyTapPayload,
    harvestPageStorage,
  };
})();
