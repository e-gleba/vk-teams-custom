// In-chat picker and preset settings, isolated from VK Teams styles.
globalThis.VK_TEAMS_CHAT_PICKER = (() => {
  'use strict';

  const store = globalThis.VK_TEAMS_REACTIONS;
  const emoji = globalThis.VK_TEAMS_EMOJI;
  const { ALL, NATIVE_SLOTS, base, sameList } = store;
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
        width: min(408px, calc(100vw - 16px));
        color-scheme: light dark;
        font: 14px/1.4 system-ui, sans-serif;
        color: #182230;
        --surface: #fff;
        --muted: #596778;
        --border: #dce2e9;
        --raised: #f2f5f8;
        --accent: #1558ad;
        --selected: #e4effc;
        --emoji-font: "VK Teams Picker Emoji", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif;
      }
      @media (prefers-color-scheme: dark) {
        :host {
          color: #edf2fa; --surface: #202733; --muted: #aab7c8; --border: #3b495b;
          --raised: #2b3442; --accent: #a7ccff; --selected: #2d435e;
        }
      }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      h2, p { margin: 0; }
      h2 { font-size: 14px; }
      .panel {
        display: flex;
        flex-direction: column;
        gap: 8px;
        height: min(450px, calc(100dvh - 16px));
        overflow: auto;
        overscroll-behavior: contain;
        padding: 12px;
        border: 1px solid var(--border);
        border-radius: 12px;
        background: var(--surface);
        box-shadow: 0 4px 24px rgba(0, 0, 0, .16);
      }
      .section, .browser { display: grid; gap: 8px; min-width: 0; }
      #reaction-browser { display: flex; flex: 1; flex-direction: column; min-height: 0; }
      #reaction-browser > :not(.emoji-scroll), .header, .notice { flex-shrink: 0; }
      #settings { flex: 1; align-content: start; min-height: 0; overflow: auto; padding: 3px; }
      .header, .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .row { flex-wrap: wrap; }
      .hint { color: var(--muted); font-size: 12px; }
      .notice { padding: 6px 8px; background: var(--raised); border-radius: 8px; font-size: 12px; }
      .notice[data-error] { border-inline-start: 3px solid #d47534; }
      .choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(145px, 100%), 1fr)); gap: 8px; }
      .field { display: grid; gap: 4px; font-weight: 600; }
      .card { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--border); border-radius: 10px; }
      button, input, select {
        min-width: 0;
        min-height: 34px;
        padding: 4px 8px;
        border: 1px solid var(--border);
        border-radius: 8px;
        color: inherit;
        background: var(--surface);
        font: inherit;
        transition: background-color .12s, color .12s;
      }
      button, select { cursor: pointer; }
      button:not(:disabled):hover { background: var(--raised); }
      button[aria-pressed="true"], .primary { color: var(--accent); background: var(--selected); }
      button:disabled, input:disabled, select:disabled { cursor: default; opacity: .55; }
      #mode { border-color: transparent; background: transparent; color: var(--accent); }
      #mode:not(:disabled):hover { background: var(--raised); }
      :focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
      .search {
        display: flex;
        align-items: center;
        gap: 6px;
        padding-inline: 10px 4px;
        background: var(--raised);
        border-radius: 999px;
        color: var(--muted);
      }
      .search svg { width: 18px; flex: none; }
      .search input { flex: 1; border: 0; background: transparent; color: inherit; }
      .search:focus-within { outline: 2px solid var(--accent); }
      .search input:focus { outline: 0; color: var(--accent); }
      .categories { display: flex; gap: 3px; overflow-x: auto; padding: 3px; scrollbar-width: thin; }
      .categories .emoji { flex: 0 0 33px; font-size: 18px; }
      .categories svg { display: block; width: 22px; margin: auto; }
      .results > section { display: flow-root; padding-block: 2px 6px; }
      .catalog-grid { position: relative; }
      .catalog-row {
        position: absolute;
        inset-inline: 0;
        display: grid;
        grid-template-columns: repeat(var(--emoji-columns, 1), minmax(0, 1fr));
        gap: 2px;
      }
      .emoji {
        height: 36px;
        overflow: hidden;
        padding: 0;
        border-color: transparent;
        font: 23px/1 var(--emoji-font);
      }
      .emoji-scroll {
        position: relative;
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        overflow-anchor: none;
        overscroll-behavior: contain;
        scrollbar-gutter: stable;
        padding: 3px;
      }
      #editor-browser .emoji-scroll { height: min(170px, 28dvh); }
      .group-title { margin-bottom: 4px; color: var(--muted); font-size: 12px; }
      .group-note { margin-bottom: 6px; }
      .empty { display: grid; place-content: center; min-height: 100%; padding: 14px 8px; text-align: center; }
      .preview { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-height: 30px; }
      .preview span { padding-inline: 3px; font: 22px/1.2 var(--emoji-font); }
      .preview button { width: 36px; }
      .actions { display: flex; flex-wrap: wrap; gap: 6px; }
    `);
    return styles;
  }

  function close(restoreFocus = false) {
    if (!active) return;
    const { host, anchor, observer, cleanup } = active;
    active = null;
    cleanup();
    observer.disconnect();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('scroll', reposition, true);
    window.removeEventListener('resize', position);
    host.remove();
    anchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus && anchor.isConnected) anchor.focus();
  }

  function outside(event) {
    const path = event.composedPath();
    if (active && !path.includes(active.host) && !path.includes(active.anchor)) close();
  }

  function reposition(event) {
    if (active && !event.composedPath().includes(active.host)) position();
  }

  function position() {
    if (!active) return;
    const { host, anchor } = active;
    if (!anchor.isConnected) return close();
    const rect = anchor.getBoundingClientRect();
    if (rect.width && rect.height) active.anchorRect = rect;
    const { width, height } = host.getBoundingClientRect();
    const maxLeft = window.innerWidth - width - 8;
    const edge = active.anchorRect;
    const left = edge.right + 8 <= maxLeft ? edge.right + 8 : edge.left - width - 8;
    host.style.left = `${Math.max(8, Math.min(left, maxLeft))}px`;
    host.style.top = `${Math.max(8, Math.min(edge.top, window.innerHeight - height - 8))}px`;
  }

  function toggle(anchor, send) {
    const alreadyOpen = active?.anchor === anchor;
    close();
    if (alreadyOpen) return;
    void emoji.loadFont();

    const host = document.createElement('div');
    host.className = 'vk-custom-emoji-picker';
    const root = host.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [pickerStyles()];
    root.innerHTML = `
      <section id="panel" class="panel" role="dialog" aria-labelledby="title" tabindex="-1">
        <header class="header"><h2 id="title">Emoji reactions</h2><button id="mode" type="button" disabled>Settings</button></header>
        <p id="status" class="notice" role="status">Loading reactions…</p>
        <div id="reaction-browser" class="browser" hidden></div>
        <div id="settings" class="section" hidden>
          <div class="choices">
            <label class="field">Available emoji<select id="available"></select></label>
            <label class="field">Visible preset<select id="visible" aria-describedby="visibility-hint"></select></label>
          </div>
          <section class="card" aria-label="Built-in VK Teams picker preview">
            <h2>Shown in VK Teams’ built-in picker</h2>
            <div id="native-preview" class="preview"></div>
            <p id="visibility-hint" class="hint"></p>
            <p class="hint">Applies when you add the first reaction to a message.</p>
          </section>
          <section class="card" aria-labelledby="presets-title">
            <div class="row"><h2 id="presets-title">Presets</h2><button id="new" type="button">New preset</button></div>
            <select id="manage" aria-label="Preset to edit"></select>
            <div id="default-pack" class="section">
              <div id="default-preview" class="preview"></div>
              <p class="hint">Default is built in. Create a new preset to customize your shortcuts.</p>
            </div>
            <div id="editor" class="section" hidden>
              <input id="name" type="text" aria-label="Preset name" placeholder="Preset name" maxlength="48">
              <p id="draft-title" class="hint"></p>
              <div id="draft-preview" class="preview"></div>
              <p class="hint">The first six added are shown in the built-in picker. Click emoji to toggle them.</p>
              <div class="row">
                <button id="delete" type="button">Delete</button>
                <div class="actions"><button id="clear" type="button">Clear</button><button id="discard" type="button">Discard</button><button id="save" type="button" class="primary">Save preset</button></div>
              </div>
              <div id="editor-browser" class="browser"></div>
            </div>
          </section>
          <section class="card" aria-labelledby="history-title">
            <div class="row">
              <div><h2 id="history-title">Reaction history</h2><p class="hint">Saved only in this browser.</p></div>
              <button id="clear-history" type="button">Clear history</button>
            </div>
          </section>
        </div>
      </section>`;
    const $ = (id) => root.getElementById(id);
    const panel = $('panel');
    const mode = $('mode');
    const available = $('available');
    const visible = $('visible');
    const manage = $('manage');
    const name = $('name');
    const status = $('status');
    let state = store.value;
    let settings = false;
    let busy = false;
    let managedId = base.id;
    let draft = new Set();
    let confirmingDelete = false;
    let reactions;
    let catalog;

    const presets = () => [base, ...state.presets];
    const find = (id) => state.presets.find((preset) => preset.id === id) ?? base;
    const showsAll = () => state.availableId === ALL;
    const nativePreset = () => find(showsAll() ? state.visibleId : state.availableId);
    const managedPreset = () => find(managedId);
    const modified = () => settings && (managedId === null || name.value.trim() !== managedPreset().name || !sameList([...draft], managedPreset().emojis));

    function notify(text = '', error = false) {
      status.textContent = text;
      status.hidden = !text;
      status.toggleAttribute('data-error', error);
    }

    function updateControls() {
      const dirty = modified();
      mode.disabled = busy || dirty;
      available.disabled = manage.disabled = $('new').disabled = busy || dirty;
      visible.disabled = busy || dirty || !showsAll();
      name.disabled = busy;
      $('save').disabled = busy || !dirty || !name.value.trim() || !draft.size;
      $('discard').disabled = busy || !dirty;
      $('clear').disabled = busy || !draft.size;
      $('clear-history').disabled = busy || !store.history.length;
      $('delete').hidden = managedId === null;
      $('delete').disabled = busy || dirty;
      $('delete').textContent = confirmingDelete ? 'Confirm delete' : 'Delete';
    }

    function options(select, choices, selected, disabled = () => false) {
      select.replaceChildren(...choices.map(({ id, name: label, emojis }) => {
        const option = new Option(label, id, false, selected === id);
        option.disabled = disabled(emojis);
        if (option.disabled) option.textContent += ` (needs ${NATIVE_SLOTS})`;
        return option;
      }));
    }

    function renderChoices() {
      const all = showsAll();
      const list = presets();
      const pack = nativePreset();
      options(available, [{ id: ALL, name: 'All emoji' }, ...list], state.availableId);
      options(visible, list, pack.id, (items) => all && items.length < NATIVE_SLOTS);
      $('visibility-hint').textContent = all
        ? `All emoji stay available. Choose a preset with at least ${NATIVE_SLOTS} emoji to set the shortcuts.`
        : 'When availability is limited, the same preset supplies the shortcuts.';
      renderPreview($('native-preview'), pack.emojis);
    }

    function renderPreview(container, items) {
      container.replaceChildren(...items.slice(0, NATIVE_SLOTS).map((item) => {
        const span = document.createElement('span');
        span.textContent = item;
        return span;
      }));
    }

    function renderDraft() {
      const items = [...draft];
      $('draft-title').textContent = `${items.length.toLocaleString()} selected · First ${Math.min(items.length, NATIVE_SLOTS)} shown below`;
      $('draft-preview').replaceChildren(...items.slice(0, NATIVE_SLOTS).map((item, index) => {
        const button = emoji.button(item, `Remove ${item}`);
        button.addEventListener('click', () => {
          if (busy) return;
          toggleEmoji(item);
          ($('draft-preview').children[index] ?? $('draft-preview').lastElementChild ?? catalog.search).focus();
        });
        return button;
      }));
      catalog?.refreshSelection();
      updateControls();
    }

    function selectManaged(id) {
      managedId = id;
      const preset = id === null ? nativePreset() : managedPreset();
      name.value = id === null ? '' : preset.name;
      draft = new Set(preset.emojis);
      confirmingDelete = false;
      const list = presets();
      if (id === null) list.push({ id: '', name: 'New preset' });
      options(manage, list, id ?? '');
      const editable = id !== base.id;
      $('editor').hidden = !editable;
      $('default-pack').hidden = editable;
      if (editable && !catalog) {
        catalog = emoji.mount($('editor-browser'), {
          label: 'Search emoji to add to the preset', onPick: toggleEmoji, isSelected: (item) => draft.has(item),
        });
        catalog.setPack([]);
      }
      if (editable) renderDraft();
      else updateControls();
    }

    function toggleEmoji(item) {
      if (busy) return;
      if (!draft.delete(item)) draft.add(item);
      confirmingDelete = false;
      notify();
      renderDraft();
    }

    function renderReactions() {
      const all = showsAll();
      const preset = nativePreset();
      reactions.setPack(all ? preset.emojis.slice(0, NATIVE_SLOTS) : preset.emojis, {
        full: all, name: all ? 'Quick reactions' : preset.name, history: store.history,
      });
    }

    async function persist(patch, message, nextManaged) {
      busy = true;
      updateControls();
      try {
        state = await store.save({ ...store.value, ...patch });
        if (active?.host !== host) return;
        renderChoices();
        if (nextManaged !== undefined) selectManaged(nextManaged);
        renderReactions();
        notify(message);
      } catch {
        renderChoices();
        notify('Could not save settings. Try again.', true);
      } finally {
        busy = false;
        updateControls();
      }
    }

    async function pick(item) {
      if (busy || settings) return;
      const pack = nativePreset().emojis;
      const payload = showsAll() ? emoji.withCatalog(pack.slice(0, NATIVE_SLOTS)) : pack;
      busy = true;
      updateControls();
      notify(`Sending ${item}…`);
      let failure;
      try {
        failure = await send(item, payload);
      } catch {
        failure = 'Couldn’t send the reaction. Try again.';
      }
      if (!failure) await store.recordUsage(item).catch(() => {});
      if (active?.host !== host) return;
      busy = false;
      if (!failure) close(true);
      else {
        updateControls();
        notify(failure, true);
      }
    }

    mode.addEventListener('click', () => {
      settings = !settings;
      $('title').textContent = settings ? 'Reaction settings' : 'Emoji reactions';
      mode.textContent = settings ? 'Back to emoji' : 'Settings';
      $('settings').hidden = !settings;
      $('reaction-browser').hidden = settings;
      confirmingDelete = false;
      notify();
      updateControls();
    });
    $('clear-history').addEventListener('click', async () => {
      busy = true;
      updateControls();
      try {
        await store.clearHistory();
        if (active?.host === host) {
          renderReactions();
          notify('Reaction history cleared.');
        }
      } catch {
        notify('Could not clear reaction history. Try again.', true);
      } finally {
        busy = false;
        updateControls();
      }
    });
    available.addEventListener('change', () => void persist({ availableId: available.value }));
    visible.addEventListener('change', () => void persist({ visibleId: visible.value }));
    manage.addEventListener('change', () => { selectManaged(manage.value); notify(); });
    $('new').addEventListener('click', () => { selectManaged(null); notify(); name.focus(); });
    name.addEventListener('input', () => { confirmingDelete = false; notify(); updateControls(); });
    $('clear').addEventListener('click', () => { draft.clear(); confirmingDelete = false; notify(); renderDraft(); });
    $('discard').addEventListener('click', () => { selectManaged(managedId ?? base.id); notify(); });
    $('save').addEventListener('click', () => {
      const id = managedId ?? crypto.randomUUID();
      const list = new Map(store.value.presets.map((preset) => [preset.id, preset]));
      list.set(id, { id, name: name.value.trim(), emojis: [...draft] });
      void persist({ presets: [...list.values()] }, 'Preset saved.', id);
    });
    $('delete').addEventListener('click', () => {
      if (!confirmingDelete) {
        confirmingDelete = true;
        updateControls();
        notify(`Delete “${managedPreset().name}”? Click Confirm delete to proceed.`);
        return;
      }
      void persist({ presets: store.value.presets.filter(({ id }) => id !== managedId) }, 'Preset deleted.', base.id);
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
    active = { host, anchor, observer, anchorRect: anchor.getBoundingClientRect(), cleanup() { reactions?.disconnect(); catalog?.disconnect(); } };
    anchor.setAttribute('aria-expanded', 'true');
    observer.observe(host);
    position();
    panel.focus({ preventScroll: true });
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', position);
    void store.ready.then(() => {
      if (active?.host !== host) return;
      state = store.value;
      reactions = emoji.mount($('reaction-browser'), { label: 'Search available emoji', onPick: pick, showHistory: true });
      $('reaction-browser').hidden = false;
      renderReactions();
      renderChoices();
      renderPreview($('default-preview'), base.emojis);
      selectManaged(base.id);
      notify();
    });
  }

  return { toggle };
})();
