// Quests read from the game files (data/items.json): what each one asks for, one list of everything still to
// collect, and how the quests follow each other. Ticks and counts are kept in this browser.
import { h, setKids, icon } from './dom.js';
import { catalogue, itemIcon, itemLink } from './items.js';

const KEY = 'hh.quests';
const KINDS = [
  ['story', 'Story'],
  ['daily', 'Daily'],
  ['weekly', 'Weekly'],
  ['monthly', 'Monthly'],
];
const KIND_NAME = Object.fromEntries(KINDS);
const VERBS = { fetch: 'Bring', deposit: 'Deposit', go: 'Go to', find: 'Find', talk: 'Talk', kill: 'Kill', extract: 'Extract' };
// The section opens on the quests themselves, every time: the tab is kept only while the page stays open.
const TABS = [
  ['quests', 'Quests'],
  ['need', 'Items needed'],
  ['lines', 'Quest lines'],
];

/* ------------------------------------------------------------- progress */

// Coming to the section from elsewhere shows the quests themselves, whatever tab was open last.
export function openOnQuests() {
  progress.tab = 'quests';
}

// done: quest id -> { took: { item id: count } }, the items the tick took off your counts
// have: item id -> how many you hold
function load() {
  const base = { done: {}, have: {}, kinds: ['story'], showDone: false, tab: 'quests' };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (saved && typeof saved === 'object') {
      if (saved.done && typeof saved.done === 'object') base.done = saved.done;
      if (saved.have && typeof saved.have === 'object') base.have = saved.have;
      if (Array.isArray(saved.kinds)) base.kinds = saved.kinds.filter((k) => KIND_NAME[k]);
      base.showDone = Boolean(saved.showDone);
    }
  } catch {
    /* start empty */
  }
  if (!base.kinds.length) base.kinds = ['story'];
  return base;
}

export const progress = load();

// The menu shows how much is missing, so it hears of every change.
let onChange = null;
export function onProgress(fn) {
  onChange = fn;
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    /* a full or blocked store only loses the ticks */
  }
  if (onChange) onChange();
}

/* --------------------------------------------------------------- index */

const byId = new Map();
const lineOf = new Map();
const opened = new Map();
let lines = [];

// Call once after the catalogue has loaded.
export function initQuests() {
  byId.clear();
  lineOf.clear();
  opened.clear();
  for (const q of catalogue.quests) byId.set(q.id, q);
  lines = (catalogue.questlines || []).map((l, n) => ({ ...l, n, q: l.q.filter((id) => byId.has(id)) })).filter((l) => l.q.length);
  // A giver with two lines gets "part one" and "part two".
  for (const l of lines) {
    const same = lines.filter((x) => x.npc === l.npc);
    l.part = same.length > 1 ? same.indexOf(l) + 1 : 0;
    l.q.forEach((id, pos) => lineOf.set(id, { line: l, pos }));
  }
  for (const q of catalogue.quests) {
    for (const id of before(q)) {
      if (!opened.has(id)) opened.set(id, []);
      opened.get(id).push(q);
    }
  }
}

export const questOf = (id) => byId.get(id) || null;
export const allQuests = () => catalogue.quests;

// The quests that come before this one: those it names, the one before it in its line, and for the first
// quest of a line whatever opens the line.
function before(q) {
  const out = new Set(q.after || []);
  const at = lineOf.get(q.id);
  if (at) {
    if (at.pos > 0) out.add(at.line.q[at.pos - 1]);
    else for (const id of at.line.after || []) out.add(id);
  }
  out.delete(q.id);
  return [...out].filter((id) => byId.has(id));
}

const isDone = (q) => Boolean(progress.done[q.id]);
const isLocked = (q) => before(q).some((id) => !progress.done[id]);
const haveOf = (item) => Math.max(0, Number(progress.have[item.id]) || 0);

// What a quest asks you to bring: one row per item. `inQuest` marks an item that the quest itself lets you
// pick up, so there is nothing to collect beforehand.
function needsOf(q) {
  const rows = new Map();
  for (const o of q.ob) {
    if (o.k !== 'fetch' && o.k !== 'deposit') continue;
    for (const [i, count] of o.it || []) {
      const row = rows.get(i) || { item: catalogue.items[i], count: 0, inQuest: true };
      row.count += count;
      if (!o.q) row.inQuest = false;
      rows.set(i, row);
    }
  }
  return [...rows.values()];
}

const inScope = (q) => progress.kinds.includes(q.k);
const openQuests = () => catalogue.quests.filter((q) => inScope(q) && !isDone(q));

// Every item the open quests ask for, with how many are still missing.
function shoppingList() {
  const rows = new Map();
  for (const q of openQuests()) {
    for (const n of needsOf(q)) {
      const row = rows.get(n.item.ix) || { item: n.item, need: 0, quests: [], inQuest: true };
      row.need += n.count;
      row.quests.push({ q, count: n.count });
      if (!n.inQuest) row.inQuest = false;
      rows.set(n.item.ix, row);
    }
  }
  return [...rows.values()];
}

const missingOf = (row) => Math.max(0, row.need - haveOf(row.item));

// How many items the open quests still lack, or null when the quests could not be loaded.
export const missingCount = () => (catalogue.quests.length ? shoppingList().filter((r) => !r.inQuest).reduce((n, r) => n + missingOf(r), 0) : null);

function setHave(item, n) {
  const value = Math.max(0, Math.min(9999, Math.round(Number(n) || 0)));
  if (value) progress.have[item.id] = value;
  else delete progress.have[item.id];
  save();
}

// Ticking a quest hands its items in: they come off your counts, and come back if the tick is removed.
function setDone(q, on) {
  if (on === isDone(q)) return;
  if (on) {
    const took = {};
    for (const n of needsOf(q)) {
      if (n.inQuest) continue;
      const give = Math.min(haveOf(n.item), n.count);
      if (give) {
        took[n.item.id] = give;
        setHave(n.item, haveOf(n.item) - give);
      }
    }
    progress.done[q.id] = { took };
  } else {
    const took = (progress.done[q.id] && progress.done[q.id].took) || {};
    for (const [id, n] of Object.entries(took)) {
      const item = catalogue.items.find((x) => x.id === id);
      if (item) setHave(item, haveOf(item) + n);
    }
    delete progress.done[q.id];
  }
  save();
}

/* -------------------------------------------------------------- pieces */

const times = (n) => `${n.toLocaleString('en')}×`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const questHref = (q) => `#/quest/${encodeURIComponent(q.id)}`;
const questLink = (q, text) => h('a', { class: 'quest-link', href: questHref(q) }, text || q.n);
const spell = (n) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] || String(n);

function lineName(l) {
  return l.part ? `${l.npc}, part ${spell(l.part)}` : l.npc;
}

// "Story quest 2 of 10" or "Daily quest"; the plate has room for the short form only.
function kindLine(q, short) {
  const at = lineOf.get(q.id);
  if (at) return `${short ? 'Story' : 'Story quest'} ${at.pos + 1} of ${at.line.q.length}`;
  return q.k === 'story' ? 'Side quest' : `${KIND_NAME[q.k]} quest`;
}

// A count with a minus and a plus beside it.
function stepper(item, onChange) {
  const input = h('input', {
    type: 'number',
    min: '0',
    max: '9999',
    inputMode: 'numeric',
    value: String(haveOf(item)),
    'aria-label': `How many ${item.n} you have`,
    onfocus: (e) => e.target.select(),
    oninput: (e) => {
      setHave(item, e.target.value);
      onChange();
    },
    onblur: (e) => {
      e.target.value = String(haveOf(item));
    },
  });
  const bump = (d) => () => {
    setHave(item, haveOf(item) + d);
    input.value = String(haveOf(item));
    onChange();
  };
  const box = h(
    'span',
    { class: 'stepper' },
    h('button', { type: 'button', 'aria-label': `One ${item.n} fewer`, onclick: bump(-1) }, icon('minus', 14)),
    input,
    h('button', { type: 'button', 'aria-label': `One ${item.n} more`, onclick: bump(1) }, icon('plus', 14)),
  );
  box.sync = () => {
    if (document.activeElement !== input) input.value = String(haveOf(item));
  };
  return box;
}

// The round tick that marks a quest as done.
function tick(q, onChange) {
  const done = isDone(q);
  return h(
    'button',
    {
      type: 'button',
      class: `tick${done ? ' on' : ''}`,
      role: 'checkbox',
      'aria-checked': String(done),
      'aria-label': done ? `${q.n} is done. Click to undo` : `Mark ${q.n} as done`,
      title: done ? 'Done. Click to undo' : 'Mark as done',
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        setDone(q, !done);
        onChange(q, !done);
      },
    },
    icon('check', 14),
  );
}

const seal = (npc) => h('span', { class: 'seal', 'aria-hidden': 'true' }, npc.slice(0, 1));

function bar(backLabel, backHref) {
  return h('header', { class: 'page-bar' }, h('div', { class: 'page-bar-inner' }, h('a', { class: 'btn ghost back', href: backHref }, icon('back', 16), backLabel)));
}

function scopeChips(onChange) {
  return h(
    'div',
    { class: 'scope', role: 'group', 'aria-label': 'Which quests to count' },
    KINDS.map(([id, name]) => {
      const on = progress.kinds.includes(id);
      const n = catalogue.quests.filter((q) => q.k === id).length;
      return h(
        'button',
        {
          type: 'button',
          class: `key-chip${on ? ' active' : ''}`,
          'aria-pressed': String(on),
          onclick: () => {
            const next = on ? progress.kinds.filter((k) => k !== id) : [...progress.kinds, id];
            if (!next.length) return;
            progress.kinds = KINDS.map(([k]) => k).filter((k) => next.includes(k));
            save();
            onChange();
          },
        },
        name,
        h('small', null, String(n)),
      );
    }),
  );
}

/* ---------------------------------------------------------- quests page */

// ctx: { mapHref(), points(questId) -> [{ id, name, where, media }], toast(text) }
export function renderQuestsPage(root, ctx) {
  let filter = '';
  const facts = h('dl', { class: 'hero-facts' });
  const body = h('div', { class: 'quest-body' });
  const tabs = h('nav', { class: 'quest-tabs', 'aria-label': 'Views' });
  const tools = h('div', { class: 'quest-tools' });

  const renderFacts = () => {
    const story = catalogue.quests.filter((q) => q.k === 'story');
    const list = shoppingList().filter((r) => !r.inQuest);
    const missing = list.reduce((n, r) => n + missingOf(r), 0);
    const kinds = list.filter((r) => missingOf(r) > 0).length;
    const ready = openQuests().filter((q) => {
      const needs = needsOf(q).filter((n) => !n.inQuest);
      return needs.length && !isLocked(q) && needs.every((n) => haveOf(n.item) >= n.count);
    }).length;
    const row = (label, value, hint) => h('div', { class: 'fact' }, h('dt', null, label), h('dd', null, value), h('small', null, hint));
    setKids(
      facts,
      row('Story done', `${story.filter(isDone).length}/${story.length}`, 'quests ticked off'),
      row('To find', missing.toLocaleString('en'), missing ? `${plural(kinds, 'kind', 'kinds')} of item` : 'nothing is missing'),
      row('Ready', String(ready), ready === 1 ? 'quest you can hand in' : 'quests you can hand in'),
    );
  };

  const words = () => filter.toLowerCase().split(/\s+/).filter(Boolean);
  const questMatches = (q) => {
    const w = words();
    if (!w.length) return true;
    const text = `${q.n} ${q.npc} ${KIND_NAME[q.k]} ${q.ob.map((o) => `${o.t} ${(o.it || []).map(([i]) => catalogue.items[i].n).join(' ')}`).join(' ')}`.toLowerCase();
    return w.every((x) => text.includes(x));
  };

  /* still needed */
  const renderNeed = () => {
    const all = shoppingList();
    const w = words();
    const hit = (r) => !w.length || w.every((x) => `${r.item.n} ${r.quests.map((y) => y.q.n).join(' ')}`.toLowerCase().includes(x));
    const rows = all.filter((r) => !r.inQuest && hit(r)).sort((a, b) => (missingOf(b) > 0) - (missingOf(a) > 0) || a.item.n.localeCompare(b.item.n));
    const picked = all.filter((r) => r.inQuest && hit(r)).sort((a, b) => a.item.n.localeCompare(b.item.n));
    const open = openQuests();
    const figures = [];
    const summary = h('p', { class: 'muted need-sum' });
    const refresh = () => {
      for (const f of figures) f();
      const covered = rows.filter((r) => !missingOf(r)).length;
      summary.textContent = rows.length
        ? `${plural(rows.length, 'kind', 'kinds')} of item for ${plural(open.length, 'open quest', 'open quests')}. ${covered === rows.length ? 'You hold all of them.' : covered ? `${covered} covered.` : 'Fill in what you hold, or click a figure in the last column once you hold them all.'}`
        : '';
      renderFacts();
    };
    const line = (r) => {
      // The figure is also the quick tick: a click says "I hold them all".
      const missing = h('button', {
        type: 'button',
        class: 'need-missing',
        onclick: () => {
          if (!missingOf(r)) return;
          setHave(r.item, r.need);
          refresh();
        },
      });
      const step = stepper(r.item, refresh);
      const li = h(
        'li',
        null,
        itemIcon(r.item),
        h(
          'span',
          { class: 'need-name' },
          itemLink(r.item),
          h('small', null, r.quests.slice(0, 2).map(({ q }, n) => [n ? ', ' : null, questLink(q)]), r.quests.length > 2 ? ` and ${r.quests.length - 2} more` : null),
        ),
        h('span', { class: 'need-count' }, String(r.need)),
        step,
        missing,
      );
      figures.push(() => {
        const n = missingOf(r);
        li.classList.toggle('covered', !n);
        setKids(missing, n ? String(n) : icon('check', 20));
        missing.title = n ? `${n} still to find. Click when you hold them all` : 'You hold enough';
        missing.setAttribute('aria-label', n ? `${n} ${r.item.n} still to find. Click when you hold them all` : `You hold enough ${r.item.n}`);
        step.sync();
      });
      return li;
    };
    setKids(
      body,
      rows.length
        ? [
            summary,
            h('div', { class: 'need-cols', 'aria-hidden': 'true' }, h('span', null, 'Item'), h('span', null, 'Need'), h('span', null, 'Have'), h('span', null, 'Missing')),
            h('ul', { class: 'need-list' }, rows.map(line)),
          ]
        : h('p', { class: 'muted quest-empty' }, w.length ? 'No item matches.' : open.length ? 'The open quests ask for nothing you have to collect beforehand.' : 'Every quest in this selection is ticked off.'),
      picked.length
        ? h(
            'details',
            { class: 'need-picked' },
            h('summary', null, h('span', null, `Picked up during the quest itself`), h('small', null, String(picked.length)), icon('down', 14)),
            h('p', { class: 'muted' }, 'These lie where the quest sends you, so there is nothing to gather beforehand.'),
            h('ul', { class: 'need-list plain-rows' }, picked.map((r) => h('li', null, itemIcon(r.item), h('span', { class: 'need-name' }, itemLink(r.item), h('small', null, r.quests.map(({ q }, n) => [n ? ', ' : null, questLink(q)])))))),
          )
        : null,
    );
    refresh();
  };

  /* quests */
  const needChip = (n) => {
    const ok = !n.inQuest && haveOf(n.item) >= n.count;
    return h('span', { class: `need-chip${ok ? ' ok' : ''}${n.inQuest ? ' in-quest' : ''}`, 'data-item': n.item.id, title: n.inQuest ? 'Picked up during the quest' : ok ? 'You hold enough' : `You hold ${haveOf(n.item)} of ${n.count}` }, itemIcon(n.item), h('span', { class: 'qty' }, times(n.count)), h('span', { class: 'need-chip-name' }, n.item.n), ok ? icon('check', 12) : null);
  };
  const questRow = (q, no) => {
    const needs = needsOf(q);
    const locked = !isDone(q) && isLocked(q);
    const waits = before(q).filter((id) => !progress.done[id]).map((id) => byId.get(id));
    const first = q.ob.find((o) => !(o.it || []).length) || q.ob[0];
    return h(
      'li',
      { class: `quest-row${isDone(q) ? ' done' : ''}${locked ? ' locked' : ''}` },
      tick(q, onTick),
      h('span', { class: 'quest-no' }, no ? String(no) : '·'),
      h(
        'a',
        { class: 'quest-main', href: questHref(q) },
        h(
          'span',
          { class: 'quest-head' },
          h('span', { class: 'quest-title' }, q.n, q.k !== 'story' ? h('small', { class: 'quest-kind' }, KIND_NAME[q.k]) : null),
          locked ? h('small', { class: 'quest-wait' }, `After ${waits.map((x) => x.n).join(' and ')}`) : null,
        ),
        needs.length ? h('span', { class: 'need-chips' }, needs.slice(0, 4).map(needChip), needs.length > 4 ? h('span', { class: 'need-rest' }, `and ${needs.length - 4} more`) : null) : h('span', { class: 'quest-sub' }, first ? first.t.replace(/(\d)\s?x\b/g, '$1×') : q.end),
      ),
      icon('next', 16),
    );
  };
  const renderQuests = () => {
    const groups = [];
    for (const q of catalogue.quests) {
      if (!inScope(q) || !questMatches(q)) continue;
      let g = groups.find((x) => x.npc === q.npc);
      if (!g) groups.push((g = { npc: q.npc, all: [] }));
      g.all.push(q);
    }
    const order = (q) => KINDS.findIndex(([k]) => k === q.k) * 1000 + (lineOf.get(q.id) ? lineOf.get(q.id).line.n * 100 + lineOf.get(q.id).pos : 99);
    const hidden = groups.reduce((n, g) => n + g.all.filter(isDone).length, 0);
    setKids(
      body,
      h(
        'div',
        { class: 'quest-groups' },
        groups.map((g) => {
          const sorted = [...g.all].sort((a, b) => order(a) - order(b));
          // Story quests are numbered in the order their giver hands them out.
          const story = catalogue.quests.filter((q) => q.npc === g.npc && lineOf.has(q.id)).sort((a, b) => order(a) - order(b));
          const shown = sorted.filter((q) => progress.showDone || !isDone(q));
          const done = g.all.filter(isDone).length;
          return h(
            'section',
            { class: 'quest-group' },
            h('h2', null, seal(g.npc), h('span', null, g.npc), h('small', null, `${done} of ${g.all.length} done`)),
            shown.length ? h('ul', { class: 'quest-list' }, shown.map((q) => questRow(q, story.indexOf(q) + 1))) : h('p', { class: 'muted' }, 'All done here.'),
          );
        }),
      ),
      groups.length ? null : h('p', { class: 'muted quest-empty' }, 'No quest matches.'),
      hidden
        ? h(
            'button',
            {
              type: 'button',
              class: 'link-btn quest-more',
              onclick: () => {
                progress.showDone = !progress.showDone;
                save();
                renderTab();
              },
            },
            progress.showDone ? 'Hide the quests that are done' : `Show the ${plural(hidden, 'quest', 'quests')} that ${hidden === 1 ? 'is' : 'are'} done`,
          )
        : null,
    );
  };

  /* quest lines */
  const stop = (q, n) => {
    const state = isDone(q) ? 'done' : isLocked(q) ? 'locked' : 'open';
    const opens = (opened.get(q.id) || []).filter((x) => !(lineOf.get(x.id) && lineOf.get(x.id).line === (lineOf.get(q.id) || {}).line));
    const lineStarts = opens.filter((x) => x.k === 'story');
    const repeat = opens.filter((x) => x.k !== 'story');
    const notes = [];
    if (lineStarts.length) notes.push(['Opens ', lineStarts.map((x, i) => [i ? ', ' : null, questLink(x, `${x.n} (${x.npc})`)])]);
    if (repeat.length) notes.push([`Opens ${KINDS.slice(1).map(([k, name]) => [repeat.filter((x) => x.k === k).length, name.toLowerCase()]).filter(([c]) => c).map(([c, name]) => `${c} ${name}`).join(', ')} ${repeat.length === 1 ? 'quest' : 'quests'} of ${repeat[0].npc}`]);
    return h(
      'li',
      { class: `stop ${state}` },
      h('span', { class: 'stop-dot', 'aria-hidden': 'true' }, state === 'done' ? icon('check', 11) : null),
      h('span', { class: 'stop-no' }, String(n + 1)),
      h('span', { class: 'stop-text' }, questLink(q), notes.map((x) => h('small', null, x))),
    );
  };
  const renderLines = () => {
    const inLine = new Set(lines.flatMap((l) => l.q));
    const side = catalogue.quests.filter((q) => q.k === 'story' && !inLine.has(q.id));
    const card = (title, sub, quests) =>
      h(
        'section',
        { class: 'line-card' },
        h('h2', null, seal(quests[0].npc), h('span', null, title), h('small', null, `${quests.filter(isDone).length} of ${quests.length}`)),
        h('p', { class: 'line-after' }, sub),
        h('ol', { class: 'stops' }, quests.map(stop)),
      );
    const afterText = (ids) => {
      const qs = ids.map((id) => byId.get(id)).filter(Boolean);
      return qs.length ? ['Opens after ', qs.map((x, i) => [i ? ' and ' : null, questLink(x, `${x.n} (${x.npc})`)])] : 'Open from the start';
    };
    setKids(
      body,
      h('p', { class: 'muted lines-note' }, 'Each line is done from the top down. Which quest opens which is read from the game files and not from play, so take it as likely.'),
      h(
        'div',
        { class: 'line-grid' },
        lines.map((l) => card(lineName(l), afterText(before(byId.get(l.q[0]))), l.q.map((id) => byId.get(id)))),
        side.map((q) => card(`${q.npc}, side quest`, afterText(before(q)), [q])),
      ),
    );
  };

  function onTick(q, done) {
    const took = done ? Object.entries((progress.done[q.id] || {}).took || {}) : [];
    if (done) ctx.toast(took.length ? `${q.n} is done. ${took.map(([id, n]) => `${n} ${(catalogue.items.find((x) => x.id === id) || {}).n || id}`).join(', ')} taken off your counts.` : `${q.n} is done.`);
    renderTab();
  }

  function renderTab() {
    setKids(
      tabs,
      TABS.map(([id, name]) =>
        h(
          'button',
          {
            type: 'button',
            class: progress.tab === id ? 'active' : '',
            'aria-pressed': String(progress.tab === id),
            onclick: () => {
              progress.tab = id;
              save();
              renderTab();
            },
          },
          name,
        ),
      ),
    );
    setKids(tools, progress.tab === 'lines' ? null : scopeChips(renderTab));
    find.hidden = progress.tab === 'lines';
    const label = progress.tab === 'need' ? 'Search the items needed' : 'Search quests, givers and what they ask for';
    findInput.placeholder = `${label}\u2026`;
    findInput.setAttribute('aria-label', label);
    if (progress.tab === 'need') renderNeed();
    else if (progress.tab === 'quests') renderQuests();
    else renderLines();
    renderFacts();
  }

  // The search sits above the list it narrows; the list alone is redrawn so the field keeps its focus.
  const findInput = h('input', {
    type: 'search',
    autocomplete: 'off',
    spellcheck: false,
    oninput: (e) => {
      filter = e.target.value;
      if (progress.tab === 'need') renderNeed();
      else if (progress.tab === 'quests') renderQuests();
    },
  });
  const find = h('div', { class: 'page-search quest-find' }, icon('search', 16), findInput);

  const story = catalogue.quests.filter((q) => q.k === 'story').length;
  setKids(
    root,
    h(
      'div',
      { class: 'page-inner' },
      h(
        'div',
        { class: 'page-head' },
        h(
          'div',
          { class: 'page-plate quests-plate' },
          h(
            'div',
            { class: 'plate-main' },
            h(
              'div',
              { class: 'page-titles' },
              h('p', { class: 'page-kind' }, h('span', null, `${story} story quests`), h('span', null, `${catalogue.quests.length - story} that repeat`)),
              h('h1', null, 'Quests'),
              h('p', { class: 'page-desc' }, 'Know what to carry home before anyone asks for it.'),
            ),
          ),
          facts,
        ),
      ),
      catalogue.quests.length
        ? [h('div', { class: 'quest-nav' }, tabs, tools), find, body, h('p', { class: 'muted page-foot' }, 'Ticks and counts are kept in this browser only. Ticking a quest takes the items it asks for off your counts. Quests, rewards and their order are read from the game files.')]
        : h('p', { class: 'muted' }, 'The quest list could not be loaded.'),
    ),
  );
  if (catalogue.quests.length) renderTab();
}

/* ----------------------------------------------------------- one quest */

// A small map for a quest: the part of one map that holds the quest's points, each under its number.
// `lit(point, on)` is called when a number is pointed at, `pick(point)` when it is clicked.
function miniMap(map, spots, lit, pick) {
  const span = (list) => [Math.min(...list), Math.max(...list)];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const [x1, x2] = span(spots.map((p) => p.x));
  const [y1, y2] = span(spots.map((p) => p.y));
  const shape = map.width / map.height;
  const narrow = window.matchMedia('(max-width: 760px)').matches;
  // Show enough of the map to tell where it is, in a frame between a wide strip and a little wider than square.
  const pad = 0.1;
  const widest = narrow ? 1.35 : 2.5;
  const tallest = narrow ? 1.1 : 2;
  let ww = Math.min(1, Math.max(narrow ? 0.4 : 0.5, x2 - x1 + pad * 2));
  let hh = Math.min(1, Math.max(0.2, y2 - y1 + pad * 2));
  if ((ww * shape) / hh > widest) hh = Math.min(1, (ww * shape) / widest);
  if ((ww * shape) / hh < tallest) ww = Math.min(1, (hh * tallest) / shape);
  const x0 = clamp((x1 + x2) / 2 - ww / 2, 0, 1 - ww);
  const y0 = clamp((y1 + y2) / 2 - hh / 2, 0, 1 - hh);
  const frame = (ww * shape) / hh;
  const pct = (v) => `${(v * 100).toFixed(3)}%`;
  return h(
    'figure',
    { class: 'mini-map', style: { 'aspect-ratio': frame.toFixed(4), 'max-width': frame < tallest ? `${Math.round((narrow ? 420 : 520) * frame)}px` : null } },
    h('img', { src: map.image, alt: `The part of ${map.name} where the markers are`, loading: 'lazy', decoding: 'async', draggable: false, style: { width: pct(1 / ww), left: pct(-x0 / ww), top: pct(-y0 / hh) } }),
    spots.map((p) => {
      const pin = h(
        'button',
        {
          type: 'button',
          class: 'spot-pin',
          style: { left: pct((p.x - x0) / ww), top: pct((p.y - y0) / hh) },
          title: p.name,
          'aria-label': `Marker ${p.no}: ${p.name}`,
          onclick: () => pick(p),
          onmouseenter: () => lit(p, true),
          onmouseleave: () => lit(p, false),
          onfocus: () => lit(p, true),
          onblur: () => lit(p, false),
        },
        String(p.no),
      );
      p.pin = pin;
      return pin;
    }),
    h('figcaption', null, map.name),
    h('a', { class: 'mini-open', href: `#/${map.id}` }, 'Open this map', icon('next', 14)),
  );
}

// ctx adds: canEdit(), onAddMarker(quest), onShowOnMap(quest), openPoint(id), thumb(media item, onOpen), openMedia(list, index)
export function renderQuestPage(root, id, ctx) {
  const q = questOf(id);
  if (!q) {
    setKids(root, bar('All quests', '#/quests'), h('div', { class: 'page-inner' }, h('p', { class: 'muted' }, 'There is no quest with that name.')));
    return null;
  }
  const render = () => {
    const needs = needsOf(q);
    const points = ctx.points(q.id);
    const prev = before(q).map((x) => byId.get(x));
    const next = opened.get(q.id) || [];
    const nextStory = next.filter((x) => x.k === 'story');
    const nextRepeat = next.filter((x) => x.k !== 'story');
    const locked = !isDone(q) && isLocked(q);
    const done = isDone(q);

    // A count typed on this page updates the figures in place, so the field being typed in is never redrawn.
    const syncs = [];
    const sync = () => {
      for (const f of syncs) f();
    };
    const factsEl = h('dl', { class: 'hero-facts' });
    const collect = needs.filter((n) => !n.inQuest);
    syncs.push(() => {
      const facts = [];
      if (collect.length) {
        const short = collect.reduce((n, x) => n + Math.max(0, x.count - haveOf(x.item)), 0);
        facts.push(['To bring', String(collect.reduce((n, x) => n + x.count, 0)), done ? 'handed in' : short ? `${short} still missing` : 'you hold them all']);
      }
      facts.push(['Steps', String(q.ob.length + (q.end ? 1 : 0)), q.end ? 'the last one back at the Chateau' : 'in the journal']);
      facts.push(['On the map', String(points.length), points.length === 1 ? 'marker placed' : 'markers placed']);
      setKids(factsEl, facts.map(([label, value, hint]) => h('div', { class: 'fact' }, h('dt', null, label), h('dd', null, value), h('small', null, hint))));
    });

    const step = (o, n) => {
      const its = (o.it || []).map(([i, count]) => ({ item: catalogue.items[i], count }));
      const carry = o.k === 'fetch' || o.k === 'deposit';
      const counted = carry && !o.q && !done && its.length > 0;
      const readyLine = h('p', { class: 'step-ready', hidden: true }, icon('check', 16), 'You already have the items required');
      const steppers = [];
      const row = h(
        'li',
        { class: `step k-${o.k}` },
        h('span', { class: 'step-no' }, String(n + 1)),
        h('span', { class: 'step-verb' }, carry && o.q ? 'Find' : VERBS[o.k] || 'Do'),
        h(
          'div',
          { class: 'step-text' },
          h('p', null, o.t.replace(/(\d)\s?x\b/g, '$1×')),
          o.h ? h('p', { class: 'step-hint' }, o.h) : null,
          its.length
            ? h(
                'ul',
                { class: 'step-items' },
                its.map(({ item, count }) =>
                  h(
                    'li',
                    null,
                    itemIcon(item),
                    h('span', { class: 'qty' }, times(count)),
                    itemLink(item),
                    counted ? [h('span', { class: 'step-have' }, 'have'), steppers[steppers.push(stepper(item, sync)) - 1]] : null,
                    carry && o.q ? h('small', null, 'picked up on the way') : null,
                    !carry ? h('small', null, 'you get this here') : null,
                  ),
                ),
              )
            : null,
          readyLine,
        ),
      );
      if (counted) {
        syncs.push(() => {
          const ready = its.every(({ item, count }) => haveOf(item) >= count);
          row.classList.toggle('ready', ready);
          readyLine.hidden = !ready;
          for (const s of steppers) s.sync();
        });
      }
      return row;
    };

    // A marker of this quest: its number, its pictures, then what was written on it and the key it takes.
    const lit = (p, on) => {
      if (p.pin) p.pin.classList.toggle('lit', on);
      if (p.row) p.row.classList.toggle('lit', on);
    };
    const pick = (p) => {
      if (!p.row) return;
      p.row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      p.row.classList.add('flash');
      setTimeout(() => p.row.classList.remove('flash'), 1400);
    };
    const spot = (p) => {
      p.row = h(
        'li',
        { class: 'spot', onmouseenter: () => lit(p, true), onmouseleave: () => lit(p, false) },
        h('button', { type: 'button', class: 'spot-head', title: 'Open this point on the map', onclick: () => ctx.openPoint(p.id) }, h('span', { class: 'spot-no', 'aria-hidden': 'true' }, String(p.no)), h('span', { class: 'spot-name' }, h('strong', null, p.name), h('small', null, p.where)), icon('next', 16)),
        p.media.length ? h('div', { class: 'gallery' }, p.media.map((item, i) => ctx.thumb(item, () => ctx.openMedia(p.media, i)))) : null,
        p.notes ? h('p', { class: 'notes' }, p.notes) : null,
        p.key ? h('p', { class: 'spot-key' }, h('span', { class: 'spot-key-label' }, p.key.label), p.key.node) : null,
        !p.media.length && !p.notes && !p.key ? h('p', { class: 'muted spot-empty' }, ctx.canEdit() ? 'No pictures or notes yet. Open the point to add some.' : 'No pictures or notes yet.') : null,
      );
      return p.row;
    };

    const refs = (list) => h('div', { class: 'refs' }, list.map(([i, count]) => h('span', { class: 'item-ref' }, itemIcon(catalogue.items[i]), h('span', { class: 'qty' }, times(count)), itemLink(catalogue.items[i]))));
    const linkList = (list) => h('ul', { class: 'quest-links' }, list.map((x) => h('li', { class: isDone(x) ? 'done' : '' }, seal(x.npc), h('span', null, questLink(x), h('small', null, `${x.npc} · ${kindLine(x)}`)), isDone(x) ? icon('check', 14) : null)));

    setKids(
      root,
      bar('All quests', '#/quests'),
      h(
        'div',
        { class: 'page-inner' },
        h(
          'div',
          { class: 'page-head' },
          h(
            'div',
            { class: `page-plate quest-plate${done ? ' is-done' : ''}` },
            h(
              'div',
              { class: 'plate-main' },
              h('span', { class: 'seal big', 'aria-hidden': 'true' }, q.npc.slice(0, 1)),
              h(
                'div',
                { class: 'page-titles' },
                h('p', { class: 'page-kind' }, h('span', null, q.npc), h('span', null, kindLine(q, true))),
                h('h1', { class: q.n.length > 22 ? 'long' : q.n.length > 12 ? 'mid' : '' }, q.n),
                locked ? h('p', { class: 'quest-locked' }, `Opens after ${prev.filter((x) => !isDone(x)).map((x) => x.n).join(' and ')}`) : null,
              ),
              h(
                'div',
                { class: 'page-actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: `btn ${done ? 'on-paper' : 'ink'}`,
                    onclick: () => {
                      setDone(q, !done);
                      const took = Object.entries((progress.done[q.id] || {}).took || {});
                      if (!done) ctx.toast(took.length ? `Done. ${took.map(([k, n]) => `${n} ${(catalogue.items.find((x) => x.id === k) || {}).n || k}`).join(', ')} taken off your counts.` : 'Marked as done.');
                      render();
                    },
                  },
                  icon('check', 16),
                  done ? 'Done. Undo' : 'Mark as done',
                ),
                points.length ? h('button', { type: 'button', class: 'btn on-paper', onclick: () => ctx.onShowOnMap(q) }, icon('pin', 16), 'Show on the map') : null,
              ),
            ),
            factsEl,
          ),
        ),
        h(
          'div',
          { class: 'quest-cols' },
          h(
            'div',
            { class: 'quest-col' },
            q.d ? h('section', { class: 'quest-sec' }, h('h2', null, 'From the journal'), h('p', { class: `journal${q.d.length > 320 ? ' long' : ''}` }, q.d)) : null,
            h(
              'section',
              { class: 'quest-sec' },
              h('h2', null, 'What to do'),
              h('ol', { class: 'steps' }, q.ob.map(step), q.end ? h('li', { class: 'step k-end' }, h('span', { class: 'step-no' }, String(q.ob.length + 1)), h('span', { class: 'step-verb' }, 'Return'), h('div', { class: 'step-text' }, h('p', null, q.end))) : null),
            ),
          ),
          h(
            'div',
            { class: 'quest-col' },
            q.rw.length ? h('section', { class: 'quest-sec' }, h('h2', null, 'Reward'), refs(q.rw)) : null,
            q.gv && q.gv.length ? h('section', { class: 'quest-sec' }, h('h2', null, 'Handed to you when you accept'), refs(q.gv)) : null,
            prev.length ? h('section', { class: 'quest-sec' }, h('h2', null, 'Comes after'), linkList(prev)) : null,
            nextStory.length ? h('section', { class: 'quest-sec' }, h('h2', null, 'Opens'), linkList(nextStory)) : null,
            nextRepeat.length ? h('section', { class: 'quest-sec' }, h('h2', null, `Opens ${plural(nextRepeat.length, 'quest that repeats', 'quests that repeat')}`), linkList(nextRepeat)) : null,
          ),
        ),
        h(
          'section',
          { class: 'quest-sec quest-map' },
          h('h2', null, 'On the map'),
          points.length
            ? ctx
                .maps()
                .filter((map) => points.some((p) => p.mapId === map.id))
                .map((map, n) => {
                  const spots = points.filter((p) => p.mapId === map.id);
                  return [h('p', { class: 'muted quest-map-lead' }, `${map.name}: ${spots.length === 1 ? 'one marker' : `${spots.length} markers`}.${n ? '' : ' The numbers on the map are the numbers below.'}`), miniMap(map, spots, lit, pick), h('ol', { class: 'quest-spots' }, spots.map(spot))];
                })
            : h('p', { class: 'muted' }, 'Nobody has marked where this is yet. A marker can hold screenshots, clips and a note for each place the quest sends you.'),
          ctx.canEdit()
            ? h('button', { type: 'button', class: 'btn', onclick: () => ctx.onAddMarker(q) }, icon('plus', 16), points.length ? 'Add another marker' : 'Add a marker for this quest')
            : h('p', { class: 'muted' }, 'Sign in on the map to add markers.'),
        ),
        h('p', { class: 'muted page-foot' }, 'Read from the game files. The reward, what is handed over at the start and which quest opens which come from fields without a name in the files, so treat them as likely, not certain.'),
      ),
    );
    sync();
  };
  render();
  return q;
}

// For the forms on the map: every quest, grouped by who gives it.
export function questOptions() {
  const groups = new Map();
  for (const q of catalogue.quests) {
    if (!groups.has(q.npc)) groups.set(q.npc, []);
    groups.get(q.npc).push(q);
  }
  return [...groups].map(([npc, list]) => ({ npc, list: list.map((q) => ({ id: q.id, name: q.k === 'story' ? q.n : `${q.n} (${KIND_NAME[q.k].toLowerCase()})` })) }));
}
