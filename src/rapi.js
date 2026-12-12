// Shared VK Teams / VK Workspace RAPI client (auth, endpoint discovery, proxy fallback, search).
globalThis.VK_TEAMS_RAPI = (() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;
  const store = globalThis.VK_TEAMS_REACTIONS;
  const INSTANCES_KEY = 'vkTeamsInstances';
  const RAPI_RESOURCE_RE = /^(https?:\/\/[^/]+)\/api\/v(\d+)\/rapi\//;
  const AIMSID_RE = /\d{3}\.\d+\.\d+:[a-zA-Z0-9.@_-]+/;
  const AUTH_ERROR_CODES = new Set(['40100', '40200', '40300']);
  const OK_CODES = new Set(['20000', '20001']);

  let aimsid = null;
  let instanceConfig = null;
  let detectedApiUrl = '';
  let detectedApiVersion = '';
  let configBootstrapped = false;

  function log(level, scope, msg) {
    if (store?.log) void store.log(level, scope, msg);
  }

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

  function resolveEndpoint() {
    const url = (
      instanceConfig?.apiUrl
      || detectedApiUrl
      || instanceConfig?.detectedApiUrl
      || deriveDefaultApiOrigin(location.origin)
    ).replace(/\/+$/, '');
    const version = String(
      instanceConfig?.apiVersion
      || detectedApiVersion
      || instanceConfig?.detectedApiVersion
      || '125',
    );
    return { url, version };
  }

  async function persistDetected(url, version) {
    if (!url || !version) return;
    const cleanUrl = url.replace(/\/+$/, '');
    const cleanVer = String(version);
    if (cleanUrl === detectedApiUrl && cleanVer === detectedApiVersion) return;
    detectedApiUrl = cleanUrl;
    detectedApiVersion = cleanVer;
    log('info', 'rapi', `Detected API ${cleanUrl} (v${cleanVer})`);
    try {
      const stored = await api.storage.local.get(INSTANCES_KEY);
      const list = Array.isArray(stored?.[INSTANCES_KEY]) ? stored[INSTANCES_KEY] : [];
      const idx = list.findIndex((item) => item?.origin === location.origin);
      if (idx >= 0 && (list[idx].detectedApiUrl !== cleanUrl || list[idx].detectedApiVersion !== cleanVer)) {
        list[idx] = { ...list[idx], detectedApiUrl: cleanUrl, detectedApiVersion: cleanVer };
        instanceConfig = list[idx];
        await api.storage.local.set({ [INSTANCES_KEY]: list });
      }
    } catch {
      // ignore storage update errors
    }
  }

  function inspectResourceUrl(name) {
    const m = typeof name === 'string' && name.match(RAPI_RESOURCE_RE);
    if (m) void persistDetected(m[1], m[2]);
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

  // Official VK Teams web bootstrap: /myteam-config.json exposes api-version and api-urls.main-api.
  async function bootstrapFromConfig() {
    if (configBootstrapped || detectedApiUrl || instanceConfig?.apiUrl) return;
    configBootstrapped = true;
    try {
      const res = await fetch(`${location.origin}/myteam-config.json`, {
        credentials: 'same-origin',
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return;
      const cfg = await res.json().catch(() => null);
      const rawUrl = cfg?.['api-urls']?.['main-api'] || cfg?.apiUrls?.mainApi || '';
      const rawVer = cfg?.['api-version'] ?? cfg?.apiVersion ?? '';
      const verMatch = String(rawVer).match(/^\d+$/);
      if (typeof rawUrl === 'string' && /^https?:\/\//i.test(rawUrl) && verMatch) {
        const origin = new URL(rawUrl).origin;
        await persistDetected(origin, verMatch[0]);
      }
    } catch {
      // optional bootstrap; silent fallback to traffic detection / host derivation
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
    if (!detectedApiUrl && !instanceConfig?.apiUrl) void bootstrapFromConfig();
  }

  api.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && Object.hasOwn(changes, INSTANCES_KEY)) {
      const list = Array.isArray(changes[INSTANCES_KEY].newValue) ? changes[INSTANCES_KEY].newValue : [];
      instanceConfig = list.find((item) => item?.origin === location.origin) ?? null;
    }
  });

  function readAimsid() {
    for (const cookie of document.cookie.split(';')) {
      const idx = cookie.indexOf('=');
      if (idx < 0) continue;
      const name = cookie.slice(0, idx).trim();
      if (name === 'aimsid') return decodeURIComponent(cookie.slice(idx + 1).trim());
    }
    for (const box of [localStorage, sessionStorage]) {
      try {
        for (let i = 0; i < box.length; i++) {
          const key = box.key(i);
          const value = box.getItem(key);
          if (typeof value !== 'string') continue;
          const match = value.match(AIMSID_RE);
          if (match) return match[0];
        }
      } catch {
        // storage may be inaccessible
      }
    }
    return null;
  }

  function getAimsid({ refresh = false } = {}) {
    if (refresh || !aimsid) aimsid = readAimsid();
    return aimsid;
  }

  function clearAimsid() {
    aimsid = null;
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

  function buildBody(token, paramsObj, rawFields) {
    const envelope = JSON.stringify({ reqId: crypto.randomUUID(), aimsid: token });
    const paramsJson = JSON.stringify(paramsObj ?? {});
    if (rawFields) {
      const inner = paramsJson.slice(1, -1);
      return `${envelope.slice(0, -1)},"params":{${rawFields}${inner ? `,${inner}` : ''}}}`;
    }
    return `${envelope.slice(0, -1)},"params":${paramsJson}}`;
  }

  function summarizeResults(results, customSummary) {
    try {
      if (typeof customSummary === 'function') {
        const value = customSummary(results);
        if (value) return value;
      }
      const text = JSON.stringify(results ?? null);
      return text ? text.slice(0, 200) : 'empty';
    } catch {
      return 'unserializable';
    }
  }

  async function call(method, params = {}, { rawFields = '', signal, timeoutMs = 12000, summarize } = {}) {
    const token = getAimsid();
    if (!token) {
      return { ok: false, resOk: false, httpStatus: 0, code: null, message: 'Missing session aimsid', results: null, noAuth: true };
    }
    const { url: baseUrl, version } = resolveEndpoint();
    const endpoint = `${baseUrl}/api/v${version}/rapi/${method}`;
    const body = buildBody(token, params, rawFields);
    log('info', 'rapi', `${method} req ${rawFields ? `${rawFields} ` : ''}${JSON.stringify(params).slice(0, 240)}`);
    const started = Date.now();
    const reqSignal = signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
      : (signal ?? AbortSignal.timeout(timeoutMs));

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
      const ok = res.ok && OK_CODES.has(String(code));
      if (res.status === 401 || AUTH_ERROR_CODES.has(String(code))) clearAimsid();
      const ms = Date.now() - started;
      log(ok ? 'ok' : 'err', 'rapi', `${method} -> HTTP ${res.status} code=${code ?? 'none'}${statusMessage ? ` msg="${statusMessage.slice(0, 120)}"` : ''} results=${summarizeResults(data?.results, summarize)} (${ms}ms) [${baseUrl}]`);
      return { ok, resOk: res.ok, httpStatus: res.status, code: code ?? null, message: statusMessage || null, results: data?.results ?? null };
    } catch (directError) {
      if (signal?.aborted || directError?.name === 'AbortError') throw directError;
      if (directError?.name === 'TimeoutError') {
        log('err', 'rapi', `${method} timed out [${baseUrl}]`);
        throw directError;
      }
      // Fallback through background worker in case page CSP blocks cross-origin RAPI fetch.
      const proxied = await sendProxyMessage({ type: 'rapi:proxy', url: endpoint, body });
      if (signal?.aborted) return { ok: false, resOk: false, httpStatus: 0, code: null, message: null, results: null };
      const ms = Date.now() - started;
      if (proxied?.timeout) {
        const err = new Error('Timeout');
        err.name = 'TimeoutError';
        log('err', 'rapi', `${method} proxy timed out [${baseUrl}]`);
        throw err;
      }
      if (proxied && (proxied.httpStatus || proxied.code !== undefined)) {
        const ok = Boolean(proxied.resOk && OK_CODES.has(String(proxied.code)));
        if (proxied.httpStatus === 401 || AUTH_ERROR_CODES.has(String(proxied.code))) clearAimsid();
        log(ok ? 'ok' : 'err', 'rapi', `${method} (proxy) -> HTTP ${proxied.httpStatus} code=${proxied.code ?? 'none'}${proxied.message ? ` msg="${String(proxied.message).slice(0, 120)}"` : ''} results=${summarizeResults(proxied.results, summarize)} (${ms}ms) [${baseUrl}]`);
        return { ...proxied, ok };
      }
      log('err', 'rapi', `${method} failed: ${directError?.message || proxied?.error || 'network error'} [${baseUrl}]`);
      throw directError;
    }
  }

  async function searchPeople(keyword, { limit = 20, signal } = {}) {
    const query = String(keyword ?? '').trim();
    if (!query) return [];
    const res = await call('search', { keyword: query }, { signal, timeoutMs: 6000 });
    if (!res.ok || !Array.isArray(res.results?.data)) return [];
    const out = [];
    const seen = new Set();
    for (const entry of res.results.data) {
      const sn = typeof entry?.sn === 'string' ? entry.sn.trim() : '';
      if (!sn || seen.has(sn)) continue;
      seen.add(sn);
      const anketa = entry.anketa ?? {};
      const fullName = [anketa.firstName, anketa.lastName].filter(Boolean).join(' ').trim();
      const name = String(anketa.friendly || fullName || anketa.nick || sn).trim();
      const position = String(anketa.position || anketa.jobTitle || '').trim();
      const about = String(anketa.about || '').trim();
      const bot = Boolean(entry.bot || anketa.bot || anketa.userType === 'bot' || entry.userType === 'bot');
      const official = Boolean(entry.official || anketa.official);
      const subtitle = [position || about, sn].filter(Boolean).join(' · ');
      out.push({
        sn,
        name,
        subtitle,
        about: about || position,
        bot,
        official,
        kind: bot ? 'bot' : sn.endsWith('@chat.agent') ? 'group' : 'person',
        source: 'directory',
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  async function searchDialogs(keyword, { pagesize = 20, signal } = {}) {
    const query = String(keyword ?? '').trim();
    if (!query) return [];
    const res = await call('searchAllDialogs', { pagesize, filter: { keyword: query } }, { signal, timeoutMs: 6000 });
    if (!res.ok || !res.results) return [];
    const personNames = new Map();
    for (const p of Array.isArray(res.results.persons) ? res.results.persons : []) {
      if (p?.sn) personNames.set(p.sn, p.friendly || p.nick || p.sn);
    }
    const items = [];
    const seen = new Set();
    const list = Array.isArray(res.results.dialogs)
      ? res.results.dialogs
      : Array.isArray(res.results.messages)
        ? res.results.messages
        : [];
    for (const entry of list) {
      const sn = String(entry?.sn || entry?.chat?.sn || entry?.contact || '').trim();
      if (!sn || seen.has(sn)) continue;
      seen.add(sn);
      const chat = entry?.chat ?? {};
      const name = String(entry?.name || entry?.title || chat.name || personNames.get(sn) || sn).trim();
      const snippet = String(entry?.text || entry?.message?.text || chat.about || '').replace(/\s+/g, ' ').trim().slice(0, 100);
      const bot = Boolean(entry?.bot || chat.bot);
      const official = Boolean(entry?.official || chat.official);
      const chatType = String(entry?.chatType || chat.chatType || '');
      items.push({
        sn,
        name,
        subtitle: snippet || sn,
        about: String(chat.about || entry?.about || '').trim(),
        membersCount: typeof chat.membersCount === 'number' ? chat.membersCount : (typeof entry?.membersCount === 'number' ? entry.membersCount : 0),
        bot,
        official,
        kind: bot ? 'bot' : chatType === 'channel' ? 'channel' : sn.endsWith('@chat.agent') ? 'group' : 'person',
        source: 'rapi',
      });
    }
    return items;
  }

  async function getChatInfo(sn, { memberLimit = 1, signal } = {}) {
    if (!sn) return null;
    const res = await call('getChatInfo', { sn, memberLimit }, { signal, timeoutMs: 5000 });
    return res.ok ? res.results : null;
  }

  async function getUserInfo(sn, { signal } = {}) {
    if (!sn) return null;
    const res = await call('getUserInfo', { sn }, { signal, timeoutMs: 5000 });
    return res.ok ? res.results : null;
  }

  async function getArchive({ signal } = {}) {
    const res = await call('archive/get', {}, { signal, timeoutMs: 6000 });
    if (!res.ok || !res.results) return null;
    const raw = Array.isArray(res.results.chats)
      ? res.results.chats
      : Array.isArray(res.results.sns)
        ? res.results.sns
        : null;
    if (!raw) return null;
    return raw.map((entry) => (typeof entry === 'string' ? entry : entry?.sn)).filter(Boolean);
  }

  async function markChatRead(sn, lastMsgId = '', { signal } = {}) {
    if (!sn) return { ok: false, error: 'Missing chat sn' };
    let targetId = String(lastMsgId || '').trim();
    if (!/^\d+$/.test(targetId)) {
      const hist = await call('getHistory', { sn, fromMsgId: -1, count: -1, patchVersion: 'init' }, { signal, timeoutMs: 6000 });
      if (!hist.ok) return { ok: false, error: hist.message || 'Could not read chat history' };
      const rawId = hist.results?.lastMsgId ?? hist.results?.messages?.[0]?.msgId;
      if (rawId == null) return { ok: true };
      targetId = String(rawId);
    }
    if (!/^\d+$/.test(targetId)) return { ok: false, error: 'Invalid lastMsgId' };
    const res = await call('setDlgState', { sn }, { rawFields: `"lastRead":${targetId}`, signal, timeoutMs: 6000 });
    return { ok: res.ok, error: res.message || null };
  }

  async function setChatMuted(sn, muted, { minutes = 0, signal } = {}) {
    if (!sn) return { ok: false, error: 'Missing chat sn' };
    if (muted && !minutes) {
      // Eternal mute via WIM buddylist/Mute (same as official VK Teams clients)
      const token = getAimsid();
      if (!token) return { ok: false, error: 'Missing session' };
      const { url: baseUrl, version } = resolveEndpoint();
      const params = new URLSearchParams({ f: 'json', aimsid: token, buddy: sn, eternal: '1' });
      try {
        const res = await fetch(`${baseUrl}/api/v${version}/wim/buddylist/Mute?${params}`, { signal: signal ?? AbortSignal.timeout(6000) });
        const data = await res.json().catch(() => null);
        return { ok: res.ok && Number(data?.response?.statusCode) === 200 };
      } catch {
        // fallback to 30-day RAPI mute
      }
    }
    const duration = muted ? Math.max(60, (minutes || 60 * 24 * 30) * 60) : 0;
    const res = await call('contacts/mute', { sn, duration, tieCounter: Boolean(muted) }, { signal, timeoutMs: 6000 });
    return { ok: res.ok, error: res.message || null };
  }

  async function setChatArchived(sn, archived, { signal } = {}) {
    if (!sn) return { ok: false, error: 'Missing chat sn' };
    const payload = archived ? { addChats: [sn] } : { delChats: [sn] };
    const res = await call('archive/chatsModify', payload, { signal, timeoutMs: 6000 });
    return { ok: res.ok, error: res.message || null };
  }

  void loadInstanceConfig();
  scanResources();

  return {
    deriveDefaultApiOrigin,
    resolveEndpoint,
    getAimsid,
    clearAimsid,
    call,
    searchPeople,
    searchDialogs,
    getChatInfo,
    getUserInfo,
    getArchive,
    markChatRead,
    setChatMuted,
    setChatArchived,
  };
})();
