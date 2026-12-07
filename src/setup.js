// Universal VK Teams setup & extension popup controller.
(() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;
  const INSTANCES_KEY = 'vkTeamsInstances';
  const CACHE_KEY = 'emojiKeywordsCache';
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

  function showNotice(text = '', kind = '') {
    const el = $('notice');
    el.textContent = text;
    el.hidden = !text;
    if (kind) el.dataset.kind = kind;
    else delete el.dataset.kind;
  }

  function normalizeOrigin(raw) {
    const trimmed = raw.trim();
    if (!trimmed || /\s/.test(trimmed)) return null;
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const url = new URL(withScheme);
      if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname) return null;
      return url.origin;
    } catch {
      return null;
    }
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

  async function detectCurrentTabOrigin() {
    const fromParam = params.get('from');
    if (fromParam) {
      const parsed = normalizeOrigin(fromParam);
      if (parsed) return parsed;
    }
    if (!isPopup) return null;
    for (const q of [{ active: true, currentWindow: true }, { active: true, lastFocusedWindow: true }]) {
      const [tab] = await queryTabs(q);
      const url = tab?.url || tab?.pendingUrl;
      if (url) return normalizeOrigin(url);
    }
    return null;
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

  async function renderInstances() {
    const list = await readInstances();
    $('count-badge').textContent = String(list.length);
    $('empty').hidden = list.length > 0;
    const container = $('instances');
    container.replaceChildren();

    for (const item of list) {
      const granted = await hasPermission(item.origin);
      const row = document.createElement('div');
      row.className = 'instance';

      const info = document.createElement('div');
      info.className = 'instance-info';

      const hostLine = document.createElement('div');
      hostLine.className = 'head-row';
      const host = document.createElement('span');
      host.className = 'instance-host';
      host.textContent = item.origin.replace(/^https?:\/\//, '');
      const status = document.createElement('span');
      status.className = `badge ${granted ? 'ok' : 'warn'}`;
      status.textContent = granted ? 'Active' : 'Needs access';
      hostLine.append(host, status);

      const meta = document.createElement('span');
      meta.className = 'instance-meta';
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
      actions.className = 'instance-actions';

      if (!granted) {
        const grantBtn = document.createElement('button');
        grantBtn.type = 'button';
        grantBtn.className = 'primary';
        grantBtn.style.minHeight = '28px';
        grantBtn.style.padding = '3px 9px';
        grantBtn.style.fontSize = '12px';
        grantBtn.textContent = 'Grant';
        grantBtn.addEventListener('click', async () => {
          const ok = await api.permissions.request({ origins: originsForPermission(item.origin, item.apiUrl) }).catch(() => false);
          if (ok) {
            await sendMessage({ type: 'instances:sync', injectOpenTabs: true });
            showNotice(`Access granted for ${item.origin}.`, 'ok');
          } else {
            showNotice('Host permission was denied.', 'error');
          }
          await renderInstances();
        });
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
        showNotice(`Removed ${item.origin}.`);
        await renderInstances();
        await refreshCurrentTabHint();
      });
      actions.append(removeBtn);

      row.append(info, actions);
      container.append(row);
    }
  }

  async function renderCacheStatus() {
    const stored = await api.storage.local.get(CACHE_KEY).catch(() => ({}));
    const cache = stored?.[CACHE_KEY];
    $('cache-status').textContent = cache?.version
      ? `CLDR v${cache.version} · EN + RU cached`
      : 'Built-in Unicode 18.0 catalog (keywords not synced yet)';
  }

  async function refreshCurrentTabHint({ prefill = false } = {}) {
    const btn = $('use-tab');
    if (!currentTabOrigin) {
      btn.hidden = true;
      btn.removeAttribute('data-connected');
      if (isPopup && !$('web-url').value.trim()) {
        $('derived-hint').textContent = 'Open your VK Teams tab and click this icon to auto-fill its URL, or paste it above.';
      }
      return;
    }
    const list = await readInstances();
    const already = list.some((item) => item.origin === currentTabOrigin);
    btn.hidden = false;
    if (already) {
      btn.setAttribute('data-connected', '');
      btn.disabled = true;
      btn.textContent = `✓ Current tab connected: ${currentTabOrigin}`;
    } else {
      btn.removeAttribute('data-connected');
      btn.disabled = false;
      btn.textContent = `+ Use current tab: ${currentTabOrigin}`;
      if (prefill && !$('web-url').value.trim()) {
        $('web-url').value = currentTabOrigin;
        updateDerivedHint();
      }
    }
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

  $('open-tab').addEventListener('click', () => {
    const url = currentTabOrigin
      ? `${api.runtime.getURL('setup.html')}?from=${encodeURIComponent(currentTabOrigin)}`
      : api.runtime.getURL('setup.html');
    api.tabs.create({ url });
    window.close();
  });

  $('use-tab').addEventListener('click', () => {
    if (!currentTabOrigin) return;
    $('web-url').value = currentTabOrigin;
    updateDerivedHint();
    $('add-form').requestSubmit();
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

    $('connect').disabled = true;
    try {
      const origins = originsForPermission(origin, apiUrl);
      const granted = await api.permissions.request({ origins });
      if (!granted) {
        showNotice('Permission is required to run on this VK Teams site.', 'error');
        return;
      }

      const list = await readInstances();
      const existing = list.find((item) => item.origin === origin);
      const updated = {
        origin,
        apiUrl: apiUrl || '',
        apiVersion: rawVer || '',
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
        showNotice(`Connected ${origin}. Open or refresh VK Teams to use custom reactions.`, 'ok');
      }
      $('web-url').value = '';
      $('api-url').value = '';
      $('api-version').value = '';
      updateDerivedHint();
      await renderInstances();
      await refreshCurrentTabHint();
    } catch (err) {
      showNotice(err?.message || 'Could not connect this server.', 'error');
    } finally {
      $('connect').disabled = false;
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
    if (Object.hasOwn(changes, INSTANCES_KEY)) void renderInstances();
    if (Object.hasOwn(changes, CACHE_KEY)) void renderCacheStatus();
  });

  (async () => {
    currentTabOrigin = await detectCurrentTabOrigin();
    await Promise.all([renderInstances(), renderCacheStatus(), refreshCurrentTabHint({ prefill: true })]);
  })();
})();
