# VK Teams Custom Emoji

An extension that lets you build and use named reaction presets in [VK Teams](https://webim.lesta.group/). Both browser editions work without a build step, dependencies, or a background worker.

## Install or update

- **Chrome / Chromium** (or Edge): Open `chrome://extensions/` (or `edge://extensions/`), enable **Developer mode**, and load the `chromium/` folder unpacked. If it’s already installed, click **Reload**.
- **Firefox:** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select `firefox/manifest.json`. If it’s already loaded, click **Reload**. Firefox removes temporary add-ons when it restarts.

Refresh any open VK Teams tabs after installing or reloading the extension. Version **2.7.0** has no toolbar popup; open it from a message in chat.

## React using a preset

Hover over a message in VK Teams and click **Browse emoji reactions**. Choose a preset in the **React** tab and click one of its emoji. The request sends the chosen emoji and the entire preset, in order, without truncating it or adding emoji from another preset.

The preset sent with the first reaction applies to that message. The built-in VK Teams picker shows up to the first six emoji from that preset. With the extension, you can pick from the full preset used on that message. Switching presets in the extension does not change a preset already set on a message.

VK Teams decides which reactions to accept and may impose limits on very large lists. If a request isn’t confirmed, the picker stays open and shows the response code when available.

## Create or edit presets

Open **Settings** inside the same picker. Select a preset to edit or click **New**. Use the catalog to add emoji and click emoji in the preset to remove them. Name the preset and click **Save**. There’s no extension-imposed limit on the number of emoji in a preset. An existing custom reaction list is imported as **My reactions** if it differs from the default.

## Repository layout

`chromium/` and `firefox/` contain the same in-chat picker, content script, icons, and offline catalog. Only the manifests differ. Update both copies when changing shared files.

The catalog comes from Unicode’s [Emoji 18.0 test data](https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt) and includes all 3,972 fully qualified emoji and components listed there. Each folder includes the Unicode data license and [Noto Color Emoji 18.0](https://github.com/googlefonts/noto-emoji/releases/tag/v2026-09-24-unicode18_0) (© 2022 Google Inc., SIL Open Font License 1.1). The picker loads the bundled font on first open, without contacting a font server. This does not change how the VK Teams page or other users’ devices render reactions.
