// Run with: npm test   (sets TZ=America/New_York; also set here as a fallback)
process.env.TZ = 'America/New_York';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  logicalDay, addDays, weekdayIndex, periodStart, periodEnd, nextPeriod,
  periodLabel, dayLabel, weekLabel, monthLabel, dayTotal, periodTotal,
  history, undoTarget, isValidISO,
} from '../core.js';

const local = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
const e = (day, amount = 1) => ({ day, amount });

test('time zone for these tests is New York', () => {
  assert.equal(new Date('2026-07-01T16:00:00Z').getHours(), 12);
});

test('day boundary: 2:59 am is the previous day, 3:00 am is the new day', () => {
  assert.equal(logicalDay(local(2026, 12, 9, 2, 59)), '2026-12-08');
  assert.equal(logicalDay(local(2026, 12, 9, 3, 0)), '2026-12-09');
  assert.equal(logicalDay(local(2026, 12, 9, 0, 0)), '2026-12-08');
  assert.equal(logicalDay(local(2026, 12, 9, 23, 59)), '2026-12-09');
});

test('a 1:30 am tap on Tuesday counts as Monday', () => {
  assert.equal(weekdayIndex('2026-12-08'), 1); // Tuesday
  assert.equal(logicalDay(local(2026, 12, 8, 1, 30)), '2026-12-07');
  assert.equal(weekdayIndex('2026-12-07'), 0); // Monday
});

test('week boundary: Monday 2:59 am is still last week, 3:00 am starts the new week', () => {
  const before = logicalDay(local(2026, 12, 7, 2, 59));
  const after = logicalDay(local(2026, 12, 7, 3, 0));
  assert.equal(before, '2026-12-06'); // Sunday
  assert.equal(periodStart(before, 'week'), '2026-11-30');
  assert.equal(after, '2026-12-07');
  assert.equal(periodStart(after, 'week'), '2026-12-07');
  assert.equal(periodEnd('2026-11-30', 'week'), '2026-12-06');
});

test('month boundary: the 1st at 2:59 am is still last month', () => {
  const before = logicalDay(local(2027, 1, 1, 2, 59));
  const after = logicalDay(local(2027, 1, 1, 3, 0));
  assert.equal(before, '2026-12-31');
  assert.equal(periodStart(before, 'month'), '2026-12-01');
  assert.equal(after, '2027-01-01');
  assert.equal(periodStart(after, 'month'), '2027-01-01');
  // Leap day
  assert.equal(logicalDay(local(2028, 3, 1, 1, 0)), '2028-02-29');
  assert.equal(periodEnd('2028-02-01', 'month'), '2028-02-29');
  assert.equal(periodEnd('2027-02-01', 'month'), '2027-02-28');
});

test('DST spring forward (Mar 8 2026, 2:00 → 3:00 am)', () => {
  // 06:59Z = 1:59 am EST; 07:00Z = 3:00 am EDT (2:xx never happens)
  assert.equal(new Date('2026-03-08T07:00:00Z').getHours(), 3);
  assert.equal(logicalDay(new Date('2026-03-08T06:59:00Z')), '2026-03-07');
  assert.equal(logicalDay(new Date('2026-03-08T07:00:00Z')), '2026-03-08');
  // Naively subtracting 3 hours of elapsed time would put 3:30 am EDT on Mar 7.
  assert.equal(logicalDay(new Date('2026-03-08T07:30:00Z')), '2026-03-08');
  assert.equal(addDays('2026-03-07', 1), '2026-03-08');
  assert.equal(periodStart('2026-03-08', 'week'), '2026-03-02');
});

test('DST fall back (Nov 1 2026, 2:00 → 1:00 am)', () => {
  assert.equal(logicalDay(new Date('2026-11-01T05:30:00Z')), '2026-10-31'); // 1:30 EDT
  assert.equal(logicalDay(new Date('2026-11-01T06:30:00Z')), '2026-10-31'); // 1:30 EST (again)
  assert.equal(logicalDay(new Date('2026-11-01T07:59:00Z')), '2026-10-31'); // 2:59 EST
  assert.equal(logicalDay(new Date('2026-11-01T08:00:00Z')), '2026-11-01'); // 3:00 EST
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(addDays('2026-11-02', -2), '2026-10-31');
});

test('periods step forward correctly', () => {
  assert.equal(nextPeriod('2026-12-31', 'day'), '2027-01-01');
  assert.equal(nextPeriod('2026-12-28', 'week'), '2027-01-04');
  assert.equal(nextPeriod('2026-12-01', 'month'), '2027-01-01');
  assert.equal(nextPeriod('2027-01-01', 'month'), '2027-02-01');
});

test('labels', () => {
  const today = '2026-12-11';
  assert.equal(dayLabel('2026-12-11', today), 'Today');
  assert.equal(dayLabel('2026-12-10', today), 'Yesterday');
  assert.equal(dayLabel('2026-12-07', today), 'Mon, Dec 7');
  assert.equal(dayLabel('2025-12-07', today), 'Sun, Dec 7, 2025');
  assert.equal(weekLabel('2026-12-07', today), 'Dec 7–13');
  assert.equal(weekLabel('2026-11-30', today), 'Nov 30 – Dec 6');
  assert.equal(weekLabel('2025-12-08', today), 'Dec 8–14, 2025');
  assert.equal(weekLabel('2026-12-28', '2027-01-02'), 'Dec 28 – Jan 3');
  assert.equal(monthLabel('2026-12-01', today), 'December');
  assert.equal(monthLabel('2025-12-01', today), 'December 2025');
  assert.equal(periodLabel('2026-12-11', 'day', today, { long: true }), 'Fri, Dec 11');
  assert.equal(periodLabel('2026-12-01', 'month', today, { long: true }), 'December 2026');
});

test('a week that straddles two months splits correctly in month view', () => {
  const entries = [e('2026-11-30', 3), e('2026-12-01', 2), e('2026-12-06', 1)];
  assert.equal(periodTotal(entries, '2026-11-30', 'week'), 6);
  assert.equal(periodTotal(entries, '2026-11-01', 'month'), 3);
  assert.equal(periodTotal(entries, '2026-12-01', 'month'), 3);
  assert.equal(dayTotal(entries, '2026-12-01'), 2);
});

test('day, week and month totals always agree', () => {
  let seed = 7;
  const rand = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  const entries = [];
  for (let i = 0; i < 500; i++) entries.push(e(addDays('2026-01-01', rand(365)), rand(5) + 1));
  const sumOver = (view) => history(entries, view, '2026-12-31').reduce((s, r) => s + r.total, 0);
  const all = entries.reduce((s, x) => s + x.amount, 0);
  assert.equal(sumOver('day'), all);
  assert.equal(sumOver('week'), all);
  assert.equal(sumOver('month'), all);
});

test('history fills zero periods, most recent first', () => {
  const entries = [e('2026-12-01', 2), e('2026-12-03', 1), e('2026-12-03', -1)];
  assert.deepEqual(history(entries, 'day', '2026-12-04'), [
    { start: '2026-12-04', total: 0 },
    { start: '2026-12-03', total: 0 },
    { start: '2026-12-02', total: 0 },
    { start: '2026-12-01', total: 2 },
  ]);
  assert.deepEqual(history([e('2026-10-15', 5)], 'month', '2026-12-11'), [
    { start: '2026-12-01', total: 0 },
    { start: '2026-11-01', total: 0 },
    { start: '2026-10-01', total: 5 },
  ]);
  assert.deepEqual(history([], 'week', '2026-12-11'), [{ start: '2026-12-07', total: 0 }]);
});

test('−1 comes off the most recent positive day in the current period', () => {
  const today = '2026-12-11';
  const entries = [e('2026-12-07', 2), e('2026-12-09', 1), e('2026-12-10', 1), e('2026-12-10', -1)];
  assert.equal(undoTarget(entries, 'week', today), '2026-12-09'); // Dec 10 nets to 0
  assert.equal(undoTarget(entries, 'day', today), null);          // nothing today
  assert.equal(undoTarget([...entries, e(today)], 'day', today), today);
  assert.equal(undoTarget(entries, 'month', today), '2026-12-09');
  assert.equal(undoTarget([e('2026-11-30', 4)], 'week', today), null); // last week
  assert.equal(undoTarget([e('2026-11-30', 4)], 'month', today), null); // last month
});

test('isValidISO', () => {
  assert.ok(isValidISO('2028-02-29'));
  assert.ok(!isValidISO('2027-02-29'));
  assert.ok(!isValidISO('2026-13-01'));
  assert.ok(!isValidISO(''));
});

test('dates before 2000 are rejected and date math never wraps two-digit years', () => {
  assert.ok(!isValidISO('0026-12-11'));
  assert.ok(!isValidISO('1999-12-31'));
  assert.ok(isValidISO('2000-01-01'));
  assert.equal(addDays('0050-03-01', 1), '0050-03-02');
  assert.equal(addDays('2000-01-01', -1), '1999-12-31');
});

test('history across a year boundary, newest first, with labels', () => {
  const today = '2027-01-05';
  const rows = history([e('2026-12-30', 2)], 'week', today);
  assert.deepEqual(rows.map((r) => [periodLabel(r.start, 'week', today), r.total]), [
    ['Jan 4–10', 0],
    ['Dec 28 – Jan 3', 2],
  ]);
  const months = history([e('2026-11-15', 1)], 'month', today);
  assert.deepEqual(months.map((r) => periodLabel(r.start, 'month', today)), ['January', 'December 2026', 'November 2026']);
});

test('backdated entries and −1: −1 never reaches outside the shown period', () => {
  const today = '2026-12-11'; // Friday
  const entries = [e('2026-12-07', 1)]; // Monday
  assert.equal(undoTarget(entries, 'day', today), null);
  assert.equal(undoTarget(entries, 'week', today), '2026-12-07');
});
