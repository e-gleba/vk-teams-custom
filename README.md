# VK Teams Custom Emoji

<p align="center">
  <img src="chromium/icon128.png" alt="VK Teams Custom Emoji icon" width="128"/>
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

Universal browser extension that lets you react with the full Unicode emoji catalog on **any VK Teams / VK Workspace server** (cloud or self-hosted) and customize the 6 shortcuts shown in its built-in reaction picker. Zero build step, zero runtime dependencies, automatic local CLDR keyword caching, and light/black theming synced to VK Workspace.

## Install & setup

Download a packaged release from [Releases](https://github.com/e-gleba/vk-teams-custom/releases) or load directly from a local clone:

- **Chrome / Chromium:** Open [`chrome://extensions/`](chrome://extensions/), enable **Developer mode**, click **Load unpacked**, and select `chromium/` (or the unzipped `vk-teams-custom-chromium.zip`). Click **Reload** to update.
- **Yandex Browser:** Open [`browser://extensions/`](browser://extensions/), enable **Developer mode**, and load the `chromium/` folder unpacked.
- **Edge:** Open [`edge://extensions/`](edge://extensions/), enable **Developer mode**, and load the `chromium/` folder unpacked.
- **Firefox (Desktop):** Open [`about:debugging#/runtime/this-firefox`](about:debugging#/runtime/this-firefox), click **Load Temporary Add-on…**, and select `firefox/manifest.json` (or `vk-teams-custom-firefox.xpi`). Click **Reload** to update.
- **Firefox (Android / Mobile):** Download `vk-teams-custom-firefox.xpi` from [Releases](https://github.com/e-gleba/vk-teams-custom/releases). In Firefox Nightly / Fennec, tap the Firefox logo 5 times in **Settings → About** to enable Developer options, then choose **Settings → Install extension from file** and pick the `.xpi` file.

> Note: Most browsers block opening internal `chrome://`, `browser://`, `edge://`, and `about:` links from web pages for security — copy or drag the link to the address bar if clicking is blocked in your browser.

### Connect your VK Teams server

On first install, the **Setup** page opens automatically (you can also open it anytime by clicking the extension icon in your browser toolbar):

1. Enter your VK Teams web URL (for example `https://webim.company.com` or `https://myteam.mail.ru`) — or click **Use current tab** from the toolbar popup while viewing VK Teams.
2. Click **Connect** and approve access for that site only (no broad all-sites permissions required).
3. The extension registers itself on your server immediately and auto-detects the RAPI API endpoint and version from live page traffic (custom API URL/version override is also available under **Advanced**).

## React with any emoji

Hover over a message and click the smiley button (**Browse emoji reactions**). The category bar stays pinned at the top while the Telegram-style search strip scrolls smoothly with the list.

- **One-click remove:** If you already placed a reaction on a message, it appears **first** in the picker highlighted with a cross (`×`) overlay — click it to remove immediately.
- **Inline error banner:** No intrusive corner toast notifications; errors appear inline in red at the top of the picker, with full details logged under **Settings → Debug log**.
- **Relevance-ranked search & quick filters:** Search by English or Russian name/keyword (e.g. `power` or `сила` for 💪), pasted emoji, or shortcode (`:thumbsup:`, `:+1:`), ranked by exactness, personal history, and workplace/Unicode frequency. Swipe the monochrome quick-filter icons inside the search bar for instant category filtering.
- **Frequency-sorted categories:** Oversized Unicode groups are split into 21 focused upper tabs ordered by workplace and Unicode usage frequency, with base emojis surfaced ahead of skin-tone variants.
- **Frequently used:** Ranks successful reactions by frequency (with recency breaking ties). Stored locally in your browser and clearable under **Settings → Reaction history**.
- **VK Workspace theme & typography:** Automatically adapts to VK Teams' light or dark/black appearance and inherits the page's font.

## Visible preset (6 shortcuts)

All 3,972 Unicode emoji are always available in this picker. **Visible preset** controls the **exact 6** shortcuts shown in VK Teams' built-in reaction picker (including for people without the extension):

- The built-in **Default** preset is 👍 👎 ❤️ 🤬 😮 🤣.
- Click the gear icon (**Settings → Presets**) and click **+ New** to create a custom preset, or select an existing one to edit. Every preset holds **exact 6 emoji** — click slots to remove and pick emoji from the catalog to fill all 6.
- Select your preset under **Visible preset** to activate it.

Clicking an emoji sends the reaction together with the full catalog, placing your 6 visible shortcuts first. The first reaction sets the available shortcuts for that message; changing presets later won't modify existing messages.

## Automatic emoji & keyword updates

On first load (and weekly in the background), the extension fetches Unicode CLDR annotations (English and Russian) and any newly released Unicode emoji from [`emojibase-data`](https://emojibase.dev/docs/datasets/) via jsDelivr (with unpkg fallback), builds a compact lookup index, and caches it locally in browser storage. Everything stays offline-ready using the bundled Unicode 18.0 catalog if CDNs are unreachable.

Open **Settings → Emoji data** (or the toolbar popup footer) to view the cached CLDR version, check for updates on demand, or rebuild the local cache.

## Diagnostics

Open **Settings → Debug log** inside the in-chat picker to inspect timestamped RAPI responses, detected API endpoints, and cache sync events (session tokens are never logged), with one-click **Copy** and **Clear**.

## Repository layout

`chromium/` and `firefox/` share identical scripts, setup UI, icons, and offline catalog — only `manifest.json` differs (Firefox includes `gecko`, `gecko_android`, and `background.scripts`). Update both copies when editing shared files.

The offline catalog comes from Unicode's [Emoji 18.0 test data](https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt) (3,972 entries) and bundles [Noto Color Emoji 18.0](https://github.com/googlefonts/noto-emoji/releases/tag/v2026-09-24-unicode18_0) (© 2022 Google Inc., SIL Open Font License 1.1) loaded locally on first open.
