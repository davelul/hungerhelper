// Continuous, eased wheel zoom for Leaflet. Replaces the built-in stepped scroll zoom.
// The point under the cursor stays under the cursor while zooming.
/* global L */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

L.Map.mergeOptions({ smoothWheelZoom: false, smoothSensitivity: 1 });

L.Map.SmoothWheelZoom = L.Handler.extend({
  addHooks() {
    L.DomEvent.on(this._map._container, 'wheel', this._onWheel, this);
    this._map.on('mousedown', this._cancel, this);
  },

  removeHooks() {
    L.DomEvent.off(this._map._container, 'wheel', this._onWheel, this);
    this._map.off('mousedown', this._cancel, this);
  },

  _onWheel(e) {
    const map = this._map;
    L.DomEvent.preventDefault(e);
    L.DomEvent.stopPropagation(e);

    if (!this._active) {
      map._stop();
      this._active = true;
      this._moved = false;
      this._goal = map.getZoom();
      this._last = performance.now();
      this._raf = requestAnimationFrame((t) => this._step(t));
    }

    let delta = L.DomEvent.getWheelDelta(e) * 0.005 * map.options.smoothSensitivity;
    if (e.ctrlKey) delta *= 4; // trackpad pinch sends small deltas
    this._goal = clamp(this._goal + delta, map.getMinZoom(), map.getMaxZoom());
    this._mouse = map.mouseEventToContainerPoint(e);
    this._anchor = map.containerPointToLatLng(this._mouse);
    this._lastWheel = performance.now();
  },

  _step(now) {
    if (!this._active) return;
    const map = this._map;
    const dt = Math.min(64, Math.max(1, now - this._last));
    this._last = now;

    const current = map.getZoom();
    const diff = this._goal - current;
    const settled = Math.abs(diff) < 0.002;
    if (settled && now - this._lastWheel > 160) {
      this._finish();
      return;
    }

    if (!settled || current !== this._goal) {
      const ease = 1 - Math.pow(0.74, dt / 16.67);
      const zoom = settled ? this._goal : current + diff * ease;
      const offset = this._mouse.subtract(map.getSize()._divideBy(2));
      const center = map.unproject(map.project(this._anchor, zoom).subtract(offset), zoom);
      if (!this._moved) {
        map._moveStart(true, false);
        this._moved = true;
      }
      map._move(center, zoom);
    }
    this._raf = requestAnimationFrame((t) => this._step(t));
  },

  _finish() {
    this._active = false;
    cancelAnimationFrame(this._raf);
    if (this._moved) this._map._moveEnd(true);
  },

  _cancel() {
    if (this._active) this._finish();
  },
});

L.Map.addInitHook('addHandler', 'smoothWheelZoom', L.Map.SmoothWheelZoom);
