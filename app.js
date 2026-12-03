// Selma — a slow work journal.
// Open the day with what is waiting and the spirit of it, note the sittings, catch the insights, close the book.
// Everything is stored in this browser (localStorage); there is no server.

const STORE_KEY = 'selma-work.v1';
const BACKUP_KEY = 'selma-work.backup'; // the day the last backup was saved
const TRAIL_WEEKS = 5;
const NUDGE_AT = '21:00'; // from here on, Today suggests closing the book

// Where notes from a sitting can live. "Other" is always offered as well.
const PLACES = ['Marginalia', 'Lochby', 'Travelers', 'Simplenote'];

// The kinds of memo. One can be chosen, or none.
const MEMO_TAGS = ['Analytic', 'Theoretical', 'Methodological', 'Reflexive', 'Decision'];

// The kinds of work. A sitting can be several at once.
const MODES = [
  { id: 'reading', name: 'Reading' },
  { id: 'writing', name: 'Writing' },
  { id: 'freewriting', name: 'Freewriting' }, // thinking on paper: journaling, brainstorming, jotting
  { id: 'literature', name: 'Desk research' }, // finding and gathering sources, as distinct from reading them
  { id: 'fieldwork', name: 'Fieldwork' },
  { id: 'analysis', name: 'Analysis' },
  { id: 'conversations', name: 'Conversations' }, // podcasts, talks, meetings, networking calls, and preparing for them
  { id: 'clauding', name: 'Clauding' }, // brainstorming and building with Claude
];

// Selma's other journals. Mail is added where it is not already on the page.
const JOURNALS = [['time', 'Time'], ['roam', 'Roam'], ['read', 'Read'], ['cook', 'Cook']]
  .map(([id, name]) => `<a class="link" href="../selma-${id}/">Slow ${name}</a>`).join(' ');

const state = loadState();
// What the notebook is showing: kind is '', 'insights', 'memos' or a mode id; home is a sitting's
// home; tag is a kind of memo.
const notebookFilter = { kind: '', home: '', tag: '', q: '' };
let trailDay = null;     // the day opened on the trail
let editingIntention = false;
let editingCapture = null; // 'field:id' of a captured thought being edited
let showAllTasks = false;  // once the book is open, the rest of the waiting list is folded away

const $ = (sel) => document.querySelector(sel);
const sittingDialog = $('#sitting-dialog');
const sittingForm = $('#sitting-form');
const noteDialog = $('#note-dialog');
const noteForm = $('#note-form');

function blankState() {
  return { days: {}, sittings: [], insights: [], noteDrafts: {}, weeks: {}, months: {}, tasks: [], sweeps: { places: {} } };
}

function loadState() {
  let data;
  try {
    data = { ...blankState(), ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') };
  } catch {
    return blankState();
  }
  return splitOpenBoxes(data);
}

function splitOpenBoxes(data) {
  // A week's thoughts used to be one open box each; they are now captured one at a time.
  for (const w of Object.values(data.weeks)) {
    for (const [old, list] of [['text', 'shapes'], ['craft', 'crafts']]) {
      if (w[old]?.trim()) (w[list] ||= []).unshift({ id: Date.now().toString(36) + old, at: Date.now(), text: w[old].trim() });
      delete w[old];
    }
  }
  // Before there was a waiting list, "pick up next" notes lasted a day. The past week's become its first tasks.
  if (!data.tasks.length && !data.tasksBegun) {
    const since = addDays(dayKey(), -7);
    data.tasks = data.sittings.filter((s) => s.next && s.day >= since).map((s) => ({
      id: 't' + s.id, at: s.nextAt || Date.now(), text: s.next, source: 's:' + s.id, thread: s.thread, threadName: s.threadName,
    }));
  }
  data.tasksBegun = true;
  return data;
}

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    toast('This browser would not save that.');
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// Days are keyed by the local date, e.g. 2026-10-12.
function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}
function keyDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
const longDate = (key) => keyDate(key).toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
const nowHHMM = () => new Date().toTimeString().slice(0, 5);
// Late runs from the nudge until early morning, so work past midnight still counts as late.
const isLate = () => nowHHMM() >= NUDGE_AT || nowHHMM() < '05:00';
const daysBetween = (a, b) => Math.round((keyDate(b) - keyDate(a)) / 864e5);
const isWeekend = (key = dayKey()) => [0, 6].includes(keyDate(key).getDay());
const today = () => (state.days[dayKey()] ||= {});

// Weeks run Monday to Sunday and are keyed by their Monday.
function mondayOf(key) {
  const d = keyDate(key);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayKey(d);
}
function addDays(key, n) {
  const d = keyDate(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
const inWeek = (day, monday) => day >= monday && day <= addDays(monday, 6);

// When an entry was made. Ids begin with the time, so the earliest entries without `at` still sort.
const madeAt = (entry) => entry.at || parseInt(entry.id.slice(0, -4), 36) || 0;

// A planned rest: set aside on purpose, and only while no work is noted for it.
const isRest = (key) => !!state.days[key]?.rest && !state.sittings.some((s) => s.day === key);

// A day has "touched the dissertation" when any sitting was for it, or had no home yet.
const touches = (s) => s.thread === 'dissertation' || s.thread === 'none';

/* ---------- Entries ---------- */

function modeDots(ids) {
  return ids.map((id) => {
    const m = MODES.find((x) => x.id === id);
    return m ? `<span class="dot" style="--c: var(--${m.id})">${m.name}</span>` : '';
  }).join('');
}

function threadLabel(s) {
  if (s.thread === 'none') return 'no home yet';
  if (s.thread === 'tud') return 'TUD';
  if (s.thread === 'other') return s.threadName || 'something else';
  return 'dissertation';
}

function sittingHTML(s) {
  return `<li class="entry">
    <div class="body">
      <span class="modes">${modeDots(s.modes)}</span><span class="thread">${esc(threadLabel(s))}</span>
      ${s.note ? `<p>${esc(s.note)}</p>` : ''}
      ${notesIn(s) ? `<p class="paper">Notes: ${esc(notesIn(s))}</p>` : ''}
      ${s.next ? `<p class="paper next">Pick up next: ${esc(s.next)}</p>` : ''}
    </div>
    <span class="tools">
      <button class="btn danger" data-action="edit-sitting" data-id="${s.id}">Edit</button>
      <button class="btn danger" data-action="remove-sitting" data-id="${s.id}">Remove</button>
    </span>
  </li>`;
}

const notesIn = (s) => [...(s.places || []), s.paper].filter(Boolean).join(', ');

// An insight is a quick thought; a memo is a longer one, folded under its title.
function insightHTML(i) {
  const memo = i.kind === 'memo';
  const text = `<p>${esc(i.text)}</p>`;
  return `<li class="entry insight">
    <div class="body">
      <span class="kind">${memo ? `Memo${i.tag ? ` · ${esc(i.tag)}` : ''}${i.thread ? ` · ${esc(threadLabel(i))}` : ''}` : 'Insight'}${i.flag ? '<span class="flagged"> · to revisit</span>' : ''}</span>
      ${memo ? `<details><summary>${esc(i.title || 'Untitled')}</summary>${text}</details>` : text}
      ${i.source ? `<span class="source">From: ${esc(i.source)}</span>` : ''}
    </div>
    <span class="tools">
      <button class="btn danger" data-action="flag-note" data-id="${i.id}">${i.flag ? 'Done' : 'Revisit'}</button>
      <button class="btn danger" data-action="edit-note" data-id="${i.id}">Edit</button>
      <button class="btn danger" data-action="remove-insight" data-id="${i.id}">Remove</button>
    </span>
  </li>`;
}

function entriesHTML(key, { kind = '', home = '', tag = '', q = '' } = {}) {
  const notesOnly = kind === 'insights' || kind === 'memos' || kind === 'flagged';
  const sittings = notesOnly ? [] : state.sittings.filter((s) => s.day === key
    && (!kind || s.modes.includes(kind)) && (!home || s.thread === home)
    && matches(q, s.note, threadLabel(s), notesIn(s), s.next, ...MODES.filter((m) => s.modes.includes(m.id)).map((m) => m.name)));
  // Insights and memos have no home, so a home filter shows sittings only.
  // Memos can belong somewhere too; insights have no home, so a home filter leaves them out.
  const insights = kind && !notesOnly ? [] : state.insights.filter((i) => i.day === key && (!home || i.thread === home)
    && (kind === 'flagged' ? i.flag : !kind || (i.kind === 'memo') === (kind === 'memos')) && (!tag || i.tag === tag)
    && matches(q, i.title, i.text, i.source, i.tag, i.thread && threadLabel(i)));
  if (!sittings.length && !insights.length) return '';
  // Sittings and insights sit together in the order they happened.
  const all = [...sittings.map((s) => [s, sittingHTML]), ...insights.map((i) => [i, insightHTML])];
  all.sort((a, b) => madeAt(a[0]) - madeAt(b[0]));
  return `<ul class="entries">${all.map(([entry, html]) => html(entry)).join('')}</ul>`;
}

/* ---------- Today ---------- */

function renderGreeting() {
  const h = new Date().getHours();
  const closed = today().closed;
  const resting = isRest(dayKey());
  if (isWeekend()) {
    const sunday = new Date().getDay() === 0;
    $('#greeting').textContent = sunday ? 'Happy Sunday.' : 'Happy Saturday.';
    $('#today-date').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    $('#greeting-sub').textContent = sunday ? 'A look back, a word for Monday, and then the day is yours.' : 'Let the week settle. Nothing is asked of today.';
    return;
  }
  $('#greeting').textContent = resting ? 'Rest well.' : closed ? 'Well done.' : h < 12 ? 'Good morning.' : h < 18 ? 'Good afternoon.' : 'Good evening.';
  $('#today-date').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  $('#greeting-sub').textContent = resting ? 'Nothing is asked of today.' : closed ? 'The rest of the day is yours.' : 'One small touch is enough.';
}

function renderToday() {
  renderGreeting();
  const day = today();
  const key = dayKey();

  if (isWeekend()) {
    $('#today').innerHTML = weekendHTML();
    return;
  }

  if (day.closed) {
    $('#today').innerHTML = `<div class="closed">
      <img src="selma-work.svg" alt="" width="96" height="96">
      <h3>The book is closed.</h3>
      ${doneOn(dayKey()).length ? `<p class="said"><b>Done</b> <em>${esc(doneOn(dayKey()).map((t) => t.text).join('; '))}</em></p>` : ''}
      ${reflected(day).map(([q, text]) => `<p class="said"><b>${esc(q)}</b> <em>${esc(text)}</em></p>`).join('')}
      <p>Work will keep until tomorrow. Selma has other journals for the evening.</p>
      <div class="actions">
        ${JOURNALS}
        <a class="link" href="../selma-mail/">Slow Mail</a>
        <button class="link" data-action="reopen">Reopen the book</button>
      </div>
    </div>${weekHTML()}`;
    return;
  }

  if (isRest(key)) {
    $('#today').innerHTML = `<div class="closed">
      <img src="selma-work.svg" alt="" width="96" height="96">
      <h3>A day of rest.</h3>
      <p>The book stays shut today, on purpose. Selma has other journals for a day like this.</p>
      <div class="actions">
        ${JOURNALS}
        <a class="link" href="../selma-mail/">Slow Mail</a>
        <button class="link" data-action="toggle-rest" data-day="${key}">Work today after all</button>
      </div>
    </div>${weekHTML()}`;
    return;
  }

  const late = isLate();
  const entries = entriesHTML(key);
  const opened = isOpen(day);
  const spirit = day.spirit ?? day.intention;

  $('#today').innerHTML = `
    ${backupDue() ? `<p class="nudge quiet">${localStorage.getItem(BACKUP_KEY) ? 'It has been a while since the last backup.' : 'This journal has not been backed up yet.'}
      <button class="link" data-action="export">Save a backup</button><button class="link" data-action="backup-later">Later</button></p>` : ''}
    ${late ? `<p class="nudge">It is past ${NUDGE_AT}. The rest can wait until tomorrow.</p>` : ''}

    <div class="card">
      <p class="eyebrow">Opening</p>
      ${revisitHTML()}
      ${tasksHTML(opened)}
      ${opened && !editingIntention
        ? `${spirit ? `<p class="said spirit">${esc(spirit)}</p>` : ''}
           <p class="aside"><button class="link" data-action="edit-intention">${spirit ? 'Change the spirit of today' : "Add the spirit of today"}</button></p>`
        : `<form class="stack" id="intention-form">
             <label>What's the spirit of today? <span class="optional">optional</span>
               <input type="text" name="intention" autocomplete="off" maxlength="200" placeholder="slow and steady · protect the morning for writing · just show up" value="${esc(spirit || '')}">
             </label>
             <button class="btn primary">${opened ? 'Save' : 'Open the book'}</button>
           </form>
           ${opened ? '' : `<p class="aside"><button class="link" data-action="toggle-rest" data-day="${key}">Make today a day of rest</button></p>`}`}
    </div>

    ${keyDate(key).getDay() === 5 ? sweepHTML() : ''}

    ${weekHTML()}

    ${!opened ? '' : `
    <div class="card">
      <p class="eyebrow">Sittings</p>
      ${entries || '<p class="quiet-note">Nothing noted yet. Fifteen minutes of reading counts.</p>'}
      <div class="actions">
        <button class="btn" data-action="note-sitting">Note a sitting</button>
      </div>
    </div>

    <div class="card closing">
      <p class="eyebrow">Closing</p>
      <p class="capture-label">Did anything today deserve more than a sentence?</p>
      <div class="actions"><button class="btn" data-action="write-memo">Write a memo</button></div>
      ${captureHTML('reflect', key, reflectionFor(key), 2)}
      <button class="btn primary" data-action="close-book">Close the book</button>
    </div>`}`;
}

// The book is open once it has been opened on purpose (or, before that button stood alone,
// once an intention was written).
const isOpen = (day) => !!(day.opened || day.intention);

/* ---------- Waiting for you ---------- */

// The small things that surface: every "pick up next" from a sitting, and anything added by hand.
// Each waits until it is done or let go. A few can be chosen for today, and one starred to do first.
// No dates, no counts; a task left a fortnight asks, once, whether it is still wanted.
const STALE_AFTER = 14;
const waiting = () => state.tasks.filter((t) => !t.done && !t.letGo);
const doneOn = (key) => state.tasks.filter((t) => t.done === key);
const forToday = (t) => t.today === dayKey();
const isStale = (t) => daysBetween(t.keptOn || dayKey(new Date(t.at)), dayKey()) >= STALE_AFTER;

// A sitting's "pick up next" (and Sunday's word for Monday) keeps one task in step with it.
function syncTask(source, text, extra = {}) {
  const task = waiting().find((t) => t.source === source);
  if (!text) state.tasks = state.tasks.filter((t) => t !== task);
  else if (task) Object.assign(task, { text, ...extra });
  else state.tasks.push({ id: newId(), at: Date.now(), text, source, ...extra });
}

function taskHTML(t) {
  const home = t.thread ? `<span class="thread">${esc(threadLabel(t))}</span>` : '';
  const chosen = forToday(t);
  return `<li class="task${chosen ? ' chosen' : ''}${chosen && t.frog ? ' frog' : ''}">
    <button class="pick" data-action="task-today" data-id="${t.id}" aria-pressed="${chosen}" title="${chosen ? 'Not today after all' : 'For today'}"></button>
    <span class="task-text">${esc(t.text)} ${home}</span>
    <span class="tools">
      ${chosen ? `<button class="star" data-action="task-frog" data-id="${t.id}" aria-pressed="${!!t.frog}" title="${t.frog ? 'Not first after all' : 'Do this first'}">${t.frog ? '★' : '☆'}</button>` : ''}
      ${isStale(t) && !chosen ? `<span class="still">Still want this?</span><button class="link quiet" data-action="task-keep" data-id="${t.id}">Keep</button>` : ''}
      <button class="link quiet" data-action="task-done" data-id="${t.id}">Done</button>
      <button class="link quiet" data-action="task-let-go" data-id="${t.id}">Let go</button>
    </span>
  </li>`;
}

function addTaskHTML(where) {
  return `<form class="add-task" data-where="${where}">
    <input type="text" name="task" autocomplete="off" maxlength="200" placeholder="Something small to do" aria-label="Something small to do">
    <button class="btn">Add</button>
  </form>`;
}

// Before the book opens, everything waiting is laid out to choose from. Once it is open, today's few
// lead, and the rest is folded away until wanted.
function tasksHTML(opened) {
  const all = waiting().sort((a, b) => (forToday(b) - forToday(a)) || (!!b.frog && forToday(b)) - (!!a.frog && forToday(a)) || a.at - b.at);
  const chosen = all.filter(forToday), rest = all.filter((t) => !forToday(t));
  const done = doneOn(dayKey());
  const list = (items) => (items.length ? `<ul class="tasks">${items.map(taskHTML).join('')}</ul>` : '');
  const doneList = done.length ? `<ul class="tasks done">${done.map((t) => `<li class="task"><span class="task-text">${esc(t.text)}</span>
      <span class="tools"><button class="link quiet" data-action="task-undo" data-id="${t.id}">Not yet</button></span></li>`).join('')}</ul>` : '';
  if (!opened) {
    return `<div class="waiting">
      <p class="left-off"><b>Waiting for you</b>${all.length ? ' <span class="hint">Choose today’s few; star the one to do first.</span>' : ''}</p>
      ${list(all) || '<p class="quiet-note">Nothing is waiting.</p>'}
      ${addTaskHTML('opening')}
    </div>`;
  }
  return `<div class="waiting">
    ${chosen.length ? `<p class="left-off"><b>Today</b></p>${list(chosen)}` : ''}
    ${doneList ? `<p class="left-off"><b>Done today</b></p>${doneList}` : ''}
    ${rest.length || !chosen.length ? `<p class="aside"><button class="link" data-action="show-tasks">${showAllTasks ? 'Fold away what else is waiting' : chosen.length ? 'What else is waiting' : 'What is waiting'}</button></p>` : ''}
    ${showAllTasks ? `${list(rest) || '<p class="quiet-note">Nothing else is waiting.</p>'}${addTaskHTML('opening')}` : ''}
  </div>`;
}

/* ---------- The Friday sweep ---------- */

// Notes gather in notebooks between sittings. On Fridays (and over the weekend, if it was missed)
// Selma lists the places notes went since each was last swept, so it is clear which to open.
function sweepPlaces() {
  const since = (place) => state.sweeps.places[place] || addDays(dayKey(), -28);
  const found = new Map();
  for (const s of [...state.sittings].sort((a, b) => a.day.localeCompare(b.day))) {
    for (const place of [...(s.places || []), s.paper].filter(Boolean)) {
      if (s.day <= since(place) || s.day > dayKey()) continue;
      const label = s.note || MODES.filter((m) => s.modes.includes(m.id)).map((m) => m.name).join(', ');
      found.set(place, [...(found.get(place) || []), label]);
    }
  }
  return [...found];
}

function sweepHTML() {
  if (state.sweeps.skipped === mondayOf(dayKey())) return '';
  const places = sweepPlaces();
  if (!places.length) return '';
  return `<div class="card sweep">
    <p class="eyebrow">A sweep of your notebooks</p>
    <p class="quiet-note">Before the week closes, look back through these for ideas, questions and small to-dos that found their way in.</p>
    <ul class="places">${places.map(([place, labels]) => `<li>
      <span><b>${esc(place)}</b> <span class="from">${esc([...new Set(labels)].join(' · '))}</span></span>
      <button class="link quiet" data-action="swept" data-place="${esc(place)}">Swept</button>
    </li>`).join('')}</ul>
    <div class="actions">
      <button class="btn" data-action="catch-insight">Catch an insight</button>
      <button class="btn" data-action="write-memo">Write a memo</button>
    </div>
    ${addTaskHTML('sweep')}
    <p class="aside">A question can be caught as an insight and marked Revisit. <button class="link" data-action="skip-sweep">Not this week</button></p>
  </div>`;
}

// Insights and memos flagged to revisit wait at the top of the Opening card until marked done.
// At the weekend they have a card of their own.
function revisitHTML(card = false) {
  const flagged = state.insights.filter((i) => i.flag).sort((a, b) => madeAt(a) - madeAt(b));
  if (!flagged.length) return '';
  const label = (i) => (i.kind === 'memo' && i.title ? i.title : i.text.length > 90 ? i.text.slice(0, 88).trimEnd() + '…' : i.text);
  return `<div class="${card ? 'card ' : ''}come-back">
    ${card ? '<p class="eyebrow">To revisit</p>' : '<p class="left-off"><b>To revisit</b></p>'}
    <ul>${flagged.map((i) => `<li>
      <button class="link" data-action="edit-note" data-id="${i.id}">${esc(label(i))}</button>
      <button class="link quiet" data-action="flag-note" data-id="${i.id}">Done</button>
    </li>`).join('')}</ul>
  </div>`;
}

// At the weekend, a look back over the week: the kinds of work, its insights and memos, and one question.
// On Monday, last week's look-back stays open if it was missed and there was something in it.
function lookBackWeek() {
  const key = dayKey();
  const weekday = keyDate(key).getDay();
  if (isWeekend(key)) return mondayOf(key);
  if (weekday === 1) {
    const last = addDays(key, -7);
    const had = [...state.sittings, ...state.insights].some((e) => inWeek(e.day, last));
    if (had && !state.weeks[last]?.shapes?.length) return last;
  }
  return '';
}

function weekHTML() {
  const monday = lookBackWeek();
  if (!monday) return '';
  const sittings = state.sittings.filter((s) => inWeek(s.day, monday));
  const notes = state.insights.filter((i) => inWeek(i.day, monday)).sort((a, b) => a.day.localeCompare(b.day) || madeAt(a) - madeAt(b));
  const modes = MODES.filter((m) => sittings.some((s) => s.modes.includes(m.id))).map((m) => m.id);
  // Sunday's word for Monday is kept as the day's "pick up next", so Monday opens with it.
  const sunday = keyDate(dayKey()).getDay() === 0;
  return `<div class="card week">
    <p class="eyebrow">${monday === mondayOf(dayKey()) ? 'This week' : 'Last week'}</p>
    ${modes.length ? `<p class="week-modes">${modeDots(modes)}</p>` : ''}
    ${notes.length ? `<ul class="entries">${notes.map(insightHTML).join('')}</ul>` : '<p class="quiet-note">No insights or memos this week. That is alright too.</p>'}
    ${captureHTML('shape', monday, "What's taking shape?", 3)}
    ${sunday ? captureHTML('monday', monday, 'Where will Monday begin?', 2) : ''}
  </div>`;
}

/* A thought is typed, then captured: it settles into the page as finished text, which can be
   edited later or added to with another. "monday" is a single thought, kept as Sunday's
   "pick up next"; "shape" and "craft" belong to the week, "month" to the month, and they can
   hold several. */
const CAPTURE_LISTS = { shape: 'shapes', craft: 'crafts', month: 'thoughts', reflect: 'reflections' };
const captureBook = (field) => (field === 'month' ? state.months : field === 'reflect' ? state.days : state.weeks);

// The small question at the close of a weekday: one a day, in turn, never a test.
const REFLECTIONS = [
  'What surprised you today?',
  "What felt good about today's work?",
  'What are you curious about now?',
  'Who or what helped today?',
  'What can you let go of for tonight?',
  'What did you notice today?',
  'What did today teach you?',
];
// A day's answers, gathered under the question they answer.
function reflected(day) {
  const byQuestion = new Map();
  for (const r of day.reflections || []) byQuestion.set(r.q, [...(byQuestion.get(r.q) || []), r.text]);
  return [...byQuestion].map(([q, texts]) => [q, texts.join('\n\n')]);
}
const reflectionFor = (key) => REFLECTIONS[Math.round(keyDate(key) / 864e5) % REFLECTIONS.length];

function captures(field, week) {
  if (field === 'monday') return today().closing ? [{ id: 'monday', text: today().closing }] : [];
  return captureBook(field)[week]?.[CAPTURE_LISTS[field]] || [];
}

function captureDraft(field, week) {
  return field === 'monday' ? today().mondayDraft || '' : captureBook(field)[week]?.drafts?.[field] || '';
}

function captureHTML(field, week, label, rows) {
  const items = captures(field, week);
  const single = field === 'monday';
  const form = (item) => `<form class="stack capture-form" data-field="${field}" data-week="${week}" data-edit="${item ? item.id : ''}">
      <textarea name="text" rows="${rows}" maxlength="2000" aria-label="${esc(label)}"${!item && items.length ? ' placeholder="Add another thought"' : ''}>${esc(item ? item.text : captureDraft(field, week))}</textarea>
      <div class="capture-actions">
        <button class="btn">${item ? 'Save' : single ? 'Keep it' : 'Capture'}</button>
        ${item ? '<button type="button" class="link quiet" data-action="cancel-capture">Cancel</button>' : ''}
      </div>
    </form>`;
  return `<div class="capture">
    <p class="capture-label">${label}</p>
    ${items.map((i) => editingCapture === `${field}:${i.id}` ? form(i)
      : `<div class="captured"><p>${esc(i.text)}</p><button class="link quiet" data-action="edit-capture" data-key="${field}:${i.id}">Edit</button></div>`).join('')}
    ${single && items.length ? '' : form(null)}
  </div>`;
}

// The first weekend of a month (by its Saturday) looks back over the month before: what was
// taking shape each week, and one question. Weeks belong to the month their Sunday falls in.
function lookBackMonth() {
  const key = dayKey();
  const saturday = keyDate(key).getDay() === 0 ? addDays(key, -1) : key;
  if (!isWeekend(key) || keyDate(saturday).getDate() > 7) return '';
  const month = addDays(saturday.slice(0, 8) + '01', -1).slice(0, 7);
  const had = [...state.sittings, ...state.insights].some((e) => e.day.startsWith(month)) || shapesIn(month).length;
  return had ? month : '';
}

const shapesIn = (month) => Object.keys(state.weeks).sort().filter((m) => addDays(m, 6).startsWith(month) && state.weeks[m].shapes?.length);
const monthName = (month) => keyDate(month + '-01').toLocaleDateString('en-US', { month: 'long' });
const weekOf = (monday) => `Week of ${keyDate(monday).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`;
function lastDayOf(month) {
  const d = keyDate(month + '-01');
  return dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

function monthHTML() {
  const month = lookBackMonth();
  if (!month) return '';
  return `<div class="card month">
    <p class="eyebrow">${monthName(month)}, looking back</p>
    ${shapesIn(month).map((m) => `<p class="bookend"><b>${weekOf(m)}</b>${esc(joined(state.weeks[m].shapes))}</p>`).join('')}
    ${captureHTML('month', month, "What do you know now that you didn't before?", 3)}
  </div>`;
}

// Saturdays and Sundays are not for working the way weekdays are. There is no book to open:
// the week comes first, then whatever is waiting to be revisited, and a quiet place at the
// end for anything that comes along anyway.
function weekendHTML() {
  const key = dayKey();
  const entries = entriesHTML(key);
  const worked = state.sittings.some((s) => s.day === key);
  return `
    ${backupDue() ? `<p class="nudge quiet">${localStorage.getItem(BACKUP_KEY) ? 'It has been a while since the last backup.' : 'This journal has not been backed up yet.'}
      <button class="link" data-action="export">Save a backup</button><button class="link" data-action="backup-later">Later</button></p>` : ''}
    ${weekHTML()}
    ${sweepHTML()}
    ${monthHTML()}
    ${revisitHTML(true)}
    ${mailHTML()}
    ${keyDate(key).getDay() === 0 ? craftHTML() : ''}
    <div class="card">
      <p class="eyebrow">If something comes to you</p>
      ${entries || '<p class="quiet-note">Nothing is needed here.</p>'}
      <div class="actions">
        <button class="btn" data-action="note-sitting">Note a sitting</button>
        <button class="btn" data-action="write-memo">Write a memo</button>
      </div>
      ${worked ? '' : `<p class="aside">${isRest(key) ? 'Set aside for rest. ' : ''}<button class="link" data-action="toggle-rest" data-day="${key}">${state.days[key]?.rest ? 'Not a rest day after all' : 'Make today a day of rest'}</button></p>`}
    </div>
    <div class="elsewhere">
      <p>Selma has other journals for the weekend.</p>
      <div class="actions">
        ${JOURNALS}
      </div>
    </div>`;
}

// One letter a week. The mail journal shares this browser's storage, so its write-next list
// and mailings are read from there (never changed): logging a letter in the mail journal is
// what closes the loop here.
function mailHTML() {
  let mail = {};
  try { mail = JSON.parse(localStorage.getItem('selma-mail.v1')) || {}; } catch {}
  const monday = mondayOf(dayKey());
  const sent = (mail.mailings || []).filter((m) => m.sentDate && inWeek(m.sentDate, monday));
  const list = [...(mail.writeNext || [])].sort((a, b) => (a.addedDate || '').localeCompare(b.addedDate || ''));
  const names = (items) => items.map((x) => esc(x.toName || x.name)).filter(Boolean);
  const to = [...new Set(names(sent))];
  // The write-next list shows either way: after this week's letter, it is who comes next.
  const body = `${sent.length
      ? `<p class="said">This week's ${sent.length > 1 ? 'mail is' : sent[0].type === 'postcard' ? 'postcard is' : 'letter is'} on its way${to.length ? ` to ${to.join(' and ')}` : ''}.</p>`
      : `<p class="said">Who's getting a letter this weekend?</p>`}
    ${list.length
      ? `<p class="quiet-note">${sent.length ? 'Next' : 'On your write-next list'}: ${names(list.slice(0, 5)).join(', ')}${list.length > 5 ? ', and more' : ''}.</p>`
      : sent.length ? '' : '<p class="quiet-note">Your write-next list is empty. Who comes to mind?</p>'}`;
  return `<div class="card mail">
    <p class="eyebrow">Snail mail</p>
    ${body}
    <p class="aside"><a class="link" href="../selma-mail/">${sent.length ? 'Mail journal' : 'Open the mail journal'}</a></p>
  </div>`;
}

// On Sundays, a word on anything made by hand. It sits with the week, not with the work.
function craftHTML() {
  const monday = mondayOf(dayKey());
  return `<div class="card">
    <p class="eyebrow">Made by hand</p>
    ${captureHTML('craft', monday, 'Did you make anything this week?', 2)}
  </div>`;
}

/* ---------- Notebook ---------- */

function chips(name, legend, options, current) {
  return `<fieldset class="segmented"><legend>${legend}</legend>${options.map(([value, label]) => {
    const dot = MODES.some((m) => m.id === value) ? ` class="dot" style="--c: var(--${value})"` : '';
    return `<label><input type="radio" name="${name}" value="${value}"${value === current ? ' checked' : ''}><span${dot}>${label}</span></label>`;
  }).join('')}</fieldset>`;
}

// Kinds that have no home, so the home filter is put away for them.
const HOMELESS = ['insights', 'flagged', 'shape'];

function renderFilter() {
  const { kind, home, tag } = notebookFilter;
  const kinds = [['', 'Everything'], ['insights', 'Insights'], ['memos', 'Memos'], ['flagged', 'To revisit'], ['shape', 'Taking shape'], ...MODES.map((m) => [m.id, m.name])];
  const homes = [['', 'Anywhere'], ['dissertation', 'Dissertation'], ['none', 'No home yet'], ['tud', 'TUD'], ['other', 'Something else']];
  const tags = [['', 'Any kind'], ...MEMO_TAGS.map((t) => [t, t])];
  $('#notebook-filter').innerHTML = chips('filter', 'Leaf through', kinds, kind)
    + (HOMELESS.includes(kind) ? '' : chips('home', 'Belonging to', homes, home))
    + (kind === 'memos' ? chips('tag', 'Kind of memo', tags, tag) : '');
}

const joined = (list) => (list || []).map((x) => x.text).join('\n\n');

// Searching ignores capitals and accents, and wants every word, in any order.
const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function matches(q, ...texts) {
  const within = plain(texts.filter(Boolean).join(' '));
  return plain(q).split(/\s+/).every((word) => within.includes(word));
}

function dayHTML(key, filter = {}) {
  const day = state.days[key] || {};
  const { kind = '', home = '', q = '' } = filter;
  const entries = entriesHTML(key, filter);
  const monday = mondayOf(key), month = key.slice(0, 7);
  const sunday = keyDate(key).getDay() === 0 ? state.weeks[monday] || {} : {};
  const monthEnd = key === lastDayOf(month) ? state.months[month] || {} : {};
  // The bookends only show when nothing is filtered, and what was taking shape has a filter of its own.
  const bookend = (label, text, kinds = ['']) => (text && !home && kinds.includes(kind) && matches(q, text)
    ? `<p class="bookend"><b>${label}</b>${esc(text)}</p>` : '');
  const opening = bookend('For', day.intention) + bookend('Spirit', day.spirit);
  // A closing that only repeats what a sitting said is not shown twice.
  const said = state.sittings.some((s) => s.day === key && s.next === day.closing);
  const closing = (said ? '' : bookend('Pick up next', day.closing))
    + bookend('This week, taking shape', joined(sunday.shapes), ['', 'shape'])
    + bookend('Done', doneOn(key).map((t) => t.text).join('\n'))
    + reflected(day).map(([q, text]) => bookend(q, text)).join('')
    + bookend('Made by hand', joined(sunday.crafts))
    + bookend(`${monthName(month)}, looking back`, joined(monthEnd.thoughts), ['', 'shape']);
  if (!opening && !entries && !closing) return '';
  return `<article class="day">
    <h3>${kind === 'shape' && sunday.shapes?.length ? weekOf(monday) : longDate(key)}</h3>
    ${opening}${entries}${closing}
  </article>`;
}

function allDays() {
  const keys = new Set([...Object.keys(state.days), ...state.sittings.map((s) => s.day), ...state.insights.map((i) => i.day),
    ...state.tasks.filter((t) => t.done).map((t) => t.done),
    ...Object.keys(state.weeks).filter((m) => state.weeks[m].shapes?.length || state.weeks[m].crafts?.length).map((m) => addDays(m, 6)),
    ...Object.keys(state.months).filter((m) => state.months[m].thoughts?.length).map(lastDayOf)]);
  return [...keys].sort().reverse();
}

function renderNotebook() {
  renderFilter();
  renderPages();
}

function renderPages() {
  const days = allDays();
  if (notebookFilter.kind === 'shape') days.reverse(); // read in the order it took shape
  $('#notebook').innerHTML = days.map((key) => dayHTML(key, notebookFilter)).join('')
    || `<p class="quiet-note">${notebookFilter.q ? 'Nothing on these pages matches that.' : 'Nothing on these pages yet.'}</p>`;
  // Memos are folded; a search opens the ones it finds.
  if (notebookFilter.q) for (const memo of document.querySelectorAll('#notebook details')) memo.open = true;
}

/* ---------- Trail ---------- */

// One mark per day, in the colours of all the day's work: a full circle when the dissertation
// was touched, a ring when the work was all for something else, a crescent for a planned rest,
// a small dot otherwise.
function markHTML(key, todayKey) {
  const sittings = state.sittings.filter((s) => s.day === key);
  const touched = sittings.filter(touches);
  let cls = 'rest', fill = '', what = 'nothing noted';
  if (key > todayKey) {
    cls = isRest(key) ? 'planned' : 'ahead';
    what = isRest(key) ? 'a planned rest' : 'still ahead';
  } else if (sittings.length) {
    const modes = MODES.filter((m) => sittings.some((s) => s.modes.includes(m.id)));
    const step = 100 / modes.length;
    fill = modes.length > 1
      ? `conic-gradient(${modes.map((m, i) => `var(--${m.id}) ${i * step}% ${(i + 1) * step}%`).join(', ')})`
      : `var(--${modes[0].id})`;
    cls = touched.length ? 'touched' : 'other';
    what = modes.map((m) => m.name.toLowerCase()).join(', ') + (touched.length ? '; the dissertation was touched' : '; other work');
  } else if (isRest(key)) {
    cls = 'planned';
    what = 'a planned rest';
  }
  return `<button class="mark ${cls}${key === todayKey ? ' today' : ''}" data-action="open-day" data-day="${key}" aria-pressed="${key === trailDay}" aria-label="${longDate(key)}: ${what}" title="${longDate(key)}"><i${fill ? ` style="background: ${fill}"` : ''}></i></button>`;
}

// The day opened on the trail: what was noted, and ways to add to it or set it aside for rest.
function dayPanel(key, todayKey) {
  const ahead = key > todayKey;
  const worked = state.sittings.some((s) => s.day === key);
  const empty = isRest(key) ? 'A planned day of rest.' : ahead ? 'Still ahead.' : 'Nothing noted this day.';
  return `${dayHTML(key) || `<article class="day"><h3>${longDate(key)}</h3><p class="quiet-note">${empty}</p></article>`}
    <div class="day-actions">
      ${ahead ? '' : `
        <button class="btn" data-action="note-sitting" data-day="${key}">Note a sitting</button>
        <button class="btn" data-action="catch-insight" data-day="${key}">Add an insight</button>
        <button class="btn" data-action="write-memo" data-day="${key}">Write a memo</button>`}
      ${worked ? '' : `<button class="link" data-action="toggle-rest" data-day="${key}">${state.days[key]?.rest ? 'Not a rest day after all' : 'Mark as a planned rest'}</button>`}
    </div>`;
}

function renderTrail() {
  const todayKey = dayKey();
  const start = new Date();
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - 7 * (TRAIL_WEEKS - 1)); // Monday, some weeks back
  let marks = '';
  for (let i = 0; i < TRAIL_WEEKS * 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    marks += markHTML(dayKey(d), todayKey);
  }
  const opened = trailDay ? dayPanel(trailDay, todayKey) : '';
  $('#trail').innerHTML = `
    <div class="weeks">
      ${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<span class="wd">${d}</span>`).join('')}
      ${marks}
    </div>
    <div class="legend">${modeDots(MODES.map((m) => m.id))}</div>
    <p class="trail-key">Each mark holds the colours of all the day's work. A full circle is a day the dissertation was touched; a ring is a day of other work only. A crescent is a planned rest, and the small dot underneath marks today. Choose a day to read it, add to it, or set it aside for rest.</p>
    ${opened}`;
}

/* ---------- Navigation ---------- */

const RENDER = { today: renderToday, notebook: renderNotebook, trail: renderTrail };
let view = 'today';

function show(next) {
  view = next;
  for (const tab of document.querySelectorAll('.tab')) {
    if (tab.dataset.view === view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  for (const name of Object.keys(RENDER)) $(`#view-${name}`).hidden = name !== view;
  RENDER[view]();
}

let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

/* ---------- Actions ---------- */

// The line under a dialog's heading, when the entry is for a day other than today.
const forDay = (day) => (day && day !== dayKey() ? `For ${longDate(day)}` : '');

// The names given to "something else", offered again in both dialogs.
function fillThreadNames() {
  const names = [...new Set([...state.sittings, ...state.insights].map((s) => s.threadName).filter(Boolean))];
  $('#thread-names').innerHTML = names.map((n) => `<option value="${esc(n)}">`).join('');
}

function openSittingDialog(existing, day = '') {
  const s = existing || { modes: [], places: [], thread: 'dissertation' };
  const places = [...(s.places || []), ...(s.paper ? ['Other'] : [])];
  sittingForm.reset();
  sittingForm.elements.id.value = existing ? existing.id : '';
  sittingForm.elements.day.value = day;
  $('#sitting-day').textContent = forDay(existing ? existing.day : day);
  $('#sitting-heading').textContent = existing ? 'Edit sitting' : 'Note a sitting';
  $('#sitting-submit').textContent = existing ? 'Save' : 'Note it';
  $('#sitting-modes').innerHTML = '<legend>What kind of work was it? <span class="optional">as many as apply</span></legend>'
    + MODES.map((m) => `<label><input type="checkbox" name="modes" value="${m.id}"${s.modes.includes(m.id) ? ' checked' : ''}><span class="dot" style="--c: var(--${m.id})">${m.name}</span></label>`).join('');
  fillThreadNames();
  sittingForm.elements.thread.value = s.thread;
  sittingForm.elements.threadName.value = s.threadName || '';
  sittingForm.elements.note.value = s.note || '';
  sittingForm.elements.next.value = s.next || '';
  sittingForm.elements.paper.value = s.paper || '';
  $('#thread-name-label').hidden = s.thread !== 'other';
  $('#sitting-places').innerHTML = '<legend>Where are the notes? <span class="optional">optional, as many as apply</span></legend>'
    + [...PLACES, 'Other'].map((p) => `<label><input type="checkbox" name="places" value="${p}"${places.includes(p) ? ' checked' : ''}><span>${p}</span></label>`).join('');
  $('#paper-label').hidden = !s.paper;
  sittingDialog.showModal();
}

// One dialog serves both: a quick insight, or a longer memo with a title.
// A new one that is closed half-written is kept as a draft and offered back next time.
function openNoteDialog(kind, existing, day = '') {
  const memo = kind === 'memo';
  const from = existing || state.noteDrafts[kind] || {};
  noteForm.reset();
  noteForm.elements.id.value = existing ? existing.id : '';
  noteForm.elements.day.value = day;
  $('#note-day').textContent = forDay(existing ? existing.day : day);
  noteForm.elements.kind.value = kind;
  noteForm.elements.title.value = from.title || '';
  noteForm.elements.text.value = from.text || '';
  noteForm.elements.source.value = from.source || '';
  // A new memo belongs to the dissertation unless told otherwise; an older one may belong nowhere yet.
  noteForm.elements.noteThread.value = from.thread || (existing ? '' : 'dissertation');
  noteForm.elements.noteThreadName.value = from.threadName || '';
  fillThreadNames();
  $('#note-thread').hidden = !memo;
  $('#note-thread-name-label').hidden = !memo || noteForm.elements.noteThread.value !== 'other';
  noteForm.elements.text.rows = memo ? 14 : 5;
  noteForm.elements.text.placeholder = memo ? '' : 'A sentence or two is plenty.';
  $('#note-heading').textContent = existing ? (memo ? 'Edit memo' : 'Edit insight') : (memo ? 'Write a memo' : 'Catch an insight');
  $('#note-text-label').textContent = memo ? 'The memo' : '';
  noteForm.elements.text.setAttribute('aria-label', memo ? 'The memo' : 'The insight');
  $('#note-title-label').hidden = !memo;
  $('#note-tags').hidden = !memo;
  $('#note-tags').innerHTML = '<legend>What kind of memo? <span class="optional">optional</span></legend>'
    + ['', ...MEMO_TAGS].map((t) => `<label><input type="radio" name="tag" value="${t}"${t === (from.tag || '') ? ' checked' : ''}><span>${t || 'Untagged'}</span></label>`).join('');
  noteDialog.classList.toggle('wide', memo);
  noteDialog.showModal();
  noteForm.elements[memo && !from.title ? 'title' : 'text'].focus();
}

document.addEventListener('click', (event) => {
  const tab = event.target.closest('.tab');
  if (tab) return show(tab.dataset.view);

  const el = event.target.closest('[data-action]');
  if (!el) return;
  const { action, id } = el.dataset;

  if (action === 'note-sitting') openSittingDialog(null, el.dataset.day);
  else if (action === 'catch-insight') openNoteDialog('insight', null, el.dataset.day);
  else if (action === 'write-memo') openNoteDialog('memo', null, el.dataset.day);
  else if (action === 'toggle-rest') {
    const day = (state.days[el.dataset.day] ||= {});
    day.rest = !day.rest;
    save();
    RENDER[view]();
  } else if (action === 'export') exportBackup();
  else if (action === 'import') $('#import-file').click();
  else if (action === 'backup-later') {
    const later = new Date();
    later.setDate(later.getDate() + 3);
    localStorage.setItem(BACKUP_KEY + '-later', dayKey(later));
    renderToday();
  }
  else if (action === 'edit-sitting') openSittingDialog(state.sittings.find((x) => x.id === id));
  else if (action === 'flag-note') {
    const note = state.insights.find((x) => x.id === id);
    if (note) note.flag = !note.flag;
    save();
    RENDER[view]();
    if (note?.flag) toast(isWeekend() ? 'It will wait for you here.' : 'It will wait for you in the Opening card.');
  } else if (action === 'edit-note') {
    const note = state.insights.find((x) => x.id === id);
    if (note) openNoteDialog(note.kind === 'memo' ? 'memo' : 'insight', note);
  }
  else if (action === 'close-dialog') el.closest('dialog').close();
  else if (action === 'edit-capture' || action === 'cancel-capture') {
    editingCapture = action === 'edit-capture' ? el.dataset.key : null;
    renderToday();
    if (editingCapture) document.querySelector('.capture-form[data-edit]:not([data-edit=""]) textarea')?.focus();
  }
  else if (action.startsWith('task-')) {
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return;
    if (action === 'task-today') {
      task.today = forToday(task) ? undefined : dayKey();
      if (!task.today) delete task.frog;
    } else if (action === 'task-frog') {
      const first = !task.frog;
      for (const t of state.tasks) delete t.frog;
      if (first) task.frog = true;
    } else if (action === 'task-keep') task.keptOn = dayKey();
    else if (action === 'task-done') task.done = dayKey();
    else if (action === 'task-undo') delete task.done;
    else if (action === 'task-let-go') task.letGo = dayKey();
    save();
    renderToday();
    if (action === 'task-done') toast('Done. It is on today’s page.');
    if (action === 'task-let-go') toast('Let go.');
  } else if (action === 'show-tasks') {
    showAllTasks = !showAllTasks;
    renderToday();
  } else if (action === 'swept') {
    state.sweeps.places[el.dataset.place] = dayKey();
    save();
    renderToday();
  } else if (action === 'skip-sweep') {
    state.sweeps.skipped = mondayOf(dayKey());
    save();
    renderToday();
  }
  else if (action === 'edit-intention') {
    editingIntention = true;
    renderToday();
    $('#intention-form input').focus();
  } else if (action === 'close-book') {
    // A thought left in the box is kept, not lost, when the book closes.
    const day = today();
    const draft = day.drafts?.reflect?.trim();
    if (draft) (day.reflections ||= []).push({ id: newId(), at: Date.now(), text: draft, q: reflectionFor(dayKey()) });
    if (day.drafts) delete day.drafts.reflect;
    day.closed = true;
    editingCapture = null;
    save();
    renderToday();
  } else if (action === 'reopen') {
    today().closed = false;
    save();
    renderToday();
  } else if (action === 'remove-sitting' || action === 'remove-insight') {
    const list = action === 'remove-sitting' ? 'sittings' : 'insights';
    const memo = list === 'insights' && state.insights.find((x) => x.id === id)?.kind === 'memo';
    if (memo && !confirm('Remove this memo? It cannot be brought back.')) return;
    state[list] = state[list].filter((x) => x.id !== id);
    if (list === 'sittings') syncTask('s:' + id, '');
    save();
    RENDER[view]();
  } else if (action === 'open-day') {
    trailDay = trailDay === el.dataset.day ? null : el.dataset.day;
    renderTrail();
  }
});

document.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const text = (name) => (data.get(name) || '').trim();

  if (form.id === 'intention-form') {
    // The spirit is optional: the book opens with or without it.
    const day = today();
    day.spirit = text('intention');
    if (!day.spirit) delete day.spirit;
    delete day.intention; // the spirit takes the place of the old intention
    day.opened = true;
    delete day.draft;
    editingIntention = false;
    save();
    renderToday();
  } else if (form.classList.contains('add-task')) {
    if (!text('task')) return;
    state.tasks.push({ id: newId(), at: Date.now(), text: text('task') });
    save();
    renderToday();
    document.querySelector(`.add-task[data-where="${form.dataset.where}"] input`)?.focus();
    toast(form.dataset.where === 'sweep' ? 'Added. It is waiting for you.' : 'Added.');
  } else if (form.classList.contains('capture-form')) {
    const { field, week, edit } = form.dataset;
    const value = text('text');
    if (!value && !edit) return;
    if (field === 'monday') {
      if (value) today().closing = value;
      else delete today().closing;
      syncTask('monday:' + dayKey(), value, { today: addDays(dayKey(), 1), frog: true });
      delete today().mondayDraft;
    } else {
      const w = (captureBook(field)[week] ||= {});
      const list = (w[CAPTURE_LISTS[field]] ||= []);
      const item = edit && list.find((x) => x.id === edit);
      if (item && value) item.text = value;
      else if (item) list.splice(list.indexOf(item), 1); // saved empty: let it go
      else list.push({ id: newId(), at: Date.now(), text: value, ...(field === 'reflect' && { q: reflectionFor(week) }) });
      if (!edit && w.drafts) delete w.drafts[field];
    }
    editingCapture = null;
    save();
    renderToday();
  } else if (form === sittingForm) {
    const modes = data.getAll('modes');
    if (!modes.length) return toast('Choose at least one kind of work.');
    const thread = data.get('thread');
    const fields = {
      modes, thread,
      threadName: thread === 'other' ? text('threadName') : '',
      note: text('note'),
      places: data.getAll('places').filter((p) => p !== 'Other'),
      paper: data.getAll('places').includes('Other') ? text('paper') : '',
    };
    const existing = state.sittings.find((x) => x.id === text('id'));
    if (text('next') !== (existing?.next || '')) Object.assign(fields, { next: text('next'), nextAt: Date.now() });
    const sitting = existing ? Object.assign(existing, fields) : { id: newId(), at: Date.now(), day: text('day') || dayKey(), ...fields };
    if (!existing) state.sittings.push(sitting);
    syncTask('s:' + sitting.id, sitting.next, { thread: sitting.thread, threadName: sitting.threadName });
    save();
    sittingDialog.close();
    RENDER[view]();
    toast(existing ? 'Saved.' : 'Noted.');
  } else if (form === noteForm) {
    if (!text('text')) return;
    const kind = text('kind');
    const memo = kind === 'memo';
    const thread = memo ? text('noteThread') : '';
    const fields = { kind, title: memo ? text('title') : '', tag: memo ? text('tag') : '', text: text('text'), source: text('source'),
      thread, threadName: thread === 'other' ? text('noteThreadName') : '' };
    const existing = state.insights.find((x) => x.id === text('id'));
    if (existing) Object.assign(existing, fields);
    else {
      state.insights.push({ id: newId(), at: Date.now(), day: text('day') || dayKey(), ...fields });
      delete state.noteDrafts[kind];
    }
    save();
    noteDialog.close();
    RENDER[view]();
    toast(view === 'today' && (!isOpen(today()) || today().closed) ? 'Kept. It is in the notebook.' : 'Kept.');
  }
});

// Half-written words are saved as they are typed, so a stray key or a closed tab loses nothing.
document.addEventListener('input', (event) => {
  const el = event.target;
  if (el.id === 'notebook-search') {
    notebookFilter.q = el.value.trim();
    renderPages();
  } else if (el.form?.classList.contains('capture-form') && !el.form.dataset.edit) {
    const { field, week } = el.form.dataset;
    if (field === 'monday') today().mondayDraft = el.value;
    else ((captureBook(field)[week] ||= {}).drafts ||= {})[field] = el.value;
    save();
  } else if (el.form === noteForm && !noteForm.elements.id.value) {
    const { kind, title, tag, text, source, noteThread, noteThreadName } = noteForm.elements;
    state.noteDrafts[kind.value] = { title: title.value, tag: tag.value, text: text.value, source: source.value, thread: noteThread.value, threadName: noteThreadName.value };
    save();
  }
});

document.addEventListener('change', (event) => {
  const el = event.target;
  if (el.closest('#notebook-filter')) {
    notebookFilter[el.name === 'filter' ? 'kind' : el.name] = el.value;
    if (el.name === 'filter') {
      if (HOMELESS.includes(el.value)) notebookFilter.home = '';
      if (el.value !== 'memos') notebookFilter.tag = '';
    }
    renderNotebook();
  } else if (el.name === 'thread') {
    $('#thread-name-label').hidden = el.value !== 'other';
  } else if (el.name === 'noteThread') {
    $('#note-thread-name-label').hidden = el.value !== 'other';
  } else if (el.name === 'places' && el.value === 'Other') {
    $('#paper-label').hidden = !el.checked;
  }
});

/* ---------- Backup ---------- */

function renderBackup() {
  const last = localStorage.getItem(BACKUP_KEY);
  $('#backup-status').textContent = last ? `Last backup saved ${longDate(last)}.` : 'No backup saved yet.';
}

function exportBackup() {
  const file = new Blob([JSON.stringify({ app: 'selma-work', version: 1, data: state }, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = `selma-work-backup-${dayKey()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  localStorage.setItem(BACKUP_KEY, dayKey());
  renderBackup();
  RENDER[view]();
}

// A gentle reminder on Today: a week after the first entry if there has never been a backup,
// or two weeks after the last one. "Later" puts it off for three days.
function backupDue() {
  const days = [...state.sittings, ...state.insights].map((e) => e.day).sort();
  if (!days.length) return false;
  const later = localStorage.getItem(BACKUP_KEY + '-later');
  if (later && later > dayKey()) return false;
  const last = localStorage.getItem(BACKUP_KEY);
  return last ? daysBetween(last, dayKey()) >= 14 : daysBetween(days[0], dayKey()) >= 7;
}

// Restoring replaces everything on this device with what the backup holds.
$('#import-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  let data;
  try {
    const parsed = JSON.parse(await file.text());
    data = parsed.app === 'selma-work' ? parsed.data : parsed;
    if (!Array.isArray(data.sittings) || !Array.isArray(data.insights) || typeof data.days !== 'object') throw new Error();
  } catch {
    return toast('That file is not a Selma work journal backup.');
  }
  if (!confirm(`Replace everything on this device with this backup? It holds ${Object.keys(data.days).length} days. What is here now will be gone.`)) return;
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, splitOpenBoxes({ ...blankState(), ...data }));
  save();
  show(view);
  toast('Restored.');
});

renderBackup();
show('today');

// Night mode follows the clock. Today is redrawn when it turns, unless something is being typed.
function applyEvening() {
  const late = isLate();
  if (document.documentElement.classList.contains('night') === late) return;
  document.documentElement.classList.toggle('night', late);
  document.querySelector('meta[name="theme-color"]').content = late ? '#1E2426' : '#F6F3EE';
  const typing = document.activeElement?.matches('input, textarea');
  if (view === 'today' && !typing) renderToday();
}
applyEvening();
setInterval(applyEvening, 60 * 1000);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
