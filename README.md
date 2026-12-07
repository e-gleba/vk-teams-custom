# VK Teams Custom Emoji

[![CI](https://github.com/e-gleba/vk-teams-custom/actions/workflows/ci.yml/badge.svg)](https://github.com/e-gleba/vk-teams-custom/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/e-gleba/vk-teams-custom)](https://github.com/e-gleba/vk-teams-custom/releases/latest)
[![License](https://img.shields.io/github/license/e-gleba/vk-teams-custom)](LICENSE)
[![Run release](https://img.shields.io/badge/release-run%20workflow-2ea44f?logo=github)](https://github.com/e-gleba/vk-teams-custom/actions/workflows/publish_release.yml)

<p align="center">
  <img src=".github/assets/preview.png" alt="VK Teams Custom Emoji picker preview" width="380" />
</p>

An extension that lets you react with the full emoji catalog or a custom list in [VK Teams](https://webim.lesta.group/). Both browser editions work without a build step, dependencies, or a background worker.

## Install or update

- **Chrome / Chromium** (or Edge): Open `chrome://extensions/` (or `edge://extensions/`), enable **Developer mode**, and load the `chromium/` folder unpacked. If it’s already installed, click **Reload**.
- **Firefox:** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select `firefox/manifest.json`. If it’s already loaded, click **Reload**. Firefox removes temporary add-ons when it restarts.

Refresh any open VK Teams tabs after installing or reloading the extension. Open the picker from a message in chat; there’s no toolbar popup.

## React with any emoji

Hover over a message and click **Browse emoji reactions**. The picker opens on the clock at **Frequently used**. Scroll through the categories in one list, or click an icon to jump to its section. Search stays at the top and looks across all available emoji by name, pasted emoji, or shortcode such as `:thumbsup:` or `:rofl:`. The picker keeps the same size even with few or no matches.

**Frequently used** ranks successful reactions by how often you’ve used them, with the latest use breaking ties. History is stored only in your browser, respects the current preset, and can be cleared in **Settings → Reaction history**. **Skin tones & hair** contains nine standalone modifiers; full emoji variants are under **People & Body**.

## Choose what’s available and what’s visible

- **Available emoji** determines what can be used. **All emoji** is the default. Choose a preset to limit the list to that pack.
- **Visible preset** sets the first six shortcuts shown in VK Teams’ built-in picker, including for people without the extension. The built-in **Default** pack is 👍 👎 ❤️ 🤬 😮 🤣. With **All emoji** enabled, you can choose any preset with at least six emoji. If you limit availability to a preset, the separate visible setting is disabled and VK Teams uses the first six (or fewer) from that preset.

In **Settings → Presets**, click **New preset** to copy the current visible pack, or select one of your existing presets to edit. Use the catalog to toggle emoji, or clear the list and add them in the order you want. Saving a preset doesn’t activate it; select it under **Available emoji** or **Visible preset**. Upgrading removes unchanged old starter packs but keeps custom and edited ones.

Clicking an emoji sends one reaction and the full allowed list, with the native shortcuts first. Search doesn’t change that list. The first reaction sets the list for that message; changing the settings won’t update existing messages. VK Teams controls what it accepts and may limit large lists.

## Repository layout

`chromium/` and `firefox/` contain the same in-chat picker, content script, icons, and offline catalog. Only the manifests differ. Update both copies when changing shared files.

The catalog comes from Unicode’s [Emoji 18.0 test data](https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt) and includes all 3,972 fully qualified emoji and components listed there. Each folder includes the Unicode data license and [Noto Color Emoji 18.0](https://github.com/googlefonts/noto-emoji/releases/tag/v2026-09-24-unicode18_0) (© 2022 Google Inc., SIL Open Font License 1.1). The picker loads the bundled font on first open, without contacting a font server. This does not change how the VK Teams page or other users’ devices render reactions.
