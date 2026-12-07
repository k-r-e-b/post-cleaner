// Content script: runs inside the x.com page and does the actual work by
// clicking the same buttons you would. It makes no network requests itself.
//
// The deletion loop lives here, not in the popup, because the popup is
// destroyed as soon as it loses focus. The popup only sends start/stop and
// reads progress from chrome.storage.

(() => {
  // X's DOM test ids. If X changes its markup, this is the place to fix.
  const SEL = {
    article: 'article[data-testid="tweet"]',
    userName: '[data-testid="User-Name"]',
    caret: '[data-testid="caret"]',
    menuItem: '[role="menuitem"]',
    confirm: '[data-testid="confirmationSheetConfirm"]',
    unretweet: '[data-testid="unretweet"]',
    unretweetConfirm: '[data-testid="unretweetConfirm"]',
    profileLink: 'a[data-testid="AppTabBar_Profile_Link"]',
    toast: '[data-testid="toast"]',
    primaryColumn: '[data-testid="primaryColumn"]',
  };
  const DELETE_TEXT = 'Delete'; // menu item label; requires X's language set to English
  const BAD_SIGNS = /something went wrong|rate limit|try again|unusual activity|temporarily (limited|restricted)/i;

  let running = false;
  let stopRequested = false;

  // ---------- small helpers ----------

  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const randInt = (lo, hi) => Math.floor(rand(lo, hi + 1));
  // Skewed towards the low end: people mostly act quickly, sometimes slowly.
  const skewed = ([lo, hi]) => lo + (hi - lo) * Math.pow(Math.random(), 1.6);

  // A sleep that wakes up early when Stop is pressed.
  async function sleep(ms) {
    const end = Date.now() + ms;
    while (Date.now() < end && !stopRequested) {
      await new Promise((r) => setTimeout(r, Math.min(250, end - Date.now())));
    }
  }

  // Polls until fn() returns something truthy, or gives up after timeoutMs.
  // Background tabs get slowed down by Chrome, and X may not update the page
  // until the tab is visible again. So only time spent visible counts towards
  // timeoutMs; time spent hidden has its own, much longer, limit.
  const HIDDEN_LIMIT_MS = 120000;
  async function waitFor(fn, timeoutMs) {
    let visibleMs = 0;
    let hiddenMs = 0;
    let last = Date.now();
    for (;;) {
      const v = fn();
      if (v) return v;
      const now = Date.now();
      if (document.hidden) hiddenMs += now - last;
      else visibleMs += now - last;
      last = now;
      if (visibleMs > timeoutMs || hiddenMs > HIDDEN_LIMIT_MS) return null;
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  // Shows a short text on the extension icon (via background.js).
  function badge(text, color = '#536471') {
    chrome.runtime.sendMessage({ type: 'badge', text, color }).catch(() => {});
  }

  const shortTime = (ms) => {
    const secs = Math.ceil(ms / 1000);
    return secs < 60 ? `${secs}s` : `${Math.ceil(secs / 60)}m`;
  };

  // A visible wait: publishes when it ends (for the popup's countdown) and
  // updates the icon badge every second.
  async function countdown(ms, reason) {
    const until = Date.now() + ms;
    await setProgress({ waitUntil: until, waitReason: reason });
    while (!stopRequested && Date.now() < until) {
      badge(shortTime(until - Date.now()), reason === 'break' ? '#8b5cf6' : '#1d9bf0');
      await sleep(Math.min(1000, until - Date.now()));
    }
    await setProgress({ waitUntil: 0, waitReason: '' });
    if (!stopRequested) badge('•', '#00ba7c'); // working on the next post
  }

  async function log(text) {
    const line = `${new Date().toLocaleTimeString()}  ${text}`;
    console.log('[post-cleaner]', text);
    const { log: lines = [] } = await chrome.storage.local.get('log');
    lines.push(line);
    await chrome.storage.local.set({ log: lines.slice(-100) });
  }

  async function setProgress(patch) {
    const { progress = {} } = await chrome.storage.local.get('progress');
    await chrome.storage.local.set({ progress: { ...progress, ...patch } });
  }

  async function bumpTotal(key) {
    const { totals = { deleted: 0, unreposted: 0 } } = await chrome.storage.local.get('totals');
    totals[key] = (totals[key] || 0) + 1;
    await chrome.storage.local.set({ totals });
  }

  // ---------- reading the page ----------

  function myHandle() {
    const a = document.querySelector(SEL.profileLink);
    const h = a && a.getAttribute('href');
    return h ? h.replace(/^\//, '').toLowerCase() : null;
  }

  function onOwnProfile(me) {
    return (location.pathname.split('/')[1] || '').toLowerCase() === me;
  }

  // The first User-Name block in an article is the post's author (a quoted
  // post inside it has its own, later, User-Name block).
  function authorOf(article) {
    const block = article.querySelector(SEL.userName);
    if (!block) return null;
    for (const a of block.querySelectorAll('a[href^="/"]')) {
      const h = a.getAttribute('href').slice(1);
      if (/^[A-Za-z0-9_]{1,15}$/.test(h)) return h.toLowerCase();
    }
    return null;
  }

  // Finds the next post on screen to act on. Everything inspected is tagged
  // with data-pc so it is not looked at twice.
  function nextTarget(me, s, cutoff) {
    for (const el of document.querySelectorAll(SEL.article)) {
      if (el.dataset.pc) continue;
      const author = authorOf(el);
      let kind = null;
      if (author === me) kind = 'delete';
      else if (s.includeReposts && el.querySelector(SEL.unretweet)) kind = 'unrepost';
      if (!kind) {
        el.dataset.pc = 'skip'; // someone else's post, e.g. the post you replied to
        continue;
      }
      if (cutoff) {
        const t = el.querySelector('time');
        const when = t && new Date(t.dateTime);
        if (!when || isNaN(when) || when >= cutoff) {
          el.dataset.pc = 'keep';
          continue;
        }
      }
      return { el, kind };
    }
    return null;
  }

  function badToast() {
    const toast = document.querySelector(SEL.toast);
    return toast && BAD_SIGNS.test(toast.textContent) ? `X said: "${toast.textContent.trim()}"` : null;
  }

  // Anything that looks like X pushing back ends the session immediately.
  function troubleSign(me) {
    if (!onOwnProfile(me)) return 'Left your profile page.';
    if (document.querySelector('iframe[src*="arkose"], iframe[src*="captcha"], iframe[title*="challenge" i]')) {
      return 'A challenge / captcha appeared.';
    }
    const toast = badToast();
    if (toast) return toast;
    const col = document.querySelector(SEL.primaryColumn);
    if (col && /something went wrong/i.test(col.innerText)) return 'X shows "Something went wrong".';
    return null;
  }

  function clearMarks() {
    for (const el of document.querySelectorAll('[data-pc]')) {
      delete el.dataset.pc;
      el.style.outline = '';
    }
  }

  // ---------- actions ----------

  const clickPause = (s) => sleep(rand(...s.clickDelay));

  async function deletePost(el, s) {
    const caret = el.querySelector(SEL.caret);
    if (!caret) return 'No "More" (…) button on the post.';
    caret.click();
    await clickPause(s);

    const item = await waitFor(
      () => [...document.querySelectorAll(SEL.menuItem)].find((m) => m.textContent.trim() === DELETE_TEXT),
      4000,
    );
    if (!item) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return 'No "Delete" in the menu. Is X set to English?';
    }
    item.click();
    await clickPause(s);

    const confirm = await waitFor(() => document.querySelector(SEL.confirm), 4000);
    if (!confirm) return 'The delete confirmation did not appear.';
    confirm.click();

    const gone = await waitFor(() => badToast() || !el.isConnected || !el.querySelector(SEL.caret), 8000);
    if (typeof gone === 'string') return gone;
    if (!gone) return 'The post was still there after confirming (waited 8 s visible or 2 min in the background). Check whether it was deleted.';
    el.dataset.pc = 'done';
    return null;
  }

  async function undoRepost(el, s) {
    const btn = el.querySelector(SEL.unretweet);
    if (!btn) return 'Repost button not found.';
    btn.click();
    await clickPause(s);

    const confirm = await waitFor(() => document.querySelector(SEL.unretweetConfirm), 4000);
    if (!confirm) return 'The "Undo repost" option did not appear.';
    confirm.click();

    const undone = await waitFor(() => badToast() || !el.isConnected || !el.querySelector(SEL.unretweet), 8000);
    if (typeof undone === 'string') return undone;
    if (!undone) return 'The repost was still there after undoing (waited 8 s visible or 2 min in the background).';
    el.dataset.pc = 'done';
    return null;
  }

  // ---------- the main loop ----------

  async function run(rawSettings) {
    // Validate again here: never trust that the popup did it.
    const { settings: s } = pcValidate(rawSettings);
    running = true;
    stopRequested = false;
    clearMarks();

    const me = myHandle();
    if (!me) return finish('error', 'Could not find your handle. Are you logged in?');
    if (!onOwnProfile(me)) return finish('error', `Open https://x.com/${me}/with_replies first.`);

    const cutoff = s.beforeDate ? new Date(`${s.beforeDate}T00:00:00`) : null;
    const cap = randInt(...s.session);
    let done = 0;
    let nextBreak = randInt(...s.pauseEvery);
    let emptyScrolls = 0;

    await setProgress({ state: 'running', dryRun: s.dryRun, sessionDone: 0, sessionCap: cap, error: '', waitUntil: 0, waitReason: '' });
    badge('•', '#00ba7c');
    await log(`${s.dryRun ? 'DRY RUN' : 'Session'} started as @${me}, cap ${cap}${cutoff ? `, only posts before ${s.beforeDate}` : ''}.`);

    while (!stopRequested && done < cap) {
      const trouble = troubleSign(me);
      if (trouble) return finish('error', `Stopped: ${trouble}`);

      const target = nextTarget(me, s, cutoff);
      if (!target) {
        if (emptyScrolls >= 8) {
          await log('No more matching posts found on the page.');
          break;
        }
        window.scrollBy(0, window.innerHeight * 0.8);
        emptyScrolls++;
        await sleep(rand(1500, 3000));
        continue;
      }
      emptyScrolls = 0;

      target.el.scrollIntoView({ block: 'center' });
      await sleep(rand(400, 1200));
      if (stopRequested) break;

      const label = target.kind === 'delete' ? 'delete' : 'undo repost';
      const snippet = (target.el.querySelector('[data-testid="tweetText"]')?.textContent || '').slice(0, 60);

      if (s.dryRun) {
        target.el.dataset.pc = 'preview';
        target.el.style.outline = target.kind === 'delete' ? '3px solid #e0245e' : '3px solid #f5a623';
        done++;
        await setProgress({ sessionDone: done });
        await log(`[dry run] would ${label}: "${snippet}"`);
        await sleep(300);
        continue;
      }

      const err = target.kind === 'delete' ? await deletePost(target.el, s) : await undoRepost(target.el, s);
      if (err) return finish('error', `Stopped: ${err}`);

      done++;
      await bumpTotal(target.kind === 'delete' ? 'deleted' : 'unreposted');
      await setProgress({ sessionDone: done });
      await log(`${label === 'delete' ? 'Deleted' : 'Undid repost'} (${done}/${cap}): "${snippet}"`);
      if (done >= cap) break;

      if (done >= nextBreak) {
        const secs = rand(...s.pauseLength);
        await setProgress({ state: 'break' });
        await log(`Taking a break for ${Math.round(secs)} s.`);
        await countdown(secs * 1000, 'break');
        await setProgress({ state: 'running' });
        nextBreak = done + randInt(...s.pauseEvery);
      } else {
        const ms = skewed(s.gap) * 1000;
        await log(`Next in ${(ms / 1000).toFixed(1)} s.`);
        await countdown(ms, 'gap');
      }
    }

    if (stopRequested) return finish('stopped', 'Stopped by you.');
    return finish('finished', `Session finished: ${done} ${s.dryRun ? 'previewed' : 'done'}.`);
  }

  async function finish(state, message) {
    running = false;
    await setProgress({ state, error: state === 'error' ? message : '', waitUntil: 0, waitReason: '' });
    badge(state === 'error' ? '!' : '', '#f4212e');
    await log(message);
  }

  // ---------- messages from the popup ----------

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg.type === 'status') {
      const me = myHandle();
      reply({ running, handle: me, onProfile: !!me && onOwnProfile(me) });
    } else if (msg.type === 'start') {
      if (running) reply({ ok: false, error: 'Already running.' });
      else {
        run(msg.settings);
        reply({ ok: true });
      }
    } else if (msg.type === 'stop') {
      stopRequested = true;
      reply({ ok: true });
    }
  });
})();
