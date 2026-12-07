// The shadow root keeps the picker independent of VK Teams styles.
globalThis.VK_TEAMS_CHAT_PICKER = (() => {
  'use strict';

  const store = globalThis.VK_TEAMS_REACTIONS;
  const emojiBrowser = globalThis.VK_TEAMS_EMOJI;
  const PAGE_SIZE = 8;
  let active;
  let styles;

  function pickerStyles() {
    if (styles) return styles;
    styles = new CSSStyleSheet();
    styles.replaceSync(`
      :host {
        all: initial;
        position: fixed;
        z-index: 10000;
        width: min(376px, calc(100vw - 16px));
        color-scheme: light dark;
        font: 14px/1.4 system-ui, sans-serif;
        color: #162133;
        --surface: #fff;
        --border: #ccd5e2;
        --hover: #e5efff;
        --accent: #1b54ba;
      }
      @media (prefers-color-scheme: dark) {
        :host { color: #edf2fa; --surface: #202736; --border: #49566a; --hover: #2b4062; --accent: #9cc3ff; }
      }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      .panel {
        display: grid;
        gap: 8px;
        max-height: calc(100vh - 16px);
        overflow: auto;
        overscroll-behavior: contain;
        padding: 12px;
        border: 1px solid var(--border);
        border-radius: 12px;
        background: var(--surface);
        box-shadow: 0 8px 28px #0003;
      }
      h2, p { margin: 0; }
      h2 { font-size: 14px; }
      .tabs, .compact, .pager { display: flex; align-items: center; gap: 6px; }
      .tabs { border-bottom: 1px solid var(--border); padding-bottom: 6px; }
      .tabs button { flex: 1; border-color: transparent; }
      .compact { justify-content: space-between; }
      .section { display: grid; gap: 8px; }
      .preset { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px; }
      .hint, .notice { font-size: 12px; }
      .notice { padding: 6px 8px; border: 1px solid var(--border); border-radius: 7px; }
      .notice[data-error] { border-inline-start: 3px solid #d47534; }
      .pager button { min-width: 28px; min-height: 26px; padding: 1px 5px; }
      .filters { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 135px); gap: 6px; }
      button, input, select {
        min-width: 0;
        min-height: 32px;
        padding: 4px 8px;
        border: 1px solid var(--border);
        border-radius: 7px;
        color: inherit;
        background: var(--surface);
        font: inherit;
      }
      button, select { cursor: pointer; }
      button:not(:disabled):hover, button[aria-pressed="true"] { background: var(--hover); }
      button[aria-pressed="true"] { border-color: var(--accent); }
      button:disabled, input:disabled, select:disabled { cursor: default; opacity: .55; }
      :focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
      .grid { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 3px; }
      .emoji {
        height: 36px;
        overflow: hidden;
        padding: 0;
        border-color: transparent;
        font: 23px/1 "VK Teams Picker Emoji", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif;
      }
      .emoji.removable { position: relative; }
      .remove-badge {
        position: absolute;
        inset-block-start: 0;
        inset-inline-end: 0;
        display: grid;
        place-items: center;
        width: 15px;
        height: 15px;
        border-radius: 50%;
        color: #fff;
        background: #b3261e;
        font: 600 12px/1 system-ui, sans-serif;
        opacity: 0;
        pointer-events: none;
      }
      .removable:hover .remove-badge, .removable:focus-visible .remove-badge { opacity: 1; }
      @media (hover: none) { .remove-badge { opacity: 1; } }
      #name { width: 100%; }
      #catalog-scroll { max-height: min(198px, 30vh); overflow-y: auto; overscroll-behavior: contain; padding: 4px; }
      @media (max-width: 315px) { .grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
    `);
    return styles;
  }

  function close(restoreFocus = false) {
    if (!active) return;
    const { host, anchor, observer } = active;
    active = null;
    observer.disconnect();
    document.removeEventListener('pointerdown', onOutsidePointerDown, true);
    window.removeEventListener('resize', position);
    host.remove();
    anchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus && anchor.isConnected) anchor.focus();
  }

  function onOutsidePointerDown(event) {
    const path = event.composedPath();
    if (active && !path.includes(active.host) && !path.includes(active.anchor)) close();
  }

  function position() {
    if (!active) return;
    const { host, anchor } = active;
    const anchorRect = anchor.getBoundingClientRect();
    if (anchorRect.width && anchorRect.height) active.anchorRect = anchorRect;
    const rect = active.anchorRect;
    const { width, height } = host.getBoundingClientRect();
    const right = window.innerWidth - width - 8;
    const left = rect.right + 8 <= right ? rect.right + 8 : rect.left - width - 8;
    host.style.left = `${Math.max(8, Math.min(left, right))}px`;
    host.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - height - 8))}px`;
  }

  function mountList(grid, pager, onPick, editing = false) {
    pager.innerHTML = `
      <button type="button" aria-label="Previous preset emoji">‹</button>
      <span class="hint" aria-live="polite"></span>
      <button type="button" aria-label="Next preset emoji">›</button>
    `;
    const [previous, count, next] = pager.children;
    let items = [];
    let page = 0;
    function paint() {
      const last = Math.max(0, Math.ceil(items.length / PAGE_SIZE) - 1);
      page = Math.max(0, Math.min(page, last));
      const start = page * PAGE_SIZE;
      grid.replaceChildren(...items.slice(start, start + PAGE_SIZE).map((emoji, index) => {
        const item = emojiBrowser.button(emoji, editing ? `Remove ${emojiBrowser.nameOf(emoji)}` : undefined);
        if (editing) {
          item.classList.add('removable');
          const badge = document.createElement('span');
          badge.className = 'remove-badge';
          badge.setAttribute('aria-hidden', 'true');
          badge.textContent = '×';
          item.append(badge);
        }
        item.addEventListener('click', () => {
          onPick(emoji);
          if (editing && !item.isConnected) (grid.children[index] ?? grid.lastElementChild ?? grid.getRootNode().getElementById('search'))?.focus();
        });
        return item;
      }));
      pager.hidden = last === 0;
      previous.disabled = page === 0;
      next.disabled = page === last;
      count.textContent = `${page + 1} / ${last + 1}`;
    }
    previous.addEventListener('click', () => { page--; paint(); });
    next.addEventListener('click', () => { page++; paint(); });
    return (values, location) => {
      items = values;
      if (location === 'first') page = 0;
      if (location === 'last') page = Math.ceil(items.length / PAGE_SIZE) - 1;
      paint();
    };
  }

  function toggle(anchor, onPick) {
    const alreadyOpen = active?.anchor === anchor;
    close();
    if (alreadyOpen) return;
    void emojiBrowser.loadFont();

    const host = document.createElement('div');
    host.className = 'vk-custom-emoji-picker';
    const root = host.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [pickerStyles()];
    root.innerHTML = `
      <section class="panel" role="dialog" aria-label="Choose an emoji reaction">
        <div class="tabs" role="group" aria-label="Picker mode">
          <button id="react-tab" type="button" aria-pressed="true">React</button>
          <button id="settings-tab" type="button" aria-pressed="false" disabled>Settings</button>
        </div>
        <div class="preset">
          <label for="preset">Preset</label><select id="preset" disabled></select>
          <button id="new" type="button" hidden>New</button>
        </div>
        <p id="status" class="notice" role="status">Loading presets…</p>
        <div id="react" class="section">
          <div class="compact"><span id="reaction-count" class="hint"></span><div id="quick-pages" class="pager" hidden></div></div>
          <div id="quick" class="grid"></div>
          <p class="hint">The first reaction sets the preset for this message. VK Teams’ built-in picker shows up to the first 6 emoji; the extension can pick from the full preset used on that message.</p>
        </div>
        <div id="settings" class="section" hidden>
          <input id="name" type="text" aria-label="Preset name" placeholder="Preset name" maxlength="48">
          <div class="compact"><h2 id="draft-title">Preset emoji</h2><div id="draft-pages" class="pager"></div></div>
          <div id="draft" class="grid"></div>
          <p class="hint">Put the emoji everyone should see first. Click an emoji above to remove it, or pick one from the catalog to add it.</p>
          <div class="compact">
            <button id="delete" type="button">Delete</button>
            <div><button id="clear" type="button">Clear</button> <button id="discard" type="button">Discard</button> <button id="save" type="button">Save</button></div>
          </div>
          <h2>Emoji catalog</h2>
          <div class="filters">
            <input id="search" type="search" aria-label="Search emoji" placeholder="Search emoji…">
            <select id="category" aria-label="Emoji category"><option value="">All categories</option></select>
          </div>
          <div class="compact">
            <p id="results" class="hint" role="status"></p>
            <div id="catalog-pages" class="pager" hidden>
              <button id="catalog-prev" type="button" aria-label="Previous catalog page">‹</button>
              <button id="catalog-next" type="button" aria-label="Next catalog page">›</button>
            </div>
          </div>
          <div id="catalog-scroll"><div id="emoji-grid" class="grid"></div></div>
        </div>
      </section>
    `;
    const $ = (id) => root.getElementById(id);
    const preset = $('preset');
    const name = $('name');
    const status = $('status');
    const deleteButton = $('delete');
    let state = store.value;
    let ready = false;
    let editing = false;
    let busy = false;
    let draftId;
    let draft = new Set();
    let confirmingDelete = false;
    let refreshCatalog;

    const currentPreset = () => state.presets.find(({ id }) => id === state.activeId);
    const dirty = () => {
      const saved = currentPreset();
      return draftId !== saved.id || name.value.trim() !== saved.name || draft.size !== saved.emojis.length ||
        [...draft].some((emoji, i) => emoji !== saved.emojis[i]);
    };
    const renderReact = mountList($('quick'), $('quick-pages'), pick);
    const renderDraft = mountList($('draft'), $('draft-pages'), toggleEmoji, true);

    function showStatus(text, error = false) {
      status.textContent = text;
      status.hidden = !text;
      status.toggleAttribute('data-error', error);
    }

    function updateControls() {
      const modified = editing && dirty();
      preset.disabled = !ready || busy || modified;
      $('react-tab').disabled = busy || modified;
      $('settings-tab').disabled = !ready || busy;
      $('new').disabled = busy || modified;
      name.disabled = busy;
      $('save').disabled = busy || !modified || !draft.size || !name.value.trim();
      $('discard').disabled = busy || !modified;
      $('clear').disabled = busy || !draft.size;
      deleteButton.disabled = busy || modified || state.presets.length < 2;
      deleteButton.textContent = confirmingDelete ? 'Confirm delete' : 'Delete';
    }

    function renderPresets() {
      preset.replaceChildren(...state.presets.map(({ id, name: label }) => new Option(label, id)));
      if (editing && draftId === null) preset.add(new Option('New preset', ''));
      preset.value = editing && draftId === null ? '' : state.activeId;
      $('reaction-count').textContent = `${currentPreset().emojis.length.toLocaleString()} emoji in this preset`;
      renderReact(currentPreset().emojis, 'first');
      updateControls();
    }

    function renderEditor(location) {
      $('draft-title').textContent = `Preset emoji · ${draft.size.toLocaleString()}`;
      renderDraft([...draft], location);
      refreshCatalog?.();
      updateControls();
    }

    function resetDraft() {
      const saved = currentPreset();
      draftId = saved.id;
      name.value = saved.name;
      draft = new Set(saved.emojis);
      confirmingDelete = false;
      if (editing) renderEditor('first');
    }

    function toggleEmoji(emoji) {
      if (busy) return;
      const added = !draft.delete(emoji);
      if (added) draft.add(emoji);
      confirmingDelete = false;
      showStatus('');
      renderEditor(added ? 'last' : undefined);
    }

    function setMode(next) {
      editing = next;
      $('react-tab').setAttribute('aria-pressed', String(!editing));
      $('settings-tab').setAttribute('aria-pressed', String(editing));
      $('react').hidden = editing;
      $('settings').hidden = !editing;
      $('new').hidden = !editing;
      showStatus('');
      resetDraft();
      if (editing && !refreshCatalog) {
        refreshCatalog = emojiBrowser.mount({
          search: $('search'), category: $('category'), scroll: $('catalog-scroll'), grid: $('emoji-grid'),
          pager: $('catalog-pages'), previous: $('catalog-prev'), next: $('catalog-next'), status: $('results'),
          onPick: toggleEmoji, isSelected: (emoji) => draft.has(emoji),
        });
      }
      renderPresets();
    }

    async function persist(next, message = '') {
      busy = true;
      updateControls();
      try {
        state = await store.save(next);
        resetDraft();
        showStatus(message);
      } catch {
        confirmingDelete = false;
        showStatus('Could not save presets. Try again.', true);
      } finally {
        busy = false;
        renderPresets();
      }
    }

    async function pick(emoji) {
      if (busy || !ready || editing) return;
      const { emojis } = currentPreset();
      if (!emojis.includes(emoji)) return;
      busy = true;
      updateControls();
      showStatus(`Sending ${emoji}…`);
      let failure;
      try {
        failure = await onPick(emoji, emojis);
      } catch {
        failure = 'Couldn’t send the reaction. Try again.';
      }
      if (active?.host !== host) return;
      busy = false;
      if (!failure) close(true);
      else {
        updateControls();
        showStatus(failure, true);
      }
    }

    $('react-tab').addEventListener('click', () => setMode(false));
    $('settings-tab').addEventListener('click', () => {
      if (!editing) setMode(true);
    });
    preset.addEventListener('change', () => {
      showStatus('');
      void persist({ ...store.value, activeId: preset.value });
    });
    $('new').addEventListener('click', () => {
      draftId = null;
      name.value = '';
      draft.clear();
      confirmingDelete = false;
      showStatus('');
      renderEditor('first');
      renderPresets();
      name.focus();
    });
    name.addEventListener('input', () => {
      confirmingDelete = false;
      showStatus('');
      updateControls();
    });
    $('clear').addEventListener('click', () => {
      draft.clear();
      confirmingDelete = false;
      showStatus('');
      renderEditor('first');
    });
    $('discard').addEventListener('click', () => {
      resetDraft();
      showStatus('');
      renderPresets();
    });
    $('save').addEventListener('click', () => {
      const entry = { id: draftId ?? crypto.randomUUID(), name: name.value.trim(), emojis: [...draft] };
      const presets = [...store.value.presets];
      const index = presets.findIndex(({ id }) => id === entry.id);
      if (index === -1) presets.push(entry);
      else presets[index] = entry;
      void persist({ activeId: entry.id, presets }, 'Preset saved.');
    });
    deleteButton.addEventListener('click', () => {
      if (!confirmingDelete) {
        confirmingDelete = true;
        updateControls();
        showStatus(`Delete “${currentPreset().name}”? Click Confirm delete to proceed.`);
        return;
      }
      const presets = store.value.presets.filter(({ id }) => id !== currentPreset().id);
      if (presets.length) void persist({ activeId: presets[0].id, presets }, 'Preset deleted.');
    });

    host.addEventListener('click', (event) => event.stopPropagation());
    host.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    });
    document.body.append(host);
    const observer = new ResizeObserver(position);
    active = { host, anchor, observer, anchorRect: anchor.getBoundingClientRect() };
    anchor.setAttribute('aria-expanded', 'true');
    observer.observe(host);
    position();
    document.addEventListener('pointerdown', onOutsidePointerDown, true);
    window.addEventListener('resize', position);
    void store.ready.then(() => {
      if (active?.host !== host) return;
      state = store.value;
      ready = true;
      resetDraft();
      renderPresets();
      showStatus('');
    });
  }

  return { toggle };
})();
