// The Items section: every item of the game files, by category, with a search.
import { h, setKids, icon } from './dom.js';
import { catalogue, itemIcon } from './items.js';

// What was typed and picked stays while you look at an item and come back.
let filter = '';
let rarity = null;
let showAll = false;

const plural = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const slug = (type) => type.toLowerCase().replace(/[^a-z0-9]+/g, '-');

// The categories are the item types of the game, set in families. [type, name in the plural, a line about it]
const FAMILIES = [
  ['Gear', [['Weapon', 'Weapons', 'Blades, clubs and firearms'], ['Armour', 'Armour', 'Worn on the head, chest and legs'], ['Armour patch', 'Armour patches', 'Mend and strengthen armour'], ['Bag', 'Bags', 'Packs, pouches and cases'], ['Trinket', 'Trinkets', 'Small things that are worn'], ['Tool', 'Tools', 'For a trade or a task'], ['Ammo', 'Ammunition', 'Powder and shot']]],
  ['To eat, drink and heal', [['Medicine', 'Medicine', 'Bandages, ampoules and cures'], ['Food', 'Food', 'Raw and cooked'], ['Drink', 'Drink', 'Water, wine and spirits']]],
  ['To make things', [['Material', 'Materials', 'What the trades work with'], ['Herb', 'Herbs', 'Picked in the wild'], ['Spice', 'Spices', 'For the kitchen'], ['Mechanism', 'Mechanisms', 'Parts for a gunsmith'], ['Recipe', 'Recipes', 'Teach a trade something new'], ['Schema', 'Schemas', 'The pattern of a look']]],
  ['To sell, read and hand in', [['Money', 'Money', 'Coin'], ['Key', 'Keys', 'For doors and locked chests'], ['Trophy', 'Trophies', 'Cut from the dead'], ['Artwork', 'Artwork', 'Worth carrying out'], ['Note', 'Notes', 'For the Compendium'], ['Map', 'Maps', 'Charts of the raids'], ['Quest', 'Quest items', 'Asked for by somebody']]],
];
const NAMES = new Map(FAMILIES.flatMap(([, list]) => list.map(([type, name]) => [type, name])));
const typeOfSlug = (s) => [...NAMES.keys()].find((t) => slug(t) === s) || null;

// ctx: { type: the category in the address or null, dateText }
export function renderItemsPage(root, ctx) {
  const type = ctx.type ? typeOfSlug(ctx.type) : null;
  const all = catalogue.items;
  const count = new Map();
  for (const item of all) count.set(item.t, (count.get(item.t) || 0) + 1);
  // Types the list above does not know yet still get a card, so a new kind of item is never lost.
  const families = FAMILIES.map(([name, list]) => [name, list.filter(([t]) => count.has(t))]).filter(([, list]) => list.length);
  const stray = [...count.keys()].filter((t) => t && !NAMES.has(t));
  if (stray.length) families.push(['Other', stray.map((t) => [t, t, ''])]);

  const body = h('div', { class: 'items-body' });
  const chips = h('div', { class: 'scope', role: 'group', 'aria-label': 'Rarity' });
  // The picture of a category: its finest item that has one.
  const face = (t) => [...all].filter((i) => i.t === t && i.i).sort((a, b) => b.r - a.r || a.n.localeCompare(b.n))[0];

  const row = (item) =>
    h(
      'a',
      { class: 'item-row', href: `#/item/${encodeURIComponent(item.id)}`, 'data-item': item.id },
      itemIcon(item),
      h('span', { class: 'item-row-text' }, h('strong', null, item.n), h('small', null, [catalogue.rarities[item.r], type ? null : NAMES.get(item.t) || item.t].filter(Boolean).join(' · '))),
      item.v ? h('span', { class: 'item-row-worth', title: 'Base value in the game files' }, String(item.v)) : null,
    );

  const render = () => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    const inType = type ? all.filter((i) => i.t === type) : all;
    const pool = inType.filter((i) => words.every((w) => `${i.n} ${i.t} ${catalogue.rarities[i.r] || ''}`.toLowerCase().includes(w)));
    const listing = Boolean(type || words.length);
    chips.hidden = !listing;
    if (!listing) {
      setKids(
        body,
        families.map(([name, list]) =>
          h(
            'section',
            { class: 'page-block items-family' },
            h('h2', null, name, h('small', null, String(list.reduce((n, [t]) => n + count.get(t), 0)))),
            h(
              'div',
              { class: 'cat-cards' },
              list.map(([t, label, line]) =>
                h('a', { class: 'cat-card', href: `#/items/${slug(t)}` }, face(t) ? itemIcon(face(t)) : h('span', { class: 'item-icon none' }), h('span', { class: 'cat-card-text' }, h('strong', null, label), line ? h('small', null, line) : null), h('span', { class: 'cat-card-n' }, count.get(t).toLocaleString('en'))),
              ),
            ),
          ),
        ),
      );
      return;
    }
    const rarities = [...new Set(pool.map((i) => i.r))].sort((a, b) => a - b);
    if (rarity !== null && !rarities.includes(rarity)) rarity = null;
    setKids(
      chips,
      [null, ...rarities].map((r) =>
        h(
          'button',
          {
            type: 'button',
            class: `key-chip${rarity === r ? ' active' : ''}`,
            'aria-pressed': String(rarity === r),
            onclick: () => {
              rarity = r;
              showAll = false;
              render();
            },
          },
          r === null ? 'All' : catalogue.rarities[r],
          h('small', null, String(r === null ? pool.length : pool.filter((x) => x.r === r).length)),
        ),
      ),
    );
    const shown = pool.filter((i) => rarity === null || i.r === rarity).sort((a, b) => b.r - a.r || a.n.localeCompare(b.n));
    const limit = 150;
    const part = showAll ? shown : shown.slice(0, limit);
    setKids(
      body,
      h(
        'section',
        { class: 'page-block' },
        h('h2', null, type ? NAMES.get(type) || type : 'Every category', h('small', null, String(shown.length))),
        shown.length ? h('div', { class: 'item-rows' }, part.map(row)) : h('p', { class: 'muted' }, type ? `No ${(NAMES.get(type) || type).toLowerCase()} match.` : 'No item matches. Try one word, or the start of a name.'),
        shown.length > part.length
          ? h(
              'button',
              {
                type: 'button',
                class: 'link-btn items-more',
                onclick: () => {
                  showAll = true;
                  render();
                },
              },
              `Show all ${shown.length.toLocaleString('en')}`,
            )
          : null,
      ),
    );
  };

  const input = h('input', {
    id: 'items-search',
    type: 'search',
    value: filter,
    placeholder: type ? `Search the ${(NAMES.get(type) || type).toLowerCase()}…` : 'Search every item, for example bandage or legendary…',
    'aria-label': 'Search the items',
    autocomplete: 'off',
    spellcheck: false,
    oninput: () => {
      filter = input.value;
      showAll = false;
      render();
    },
    onkeydown: (e) => {
      if (e.key === 'Enter') {
        const first = body.querySelector('.item-row');
        if (first) first.click();
      } else if (e.key === 'Escape' && input.value) {
        input.value = '';
        input.dispatchEvent(new Event('input'));
      }
    },
  });

  const facts = [
    ['Items', all.length.toLocaleString('en'), 'in the game files'],
    ['Categories', String([...count.keys()].length), 'to browse'],
    ['Rarities', String(catalogue.rarities.length), `${(catalogue.rarities[0] || '').toLowerCase()} to ${(catalogue.rarities[catalogue.rarities.length - 1] || '').toLowerCase()}`],
  ];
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
              h('p', { class: 'page-kind' }, type ? h('span', null, h('a', { class: 'kind-back', href: '#/items' }, 'Items')) : h('span', null, plural(all.length, 'item', 'items')), h('span', null, type ? plural(count.get(type) || 0, 'item', 'items') : 'From the game files')),
              h('h1', null, type ? NAMES.get(type) || type : 'Items'),
              h('p', { class: 'page-desc' }, type ? 'Open an item to see where it is found, what it is made from and who asks for it.' : 'Everything you can carry in HUNGER. Search by name, or pick a category. Open an item to see where it is found, what it is made from and who asks for it.'),
            ),
          ),
          type ? null : h('dl', { class: 'hero-facts' }, facts.map(([label, value, hint]) => h('div', { class: 'fact' }, h('dt', null, label), h('dd', null, value), h('small', null, hint)))),
        ),
      ),
      h(
        'div',
        { class: 'quest-tools schema-tools items-tools' },
        type ? h('a', { class: 'btn ghost back items-back', href: '#/items' }, icon('back', 16), 'All categories') : null,
        h('div', { class: 'page-search quest-find' }, icon('search', 16), input),
        chips,
      ),
      body,
      h('p', { class: 'muted page-foot' }, `Read from the game files${ctx.dateText ? `, ${ctx.dateText}` : ''}. Names are the ones the game shows.`),
    ),
  );
  render();
  if (!window.matchMedia('(pointer: coarse)').matches) requestAnimationFrame(() => input.focus({ preventScroll: true }));
}

export const focusItemsSearch = () => {
  const el = document.getElementById('items-search');
  if (el) {
    el.focus();
    el.select();
  }
};
