/* global L */
// Route planner: picks the spots on the current map that can hold the items you need
// and orders them into a short walk.
import { $, h, setKids, icon } from './dom.js';
import { itemOf, itemIcon, itemLink, searchItems } from './items.js';

const saved = JSON.parse(localStorage.getItem('hh.route') || '{}');
export const route = {
  open: false,
  wanted: Array.isArray(saved.wanted) ? saved.wanted : [],
  // how many spots are picked for each item, and the lowest chance (per cent) a spot may have to be picked
  perItem: saved.perItem >= 1 && saved.perItem <= 20 ? Math.round(saved.perItem) : saved.perItem === 0 ? 10 : 3,
  minChance: saved.minChance >= 0 && saved.minChance <= 100 ? saved.minChance : 1,
  endAtExit: Boolean(saved.endAtExit),
  start: null,
  picking: false,
  plan: null,
};
let ctx;
let layer;

const save = () => localStorage.setItem('hh.route', JSON.stringify({ wanted: route.wanted, perItem: route.perItem, minChance: route.minChance, endAtExit: route.endAtExit }));
// A walk with more stops than this is of no use to anybody, and the search for its order would hold the page.
export const MAX_STOPS = 60;
const active = () => route.open && route.plan && route.plan.stops.length > 0;

// null when no route is shown, 0 for a point that is not on it, otherwise the label of the stop.
export function routeStep(id) {
  if (!active()) return null;
  return route.plan.labels.get(id) || 0;
}

// Which corner of its pin a stop's tag takes: the one farthest from the legs that meet there.
export function routeTagSide(id) {
  return (active() && route.plan.sides.get(id)) || 'ne';
}

function tagSides(nodes) {
  const corners = { ne: [1, -1], nw: [-1, -1], sw: [-1, 1], se: [1, 1] };
  const sides = new Map();
  nodes.forEach((p, n) => {
    const legs = [nodes[n - 1], nodes[n + 1]].filter(Boolean).map((q) => {
      const dx = q.px - p.px;
      const dy = q.py - p.py;
      const len = Math.hypot(dx, dy) || 1;
      return [dx / len, dy / len];
    });
    // Top right is the rule. A tag moves only when a leg leaves the pin within about 50 degrees of that corner.
    const near = (cx, cy) => Math.max(-1, ...legs.map(([dx, dy]) => (dx * cx + dy * cy) / Math.SQRT2));
    let best = 'ne';
    if (near(1, -1) > 0.64) {
      let bestScore = Infinity;
      for (const [side, [cx, cy]] of Object.entries(corners)) {
        const score = near(cx, cy);
        if (score < bestScore - 0.001) {
          bestScore = score;
          best = side;
        }
      }
    }
    if (p.id !== 'start') sides.set(p.id, best);
  });
  return sides;
}

export const routeShowsAllPins = () => active();

/* -------------------------------------------------------------- planning */

const dist = (a, b) => Math.hypot(a.px - b.px, a.py - b.py);

function pathLength(seq) {
  let total = 0;
  for (let i = 1; i < seq.length; i += 1) total += dist(seq[i - 1], seq[i]);
  return total;
}

// 2-opt on an open path. The first node stays when lockStart is set, the last when lockEnd is set.
function improve(seq, lockStart, lockEnd) {
  const lo = lockStart ? 1 : 0;
  const hi = seq.length - (lockEnd ? 2 : 1);
  let better = true;
  while (better) {
    better = false;
    for (let i = lo; i < hi; i += 1) {
      for (let j = i + 1; j <= hi; j += 1) {
        const before = (i > 0 ? dist(seq[i - 1], seq[i]) : 0) + (j < seq.length - 1 ? dist(seq[j], seq[j + 1]) : 0);
        const after = (i > 0 ? dist(seq[i - 1], seq[j]) : 0) + (j < seq.length - 1 ? dist(seq[i], seq[j + 1]) : 0);
        if (after < before - 1e-9) {
          let a = i;
          let b = j;
          while (a < b) {
            [seq[a], seq[b]] = [seq[b], seq[a]];
            a += 1;
            b -= 1;
          }
          better = true;
        }
      }
    }
  }
  return seq;
}

function nearestFirst(first, rest) {
  const seq = [first];
  const left = [...rest];
  while (left.length) {
    const last = seq[seq.length - 1];
    let best = 0;
    for (let i = 1; i < left.length; i += 1) if (dist(last, left[i]) < dist(last, left[best])) best = i;
    seq.push(left.splice(best, 1)[0]);
  }
  return seq;
}

// The exact shortest order for a handful of stops (every subset of stops, last stop).
function exact(stops, start, end) {
  const n = stops.length;
  const full = (1 << n) - 1;
  const cost = Array.from({ length: full + 1 }, () => new Float64Array(n).fill(Infinity));
  const from = Array.from({ length: full + 1 }, () => new Int8Array(n).fill(-1));
  for (let j = 0; j < n; j += 1) cost[1 << j][j] = start ? dist(start, stops[j]) : 0;
  for (let mask = 1; mask <= full; mask += 1) {
    for (let j = 0; j < n; j += 1) {
      const c = cost[mask][j];
      if (c === Infinity) continue;
      for (let k = 0; k < n; k += 1) {
        if (mask & (1 << k)) continue;
        const next = c + dist(stops[j], stops[k]);
        if (next < cost[mask | (1 << k)][k]) {
          cost[mask | (1 << k)][k] = next;
          from[mask | (1 << k)][k] = j;
        }
      }
    }
  }
  let last = 0;
  const total = (j) => cost[full][j] + (end ? dist(stops[j], end) : 0);
  for (let j = 1; j < n; j += 1) if (total(j) < total(last)) last = j;
  const seq = [];
  for (let mask = full, j = last; j >= 0; ) {
    seq.unshift(stops[j]);
    const prev = from[mask][j];
    mask &= ~(1 << j);
    j = prev;
  }
  return seq;
}

// Shortest order found for the stops, from an optional start to an optional end.
function order(stops, start, end) {
  if (!stops.length) return [];
  if (stops.length <= 12) return exact(stops, start, end);
  // Without a start, the walk begins at one of the outermost stops: trying every stop takes too long on a long list.
  let firsts = [null];
  if (!start) {
    const by = (f) => stops.reduce((a, b) => (f(b) < f(a) ? b : a));
    firsts = [...new Set([by((p) => p.px), by((p) => -p.px), by((p) => p.py), by((p) => -p.py), ...(end ? [by((p) => -dist(p, end))] : [])])];
  }
  let best = null;
  for (const first of firsts) {
    const seq = start ? nearestFirst(start, stops) : nearestFirst(first, stops.filter((s) => s !== first));
    if (end) seq.push(end);
    improve(seq, Boolean(start), Boolean(end));
    const length = pathLength(seq);
    if (!best || length < best.length) best = { seq: [...seq], length };
  }
  return best.seq.filter((n) => n !== start && n !== end);
}

// points: [{ id, px, py, m }]. chanceAt(m, item) is a percentage, 0 when the point cannot hold the item.
export function planRoute({ wanted, points, chanceAt, perItem, minChance = 0, start, exits }) {
  const chances = new Map(points.map((p) => [p.id, wanted.map((item) => chanceAt(p.m, item))]));
  const useful = (p) => chances.get(p.id).filter((c) => c > 0).length;
  const chosen = new Map();
  const items = wanted.map((item, i) => {
    const cands = points
      .filter((p) => chances.get(p.id)[i] > 0)
      .sort((a, b) => chances.get(b.id)[i] - chances.get(a.id)[i] || useful(b) - useful(a));
    // A spot under the chance asked for is not worth the walk.
    const best = cands.length ? chances.get(cands[0].id)[i] : 0;
    const picked = cands.filter((p) => chances.get(p.id)[i] >= minChance).slice(0, Math.max(1, perItem));
    for (const p of picked) chosen.set(p, [...(chosen.get(p) || []), i]);
    return { item, found: cands.length, best };
  });
  let stops = [...chosen.keys()];
  // Too many for one walk: the stops that give most stay.
  const cut = Math.max(0, stops.length - MAX_STOPS);
  if (cut) {
    const worth = (p) => chosen.get(p).reduce((sum, i) => sum + chances.get(p.id)[i], 0);
    stops = stops.sort((a, b) => worth(b) - worth(a)).slice(0, MAX_STOPS);
    for (const p of [...chosen.keys()]) if (!stops.includes(p)) chosen.delete(p);
  }
  const listed = (p, i) => chosen.get(p).includes(i) || chances.get(p.id)[i] >= 1;
  let end = null;
  let seq = [];
  if (stops.length) {
    if (exits.length) {
      let best = null;
      // on a long walk only the extractions nearest to its stops are tried
      const near = (exit) => Math.min(...stops.map((p) => dist(p, exit)));
      const tried = stops.length > 12 ? [...exits].sort((a, b) => near(a) - near(b)).slice(0, 4) : exits;
      for (const exit of tried) {
        const s = order(stops, start, exit);
        const length = pathLength([...(start ? [start] : []), ...s, exit]);
        if (!best || length < best.length) best = { s, length, exit };
      }
      seq = best.s;
      end = best.exit;
    } else {
      seq = order(stops, start, null);
    }
  }
  const labels = new Map(seq.map((p, n) => [p.id, String(n + 1)]));
  if (end && !labels.has(end.id)) labels.set(end.id, 'Exit');
  const sides = tagSides([...(start ? [start] : []), ...seq, ...(end ? [end] : [])]);
  for (const entry of items) {
    const i = wanted.indexOf(entry.item);
    let miss = 1;
    let count = 0;
    for (const p of seq) {
      const c = chances.get(p.id)[i];
      if (c > 0) miss *= 1 - Math.min(c, 100) / 100;
      if (listed(p, i)) count += 1;
    }
    entry.stops = count;
    entry.chance = (1 - miss) * 100;
  }
  return {
    stops: seq.map((p) => ({ ...p, items: wanted.map((item, i) => ({ item, chance: chances.get(p.id)[i], i })).filter((x) => listed(p, x.i)) })),
    end,
    items,
    labels,
    sides,
    cut,
  };
}

/* ------------------------------------------------------------------- map */

function draw() {
  const map = ctx.map();
  if (layer) layer.remove();
  layer = null;
  if (!route.open) return;
  layer = L.layerGroup().addTo(map);
  const at = (p) => ctx.toLatLng(p.x, p.y);
  if (route.start) {
    L.marker(at(route.start), { icon: L.divIcon({ className: 'route-start-wrap', html: h('div', { class: 'route-start' }, 'Start'), iconSize: [44, 22], iconAnchor: [22, 11] }), interactive: false, keyboard: false }).addTo(layer);
  }
  if (!active()) return;
  const line = [...(route.start ? [at(route.start)] : []), ...route.plan.stops.map((s) => at(s.m)), ...(route.plan.end ? [at(route.plan.end.m)] : [])];
  if (line.length > 1) {
    // An itinerary in red ink, the one colour the engraving does not use, on a pale casing.
    L.polyline(line, { color: '#f4eee0', weight: 6.5, opacity: 0.9, interactive: false, lineJoin: 'round', lineCap: 'round' }).addTo(layer);
    L.polyline(line, { color: '#a5281b', weight: 2.5, opacity: 1, interactive: false, lineJoin: 'round', lineCap: 'round' }).addTo(layer);
    for (let i = 0; i + 1 < line.length; i += 1) {
      const a = line[i];
      const b = line[i + 1];
      const deg = (Math.atan2(-(b.lat - a.lat), b.lng - a.lng) * 180) / Math.PI;
      const mid = L.latLng((a.lat + b.lat) / 2, (a.lng + b.lng) / 2);
      L.marker(mid, { icon: L.divIcon({ className: 'route-arrow-wrap', html: h('div', { class: 'route-arrow', style: { transform: `rotate(${deg.toFixed(1)}deg)` } }), iconSize: [20, 20], iconAnchor: [10, 10] }), interactive: false, keyboard: false }).addTo(layer);
    }
  }
}

/* ----------------------------------------------------------------- panel */

function recompute() {
  if (!route.open) {
    route.plan = null;
    return;
  }
  const size = ctx.mapSize();
  const wanted = route.wanted.map(itemOf).filter(Boolean);
  const here = ctx.markers().filter((m) => m.mapId === ctx.mapId());
  if (!wanted.length) route.picking = false;
  const node = (m) => ({ id: m.id, m, px: m.x * size.w, py: m.y * size.h });
  const start = route.start ? { id: 'start', px: route.start.x * size.w, py: route.start.y * size.h } : null;
  const exits = route.endAtExit ? here.filter((m) => ctx.isExit(m)).map(node) : [];
  route.plan = planRoute({ wanted, points: here.filter((m) => !ctx.isExit(m)).map(node), chanceAt: ctx.chanceAt, perItem: route.perItem, minChance: route.minChance, start, exits });
}

export function refreshRoute() {
  if (!ctx) return;
  recompute();
  render();
  draw();
  ctx.redrawPins();
}

function addItem(item) {
  if (!route.wanted.includes(item.id)) route.wanted.push(item.id);
  save();
  refreshRoute();
}

export function planFor(item) {
  if (!route.open) toggleRoute(true);
  addItem(item);
}

export function toggleRoute(open = !route.open) {
  route.open = open;
  route.picking = false;
  document.body.classList.toggle('route-open', open);
  $('#route-toggle').setAttribute('aria-pressed', String(open));
  refreshRoute();
}

// A click on the map sets the start while the planner waits for one.
export function routeMapClick(pos) {
  if (!route.open || !route.picking) return false;
  route.picking = false;
  route.start = pos;
  refreshRoute();
  return true;
}

function elsewhere(item) {
  const counts = new Map();
  for (const m of ctx.markers()) {
    if (m.mapId !== ctx.mapId() && ctx.chanceAt(m, item) > 0) counts.set(m.mapId, (counts.get(m.mapId) || 0) + 1);
  }
  return [...counts].map(([mapId, n]) => `${n} on ${ctx.mapName(mapId)}`).join(', ');
}

function itemLine(entry) {
  const { item } = entry;
  let text = null;
  if (!entry.stops && entry.found) {
    text = `The best spot on this map gives ${ctx.formatChance(entry.best)}, under the ${ctx.formatChance(route.minChance)} you ask for. Lower "At least" in the options to walk there.`;
  } else if (!entry.stops) {
    const types = ctx.dropsOf(item).slice(0, 3);
    const other = elsewhere(item);
    text = `No spot on this map yet.${other ? ` Placed spots: ${other}.` : ''}${types.length ? ` Look for ${types.map((t) => `${t.cat.name} (${ctx.formatChance(t.chance)})`).join(', ')}.` : ' The game files list no container or enemy that gives it.'}`;
  }
  return h(
    'li',
    { class: entry.stops ? '' : 'missing' },
    itemIcon(item),
    h('span', { class: 'route-item-text' }, itemLink(item), text ? h('small', null, text) : null),
    entry.stops
      ? [h('span', { class: 'route-item-stops', title: `${entry.stops} ${entry.stops === 1 ? 'stop' : 'stops'} on the route can give it` }, String(entry.stops)), h('span', { class: 'loot-chance', title: `Chance of at least one ${item.n} over the whole route` }, ctx.formatChance(entry.chance))]
      : null,
    h(
      'button',
      {
        type: 'button',
        class: 'icon-btn small',
        'aria-label': `Remove ${item.n}`,
        onclick: () => {
          route.wanted = route.wanted.filter((id) => id !== item.id);
          save();
          refreshRoute();
        },
      },
      icon('close', 14),
    ),
  );
}

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];

// The route in one sentence, on the same paper plate that names a point.
function itinerary(plan, stops) {
  const found = plan.items.filter((x) => x.stops);
  const all = found.reduce((p, x) => p * (Math.min(x.chance, 100) / 100), 1) * 100;
  const count = stops.length < NUMBERS.length ? NUMBERS[stops.length] : String(stops.length);
  return h(
    'div',
    { class: 'route-card' },
    h('p', { class: 'route-card-title' }, `${count} ${stops.length === 1 ? 'stop' : 'stops'}`, plan.end ? [', out by ', h('em', null, ctx.markerName(plan.end.m))] : null),
    h('p', { class: 'route-card-note' }, 'Straight lines between stops.', found.length > 1 ? [` ${found.length === plan.items.length ? (found.length === 2 ? 'Both' : `All ${found.length}`) : `${found.length} of ${plan.items.length}`} items in one run: `, h('strong', null, ctx.formatChance(all))] : null),
  );
}

function render() {
  const box = $('#route');
  box.hidden = !route.open;
  if (!route.open) {
    box.replaceChildren();
    return;
  }
  const plan = route.plan;
  const suggestions = h('div', { class: 'route-suggest', hidden: true });
  const input = h('input', {
    type: 'search',
    placeholder: 'Add an item, for example fresh egg',
    'aria-label': 'Add an item to the route',
    autocomplete: 'off',
    spellcheck: false,
    oninput: () => {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      const found = words.length ? searchItems(words, 30).filter((item) => !route.wanted.includes(item.id) && !/^(Recipe)$/.test(item.t)).slice(0, 7) : [];
      suggestions.hidden = !words.length;
      setKids(
        suggestions,
        found.length
          ? found.map((item) => h('button', { type: 'button', class: 'result', 'data-item': item.id, onclick: () => addItem(item) }, itemIcon(item), h('span', { class: 'result-text' }, h('span', { class: 'result-title' }, item.n), h('span', { class: 'result-sub' }, item.t))))
          : h('p', { class: 'muted' }, 'No item with that name.'),
      );
    },
    onkeydown: (e) => {
      const first = suggestions.querySelector('button');
      if (e.key === 'Enter' && first) first.click();
    },
  });
  // A number the reader sets: typed, or stepped with the two buttons.
  const number = (key, { min, max, step, label, unit }) => {
    const set = (value) => {
      const v = Math.min(max, Math.max(min, Math.round(value / step) * step));
      if (!Number.isFinite(v) || v === route[key]) return render();
      route[key] = Number(v.toFixed(2));
      save();
      route.optsOpen = true;
      refreshRoute();
    };
    return h(
      'div',
      { class: 'stepper' },
      h('button', { type: 'button', 'aria-label': `${label}: fewer`, disabled: route[key] <= min, onclick: () => set(route[key] - step) }, icon('minus', 14)),
      h('input', { type: 'number', inputmode: 'decimal', min, max, step, value: route[key], 'aria-label': label, 'data-route': key, onchange: (e) => set(Number(e.target.value)) }),
      unit ? h('span', { class: 'stepper-unit' }, unit) : null,
      h('button', { type: 'button', 'aria-label': `${label}: more`, disabled: route[key] >= max, onclick: () => set(route[key] + step) }, icon('plus', 14)),
    );
  };
  const hasExit = ctx.markers().some((m) => m.mapId === ctx.mapId() && ctx.isExit(m));
  const stops = plan ? plan.stops : [];

  setKids(
    box,
    h('div', { class: 'route-head' }, h('h2', null, 'Route planner'), h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close the route planner', onclick: () => toggleRoute(false) }, icon('close', 16))),
    route.wanted.length ? null : h('p', { class: 'muted' }, 'List what you need. The planner picks the best spots placed on this map and the shortest walk between them.'),
    h('div', { class: 'route-add' }, input, suggestions),
    plan && plan.items.length
      ? [h('div', { class: 'route-cols' }, h('span', null, 'Wanted'), plan.items.some((x) => x.stops) ? [h('span', null, 'Stops'), h('span', { title: 'Chance of at least one over the whole route' }, 'Chance')] : null), h('ul', { class: 'route-items' }, plan.items.map(itemLine))]
      : null,
    route.wanted.length
      ? [
          h(
            'details',
            {
              class: 'route-opts',
              open: route.optsOpen || !stops.length,
              ontoggle: (e) => {
                route.optsOpen = e.target.open;
              },
            },
            h('summary', null, h('span', null, 'Options'), h('small', null, [`${route.perItem} per item`, route.minChance > 0 ? `${ctx.formatChance(route.minChance)} or more` : null, route.start ? 'own start' : null, hasExit && route.endAtExit ? 'to extraction' : null].filter(Boolean).join(' \u00b7 ')), icon('down', 14)),
            h('div', { class: 'route-option' }, h('span', null, 'Spots per item'), number('perItem', { min: 1, max: 20, step: 1, label: 'Spots per item' })),
            h('div', { class: 'route-option' }, h('span', { title: 'Spawn chance of the spot times its loot chance. Spots under this are left out.' }, 'At least'), number('minChance', { min: 0, max: 100, step: 1, label: 'Lowest chance at a spot, per cent', unit: '%' })),
            h(
              'div',
              { class: 'route-option' },
              hasExit
                ? h(
                    'label',
                    { class: 'route-check' },
                    h('input', {
                      type: 'checkbox',
                      checked: route.endAtExit,
                      onchange: (e) => {
                        route.endAtExit = e.target.checked;
                        save();
                        refreshRoute();
                      },
                    }),
                    h('span', null, 'End at an extraction'),
                  )
                : h('span', null, route.picking ? 'Click the map' : route.start ? 'Start is set' : 'Start anywhere'),
              route.start || route.picking
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'link-btn',
                      onclick: () => {
                        route.start = null;
                        route.picking = false;
                        refreshRoute();
                      },
                    },
                    route.picking ? 'Cancel: click the map' : 'Clear my start',
                  )
                : h(
                    'button',
                    {
                      type: 'button',
                      class: 'link-btn',
                      onclick: () => {
                        route.picking = true;
                        render();
                      },
                    },
                    'Set my start',
                  ),
            ),
          ),
        ]
      : null,
    stops.length
      ? [
          itinerary(plan, stops),
          h(
            'ol',
            { class: 'route-stops' },
            stops.map((s, n) =>
              h(
                'li',
                null,
                h(
                  'button',
                  { type: 'button', class: 'result', onclick: () => ctx.select(s.id) },
                  h('span', { class: 'route-n' }, String(n + 1)),
                  ctx.typeIcon(ctx.categoryOf(s.m)),
                  h(
                    'span',
                    { class: 'result-text' },
                    h('span', { class: 'result-title' }, ctx.markerName(s.m)),
                    h('span', { class: 'result-sub' }, s.items.map((x) => `${x.item.n} ${ctx.formatChance(x.chance)}`).join(' \u00b7 ')),
                  ),
                ),
              ),
            ),
            plan.end
              ? h('li', null, h('button', { type: 'button', class: 'result', onclick: () => ctx.select(plan.end.id) }, h('span', { class: 'route-n exit' }, icon('flag', 12)), ctx.typeIcon(ctx.categoryOf(plan.end.m)), h('span', { class: 'result-text' }, h('span', { class: 'result-title' }, ctx.markerName(plan.end.m)))))
              : null,
          ),
          plan.cut ? h('p', { class: 'muted route-note' }, `The walk is kept to the ${MAX_STOPS} stops that give most: ${plan.cut} more were left out. Ask for fewer spots per item or a higher chance.`) : null,
          h('p', { class: 'muted route-note' }, 'Chance at a stop: spawn chance of the spot times its loot chance. Legs are drawn as the crow flies: walls and rivers are not counted.'),
        ]
      : null,
  );
}

export function initRoute(context) {
  ctx = context;
}
