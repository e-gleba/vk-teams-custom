// Shared, incremental emoji browser for reactions and preset editing.
globalThis.VK_TEAMS_EMOJI = (() => {
  'use strict';

  const BATCH_SIZE = 72;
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
      return { key, name, entries, icon: icons[key] ?? '•' };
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

  function mount(root, { onPick, isSelected, label }) {
    index();
    root.innerHTML = `
      <label class="search">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
        <input type="search" placeholder="Search emoji" autocomplete="off" spellcheck="false">
      </label>
      <div class="categories" role="group" aria-label="Emoji categories"></div>
      <div class="emoji-scroll">
        <div class="results"></div>
        <p class="empty hint" role="status" hidden>No emoji found.</p>
        <button class="more" type="button" hidden>Load more emoji</button>
      </div>`;
    const search = root.querySelector('input');
    const categories = root.querySelector('.categories');
    const scroll = root.querySelector('.emoji-scroll');
    const results = root.querySelector('.results');
    const empty = root.querySelector('.empty');
    const more = root.querySelector('.more');
    search.setAttribute('aria-label', label);
    let pack = { entries: [], full: true, name: '' };
    let group;
    let sections = [];
    let sectionIndex = 0;
    let offset = 0;
    let grid;
    const categoryButtons = [{ name: 'All categories', icon: '◉' }, ...groups].map(({ name, icon }, i) => {
      const item = button(icon, name);
      item.addEventListener('click', () => {
        group = i ? groups[i - 1] : undefined;
        render();
      });
      categories.append(item);
      return item;
    });

    function paintSelection(item) {
      if (isSelected) item.setAttribute('aria-pressed', String(isSelected(item.dataset.emoji)));
    }

    function appendBatch() {
      let remaining = BATCH_SIZE;
      let first;
      while (remaining && sectionIndex < sections.length) {
        const { name, entries, note } = sections[sectionIndex];
        if (!offset) {
          const title = document.createElement('h2');
          title.className = 'group-title';
          title.textContent = name;
          grid = document.createElement('div');
          grid.className = 'grid';
          results.append(title);
          if (note) {
            const detail = document.createElement('p');
            detail.className = 'group-note hint';
            detail.textContent = note;
            results.append(detail);
          }
          results.append(grid);
        }
        const end = Math.min(offset + remaining, entries.length);
        const fragment = document.createDocumentFragment();
        for (; offset < end; offset++, remaining--) {
          const { emoji, name: label } = entries[offset];
          const item = button(emoji, label);
          first ??= item;
          item.dataset.emoji = emoji;
          paintSelection(item);
          fragment.append(item);
        }
        grid.append(fragment);
        if (offset === entries.length) {
          offset = 0;
          sectionIndex++;
        }
      }
      more.hidden = sectionIndex === sections.length;
      return first;
    }

    function render() {
      const text = search.value.trim();
      const query = /^:?[+-]1:?$/.test(text) ? (text.includes('+') ? '👍' : '👎') : normalize(text);
      const words = query.split(' ');
      const matches = (item) => !query || query === item.glyph || words.every((word) => item.terms.includes(word));
      const resultGroups = group ? [group] : groups;
      const excluded = !group && pack.entries.length ? new Set(pack.entries.map(({ emoji }) => emoji)) : null;
      sections = [];
      if (!group && pack.entries.length) sections.push({ name: pack.name, entries: pack.entries.filter(matches) });
      if (pack.full) {
        for (const { key, name, entries } of resultGroups) {
          const filtered = query || excluded ? entries.filter((item) => !excluded?.has(item.emoji) && matches(item)) : entries;
          const note = key === 'Component' ? 'These are standalone modifiers. For complete emoji with skin tones or hair styles, browse People & Body.' : '';
          sections.push({ name, entries: filtered, note });
        }
      }
      sections = sections.filter(({ entries }) => entries.length);
      categoryButtons.forEach((item, i) => item.setAttribute('aria-pressed', String((i ? groups[i - 1] : undefined) === group)));
      empty.hidden = sections.length > 0;
      if (!empty.hidden) empty.textContent = group ? `No results in ${group.name}.` : 'No emoji found.';
      results.replaceChildren();
      scroll.scrollTop = 0;
      sectionIndex = offset = 0;
      appendBatch();
    }

    results.addEventListener('click', (event) => {
      const emoji = event.target.closest('button[data-emoji]')?.dataset.emoji;
      if (emoji) onPick(emoji);
    });
    search.addEventListener('input', render);
    more.addEventListener('click', () => appendBatch()?.focus());
    const observer = new IntersectionObserver(([item]) => {
      if (item.isIntersecting && !more.hidden && more !== root.getRootNode().activeElement) appendBatch();
    }, { root: scroll });
    observer.observe(more);

    return {
      search,
      setPack(emojis, { full = true, name = '' } = {}) {
        pack = { entries: emojis.map((emoji) => byEmoji.get(emoji) ?? entry(emoji)), full, name };
        if (!full) group = undefined;
        categories.hidden = !full;
        render();
      },
      refreshSelection() {
        for (const item of results.querySelectorAll('button[data-emoji]')) paintSelection(item);
      },
      disconnect() { observer.disconnect(); },
    };
  }

  return { button, loadFont, mount, withCatalog };
})();
