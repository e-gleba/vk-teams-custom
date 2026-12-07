// Store preset choices independently of the built-in Default pack.
globalThis.VK_TEAMS_REACTIONS = (() => {
  'use strict';

  const storage = (globalThis.browser ?? globalThis.chrome).storage;
  const KEY = 'reactionPresets';
  const LEGACY_KEY = 'customReactions';
  const HISTORY_KEY = 'reactionHistory';
  const HISTORY_LIMIT = 48;
  const ALL = 'all';
  const NATIVE_SLOTS = 6;
  const base = Object.freeze({ id: 'base', name: 'Default', emojis: Object.freeze(['👍', '👎', '❤️', '🤬', '😮', '🤣']) });

  // Drop only unchanged starter packs when upgrading; keep any renamed or edited packs.
  const retired = new Map([
    ['default', ['Default', '👍', '🤡', '🤦', '🔥', '💩', '✨']],
    ['work', ['Work', '✅', '❌', '⚠️', '📌', '💡', '🎯']],
    ['positive', ['Positive', '❤️', '😂', '😍', '🎉', '👏', '🔥']],
    ['memes', ['Memes', '🤡', '💀', '🗿', '☠️', '👁️', '🤨']],
  ]);
  const sameList = (a, b) => a.length === b.length && a.every((item, i) => item === b[i]);
  const emojiList = (value) => Array.isArray(value)
    ? [...new Set(value.filter((emoji) => typeof emoji === 'string').map((emoji) => emoji.trim()).filter(Boolean))]
    : [];

  function normalize(value, legacy) {
    const migrating = value?.availableId === undefined;
    const presets = new Map();
    for (const preset of Array.isArray(value?.presets) ? value.presets : []) {
      const { id, name } = preset ?? {};
      if (typeof id !== 'string' || !id || id === ALL || id === base.id || typeof name !== 'string' || !name.trim()) continue;
      const emojis = emojiList(preset.emojis);
      if (!emojis.length || (migrating && retired.has(id) && sameList([name.trim(), ...emojis], retired.get(id)))) continue;
      presets.set(id, { id, name: name.trim(), emojis });
    }
    let availableId = migrating ? value?.activeId : value.availableId;
    if (value === undefined) {
      const emojis = emojiList(legacy);
      if (emojis.length && !sameList(emojis, retired.get('default').slice(1))) {
        availableId = 'imported';
        presets.set(availableId, { id: availableId, name: 'My reactions', emojis });
      }
    }
    const visibleId = value?.visibleId;
    return {
      availableId: availableId === base.id || presets.has(availableId) ? availableId : ALL,
      visibleId: presets.get(visibleId)?.emojis.length >= NATIVE_SLOTS ? visibleId : base.id,
      presets: [...presets.values()],
    };
  }

  function normalizeHistory(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    return value.slice(0, HISTORY_LIMIT).filter((item) => {
      if (typeof item?.emoji !== 'string' || !item.emoji || seen.has(item.emoji) || !Number.isSafeInteger(item.count) || item.count < 1) return false;
      seen.add(item.emoji);
      return true;
    });
  }

  let state = normalize();
  let changed = false;
  let history = [];
  let historyChanged = false;
  let historyWrite = Promise.resolve();
  storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (Object.hasOwn(changes, KEY)) {
      changed = true;
      state = normalize(changes[KEY].newValue);
    }
    if (Object.hasOwn(changes, HISTORY_KEY)) {
      historyChanged = true;
      history = normalizeHistory(changes[HISTORY_KEY].newValue);
    }
  });

  const ready = storage.local.get([KEY, LEGACY_KEY, HISTORY_KEY]).then(async (stored) => {
    if (!historyChanged) history = normalizeHistory(stored[HISTORY_KEY]);
    const value = stored[KEY];
    let legacy = stored[LEGACY_KEY];
    if (value === undefined && legacy === undefined) {
      legacy = (await storage.sync.get(LEGACY_KEY).catch(() => ({})))[LEGACY_KEY];
    }
    if (!changed) state = normalize(value, legacy);
  }).catch(() => {});

  // Serialize writes so rapid reactions and clearing history cannot overtake each other.
  function updateHistory(update) {
    const write = historyWrite.then(async () => {
      const next = update(history);
      await storage.local.set({ [HISTORY_KEY]: next });
      history = next;
    });
    historyWrite = write.catch(() => {});
    return write;
  }

  return {
    ALL, NATIVE_SLOTS, base, sameList, ready,
    get value() { return state; },
    get history() { return history; },
    recordUsage(emoji) {
      return updateHistory((items) => {
        const count = items.find((item) => item.emoji === emoji)?.count ?? 0;
        return [{ emoji, count: Math.min(count + 1, Number.MAX_SAFE_INTEGER) }, ...items.filter((item) => item.emoji !== emoji)].slice(0, HISTORY_LIMIT);
      });
    },
    clearHistory() { return updateHistory(() => []); },
    async save(value) {
      const next = normalize(value);
      await storage.local.set({ [KEY]: next });
      changed = true;
      state = next;
      return next;
    },
  };
})();
