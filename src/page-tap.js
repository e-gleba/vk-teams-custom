// Passive read-only MAIN-world network tap for VK Teams Web (runs at document_start).
// Buffers early buddylist/histDlgState/myInfo/mchats/RAPI/WebSocket events captured before
// document_idle and replays them when quick-switcher.js signals ready.
(() => {
  'use strict';

  if (globalThis.__VK_TEAMS_CUSTOM_TAP) return;
  globalThis.__VK_TEAMS_CUSTOM_TAP = true;

  const CHANNEL = '__vkTeamsCustomTap';
  const READY_SIGNAL = '__vkTeamsCustomTapReady';
  const RELEVANT_URL_RE = /(?:fetchEvents|startSession|\/bos\/|\/aim\/|\/api\/v\d+\/|\/rapi\/|\/wim\/|getChat|getUser|getDialog|getHistory|archive|folder|search|buddy|contact)/i;
  const WS_URL_RE = /(?:fetchEvents|\/bos\/|\/aim\/|\/api\/|\/rapi|\/wim|\/ws|socket|im)/i;
  const BUFFER_LIMIT = 250;

  let consumerReady = false;
  const earlyBuffer = [];

  function cleanStr(val, max = 140) {
    if (typeof val !== 'string') return '';
    return val.replace(/\s+/g, ' ').trim().slice(0, max);
  }

  function extractMessageText(msg) {
    if (!msg || typeof msg !== 'object') return '';
    if (typeof msg.text === 'string' && msg.text.trim()) return cleanStr(msg.text, 110);
    if (Array.isArray(msg.parts)) {
      for (const part of msg.parts) {
        const text = part?.text?.plain || part?.text || part?.caption || '';
        if (typeof text === 'string' && text.trim()) return cleanStr(text, 110);
      }
    }
    if (msg.parts?.mainPart?.text?.plain) return cleanStr(String(msg.parts.mainPart.text.plain), 110);
    if (msg.sticker || msg.mediaType === 'sticker') return '[Sticker]';
    if (msg.filesharing || msg.mediaType === 'file') return '[File]';
    return '';
  }

  function isBotObj(obj) {
    if (!obj || typeof obj !== 'object') return false;
    return Boolean(
      obj.bot === true
      || obj.isBot === true
      || obj.userType === 'bot'
      || obj.type === 'bot'
      || obj.role === 'bot'
      || obj.anketa?.bot === true
      || obj.anketa?.userType === 'bot',
    );
  }

  function isOfficialObj(obj) {
    if (!obj || typeof obj !== 'object') return false;
    return Boolean(obj.official === true || obj.isOfficial === true || obj.anketa?.official === true);
  }

  function extractPayload(data, url) {
    if (!data || typeof data !== 'object') return null;

    const chats = [];
    const persons = {};
    const personMeta = {};
    const hidden = [];
    const folders = [];
    let mySn = '';
    let archivedSns = null;
    let unarchivedSns = null;
    let hasFullSnapshot = false;

    const addPerson = (p) => {
      const sn = cleanStr(p?.sn || p?.aimId || '', 120);
      if (!sn) return;
      const anketa = p?.anketa && typeof p.anketa === 'object' ? p.anketa : null;
      const fullName = [p?.firstName || anketa?.firstName, p?.lastName || anketa?.lastName].filter(Boolean).join(' ').trim();
      const friendly = cleanStr(p?.friendly || anketa?.friendly || p?.name || fullName || p?.nick || anketa?.nick || '', 100);
      if (friendly) persons[sn] = friendly;
      const bot = isBotObj(p);
      const official = isOfficialObj(p);
      const about = cleanStr(p?.about || anketa?.about || p?.position || anketa?.position || anketa?.jobTitle || '', 160);
      if (bot || official || about) {
        personMeta[sn] = {
          ...(personMeta[sn] || {}),
          ...(bot ? { bot: true } : {}),
          ...(official ? { official: true } : {}),
          ...(about ? { about } : {}),
        };
      }
    };

    const pushChatObj = (obj, extra = {}) => {
      if (!obj || typeof obj !== 'object') return;
      const sn = cleanStr(obj.sn || obj.aimId || obj.chatId || obj.chat?.sn || '', 120);
      if (!sn) return;
      const info = obj.info && typeof obj.info === 'object' ? obj.info : obj.chat && typeof obj.chat === 'object' ? obj.chat : null;
      const name = cleanStr(
        obj.friendly || obj.name || obj.title || obj.chatName || info?.name || info?.friendly || obj.displayId || persons[sn] || '',
        100,
      );
      const rec = { sn, ...extra };
      if (name) rec.name = name;
      const chatType = cleanStr(obj.chatType || info?.chatType || obj.type || '', 24);
      if (chatType && chatType !== 'histDlgState' && chatType !== 'dlgState') rec.chatType = chatType;
      if (isBotObj(obj) || isBotObj(info) || personMeta[sn]?.bot) rec.bot = true;
      if (isOfficialObj(obj) || isOfficialObj(info) || personMeta[sn]?.official) rec.official = true;
      const about = cleanStr(obj.about || info?.about || obj.description || obj.position || personMeta[sn]?.about || '', 160);
      if (about) rec.about = about;
      const members = obj.membersCount ?? info?.membersCount ?? obj.memberCount;
      if (typeof members === 'number' && members > 0) rec.membersCount = members;
      if (typeof obj.unreadCnt === 'number') rec.unread = obj.unreadCnt;
      else if (typeof obj.unreadCount === 'number') rec.unread = obj.unreadCount;
      if (typeof obj.attention === 'boolean') rec.attention = obj.attention;
      const mentions = obj.unreadMentionMeCount ?? obj.unreadMentionsMeCount;
      if (typeof mentions === 'number') rec.mentions = mentions;
      if (obj.lastMsgId != null) rec.lastMsgId = String(obj.lastMsgId);
      if (typeof obj.archived === 'boolean') rec.archived = obj.archived;
      else if (typeof obj.inArchive === 'boolean') rec.archived = obj.inArchive;
      if (typeof obj.muted === 'boolean') rec.muted = obj.muted;
      else if (typeof obj.mute === 'boolean') rec.muted = obj.mute;
      if (typeof obj.pinned === 'boolean') rec.pinned = obj.pinned;
      else if (typeof obj.favorite === 'boolean') rec.pinned = obj.favorite;
      if (typeof obj.stamp === 'string' && obj.stamp) rec.stamp = obj.stamp;
      chats.push(rec);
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
      let dlgCount = 0;
      for (const ev of events) {
        const type = ev?.type;
        const d = ev?.eventData;
        if (!d || typeof d !== 'object') continue;

        if (type === 'myInfo' && typeof d.aimId === 'string') {
          mySn = d.aimId;
        } else if (type === 'buddylist') {
          hasFullSnapshot = true;
          for (const grp of Array.isArray(d.groups) ? d.groups : []) {
            const grpName = cleanStr(grp?.name || '', 60);
            const grpArchived = /archive/i.test(grpName);
            for (const b of Array.isArray(grp?.buddies) ? grp.buddies : []) {
              const sn = cleanStr(b?.aimId || b?.sn || '', 120);
              if (!sn) continue;
              const rec = {
                sn,
                name: cleanStr(b.friendly || b.displayId || sn, 100),
                chatType: cleanStr(b.chatType || '', 24),
                muted: Boolean(b.mute || b.muted),
                archived: Boolean(b.archived || b.inArchive || grpArchived),
                pinned: Boolean(b.pinned || b.favorite),
              };
              if (isBotObj(b)) rec.bot = true;
              if (isOfficialObj(b)) rec.official = true;
              if (typeof b.about === 'string' && b.about.trim()) rec.about = cleanStr(b.about, 160);
              if (grpName && !/^(?:general|buddies|default|contacts)$/i.test(grpName)) rec.folder = grpName;
              chats.push(rec);
            }
          }
        } else if (type === 'histDlgState' || type === 'dlgState') {
          const sn = cleanStr(d.sn || '', 120);
          if (!sn) continue;
          dlgCount++;
          for (const p of Array.isArray(d.persons) ? d.persons : []) addPerson(p);
          const msgs = Array.isArray(d.messages) ? d.messages.filter((m) => m && typeof m === 'object') : [];
          let latest = null;
          for (const m of msgs) {
            if (!latest || (Number(m.time || 0) >= Number(latest.time || 0))) latest = m;
          }
          const extra = {};
          if (latest) {
            const text = extractMessageText(latest);
            if (text) extra.lastText = text;
            if (typeof latest.time === 'number' && latest.time > 0) extra.lastAt = latest.time;
          }
          pushChatObj(d, extra);
        } else if (type === 'mchats' || type === 'chatInfo' || type === 'contacts' || type === 'presence') {
          const list = Array.isArray(d.chats) ? d.chats
            : Array.isArray(d.buddies) ? d.buddies
              : Array.isArray(d.contacts) ? d.contacts
                : Array.isArray(d) ? d
                  : [d];
          for (const item of list) {
            addPerson(item);
            pushChatObj(item);
          }
        } else if (type === 'userInfo') {
          addPerson(d);
        } else if (type === 'hiddenChat' && typeof d.sn === 'string') {
          hidden.push(d.sn);
        } else if (type === 'archive' || type === 'archiveState') {
          const list = Array.isArray(d.chats) ? d.chats : Array.isArray(d.sns) ? d.sns : null;
          if (list) archivedSns = list.map((s) => (typeof s === 'string' ? s : s?.sn)).filter(Boolean);
        } else if (type === 'folders' || type === 'foldersUpdate') {
          const list = Array.isArray(d.folders) ? d.folders : Array.isArray(d.list) ? d.list : [];
          for (const f of list) {
            const name = cleanStr(f?.name || f?.title || '', 60);
            const sns = Array.isArray(f?.chats) ? f.chats : Array.isArray(f?.sns) ? f.sns : [];
            if (name) folders.push({ id: String(f?.id ?? name), name, count: sns.length });
          }
        }
      }
      if (dlgCount >= 8) hasFullSnapshot = true;
    }

    // 2. RAPI responses (getChatInfo, getChatsInfo, getUserInfo, getHistory, search, searchAllDialogs, archive, folders)
    const results = data?.results;
    if (results && typeof results === 'object') {
      if (Array.isArray(results.persons)) {
        for (const p of results.persons) addPerson(p);
      }
      if (/\/rapi\/getChatInfo\b/i.test(url) && typeof results.sn === 'string') {
        pushChatObj(results);
      }
      if (/\/rapi\/getChatsInfo\b/i.test(url) && Array.isArray(results.chats)) {
        for (const c of results.chats) pushChatObj(c);
      }
      if (/\/rapi\/getUserInfo\b/i.test(url)) {
        addPerson(results);
        if (typeof results.sn === 'string') pushChatObj(results);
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
        for (const dlg of dialogs) pushChatObj(dlg);
      }
      if (/\/rapi\/search\b/i.test(url) && Array.isArray(results.data)) {
        for (const entry of results.data) {
          addPerson(entry);
          if (entry?.sn && (isBotObj(entry) || entry.sn.endsWith('@chat.agent'))) {
            pushChatObj(entry);
          }
        }
      }
      if (/\/rapi\/(?:contacts\/get|getDialogs|dialogs\/get)\b/i.test(url)) {
        const list = Array.isArray(results.dialogs) ? results.dialogs
          : Array.isArray(results.chats) ? results.chats
            : Array.isArray(results.contacts) ? results.contacts
              : [];
        if (list.length >= 8) hasFullSnapshot = true;
        for (const entry of list) {
          addPerson(entry);
          pushChatObj(entry);
        }
      }
      if (/\/rapi\/folders/i.test(url) && Array.isArray(results.folders)) {
        for (const f of results.folders) {
          const name = cleanStr(f?.name || f?.title || '', 60);
          const sns = Array.isArray(f?.chats) ? f.chats : Array.isArray(f?.sns) ? f.sns : [];
          if (name) folders.push({ id: String(f?.id ?? name), name, count: sns.length });
        }
      }
    }

    if (
      !chats.length
      && !Object.keys(persons).length
      && !Object.keys(personMeta).length
      && !hidden.length
      && !folders.length
      && !mySn
      && !archivedSns
      && !unarchivedSns
    ) {
      return null;
    }
    return {
      [CHANNEL]: 1,
      chats,
      persons,
      personMeta,
      hidden,
      folders,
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

  // 1. Wrap fetch passively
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

  // 2. Wrap XMLHttpRequest passively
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

  // 3. Wrap WebSocket passively (some corporate VK Teams builds push events over WS)
  const NativeWebSocket = window.WebSocket;
  if (typeof NativeWebSocket === 'function') {
    class PatchedWebSocket extends NativeWebSocket {
      constructor(url, protocols) {
        if (protocols !== undefined) super(url, protocols);
        else super(url);
        try {
          const wsUrl = String(url ?? '');
          if (WS_URL_RE.test(wsUrl)) {
            this.addEventListener('message', (ev) => {
              if (typeof ev.data !== 'string' || ev.data.length < 2 || ev.data[0] !== '{') return;
              try {
                emit(JSON.parse(ev.data), wsUrl);
              } catch {
                // ignore non-JSON WS frames
              }
            });
          }
        } catch {
          // ignore
        }
      }
    }
    window.WebSocket = PatchedWebSocket;
  }
})();
