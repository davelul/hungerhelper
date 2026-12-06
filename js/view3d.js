// The map in three dimensions, built from the game's own models (data/3d/<map>/*.bin, written by geo3d.py).
// Loaded only when somebody asks for it: three.js and the scene files stay off the wire until then.
//
// The look follows the sheet: no textures of the game, the engraved map lies over every face that looks up,
// walls and trunks are plain paper, and the points of the map stand at their true height.
import * as THREE from '../vendor/three/three.module.js';
import { MapControls } from '../vendor/three/MapControls.js';

const ORI = { 0: [0, -1, 1, 0], 1: [0, 1, -1, 0], 2: [1, 0, 0, 1], 3: [-1, 0, 0, -1] };
export const KINDS = ['base', 'ground', 'water', 'built', 'loot', 'props', 'plants'];

// What a side face is painted with, and how much of the sheet shows on a face that looks up.
const LOOK = {
  // a plain sheet under the ground kit, which has gaps between its pieces
  base: { side: 0x6f6757, top: 0xffffff, sheet: 1 },
  ground: { side: 0x6f6757, top: 0xffffff, sheet: 1 },
  water: { side: 0x4c5a5e, top: 0xb7c6c6, sheet: 1 },
  built: { side: 0xcbc1a9, top: 0x7f7767, sheet: 0 },
  props: { side: 0x8f856f, top: 0xa59b85, sheet: 0 },
  // chests, cupboards and the other things that hold loot: the one accent of the site, so they are found at once
  loot: { side: 0xb08a45, top: 0xd9b76e, sheet: 0 },
  plants: { side: 0x5d6150, top: 0x7b7f69, sheet: 0 },
};

// World of the game (cm, z up) and the page (m, y up): x stays, y and z change places.
export function worldOf(def, x, y) {
  const { o, k, cx, cy } = def.world;
  const [a, b, c, d] = ORI[o];
  const u = (x * def.width - cx) / k;
  const v = (y * def.height - cy) / k;
  // the matrix is a turn, so its inverse is its transpose
  return [(a * u + c * v) / 100, (b * u + d * v) / 100];
}

function sheetMaterial(kind, sheet, fit, size, cut, cutHeight) {
  const look = LOOK[kind];
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, side: THREE.DoubleSide, clippingPlanes: [cut] });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sheet = { value: sheet };
    shader.uniforms.fit = { value: fit };
    shader.uniforms.sheetSize = { value: size };
    shader.uniforms.sideTone = { value: new THREE.Color(look.side) };
    shader.uniforms.topTone = { value: new THREE.Color(look.top) };
    shader.uniforms.sheetShare = { value: look.sheet };
    shader.uniforms.cutHeight = cutHeight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        vWorld = (modelMatrix * wp).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorld;
        uniform sampler2D sheet;
        uniform vec4 fit;
        uniform vec4 sheetSize;
        uniform vec3 sideTone;
        uniform vec3 topTone;
        uniform float sheetShare;
        uniform float cutHeight;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 up = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        float facing = abs(up.y);
        // metres to the pixels of the sheet, then to a place on it
        vec2 px = sheetSize.zw + vec2(fit.x * vWorld.x + fit.y * vWorld.z, fit.z * vWorld.x + fit.w * vWorld.z);
        vec2 uv = vec2(px.x / sheetSize.x, 1.0 - px.y / sheetSize.y);
        vec3 paper = texture2D(sheet, uv).rgb;
        vec2 edge = smoothstep(vec2(0.0), vec2(0.012), uv) * smoothstep(vec2(0.0), vec2(0.012), 1.0 - uv);
        float inside = edge.x * edge.y;
        vec3 top = mix(topTone, paper * topTone, sheetShare);
        top = mix(vec3(0.085, 0.078, 0.066), top, mix(1.0, inside, sheetShare));
        float t = smoothstep(0.42, 0.74, facing);
        diffuseColor.rgb = mix(sideTone * mix(vec3(1.0), paper, 0.35 * inside), top, t);
        // an open storey: the floor is in shade and what stands on it comes up into the light
        if (cutHeight < 1.0e5) diffuseColor.rgb *= mix(0.56, 1.08, smoothstep(cutHeight - 2.35, cutHeight - 0.5, vWorld.y));`,
      );
  };
  return material;
}

function parseScene(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x44335348) throw new Error('Not a scene file');
  const headLength = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, headLength)));
  let at = 8 + headLength;
  const pad = (n) => n + ((4 - (n % 4)) % 4);
  for (const m of head.meshes) {
    m.positions = new Uint16Array(buffer, at, m.v * 3);
    at += pad(m.v * 6);
    m.index = m.w ? new Uint32Array(buffer, at, m.t * 3) : new Uint16Array(buffer, at, m.t * 3);
    at += pad(m.t * 3 * (m.w ? 4 : 2));
  }
  for (const m of head.meshes) {
    m.places = new Float32Array(buffer, at, m.n * 12);
    at += m.n * 48;
  }
  return head;
}

async function fetchWithProgress(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  if (!res.body) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
    onBytes(value.length);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out.buffer;
}

// One kind of the scene as instanced meshes. A model that stands in many places is cut into squares of the map,
// so that what lies outside the view is not drawn.
const SQUARE = 260;
const UNIT_BOX = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 1, 1));
const UNIT_SPHERE = new THREE.Sphere(new THREE.Vector3(0.5, 0.5, 0.5), 0.8661);
function buildKind(head, material, reach = 0) {
  const group = new THREE.Group();
  const matrix = new THREE.Matrix4();
  let triangles = 0;
  for (const m of head.meshes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(m.positions, 3, true));
    geometry.setIndex(new THREE.BufferAttribute(m.index, 1));
    geometry.boundingBox = UNIT_BOX;
    geometry.boundingSphere = UNIT_SPHERE;
    const [lx, ly, lz, sx, sy, sz] = m.b;
    const p = m.places;
    const squares = new Map();
    for (let i = 0; i < m.n; i += 1) {
      const key = m.n < 48 ? 0 : Math.floor(p[i * 12 + 9] / SQUARE) * 64 + Math.floor(p[i * 12 + 11] / SQUARE);
      if (!squares.has(key)) squares.set(key, []);
      squares.get(key).push(i);
    }
    // a square with only a few of them is not worth a draw call of its own
    const rest = [];
    for (const [key, list] of squares) {
      if (squares.size > 1 && list.length < 12) {
        rest.push(...list);
        squares.delete(key);
      }
    }
    if (rest.length) squares.set('rest', rest);
    for (const list of squares.values()) {
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((i, n) => {
        const o = i * 12;
        const a = p[o], b = p[o + 1], c = p[o + 2], d = p[o + 3], e = p[o + 4], f = p[o + 5], g = p[o + 6], hh = p[o + 7], k = p[o + 8];
        // the place of the model, with the unpacking of its 16-bit positions folded in
        matrix.set(
          a * sx, b * sy, c * sz, a * lx + b * ly + c * lz + p[o + 9],
          d * sx, e * sy, f * sz, d * lx + e * ly + f * lz + p[o + 10],
          g * sx, hh * sy, k * sz, g * lx + hh * ly + k * lz + p[o + 11],
          0, 0, 0, 1,
        );
        mesh.setMatrixAt(n, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.matrixAutoUpdate = false;
      mesh.computeBoundingSphere();
      // a thing of one metre is a few pixels at 300 m: beyond that it is left out
      mesh.userData.reach = reach * Math.hypot(sx, sy, sz);
      group.add(mesh);
      triangles += m.t * list.length;
    }
  }
  group.userData.triangles = triangles;
  return group;
}

const SPOT_VERTEX = `
  attribute vec3 tint;
  attribute float big;
  uniform float scale;
  uniform float ratio;
  varying vec3 vTint;
  varying float vBig;
  varying float vHeight;
  void main() {
    vTint = tint;
    vBig = big;
    vHeight = position.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = clamp(2.6 * scale / -mv.z, 5.5, 15.0) * (1.0 + 0.9 * big);
    gl_PointSize = size * ratio;
  }`;
const SPOT_FRAGMENT = `
  uniform float veil;
  uniform float cutY;
  uniform float floorY;
  varying vec3 vTint;
  varying float vBig;
  varying float vHeight;
  void main() {
    // with the roofs off, only the points of the storey that is open are drawn
    if (vHeight > cutY || vHeight < floorY) discard;
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r = length(c);
    if (r > 1.0) discard;
    float w = fwidth(r);
    float ring = smoothstep(0.62 - w, 0.62 + w, r);
    vec3 rim = mix(vec3(0.07, 0.06, 0.05), vec3(0.96, 0.93, 0.87), vBig);
    vec3 col = mix(vTint, rim, ring);
    float a = 1.0 - smoothstep(1.0 - w, 1.0, r);
    // the point that is open shows in full through walls and roofs
    gl_FragColor = vec4(col, a * mix(veil, 1.0, vBig));
    #include <colorspace_fragment>
  }`;

export async function createView3d(host, { def, onPick, onHover, onProgress, onCut, light = false }) {
  const canvas = document.createElement('canvas');
  host.append(canvas);
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    canvas.remove();
    throw new Error('webgl');
  }
  const ratio = Math.min(window.devicePixelRatio || 1, light ? 1.5 : 2);
  renderer.setPixelRatio(ratio);
  const ground = new THREE.Color(0x0d0c0a);
  renderer.setClearColor(ground);

  // Looking into a house: everything above this height is cut away. Far up when nothing is cut.
  const UNCUT = 1e6;
  const cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), UNCUT);
  renderer.localClippingEnabled = true;
  const cutHeight = { value: UNCUT };

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(ground, 900, 2600);
  scene.add(new THREE.HemisphereLight(0xfff6e4, 0x4a4338, 2.1));
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.5);
  scene.add(sun);

  const { o, k, cx, cy } = def.world;
  const [a, b, c, d] = ORI[o];
  // where the middle of the sheet lies, and which way is up on it
  const [midX, midZ] = worldOf(def, 0.5, 0.5);
  const north = new THREE.Vector3(-c, 0, -d);
  const east = new THREE.Vector3(a, 0, b);
  const span = Math.max(def.width, def.height) / k / 100;
  // light from the upper left of the sheet, as on a drawn map
  sun.position.copy(north).multiplyScalar(0.55).addScaledVector(east, -0.75).add(new THREE.Vector3(0, 1, 0));

  const camera = new THREE.PerspectiveCamera(38, 1, 2, 6000);
  const controls = new MapControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.zoomToCursor = true;
  controls.zoomSpeed = 1.15;
  controls.minDistance = 3;
  controls.maxDistance = span * 1.9;
  controls.maxPolarAngle = Math.PI * 0.487;
  controls.screenSpacePanning = false;

  let dirty = true;
  const touch = () => {
    dirty = true;
  };
  controls.addEventListener('change', touch);

  function home() {
    controls.target.set(midX, 0, midZ);
    camera.position.set(midX, 0, midZ).addScaledVector(north, -span * 0.78).add(new THREE.Vector3(0, span * 0.86, 0));
    controls.update();
    touch();
  }
  home();

  const sheet = await new THREE.TextureLoader().loadAsync(def.image);
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  sheet.wrapS = sheet.wrapT = THREE.ClampToEdgeWrapping;
  // metres on the page to pixels of the sheet: k * M * (x, z) * 100
  const fit = new THREE.Vector4(a * k * 100, b * k * 100, c * k * 100, d * k * 100);
  const size = new THREE.Vector4(def.width, def.height, cx, cy);

  const groups = {};
  const shown = { base: true, ground: true, water: true, built: true, loot: true, props: !light, plants: !light };
  const loading = new Map();
  const totals = { bytes: 0, of: def.sceneBytes || 0 };

  function loadKind(kind) {
    if (loading.has(kind)) return loading.get(kind);
    const job = fetchWithProgress(`${def.scene}/${kind}.bin`, (n) => {
      totals.bytes += n;
      if (onProgress) onProgress(totals.bytes, totals.of, false);
    })
      .then((buffer) => {
        const group = buildKind(parseScene(buffer), sheetMaterial(kind, sheet, fit, size, cut, cutHeight), kind === 'props' || kind === 'built' ? 260 : kind === 'plants' || kind === 'loot' ? 420 : 0);
        group.visible = shown[kind];
        groups[kind] = group;
        scene.add(group);
        touch();
      })
      .catch((err) => {
        loading.delete(kind);
        throw err;
      });
    loading.set(kind, job);
    return job;
  }

  /* ------------------------------------------------------------ the points */

  const spotUniforms = () => ({ scale: { value: 1 }, ratio: { value: ratio }, veil: { value: 1 }, cutY: { value: 1e6 }, floorY: { value: -1e6 } });
  const spotGeometry = new THREE.BufferGeometry();
  const solid = new THREE.Points(spotGeometry, new THREE.ShaderMaterial({ uniforms: spotUniforms(), vertexShader: SPOT_VERTEX, fragmentShader: SPOT_FRAGMENT, transparent: true, depthWrite: false }));
  const ghost = new THREE.Points(spotGeometry, new THREE.ShaderMaterial({ uniforms: spotUniforms(), vertexShader: SPOT_VERTEX, fragmentShader: SPOT_FRAGMENT, transparent: true, depthWrite: false, depthTest: false }));
  ghost.material.uniforms.veil.value = 0.42;
  ghost.renderOrder = 9;
  solid.renderOrder = 10;
  solid.frustumCulled = ghost.frustumCulled = false;
  scene.add(ghost, solid);
  let spots = [];
  let places = new Float32Array(0);
  let selected = null;

  function setSpots(list, selectedId = selected) {
    spots = list;
    selected = selectedId;
    places = new Float32Array(list.length * 3);
    const tint = new Float32Array(list.length * 3);
    const big = new Float32Array(list.length);
    const colour = new THREE.Color();
    list.forEach((s, i) => {
      const [x, z] = worldOf(def, s.x, s.y);
      places.set([x, s.z / 100 + 0.6, z], i * 3);
      colour.set(s.color);
      tint.set([colour.r, colour.g, colour.b], i * 3);
      big[i] = s.id === selected ? 1 : 0;
    });
    spotGeometry.setAttribute('position', new THREE.BufferAttribute(places, 3));
    spotGeometry.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    spotGeometry.setAttribute('big', new THREE.BufferAttribute(big, 1));
    touch();
  }

  // `right` is the width of the panel that lies over the right side of the stage
  function select(id, { fly = false, right = 0 } = {}) {
    selected = id;
    const big = spotGeometry.getAttribute('big');
    if (big) {
      spots.forEach((s, i) => big.setX(i, s.id === id ? 1 : 0));
      big.needsUpdate = true;
    }
    const i = spots.findIndex((s) => s.id === id);
    // with the roofs off, the cut follows the point that is open
    if (i >= 0 && cut.constant < UNCUT) setCut(places[i * 3 + 1] - 0.6 + STOREY);
    if (i >= 0 && (fly || !onScreen(i, right))) flyTo(places[i * 3], places[i * 3 + 1], places[i * 3 + 2], fly);
    touch();
  }

  // How far above the floor of a point the cut is made: over the furniture, under the ceiling.
  const STOREY = 2;
  // How far the eye may be from what it looks at before the roofs are put back (metres).
  const CUT_REACH = 140;
  function setCut(y) {
    cut.constant = y === null ? UNCUT : y;
    cutHeight.value = cut.constant;
    // inside a house a point may sit within the model of its own chest: it is drawn over it
    ghost.material.uniforms.veil.value = y === null ? 0.42 : 0.92;
    for (const pass of [solid, ghost]) {
      pass.material.uniforms.cutY.value = y === null ? 1e6 : y + 0.4;
      pass.material.uniforms.floorY.value = -1e6;
    }
    // through walls is fine, through the floor is not: the faint pass keeps to the open storey
    ghost.material.uniforms.floorY.value = y === null ? -1e6 : y - STOREY - 1.2;
    touch();
  }

  // Into the house: the roof and the storeys above the point go, and the eye comes down close over it.
  function inside(id, { right = 0, bottom = 0 } = {}) {
    const i = spots.findIndex((s) => s.id === id);
    if (i < 0) return false;
    const x = places[i * 3], y = places[i * 3 + 1] - 0.6, z = places[i * 3 + 2];
    setCut(y + STOREY);
    const from = { target: controls.target.clone(), offset: camera.position.clone().sub(controls.target) };
    const flat = new THREE.Vector3(from.offset.x, 0, from.offset.z);
    if (flat.lengthSq() < 1e-6) flat.copy(north).negate();
    flat.normalize();
    const tilt = (62 * Math.PI) / 180;
    // a tall narrow screen shows less to the sides, so the eye stays a little further off
    const distance = camera.aspect < 1 ? 22 : 17;
    const back = flat.clone();
    const offset = flat.multiplyScalar(distance * Math.cos(tilt)).add(new THREE.Vector3(0, distance * Math.sin(tilt), 0));
    const to = new THREE.Vector3(x, y, z);
    // the panel lies over the right side of the stage: the point goes to the middle of what is left
    if (right) {
      const side = new THREE.Vector3().crossVectors(offset, new THREE.Vector3(0, 1, 0)).normalize();
      to.addScaledVector(side, -((right / Math.max(1, host.clientWidth)) * distance * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect));
    }
    // a sheet over the lower part of the stage: the point goes up into what is left
    if (bottom) to.addScaledVector(back, ((bottom / Math.max(1, host.clientHeight)) * distance * Math.tan((camera.fov * Math.PI) / 360)) / Math.sin(tilt));
    flight = { from, to, offset, t0: performance.now(), ms: 900 };
    return true;
  }

  const probe = new THREE.Vector3();
  function project(i) {
    probe.set(places[i * 3], places[i * 3 + 1], places[i * 3 + 2]).project(camera);
    return probe;
  }
  function onScreen(i, right = 0) {
    const p = project(i);
    const free = 1 - (2 * (right + 30)) / Math.max(1, host.clientWidth);
    return p.z < 1 && p.x > -0.9 && p.x < Math.min(0.9, free) && Math.abs(p.y) < 0.85;
  }

  // The nearest point under the pointer, by where the points fall on the screen.
  function spotAt(x, y, reach) {
    const w = host.clientWidth;
    const hgt = host.clientHeight;
    let best = -1;
    let bestD = reach * reach;
    for (let i = 0; i < spots.length; i += 1) {
      const p = project(i);
      if (p.z > 1 || p.z < -1) continue;
      const dx = (p.x * 0.5 + 0.5) * w - x;
      const dy = (0.5 - p.y * 0.5) * hgt - y;
      const dist = dx * dx + dy * dy;
      if (dist < bestD) {
        bestD = dist;
        best = i;
      }
    }
    return best < 0 ? null : spots[best];
  }

  let flight = null;
  function flyTo(x, y, z, close) {
    const from = { target: controls.target.clone(), offset: camera.position.clone().sub(controls.target) };
    const offset = from.offset.clone();
    if (close && offset.length() > 140) offset.setLength(140);
    flight = { from, to: new THREE.Vector3(x, y, z), offset, t0: performance.now(), ms: 650 };
  }

  let down = null;
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, button: e.button };
    flight = null;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || down.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const box = canvas.getBoundingClientRect();
    const spot = spotAt(e.clientX - box.left, e.clientY - box.top, e.pointerType === 'touch' ? 22 : 12);
    onPick(spot ? spot.id : null);
  });
  let hovered = null;
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || e.buttons) {
      if (hovered) onHover((hovered = null));
      return;
    }
    const box = canvas.getBoundingClientRect();
    const spot = spotAt(e.clientX - box.left, e.clientY - box.top, 11);
    canvas.style.cursor = spot ? 'pointer' : '';
    if (spot !== hovered) {
      hovered = spot;
      onHover(spot, e.clientX - box.left, e.clientY - box.top);
    } else if (spot) onHover(spot, e.clientX - box.left, e.clientY - box.top);
  });
  canvas.addEventListener('pointerleave', () => {
    if (hovered) onHover((hovered = null));
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  /* ------------------------------------------------------------- the frame */

  function resize() {
    const w = host.clientWidth;
    const hgt = host.clientHeight;
    if (!w || !hgt) return;
    renderer.setSize(w, hgt, false);
    camera.aspect = w / hgt;
    camera.updateProjectionMatrix();
    const scale = hgt / (2 * Math.tan((camera.fov * Math.PI) / 360));
    solid.material.uniforms.scale.value = ghost.material.uniforms.scale.value = scale;
    touch();
  }
  const watcher = new ResizeObserver(resize);
  watcher.observe(host);
  resize();

  let running = true;
  let frames = 0;
  let lastMs = 0;
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (flight) {
      const t = Math.min(1, (now - flight.t0) / flight.ms);
      const e = 1 - (1 - t) ** 3;
      controls.target.lerpVectors(flight.from.target, flight.to, e);
      camera.position.copy(controls.target).add(flight.from.offset.clone().lerp(flight.offset, e));
      if (t >= 1) flight = null;
      dirty = true;
    }
    controls.update();
    if (!dirty) return;
    dirty = false;
    // the far haze follows the height of the eye, so the whole sheet is clear from above and soft at the rim close up
    const height = camera.position.distanceTo(controls.target);
    // from far above a cut would slice the whole land: the roofs come back by themselves
    if (cut.constant < UNCUT && !flight && height > CUT_REACH) {
      setCut(null);
      if (onCut) onCut();
    }
    scene.fog.near = height * 1.5 + 300;
    scene.fog.far = height * 3 + 1500;
    camera.near = Math.max(0.5, height / 400);
    camera.far = height * 3 + 2500;
    camera.updateProjectionMatrix();
    for (const kind of ['built', 'loot', 'props', 'plants']) {
      const group = groups[kind];
      if (!group || !group.visible) continue;
      for (const mesh of group.children) {
        const ball = mesh.boundingSphere;
        mesh.visible = camera.position.distanceTo(ball.center) - ball.radius < mesh.userData.reach;
      }
    }
    const t0 = performance.now();
    renderer.render(scene, camera);
    lastMs = performance.now() - t0;
    frames += 1;
  }
  requestAnimationFrame(frame);

  async function show(kind, on) {
    shown[kind] = on;
    if (on && !groups[kind]) await loadKind(kind);
    if (groups[kind]) groups[kind].visible = on;
    touch();
  }

  const first = KINDS.filter((kind) => shown[kind]);
  const all = Promise.all(first.map(loadKind)).then(() => {
    if (onProgress) onProgress(totals.bytes, totals.of, true);
  });

  return {
    ready: all,
    shown,
    show,
    setSpots,
    select,
    inside,
    // true while everything stands, false while a storey is cut open
    roofs: () => cut.constant >= UNCUT,
    closeRoofs: () => setCut(null),
    // the cut a step lower or higher, for a low roof or a tall cupboard
    nudgeCut(step) {
      if (cut.constant < UNCUT) setCut(cut.constant + step);
    },
    home,
    zoom(step) {
      const offset = camera.position.clone().sub(controls.target);
      const length = THREE.MathUtils.clamp(offset.length() * (step > 0 ? 0.62 : 1.6), controls.minDistance, controls.maxDistance);
      flight = { from: { target: controls.target.clone(), offset }, to: controls.target.clone(), offset: offset.clone().setLength(length), t0: performance.now(), ms: 320 };
    },
    // Puts the eye over a place of the sheet: how far away, how steeply it looks down (degrees) and turned how far from north.
    lookAt(x, y, distance, tilt = 50, turn = 0, height = 0) {
      const [wx, wz] = worldOf(def, x, y);
      flight = null;
      controls.target.set(wx, height, wz);
      const back = north.clone().multiplyScalar(-1).applyAxisAngle(new THREE.Vector3(0, 1, 0), (-turn * Math.PI) / 180);
      const t = (tilt * Math.PI) / 180;
      camera.position.copy(controls.target).addScaledVector(back, distance * Math.cos(t)).add(new THREE.Vector3(0, distance * Math.sin(t), 0));
      controls.update();
      touch();
    },
    stats: () => ({
      frames,
      lastMs,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      spots: spots.length,
      selected,
      cut: cut.constant < UNCUT ? cut.constant : null,
      distance: camera.position.distanceTo(controls.target),
      target: controls.target.toArray(),
      kinds: Object.fromEntries(Object.entries(groups).map(([kind, g]) => [kind, g.visible ? g.children.length : 0])),
    }),
    pause(on) {
      if (on === !running) return;
      running = !on;
      if (running) {
        touch();
        requestAnimationFrame(frame);
      }
    },
    // for tests: the place of a point on the screen
    screenOf(id) {
      const i = spots.findIndex((s) => s.id === id);
      if (i < 0) return null;
      camera.updateMatrixWorld();
      const p = project(i);
      return { x: (p.x * 0.5 + 0.5) * host.clientWidth, y: (0.5 - p.y * 0.5) * host.clientHeight, front: p.z < 1 };
    },
    destroy() {
      running = false;
      watcher.disconnect();
      controls.dispose();
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.isInstancedMesh) obj.dispose();
      });
      sheet.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
