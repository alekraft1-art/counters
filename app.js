// Counters: screens and interaction.
import {
  logicalDay, periodStart, periodLabel, periodTotal, history, undoTarget,
  dayTotal, dayLabel, isValidISO, VIEWS, MIN_DAY,
} from './core.js';
import { createStore } from './store.js';

const store = createStore(window.localStorage);
const app = document.getElementById('app');

let today = logicalDay();
let shownRoute = null;
let bumpNext = false;
const HISTORY_PAGE = 120;
let historyLimit = HISTORY_PAGE;

// ---------- DOM helpers ----------

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

const ICONS = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>',
};

function icon(name) {
  const span = h('span', { class: 'icon', 'aria-hidden': 'true' });
  span.innerHTML = ICONS[name];
  return span;
}

function iconButton(name, label, onclick) {
  return h('button', { class: 'icon-btn', type: 'button', 'aria-label': label, title: label, onclick }, icon(name));
}

/** Tap and long-press (about half a second) on the same element. */
function pressable(el, { tap, hold }) {
  let timer = null;
  let held = false;
  let sx = 0;
  let sy = 0;
  const cancel = () => { clearTimeout(timer); timer = null; };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    held = false;
    sx = e.clientX;
    sy = e.clientY;
    cancel();
    timer = setTimeout(() => { timer = null; held = true; hold(); }, 480);
  });
  el.addEventListener('pointermove', (e) => {
    if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel();
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => el.addEventListener(t, cancel));
  el.addEventListener('click', (e) => {
    if (held) { held = false; e.preventDefault(); return; }
    tap();
  });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

let toastTimer;
function toast(message) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = h('div', { class: 'toast', role: 'status' });
    document.body.append(el);
  }
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// ---------- Sheets ----------

// Whether a finger (or mouse button) is currently down anywhere on the page.
let pointerIsDown = false;
document.addEventListener('pointerdown', () => { pointerIsDown = true; }, true);
['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => { pointerIsDown = false; }, true));

/** build(sheet, close) fills the sheet and may return an element to focus. */
function openSheet(build) {
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' });
  const overlay = h('div', { class: 'overlay' }, sheet);
  const scrollY = window.scrollY;
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    // Dismiss the keyboard and undo any scrolling iOS did for it, so later taps land where they look.
    if (overlay.contains(document.activeElement)) document.activeElement.blur();
    overlay.classList.remove('open');
    document.body.classList.remove('locked');
    setTimeout(() => {
      overlay.remove();
      if (!document.querySelector('.overlay') && window.scrollY !== scrollY) window.scrollTo(0, scrollY);
    }, 200);
  }
  // If a long-press opened this sheet, the finger is still down: ignore the click that
  // comes when it lifts, until a new press starts inside the sheet.
  let ignoreLiftClick = pointerIsDown;
  if (ignoreLiftClick) {
    const onLift = () => {
      document.removeEventListener('pointerup', onLift, true);
      document.removeEventListener('pointercancel', onLift, true);
      setTimeout(() => { ignoreLiftClick = false; }, 400);
    };
    document.addEventListener('pointerup', onLift, true);
    document.addEventListener('pointercancel', onLift, true);
  }
  overlay.addEventListener('pointerdown', () => { ignoreLiftClick = false; }, true);
  overlay.addEventListener('keydown', () => { ignoreLiftClick = false; }, true);
  overlay.addEventListener('click', (e) => {
    if (ignoreLiftClick) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.target === overlay) close();
  }, true);
  document.addEventListener('keydown', onKey);
  const focusEl = build(sheet, close);
  document.body.append(overlay);
  document.body.classList.add('locked');
  if (focusEl) focusEl.focus();
  requestAnimationFrame(() => overlay.classList.add('open'));
  return close;
}

function actions(close, confirmLabel, confirmClass = 'btn-primary') {
  return h('div', { class: 'sheet-actions' },
    h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancel'),
    h('button', { class: `btn ${confirmClass}`, type: 'submit' }, confirmLabel));
}

function nameSheet({ title, value = '', placeholder = '', confirmLabel = 'Save' }, onSave) {
  openSheet((sheet, close) => {
    const input = h('input', {
      class: 'input', type: 'text', value, placeholder, maxlength: '60',
      autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'done', 'aria-label': 'Name',
    });
    const error = h('p', { class: 'sheet-error', role: 'alert' });
    sheet.append(
      h('h2', { text: title }),
      h('form', {
        class: 'sheet-form',
        onsubmit: (e) => {
          e.preventDefault();
          const name = input.value.trim();
          if (!name) { error.textContent = 'Enter a name.'; return; }
          close();
          onSave(name);
        },
      }, input, error, actions(close, confirmLabel)),
    );
    return input;
  });
}

function menuSheet(title, items) {
  openSheet((sheet, close) => {
    sheet.append(
      h('h2', { text: title }),
      h('div', { class: 'menu-list' },
        items.map((it) => h('button', {
          class: `menu-item${it.danger ? ' danger' : ''}`,
          type: 'button',
          onclick: () => { close(); it.action(); },
        }, it.label)),
        h('button', { class: 'menu-item cancel', type: 'button', onclick: close }, 'Cancel')),
    );
  });
}

function confirmSheet({ title, message, confirmLabel }, onYes) {
  openSheet((sheet, close) => {
    sheet.append(
      h('h2', { text: title }),
      h('p', { class: 'sheet-sub', text: message }),
      h('form', {
        class: 'sheet-form',
        onsubmit: (e) => { e.preventDefault(); close(); onYes(); },
      }, actions(close, confirmLabel, 'btn-danger')),
    );
  });
}

// ---------- Folder and counter actions ----------

function addFolder() {
  nameSheet({ title: 'New folder', placeholder: 'e.g. Job Search', confirmLabel: 'Add' }, (name) => {
    store.addFolder(name);
    render();
  });
}

function addCounter(folder) {
  nameSheet({ title: `New counter in ${folder.name}`, placeholder: 'e.g. Networking messages', confirmLabel: 'Add' }, (name) => {
    store.addCounter(folder.id, name);
    render();
  });
}

function folderMenu(folder) {
  menuSheet(folder.name, [
    {
      label: 'Rename',
      action: () => nameSheet({ title: 'Rename folder', value: folder.name }, (name) => {
        store.renameFolder(folder.id, name);
        render();
      }),
    },
    {
      label: 'Delete folder…',
      danger: true,
      action: () => {
        const n = store.countersIn(folder.id).length;
        const what = n === 0
          ? 'This folder is empty.'
          : `This also deletes the ${n === 1 ? 'counter' : `${n} counters`} inside it and all ${n === 1 ? 'its' : 'their'} history.`;
        confirmSheet({
          title: `Delete “${folder.name}”?`,
          message: `${what} This can’t be undone.`,
          confirmLabel: 'Delete',
        }, () => {
          store.deleteFolder(folder.id);
          go('#/');
        });
      },
    },
  ]);
}

function counterMenu(counter) {
  menuSheet(counter.name, [
    {
      label: 'Rename',
      action: () => nameSheet({ title: 'Rename counter', value: counter.name }, (name) => {
        store.renameCounter(counter.id, name);
        render();
      }),
    },
    { label: 'Move to…', action: () => moveSheet(counter) },
    {
      label: 'Delete counter…',
      danger: true,
      action: () => confirmSheet({
        title: `Delete “${counter.name}”?`,
        message: 'Its whole history is deleted too. This can’t be undone.',
        confirmLabel: 'Delete',
      }, () => {
        store.deleteCounter(counter.id);
        if (location.hash.startsWith('#/c/')) go(`#/f/${counter.folderId}`);
        else render();
      }),
    },
  ]);
}

function moveSheet(counter) {
  const others = store.folders().filter((f) => f.id !== counter.folderId);
  openSheet((sheet, close) => {
    sheet.append(
      h('h2', { text: `Move “${counter.name}”` }),
      others.length
        ? h('p', { class: 'sheet-sub', text: 'Its history moves with it.' })
        : h('p', { class: 'sheet-sub', text: 'There’s no other folder yet. Add one on the home screen first.' }),
      h('div', { class: 'menu-list' },
        others.map((f) => h('button', {
          class: 'menu-item',
          type: 'button',
          onclick: () => {
            close();
            store.moveCounter(counter.id, f.id);
            toast(`Moved to ${f.name}`);
            render();
          },
        }, f.name)),
        h('button', { class: 'menu-item cancel', type: 'button', onclick: close }, others.length ? 'Cancel' : 'OK')),
    );
  });
}

function entrySheet(counter) {
  openSheet((sheet, close) => {
    const now = logicalDay();
    let sign = 1;

    const amount = h('input', {
      class: 'input amount-input', type: 'text', inputmode: 'numeric', pattern: '[0-9]*',
      placeholder: '0', autocomplete: 'off', 'aria-label': 'Amount',
    });
    const date = h('input', { class: 'input', type: 'date', value: now, min: MIN_DAY, max: now, 'aria-label': 'Date' });
    const note = h('p', { class: 'sheet-note' });
    const error = h('p', { class: 'sheet-error', role: 'alert' });

    const addBtn = h('button', { type: 'button', onclick: () => setSign(1) }, '+ Add');
    const subBtn = h('button', { type: 'button', onclick: () => setSign(-1) }, '− Subtract');
    function setSign(s) {
      sign = s;
      addBtn.setAttribute('aria-pressed', String(s > 0));
      subBtn.setAttribute('aria-pressed', String(s < 0));
      error.textContent = '';
    }
    setSign(1);

    function updateNote() {
      const d = date.value;
      note.textContent = isValidISO(d) && d <= now
        ? `${dayLabel(d, now)} total so far: ${dayTotal(store.entriesFor(counter.id), d)}`
        : '';
      error.textContent = '';
    }
    date.addEventListener('input', updateNote);
    date.addEventListener('change', updateNote);
    amount.addEventListener('input', () => { error.textContent = ''; });
    updateNote();

    function submit(e) {
      e.preventDefault();
      const m = /^([-−]?)(\d+)$/.exec(amount.value.replace(/\s/g, ''));
      const n = m ? parseInt(m[2], 10) : 0;
      if (!n) { error.textContent = 'Enter a whole number above 0.'; return; }
      if (m[1]) setSign(-1); // a typed minus means subtract
      const d = date.value;
      if (!isValidISO(d)) { error.textContent = 'Pick a date.'; return; }
      const t = logicalDay();
      const res = store.addEntry(counter.id, d, sign * n, t);
      if (!res.ok) {
        error.textContent = res.current != null
          ? `Can’t go below 0: ${dayLabel(d, t)} has ${res.current}.`
          : res.error;
        return;
      }
      close();
      bumpNext = true;
      render();
      if (d !== t) toast(`${sign > 0 ? 'Added' : 'Removed'} ${n} ${sign > 0 ? 'to' : 'from'} ${dayLabel(d, t)}`);
    }

    sheet.append(
      h('h2', { text: counter.name }),
      h('form', { class: 'sheet-form', novalidate: true, onsubmit: submit },
        h('div', { class: 'segmented two', role: 'group', 'aria-label': 'Add or subtract' }, addBtn, subBtn),
        amount,
        h('p', { class: 'field-label', text: 'Day' }),
        date,
        note,
        error,
        actions(close, 'Save')),
    );
    return amount;
  });
}

function markHintSeen() {
  if (!store.settings().hintSeen) store.setSetting('hintSeen', true);
}

// ---------- Screens ----------

function header({ title, back, large = false, right = [] }) {
  return h('header', { class: `topbar${large ? ' large' : ''}` },
    back ? iconButton('back', 'Back', () => go(back)) : h('span'),
    h('h1', { class: 'topbar-title', text: title }),
    h('div', { class: 'topbar-actions' }, right));
}

function viewToggle() {
  const current = store.settings().view;
  const names = { day: 'Day', week: 'Week', month: 'Month' };
  return h('div', { class: 'segmented', role: 'group', 'aria-label': 'Period' },
    VIEWS.map((v) => h('button', {
      type: 'button',
      'aria-pressed': String(v === current),
      onclick: () => { store.setSetting('view', v); render(); },
    }, names[v])));
}

function listRow({ title, subtitle, value, onOpen, onMenu }) {
  const main = h('button', { class: 'row-main', type: 'button' },
    h('span', { class: 'row-text' },
      h('span', { class: 'row-title', text: title }),
      subtitle ? h('span', { class: 'row-sub', text: subtitle }) : null),
    value != null ? h('span', { class: `row-value${value === 0 ? ' zero' : ''}`, text: String(value) }) : null);
  pressable(main, { tap: onOpen, hold: onMenu });
  return h('li', { class: 'row' }, main,
    h('button', { class: 'row-more', type: 'button', 'aria-label': `Options for ${title}`, onclick: onMenu }, icon('more')));
}

function empty(title, text) {
  return h('div', { class: 'empty' }, h('strong', { text: title }), text);
}

function homeScreen() {
  const folders = store.folders();
  return h('main', { class: 'screen' },
    header({ title: 'Counters', large: true, right: [iconButton('plus', 'Add folder', addFolder)] }),
    folders.length
      ? h('ul', { class: 'list' }, folders.map((f) => {
        const n = store.countersIn(f.id).length;
        return listRow({
          title: f.name,
          subtitle: `${n} ${n === 1 ? 'counter' : 'counters'}`,
          onOpen: () => go(`#/f/${f.id}`),
          onMenu: () => folderMenu(f),
        });
      }))
      : empty('No folders yet', 'Tap + to add your first folder.'));
}

function folderScreen(folder) {
  const view = store.settings().view;
  const start = periodStart(today, view);
  const counters = store.countersIn(folder.id);
  return h('main', { class: 'screen' },
    header({
      title: folder.name,
      back: '#/',
      right: [
        iconButton('more', 'Folder options', () => folderMenu(folder)),
        iconButton('plus', 'Add counter', () => addCounter(folder)),
      ],
    }),
    viewToggle(),
    h('p', { class: 'caption', text: periodLabel(start, view, today, { long: true }) }),
    counters.length
      ? h('ul', { class: 'list' }, counters.map((c) => listRow({
        title: c.name,
        value: periodTotal(store.entriesFor(c.id), start, view),
        onOpen: () => go(`#/c/${c.id}`),
        onMenu: () => counterMenu(c),
      })))
      : empty('No counters yet', 'Tap + to add one.'));
}

function counterScreen(counter) {
  const view = store.settings().view;
  const entries = store.entriesFor(counter.id);
  const start = periodStart(today, view);
  const total = periodTotal(entries, start, view);
  const target = undoTarget(entries, view, today);

  const digits = String(total).length;
  const size = digits >= 7 ? ' size-s' : digits >= 5 ? ' size-m' : '';
  const number = h('div', { class: `big-number${size}${bumpNext ? ' bump' : ''}`, 'aria-live': 'polite', text: String(total) });
  bumpNext = false;

  const plus = h('button', { class: 'btn-plus', type: 'button', 'aria-label': 'Add 1 (hold for more options)' }, '+1');
  pressable(plus, {
    tap: () => {
      const t = logicalDay();
      const res = store.addEntry(counter.id, t, 1, t);
      if (!res.ok) { toast(res.error); return; }
      bumpNext = true;
      render();
    },
    hold: () => {
      // Don't re-render here: the finger is still down on this button.
      markHintSeen();
      document.querySelector('.hint')?.remove();
      entrySheet(counter);
    },
  });

  const minus = h('button', {
    class: 'btn-minus',
    type: 'button',
    disabled: !target,
    'aria-label': target ? `Subtract 1 from ${dayLabel(target, today)}` : 'Nothing to subtract',
    onclick: () => {
      const t = logicalDay();
      const day = undoTarget(store.entriesFor(counter.id), store.settings().view, t);
      if (!day) return;
      const res = store.addEntry(counter.id, day, -1, t);
      if (!res.ok) { toast(res.error); return; }
      bumpNext = true;
      render();
      if (day !== t) toast(`Removed 1 from ${dayLabel(day, t)}`);
    },
  }, '−1');

  const rows = history(entries, view, today);
  const max = rows.reduce((m, r) => Math.max(m, r.total), 0);
  const shown = rows.slice(0, historyLimit);

  return h('main', { class: 'screen' },
    header({
      title: counter.name,
      back: `#/f/${counter.folderId}`,
      right: [iconButton('more', 'Counter options', () => counterMenu(counter))],
    }),
    viewToggle(),
    h('section', { class: 'hero' },
      h('div', { class: 'hero-label', text: periodLabel(start, view, today, { long: true }) }),
      number,
      h('div', { class: 'controls' }, minus, plus),
      store.settings().hintSeen ? null : h('div', { class: 'hint' },
        h('span', { text: 'Tip: press and hold +1 to type an amount or log a past day.' }),
        h('button', {
          class: 'hint-close', type: 'button', 'aria-label': 'Dismiss tip',
          onclick: () => { markHintSeen(); render(); },
        }, '×'))),
    h('section', { class: 'history' },
      h('h2', { class: 'section-title', text: 'History' }),
      h('ol', { class: 'hist' }, shown.map((r) => h('li', {
        class: `hist-row${r.start === start ? ' is-current' : ''}${r.total === 0 ? ' is-zero' : ''}`,
      },
      h('span', { class: 'hist-label', text: periodLabel(r.start, view, today) }),
      h('span', { class: 'hist-bar' },
        h('span', { class: 'hist-fill', style: `width:${max ? (r.total / max) * 100 : 0}%` })),
      h('span', { class: 'hist-count', text: String(r.total) })))),
      rows.length > shown.length ? h('button', {
        class: 'btn show-more',
        type: 'button',
        onclick: () => { historyLimit += HISTORY_PAGE * 3; render(); },
      }, `Show more (${rows.length - shown.length} older)`) : null));
}

// ---------- Routing ----------

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function render() {
  today = logicalDay();
  const hash = location.hash || '#/';
  const [kind, id] = hash.replace(/^#\/?/, '').split('/');
  let build;
  if (kind === 'f' && store.folder(id)) build = () => folderScreen(store.folder(id));
  else if (kind === 'c' && store.counter(id)) build = () => counterScreen(store.counter(id));
  else {
    if (hash !== '#/') replaceHash('#/');
    build = homeScreen;
  }
  const route = location.hash || '#/';
  const newRoute = route !== shownRoute;
  if (newRoute) historyLimit = HISTORY_PAGE;
  app.replaceChildren(build());
  if (newRoute) {
    window.scrollTo(0, 0);
    shownRoute = route;
  }
}

function replaceHash(hash) {
  window.history.replaceState(null, '', hash);
}

window.addEventListener('hashchange', render);
window.addEventListener('error', (e) => {
  if (e.error?.name === 'StorageFullError') { toast(e.error.message); render(); }
});

// Re-render when the logical day rolls over at 3 am, or when the app comes back.
setInterval(() => { if (logicalDay() !== today) render(); }, 30000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') render();
});

render();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
navigator.storage?.persist?.().catch(() => {});
