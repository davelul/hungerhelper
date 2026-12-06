/* global L */
import { config } from './config.js';
import { createStore } from './store.js';
import './smooth-zoom.js';
import { $, h, setKids, icon, chance } from './dom.js';
import { route, initRoute, refreshRoute, routeStep, routeTagSide, routeShowsAllPins, routeMapClick, planFor, toggleRoute } from './route.js';
import { catalogue, loadItems, itemOf, itemIcon, itemLink, itemsOfType, initItemTips, renderItemPage, renderVendorPage, vendorOf, searchItems, pageSearch, shortList, refreshPrices } from './items.js';
import { initQuests, questOf, questOptions, renderQuestsPage, renderQuestPage, missingCount, onProgress, openOnQuests } from './quests.js';
import { renderHomePage, focusHomeSearch } from './home.js';
import { renderSchemasPage } from './schemas.js';
import { createSpotLayer } from './spots.js';
import { renderItemsPage, focusItemsSearch } from './itemlist.js';

/* -------------------------------------------------------------- helpers */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clone = (v) => JSON.parse(JSON.stringify(v));

function formatChance(n) {
  if (n >= 10) return `${Number(n.toFixed(1))}%`;
  if (n >= 0.1) return `${Number(n.toFixed(2))}%`;
  if (n >= 0.001) return `${Number(n.toPrecision(2))}%`;
  return n > 0 ? '<0.001%' : '0%';
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.append(s);
  });
}

function toast(message, kind = 'info') {
  const el = h('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3200);
}

function youTubeId(url) {
  try {
    const u = new URL(url);
    if (u.hostname === 'youtu.be') return u.pathname.slice(1, 12);
    if (/(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname)) {
      if (u.searchParams.get('v')) return u.searchParams.get('v').slice(0, 11);
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})/);
      if (m) return m[1];
    }
  } catch {
    /* not a URL */
  }
  return null;
}

/* ---------------------------------------------------------------- state */

const state = {
  maps: [],
  groups: [],
  categories: new Map(),
  aliases: new Map(),
  markers: new Map(),
  categoryLoot: {},
  mapId: null,
  hidden: new Set(JSON.parse(localStorage.getItem('hh.hidden') || '[]')),
  // whether the spots that lie inside a dungeon are drawn; they sit under the buildings of the sheet
  underground: localStorage.getItem('hh.under') !== '0',
  // 'auto': the finest points from afar and more close up; 'all': every point always
  detail: localStorage.getItem('hh.detail') === 'all' ? 'all' : 'auto',
  query: '',
  selectedId: null,
  edit: null,
  showAllTypes: false,
  // the section in front: 'home', 'map', 'quests', 'items', 'schemas', or 'item' for an item, a vendor or a type
  view: 'map',
  // true once the points have been read from the store
  loaded: false,
  // a type picked on an item page or on Home: only its points are shown until the legend is used again
  only: null,
  itemId: null,
  // the quests section: null, 'list' or the id of the quest that is open
  questPage: null,
  // the quest that the next new point will belong to
  questDraft: null,
};
const pageTitle = document.title;

let store;
let map;
let overlay;
let mapSize = { w: 1, h: 1 };
let mapBounds;
let draftPin = null;
const pins = new Map();
// The spots read from the level files are dots on a canvas (spots.js). One becomes a pin like the others when it is
// selected, when it is a stop of a route, or when the map is so close that only a few are in view.
let spotLayer = null;
let gameShown = [];
const SPOT_PINS = 70;

const drawer = $('#drawer');
// Ring colours, all in the same muted register so none shouts on the paper.
// Each group of the legend has its own, so a filter can be found again on the map.
// The ring of a pin says which family it belongs to: hues set far apart, and a second cue in the line itself.
const GROUP_COLORS = {
  Chests: '#e3b24a',
  'Dungeon and special': '#b99be0',
  Furniture: '#ece4d2',
  Military: '#6fa3e0',
  Medical: '#e08a5c',
  Profession: '#e08a5c',
  'Farm and wild': '#7cc276',
  Gathering: '#7cc276',
  'Corpses and graves': '#a39c90',
  'Unidentified containers': '#a39c90',
  Enemies: '#d2523d',
  'Enemy spawners': '#d2523d',
  'Loose loot': '#dd8fb6',
};
const GROUP_RINGS = { 'Enemy spawners': 'dashed', Military: 'double', 'Dungeon and special': 'double', 'Farm and wild': 'dashed', Gathering: 'dashed', 'Unidentified containers': 'dashed' };
const fallbackCategory = { id: 'unknown', name: 'Unknown', icon: '?', color: '#a59b8c', shape: 'round' };
const categoryOf = (m) => state.categories.get(m.categoryId) || fallbackCategory;
const markerName = (m) => m.title || categoryOf(m).name;
// Where on the sheet a point lies, to tell two points of the same type apart.
const areaOf = (m) => {
  const ns = m.y < 0.36 ? 'north' : m.y > 0.64 ? 'south' : '';
  const ew = m.x < 0.36 ? 'west' : m.x > 0.64 ? 'east' : '';
  return ns && ew ? `${ns}-${ew}` : ns || ew || 'centre';
};
const picture = (name, cls) => h('img', { class: cls || null, src: `icons/${name}.webp`, alt: '', decoding: 'async' });
// The round badge of a type: the game's picture when there is one, otherwise the emoji.
const typeIcon = (cat, size = '') =>
  h(
    'span',
    { class: `filter-icon ${cat.shape || 'round'}${cat.ring ? ` ring-${cat.ring}` : ''}${cat.size ? ` ${cat.size}` : ''}${size ? ` ${size}` : ''}${cat.img ? ' has-img' : ''}`, style: { '--c': cat.color } },
    cat.img ? h('span', { class: 'type-pic' }, picture(cat.img)) : cat.icon,
  );
const toLatLng = (x, y) => L.latLng(-y * mapSize.h, x * mapSize.w);
const fromLatLng = (ll) => ({
  x: clamp(ll.lng / mapSize.w, 0, 1),
  y: clamp(-ll.lat / mapSize.h, 0, 1),
});

/* ------------------------------------------------------------ game data */

// Loot tables read from the game files, see data/loot.json.
const game = { generated: '', rarities: [], items: [], tables: {}, always: {}, sources: {} };
const gameLootCache = new Map();
const gameItemsCache = new Map();
const noGameItems = { rows: [], text: '' };

// Chance of at least one of an item when a container holds between min and max items.
function perOpening(p, min, max) {
  let miss = 0;
  for (let n = min; n <= max; n += 1) miss += (1 - p) ** n;
  return (1 - miss / (max - min + 1)) * 100;
}

// One entry for each loot table a category uses.
function gameLoot(cat) {
  if (!cat || !cat.sources) return [];
  if (!gameLootCache.has(cat.id)) {
    const row = ([i], chance) => ({ item: game.items[i][0], rarity: game.items[i][1], kind: game.items[i][2], id: game.items[i][3], chance });
    gameLootCache.set(
      cat.id,
      cat.sources
        .filter((source) => game.sources[source])
        .map((source) => {
          const [table, min, max] = game.sources[source];
          return {
            table,
            min,
            max,
            rows: (game.tables[table] || []).map((e) => row(e, perOpening(e[1], min, max))),
            always: (game.always[table] || []).map((e) => row(e, e[1] * 100)),
          };
        }),
    );
  }
  return gameLootCache.get(cat.id);
}

// Every item a category can hold, best chance first, for search.
function gameItems(cat) {
  if (!cat || !cat.sources) return noGameItems;
  if (!gameItemsCache.has(cat.id)) {
    const best = new Map();
    for (const t of gameLoot(cat)) {
      for (const r of [...t.always, ...t.rows]) {
        if (!best.has(r.item) || best.get(r.item).chance < r.chance) best.set(r.item, r);
      }
    }
    const rows = [...best.values()]
      .sort((a, b) => b.chance - a.chance)
      .map((r) => ({ ...r, lower: r.item.toLowerCase() }));
    gameItemsCache.set(cat.id, { rows, text: rows.map((r) => r.lower).join('\n') });
  }
  return gameItemsCache.get(cat.id);
}

const gameDate = () =>
  game.generated ? new Date(`${game.generated}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/ /g, '\u00a0') : '';

// A spawn chance is one number, or [low, high] when a type has variants that differ.
const spawnOf = (m) => m.spawnChance ?? categoryOf(m).spawn ?? null;
const formatSpawn = (v) => (Array.isArray(v) ? `${formatChance(v[0]).slice(0, -1)}\u2013${formatChance(v[1])}` : formatChance(v));

// Types that were merged keep their old ids as aliases, so points saved under them still work.
function adopt(m) {
  const id = state.aliases.get(m.categoryId);
  if (id) m.categoryId = id;
  return m;
}

// A type can hold other types: a Loose loot point holds the kinds of loose loot found there, and its loot is theirs.
// "holds" names the flag of the types it can hold. The point keeps their ids in "enemies", the name the field had
// when only enemy spawns used it, so points saved back then still read.
const HOLDS = {
  loose: {
    field: 'What lies here',
    filter: 'Find a kind, for example table, sabre or schema',
    none: ['Nothing chosen yet. Loose loot differs from spot to spot: edit the point and pick what you found here to see its chances.', 'Nobody has noted what lies here yet. Loose loot differs from spot to spot.'],
    heading: (n) => (n === 1 ? 'What lies here' : 'What can lie here'),
    chance: 'Chance that something lies here (%)',
    name: 'For example On the table in the mill',
  },
};
const innerTypes = (cat) => (cat.holds ? [...state.categories.values()].filter((c) => c[cat.holds]) : []);
const innerOf = (m) => (categoryOf(m).holds ? (m.enemies || []).map((id) => state.categories.get(state.aliases.get(id) || id)).filter(Boolean) : []);
const shortName = (cat) => cat.short || cat.name;
const innerNames = (m) => innerOf(m).map(shortName).join(', ');

// Every item a point can give according to the game files: its own type, or the kinds it holds.
function markerGameItems(m) {
  const cat = categoryOf(m);
  if (!cat.holds) return gameItems(cat);
  const best = new Map();
  for (const inner of innerOf(m)) {
    for (const r of gameItems(inner).rows) if (!best.has(r.item) || best.get(r.item).chance < r.chance) best.set(r.item, r);
  }
  const rows = [...best.values()].sort((a, b) => b.chance - a.chance);
  return { rows, text: rows.map((r) => r.lower).join('\n') };
}

/* --------------------------------------------------------------- search */

const tokensOf = (query) => query.toLowerCase().split(/\s+/).filter(Boolean);

// A spot of the game files cannot be edited, but people can add pictures and notes to it. Those are saved as a
// point of their own that names the spot ("spot"), and shown as part of the spot instead of beside it.
const spotNotes = new Map(); // id of the saved note -> id of the spot it sits on
function spotFor(note) {
  const same = (s) => s && s.game && s.mapId === note.mapId && s.categoryId === note.categoryId;
  const named = state.markers.get(note.spot);
  if (same(named) && Math.abs(named.x - note.x) < 0.0008 && Math.abs(named.y - note.y) < 0.0008) return named;
  // A new reading of the game files numbers the spots anew: then the nearest spot of the same type takes the note.
  let best = null;
  let gap = 0.004;
  for (const s of state.markers.values()) {
    if (!same(s)) continue;
    const d = Math.hypot(s.x - note.x, s.y - note.y);
    if (d < gap) {
      gap = d;
      best = s;
    }
  }
  return best;
}
// Takes a saved point in. Returns the point it shows as: itself, or the game spot it is a note on.
function putMarker(m) {
  adopt(m);
  takeOut(m.id);
  if (m.spot) {
    const s = spotFor(m);
    if (s && !s.note) {
      s.note = m;
      s.notes = m.notes || '';
      s.media = m.media || [];
      spotNotes.set(m.id, s.id);
      pointsChanged();
      return s;
    }
  }
  // A note whose spot is gone from the game stays on the map as a point of its own.
  state.markers.set(m.id, m);
  pointsChanged();
  return m;
}
function takeOut(id) {
  const s = state.markers.get(spotNotes.get(id));
  if (s) {
    s.note = null;
    s.notes = '';
    s.media = [];
  }
  spotNotes.delete(id);
  state.markers.delete(id);
  pointsChanged();
}

// Returns null when the marker does not match, otherwise the loot rows that matched.
// Words the point does not explain itself (name, type, notes, key) must all be in one item name,
// so "gold bar" finds Gold Bar and not every point with some gold and some bar.
const gameMatches = { query: null, memo: new Map() };
function matchMarker(m, tokens) {
  if (!m.game || m.notes) return matchOne(m, tokens);
  // Game spots of one type in one place answer a search alike: work it out once.
  const query = tokens.join(' ');
  if (gameMatches.query !== query) {
    gameMatches.query = query;
    gameMatches.memo.clear();
  }
  const key = `${m.categoryId}|${(m.enemies || []).join()}|${m.keyItem || ''}|${m.place}`;
  if (!gameMatches.memo.has(key)) gameMatches.memo.set(key, matchOne(m, tokens));
  return gameMatches.memo.get(key);
}
function matchOne(m, tokens) {
  const cat = categoryOf(m);
  const own = m.loot || [];
  const shared = state.categoryLoot[m.categoryId] || [];
  const fromGame = markerGameItems(m);
  const meta = [m.title, m.notes, m.keyItem, cat.name, innerNames(m), m.place, questOf(m.quest) ? questOf(m.quest).n : ''].join('\n').toLowerCase();
  const rest = tokens.filter((t) => !meta.includes(t));
  if (rest.length) {
    const loot = `${own.map((l) => l.item).join('\n')}\n${shared.map((l) => l.item).join('\n')}`.toLowerCase();
    if (!rest.every((t) => loot.includes(t) || fromGame.text.includes(t))) return null;
  }
  const hit = (name) => (rest.length ? rest : tokens).every((t) => name.includes(t));
  const isHit = (l) => hit(l.item.toLowerCase());
  const hits = [
    ...own.filter(isHit),
    ...shared.filter(isHit).map((l) => ({ ...l, shared: true })),
    ...fromGame.rows.filter((r) => hit(r.lower)).map((r) => ({ item: r.item, chance: r.chance, shared: true })),
  ].sort((a, b) => (b.chance ?? -1) - (a.chance ?? -1));
  return rest.length && !hits.length ? null : hits;
}

// A point is of a type when it was placed as that type, or holds that type.
// An enemy is also "at" every spawner that can produce it.
const isOfType = (m, typeId) => m.categoryId === typeId || innerOf(m).some((c) => c.id === typeId) || Boolean(categoryOf(m).spawns && categoryOf(m).spawns.some(([id]) => id === typeId));
// Where a game spot lies, in the words of the game: the named place it is in.
const placeOf = (m) => (m.game && m.place ? m.place : '');
// The points of every type, worked out once: pages and searches ask for many types at a time, and there are thousands of points.
let typeIndex = null;
const pointsChanged = () => {
  typeIndex = null;
};
function typePoints(cat) {
  if (!typeIndex) {
    typeIndex = new Map();
    const known = new Set(state.maps.map((x) => x.id));
    for (const m of state.markers.values()) {
      if (!known.has(m.mapId)) continue;
      const own = categoryOf(m);
      const ids = new Set([m.categoryId, ...innerOf(m).map((c) => c.id), ...(own.spawns || []).map(([id]) => id)]);
      for (const id of ids) {
        if (!typeIndex.has(id)) typeIndex.set(id, []);
        typeIndex.get(id).push(m);
      }
    }
  }
  return typeIndex.get(cat.id) || [];
}

function visibleMarkers() {
  const tokens = tokensOf(state.query);
  const out = [];
  const all = routeShowsAllPins();
  for (const m of state.markers.values()) {
    if (m.mapId !== state.mapId) continue;
    if (all) {
      out.push(m);
      continue;
    }
    const editing = state.edit && state.edit.marker.id === m.id;
    if (!editing && m.id !== state.selectedId) {
      if (m.dungeon && !state.underground) continue;
      if (state.only && !isOfType(m, state.only)) continue;
      if (tokens.length) {
        if (!matchMarker(m, tokens)) continue;
      } else if (!state.only && state.hidden.has(m.categoryId)) continue;
    }
    out.push(m);
  }
  return out;
}

/* ------------------------------------------------------------------ map */

function initMap() {
  map = L.map('map', {
    crs: L.CRS.Simple,
    zoomSnap: 0,
    zoomDelta: 0.75,
    scrollWheelZoom: false,
    smoothWheelZoom: true,
    zoomControl: false,
    attributionControl: false,
    maxBoundsViscosity: 0.85,
    inertiaDeceleration: 2400,
    boxZoom: false,
  });

  // Any spot of the sheet may sit in the middle of the view at every zoom, the corners too. Leaflet's own limit keeps the
  // edges of the view inside the bounds, which pushed the map sideways after a zoom near an edge; here the limit is on
  // the centre of the view instead.
  map._limitCenter = (center) => (mapBounds ? L.latLng(clamp(center.lat, -mapSize.h, 0), clamp(center.lng, 0, mapSize.w)) : center);
  map.on('zoom', updatePinScale);
  map.on('resize', updateZoomLimits);
  map.on('zoomend resize', updatePanLimit);
  spotLayer = createSpotLayer(map, {
    size: () => mapSize,
    style: (m) => {
      const cat = innerOf(m).length === 1 ? innerOf(m)[0] : categoryOf(m);
      return { color: categoryOf(m).color, shape: cat.shape || 'round', noted: Boolean(m.note) };
    },
    label: (m) => h('span', null, pinLabel(m)),
  });
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const spotAt = (e) => (state.edit ? null : spotLayer.hit(e.containerPoint, coarse ? 18 : 0));
  map.on('click', (e) => {
    closeContextMenu();
    if (routeMapClick(fromLatLng(e.latlng))) return;
    document.body.classList.remove('sidebar-open');
    const spot = spotAt(e);
    if (spot) {
      spotLayer.clearHover();
      select(spot.id);
      return;
    }
    if (!state.edit && state.selectedId) closeDrawer();
  });
  map.on('movestart zoomstart', closeContextMenu);
  map.on('contextmenu', (e) => {
    const spot = spotAt(e);
    if (spot) onPinContextMenu(spot.id, e);
    else onContextMenu(e);
  });
  // Close up, the dots in view turn into pins; farther out they are dots again.
  map.on('moveend', () => {
    if (detailLevel() !== levelShown) syncPins();
    else if (gameShown.length) placePins();
  });

  $('#zoom-controls').addEventListener('click', (e) => {
    const action = e.target.closest('button')?.dataset.zoom;
    if (three) {
      if (action === 'fit') three.home();
      else if (action) three.zoom(action === 'in' ? 1 : -1);
      return;
    }
    if (action === 'in') map.zoomIn();
    else if (action === 'out') map.zoomOut();
    else if (action === 'fit') fitMap(true, true);
  });
  $('#mode-3d').addEventListener('click', toggle3d);
}

function updateZoomLimits() {
  if (!mapBounds) return;
  map.setMinZoom(-20);
  const fit = map.getBoundsZoom(mapBounds, false);
  map.setMinZoom(fit - 0.15);
  map.setMaxZoom(Math.max(fit + 2.5, 2));
}

// How far a drag can go: the sheet plus half a view on every side, which is the same limit as "the centre stays on the sheet".
function updatePanLimit() {
  if (!mapBounds || map.getZoom() === undefined) return;
  const size = map.getSize();
  const scale = map.getZoomScale(map.getZoom(), 0);
  const dx = size.x / 2 / scale;
  const dy = size.y / 2 / scale;
  map.options.maxBounds = L.latLngBounds([[-mapSize.h - dy, -dx], [dy, mapSize.w + dx]]);
}

// The map fills the stage edge to edge. On a wide screen it starts at the top edge, so the title of the sheet shows.
// The fit button shows the whole sheet instead.
function fitMap(animate, whole = false) {
  if (whole) {
    const pad = window.innerWidth <= 760 ? 6 : 22;
    map.fitBounds(mapBounds, { animate, duration: 0.3, padding: [pad, pad] });
    return;
  }
  // A touch closer on a phone, so the ragged edge of the sheet stays off the screen.
  const zoom = map.getBoundsZoom(mapBounds, true) + (window.innerWidth <= 760 ? 0.08 : 0);
  const size = map.getSize();
  const scale = map.getZoomScale(zoom, 0);
  const tall = mapSize.h * scale > size.y + 1;
  const center = tall && window.innerWidth > 760 ? L.latLng(-(size.y / 2 + 14) / scale, mapSize.w / 2) : mapBounds.getCenter();
  map.setView(center, zoom, { animate });
}

function updatePinScale() {
  const span = map.getMaxZoom() - map.getMinZoom() || 1;
  const t = (map.getZoom() - map.getMinZoom()) / span;
  const small = window.innerWidth <= 760 ? 0.94 : 1;
  $('#map').style.setProperty('--pin-scale', ((0.74 + clamp(t, 0, 1) * 0.56) * small).toFixed(3));
}

function showMap(id) {
  const def = state.maps.find((m) => m.id === id) || state.maps[0];
  const was3d = Boolean(three || threeJob) && def.id !== state.mapId;
  if (was3d) close3d();
  state.mapId = def.id;
  localStorage.setItem('hh.map', def.id);
  mapSize = { w: def.width, h: def.height };
  mapBounds = L.latLngBounds([[-def.height, 0], [0, def.width]]);

  if (overlay) overlay.remove();
  for (const pin of pins.values()) pin.remove();
  pins.clear();

  overlay = L.imageOverlay(def.image, mapBounds, { className: 'map-image', alt: `${def.name} map` }).addTo(map);
  updateZoomLimits();
  map.setMaxBounds(mapBounds.pad(1));
  // A map opens with the whole sheet in view.
  fitMap(false, true);
  updatePanLimit();
  syncNav();
  updatePinScale();

  renderMapTabs();
  renderFilters();
  renderResults();
  syncPins();
  renderHint();
  renderOnly();
  route.start = null;
  refreshRoute();
  sync3d();
  if (was3d) {
    if (sceneDef()) open3d();
    else toast(`${def.name} has no 3D map yet, so this is the flat one.`);
  }
}

// How likely a point is to give an item: its spawn chance times the best loot chance noted or read from the game.
function chanceAt(m, item) {
  const name = item.n.toLowerCase();
  let best = null;
  for (const l of [...(m.loot || []), ...(state.categoryLoot[m.categoryId] || [])]) {
    if (l.item.toLowerCase() === name) best = Math.max(best ?? 0, l.chance ?? 100);
  }
  const row = markerGameItems(m).rows.find((r) => r.id === item.id);
  if (row) best = Math.max(best ?? 0, row.chance);
  if (best === null) return 0;
  const spawn = spawnOf(m);
  const there = spawn === null ? 100 : Array.isArray(spawn) ? (spawn[0] + spawn[1]) / 2 : spawn;
  return (best * there) / 100;
}

function redrawPins() {
  for (const pin of pins.values()) pin.remove();
  pins.clear();
  syncPins();
}

function pinIcon(m) {
  const cat = categoryOf(m);
  const key = m.keyItem ? itemOf(m.keyItem) : null;
  // A locked door shows the key it needs as its picture.
  const inner = innerOf(m);
  // A point that holds one kind shows that kind.
  const img = cat.locked && key && key.i ? key.i : inner.length === 1 && inner[0].img ? inner[0].img : cat.img;
  const step = routeStep(m.id);
  const el = h(
    'div',
    { class: `pin ${cat.shape || 'round'}${cat.ring ? ` ring-${cat.ring}` : ''}${cat.size ? ` ${cat.size}` : ''}${(m.media && m.media.length) || (m.game && m.notes) ? ' has-media' : ''}${img ? ' has-img' : ''}${step === 0 ? ' off-route' : ''}`, style: { '--c': cat.color } },
    h('span', { class: 'pin-body' }, h('span', { class: 'pin-icon' }, img ? picture(img) : cat.icon)),
    !step && m.keyItem && img !== (key && key.i) ? h('span', { class: 'pin-key', 'aria-hidden': 'true' }, icon('key', 11)) : null,
    !step && inner.length > 1 ? h('span', { class: 'pin-count', 'aria-hidden': 'true' }, String(inner.length)) : null,
    step ? h('span', { class: `pin-step at-${routeTagSide(m.id)}` }, String(step), step === '1' && !route.start ? h('small', null, 'Start') : null) : null,
  );
  return L.divIcon({ className: 'pin-wrap', html: el, iconSize: [36, 36], iconAnchor: [18, 18] });
}

function pinLabel(m) {
  const parts = [m.game && innerOf(m).length === 1 ? shortName(innerOf(m)[0]) : markerName(m)];
  if (placeOf(m)) parts.push(placeOf(m));
  const spawn = spawnOf(m);
  if (spawn !== null) parts.push(formatSpawn(spawn));
  if (m.keyItem) parts.push(m.keyItem);
  if (innerOf(m).length && !(m.game && innerOf(m).length === 1)) parts.splice(1, 0, innerNames(m));
  if (questOf(m.quest)) parts.push(questOf(m.quest).n);
  return parts.join(' · ');
}

/* ------------------------------------------------- fewer points from afar */

// A sheet holds thousands of spots. From afar only the finest show; the rest come as the eye gets closer.
// 0: always there, 1: from the middle distance, 2: only close up.
const RARITY_WORTH = [1, 3, 10, 30, 100, 300];
let tiers = null;
function typeTiers() {
  if (tiers) return tiers;
  tiers = new Map();
  const count = new Map();
  let total = 0;
  for (const m of state.markers.values()) {
    if (!m.game) continue;
    count.set(m.categoryId, (count.get(m.categoryId) || 0) + 1);
    total += 1;
  }
  // What one visit is worth: the chance that it is there times the rarity of what it holds.
  const scored = [...count.keys()].map((id) => {
    const cat = state.categories.get(id) || {};
    const spawn = Array.isArray(cat.spawn) ? (cat.spawn[0] + cat.spawn[1]) / 2 : cat.spawn === undefined || cat.spawn === null ? 100 : cat.spawn;
    const worth = gameLoot(cat).reduce((sum, t) => sum + t.rows.reduce((n, r) => n + (r.chance / 100) * RARITY_WORTH[r.rarity], 0), 0);
    return { id, cat, score: (worth * spawn) / 100 };
  });
  scored.sort((a, b) => b.score - a.score);
  let seen = 0;
  for (const { id, cat } of scored) {
    // ways out, ways in, minibosses and one-of-a-kind finds always count; other spawners only close up
    const fixed = cat.spawner ? (/miniboss/i.test(cat.name) ? 0 : 2) : !cat.sources || count.get(id) <= 2 ? 0 : null;
    tiers.set(id, fixed !== null ? fixed : seen < total * 0.07 ? 0 : seen < total * 0.36 ? 1 : 2);
    if (fixed === null) seen += count.get(id);
  }
  return tiers;
}
const tierOf = (m) => (!m.game || m.note || (m.media && m.media.length) ? 0 : (typeTiers().get(m.categoryId) ?? 2));
// Everything shows, whatever the distance, when a search, a type filter or a route has already narrowed it down.
const detailOff = () => state.detail === 'all' || Boolean(state.only) || tokensOf(state.query).length > 0 || routeShowsAllPins();
// How much of the points the flat map shows now: 0, 1 or 2, by how much of the sheet is in view.
function detailLevel() {
  if (detailOff() || !map || !mapSize) return 2;
  const b = map.getBounds();
  const part = Math.min((b.getEast() - b.getWest()) / mapSize.w, (b.getNorth() - b.getSouth()) / mapSize.h);
  return part > 0.62 ? 0 : part > 0.27 ? 1 : 2;
}
let levelShown = 2;
let shownAll = 0;
function renderDetailNote() {
  const note = $('#detail-note');
  if (!note) return;
  const three3 = document.body.dataset.mode === '3d';
  note.textContent =
    state.detail === 'all'
      ? ''
      : three3
        ? 'The finest spots from afar, the rest as you come closer.'
        : levelShown === 2
          ? detailOff()
            ? ''
            : 'This close, every spot shows.'
          : `${gameShown.length.toLocaleString('en')} of ${shownAll.toLocaleString('en')} spots: zoom in for the rest.`;
}

function syncPins() {
  const shown = visibleMarkers();
  levelShown = detailLevel();
  const game = shown.filter((m) => m.game);
  shownAll = game.length;
  gameShown = levelShown === 2 ? game : game.filter((m) => m.id === state.selectedId || tierOf(m) <= levelShown);
  renderDetailNote();
  placePins(shown.filter((m) => !m.game));
  if (three) three.setSpots(spots3d(shown), state.selectedId);
}

// Which points are pins and which are dots. Called again when the map has moved, since that depends on the view.
let ownShown = [];
function placePins(own = ownShown) {
  ownShown = own;
  const routed = routeShowsAllPins();
  const visible = new Map(own.map((m) => [m.id, m]));
  let dots = [];
  for (const m of gameShown) {
    if (m.id === state.selectedId || (routed && routeStep(m.id))) visible.set(m.id, m);
    else dots.push(m);
  }
  const near = !routed && dots.length ? spotLayer.inView(dots, SPOT_PINS) : null;
  if (near && near.length) {
    for (const m of near) visible.set(m.id, m);
    const taken = new Set(near);
    dots = dots.filter((m) => !taken.has(m));
  }
  spotLayer.set(dots, { dimmed: routed });
  for (const [id, pin] of pins) {
    if (!visible.has(id)) {
      pin.remove();
      pins.delete(id);
    }
  }
  for (const [id, m] of visible) {
    if (pins.has(id)) continue;
    const pin = L.marker(toLatLng(m.x, m.y), { icon: pinIcon(m), riseOnHover: true, alt: pinLabel(m) });
    pin.bindTooltip(h('span', null, pinLabel(m)), { direction: 'top', offset: [0, -20] });
    // The open panel already names the selected point.
    pin.on('tooltipopen', () => {
      if (id === state.selectedId) pin.closeTooltip();
    });
    pin.on('click', () => {
      if (!state.edit) select(id);
    });
    pin.on('contextmenu', (e) => onPinContextMenu(id, e));
    pin.addTo(map);
    pin.getElement().setAttribute('aria-label', pinLabel(m));
    pins.set(id, pin);
  }
  markSelected();
}

function refreshPin(id) {
  const pin = pins.get(id);
  if (pin) {
    pin.remove();
    pins.delete(id);
  }
  syncPins();
}

function markSelected() {
  for (const [id, pin] of pins) {
    const el = pin.getElement();
    if (el) el.classList.toggle('selected', id === state.selectedId);
  }
}

function revealOnMap(latlng) {
  // Keep the point clear of the details panel: it lies over the right side, or over the bottom on a phone.
  const phone = window.innerWidth <= 760;
  const shown = !drawer.hidden;
  map.panInside(latlng, {
    paddingTopLeft: [56, phone ? 80 : 56],
    paddingBottomRight: [shown && !phone ? drawer.offsetWidth + 70 : 56, shown && phone ? drawer.offsetHeight + 40 : 56],
    duration: 0.35,
  });
}

/* ------------------------------------------------------------- the map in 3D */

// The same sheet as a model of the place, built from the game's own meshes (js/view3d.js). It is fetched only when
// somebody opens it. The points are the ones the map shows, standing at the height the level files give them.
let three = null;
let threeJob = null;
let heights = null;
const stage3d = $('#view3d');

function sceneDef(id = state.mapId) {
  const def = state.maps.find((m) => m.id === id);
  return def && def.scene && def.world ? def : null;
}

function spots3d(shown = visibleMarkers()) {
  const zs = (heights && heights.maps[state.mapId]) || [];
  const game = [];
  const out = [];
  const off = detailOff();
  for (const m of shown) {
    if (!m.game) continue;
    const z = zs[Number(m.id.slice(m.id.lastIndexOf('-') + 1))] || 0;
    game.push([m.x, m.y, z]);
    out.push({ id: m.id, x: m.x, y: m.y, z, color: categoryOf(m).color, tier: off ? 0 : tierOf(m) });
  }
  // A point somebody placed has no height of its own: it takes the height of the nearest spot of the game.
  let all = null;
  for (const m of shown) {
    if (m.game) continue;
    if (!all) {
      all = [];
      for (const g of state.markers.values()) {
        if (g.game && g.mapId === state.mapId) all.push([g.x, g.y, zs[Number(g.id.slice(g.id.lastIndexOf('-') + 1))] || 0]);
      }
    }
    let z = 0;
    let best = Infinity;
    for (const g of all) {
      const d = (g[0] - m.x) ** 2 + (g[1] - m.y) ** 2;
      if (d < best) {
        best = d;
        z = g[2];
      }
    }
    out.push({ id: m.id, x: m.x, y: m.y, z, color: categoryOf(m).color });
  }
  return out;
}

function sync3d() {
  const def = sceneDef();
  const on = Boolean(three || threeJob);
  document.body.dataset.mode = on ? '3d' : '2d';
  const btn = $('#mode-3d');
  btn.hidden = !def;
  btn.setAttribute('aria-pressed', String(on));
  btn.title = on ? 'Back to the flat map' : 'See this map in 3D';
  btn.querySelector('span').textContent = on ? '2D' : '3D';
  stage3d.hidden = !on;
  $('#v3-layers').hidden = !three;
}

const LAYERS_3D = [
  ['built', 'Buildings'],
  ['props', 'Objects'],
  ['plants', 'Trees'],
];
function renderLayers3d() {
  if (!three) return;
  const roofs = three.roofs();
  const free = three.free();
  let keysPlate = stage3d.querySelector('.v3-keys');
  if (free && !keysPlate) {
    keysPlate = h('div', { class: 'v3-keys', role: 'note' }, KEYS_3D.map(([key, what]) => h('span', null, h('kbd', null, key), what)));
    stage3d.append(keysPlate);
  } else if (!free && keysPlate) keysPlate.remove();
  setKids($('#v3-layers'), [
    // Flying: the eye turns where it is and moves the way it looks.
    h(
      'button',
      {
        type: 'button',
        class: 'v3-free',
        'aria-pressed': String(free),
        title: free ? 'Back to moving over the map' : 'Fly freely: W A S D to move, drag to look around',
        onclick: () => three.setFree(!three.free()),
      },
      'Free look',
    ),
    // Off: the storey of the open point lies open from above. On again: everything stands.
    h(
      'button',
      {
        type: 'button',
        class: 'v3-roofs',
        'aria-pressed': String(roofs),
        title: roofs ? 'Cut the roofs away, to look into the houses' : 'Put the roofs back',
        onclick: () => {
          if (!three.roofs()) three.closeRoofs();
          else if (state.selectedId && !three.free()) three.inside(state.selectedId, { right: panelWidth(), bottom: panelDepth() });
          else three.openRoofs();
          renderLayers3d();
        },
      },
      'Roofs',
    ),
    roofs
      ? null
      : h(
          'span',
          { class: 'v3-cut', role: 'group', 'aria-label': 'Height of the cut' },
          h('button', { type: 'button', 'aria-label': 'Cut lower', title: 'Cut lower', onclick: () => three.nudgeCut(-0.5) }, icon('minus', 14)),
          h('button', { type: 'button', 'aria-label': 'Cut higher', title: 'Cut higher', onclick: () => three.nudgeCut(0.5) }, icon('plus', 14)),
        ),
    ...LAYERS_3D.map(([kind, name]) =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': String(three.shown[kind]),
          onclick: async (e) => {
            const btn = e.currentTarget;
            const on = btn.getAttribute('aria-pressed') !== 'true';
            btn.setAttribute('aria-pressed', String(on));
            btn.classList.add('busy');
            try {
              await three.show(kind, on);
            } catch {
              btn.setAttribute('aria-pressed', 'false');
              toast('Could not read that part of the 3D map.', 'error');
            }
            btn.classList.remove('busy');
          },
        },
        name,
      ),
    ),
  ]);
}

const KEYS_3D = [
  ['W A S D', 'move'],
  ['Drag', 'look around'],
  ['Q E', 'down, up'],
  ['Shift', 'faster'],
  ['Wheel', 'forward, back'],
  ['Esc', 'leave'],
];

const panelWidth = () => (window.innerWidth > 760 && !drawer.hidden ? drawer.offsetWidth : 0);
// On a small screen the panel is a sheet over the lower part of the stage: how much of the stage it covers.
const panelDepth = () => (window.innerWidth <= 760 && !drawer.hidden ? Math.max(0, stage3d.getBoundingClientRect().bottom - drawer.getBoundingClientRect().top) : 0);

// From the panel of a point: into the model, close over the point, with the roof and the storeys above it cut away.
async function showIn3d(m) {
  closeContextMenu();
  if (!sceneDef(m.mapId)) return;
  if (state.selectedId !== m.id || state.view !== 'map') select(m.id);
  if (!three) await open3d();
  if (!three) return;
  three.inside(m.id, { right: panelWidth(), bottom: panelDepth() });
  // a phone starts without the furniture, and the furniture is what this view is for
  if (!three.shown.props && !three.askedProps) {
    three.askedProps = true;
    three.show('props', true).then(renderLayers3d, () => {});
  }
  renderLayers3d();
}

async function open3d() {
  const def = sceneDef();
  if (!def || three || threeJob) return;
  if (state.edit && !cancelEdit()) return;
  closeContextMenu();
  const mb = (n) => (n / 1048576).toFixed(1);
  const bar = h('i');
  const figure = h('span', { class: 'v3-figure' }, 'Fetching the models');
  const plate = h('div', { class: 'v3-load', role: 'status' }, h('strong', null, def.name), h('em', null, 'in three dimensions'), h('div', { class: 'v3-bar' }, bar), figure);
  const tip = h('div', { class: 'v3-tip', hidden: true });
  stage3d.replaceChildren(plate, tip);
  const light = window.matchMedia('(max-width: 760px), (pointer: coarse)').matches;
  const sizes = def.sceneSizes || {};
  const job = (async () => {
    const [{ createView3d }, z] = await Promise.all([import('./view3d.js'), heights || fetch('data/spots-z.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
    heights = z || { maps: {} };
    if (threeJob !== job) return null;
    const first = ['base', 'ground', 'water', 'built', ...(light ? [] : ['props', 'plants'])];
    const view = await createView3d(stage3d, {
      def: { ...def, sceneBytes: first.reduce((sum, kind) => sum + (sizes[kind] || 0), 0) },
      light,
      onCut: () => renderLayers3d(),
      onFree: () => renderLayers3d(),
      // the models and textures around the eye are on their way
      onNear: (busy) => {
        let note = stage3d.querySelector('.v3-near');
        if (busy && !note) {
          note = h('div', { class: 'v3-near', role: 'status' }, 'Fetching the surroundings');
          stage3d.append(note);
        } else if (!busy && note) note.remove();
      },
      onPick: (id) => {
        if (state.edit) return;
        tip.hidden = true;
        if (id) select(id);
        else if (state.selectedId) closeDrawer();
      },
      onHover: (spot, x, y) => {
        const m = spot && state.markers.get(spot.id);
        tip.hidden = !m || m.id === state.selectedId;
        if (tip.hidden) return;
        tip.textContent = pinLabel(m);
        tip.style.transform = `translate(calc(${Math.round(x)}px - 50%), calc(${Math.round(y)}px - 100% - 16px))`;
      },
      onProgress: (bytes, of, done) => {
        bar.style.width = `${of ? Math.min(100, (bytes / of) * 100) : 0}%`;
        figure.textContent = done ? 'Ready' : of ? `${mb(bytes)} of ${mb(of)} MB` : `${mb(bytes)} MB`;
      },
    });
    if (threeJob !== job) {
      view.destroy();
      return null;
    }
    three = view;
    stage3d.view = view;
    view.setSpots(spots3d(), state.selectedId);
    renderLayers3d();
    sync3d();
    view.ready
      .then(() => {
        plate.classList.add('done');
        setTimeout(() => plate.remove(), 600);
        if (!sessionStorage.getItem('hh.3dhint')) {
          sessionStorage.setItem('hh.3dhint', '1');
          const hint = h('div', { class: 'v3-hint' }, light ? 'One finger moves, two fingers turn and zoom' : 'Drag to move · right-drag to turn · wheel to zoom');
          stage3d.append(hint);
          setTimeout(() => hint.remove(), 7000);
        }
      })
      .catch(() => {
        plate.remove();
        toast('Some of the 3D map could not be read. Try again in a moment.', 'error');
      });
    return view;
  })();
  threeJob = job;
  sync3d();
  try {
    await job;
  } catch (err) {
    if (threeJob === job) {
      threeJob = null;
      close3d();
      toast(err && err.message === 'webgl' ? 'This browser cannot draw 3D here.' : 'The 3D map could not be opened.', 'error');
    }
    return;
  }
  if (threeJob === job) threeJob = null;
  sync3d();
}

function close3d() {
  threeJob = null;
  if (three) three.destroy();
  three = null;
  stage3d.view = null;
  stage3d.replaceChildren();
  sync3d();
  if (map) map.invalidateSize();
}

function toggle3d() {
  if (three || threeJob) close3d();
  else open3d();
}

/* -------------------------------------------------------------- sidebar */

// Opens a map from anywhere: the tabs in the menu, the switch at the top of the map and the menu of a phone.
function goToMap(id) {
  if (state.view !== 'map') {
    location.hash = `#/${id}`;
    return;
  }
  if (id === state.mapId) return;
  if (state.edit && !cancelEdit()) return;
  closeDrawer();
  showMap(id);
  writeHash();
}

function renderMapTabs() {
  const tabs = () =>
    state.maps.map((m) =>
      h('button', { type: 'button', class: m.id === state.mapId ? 'active' : '', 'aria-pressed': String(m.id === state.mapId), onclick: () => goToMap(m.id) }, m.name),
    );
  $('#map-tabs').replaceChildren(...tabs());
  $('#map-switch').replaceChildren(...tabs());
}

function saveHidden() {
  localStorage.setItem('hh.hidden', JSON.stringify([...state.hidden]));
}

function renderFilters() {
  const counts = new Map();
  for (const m of state.markers.values()) {
    if (m.mapId === state.mapId) counts.set(m.categoryId, (counts.get(m.categoryId) || 0) + 1);
  }
  // The types on this sheet. With the spots of the game files every sheet has its own long list.
  const used = new Set(counts.keys());
  const allIds = [...used];
  let under = 0;
  for (const m of state.markers.values()) if (m.dungeon && m.mapId === state.mapId) under += 1;
  const setAll = (ids, show) => {
    // Any use of the legend ends the "only this type" view and goes back to the saved choices.
    state.only = null;
    for (const id of ids) show ? state.hidden.delete(id) : state.hidden.add(id);
    saveHidden();
    renderFilters();
    syncPins();
    renderOnly();
  };
  let shownGame = false;
  for (const m of state.markers.values()) if (m.game && m.mapId === state.mapId) { shownGame = true; break; }
  const onlyCat = state.only ? state.categories.get(state.only) : null;
  const onlyTypes = new Set(onlyCat ? typePoints(onlyCat).map((m) => m.categoryId) : []);
  const isOff = (id) => (onlyCat ? !onlyTypes.has(id) : state.hidden.has(id));

  const head = h(
    'div',
    { class: 'filters-head' },
    h('h2', null, 'Legend'),
    h('span', { class: 'filters-total' }, ((n) => `${n.toLocaleString('en')} ${n === 1 ? 'point' : 'points'}`)([...counts.values()].reduce((a, b) => a + b, 0))),
    h('button', { type: 'button', class: 'link-btn', onclick: () => setAll(allIds, true) }, 'Show all'),
    h('button', { type: 'button', class: 'link-btn', onclick: () => setAll(allIds, false) }, 'Hide all'),
  );

  // How many of the points show at once: the finest from afar and more as the eye comes closer, or all of them always.
  const detail = h(
    'div',
    { class: 'detail-row' },
    h('span', { class: 'detail-label', title: 'From afar only the finest spots show; the rest come as you zoom in' }, 'Show'),
    h(
      'div',
      { class: 'segmented', role: 'group', 'aria-label': 'How many points show at once' },
      [
        ['auto', 'Best first'],
        ['all', 'Everything'],
      ].map(([value, label]) =>
        h(
          'button',
          {
            type: 'button',
            class: state.detail === value ? 'active' : '',
            'aria-pressed': String(state.detail === value),
            'data-detail': value,
            onclick: () => {
              state.detail = value;
              localStorage.setItem('hh.detail', value);
              renderFilters();
              syncPins();
            },
          },
          label,
        ),
      ),
    ),
    h('small', { id: 'detail-note' }),
  );

  const groups = state.groups.map((group) => {
    const items = group.items.filter((c) => used.has(c.id));
    if (!items.length) return null;
    const ids = items.map((c) => c.id);
    const anyShown = ids.some((id) => !isOff(id));
    return h(
      'div',
      { class: 'filter-group' },
      h(
        'button',
        {
          type: 'button',
          class: 'group-title',
          title: anyShown ? `Hide all ${group.group.toLowerCase()}` : `Show all ${group.group.toLowerCase()}`,
          onclick: () => setAll(ids, !anyShown),
        },
        h('span', { class: `group-key ${items[0].shape || 'round'}`, style: { '--c': items[0].color }, 'aria-hidden': 'true' }),
        h('span', { class: 'group-name' }, group.group),
        h('span', { class: 'group-count' }, String(ids.reduce((n, id) => n + (counts.get(id) || 0), 0))),
      ),
      items.map((cat) =>
        h(
          'label',
          { class: `filter${isOff(cat.id) ? ' off' : ''}` },
          h('input', {
            type: 'checkbox',
            checked: !isOff(cat.id),
            onchange: (e) => setAll([cat.id], e.target.checked),
          }),
          typeIcon(cat),
          h('span', { class: 'filter-name' }, cat.spawner ? shortName(cat) : cat.name),
          (counts.get(cat.id) || 0) > 1 ? h('span', { class: 'filter-count' }, `\u00d7${counts.get(cat.id)}`) : null,
          h('span', { class: 'filter-act', title: isOff(cat.id) ? 'Hidden. Click to show' : 'Click to hide' }, icon(isOff(cat.id) ? 'eye-off' : 'eye', 15)),
        ),
      ),
    );
  });

  setKids(
    $('#filters'),
    head,
    shownGame ? detail : null,
    onlyCat ? h('p', { class: 'only-note' }, typeIcon(onlyCat), h('span', { class: 'only-note-text' }, 'Only ', h('strong', null, onlyCat.name), ' is shown.'), h('button', { type: 'button', class: 'link-btn', onclick: clearOnly }, 'Show everything')) : null,
    under
      ? h(
          'label',
          { class: `filter under-switch${state.underground ? '' : ' off'}`, title: 'Spots inside a dungeon lie under the buildings drawn on the sheet' },
          h('input', {
            type: 'checkbox',
            checked: state.underground,
            onchange: (e) => {
              state.underground = e.target.checked;
              localStorage.setItem('hh.under', state.underground ? '1' : '0');
              renderFilters();
              syncPins();
            },
          }),
          h('span', { class: 'under-key', 'aria-hidden': 'true' }, icon('layers', 15)),
          h('span', { class: 'filter-name' }, 'Inside the dungeon'),
          h('span', { class: 'filter-count' }, `\u00d7${under}`),
          h('span', { class: 'filter-act' }, icon(state.underground ? 'eye' : 'eye-off', 15)),
        )
      : null,
    groups,
    used.size ? null : h('p', { class: 'muted' }, 'No points yet. Right-click the map to add the first one.'),
    [...used].some((id) => (state.categories.get(id) || {}).size) ? h('p', { class: 'legend-note' }, 'A smaller or larger pin is the small or large kind of the same container.') : null,
  );
  $('#filters').classList.toggle('dimmed', Boolean(state.query.trim()));
  renderDetailNote();
}

const typesHeading = (n) => (n === 1 ? 'Drops from 1 type' : `Drops from ${n} types, best first`);

function renderResults() {
  const box = $('#results');
  const tokens = tokensOf(state.query);
  if (!tokens.length) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }

  let here = [];
  const elsewhere = new Map();
  for (const m of state.markers.values()) {
    const hits = matchMarker(m, tokens);
    if (!hits) continue;
    if (m.mapId === state.mapId) here.push({ m, hits });
    else elsewhere.set(m.mapId, (elsewhere.get(m.mapId) || 0) + 1);
  }
  const best = (r) => Math.max(-1, ...r.hits.map((l) => l.chance ?? -1));
  // The spots of the game files come by the hundred: one row for each type, with how many there are.
  // A spot whose own note holds a word of the search is listed by itself, like a point of your own.
  const byNote = (m) => Boolean(m.game && m.notes && tokens.some((t) => m.notes.toLowerCase().includes(t)));
  const grouped = (x) => x.m.game && !byNote(x.m);
  const kinds = new Map();
  for (const r of here.filter(grouped)) {
    const cat = innerOf(r.m).length === 1 ? innerOf(r.m)[0] : categoryOf(r.m);
    if (!kinds.has(cat.id)) kinds.set(cat.id, { cat, n: 0, hits: r.hits });
    kinds.get(cat.id).n += 1;
  }
  const spotCount = here.filter(grouped).length;
  here = here.filter((x) => !grouped(x));
  here.sort((a, b) => best(b) - best(a) || markerName(a.m).localeCompare(markerName(b.m)));
  const kindList = [...kinds.values()].sort((a, b) => best(b) - best(a) || b.n - a.n || a.cat.name.localeCompare(b.cat.name));
  const kindRows = (state.showAllKinds ? kindList : kindList.slice(0, 10)).map(({ cat, n, hits }) => {
    const top = hits[0];
    return h(
      'button',
      { type: 'button', class: 'result kind-result', title: `Show only ${shortName(cat)} on the map`, onclick: () => showOnlyType(cat) },
      typeIcon(cat),
      h(
        'span',
        { class: 'result-text' },
        h('span', { class: 'result-title' }, shortName(cat)),
        h('span', { class: 'result-sub' }, [`${n.toLocaleString('en')} ${n === 1 ? 'spot' : 'spots'}`, top && hits.length > 1 ? `${top.item} and ${hits.length - 1} more` : top ? top.item : null].filter(Boolean).join(' \u00b7 ')),
      ),
      top && top.chance !== null && top.chance !== undefined ? h('span', { class: 'result-chance' }, chance(formatChance(top.chance), top.chance)) : null,
    );
  });

  const hoverPin = (id, on) => {
    const el = pins.get(id) && pins.get(id).getElement();
    if (el) el.classList.toggle('hover', on);
  };
  const rows = here.map(({ m, hits }) => {
    const cat = categoryOf(m);
    const top = hits[0];
    const keyHit = m.keyItem && tokens.some((t) => m.keyItem.toLowerCase().includes(t));
    return h(
      'button',
      {
        type: 'button',
        class: `result${m.id === state.selectedId ? ' active' : ''}`,
        onclick: () => select(m.id, { fly: true }),
        onmouseenter: () => hoverPin(m.id, true),
        onmouseleave: () => hoverPin(m.id, false),
      },
      typeIcon(cat),
      h(
        'span',
        { class: 'result-text' },
        h('span', { class: 'result-title' }, m.game && innerOf(m).length === 1 ? shortName(innerOf(m)[0]) : markerName(m)),
        h('span', { class: 'result-sub' }, [m.title ? cat.name : null, m.game ? null : innerNames(m) || null, placeOf(m) || areaOf(m), byNote(m) ? m.notes : null, top && hits.length > 1 ? `${top.item} and ${hits.length - 1} more` : null].filter(Boolean).join(' \u00b7 ')),
        keyHit ? h('span', { class: 'chips' }, h('span', { class: 'chip key' }, icon('key', 12), m.keyItem)) : null,
      ),
      top && top.chance !== null && top.chance !== undefined ? h('span', { class: 'result-chance' }, chance(formatChance(top.chance), top.chance)) : null,
    );
  });

  const types = [];
  for (const cat of state.categories.values()) {
    const name = cat.name.toLowerCase();
    const rest = tokens.filter((t) => !name.includes(t));
    const hit = rest.length ? gameItems(cat).rows.find((r) => rest.every((t) => r.lower.includes(t))) : null;
    if (hit) types.push({ cat, hit });
  }
  types.sort((a, b) => b.hit.chance - a.hit.chance || a.cat.name.localeCompare(b.cat.name));
  const typeRows = (state.showAllTypes ? types : types.slice(0, 8)).map(({ cat, hit }) =>
    h(
      'div',
      { class: 'result type-result' },
      typeIcon(cat),
      h(
        'span',
        { class: 'result-text' },
        h('span', { class: 'result-title' }, cat.name),
        h('span', { class: 'result-sub' }, itemLink(itemOf(hit.id), hit.item)),
      ),
      h('span', { class: 'result-chance' }, chance(formatChance(hit.chance), hit.chance)),
    ),
  );

  const itemRows = searchItems(tokens, 6).map((item) =>
    h(
      'a',
      { class: 'result', href: `#/item/${encodeURIComponent(item.id)}`, 'data-item': item.id },
      itemIcon(item),
      h('span', { class: 'result-text' }, h('span', { class: 'result-title' }, item.n), h('span', { class: 'result-sub' }, [game.rarities[item.r], item.t].filter(Boolean).join(' \u00b7 '))),
      h('span', { class: 'result-go' }, icon('next', 15)),
    ),
  );

  const others = [...elsewhere].map(([mapId, count]) => {
    const def = state.maps.find((x) => x.id === mapId);
    return h(
      'button',
      {
        type: 'button',
        class: 'link-btn',
        onclick: () => {
          if (state.edit && !cancelEdit()) return;
          closeDrawer();
          showMap(mapId);
          writeHash();
        },
      },
      `${count} on ${def ? def.name : mapId}`,
    );
  });

  box.hidden = false;
  setKids(
    box,
    itemRows.length ? h('h2', { title: 'Open an item to see where it drops and what it is used for' }, itemRows.length === 1 ? 'Item' : 'Items') : null,
    itemRows,
    here.length || !kindRows.length
      ? h('h2', { class: 'list-head' }, h('span', null, here.length === 1 ? '1 point on this map' : `${here.length} points on this map`), here.some((x) => x.hits[0] && x.hits[0].chance != null) ? h('span', null, 'Chance') : null)
      : null,
    ...rows,
    kindRows.length
      ? h('h2', { class: 'list-head', title: 'Read from the level files of the game. Click a row to show only that type on the map.' }, h('span', null, `${spotCount.toLocaleString('en')} ${spotCount === 1 ? 'spot' : 'spots'} from the game files`), h('span', null, 'Chance'))
      : null,
    kindRows,
    kindList.length > 10
      ? h(
          'button',
          {
            type: 'button',
            class: 'link-btn',
            onclick: () => {
              state.showAllKinds = !state.showAllKinds;
              renderResults();
            },
          },
          state.showAllKinds ? 'Show fewer' : `Show all ${kindList.length} types`,
        )
      : null,
    others.length ? h('p', { class: 'elsewhere' }, 'Also found: ', others) : null,
    types.length ? h('h2', { class: 'list-head', title: 'Chance of at least one each time you open or loot it, from the game files' }, h('span', null, typesHeading(types.length)), h('span', null, 'Chance')) : null,
    typeRows,
    types.length > 8
      ? h(
          'button',
          {
            type: 'button',
            class: 'link-btn',
            onclick: () => {
              state.showAllTypes = !state.showAllTypes;
              renderResults();
            },
          },
          state.showAllTypes ? 'Show fewer' : `Show all ${types.length}`,
        )
      : null,
  );
}

function renderHint() {
  const hint = $('#hint');
  const empty = ![...state.markers.values()].some((m) => m.mapId === state.mapId);
  const def = state.maps.find((m) => m.id === state.mapId);
  const lines = [];
  if (def && def.placeholder) lines.push('This map image is a placeholder.');
  const draft = questOf(state.questDraft);
  if (draft) {
    const touch = window.matchMedia('(pointer: coarse)').matches;
    lines.push(`${touch ? 'Long-press' : 'Right-click'} the spot that \u201c${draft.n}\u201d sends you to. Esc cancels.`);
  } else if (empty && store.canEdit()) {
    const touch = window.matchMedia('(pointer: coarse)').matches;
    lines.push(`${touch ? 'Long-press' : 'Right-click'} the map to add your first point.`);
  } else if (empty) {
    lines.push('No points here yet. Sign in to add some.');
  }
  hint.hidden = !lines.length || Boolean(state.edit) || (Boolean(state.only) && !draft);
  hint.classList.toggle('asks', Boolean(draft));
  hint.textContent = lines.join(' ');
  $('#only-bar').hidden = !state.only || Boolean(state.edit);
}

// "Only Chicken Coop" at the top of the map while one type is picked out, with the way back.
function renderOnly() {
  const bar = $('#only-bar');
  const cat = state.only ? state.categories.get(state.only) : null;
  if (!cat) {
    bar.hidden = true;
    bar.replaceChildren();
    return;
  }
  const points = typePoints(cat);
  const here = points.filter((m) => m.mapId === state.mapId).length;
  const others = state.maps
    .filter((x) => x.id !== state.mapId)
    .map((x) => ({ map: x, n: points.filter((m) => m.mapId === x.id).length }))
    .filter((x) => x.n);
  setKids(
    bar,
    typeIcon(cat),
    h(
      'span',
      { class: 'only-text' },
      h('strong', null, cat.name),
      h('small', null, here ? `${here} on this map` : 'none on this map'),
      others.map((o) =>
        h(
          'button',
          {
            type: 'button',
            class: 'only-map',
            title: `Show ${cat.name} on ${o.map.name}`,
            onclick: () => {
              if (state.edit && !cancelEdit()) return;
              closeDrawer();
              showMap(o.map.id);
              fitMap(false, true);
              writeHash();
            },
          },
          `${o.n} on ${o.map.name}`,
        ),
      ),
    ),
    h('button', { type: 'button', class: 'only-clear', onclick: clearOnly }, 'Show everything', icon('close', 14)),
  );
  bar.hidden = Boolean(state.edit);
}

function clearOnly() {
  if (!state.only) return;
  state.only = null;
  renderFilters();
  syncPins();
  renderOnly();
}

// Opens the map with only one type shown, on the map that has it (the current one first).
function showOnlyType(cat, mapId = null) {
  const points = typePoints(cat);
  if (!points.length) {
    toast(`No ${cat.name} is placed on a map yet. Right-click a map to add one.`);
    return;
  }
  if (state.edit && !cancelEdit()) return;
  const count = (id) => points.filter((m) => m.mapId === id).length;
  const target = mapId && count(mapId) ? mapId : count(state.mapId) ? state.mapId : [...state.maps].sort((a, b) => count(b.id) - count(a.id))[0].id;
  state.only = cat.id;
  state.questDraft = null;
  const search = $('#search');
  if (search.value) {
    search.value = '';
    state.query = '';
  }
  if (state.selectedId) closeDrawer();
  if (route.open) toggleRoute(false);
  if (target !== state.mapId) showMap(target);
  else {
    renderFilters();
    renderResults();
    syncPins();
    renderOnly();
  }
  location.hash = `#/${target}`;
  requestAnimationFrame(() => fitMap(false, true));
}

function renderStatus() {
  const box = $('#status');
  const exportBtn = h('button', { type: 'button', class: 'link-btn', onclick: exportData }, 'Export');
  const importBtn = h('button', { type: 'button', class: 'link-btn', onclick: () => $('#import-file').click() }, 'Import');

  if (store.mode === 'local') {
    box.replaceChildren(
      h('p', { title: 'Points are saved in this browser only.' }, h('strong', null, 'Local mode'), ' \u00b7 this browser'),
      h('div', { class: 'status-actions' }, exportBtn, importBtn),
    );
  } else if (store.user) {
    box.replaceChildren(
      h('p', null, 'Signed in as ', h('strong', null, store.user.email || 'member')),
      h(
        'div',
        { class: 'status-actions' },
        h('button', { type: 'button', class: 'link-btn', onclick: () => store.signOut() }, 'Sign out'),
        exportBtn,
        importBtn,
      ),
    );
  } else {
    box.replaceChildren(
      h('p', null, 'Shared map. Sign in to add points.'),
      h(
        'div',
        { class: 'status-actions' },
        h('button', { type: 'button', class: 'btn primary small', onclick: openSignIn }, 'Sign in'),
        exportBtn,
      ),
    );
  }
}

// Keys from the game files, the three common ones first.
function refreshKnownKeys() {
  const common = ['Bronze Key', 'Silver Key', 'Gold Key'];
  const names = new Set([...game.items.filter((item) => item[2] === 'Key').map((item) => item[0]), ...itemsOfType('Key').map((k) => k.n)]);
  for (const m of state.markers.values()) if (m.keyItem) names.add(m.keyItem);
  const rest = [...names].filter((n) => !common.includes(n)).sort((a, b) => a.localeCompare(b));
  $('#known-keys').replaceChildren(...[...common.filter((n) => names.has(n) || !game.items.length), ...rest].map((n) => h('option', { value: n })));
}

function refreshKnownItems() {
  refreshKnownKeys();
  const names = new Set();
  for (const m of state.markers.values()) for (const l of m.loot || []) names.add(l.item);
  for (const [key, list] of Object.entries(state.categoryLoot)) if (!key.startsWith(PRICE)) for (const l of list) names.add(l.item);
  for (const item of game.items) names.add(item[0]);
  $('#known-items').replaceChildren(
    ...[...names].filter(Boolean).sort((a, b) => a.localeCompare(b)).map((n) => h('option', { value: n })),
  );
}

/* --------------------------------------------------------- context menu */

// A marker for a quest is most often of the type Quest, so that one comes first then.
const recentCategories = () =>
  [...new Set([...(state.questDraft ? ['quest'] : []), ...JSON.parse(localStorage.getItem('hh.recent') || '[]')])]
    .map((id) => state.categories.get(id))
    .filter(Boolean);

function rememberCategory(id) {
  const ids = [id, ...recentCategories().map((c) => c.id).filter((x) => x !== id)].slice(0, 6);
  localStorage.setItem('hh.recent', JSON.stringify(ids));
}

let ghostPin = null;
function closeContextMenu() {
  $('#context-menu').hidden = true;
  if (ghostPin) ghostPin.remove();
  ghostPin = null;
}

function onContextMenu(e) {
  L.DomEvent.preventDefault(e.originalEvent);
  closeContextMenu();
  if (state.edit) {
    toast('Save or cancel the point you are editing first.');
    return;
  }
  if (!mapBounds.contains(e.latlng)) return;

  const menu = $('#context-menu');
  if (!store.canEdit()) {
    menu.replaceChildren(
      h('p', { class: 'menu-title' }, 'Sign in to add points'),
      h(
        'button',
        {
          type: 'button',
          class: 'btn primary',
          onclick: () => {
            closeContextMenu();
            openSignIn();
          },
        },
        'Sign in',
      ),
    );
  } else {
    const pos = fromLatLng(e.latlng);
    const list = h('div', { class: 'menu-scroll' });
    const pick = (cat) => {
      closeContextMenu();
      startNew(cat.id, pos);
    };
    const typeButton = (cat) =>
      h(
        'button',
        { type: 'button', role: 'menuitem', title: cat.name, onclick: () => pick(cat) },
        typeIcon(cat),
        h('span', null, cat.name),
      );
    const section = (title, items) =>
      h('div', { class: 'menu-group' }, h('p', { class: 'menu-group-title' }, title), h('div', { class: 'menu-grid' }, items.map(typeButton)));
    let firstMatch = null;
    const renderList = (query) => {
      const tokens = tokensOf(query);
      const groups = state.groups
        .map((group) => ({
          title: group.group,
          items: group.items.filter((cat) => !cat.loose && tokens.every((t) => `${cat.name} ${group.group}`.toLowerCase().includes(t))),
        }))
        .filter((group) => group.items.length);
      firstMatch = tokens.length && groups.length ? groups[0].items[0] : null;
      const recent = tokens.length ? [] : recentCategories();
      setKids(
        list,
        recent.length ? section('Recent', recent) : null,
        groups.map((group) => section(group.title, group.items)),
        groups.length ? null : h('p', { class: 'muted' }, 'No type matches.'),
      );
      list.scrollTop = 0;
    };
    const search = h('input', {
      type: 'search',
      class: 'menu-search',
      placeholder: 'Search types, for example chest',
      'aria-label': 'Search types',
      oninput: (ev) => renderList(ev.target.value),
      onkeydown: (ev) => {
        if (ev.key === 'Enter' && firstMatch) {
          ev.preventDefault();
          pick(firstMatch);
        }
      },
    });
    renderList('');
    menu.replaceChildren(h('p', { class: 'menu-title' }, 'Add a point here'), search, list);
    ghostPin = L.marker(e.latlng, { icon: L.divIcon({ className: 'ghost-pin', iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: false, keyboard: false }).addTo(map);
    placeMenu(menu, e.originalEvent);
    if (window.matchMedia('(pointer: fine)').matches) search.focus({ preventScroll: true });
    return;
  }

  placeMenu(menu, e.originalEvent);
}

function placeMenu(menu, pointer) {
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  // Beside the clicked spot, not on top of it.
  const gap = 18;
  const left = pointer.clientX + gap + rect.width > window.innerWidth - 8 ? pointer.clientX - gap - rect.width : pointer.clientX + gap;
  menu.style.left = `${clamp(left, 8, window.innerWidth - rect.width - 8)}px`;
  menu.style.top = `${clamp(pointer.clientY - 28, 8, window.innerHeight - rect.height - 8)}px`;
  const first = menu.querySelector('button');
  if (first) first.focus({ preventScroll: true });
}

const linkFor = (m) => `${location.origin}${location.pathname}#/${m.mapId}/${m.id}`;

async function copyLink(m) {
  try {
    await navigator.clipboard.writeText(linkFor(m));
    toast('Link copied');
  } catch {
    toast('Could not copy. Open the point and copy the address instead.');
  }
}

// Right-click on an existing point: quick actions without opening the panel first.
function onPinContextMenu(id, e) {
  L.DomEvent.preventDefault(e.originalEvent);
  closeContextMenu();
  const m = state.markers.get(id);
  if (!m) return;
  if (state.edit) {
    toast('Save or cancel the point you are editing first.');
    return;
  }
  const cat = categoryOf(m);
  const item = (label, action, extra = '') =>
    h(
      'button',
      {
        type: 'button',
        role: 'menuitem',
        class: extra,
        onclick: () => {
          closeContextMenu();
          action();
        },
      },
      label,
    );

  const menu = $('#context-menu');
  menu.replaceChildren(
    h(
      'div',
      { class: 'menu-head' },
      typeIcon(cat),
      h('div', null, h('p', { class: 'menu-title' }, markerName(m)), m.title ? h('p', { class: 'muted' }, cat.name) : null),
    ),
    h(
      'div',
      { class: 'menu-list' },
      item('Open details', () => select(id)),
      m.game
        ? store.canEdit()
          ? [item(noteLabel(m), () => startSpotNote(m)), item('Add a point of your own here', () => startNew(m.categoryId, { x: m.x, y: m.y }, m))]
          : item('Sign in to add a picture or a note', openSignIn)
        : store.canEdit()
          ? [
              item('Edit', () => {
                select(id);
                startEdit(state.markers.get(id));
              }),
              item('Delete', () => deleteMarker(id), 'danger'),
            ]
          : item('Sign in to edit', openSignIn),
      item('Copy link', () => copyLink(m)),
    ),
  );
  placeMenu(menu, e.originalEvent);
}

/* --------------------------------------------------------------- drawer */

function closeDrawer() {
  const was = state.markers.get(state.selectedId);
  state.selectedId = null;
  drawer.hidden = true;
  drawer.replaceChildren();
  if (three) three.select(null);
  if (was && was.game) syncPins();
  markSelected();
  renderResults();
  writeHash();
}

function select(id, { fly = false } = {}) {
  const m = state.markers.get(id);
  if (!m) return;
  // Picked in the menu while another section is in front: the address opens the map on it.
  if (state.view !== 'map') {
    location.hash = `#/${m.mapId}/${id}`;
    return;
  }
  if (state.edit && !cancelEdit()) return;
  if (m.mapId !== state.mapId) showMap(m.mapId);
  state.selectedId = id;
  if (!pins.has(id)) {
    // Hidden by a filter: show its category again so the selection is visible. A game spot is a dot until it is picked.
    if (!m.game && state.hidden.delete(m.categoryId)) {
      saveHidden();
      renderFilters();
    }
    syncPins();
  }
  renderView(m);
  markSelected();
  if (pins.has(id)) pins.get(id).closeTooltip();
  renderResults();
  writeHash();
  const latlng = toLatLng(m.x, m.y);
  if (three) {
    // the same step in the model; the flat map follows without a show, so it is in place when 3D is left
    three.select(id, { fly, right: panelWidth() });
    map.setView(latlng, map.getZoom(), { animate: false });
    return;
  }
  if (fly) map.flyTo(latlng, Math.max(map.getZoom(), map.getMinZoom() + 1.6), { duration: 0.6 });
  else revealOnMap(latlng);
}

function drawerHeader(cat, title, subtitle, onClose, onMore) {
  return h(
    'header',
    { class: 'drawer-head' },
    typeIcon(cat, 'large'),
    h('div', { class: 'drawer-titles' }, h('h2', null, title), subtitle ? h('p', null, subtitle) : null),
    onMore ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Copy link, edit or delete', 'aria-haspopup': 'menu', onclick: (e) => onMore(e.currentTarget) }, icon('more')) : null,
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: onClose }, icon('close')),
  );
}

// What can be done with the open point. It sits behind one button, so the panel belongs to the content.
function openPointMenu(m, anchor) {
  closeContextMenu();
  const item = (label, glyph, action, extra = '') =>
    h(
      'button',
      {
        type: 'button',
        role: 'menuitem',
        class: extra,
        onclick: () => {
          closeContextMenu();
          action();
        },
      },
      icon(glyph, 16),
      label,
    );
  const menu = $('#context-menu');
  menu.replaceChildren(
    h(
      'div',
      { class: 'menu-list' },
      item('Copy link', 'link', () => copyLink(m)),
      sceneDef(m.mapId) ? item('Show in 3D', 'cube', () => showIn3d(m)) : null,
      m.game
        ? store.canEdit()
          ? [item(noteLabel(m), 'edit', () => startSpotNote(m)), item('Add a point of your own here', 'pin', () => startNew(m.categoryId, { x: m.x, y: m.y }, m))]
          : item('Sign in to add a picture or a note', 'edit', openSignIn)
        : store.canEdit()
          ? [item('Edit', 'edit', () => startEdit(m)), item('Delete', 'trash', () => deleteMarker(m.id), 'danger')]
          : item('Sign in to edit', 'edit', openSignIn),
    ),
  );
  menu.hidden = false;
  const at = anchor.getBoundingClientRect();
  const size = menu.getBoundingClientRect();
  menu.style.left = `${clamp(at.right - size.width, 8, window.innerWidth - size.width - 8)}px`;
  menu.style.top = `${clamp(at.bottom + 6, 8, window.innerHeight - size.height - 8)}px`;
  menu.querySelector('button').focus({ preventScroll: true });
}

// On a phone the map is chosen from the top bar.
function openMapMenu(anchor) {
  closeContextMenu();
  const menu = $('#context-menu');
  menu.replaceChildren(
    h(
      'div',
      { class: 'menu-list' },
      state.maps.map((def) =>
        h(
          'button',
          {
            type: 'button',
            role: 'menuitemradio',
            'aria-checked': String(def.id === state.mapId),
            class: def.id === state.mapId ? 'current' : '',
            onclick: () => {
              closeContextMenu();
              goToMap(def.id);
            },
          },
          icon(def.id === state.mapId ? 'check' : 'pin', 16),
          def.name,
        ),
      ),
    ),
  );
  menu.hidden = false;
  const at = anchor.getBoundingClientRect();
  const size = menu.getBoundingClientRect();
  menu.style.left = `${clamp(at.left + at.width / 2 - size.width / 2, 8, window.innerWidth - size.width - 8)}px`;
  menu.style.top = `${at.bottom + 6}px`;
}

// A point that holds several kinds lists them as tabs: one loot table at a time.
function innerSections(cat, inner, tokens) {
  const text = HOLDS[cat.holds];
  if (!inner.length) {
    return h('section', { class: 'block' }, h('h3', null, text.heading(1)), h('p', { class: 'muted' }, text.none[store.canEdit() ? 0 : 1]));
  }
  if (inner.length === 1) return gameLootSection(inner[0], tokens, { brief: true });
  const enemies = inner;
  // Open on the kind that gives what was searched for.
  let active = (tokens.length && enemies.find((e) => gameItems(e).rows.some((r) => tokens.every((t) => r.lower.includes(t))))) || enemies[0];
  const tabs = h('div', { class: 'enemy-tabs', role: 'tablist' });
  const body = h('div', { class: 'enemy-drops' });
  const render = () => {
    setKids(
      tabs,
      enemies.map((e) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: `enemy-tab${e === active ? ' active' : ''}`,
            'aria-selected': String(e === active),
            onclick: () => {
              active = e;
              render();
            },
          },
          typeIcon(e),
          shortName(e),
        ),
      ),
    );
    setKids(body, gameLootSection(active, tokens, { brief: true }));
  };
  render();
  return [h('section', { class: 'block' }, h('h3', null, text.heading(enemies.length)), tabs), body];
}

function lootTable(title, list, tokens) {
  if (!list || !list.length) return null;
  const sorted = [...list].sort((a, b) => (b.chance ?? -1) - (a.chance ?? -1) || a.item.localeCompare(b.item));
  return h(
    'section',
    { class: 'block' },
    h('h3', { class: 'loot-head' }, h('span', null, title), h('span', null, 'Chance')),
    h(
      'ul',
      { class: 'loot' },
      sorted.map((l) => {
        const hit = tokens.length && tokens.some((t) => l.item.toLowerCase().includes(t));
        return h(
          'li',
          { class: `${hit ? 'hit ' : ''}typed-loot` },
          itemOf(l.item) ? itemIcon(itemOf(l.item)) : null,
          h('span', { class: 'loot-name' }, itemLink(itemOf(l.item), l.item)),
          chance(l.chance !== null && l.chance !== undefined ? formatChance(l.chance) : '?', l.chance),
        );
      }),
    ),
  );
}

// The item's picture from the game, or a rarity dot when the item list has no picture for it.
const lootIcon = (r) => (itemOf(r.id) ? itemIcon(itemOf(r.id)) : h('span', { class: `rarity r${r.rarity}`, title: game.rarities[r.rarity] || '' }));

const itemCount = (min, max) => (min === max ? `${min} ${min === 1 ? 'item' : 'items'}` : `${min} to ${max} items`);

// The loot a type holds according to the game files, with a filter and a short first view.
// "a Brute", "an Iron Dreg", and a boss by her name alone.
const article = (cat) => (cat.boss ? cat.name : `${/^[aeiou]/i.test(cat.name) ? 'an' : 'a'} ${cat.name}`);

// "brief" is the view of the details panel: the likely items as plain rows, the long tail behind one button.
function gameLootSection(cat, tokens, { brief = false } = {}) {
  const tables = gameLoot(cat);
  const intro =
    tables.length > 1
      ? h('p', { class: 'muted game-note' }, `A ${cat.name} has compartments that use ${tables.length} different loot tables.`)
      : null;
  return [intro, ...tables.map((t) => lootTableSection(t))];

  function lootTableSection(t) {
    const asked = tokens.filter((x) => !cat.name.toLowerCase().includes(x));
    const isHit = (r) => asked.length > 0 && asked.every((x) => r.item.toLowerCase().includes(x));
    const short = 14;
    let showAll = false;
    let filter = '';
    const list = h('ul', { class: 'tiers' });
    const more = h('button', { type: 'button', class: 'link-btn' });
    // Items that share a chance sit together on one line, so forty equal rows become one.
    const tier = (label, chance_, rows, take = rows.length) =>
      h(
        'li',
        { class: 'tier' },
        h('div', { class: 'tier-head' }, chance(label, chance_), rows.length > 1 ? h('span', { class: 'tier-n' }, `${rows.length} items`) : null),
        h(
          'div',
          { class: 'tier-items' },
          rows.slice(0, take).map((r) => h('span', { class: `item-ref${isHit(r) ? ' hit' : ''}` }, lootIcon(r), itemLink(itemOf(r.id), r.item))),
          take < rows.length ? h('span', { class: 'tier-rest' }, `and ${rows.length - take} more`) : null,
        ),
      );
    const render = () => {
      const words = tokensOf(filter);
      const rows = words.length ? t.rows.filter((r) => words.every((w) => `${r.item} ${r.kind} ${game.rarities[r.rarity]}`.toLowerCase().includes(w))) : t.rows;
      const tiers = [];
      for (const r of rows) {
        const label = formatChance(r.chance);
        const last = tiers[tiers.length - 1];
        if (last && last.label === label) last.rows.push(r);
        else tiers.push({ label, chance: r.chance, rows: [r] });
      }
      // The short view shows about fourteen items: whole tiers first, then the start of the next one.
      let shown = tiers.map((x) => ({ ...x, take: x.rows.length }));
      if (!showAll && !words.length) {
        shown = [];
        let n = 0;
        for (const x of tiers) {
          const hit = x.rows.some(isHit);
          if (n >= short && !hit) continue;
          const even = (v) => v - (v % 2);
          const take = hit ? x.rows.length : Math.min(x.rows.length, Math.max(4, even(short - n)));
          const rowsFirst = hit ? [...x.rows.filter(isHit), ...x.rows.filter((r) => !isHit(r))] : x.rows;
          shown.push({ ...x, rows: rowsFirst, take: hit ? Math.min(rowsFirst.length, Math.max(x.rows.filter(isHit).length, 6)) : take });
          n += take;
        }
      }
      if (brief && !showAll) {
        // The items worth knowing about: what turns up at least once in a hundred openings, and what was searched for.
        const likely = t.rows.filter((r) => r.chance >= 1).slice(0, 10);
        const top = likely.length >= 5 || t.rows.length <= 8 ? (t.rows.length <= 8 ? t.rows : likely) : t.rows.slice(0, 5);
        const picked = [...top, ...t.rows.filter((r) => isHit(r) && !top.includes(r)).slice(0, 6)];
        const line = (r, always) =>
          h('li', { class: isHit(r) ? 'hit' : '' }, lootIcon(r), h('span', { class: 'loot-name' }, itemLink(itemOf(r.id), r.item)), always ? h('span', { class: 'loot-always' }, 'Always') : chance(formatChance(r.chance), r.chance));
        list.className = 'loot brief';
        filterBox.hidden = true;
        setKids(list, t.always.map((r) => line(r, true)), picked.map((r) => line(r, false)));
        const rest = t.rows.length - picked.length;
        more.hidden = rest <= 0;
        more.textContent = `Show all ${t.rows.length} items`;
        return;
      }
      list.className = 'tiers';
      filterBox.hidden = t.rows.length <= short;
      setKids(
        list,
        !words.length && t.always.length ? tier('Always', null, t.always) : null,
        shown.map((x) => tier(x.label, x.chance, x.rows, x.take)),
        rows.length ? null : h('li', { class: 'muted' }, 'No item matches.'),
      );
      more.hidden = Boolean(words.length) || (!brief && !showAll && shown.length === tiers.length && shown.every((x) => x.take === x.rows.length));
      more.textContent = showAll ? 'Show fewer' : `Show all ${t.rows.length} items`;
    };
    more.addEventListener('click', () => {
      showAll = !showAll;
      render();
    });
    const filterBox = h('input', {
      type: 'search',
      class: 'loot-filter',
      placeholder: 'Filter items, for example egg or rare',
      'aria-label': 'Filter items',
      oninput: (e) => {
        filter = e.target.value;
        render();
      },
    });
    const per = cat.loose ? 'Chance each time something lies here' : `Chance of at least one ${cat.enemy ? 'per kill' : 'per opening'}`;
    render();
    if (brief) {
      return h(
        'section',
        { class: 'block loot-block' },
        h(
          'h3',
          { class: 'loot-head', title: `${per}. Read from the game files${gameDate() ? `, ${gameDate()}` : ''}.` },
          h('span', null, tables.length > 1 ? `Loot table ${t.table}` : cat.loose ? (cat.kind && cat.kind !== 'Common' ? 'What lies here' : shortName(cat)) : cat.enemy ? 'Drops' : 'Loot', h('small', null, String(t.rows.length + t.always.length))),
          h('span', null, cat.loose ? 'Chance' : cat.enemy ? 'Per kill' : 'Per opening'),
        ),
        filterBox,
        list,
        more,
      );
    }
    return h(
      'section',
      { class: 'block' },
      h(
        'h3',
        { class: 'loot-title' },
        h('span', null, tables.length > 1 ? `Loot table ${t.table}` : cat.loose ? `Loose loot: ${cat.short}` : cat.enemy ? `What ${article(cat)} can drop` : `What ${article(cat)} can hold`),
      ),
      h('p', { class: 'muted table-note', title: `Read from the game files, ${gameDate()}` }, `${t.rows.length + t.always.length} ${t.rows.length + t.always.length === 1 ? 'item' : 'items'}. ${per}, from the game files.`),
      t.rows.length > short ? filterBox : null,
      h('div', { class: 'tier-cols', 'aria-hidden': 'true' }, h('span', null, 'Chance'), h('span', null, 'Item')),
      list,
      more,
    );
  }
}

// What a spawner can let out: the enemies of its group and how often each one comes.
function spawnsSection(cat) {
  if (!cat.spawns) return null;
  const row = ([id, pct]) => {
    const enemy = state.categories.get(id);
    return h(
      'li',
      null,
      enemy ? typeIcon(enemy) : h('span', { class: 'seal', 'aria-hidden': 'true' }, String(id).slice(0, 1)),
      h('span', { class: 'loot-name' }, enemy ? h('a', { class: 'item-link', href: `#/type/${encodeURIComponent(enemy.id)}` }, enemy.name) : id),
      chance(formatChance(pct), pct),
    );
  };
  return h(
    'section',
    { class: 'block loot-block' },
    h('h3', { class: 'loot-head', title: 'The chance that one spawn of this group is that enemy, from the game files' }, h('span', null, 'Can spawn', h('small', null, String(cat.spawns.length))), h('span', null, 'Per spawn')),
    h('ul', { class: 'loot brief spawn-list' }, cat.spawns.map(row), cat.nothing ? h('li', { class: 'none-row' }, h('span', { class: 'seal empty', 'aria-hidden': 'true' }), h('span', { class: 'loot-name' }, 'Nothing'), chance(formatChance(cat.nothing), cat.nothing)) : null),
  );
}

function renderView(m) {
  if (!m) {
    closeDrawer();
    return;
  }
  const cat = categoryOf(m);
  const tokens = tokensOf(state.query);
  const media = m.media || [];
  const ownSpawn = m.spawnChance !== null && m.spawnChance !== undefined;
  const spawn = spawnOf(m);
  const inner = innerOf(m);
  const fromGame = cat.holds ? inner.flatMap((e) => gameLoot(e)) : gameLoot(cat);
  const quest = questOf(m.quest);
  // A game spot that holds one kind is named after it: "Basilisk – Rapier", not "Loose loot".
  const lone = m.game && inner.length === 1 ? inner[0] : null;
  const face = lone || cat;
  const group = (state.groups.find((g) => g.items.includes(face)) || { group: '' }).group;

  // The short facts at the top: how often it is there, what it costs and how much it holds. One or two words each;
  // the long form is the tooltip.
  const facts = [];
  if (spawn !== null) {
    facts.push({
      label: cat.holds ? 'Something here' : 'Spawn chance',
      value: formatSpawn(spawn),
      hint: m.game ? (m.ownChance ? 'set for this spot' : cat.holds ? 'of the time' : 'for this type') : ownSpawn ? 'reported here' : 'for this type',
      title: m.game && m.ownChance ? 'This spot has its own spawn chance in the level files of the game' : ownSpawn && !m.game ? 'Reported for this spot' : 'From the game files',
    });
  } else if (fromGame.length && !cat.enemy && !cat.holds) {
    facts.push({ label: 'Spawn chance', value: 'Always', hint: 'no spawn roll', title: 'The game files give this type no spawn roll' });
  }
  if (cat.spawns && cat.nothing) facts.push({ label: 'Stays empty', value: formatChance(cat.nothing), hint: 'per spawn', title: 'The chance that a spawn of this group lets nothing out' });
  if (cat.spawns) facts.push({ label: 'Enemies', value: String(cat.spawns.length), hint: 'possible' });
  if (inner.length > 1) facts.push({ label: 'Kinds', value: String(inner.length), hint: 'noted here' });
  if (inner.length < 2 && fromGame.length === 1 && !lone) {
    const [t] = fromGame;
    facts.push({ label: cat.enemy ? 'Drops' : 'Holds', value: t.min === t.max ? String(t.min) : `${t.min}–${t.max}`, hint: t.max === 1 ? 'item' : 'items', title: `${t.rows.length} different items are possible` });
  }
  if (m.keyItem) {
    const key = itemOf(m.keyItem);
    facts.push({ label: cat.locked ? 'Opens with' : 'Costs', key: true, value: h('span', { class: 'fact-key' }, key ? itemIcon(key) : icon('key', 16), itemLink(key, m.keyItem)) });
  } else if (cat.key) {
    facts.push({ label: 'When locked', key: true, value: h('span', { class: 'fact-key' }, itemOf(cat.key) ? itemIcon(itemOf(cat.key)) : icon('key', 16), itemLink(itemOf(cat.key), cat.key)) });
  }

  const title = m.title || (lone ? shortName(lone) : cat.spawner ? shortName(cat) : cat.name);
  const where = m.game ? (m.place ? (m.dungeon ? `${m.place}, underground` : m.place) : 'In the open') : null;
  const kindLine = lone ? (lone.kind && lone.kind !== 'Common' ? `Loose ${lone.kind.toLowerCase()}` : 'Loose loot') : cat.spawner ? 'Enemy spawner' : m.title ? cat.name : m.game ? group : null;
  const subtitle = [kindLine, where, !lone ? innerNames(m) || null : null].filter(Boolean).join(' · ') || null;
  const page = face.sources && (face.sources.length || face.spawns) ? `#/type/${encodeURIComponent(face.id)}` : null;

  drawer.hidden = false;
  drawer.replaceChildren(
    drawerHeader(face, title, subtitle, closeDrawer, (anchor) => openPointMenu(m, anchor)),
    h(
      'div',
      { class: 'drawer-body' },
      sceneDef(m.mapId) ? h('button', { type: 'button', class: 'show-3d', onclick: () => showIn3d(m) }, icon('cube', 15), 'Show in 3D') : null,
      facts.length
        ? h('dl', { class: `facts n${Math.min(facts.length, 4)}` }, facts.map((f) => h('div', { class: `fact${f.key ? ' is-key' : ''}`, title: f.title || null }, h('dt', null, f.label), h('dd', null, f.value), f.hint ? h('small', null, f.hint) : null)))
        : null,
      quest ? h('a', { class: 'quest-tag', href: `#/quest/${encodeURIComponent(quest.id)}` }, icon('ledger', 16), h('span', { class: 'quest-tag-text' }, h('small', null, `Quest · ${quest.npc}`), h('strong', null, quest.n)), icon('next', 15)) : null,
      m.notes ? h('section', { class: 'block note-block' }, h('h3', null, 'Notes'), h('p', { class: 'notes' }, m.notes)) : null,
      cat.spawnNote && !ownSpawn ? h('p', { class: 'muted game-note' }, cat.spawnNote) : null,
      cat.locked && !m.keyItem ? h('p', { class: 'muted game-note' }, store.canEdit() ? 'No key chosen yet. Edit the point to pick the key it needs.' : 'Nobody has noted which key this needs yet.') : null,
      media.length ? gallery(media) : null,
      lootTable('Loot at this spot', m.loot, tokens),
      lootTable(`Reported for every ${cat.name.toLowerCase()}`, state.categoryLoot[m.categoryId], tokens),
      spawnsSection(cat),
      cat.holds ? innerSections(cat, inner, tokens) : gameLootSection(cat, tokens, { brief: true }),
      !media.length && !(m.loot || []).length && !m.notes && !m.keyItem && !quest && spawn === null && !fromGame.length && !cat.holds && !cat.spawns
        ? h('p', { class: 'muted' }, 'No details yet.')
        : null,
      h(
        'footer',
        { class: 'drawer-foot' },
        page ? h('a', { class: 'foot-link', href: page }, cat.enemy ? (cat.boss ? 'Where it spawns and the quests that need it' : 'Where it spawns') : `All about ${face.spawner || face.loose ? 'this kind' : `the ${shortName(face)}`}`, icon('next', 14)) : null,
        m.game
          ? h('button', { type: 'button', class: 'foot-link foot-add', onclick: () => (store.canEdit() ? startSpotNote(m) : openSignIn()) }, icon(m.note ? 'edit' : 'plus', 14), store.canEdit() ? noteLabel(m) : 'Sign in to add a picture or a note')
          : null,
        m.game ? h('p', { class: 'foot-note' }, `This spot is read from the game files${gameDate() ? `, ${gameDate()}` : ''}. Pictures and notes on it are added by people.`) : fromGame.length ? h('p', { class: 'foot-note' }, `Loot read from the game files${gameDate() ? `, ${gameDate()}` : ''}.`) : null,
      ),
    ),
  );
}

/* ---------------------------------------------------------------- media */

async function mediaUrl(item) {
  const pending = state.edit && state.edit.pending.get(item.id);
  if (pending) return pending.url;
  return store.mediaUrl(item);
}

// The small picture of a file. Lists show this one, so the full file is fetched only when it is opened.
async function thumbUrl(item) {
  const pending = state.edit && state.edit.pending.get(item.id);
  if (pending) return pending.thumbUrl || (item.kind === 'image' ? pending.url : '');
  return store.thumbUrl(item);
}

function mediaThumb(item, onOpen) {
  const btn = h('button', { type: 'button', class: `thumb ${item.kind}`, onclick: onOpen, 'aria-label': `Open ${item.kind}` });
  if (item.kind === 'image') {
    const img = h('img', { alt: '', loading: 'lazy', decoding: 'async' });
    thumbUrl(item).then((url) => (img.src = url));
    btn.append(img);
  } else if (item.kind === 'video') {
    const play = h('span', { class: 'play' }, icon('play', 22));
    thumbUrl(item).then(async (poster) => {
      if (poster) {
        btn.prepend(h('img', { alt: '', loading: 'lazy', decoding: 'async', src: poster }));
        return;
      }
      // An older clip without a poster: let the browser show its first frame.
      const video = h('video', { muted: true, preload: 'metadata', playsInline: true });
      video.src = `${await mediaUrl(item)}#t=0.1`;
      btn.prepend(video);
    });
    btn.append(play);
  } else {
    const yt = youTubeId(item.src);
    if (yt) btn.append(h('img', { alt: '', loading: 'lazy', src: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` }), h('span', { class: 'play' }, icon('play', 22)));
    else btn.append(h('span', { class: 'link-thumb' }, icon('link', 22)));
  }
  return btn;
}

function gallery(media) {
  return h(
    'div',
    { class: `gallery${media.length === 1 ? ' single' : ''}` },
    media.map((item, i) => mediaThumb(item, () => openLightbox(media, i))),
  );
}

async function openLightbox(media, index) {
  const box = $('#lightbox');
  const show = async (i) => {
    index = (i + media.length) % media.length;
    const item = media[index];
    const url = await mediaUrl(item);
    let content;
    if (item.kind === 'image') content = h('img', { src: url, alt: '' });
    else if (item.kind === 'video') content = h('video', { src: url, controls: true, autoplay: true, playsInline: true });
    else {
      const yt = youTubeId(item.src);
      content = yt
        ? h('iframe', {
            src: `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1`,
            allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
            title: 'Video',
          })
        : h('a', { class: 'btn primary', href: item.src, target: '_blank', rel: 'noopener noreferrer' }, 'Open link in a new tab');
    }
    setKids(
      box,
      h('button', { type: 'button', class: 'icon-btn lb-close', 'aria-label': 'Close', onclick: closeLightbox }, icon('close', 22)),
      media.length > 1 ? h('button', { type: 'button', class: 'icon-btn lb-prev', 'aria-label': 'Previous', onclick: () => show(index - 1) }, icon('prev', 26)) : null,
      h('div', { class: 'lb-stage', onclick: (e) => e.target === e.currentTarget && closeLightbox() }, content),
      media.length > 1 ? h('button', { type: 'button', class: 'icon-btn lb-next', 'aria-label': 'Next', onclick: () => show(index + 1) }, icon('next', 26)) : null,
      media.length > 1 ? h('p', { class: 'lb-count' }, `${index + 1} / ${media.length}`) : null,
    );
  };
  box.hidden = false;
  box.step = (d) => media.length > 1 && show(index + d);
  await show(index);
}

function closeLightbox() {
  const box = $('#lightbox');
  box.hidden = true;
  box.replaceChildren();
}

const MAX_IMAGE_EDGE = 2048;
const THUMB_EDGE = 480;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

// Shrinks big screenshots and stores them as WebP to keep uploads small.
async function prepareImage(file) {
  if (file.type === 'image/gif') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));
    if (blob && (scale < 1 || blob.size < file.size)) return blob;
  } catch {
    /* keep the original file */
  }
  return file;
}

// Draws a picture or a video frame as a small WebP.
function shrink(source, width, height) {
  const scale = Math.min(1, THUMB_EDGE / Math.max(width, height, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.72));
}

// A thumbnail for a picture, or a still frame for a clip. Null when the browser cannot read the file.
async function makeThumb(blob, kind) {
  try {
    if (kind === 'image') {
      const bitmap = await createImageBitmap(blob);
      return await shrink(bitmap, bitmap.width, bitmap.height);
    }
    if (kind !== 'video') return null;
    return await new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const video = document.createElement('video');
      const done = (value) => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        resolve(value);
      };
      const timer = setTimeout(() => done(null), 5000);
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.onloadeddata = () => {
        video.currentTime = Math.min(0.5, (video.duration || 1) / 2);
      };
      video.onseeked = () => shrink(video, video.videoWidth, video.videoHeight).then(done, () => done(null));
      video.onerror = () => done(null);
      video.src = url;
    });
  } catch {
    return null;
  }
}

async function addFiles(files) {
  if (!state.edit) return;
  for (const file of files) {
    let kind;
    let blob;
    if (file.type.startsWith('image/')) {
      kind = 'image';
      blob = await prepareImage(file);
    } else if (file.type.startsWith('video/')) {
      if (file.size > MAX_VIDEO_BYTES) {
        toast(`${file.name} is larger than 50 MB. Trim the clip or add a link instead.`, 'error');
        continue;
      }
      kind = 'video';
      blob = file;
    } else {
      toast(`${file.name} is not an image or a video.`, 'error');
      continue;
    }
    const thumb = await makeThumb(blob, kind);
    if (!state.edit) return;
    const id = crypto.randomUUID();
    state.edit.pending.set(id, { blob, thumb, url: URL.createObjectURL(blob), thumbUrl: thumb ? URL.createObjectURL(thumb) : '' });
    state.edit.marker.media.push({ id, kind });
  }
  if (state.edit) state.edit.renderMedia();
}

function addLink(raw) {
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    toast('That does not look like a link.', 'error');
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    toast('Only http and https links can be added.', 'error');
    return false;
  }
  const path = url.pathname.toLowerCase();
  let kind = 'link';
  if (/\.(png|jpe?g|webp|gif|avif)$/.test(path)) kind = 'image';
  else if (/\.(mp4|webm|mov)$/.test(path)) kind = 'video';
  state.edit.marker.media.push({ id: crypto.randomUUID(), kind, src: url.href });
  state.edit.renderMedia();
  return true;
}

/* ----------------------------------------------------------------- edit */

// "from" is a game spot to start from: a point of your own on the same place, for a note or a picture.
function startNew(categoryId, pos, from = null) {
  if (state.edit && !cancelEdit()) return;
  rememberCategory(categoryId);
  if (state.selectedId) closeDrawer();
  state.selectedId = null;
  markSelected();
  beginEdit(
    { id: crypto.randomUUID(), mapId: state.mapId, x: pos.x, y: pos.y, categoryId, title: '', spawnChance: null, keyItem: (from && from.keyItem) || null, enemies: from ? [...(from.enemies || [])] : [], quest: state.questDraft, notes: '', loot: [], media: [] },
    true,
  );
  state.questDraft = null;
}

function startEdit(m) {
  beginEdit(clone(m), false);
}

// Pictures and notes on a spot of the game files: a short form, saved as a note that names the spot.
const noteLabel = (spot) => (spot.note ? 'Edit pictures and notes' : 'Add a picture or a note');
function startSpotNote(spot) {
  if (state.edit && !cancelEdit()) return;
  if (state.selectedId !== spot.id) select(spot.id);
  const marker = spot.note
    ? clone(spot.note)
    : { id: crypto.randomUUID(), mapId: spot.mapId, x: spot.x, y: spot.y, categoryId: spot.categoryId, title: '', spawnChance: null, keyItem: spot.keyItem || null, enemies: [...(spot.enemies || [])], quest: null, notes: '', loot: [], media: [], spot: spot.id };
  beginEdit(marker, !spot.note, spot);
}

function beginEdit(marker, isNew, spot = null) {
  marker.loot = marker.loot || [];
  marker.media = marker.media || [];
  state.edit = {
    marker,
    isNew,
    spot,
    original: clone(marker),
    originalMedia: clone(marker.media),
    categoryLoot: clone(state.categoryLoot[marker.categoryId] || []),
    categoryLootDirty: false,
    dirty: isNew && !spot,
    pending: new Map(),
    renderMedia: () => {},
  };
  syncPins();
  if (!spot) attachDraftPin();
  renderEdit();
  renderHint();
  revealOnMap(toLatLng(marker.x, marker.y));
}

// While editing, the pin can be dragged to fine-tune the position.
function attachDraftPin() {
  const { marker, isNew } = state.edit;
  if (draftPin && draftPin.isDraft) draftPin.remove();
  if (isNew) {
    draftPin = L.marker(toLatLng(marker.x, marker.y), { icon: pinIcon(marker), draggable: true, zIndexOffset: 1000 }).addTo(map);
    draftPin.isDraft = true;
  } else {
    draftPin = pins.get(marker.id);
    draftPin.setIcon(pinIcon(marker));
    draftPin.setZIndexOffset(1000);
    draftPin.dragging.enable();
  }
  draftPin.getElement().classList.add('selected', 'editing');
  draftPin.off('dragend');
  draftPin.on('dragend', () => {
    const pos = fromLatLng(draftPin.getLatLng());
    Object.assign(state.edit.marker, pos);
    draftPin.setLatLng(toLatLng(pos.x, pos.y));
    state.edit.dirty = true;
  });
}

function endEdit() {
  const edit = state.edit;
  if (!edit) return;
  for (const p of edit.pending.values()) URL.revokeObjectURL(p.url);
  if (draftPin) {
    if (draftPin.isDraft) draftPin.remove();
    else if (draftPin.dragging) draftPin.dragging.disable();
  }
  draftPin = null;
  state.edit = null;
  refreshPin(edit.marker.id);
  renderHint();
}

// Returns false when the user chose to keep editing.
function cancelEdit() {
  const edit = state.edit;
  if (!edit) return true;
  if (edit.dirty && !window.confirm('Discard your changes to this point?')) return false;
  endEdit();
  if (edit.spot && state.markers.has(edit.spot.id)) {
    state.selectedId = edit.spot.id;
    renderView(state.markers.get(edit.spot.id));
    markSelected();
  } else if (edit.isNew) closeDrawer();
  else {
    const m = state.markers.get(edit.marker.id);
    if (m) {
      state.selectedId = m.id;
      renderView(m);
      markSelected();
    } else closeDrawer();
  }
  return true;
}

const cleanLoot = (list) =>
  list
    .map((l) => ({ item: (l.item || '').trim(), chance: l.chance === null || l.chance === '' || Number.isNaN(Number(l.chance)) ? null : clamp(Number(l.chance), 0, 100) }))
    .filter((l) => l.item);

function lootEditor(list, onChange) {
  const wrap = h('div', { class: 'loot-edit' });
  const render = (focusLast) => {
    wrap.replaceChildren(
      ...list.map((row, i) =>
        h(
          'div',
          { class: 'loot-row' },
          h('input', {
            type: 'text',
            value: row.item || '',
            placeholder: 'Item, for example Eggs',
            list: 'known-items',
            'aria-label': 'Item',
            oninput: (e) => {
              row.item = e.target.value;
              onChange();
            },
          }),
          h('input', {
            type: 'number',
            min: '0',
            max: '100',
            step: 'any',
            value: row.chance ?? '',
            placeholder: '%',
            'aria-label': 'Chance in percent',
            oninput: (e) => {
              row.chance = e.target.value === '' ? null : Number(e.target.value);
              onChange();
            },
          }),
          h(
            'button',
            {
              type: 'button',
              class: 'icon-btn',
              'aria-label': 'Remove item',
              onclick: () => {
                list.splice(i, 1);
                onChange();
                render();
              },
            },
            icon('close', 16),
          ),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'link-btn',
          onclick: () => {
            list.push({ item: '', chance: null });
            render(true);
          },
        },
        '+ Add item',
      ),
    );
    if (focusLast) wrap.querySelector('.loot-row:last-of-type input').focus();
  };
  render();
  return wrap;
}

function renderEdit() {
  const edit = state.edit;
  const m = edit.marker;
  const touch = () => {
    edit.dirty = true;
  };

  const headSlot = h('div');
  const sharedSlot = h('div');
  const mediaSlot = h('div', { class: 'media-edit' });

  const renderHead = () => {
    const cat = categoryOf(m);
    if (edit.spot) {
      const lone = innerOf(edit.spot).length === 1 ? innerOf(edit.spot)[0] : null;
      headSlot.replaceChildren(drawerHeader(lone || cat, lone ? shortName(lone) : cat.spawner ? shortName(cat) : cat.name, 'Pictures and notes on this spot', cancelEdit));
      return;
    }
    headSlot.replaceChildren(drawerHeader(cat, edit.isNew ? `New ${cat.name.toLowerCase()}` : `Edit ${markerName(edit.original)}`, 'Drag the pin to move it', cancelEdit));
  };

  const spawnInput = h('input', {
    type: 'number',
    min: '0',
    max: '100',
    step: 'any',
    value: m.spawnChance ?? '',
    oninput: (e) => {
      m.spawnChance = e.target.value === '' ? null : clamp(Number(e.target.value), 0, 100);
      touch();
    },
  });

  const keyInput = h('input', {
    type: 'text',
    list: 'known-keys',
    value: m.keyItem || '',
    maxLength: 80,
    oninput: (e) => {
      m.keyItem = e.target.value.trim() || null;
      touch();
      draftPin.setIcon(pinIcon(m));
      draftPin.getElement().classList.add('selected', 'editing');
      renderKeys();
    },
  });

  // Every key in the game as a button, so a door or a chest gets the exact name.
  const keyLabel = h('span', null);
  const keyPicker = h('div', { class: 'key-picker' });
  let allKeys = false;
  const renderKeys = () => {
    const cat = categoryOf(m);
    const common = ['Bronze Key', 'Silver Key', 'Gold Key'];
    const keys = itemsOfType('Key').sort((a, b) => common.includes(b.n) - common.includes(a.n) || (common.includes(a.n) ? a.r - b.r : a.n.localeCompare(b.n)));
    const current = (m.keyItem || '').toLowerCase();
    const shown = cat.locked || allKeys ? keys : keys.filter((k) => common.includes(k.n) || k.n === cat.key || k.n.toLowerCase() === current);
    keyLabel.textContent = cat.locked ? 'Key it needs' : 'Key it costs to open (optional)';
    keyInput.placeholder = cat.locked
      ? 'Pick a key below, or type its name'
      : cat.key
        ? `Leave empty if it opens freely. Locked ones take the ${cat.key}`
        : 'Leave empty if it opens freely';
    setKids(
      keyPicker,
      shown.map((k) => {
        const active = k.n.toLowerCase() === current;
        return h(
          'button',
          {
            type: 'button',
            class: `key-chip${active ? ' active' : ''}`,
            'data-item': k.id,
            'aria-pressed': String(active),
            onclick: () => {
              keyInput.value = active ? '' : k.n;
              keyInput.dispatchEvent(new Event('input'));
            },
          },
          itemIcon(k),
          k.n,
          active ? icon('check', 13) : null,
        );
      }),
      shown.length < keys.length
        ? h(
            'button',
            {
              type: 'button',
              class: 'link-btn',
              onclick: () => {
                allKeys = true;
                renderKeys();
              },
            },
            `All ${keys.length} keys`,
          )
        : null,
    );
  };

  // What a point holds: the kinds of loose loot seen at the spot. There are many, so the common ones show and the rest are found by typing.
  const spawnLabel = h('span', null);
  const keyField = h('div', { class: 'field' }, keyLabel, keyInput, keyPicker);
  const innerLabel = h('span', null);
  const innerPicker = h('div', { class: 'key-picker' });
  const innerNote = h('p', { class: 'muted inner-note' });
  const innerFilter = h('input', { type: 'search', class: 'loot-filter', 'aria-label': 'Find a kind', oninput: () => renderInner() });
  const innerField = h('div', { class: 'field inner-field' }, innerLabel, innerFilter, innerPicker, innerNote);
  const renderInner = () => {
    const cat = categoryOf(m);
    const text = HOLDS[cat.holds];
    innerField.hidden = !text;
    keyField.hidden = Boolean(text);
    spawnLabel.textContent = text ? text.chance : 'Spawn chance at this spot (%)';
    if (!text) return;
    innerLabel.textContent = text.field;
    innerFilter.placeholder = text.filter;
    const all = innerTypes(cat);
    const chosen = new Set(m.enemies || []);
    const words = tokensOf(innerFilter.value);
    const found = words.length ? all.filter((e) => words.every((w) => `${e.name} ${e.kind || ''}`.toLowerCase().includes(w))) : all.filter((e) => !e.kind || e.kind === 'Common');
    const shown = all.filter((e) => chosen.has(e.id) || found.slice(0, 24).includes(e));
    const rest = all.length - all.filter((e) => !e.kind || e.kind === 'Common').length;
    innerNote.textContent = words.length ? (found.length > 24 ? `${found.length} match, the first 24 are shown.` : found.length ? '' : 'No kind matches.') : rest ? `Type to find one of the ${rest} spots that hold a certain weapon, schema, recipe or note.` : '';
    innerNote.hidden = !innerNote.textContent;
    setKids(
      innerPicker,
      shown.map((e) =>
        h(
          'button',
          {
            type: 'button',
            class: `key-chip${chosen.has(e.id) ? ' active' : ''}`,
            'aria-pressed': String(chosen.has(e.id)),
            title: e.kind && e.kind !== 'Common' ? `${e.kind}: ${shortName(e)}` : shortName(e),
            onclick: () => {
              chosen.has(e.id) ? chosen.delete(e.id) : chosen.add(e.id);
              m.enemies = all.map((x) => x.id).filter((id) => chosen.has(id));
              touch();
              draftPin.setIcon(pinIcon(m));
              draftPin.getElement().classList.add('selected', 'editing');
              renderInner();
            },
          },
          typeIcon(e),
          shortName(e),
          chosen.has(e.id) ? icon('check', 13) : null,
        ),
      ),
    );
  };

  const questField = h(
    'label',
    { class: 'field' },
    'Part of a quest (optional)',
    h(
      'select',
      {
        onchange: (e) => {
          m.quest = e.target.value || null;
          touch();
        },
      },
      h('option', { value: '' }, 'No quest'),
      questOptions().map((g) => h('optgroup', { label: g.npc }, g.list.map((o) => h('option', { value: o.id, selected: o.id === m.quest }, o.name)))),
    ),
  );

  const renderShared = () => {
    const cat = categoryOf(m);
    renderKeys();
    renderInner();
    const known = cat.spawn !== null && cat.spawn !== undefined;
    spawnInput.placeholder = known ? `Leave empty to use the game value, ${formatSpawn(cat.spawn)}` : 'Leave empty if unknown';
    if (gameLoot(cat).length) {
      sharedSlot.replaceChildren(h('p', { class: 'muted game-note' }, `Loot and chances for every ${cat.name} come from the game files.`));
      return;
    }
    sharedSlot.replaceChildren(
      h(
        'details',
        { class: 'shared', open: edit.categoryLoot.length > 0 },
        h('summary', null, `Loot in every ${cat.name.toLowerCase()}`),
        h('p', { class: 'muted' }, `Shared by all ${cat.name.toLowerCase()} points on every map.`),
        lootEditor(edit.categoryLoot, () => {
          edit.categoryLootDirty = true;
          touch();
        }),
      ),
    );
  };

  edit.renderMedia = () => {
    touch();
    mediaSlot.replaceChildren(
      ...m.media.map((item, i) =>
        h(
          'div',
          { class: 'media-item' },
          mediaThumb(item, () => openLightbox(m.media, i)),
          h(
            'button',
            {
              type: 'button',
              class: 'icon-btn remove',
              'aria-label': 'Remove',
              onclick: () => {
                m.media.splice(i, 1);
                edit.renderMedia();
              },
            },
            icon('close', 16),
          ),
        ),
      ),
    );
  };

  const fileInput = h('input', {
    type: 'file',
    accept: 'image/*,video/*',
    multiple: true,
    hidden: true,
    onchange: (e) => {
      addFiles([...e.target.files]);
      e.target.value = '';
    },
  });
  const linkInput = h('input', { type: 'url', placeholder: 'Or paste a link to a clip', 'aria-label': 'Link to a clip or image' });
  const dropzone = h(
    'button',
    {
      type: 'button',
      class: 'dropzone',
      onclick: () => fileInput.click(),
      ondragover: (e) => {
        e.preventDefault();
        dropzone.classList.add('over');
      },
      ondragleave: () => dropzone.classList.remove('over'),
      ondrop: (e) => {
        e.preventDefault();
        dropzone.classList.remove('over');
        addFiles([...e.dataTransfer.files]);
      },
    },
    h('strong', null, 'Add screenshots or clips'),
    h('span', null, 'Click, drop files here, or paste with Ctrl+V'),
  );

  const saveBtn = h('button', { type: 'submit', class: 'btn primary' }, edit.isNew && !edit.spot ? 'Add point' : 'Save');
  const only = (field) => (edit.spot ? null : field);

  const form = h(
    'form',
    {
      class: 'drawer-form',
      onsubmit: (e) => {
        e.preventDefault();
        saveEdit(saveBtn);
      },
    },
    h(
      'div',
      { class: 'drawer-body' },
      only(h(
        'label',
        { class: 'field' },
        'Type',
        h(
          'select',
          {
            onchange: (e) => {
              m.categoryId = e.target.value;
              edit.categoryLoot = clone(state.categoryLoot[m.categoryId] || []);
              edit.categoryLootDirty = false;
              touch();
              draftPin.setIcon(pinIcon(m));
              draftPin.getElement().classList.add('selected', 'editing');
              renderHead();
              renderShared();
            },
          },
          state.groups.map((g) =>
            h('optgroup', { label: g.group }, g.items.map((c) => h('option', { value: c.id, selected: c.id === m.categoryId }, c.name))),
          ),
        ),
      )),
      only(h(
        'label',
        { class: 'field' },
        'Name (optional)',
        h('input', {
          type: 'text',
          value: m.title,
          maxLength: 120,
          placeholder: categoryOf(m).holds ? HOLDS[categoryOf(m).holds].name : categoryOf(m).locked ? 'For example Cellar door, east wing' : 'For example Kitchen, north wall',
          oninput: (e) => {
            m.title = e.target.value;
            touch();
          },
        }),
      )),
      only(innerField),
      only(h('label', { class: 'field' }, spawnLabel, spawnInput)),
      only(keyField),
      only(questField),
      h('div', { class: 'field' }, h('span', null, 'Screenshots and clips'), mediaSlot, dropzone, fileInput,
        h(
          'div',
          { class: 'link-row' },
          linkInput,
          h(
            'button',
            {
              type: 'button',
              class: 'btn small',
              onclick: () => {
                if (linkInput.value.trim() && addLink(linkInput.value)) linkInput.value = '';
              },
            },
            'Add link',
          ),
        ),
      ),
      only(h('div', { class: 'field' }, h('span', null, 'Loot at this spot'), lootEditor(m.loot, touch))),
      only(sharedSlot),
      h(
        'label',
        { class: 'field' },
        'Notes',
        h('textarea', {
          rows: edit.spot ? 5 : 3,
          value: m.notes,
          placeholder: edit.spot ? 'Where exactly it is, how to get there, what to watch out for…' : 'How to get there, what to watch out for…',
          oninput: (e) => {
            m.notes = e.target.value;
            touch();
          },
        }),
      ),
    ),
    h(
      'footer',
      { class: 'drawer-actions' },
      saveBtn,
      h('button', { type: 'button', class: 'btn', onclick: cancelEdit }, 'Cancel'),
      edit.isNew ? null : h('button', { type: 'button', class: 'btn danger', onclick: () => deleteMarker(m.id) }, edit.spot ? 'Remove' : 'Delete'),
    ),
  );

  linkInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (linkInput.value.trim() && addLink(linkInput.value)) linkInput.value = '';
    }
  });

  renderHead();
  renderShared();
  const wasDirty = edit.dirty;
  edit.renderMedia();
  edit.dirty = wasDirty;

  drawer.hidden = false;
  drawer.replaceChildren(headSlot, form);
  if (edit.isNew && !edit.spot) form.querySelector('input[type="text"]').focus({ preventScroll: true });
}

async function saveEdit(button) {
  const edit = state.edit;
  const m = edit.marker;
  button.disabled = true;
  button.textContent = 'Saving…';
  try {
    const media = [];
    for (const item of m.media) {
      const pending = edit.pending.get(item.id);
      media.push(pending ? await store.uploadMedia(pending.blob, item.kind, m.id, pending.thumb) : item);
    }
    // A note on a game spot with nothing left in it is taken away instead of saved empty.
    if (edit.spot && !media.length && !m.notes.trim()) {
      if (!edit.isNew) {
        await store.deleteMarker(m.id);
        takeOut(m.id);
      }
      for (const old of edit.originalMedia) store.deleteMedia(old).catch(() => {});
      endEdit();
      refreshPin(edit.spot.id);
      select(edit.spot.id);
      toast(edit.isNew ? 'Nothing to save' : 'Pictures and notes removed');
      return;
    }
    const saved = await store.saveMarker({ ...m, title: m.title.trim(), notes: m.notes.trim(), loot: cleanLoot(m.loot), media });
    const shown = putMarker(saved);
    if (shown !== saved) refreshPin(shown.id);

    if (edit.categoryLootDirty) {
      const loot = cleanLoot(edit.categoryLoot);
      await store.saveCategoryLoot(m.categoryId, loot);
      state.categoryLoot[m.categoryId] = loot;
    }
    for (const old of edit.originalMedia) {
      if (!media.some((x) => x.id === old.id)) store.deleteMedia(old).catch(() => {});
    }

    endEdit();
    refreshKnownItems();
    renderFilters();
    select(shown.id);
    toast(edit.isNew && !edit.spot ? 'Point added' : 'Saved');
  } catch (err) {
    console.error(err);
    toast(`Could not save: ${err.message || err}`, 'error');
    button.disabled = false;
    button.textContent = edit.isNew && !edit.spot ? 'Add point' : 'Save';
  }
}

async function deleteMarker(id) {
  // A note on a game spot is not on the map itself: it is found through its spot.
  const spot = state.markers.get(spotNotes.get(id));
  const m = spot ? spot.note : state.markers.get(id);
  if (!m || !window.confirm(spot ? 'Remove the pictures and notes from this spot? This cannot be undone.' : `Delete "${markerName(m)}"? This cannot be undone.`)) return;
  try {
    await store.deleteMarker(id);
    for (const item of m.media || []) store.deleteMedia(item).catch(() => {});
    takeOut(id);
    if (state.edit && state.edit.marker.id === id) endEdit();
    if (spot) {
      refreshPin(spot.id);
      select(spot.id);
      renderFilters();
      toast('Pictures and notes removed');
      return;
    }
    if (state.selectedId === id) closeDrawer();
    syncPins();
    refreshKnownItems();
    renderFilters();
    renderResults();
    renderHint();
    toast('Point deleted');
  } catch (err) {
    toast(`Could not delete: ${err.message || err}`, 'error');
  }
}

/* -------------------------------------------------------- export/import */

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

async function exportData() {
  const markers = [];
  for (const point of state.markers.values()) {
    // A game spot is not exported, the pictures and notes people put on it are.
    const m = point.game ? point.note : point;
    if (!m) continue;
    const media = [];
    for (const item of m.media || []) {
      if (item.blobId) {
        const blob = await store.mediaBlob(item);
        if (blob) media.push({ id: item.id, kind: item.kind, data: await blobToDataUrl(blob) });
      } else media.push(item);
    }
    markers.push({ ...m, media });
  }
  const payload = { app: 'hungerhelper', version: 1, exportedAt: new Date().toISOString(), markers, categoryLoot: state.categoryLoot };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: 'application/json' }));
  const a = h('a', { href: url, download: `hungerhelper-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importData(file) {
  if (!store.canEdit()) {
    toast('Sign in before importing.', 'error');
    return;
  }
  try {
    const payload = JSON.parse(await file.text());
    if (payload.app !== 'hungerhelper' || !Array.isArray(payload.markers)) throw new Error('This is not a Hunger Sater export.');
    let count = 0;
    for (const raw of payload.markers) {
      if (!raw || typeof raw.x !== 'number' || typeof raw.y !== 'number' || !raw.mapId || !raw.categoryId) continue;
      const id = /^[0-9a-f-]{36}$/i.test(raw.id || '') ? raw.id : crypto.randomUUID();
      const media = [];
      for (const item of Array.isArray(raw.media) ? raw.media : []) {
        if (typeof item.data === 'string' && item.data.startsWith('data:')) {
          const blob = await (await fetch(item.data)).blob();
          const kind = item.kind === 'video' ? 'video' : 'image';
          media.push(await store.uploadMedia(blob, kind, id, await makeThumb(blob, kind)));
        } else if (typeof item.src === 'string' && /^https?:\/\//.test(item.src)) {
          media.push({
            id: item.id || crypto.randomUUID(),
            kind: ['image', 'video', 'link'].includes(item.kind) ? item.kind : 'link',
            src: item.src,
            path: item.path,
            ...(typeof item.thumb === 'string' && /^https?:\/\//.test(item.thumb) ? { thumb: item.thumb, thumbPath: item.thumbPath } : {}),
          });
        }
      }
      const saved = await store.saveMarker({
        id,
        mapId: String(raw.mapId),
        x: clamp(raw.x, 0, 1),
        y: clamp(raw.y, 0, 1),
        categoryId: state.aliases.get(String(raw.categoryId)) || String(raw.categoryId),
        title: String(raw.title || '').slice(0, 120),
        spawnChance: typeof raw.spawnChance === 'number' ? clamp(raw.spawnChance, 0, 100) : null,
        keyItem: typeof raw.keyItem === 'string' && raw.keyItem.trim() ? raw.keyItem.trim().slice(0, 80) : null,
        enemies: Array.isArray(raw.enemies) ? raw.enemies.filter((x) => typeof x === 'string').slice(0, 30) : [],
        quest: typeof raw.quest === 'string' && questOf(raw.quest) ? raw.quest : null,
        notes: String(raw.notes || ''),
        loot: cleanLoot(Array.isArray(raw.loot) ? raw.loot : []),
        media,
        ...(typeof raw.spot === 'string' && /^s-[\w-]{1,80}$/.test(raw.spot) ? { spot: raw.spot } : {}),
      });
      putMarker(saved);
      count += 1;
    }
    for (const [categoryId, loot] of Object.entries(payload.categoryLoot || {})) {
      if (!Array.isArray(loot) || !loot.length) continue;
      const cleaned = categoryId.startsWith(PRICE) ? cleanPrices(loot) : cleanLoot(loot);
      await store.saveCategoryLoot(categoryId, cleaned);
      state.categoryLoot[categoryId] = cleaned;
    }
    refreshKnownItems();
    renderFilters();
    renderResults();
    syncPins();
    renderHint();
    toast(`Imported ${count} ${count === 1 ? 'point' : 'points'}`);
  } catch (err) {
    toast(`Import failed: ${err.message || err}`, 'error');
  }
}

/* -------------------------------------------------------------- sign in */

function openSignIn() {
  $('#signin-error').hidden = true;
  $('#signin').showModal();
}

function initSignIn() {
  const dialog = $('#signin');
  $('#signin-cancel').addEventListener('click', () => dialog.close());
  $('#signin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await store.signIn(form.email.value.trim(), form.password.value);
      form.reset();
      dialog.close();
      toast('Signed in');
    } catch (err) {
      $('#signin-error').textContent = err.message || 'Could not sign in.';
      $('#signin-error').hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
}

/* ----------------------------------------------------------------- hash */

// What vendors paid for an item is kept beside the loot that is reported for a type, under a key of its own,
// so the shared table needs no new column.
const PRICE = 'price:';
const cleanPrices = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((p) => p && typeof p.vendor === 'string' && Number.isFinite(Number(p.price)) && Number(p.price) > 0)
    .map((p) => ({ vendor: p.vendor.slice(0, 60), price: Math.round(Number(p.price)), rep: typeof p.rep === 'string' ? p.rep.slice(0, 20) : '', at: typeof p.at === 'string' ? p.at.slice(0, 10) : '' }))
    .slice(0, 80);

const mapHash = () => `#/${state.mapId}${state.selectedId ? `/${state.selectedId}` : ''}`;

// Types that can give an item, best chance first. The game data does not change while the page is open, so it is read once.
let dropIndex = null;
function dropsOf(item) {
  if (!dropIndex) {
    dropIndex = new Map();
    for (const cat of state.categories.values()) {
      const best = new Map();
      for (const t of gameLoot(cat)) {
        for (const r of t.always) if (!best.has(r.id) || !best.get(r.id).always) best.set(r.id, { cat, chance: r.chance, always: true });
        for (const r of t.rows) if (!best.has(r.id) || (!best.get(r.id).always && best.get(r.id).chance < r.chance)) best.set(r.id, { cat, chance: r.chance, always: false });
      }
      for (const [id, row] of best) dropIndex.set(id, [...(dropIndex.get(id) || []), row]);
    }
    for (const list of dropIndex.values()) list.sort((x, y) => y.always - x.always || y.chance - x.chance || x.cat.name.localeCompare(y.cat.name));
  }
  return dropIndex.get(item.id) || [];
}

// The label of the way back from an item or a vendor, from the page it was opened on.
const backLabelFor = (hash) => (/^#\/quest\//.test(hash) ? 'Back to the quest' : /^#\/quests/.test(hash) ? 'Back to the quests' : /^#\/schemas/.test(hash) ? 'Back to the Schemas' : /^#\/items/.test(hash) ? 'Back to the items' : isHomeHash(hash) ? 'Back to Home' : 'Back to the map');
const isHomeHash = (hash) => /^#?\/?(home)?$/.test(hash || '');

function showItem(id, backTo) {
  const page = $('#item-page');
  closeContextMenu();
  const item = renderItemPage(page, id, {
    drops: dropsOf,
    opens: (it) => [...state.categories.values()].filter((cat) => cat.key === it.n),
    keyPoints: (it) => [...state.markers.values()].filter((m) => m.keyItem && m.keyItem.toLowerCase() === it.n.toLowerCase()).length,
    typeIcon,
    typePoints: (cat) => typePoints(cat).length,
    onShowType: showOnlyType,
    formatChance,
    dateText: gameDate(),
    backLabel: backLabelFor(backTo),
    onBack: () => {
      location.hash = backTo;
    },
    // What vendors paid: read by everyone, written by whoever may edit the map.
    prices: (it) => cleanPrices(state.categoryLoot[PRICE + it.id]),
    canEdit: () => store.canEdit(),
    onSignIn: openSignIn,
    savePrices: async (it, list) => {
      const cleaned = cleanPrices(list);
      await store.saveCategoryLoot(PRICE + it.id, cleaned);
      state.categoryLoot[PRICE + it.id] = cleaned;
    },
    onError: (err) => toast(`Could not save: ${err.message || err}`, 'error'),
    onPlan: (it) => {
      planFor(it);
      location.hash = mapHash();
    },
    onShowOnMap: (it) => {
      state.only = null;
      const search = $('#search');
      search.value = it.n;
      search.dispatchEvent(new Event('input'));
      renderOnly();
      location.hash = mapHash();
    },
  });
  state.itemId = id;
  page.hidden = false;
  page.scrollTop = 0;
  document.title = `${item ? item.n : 'Item'} · Hunger Sater`;
}

function showVendor(id, backTo) {
  const page = $('#item-page');
  closeContextMenu();
  const v = renderVendorPage(page, id, {
    backLabel: backLabelFor(backTo),
    onBack: () => {
      location.hash = backTo;
    },
  });
  state.itemId = `vendor:${id}`;
  page.hidden = false;
  page.scrollTop = 0;
  document.title = `${v ? v.n : 'Vendor'} · Hunger Sater`;
}

// Quests that have to do with an enemy: the ones that ask for its trophy, then the ones that name it.
function questsFor(cat) {
  const out = [];
  const trophies = gameItems(cat).rows.filter((r) => r.kind === 'Trophy' && itemOf(r.id));
  for (const q of catalogue.quests) {
    let why = null;
    for (const s of q.ob) {
      if (s.k !== 'fetch' && s.k !== 'deposit') continue;
      for (const [i, count] of s.it || []) {
        const row = trophies.find((r) => itemOf(r.id).ix === i);
        if (row) why = ['needs ', String(count), '\u00d7 ', itemLink(itemOf(row.id)), `, which drops ${formatChance(row.chance)} of the time`];
      }
    }
    const name = new RegExp(`\\b${cat.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (!why && name.test([q.n, q.d, ...q.ob.map((s) => s.t)].join('\n'))) why = ['names it: ', (q.ob.find((s) => name.test(s.t)) || { t: q.n }).t];
    if (why) out.push({ q, why });
  }
  return out;
}

// The page of a type that the game files know: an enemy, a container or a kind of loose loot.
function showType(id, backTo) {
  const page = $('#item-page');
  closeContextMenu();
  const cat = state.categories.get(state.aliases.get(id) || id);
  const back = h('button', { type: 'button', class: 'btn ghost back', onclick: () => (location.hash = backTo) }, icon('back', 16), backLabelFor(backTo));
  const bar = h('header', { class: 'page-bar' }, h('div', { class: 'page-bar-inner' }, back, pageSearch()));
  state.itemId = `type:${id}`;
  page.hidden = false;
  page.scrollTop = 0;
  document.title = `${cat ? cat.name : 'Type'} \u00b7 Hunger Sater`;
  if (!cat) {
    setKids(page, bar, h('div', { class: 'page-inner' }, h('p', { class: 'muted' }, 'There is no type with that name.')));
    return;
  }
  const points = typePoints(cat);
  const loot = gameItems(cat).rows;
  const spawners = cat.spawners || [];
  const spawnerCat = (name) => [...state.categories.values()].find((c) => c.spawner && c.short === name);
  // Where the type stands: every spot when there are few, otherwise a count for each map with its busiest places.
  const mapName = (id) => (state.maps.find((x) => x.id === id) || { name: id }).name;
  const whereOf = (m) => (m.game ? (m.place ? (m.dungeon ? `${m.place}, underground` : m.place) : 'In the open') : m.title || areaOf(m));
  const byMap = state.maps.map((def) => ({ def, list: points.filter((m) => m.mapId === def.id) })).filter((x) => x.list.length);
  const whereBlock = !points.length
    ? null
    : h(
        'section',
        { class: 'page-block' },
        h('h2', null, 'On the maps'),
        h(
          'div',
          { class: 'sub wide' },
          h('h3', null, points.length === 1 ? '1 spot' : `${points.length.toLocaleString('en')} spots on ${byMap.length === 1 ? '1 map' : `${byMap.length} maps`}`),
          cat.enemy ? h('p', { class: 'muted' }, 'These are the spawners that can let it out. A spawner does not always spawn, and most of the time it lets out something else.') : null,
          points.length <= 12
            ? h(
                'ul',
                { class: 'drops where-list' },
                points.map((m) =>
                  h('li', null, h('span', { class: 'seal', 'aria-hidden': 'true' }, icon('pin', 15)), h('span', { class: 'drop-name' }, h('a', { class: 'quest-link', href: `#/${m.mapId}/${m.id}` }, whereOf(m)), h('small', null, mapName(m.mapId))), spawnOf(m) !== null ? chance(formatSpawn(spawnOf(m)), Array.isArray(spawnOf(m)) ? spawnOf(m)[1] : spawnOf(m)) : null),
                ),
              )
            : h(
                'ul',
                { class: 'drops where-list' },
                byMap.map(({ def, list }) => {
                  const tally = new Map();
                  for (const m of list) tally.set(whereOf(m), (tally.get(whereOf(m)) || 0) + 1);
                  const top = [...tally].sort((a, b) => b[1] - a[1]).slice(0, 4);
                  return h(
                    'li',
                    null,
                    h('span', { class: 'seal', 'aria-hidden': 'true' }, icon('pin', 15)),
                    h('span', { class: 'drop-name' }, h('span', { class: 'drop-title' }, def.name), h('small', null, top.map(([name, n]) => `${name} ${n}`).join(' \u00b7 '))),
                    h('button', { type: 'button', class: 'btn ghost small', onclick: () => showOnlyType(cat, def.id) }, `Show ${list.length.toLocaleString('en')}`),
                  );
                }),
              ),
        ),
      );
  const quests = cat.enemy ? questsFor(cat) : [];
  const group = (state.groups.find((g) => g.items.includes(cat)) || { group: '' }).group;
  const facts = [];
  if (spawners.length) facts.push({ label: 'Spawns', value: formatChance(spawners[0][1]), hint: `of the time at a spawner of the group \u201c${spawners[0][0]}\u201d` });
  else if (cat.spawn !== null && cat.spawn !== undefined) facts.push({ label: 'Spawn chance', value: formatSpawn(cat.spawn), hint: 'from the game files' });
  if (cat.spawns && cat.nothing) facts.push({ label: 'Stays empty', value: formatChance(cat.nothing), hint: 'of its spawns' });
  if (cat.spawns) facts.push({ label: 'Can spawn', value: String(cat.spawns.length), hint: cat.spawns.length === 1 ? 'enemy' : 'different enemies' });
  if (loot.length) facts.push({ label: cat.enemy ? 'Can drop' : cat.loose ? 'Can be' : 'Can hold', value: String(loot.length), hint: loot.length === 1 ? 'item' : 'different items' });
  facts.push({ label: 'On the maps', value: points.length.toLocaleString('en'), hint: cat.enemy ? (points.length === 1 ? 'spawner for it' : 'spawners for it') : points.length === 1 ? 'spot' : 'spots' });
  const about = cat.boss
    ? `One of the two bosses in the game. ${cat.name} does not have a place of its own: now and then it takes the place of an ordinary enemy, at the chances below.`
    : cat.loose
      ? 'Loose loot lies in the open, not in a container. Every spot draws from one list, and this is one of them. The spots that use it are read from the level files and stand on the maps.'
      : cat.spawner
        ? 'Every enemy spawner in a level belongs to a group, and the group decides what comes out. This is one of the groups; its spawners are read from the level files.'
        : cat.spawnNote || null;
  setKids(
    page,
    bar,
    h(
      'div',
      { class: 'page-inner' },
      h(
        'div',
        { class: 'page-head' },
        h(
          'div',
          { class: 'page-plate' },
          h(
            'div',
            { class: 'plate-main' },
            h('span', { class: `item-icon huge type-seal${cat.img ? '' : ' none'}` }, cat.img ? picture(cat.img) : null),
            h(
              'div',
              { class: 'page-titles' },
              h('p', { class: 'page-kind' }, h('span', null, cat.boss ? 'Boss' : cat.enemy ? 'Enemy' : cat.spawner ? 'Enemy spawner' : cat.loose ? 'Loose loot' : 'Container'), cat.loose ? (cat.kind && cat.kind !== 'Common' ? h('span', null, `${cat.kind} spot`) : null) : group && group !== 'Enemies' ? h('span', null, group) : null),
              h('h1', { class: shortName(cat).length > 22 ? 'long' : shortName(cat).length > 12 ? 'mid' : '' }, shortName(cat)),
              about ? h('p', { class: 'page-desc' }, about) : null,
            ),
            h(
              'div',
              { class: 'page-actions' },
              h('button', { type: 'button', class: 'btn ink', onclick: () => showOnlyType(cat) }, icon('pin', 16), points.length ? 'Show on the map' : 'Not on a map yet'),
            ),
          ),
          h('dl', { class: 'hero-facts' }, facts.map((f) => h('div', { class: 'fact' }, h('dt', null, f.label), h('dd', null, f.value), h('small', null, f.hint)))),
        ),
      ),
      spawners.length
        ? h(
            'section',
            { class: 'page-block' },
            h('h2', null, 'Where it spawns'),
            h(
              'div',
              { class: 'sub wide' },
              h('h3', null, spawners.length === 1 ? 'In 1 spawner group' : `In ${spawners.length} spawner groups, best first`),
              h('p', { class: 'muted' }, 'Every enemy spawner belongs to a group, and the group decides what comes out of it. The figure is the chance that one spawn of the group is this enemy. Open a group to see where its spawners stand.'),
              shortList(
                spawners.map(([name, pct]) =>
                  h(
                    'li',
                    null,
                    h('span', { class: 'seal', 'aria-hidden': 'true' }, name.slice(0, 1)),
                    h('span', { class: 'drop-name' }, spawnerCat(name) ? h('a', { class: 'quest-link drop-title', href: `#/type/${encodeURIComponent(spawnerCat(name).id)}` }, name) : h('span', { class: 'drop-title' }, name), h('small', null, spawnerCat(name) ? `spawner group \u00b7 ${typePoints(spawnerCat(name)).length} on the maps` : 'spawner group')),
                    chance(formatChance(pct), pct),
                  ),
                ),
                8,
                'drops',
              ),
            ),
          )
        : null,
      quests.length
        ? h(
            'section',
            { class: 'page-block' },
            h('h2', null, 'Quests'),
            h(
              'div',
              { class: 'sub wide' },
              h('h3', null, quests.length === 1 ? 'Part of 1 quest' : `Part of ${quests.length} quests`),
              h('ul', { class: 'plain' }, quests.map(({ q, why }) => h('li', null, h('a', { class: 'quest-link', href: `#/quest/${encodeURIComponent(q.id)}` }, q.n), h('small', null, ` ${q.npc}${q.k === 'story' ? '' : `, ${q.k}`} \u00b7 `), why))),
            ),
          )
        : null,
      cat.spawns ? h('section', { class: 'page-block' }, h('h2', null, 'What comes out'), h('div', { class: 'sub wide' }, spawnsSection(cat))) : null,
      whereBlock,
      loot.length ? h('section', { class: 'page-block type-loot' }, h('h2', null, cat.enemy ? 'What it drops' : cat.loose ? 'What can lie there' : 'What it holds'), h('div', { class: 'type-loot-body' }, gameLootSection(cat, []))) : null,
      h('p', { class: 'muted page-foot' }, `Read from the game files${gameDate() ? `, ${gameDate()}` : ''}. Names are the ones the game shows.`),
    ),
  );
}

// The Schemas section: every cosmetic schema and the best place to look for it.
function showSchemas() {
  closeContextMenu();
  const mapName = (id) => (state.maps.find((x) => x.id === id) || { name: id }).name;
  renderSchemasPage($('#schemas-page'), {
    drops: dropsOf,
    formatChance,
    typeIcon,
    dateText: gameDate(),
    // Where the spots of a loose loot kind lie, from the level files.
    spotsOf: (cat) => typePoints(cat).map((m) => ({ href: `#/${m.mapId}/${m.id}`, map: mapName(m.mapId), place: m.game ? (m.place ? (m.dungeon ? `${m.place}, underground` : m.place) : 'in the open') : m.title || '' })),
  });
  document.title = 'Schemas \u00b7 Hunger Sater';
}

function hideItem() {
  if (!state.itemId) return;
  state.itemId = null;
  const page = $('#item-page');
  page.hidden = true;
  page.replaceChildren();
}

// The quests section: the list of all quests, or one quest.
let questListScroll = 0;
function showQuests(id) {
  const page = $('#quest-page');
  closeContextMenu();
  const wasList = state.questPage === 'list';
  if (wasList && id) questListScroll = page.scrollTop;
  const mapName = (mapId) => (state.maps.find((x) => x.id === mapId) || { name: mapId }).name;
  const ctx = {
    mapHref: mapHash,
    toast,
    canEdit: () => store.canEdit(),
    maps: () => state.maps,
    // A quest's points, numbered in the order they were added, map by map.
    points: (questId) =>
      [...state.markers.values()]
        .filter((m) => m.quest === questId && state.maps.some((x) => x.id === m.mapId))
        .sort((a, b) => state.maps.findIndex((x) => x.id === a.mapId) - state.maps.findIndex((x) => x.id === b.mapId) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.id.localeCompare(b.id))
        .map((m, n) => {
          const cat = categoryOf(m);
          const key = m.keyItem ? itemOf(m.keyItem) : null;
          return {
            id: m.id,
            no: n + 1,
            mapId: m.mapId,
            x: m.x,
            y: m.y,
            name: markerName(m),
            where: [cat.name !== markerName(m) ? cat.name : null, mapName(m.mapId)].filter(Boolean).join(' · '),
            notes: m.notes,
            media: m.media || [],
            key: m.keyItem ? { label: cat.locked ? 'Opens with' : 'Costs', node: h('span', { class: 'fact-key' }, key ? itemIcon(key) : icon('key', 16), itemLink(key, m.keyItem)) } : null,
          };
        }),
    thumb: mediaThumb,
    openMedia: openLightbox,
    openPoint: (markerId) => {
      const m = state.markers.get(markerId);
      if (m) location.hash = `#/${m.mapId}/${m.id}`;
    },
    onShowOnMap: (q) => {
      const first = [...state.markers.values()].find((m) => m.quest === q.id);
      state.only = null;
      const search = $('#search');
      search.value = q.n;
      search.dispatchEvent(new Event('input'));
      renderOnly();
      location.hash = first ? `#/${first.mapId}` : mapHash();
    },
    onAddMarker: (q) => {
      state.questDraft = q.id;
      state.only = null;
      state.selectedId = null;
      renderFilters();
      syncPins();
      renderOnly();
      location.hash = `#/${state.mapId}`;
    },
  };
  if (id) {
    const q = renderQuestPage(page, id, ctx);
    document.title = `${q ? q.n : 'Quest'} · Hunger Sater`;
  } else {
    renderQuestsPage(page, ctx);
    document.title = 'Quests · Hunger Sater';
  }
  state.questPage = id || 'list';
  page.hidden = false;
  page.scrollTop = id ? 0 : questListScroll;
  if (!id) questListScroll = 0;
}

function hideQuests() {
  if (!state.questPage) return;
  state.questPage = null;
  const page = $('#quest-page');
  page.hidden = true;
  page.replaceChildren();
  renderQuestsLink();
}

// The figure beside "Quests" in the menu: how many items are still missing.
function renderQuestsLink() {
  const n = missingCount();
  const sub = $('#quests-sub');
  sub.textContent = n ? `${n.toLocaleString('en')} to find` : '';
  sub.title = n ? `${n.toLocaleString('en')} ${n === 1 ? 'item is' : 'items are'} still missing for your quests` : '';
}

// Home: one search over everything, and the ways into the sections.
function showHome() {
  const mapName = (mapId) => (state.maps.find((x) => x.id === mapId) || { name: mapId }).name;
  renderHomePage($('#home-page'), {
    // No figure until the points have loaded: "no points yet" would be wrong for a moment.
    maps: () => state.maps.map((m) => ({ ...m, points: state.loaded ? [...state.markers.values()].filter((p) => p.mapId === m.id).length : null })),
    // Container, enemy and place types whose name holds every word, the ones placed on a map first.
    types: (words) =>
      [...state.categories.values()]
        .filter((cat) => words.every((w) => cat.name.toLowerCase().includes(w)))
        .map((cat) => ({ cat, n: typePoints(cat).length, kind: cat.boss ? 'Boss' : cat.enemy ? 'Enemy' : (state.groups.find((g) => g.items.includes(cat)) || { group: 'Type' }).group }))
        .sort((a, b) => (b.n > 0) - (a.n > 0) || a.cat.name.length - b.cat.name.length || a.cat.name.localeCompare(b.cat.name)),
    // Points with a name or a note of their own that holds every word.
    points: (words) =>
      [...state.markers.values()]
        .filter((m) => state.maps.some((x) => x.id === m.mapId) && (m.title || m.notes) && words.every((w) => `${m.title || ''}\n${m.notes || ''}`.toLowerCase().includes(w)))
        .map((m) => ({ href: `#/${m.mapId}/${m.id}`, name: markerName(m), cat: categoryOf(m), where: [categoryOf(m).name !== markerName(m) ? categoryOf(m).name : null, mapName(m.mapId)].filter(Boolean).join(' · ') })),
    typeIcon,
    typeHref: (cat) => (cat.sources ? `#/type/${encodeURIComponent(cat.id)}` : null),
    onShowType: showOnlyType,
    onRoute: openRoute,
  });
}

function openRoute() {
  if (!route.open) toggleRoute(true);
  if (state.view !== 'map') location.hash = mapHash();
}

// Marks the section in front in the menu and in the top bar of a phone.
function syncNav() {
  const section = state.view === 'item' ? (/^#\/quests?(\/|$)/.test(itemBackTo) ? 'quests' : /^#\/schemas/.test(itemBackTo) ? 'schemas' : /^#\/items/.test(itemBackTo) ? 'items' : isHomeHash(itemBackTo) ? 'home' : 'map') : state.view;
  for (const [id, name] of [['nav-home', 'home'], ['nav-map', 'map'], ['quests-link', 'quests'], ['nav-items', 'items'], ['nav-schemas', 'schemas']]) {
    const el = $(`#${id}`);
    el.classList.toggle('active', section === name);
    if (section === name) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  }
  $('#nav-map').href = mapHash();
  const def = state.maps.find((m) => m.id === state.mapId);
  if (state.view === 'home') document.title = pageTitle;
  else if (state.view === 'map') document.title = `${def ? def.name : 'Map'} \u00b7 Hunger Sater`;
  $('#topbar-map').textContent = state.view === 'map' ? (def ? def.name : '') : state.view === 'home' ? 'Home' : state.view === 'quests' ? 'Quests' : state.view === 'schemas' ? 'Schemas' : state.view === 'items' ? 'Items' : state.itemId && state.itemId.startsWith('vendor:') ? 'Vendor' : state.itemId && state.itemId.startsWith('type:') ? (state.categories.get(state.itemId.slice(5)) || {}).enemy ? 'Enemy' : 'Type' : 'Item';
}

function setView(view) {
  const was = state.view;
  state.view = view;
  document.body.dataset.view = view;
  $('#home-page').hidden = view !== 'home';
  $('#schemas-page').hidden = view !== 'schemas';
  if (view !== 'schemas') $('#schemas-page').replaceChildren();
  $('#items-page').hidden = view !== 'items';
  if (view !== 'items') $('#items-page').replaceChildren();
  if (view !== 'item') hideItem();
  if (view !== 'quests' && view !== 'item') hideQuests();
  if (view === 'map' && was !== 'map' && map) map.invalidateSize();
  if (three) three.pause(view !== 'map');
  syncNav();
}

function writeHash() {
  if (state.view !== 'map') return;
  const next = mapHash();
  if (location.hash !== next) history.replaceState(null, '', next);
  lastHash = next;
  syncNav();
}

function readHash() {
  const [, mapId, markerId] = location.hash.split('/');
  return { mapId, markerId };
}

let lastHash = '';
// Where "Back" on an item or a vendor leads: the page it was opened from.
let itemBackTo = '#/';
function applyHash() {
  const { mapId, markerId } = readHash();
  const from = lastHash;
  lastHash = location.hash;
  if (mapId === 'item' || mapId === 'vendor' || mapId === 'type') {
    if (!/^#\/(item|vendor|type)\//.test(from)) itemBackTo = from || '#/';
    if (state.questPage === 'list') questListScroll = $('#quest-page').scrollTop;
    $('#quest-page').hidden = true;
    if (mapId === 'item') showItem(decodeURIComponent(markerId || ''), itemBackTo);
    else if (mapId === 'type') showType(decodeURIComponent(markerId || ''), itemBackTo);
    else showVendor(decodeURIComponent(markerId || ''), itemBackTo);
    setView('item');
    return;
  }
  if (mapId === 'schemas') {
    showSchemas();
    setView('schemas');
    return;
  }
  if (mapId === 'items') {
    closeContextMenu();
    const page = $('#items-page');
    renderItemsPage(page, { type: markerId ? decodeURIComponent(markerId) : null, dateText: gameDate() });
    // A category opens at its top; coming back from an item, the list is where it was left.
    if (!/^#\/item\//.test(from)) page.scrollTop = 0;
    document.title = 'Items \u00b7 Hunger Sater';
    setView('items');
    return;
  }
  if (mapId === 'quests' || mapId === 'quest') {
    // From the menu or from Home the section opens on its first tab; coming back from a quest or an item keeps the tab.
    if (mapId === 'quests' && !/^#\/(quests?|item|vendor|type)(\/|$)/.test(from)) openOnQuests();
    showQuests(mapId === 'quest' ? decodeURIComponent(markerId || '') : null);
    setView('quests');
    return;
  }
  if (!mapId || mapId === 'home') {
    showHome();
    setView('home');
    return;
  }
  setView('map');
  renderHint();
  if (state.edit) return;
  if (mapId !== state.mapId && state.maps.some((m) => m.id === mapId)) showMap(mapId);
  if (markerId && state.markers.has(markerId)) select(markerId, { fly: true });
  else if (mapId === 'map' || !state.maps.some((m) => m.id === mapId)) writeHash();
}

/* ----------------------------------------------------------------- boot */

// The spots of the level files (data/spots.json) join the points as read-only ones. A row is
// [type, x, y, place, spawn chance, key]: x and y in ten-thousandths of the sheet, the rest only when they say something.
function loadSpots(spots) {
  if (!spots) return;
  for (const def of state.maps) {
    const places = spots.places[def.id] || [];
    (spots.maps[def.id] || []).forEach((row, n) => {
      const cat = state.categories.get(spots.types[row[0]]);
      if (!cat) return;
      const place = row[3] >= 0 ? places[row[3]] : null;
      const id = `s-${def.id}-${n}`;
      state.markers.set(id, {
        id,
        mapId: def.id,
        x: row[1] / 10000,
        y: row[2] / 10000,
        game: true,
        // A loose loot spot is a Loose loot point that holds the one kind it draws from.
        categoryId: cat.loose ? 'loose-loot' : cat.id,
        enemies: cat.loose ? [cat.id] : [],
        spawnChance: row[4] ?? (cat.loose ? (cat.spawn ?? null) : null),
        ownChance: row[4] !== null && row[4] !== undefined,
        keyItem: row[5] >= 0 ? spots.keys[row[5]] : null,
        place: place ? place[0] : '',
        dungeon: Boolean(place && place[1]),
      });
    });
  }
  state.spotsDate = spots.generated || '';
  // The first time the spots are there, the common enemy spawners start hidden: there are hundreds on a map.
  if (!localStorage.getItem('hh.spots')) {
    localStorage.setItem('hh.spots', '1');
    for (const cat of state.categories.values()) if (cat.spawner && !/miniboss/i.test(cat.name)) state.hidden.add(cat.id);
    saveHidden();
  }
}

function onStoreEvent(event) {
  if (event.type === 'auth') {
    renderStatus();
    renderHint();
    if (state.selectedId && !state.edit) renderView(state.markers.get(state.selectedId));
    return;
  }
  if (event.type === 'category-loot') {
    state.categoryLoot[event.categoryId] = event.loot;
    // A price a friend just noted shows on the open item page.
    if (event.categoryId.startsWith(PRICE)) {
      refreshPrices(event.categoryId.slice(PRICE.length));
      return;
    }
  } else if (event.type === 'marker-upsert') {
    const editing = state.edit && state.edit.marker.id === event.marker.id;
    const shown = putMarker(event.marker);
    if (!editing) refreshPin(shown.id);
  } else if (event.type === 'marker-delete') {
    takeOut(event.id);
    if (state.selectedId === event.id && !state.edit) closeDrawer();
    syncPins();
  }
  refreshKnownItems();
  renderFilters();
  renderResults();
  renderHint();
  if (route.open) refreshRoute();
  if (state.selectedId && !state.edit && state.markers.has(state.selectedId)) renderView(state.markers.get(state.selectedId));
}

// The menu and the details panel can be dragged wider or narrower, and the widths are kept for next time.
// Double-click a handle to go back to the width it came with; the arrow keys move it too.
function initResizers() {
  const LIMITS = { sidebar: [264, 560, 328], drawer: [360, 820, 452] };
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('hh.widths') || '{}') || {};
  } catch {
    /* start with the widths of the design */
  }
  const keep = () => localStorage.setItem('hh.widths', JSON.stringify(saved));
  for (const [key, id, side] of [['sidebar', '#sidebar-resize', 1], ['drawer', '#drawer-resize', -1]]) {
    const el = $(id);
    const [lo, hi, initial] = LIMITS[key];
    const panel = () => (key === 'sidebar' ? $('#sidebar') : drawer);
    const set = (px) => {
      // Never so wide that the map or the page beside it is squeezed out.
      const w = px === null ? initial : Math.round(clamp(px, lo, Math.max(lo, Math.min(hi, window.innerWidth - 360))));
      document.documentElement.style.setProperty(`--${key}`, `${w}px`);
      if (px === null) delete saved[key];
      else saved[key] = w;
      el.setAttribute('aria-valuenow', String(w));
      if (key === 'sidebar' && map) map.invalidateSize({ pan: false });
    };
    el.setAttribute('aria-valuemin', String(lo));
    el.setAttribute('aria-valuemax', String(hi));
    el.setAttribute('aria-valuenow', String(saved[key] || initial));
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const from = e.clientX;
      const start = panel().getBoundingClientRect().width;
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
      document.body.classList.add('resizing');
      const move = (ev) => set(start + (ev.clientX - from) * side);
      const up = () => {
        el.classList.remove('dragging');
        document.body.classList.remove('resizing');
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        keep();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
    el.addEventListener('dblclick', () => {
      set(null);
      keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      set(panel().getBoundingClientRect().width + (e.key === 'ArrowRight' ? 16 : -16) * side);
      keep();
    });
  }
}

function initGlobalEvents() {
  const search = $('#search');
  $('#search-clear').addEventListener('click', () => {
    search.value = '';
    search.dispatchEvent(new Event('input'));
    search.focus();
  });
  search.addEventListener('input', () => {
    state.query = search.value;
    renderResults();
    renderFilters();
    syncPins();
    if (state.selectedId && !state.edit) renderView(state.markers.get(state.selectedId));
  });

  document.addEventListener('keydown', (e) => {
    // The search of the menu is on every page now: left empty with the focus still in it, it is not "typing".
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !(document.activeElement === search && !search.value && state.view !== 'map');
    if (!$('#lightbox').hidden) {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') $('#lightbox').step(-1);
      else if (e.key === 'ArrowRight') $('#lightbox').step(1);
      return;
    }
    if (state.view === 'home' || state.view === 'items') {
      if (e.key === '/' && !typing) {
        e.preventDefault();
        (state.view === 'home' ? focusHomeSearch : focusItemsSearch)();
      }
      if (state.view === 'home' || e.key !== 'Escape') return;
    }
    if (state.view !== 'map' && e.key !== 'Escape') return;
    if (e.key === '/' && !typing) {
      e.preventDefault();
      search.focus();
      search.select();
    } else if (e.key === 'Escape') {
      if ($('#signin').open) return;
      if (state.view !== 'map' && document.activeElement === search && search.value) {
        search.value = '';
        search.dispatchEvent(new Event('input'));
        return;
      }
      if (state.view === 'item') {
        location.hash = itemBackTo;
        return;
      }
      if (state.view === 'schemas') return;
      if (state.view === 'items') {
        if (/^#\/items\/./.test(location.hash) && !typing) location.hash = '#/items';
        return;
      }
      if (state.view === 'quests') {
        // The list is a section of its own; only a single quest has somewhere to go back to.
        if (state.questPage !== 'list' && !typing) location.hash = '#/quests';
        return;
      }
      if (state.only && !state.edit && !state.selectedId && $('#context-menu').hidden && !(document.activeElement === search && search.value)) {
        clearOnly();
        return;
      }
      if (state.questDraft && !state.edit) {
        state.questDraft = null;
        renderHint();
        return;
      }
      if (!$('#context-menu').hidden) closeContextMenu();
      else if (state.edit) cancelEdit();
      else if (document.activeElement === search && search.value) {
        search.value = '';
        search.dispatchEvent(new Event('input'));
      } else if (state.selectedId) closeDrawer();
      else if (three && three.free()) three.setFree(false);
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (!$('#context-menu').hidden && !e.target.closest('#context-menu')) closeContextMenu();
  });

  document.addEventListener('paste', (e) => {
    if (!state.edit) return;
    const files = [...(e.clipboardData ? e.clipboardData.files : [])].filter((f) => /^(image|video)\//.test(f.type));
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  });

  $('#import-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) importData(file);
  });

  // On a phone the sidebar is the menu from the left, or only the legend as a sheet from below.
  const openSidebar = (legendOnly = false) => {
    const side = $('#sidebar');
    side.style.transition = 'none';
    document.body.classList.toggle('legend-only', legendOnly);
    void side.offsetWidth;
    side.style.transition = '';
    document.body.classList.add('sidebar-open');
  };
  const closeSidebar = () => document.body.classList.remove('sidebar-open');
  const toggleSidebar = () => (document.body.classList.contains('sidebar-open') ? closeSidebar() : openSidebar());
  $('#sidebar-toggle').addEventListener('click', toggleSidebar);
  $('#sidebar-close').addEventListener('click', closeSidebar);
  $('#scrim').addEventListener('click', closeSidebar);
  let mapMenuWasOpen = false;
  $('#topbar-title').addEventListener('pointerdown', () => {
    mapMenuWasOpen = !$('#context-menu').hidden;
  });
  $('#topbar-title').addEventListener('click', (e) => {
    if (state.view !== 'map') toggleSidebar();
    else if (!mapMenuWasOpen) openMapMenu(e.currentTarget);
  });
  $('#topbar-brand').addEventListener('click', closeSidebar);
  initResizers();
  $('#legend-btn').addEventListener('click', () => openSidebar(true));
  // The menu: a section closes the phone menu behind it; the route planner lives in the menu, so it stays open.
  for (const id of ['#nav-home', '#nav-map', '#quests-link', '#nav-items', '#nav-schemas']) $(id).addEventListener('click', closeSidebar);
  document.querySelector('.brand').addEventListener('click', closeSidebar);
  $('#route-toggle').addEventListener('click', () => {
    if (state.view === 'map') toggleRoute();
    else openRoute();
  });
  $('#topbar-search').addEventListener('click', () => {
    openSidebar();
    setTimeout(() => $('#search').focus(), 250);
  });
  window.addEventListener('hashchange', applyHash);
  window.addEventListener('beforeunload', (e) => {
    if (state.edit && state.edit.dirty) e.preventDefault();
  });
}

async function boot() {
  const optional = (url) =>
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  const [maps, ownGroups, loot, spots] = await Promise.all([fetch('data/maps.json').then((r) => r.json()), fetch('data/categories.json').then((r) => r.json()), optional('data/loot.json'), optional('data/spots.json'), loadItems()]);
  // Types read from the game files come first; a group with the same name is merged.
  const gameGroups = loot ? loot.groups : [];
  // The files write names as "Maker - Thing"; the site sets them with a proper dash, as the item pages do.
  if (loot) for (const row of loot.items) row[0] = row[0].replace(/ - /g, ' \u2013 ');
  if (loot) Object.assign(game, { generated: loot.generated, rarities: loot.rarities, items: loot.items, tables: loot.tables, always: loot.always, sources: loot.sources });
  const ownNames = new Set(ownGroups.map((g) => g.group));
  const groups = [
    ...gameGroups.filter((g) => !ownNames.has(g.group)),
    ...ownGroups.map((g) => ({ ...g, items: [...(gameGroups.find((x) => x.group === g.group) || { items: [] }).items, ...g.items] })),
  ];
  state.maps = maps;
  state.groups = groups;
  for (const group of groups) {
    for (const cat of group.items) {
      // One colour for each group and a shape for each kind: round holds loot, a diamond is an enemy, a square is a place.
      if (GROUP_COLORS[group.group]) cat.color = GROUP_COLORS[group.group];
      cat.ring = GROUP_RINGS[group.group] || '';
      cat.shape = cat.enemy || cat.spawner || group.group === 'Enemies' ? 'diamond' : group.group === 'World' ? 'square' : 'round';
      // Small and large variants of the same container share a picture, so the pin itself is smaller or larger.
      cat.size = /^Small |\(small\)/.test(cat.name) ? 'sz-s' : cat.boss || /^Large |\(large\)/.test(cat.name) ? 'sz-l' : '';
      if (cat.loose) for (const k of ['name', 'short']) cat[k] = cat[k].replace(/ - /g, ' \u2013 ');
      state.categories.set(cat.id, cat);
      for (const old of cat.aliases || []) state.aliases.set(old, cat.id);
    }
  }
  loadSpots(spots);

  // Home needs nothing from the store, so it is there before the points have loaded.
  initQuests();
  onProgress(renderQuestsLink);
  renderQuestsLink();
  if (isHomeHash(location.hash)) {
    showHome();
    setView('home');
  }

  if (config.supabaseUrl && config.supabaseKey) await loadScript('vendor/supabase/supabase.js');
  store = createStore(config);
  await store.init();
  store.on(onStoreEvent);

  initMap();
  initSignIn();
  initGlobalEvents();
  initItemTips();
  initRoute({
    map: () => map,
    mapSize: () => mapSize,
    toLatLng,
    markers: () => [...state.markers.values()],
    mapId: () => state.mapId,
    mapName: (id) => (state.maps.find((x) => x.id === id) || { name: id }).name,
    isExit: (m) => m.categoryId === 'extraction',
    categoryOf,
    markerName,
    typeIcon,
    formatChance,
    chanceAt,
    dropsOf,
    select: (id) => select(id, { fly: true }),
    redrawPins,
  });
  renderStatus();

  // The map in the address, else the one that was open last time.
  const { mapId } = readHash();
  const lastMap = localStorage.getItem('hh.map');
  showMap(state.maps.some((m) => m.id === mapId) ? mapId : state.maps.some((m) => m.id === lastMap) ? lastMap : state.maps[0].id);

  try {
    const [markers, categoryLoot] = await Promise.all([store.listMarkers(), store.getCategoryLoot()]);
    for (const m of markers) putMarker(m);
    state.categoryLoot = categoryLoot;
    state.loaded = true;
  } catch (err) {
    console.error(err);
    toast(`Could not load points: ${err.message || err}`, 'error');
  }

  refreshKnownItems();
  renderFilters();
  syncPins();
  renderHint();
  applyHash();
  writeHash();
}

boot().catch((err) => {
  console.error(err);
  toast(`Something went wrong while loading: ${err.message || err}`, 'error');
});
