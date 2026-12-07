# CLAUDE.md

Chrome extension (Manifest V3) that deletes the user's own X posts by clicking the
UI slowly. How it's built: [docs/how-it-works.md](docs/how-it-works.md).

## Decisions to keep

- **`extension/` stays plain HTML/CSS/JS: no build step, no framework, no npm
  dependencies.** A React + Tailwind popup was tried and rolled back. Users load
  this folder directly with "Load unpacked".
- **No network requests and no new permissions.** It asks only for `storage` and
  runs only on `https://x.com/*`; the README promises this. Don't add `fetch`,
  remote scripts, analytics, or host permissions.
- **Don't lower the safety floors** in `extension/config.js`, and keep pacing
  conservative. Validation runs in the popup and again in `content.js`; keep both.
- **When unsure, stop.** On anything unexpected (X error toast, captcha, missing
  button, post not gone) the run stops with a clear message, never retries blindly.
- **Design is flat and monochrome** (parchment `#e5e4e0`, ink `#1d1d1d`, 1px
  hairlines, no shadows, gradients or colour). Match `extension/popup.css`.

## Working on it

- X's selectors are all in `SEL` at the top of `extension/content.js`; when X
  changes its markup, fix them there.
- Tests: `cd test && npm install && npm test` (runs `content.js` on a fake X page
  with jsdom). Add a case there for any change to the deletion loop.
- Bump `version` in `extension/manifest.json` (and `test/package.json`) on changes,
  so users can see in `chrome://extensions` that they reloaded the new one.
- If the popup's look changes, update the screenshots in `docs/screenshots/` (use
  made-up data only, never a real handle or real posts).
