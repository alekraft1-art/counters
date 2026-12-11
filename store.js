// Counters: data stored in localStorage.
// In memory:
//   folders  { id, name }
//   counters { id, folderId, name }
//   entries  { id, counterId, day: 'YYYY-MM-DD' (logical day), amount, createdAt (ISO) }
// On disk, entries are written as compact arrays [id, counterId, day, amount, createdAtMs]
// (about a third of the size), so years of taps fit in the browser's storage quota.

import { dayTotal, isValidISO } from './core.js';

const KEY = 'counters:v1';
const FORMAT = 2;
const MAX_NAME = 60;
const MAX_AMOUNT = 100000;

const defaults = () => ({
  folders: [],
  counters: [],
  entries: [],
  settings: { view: 'day', hintSeen: false },
});

let lastStamp = '';
let seq = 0;
/** Short, unique, roughly time-ordered id, e.g. "mj3x0k1a7q". */
function newId() {
  const stamp = Date.now().toString(36);
  seq = stamp === lastStamp ? seq + 1 : 0;
  lastStamp = stamp;
  return stamp + seq.toString(36) + Math.random().toString(36).slice(2, 5);
}

function cleanName(name) {
  const n = String(name ?? '').trim().slice(0, MAX_NAME);
  if (!n) throw new Error('Name is required.');
  return n;
}

const packEntry = (e) => [e.id, e.counterId, e.day, e.amount, Date.parse(e.createdAt) || 0];
function unpackEntry(e) {
  if (Array.isArray(e)) {
    const [id, counterId, day, amount, created] = e;
    return { id, counterId, day, amount, createdAt: new Date(created || 0).toISOString() };
  }
  return e; // older object format
}
const isEntry = (e) => e && typeof e.counterId === 'string' && isValidISO(e.day) && Number.isInteger(e.amount);

export class StorageFullError extends Error {
  constructor() {
    super('Couldn’t save: this device’s storage for the app is full.');
    this.name = 'StorageFullError';
  }
}

export function createStore(storage, key = KEY) {
  let state = load();

  function load() {
    const raw = storage?.getItem(key);
    if (!raw) return defaults();
    try {
      const d = JSON.parse(raw);
      const base = defaults();
      return {
        folders: Array.isArray(d.folders) ? d.folders : [],
        counters: Array.isArray(d.counters) ? d.counters : [],
        entries: Array.isArray(d.entries) ? d.entries.map(unpackEntry).filter(isEntry) : [],
        settings: { ...base.settings, ...(d.settings || {}) },
      };
    } catch {
      // Keep the unreadable data aside rather than overwrite it on the next save.
      try { storage.setItem(`${key}:unreadable:${Date.now()}`, raw); } catch { /* ignore */ }
      return defaults();
    }
  }

  /** Writes everything. If storage is full, goes back to the last saved state and throws. */
  function save() {
    if (!storage) return;
    const data = { format: FORMAT, ...state, entries: state.entries.map(packEntry) };
    try {
      storage.setItem(key, JSON.stringify(data));
    } catch {
      state = load();
      throw new StorageFullError();
    }
  }

  const folder = (id) => state.folders.find((f) => f.id === id) || null;
  const counter = (id) => state.counters.find((c) => c.id === id) || null;
  const entriesFor = (counterId) => state.entries.filter((e) => e.counterId === counterId);

  return {
    folders: () => state.folders,
    folder,
    counter,
    countersIn: (folderId) => state.counters.filter((c) => c.folderId === folderId),
    entriesFor,
    settings: () => state.settings,

    setSetting(name, value) {
      state.settings = { ...state.settings, [name]: value };
      save();
    },

    addFolder(name) {
      const f = { id: newId(), name: cleanName(name) };
      state.folders.push(f);
      save();
      return f;
    },

    renameFolder(id, name) {
      const f = folder(id);
      if (!f) return;
      f.name = cleanName(name);
      save();
    },

    /** Deletes the folder, its counters and all their entries. */
    deleteFolder(id) {
      const ids = new Set(state.counters.filter((c) => c.folderId === id).map((c) => c.id));
      state.folders = state.folders.filter((f) => f.id !== id);
      state.counters = state.counters.filter((c) => !ids.has(c.id));
      state.entries = state.entries.filter((e) => !ids.has(e.counterId));
      save();
    },

    addCounter(folderId, name) {
      if (!folder(folderId)) throw new Error('Folder not found.');
      const c = { id: newId(), folderId, name: cleanName(name) };
      state.counters.push(c);
      save();
      return c;
    },

    renameCounter(id, name) {
      const c = counter(id);
      if (!c) return;
      c.name = cleanName(name);
      save();
    },

    /** Moves a counter to another folder; its entries come with it. */
    moveCounter(id, folderId) {
      const c = counter(id);
      if (!c || !folder(folderId)) return;
      c.folderId = folderId;
      save();
    },

    deleteCounter(id) {
      state.counters = state.counters.filter((c) => c.id !== id);
      state.entries = state.entries.filter((e) => e.counterId !== id);
      save();
    },

    /**
     * Adds an entry. Refuses future days and anything that would take
     * the day's total below 0. Returns { ok, entry } or { ok: false, error, current? }.
     */
    addEntry(counterId, day, amount, today) {
      if (!counter(counterId)) return { ok: false, error: 'Counter not found.' };
      if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > MAX_AMOUNT) {
        return { ok: false, error: 'Enter a whole number from 1 to 100,000.' };
      }
      if (!isValidISO(day)) return { ok: false, error: 'Pick a valid date.' };
      if (today && day > today) return { ok: false, error: "You can't log a future day." };
      const current = dayTotal(entriesFor(counterId), day);
      if (current + amount < 0) {
        return { ok: false, error: `That would take the day below 0 (it has ${current}).`, current };
      }
      const entry = { id: newId(), counterId, day, amount, createdAt: new Date().toISOString() };
      state.entries.push(entry);
      try {
        save();
      } catch (err) {
        return { ok: false, error: err.message, full: true };
      }
      return { ok: true, entry };
    },
  };
}
