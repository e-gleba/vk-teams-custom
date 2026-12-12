// Adaptive VK Teams settings page & toolbar popup.
(() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;
  const INSTANCES_KEY = 'vkTeamsInstances';
  const THEME_KEY = 'setupTheme';
  const SWITCHER_KEY = 'quickSwitcherEnabled';
  const VK_TITLE_RE = /\b(?:vk\s*teams|vk\s*work\s*space|myteam)\b/i;
  const VK_HOST_RE = /(?:^|\.)(?:webim|vkteams|vk-teams|myteam)\.|myteam\.mail\.ru/i;
  const CHAT_HOST_RE = /(?:^|\.)(?:teams|im|chat|messenger)\./i;
  const IGNORED_TITLE_HOSTS = /(?:^|\.)(?:github\.com|gitlab\.com|bitbucket\.org|addons\.mozilla\.org|chromewebstore\.google\.com|google\.\w+|yandex\.\w+|youtube\.com|stackoverflow\.com)$/i;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const $ = (id) => document.getElementById(id);

  function createSvg(shapes, { viewBox = '0 0 20 20', strokeWidth = '1.65' } = {}) {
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
    servers: [
      ['path', { d: 'M3.5 10a6.5 6.5 0 1 1 2.2 4.88L3.5 16l.7-2.6A6.47 6.47 0 0 1 3.5 10Z' }],
      ['path', { d: 'M7.5 9.25h5' }],
      ['path', { d: 'M7.5 11.75h3.2' }],
    ],
    shortcuts: [
      ['rect', { x: '3', y: '5.5', width: '14', height: '9', rx: '2' }],
      ['path', { d: 'M6 8.5h1M9.5 8.5h1M13 8.5h1M7 11.5h6' }],
    ],
    appearance: [
      ['path', { d: 'M10 3.25a6.75 6.75 0 1 0 0 13.5c1.15 0 1.75-.62 1.75-1.35 0-.42-.16-.78-.38-1.08-.22-.28-.37-.58-.37-.92 0-.65.53-1.15 1.2-1.15h1.15A3.4 3.4 0 0 0 16.75 8.8C16.75 5.65 13.7 3.25 10 3.25Z' }],
      ['circle', { cx: '7.2', cy: '9.5', r: '.8', fill: 'currentColor', stroke: 'none' }],
      ['circle', { cx: '9.4', cy: '6.8', r: '.8', fill: 'currentColor', stroke: 'none' }],
      ['circle', { cx: '12.6', cy: '7.3', r: '.8', fill: 'currentColor', stroke: 'none' }],
    ],
    advanced: [
      ['path', { d: 'M4 6.5h12' }],
      ['path', { d: 'M4 13.5h12' }],
      ['circle', { cx: '7.5', cy: '6.5', r: '1.8', fill: 'var(--bg)' }],
      ['circle', { cx: '12.5', cy: '13.5', r: '1.8', fill: 'var(--bg)' }],
    ],
    about: [
      ['circle', { cx: '10', cy: '10', r: '7' }],
      ['path', { d: 'M10 9.4v3.8' }],
      ['circle', { cx: '10', cy: '6.7', r: '.75', fill: 'currentColor', stroke: 'none' }],
    ],
    expand: [
      ['path', { d: 'M11.5 3.5h5v5' }],
      ['path', { d: 'M16.5 3.5 9.5 10.5' }],
      ['path', { d: 'M14 11.5v3.5a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 3 15V7A1.5 1.5 0 0 1 4.5 5.5H8' }],
    ],
    check: [
      ['circle', { cx: '10', cy: '10', r: '7.25' }],
      ['path', { d: 'M6.8 10.2 9 12.4l4.4-4.6' }],
    ],
    globe: [
      ['circle', { cx: '10', cy: '10', r: '7' }],
      ['path', { d: 'M3 10h14' }],
      ['path', { d: 'M10 3a10 10 0 0 1 0 14 10 10 0 0 1 0-14Z' }],
    ],
    open: [
      ['path', { d: 'M11 4h5v5' }],
      ['path', { d: 'M16 4 9.5 10.5' }],
      ['path', { d: 'M14 11.5v3a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 4 14.5v-7A1.5 1.5 0 0 1 5.5 6h3' }],
    ],
    remove: [
      ['path', { d: 'M5.5 5.5 14.5 14.5' }],
      ['path', { d: 'M14.5 5.5 5.5 14.5' }],
    ],
    chevron: [
      ['path', { d: 'M5.5 7.75 10 12.25l4.5-4.5' }],
    ],
  };

  const params = new URLSearchParams(location.search);
  const isPopup = params.get('popup') === '1';
  const forcedTheme = params.get('theme');
  if (isPopup) {
    document.body.setAttribute('data-popup', '');
  }

  $('nav-icon-servers').append(createSvg(ICONS.servers));
  $('nav-icon-shortcuts').append(createSvg(ICONS.shortcuts));
  $('nav-icon-appearance').append(createSvg(ICONS.appearance));
  $('nav-icon-advanced').append(createSvg(ICONS.advanced));
  $('nav-icon-about').append(createSvg(ICONS.about));
  $('open-tab').append(createSvg(ICONS.expand));
  $('active-banner-icon').append(createSvg(ICONS.check));
  $('toggle-tabs').append(createSvg(ICONS.chevron));

  const manifest = api.runtime?.getManifest?.();
  if (manifest?.version) {
    $('sidebar-version').textContent = `v${manifest.version}`;
    $('about-version').textContent = `Version ${manifest.version}`;
  }

  const VIEWS = ['servers', 'shortcuts', 'appearance', 'advanced', 'about'];
  let activeView = 'servers';
  let currentTabOrigin = null;
  let busy = false;
  let renderSeq = 0;
  let lastInstancesSig = '';
  let lastSuggestedSig = '';
  let lastOthersSig = '';

  function applyTheme(theme) {
    const mode = theme === 'dark' || theme === 'light' ? theme : 'system';
    if (mode === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = mode;
    for (const input of document.querySelectorAll('input[name="theme"]')) {
      input.checked = input.value === mode;
    }
  }

  if (forcedTheme === 'dark' || forcedTheme === 'light' || forcedTheme === 'system') {
    applyTheme(forcedTheme);
  }

  function setView(view) {
    if (isPopup) view = 'servers';
    if (!VIEWS.includes(view)) view = 'servers';
    activeView = view;
    showNotice();
    for (const name of VIEWS) {
      const pane = $(`view-${name}`);
      const btn = $(`nav-${name}`);
      const current = name === view;
      if (pane) pane.hidden = !current;
      if (btn) {
        if (current) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
      }
    }
  }

  if (!isPopup) {
    const initialView = params.get('view');
    if (initialView && VIEWS.includes(initialView)) setView(initialView);
    for (const btn of document.querySelectorAll('.nav-item[data-view]')) {
      btn.addEventListener('click', () => setView(btn.dataset.view));
    }
  }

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

  function formatHost(origin) {
    return origin.replace(/^https?:\/\//i, '');
  }

  function showNotice(text = '', kind = '') {
    const el = $('notice');
    el.textContent = text;
    el.hidden = !text;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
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

  async function readStorage() {
    const stored = await api.storage.local.get([INSTANCES_KEY, THEME_KEY, SWITCHER_KEY]);
    return {
      instances: Array.isArray(stored?.[INSTANCES_KEY]) ? stored[INSTANCES_KEY] : [],
      theme: stored?.[THEME_KEY] || 'system',
      switcherEnabled: stored?.[SWITCHER_KEY] !== false,
    };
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

  function setTabsDrawerOpen(open) {
    $('toggle-tabs').setAttribute('aria-expanded', String(open));
    $('other-tabs-drawer').hidden = !open;
  }

  function createAvatar(favIconUrl) {
    const box = document.createElement('div');
    box.className = 'avatar';
    const fallback = () => {
      box.replaceChildren(createSvg(ICONS.globe));
    };
    if (favIconUrl && /^https?:\/\//i.test(favIconUrl)) {
      const img = document.createElement('img');
      img.src = favIconUrl;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', fallback, { once: true });
      box.append(img);
    } else {
      fallback();
    }
    return box;
  }

  async function openServerOrigin(origin) {
    try {
      const tabs = await queryTabs({ url: `${origin}/*` });
      const target = tabs[0];
      if (target && typeof target.id === 'number' && api.tabs?.update) {
        await api.tabs.update(target.id, { active: true });
        if (typeof target.windowId === 'number' && api.windows?.update) {
          await api.windows.update(target.windowId, { focused: true }).catch(() => {});
        }
        if (isPopup) window.close();
        return;
      }
      if (api.tabs?.create) {
        await api.tabs.create({ url: origin });
        if (isPopup) window.close();
        return;
      }
    } catch {
      // fall through to window.open
    }
    window.open(origin, '_blank', 'noopener');
  }

  // Must invoke permissions.request before any await to preserve the browser user gesture.
  async function connectServer(origin, { apiUrl = '', apiVersion = '', triggerBtn = null } = {}) {
    if (busy) return false;
    busy = true;
    const connectBtn = $('connect');
    const advBtn = $('adv-connect');
    const prevLabel = triggerBtn ? triggerBtn.textContent : '';
    connectBtn.disabled = true;
    if (advBtn) advBtn.disabled = true;
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = 'Connecting…';
    }
    showNotice();
    try {
      const granted = await api.permissions.request({ origins: originsForPermission(origin, apiUrl) });
      if (!granted) {
        showNotice('Site access is needed to show the reaction picker in VK Teams.', 'error');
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
        showNotice(sync?.error || 'Saved server, but activation failed. Reload the VK Teams tab.', 'error');
      } else {
        showNotice(`Connected ${formatHost(origin)}. Hover any message in chat to react.`, 'ok');
      }
      await refresh({ force: true });
      return true;
    } catch (err) {
      showNotice(err?.message || 'Could not connect this server.', 'error');
      return false;
    } finally {
      busy = false;
      connectBtn.disabled = false;
      if (advBtn) advBtn.disabled = false;
      if (triggerBtn && triggerBtn.isConnected) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = prevLabel;
      }
    }
  }

  async function removeServer(origin, rowEl) {
    if (busy) return;
    busy = true;
    if (rowEl) rowEl.dataset.busy = 'true';
    try {
      const next = (await readInstances()).filter((entry) => entry.origin !== origin);
      await writeInstances(next);
      await sendMessage({ type: 'instances:sync' });
      showNotice(`Removed ${formatHost(origin)}.`);
      await refresh({ force: true });
    } catch (err) {
      showNotice(err?.message || 'Could not remove this server.', 'error');
      if (rowEl?.isConnected) delete rowEl.dataset.busy;
    } finally {
      busy = false;
    }
  }

  function renderCandidateRow(candidate) {
    const row = document.createElement('div');
    row.className = 'row-item';

    const info = document.createElement('div');
    info.className = 'row-info';

    const host = document.createElement('span');
    host.className = 'host';
    host.textContent = formatHost(candidate.origin);

    const meta = document.createElement('span');
    meta.className = 'meta';
    const subtitle = candidate.title && candidate.title !== host.textContent ? candidate.title : '';
    if (candidate.isCurrent) {
      const accent = document.createElement('span');
      accent.className = 'meta-accent';
      accent.textContent = 'This tab';
      meta.append(accent);
      if (subtitle) meta.append(document.createTextNode(` · ${subtitle}`));
    } else {
      meta.textContent = subtitle || candidate.origin;
    }
    info.append(host, meta);

    const actions = document.createElement('div');
    actions.className = 'row-actions';

    const enableBtn = document.createElement('button');
    enableBtn.type = 'button';
    enableBtn.className = candidate.score >= 2 ? 'btn-primary btn-sm' : 'btn-sm';
    enableBtn.textContent = 'Enable';
    enableBtn.addEventListener('click', () => void connectServer(candidate.origin, { triggerBtn: enableBtn }));
    actions.append(enableBtn);

    row.append(createAvatar(candidate.favIconUrl), info, actions);
    return row;
  }

  function renderInstanceRow(item, granted, favIconUrl) {
    const row = document.createElement('div');
    row.className = 'row-item';

    const info = document.createElement('div');
    info.className = 'row-info';

    const host = document.createElement('span');
    host.className = 'host';
    host.textContent = formatHost(item.origin);

    const meta = document.createElement('span');
    meta.className = 'meta';
    const dot = document.createElement('span');
    dot.className = granted ? 'dot' : 'dot warn';
    dot.setAttribute('aria-hidden', 'true');
    const statusText = document.createElement('span');
    const customLabel = item.apiUrl || item.apiVersion ? ' · Custom API' : '';
    statusText.textContent = `${granted ? 'Active' : 'Access needed'}${customLabel}`;
    meta.append(dot, statusText);

    info.append(host, meta);

    const actions = document.createElement('div');
    actions.className = 'row-actions';

    if (!granted) {
      const grantBtn = document.createElement('button');
      grantBtn.type = 'button';
      grantBtn.className = 'btn-primary btn-sm';
      grantBtn.textContent = 'Grant';
      grantBtn.addEventListener('click', () => void connectServer(item.origin, {
        apiUrl: item.apiUrl,
        apiVersion: item.apiVersion,
        triggerBtn: grantBtn,
      }));
      actions.append(grantBtn);
    } else {
      const openLink = document.createElement('a');
      openLink.className = 'icon-link btn-icon';
      openLink.href = item.origin;
      openLink.target = '_blank';
      openLink.rel = 'noopener';
      openLink.title = `Open ${formatHost(item.origin)}`;
      openLink.setAttribute('aria-label', `Open ${formatHost(item.origin)}`);
      openLink.append(createSvg(ICONS.open));
      openLink.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        void openServerOrigin(item.origin);
      });
      actions.append(openLink);
    }

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-icon danger';
    removeBtn.title = `Remove ${formatHost(item.origin)}`;
    removeBtn.setAttribute('aria-label', `Remove ${formatHost(item.origin)}`);
    removeBtn.append(createSvg(ICONS.remove));
    removeBtn.addEventListener('click', () => void removeServer(item.origin, row));
    actions.append(removeBtn);

    row.append(createAvatar(favIconUrl), info, actions);
    return row;
  }

  function renderEndpointRow(item) {
    const row = document.createElement('div');
    row.className = 'row-item';

    const info = document.createElement('div');
    info.className = 'row-info';

    const host = document.createElement('span');
    host.className = 'host';
    host.textContent = formatHost(item.origin);

    const meta = document.createElement('span');
    meta.className = 'meta';
    const apiOrigin = item.apiUrl || item.detectedApiUrl;
    const ver = item.apiVersion || item.detectedApiVersion;
    if (apiOrigin) {
      const mode = item.apiUrl ? 'custom' : 'auto';
      meta.textContent = `${formatHost(apiOrigin)}${ver ? ` · v${ver}` : ''} (${mode})`;
    } else {
      meta.textContent = `Auto-detect (default ${formatHost(deriveDefaultApiOrigin(item.origin))})`;
    }
    info.append(host, meta);
    row.append(createAvatar(''), info);
    return row;
  }

  async function resolveActiveTab() {
    if (!isPopup) return null;
    for (const query of [{ active: true, currentWindow: true }, { active: true, lastFocusedWindow: true }]) {
      const [tab] = await queryTabs(query);
      if (tab?.url || tab?.pendingUrl) return tab;
    }
    return null;
  }

  async function refresh({ force = false } = {}) {
    const seq = ++renderSeq;
    const [{ instances, theme, switcherEnabled }, tabs, activeTab] = await Promise.all([
      readStorage(),
      queryTabs({}),
      resolveActiveTab(),
    ]);
    if (seq !== renderSeq) return;

    if (!forcedTheme) applyTheme(theme);
    $('switcher-toggle').checked = switcherEnabled;

    const permissions = await Promise.all(instances.map((item) => hasPermission(item.origin)));
    if (seq !== renderSeq) return;

    const connected = new Set(instances.map((i) => i.origin));
    const faviconByOrigin = new Map();
    for (const tab of tabs) {
      const origin = originFromTabUrl(tab?.url || tab?.pendingUrl);
      if (origin && tab.favIconUrl && !faviconByOrigin.has(origin)) {
        faviconByOrigin.set(origin, tab.favIconUrl);
      }
    }

    const fromParam = originFromTabUrl(params.get('from'));
    currentTabOrigin = originFromTabUrl(activeTab?.url || activeTab?.pendingUrl) || fromParam;

    const banner = $('active-banner');
    if (currentTabOrigin && connected.has(currentTabOrigin)) {
      banner.hidden = false;
      $('active-banner-title').textContent = `Active on ${formatHost(currentTabOrigin)}`;
    } else {
      banner.hidden = true;
    }

    const hasServers = instances.length > 0;
    const navBadge = $('nav-servers-badge');
    navBadge.hidden = !hasServers;
    navBadge.textContent = String(instances.length);

    $('connected-section').hidden = !hasServers;
    $('sep-connected').hidden = !hasServers;
    $('adv-empty').hidden = hasServers;

    const instancesSig = instances.map((item, i) => (
      `${item.origin}|${permissions[i] ? 1 : 0}|${item.apiUrl || ''}|${item.apiVersion || ''}|${item.detectedApiUrl || ''}|${item.detectedApiVersion || ''}|${faviconByOrigin.get(item.origin) || ''}`
    )).join('\n');

    if (force || instancesSig !== lastInstancesSig) {
      lastInstancesSig = instancesSig;
      $('instances').replaceChildren(
        ...instances.map((item, i) => renderInstanceRow(item, permissions[i], faviconByOrigin.get(item.origin) || '')),
      );
      $('adv-endpoints').replaceChildren(...instances.map(renderEndpointRow));
    }

    // Open-tab candidates
    const byOrigin = new Map();
    if (currentTabOrigin && !connected.has(currentTabOrigin)) {
      const title = activeTab?.title || '';
      byOrigin.set(currentTabOrigin, {
        origin: currentTabOrigin,
        title,
        favIconUrl: activeTab?.favIconUrl || faviconByOrigin.get(currentTabOrigin) || '',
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
    const suggested = candidates.filter((c) => c.score >= 2);
    const others = candidates.filter((c) => c.score < 2).slice(0, 10);

    $('detected-section').hidden = suggested.length === 0;
    $('sep-detected').hidden = suggested.length === 0;
    const suggestedSig = suggested.map((c) => `${c.origin}|${c.title}|${c.score}|${c.isCurrent ? 1 : 0}|${c.favIconUrl}`).join('\n');
    if (force || suggestedSig !== lastSuggestedSig) {
      lastSuggestedSig = suggestedSig;
      $('suggested-tabs').replaceChildren(...suggested.map(renderCandidateRow));
    }

    const toggleTabsBtn = $('toggle-tabs');
    if (others.length) {
      toggleTabsBtn.hidden = false;
      $('toggle-tabs-label').textContent = `Pick from open tabs (${others.length})`;
      const othersSig = others.map((c) => `${c.origin}|${c.title}|${c.isCurrent ? 1 : 0}|${c.favIconUrl}`).join('\n');
      if (force || othersSig !== lastOthersSig) {
        lastOthersSig = othersSig;
        $('other-tabs').replaceChildren(...others.map(renderCandidateRow));
      }
    } else {
      toggleTabsBtn.hidden = true;
      setTabsDrawerOpen(false);
      if (lastOthersSig) {
        lastOthersSig = '';
        $('other-tabs').replaceChildren();
      }
    }
  }

  $('open-tab').addEventListener('click', () => {
    const url = currentTabOrigin
      ? `${api.runtime.getURL('setup.html')}?from=${encodeURIComponent(currentTabOrigin)}`
      : api.runtime.getURL('setup.html');
    api.tabs.create({ url });
    window.close();
  });

  $('toggle-tabs').addEventListener('click', () => {
    setTabsDrawerOpen($('other-tabs-drawer').hidden);
  });

  $('add-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    showNotice();
    const origin = normalizeOrigin($('web-url').value);
    if (!origin) {
      showNotice('Enter a valid server address, e.g. webim.company.com', 'error');
      $('web-url').focus();
      return;
    }
    const ok = await connectServer(origin);
    if (ok) $('web-url').value = '';
  });

  $('adv-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    showNotice();
    const origin = normalizeOrigin($('adv-web-url').value);
    if (!origin) {
      showNotice('Enter a valid VK Teams web address, e.g. webim.company.com', 'error');
      $('adv-web-url').focus();
      return;
    }
    const rawApi = $('adv-api-url').value.trim();
    const apiUrl = rawApi ? normalizeOrigin(rawApi) : '';
    if (rawApi && !apiUrl) {
      showNotice('Enter a valid API URL or leave it blank for auto-detection.', 'error');
      $('adv-api-url').focus();
      return;
    }
    const rawVer = $('adv-api-version').value.trim();
    if (rawVer && !/^\d+$/.test(rawVer)) {
      showNotice('API version must be a number (e.g. 125) or blank.', 'error');
      $('adv-api-version').focus();
      return;
    }
    const ok = await connectServer(origin, { apiUrl, apiVersion: rawVer, triggerBtn: $('adv-connect') });
    if (ok) {
      $('adv-web-url').value = '';
      $('adv-api-url').value = '';
      $('adv-api-version').value = '';
    }
  });

  for (const radio of document.querySelectorAll('input[name="theme"]')) {
    radio.addEventListener('change', async () => {
      if (!radio.checked) return;
      const next = radio.value;
      applyTheme(next);
      await api.storage.local.set({ [THEME_KEY]: next }).catch(() => {});
    });
  }

  $('switcher-toggle').addEventListener('change', async () => {
    const next = $('switcher-toggle').checked;
    await api.storage.local.set({ [SWITCHER_KEY]: next }).catch(() => {});
  });

  api.storage?.onChanged?.addListener((changes, area) => {
    if (area !== 'local') return;
    if (Object.hasOwn(changes, THEME_KEY) && !forcedTheme) {
      applyTheme(changes[THEME_KEY].newValue || 'system');
    }
    if (Object.hasOwn(changes, SWITCHER_KEY)) {
      $('switcher-toggle').checked = changes[SWITCHER_KEY].newValue !== false;
    }
    if (Object.hasOwn(changes, INSTANCES_KEY)) {
      void refresh();
    }
  });

  let tabRefreshTimer;
  const scheduleRefresh = () => {
    clearTimeout(tabRefreshTimer);
    tabRefreshTimer = setTimeout(() => void refresh(), 200);
  };
  api.tabs?.onUpdated?.addListener((_id, info) => {
    if (info.url || info.title || info.status === 'complete') scheduleRefresh();
  });
  api.tabs?.onRemoved?.addListener(scheduleRefresh);

  void refresh();
})();
