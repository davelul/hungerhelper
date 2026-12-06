// The Schemas section: every cosmetic Schema in the game files and the best place to look for it.
// A Schema is a cosmetic recipe. Bring one out of a raid and discover it in the Chateau, and its look joins the Appearance menu.
import { h, setKids, icon, chance } from './dom.js';
import { catalogue, itemIcon, itemLink, usesOf, vendorHref } from './items.js';

// What was typed and picked stays while you look at a Schema and come back.
let filter = '';
let rarity = null;

const plural = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
// "Basilisk – Rapier" is the look Basilisk for the Rapier.
const parts = (item) => {
  const at = item.n.lastIndexOf(' – ');
  return at < 0 ? { look: item.n, gear: '' } : { look: item.n.slice(0, at), gear: item.n.slice(at + 3) };
};

// Where each Schema comes from, the surest way first.
const GROUPS = [
  ['spot', 'Loose loot spots', 'Each of these lies in the open at a spot of its own, read from the level files of the game. The figure is the chance that the Schema is what lies there when the spot has loot. Click the place to see the spot on the map.'],
  ['shop', 'Sold by a vendor', 'The figure is the Schema’s share of the vendor’s stock list: the higher it is, the more often it is on the shelf.'],
  ['quest', 'Quest rewards', 'Handed over when the quest is done.'],
  ['world', 'Anywhere, very rarely', 'These have no spot of their own. Almost every container and enemy can give one, at a chance so small that hunting a single one is not realistic: the best source is shown.'],
  ['none', 'No source in the game files', 'Nothing that was read gives these. The game says Schemas also come from progressing your Living, which the files do not spell out.'],
];

// ctx: { drops(item) -> [{ cat, chance }], formatChance(n), typeIcon(cat), dateText }
export function renderSchemasPage(root, ctx) {
  const rows = catalogue.items
    .filter((item) => item.t === 'Schema')
    .map((item) => {
      const u = usesOf(item);
      const drops = ctx.drops(item);
      const spot = drops.find((d) => d.cat.loose);
      const vendor = [...u.vendors].sort((a, b) => (b.share || 0) - (a.share || 0))[0] || null;
      const quest = u.questReward[0] || null;
      const kind = spot ? 'spot' : vendor ? 'shop' : quest ? 'quest' : drops.length ? 'world' : 'none';
      return { item, ...parts(item), kind, spot, vendor, quest, best: drops[0] || null, text: `${item.n} ${catalogue.rarities[item.r] || ''} ${spot && ctx.spotsOf ? ctx.spotsOf(spot.cat).map((s) => `${s.map} ${s.place}`).join(' ') : ''}`.toLowerCase() };
    });
  const body = h('div', { class: 'schema-body' });
  const chips = h('div', { class: 'scope', role: 'group', 'aria-label': 'Rarity' });

  // What stands at the right of a row: the source and how good it is.
  const source = (r) => {
    if (r.kind === 'spot') {
      const at = ctx.spotsOf ? ctx.spotsOf(r.spot.cat) : [];
      const first = at[0];
      return [
        h(
          'span',
          { class: 'schema-src' },
          first ? h('a', { class: 'quest-link', href: first.href, title: 'Show the spot on the map' }, first.map) : h('a', { class: 'quest-link', href: `#/type/${encodeURIComponent(r.spot.cat.id)}` }, 'Its own spot'),
          first ? h('small', null, at.length > 1 ? `${first.place} and ${at.length - 1} more` : first.place) : h('small', null, 'not on a map'),
        ),
        chance(ctx.formatChance(r.spot.chance), r.spot.chance),
      ];
    }
    if (r.kind === 'shop') return [h('span', { class: 'schema-src' }, h('a', { class: 'quest-link', href: vendorHref(r.vendor.v) }, r.vendor.v.n), r.vendor.v.at ? h('small', null, r.vendor.v.at) : null), r.vendor.share === null ? null : chance(ctx.formatChance(r.vendor.share), r.vendor.share)];
    if (r.kind === 'quest') return [h('span', { class: 'schema-src' }, h('a', { class: 'quest-link', href: `#/quest/${encodeURIComponent(r.quest.q.id)}` }, r.quest.q.n), h('small', null, r.quest.q.npc))];
    if (r.kind === 'world') return [h('span', { class: 'schema-src' }, h('a', { class: 'quest-link', href: `#/type/${encodeURIComponent(r.best.cat.id)}` }, r.best.cat.name)), chance(ctx.formatChance(r.best.chance), r.best.chance)];
    return [h('span', { class: 'schema-src muted' }, 'Not known')];
  };
  const row = (r) =>
    h(
      'li',
      null,
      itemIcon(r.item),
      h('span', { class: 'drop-name' }, itemLink(r.item, r.look), h('small', null, [catalogue.rarities[r.item.r], r.gear ? `look for the ${r.gear}` : null].filter(Boolean).join(' · '))),
      source(r),
    );

  const render = () => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = rows.filter((r) => (rarity === null || r.item.r === rarity) && words.every((w) => r.text.includes(w)));
    setKids(
      chips,
      [null, ...new Set(rows.map((r) => r.item.r))].sort((a, b) => (a ?? -1) - (b ?? -1)).map((r) =>
        h(
          'button',
          {
            type: 'button',
            class: `key-chip${rarity === r ? ' active' : ''}`,
            'aria-pressed': String(rarity === r),
            onclick: () => {
              rarity = r;
              render();
            },
          },
          r === null ? 'All' : catalogue.rarities[r],
          h('small', null, String(r === null ? rows.length : rows.filter((x) => x.item.r === r).length)),
        ),
      ),
    );
    setKids(
      body,
      shown.length
        ? GROUPS.map(([kind, title, note]) => {
            const list = shown
              .filter((r) => r.kind === kind)
              .sort((a, b) => b.item.r - a.item.r || (kind === 'spot' ? b.spot.chance - a.spot.chance : 0) || a.item.n.localeCompare(b.item.n));
            if (!list.length) return null;
            return h('section', { class: 'page-block' }, h('h2', null, title, h('small', null, String(list.length))), h('div', { class: 'sub wide' }, h('p', { class: 'muted' }, note), h('ul', { class: 'drops schema-list' }, list.map(row))));
          })
        : h('p', { class: 'muted' }, 'No Schema matches.'),
    );
  };

  const input = h('input', {
    type: 'search',
    value: filter,
    placeholder: 'Search the Schemas, for example sabre or legendary…',
    'aria-label': 'Search the Schemas',
    autocomplete: 'off',
    spellcheck: false,
    oninput: () => {
      filter = input.value;
      render();
    },
  });
  const count = (kind) => rows.filter((r) => r.kind === kind).length;
  const facts = [
    ['Loose loot spots', String(count('spot')), 'Schemas with a place of their own'],
    ['Vendors', String(count('shop')), 'Schemas for sale'],
    ['Quests', String(count('quest')), 'Schemas as a reward'],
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
              h('p', { class: 'page-kind' }, h('span', null, plural(rows.length, 'Schema', 'Schemas')), h('span', null, 'Cosmetics')),
              h('h1', null, 'Schemas'),
              h('p', { class: 'page-desc' }, 'A Schema is the pattern of a look. Carry it out of a raid, discover it in the Chateau, and the look is yours to make in the Appearance menu.'),
            ),
          ),
          h('dl', { class: 'hero-facts' }, facts.map(([label, value, hint]) => h('div', { class: 'fact' }, h('dt', null, label), h('dd', null, value), h('small', null, hint)))),
        ),
      ),
      h('div', { class: 'quest-tools schema-tools' }, h('div', { class: 'page-search quest-find' }, icon('search', 16), input), chips),
      body,
      h('p', { class: 'muted page-foot' }, `Read from the game files${ctx.dateText ? `, ${ctx.dateText}` : ''}. Open a Schema for every source it has, the look it unlocks and what the look costs to make.`),
    ),
  );
  render();
}
