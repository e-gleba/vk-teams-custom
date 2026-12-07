// Offline emoji rendering, names, and the preset editor's catalog.
globalThis.VK_TEAMS_EMOJI = (() => {
  'use strict';

  const PAGE_SIZE = 32;
  const searchText = (text) => text.toLowerCase().replace(/\uFE0F/g, '').replace(/[\s:-]+/g, ' ').trim();
  let catalog;
  let names;
  let fontLoad;

  function loadFont() {
    if (!fontLoad) {
      const runtime = (globalThis.browser ?? globalThis.chrome).runtime;
      // Load bytes in the content script instead of asking the page to load a font URL.
      fontLoad = fetch(runtime.getURL('Noto-COLRv1.woff2')).then(async (response) => {
        if (!response.ok) throw new Error('Emoji font unavailable');
        const face = new FontFace('VK Teams Picker Emoji', await response.arrayBuffer());
        document.fonts.add(await face.load());
      }).catch(() => {
        fontLoad = undefined; // Keep the system fallback and try again on the next open.
      });
    }
    return fontLoad;
  }

  function indexCatalog() {
    if (catalog) return;
    catalog = Object.entries(globalThis.VK_TEAMS_EMOJI_GROUPS).flatMap(([group, entries]) =>
      entries.map(([emoji, name]) => ({ group, emoji, name, glyph: searchText(emoji), terms: searchText(name) }))
    );
    names = new Map(catalog.map(({ emoji, name }) => [emoji, name]));
  }

  function nameOf(emoji) {
    indexCatalog();
    return names.get(emoji) ?? emoji;
  }

  function button(emoji, label = nameOf(emoji)) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'emoji';
    element.textContent = emoji;
    element.title = label;
    element.setAttribute('aria-label', label);
    return element;
  }

  function mount({ search, category, scroll, grid, pager, previous, next, status, onPick, isSelected }) {
    indexCatalog();
    for (const group of Object.keys(globalThis.VK_TEAMS_EMOJI_GROUPS)) {
      category.add(new Option(group, group));
    }
    let results = [];
    let page = 0;

    function paintSelection(item) {
      const pressed = isSelected(item.textContent);
      if (pressed === undefined) item.removeAttribute('aria-pressed');
      else item.setAttribute('aria-pressed', String(pressed));
    }

    function renderPage() {
      const start = page * PAGE_SIZE;
      const end = Math.min(start + PAGE_SIZE, results.length);
      const items = results.slice(start, end).map(({ emoji, name }) => {
        const item = button(emoji, name);
        paintSelection(item);
        item.addEventListener('click', () => onPick(emoji));
        return item;
      });
      grid.replaceChildren(...items);
      scroll.scrollTop = 0;
      pager.hidden = results.length <= PAGE_SIZE;
      previous.disabled = page === 0;
      next.disabled = end === results.length;
      status.textContent = !results.length ? 'No emoji found.' : pager.hidden
        ? `${results.length.toLocaleString()} emoji`
        : `${(start + 1).toLocaleString()}–${end.toLocaleString()} of ${results.length.toLocaleString()}`;
    }

    function filter() {
      const query = searchText(search.value);
      const words = query.split(' ');
      const group = category.value;
      results = !query && !group ? catalog : catalog.filter((entry) => {
        if (group && group !== entry.group) return false;
        return !query || query === entry.glyph || words.every((word) => entry.terms.includes(word));
      });
      page = 0;
      renderPage();
    }

    search.addEventListener('input', filter);
    category.addEventListener('change', filter);
    previous.addEventListener('click', () => {
      page--;
      renderPage();
      if (previous.disabled) next.focus();
    });
    next.addEventListener('click', () => {
      page++;
      renderPage();
      if (next.disabled) previous.focus();
    });
    search.disabled = false;
    category.disabled = false;
    filter();

    return () => {
      for (const item of grid.children) paintSelection(item);
    };
  }

  return { nameOf, button, loadFont, mount };
})();
