// Home: one search over everything the site knows, and the ways into its sections.
import { h, setKids, icon } from './dom.js';
import { catalogue, itemIcon, searchItems, vendorHref } from './items.js';
import { allQuests, missingCount } from './quests.js';

// What was typed stays while you look at a result and come back.
let query = '';
let input = null;
const FIRST = 6;

export function focusHomeSearch() {
  if (!input) return;
  input.focus();
  input.select();
}

const wordsOf = (text) => text.toLowerCase().split(/\s+/).filter(Boolean);
const plural = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const seal = (name) => h('span', { class: 'seal', 'aria-hidden': 'true' }, name.replace(/^The /, '').slice(0, 1));
const sectionMark = (name) => h('span', { class: 'seal section-seal', 'aria-hidden': 'true' }, icon(name, 15));
const QUEST_KIND = { story: 'Story quest', daily: 'Daily quest', weekly: 'Weekly quest', monthly: 'Monthly quest' };

// Names that are the query come first, then names that start with it, then the rest by length.
function ranked(list, nameOf, words) {
  const q = words.join(' ');
  const rank = (name) => (name === q ? 0 : name.startsWith(q) ? 1 : 2);
  return list
    .map((x) => ({ x, name: nameOf(x).toLowerCase() }))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.length - b.name.length || a.name.localeCompare(b.name))
    .map((e) => e.x);
}

// One result: a picture, a name, a line under it. A link, or a button when it acts on the map.
function hit({ href, onclick, mark, title, titleClass, sub, go }) {
  const kids = [mark, h('span', { class: 'hit-text' }, h('span', { class: `hit-title${titleClass ? ` ${titleClass}` : ''}` }, title), sub ? h('span', { class: 'hit-sub' }, sub) : null), icon(go || 'next', 15)];
  return href ? h('a', { class: 'hit', href }, kids) : h('button', { type: 'button', class: 'hit', onclick }, kids);
}

// ctx: { maps() -> [{ id, name, thumb, points }], types(words) -> [{ cat, n, kind }], points(words) -> [{ href, name, cat, where }],
//        typeIcon(cat), onShowType(cat), onRoute() }
export function renderHomePage(root, ctx) {
  const results = h('div', { class: 'home-results', hidden: true });
  const browse = h('div', { class: 'home-browse' });
  const clear = h('button', { type: 'button', class: 'home-clear', 'aria-label': 'Clear the search', hidden: true }, icon('close', 16));
  const open = new Set();

  // A group of results shows its first few; the rest come with one click.
  const group = (id, title, rows) => {
    if (!rows.length) return null;
    const all = open.has(id) || rows.length <= FIRST + 1;
    return h(
      'section',
      { class: 'hit-group' },
      h('h2', null, title, h('small', null, String(rows.length))),
      h('div', { class: 'hits' }, all ? rows : rows.slice(0, FIRST)),
      all
        ? null
        : h(
            'button',
            {
              type: 'button',
              class: 'link-btn',
              onclick: () => {
                open.add(id);
                renderResults();
              },
            },
            `Show all ${rows.length}`,
          ),
    );
  };

  const renderResults = () => {
    const words = wordsOf(query);
    results.hidden = !words.length;
    browse.hidden = Boolean(words.length);
    clear.hidden = !query;
    if (!words.length) {
      results.replaceChildren();
      return;
    }
    const has = (text) => words.every((w) => text.toLowerCase().includes(w));
    const items = searchItems(words, 400).map((item) =>
      hit({ href: `#/item/${encodeURIComponent(item.id)}`, mark: itemIcon(item), title: item.n, titleClass: `rarity-text r${item.r}`, sub: [catalogue.rarities[item.r], item.t].filter(Boolean).join(' · ') }),
    );
    const quests = ranked(
      allQuests().filter((q) => has(`${q.n} ${q.npc}`)),
      (q) => q.n,
      words,
    ).map((q) => hit({ href: `#/quest/${encodeURIComponent(q.id)}`, mark: seal(q.npc), title: q.n, sub: `${q.npc} · ${QUEST_KIND[q.k] || 'Quest'}` }));
    const vendors = ranked(
      catalogue.vendors.filter((v) => has(`${v.n} ${v.role || ''}`)),
      (v) => v.n,
      words,
    ).map((v) => hit({ href: vendorHref(v), mark: seal(v.n), title: v.n, sub: [v.role, plural(v.it.length, 'ware', 'wares')].filter(Boolean).join(' · ') }));
    const types = ctx.types(words).map(({ cat, n, kind }) =>
      // A type the game files know has a page of its own; the others open the map with only that type shown.
      hit({
        ...(ctx.typeHref(cat) ? { href: ctx.typeHref(cat) } : { onclick: () => ctx.onShowType(cat), go: 'pin' }),
        mark: ctx.typeIcon(cat),
        title: cat.name,
        sub: `${kind} · ${n ? `${n} on the map` : 'not placed on a map yet'}`,
      }),
    );
    const points = ctx.points(words).map((p) => hit({ href: p.href, mark: ctx.typeIcon(p.cat), title: p.name, sub: p.where, go: 'pin' }));
    // The sections themselves answer to their names, so "schema" leads to the Schemas page first.
    const sections = [
      { href: '#/schemas', mark: sectionMark('schema'), title: 'Schemas', sub: 'Section · every cosmetic Schema and where to hunt for it', words: 'schemas cosmetics skins appearance' },
      { href: '#/quests', mark: sectionMark('ledger'), title: 'Quests', sub: 'Section · what every quest asks for', words: 'quests' },
      { href: '#/items', mark: sectionMark('box'), title: 'Items', sub: 'Section · every item by category', words: 'items categories gear' },
    ]
      .filter((s) => words.every((w) => s.words.split(' ').some((x) => x.startsWith(w))))
      .map((s) => hit(s));
    const total = sections.length + items.length + quests.length + vendors.length + types.length + points.length;
    setKids(
      results,
      total
        ? [group('sections', 'Sections', sections), group('items', 'Items', items), group('quests', 'Quests', quests), group('vendors', 'Vendors', vendors), group('types', 'Containers and enemies', types), group('points', 'Points on the maps', points)]
        : h('p', { class: 'muted home-none' }, `Nothing is called “${query.trim()}”. Try one word, or the start of a name.`),
    );
  };

  input = h('input', {
    id: 'home-search',
    type: 'search',
    value: query,
    placeholder: 'Search items, quests, vendors…',
    'aria-label': 'Search the whole site',
    autocomplete: 'off',
    spellcheck: false,
    enterKeyHint: 'search',
    oninput: () => {
      query = input.value;
      open.clear();
      renderResults();
    },
    onkeydown: (e) => {
      if (e.key === 'Enter') {
        const first = results.querySelector('.hit');
        if (first) first.click();
      } else if (e.key === 'Escape' && input.value) {
        input.value = '';
        input.dispatchEvent(new Event('input'));
      }
    },
  });
  clear.addEventListener('click', () => {
    input.value = '';
    input.dispatchEvent(new Event('input'));
    input.focus();
  });

  const left = missingCount();
  const story = allQuests().filter((q) => q.k === 'story').length;
  const maps = ctx.maps();
  setKids(
    browse,
    h(
      'section',
      { class: 'home-block' },
      h('h2', null, 'Maps', maps.some((m) => m.points === null) ? null : h('small', null, plural(maps.reduce((n, m) => n + m.points, 0), 'point placed', 'points placed'))),
      h(
        'div',
        { class: 'map-tiles' },
        maps.map((m) =>
          h(
            'a',
            { class: 'map-tile', href: `#/${m.id}` },
            h('span', { class: 'map-thumb' }, m.thumb ? h('img', { src: m.thumb, alt: '', loading: 'lazy', decoding: 'async' }) : null),
            h('span', { class: 'map-tile-text' }, h('strong', null, m.name), h('small', null, m.points === null ? '' : m.points ? plural(m.points, 'point', 'points') : 'No points yet')),
          ),
        ),
      ),
    ),
    h(
      'section',
      { class: 'home-block' },
      h('h2', null, 'Sections'),
      h(
        'div',
        { class: 'home-cards' },
        h(
          'a',
          { class: 'home-card', href: '#/quests' },
          icon('ledger', 20),
          h('span', { class: 'home-card-text' }, h('strong', null, 'Quests'), h('span', null, 'What every quest asks for, what you still lack, and how the quests follow each other.')),
          h('span', { class: 'home-card-fig' }, h('b', null, left ? left.toLocaleString('en') : String(allQuests().length)), h('small', null, left ? (left === 1 ? 'item to find' : 'items to find') : `quests, ${story} of them story`)),
        ),
        h(
          'a',
          { class: 'home-card', href: '#/items' },
          icon('box', 20),
          h('span', { class: 'home-card-text' }, h('strong', null, 'Items'), h('span', null, 'Every item by category: weapons, materials, medicine, keys and the rest, with a search.')),
          h('span', { class: 'home-card-fig' }, h('b', null, catalogue.items.length.toLocaleString('en')), h('small', null, 'items in the game')),
        ),
        h(
          'a',
          { class: 'home-card', href: '#/schemas' },
          icon('schema', 20),
          h('span', { class: 'home-card-text' }, h('strong', null, 'Schemas'), h('span', null, 'Every cosmetic Schema, the look it unlocks and the best place to hunt for it.')),
          h('span', { class: 'home-card-fig' }, h('b', null, String(catalogue.items.filter((i) => i.t === 'Schema').length)), h('small', null, 'schemas in the game')),
        ),
        h(
          'button',
          { type: 'button', class: 'home-card', onclick: ctx.onRoute },
          icon('route', 20),
          h('span', { class: 'home-card-text' }, h('strong', null, 'Route planner'), h('span', null, 'Pick the items you are after and get the shortest way round the spots that can hold them.')),
          h('span', { class: 'home-card-fig' }, h('b', null, String(maps.length)), h('small', null, 'maps to plan on')),
        ),
      ),
    ),
    catalogue.vendors.length
      ? h(
          'section',
          { class: 'home-block' },
          h('h2', null, 'Vendors', h('small', null, `${catalogue.vendors.length} in the Chateau`)),
          h(
            'div',
            { class: 'vendor-list' },
            [...catalogue.vendors]
              .sort((a, b) => a.n.replace(/^The /, '').localeCompare(b.n.replace(/^The /, '')))
              .map((v) => h('a', { class: 'vendor', href: vendorHref(v) }, seal(v.n), h('span', { class: 'hit-text' }, h('span', { class: 'hit-title' }, v.n), h('span', { class: 'hit-sub' }, v.role || plural(v.it.length, 'ware', 'wares'))))),
          ),
        )
      : null,
  );

  setKids(
    root,
    h(
      'div',
      { class: 'page-inner home' },
      h(
        'header',
        { class: 'home-head' },
        h('p', { class: 'page-kind' }, h('span', null, 'Unofficial field atlas'), h('span', null, 'HUNGER')),
        h('h1', null, 'What are you ', h('em', null, 'looking for?')),
        h('div', { class: 'home-search' }, icon('search', 20), input, h('kbd', { title: 'Press / to search' }, '/'), clear),
        h(
          'p',
          { class: 'muted home-count' },
          catalogue.loaded
            ? `${plural(catalogue.items.length, 'item', 'items')}, ${plural(allQuests().length, 'quest', 'quests')}, ${plural(catalogue.vendors.length, 'vendor', 'vendors')} and every container and enemy in the game files.`
            : 'The item list could not be loaded, so only the maps can be searched.',
        ),
      ),
      results,
      browse,
    ),
  );
  renderResults();
  // A keyboard is at hand on a desktop; on a phone the field waits for a tap, so the keys do not cover the page.
  if (!window.matchMedia('(pointer: coarse)').matches) {
    requestAnimationFrame(() => {
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }
}
