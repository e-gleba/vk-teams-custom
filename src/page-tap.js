// Passive read-only MAIN-world network tap for VK Teams Web (runs at document_start).
// Buffers early buddylist/histDlgState/myInfo events captured before document_idle and
// replays them when quick-switcher.js signals ready, giving a complete real-time chat index.
(() => {
  'use strict';

  if (globalThis.__VK_TEAMS_CUSTOM_TAP) return;
  globalThis.__VK_TEAMS_CUSTOM_TAP = true;

  const CHANNEL = '__vkTeamsCustomTap';
  const READY_SIGNAL = '__vkTeamsCustomTapReady';
  const RELEVANT_URL_RE = /(?:fetchEvents|\/bos\/|\/aim\/|\/api\/v\d+\/|\/rapi\/|\/wim\/)/i;
  const BUFFER_LIMIT = 120;

  let consumerReady = false;
  const earlyBuffer = [];

  function extractMessageText(msg) {
    if (!msg || typeof msg !== 'object') return '';
    if (typeof msg.text === 'string' && msg.text.trim()) return msg.text.replace(/\s+/g, ' ').trim().slice(0, 110);
    if (Array.isArray(msg.parts)) {
      for (const part of msg.parts) {
        const text = part?.text?.plain || part?.text || part?.caption || '';
        if (typeof text === 'string' && text.trim()) return text.replace(/\s+/g, ' ').trim().slice(0, 110);
      }
    }
    if (msg.parts?.mainPart?.text?.plain) return String(msg.parts.mainPart.text.plain).replace(/\s+/g, ' ').trim().slice(0, 110);
    if (msg.sticker || msg.mediaType === 'sticker') return '[Sticker]';
    if (msg.filesharing || msg.mediaType === 'file') return '[File]';
    return '';
  }

  function extractPayload(data, url) {
    if (!data || typeof data !== 'object') return null;

    const chats = [];
    const persons = {};
    const hidden = [];
    let mySn = '';
    let archivedSns = null;
    let unarchivedSns = null;
    let hasFullSnapshot = false;

    const addPerson = (p) => {
      if (p?.sn && typeof p.sn === 'string') {
        const friendly = p.friendly || p.nick || [p.firstName, p.lastName].filter(Boolean).join(' ').trim();
        if (friendly) persons[p.sn] = String(friendly).trim();
      }
    };

    // startSession response carries myInfo directly under response.data.myInfo
    if (typeof data?.response?.data?.myInfo?.aimId === 'string') {
      mySn = data.response.data.myInfo.aimId;
    }

    // 1. WIM fetchEvents stream: response.data.events[] (or top-level events[])
    const events = Array.isArray(data?.response?.data?.events)
      ? data.response.data.events
      : Array.isArray(data?.events)
        ? data.events
        : null;

    if (events) {
      for (const ev of events) {
        const type = ev?.type;
        const d = ev?.eventData;
        if (!d || typeof d !== 'object') continue;

        if (type === 'myInfo' && typeof d.aimId === 'string') {
          mySn = d.aimId;
        } else if (type === 'buddylist') {
          hasFullSnapshot = true;
          for (const grp of Array.isArray(d.groups) ? d.groups : []) {
            const grpArchived = /archive/i.test(String(grp?.name || ''));
            for (const b of Array.isArray(grp?.buddies) ? grp.buddies : []) {
              const sn = typeof b?.aimId === 'string' ? b.aimId.trim() : '';
              if (!sn) continue;
              chats.push({
                sn,
                name: String(b.friendly || b.displayId || sn).trim(),
                chatType: b.chatType || '',
                muted: Boolean(b.mute || b.muted),
                archived: Boolean(b.archived || b.inArchive || grpArchived),
                pinned: Boolean(b.pinned || b.favorite),
              });
            }
          }
        } else if (type === 'histDlgState') {
          const sn = typeof d.sn === 'string' ? d.sn.trim() : '';
          if (!sn) continue;
          hasFullSnapshot = true;
          for (const p of Array.isArray(d.persons) ? d.persons : []) addPerson(p);
          const msgs = Array.isArray(d.messages) ? d.messages.filter((m) => m && typeof m === 'object') : [];
          let latest = null;
          for (const m of msgs) {
            if (!latest || (Number(m.time || 0) >= Number(latest.time || 0))) latest = m;
          }
          const rec = { sn };
          if (typeof d.unreadCnt === 'number') rec.unread = d.unreadCnt;
          if (typeof d.attention === 'boolean') rec.attention = d.attention;
          const mentions = d.unreadMentionMeCount ?? d.unreadMentionsMeCount;
          if (typeof mentions === 'number') rec.mentions = mentions;
          if (d.lastMsgId != null) rec.lastMsgId = String(d.lastMsgId);
          if (typeof d.archived === 'boolean') rec.archived = d.archived;
          if (typeof d.inArchive === 'boolean') rec.archived = d.inArchive;
          if (typeof d.muted === 'boolean') rec.muted = d.muted;
          if (typeof d.mute === 'boolean') rec.muted = d.mute;
          if (typeof d.pinned === 'boolean') rec.pinned = d.pinned;
          if (latest) {
            const text = extractMessageText(latest);
            if (text) rec.lastText = text;
            if (typeof latest.time === 'number' && latest.time > 0) rec.lastAt = latest.time;
          }
          if (persons[sn]) rec.name = persons[sn];
          chats.push(rec);
        } else if (type === 'hiddenChat' && typeof d.sn === 'string') {
          hidden.push(d.sn);
        } else if (type === 'archive' || type === 'archiveState') {
          const list = Array.isArray(d.chats) ? d.chats : Array.isArray(d.sns) ? d.sns : null;
          if (list) archivedSns = list.filter((s) => typeof s === 'string');
        }
      }
    }

    // 2. RAPI responses (getHistory, getChatInfo, searchAllDialogs, search, archive)
    const results = data?.results;
    if (results && typeof results === 'object') {
      if (Array.isArray(results.persons)) {
        for (const p of results.persons) addPerson(p);
      }
      if (/\/rapi\/getChatInfo\b/i.test(url) && typeof results.sn === 'string') {
        chats.push({
          sn: results.sn,
          name: String(results.name || results.sn).trim(),
          chatType: results.chatType || 'group',
        });
      }
      if (/\/rapi\/getHistory\b/i.test(url) && typeof results.sn === 'string') {
        const rec = { sn: results.sn };
        if (typeof results.unreadCnt === 'number') rec.unread = results.unreadCnt;
        const mentions = results.unreadMentionMeCount ?? results.unreadMentionsMeCount;
        if (typeof mentions === 'number') rec.mentions = mentions;
        if (results.lastMsgId != null) rec.lastMsgId = String(results.lastMsgId);
        chats.push(rec);
      }
      if (/\/rapi\/archive\/get\b/i.test(url) && Array.isArray(results.chats)) {
        archivedSns = results.chats.map((c) => (typeof c === 'string' ? c : c?.sn)).filter(Boolean);
      }
      if (/\/rapi\/archive\/chatsModify\b/i.test(url)) {
        if (Array.isArray(results.addChats)) archivedSns = results.addChats;
        if (Array.isArray(results.delChats)) unarchivedSns = results.delChats;
      }
      if (/\/rapi\/searchAllDialogs\b/i.test(url)) {
        const dialogs = Array.isArray(results.dialogs) ? results.dialogs : [];
        for (const dlg of dialogs) {
          const sn = String(dlg?.sn || dlg?.chat?.sn || '').trim();
          if (!sn) continue;
          chats.push({
            sn,
            name: String(dlg?.name || dlg?.title || dlg?.chat?.name || persons[sn] || sn).trim(),
          });
        }
      }
    }

    if (!chats.length && !Object.keys(persons).length && !hidden.length && !mySn && !archivedSns && !unarchivedSns) {
      return null;
    }
    return {
      [CHANNEL]: 1,
      chats,
      persons,
      hidden,
      mySn,
      archivedSns,
      unarchivedSns,
      hasFullSnapshot,
    };
  }

  function dispatchPayload(payload) {
    if (!consumerReady) {
      if (earlyBuffer.length >= BUFFER_LIMIT) earlyBuffer.shift();
      earlyBuffer.push(payload);
    }
    window.postMessage(payload, location.origin);
  }

  function emit(data, url) {
    try {
      const payload = extractPayload(data, url);
      if (payload) dispatchPayload(payload);
    } catch {
      // never interfere with page execution
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    if (event.data?.[READY_SIGNAL] === 1) {
      consumerReady = true;
      while (earlyBuffer.length) {
        const next = earlyBuffer.shift();
        try { window.postMessage(next, location.origin); } catch { /* ignore */ }
      }
    }
  });

  // Wrap fetch passively
  const nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = function patchedFetch(input, init) {
      const promise = nativeFetch.apply(this, arguments);
      try {
        const url = typeof input === 'string' ? input : (input?.url || '');
        if (RELEVANT_URL_RE.test(url)) {
          promise.then((res) => {
            if (!res || !res.ok) return;
            res.clone().json().then((json) => emit(json, url), () => {});
          }, () => {});
        }
      } catch {
        // ignore
      }
      return promise;
    };
  }

  // Wrap XMLHttpRequest passively
  const nativeOpen = XMLHttpRequest.prototype.open;
  const nativeSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function patchedOpen(_method, url) {
    try {
      this.__vkCustomUrl = typeof url === 'string' ? url : String(url ?? '');
    } catch {
      this.__vkCustomUrl = '';
    }
    return nativeOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function patchedSend() {
    try {
      const url = this.__vkCustomUrl || '';
      if (RELEVANT_URL_RE.test(url)) {
        this.addEventListener('load', function onLoad() {
          try {
            if (this.status < 200 || this.status >= 300) return;
            const raw = this.responseType === 'json' ? this.response
              : (this.responseType === '' || this.responseType === 'text') ? JSON.parse(this.responseText)
                : null;
            if (raw) emit(raw, url);
          } catch {
            // ignore non-JSON responses
          }
        }, { once: true });
      }
    } catch {
      // ignore
    }
    return nativeSend.apply(this, arguments);
  };
})();
