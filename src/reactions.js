// Store exact 6-emoji visible presets, reaction history, and lightweight debug logs.
globalThis.VK_TEAMS_REACTIONS = (() => {
  'use strict';

  const storage = (globalThis.browser ?? globalThis.chrome).storage;
  const INSTANCE = typeof location?.origin === 'string' && location.origin !== 'null' ? location.origin : 'default';
  const GLOBAL_KEY = 'reactionPresets';
  const GLOBAL_HISTORY_KEY = 'reactionHistory';
  const KEY = `${GLOBAL_KEY}:${INSTANCE}`;
  const LEGACY_KEY = 'customReactions';
  const HISTORY_KEY = `${GLOBAL_HISTORY_KEY}:${INSTANCE}`;
  const LOG_KEY = 'debugLog';
  const DEBUG_KEY = 'debugLogging';
  const HISTORY_LIMIT = 48;
  const LOG_LIMIT = 80;
  const NATIVE_SLOTS = 6;
  const base = Object.freeze({ id: 'base', name: 'Default', emojis: Object.freeze(['👍', '👎', '❤️', '🤬', '😮', '🤣']) });

  // Drop only unchanged starter packs when upgrading from legacy versions; keep edited packs.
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
    const migrating = value !== undefined && !Object.hasOwn(value, 'visibleId') && !Object.hasOwn(value, 'availableId');
    const presets = new Map();
    for (const preset of Array.isArray(value?.presets) ? value.presets : []) {
      const { id, name } = preset ?? {};
      if (typeof id !== 'string' || !id || id === 'all' || id === base.id || typeof name !== 'string' || !name.trim()) continue;
      const emojis = emojiList(preset.emojis);
      if (emojis.length < NATIVE_SLOTS) continue;
      if (migrating && retired.has(id) && sameList([name.trim(), ...emojis], retired.get(id))) continue;
      presets.set(id, { id, name: name.trim(), emojis: emojis.slice(0, NATIVE_SLOTS) });
    }
    let visibleId = value?.availableId && value.availableId !== 'all'
      ? value.availableId
      : value?.visibleId ?? value?.activeId;
    if (value === undefined) {
      const emojis = emojiList(legacy);
      if (emojis.length >= NATIVE_SLOTS && !sameList(emojis, retired.get('default').slice(1))) {
        visibleId = 'imported';
        presets.set(visibleId, { id: visibleId, name: 'My reactions', emojis: emojis.slice(0, NATIVE_SLOTS) });
      }
    }
    return {
      visibleId: presets.has(visibleId) ? visibleId : base.id,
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

  function normalizeLogs(value) {
    if (!Array.isArray(value)) return [];
    return value.slice(-LOG_LIMIT).filter((entry) => entry && typeof entry.msg === 'string');
  }

  let state = normalize();
  let changed = false;
  let history = [];
  let historyChanged = false;
  let logs = [];
  let logsChanged = false;
  let debugEnabled = false;
  let debugChanged = false;
  let historyWrite = Promise.resolve();
  let logWrite = Promise.resolve();
  const logListeners = new Set();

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
    if (Object.hasOwn(changes, LOG_KEY)) {
      logsChanged = true;
      logs = normalizeLogs(changes[LOG_KEY].newValue);
      for (const fn of logListeners) fn(logs);
    }
    if (Object.hasOwn(changes, DEBUG_KEY)) {
      debugChanged = true;
      debugEnabled = changes[DEBUG_KEY].newValue === true;
    }
  });

  const ready = storage.local.get([KEY, GLOBAL_KEY, LEGACY_KEY, HISTORY_KEY, GLOBAL_HISTORY_KEY, LOG_KEY, DEBUG_KEY]).then(async (stored) => {
    if (!historyChanged) history = normalizeHistory(stored[HISTORY_KEY] ?? stored[GLOBAL_HISTORY_KEY]);
    if (!logsChanged) logs = normalizeLogs(stored[LOG_KEY]);
    if (!debugChanged) debugEnabled = stored[DEBUG_KEY] === true;
    const value = stored[KEY] ?? stored[GLOBAL_KEY];
    let legacy = stored[LEGACY_KEY];
    if (value === undefined && legacy === undefined) {
      legacy = (await storage.sync.get(LEGACY_KEY).catch(() => ({})))[LEGACY_KEY];
    }
    if (!changed) state = normalize(value, legacy);
  }).catch(() => {});

  // Serialize writes so rapid updates cannot overtake each other.
  function updateHistory(update) {
    const write = historyWrite.then(async () => {
      const next = update(history);
      await storage.local.set({ [HISTORY_KEY]: next });
      history = next;
    });
    historyWrite = write.catch(() => {});
    return write;
  }

  function updateLogs(update) {
    const write = logWrite.then(async () => {
      const stored = await storage.local.get(LOG_KEY).catch(() => ({}));
      const current = normalizeLogs(stored[LOG_KEY] ?? logs);
      const next = update(current).slice(-LOG_LIMIT);
      await storage.local.set({ [LOG_KEY]: next });
      logs = next;
      for (const fn of logListeners) fn(logs);
    });
    logWrite = write.catch(() => {});
    return write;
  }

  return {
    NATIVE_SLOTS, INSTANCE, base, sameList, ready,
    get value() { return state; },
    get history() { return history; },
    get logs() { return logs; },
    get debugLogging() { return debugEnabled; },
    async setDebugLogging(value) {
      debugChanged = true;
      debugEnabled = !!value;
      await storage.local.set({ [DEBUG_KEY]: debugEnabled });
      return debugEnabled;
    },
    log(level, scope, msg) {
      if (!debugEnabled) return Promise.resolve();
      const entry = { ts: Date.now(), level, scope, msg: String(msg) };
      return updateLogs((items) => [...items, entry]);
    },
    clearLogs() { return updateLogs(() => []); },
    onLogsChange(fn) {
      logListeners.add(fn);
      return () => logListeners.delete(fn);
    },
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
