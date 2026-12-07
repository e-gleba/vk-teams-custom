# VK Teams Custom Emoji

<p align="center">
  <img src="src/icon128.png" alt="VK Teams Custom Emoji icon" width="128"/>
</p>

<p align="center">
  <a href="https://github.com/e-gleba/vk-teams-custom/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/e-gleba/vk-teams-custom/ci.yml?branch=main&label=ci" alt="ci"/></a>
  <a href="https://github.com/e-gleba/vk-teams-custom/releases"><img src="https://img.shields.io/github/v/release/e-gleba/vk-teams-custom" alt="release"/></a>
</p>

<p align="center">
  <a href="https://github.com/e-gleba/vk-teams-custom/actions/workflows/ci.yml"><img src="https://img.shields.io/badge/%E2%96%B6_run-ci-2ea44f" alt="Run CI"/></a>
  <a href="https://github.com/e-gleba/vk-teams-custom/actions/workflows/publish_release.yml"><img src="https://img.shields.io/badge/%E2%96%B6_run-release-2ea44f" alt="Run release"/></a>
</p>

<p align="center">
  <img src=".github/assets/preview.png" alt="VK Teams Custom Emoji picker preview" width="380"/>
</p>

Universal browser extension for reacting with the full Unicode emoji catalog on **any VK Teams / VK Workspace server** (cloud or self-hosted) and customizing the 6 shortcuts shown in its built-in reaction picker. Zero runtime dependencies, zero `npm install`, automatic local CLDR keyword caching, and light/black theming synced to VK Workspace.

## Install

### Option 1 — Prebuilt release (no tools needed)

Download the latest package from [Releases](https://github.com/e-gleba/vk-teams-custom/releases):
- **Chromium browsers** (Chrome, Yandex, Edge, Brave): unzip `vk-teams-custom-chromium-*.zip`
- **Firefox Desktop & Android**: use `vk-teams-custom-firefox-*.xpi` (or unzip `vk-teams-custom-firefox-*.zip`)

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

On first install, the **Setup** page opens automatically (also accessible anytime by clicking the extension icon in your toolbar):

1. Enter your VK Teams web URL (for example `https://webim.company.com` or `https://myteam.mail.ru`) — or click **Use current tab** in the toolbar popup while viewing VK Teams.
2. Click **Connect** and approve access for that site only (no broad all-sites permissions).
3. The extension activates on your server immediately and auto-detects the RAPI API endpoint and version from live traffic (custom API URL/version override is available under **Advanced**).

## Development

```sh
node scripts/build.mjs --watch         # Auto-rebuild dist/chromium/ and dist/firefox/ on save
node scripts/build.mjs --check         # Validate JS syntax, manifests, and file references
node scripts/build.mjs --check --pack  # Build + package .zip and .xpi into dist/
```

For live auto-reloading Firefox dev without clicking Reload, you can optionally use Mozilla's [`web-ext`](https://extensionworkshop.com/documentation/develop/getting-started-with-web-ext/):

```sh
npx web-ext run -s dist/firefox
```

## Features

- **Full Unicode 18.0 catalog (3,972 emoji):** Offline-ready with bundled [Noto Color Emoji 18.0](https://github.com/googlefonts/noto-emoji/releases/tag/v2026-09-24-unicode18_0) loaded locally on first open.
- **One-click remove:** Your currently placed reaction appears **first** in the picker highlighted with a cross (`×`) overlay — click it to remove immediately.
- **Frequency-sorted categories & relevance search:** 21 split upper tabs ordered by workplace and Unicode usage frequency (base emoji ahead of skin-tone variants), relevance-ranked EN + RU search, and monochrome quick-filter icons inside the search bar.
- **Visible preset (6 shortcuts):** Customize the exact **6** shortcuts shown in VK Teams' built-in reaction picker under **Settings → Presets** (built-in default: 👍 👎 ❤️ 🤬 😮 🤣).
- **Automatic CLDR cache:** Fetches English and Russian CLDR search keywords (and future Unicode additions) from [`emojibase-data`](https://emojibase.dev/docs/datasets/) via jsDelivr (with unpkg fallback) on first load and caches locally. Manage updates under **Settings → Emoji data**.
- **VK Workspace theme & diagnostics:** Automatically adapts to VK Teams' light or dark/black appearance, inherits the page font, shows errors inline at the top of the picker (no corner toasts), and provides a copyable **Settings → Debug log**.

## Layout

- `src/` — single source of truth for all scripts, setup UI, offline catalog, font, and icons
- `manifests/` — shared `base.json` (single version source) plus tiny `chromium.json` and `firefox.json` overrides
- `scripts/build.mjs` — zero-dependency builder, validator, watcher, and packager (outputs to ignored `dist/`)

MIT — see [license.md](license.md).
