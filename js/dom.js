// Small DOM helpers shared by the modules.

export const $ = (sel) => document.querySelector(sel);

// Builds DOM nodes without innerHTML, so text typed by users is never parsed as markup.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== 'list') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  }
  return el;
}

// replaceChildren would print null as text, so drop empty entries first.
export function setKids(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
}

// Line icons drawn in a 24 px box. An entry is a path, or "c:cx,cy,r" for a circle.
const ICONS = {
  close: ['M6 6l12 12M18 6L6 18'],
  menu: ['M4 7h16M4 12h16M4 17h16'],
  plus: ['M12 5v14M5 12h14'],
  cube: ['M12 3.500l7.500 4.200v8.600L12 20.500l-7.500-4.200V7.700z', 'M4.500 7.700L12 12l7.500-4.300M12 12v8.500'],
  minus: ['M5 12h14'],
  fit: ['M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'],
  search: ['c:11,11,6.5', 'M16 16l4.5 4.5'],
  back: ['M19 12H5M11 6l-6 6 6 6'],
  next: ['M9 6l6 6-6 6'],
  prev: ['M15 6l-6 6 6 6'],
  key: ['c:8,15.5,3.5', 'M10.5 13L19 4.5M15.5 8l2.5 2.5M18 5.5l1.5 1.5'],
  route: ['c:6,18.5,2', 'c:18,5.5,2', 'M8 18.5h7.5a3.25 3.25 0 000-6.5h-7a3.25 3.25 0 010-6.5H16'],
  play: ['M8 5.5l11 6.5-11 6.5z'],
  link: ['M10 14a4 4 0 005.7 0l3-3A4 4 0 0013 5.3l-1 1M14 10a4 4 0 00-5.7 0l-3 3A4 4 0 0011 18.7l1-1'],
  flag: ['M6 21V4M6 4h11l-2.5 4 2.5 4H6'],
  pin: ['M12 21s6.5-5.600 6.5-11A6.5 6.5 0 005.5 10c0 5.400 6.5 11 6.5 11z', 'c:12,10,2.2'],
  skull: ['M5 11a7 7 0 0114 0c0 2.200-1 3.600-2.5 4.5V18h-9v-2.5C6 14.600 5 13.200 5 11z', 'M10 18v2.5M14 18v2.5', 'c:9.3,11.5,1.2', 'c:14.7,11.5,1.2'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  down: ['M6 9l6 6 6-6'],
  eye: ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', 'c:12,12,2.8'],
  more: ['c:5,12,1.3', 'c:12,12,1.3', 'c:19,12,1.3'],
  edit: ['M4.500 19.500h3.500L19 8.500 15.500 5 4.500 16z', 'M13.500 7l3.500 3.500'],
  trash: ['M5 7h14', 'M10 7V4.500h4V7', 'M7 7l.900 12.500h8.200L17 7'],
  ledger: ['M7 4h10a1.500 1.500 0 011.500 1.500v13a1.500 1.500 0 01-1.500 1.500H7a1.500 1.500 0 01-1.500-1.500v-13A1.500 1.500 0 017 4z', 'M9 9h6M9 12.500h6M9 16h3.500'],
  schema: ['M6.500 3.500h8.500l3 3v14H6.500z', 'M15 3.500v3h3', 'M12 10l2.400 3.250-2.400 3.250-2.400-3.250z'],
  box: ['M4.500 8.500L12 4.500l7.500 4v7L12 19.500l-7.500-4z', 'M4.500 8.500L12 12.500l7.500-4M12 12.500v7'],
  layers: ['M12 4l8.5 4.5L12 13 3.500 8.500z', 'M3.500 12.500L12 17l8.500-4.500', 'M3.500 16.500L12 21l8.500-4.500'],
  'eye-off': ['M4 4l16 16', 'M9.5 5.9A8.6 8.6 0 0112 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 01-2.6 3.4M6.2 7.6A15.6 15.6 0 002.5 12S6 18.5 12 18.5a8.7 8.7 0 003.6-.8', 'M10 10a2.8 2.8 0 004 4'],
};

export function icon(name, size = 18) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: `ico ico-${name}` })) svg.setAttribute(k, v);
  for (const part of ICONS[name] || []) {
    if (part.startsWith('c:')) {
      const [cx, cy, r] = part.slice(2).split(',');
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', cx);
      c.setAttribute('cy', cy);
      c.setAttribute('r', r);
      svg.append(c);
    } else {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', part);
      svg.append(path);
    }
  }
  return svg;
}

// A chance as a figure with a hairline gauge under it. The gauge uses a square-root scale, so the many
// small chances stay apart: the full line is 100%, half of it 25%, a tenth 1%. The table says so once.
export function chance(text, value) {
  const bar = h('span', { class: 'gauge', 'aria-hidden': 'true' });
  if (value !== null && value !== undefined) bar.style.setProperty('--p', `${Math.max(2, Math.min(100, Math.sqrt(Math.max(value, 0) / 100) * 100)).toFixed(1)}%`);
  return h('span', { class: 'chance', title: 'The line under the figure is a square-root scale: full width is 100%, half is 25%, a tenth is 1%' }, h('span', { class: 'loot-chance' }, text), value !== null && value !== undefined ? bar : null);
}
