// Checks logicalDay() against an independent reference (Intl) in many time zones,
// every 10 minutes across two full years, including every DST change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logicalDay, addDays, periodStart } from '../core.js';

const ZONES = [
  'America/New_York', 'America/Los_Angeles', 'America/St_Johns', 'America/Santiago', // Santiago changes at midnight
  'America/Sao_Paulo', 'Europe/London', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Tokyo',
  'Australia/Sydney', 'Australia/Lord_Howe', // Lord Howe shifts by 30 minutes
  'Pacific/Auckland', 'Pacific/Chatham', 'UTC',
];

const START = Date.UTC(2026, 0, 1);
const END = Date.UTC(2028, 0, 1);
const STEP = 10 * 60 * 1000;

function reference(ms, fmt) {
  const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const iso = `${parts.year}-${parts.month}-${parts.day}`;
  return Number(parts.hour) < 3 ? addDays(iso, -1) : iso;
}

for (const zone of ZONES) {
  test(`logical day matches the 3 am rule every 10 minutes for 2 years: ${zone}`, () => {
    process.env.TZ = zone;
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    });
    let prev = null;
    let changes = 0;
    for (let ms = START; ms < END; ms += STEP) {
      const got = logicalDay(new Date(ms));
      assert.equal(got, reference(ms, fmt), `${zone} at ${new Date(ms).toISOString()}`);
      // Chatham Islands fall back from 3:45 to 2:45 am, so under any "3 am" rule the
      // logical day briefly steps back for 45 minutes there. Skip the order check for it.
      if (prev !== null && got !== prev && zone !== 'Pacific/Chatham') {
        // The logical day only ever moves forward, one day at a time.
        assert.equal(got, addDays(prev, 1), `${zone} jumped at ${new Date(ms).toISOString()}`);
        changes++;
      }
      prev = got;
    }
    if (zone !== 'Pacific/Chatham') assert.ok(changes >= 729 && changes <= 731, `${zone}: ${changes} day changes`);
  });
}

test('weeks always start on a Monday and contain 7 days', () => {
  for (let d = '2025-12-01'; d < '2028-01-31'; d = addDays(d, 1)) {
    const w = periodStart(d, 'week');
    assert.equal(new Date(`${w}T12:00:00Z`).getUTCDay(), 1, d);
    assert.ok(w <= d && addDays(w, 6) >= d, d);
  }
});
