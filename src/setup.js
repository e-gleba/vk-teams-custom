// Universal VK Teams setup window & toolbar popup with instant open-tab detection.
(() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;
  const INSTANCES_KEY = 'vkTeamsInstances';
  const CACHE_KEY = 'emojiKeywordsCache';
  const VK_TITLE_RE = /\b(?:vk\s*teams|vk\s*work\s*space|myteam)\b/i;
  const VK_HOST_RE = /(?:^|\.)(?:webim|vkteams|vk-teams|myteam)\.|myteam\.mail\.ru/i;
  const CHAT_HOST_RE = /(?:^|\.)(?:teams|im|chat|messenger)\./i;
  const IGNORED_TITLE_HOSTS = /(?:^|\.)(?:github\.com|gitlab\.com|bitbucket\.org|addons\.mozilla\.org|chromewebstore\.google\.com|google\.\w+|yandex\.\w+|youtube\.com|stackoverflow\.com)$/i;
  const $ = (id) => document.getElementById(id);

  const params = new URLSearchParams(location.search);
  const isPopup = params.get('popup') === '1';
  if (isPopup) {
    document.body.setAttribute('data-popup', '');
    $('open-tab').hidden = false;
  }

  const manifest = api.runtime.getManifest();
  $('version').textContent = `v${manifest.version}`;

  let currentTabOrigin = null;
  let busy = false;

  function sendMessage(msg) {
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

  function queryTabs(query) {
    return new Promise((resolve) => {
      if (!api.tabs?.query) return resolve([]);
      try {
        let settled = false;
        const done = (tabs) => {
          if (settled) return;
          settled = true;
          resolve(Array.isArray(tabs) ? tabs : []);
        };
        const res = api.tabs.query(query, (tabs) => {
          if (api.runtime.lastError) done([]);
          else done(tabs);
        });
        if (res && typeof res.then === 'function') res.then(done, () => done([]));
      } catch {
        resolve([]);
      }
    });
  }

  function showNotice(text = '', kind = '') {
    const el = $('notice');
    el.textContent = text;
    el.hidden = !text;
    if (kind) el.dataset.kind = kind;
    else delete el.dataset.kind;
  }

  // Strict parser for browser tab URLs: only real http:// or https:// web pages.
  function originFromTabUrl(raw) {
    if (typeof raw !== 'string' || !/^https?:\/\//i.test(raw)) return null;
    try {
      const url = new URL(raw);
      if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname) return null;
      return url.origin;
    } catch {
      return null;
    }
  }

  // Parser for manual user input: allows bare hostnames (e.g. webim.company.com)
  // while rejecting non-http(s) schemes like moz-extension:, chrome:, about:, javascript:.
  function normalizeOrigin(raw) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed || /\s/.test(trimmed)) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) return null;
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return originFromTabUrl(withScheme);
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

  function originsForPermission(webOrigin, customApiOrigin) {
    const set = new Set([`${webOrigin}/*`]);
    const apiOrigin = customApiOrigin || deriveDefaultApiOrigin(webOrigin);
    if (apiOrigin) set.add(`${apiOrigin}/*`);
    return [...set];
  }

  function scoreTab(origin, title) {
    let host = '';
    try { host = new URL(origin).hostname; } catch { return 0; }
    if (VK_HOST_RE.test(host)) return 3;
    if (!IGNORED_TITLE_HOSTS.test(host) && VK_TITLE_RE.test(title)) return 3;
    if (CHAT_HOST_RE.test(host)) return 2;
    return 1;
  }

  async function readInstances() {
    const stored = await api.storage.local.get(INSTANCES_KEY);
    return Array.isArray(stored?.[INSTANCES_KEY]) ? stored[INSTANCES_KEY] : [];
  }

  async function writeInstances(list) {
    await api.storage.local.set({ [INSTANCES_KEY]: list });
  }

  async function hasPermission(origin) {
    try {
      return await api.permissions.contains({ origins: [`${origin}/*`] });
    } catch {
      return false;
    }
  }

  // Must invoke permissions.request before any await to preserve the browser user gesture.
  async function connectServer(origin, { apiUrl = '', apiVersion = '' } = {}) {
    if (busy) return false;
    busy = true;
    $('connect').disabled = true;
    showNotice();
    try {
      const granted = await api.permissions.request({ origins: originsForPermission(origin, apiUrl) });
      if (!granted) {
        showNotice('Permission is required to enable custom reactions on this site.', 'error');
        return false;
      }
      const list = await readInstances();
      const existing = list.find((item) => item.origin === origin);
      const updated = {
        origin,
        apiUrl: apiUrl || existing?.apiUrl || '',
        apiVersion: apiVersion || existing?.apiVersion || '',
        detectedApiUrl: existing?.detectedApiUrl || '',
        detectedApiVersion: existing?.detectedApiVersion || '',
        addedAt: existing?.addedAt || Date.now(),
      };
      const next = [updated, ...list.filter((item) => item.origin !== origin)];
      await writeInstances(next);
      const sync = await sendMessage({ type: 'instances:sync', injectOpenTabs: true });
      if (!sync?.ok) {
        showNotice(sync?.error || 'Saved server, but script registration failed.', 'error');
      } else {
        showNotice(`Enabled on ${origin.replace(/^https?:\/\//, '')}. Open VK Teams and hover any message to react.`, 'ok');
      }
      await refreshAll();
      return true;
    } catch (err) {
      showNotice(err?.message || 'Could not connect this server.', 'error');
      return false;
    } finally {
      busy = false;
      $('connect').disabled = false;
    }
  }

  function renderCandidateRow(candidate) {
    const row = document.createElement('div');
    row.className = 'item';
    if (candidate.score >= 2 || candidate.isCurrent) row.dataset.highlight = '';

    const left = document.createElement('div');
    left.className = 'item-left';
    if (candidate.favIconUrl && /^https?:\/\//i.test(candidate.favIconUrl)) {
      const img = document.createElement('img');
      img.className = 'fav';
      img.src = candidate.favIconUrl;
      img.alt = '';
      img.addEventListener('error', () => img.remove());
      left.append(img);
    }

    const info = document.createElement('div');
    info.className = 'item-info';

    const titleRow = document.createElement('div');
    titleRow.className = 'head-row';
    const host = document.createElement('span');
    host.className = 'item-host';
    host.textContent = candidate.origin.replace(/^https?:\/\//, '');
    titleRow.append(host);

    if (candidate.score >= 3) {
      const pill = document.createElement('span');
      pill.className = 'badge ok';
      pill.textContent = 'VK Teams';
      titleRow.append(pill);
    } else if (candidate.isCurrent) {
      const pill = document.createElement('span');
      pill.className = 'badge accent';
      pill.textContent = 'Current tab';
      titleRow.append(pill);
    } else if (candidate.score === 2) {
      const pill = document.createElement('span');
      pill.className = 'badge accent';
      pill.textContent = 'Chat';
      titleRow.append(pill);
    }

    const meta = document.createElement('span');
    meta.className = 'item-meta';
    meta.textContent = candidate.title || candidate.origin;
    info.append(titleRow, meta);
    left.append(info);

    const actions = document.createElement('div');
    actions.className = 'item-actions';
    const enableBtn = document.createElement('button');
    enableBtn.type = 'button';
    enableBtn.className = candidate.score >= 2 || candidate.isCurrent ? 'primary sm' : 'sm';
    enableBtn.textContent = 'Enable';
    enableBtn.addEventListener('click', () => void connectServer(candidate.origin));
    actions.append(enableBtn);

    row.append(left, actions);
    return row;
  }

  async function scanOpenTabs(connectedInstances) {
    const connected = new Set(connectedInstances.map((i) => i.origin));
    const fromParam = originFromTabUrl(params.get('from'));
    let activeTab = null;
    if (isPopup) {
      for (const q of [{ active: true, currentWindow: true }, { active: true, lastFocusedWindow: true }]) {
        const [tab] = await queryTabs(q);
        if (tab?.url || tab?.pendingUrl) {
          activeTab = tab;
          break;
        }
      }
    }
    currentTabOrigin = originFromTabUrl(activeTab?.url || activeTab?.pendingUrl) || fromParam;

    const pill = $('active-tab-pill');
    if (currentTabOrigin && connected.has(currentTabOrigin)) {
      pill.hidden = false;
      pill.textContent = `✓ Active on this tab (${currentTabOrigin.replace(/^https?:\/\//, '')})`;
    } else {
      pill.hidden = true;
    }

    const tabs = await queryTabs({});
    const byOrigin = new Map();
    if (currentTabOrigin && !connected.has(currentTabOrigin)) {
      const title = activeTab?.title || '';
      byOrigin.set(currentTabOrigin, {
        origin: currentTabOrigin,
        title,
        favIconUrl: activeTab?.favIconUrl || '',
        score: scoreTab(currentTabOrigin, title),
        isCurrent: true,
      });
    }
    for (const tab of tabs) {
      const origin = originFromTabUrl(tab?.url || tab?.pendingUrl);
      if (!origin || connected.has(origin)) continue;
      const title = tab.title || '';
      const score = scoreTab(origin, title);
      const isCurrent = Boolean(currentTabOrigin && origin === currentTabOrigin);
      const prev = byOrigin.get(origin);
      if (!prev || score > prev.score || (isCurrent && !prev.isCurrent)) {
        byOrigin.set(origin, {
          origin,
          title,
          favIconUrl: tab.favIconUrl || prev?.favIconUrl || '',
          score,
          isCurrent,
        });
      }
    }

    const candidates = [...byOrigin.values()].sort((a, b) => (
      b.score - a.score || Number(b.isCurrent) - Number(a.isCurrent) || a.origin.localeCompare(b.origin)
    ));
    const suggested = candidates.filter((c) => c.score >= 2 || c.isCurrent);
    const others = candidates.filter((c) => !suggested.includes(c));

    const card = $('detected-card');
    card.hidden = suggested.length === 0;
    $('detected-badge').textContent = String(suggested.length);
    $('suggested-tabs').replaceChildren(...suggested.map(renderCandidateRow));

    const otherBox = $('other-tabs-box');
    const otherEl = $('other-tabs');
    if (others.length) {
      otherBox.hidden = false;
      $('other-tabs-summary').textContent = `Pick from open tabs (${others.length})`;
      otherEl.replaceChildren(...others.slice(0, 12).map(renderCandidateRow));
    } else {
      otherBox.hidden = true;
      otherBox.open = false;
      otherEl.replaceChildren();
    }
  }

  async function renderInstances() {
    const list = await readInstances();
    $('welcome').hidden = list.length > 0;
    $('count-badge').textContent = String(list.length);
    $('empty').hidden = list.length > 0;
    const container = $('instances');
    container.replaceChildren();

    for (const item of list) {
      const granted = await hasPermission(item.origin);
      const row = document.createElement('div');
      row.className = 'item';

      const info = document.createElement('div');
      info.className = 'item-info';

      const hostLine = document.createElement('div');
      hostLine.className = 'head-row';
      const host = document.createElement('span');
      host.className = 'item-host';
      host.textContent = item.origin.replace(/^https?:\/\//, '');
      const status = document.createElement('span');
      status.className = `badge ${granted ? 'ok' : 'warn'}`;
      status.textContent = granted ? 'Active' : 'Needs access';
      hostLine.append(host, status);

      const meta = document.createElement('span');
      meta.className = 'item-meta';
      const apiOrigin = item.apiUrl || item.detectedApiUrl;
      const ver = item.apiVersion || item.detectedApiVersion;
      if (apiOrigin) {
        const tag = item.apiUrl ? 'custom' : 'auto';
        meta.textContent = `API: ${apiOrigin.replace(/^https?:\/\//, '')}${ver ? ` (v${ver}, ${tag})` : ` (${tag})`}`;
      } else {
        meta.textContent = `API: auto-detect (fallback ${deriveDefaultApiOrigin(item.origin).replace(/^https?:\/\//, '')})`;
      }
      info.append(hostLine, meta);

      const actions = document.createElement('div');
      actions.className = 'item-actions';

      if (!granted) {
        const grantBtn = document.createElement('button');
        grantBtn.type = 'button';
        grantBtn.className = 'primary sm';
        grantBtn.textContent = 'Grant';
        grantBtn.addEventListener('click', () => void connectServer(item.origin, { apiUrl: item.apiUrl, apiVersion: item.apiVersion }));
        actions.append(grantBtn);
      } else {
        const openLink = document.createElement('a');
        openLink.className = 'ghost link-btn';
        openLink.href = item.origin;
        openLink.target = '_blank';
        openLink.rel = 'noopener';
        openLink.textContent = 'Open';
        actions.append(openLink);
      }

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'danger';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', async () => {
        const next = (await readInstances()).filter((entry) => entry.origin !== item.origin);
        await writeInstances(next);
        await sendMessage({ type: 'instances:sync' });
        showNotice(`Removed ${item.origin.replace(/^https?:\/\//, '')}.`);
        await refreshAll();
      });
      actions.append(removeBtn);

      row.append(info, actions);
      container.append(row);
    }
    return list;
  }

  async function renderCacheStatus() {
    const stored = await api.storage.local.get(CACHE_KEY).catch(() => ({}));
    const cache = stored?.[CACHE_KEY];
    $('cache-status').textContent = cache?.version
      ? `CLDR v${cache.version} · EN + RU cached`
      : 'Built-in Unicode 18.0 catalog (syncing keywords…)';
  }

  async function refreshAll() {
    const instances = await renderInstances();
    await Promise.all([scanOpenTabs(instances), renderCacheStatus()]);
  }

  function updateDerivedHint() {
    const origin = normalizeOrigin($('web-url').value);
    if (!origin) {
      $('derived-hint').textContent = 'Paste your VK Teams web address — API URL and version are auto-detected.';
      return;
    }
    const customApi = normalizeOrigin($('api-url').value);
    const derived = customApi || deriveDefaultApiOrigin(origin);
    $('derived-hint').textContent = customApi
      ? `Site: ${origin} · Custom API: ${derived}`
      : `Site: ${origin} · API auto-detected (fallback: ${derived})`;
  }

  $('web-url').addEventListener('input', updateDerivedHint);
  $('api-url').addEventListener('input', updateDerivedHint);
  $('rescan').addEventListener('click', async () => {
    const list = await readInstances();
    await scanOpenTabs(list);
  });

  $('open-tab').addEventListener('click', () => {
    const url = currentTabOrigin
      ? `${api.runtime.getURL('setup.html')}?from=${encodeURIComponent(currentTabOrigin)}`
      : api.runtime.getURL('setup.html');
    api.tabs.create({ url });
    window.close();
  });

  $('add-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    showNotice();
    const origin = normalizeOrigin($('web-url').value);
    if (!origin) {
      showNotice('Enter a valid URL, e.g. https://webim.company.com', 'error');
      return;
    }
    const rawApi = $('api-url').value.trim();
    const apiUrl = rawApi ? normalizeOrigin(rawApi) : '';
    if (rawApi && !apiUrl) {
      showNotice('Enter a valid custom API URL or leave it blank for auto-detection.', 'error');
      return;
    }
    const rawVer = $('api-version').value.trim();
    if (rawVer && !/^\d+$/.test(rawVer)) {
      showNotice('API version must be a number (e.g. 125) or blank for auto-detection.', 'error');
      return;
    }

    const ok = await connectServer(origin, { apiUrl, apiVersion: rawVer });
    if (ok) {
      $('web-url').value = '';
      $('api-url').value = '';
      $('api-version').value = '';
      updateDerivedHint();
    }
  });

  $('sync-emoji').addEventListener('click', async () => {
    const btn = $('sync-emoji');
    btn.disabled = true;
    btn.textContent = 'Updating…';
    const res = await sendMessage({ type: 'emoji:update', force: false });
    btn.disabled = false;
    btn.textContent = 'Update emojis';
    if (res?.ok) {
      showNotice(res.status === 'updated'
        ? `Updated emoji data to CLDR v${res.meta?.version}.`
        : `Emoji data is up to date (CLDR v${res.meta?.version}).`, 'ok');
    } else {
      showNotice(res?.error || 'Could not update emoji data.', 'error');
    }
    await renderCacheStatus();
  });

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (Object.hasOwn(changes, INSTANCES_KEY)) void refreshAll();
    if (Object.hasOwn(changes, CACHE_KEY)) void renderCacheStatus();
  });

  let tabRefreshTimer;
  const scheduleTabRefresh = () => {
    clearTimeout(tabRefreshTimer);
    tabRefreshTimer = setTimeout(async () => {
      const list = await readInstances();
      await scanOpenTabs(list);
    }, 150);
  };
  api.tabs?.onUpdated?.addListener((_id, info) => {
    if (info.url || info.title || info.status === 'complete') scheduleTabRefresh();
  });
  api.tabs?.onRemoved?.addListener(scheduleTabRefresh);

  void refreshAll();
})();
