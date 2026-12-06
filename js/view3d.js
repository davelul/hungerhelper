// The map in three dimensions, built from the game's own models.
// Loaded only when somebody asks for it: three.js and the scene files stay off the wire until then.
//
// Two scenes lie over each other. From afar the whole map is drawn from a few files (data/3d/<map>/*.bin, written
// by geo3d.py): every model cut down to a few faces and coloured by its materials, with the engraved sheet over the
// ground. Close to the eye the map is drawn square by square (a hundred metres each) from the models as the game
// has them, with the game's textures (data/3d/<map>/near/, data/3d/lib/, data/3d/tex/, written by near3d.py);
// where a square stands in full, the far scene steps aside.
import * as THREE from '../vendor/three/three.module.js';
import { MapControls } from '../vendor/three/MapControls.js';

const ORI = { 0: [0, -1, 1, 0], 1: [0, 1, -1, 0], 2: [1, 0, 0, 1], 3: [-1, 0, 0, -1] };
export const KINDS = ['base', 'ground', 'water', 'built', 'props', 'plants'];

// The far scene. `tone` is used where a file carries no colours, `sheet` is how much of the drawn sheet lies over a
// face that looks up when the eye is far off, `own` how much of the thing's own colour shows close up, and `mask`
// which channel of the map of squares says that the close scene has taken over.
const LOOK = {
  // a plain sheet under the ground kit, which has gaps between its pieces
  base: { tone: 0x6a6450, sheet: 1, own: 0.8, mask: [0, 0, 0, 0] },
  ground: { tone: 0x6f6757, sheet: 1, own: 1, mask: [1, 0, 0, 0] },
  water: { tone: 0x2f6d7c, sheet: 1, own: 0.85, mask: [1, 0, 0, 0] },
  built: { tone: 0xcbc1a9, sheet: 0, own: 1, mask: [0, 1, 0, 0] },
  props: { tone: 0x8f856f, sheet: 0, own: 1, mask: [0, 0, 1, 0] },
  plants: { tone: 0x5d6150, sheet: 0, own: 1, mask: [0, 0, 0, 1] },
};
// The letters of the close scene (near3d.py) and the kind each belongs to.
const LETTER = { g: 'ground', w: 'water', b: 'built', p: 'props', t: 'plants' };
const CHANNEL = { ground: 0, water: 0, built: 1, props: 2, plants: 3 };

// World of the game (cm, z up) and the page (m, y up): x stays, y and z change places.
export function worldOf(def, x, y) {
  const { o, k, cx, cy } = def.world;
  const [a, b, c, d] = ORI[o];
  const u = (x * def.width - cx) / k;
  const v = (y * def.height - cy) / k;
  // the matrix is a turn, so its inverse is its transpose
  return [(a * u + c * v) / 100, (b * u + d * v) / 100];
}

// The open storey: the floor is in shade and what stands on it comes up into the light.
const CUT_SHADE = 'if (cutHeight < 1.0e5) diffuseColor.rgb *= mix(0.56, 1.08, smoothstep(cutHeight - 2.35, cutHeight - 0.5, vWorld.y));';

function farMaterial(kind, head, env) {
  const look = LOOK[kind];
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, side: THREE.DoubleSide, clippingPlanes: [env.cut] });
  material.defines = { TINTED: head.c ? 1 : 0, SQUARES: head.s ? 1 : 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sheet = { value: env.sheet };
    shader.uniforms.fit = { value: env.fit };
    shader.uniforms.sheetSize = { value: env.size };
    shader.uniforms.tone = { value: new THREE.Color(look.tone) };
    shader.uniforms.sheetShare = { value: look.sheet };
    shader.uniforms.ownShare = { value: look.own };
    shader.uniforms.cutHeight = env.cutHeight;
    shader.uniforms.squares = env.squares;
    shader.uniforms.squareCols = env.squareCols;
    shader.uniforms.squareOf = { value: new THREE.Vector4(...look.mask) };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorld;
        #if TINTED == 1
          attribute vec4 tint;
          varying vec3 vTint;
        #endif
        #if SQUARES == 1
          attribute float square;
          uniform sampler2D squares;
          uniform float squareCols;
          uniform vec4 squareOf;
        #endif`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        vWorld = (modelMatrix * wp).xyz;
        #if TINTED == 1
          vTint = tint.rgb;
        #endif
        #if SQUARES == 1
          // where the close scene stands in full, this one steps aside
          float row = floor((square + 0.5) / squareCols);
          vec4 taken = texelFetch(squares, ivec2(int(square - row * squareCols + 0.5), int(row)), 0);
          if (dot(taken, squareOf) > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorld;
        #if TINTED == 1
          varying vec3 vTint;
        #endif
        uniform sampler2D sheet;
        uniform vec4 fit;
        uniform vec4 sheetSize;
        uniform vec3 tone;
        uniform float sheetShare;
        uniform float ownShare;
        uniform float cutHeight;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 up = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        float facing = abs(up.y);
        #if TINTED == 1
          vec3 own = pow(vTint, vec3(2.2)) * 1.45;
        #else
          vec3 own = tone;
        #endif
        // metres to the pixels of the sheet, then to a place on it
        vec2 px = sheetSize.zw + vec2(fit.x * vWorld.x + fit.y * vWorld.z, fit.z * vWorld.x + fit.w * vWorld.z);
        vec2 uv = vec2(px.x / sheetSize.x, 1.0 - px.y / sheetSize.y);
        vec3 paper = texture2D(sheet, uv).rgb;
        vec2 edge = smoothstep(vec2(0.0), vec2(0.012), uv) * smoothstep(vec2(0.0), vec2(0.012), 1.0 - uv);
        float inside = edge.x * edge.y;
        // the drawn sheet from afar, the thing's own colour as the eye comes near
        float close = 1.0 - smoothstep(160.0, 620.0, distance(vWorld, cameraPosition));
        vec3 drawn = mix(vec3(0.085, 0.078, 0.066), paper, inside);
        float t = smoothstep(0.42, 0.74, facing);
        vec3 top = mix(own, mix(drawn, own, close * ownShare), sheetShare);
        vec3 side = own * mix(vec3(0.86), 0.86 * mix(vec3(1.0), paper, 0.3 * inside), sheetShare);
        diffuseColor.rgb = mix(side, top, t);
        ${CUT_SHADE}`,
      );
  };
  return material;
}

// The close scene: the game's texture (or a plain colour) with the light of the day on it.
function nearMaterial(env, { colour, cutout }) {
  const material = new THREE.MeshLambertMaterial({ color: colour, side: THREE.DoubleSide, clippingPlanes: [env.cut], alphaTest: cutout ? 0.42 : 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.cutHeight = env.cutHeight;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;').replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_BATCHING
        wp = batchingMatrix * wp;
      #endif
      vWorld = (modelMatrix * wp).xyz;`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nuniform float cutHeight;')
      // a face is lit from the side it is seen from, whichever way round the model (or a mirrored copy of it) has it
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = dot(vNormal, vNormal) > 1.0e-6 ? normalize(vNormal) : normalize(vViewPosition);\nif (dot(normal, vViewPosition) < 0.0) normal = -normal;')
      // the game's pictures are painted for a brighter sun than this page has
      .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= 1.7;\n${CUT_SHADE}`);
  };
  return material;
}

const UNIT_BOX = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 1, 1));
const UNIT_SPHERE = new THREE.Sphere(new THREE.Vector3(0.5, 0.5, 0.5), 0.8661);
const pad4 = (n) => n + ((4 - (n % 4)) % 4);
function readHead(buffer, magic) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== magic) throw new Error('Not a scene file');
  const length = view.getUint32(4, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length))), at: 8 + length };
}

function parseScene(buffer) {
  const { head, at: start } = readHead(buffer, 0x44335348);
  let at = start;
  for (const m of head.meshes) {
    m.positions = new Uint16Array(buffer, at, m.v * 3);
    at += pad4(m.v * 6);
    if (head.c) {
      m.tint = new Uint8Array(buffer, at, m.v * 4);
      at += m.v * 4;
    }
    m.index = m.w ? new Uint32Array(buffer, at, m.t * 3) : new Uint16Array(buffer, at, m.t * 3);
    at += pad4(m.t * 3 * (m.w ? 4 : 2));
  }
  // a place is a 3 x 3 matrix and a translation, and in a file that knows its squares the number of the square
  head.stride = head.s ? 13 : 12;
  for (const m of head.meshes) {
    m.places = new Float32Array(buffer, at, m.n * head.stride);
    at += m.n * head.stride * 4;
  }
  return head;
}

// One model of the library: its parts, each with one texture or colour.
function parseModel(buffer) {
  const { head, at: start } = readHead(buffer, 0x4c335348);
  let at = start;
  for (const p of head.parts) {
    const positions = new Uint16Array(buffer, at, p.v * 3);
    at += pad4(p.v * 6);
    const packed = new Int8Array(buffer, at, p.v * 4);
    at += p.v * 4;
    const half = new Uint16Array(buffer, at, p.v * 2);
    at += p.v * 4;
    const index = p.w ? new Uint32Array(buffer, at, p.t * 3) : new Uint16Array(buffer, at, p.t * 3);
    at += pad4(p.t * 3 * (p.w ? 4 : 2));
    const normals = new Int8Array(p.v * 3);
    for (let i = 0; i < p.v; i += 1) {
      normals[i * 3] = packed[i * 4];
      normals[i * 3 + 1] = packed[i * 4 + 1];
      normals[i * 3 + 2] = packed[i * 4 + 2];
    }
    const uv = new Float32Array(p.v * 2);
    for (let i = 0; i < uv.length; i += 1) uv[i] = THREE.DataUtils.fromHalfFloat(half[i]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3, true));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.boundingBox = UNIT_BOX;
    geometry.boundingSphere = UNIT_SPHERE;
    p.geometry = geometry;
  }
  return head;
}

// Which models stand where in one square of the close scene.
function parseSquare(buffer) {
  const { head, at: start } = readHead(buffer, 0x4e335348);
  let at = start;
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

// One kind of the far scene as instanced meshes. A model that stands in many places is cut into squares of the map,
// so that what lies outside the view is not drawn.
const SQUARE = 260;
function buildKind(head, material, reach = 0) {
  const group = new THREE.Group();
  const matrix = new THREE.Matrix4();
  let triangles = 0;
  for (const m of head.meshes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(m.positions, 3, true));
    if (m.tint) geometry.setAttribute('tint', new THREE.BufferAttribute(m.tint, 4, true));
    geometry.setIndex(new THREE.BufferAttribute(m.index, 1));
    geometry.boundingBox = UNIT_BOX;
    geometry.boundingSphere = UNIT_SPHERE;
    const [lx, ly, lz, sx, sy, sz] = m.b;
    const p = m.places;
    const stride = head.stride;
    const squares = new Map();
    for (let i = 0; i < m.n; i += 1) {
      const key = m.n < 48 ? 0 : Math.floor(p[i * stride + 9] / SQUARE) * 64 + Math.floor(p[i * stride + 11] / SQUARE);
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
      const square = head.s ? new Float32Array(list.length) : null;
      list.forEach((i, n) => {
        const o = i * stride;
        if (square) square[n] = p[o + 12];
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
      // one geometry serves several meshes, so the square of each copy hangs on a geometry of the mesh's own
      if (square) {
        const own = new THREE.BufferGeometry();
        for (const [name, attribute] of Object.entries(geometry.attributes)) own.setAttribute(name, attribute);
        own.setIndex(geometry.index);
        own.boundingBox = UNIT_BOX;
        own.boundingSphere = UNIT_SPHERE;
        own.setAttribute('square', new THREE.InstancedBufferAttribute(square, 1));
        mesh.geometry = own;
      }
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
  attribute float tier;
  uniform vec2 reach;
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
    // the lesser points show only within reach of the eye; the open point always
    float far = tier > 1.5 ? reach.y : tier > 0.5 ? reach.x : 1.0e9;
    if (big < 0.5 && -mv.z > far) size = 0.0;
    gl_PointSize = size * ratio;
    if (size == 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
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

export async function createView3d(host, { def, onPick, onHover, onProgress, onCut, onFree, onNear, light = false }) {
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
  controls.minDistance = 1.5;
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
  const shown = { base: true, ground: true, water: true, built: true, props: !light, plants: !light };
  // which squares the close scene has taken over, a channel per kind (see CHANNEL); set when `near.json` is read
  const squares = { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) };
  const squareCols = { value: 1 };
  squares.value.needsUpdate = true;
  const env = { sheet, fit, size, cut, cutHeight, squares, squareCols };
  const loading = new Map();
  const totals = { bytes: 0, of: def.sceneBytes || 0 };

  /* ------------------------------------------------------- the lie of the land */

  // Heights of the ground on a grid, read from the plain sheet that lies under everything (`base`).
  let terrain = null;
  function heightField(head) {
    const m = head.meshes[0];
    const [lx, ly, lz, sx, sy, sz] = m.b;
    const p = m.places;
    const at = (i, out) => {
      const x = lx + (m.positions[i * 3] / 65535) * sx, y = ly + (m.positions[i * 3 + 1] / 65535) * sy, z = lz + (m.positions[i * 3 + 2] / 65535) * sz;
      out[0] = p[0] * x + p[1] * y + p[2] * z + p[9];
      out[1] = p[3] * x + p[4] * y + p[5] * z + p[10];
      out[2] = p[6] * x + p[7] * y + p[8] * z + p[11];
    };
    const v = [0, 0, 0];
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < m.v; i += 1) {
      at(i, v);
      x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); z0 = Math.min(z0, v[2]); z1 = Math.max(z1, v[2]);
    }
    const n = Math.round(Math.sqrt(m.v));
    const grid = new Float32Array(n * n).fill(NaN);
    for (let i = 0; i < m.v; i += 1) {
      at(i, v);
      const gx = Math.round(((v[0] - x0) / (x1 - x0)) * (n - 1)), gz = Math.round(((v[2] - z0) / (z1 - z0)) * (n - 1));
      // the sheet lies a little under the ground it stands in for
      grid[gz * n + gx] = v[1] + 0.45;
    }
    for (let i = 0; i < grid.length; i += 1) if (Number.isNaN(grid[i])) grid[i] = i ? grid[i - 1] : 0;
    return { n, x0, z0, dx: (x1 - x0) / (n - 1), dz: (z1 - z0) / (n - 1), grid };
  }
  function heightAt(x, z) {
    if (!terrain) return 0;
    const { n, grid } = terrain;
    const fx = THREE.MathUtils.clamp((x - terrain.x0) / terrain.dx, 0, n - 1.001), fz = THREE.MathUtils.clamp((z - terrain.z0) / terrain.dz, 0, n - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const a = grid[iz * n + ix], b = grid[iz * n + ix + 1], c = grid[(iz + 1) * n + ix], d = grid[(iz + 1) * n + ix + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  // Where a ray meets the ground, or null when it leaves the land.
  function groundHit(from, dir, reach = 4000) {
    if (!terrain) return null;
    let last = 0;
    let step = 1;
    const p = new THREE.Vector3();
    if (from.y < heightAt(from.x, from.z)) return null;
    for (let t = 1; t < reach; t += step) {
      p.copy(from).addScaledVector(dir, t);
      if (p.y <= heightAt(p.x, p.z)) {
        let lo = last, hi = t;
        for (let i = 0; i < 12; i += 1) {
          const mid = (lo + hi) / 2;
          p.copy(from).addScaledVector(dir, mid);
          if (p.y <= heightAt(p.x, p.z)) hi = mid;
          else lo = mid;
        }
        return p.copy(from).addScaledVector(dir, hi);
      }
      last = t;
      step = Math.min(8, 1 + t * 0.02);
    }
    return null;
  }
  // The floor somebody stands on near a place: that of a point of the game close by, else the ground.
  function floorNear(x, z) {
    const ground = heightAt(x, z);
    let best = null;
    let bestD = 7 * 7;
    for (let i = 0; i < spots.length; i += 1) {
      const d = (places[i * 3] - x) ** 2 + (places[i * 3 + 2] - z) ** 2;
      const floor = places[i * 3 + 1] - 0.6;
      if (d < bestD && Math.abs(floor - ground) < 1.8) {
        bestD = d;
        best = floor;
      }
    }
    return best === null ? ground : best;
  }

  function loadKind(kind) {
    if (loading.has(kind)) return loading.get(kind);
    const job = fetchWithProgress(`${def.scene}/${kind}.bin`, (n) => {
      totals.bytes += n;
      if (onProgress) onProgress(totals.bytes, totals.of, false);
    })
      .then((buffer) => {
        const head = parseScene(buffer);
        if (kind === 'base') terrain = heightField(head);
        const group = buildKind(head, farMaterial(kind, head, env), kind === 'props' ? 320 : kind === 'built' ? 260 : kind === 'plants' ? 420 : 0);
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

  /* ------------------------------------------------------- the close scene */

  // Squares of a hundred metres around what the eye looks at, each drawn from the game's models and textures.
  const NEAR = {
    // how far from the eye's aim a square is fetched, and how far it stays before it is put away (metres)
    reach: light ? 105 : 175,
    // a square stays this much further out than it is fetched, so that the edge does not flicker
    keep: 100,
    // on a machine that draws slowly the reach comes down in steps, to this at least
    least: 70,
    // the eye must be this close to the ground it looks at
    height: light ? 260 : 460,
    // squares kept ready at most; the furthest go first
    most: light ? 14 : 40,
    // a phone draws the trees of the far scene only
    kinds: light ? ['ground', 'water', 'built', 'props'] : ['ground', 'water', 'built', 'props', 'plants'],
  };
  let grid = null;
  let reach = NEAR.reach;
  const library = `${def.scene.replace(/\/[^/]+$/, '')}`;
  const models = new Map();
  const textures = new Map();
  const materials = new Map();
  const tiles = new Map();
  let texIndex = null;
  let nearBusy = 0;
  let nearBytes = 0;
  let gone = false;
  const fetchBuffer = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    const buffer = await res.arrayBuffer();
    nearBytes += buffer.byteLength;
    return buffer;
  };
  const nearReady = Promise.all([
    fetch(`${def.scene}/near.json`).then((r) => (r.ok ? r.json() : null)),
    fetch(`${library}/tex/index.json`).then((r) => (r.ok ? r.json() : null)),
  ])
    .then(([index, tex]) => {
      if (!index || !tex || gone) return;
      texIndex = tex;
      grid = { ...index, has: new Set(index.tiles), mask: new Uint8Array(index.nx * index.nz * 4) };
      squares.value.dispose();
      squares.value = new THREE.DataTexture(grid.mask, grid.nx, grid.nz, THREE.RGBAFormat, THREE.UnsignedByteType);
      squares.value.magFilter = squares.value.minFilter = THREE.NearestFilter;
      squares.value.needsUpdate = true;
      squareCols.value = grid.nx;
      touch();
    })
    .catch(() => {});

  function model(id) {
    if (!models.has(id)) {
      models.set(
        id,
        fetchBuffer(`${library}/lib/${id}.bin`)
          .then(parseModel)
          .catch((err) => {
            models.delete(id);
            throw err;
          }),
      );
    }
    return models.get(id);
  }
  // One material per texture (or plain colour). It shows the mean colour of its texture until the picture is there.
  function materialOf(part) {
    const key = part.x >= 0 ? `t${part.x}` : `c${part.c}${part.a}`;
    if (materials.has(key)) return materials.get(key);
    const entry = part.x >= 0 ? texIndex[part.x] : null;
    const material = nearMaterial(env, { colour: new THREE.Color(`#${entry ? entry.c : part.c}`), cutout: entry ? entry.a : part.a });
    materials.set(key, material);
    if (entry) {
      new THREE.TextureLoader().load(`${library}/tex/${part.x}.webp`, (map) => {
        if (gone) return map.dispose();
        map.colorSpace = THREE.SRGBColorSpace;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        // the game's pictures run from the top down
        map.flipY = false;
        map.anisotropy = Math.min(light ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
        textures.set(part.x, map);
        material.map = map;
        material.color.set(0xffffff);
        material.needsUpdate = true;
        touch();
      });
    }
    return material;
  }

  const fold = new THREE.Matrix4();
  async function loadTile(id) {
    // a kind that is switched off is not fetched; the square is built anew when it is switched on
    const had = NEAR.kinds.filter((kind) => shown[kind]);
    const tile = { id, state: 'loading', group: new THREE.Group(), kinds: {}, had, batches: 0, triangles: 0 };
    tiles.set(id, tile);
    nearBusy += 1;
    if (onNear && nearBusy === 1) onNear(true);
    try {
      const head = parseSquare(await fetchBuffer(`${def.scene}/near/${id}.bin`));
      const wanted = head.meshes.filter((m) => had.includes(LETTER[m.k]));
      const parsed = await Promise.all(wanted.map((m) => model(m.m)));
      if (gone || !tiles.has(id)) return;
      // what shares a kind and a material goes into one batch: a single draw however many models it holds
      const lots = new Map();
      wanted.forEach((m, n) => {
        for (const part of parsed[n].parts) {
          const material = materialOf(part);
          const key = `${m.k}|${material.id}`;
          if (!lots.has(key)) lots.set(key, { kind: LETTER[m.k], material, items: [], count: 0, vertices: 0, indices: 0 });
          const lot = lots.get(key);
          lot.items.push({ part, places: m.places, n: m.n });
          lot.count += m.n;
          lot.vertices += part.v;
          lot.indices += part.t * 3;
          tile.triangles += part.t * m.n;
        }
      });
      for (const lot of lots.values()) {
        const batch = new THREE.BatchedMesh(lot.count, lot.vertices, lot.indices, lot.material);
        batch.sortObjects = false;
        for (const { part, places: p, n } of lot.items) {
          const shape = batch.addGeometry(part.geometry);
          const [lx, ly, lz, sx, sy, sz] = part.b;
          for (let i = 0; i < n; i += 1) {
            const o = i * 12;
            const a = p[o], b = p[o + 1], c = p[o + 2], d = p[o + 3], e = p[o + 4], f = p[o + 5], g = p[o + 6], hh = p[o + 7], k = p[o + 8];
            // the place of the model, with the unpacking of its 16-bit positions folded in
            fold.set(
              a * sx, b * sy, c * sz, a * lx + b * ly + c * lz + p[o + 9],
              d * sx, e * sy, f * sz, d * lx + e * ly + f * lz + p[o + 10],
              g * sx, hh * sy, k * sz, g * lx + hh * ly + k * lz + p[o + 11],
              0, 0, 0, 1,
            );
            batch.setMatrixAt(batch.addInstance(shape), fold);
          }
        }
        batch.matrixAutoUpdate = false;
        batch.computeBoundingBox();
        batch.computeBoundingSphere();
        if (!tile.kinds[lot.kind]) {
          tile.kinds[lot.kind] = new THREE.Group();
          tile.kinds[lot.kind].visible = shown[lot.kind];
          tile.group.add(tile.kinds[lot.kind]);
        }
        tile.kinds[lot.kind].add(batch);
        tile.batches += 1;
      }
      tile.state = 'ready';
      tile.group.visible = false;
      scene.add(tile.group);
      placeTiles();
    } catch (err) {
      tiles.delete(id);
    } finally {
      nearBusy -= 1;
      if (onNear && !nearBusy && !gone) onNear(false);
      touch();
    }
  }
  function dropTile(tile) {
    scene.remove(tile.group);
    tile.group.traverse((obj) => {
      if (obj.isBatchedMesh) obj.dispose();
    });
    tiles.delete(tile.id);
  }

  // Where the eye is busy: the place it circles, or in free look the ground a little ahead of it.
  const aimAt = new THREE.Vector3();
  function aim3() {
    // on the way somewhere, the squares of the place the eye is going to are fetched, not those it passes over
    if (flight) return aimAt.copy(flight.to);
    if (!free) return aimAt.copy(controls.target);
    camera.getWorldDirection(aimAt);
    const hit = groundHit(camera.position, aimAt, 90);
    if (hit) return aimAt.copy(hit);
    return aimAt.multiplyScalar(60).add(camera.position);
  }
  const centreOf = (id, out) => out.set(grid.x0 + ((id % grid.nx) + 0.5) * grid.t, 0, grid.z0 + (Math.floor(id / grid.nx) + 0.5) * grid.t);
  const centre = new THREE.Vector3();
  let nearOn = false;
  // Which squares are shown, which are fetched and which are put away, for where the eye is now.
  function placeTiles() {
    if (!grid) return;
    const at = aim3();
    const height = flight ? flight.offset.length() : free ? Math.abs(camera.position.y - heightAt(camera.position.x, camera.position.z)) : camera.position.distanceTo(controls.target);
    nearOn = height < NEAR.height;
    const flat = (id) => {
      centreOf(id, centre);
      return Math.hypot(centre.x - at.x, centre.z - at.z);
    };
    grid.mask.fill(0);
    for (const tile of tiles.values()) {
      if (tile.state !== 'ready') continue;
      const on = nearOn && flat(tile.id) < reach + NEAR.keep;
      tile.group.visible = on;
      if (!on) continue;
      for (const [kind, group] of Object.entries(tile.kinds)) group.visible = shown[kind];
      // the far scene steps aside for every kind this square draws, also where the square has nothing of that kind
      for (const kind of tile.had) if (shown[kind]) grid.mask[tile.id * 4 + CHANNEL[kind]] = 255;
    }
    squares.value.needsUpdate = true;
    if (nearOn) {
      const ix = Math.floor((at.x - grid.x0) / grid.t), iz = Math.floor((at.z - grid.z0) / grid.t);
      const span = Math.ceil(reach / grid.t) + 1;
      const want = [];
      for (let z = iz - span; z <= iz + span; z += 1) {
        for (let x = ix - span; x <= ix + span; x += 1) {
          if (x < 0 || z < 0 || x >= grid.nx || z >= grid.nz) continue;
          const id = z * grid.nx + x;
          if (!grid.has.has(id) || tiles.has(id)) continue;
          const d = flat(id);
          if (d < reach + grid.t * 0.5) want.push([d, id]);
        }
      }
      want.sort((p, q) => p[0] - q[0]);
      for (const [, id] of want) {
        if (nearBusy >= 3) break;
        loadTile(id);
      }
    }
    if (tiles.size > NEAR.most) {
      const far = [...tiles.values()].filter((t) => t.state === 'ready' && !t.group.visible).sort((p, q) => flat(q.id) - flat(p.id));
      for (const tile of far.slice(0, tiles.size - NEAR.most)) dropTile(tile);
    }
  }

  /* ------------------------------------------------------------ the points */

  // How far the eye sees the points of the middle and of the lowest rank (metres).
  const REACH = new THREE.Vector2(520, 170);
  const spotUniforms = () => ({ reach: { value: REACH }, scale: { value: 1 }, ratio: { value: ratio }, veil: { value: 1 }, cutY: { value: 1e6 }, floorY: { value: -1e6 } });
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
    const tier = new Float32Array(list.length);
    const colour = new THREE.Color();
    list.forEach((s, i) => {
      const [x, z] = worldOf(def, s.x, s.y);
      places.set([x, s.z / 100 + 0.6, z], i * 3);
      colour.set(s.color);
      tint.set([colour.r, colour.g, colour.b], i * 3);
      big[i] = s.id === selected ? 1 : 0;
      tier[i] = s.tier || 0;
    });
    spotGeometry.setAttribute('position', new THREE.BufferAttribute(places, 3));
    spotGeometry.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    spotGeometry.setAttribute('big', new THREE.BufferAttribute(big, 1));
    spotGeometry.setAttribute('tier', new THREE.BufferAttribute(tier, 1));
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
    if (i >= 0 && (fly || (!free && !onScreen(i, right)))) flyTo(places[i * 3], places[i * 3 + 1], places[i * 3 + 2], fly);
    touch();
  }

  // How far above the floor of a point the cut is made: over the furniture, under the ceiling.
  const STOREY = 1.7;
  // How far the eye may be from what it looks at before the roofs are put back (metres).
  const CUT_REACH = 140;
  // The roofs open by themselves when the eye comes this close, and close again when it is this far off.
  const OWN_IN = 24;
  const OWN_OUT = 42;
  // 'own' when the roofs were opened by getting close, 'held' when they were put back by hand while close
  let roofsBy = null;
  function setCut(y, by = null) {
    roofsBy = by;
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
    if (free) setFree(false);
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
  // Whether the eye is close enough to a point for it to be drawn (see the reach in the shader).
  const gaze = new THREE.Vector3();
  const off = new THREE.Vector3();
  function within(i) {
    const t = spots[i].tier || 0;
    if (!t || spots[i].id === selected) return true;
    off.set(places[i * 3], places[i * 3 + 1], places[i * 3 + 2]).sub(camera.position);
    return off.dot(gaze) <= (t > 1 ? REACH.y : REACH.x);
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
    camera.getWorldDirection(gaze);
    for (let i = 0; i < spots.length; i += 1) {
      if (!within(i)) continue;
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
    if (free) setFree(false);
    const from = { target: controls.target.clone(), offset: camera.position.clone().sub(controls.target) };
    const offset = from.offset.clone();
    if (close && offset.length() > 140) offset.setLength(140);
    flight = { from, to: new THREE.Vector3(x, y, z), offset, t0: performance.now(), ms: 650 };
  }

  /* -------------------------------------------------------------- free look */

  // Flying: the eye turns where it is and moves the way it looks, instead of circling a place on the ground.
  let free = false;
  let shift = false;
  let yaw = 0;
  let pitch = 0;
  const keys = new Set();
  const MOVES = { KeyW: [0, 0, 1], ArrowUp: [0, 0, 1], KeyS: [0, 0, -1], ArrowDown: [0, 0, -1], KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0], KeyD: [1, 0, 0], ArrowRight: [1, 0, 0], KeyE: [0, 1, 0], Space: [0, 1, 0], KeyQ: [0, -1, 0], KeyC: [0, -1, 0] };
  const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const onKeyDown = (e) => {
    shift = e.shiftKey;
    if (!free || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (MOVES[e.code]) {
      keys.add(e.code);
      e.preventDefault();
      touch();
    }
  };
  const onKeyUp = (e) => {
    shift = e.shiftKey;
    keys.delete(e.code);
  };
  const onBlur = () => keys.clear();
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  const aim = () => {
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    touch();
  };
  function setFree(on) {
    if (on === free) return;
    free = on;
    flight = null;
    keys.clear();
    controls.enabled = !on;
    const dir = camera.getWorldDirection(new THREE.Vector3());
    if (on) {
      yaw = Math.atan2(-dir.x, -dir.z);
      pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
      aim();
    } else {
      // back to circling: around the place on the ground the eye was looking at
      let to = groundHit(camera.position, dir, 600);
      if (!to) {
        const flat = new THREE.Vector3(dir.x, 0, dir.z);
        if (flat.lengthSq() < 1e-6) flat.copy(north);
        to = camera.position.clone().addScaledVector(flat.normalize(), 40);
        to.y = Math.min(heightAt(to.x, to.z), camera.position.y - 3);
      }
      controls.target.copy(to);
      controls.update();
    }
    canvas.classList.toggle('free', on);
    touch();
    if (onFree) onFree(on);
  }
  // one step of flying, for the time since the last frame
  const step = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const aside = new THREE.Vector3();
  function fly(seconds, fast) {
    step.set(0, 0, 0);
    for (const code of keys) step.add(ahead.fromArray(MOVES[code]));
    if (!step.lengthSq()) return;
    camera.getWorldDirection(ahead);
    aside.crossVectors(ahead, camera.up).normalize();
    // quick high up, slow among the houses
    const over = Math.abs(camera.position.y - heightAt(camera.position.x, camera.position.z));
    const speed = THREE.MathUtils.clamp(over * 0.9, 5, 320) * (fast ? 3.2 : 1);
    const { x, y, z } = step.normalize();
    camera.position.addScaledVector(aside, x * speed * seconds).addScaledVector(ahead, z * speed * seconds);
    camera.position.y += y * speed * seconds;
  }

  // The wheel takes the eye all the way to what is under the pointer: the place the eye circles is first set on the
  // ground there (or on the floor of an open storey), whatever height it had before.
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function pointerRay(e) {
    const box = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
    camera.updateMatrixWorld();
    ray.setFromCamera(pointer, camera);
    return ray.ray;
  }
  function seat(e) {
    const { origin, direction } = pointerRay(e);
    let level;
    if (cut.constant < UNCUT) level = cut.constant - STOREY;
    else {
      const hit = groundHit(origin, direction);
      level = hit ? hit.y : heightAt(controls.target.x, controls.target.z);
    }
    const look = controls.target.clone().sub(camera.position).normalize();
    if (look.y > -0.03) return;
    const t = (level - camera.position.y) / look.y;
    if (t > 0.4) controls.target.copy(camera.position).addScaledVector(look, t);
  }
  host.addEventListener(
    'wheel',
    (e) => {
      if (e.target !== canvas) return;
      flight = null;
      if (!free) return seat(e);
      e.preventDefault();
      e.stopPropagation();
      const { origin, direction } = pointerRay(e);
      const hit = groundHit(origin, direction);
      const far = hit ? hit.distanceTo(origin) : 120;
      const length = THREE.MathUtils.clamp(far * 0.16, 0.5, 220) * (e.deltaY < 0 ? 1 : -1);
      camera.position.addScaledVector(direction, length);
      touch();
    },
    { capture: true, passive: false },
  );

  let down = null;
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, button: e.button, lastX: e.clientX, lastY: e.clientY };
    flight = null;
    if (free) canvas.setPointerCapture(e.pointerId);
    else if (e.pointerType !== 'touch') seat(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!free || !down || !e.buttons) return;
    yaw -= (e.clientX - down.lastX) * 0.0034;
    pitch = THREE.MathUtils.clamp(pitch - (e.clientY - down.lastY) * 0.0034, -1.5, 1.5);
    down.lastX = e.clientX;
    down.lastY = e.clientY;
    aim();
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
  let lastFrame = performance.now();
  let frames = 0;
  let lastMs = 0;
  let slow = 0;
  let wasDirty = false;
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
    const seconds = Math.min(0.25, (now - lastFrame) / 1000);
    // a run of slow frames while the close scene is up: it is drawn less far from now on
    if (dirty && wasDirty && nearOn && document.visibilityState === 'visible') {
      slow = now - lastFrame > 55 ? slow + 1 : Math.max(0, slow - 2);
      if (slow > 14 && reach > NEAR.least) {
        reach = Math.max(NEAR.least, reach * 0.75);
        slow = 0;
      }
    }
    wasDirty = dirty;
    lastFrame = now;
    if (free) {
      if (keys.size) {
        fly(seconds, shift);
        dirty = true;
      }
    } else controls.update();
    if (!dirty) return;
    dirty = false;
    // the far haze follows the height of the eye, so the whole sheet is clear from above and soft at the rim close up
    const height = free ? Math.max(3, Math.abs(camera.position.y - heightAt(camera.position.x, camera.position.z))) : camera.position.distanceTo(controls.target);
    // from far above a cut would slice the whole land: the roofs come back by themselves
    if (cut.constant < UNCUT && !flight && height > (roofsBy === 'own' ? OWN_OUT : CUT_REACH)) {
      setCut(null);
      if (onCut) onCut();
    }
    if (roofsBy === 'held' && height > OWN_OUT) roofsBy = null;
    // close over the houses the roofs open by themselves, so the wheel alone leads into a room
    if (!free && !flight && cut.constant >= UNCUT && roofsBy !== 'held' && terrain && height < OWN_IN && camera.position.y - controls.target.y > height * 0.5) {
      setCut(floorNear(controls.target.x, controls.target.z) + STOREY, 'own');
      if (onCut) onCut();
    }
    placeTiles();
    scene.fog.near = height * 1.5 + 300;
    scene.fog.far = height * 3 + 1500;
    camera.near = Math.max(0.15, height / 400);
    camera.far = height * 3 + 2500;
    camera.updateProjectionMatrix();
    for (const kind of ['built', 'props', 'plants']) {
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
    if (on && NEAR.kinds.includes(kind)) for (const tile of [...tiles.values()]) if (tile.state === 'ready' && !tile.had.includes(kind)) dropTile(tile);
    placeTiles();
    touch();
  }

  const first = KINDS.filter((kind) => shown[kind]);
  const all = Promise.all(first.map(loadKind)).then(() => {
    if (onProgress) onProgress(totals.bytes, totals.of, true);
  });

  return {
    ready: all,
    // the grid of the close scene is read (or found missing)
    nearReady,
    shown,
    show,
    setSpots,
    select,
    inside,
    // true while everything stands, false while a storey is cut open
    roofs: () => cut.constant >= UNCUT,
    // by hand; while the eye stays close they do not open again by themselves
    closeRoofs: () => setCut(null, 'held'),
    // the roofs off over where the eye is, when no point is open to cut over
    openRoofs() {
      const at = free ? camera.position : controls.target;
      setCut((free ? Math.min(floorNear(at.x, at.z), at.y - 1.6) : floorNear(at.x, at.z)) + STOREY);
    },
    free: () => free,
    setFree,
    // the cut a step lower or higher, for a low roof or a tall cupboard
    nudgeCut(step) {
      if (cut.constant < UNCUT) setCut(cut.constant + step);
    },
    home() {
      if (free) setFree(false);
      flight = null;
      home();
    },
    zoom(step) {
      if (free) {
        const dir = camera.getWorldDirection(new THREE.Vector3());
        const hit = groundHit(camera.position, dir);
        camera.position.addScaledVector(dir, THREE.MathUtils.clamp((hit ? hit.distanceTo(camera.position) : 120) * 0.3, 1, 300) * (step > 0 ? 1 : -1));
        return touch();
      }
      const offset = camera.position.clone().sub(controls.target);
      const length = THREE.MathUtils.clamp(offset.length() * (step > 0 ? 0.62 : 1.6), controls.minDistance, controls.maxDistance);
      flight = { from: { target: controls.target.clone(), offset }, to: controls.target.clone(), offset: offset.clone().setLength(length), t0: performance.now(), ms: 320 };
    },
    // Puts the eye over a place of the sheet: how far away, how steeply it looks down (degrees) and turned how far from north.
    lookAt(x, y, distance, tilt = 50, turn = 0, height = 0) {
      const [wx, wz] = worldOf(def, x, y);
      if (free) setFree(false);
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
      // how many of them the eye is close enough to see
      seen: (() => {
        camera.getWorldDirection(gaze);
        let n = 0;
        for (let i = 0; i < spots.length; i += 1) if (within(i)) n += 1;
        return n;
      })(),
      selected,
      cut: cut.constant < UNCUT ? cut.constant : null,
      free,
      eye: camera.position.toArray(),
      ground: heightAt(controls.target.x, controls.target.z),
      distance: camera.position.distanceTo(controls.target),
      target: controls.target.toArray(),
      kinds: Object.fromEntries(Object.entries(groups).map(([kind, g]) => [kind, g.visible ? g.children.length : 0])),
      // the close scene: squares shown, squares on their way, and what they hold
      near: (() => {
        const all = [...tiles.values()];
        const on = all.filter((t) => t.state === 'ready' && t.group.visible);
        return {
          grid: !!grid,
          // squares where the far scene has stepped aside, counted per kind
          aside: grid ? [0, 1, 2, 3].map((c) => grid.mask.reduce((n, v, i) => n + (i % 4 === c && v ? 1 : 0), 0)) : [],
          on: nearOn,
          reach,
          shown: on.length,
          ready: all.filter((t) => t.state === 'ready').length,
          loading: nearBusy,
          batches: on.reduce((n, t) => n + t.batches, 0),
          triangles: on.reduce((n, t) => n + t.triangles, 0),
          models: models.size,
          textures: textures.size,
          materials: materials.size,
          bytes: nearBytes,
        };
      })(),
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
      camera.getWorldDirection(gaze);
      return { x: (p.x * 0.5 + 0.5) * host.clientWidth, y: (0.5 - p.y * 0.5) * host.clientHeight, front: p.z < 1 && within(i) };
    },
    destroy() {
      running = false;
      gone = true;
      for (const tile of [...tiles.values()]) if (tile.state === 'ready') dropTile(tile);
      for (const map of textures.values()) map.dispose();
      for (const material of materials.values()) material.dispose();
      squares.value.dispose();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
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
