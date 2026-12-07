// Shared, scrollable emoji catalog with virtualized rows.
globalThis.VK_TEAMS_EMOJI = (() => {
  'use strict';

  const ROW_HEIGHT = 38;
  const MIN_CELL_WIDTH = 38;
  const OVERSCAN = 3;
  const clock = { name: 'Frequently used', icon: '' };
  const shortcuts = { name: 'Quick reactions', icon: '◉' };
  const icons = {
    'Smileys & Emotion': '😀', 'People & Body': '👋', Component: '👩🏽‍🦰',
    'Animals & Nature': '🐻', 'Food & Drink': '🍎', 'Travel & Places': '🚗',
    Activities: '⚽', Objects: '💡', Symbols: '❤️', Flags: '🏳️',
  };
  const aliases = new Map([
    ['👍', 'thumbsup like'], ['👎', 'thumbsdown dislike'], ['❤️', 'love'],
    ['🤬', 'swear cursing angry'], ['😮', 'wow surprised'], ['🤣', 'rofl lol'],
    ['😂', 'joy lol'], ['🔥', 'lit'], ['💩', 'poop'], ['🙏', 'pray thanks'],
  ]);
  const normalize = (text) => text.toLowerCase().replace(/\uFE0F/g, '').replace(/[\s:_-]+/g, ' ').trim();
  let groups;
  let byEmoji;
  let fontLoad;

  function loadFont() {
    if (!fontLoad) {
      const runtime = (globalThis.browser ?? globalThis.chrome).runtime;
      fontLoad = fetch(runtime.getURL('Noto-COLRv1.woff2')).then(async (response) => {
        if (!response.ok) throw new Error('Emoji font unavailable');
        const face = new FontFace('VK Teams Picker Emoji', await response.arrayBuffer());
        document.fonts.add(await face.load());
      }).catch(() => { fontLoad = undefined; });
    }
    return fontLoad;
  }

  function entry(emoji, name = emoji) {
    const label = normalize(name);
    return { emoji, name, glyph: normalize(emoji), terms: `${label} ${label.replaceAll(' ', '')} ${aliases.get(emoji) ?? ''}` };
  }

  function index() {
    if (groups) return;
    byEmoji = new Map();
    groups = Object.entries(globalThis.VK_TEAMS_EMOJI_GROUPS).map(([key, pairs]) => {
      const entries = [];
      for (const [emoji, label] of pairs) {
        if (byEmoji.has(emoji)) continue;
        const item = entry(emoji, label);
        byEmoji.set(emoji, item);
        entries.push(item);
      }
      const name = key === 'Component' ? 'Skin tones & hair' : key;
      const note = key === 'Component' ? 'These are standalone modifiers. For complete emoji with skin tones or hair styles, browse People & Body.' : '';
      return { name, entries, icon: icons[key] ?? '•', note };
    });
  }

  function withCatalog(prefix) {
    index();
    return [...new Set([...prefix, ...byEmoji.keys()])];
  }

  function button(emoji, label) {
    index();
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'emoji';
    item.textContent = emoji;
    item.title = label ?? byEmoji.get(emoji)?.name ?? emoji;
    item.setAttribute('aria-label', item.title);
    return item;
  }

  function mount(root, { onPick, isSelected, label, showHistory = false }) {
    index();
    root.innerHTML = `
      <label class="search">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
        <input type="search" placeholder="Search emoji" autocomplete="off" spellcheck="false">
      </label>
      <div class="categories" role="group" aria-label="Jump to emoji section"></div>
      <div class="emoji-scroll">
        <div class="results"></div>
        <p class="empty hint" role="status" hidden>No emoji found.</p>
      </div>`;
    const search = root.querySelector('input');
    const categories = root.querySelector('.categories');
    const scroll = root.querySelector('.emoji-scroll');
    const results = root.querySelector('.results');
    const empty = root.querySelector('.empty');
    search.setAttribute('aria-label', label);
    let pack = { entries: [], full: true, name: '' };
    let frequent = [];
    let sections = [];
    let columns = 0;
    let frame = 0;
    let active;
    const spacer = document.createElement('div');
    spacer.setAttribute('aria-hidden', 'true');
    const links = new Map((showHistory ? [clock, shortcuts, ...groups] : groups).map((category) => {
      const item = button(category.icon, category.name);
      if (category === clock) {
        item.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
      }
      item.addEventListener('click', () => {
        const target = sections.find((section) => section.category === category);
        if (!target) return;
        scroll.scrollTop = target.element.offsetTop - scroll.firstElementChild.offsetTop;
        renderViewport();
      });
      categories.append(item);
      return [category, item];
    }));

    function paintSelection(item) {
      if (isSelected) item.setAttribute('aria-pressed', String(isSelected(item.dataset.emoji)));
    }

    function makeSection(category, name, entries, note = '') {
      const element = document.createElement('section');
      const title = document.createElement('h2');
      title.className = 'group-title';
      title.textContent = name;
      element.append(title);
      if (note) {
        const detail = document.createElement('p');
        detail.className = 'group-note hint';
        detail.textContent = note;
        element.append(detail);
      }
      const grid = document.createElement('div');
      grid.className = 'catalog-grid';
      element.append(grid);
      return { category, entries, element, grid, rows: new Map() };
    }

    function setActive(category) {
      if (active === category) return;
      links.get(active)?.setAttribute('aria-pressed', 'false');
      active = category;
      const item = links.get(category);
      if (!item) return;
      item.setAttribute('aria-pressed', 'true');
      const area = categories.getBoundingClientRect();
      const rect = item.getBoundingClientRect();
      if (rect.left < area.left) categories.scrollLeft += rect.left - area.left;
      else if (rect.right > area.right) categories.scrollLeft += rect.right - area.right;
    }

    function renderRows(section, first, end) {
      const focused = root.getRootNode().activeElement;
      for (const [number, row] of section.rows) {
        if ((number < first || number >= end) && !row.contains(focused)) {
          row.remove();
          section.rows.delete(number);
        }
      }
      for (let number = first; number < end; number++) {
        if (section.rows.has(number)) continue;
        const row = document.createElement('div');
        row.className = 'grid catalog-row';
        row.style.top = `${number * ROW_HEIGHT}px`;
        for (const { emoji, name } of section.entries.slice(number * columns, (number + 1) * columns)) {
          const item = button(emoji, name);
          item.dataset.emoji = emoji;
          paintSelection(item);
          row.append(item);
        }
        let next = null;
        let nextNumber = Infinity;
        for (const [candidate, node] of section.rows) {
          if (candidate > number && candidate < nextNumber) {
            nextNumber = candidate;
            next = node;
          }
        }
        section.grid.insertBefore(row, next);
        section.rows.set(number, row);
      }
    }

    // Reserve every section's height, but mount only the rows near the viewport.
    // That keeps jumps to the end instant without creating thousands of buttons.
    function renderViewport() {
      if (!scroll.clientWidth || !sections.length) return;
      const nextColumns = Math.max(1, Math.floor((results.clientWidth + 2) / (MIN_CELL_WIDTH + 2)));
      if (columns !== nextColumns) {
        columns = nextColumns;
        results.style.setProperty('--emoji-columns', columns);
        for (const { grid, entries, rows } of sections) {
          grid.style.height = `${Math.max(0, Math.ceil(entries.length / columns) * ROW_HEIGHT - 2)}px`;
          grid.replaceChildren();
          rows.clear();
        }
      }
      const last = sections.at(-1).element;
      spacer.style.height = `${sections.length > 1 ? Math.max(0, scroll.clientHeight - last.offsetHeight - 6) : 0}px`;
      const top = scroll.scrollTop;
      const bottom = top + scroll.clientHeight;
      let current = sections[0].category;
      const ranges = sections.map((section) => {
        if (section.element.offsetTop <= top + 10) current = section.category;
        const start = section.grid.offsetTop;
        const count = Math.ceil(section.entries.length / columns);
        const first = Math.max(0, Math.floor((top - start) / ROW_HEIGHT) - OVERSCAN);
        const end = Math.min(count, Math.ceil((bottom - start) / ROW_HEIGHT) + OVERSCAN);
        return [section, first, Math.max(first, end)];
      });
      for (const [section, first, end] of ranges) renderRows(section, first, end);
      setActive(current);
    }

    function scheduleViewport() {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        renderViewport();
      });
    }

    function render() {
      const text = search.value.trim();
      const query = /^:?[+-]1:?$/.test(text) ? (text.includes('+') ? '👍' : '👎') : normalize(text);
      const words = query.split(' ');
      const seen = new Set();
      sections = [];
      function add(category, name, candidates, note = '', keepEmpty = false) {
        const entries = candidates.filter((item) => {
          if (seen.has(item.emoji) || (query && query !== item.glyph && !words.every((word) => item.terms.includes(word)))) return false;
          seen.add(item.emoji);
          return true;
        });
        if (entries.length || keepEmpty) sections.push(makeSection(category, name, entries, note));
      }
      if (showHistory) add(clock, clock.name, frequent, frequent.length ? '' : 'Reactions you use will appear here.', !query);
      if (pack.entries.length) add(shortcuts, pack.name, pack.entries);
      if (pack.full) {
        for (const group of groups) add(group, group.name, group.entries, group.note);
      }
      const navigable = new Set(sections.map(({ category }) => category));
      for (const [category, item] of links) {
        item.hidden = (!pack.full && category !== clock && category !== shortcuts) || (category === shortcuts && !pack.entries.length);
        item.disabled = !navigable.has(category);
        item.setAttribute('aria-pressed', 'false');
      }
      active = undefined;
      empty.hidden = sections.length > 0;
      results.replaceChildren(...sections.map(({ element }) => element), spacer);
      columns = 0;
      scroll.scrollTop = 0;
      renderViewport();
    }

    results.addEventListener('click', (event) => {
      const emoji = event.target.closest('button[data-emoji]')?.dataset.emoji;
      if (emoji) onPick(emoji);
    });
    search.addEventListener('input', render);
    scroll.addEventListener('scroll', scheduleViewport, { passive: true });
    const observer = new ResizeObserver(scheduleViewport);
    observer.observe(scroll);

    return {
      search,
      setPack(emojis, { full = true, name = '', history = [] } = {}) {
        pack = { entries: emojis.map((emoji) => byEmoji.get(emoji) ?? entry(emoji)), full, name };
        const allowed = new Map(pack.entries.map((item) => [item.emoji, item]));
        const ranked = [];
        for (const { emoji, count } of history) {
          const item = allowed.get(emoji) ?? (full ? byEmoji.get(emoji) : undefined);
          if (item) ranked.push({ item, count });
        }
        // Stable sort keeps recently used emoji first when counts tie.
        frequent = ranked.sort((a, b) => b.count - a.count).map(({ item }) => item);
        render();
      },
      refreshSelection() {
        for (const item of results.querySelectorAll('button[data-emoji]')) paintSelection(item);
      },
      disconnect() {
        observer.disconnect();
        cancelAnimationFrame(frame);
      },
    };
  }

  return { button, loadFont, mount, withCatalog };
})();
