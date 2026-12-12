# VK Teams Custom Emoji

<p align="center">
  <img src="src/icon128.png" alt="VK Teams Custom Emoji icon" width="128"/>
</p>

<p align="center">
  <a href="https://github.com/e-gleba/vk-teams-custom/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/e-gleba/vk-teams-custom/ci.yml?branch=main&amp;label=ci&amp;style=flat-square" alt="CI status"/></a>
  <a href="https://github.com/e-gleba/vk-teams-custom/releases"><img src="https://img.shields.io/github/v/release/e-gleba/vk-teams-custom?style=flat-square" alt="GitHub release"/></a>
  <a href="https://addons.mozilla.org/en-US/firefox/addon/vk-teams-custom-emoji/"><img src="https://img.shields.io/amo/v/vk-teams-custom-emoji?label=firefox%20addons&amp;style=flat-square" alt="Firefox Add-ons version"/></a>
  <a href="https://addons.mozilla.org/en-US/firefox/addon/vk-teams-custom-emoji/"><img src="https://img.shields.io/amo/users/vk-teams-custom-emoji?label=firefox%20users&amp;style=flat-square" alt="Firefox Add-ons users"/></a>
  <a href="license.md"><img src="https://img.shields.io/github/license/e-gleba/vk-teams-custom?style=flat-square" alt="License: MIT"/></a>
</p>

<p align="center">
  <a href="https://github.com/e-gleba/vk-teams-custom/actions/workflows/ci.yml"><img src="https://img.shields.io/badge/%E2%96%B6_run-ci-2ea44f?style=flat-square" alt="Run CI"/></a>
  <a href="https://github.com/e-gleba/vk-teams-custom/actions/workflows/publish_release.yml"><img src="https://img.shields.io/badge/%E2%96%B6_run-release-2ea44f?style=flat-square" alt="Run release"/></a>
</p>

<p align="center">
  <img src=".github/assets/preview.png" alt="VK Teams Custom Emoji picker preview" width="380"/>
</p>

Universal browser extension for reacting to **messages with any Unicode emoji** in the **VK Teams / VK Workspace web client** (cloud or self-hosted servers; **web version only**). Zero runtime dependencies, zero `npm install`, automatic local CLDR keyword caching, and light/black theming synced to VK Workspace.

## Install

### Option 1 — Prebuilt release (no tools needed)

Download the latest package from [Releases](https://github.com/e-gleba/vk-teams-custom/releases):
- **Chromium browsers** (Chrome, Yandex, Edge, Brave): unzip `vk-teams-custom-chromium-*.zip`
- **Firefox Desktop & Android**: install the signed build from [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/vk-teams-custom-emoji/), or use `vk-teams-custom-firefox-*.xpi` (or unzip `vk-teams-custom-firefox-*.zip`) from [Releases](https://github.com/e-gleba/vk-teams-custom/releases)

### Option 2 — Build from source

**Prerequisites:** [Node.js](https://nodejs.org/) 20+ (no `npm install` or external packages required; `zip` CLI is only needed on Linux/macOS when using `--pack`).

```sh
git clone https://github.com/e-gleba/vk-teams-custom.git
cd vk-teams-custom
node scripts/build.mjs
```

This generates ready-to-load browser folders in `dist/chromium/` and `dist/firefox/`.

### Load into your browser

| Browser | Extensions page | What to load |
| --- | --- | --- |
| **Chrome / Chromium** | [chrome://extensions/](chrome://extensions/) | Enable **Developer mode** → **Load unpacked** → `dist/chromium/` |
| **Yandex Browser** | [browser://extensions/](browser://extensions/) | Enable **Developer mode** → **Load unpacked** → `dist/chromium/` |
| **Microsoft Edge** | [edge://extensions/](edge://extensions/) | Enable **Developer mode** → **Load unpacked** → `dist/chromium/` |
| **Firefox (Desktop)** | [about:debugging#/runtime/this-firefox](about:debugging#/runtime/this-firefox) | **Load Temporary Add-on…** → `dist/firefox/manifest.json` (or `.xpi`) |
| **Firefox (Android)** | **Settings → Install extension from file** | Tap the Firefox logo 5× in **Settings → About** (Nightly / Fennec), then select `vk-teams-custom-firefox.xpi` |

> Browsers block clicking internal `chrome://`, `browser://`, `edge://`, and `about:` URLs from remote web pages — open them directly in the address bar if blocked.

## Connect your VK Teams server

| Default | Dark blue |
| :---: | :---: |
| <img src=".github/assets/setup_page.png" alt="VK Teams Custom Emoji setup page (Default theme)" width="440"/> | <img src=".github/assets/setup_page_dark.png" alt="VK Teams Custom Emoji setup page (Dark blue theme)" width="440"/> |

On first install (or whenever no servers are configured), the **Setup** page opens automatically and the toolbar icon displays a `!` badge until a server is connected (and a `+` badge whenever an unconnected VK Teams tab is open):

1. **Detected VK Teams:** Open VK Teams / VK Workspace tabs appear at the top — click **Enable** for 1-click setup, or expand **Pick from open tabs** inside **Add server** for custom-branded corporate servers.
2. **Manual URL:** Or paste any VK Teams web address (for example `webim.company.com` or `myteam.mail.ru`) and click **Connect**.
3. Approve access for that site only (no broad all-sites permissions). The extension activates immediately on open VK Teams tabs and auto-detects the API endpoint and version from live traffic (optional override under **Advanced**).
4. **Appearance:** Switch between **System**, **Default**, and **Dark blue** themes under **Appearance** (synced across both the full settings page and toolbar popup).

You can also open the extension menu anytime from your browser toolbar, or use the adaptive mobile layout on Firefox Android:

| Toolbar popup (Default) | Toolbar popup (Dark blue) | Mobile (Firefox Android) |
| :---: | :---: | :---: |
| <img src=".github/assets/extension_menu.png" alt="VK Teams Custom Emoji toolbar popup (Default)" width="280"/> | <img src=".github/assets/extension_menu_dark.png" alt="VK Teams Custom Emoji toolbar popup (Dark blue)" width="280"/> | <img src=".github/assets/setup_mobile.png" alt="VK Teams Custom Emoji mobile setup page" width="240"/> |

<details>
<summary>Appearance settings preview</summary>
<p align="center">
  <img src=".github/assets/setup_appearance.png" alt="VK Teams Custom Emoji appearance settings" width="640"/>
</p>
</details>

## Pick a reaction

Once your server is connected, hover over any message in VK Teams and click the smiley button (**Browse emoji reactions**) to open the picker:

<p align="center">
  <img src=".github/assets/how_to_pick_a_reaction.png" alt="Hover a message and click Browse emoji reactions to pick any emoji" width="540"/>
</p>

## Vim Quick Switcher (`Ctrl+K` / `⌘K`)

| Default (`INSERT`) | Dark blue (`NORMAL` + keymap) |
| :---: | :---: |
| <img src=".github/assets/quick_switcher.png" alt="Vim Quick Switcher in Default theme" width="440"/> | <img src=".github/assets/quick_switcher_dark.png" alt="Vim Quick Switcher in Dark blue Normal mode" width="440"/> |

Jump between all indexed chats, unread dialogs, bots & services, directory people (`rapi/search`), live VK Teams workspace map, and actions from the keyboard — using physical key codes (`e.code`) so every shortcut works identically on **English and Russian** layouts, with **Slack** and **Vim** ergonomics:

- **`Ctrl+K` / `⌘K`** — Open Quick Switcher (Slack standard; fuzzy-filter across all indexed chats with automatic `@chat.agent` name resolution, or prefix `@` people, `!` unread, `~` bots & services, `#` groups & channels, `/` workspace map, `>` commands)
- **`Alt+Shift+J` / `Alt+Shift+K`** *(or Slack's **`Alt+Shift+↓` / `Alt+Shift+↑`**)* — Jump directly to the next / previous unread chat
- **`Alt+Shift+H`** — Switch back to your previous chat (Vim `Ctrl+^` alternate buffer)
- **Inside the switcher:** `Ctrl+J`/`Ctrl+K` (or `j`/`k` in `NORMAL` mode), `gg`/`G`, `Ctrl+D`/`Ctrl+U`, `Tab`/`h`/`l` (or `u`/`p`/`b`/`m`) to switch scopes, `Ctrl+I` to toggle the **Live Info Inspector** (ID, description, members, quick actions), `1`–`9` instant jump in `NORMAL` mode, `Esc`/`Ctrl+[` to toggle `INSERT ↔ NORMAL`, `?` for inline keymap help. Can be toggled anytime under **Settings → Shortcuts**.

> [!NOTE]
> **Vimium / Vimium-C, Slack & VK Teams compatibility:**
> - **Zero bare global shortcuts** — Vimium's `f`, `o`, `J`/`K`, `/`, `H`/`L` remain completely untouched on VK Teams pages.
> - **Vimium-safe `NORMAL` mode** — focus stays inside a real `<input>` (with hidden caret) even in `NORMAL` mode, so Vimium/Vimium-C stays paused and never reloads (`r`), scrolls (`j`/`k`/`u`), or opens Vomnibar (`o`) while you navigate the switcher. If Vimium intercepts `Esc` to blur inputs, the switcher detects the blur cleanly and keeps focus contained.
> - **Zero VK Teams / browser conflicts** — avoids VK Teams hotkeys (`Ctrl+B/I/U/F`, `Ctrl+Shift+A`) and browser shortcuts (`Ctrl+T/W/L/R/Tab`, Firefox `Ctrl+Shift+K` DevTools).

## Development

```sh
node scripts/build.mjs --watch                # Auto-rebuild dist/chromium/ and dist/firefox/ on save
node scripts/build.mjs --check                # Validate JS syntax, manifests, and file references
node scripts/build.mjs --check --lint         # Also run Mozilla web-ext lint (--warnings-as-errors)
node scripts/build.mjs --check --pack --lint  # Full CI verification + .zip and .xpi packaging
```

For live auto-reloading Firefox dev without clicking Reload, you can optionally use Mozilla's [`web-ext`](https://extensionworkshop.com/documentation/develop/getting-started-with-web-ext/):

```sh
npx web-ext run -s dist/firefox
```

## Features

- **Full Unicode 18.0 catalog (3,972 emoji):** Offline-ready with bundled [Noto Color Emoji 18.0](https://github.com/googlefonts/noto-emoji/releases/tag/v2026-09-24-unicode18_0) loaded locally on first open.
- **One-click remove:** Your currently placed reaction appears **first** in the picker highlighted with a cross (`×`) overlay — click it to remove immediately.
- **Frequency-sorted categories & relevance search:** 21 split upper tabs ordered by workplace and Unicode usage frequency (base emoji ahead of skin-tone variants), relevance-ranked EN + RU search, and monochrome quick-filter icons inside the search bar.
- **Visible preset — 6 shortcuts (Beta):** Optionally customize the 6 shortcuts attached to a message under **Settings → Presets** (built-in default: 👍 👎 ❤️ 🤬 😮 🤣).
- **Automatic CLDR cache:** Fetches English and Russian CLDR search keywords (and future Unicode additions) from [`emojibase-data`](https://emojibase.dev/docs/datasets/) via jsDelivr (with unpkg fallback) on first load and caches locally. Manage updates under **Settings → Emoji data**.
- **VK Workspace theme & diagnostics:** Automatically adapts to VK Teams' light or dark/black appearance, inherits the page font, shows errors inline at the top of the picker (no corner toasts), and provides a copyable **Settings → Debug log**.
- **Privacy & AMO-clean verification:** Collects **zero personal data** (`data_collection_permissions: ["none"]`), requests host access only for VK Teams servers you explicitly connect, avoids dynamic `innerHTML` injection, and passes Mozilla's `web-ext lint --warnings-as-errors` in CI with 0 errors and 0 warnings.

> [!WARNING]
> **Visible preset (6 shortcuts) is in beta:**
> - It only takes effect when you place the **first** reaction on a message — once any reaction has been added, VK Teams locks that message's available reaction set.
> - Custom 6-emoji shortcuts are shown in **VK Teams native desktop and mobile apps**; the **web client** continues to display its stock built-in reaction bar.

## Layout

- `src/` — single source of truth for all scripts, setup UI, offline catalog, font, and icons
- `manifests/` — shared `base.json` (single version source) plus tiny `chromium.json` and `firefox.json` overrides
- `scripts/build.mjs` — zero-dependency builder, validator, watcher, and packager (outputs to ignored `dist/`)

MIT — see [license.md](license.md).
