import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../store.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
  };
}

const TODAY = '2026-12-11';

test('folders and counters keep creation order and persist', () => {
  const storage = memoryStorage();
  const s = createStore(storage);
  const job = s.addFolder('  Job Search ');
  const creative = s.addFolder('Creative');
  s.addCounter(job.id, 'Networking messages');
  s.addCounter(job.id, 'Applications');
  assert.equal(job.name, 'Job Search');
  assert.deepEqual(s.folders().map((f) => f.name), ['Job Search', 'Creative']);
  assert.deepEqual(s.countersIn(job.id).map((c) => c.name), ['Networking messages', 'Applications']);
  assert.equal(s.countersIn(creative.id).length, 0);

  const again = createStore(storage);
  assert.deepEqual(again.folders().map((f) => f.name), ['Job Search', 'Creative']);
  assert.equal(again.countersIn(job.id).length, 2);
});

test('empty names are refused', () => {
  const s = createStore(memoryStorage());
  assert.throws(() => s.addFolder('   '));
});

test('entries: backdating allowed, future refused, never below 0', () => {
  const s = createStore(memoryStorage());
  const f = s.addFolder('Creative');
  const c = s.addCounter(f.id, 'Pages');
  assert.ok(s.addEntry(c.id, TODAY, 1, TODAY).ok);
  assert.ok(s.addEntry(c.id, '2026-12-01', 3, TODAY).ok);
  assert.equal(s.addEntry(c.id, '2026-12-12', 1, TODAY).ok, false);
  assert.equal(s.addEntry(c.id, TODAY, 0, TODAY).ok, false);
  assert.equal(s.addEntry(c.id, TODAY, 1.5, TODAY).ok, false);

  const tooMuch = s.addEntry(c.id, '2026-12-01', -4, TODAY);
  assert.equal(tooMuch.ok, false);
  assert.equal(tooMuch.current, 3);
  assert.ok(s.addEntry(c.id, '2026-12-01', -3, TODAY).ok);
  assert.equal(s.addEntry(c.id, '2026-12-01', -1, TODAY).ok, false);
  assert.equal(s.entriesFor(c.id).length, 3);
});

test('deleting a folder removes its counters and their history only', () => {
  const s = createStore(memoryStorage());
  const a = s.addFolder('A');
  const b = s.addFolder('B');
  const a1 = s.addCounter(a.id, 'a1');
  const b1 = s.addCounter(b.id, 'b1');
  s.addEntry(a1.id, TODAY, 2, TODAY);
  s.addEntry(b1.id, TODAY, 5, TODAY);
  s.deleteFolder(a.id);
  assert.deepEqual(s.folders().map((f) => f.name), ['B']);
  assert.equal(s.counter(a1.id), null);
  assert.equal(s.entriesFor(a1.id).length, 0);
  assert.equal(s.entriesFor(b1.id).length, 1);
});

test('moving a counter keeps its history; deleting a counter removes it', () => {
  const s = createStore(memoryStorage());
  const a = s.addFolder('A');
  const b = s.addFolder('B');
  const c = s.addCounter(a.id, 'c');
  s.addEntry(c.id, TODAY, 4, TODAY);
  s.moveCounter(c.id, b.id);
  assert.equal(s.countersIn(a.id).length, 0);
  assert.equal(s.countersIn(b.id)[0].id, c.id);
  assert.equal(s.entriesFor(c.id).length, 1);
  s.renameCounter(c.id, 'renamed');
  assert.equal(s.counter(c.id).name, 'renamed');
  s.deleteCounter(c.id);
  assert.equal(s.countersIn(b.id).length, 0);
  assert.equal(s.entriesFor(c.id).length, 0);
});

test('settings persist; unreadable data is kept aside, not lost', () => {
  const storage = memoryStorage({ 'counters:v1': '{not json' });
  const s = createStore(storage);
  assert.equal(s.settings().view, 'day');
  assert.ok(Object.keys(storage.data).some((k) => k.startsWith('counters:v1:unreadable:')));
  s.setSetting('view', 'month');
  assert.equal(createStore(storage).settings().view, 'month');
});

test('entries are saved compactly and read back exactly', () => {
  const storage = memoryStorage();
  const s = createStore(storage);
  const f = s.addFolder('F');
  const c = s.addCounter(f.id, 'C');
  const { entry } = s.addEntry(c.id, TODAY, 3, TODAY);
  const raw = JSON.parse(storage.data['counters:v1']);
  assert.equal(raw.format, 2);
  assert.ok(Array.isArray(raw.entries[0]));
  const back = createStore(storage).entriesFor(c.id)[0];
  assert.deepEqual(back, entry);
  // About 60 characters per tap on disk
  for (let i = 0; i < 99; i++) s.addEntry(c.id, TODAY, 1, TODAY);
  const perEntry = JSON.stringify(JSON.parse(storage.data['counters:v1']).entries).length / 100;
  assert.ok(perEntry < 70, `${perEntry} chars per entry`);
});

test('ids stay unique when created in a burst', () => {
  const s = createStore(memoryStorage());
  const f = s.addFolder('F');
  const c = s.addCounter(f.id, 'C');
  for (let i = 0; i < 2000; i++) s.addEntry(c.id, TODAY, 1, TODAY);
  assert.equal(new Set(s.entriesFor(c.id).map((x) => x.id)).size, 2000);
});

test('the older object format still loads', () => {
  const storage = memoryStorage({
    'counters:v1': JSON.stringify({
      folders: [{ id: 'f', name: 'F' }],
      counters: [{ id: 'c', folderId: 'f', name: 'C' }],
      entries: [{ id: 'e', counterId: 'c', day: TODAY, amount: 2, createdAt: '2026-12-11T15:00:00.000Z' }],
      settings: { view: 'week', hintSeen: true },
    }),
  });
  const s = createStore(storage);
  assert.equal(s.entriesFor('c')[0].amount, 2);
  assert.equal(s.settings().view, 'week');
});

test('when storage is full nothing is half-saved', () => {
  const storage = memoryStorage();
  const s = createStore(storage);
  const f = s.addFolder('F');
  const c = s.addCounter(f.id, 'C');
  s.addEntry(c.id, TODAY, 1, TODAY);
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  const res = s.addEntry(c.id, TODAY, 1, TODAY);
  assert.equal(res.ok, false);
  assert.ok(res.full);
  assert.equal(s.entriesFor(c.id).length, 1); // in-memory state rolled back too
  assert.throws(() => s.addFolder('G'), { name: 'StorageFullError' });
  assert.equal(s.folders().length, 1);
});

test('entries dated before 2000 are refused', () => {
  const s = createStore(memoryStorage());
  const c = s.addCounter(s.addFolder('F').id, 'C');
  assert.equal(s.addEntry(c.id, '0026-12-11', 1, TODAY).ok, false);
  assert.equal(s.addEntry(c.id, '1999-12-31', 1, TODAY).ok, false);
});
