// Shared settings: defaults plus the safety limits the extension enforces.
//
// X does not publish what it treats as automated behaviour, so these limits
// are conservative guesses at "looks like a person", not official numbers.
// Each setting is a random range [min, max]; every run draws a fresh value.
//
// floor   = the smallest value allowed (anything faster is refused)
// ceiling = the largest value allowed, where "bigger" is the risky direction
//           (e.g. too many deletes per session, or too long between breaks)

const PC_SETTINGS = {
  gap: {
    label: 'Gap between deletes',
    unit: 's',
    help: 'Random wait after each delete, skewed towards the shorter end.',
    default: [8, 20],
    floor: 5,
    ceiling: 600,
  },
  pauseEvery: {
    label: 'Take a break every',
    unit: 'deletes',
    help: 'After this many deletes (random within the range), take a longer break.',
    default: [15, 40],
    floor: 5,
    ceiling: 60,
  },
  pauseLength: {
    label: 'Break length',
    unit: 's',
    help: 'How long each longer break lasts.',
    default: [60, 240],
    floor: 30,
    ceiling: 3600,
  },
  session: {
    label: 'Deletes per session',
    unit: 'deletes',
    help: 'The run stops by itself after this many. Start the next session later. Use 1–5 for your first test.',
    default: [100, 200],
    floor: 1,
    ceiling: 300,
  },
  clickDelay: {
    label: 'Delay between clicks',
    unit: 'ms',
    help: 'Pause between opening the menu, choosing Delete and confirming.',
    default: [500, 2000],
    floor: 300,
    ceiling: 10000,
  },
};

const PC_DEFAULT_OPTIONS = {
  dryRun: true,
  includeReposts: true,
  beforeDate: '', // yyyy-mm-dd; empty means "delete regardless of date"
};

function pcDefaultSettings() {
  const s = { ...PC_DEFAULT_OPTIONS };
  for (const [key, def] of Object.entries(PC_SETTINGS)) s[key] = [...def.default];
  return s;
}

// Returns { settings, errors }. Ranges are clamped into their limits and
// swapped if min > max; errors lists every value that had to be changed.
function pcValidate(input) {
  const settings = pcDefaultSettings();
  const errors = [];
  for (const [key, def] of Object.entries(PC_SETTINGS)) {
    let [lo, hi] = (input && input[key]) || def.default;
    lo = Number(lo);
    hi = Number(hi);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      errors.push(`${def.label}: not a number, reset to default.`);
      [lo, hi] = def.default;
    }
    if (lo > hi) [lo, hi] = [hi, lo];
    if (lo < def.floor) {
      errors.push(`${def.label}: minimum allowed is ${def.floor} ${def.unit}.`);
      lo = def.floor;
    }
    if (hi > def.ceiling) {
      errors.push(`${def.label}: maximum allowed is ${def.ceiling} ${def.unit}.`);
      hi = def.ceiling;
    }
    if (hi < lo) hi = lo;
    settings[key] = [lo, hi];
  }
  if (input) {
    settings.dryRun = input.dryRun !== false;
    settings.includeReposts = input.includeReposts !== false;
    settings.beforeDate = /^\d{4}-\d{2}-\d{2}$/.test(input.beforeDate || '') ? input.beforeDate : '';
  }
  return { settings, errors };
}
