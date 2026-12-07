// Popup: settings form, start/stop, and a live view of progress.
// It closes whenever it loses focus, so it holds no state of its own:
// everything lives in chrome.storage.local and in the content script.

const $ = (id) => document.getElementById(id);

// ---------- talking to the x.com tab ----------

async function sendToTab(msg) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return null;
  try {
    return await chrome.tabs.sendMessage(tab.id, msg);
  } catch {
    return null; // no content script here: not x.com, or the tab predates the extension
  }
}

let pageReady = false;
let pageRunning = false;

async function refreshPageStatus() {
  const st = await sendToTab({ type: 'status' });
  const el = $('page-status');
  pageReady = false;
  pageRunning = false;
  if (!st) {
    el.textContent = 'Open x.com in this tab. If it is already open, reload it.';
    el.className = 'status bad';
  } else if (!st.handle) {
    el.textContent = 'Log in to X first.';
    el.className = 'status bad';
  } else if (!st.onProfile) {
    el.innerHTML = '';
    el.append('Go to your profile’s Replies tab: ');
    const a = document.createElement('a');
    a.href = `https://x.com/${st.handle}/with_replies`;
    a.textContent = `x.com/${st.handle}/with_replies`;
    a.target = '_blank';
    el.append(a);
    el.className = 'status bad';
  } else {
    pageReady = true;
    pageRunning = st.running;
    el.textContent = `Ready on @${st.handle}.`;
    el.className = 'status ok';
  }
  $('start').disabled = !pageReady || pageRunning;
  $('stop').disabled = !pageRunning;
}

// ---------- settings form ----------

function buildRangeInputs() {
  const box = $('ranges');
  for (const [key, def] of Object.entries(PC_SETTINGS)) {
    const wrap = document.createElement('div');
    wrap.className = 'range';
    wrap.innerHTML = `
      <div class="range-head">
        <span>${def.label}</span>
        <span>
          <input type="number" id="${key}-lo" min="${def.floor}" max="${def.ceiling}"> –
          <input type="number" id="${key}-hi" min="${def.floor}" max="${def.ceiling}"> ${def.unit}
        </span>
      </div>
      <div class="hint">${def.help} Allowed: ${def.floor}–${def.ceiling} ${def.unit}. Default: ${def.default.join('–')}.</div>`;
    box.append(wrap);
  }
}

function fillForm(s) {
  $('dryRun').checked = s.dryRun;
  $('includeReposts').checked = s.includeReposts;
  $('beforeDate').value = s.beforeDate;
  for (const key of Object.keys(PC_SETTINGS)) {
    $(`${key}-lo`).value = s[key][0];
    $(`${key}-hi`).value = s[key][1];
  }
}

function readForm() {
  const s = {
    dryRun: $('dryRun').checked,
    includeReposts: $('includeReposts').checked,
    beforeDate: $('beforeDate').value,
  };
  for (const key of Object.keys(PC_SETTINGS)) {
    s[key] = [$(`${key}-lo`).value, $(`${key}-hi`).value];
  }
  return s;
}

// Validates, clamps into the safety limits, saves, and shows what was changed.
async function saveForm() {
  const { settings, errors } = pcValidate(readForm());
  fillForm(settings);
  const list = $('settings-errors');
  list.innerHTML = '';
  for (const e of errors) {
    const li = document.createElement('li');
    li.textContent = e;
    list.append(li);
  }
  await chrome.storage.local.set({ settings });
  return settings;
}

// ---------- progress display ----------

const STATE_LABELS = {
  running: 'Running',
  break: 'On a break',
  finished: 'Session finished',
  stopped: 'Stopped',
  error: 'Stopped on a problem',
};

function renderProgress({ progress = {}, totals = {}, log = [] }) {
  const label = STATE_LABELS[progress.state] || 'Idle';
  $('state').textContent = progress.dryRun && progress.state ? `${label} (dry run)` : label;
  $('session').textContent = progress.sessionCap ? `${progress.sessionDone || 0} / ${progress.sessionCap}` : '';
  $('totals').textContent = `${totals.deleted || 0} deleted, ${totals.unreposted || 0} reposts undone`;
  $('error').hidden = !progress.error;
  $('error').textContent = progress.error || '';
  $('log').textContent = log.join('\n');
  $('log').scrollTop = $('log').scrollHeight;
}

// Live countdown: content.js publishes when the current wait ends
// (progress.waitUntil); the popup just ticks towards it.
let currentProgress = {};

function fmtRemaining(ms) {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(secs / 60);
  return m ? `${m}:${String(secs % 60).padStart(2, '0')}` : `${secs} s`;
}

function renderCountdown() {
  const el = $('countdown');
  const p = currentProgress;
  const active = p.state === 'running' || p.state === 'break';
  el.hidden = !active;
  if (!active) return;
  const left = (p.waitUntil || 0) - Date.now();
  if (left > 0) {
    // The time large on its own line, what it is counting down to small beneath.
    const big = document.createElement('span');
    big.className = 'big';
    big.textContent = fmtRemaining(left);
    const caption = document.createElement('span');
    caption.className = 'caption';
    caption.textContent = p.waitReason === 'break' ? 'left of this break' : 'until the next delete';
    el.replaceChildren(big, caption);
    el.className = `countdown ${p.waitReason === 'break' ? 'break' : ''}`;
  } else {
    el.textContent = 'Working on the next post…';
    el.className = 'countdown working';
  }
}
setInterval(renderCountdown, 500);

async function loadAndRender() {
  const data = await chrome.storage.local.get(['progress', 'totals', 'log']);
  currentProgress = data.progress || {};
  renderProgress(data);
  renderCountdown();
}

chrome.storage.onChanged.addListener(async (changes) => {
  await loadAndRender();
  if (changes.progress) refreshPageStatus();
});

// ---------- buttons ----------

$('start').addEventListener('click', async () => {
  const settings = await saveForm();
  if (!settings.dryRun) {
    const ok = confirm(
      'This permanently deletes posts. Have you downloaded your X archive as a backup?\n\n' +
        'Keep this tab visible while it runs.',
    );
    if (!ok) return;
  }
  const res = await sendToTab({ type: 'start', settings });
  if (!res || !res.ok) alert(res ? res.error : 'Could not reach the page. Reload x.com and try again.');
  refreshPageStatus();
});

$('stop').addEventListener('click', async () => {
  await sendToTab({ type: 'stop' });
  refreshPageStatus();
});

$('save').addEventListener('click', saveForm);

$('reset').addEventListener('click', async () => {
  fillForm(pcDefaultSettings());
  await saveForm();
});

$('clear-log').addEventListener('click', () => chrome.storage.local.set({ log: [] }));

// ---------- init ----------

(async () => {
  buildRangeInputs();
  const { settings } = await chrome.storage.local.get('settings');
  fillForm(pcValidate(settings || pcDefaultSettings()).settings);
  await loadAndRender();
  await refreshPageStatus();
})();
