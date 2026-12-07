# Post Cleaner

A small Chrome extension that deletes your own posts and undoes your reposts on
x.com by clicking the same buttons you would, slowly and at randomised intervals.
It makes no network requests of its own, asks only for the `storage` permission,
and only runs on `https://x.com/*`. Plain HTML, CSS and JS: no build step, no
dependencies, small enough to read in full before you run it.

Not affiliated with or endorsed by X.

<p>
  <img src="docs/screenshots/running.png" width="300" alt="Popup during a session: a countdown of 12 seconds until the next delete, 37 of 142 done, Stop button">
  &nbsp;
  <img src="docs/screenshots/log.png" width="300" alt="Popup on a break with 2:30 left, and the log of deleted posts open">
</p>

<details>
<summary>Settings</summary>
<br>
<img src="docs/screenshots/settings.png" width="300" alt="Settings: dry run, undo reposts, a date filter, and min–max ranges for every timing value">
</details>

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

## Learn more

[How it works](docs/how-it-works.md): how the extension is built (Manifest V3,
content script, popup, messaging), how to run its tests, and how to debug it.
