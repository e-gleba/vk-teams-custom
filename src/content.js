// VK Teams Custom Emoji — universal content script for any configured VK Teams / VK Workspace server.
(() => {
  'use strict';

  if (globalThis.__VK_TEAMS_CUSTOM_LOADED) return;
  globalThis.__VK_TEAMS_CUSTOM_LOADED = true;

  const api = globalThis.browser ?? globalThis.chrome;
  const store = globalThis.VK_TEAMS_REACTIONS;
  const picker = globalThis.VK_TEAMS_CHAT_PICKER;

  const INSTANCES_KEY = 'vkTeamsInstances';
  const MESSAGE_SELECTOR = '.imMessage, .im-message';
  const MENU_SELECTOR = '.im-quick-menu-block';
  const ACTIVE_REACTION_RE = /(?:^|[-_\s])(?:my|own|active|selected|checked|self|pressed)(?:$|[-_\s])/i;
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

  function findMyActiveReaction(message) {
    for (const el of reactionElements(message)) {
      const cls = typeof el.className === 'string' ? el.className : '';
      if (!ACTIVE_REACTION_RE.test(cls) && el.getAttribute?.('aria-pressed') !== 'true') continue;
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

  async function rapiCall(method, messageId, extraParams) {
    const { url: baseUrl, version } = resolveRapi();
    const endpoint = `${baseUrl}/api/v${version}/rapi/${method}`;
    // Keep the numeric message ID as text to avoid rounding large IDs before serialization.
    const envelope = JSON.stringify({ reqId: crypto.randomUUID(), aimsid });
    const params = JSON.stringify(extraParams);
    const body = `${envelope.slice(0, -1)},"params":{"msgId":${messageId},${params.slice(1)}}`;
    const started = Date.now();
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/plain' },
        signal: AbortSignal.timeout(12000),
        body,
      });
      const data = await res.json().catch(() => null);
      const code = data?.status?.code;
      const ok = res.ok && String(code) === '20000';
      const ms = Date.now() - started;
      void store.log(ok ? 'ok' : 'err', 'rapi', `${method} -> HTTP ${res.status} code=${code ?? 'none'} (${ms}ms) [${baseUrl}]`);
      return { ok, resOk: res.ok, httpStatus: res.status, code: code ?? null };
    } catch (directError) {
      if (directError?.name === 'TimeoutError') {
        void store.log('err', 'rapi', `${method} timed out [${baseUrl}]`);
        throw directError;
      }
      // Fallback through background worker in case page CSP blocks cross-origin RAPI fetch.
      const proxied = await sendProxyMessage({ type: 'rapi:proxy', url: endpoint, body });
      const ms = Date.now() - started;
      if (proxied?.timeout) {
        const err = new Error('Timeout');
        err.name = 'TimeoutError';
        void store.log('err', 'rapi', `${method} proxy timed out [${baseUrl}]`);
        throw err;
      }
      if (proxied && (proxied.httpStatus || proxied.code !== undefined)) {
        void store.log(proxied.ok ? 'ok' : 'err', 'rapi', `${method} (proxy) -> HTTP ${proxied.httpStatus} code=${proxied.code ?? 'none'} (${ms}ms) [${baseUrl}]`);
        return proxied;
      }
      void store.log('err', 'rapi', `${method} failed: ${directError?.message || proxied?.error || 'network error'} [${baseUrl}]`);
      throw directError;
    }
  }

  async function removeReaction(messageId, chatId, reaction) {
    const first = await rapiCall('reaction/remove', messageId, { chatId });
    if (first.ok || String(first.code) !== '40000') return first;
    return rapiCall('reaction/remove', messageId, { chatId, reaction });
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
    if (!reactions.includes(reaction)) return 'Choose an emoji from the catalog.';

    const key = `${chatId}:${messageId}`;
    const norm = stripVariation(reaction);
    const activeEmoji = getActiveReaction(message, messageId, chatId);
    try {
      if (activeEmoji && stripVariation(activeEmoji) === norm) {
        const rem = await removeReaction(messageId, chatId, reaction);
        if (rem.ok) {
          myReactions.delete(key);
          return { removed: true };
        }
        // Reaction may have been removed via VK Teams' built-in UI; fall through to add.
        myReactions.delete(key);
      }

      const add = await rapiCall('reaction/add', messageId, { chatId, reactions, reaction });
      if (add.ok) {
        rememberReaction(key, reaction);
        return null;
      }

      if (String(add.code) === '40000' && hasReactionOnMessage(message, reaction)) {
        const rem = await removeReaction(messageId, chatId, reaction);
        if (rem.ok) {
          myReactions.delete(key);
          return { removed: true };
        }
      }

      const detail = !add.resOk ? `HTTP ${add.httpStatus}` : add.code ?? 'unexpected response';
      return `VK Teams didn’t confirm ${reaction} (${detail}). If this message already has reactions, try its built-in reaction picker.`;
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
        void store.log('err', 'picker', `Missing message identifiers (msgId=${messageId || 'none'}, chatId=${chatId || 'none'})`);
        picker.toggle(btn, async () => 'Could not identify this message. Try scrolling or reopening.');
        return;
      }
      const activeReaction = getActiveReaction(message, messageId, chatId);
      picker.toggle(
        btn,
        (emoji, preset) => setReaction(message, messageId, chatId, emoji, preset),
        { activeReaction },
      );
    }, true);
    menu.appendChild(btn);
  }

  document.querySelectorAll(MENU_SELECTOR).forEach(addButton);
  new MutationObserver((mutations) => {
    const menus = new Set();
    for (const { target, addedNodes } of mutations) {
      if (target.nodeType === Node.ELEMENT_NODE && target.matches(MENU_SELECTOR)) menus.add(target);
      for (const node of addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE || !node.isConnected) continue;
        if (node.matches(MENU_SELECTOR)) menus.add(node);
        for (const menu of node.querySelectorAll(MENU_SELECTOR)) menus.add(menu);
      }
    }
    for (const menu of menus) if (menu.isConnected) addButton(menu);
  }).observe(document.body, { childList: true, subtree: true });
})();
