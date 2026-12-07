// Tests content.js against a fake X profile page (jsdom) with fake chrome APIs.
// The safety floors are lowered so the run takes seconds, not hours.
// Run: npm test
import { JSDOM } from 'jsdom'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const EXT = fileURLToPath(new URL('../extension', import.meta.url))
const read = (f) => fs.readFileSync(`${EXT}/${f}`, 'utf8')

function makePage({ failDelete = false, hidden = false, removeDelayMs = 0 } = {}) {
  const dom = new JSDOM(
    `<body><nav><a data-testid="AppTabBar_Profile_Link" href="/Me_User">Profile</a></nav>
     <main data-testid="primaryColumn"></main></body>`,
    { url: 'https://x.com/Me_User/with_replies', runScripts: 'outside-only' },
  )
  const w = dom.window
  const d = w.document
  const col = d.querySelector('main')
  const post = (id, author, date, text, reposted) => {
    const a = d.createElement('article')
    a.setAttribute('data-testid', 'tweet')
    a.id = id
    a.innerHTML = `<div data-testid="User-Name"><a href="/${author}">${author}</a></div>
      <time datetime="${date}"></time><div data-testid="tweetText">${text}</div>
      <button data-testid="caret"></button>
      <button data-testid="${reposted ? 'unretweet' : 'retweet'}"></button>`
    col.append(a)
  }
  post('own-old', 'Me_User', '2019-05-01T10:00:00Z', 'my old reply', false)
  post('other', 'someone', '2019-04-01T10:00:00Z', 'post I replied to', false)
  post('repost', 'famous', '2018-01-01T10:00:00Z', 'something I reposted', true)
  post('own-new', 'Me_User', '2025-06-01T10:00:00Z', 'my recent post', false)

  // Roughly how X's menus behave.
  d.addEventListener('click', (e) => {
    const t = e.target
    const art = t.closest('article')
    const tid = t.getAttribute('data-testid')
    if (tid === 'caret') {
      const m = d.createElement('div')
      m.setAttribute('role', 'menuitem')
      m.textContent = 'Delete'
      m.dataset.for = art.id
      d.body.append(m)
    } else if (t.getAttribute('role') === 'menuitem') {
      const c = d.createElement('button')
      c.setAttribute('data-testid', 'confirmationSheetConfirm')
      c.dataset.for = t.dataset.for
      t.remove()
      d.body.append(c)
    } else if (tid === 'confirmationSheetConfirm') {
      t.remove()
      if (failDelete) {
        const toast = d.createElement('div')
        toast.setAttribute('data-testid', 'toast')
        toast.textContent = 'Something went wrong, but don’t fret — let’s give it another shot.'
        d.body.append(toast)
      } else {
        const a = d.getElementById(t.dataset.for)
        removeDelayMs ? setTimeout(() => a.remove(), removeDelayMs) : a.remove()
      }
    } else if (tid === 'unretweet') {
      const c = d.createElement('button')
      c.setAttribute('data-testid', 'unretweetConfirm')
      c.dataset.for = art.id
      d.body.append(c)
    } else if (tid === 'unretweetConfirm') {
      t.remove()
      d.querySelector(`#${t.dataset.for} [data-testid="unretweet"]`).setAttribute('data-testid', 'retweet')
    }
  })

  const store = {}
  const badges = []
  const waits = []
  let listener
  w.chrome = {
    storage: {
      local: {
        get: async (k) => {
          const o = {}
          for (const x of [].concat(k)) if (x in store) o[x] = structuredClone(store[x])
          return o
        },
        set: async (o) => {
          if (o.progress?.waitUntil) waits.push(o.progress.waitReason)
          Object.assign(store, structuredClone(o))
        },
      },
    },
    runtime: {
      onMessage: { addListener: (fn) => (listener = fn) },
      sendMessage: async (m) => badges.push(m.text),
    },
  }
  Object.defineProperty(d, 'hidden', { get: () => hidden }) // jsdom says hidden by default
  w.Element.prototype.scrollIntoView = () => {}
  w.scrollBy = () => {}
  // One script, as in Chrome, where config.js and content.js share a scope.
  w.eval(`${read('config.js')}\nfor (const d of Object.values(PC_SETTINGS)) d.floor = 0;\n${read('content.js')}`)
  const send = (msg) => new Promise((r) => listener(msg, {}, r))
  return { d, store, send, badges, waits }
}

const fast = { gap: [1.5, 2], pauseEvery: [1, 2], pauseLength: [1.5, 2], session: [50, 50], clickDelay: [1, 2] }
const waitDone = async (store) => {
  while (!['finished', 'error', 'stopped'].includes(store.progress?.state)) await new Promise((r) => setTimeout(r, 200))
}
const ids = (d) => [...d.querySelectorAll('article')].map((a) => a.id)
let failures = 0
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
  if (!ok) failures++
}
const quiet = console.log
console.log = (...a) => (String(a[0]).startsWith('[post-cleaner]') ? undefined : quiet(...a))

// Dry run: nothing removed; own posts and the repost previewed; others skipped.
let p = makePage()
await p.send({ type: 'start', settings: { ...fast, dryRun: true } })
await waitDone(p.store)
check('dry run removes nothing', ids(p.d).length === 4)
check('dry run previews 2 own posts + 1 repost', p.store.progress.sessionDone === 3)
check("dry run skips the other user's post", p.d.getElementById('other').dataset.pc === 'skip')

// Real run with a date cutoff.
p = makePage()
await p.send({ type: 'start', settings: { ...fast, dryRun: false, beforeDate: '2024-01-01' } })
await waitDone(p.store)
check('old own post deleted', !p.d.getElementById('own-old'))
check('other user post untouched', !!p.d.getElementById('other'))
check('repost undone', !p.d.querySelector('#repost [data-testid="unretweet"]'))
check('post after the cutoff kept', !!p.d.getElementById('own-new'))
check('totals counted', p.store.totals.deleted === 1 && p.store.totals.unreposted === 1)
check('countdown published waits', p.waits.length > 0)
check('badge counted down in seconds', p.badges.some((b) => /^\ds$/.test(b)))
check('badge cleared at the end', p.badges.at(-1) === '')
check('countdown cleared at the end', !p.store.progress.waitUntil)

// Session cap.
p = makePage()
await p.send({ type: 'start', settings: { ...fast, dryRun: false, session: [1, 1] } })
await waitDone(p.store)
check('session cap respected', p.store.progress.sessionDone === 1 && p.store.progress.state === 'finished')

// X shows an error toast.
p = makePage({ failDelete: true })
await p.send({ type: 'start', settings: { ...fast, dryRun: false } })
await waitDone(p.store)
check('stops on an X error toast', p.store.progress.state === 'error' && /X said/.test(p.store.progress.error))
check('error badge shown', p.badges.at(-1) === '!')

// Background tab: X removes the post only after 12 s. Should carry on.
p = makePage({ hidden: true, removeDelayMs: 12000 })
await p.send({ type: 'start', settings: { ...fast, dryRun: false, session: [1, 1] } })
await waitDone(p.store)
check('background tab: slow removal tolerated', p.store.progress.state === 'finished' && !p.d.getElementById('own-old'))

// Visible tab, post never goes away: stops after ~8 s.
p = makePage({ removeDelayMs: 60000 })
await p.send({ type: 'start', settings: { ...fast, dryRun: false, session: [1, 1] } })
await waitDone(p.store)
check('visible tab: stops when the post stays', p.store.progress.state === 'error')

// Validation clamps to the real limits.
const v = new JSDOM('', { runScripts: 'outside-only' }).window.eval(
  `${read('config.js')}\npcValidate({ gap: [1, 3], session: [50, 1000], clickDelay: [900, 400], pauseEvery: [10, 20], pauseLength: [60, 90] })`,
)
check('gap raised to its 5 s floor', v.settings.gap[0] === 5 && v.settings.gap[1] === 5)
check('session capped at 300', v.settings.session[1] === 300)
check('min/max swapped when reversed', v.settings.clickDelay[0] === 400 && v.settings.clickDelay[1] === 900)

quiet(failures ? `${failures} FAILED` : 'ALL PASSED')
process.exit(failures ? 1 : 0)
