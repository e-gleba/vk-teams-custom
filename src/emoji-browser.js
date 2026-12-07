// Shared emoji catalog with workplace/Unicode frequency sorting, relevance-ranked search,
// virtualized rows, abstract filter icons, and live-cached CLDR keywords.
globalThis.VK_TEAMS_EMOJI = (() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;
  const CACHE_KEY = 'emojiKeywordsCache';
  const ROW_HEIGHT = 38;
  const MIN_CELL_WIDTH = 38;
  const OVERSCAN = 3;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const clock = { name: 'Frequently used', icon: '' };
  const shortcuts = { name: 'Quick reactions', icon: '' };
  const searchGroup = { name: 'Search results', icon: '' };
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
  const CLOCK_SHAPES = [['circle', { cx: '10', cy: '10', r: '7.2' }], ['path', { d: 'M10 6v4.2l2.6 1.6' }]];
  const STAR_SHAPES = [['path', { d: 'm10 3.2 2.1 4.4 4.8.7-3.5 3.4.8 4.8L10 14.2 5.8 16.5l.8-4.8-3.5-3.4 4.8-.7z' }]];
  const REMOVE_X_SHAPES = [['path', { d: 'M5.5 5.5l9 9M14.5 5.5l-9 9' }]];
  const DOT = (cx, cy, r = '.75') => ['circle', { cx, cy, r, fill: 'currentColor', stroke: 'none' }];

  // Top workplace (Slack/Teams/VK Teams) + Unicode Consortium frequency baseline.
  const POPULAR_LIST = [
    '👍', '❤️', '😂', '🤣', '🙏', '✅', '👀', '🔥', '🎉', '👏',
    '😊', '😍', '😭', '👎', '👌', '🚀', '💯', '🤔', '😎', '😮',
    '😡', '🤬', '👋', '💪', '🤝', '🙌', '🥳', '✨', '⭐', '⚡',
    '😅', '😁', '😉', '🥰', '😘', '😢', '🥺', '🤯', '😱', '🙄',
    '😏', '😬', '🫡', '🤩', '🤗', '😴', '🤢', '🤮', '💀', '🤡',
    '💩', '🤦', '🤷', '🙋', '🫶', '💔', '💖', '🧡', '💛', '💚',
    '💙', '💜', '🖤', '🤍', '❌', '⚠️', '❓', '❗', '📌', '💡',
    '🎯', '🏆', '🥇', '📝', '📅', '💻', '🔧', '🔒', '🔑', '☕',
    '🍕', '🍺', '🎂', '🎁', '🎈', '🎊', '🌟', '☀️', '🌈', '🐱',
    '🐶', '🦊', '🐻', '🐛', '🦄', '🐸', '➕', '➖', '🆗', '🆕',
    '🧑‍💻', '✔️', '☑️', '📎', '📊', '📈', '⏰', '📧', '☎️', '⚙️',
  ];
  const POPULARITY = new Map(POPULAR_LIST.map((emoji, i) => [emoji, POPULAR_LIST.length - i]));

  // Split large Unicode groups at exact subgroup markers so upper tabs stay focused.
  const GROUP_SPLITS = {
    'Smileys & Emotion': [
      ['Smileys', null],
      ['Hearts & Emotion', '💌'],
    ],
    'People & Body': [
      ['Hands & Body', null],
      ['People', '👶'],
      ['Professions', '🧑‍⚕️'],
      ['Fantasy & Roles', '👼'],
      ['Sports & Movement', '🏃'],
      ['Couples & Family', '🧑‍🤝‍🧑'],
    ],
    'Animals & Nature': [
      ['Animals', null],
      ['Nature & Plants', '💐'],
    ],
    'Travel & Places': [
      ['Places & Maps', null],
      ['Transport', '🚂'],
      ['Time & Weather', '⌛'],
    ],
    Objects: [
      ['Clothing & Music', null],
      ['Tech & Office', '📱'],
      ['Tools & Household', '🔒'],
    ],
    Symbols: [
      ['Signs & Arrows', null],
      ['Keycaps & Shapes', '#️⃣'],
    ],
  };

  // Upper category order ranked by workplace + Unicode usage frequency.
  const CATEGORY_ORDER = [
    'Smileys',
    'Hands & Body',
    'Hearts & Emotion',
    'Signs & Arrows',
    'Activities',
    'Tech & Office',
    'Time & Weather',
    'Transport',
    'Food & Drink',
    'Tools & Household',
    'People',
    'Animals',
    'Professions',
    'Keycaps & Shapes',
    'Nature & Plants',
    'Places & Maps',
    'Clothing & Music',
    'Sports & Movement',
    'Fantasy & Roles',
    'Couples & Family',
    'Flags',
    'Skin tones & hair',
  ];
  const CATEGORY_RANK = new Map(CATEGORY_ORDER.map((name, i) => [name, i]));

  // Search quick-filter groups in Telegram order: [SVG shapes, name, emoji list].
  const FILTERS = [
    [[['path', { d: 'M10 16.5s-6-3.7-6-8a3.4 3.4 0 0 1 6-2.2A3.4 3.4 0 0 1 16 8.5c0 4.3-6 8-6 8z' }]], 'Love', [
      '❤️', '💖', '😍', '🥰', '🫶', '💕', '😘', '💗', '💓', '💞', '💘', '💝', '❣️', '🧡', '💛', '💚',
      '💙', '💜', '🤎', '🖤', '🤍', '🩷', '🩵', '🩶', '💟', '😻', '💋',
    ]],
    [[['path', { d: 'M6.5 9.5v7H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1zm0 0 2.6-5.3a1.4 1.4 0 0 1 2.6.8l-.5 3.5h4.2a1.4 1.4 0 0 1 1.4 1.7l-.9 4.8a1.6 1.6 0 0 1-1.6 1.5H6.5' }]], 'Positive', [
      '👍', '✅', '👀', '👌', '👏', '🙌', '🙏', '🔥', '🚀', '💯', '💪', '🤝', '✔️', '☑️', '⭐', '🌟',
      '✨', '🏆', '🥇', '🎯', '🫡', '😎', '🤩', '🆗', '🆒', '➕',
    ]],
    [[['path', { d: 'M6.5 10.5v-7H4a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1zm0 0 2.6 5.3a1.4 1.4 0 0 0 2.6-.8l-.5-3.5h4.2a1.4 1.4 0 0 0 1.4-1.7l-.9-4.8a1.6 1.6 0 0 0-1.6-1.5H6.5' }]], 'Negative', [
      '👎', '❌', '⚠️', '🚫', '🛑', '⛔', '😠', '😡', '🤬', '💩', '🤡', '🤮', '🤢', '🙄', '😒', '🙅', '❎', '✖️', '➖', '👿',
    ]],
    [[['path', { d: 'M4.2 15.8 7.5 6.8l5.7 5.7-9 3.3z' }], ['path', { d: 'M6.4 10.1 9.9 13.6M11.6 5.4l1.2-1.8M14.6 8.4l1.8-1.2M15.4 11.8l1.6.4M9.4 4.2l-.3-1.4' }]], 'Celebrate', [
      '🎉', '🚀', '🥳', '🔥', '👏', '🏆', '✨', '💯', '🙌', '🎊', '🥇', '🤩', '🥂', '🍾', '🎈', '🎁', '🎆', '🎇',
    ]],
    [[['circle', { cx: '10', cy: '10', r: '7.2' }], ['path', { d: 'M6.6 11h6.8a3.4 3.4 0 0 1-6.8 0z' }], DOT('7.6', '8.1'), DOT('12.4', '8.1')], 'Happy', [
      '😊', '😀', '😄', '😁', '😅', '😉', '🙂', '🥰', '😍', '🤩', '🥳', '😎', '🤗', '😇', '😃', '😆', '😋', '😌',
    ]],
    [[['circle', { cx: '10', cy: '10', r: '7.2' }], ['path', { d: 'M7.6 13.3a2.6 2.6 0 0 1 4.8 0M6.4 7.4l1.8-.8M13.6 7.4l-1.8-.8' }], DOT('7.7', '9.4'), DOT('12.3', '9.4')], 'Scared', [
      '😨', '😱', '😰', '😬', '🥶', '🫣', '👻', '😳', '🫨', '🙀', '😧', '😦',
    ]],
    [[['circle', { cx: '10', cy: '10', r: '7.2' }], ['path', { d: 'M7.2 13.4c.8-1 1.7-1.5 2.8-1.5s2 .5 2.8 1.5' }], DOT('7.6', '8.2', '.7'), DOT('12.4', '8.2', '.7')], 'Sad', [
      '😭', '😢', '🥺', '🥹', '💔', '😔', '😞', '😥', '😰', '😟', '🙁', '☹️', '😩', '😫', '😓', '😿', '😖', '😣', '😪',
    ]],
    [[['circle', { cx: '10', cy: '10', r: '7.2' }], ['path', { d: 'M7.3 13.4c.8-.9 1.7-1.3 2.7-1.3s1.9.4 2.7 1.3M6.8 7.5l2.2 1.2M13.2 7.5 11 8.7' }]], 'Angry', [
      '😡', '🤬', '😠', '😤', '💢', '🤯', '👿', '😈', '😾',
    ]],
    [[['circle', { cx: '10', cy: '10', r: '7.2' }], ['path', { d: 'M7.2 12.6h5.6' }], DOT('7.6', '8.3'), DOT('12.4', '8.3')], 'Neutral', [
      '😐', '😑', '😶', '🫤', '🙄', '😒', '🤨', '🫥', '🫠', '🤐', '🤫', '😬',
    ]],
    [[['circle', { cx: '10', cy: '10', r: '7.2' }], ['path', { d: 'M8.4 8a1.7 1.7 0 1 1 2.7 1.4c-.7.5-1.1.9-1.1 1.7' }], DOT('10', '13.8')], 'Thinking', [
      '🤔', '👀', '❓', '🧐', '🤨', '🤷', '🤦', '🧠', '💭', '🫣',
    ]],
    [[['circle', { cx: '10', cy: '10', r: '7.2' }], ['path', { d: 'M6.7 10.8h6.6a3.3 3.3 0 0 1-6.6 0zM6.8 8.3l1.3-.9 1.1.9m1.6 0 1.1-.9 1.3.9' }]], 'Funny', [
      '😂', '🤣', '😅', '😆', '😜', '🤪', '🤭', '🙃', '😏', '😹', '😝', '🤡', '💀',
    ]],
    [[['circle', { cx: '10', cy: '10', r: '7.2' }], ['circle', { cx: '10', cy: '12.8', r: '1.5' }], DOT('7.6', '8', '.7'), DOT('12.4', '8', '.7')], 'Surprised', [
      '😮', '🤯', '😲', '😱', '😳', '😯', '😨', '🫢', '🙀', '😧', '😦',
    ]],
    [[['path', { d: 'M10 15.8V6.2c0-1.2-1.5-1.7-2.2-.7L4.4 11c-.4.7-.1 1.6.6 2zm0 0V6.2c0-1.2 1.5-1.7 2.2-.7l3.4 5.5c.4.7.1 1.6-.6 2z' }]], 'Thanks', [
      '🙏', '🤝', '🫶', '❤️', '👏', '🙌', '🫡', '😊', '🥰', '💐', '🌹',
    ]],
    [[['path', { d: 'M2.5 8.5h15M4 8.5v1.6a2.4 2.4 0 0 0 4.8 0V8.5M11.2 8.5v1.6a2.4 2.4 0 0 0 4.8 0V8.5' }]], 'Cool', [
      '😎', '🔥', '💪', '🫡', '🤙', '😏', '🤠', '🤓', '🥸', '🕶️', '🆒',
    ]],
    [[['rect', { x: '3.2', y: '6.2', width: '13.6', height: '10', rx: '2' }], ['path', { d: 'M7.2 6.2V4.8a1.2 1.2 0 0 1 1.2-1.2h3.2a1.2 1.2 0 0 1 1.2 1.2v1.4M3.2 10.4h13.6' }]], 'Work', [
      '👀', '✅', '📌', '💡', '💻', '📝', '📅', '⏰', '🔧', '🐛', '📊', '📈', '📎', '📧', '🔒', '💼', '🗂️', '✏️', '🧾',
    ]],
    [[['path', { d: 'M15.4 12.2A6.2 6.2 0 0 1 7.8 4.6a6.4 6.4 0 1 0 7.6 7.6z' }]], 'Tired', [
      '😴', '🥱', '😮‍💨', '💤', '😩', '😫', '😪', '😵‍💫', '😓', '🤤', '🫩',
    ]],
    [[['rect', { x: '3.5', y: '3.5', width: '13', height: '13', rx: '3' }], ['path', { d: 'M10 6.8v6.4M6.8 10h6.4' }]], 'Sick', [
      '🤒', '🤕', '😷', '🤢', '🤮', '🤧', '🥵', '🥶', '🥴', '😵', '💊',
    ]],
    [[['path', { d: 'M4.5 15.8 10 3.8l5.5 12a12 12 0 0 1-11 0z' }], DOT('9.2', '11', '.8'), DOT('11.4', '13.2', '.8')], 'Food', [
      '☕', '🍕', '🍔', '🍺', '🎂', '🍰', '🍜', '🍣', '🍟', '🍫', '🍪', '🍩', '🍷', '🍎', '🍓', '🌭',
    ]],
    [[['circle', { cx: '6.2', cy: '7.4', r: '1.3' }], ['circle', { cx: '10', cy: '5.8', r: '1.3' }], ['circle', { cx: '13.8', cy: '7.4', r: '1.3' }], ['path', { d: 'M6.4 13.6c0-2 1.6-3.6 3.6-3.6s3.6 1.6 3.6 3.6c0 1.4-1.2 2.2-2.4 2-.8-.1-1.6-.1-2.4 0-1.2.2-2.4-.6-2.4-2z' }]], 'Animals', [
      '🐱', '🐶', '🦊', '🐻', '🐛', '🦄', '🐸', '🐼', '🦁', '🐧', '🙈', '🐵', '🐨', '🐹', '🐭', '🐢',
    ]],
  ];

  const SKIN_TONES = /[\u{1F3FB}-\u{1F3FF}]/gu;
  const HAS_SKIN_TONE = /[\u{1F3FB}-\u{1F3FF}]/u;
  // Lowercase, drop variation selectors, fold ё into е, unify separators.
  const normalize = (text) => text.toLowerCase().replace(/\uFE0F/g, '').replace(/ё/g, 'е').replace(/[\s:_-]+/g, ' ').trim();

  let groups;
  let byEmoji;
  let allEntries = [];
  let allKeys = [];
  let cachedKeywords = {};
  let cachedExtras = [];
  let cacheMeta = null;
  let fontLoad;
  let mountSheet;
  let ensuredOnce = false;
  const dataListeners = new Set();

  function sendRuntimeMessage(message) {
    return new Promise((resolve) => {
      try {
        const result = api.runtime.sendMessage(message, (response) => {
          if (api.runtime.lastError) resolve({ ok: false, error: api.runtime.lastError.message });
          else resolve(response ?? { ok: false, error: 'No response from background worker.' });
        });
        if (result && typeof result.then === 'function') {
          result.then((res) => resolve(res ?? { ok: false, error: 'No response from background worker.' }),
            (err) => resolve({ ok: false, error: err?.message || 'Background request failed.' }));
        }
      } catch (err) {
        resolve({ ok: false, error: err?.message || 'Background messaging unavailable.' });
      }
    });
  }

  function applyCache(cache) {
    cachedKeywords = cache?.keywords ?? {};
    cachedExtras = Array.isArray(cache?.extras) ? cache.extras : [];
    cacheMeta = cache ? {
      version: cache.version,
      updatedAt: cache.updatedAt,
      checkedAt: cache.checkedAt,
      counts: cache.counts,
      extraCount: cachedExtras.length,
    } : null;
    if (groups) rebuildIndex();
    for (const fn of dataListeners) fn();
  }

  api?.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && Object.hasOwn(changes, CACHE_KEY)) {
      applyCache(changes[CACHE_KEY].newValue ?? null);
    }
  });

  const ready = (api?.storage?.local?.get(CACHE_KEY).then((stored) => {
    const cache = stored?.[CACHE_KEY] ?? null;
    if (cache) applyCache(cache);
    if (!ensuredOnce) {
      ensuredOnce = true;
      void sendRuntimeMessage({ type: 'emoji:ensure' });
    }
    // Pre-warm the catalog index during browser idle time so the first picker open is instant.
    const prewarm = () => { if (!groups) rebuildIndex(); };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(prewarm, { timeout: 1500 });
    else setTimeout(prewarm, 200);
  }) ?? Promise.resolve()).catch(() => {});

  function keywordsFor(emoji) {
    const key = emoji.replace(/\uFE0F/g, '');
    const base = key.replace(SKIN_TONES, '');
    return [cachedKeywords.en, cachedKeywords.ru].map((table) => table?.[key] ?? table?.[base] ?? '').join(' ');
  }

  function mountStyles() {
    if (mountSheet) return mountSheet;
    mountSheet = new CSSStyleSheet();
    mountSheet.replaceSync(`
      .categories {
        display: flex;
        align-items: center;
        gap: 2px;
        overflow-x: auto;
        overscroll-behavior-x: contain;
        padding: 2px 2px 6px;
        border-bottom: 1px solid var(--border);
        scrollbar-width: none;
      }
      .categories::-webkit-scrollbar { display: none; }
      .categories .emoji {
        position: relative;
        flex: 0 0 var(--cat-btn, 36px);
        height: var(--cat-btn, 36px);
        min-height: var(--cat-btn, 36px);
        border-radius: 9px;
        font-size: var(--cat-icon, 20px);
        color: var(--muted);
        opacity: .84;
      }
      .categories .emoji:hover { opacity: 1; background: var(--raised); transform: none; }
      .categories .emoji[aria-pressed="true"] {
        color: var(--accent);
        background: var(--accent-soft);
        opacity: 1;
      }
      .categories .emoji[aria-pressed="true"]::after {
        content: "";
        position: absolute;
        inset-inline: 8px;
        bottom: 2px;
        height: 2.5px;
        border-radius: 2px;
        background: var(--accent);
      }
      .categories svg { display: block; width: var(--cat-icon, 20px); height: var(--cat-icon, 20px); margin: auto; }
      .search {
        display: flex;
        align-items: center;
        gap: 8px;
        height: var(--search-h, 40px);
        margin-bottom: 6px;
        padding-inline: 12px 6px;
        background: var(--raised);
        border: 1px solid transparent;
        border-radius: 999px;
        color: var(--muted);
        transition: border-color .14s, background-color .14s;
      }
      .search:focus-within { border-color: var(--accent); background: var(--surface); }
      .search > svg { width: 20px; height: 20px; flex: none; }
      .search-strip {
        display: flex;
        flex: 1;
        align-items: center;
        gap: 3px;
        min-width: 0;
        overflow-x: auto;
        overflow-y: hidden;
        overscroll-behavior-x: contain;
        scrollbar-width: none;
      }
      .search-strip::-webkit-scrollbar { display: none; }
      .search-strip input {
        flex: none;
        width: 102px;
        min-height: 30px;
        padding: 0 2px;
        border: 0;
        background: transparent;
        color: var(--text);
        font-size: 14px;
      }
      .search-strip input::placeholder { color: var(--muted); }
      .search-strip input:focus { outline: 0; }
      .search-strip input::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; }
      .search-strip[data-query] input { flex: 1; width: auto; }
      .chips { display: flex; flex: none; align-items: center; gap: 3px; }
      .chip {
        display: grid;
        place-items: center;
        flex: none;
        width: var(--chip-btn, 34px);
        height: var(--chip-btn, 34px);
        min-height: var(--chip-btn, 34px);
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: transparent;
        color: var(--muted);
        transition: color .12s, background-color .12s;
      }
      .chip svg { width: var(--chip-icon, 21px); height: var(--chip-icon, 21px); display: block; }
      .chip:hover { color: var(--text); background: var(--hover); }
      .chip[aria-pressed="true"] { color: var(--accent); background: var(--accent-soft); }
      .search-clear {
        flex: none;
        display: grid;
        place-items: center;
        width: 28px;
        height: 28px;
        min-height: 28px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: transparent;
        color: var(--muted);
      }
      .search-clear:hover { background: var(--hover); color: var(--text); }
      .search-clear svg { width: 16px; height: 16px; }
      .group-title {
        padding-block: 6px 4px;
        color: var(--muted);
        font-size: 12px;
        font-weight: 600;
        letter-spacing: .01em;
      }
      .group-note { margin-bottom: 6px; }
      .results > section { display: flow-root; padding-block: 2px 6px; }
      .catalog-grid { position: relative; }
      .catalog-row {
        position: absolute;
        inset-inline: 0;
        display: grid;
        grid-template-columns: repeat(var(--emoji-columns, 1), minmax(0, 1fr));
        gap: 2px;
        contain: layout style;
      }
      .emoji {
        position: relative;
        display: grid;
        place-items: center;
        height: 36px;
        min-height: 36px;
        overflow: hidden;
        padding: 0;
        border: 0;
        border-radius: 8px;
        background: transparent;
        font: 22px/1 var(--emoji-font);
        transition: background-color .1s, transform .1s;
      }
      .emoji:not(:disabled):hover { background: var(--raised); transform: scale(1.14); }
      .emoji:not(:disabled):active { transform: scale(.94); }
      .emoji[aria-pressed="true"] { background: var(--accent-soft); box-shadow: inset 0 0 0 1.5px var(--accent); }
      .emoji[data-active-reaction] {
        background: var(--accent-soft);
        box-shadow: inset 0 0 0 1.5px var(--border-strong);
      }
      .emoji[data-active-reaction] .glyph { opacity: .38; }
      .emoji[data-active-reaction] .remove-x {
        position: absolute;
        inset: 0;
        display: grid;
        place-items: center;
        color: var(--muted);
        pointer-events: none;
      }
      .emoji[data-active-reaction] .remove-x svg { width: 19px; height: 19px; }
      .emoji[data-active-reaction]:not(:disabled):hover {
        background: var(--danger-soft);
        box-shadow: inset 0 0 0 1.5px var(--danger);
      }
      .emoji[data-active-reaction]:not(:disabled):hover .remove-x { color: var(--danger); }
      @media (prefers-reduced-motion: reduce) {
        .emoji, .chip { transition: none; }
        .emoji:not(:disabled):hover, .emoji:not(:disabled):active { transform: none; }
      }
    `);
    return mountSheet;
  }

  function loadFont() {
    if (!fontLoad) {
      fontLoad = fetch(api.runtime.getURL('Noto-COLRv1.woff2')).then(async (response) => {
        if (!response.ok) throw new Error('Emoji font unavailable');
        const face = new FontFace('VK Teams Picker Emoji', await response.arrayBuffer());
        document.fonts.add(await face.load());
      }).catch(() => { fontLoad = undefined; });
    }
    return fontLoad;
  }

  function entry(emoji, name = emoji, order = 0) {
    const label = normalize(name);
    const kw = normalize(keywordsFor(emoji));
    const kwSet = kw ? new Set(kw.split(' ')) : null;
    const isSkin = HAS_SKIN_TONE.test(emoji);
    const popularity = POPULARITY.get(emoji) ?? 0;
    return {
      emoji,
      name,
      label,
      glyph: normalize(emoji),
      labelTerms: ` ${label} ${label.replaceAll(' ', '')}`,
      terms: ` ${label} ${label.replaceAll(' ', '')} ${kw}`,
      kwSet,
      isSkin,
      popularity,
      order,
    };
  }

  // Sort inside each category: base emojis before skin-tone variants, with high-frequency
  // workplace/Unicode emojis first, then natural Unicode order.
  function sortCategoryEntries(list, keepRawOrder = false) {
    if (keepRawOrder) return list;
    return [...list].sort((a, b) => {
      if (a.isSkin !== b.isSkin) return a.isSkin ? 1 : -1;
      if (a.popularity !== b.popularity) return b.popularity - a.popularity;
      return a.order - b.order;
    });
  }

  function splitGroup(key, entries) {
    const spec = GROUP_SPLITS[key];
    if (!spec) {
      const isComponent = key === 'Component';
      const name = isComponent ? 'Skin tones & hair' : key;
      const note = isComponent ? 'Standalone modifiers. For full emoji with skin tones or hair styles, browse People or Hands & Body.' : '';
      const sorted = sortCategoryEntries(entries, isComponent);
      return [{ name, entries: sorted, icon: sorted[0]?.emoji ?? '•', note, tab: !isComponent }];
    }
    const cuts = [];
    for (const [name, marker] of spec) {
      const start = marker === null ? 0 : entries.findIndex((item) => item.emoji === marker);
      if (start >= 0 && (!cuts.length || start > cuts.at(-1).start)) cuts.push({ name, start });
    }
    if (!cuts.length) {
      const sorted = sortCategoryEntries(entries);
      return [{ name: key, entries: sorted, icon: sorted[0]?.emoji ?? '•', note: '', tab: true }];
    }
    return cuts.map((cut, i) => {
      const sorted = sortCategoryEntries(entries.slice(cut.start, cuts[i + 1]?.start ?? entries.length));
      return { name: cut.name, entries: sorted, icon: sorted[0]?.emoji ?? '•', note: '', tab: true };
    }).filter((group) => group.entries.length > 0);
  }

  function rebuildIndex() {
    byEmoji = new Map();
    const extraByGroup = new Map();
    for (const [groupName, emoji, label] of cachedExtras) {
      if (!extraByGroup.has(groupName)) extraByGroup.set(groupName, []);
      extraByGroup.get(groupName).push([emoji, label]);
    }
    const built = [];
    let order = 0;
    for (const [key, pairs] of Object.entries(globalThis.VK_TEAMS_EMOJI_GROUPS)) {
      const combined = extraByGroup.has(key) ? [...pairs, ...extraByGroup.get(key)] : pairs;
      const entries = [];
      for (const [emoji, label] of combined) {
        if (byEmoji.has(emoji)) continue;
        const item = entry(emoji, label, order++);
        byEmoji.set(emoji, item);
        entries.push(item);
      }
      built.push(...splitGroup(key, entries));
    }
    built.sort((a, b) => (CATEGORY_RANK.get(a.name) ?? 999) - (CATEGORY_RANK.get(b.name) ?? 999));
    groups = built;
    allEntries = [...byEmoji.values()];
    allKeys = [...byEmoji.keys()];
  }

  function index() {
    if (!groups) rebuildIndex();
  }

  function scoreMatch(item, query, words, historyCount) {
    if (query === item.glyph) return 10000;
    if (!words.every((word) => item.terms.includes(` ${word}`))) return 0;
    let score = 600;
    if (item.label === query || item.kwSet?.has(query)) score += 5000;
    else if (item.label.startsWith(query)) score += 2500;
    else if (words.every((word) => item.labelTerms.includes(` ${word}`))) score += 1200;
    score += Math.max(0, 80 - item.label.length);
    score += item.popularity * 5;
    if (historyCount > 0) score += 450 + Math.min(350, historyCount * 35);
    if (item.isSkin) score -= 300;
    return score;
  }

  function withCatalog(prefix) {
    index();
    const head = new Set(prefix);
    const list = [...head];
    for (const glyph of allKeys) {
      if (!head.has(glyph)) list.push(glyph);
    }
    return list;
  }

  function button(emoji, label) {
    if (!groups) index();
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
    const shadow = root.getRootNode();
    const sheet = mountStyles();
    if (shadow.adoptedStyleSheets && !shadow.adoptedStyleSheets.includes(sheet)) {
      shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
    }
    root.innerHTML = `
      <div class="categories" role="group" aria-label="Jump to emoji section"></div>
      <div class="emoji-scroll">
        <label class="search">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
          <span class="search-strip">
            <input type="search" placeholder="Search emoji" autocomplete="off" spellcheck="false">
            <span class="chips" role="group" aria-label="Quick filters"></span>
          </span>
          <button class="search-clear" type="button" aria-label="Clear search" hidden>
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>
          </button>
        </label>
        <div class="results"></div>
        <p class="empty hint" role="status" hidden>No emoji found.</p>
      </div>`;
    const search = root.querySelector('input');
    const clearBtn = root.querySelector('.search-clear');
    const strip = root.querySelector('.search-strip');
    const chips = root.querySelector('.chips');
    const categories = root.querySelector('.categories');
    const scroll = root.querySelector('.emoji-scroll');
    const results = root.querySelector('.results');
    const empty = root.querySelector('.empty');
    search.setAttribute('aria-label', label);

    let pack = { raw: [], entries: [], name: '' };
    let frequent = [];
    let activeReactionNorm = '';
    let historyCounts = new Map();
    let sections = [];
    let columns = 0;
    let layoutDirty = true;
    let frame = 0;
    let searchFrame = 0;
    let active;
    let filter;
    const spacer = document.createElement('div');
    spacer.setAttribute('aria-hidden', 'true');

    const clockIcon = createSvg(CLOCK_SHAPES);
    const starIcon = createSvg(STAR_SHAPES);
    const removeXIcon = createSvg(REMOVE_X_SHAPES, { strokeWidth: '2.4' });

    const filterButtons = FILTERS.map(([shapes, name, list]) => {
      const group = { name, list };
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'chip';
      item.title = name;
      item.setAttribute('aria-label', name);
      item.append(createSvg(shapes));
      item.addEventListener('click', (event) => {
        event.preventDefault();
        filter = filter === group ? undefined : group;
        search.value = '';
        render();
      });
      chips.append(item);
      return [item, group];
    });

    const links = new Map();
    function buildCategoryLinks() {
      links.clear();
      categories.replaceChildren();
      for (const category of (showHistory ? [clock, shortcuts, ...groups] : groups)) {
        const item = button(category.icon, category.name);
        if (category === clock) item.replaceChildren(clockIcon.cloneNode(true));
        else if (category === shortcuts) item.replaceChildren(starIcon.cloneNode(true));
        item.addEventListener('click', () => {
          const target = sections.find((section) => section.category === category);
          if (!target) return;
          scroll.scrollTop = target === sections[0] ? 0 : target.top;
          renderViewport();
        });
        categories.append(item);
        links.set(category, item);
      }
    }
    buildCategoryLinks();

    function wheelSideways(row) {
      row.addEventListener('wheel', (event) => {
        if (!event.deltaY || event.deltaX) return;
        row.scrollLeft += event.deltaY;
        event.preventDefault();
      }, { passive: false });
    }
    wheelSideways(categories);
    wheelSideways(strip);

    function paintSelection(item) {
      if (isSelected) item.setAttribute('aria-pressed', String(isSelected(item.dataset.emoji)));
      const glyph = item.dataset.emoji ?? '';
      const isCurrent = Boolean(activeReactionNorm) && glyph.replace(/\uFE0F/g, '') === activeReactionNorm;
      item.toggleAttribute('data-active-reaction', isCurrent);
      if (isCurrent) {
        const label = `Remove ${glyph} reaction`;
        item.title = label;
        item.setAttribute('aria-label', label);
        const glyphSpan = document.createElement('span');
        glyphSpan.className = 'glyph';
        glyphSpan.textContent = glyph;
        const xSpan = document.createElement('span');
        xSpan.className = 'remove-x';
        xSpan.setAttribute('aria-hidden', 'true');
        xSpan.append(removeXIcon.cloneNode(true));
        item.replaceChildren(glyphSpan, xSpan);
      } else if (item.firstElementChild) {
        const baseLabel = byEmoji.get(glyph)?.name ?? glyph;
        item.textContent = glyph;
        item.title = baseLabel;
        item.setAttribute('aria-label', baseLabel);
      }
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
      return { category, entries, element, grid, rows: new Map(), top: 0, gridTop: 0 };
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

    function measureLayout(nextColumns) {
      if (columns !== nextColumns) {
        columns = nextColumns;
        results.style.setProperty('--emoji-columns', columns);
        for (const section of sections) {
          section.grid.style.height = `${Math.max(0, Math.ceil(section.entries.length / columns) * ROW_HEIGHT - 2)}px`;
          section.grid.replaceChildren();
          section.rows.clear();
        }
      }
      const last = sections.at(-1).element;
      spacer.style.height = `${sections.length > 1 ? Math.max(0, scroll.clientHeight - last.offsetHeight - 6) : 0}px`;
      for (const section of sections) {
        section.top = section.element.offsetTop;
        section.gridTop = section.grid.offsetTop;
      }
      layoutDirty = false;
    }

    function renderRows(section, first, end) {
      const focused = root.getRootNode().activeElement;
      for (const [number, row] of section.rows) {
        if ((number < first || number >= end) && !row.contains(focused)) {
          row.remove();
          section.rows.delete(number);
        }
      }
      let fragment = null;
      let batchAnchor = null;
      const flush = () => {
        if (!fragment) return;
        section.grid.insertBefore(fragment, batchAnchor);
        fragment = null;
        batchAnchor = null;
      };
      for (let number = first; number < end; number++) {
        if (section.rows.has(number)) {
          flush();
          continue;
        }
        const row = document.createElement('div');
        row.className = 'catalog-row';
        row.style.top = `${number * ROW_HEIGHT}px`;
        for (const { emoji, name } of section.entries.slice(number * columns, (number + 1) * columns)) {
          const item = button(emoji, name);
          item.dataset.emoji = emoji;
          paintSelection(item);
          row.append(item);
        }
        if (!fragment) {
          fragment = document.createDocumentFragment();
          batchAnchor = null;
          let nextNumber = Infinity;
          for (const [candidate, node] of section.rows) {
            if (candidate > number && candidate < nextNumber) {
              nextNumber = candidate;
              batchAnchor = node;
            }
          }
        }
        fragment.append(row);
        section.rows.set(number, row);
      }
      flush();
    }

    function renderViewport() {
      if (!scroll.clientWidth || !sections.length) return;
      const nextColumns = Math.max(1, Math.floor((results.clientWidth + 2) / (MIN_CELL_WIDTH + 2)));
      if (layoutDirty || columns !== nextColumns) measureLayout(nextColumns);
      const top = scroll.scrollTop;
      const bottom = top + scroll.clientHeight;
      let current = sections[0].category;
      for (const section of sections) {
        if (section.top <= top + 10) current = section.category;
        const count = Math.ceil(section.entries.length / columns);
        const first = Math.max(0, Math.floor((top - section.gridTop) / ROW_HEIGHT) - OVERSCAN);
        const end = Math.min(count, Math.ceil((bottom - section.gridTop) / ROW_HEIGHT) + OVERSCAN);
        renderRows(section, first, Math.max(first, end));
      }
      setActive(current);
    }

    function scheduleViewport() {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        renderViewport();
      });
    }

    function revealActiveHint() {
      const pressed = filterButtons.find(([, group]) => group === filter)?.[0];
      if (!pressed || chips.hidden) return;
      const area = strip.getBoundingClientRect();
      const rect = pressed.getBoundingClientRect();
      if (rect.left < area.left) strip.scrollLeft += rect.left - area.left;
      else if (rect.right > area.right) strip.scrollLeft += rect.right - area.right;
    }

    function render({ preserveScroll = false } = {}) {
      const prevScroll = preserveScroll ? scroll.scrollTop : 0;
      const text = search.value.trim();
      const query = /^:?[+-]1:?$/.test(text) ? (text.includes('+') ? '👍' : '👎') : normalize(text);
      sections = [];
      if (filter) {
        const entries = filter.list.map((emoji) => byEmoji.get(emoji)).filter(Boolean);
        if (entries.length) sections.push(makeSection(filter, filter.name, entries));
      } else if (query) {
        const words = query.split(' ');
        const scored = [];
        for (const item of allEntries) {
          const score = scoreMatch(item, query, words, historyCounts.get(item.emoji) ?? 0);
          if (score > 0) scored.push([score, item]);
        }
        scored.sort((a, b) => b[0] - a[0] || a[1].order - b[1].order);
        if (scored.length) {
          sections.push(makeSection(searchGroup, `${searchGroup.name} (${scored.length})`, scored.map(([, item]) => item)));
        }
      } else {
        if (activeReactionNorm && pack.entries.length) {
          sections.push(makeSection(shortcuts, pack.name, pack.entries));
          if (showHistory && frequent.length) sections.push(makeSection(clock, clock.name, frequent));
        } else {
          if (showHistory && frequent.length) sections.push(makeSection(clock, clock.name, frequent));
          if (pack.entries.length) sections.push(makeSection(shortcuts, pack.name, pack.entries));
        }
        for (const group of groups) {
          if (group.entries.length) sections.push(makeSection(group, group.name, group.entries, group.note));
        }
      }
      const navigable = new Set(sections.map(({ category }) => category));
      for (const [category, item] of links) {
        item.hidden = (category === clock && !frequent.length) || (category === shortcuts && !pack.entries.length) || category.tab === false;
        item.disabled = !navigable.has(category);
        item.setAttribute('aria-pressed', 'false');
      }
      categories.hidden = Boolean(query) || Boolean(filter);
      chips.hidden = Boolean(query);
      clearBtn.hidden = !text && !filter;
      strip.toggleAttribute('data-query', chips.hidden);
      if (chips.hidden) strip.scrollLeft = 0;
      for (const [item, group] of filterButtons) item.setAttribute('aria-pressed', String(filter === group));
      active = undefined;
      empty.hidden = sections.length > 0;
      results.replaceChildren(...sections.map(({ element }) => element), spacer);
      columns = 0;
      layoutDirty = true;
      scroll.scrollTop = prevScroll;
      revealActiveHint();
      renderViewport();
    }

    const onCacheRefresh = () => {
      buildCategoryLinks();
      render({ preserveScroll: true });
    };
    dataListeners.add(onCacheRefresh);

    results.addEventListener('click', (event) => {
      const emoji = event.target.closest('button[data-emoji]')?.dataset.emoji;
      if (emoji) onPick(emoji);
    });
    search.addEventListener('input', () => {
      filter = undefined;
      if (!searchFrame) searchFrame = requestAnimationFrame(() => {
        searchFrame = 0;
        render();
      });
    });
    clearBtn.addEventListener('click', (event) => {
      event.preventDefault();
      cancelAnimationFrame(searchFrame);
      searchFrame = 0;
      search.value = '';
      filter = undefined;
      render();
      search.focus();
    });
    scroll.addEventListener('scroll', scheduleViewport, { passive: true });
    const observer = new ResizeObserver(() => {
      layoutDirty = true;
      scheduleViewport();
    });
    observer.observe(scroll);

    function buildPackEntries(rawEmojis, activeReaction) {
      const baseList = activeReaction
        ? [activeReaction, ...rawEmojis.filter((item) => item.replace(/\uFE0F/g, '') !== activeReactionNorm)]
        : rawEmojis;
      return baseList.map((item) => byEmoji.get(item) ?? entry(item));
    }

    return {
      search,
      setPack(emojis, { name = 'Quick reactions', history = [], activeReaction = null } = {}) {
        activeReactionNorm = activeReaction ? activeReaction.replace(/\uFE0F/g, '') : '';
        pack = { raw: emojis, entries: buildPackEntries(emojis, activeReaction), name };
        const fallback = new Map(pack.entries.map((item) => [item.emoji, item]));
        historyCounts = new Map();
        const ranked = [];
        for (const { emoji, count } of history) {
          historyCounts.set(emoji, count);
          const item = byEmoji.get(emoji) ?? fallback.get(emoji);
          if (item) ranked.push({ item, count });
        }
        frequent = ranked.sort((a, b) => b.count - a.count).map(({ item }) => item);
        render();
      },
      setActiveReaction(activeReaction) {
        const nextNorm = activeReaction ? activeReaction.replace(/\uFE0F/g, '') : '';
        if (nextNorm === activeReactionNorm) return;
        activeReactionNorm = nextNorm;
        pack.entries = buildPackEntries(pack.raw, activeReaction);
        const keepScroll = scroll.scrollTop > 0 || Boolean(search.value.trim()) || Boolean(filter);
        render({ preserveScroll: keepScroll });
      },
      refreshSelection() {
        for (const item of results.querySelectorAll('button[data-emoji]')) paintSelection(item);
      },
      disconnect() {
        dataListeners.delete(onCacheRefresh);
        observer.disconnect();
        cancelAnimationFrame(frame);
        cancelAnimationFrame(searchFrame);
      },
    };
  }

  return {
    button,
    loadFont,
    mount,
    withCatalog,
    ready,
    getCacheMeta() {
      index();
      return { meta: cacheMeta, totalEmojis: byEmoji.size };
    },
    updateData({ force = false } = {}) {
      return sendRuntimeMessage({ type: 'emoji:update', force });
    },
    clearCache() {
      return sendRuntimeMessage({ type: 'emoji:clear-cache' });
    },
    onDataChange(fn) {
      dataListeners.add(fn);
      return () => dataListeners.delete(fn);
    },
  };
})();
