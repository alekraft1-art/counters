// Counters: time rules and totals.
// Pure functions, no DOM and no storage, so the browser and the tests share them.
//
// Days are handled as "YYYY-MM-DD" strings. A logical day runs 3:00 am to 2:59 am
// local time. Weeks start Monday, months start on the 1st, both based on the
// logical day, so day/week/month totals always agree.

export const DAY_START_HOUR = 3;
export const VIEWS = ['day', 'week', 'month'];
/** Earliest day that can be logged (guards against date-picker slips like year 0026). */
export const MIN_DAY = '2000-01-01';

const DAY_MS = 86400000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const pad = (n) => String(n).padStart(2, '0');

export function isoDate(y, m, d) {
  return `${String(y).padStart(4, "0")}-${pad(m)}-${pad(d)}`;
}

export function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function isValidISO(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const { y, m, d } = parseISO(iso);
  return iso >= MIN_DAY && iso <= '9999-12-31' && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

// Calendar arithmetic is done in UTC so DST never shifts a date.
const toUTC = (iso) => {
  const { y, m, d } = parseISO(iso);
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d); // unlike Date.UTC, doesn't turn year 50 into 1950
  return t.getTime();
};
const fromUTC = (ms) => {
  const t = new Date(ms);
  return isoDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
};

export function addDays(iso, n) {
  return fromUTC(toUTC(iso) + n * DAY_MS);
}

/** 0 = Monday … 6 = Sunday */
export function weekdayIndex(iso) {
  return (new Date(toUTC(iso)).getUTCDay() + 6) % 7;
}

/**
 * The logical day for a moment, in the device's local time zone.
 * Uses the local wall-clock reading (not "now minus 3 hours of elapsed time"),
 * so DST days behave: 3:30 am on the spring-forward day is that day, not the day before.
 */
export function logicalDay(date = new Date()) {
  const iso = isoDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return date.getHours() < DAY_START_HOUR ? addDays(iso, -1) : iso;
}

export function periodStart(iso, view) {
  switch (view) {
    case 'day': return iso;
    case 'week': return addDays(iso, -weekdayIndex(iso));
    case 'month': return `${iso.slice(0, 8)}01`;
    default: throw new Error(`Unknown view: ${view}`);
  }
}

export function periodEnd(start, view) {
  switch (view) {
    case 'day': return start;
    case 'week': return addDays(start, 6);
    case 'month': {
      const { y, m } = parseISO(start);
      return isoDate(y, m, daysInMonth(y, m));
    }
    default: throw new Error(`Unknown view: ${view}`);
  }
}

export function nextPeriod(start, view) {
  return addDays(periodEnd(start, view), 1);
}

// ---------- Labels ----------

function shortDate(iso) {
  const { m, d } = parseISO(iso);
  return `${MONTHS_SHORT[m - 1]} ${d}`;
}

/** "Today", "Yesterday", "Mon, Dec 7" (plus the year if it isn't this year). */
export function dayLabel(iso, today, { relative = true } = {}) {
  if (relative) {
    if (iso === today) return 'Today';
    if (iso === addDays(today, -1)) return 'Yesterday';
  }
  const { y } = parseISO(iso);
  const base = `${WEEKDAYS_SHORT[weekdayIndex(iso)]}, ${shortDate(iso)}`;
  return y === parseISO(today).y ? base : `${base}, ${y}`;
}

/** "Dec 7–13", "Nov 30 – Dec 6", "Dec 8–14, 2025". */
export function weekLabel(start, today) {
  const end = addDays(start, 6);
  const s = parseISO(start);
  const e = parseISO(end);
  const range = s.m === e.m
    ? `${MONTHS_SHORT[s.m - 1]} ${s.d}–${e.d}`
    : `${shortDate(start)} – ${shortDate(end)}`;
  return e.y === parseISO(today).y ? range : `${range}, ${e.y}`;
}

/** "December" (plus the year if it isn't this year, or always with withYear). */
export function monthLabel(start, today, { withYear = false } = {}) {
  const { y, m } = parseISO(start);
  return withYear || y !== parseISO(today).y ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1];
}

/**
 * Label for a period. `long` is for the heading above the big number:
 * "Fri, Dec 11", "Dec 7–13", "December 2026".
 */
export function periodLabel(start, view, today, { long = false } = {}) {
  switch (view) {
    case 'day': return dayLabel(start, today, { relative: !long });
    case 'week': return weekLabel(start, today);
    case 'month': return monthLabel(start, today, { withYear: long });
    default: throw new Error(`Unknown view: ${view}`);
  }
}

// ---------- Totals ----------

export function dayTotal(entries, day) {
  let total = 0;
  for (const e of entries) if (e.day === day) total += e.amount;
  return total;
}

export function periodTotal(entries, start, view) {
  let total = 0;
  for (const e of entries) if (periodStart(e.day, view) === start) total += e.amount;
  return total;
}

/**
 * One row per period from the first entry's period to the current one,
 * zero periods included, most recent first: [{ start, total }].
 */
export function history(entries, view, today) {
  const current = periodStart(today, view);
  if (!entries.length) return [{ start: current, total: 0 }];

  const sums = new Map();
  let first = entries[0].day;
  for (const e of entries) {
    if (e.day < first) first = e.day;
    const key = periodStart(e.day, view);
    sums.set(key, (sums.get(key) || 0) + e.amount);
  }

  const rows = [];
  let p = periodStart(first, view);
  if (p > current) p = current;
  for (; p <= current; p = nextPeriod(p, view)) {
    rows.push({ start: p, total: sums.get(p) || 0 });
  }
  return rows.reverse();
}

/**
 * The day a −1 tap should come off: the most recent day with a positive total
 * inside the current period (up to today). null means −1 is disabled.
 */
export function undoTarget(entries, view, today) {
  const start = periodStart(today, view);
  const totals = new Map();
  for (const e of entries) {
    if (e.day >= start && e.day <= today) totals.set(e.day, (totals.get(e.day) || 0) + e.amount);
  }
  let best = null;
  for (const [day, total] of totals) {
    if (total > 0 && (best === null || day > best)) best = day;
  }
  return best;
}
