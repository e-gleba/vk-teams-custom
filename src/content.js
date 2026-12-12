// VK Teams Custom Emoji — universal content script for any configured VK Teams / VK Workspace server.
(() => {
  'use strict';

  if (globalThis.__VK_TEAMS_CUSTOM_LOADED) return;
  globalThis.__VK_TEAMS_CUSTOM_LOADED = true;

  const api = globalThis.browser ?? globalThis.chrome;
  const store = globalThis.VK_TEAMS_REACTIONS;
  const picker = globalThis.VK_TEAMS_CHAT_PICKER;
  const NATIVE_SLOTS = store?.NATIVE_SLOTS ?? 6;

  const INSTANCES_KEY = 'vkTeamsInstances';
  const MESSAGE_SELECTOR = '.imMessage, .im-message';
  const MENU_SELECTOR = '.im-quick-menu-block';
  const ACTIVE_REACTION_RE = /(?:my|mine|own|active|selected|checked|self|pressed|reacted|voted)/i;
  const RAPI_RESOURCE_RE = /^(https?:\/\/[^/]+)\/api\/v(\d+)\/rapi\//;
  const stripVariation = (text) => text.replace(/\uFE0F/g, '');

  // Maps "chatId:messageId" -> { emoji, norm }
  const myReactions = new Map();
  let aimsid = null;
  let instanceConfig = null;
  let detectedApiUrl = '';
  let detectedApiVersion = '';

  function deriveDefaultApiOrigin(webOrigin) {
    try {
      const { protocol, hostname } = new URL(webOrigin);
      if (hostname.startsWith('webim.')) return `${protocol}//u.${hostname.slice('webim.'.length)}`;
      if (hostname === 'myteam.mail.ru') return 'https://u.icq.net';
      return webOrigin;
    } catch {
      return webOrigin;
    }
  }

  function resolveRapi() {
    const url = (instanceConfig?.apiUrl || detectedApiUrl || instanceConfig?.detectedApiUrl || deriveDefaultApiOrigin(location.origin)).replace(/\/+$/, '');
    const version = instanceConfig?.apiVersion || detectedApiVersion || instanceConfig?.detectedApiVersion || '125';
    return { url, version };
  }

  async function persistDetectedRapi(url, version) {
    if (!url || (url === detectedApiUrl && version === detectedApiVersion)) return;
    detectedApiUrl = url;
    detectedApiVersion = version;
    void store.log('info', 'rapi', `Detected API ${url} (v${version})`);
    try {
      const stored = await api.storage.local.get(INSTANCES_KEY);
      const list = Array.isArray(stored?.[INSTANCES_KEY]) ? stored[INSTANCES_KEY] : [];
      const idx = list.findIndex((item) => item?.origin === location.origin);
      if (idx >= 0 && (list[idx].detectedApiUrl !== url || list[idx].detectedApiVersion !== version)) {
        list[idx] = { ...list[idx], detectedApiUrl: url, detectedApiVersion: version };
        instanceConfig = list[idx];
        await api.storage.local.set({ [INSTANCES_KEY]: list });
      }
    } catch {
      // ignore storage update errors
    }
  }

  function inspectResourceUrl(name) {
    const m = typeof name === 'string' && name.match(RAPI_RESOURCE_RE);
    if (m) void persistDetectedRapi(m[1], m[2]);
  }

  function scanResources() {
    try {
      for (const entry of performance.getEntriesByType('resource')) inspectResourceUrl(entry.name);
      if (typeof PerformanceObserver === 'function') {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) inspectResourceUrl(entry.name);
        }).observe({ type: 'resource', buffered: true });
      }
    } catch {
      // PerformanceObserver may not support buffered resource entries in older engines
    }
  }

  async function loadInstanceConfig() {
    try {
      const stored = await api.storage.local.get(INSTANCES_KEY);
      const list = Array.isArray(stored?.[INSTANCES_KEY]) ? stored[INSTANCES_KEY] : [];
      instanceConfig = list.find((item) => item?.origin === location.origin) ?? null;
    } catch {
      instanceConfig = null;
    }
  }

  api.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && Object.hasOwn(changes, INSTANCES_KEY)) {
      const list = Array.isArray(changes[INSTANCES_KEY].newValue) ? changes[INSTANCES_KEY].newValue : [];
      instanceConfig = list.find((item) => item?.origin === location.origin) ?? null;
    }
  });

  void loadInstanceConfig();
  scanResources();

  function getAimsid() {
    for (const cookie of document.cookie.split(';')) {
      const idx = cookie.indexOf('=');
      if (idx < 0) continue;
      const name = cookie.slice(0, idx).trim();
      if (name === 'aimsid') return decodeURIComponent(cookie.slice(idx + 1).trim());
    }
    const pattern = /\d{3}\.\d+\.\d+:[a-zA-Z0-9.@_-]+/;
    for (const box of [localStorage, sessionStorage]) {
      try {
        for (let i = 0; i < box.length; i++) {
          const key = box.key(i);
          const value = box.getItem(key);
          if (typeof value !== 'string') continue;
          const match = value.match(pattern);
          if (match) return match[0];
        }
      } catch {
        // storage may be inaccessible — ignore
      }
    }
    return null;
  }

  function rememberReaction(key, emoji) {
    if (myReactions.size >= 500) myReactions.delete(myReactions.keys().next().value);
    myReactions.set(key, { emoji, norm: stripVariation(emoji) });
  }

  function reactionElements(message) {
    return [...message.querySelectorAll('[class*="reaction" i], [data-reaction]')].filter(
      (el) => !el.closest(MENU_SELECTOR) && !el.closest('.vk-custom-emoji-btn'),
    );
  }

  function extractEmojiFromElement(el) {
    const attr = el.getAttribute?.('data-reaction')?.trim();
    if (attr) return attr;
    const raw = (el.textContent ?? '').replace(/[\d\s,+]+/g, '').trim();
    if (!raw) return null;
    if (typeof Intl?.Segmenter === 'function') {
      for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(raw)) {
        if (/\p{Extended_Pictographic}/u.test(segment)) return segment;
      }
    }
    return /\p{Extended_Pictographic}/u.test(raw) ? raw : null;
  }

  function elementHasEmoji(el, norm) {
    const data = el.getAttribute?.('data-reaction') ?? '';
    return stripVariation(data) === norm || stripVariation(el.textContent ?? '').includes(norm);
  }

  function hasReactionOnMessage(message, reaction) {
    const norm = stripVariation(reaction);
    return reactionElements(message).some((el) => elementHasEmoji(el, norm));
  }

  // Debug helpers for the picker log: where the message lives (thread panel
  // vs main chat matters for reaction/add 40000s), its data-* attrs, its pills.
  function messageDataAttrs(message) {
    try {
      const names = message?.getAttributeNames?.() ?? [];
      return Object.fromEntries(names.filter((name) => name.startsWith('data-')).map((name) => [name, message.getAttribute(name)]));
    } catch {
      return {};
    }
  }

  function messageContext(message) {
    const chain = [];
    let node = message;
    for (let i = 0; node && i < 8; i++) {
      const cls = typeof node.className === 'string' ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.') : '';
      chain.push(cls || String(node.tagName ?? '?'));
      node = node.parentElement ?? null;
    }
    let thread = '';
    try {
      const el = message?.closest?.('[class*="thread" i]');
      if (el) thread = typeof el.className === 'string' ? el.className.trim().slice(0, 100) : String(el.tagName ?? '');
    } catch {
      // ignore - logging only
    }
    return `thread=${thread ? `"${thread}"` : 'no'} chain=${chain.join(' < ')}`;
  }

  function existingPillEmojis(message) {
    try {
      return reactionElements(message).map((el) => extractEmojiFromElement(el)).filter(Boolean).join(',');
    } catch {
      return '';
    }
  }

  // Chat/thread ids are not always on the message itself (thread panel may
  // carry them on ancestors or in the URL) - collect every "@"-shaped
  // candidate above the message so a 40000 can be retried with the right chat.
  function collectChatCandidates(message, currentChatId) {
    const found = [];
    const seen = new Set([currentChatId]);
    const consider = (value, source, el) => {
      if (typeof value !== 'string' || seen.has(value) || !/^[^\s@]+@[^\s@]+$/.test(value)) return;
      seen.add(value);
      found.push({ value, source, el });
    };
    let node = message;
    for (let depth = 0; node && depth < 10; depth++) {
      try {
        for (const name of node.getAttributeNames?.() ?? []) {
          if (name === 'data-from') continue;
          consider(node.getAttribute(name), `${name}@${depth}`, node);
        }
      } catch {
        // ignore - logging/retry only
      }
      node = node.parentElement ?? null;
    }
    try {
      const fromUrl = decodeURIComponent(location.href ?? '').match(/[\w.+-]+@[\w.-]+/)?.[0];
      if (fromUrl) consider(fromUrl, 'url');
    } catch {
      // ignore
    }
    return found;
  }

  function ancestorChatAttrs(message) {
    const parts = [];
    let node = message;
    for (let depth = 0; node && depth < 6; depth++) {
      const attrs = {};
      try {
        for (const name of node.getAttributeNames?.() ?? []) {
          if (!/chat|thread/i.test(name)) continue;
          const value = node.getAttribute(name);
          if (value) attrs[name] = value.slice(0, 80);
        }
      } catch {
        // ignore - logging only
      }
      const cls = typeof node.className === 'string' ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
      parts.push(`${cls || String(node.tagName ?? '?')}${Object.keys(attrs).length ? `{${JSON.stringify(attrs)}}` : ''}`);
      node = node.parentElement ?? null;
    }
    return parts.join(' < ');
  }

  function summarizeResults(results) {
    try {
      const mine = extractMyReaction(results);
      if (mine) return `mine=${mine}`;
      const text = JSON.stringify(results ?? null);
      return text ? text.slice(0, 240) : 'empty';
    } catch {
      return 'unserializable';
    }
  }

  function hasAccentHighlight(el) {
    try {
      const bg = getComputedStyle(el).backgroundColor;
      const m = bg?.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)/);
      if (!m) return false;
      const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4]);
      if (a <= 0.08) return false;
      const r = Number(m[1]);
      const g = Number(m[2]);
      const b = Number(m[3]);
      // VK Workspace highlights the user's own reaction pill with a blue tint.
      return b - r >= 18 && b >= g;
    } catch {
      return false;
    }
  }

  function findMyActiveReaction(message) {
    for (const el of reactionElements(message)) {
      const cls = typeof el.className === 'string' ? el.className : '';
      const marked = ACTIVE_REACTION_RE.test(cls)
        || el.getAttribute?.('aria-pressed') === 'true'
        || el.getAttribute?.('data-mine') === 'true'
        || el.getAttribute?.('data-selected') === 'true'
        || hasAccentHighlight(el);
      if (!marked) continue;
      const glyph = extractEmojiFromElement(el);
      if (glyph) return glyph;
    }
    return null;
  }

  function getActiveReaction(message, messageId, chatId) {
    const key = `${chatId}:${messageId}`;
    const fromDom = findMyActiveReaction(message);
    if (fromDom) {
      rememberReaction(key, fromDom);
      return fromDom;
    }
    const remembered = myReactions.get(key);
    if (remembered) {
      // Clear stale memory if the message shows reaction pills without our remembered emoji.
      const els = reactionElements(message);
      if (els.length && !els.some((el) => elementHasEmoji(el, remembered.norm))) {
        myReactions.delete(key);
        return null;
      }
      return remembered.emoji;
    }
    return null;
  }

  function sendProxyMessage(msg) {
    return new Promise((resolve) => {
      try {
        const res = api.runtime.sendMessage(msg, (reply) => {
          if (api.runtime.lastError) resolve({ ok: false, error: api.runtime.lastError.message });
          else resolve(reply ?? { ok: false, error: 'No response' });
        });
        if (res && typeof res.then === 'function') {
          res.then((reply) => resolve(reply ?? { ok: false }), (err) => resolve({ ok: false, error: err?.message }));
        }
      } catch (err) {
        resolve({ ok: false, error: err?.message });
      }
    });
  }

  function extractMyReaction(node, depth = 0) {
    if (!node || depth > 5) return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = extractMyReaction(item, depth + 1);
        if (found) return found;
      }
      return null;
    }
    if (typeof node !== 'object') return null;
    if (typeof node.myReaction === 'string' && node.myReaction.trim()) return node.myReaction.trim();
    if (typeof node.my_reaction === 'string' && node.my_reaction.trim()) return node.my_reaction.trim();
    if ((node.my === true || node.isMine === true || node.own === true || node.selected === true)) {
      const glyph = node.reaction ?? node.emoji;
      if (typeof glyph === 'string' && glyph.trim()) return glyph.trim();
    }
    for (const key of ['reactions', 'messages', 'items', 'list', 'data']) {
      if (node[key]) {
        const found = extractMyReaction(node[key], depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  async function rapiCall(method, rawMsgField, extraParams, { signal } = {}) {
    const { url: baseUrl, version } = resolveRapi();
    const endpoint = `${baseUrl}/api/v${version}/rapi/${method}`;
    // Keep numeric message IDs as raw JSON text to avoid rounding 64-bit IDs.
    const envelope = JSON.stringify({ reqId: crypto.randomUUID(), aimsid });
    const params = JSON.stringify(extraParams);
    const body = `${envelope.slice(0, -1)},"params":{${rawMsgField},${params.slice(1)}}`;
    void store.log('info', 'rapi', `${method} req ${rawMsgField} ${params.slice(0, 300)}`);
    const started = Date.now();
    const reqSignal = signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
      : (signal ?? AbortSignal.timeout(12000));
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/plain' },
        signal: reqSignal,
        body,
      });
      const data = await res.json().catch(() => null);
      const code = data?.status?.code;
      const statusMessage = typeof data?.status?.message === 'string' ? data.status.message : '';
      const ok = res.ok && String(code) === '20000';
      if (res.status === 401 || String(code) === '40100' || String(code) === '40300') aimsid = null;
      const ms = Date.now() - started;
      void store.log(ok ? 'ok' : 'err', 'rapi', `${method} -> HTTP ${res.status} code=${code ?? 'none'}${statusMessage ? ` msg="${statusMessage.slice(0, 120)}"` : ''} results=${summarizeResults(data?.results)} (${ms}ms) [${baseUrl}]`);
      return { ok, resOk: res.ok, httpStatus: res.status, code: code ?? null, message: statusMessage || null, results: data?.results ?? null };
    } catch (directError) {
      if (signal?.aborted || directError?.name === 'AbortError') throw directError;
      if (directError?.name === 'TimeoutError') {
        void store.log('err', 'rapi', `${method} timed out [${baseUrl}]`);
        throw directError;
      }
      // Fallback through background worker in case page CSP blocks cross-origin RAPI fetch.
      const proxied = await sendProxyMessage({ type: 'rapi:proxy', url: endpoint, body });
      if (signal?.aborted) return { ok: false, resOk: false, httpStatus: 0, code: null, message: null, results: null };
      const ms = Date.now() - started;
      if (proxied?.timeout) {
        const err = new Error('Timeout');
        err.name = 'TimeoutError';
        void store.log('err', 'rapi', `${method} proxy timed out [${baseUrl}]`);
        throw err;
      }
      if (proxied && (proxied.httpStatus || proxied.code !== undefined)) {
        if (proxied.httpStatus === 401 || String(proxied.code) === '40100' || String(proxied.code) === '40300') aimsid = null;
        void store.log(proxied.ok ? 'ok' : 'err', 'rapi', `${method} (proxy) -> HTTP ${proxied.httpStatus} code=${proxied.code ?? 'none'}${proxied.message ? ` msg="${String(proxied.message).slice(0, 120)}"` : ''} results=${summarizeResults(proxied.results)} (${ms}ms) [${baseUrl}]`);
        return proxied;
      }
      void store.log('err', 'rapi', `${method} failed: ${directError?.message || proxied?.error || 'network error'} [${baseUrl}]`);
      throw directError;
    }
  }

  async function fetchMyReaction(messageId, chatId, signal) {
    if (!aimsid) {
      aimsid = getAimsid();
      if (!aimsid) return { known: false, emoji: null };
    }
    try {
      let res = await rapiCall('reaction/get', `"msgIds":[${messageId}]`, { chatId }, { signal });
      if (!res.ok && String(res.code) === '40000' && !signal?.aborted) {
        res = await rapiCall('reaction/get', `"msgId":${messageId}`, { chatId }, { signal });
      }
      if (signal?.aborted || !res.ok) return { known: false, emoji: null };
      const mine = extractMyReaction(res.results);
      const key = `${chatId}:${messageId}`;
      if (mine) rememberReaction(key, mine);
      else myReactions.delete(key);
      return { known: true, emoji: mine };
    } catch {
      return { known: false, emoji: null };
    }
  }

  function extractPalette(results) {
    const list = results?.reactions;
    if (!Array.isArray(list) || !list.length) return null;
    const emojis = (list[0]?.reactions ?? []).map((item) => item?.reaction).filter((s) => typeof s === 'string' && s.trim());
    return emojis.length ? emojis : null;
  }

  async function fetchReactionState(messageId, chatId, signal) {
    if (!aimsid) {
      aimsid = getAimsid();
      if (!aimsid) return { known: false, emoji: null, palette: null };
    }
    try {
      let res = await rapiCall('reaction/get', `"msgIds":[${messageId}]`, { chatId }, { signal });
      if (!res.ok && String(res.code) === '40000' && !signal?.aborted) {
        res = await rapiCall('reaction/get', `"msgId":${messageId}`, { chatId }, { signal });
      }
      if (signal?.aborted || !res.ok) return { known: false, emoji: null, palette: null };
      return { known: true, emoji: extractMyReaction(res.results), palette: extractPalette(res.results) };
    } catch {
      return { known: false, emoji: null, palette: null };
    }
  }

  // reaction/get returns the message's stored palette (reactions with
  // counters, zeroes included) only for the chat that really contains the
  // message. Thread messages report the parent chat in data-parent-chat-sn,
  // so validate candidates by that palette record and cache the winner.
  const resolvedChats = new Map();
  // Thread dialog element -> chat that really contains its messages,
  // learned from palette records / successful catalog adds. Keyed by the
  // dialog element (not the parent chat SN): one parent chat has many
  // threads, each with its own chat. WeakMap so closed dialogs drop out.
  const chatRoutes = new WeakMap();
  // Per resolved chat: which submitted-palette form the server accepted
  // ('superset' | 'exact'), learned from reaction/add outcomes.
  const paletteModes = new Map();
  function rememberPaletteMode(chatId, mode) {
    paletteModes.set(chatId, mode);
    while (paletteModes.size > 100) paletteModes.delete(paletteModes.keys().next().value);
  }
  function resolveChat(messageId, chatId, candidates, signal) {
    const cacheKey = `${chatId}:${messageId}`;
    const cached = resolvedChats.get(cacheKey);
    if (cached) return cached;
    const work = (async () => {
      const first = await fetchReactionState(messageId, chatId, signal);
      if (!signal?.aborted && first.palette?.length) return { chatId, palette: first.palette, mine: first.emoji };
      const routedCand = (candidates ?? []).find((c) => c.el && chatRoutes.has(c.el));
      const ordered = [];
      if (routedCand) ordered.push(routedCand);
      for (const cand of (candidates ?? []).slice(0, 3)) {
        if (cand.value !== chatId && !ordered.some((c) => c.value === cand.value)) ordered.push(cand);
      }
      for (const cand of ordered) {
        if (signal?.aborted) break;
        const state = await fetchReactionState(messageId, cand.value, signal);
        if (state.palette?.length) {
          if (cand.el && typeof cand.el === 'object') chatRoutes.set(cand.el, cand.value);
          return { chatId: cand.value, palette: state.palette, mine: state.emoji };
        }
        // Known route for this dialog with no palette record yet (fresh
        // thread message): trust the route over the parent chat.
        if (cand === routedCand) return { chatId: cand.value, palette: null, mine: state.emoji };
      }
      return { chatId, palette: null, mine: first.emoji };
    })();
    const tracked = work.then((resolved) => {
      if (signal?.aborted) resolvedChats.delete(cacheKey);
      else {
        resolvedChats.set(cacheKey, resolved);
        while (resolvedChats.size > 100) resolvedChats.delete(resolvedChats.keys().next().value);
      }
      return resolved;
    });
    resolvedChats.set(cacheKey, tracked);
    return tracked;
  }

  async function removeReaction(messageId, chatId, reaction) {
    const first = await rapiCall('reaction/remove', `"msgId":${messageId}`, { chatId });
    if (first.ok || String(first.code) !== '40000') return first;
    return rapiCall('reaction/remove', `"msgId":${messageId}`, { chatId, reaction });
  }

  // Return an explanatory error string on failure, null when added, or { removed: true } when toggled off.
  async function setReaction(message, messageId, chatId, reaction, reactions) {
    if (!message.isConnected || message.getAttribute('data-arch-id') !== messageId ||
      message.getAttribute('data-parent-chat-sn') !== chatId) {
      return 'The message changed. Reopen its reaction picker and try again.';
    }
    if (!aimsid) {
      aimsid = getAimsid();
      if (!aimsid) {
        void store.log('err', 'rapi', 'Session aimsid not found in cookies or storage.');
        return 'Your VK Teams session could not be found. Sign in again and retry.';
      }
    }
    if (typeof reaction !== 'string' || !reaction) return 'Choose an emoji from the catalog.';
    // Payload is the full catalog ordered preset-first; preset is its head.
    const catalog = [...new Set(Array.isArray(reactions) ? reactions : [])];
    const preset = catalog.slice(0, NATIVE_SLOTS);
    const chatCandidates = collectChatCandidates(message, chatId);
    const resolved = await resolveChat(messageId, chatId, chatCandidates);
    const effectiveChatId = resolved.chatId;
    const norm = stripVariation(reaction);
    const storedMatch = resolved.palette?.find((item) => stripVariation(item) === norm) ?? null;
    const sendReaction = storedMatch ?? reaction;
    // The server validates the submitted palette against the stored one
    // (reaction/get returns it, zero counters included). Default: send a
    // superset - stored ∪ picked ∪ preset (no truncation); with no stored
    // palette found, preset ∪ picked. If a probe below learns this chat
    // requires the exact stored palette, send that instead.
    const learnedMode = paletteModes.get(effectiveChatId);
    const palette = learnedMode === 'catalog' && catalog.length
      ? catalog
      : learnedMode === 'exact'
        ? [...(resolved.palette ?? preset)]
        : [...new Set([...(resolved.palette ?? preset), sendReaction, ...preset])];

    const key = `${effectiveChatId}:${messageId}`;
    const activeEmoji = getActiveReaction(message, messageId, effectiveChatId) ?? resolved.mine;
    void store.log('info', 'picker', `setReaction msg=${messageId} chat=${chatId} resolvedChat=${effectiveChatId} emoji=${reaction} palette=[${palette.join(',')}] storedPalette=[${(resolved.palette ?? []).join(',')}] active=${activeEmoji ?? 'none'} pills=[${existingPillEmojis(message)}] chatCandidates=[${chatCandidates.map((c) => `${c.value}(${c.source})`).join(',')}] ${messageContext(message)} attrs=${JSON.stringify(messageDataAttrs(message))} ancChat=${ancestorChatAttrs(message)} url=${(location.href ?? '').slice(0, 160)}`);
    try {
      if (activeEmoji && stripVariation(activeEmoji) === norm) {
        const rem = await removeReaction(messageId, effectiveChatId, reaction);
        void store.log(rem.ok ? 'ok' : 'err', 'rapi', `reaction/remove (toggle) -> code=${rem.code ?? 'none'} msg="${rem.message ?? ''}"`);
        if (rem.ok) {
          myReactions.delete(key);
          return { removed: true };
        }
        // Reaction may have been removed via VK Teams' built-in UI; fall through to add.
        myReactions.delete(key);
      }

      // One add-attempt shape for the primary send and every probe: log the
      // probe label, verify 50000s via reaction/get on the attempted chat
      // (self-hosted servers sometimes apply but answer 50000; nordby treats
      // 50000 as success, we confirm when get can answer), and remember the
      // winning palette mode - plus the chat route for catalog wins.
      let lastRes = null;
      const attempt = async (addChat, paletteToSend, modeOnSuccess, label) => {
        const res = await rapiCall('reaction/add', `"msgId":${messageId}`, { chatId: addChat, reactions: paletteToSend, reaction: sendReaction });
        lastRes = res;
        if (label) void store.log(res.ok ? 'ok' : 'err', 'rapi', `reaction/add probe ${label} -> code=${res.code ?? 'none'} msg="${res.message ?? ''}" emoji=${sendReaction} chat=${addChat} palette=[${paletteToSend.join(',')}]`);
        let applied = res.ok;
        if (!applied && String(res.code) === '50000') {
          const check = await fetchMyReaction(messageId, addChat);
          void store.log('info', 'rapi', `reaction/add ${label ? `probe ${label} ` : ''}50000 verify: known=${check.known} mine=${check.emoji ?? 'none'} emoji=${sendReaction}`);
          applied = !check.known || (check.emoji && stripVariation(check.emoji) === norm);
        }
        if (!applied) return false;
        if (modeOnSuccess === 'catalog') {
          // Catalog acceptance is per containing chat - never generalize it
          // to the parent chat it was probed from.
          rememberPaletteMode(addChat, 'catalog');
          const winCand = chatCandidates.find((c) => c.value === addChat);
          if (winCand?.el && typeof winCand.el === 'object') chatRoutes.set(winCand.el, addChat);
        } else {
          rememberPaletteMode(effectiveChatId, modeOnSuccess);
        }
        if (!resolved.palette?.length) resolvedChats.delete(`${chatId}:${messageId}`);
        rememberReaction(key, sendReaction);
        return true;
      };

      const primaryMode = learnedMode === 'catalog' && catalog.length ? 'catalog' : learnedMode === 'exact' ? 'exact' : 'superset';
      if (await attempt(effectiveChatId, palette, primaryMode, null)) return null;
      const add = lastRes;

      // Probes on 40000/50000, deduped by chat+palette: exact palettes on
      // the resolved chat; catalog palettes only when no stored palette
      // record exists (with a record, catalog answered 50000/unapplied on
      // a self-hosted v139 server; without one, catalog in the thread chat applied).
      if (String(add.code) === '40000' || String(add.code) === '50000') {
        const probes = [];
        if (resolved.palette?.length) probes.push({ label: 'stored-exact', chat: effectiveChatId, palette: resolved.palette, mode: 'exact' });
        probes.push({ label: 'preset-exact', chat: effectiveChatId, palette: preset, mode: 'exact' });
        if (!resolved.palette?.length && catalog.length > preset.length) {
          probes.push({ label: 'catalog', chat: effectiveChatId, palette: catalog, mode: 'catalog' });
          for (const cand of chatCandidates.slice(0, 3)) probes.push({ label: `catalog@${cand.value}`, chat: cand.value, palette: catalog, mode: 'catalog' });
        }
        const seenProbes = new Set([`${effectiveChatId}:${palette.join(',')}`]);
        for (const probe of probes) {
          const probeKey = `${probe.chat}:${probe.palette.join(',')}`;
          if (!probe.palette.length || seenProbes.has(probeKey)) continue;
          seenProbes.add(probeKey);
          if (await attempt(probe.chat, probe.palette, probe.mode, probe.label)) return null;
        }
      }

      if (String(add.code) === '40000' && hasReactionOnMessage(message, reaction)) {
        const rem = await removeReaction(messageId, effectiveChatId, reaction);
        void store.log(rem.ok ? 'ok' : 'err', 'rapi', `reaction/remove (40000 fallback) -> code=${rem.code ?? 'none'} msg="${rem.message ?? ''}" emoji=${reaction}`);
        if (rem.ok) {
          myReactions.delete(key);
          return { removed: true };
        }
      }

      void store.log('err', 'rapi', `reaction/add failed msg=${messageId} chat=${chatId} resolvedChat=${effectiveChatId} emoji=${reaction} palette=[${palette.join(',')}] storedPalette=[${(resolved.palette ?? []).join(',')}] code=${add.code ?? 'none'} msg="${add.message ?? ''}"`);
      const detail = !add.resOk ? `HTTP ${add.httpStatus}` : add.code ?? 'unexpected response';
      const outsideStored = resolved.palette?.length && !storedMatch;
      return `VK Teams didn’t confirm ${reaction} (${detail}).${outsideStored ? ` Only reactions from this message’s set are accepted: ${resolved.palette.join(' ')}.` : ' If this message already has reactions, try its built-in reaction picker.'}`;
    } catch (error) {
      return error?.name === 'TimeoutError'
        ? 'VK Teams didn’t respond in time. Check the message before trying again.'
        : 'Couldn’t reach VK Teams API. Check your server URL in extension settings.';
    }
  }

  function addButton(menu) {
    if (!menu.closest(MESSAGE_SELECTOR) || menu.querySelector(':scope > .vk-custom-emoji-btn')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vk-custom-emoji-btn';
    btn.title = 'Browse emoji reactions';
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    // Outline smiley, stroke = currentColor so it follows VK Workspace's toolbar tint in light and dark themes.
    btn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M6.75 11.75c.8 1.2 1.9 1.75 3.25 1.75s2.45-.55 3.25-1.75"/><circle cx="7.5" cy="8" r=".6" fill="currentColor"/><circle cx="12.5" cy="8" r=".6" fill="currentColor"/></svg>';
    btn.style.cssText = 'cursor:pointer;display:flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;background:transparent;color:#818c99;border-radius:6px;transition:color .12s,background-color .12s';
    btn.onmouseenter = () => { btn.style.color = '#0077ff'; btn.style.backgroundColor = 'rgba(0,119,255,.12)'; };
    btn.onmouseleave = () => { btn.style.color = '#818c99'; btn.style.backgroundColor = 'transparent'; };
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Read IDs on click: the chat can reuse message nodes as you scroll.
      const message = menu.closest(MESSAGE_SELECTOR);
      const messageId = message?.getAttribute('data-arch-id') ?? '';
      const chatId = message?.getAttribute('data-parent-chat-sn');
      if (!/^(?:0|[1-9]\d*)$/.test(messageId) || !chatId) {
        void store.log('err', 'picker', `Missing message identifiers (msgId=${messageId || 'none'}, chatId=${chatId || 'none'}) ${messageContext(message)} attrs=${JSON.stringify(messageDataAttrs(message))}`);
        picker.toggle(btn, async () => 'Could not identify this message. Try scrolling or reopening.');
        return;
      }
      void store.log('info', 'picker', `open msg=${messageId} chat=${chatId} pills=[${existingPillEmojis(message)}] ${messageContext(message)} attrs=${JSON.stringify(messageDataAttrs(message))} ancChat=${ancestorChatAttrs(message)} url=${(location.href ?? '').slice(0, 160)}`);
      const activeReaction = getActiveReaction(message, messageId, chatId);
      const controller = new AbortController();
      const handle = picker.toggle(
        btn,
        (emoji, preset) => setReaction(message, messageId, chatId, emoji, preset),
        { activeReaction, onClose: () => controller.abort() },
      );
      if (handle?.setActiveReaction) {
        void resolveChat(messageId, chatId, collectChatCandidates(message, chatId), controller.signal).then((resolved) => {
          if (!controller.signal.aborted && (resolved.mine || resolved.palette)) handle.setActiveReaction(resolved.mine);
        });
      }
    }, true);
    menu.appendChild(btn);
  }

  void store.log('info', 'load', `content ready at ${location.origin}`);
  document.querySelectorAll(MENU_SELECTOR).forEach(addButton);
  new MutationObserver((mutations) => {
    let menus = null;
    for (const { target, addedNodes } of mutations) {
      if (target.nodeType === Node.ELEMENT_NODE) {
        if (target.classList?.contains('vk-custom-emoji-picker')) continue;
        if (target.matches(MENU_SELECTOR)) (menus ??= new Set()).add(target);
      }
      for (const node of addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE || !node.isConnected) continue;
        if (node.classList?.contains('vk-custom-emoji-picker')) continue;
        if (node.matches(MENU_SELECTOR)) (menus ??= new Set()).add(node);
        else if (node.firstElementChild) {
          for (const menu of node.querySelectorAll(MENU_SELECTOR)) (menus ??= new Set()).add(menu);
        }
      }
    }
    if (menus) {
      for (const menu of menus) if (menu.isConnected) addButton(menu);
    }
  }).observe(document.body, { childList: true, subtree: true });
})();
