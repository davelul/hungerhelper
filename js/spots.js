/* global L */
// The spots read from the level files are drawn as dots on one canvas. There are thousands of them on a map, and that many
// pins as page elements would stall it. A dot is redrawn on every move, so it stays sharp while the map zooms.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const INK = '#14110d';
const PAPER = '#f1e9d6';

// opts: { size() -> { w, h }, style(m) -> { color, shape }, label(m) -> string }
export function createSpotLayer(map, opts) {
  const canvas = L.DomUtil.create('canvas', 'spot-canvas leaflet-zoom-animated', map.getPane('overlayPane'));
  const pen = canvas.getContext('2d');
  const tip = L.tooltip({ direction: 'top', offset: [0, -9], className: 'spot-tip', opacity: 1 });
  let spots = [];
  let batches = [];
  let noted = [];
  let dim = false;
  let hover = null;
  let drawn = { center: null, zoom: 0 };

  // How far along the zoom range the map is, 0 to 1: dots grow as the map comes closer.
  const depth = () => clamp((map.getZoom() - map.getMinZoom()) / (map.getMaxZoom() - map.getMinZoom() || 1), 0, 1);
  const radius = () => 2.5 + 4.2 * depth();
  // Where the sheet lies in the view: a spot at (x, y) of the sheet is at (ax + x * sx, ay + y * sy).
  function frame() {
    const size = opts.size();
    const a = map.latLngToContainerPoint([0, 0]);
    const b = map.latLngToContainerPoint([-size.h, size.w]);
    return { ax: a.x, ay: a.y, sx: b.x - a.x, sy: b.y - a.y };
  }

  function trace(shape, x, y, r) {
    if (shape === 'diamond') {
      const d = r * 1.3;
      pen.moveTo(x, y - d);
      pen.lineTo(x + d, y);
      pen.lineTo(x, y + d);
      pen.lineTo(x - d, y);
      pen.closePath();
    } else if (shape === 'square') {
      pen.rect(x - r, y - r, r * 2, r * 2);
    } else {
      pen.moveTo(x + r, y);
      pen.arc(x, y, r, 0, Math.PI * 2);
    }
  }

  function draw() {
    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size.x * dpr) || canvas.height !== Math.round(size.y * dpr)) {
      canvas.width = Math.round(size.x * dpr);
      canvas.height = Math.round(size.y * dpr);
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
    }
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    drawn = { center: map.getCenter(), zoom: map.getZoom() };
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.clearRect(0, 0, size.x, size.y);
    if (!spots.length) return;
    const f = frame();
    const r = radius();
    const edge = r + 3;
    pen.globalAlpha = dim ? 0.28 : 1;
    pen.lineWidth = Math.max(1, r * 0.28);
    pen.strokeStyle = INK;
    for (const batch of batches) {
      pen.beginPath();
      for (const m of batch.list) {
        const x = f.ax + m.x * f.sx;
        const y = f.ay + m.y * f.sy;
        if (x < -edge || y < -edge || x > size.x + edge || y > size.y + edge) continue;
        trace(batch.shape, x, y, r);
      }
      pen.fillStyle = batch.color;
      pen.fill();
      pen.stroke();
    }
    // A spot that people have put a picture or a note on wears a paper ring.
    if (noted.length) {
      pen.beginPath();
      for (const m of noted) {
        const x = f.ax + m.x * f.sx;
        const y = f.ay + m.y * f.sy;
        if (x < -edge || y < -edge || x > size.x + edge || y > size.y + edge) continue;
        pen.moveTo(x + r + 2.6, y);
        pen.arc(x, y, r + 2.6, 0, Math.PI * 2);
      }
      pen.lineWidth = 1.6;
      pen.strokeStyle = PAPER;
      pen.stroke();
    }
    pen.globalAlpha = 1;
    if (hover) {
      const x = f.ax + hover.x * f.sx;
      const y = f.ay + hover.y * f.sy;
      pen.beginPath();
      trace(opts.style(hover).shape, x, y, r + 2.5);
      pen.fillStyle = opts.style(hover).color;
      pen.fill();
      pen.lineWidth = 1.6;
      pen.strokeStyle = PAPER;
      pen.stroke();
    }
  }

  // While Leaflet animates a zoom with a transform, the drawn dots ride along; they are redrawn sharp when it ends.
  function animate(e) {
    if (!drawn.center) return;
    const scale = map.getZoomScale(e.zoom, drawn.zoom);
    const half = map.getSize().multiplyBy(0.5);
    const offset = half.multiplyBy(-scale).add(map.project(drawn.center, e.zoom)).subtract(map._getNewPixelOrigin(e.center, e.zoom));
    L.DomUtil.setTransform(canvas, offset, scale);
  }

  // The spot under a place in the view, the nearest one within reach of the pointer.
  function hit(point, reach = 0) {
    if (!spots.length) return null;
    const f = frame();
    const max = Math.max(radius() + 4, 8, reach);
    let best = null;
    let bestD = max * max;
    for (const m of spots) {
      const dx = f.ax + m.x * f.sx - point.x;
      const dy = f.ay + m.y * f.sy - point.y;
      const d = dx * dx + dy * dy;
      if (d <= bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  function setHover(m) {
    if (m === hover) return;
    hover = m;
    map.getContainer().classList.toggle('over-spot', Boolean(m));
    if (m) {
      const size = opts.size();
      tip.setLatLng([-m.y * size.h, m.x * size.w]).setContent(opts.label(m));
      if (!map.hasLayer(tip)) tip.addTo(map);
    } else if (map.hasLayer(tip)) {
      map.removeLayer(tip);
    }
    draw();
  }

  map.on('move moveend viewreset resize', draw);
  map.on('zoomanim', animate);
  map.on('mousemove', (e) => {
    const onPin = e.originalEvent && e.originalEvent.target && e.originalEvent.target.closest && e.originalEvent.target.closest('.leaflet-marker-icon');
    setHover(onPin ? null : hit(e.containerPoint));
  });
  map.on('mouseout movestart', () => setHover(null));

  return {
    // The spots to draw. Dim is for a route: what is not on it steps back.
    set(list, { dimmed = false } = {}) {
      spots = list;
      dim = dimmed;
      const groups = new Map();
      noted = [];
      for (const m of list) {
        const s = opts.style(m);
        if (s.noted) noted.push(m);
        const key = `${s.color}|${s.shape}`;
        if (!groups.has(key)) groups.set(key, { color: s.color, shape: s.shape, list: [] });
        groups.get(key).list.push(m);
      }
      // The largest families first, so the rare ones lie on top.
      batches = [...groups.values()].sort((a, b) => b.list.length - a.list.length);
      if (hover && !list.includes(hover)) setHover(null);
      draw();
    },
    hit,
    // The spots that lie in the view right now, at most "limit" of them; null when there are more.
    inView(list, limit) {
      const size = map.getSize();
      const f = frame();
      const out = [];
      for (const m of list) {
        const x = f.ax + m.x * f.sx;
        const y = f.ay + m.y * f.sy;
        if (x < 0 || y < 0 || x > size.x || y > size.y) continue;
        out.push(m);
        if (out.length > limit) return null;
      }
      return out;
    },
    clearHover: () => setHover(null),
    redraw: draw,
  };
}
