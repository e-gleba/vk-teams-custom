// Cross-browser background worker (Chrome MV3 service worker & Firefox MV3 event page).
// Handles:
// 1. Dynamic content script registration for user-configured VK Teams / VK Workspace servers
// 2. First-install onboarding page (setup.html)
// 3. Automatic cached Unicode CLDR emoji search keywords (EN + RU) & future Unicode additions
// 4. Optional RAPI fetch proxy fallback when a page CSP restricts direct cross-origin fetches
(() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;
  const CACHE_KEY = 'emojiKeywordsCache';
  const INSTANCES_KEY = 'vkTeamsInstances';
  const LOG_KEY = 'debugLog';
  const DEBUG_KEY = 'debugLogging';
  const SCRIPT_ID = 'vk-teams-custom-content';
  const TAP_SCRIPT_ID = 'vk-teams-custom-tap';
  const CONTENT_SCRIPTS = ['reactions.js', 'rapi.js', 'emoji-data.js', 'emoji-browser.js', 'chat-picker.js', 'quick-switcher.js', 'content.js'];
  const TAP_SCRIPTS = ['page-tap.js'];
  const BUNDLED_UNICODE_VERSION = 18;
  const TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const LOG_LIMIT = 80;
  const CDNS = [
    'https://cdn.jsdelivr.net/npm/emojibase-data',
    'https://unpkg.com/emojibase-data',
  ];
  const GROUP_NAMES = [
    'Smileys & Emotion',
    'People & Body',
    'Component',
    'Animals & Nature',
    'Food & Drink',
    'Travel & Places',
    'Activities',
    'Objects',
    'Symbols',
    'Flags',
  ];

  const stripVariation = (emoji) => emoji.replace(/\uFE0F/g, '');
  const VK_TITLE_RE = /\b(?:vk\s*teams|vk\s*work\s*space|myteam)\b/i;
  const VK_HOST_RE = /(?:^|\.)(?:webim|vkteams|vk-teams|myteam)\.|myteam\.mail\.ru/i;
  const IGNORED_TITLE_HOSTS = /(?:^|\.)(?:github\.com|gitlab\.com|bitbucket\.org|addons\.mozilla\.org|chromewebstore\.google\.com|google\.\w+|yandex\.\w+|youtube\.com|stackoverflow\.com)$/i;
  let inFlight = null;

  function looksLikeVkTeams(url, title = '') {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
    try {
      const { hostname } = new URL(url);
      if (VK_HOST_RE.test(hostname)) return true;
      if (IGNORED_TITLE_HOSTS.test(hostname)) return false;
      return VK_TITLE_RE.test(title || '');
    } catch {
      return false;
    }
  }

  async function updateActionBadges() {
    if (!api.action?.setBadgeText) return;
    const instances = await readInstances().catch(() => []);
    const connected = new Set(instances.map((i) => i?.origin).filter(Boolean));
    try {
      // Global badge gently reminds user until at least one server is connected.
      await api.action.setBadgeText({ text: connected.size ? '' : '!' });
      await api.action.setBadgeBackgroundColor?.({ color: '#0077ff' });
      await api.action.setTitle?.({
        title: connected.size
          ? 'VK Teams Custom Emoji'
          : 'VK Teams Custom Emoji — Click to connect your VK Teams server',
      });
    } catch {
      // ignore badge API differences
    }
    if (!api.tabs?.query) return;
    try {
      const tabs = await api.tabs.query({});
      for (const tab of tabs) {
        if (typeof tab.id !== 'number') continue;
        await updateTabBadge(tab, connected);
      }
    } catch {
      // ignore
    }
  }

  async function updateTabBadge(tab, connectedSet) {
    if (!api.action?.setBadgeText || typeof tab?.id !== 'number') return;
    let connected = connectedSet;
    if (!connected) {
      const instances = await readInstances().catch(() => []);
      connected = new Set(instances.map((i) => i?.origin).filter(Boolean));
    }
    let origin = null;
    try {
      if (tab.url && /^https?:\/\//i.test(tab.url)) origin = new URL(tab.url).origin;
    } catch {
      origin = null;
    }
    const suggest = Boolean(origin && !connected.has(origin) && looksLikeVkTeams(tab.url, tab.title));
    try {
      if (suggest) {
        await api.action.setBadgeText({ tabId: tab.id, text: '+' });
        await api.action.setBadgeBackgroundColor?.({ tabId: tab.id, color: '#0077ff' });
        await api.action.setTitle?.({ tabId: tab.id, title: 'VK Teams detected — click to enable Custom Emoji' });
      } else {
        await api.action.setBadgeText({ tabId: tab.id, text: connected.size ? '' : '!' });
        await api.action.setTitle?.({
          tabId: tab.id,
          title: connected.size
            ? 'VK Teams Custom Emoji'
            : 'VK Teams Custom Emoji — Click to connect your VK Teams server',
        });
      }
    } catch {
      // tab may have closed
    }
  }

  async function appendLog(level, scope, msg) {
    try {
      const stored = await api.storage.local.get([LOG_KEY, DEBUG_KEY]);
      if (stored?.[DEBUG_KEY] !== true) return;
      const list = Array.isArray(stored?.[LOG_KEY]) ? stored[LOG_KEY] : [];
      const next = [...list, { ts: Date.now(), level, scope, msg: String(msg) }].slice(-LOG_LIMIT);
      await api.storage.local.set({ [LOG_KEY]: next });
    } catch {
      // ignore log persistence failure
    }
  }

  async function readInstances() {
    const stored = await api.storage.local.get(INSTANCES_KEY);
    return Array.isArray(stored?.[INSTANCES_KEY]) ? stored[INSTANCES_KEY] : [];
  }

  async function hasOriginPermission(origin) {
    try {
      return await api.permissions.contains({ origins: [`${origin}/*`] });
    } catch {
      return false;
    }
  }

  // Register dynamic content scripts for every configured VK Teams origin that has granted host permission.
  async function syncContentScripts({ injectOpenTabs = false } = {}) {
    const instances = await readInstances().catch(() => []);
    const grantedMatches = [];
    for (const item of instances) {
      if (!item?.origin) continue;
      if (await hasOriginPermission(item.origin)) grantedMatches.push(`${item.origin}/*`);
    }
    try {
      const existing = await api.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID, TAP_SCRIPT_ID] }).catch(() => []);
      if (existing.length) {
        await api.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) });
      }
      if (grantedMatches.length) {
        await api.scripting.registerContentScripts([{
          id: SCRIPT_ID,
          matches: grantedMatches,
          js: CONTENT_SCRIPTS,
          runAt: 'document_idle',
          persistAcrossSessions: true,
        }]);
        await api.scripting.registerContentScripts([{
          id: TAP_SCRIPT_ID,
          matches: grantedMatches,
          js: TAP_SCRIPTS,
          runAt: 'document_start',
          world: 'MAIN',
          persistAcrossSessions: true,
        }]).catch(() => {});
      }
    } catch (err) {
      await appendLog('err', 'setup', `Script registration error: ${err?.message || err}`);
      return { ok: false, error: err?.message || 'Could not register content scripts.' };
    }

    if (injectOpenTabs && grantedMatches.length && api.tabs?.query) {
      try {
        const tabs = await api.tabs.query({ url: grantedMatches });
        for (const tab of tabs) {
          if (typeof tab.id !== 'number') continue;
          await api.scripting.executeScript({ target: { tabId: tab.id }, files: TAP_SCRIPTS, world: 'MAIN' }).catch(() => {});
          await api.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT_SCRIPTS }).catch(() => {});
        }
      } catch {
        // tabs.query may fail if no matching tabs are open
      }
    }
    await updateActionBadges();
    return { ok: true, registered: grantedMatches.length };
  }

  async function fetchJson(suffix, { bypassHttpCache = false, timeoutMs = 15000 } = {}) {
    let lastError;
    for (const base of CDNS) {
      try {
        const res = await fetch(`${base}${suffix}`, {
          cache: bypassHttpCache ? 'no-cache' : 'default',
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError ?? new Error('Unable to reach emoji data CDN');
  }

  function buildLocaleTable(items, includeLabel) {
    const table = {};
    let count = 0;
    for (const item of Array.isArray(items) ? items : []) {
      const emoji = item?.emoji ?? item?.unicode;
      const label = item?.label ?? item?.annotation;
      if (!emoji) continue;
      const words = new Set([
        ...(includeLabel && label ? [label] : []),
        ...(Array.isArray(item.tags) ? item.tags : []),
      ].filter(Boolean).map((word) => String(word).toLowerCase()));
      if (words.size) {
        table[stripVariation(emoji)] = [...words].join(' ');
        count++;
      }
    }
    return { table, count };
  }

  function extractNewEmojis(enItems) {
    const extras = [];
    for (const item of Array.isArray(enItems) ? enItems : []) {
      if (!(Number(item?.version) > BUNDLED_UNICODE_VERSION)) continue;
      const group = GROUP_NAMES[item.group];
      const label = item.label ?? item.annotation;
      if (!group || !item.emoji || !label) continue;
      extras.push([group, item.emoji, label]);
      for (const skin of Array.isArray(item.skins) ? item.skins : []) {
        const skinLabel = skin?.label ?? skin?.annotation;
        if (skin?.emoji && skinLabel) extras.push([group, skin.emoji, skinLabel]);
      }
    }
    return extras;
  }

  function summarize(cache) {
    if (!cache) return null;
    return {
      version: cache.version,
      updatedAt: cache.updatedAt,
      checkedAt: cache.checkedAt,
      counts: cache.counts,
      extraCount: Array.isArray(cache.extras) ? cache.extras.length : 0,
    };
  }

  async function readCache() {
    const stored = await api.storage.local.get(CACHE_KEY);
    return stored?.[CACHE_KEY] ?? null;
  }

  function syncEmojiData({ force = false } = {}) {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const existing = await readCache().catch(() => null);
      const pkg = await fetchJson('@latest/package.json', { bypassHttpCache: true, timeoutMs: 10000 });
      const latestVersion = typeof pkg?.version === 'string' && pkg.version ? pkg.version : null;
      if (!latestVersion) throw new Error('Invalid emojibase-data manifest');

      const now = Date.now();
      if (!force && existing?.version === latestVersion && existing?.keywords?.en && existing?.keywords?.ru) {
        const refreshed = { ...existing, checkedAt: now };
        await api.storage.local.set({ [CACHE_KEY]: refreshed });
        return { ok: true, status: 'up-to-date', meta: summarize(refreshed) };
      }

      const [enItems, ruItems] = await Promise.all([
        fetchJson(`@${encodeURIComponent(latestVersion)}/en/data.json`),
        fetchJson(`@${encodeURIComponent(latestVersion)}/ru/data.json`),
      ]);
      const en = buildLocaleTable(enItems, false);
      const ru = buildLocaleTable(ruItems, true);
      const extras = extractNewEmojis(enItems);

      const next = {
        version: latestVersion,
        updatedAt: now,
        checkedAt: now,
        counts: { en: en.count, ru: ru.count },
        keywords: { en: en.table, ru: ru.table },
        extras,
      };
      await api.storage.local.set({ [CACHE_KEY]: next });
      await appendLog('ok', 'sync', `Cached CLDR v${latestVersion} (EN ${en.count}, RU ${ru.count}${extras.length ? `, +${extras.length} new` : ''})`);
      return { ok: true, status: 'updated', meta: summarize(next) };
    })().catch(async (error) => {
      const msg = error?.name === 'TimeoutError'
        ? 'Request timed out while fetching emoji data.'
        : (error?.message || 'Could not update emoji data.');
      await appendLog('err', 'sync', msg);
      return { ok: false, error: msg };
    }).finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  async function ensureFresh() {
    const existing = await readCache().catch(() => null);
    if (existing?.keywords?.en && existing?.keywords?.ru && (Date.now() - (existing.checkedAt ?? 0) < TTL_MS)) {
      return { ok: true, status: 'cached', meta: summarize(existing) };
    }
    return syncEmojiData({ force: false });
  }

  async function proxyRapi({ url, body }) {
    if (typeof url !== 'string' || !/^https?:\/\/[^/]+\/api\/v\d+\/rapi\//.test(url)) {
      return { ok: false, resOk: false, httpStatus: 0, code: null, error: 'Invalid RAPI URL' };
    }
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/plain' },
        signal: AbortSignal.timeout(12000),
        body,
      });
      const data = await res.json().catch(() => null);
      const code = data?.status?.code;
      return {
        ok: res.ok && (String(code) === '20000' || String(code) === '20001'),
        resOk: res.ok,
        httpStatus: res.status,
        code: code ?? null,
        message: typeof data?.status?.message === 'string' ? data.status.message : null,
        results: data?.results ?? null,
      };
    } catch (error) {
      return {
        ok: false,
        resOk: false,
        httpStatus: 0,
        code: null,
        timeout: error?.name === 'TimeoutError',
        error: error?.message || 'Network error',
      };
    }
  }

  api.runtime.onInstalled?.addListener(async (details) => {
    void ensureFresh();
    await syncContentScripts({ injectOpenTabs: true });
    if (details?.reason === 'install' || details?.reason === 'update') {
      const instances = await readInstances().catch(() => []);
      if (!instances.length && api.tabs?.create) {
        const setupUrl = api.runtime.getURL('setup.html');
        const open = api.tabs?.query ? await api.tabs.query({ url: `${setupUrl}*` }).catch(() => []) : [];
        if (!open.length) {
          api.tabs.create({ url: setupUrl, active: true }).catch(() => {});
        }
      }
    }
  });

  api.runtime.onStartup?.addListener(() => {
    void ensureFresh();
    void syncContentScripts();
  });

  api.tabs?.onUpdated?.addListener((_tabId, changeInfo, tab) => {
    if (changeInfo.url || changeInfo.title || changeInfo.status === 'complete') {
      void updateTabBadge(tab);
    }
  });

  api.tabs?.onActivated?.addListener(async ({ tabId }) => {
    try {
      const tab = await api.tabs.get(tabId);
      if (tab) await updateTabBadge(tab);
    } catch {
      // ignore
    }
  });

  api.permissions?.onAdded?.addListener(() => {
    void syncContentScripts({ injectOpenTabs: true });
  });
  api.permissions?.onRemoved?.addListener(() => {
    void syncContentScripts();
  });

  api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return false;
    const { type } = message;
    if (!type.startsWith('emoji:') && !type.startsWith('instances:') && type !== 'rapi:proxy' && type !== 'setup:open') return false;
    (async () => {
      if (type === 'emoji:status') {
        const cache = await readCache().catch(() => null);
        return { ok: true, updating: Boolean(inFlight), meta: summarize(cache) };
      }
      if (type === 'emoji:ensure') return ensureFresh();
      if (type === 'emoji:update') return syncEmojiData({ force: Boolean(message.force) });
      if (type === 'emoji:clear-cache') {
        await api.storage.local.remove(CACHE_KEY);
        return { ok: true, meta: null };
      }
      if (type === 'instances:sync') {
        return syncContentScripts({ injectOpenTabs: Boolean(message.injectOpenTabs) });
      }
      if (type === 'rapi:proxy') {
        return proxyRapi(message);
      }
      if (type === 'setup:open') {
        const setupUrl = api.runtime.getURL('setup.html');
        const open = api.tabs?.query ? await api.tabs.query({ url: `${setupUrl}*` }).catch(() => []) : [];
        if (open[0]?.id != null && api.tabs?.update) {
          await api.tabs.update(open[0].id, { active: true });
          if (open[0].windowId != null && api.windows?.update) {
            await api.windows.update(open[0].windowId, { focused: true }).catch(() => {});
          }
        } else if (api.tabs?.create) {
          await api.tabs.create({ url: setupUrl, active: true });
        }
        return { ok: true };
      }
      return { ok: false, error: 'Unknown action' };
    })().then(sendResponse, (err) => sendResponse({ ok: false, error: err?.message || 'Internal error' }));
    return true;
  });
})();
