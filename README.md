# Post Cleaner

A small Chrome extension that deletes your own posts and undoes your reposts on
x.com by clicking the same buttons you would, slowly and at randomised intervals.
It makes no network requests of its own, asks only for the `storage` permission,
and only runs on `https://x.com/*`. Plain HTML, CSS and JS: no build step, no
dependencies, small enough to read in full before you run it.

Not affiliated with or endorsed by X.

> **Know the risk.** X's automation rules prohibit scripting the website and say it
> may lead to permanent suspension. The pacing here makes the activity look less
> mechanical; it does not make it allowed. The safety limits are conservative
> guesses: X does not publish its detection thresholds. Use it on your own account,
> at your own risk.

## Before you start

1. **Download your archive**: X → Settings → Your account → Download an archive.
   Deletion is permanent; the archive is your backup.
2. **Set X's language to English**: the extension finds the menu item by its
   label, "Delete".

## Install

The extension isn't on the Chrome Web Store; you load it from this repository.

1. Get the code: **Code → Download ZIP** on GitHub (then unzip it), or
   ```
   git clone https://github.com/k-r-e-b/post-cleaner.git
   ```
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the **`extension`** folder inside the
   repository (the one containing `manifest.json`, not the repository root).
4. Pin the extension (puzzle-piece icon) so the popup is one click away.
5. Reload any x.com tab that was already open.

To update: download again or `git pull`, click the reload icon on the
extension's card in `chrome://extensions`, then reload the x.com tab.

## Use

1. Go to `https://x.com/<your-handle>/with_replies` (replies are only listed there).
2. Open the popup. It should say **Ready on @you**.
3. **Dry run first** (on by default): press Start. Posts it would delete get a red
   outline, reposts it would undo an orange one. Check the log.
4. **First real test**: untick Dry run, set *Deletes per session* to 1–3, Start.
   Check your profile to confirm those posts are gone.
5. **Real sessions**: set the session size back up and run. Keep the tab visible
   (its own window is fine); Chrome slows down timers in background tabs.
   Each session stops by itself; start the next one later.

While it runs, the extension icon shows a countdown badge: blue for the gap
before the next delete, purple for a break, a green dot while it works on a
post, `!` if it stopped on a problem. The popup shows the same countdown in full.

It stops by itself on anything unexpected: an X error message, a captcha or
challenge, leaving your profile, a missing button, or a post that did not disappear.
Read the reason in the popup, deal with it, and don't restart straight away if X complained.

## Settings

| Setting | Default | Allowed | What it does |
|---|---|---|---|
| Gap between deletes | 8–20 s | ≥ 5 s | Random wait after each delete, skewed towards the short end |
| Take a break every | 15–40 deletes | 5–60 | When to take a longer break |
| Break length | 60–240 s | ≥ 30 s | How long the break lasts |
| Deletes per session | 100–200 | 1–300 | Session stops by itself after this many |
| Delay between clicks | 500–2000 ms | ≥ 300 ms | Pause between More → Delete → Confirm |
| Only posts before | (empty) | | Keep anything on or after this date |
| Also undo reposts | on | | Undo reposts as well as deleting your posts |

Every value is a range; each run draws a fresh random number from it. The limits
live in `config.js` and are enforced twice: in the popup when saving, and again
in the content script before running.

The date filter uses the date shown on the post, so for a repost that's the
original post's date, not when you reposted it.

## How it is built (for learning)

```
extension/            The extension Chrome loads
  manifest.json         Declares the extension: permissions, popup, content script.
  config.js             Shared defaults and safety limits, plus validation.
  content.js            Runs inside x.com. Finds posts, clicks, paces, stops on trouble.
  background.js         Service worker. Sets the countdown badge on the extension icon.
  popup.html/css/js     The UI. Settings, Start/Stop, countdown, log.
test/content.test.mjs   Tests content.js on a fake X page.
```

- **Manifest V3** is the current extension format. This one asks only for
  `storage`; the content script's `matches` limits it to x.com.
- **Content scripts** run in the page but in an *isolated world*: they share the
  DOM with X's own code but not its JavaScript variables. Files listed together
  in `content_scripts.js` share one scope, which is how `content.js` uses `config.js`.
- **The popup is short-lived**: it is destroyed as soon as it loses focus. So the
  long-running loop lives in the content script, and all state (settings,
  progress, log, totals) is in `chrome.storage.local`. The popup re-renders on
  `chrome.storage.onChanged`.
- **Extension CSP**: MV3 pages may only run scripts from the extension itself: no
  inline scripts, no `eval`, nothing remote. That's why the popup's JS is in
  `popup.js`, not inside `popup.html`.
- **Service worker** (`background.js`): content scripts can't use `chrome.action`,
  so `content.js` sends badge text with `chrome.runtime.sendMessage` and the
  service worker sets it. It's per tab, so only the x.com tab running shows it.
- **Messaging**: the popup calls `chrome.tabs.sendMessage` to the active tab with
  `status`, `start` or `stop`; `content.js` answers in `chrome.runtime.onMessage`.
- **Selectors**: X's markup has `data-testid` attributes (`tweet`, `caret`,
  `confirmationSheetConfirm`, `unretweet`, …), which are more stable than class
  names. They're all in the `SEL` object at the top of `content.js`; if X changes
  its markup, that's where to fix it.

### Tests

```
cd test
npm install
npm test
```

It runs `content.js` against a fake X page (jsdom): dry run, date filter,
reposts, session cap, stopping on X errors, slow background tabs, and the
settings limits. npm is only used here, for jsdom; the extension itself has no
dependencies.

### Debugging

- **Popup**: right-click the extension icon → *Inspect popup*.
- **Content script**: open DevTools on the x.com tab. Its logs start with
  `[post-cleaner]`. To run code in its world, pick the extension in the console's
  context dropdown (it says "top" by default).
- **Storage**: in the popup's DevTools, run `chrome.storage.local.get(null).then(console.log)`.
