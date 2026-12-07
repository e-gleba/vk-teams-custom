# VK Teams Emoji

Custom emoji for `https://webim.lesta.group`.

## Layout

- `chromium/` — `manifest.json` + `content.js`
- `firefox/` — `manifest.json` (`gecko.id`) + `content.js`
- `icon48.png` / `icon128.png` — shared, referenced via `../`

`content.js` is identical in both dirs — no build step.

## Load

- Chromium: `chrome://extensions` → Developer mode → Load unpacked → `chromium/`
- Firefox: `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → `firefox/manifest.json`; for permanent install sign via AMO (`gecko.id` already set)

Edit `E` in both `content.js` copies to change emojis.
