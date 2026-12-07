# How Post Cleaner works

Notes on how the extension is put together, how to run its tests, and how to
debug it. For installing and using it, see the [README](../README.md).

## Files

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

## Tests

```
cd test
npm install
npm test
```

It runs `content.js` against a fake X page (jsdom): dry run, date filter,
reposts, session cap, stopping on X errors, slow background tabs, and the
settings limits. npm is only used here, for jsdom; the extension itself has no
dependencies.

## Debugging

- **Popup**: right-click the extension icon → *Inspect popup*.
- **Content script**: open DevTools on the x.com tab. Its logs start with
  `[post-cleaner]`. To run code in its world, pick the extension in the console's
  context dropdown (it says "top" by default).
- **Storage**: in the popup's DevTools, run `chrome.storage.local.get(null).then(console.log)`.
