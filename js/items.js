// Item catalogue read from the game files (data/items.json): icons, hover cards and a page for each item.
import { h, setKids, icon, chance } from './dom.js';

export const catalogue = { loaded: false, generated: '', rarities: [], items: [], recipes: [], skins: [], quests: [], questlines: [], cosmetics: [], vendors: [], nodes: [] };
const byId = new Map();
const byName = new Map();
const uses = [];
const RANKS = ['Apprentice', 'Journeyman', 'Expert', 'Artisan', 'Mastercrafter'];

const blank = () => ({ madeBy: [], usedIn: [], teaches: [], unlocks: [], unlockedBy: [], questNeed: [], questReward: [], cosmetics: [], cost: null, vendors: [], nodes: [] });
const use = (i) => (uses[i] ||= blank());
// What an item is made from, sold by, rewarded for and so on.
export const usesOf = (item) => uses[item.ix] || blank();

export async function loadItems() {
  const data = await fetch('data/items.json')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (!data) return false;
  Object.assign(catalogue, data, { loaded: true });
  data.items.forEach((item, i) => {
    item.ix = i;
    byId.set(item.id, item);
    const key = item.n.toLowerCase();
    if (!byName.has(key)) byName.set(key, item);
    // The game writes "Cook Recipe - Brioche"; set it with a proper dash and keep the old spelling findable.
    item.n = dash(item.n);
    if (!byName.has(item.n.toLowerCase())) byName.set(item.n.toLowerCase(), item);
  });
  for (const r of data.recipes) {
    use(r.o).madeBy.push(r);
    use(r.by).teaches.push(r);
    for (const [i, count] of r.in) use(i).usedIn.push({ r, count });
  }
  for (const [recipe, skin] of data.skins) {
    use(recipe).unlocks.push(skin);
    use(skin).unlockedBy.push(recipe);
  }
  for (const q of data.quests) {
    for (const [i, count] of q.rw) use(i).questReward.push({ q, count });
    // Only what a quest asks you to bring counts as a need, not what you pick up on the way.
    for (const s of q.ob) if (s.k === 'fetch' || s.k === 'deposit') for (const [i, count] of s.it || []) use(i).questNeed.push({ q, s, count });
  }
  for (const c of data.cosmetics) {
    for (const [i, count] of c.c) use(i).cosmetics.push({ c, count });
    if (c.o !== undefined) use(c.o).cost = c.c;
  }
  for (const v of data.vendors) for (const [i, w] of v.it) use(i).vendors.push({ v, share: v.w ? (w / v.w) * 100 : null });
  for (const [name, i] of data.nodes) use(i).nodes.push(name);
  return true;
}

// Finds an item by its id, or by the exact name someone typed.
export const itemOf = (key) => (key ? byId.get(key) || byName.get(String(key).toLowerCase()) || null : null);

export const itemsOfType = (type) => catalogue.items.filter((item) => item.t === type);

export function itemIcon(item, extra = '') {
  return h(
    'span',
    { class: `item-icon r${item ? item.r : 0}${item && item.i ? '' : ' none'}${extra ? ` ${extra}` : ''}` },
    item && item.i ? h('img', { src: `icons/${item.i}.webp`, alt: '', loading: 'lazy', decoding: 'async' }) : null,
  );
}

// A link to the item's page. Hovering it shows the item card.
export function itemLink(item, text) {
  if (!item) return text || '';
  return h('a', { class: 'item-link', href: `#/item/${encodeURIComponent(item.id)}`, 'data-item': item.id }, text || item.n);
}

export const vendorOf = (id) => catalogue.vendors.find((v) => v.id === id) || null;
export const vendorHref = (v) => `#/vendor/${encodeURIComponent(v.id)}`;
const share = (pct) => (pct === null ? '' : pct >= 10 ? `${pct.toFixed(0)}%` : pct >= 1 ? `${pct.toFixed(1)}%` : pct >= 0.1 ? `${pct.toFixed(2)}%` : '<0.1%');
const SHOP_NOTE = 'The figure is the ware\u2019s share of the weights in that shop\u2019s stock list, read from the game files: the higher it is, the more often the ware is on the shelf. How many wares a shop puts out at a time is not in the files, and no ware there asks for a reputation level.';
// "after Crossing The Threshold", as a link when the quest is known.
function shopOpens(v) {
  if (!v.after) return null;
  const q = catalogue.quests.find((x) => x.id === v.after);
  if (q) return ['opens after ', h('a', { class: 'quest-link', href: `#/quest/${encodeURIComponent(q.id)}` }, q.n)];
  const [npc, no] = v.after.split('-q');
  return `opens after quest ${Number(no)} of ${npc.charAt(0).toUpperCase()}${npc.slice(1)}, which is not in the game yet`;
}

const rarityName = (item) => catalogue.rarities[item.r] || '';
const kindLine = (item) => [rarityName(item), item.t].filter(Boolean).join(' · ');
const times = (n) => `${n.toLocaleString('en')}×`;

/* ------------------------------------------------------------ hover card */

let tip;
let tipFor = null;

function showTip(anchor) {
  const item = itemOf(anchor.dataset.item);
  if (!item) return;
  tipFor = anchor;
  tip ||= document.body.appendChild(h('div', { id: 'item-tip', role: 'tooltip', hidden: true }));
  setKids(
    tip,
    itemIcon(item, 'big'),
    h(
      'div',
      { class: 'tip-text' },
      h('strong', { class: `rarity-text r${item.r}` }, item.n),
      h('span', { class: 'tip-kind' }, kindLine(item)),
      item.d ? h('p', null, item.d) : null,
      item.v ? h('span', { class: 'tip-kind' }, `Base value ${item.v.toLocaleString('en')}`) : null,
      anchor.tagName === 'A' ? h('span', { class: 'tip-hint' }, 'Click for where to find it and what it is used for') : null,
    ),
  );
  tip.hidden = false;
  const a = anchor.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  const gap = 10;
  let left = a.right + gap;
  if (left + t.width > innerWidth - 8) left = a.left - t.width - gap;
  if (left < 8) left = Math.max(8, Math.min(a.left, innerWidth - t.width - 8));
  let top = a.top + a.height / 2 - t.height / 2;
  if (left <= a.right && left + t.width >= a.left) top = a.bottom + gap;
  top = Math.max(8, Math.min(top, innerHeight - t.height - 8));
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function hideTip() {
  tipFor = null;
  if (tip) tip.hidden = true;
}

export function initItemTips() {
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const anchor = e.target.closest ? e.target.closest('[data-item]') : null;
    if (anchor && anchor !== tipFor) showTip(anchor);
    else if (!anchor && tipFor) hideTip();
  });
  document.addEventListener('focusin', (e) => {
    const anchor = e.target.closest ? e.target.closest('[data-item]') : null;
    if (anchor) showTip(anchor);
  });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('scroll', hideTip, true);
  document.addEventListener('pointerdown', hideTip);
  window.addEventListener('hashchange', hideTip);
}

/* ------------------------------------------------------------- item page */

// One item with its picture, as a link.
function ref(i, count) {
  const item = catalogue.items[i];
  return h('span', { class: 'item-ref' }, itemIcon(item), count ? h('span', { class: 'qty' }, times(count)) : null, itemLink(item));
}

const skillLine = (r) => `${r.p.join(', ') || 'Any profession'} · skill ${r.l || 0} (${RANKS[Math.min(4, Math.floor((r.l || 0) / 75))]})`;

function recipeCard(r, self) {
  const product = catalogue.items[r.o];
  return h(
    'li',
    { class: 'card' },
    h('div', { class: 'card-head' }, itemIcon(product, 'mid'), h('div', null, h('div', { class: 'card-title' }, r.o === self ? product.n : itemLink(product)), h('div', { class: 'card-sub' }, skillLine(r)))),
    h(
      'div',
      { class: 'card-line' },
      h('span', { class: 'card-label' }, 'Needs'),
      h('span', { class: 'refs needs' }, r.in.length ? r.in.map(([i, c]) => (i === self ? h('span', { class: 'item-ref self' }, itemIcon(catalogue.items[i]), h('span', { class: 'qty' }, times(c)), h('span', null, catalogue.items[i].n)) : ref(i, c))) : 'Nothing listed in the game files'),
    ),
    r.by !== self ? h('div', { class: 'card-line' }, h('span', { class: 'card-label' }, 'Learned from'), h('span', { class: 'refs' }, h('span', { class: 'item-ref' }, itemIcon(catalogue.items[r.by]), itemLink(catalogue.items[r.by], catalogue.items[r.by].n.split(' \u2013 ')[0])))) : null,
  );
}

function section(title, note, ...kids) {
  const body = kids.flat(Infinity).filter(Boolean);
  if (!body.length) return null;
  return h('section', { class: 'page-block' }, h('h2', null, title), note ? h('p', { class: 'muted' }, note) : null, body);
}

// A list that shows the first rows and a button for the rest.
export function shortList(rows, limit, cls) {
  if (!rows.length) return null;
  const list = h('ul', { class: cls });
  let all = rows.length <= limit;
  const more = h('button', { type: 'button', class: 'link-btn' });
  const render = () => {
    setKids(list, all ? rows : rows.slice(0, limit));
    more.hidden = rows.length <= limit;
    more.textContent = all ? 'Show fewer' : `Show all ${rows.length}`;
  };
  more.addEventListener('click', () => {
    all = !all;
    render();
  });
  render();
  return [list, more];
}

export function pageSearch() {
  const results = h('div', { class: 'page-search-results', hidden: true });
  const input = h('input', {
    type: 'search',
    placeholder: 'Find another item…',
    'aria-label': 'Find another item',
    autocomplete: 'off',
    spellcheck: false,
    oninput: () => {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      const found = words.length ? searchItems(words, 8) : [];
      results.hidden = !words.length;
      setKids(results, found.length ? found.map((item) => h('a', { class: 'result', href: `#/item/${encodeURIComponent(item.id)}` }, itemIcon(item), h('span', { class: 'result-text' }, h('span', { class: 'result-title' }, item.n), h('span', { class: 'result-sub' }, kindLine(item))))) : h('p', { class: 'muted' }, 'No item with that name.'));
    },
    onkeydown: (e) => {
      const first = results.querySelector('a');
      if (e.key === 'Enter' && first) first.click();
    },
  });
  return h('div', { class: 'page-search' }, icon('search', 16), input, results);
}

// Items whose name holds every word, names that start with the query first. A word may also be the kind of thing,
// so "schema" lists the Schemas and "rare schema" the rare ones.
export function searchItems(words, limit) {
  const query = words.join(' ');
  const out = [];
  for (const item of catalogue.items) {
    const name = item.n.toLowerCase();
    if (words.every((w) => name.includes(w))) out.push({ item, rank: name === query ? 0 : name.startsWith(query) ? 1 : 2 });
    else {
      const kind = [item.t.toLowerCase(), `${item.t.toLowerCase()}s`];
      const rarity = (catalogue.rarities[item.r] || '').toLowerCase();
      if (words.some((w) => kind.includes(w)) && words.every((w) => name.includes(w) || kind.includes(w) || w === rarity)) out.push({ item, rank: 3 });
    }
  }
  out.sort((a, b) => a.rank - b.rank || (a.rank === 3 ? b.item.r - a.item.r : a.item.n.length - b.item.n.length) || a.item.n.localeCompare(b.item.n));
  return out.slice(0, limit).map((x) => x.item);
}

// The game writes names as "Maker - Thing"; set them with a proper dash.
const dash = (s) => String(s).replace(/ - /g, ' \u2013 ');
const questRef = (q) => [h('a', { class: 'quest-link', href: `#/quest/${encodeURIComponent(q.id)}` }, q.n), h('small', null, ` ${q.npc}${q.k === 'story' ? '' : `, ${q.k}`}`)];

// ctx: { drops(item), opens(item), keyPoints(item), typeIcon(cat), formatChance(n), dateText, onBack(), onShowOnMap(item), onPlan(item),
//        prices(item), savePrices(item, list), canEdit(), onSignIn(), onError(err) }
export function renderItemPage(root, id, ctx) {
  const item = itemOf(id);
  const back = h('button', { type: 'button', class: 'btn ghost back', onclick: ctx.onBack }, icon('back', 16), ctx.backLabel || 'Back to the map');
  const bar = () => h('header', { class: 'page-bar' }, h('div', { class: 'page-bar-inner' }, back, pageSearch()));
  if (!item) {
    setKids(root, bar(), h('div', { class: 'page-inner' }, h('p', { class: 'muted' }, catalogue.loaded ? 'There is no item with that name.' : 'The item list could not be loaded.')));
    return null;
  }
  const u = uses[item.ix] || blank();
  const drops = ctx.drops(item);
  const opens = ctx.opens(item);
  const keyPoints = ctx.keyPoints(item);

  // A type is a button: it opens the map with only that type shown.
  const typeGo = (cat, ...notes) => {
    const n = ctx.typePoints(cat);
    return h(
      'button',
      { type: 'button', class: n ? 'drop-go' : 'drop-go none', title: n ? `Show ${cat.name} on the map` : `No ${cat.name} is placed on a map yet`, onclick: () => ctx.onShowType(cat) },
      ctx.typeIcon(cat),
      h('span', { class: 'drop-name' }, h('span', { class: 'drop-title' }, cat.name), notes, n ? h('small', { class: 'placed' }, n === 1 ? '1 on the map' : `${n} on the map`) : null),
    );
  };
  const dropRows = drops.map(({ cat, chance: value, always }) => h('li', null, typeGo(cat, cat.enemy ? h('small', null, 'enemy') : null, always ? h('small', null, 'always') : null), chance(ctx.formatChance(value), value)));
  const find = section(
    'Where to find it',
    null,
    drops.length
      ? h(
          'div',
          { class: 'sub wide' },
          h('h3', null, drops.length === 1 ? 'Drops from 1 type' : `Drops from ${drops.length} types, best first`),
          h('p', { class: 'muted' }, 'Chance of at least one each time you open or loot it. The line under a figure shows its size on a square-root scale: the full line is 100%. Click a type to see it on the map.'),
          shortList(dropRows, 12, 'drops'),
        )
      : null,
    u.nodes.length ? h('div', { class: 'sub' }, h('h3', null, 'Gathered from'), h('p', null, [...new Set(u.nodes)].join(', '))) : null,
    u.madeBy.length ? h('div', { class: 'sub wide' }, h('h3', null, u.madeBy.length === 1 ? 'Crafted with this recipe' : 'Crafted with these recipes'), h('ul', { class: 'cards' }, u.madeBy.map((r) => recipeCard(r, item.ix)))) : null,
    u.vendors.length
      ? h(
          'div',
          { class: 'sub wide' },
          h('h3', null, 'In the shop of'),
          h('p', { class: 'muted' }, SHOP_NOTE),
          h(
            'ul',
            { class: 'drops shops' },
            [...u.vendors]
              .sort((a, b) => (b.share || 0) - (a.share || 0))
              .map(({ v, share: pct }) =>
                h(
                  'li',
                  null,
                  h('span', { class: 'seal', 'aria-hidden': 'true' }, v.n.slice(0, 1)),
                  h('span', { class: 'drop-name' }, h('a', { class: 'quest-link drop-title', href: vendorHref(v) }, v.n), v.role || v.at ? h('small', null, [v.role, v.at].filter(Boolean).join(' \u00b7 ')) : null, shopOpens(v) ? h('small', { class: 'shop-opens' }, shopOpens(v)) : null),
                  pct === null ? null : chance(share(pct), pct),
                ),
              ),
          ),
        )
      : null,
    u.questReward.length
      ? h('div', { class: 'sub' }, h('h3', null, 'Quest reward'), h('ul', { class: 'plain' }, u.questReward.map(({ q, count }) => h('li', null, `${times(count)} from `, questRef(q)))))
      : null,
    u.unlockedBy.length ? h('div', { class: 'sub' }, h('h3', null, 'Unlocked by'), h('div', { class: 'refs' }, u.unlockedBy.map((i) => ref(i)))) : null,
    u.cost ? h('div', { class: 'sub' }, h('h3', null, 'Costs'), h('div', { class: 'refs' }, u.cost.map(([i, c]) => ref(i, c)))) : null,
  );

  const cosRows = u.cosmetics.map(({ c, count }) => h('li', null, `${times(count)} for `, c.o !== undefined ? itemLink(catalogue.items[c.o], dash(c.n)) : h('strong', null, dash(c.n)), h('small', null, ` ${c.k}`)));
  const used = section(
    'What it is used for',
    null,
    u.usedIn.length
      ? h('div', { class: 'sub wide' }, h('h3', null, u.usedIn.length === 1 ? 'Ingredient in 1 recipe' : `Ingredient in ${u.usedIn.length} recipes`), h('ul', { class: 'cards' }, u.usedIn.map(({ r }) => recipeCard(r, item.ix))))
      : null,
    u.teaches.length ? h('div', { class: 'sub wide' }, h('h3', null, 'Teaches how to craft'), h('ul', { class: 'cards' }, u.teaches.map((r) => recipeCard(r, item.ix)))) : null,
    u.unlocks.length ? h('div', { class: 'sub' }, h('h3', null, 'Unlocks'), h('div', { class: 'refs' }, u.unlocks.map((i) => ref(i)))) : null,
    u.questNeed.length
      ? h('div', { class: 'sub' }, h('h3', null, u.questNeed.length === 1 ? 'Needed in 1 quest step' : `Needed in ${u.questNeed.length} quest steps`), h('ul', { class: 'plain' }, u.questNeed.map(({ q, count }) => h('li', null, `${times(count)} for `, questRef(q)))))
      : null,
    opens.length || keyPoints
      ? h(
          'div',
          { class: 'sub' },
          h('h3', null, 'Opens'),
          opens.length ? h('ul', { class: 'drops' }, opens.map((cat) => h('li', null, typeGo(cat)))) : null,
          keyPoints ? h('p', { class: 'muted' }, keyPoints === 1 ? '1 point on the map is marked as costing this key.' : `${keyPoints} points on the map are marked as costing this key.`) : null,
        )
      : null,
    cosRows.length ? h('div', { class: 'sub' }, h('h3', null, cosRows.length === 1 ? 'Material for 1 cosmetic' : `Material for ${cosRows.length} cosmetics`), shortList(cosRows, 8, 'plain')) : null,
  );

  // The three figures beside the name: the best place to look, how much it is used, what it is worth.
  const heroFacts = [];
  if (drops.length) heroFacts.push({ label: 'Best source', value: ctx.formatChance(drops[0].chance), hint: `${drops[0].cat.name}${drops.length > 1 ? `, and ${drops.length - 1} more` : ''}` });
  else if (u.madeBy.length) heroFacts.push({ label: 'Source', value: 'Crafted', hint: u.madeBy[0].p.join(', ') || 'any profession' });
  else if (u.vendors.length) heroFacts.push({ label: 'Source', value: 'Shop', hint: u.vendors[0].v.n });
  const useCount = u.usedIn.length + u.questNeed.length + u.cosmetics.length;
  if (useCount) heroFacts.push({ label: 'Used in', value: String(useCount), hint: [u.usedIn.length ? `${u.usedIn.length} ${u.usedIn.length === 1 ? 'recipe' : 'recipes'}` : null, u.questNeed.length ? `${u.questNeed.length} quest ${u.questNeed.length === 1 ? 'step' : 'steps'}` : null, u.cosmetics.length ? `${u.cosmetics.length} ${u.cosmetics.length === 1 ? 'cosmetic' : 'cosmetics'}` : null].filter(Boolean).join(', ') });
  const paid = [...ctx.prices(item)].sort((a, b) => b.price - a.price)[0];
  if (paid) heroFacts.push({ label: 'Best buyer', value: paid.price.toLocaleString('en'), hint: `${(vendorOf(paid.vendor) || { n: paid.vendor }).n}${item.v ? `, base value ${item.v.toLocaleString('en')}` : ''}` });
  else if (item.v) heroFacts.push({ label: 'Base value', value: item.v.toLocaleString('en'), hint: 'before the trader\u2019s cut' });

  setKids(
    root,
    bar(),
    h(
      'div',
      { class: 'page-inner' },
      h(
        'div',
        { class: 'page-head' },
        // The name plate: the paper cartouche that names a point on the map, here with the item's figures beside it.
        h(
          'div',
          { class: 'page-plate' },
          h(
            'div',
            { class: 'plate-main' },
            itemIcon(item, 'huge'),
            h(
              'div',
              { class: 'page-titles' },
              h('p', { class: 'page-kind' }, h('span', { class: `rarity-text r${item.r}` }, rarityName(item)), item.t ? h('span', null, item.t) : null),
              h('h1', { class: item.n.length > 22 ? 'long' : item.n.length > 12 ? 'mid' : '' }, item.n),
              item.d ? h('p', { class: 'page-desc' }, item.d) : null,
            ),
            drops.length
              ? h(
                  'div',
                  { class: 'page-actions' },
                  h('button', { type: 'button', class: 'btn ink', onclick: () => ctx.onShowOnMap(item) }, icon('pin', 16), 'Show on the map'),
                  h('button', { type: 'button', class: 'btn on-paper', onclick: () => ctx.onPlan(item) }, icon('route', 16), 'Add to a route'),
                )
              : null,
          ),
          heroFacts.length ? h('dl', { class: 'hero-facts' }, heroFacts.map((f) => h('div', { class: 'fact' }, h('dt', null, f.label), h('dd', null, f.value), f.hint ? h('small', null, f.hint) : null))) : null,
        ),
      ),
      find,
      used,
      item.t === 'Money' ? null : h('section', { class: 'page-block' }, h('h2', null, 'Selling it'), priceSection(item, ctx)),
      !find && !used ? h('p', { class: 'muted' }, 'The game files list no source and no use for this item yet.') : null,
      !find && used ? h('p', { class: 'muted' }, 'The game files list no container, enemy or recipe that gives this item.') : null,
      find && !used ? h('p', { class: 'muted' }, 'The game files list no recipe, quest or lock that uses this item.') : null,
      h('p', { class: 'muted page-foot' }, `Read from the game files${ctx.dateText ? `, ${ctx.dateText}` : ''}. Skill levels, base values and quest rewards come from fields without a name in the files, so treat them as likely, not certain.`),
    ),
  );
  return item;
}

/* ------------------------------------------------------- what vendors pay */

const REPUTATION = ['Neutral', 'Friendly', 'Honoured', 'Revered', 'Exalted'];
const today = () => new Date().toISOString().slice(0, 10);
const shortDate = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
// The block on the item page that is in front, so a price a friend notes shows at once.
let priceBlock = null;
export function refreshPrices(itemId) {
  if (priceBlock && priceBlock.item.id === itemId && priceBlock.root.isConnected) priceBlock.render();
}

// The game files hold one base value for an item and no price per vendor, so the best buyer is what people were paid.
function priceSection(item, ctx) {
  const root = h('div', { class: 'sub wide prices' });
  let busy = false;
  const save = async (list) => {
    if (busy) return;
    busy = true;
    try {
      await ctx.savePrices(item, list);
    } catch (err) {
      ctx.onError(err);
    }
    busy = false;
    render();
  };
  const render = () => {
    const list = [...ctx.prices(item)].sort((a, b) => b.price - a.price || (b.at || '').localeCompare(a.at || ''));
    const best = list.length ? list[0].price : 0;
    const rows = list.map((p) => {
      const v = vendorOf(p.vendor);
      const name = v ? v.n : p.vendor;
      return h(
        'li',
        { class: p.price === best ? 'best' : '' },
        h('span', { class: 'seal', 'aria-hidden': 'true' }, name.replace(/^The /, '').slice(0, 1)),
        h('span', { class: 'drop-name' }, v ? h('a', { class: 'quest-link drop-title', href: vendorHref(v) }, name) : h('span', { class: 'drop-title' }, name), h('small', null, [v && v.at, p.rep ? `at ${p.rep}` : null, shortDate(p.at)].filter(Boolean).join(' \u00b7 '))),
        h('span', { class: 'price' }, h('strong', null, p.price.toLocaleString('en')), item.v ? h('small', null, `${Math.round((p.price / item.v) * 100)}% of base`) : null),
        ctx.canEdit() ? h('button', { type: 'button', class: 'icon-btn price-del', 'aria-label': `Remove the price from ${name}`, title: 'Remove', onclick: () => save(ctx.prices(item).filter((x) => !(x.vendor === p.vendor && x.rep === p.rep && x.price === p.price))) }, icon('close', 14)) : null,
      );
    });
    const groups = [
      ['Outer Ramparts', catalogue.vendors.filter((v) => v.at === 'Outer Ramparts')],
      ['Cauldron', catalogue.vendors.filter((v) => v.at === 'Cauldron')],
      ['Elsewhere', catalogue.vendors.filter((v) => !v.at)],
    ];
    const vendor = h('select', { 'aria-label': 'Vendor', required: true }, h('option', { value: '' }, 'Vendor'), groups.map(([label, vs]) => (vs.length ? h('optgroup', { label }, [...vs].sort((a, b) => a.n.localeCompare(b.n)).map((v) => h('option', { value: v.id }, v.n))) : null)));
    const price = h('input', { type: 'number', min: 1, max: 9999999, step: 1, inputMode: 'numeric', placeholder: 'Paid', 'aria-label': 'What the vendor paid', required: true });
    const rep = h('select', { 'aria-label': 'Your reputation with the vendor' }, h('option', { value: '' }, 'Reputation'), REPUTATION.map((r) => h('option', { value: r }, r)));
    const form = ctx.canEdit()
      ? h(
          'form',
          {
            class: 'price-form',
            onsubmit: (e) => {
              e.preventDefault();
              const n = Math.round(Number(price.value));
              if (!vendor.value || !(n > 0)) return;
              // One figure for each vendor at each reputation: a new one replaces the old.
              save([...ctx.prices(item).filter((x) => !(x.vendor === vendor.value && x.rep === rep.value)), { vendor: vendor.value, price: n, rep: rep.value, at: today() }]);
            },
          },
          vendor,
          price,
          rep,
          h('button', { type: 'submit', class: 'btn' }, 'Note the sale'),
        )
      : h('p', { class: 'muted' }, h('button', { type: 'button', class: 'link-btn', onclick: ctx.onSignIn }, 'Sign in'), ' to note what a vendor paid you.');
    setKids(
      root,
      h('h3', null, list.length ? (list.length === 1 ? 'What 1 vendor paid' : `What vendors paid, highest first`) : 'What vendors paid'),
      h('p', { class: 'muted' }, `The game files hold ${item.v ? `one base value for this item, ${item.v.toLocaleString('en')},` : 'no value for this item'} and no price for each vendor, so the best buyer is found by noting what you were paid. Vendors of the Outer Ramparts and of the Cauldron are both in the list.`),
      rows.length ? h('ul', { class: 'drops price-list' }, rows) : h('p', { class: 'muted price-none' }, 'Nobody has noted a sale of this item yet.'),
      form,
    );
  };
  render();
  priceBlock = { item, root, render };
  return root;
}

/* ----------------------------------------------------------- vendor page */

// ctx: { onBack(), backLabel }
export function renderVendorPage(root, id, ctx) {
  const v = vendorOf(id);
  const back = h('button', { type: 'button', class: 'btn ghost back', onclick: ctx.onBack }, icon('back', 16), ctx.backLabel || 'Back');
  const bar = h('header', { class: 'page-bar' }, h('div', { class: 'page-bar-inner' }, back, pageSearch()));
  if (!v) {
    setKids(root, bar, h('div', { class: 'page-inner' }, h('p', { class: 'muted' }, 'There is no vendor with that name.')));
    return null;
  }
  const wares = v.it.map(([i, w]) => ({ item: catalogue.items[i], pct: v.w ? (w / v.w) * 100 : null })).sort((a, b) => (b.pct || 0) - (a.pct || 0) || a.item.n.localeCompare(b.item.n));
  const opens = shopOpens(v);
  const gives = catalogue.quests.filter((q) => q.npc === v.n && q.k === 'story').length;
  const facts = [
    ['Wares', String(wares.length), 'in the stock list'],
    ['Most common', share(wares[0].pct), wares[0].item.n],
    gives ? ['Quests', String(gives), 'story quests of their own'] : ['Rarest', share(wares[wares.length - 1].pct), wares[wares.length - 1].item.n],
  ];
  setKids(
    root,
    bar,
    h(
      'div',
      { class: 'page-inner' },
      h(
        'div',
        { class: 'page-head' },
        h(
          'div',
          { class: 'page-plate quest-plate' },
          h(
            'div',
            { class: 'plate-main' },
            h('span', { class: 'seal big', 'aria-hidden': 'true' }, v.n.replace(/^The /, '').slice(0, 1)),
            h('div', { class: 'page-titles' }, h('p', { class: 'page-kind' }, h('span', null, v.role || 'Vendor'), h('span', null, v.at ? `${v.at}, the Chateau` : 'The Chateau')), h('h1', { class: v.n.length > 22 ? 'long' : v.n.length > 12 ? 'mid' : '' }, v.n), opens ? h('p', { class: 'quest-locked' }, 'The shop ', opens) : null),
          ),
          h('dl', { class: 'hero-facts' }, facts.map(([label, value, hint]) => h('div', { class: 'fact' }, h('dt', null, label), h('dd', null, value), h('small', null, hint)))),
        ),
      ),
      h(
        'section',
        { class: 'page-block' },
        h('h2', null, 'What the shop can stock'),
        h('div', { class: 'sub wide' }, h('h3', null, `${wares.length} wares, most common first`), h('p', { class: 'muted' }, SHOP_NOTE), h('ul', { class: 'drops' }, wares.map(({ item, pct }) => h('li', null, itemIcon(item), h('span', { class: 'drop-name' }, itemLink(item), h('small', null, kindLine(item))), pct === null ? null : chance(share(pct), pct))))),
      ),
      h('p', { class: 'muted page-foot' }, 'Read from the game files. The weights have no name in the files, so treat the shares as likely, not certain. The game has five reputation levels (Neutral, Friendly, Honoured, Revered, Exalted), but the stock lists tie no ware to one.'),
    ),
  );
  return v;
}
