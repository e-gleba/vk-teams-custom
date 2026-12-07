// VK Teams Custom Emoji — content script for https://webim.lesta.group
(() => {
  'use strict';

  const RAPI_URL = 'https://u.lesta.group';
  const RAPI_VERSION = '125';
  const picker = globalThis.VK_TEAMS_CHAT_PICKER;

  const MESSAGE_SELECTOR = '.imMessage, .im-message';
  const MENU_SELECTOR = '.im-quick-menu-block';
  let aimsid = null;

  function getAimsid() {
    for (const cookie of document.cookie.split(';')) {
      const idx = cookie.indexOf('=');
      if (idx < 0) continue;
      const name = cookie.slice(0, idx).trim();
      if (name === 'aimsid') return decodeURIComponent(cookie.slice(idx + 1).trim());
    }
    const pattern = /\d{3}\.\d+\.\d+:[a-zA-Z0-9.@_-]+/;
    for (const store of [localStorage, sessionStorage]) {
      try {
        for (let i = 0; i < store.length; i++) {
          const key = store.key(i);
          const value = store.getItem(key);
          if (typeof value !== 'string') continue;
          const match = value.match(pattern);
          if (match) return match[0];
        }
      } catch {
        // storage may be inaccessible — ignore
      }
    }
    return null;
  }

  function toast(text, ok = true) {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = `position:fixed;top:20px;right:20px;padding:12px 16px;background:${ok ? '#2f9e44' : '#e03131'};color:#fff;border-radius:8px;z-index:10001;font:14px system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.2)`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2800);
  }

  // Return an explanatory message on failure, or null when VK Teams confirms the request.
  async function setReaction(message, messageId, chatId, reaction, reactions) {
    if (!message.isConnected || message.getAttribute('data-arch-id') !== messageId ||
      message.getAttribute('data-parent-chat-sn') !== chatId) {
      return 'The message changed. Reopen its reaction picker and try again.';
    }
    if (!aimsid) {
      aimsid = getAimsid();
      if (!aimsid) return 'Your VK Teams session could not be found. Sign in again and retry.';
    }
    // Send the full allowed list, independent of the picker’s current page or search.
    if (!reactions.includes(reaction)) return 'Choose an emoji from the available list.';
    // Keep the numeric message ID as text to avoid rounding large IDs before serialization.
    const envelope = JSON.stringify({ reqId: crypto.randomUUID(), aimsid });
    const params = JSON.stringify({ chatId, reactions, reaction });
    const body = `${envelope.slice(0, -1)},"params":{"msgId":${messageId},${params.slice(1)}}`;
    try {
      const res = await fetch(`${RAPI_URL}/api/v${RAPI_VERSION}/rapi/reaction/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/plain' },
        signal: AbortSignal.timeout(12000),
        body,
      });
      const data = await res.json().catch(() => null);
      const code = data?.status?.code;
      if (res.ok && String(code) === '20000') {
        toast(`${reaction} accepted by VK Teams`);
        return null;
      }
      const detail = !res.ok ? `HTTP ${res.status}` : code ?? 'unexpected response';
      return `VK Teams didn’t confirm ${reaction} (${detail}). If this message already has reactions, try its built-in reaction picker.`;
    } catch (error) {
      return error.name === 'TimeoutError'
        ? 'VK Teams didn’t respond in time. Check the message before trying again.'
        : 'Couldn’t reach VK Teams. Check your connection and try again.';
    }
  }

  function addButton(menu) {
    if (!menu.closest(MESSAGE_SELECTOR) || menu.querySelector(':scope > .vk-custom-emoji-btn')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vk-custom-emoji-btn';
    btn.title = 'Browse emoji reactions';
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    // Outline smiley, stroke = currentColor so it follows VK Teams' gray toolbar tint in light and dark themes.
    btn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M6.75 11.75c.8 1.2 1.9 1.75 3.25 1.75s2.45-.55 3.25-1.75"/><circle cx="7.5" cy="8" r=".6" fill="currentColor"/><circle cx="12.5" cy="8" r=".6" fill="currentColor"/></svg>';
    btn.style.cssText = 'cursor:pointer;display:flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;background:transparent;color:#818c99;border-radius:6px;transition:color .12s,background-color .12s';
    btn.onmouseenter = () => { btn.style.color = '#2688eb'; btn.style.backgroundColor = 'rgba(129,140,153,.15)'; };
    btn.onmouseleave = () => { btn.style.color = '#818c99'; btn.style.backgroundColor = 'transparent'; };
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Read IDs on click: the chat can reuse message nodes as you scroll.
      const message = menu.closest(MESSAGE_SELECTOR);
      const messageId = message?.getAttribute('data-arch-id') ?? '';
      const chatId = message?.getAttribute('data-parent-chat-sn');
      if (!/^(?:0|[1-9]\d*)$/.test(messageId) || !chatId) {
        toast('Could not identify this message.', false);
        return;
      }
      picker.toggle(btn, (emoji, preset) => setReaction(message, messageId, chatId, emoji, preset));
    }, true);
    menu.appendChild(btn);
  }

  document.querySelectorAll(MENU_SELECTOR).forEach(addButton);
  new MutationObserver((mutations) => {
    const menus = new Set();
    for (const { target, addedNodes } of mutations) {
      if (target.nodeType === Node.ELEMENT_NODE && target.matches(MENU_SELECTOR)) menus.add(target);
      for (const node of addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE || !node.isConnected) continue;
        if (node.matches(MENU_SELECTOR)) menus.add(node);
        for (const menu of node.querySelectorAll(MENU_SELECTOR)) menus.add(menu);
      }
    }
    for (const menu of menus) if (menu.isConnected) addButton(menu);
  }).observe(document.body, { childList: true, subtree: true });
})();
