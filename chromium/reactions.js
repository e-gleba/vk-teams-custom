// Named reaction presets are kept in this browser profile.
globalThis.VK_TEAMS_REACTIONS = (() => {
  'use strict';

  const storage = (globalThis.browser ?? globalThis.chrome).storage;
  const KEY = 'reactionPresets';
  const LEGACY_KEY = 'customReactions';
  const defaults = [
    { id: 'default', name: 'Default', emojis: ['👍', '🤡', '🤦', '🔥', '💩', '✨'] },
    { id: 'work', name: 'Work', emojis: ['✅', '❌', '⚠️', '📌', '💡', '🎯'] },
    { id: 'positive', name: 'Positive', emojis: ['❤️', '😂', '😍', '🎉', '👏', '🔥'] },
    { id: 'memes', name: 'Memes', emojis: ['🤡', '💀', '🗿', '☠️', '👁️', '🤨'] },
  ];

  function emojiList(value) {
    return Array.isArray(value) ? [...new Set(value.filter((emoji) => typeof emoji === 'string' && emoji.trim()))] : [];
  }

  function normalize(value, legacy) {
    const presets = new Map();
    if (Array.isArray(value?.presets)) {
      for (const preset of value.presets) {
        if (typeof preset?.id !== 'string' || typeof preset.name !== 'string') continue;
        const name = preset.name.trim();
        const emojis = emojiList(preset.emojis);
        if (name && emojis.length) presets.set(preset.id, { id: preset.id, name, emojis });
      }
    }
    if (presets.size) {
      const activeId = presets.has(value.activeId) ? value.activeId : presets.keys().next().value;
      return { activeId, presets: [...presets.values()] };
    }
    const emojis = emojiList(legacy);
    const sameAsDefault = emojis.length === defaults[0].emojis.length && emojis.every((emoji, i) => emoji === defaults[0].emojis[i]);
    return emojis.length && !sameAsDefault
      ? { activeId: 'imported', presets: [...defaults, { id: 'imported', name: 'My reactions', emojis }] }
      : { activeId: 'default', presets: defaults };
  }

  let state = normalize();
  let changed = false;
  storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.hasOwn(changes, KEY)) {
      changed = true;
      state = normalize(changes[KEY].newValue);
    }
  });

  const ready = storage.local.get([KEY, LEGACY_KEY]).then(async (stored) => {
    let legacy = stored[LEGACY_KEY];
    if (stored[KEY] === undefined && legacy === undefined) {
      legacy = (await storage.sync.get(LEGACY_KEY).catch(() => ({})))[LEGACY_KEY];
    }
    if (!changed) state = normalize(stored[KEY], legacy);
  }).catch(() => {});

  return {
    ready,
    get value() { return state; },
    async save(value) {
      const next = normalize(value);
      await storage.local.set({ [KEY]: next });
      changed = true;
      state = next;
      return next;
    },
  };
})();
