// Builds the real 3D world around Janaki Mandir:
// sky and sunlight, PBR ground and paving, real ponds with stepped ghats, city buildings from OSM,
// trees, garden and ashoka avenue, standalone temple models and landmark labels.

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildTemples } from './temples.js';
import { makeSurfaceMaps, buildStreetDetails, makeWarmHaze } from './street.js';

const PI = Math.PI;
const TEXTURE_ROOT = '/textures/';
const TITLE_S = 181; // keep in sync with TITLE_S in src/main.js (clear view for the start-screen camera)
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const dist2 = (ax, az, bx, bz) => (ax - bx) * (ax - bx) + (az - bz) * (az - bz);
function pointInPoly(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length - 1; j = i++) {
    const xi = pts[i][0];
    const zi = pts[i][1];
    const xj = pts[j][0];
    const zj = pts[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const openRing = (pts) => (pts.length > 1 && Math.abs(pts[0][0] - pts.at(-1)[0]) < 0.02 && Math.abs(pts[0][1] - pts.at(-1)[1]) < 0.02 ? pts.slice(0, -1) : pts);
const closeRing = (pts) => {
  const ring = openRing(pts).map((p) => [p[0], p[1]]);
  ring.push([ring[0][0], ring[0][1]]);
  return ring;
};
function ringArea(points) {
  const ring = openRing(points);
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}
/** Offset a closed polygon outward by d metres (negative = inward). */
function offsetRing(points, d) {
  const ring = openRing(points);
  const n = ring.length;
  const sign = ringArea(ring) >= 0 ? 1 : -1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = ring[(i - 1 + n) % n];
    const cur = ring[i];
    const next = ring[(i + 1) % n];
    const e1x = cur[0] - prev[0];
    const e1z = cur[1] - prev[1];
    const l1 = Math.hypot(e1x, e1z) || 1;
    const e2x = next[0] - cur[0];
    const e2z = next[1] - cur[1];
    const l2 = Math.hypot(e2x, e2z) || 1;
    const n1x = (e1z / l1) * sign;
    const n1z = (-e1x / l1) * sign;
    const n2x = (e2z / l2) * sign;
    const n2z = (-e2x / l2) * sign;
    let bx = n1x + n2x;
    let bz = n1z + n2z;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl;
    bz /= bl;
    const cos = Math.max(0.35, bx * n1x + bz * n1z);
    out.push([cur[0] + (bx * d) / cos, cur[1] + (bz * d) / cos]);
  }
  out.push([out[0][0], out[0][1]]);
  return out;
}

// ---------- Textures & materials ----------

const texLoader = new THREE.TextureLoader();
function loadTexture(url, { srgb = false, anisotropy = 8 } = {}) {
  return new Promise((resolve) => {
    texLoader.load(
      url,
      (texture) => {
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        texture.anisotropy = anisotropy;
        resolve(texture);
      },
      undefined,
      () => resolve(null)
    );
  });
}

async function loadMaterialMaps(renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const sets = ['leafy_grass', 'sparse_grass', 'stone_tiles_02', 'precast_stone_paving', 'brick_wall_001', 'marble_01', 'rough_plaster_03', 'grey_roof_01', 'dark_wooden_planks', 'asphalt_02'];
  const maps = {};
  await Promise.all(
    sets.map(async (name) => {
      const [albedo, normal, rough, ao] = await Promise.all([
        loadTexture(`${TEXTURE_ROOT}${name}/albedo.jpg`, { srgb: true, anisotropy: aniso }),
        loadTexture(`${TEXTURE_ROOT}${name}/normal.jpg`, { anisotropy: aniso }),
        loadTexture(`${TEXTURE_ROOT}${name}/roughness.jpg`, { anisotropy: aniso }),
        loadTexture(`${TEXTURE_ROOT}${name}/ao.jpg`, { anisotropy: aniso }),
      ]);
      maps[name] = { albedo, normal, rough, ao };
    })
  );
  maps.waterNormal = await loadTexture(`${TEXTURE_ROOT}water/normal.jpg`, { anisotropy: aniso });
  if (maps.waterNormal) maps.waterNormal.repeat.set(5, 5);
  return maps;
}

function pbr(maps, set, opts = {}) {
  const { color = 0xffffff, roughness = 1, metalness = 0, normalScale = 1, aoIntensity = 0.65, side = THREE.DoubleSide, emissive = 0x000000, emissiveIntensity = 0 } = opts;
  const m = maps[set] || {};
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    map: m.albedo || null,
    normalMap: m.normal || null,
    roughnessMap: m.rough || null,
    aoMap: m.ao || null,
    aoMapIntensity: aoIntensity,
    normalScale: new THREE.Vector2(normalScale, normalScale),
    side,
    emissive,
    emissiveIntensity,
  });
  return material;
}

/** Material from a procedural surface map set (albedo + normal + roughness). */
function procMat(t, { color = 0xffffff, roughness = 1, normalScale = 1.1, metalness = 0 } = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    map: t.albedo,
    normalMap: t.normal,
    roughnessMap: t.rough,
    normalScale: new THREE.Vector2(normalScale, normalScale),
    roughness,
    metalness,
    side: THREE.DoubleSide,
  });
}

function buildMaterials(maps, surface) {
  const M = {
    ground: pbr(maps, 'leafy_grass', { color: 0x929e76, normalScale: 1.1, aoIntensity: 0.7 }),
    parkGrass: pbr(maps, 'leafy_grass', { color: 0x9dab80, normalScale: 1.0, aoIntensity: 0.65 }),
    plazaPaving: pbr(maps, 'stone_tiles_02', { color: 0xe9e1d3, normalScale: 0.9 }),
    courtyardPaving: pbr(maps, 'stone_tiles_02', { color: 0xe3d6c5, normalScale: 0.95 }),
    avenuePaving: pbr(maps, 'precast_stone_paving', { color: 0xe9dfcf, normalScale: 0.95 }),
    paving: pbr(maps, 'stone_tiles_02', { color: 0xe8dfd1, normalScale: 0.9 }),
    ghatStone: pbr(maps, 'precast_stone_paving', { color: 0xd0c3b0, normalScale: 1.05, aoIntensity: 0.85 }),
    ghatDark: pbr(maps, 'precast_stone_paving', { color: 0xae9f8a, normalScale: 1.1, aoIntensity: 0.85 }),
    // Procedural worn tar: aggregate grain, tar patches, cracks, smoother wheel tracks.
    roadAsphalt: procMat(surface.asphalt, { color: 0xb9bcc0, normalScale: 1.25 }),
    // Procedural raised cobblestones with dark joints and a few glossy wet stones.
    roadPath: procMat(surface.cobble, { color: 0xe2d6c2, normalScale: 1.2 }),
    brick: pbr(maps, 'brick_wall_001', { color: 0xffffff, normalScale: 0.95, aoIntensity: 0.7 }),
    marble: pbr(maps, 'marble_01', { color: 0xfff8ec, normalScale: 0.55, aoIntensity: 0.45 }),
    marbleWarm: pbr(maps, 'precast_stone_paving', { color: 0xf1dfc6, normalScale: 0.65, aoIntensity: 0.6 }),
    stone: pbr(maps, 'precast_stone_paving', { color: 0xcfbea6, normalScale: 0.9, aoIntensity: 0.7 }),
    stoneLight: pbr(maps, 'precast_stone_paving', { color: 0xf2e6d4, normalScale: 0.7, aoIntensity: 0.6 }),
    plasterCream: pbr(maps, 'rough_plaster_03', { color: 0xf6ead2, normalScale: 0.85, aoIntensity: 0.6 }),
    orangePlaster: pbr(maps, 'rough_plaster_03', { color: 0xee8f45, normalScale: 0.9, aoIntensity: 0.65 }),
    roof: pbr(maps, 'grey_roof_01', { color: 0x8f9598, metalness: 0.25, roughness: 0.86, normalScale: 1.1, aoIntensity: 0.85 }),
    wood: pbr(maps, 'dark_wooden_planks', { color: 0xa27a57, normalScale: 0.8, aoIntensity: 0.5 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd7a244, metalness: 0.82, roughness: 0.3, envMapIntensity: 1.3 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb9843c, metalness: 0.8, roughness: 0.35 }),
    glassWarm: new THREE.MeshStandardMaterial({ color: 0x34464b, metalness: 0.35, roughness: 0.14, emissive: 0xffb55c, emissiveIntensity: 0.34, envMapIntensity: 1.2 }),
    amberGlass: new THREE.MeshStandardMaterial({ color: 0x4a3522, metalness: 0.25, roughness: 0.2, emissive: 0xff9a3c, emissiveIntensity: 0.3 }),
    lattice: new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 0.88, metalness: 0 }),
    maroon: new THREE.MeshStandardMaterial({ color: 0x7a2c25, roughness: 0.85 }),
    flagSaffron: new THREE.MeshStandardMaterial({ color: 0xf47b20, roughness: 0.86, side: THREE.DoubleSide }),
    flagRed: new THREE.MeshStandardMaterial({ color: 0xb72f24, roughness: 0.86, side: THREE.DoubleSide }),
  };
  return M;
}

// ---------- Sky ----------

const HDRI_URL = '/textures/sky/kloofendal_48d_partly_cloudy_puresky_2k.hdr';
// Direction of the sun in the HDRI, measured from its brightest pixel.
const HDRI_SUN_DIR = new THREE.Vector3(0.555, 0.742, 0.377).normalize();

async function setupSky(scene, renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  try {
    const hdr = await new HDRLoader().loadAsync(HDRI_URL);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    hdr.colorSpace = THREE.LinearSRGBColorSpace;
    const envRT = pmrem.fromEquirectangular(hdr);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.85;
    scene.background = hdr;
    scene.backgroundIntensity = 1.0;
    pmrem.dispose();
    return HDRI_SUN_DIR.clone();
  } catch (error) {
    console.warn('HDRI sky could not load. Using the drawn sky instead.', error);
  }
  // Fallback: drawn sky dome and environment map.
  const sunDir = HDRI_SUN_DIR.clone();
  const makeSky = () => {
    const sky = new Sky();
    sky.scale.setScalar(9000);
    const u = sky.material.uniforms;
    u.turbidity.value = 5.2;
    u.rayleigh.value = 1.45;
    u.mieCoefficient.value = 0.0045;
    u.mieDirectionalG.value = 0.82;
    u.sunPosition.value.copy(sunDir);
    return sky;
  };
  const envScene = new THREE.Scene();
  const envSky = makeSky();
  envScene.add(envSky);
  const envRT = pmrem.fromScene(envScene, 0.03);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.75;
  envSky.geometry.dispose();
  envSky.material.dispose();
  pmrem.dispose();
  scene.add(makeSky());
  return sunDir;
}

// ---------- Flat geometry helpers ----------

function flatPolygon(points, y, mat, tile = 2.6) {
  const ring = openRing(points);
  const contour = ring.map((p) => new THREE.Vector2(p[0], p[1]));
  const faces = THREE.ShapeUtils.triangulateShape(contour, []);
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  for (const p of ring) {
    positions.push(p[0], y, p[1]);
    normals.push(0, 1, 0);
    uvs.push(p[0] / tile, p[1] / tile);
  }
  const normal = new THREE.Vector3(0, 1, 0);
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  for (const [a, b, c] of faces) {
    va.set(ring[a][0], y, ring[a][1]);
    vb.set(ring[b][0], y, ring[b][1]);
    vc.set(ring[c][0], y, ring[c][1]);
    const ny = vb.clone().sub(va).cross(vc.clone().sub(va)).dot(normal);
    if (ny >= 0) indices.push(a, b, c);
    else indices.push(a, c, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function ringGeometry(inner, outer, yInner, yOuter, tile = 2.8) {
  const a = openRing(inner);
  const b = openRing(outer);
  const n = a.length;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i < n; i++) {
    positions.push(a[i][0], yInner, a[i][1], b[i][0], yOuter, b[i][1]);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(a[i][0] / tile, a[i][1] / tile, b[i][0] / tile, b[i][1] / tile);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a0 = i * 2;
    const b0 = i * 2 + 1;
    const a1 = j * 2;
    const b1 = j * 2 + 1;
    const ax = a[i][0];
    const az = a[i][1];
    const bx = a[j][0];
    const bz = a[j][1];
    const cx = b[i][0];
    const cz = b[i][1];
    // Up-facing winding.
    const cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (cross >= 0) indices.push(a0, a1, b0, b0, a1, b1);
    else indices.push(a0, b0, a1, a1, b0, b1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// ---------- Studio-style facade textures for the city buildings ----------

function makeFacadeTextures() {
  // Plaster colours of houses along the Janakpur roads.
  const palettes = [
    ['#d8c6a8', '#b59b78', '#4a4036', '#6c5a45', '#e9dcc4'], // cream
    ['#d2a89a', '#a87c70', '#473733', '#684a44', '#e8d3c8'], // faded pink
    ['#acbdc2', '#82969e', '#354148', '#4b5f68', '#dbe4e6'], // pale blue
    ['#b6bfa5', '#8a957c', '#394134', '#525c46', '#dde3d0'], // pale green
    ['#cbb997', '#a08b6b', '#433a30', '#5c4e3e', '#e8dcc4'], // sand
    ['#c39782', '#906a59', '#3d2f2a', '#584339', '#e3c7b8'], // terracotta
    ['#b6b2a9', '#8b877e', '#3c3a36', '#53504b', '#e2dfd8'], // grey concrete
  ];
  const textures = [];
  for (let p = 0; p < palettes.length; p++) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const rnd = mulberry32(1200 + p * 31);
    const [wall, accent, dark, shutter, trim] = palettes[p];
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, 512, 512);
    // Rain streaks from the slab above.
    for (let i = 0; i < 26; i++) {
      const x = rnd() * 512;
      const w = 6 + rnd() * 30;
      const grad = ctx.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0, 'rgba(60,48,38,0.20)');
      grad.addColorStop(0.55, 'rgba(60,48,38,0.05)');
      grad.addColorStop(1, 'rgba(60,48,38,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, 26, w, 480);
    }
    // Damp and dirt at the base of the wall.
    const damp = ctx.createLinearGradient(0, 350, 0, 512);
    damp.addColorStop(0, 'rgba(58,48,36,0)');
    damp.addColorStop(1, 'rgba(58,48,36,0.34)');
    ctx.fillStyle = damp;
    ctx.fillRect(0, 350, 512, 162);
    // Patched plaster.
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,250,238,0.08)' : 'rgba(70,58,45,0.08)';
      ctx.fillRect(rnd() * 470, 40 + rnd() * 380, 30 + rnd() * 90, 18 + rnd() * 60);
    }
    // Hairline cracks.
    ctx.strokeStyle = 'rgba(50,40,32,0.28)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      let x = rnd() * 512;
      let y = 40 + rnd() * 460;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rnd() - 0.5) * 26;
        y += 8 + rnd() * 18;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // Concrete floor slab at the top and a shadow line under it.
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 512, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.fillRect(0, 26, 512, 4);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, 30, 512, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, 504, 512, 8);
    const bays = [86, 256, 426];
    for (let b = 0; b < bays.length; b++) {
      const cx = bays[b] + (rnd() - 0.5) * 5;
      const w = 88;
      const h = 214;
      const top = 96;
      // Window recess and shadow.
      ctx.fillStyle = accent;
      ctx.fillRect(cx - w / 2 - 10, top - 12, w + 20, h + 24);
      ctx.fillStyle = 'rgba(20,16,12,0.5)';
      ctx.fillRect(cx - w / 2 - 4, top - 5, w + 8, h + 10);
      // Glass: sky reflection above, dark room below, sometimes a curtain.
      const glass = ctx.createLinearGradient(cx - w / 2, top, cx + w / 2, top + h);
      glass.addColorStop(0, '#6f8794');
      glass.addColorStop(0.3, '#9fb4bd');
      glass.addColorStop(0.42, '#4b5f69');
      glass.addColorStop(0.75, '#222e35');
      glass.addColorStop(1, '#1a2227');
      ctx.fillStyle = glass;
      ctx.fillRect(cx - w / 2, top, w, h);
      if (rnd() > 0.45) {
        ctx.fillStyle = p % 2 ? 'rgba(232,220,198,0.42)' : 'rgba(214,170,150,0.4)';
        ctx.fillRect(cx - w / 2 + 3, top + 4, rnd() > 0.5 ? w * 0.34 : w * 0.24, h - 12);
      }
      // Mullions and frame.
      ctx.fillStyle = trim;
      ctx.fillRect(cx - 3, top, 6, h);
      ctx.fillRect(cx - w / 2, top + h * 0.48, w, 5);
      ctx.fillRect(cx - w / 2 - 3, top, 5, h);
      ctx.fillRect(cx + w / 2 - 2, top, 5, h);
      ctx.fillStyle = accent;
      ctx.fillRect(cx - w / 2 - 16, top + h + 6, w + 32, 10);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(cx - w / 2 - 14, top + h + 16, w + 28, 5);
      // Wooden shutters or iron security bars on some windows.
      if ((p + b) % 3 === 0) {
        ctx.fillStyle = shutter;
        ctx.fillRect(cx - w / 2 - 20, top, 16, h);
        ctx.fillRect(cx + w / 2 + 4, top, 16, h);
      } else if ((p * 2 + b) % 4 !== 3) {
        ctx.strokeStyle = 'rgba(40,40,40,0.55)';
        ctx.lineWidth = 2;
        for (let x = cx - w / 2 + 12; x < cx + w / 2; x += 14) {
          ctx.beginPath();
          ctx.moveTo(x, top + 4);
          ctx.lineTo(x, top + h - 4);
          ctx.stroke();
        }
      }
      // Balcony with a dark iron railing on most bays.
      if ((p + b) % 3 !== 2) {
        ctx.fillStyle = accent;
        ctx.fillRect(cx - w / 2 - 22, top + h + 34, w + 44, 9);
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fillRect(cx - w / 2 - 18, top + h + 43, w + 36, 12);
        ctx.strokeStyle = 'rgba(36,34,32,0.88)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - w / 2 - 22, top + h + 16);
        ctx.lineTo(cx + w / 2 + 22, top + h + 16);
        ctx.stroke();
        ctx.lineWidth = 2;
        for (let x = cx - w / 2 - 20; x <= cx + w / 2 + 20; x += 11) {
          ctx.beginPath();
          ctx.moveTo(x, top + h + 16);
          ctx.lineTo(x, top + h + 34);
          ctx.stroke();
        }
      }
      // Air conditioner or drain pipe on some bays.
      if ((p * 2 + b) % 4 === 1) {
        ctx.fillStyle = '#c9c7c0';
        ctx.fillRect(cx + w / 2 + 16, top + h - 34, 44, 32);
        ctx.fillStyle = '#8b9092';
        for (let k = 0; k < 4; k++) ctx.fillRect(cx + w / 2 + 21, top + h - 28 + k * 6, 34, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(cx + w / 2 + 18, top + h - 2, 40, 4);
      }
      if ((p + b * 2) % 5 === 2) {
        ctx.fillStyle = 'rgba(40,38,36,0.55)';
        ctx.fillRect(cx - w / 2 - 30, 26, 6, 486);
      }
    }
    // Plaster grain.
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = `rgba(${rnd() > 0.5 ? '255,252,244' : '44,36,28'},${0.015 + rnd() * 0.03})`;
      ctx.fillRect(rnd() * 512, rnd() * 512, 1.5 + rnd() * 3, 1.5 + rnd() * 3);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    textures.push(tex);
  }
  return textures;
}

// ---------- City buildings ----------

function buildCityBuildings(map, M, maps, surface) {
  const group = new THREE.Group();
  group.name = 'city-buildings';
  const nyc = Math.max(1, 8);
  const facadeTextures = makeFacadeTextures();
  const builders = facadeTextures.map(() => ({ pos: [], nor: [], uv: [], idx: [] }));
  const roof = { pos: [], nor: [], uv: [], idx: [] };
  const addQuad = (b, p0, p1, p2, p3) => {
    const start = b.pos.length / 3;
    b.pos.push(...p0, ...p1, ...p2, ...p3);
    const n = new THREE.Vector3().crossVectors(
      new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]),
      new THREE.Vector3(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2])
    ).normalize();
    for (let k = 0; k < 4; k++) b.nor.push(n.x, n.y, n.z);
    b.idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
  };
  const roofRnd = mulberry32(77);
  for (const b of map.buildings || []) {
    const pts = openRing(b.points);
    const fb = builders[b.facade % builders.length];
    const h = b.height || 6.4;
    let u = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.4) continue;
      const y0 = 0.04;
      const y1 = h + 0.04;
      const start = fb.pos.length / 3;
      fb.pos.push(p[0], y0, p[1], q[0], y0, q[1], q[0], y1, q[1], p[0], y1, p[1]);
      const nx = (q[1] - p[1]) / len;
      const nz = -(q[0] - p[0]) / len;
      for (let k = 0; k < 4; k++) fb.nor.push(nx, 0, nz);
      fb.uv.push(u / 10.5, 0, (u + len) / 10.5, 0, (u + len) / 10.5, b.floors, u / 10.5, b.floors);
      fb.idx.push(start, start + 2, start + 1, start, start + 3, start + 2);
      u += len;
    }
    // Flat concrete roof with a small raised parapet lip and a rooftop water tank on some buildings.
    const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    let faces = [];
    try {
      faces = THREE.ShapeUtils.triangulateShape(contour, []);
    } catch {
      faces = [];
    }
    for (const [a, bb, c] of faces) {
      const A = pts[a];
      const B = pts[bb];
      const C = pts[c];
      // Ensure counter-clockwise when seen from above (+Y).
      const cross = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]);
      const tri = cross >= 0 ? [A, B, C] : [A, C, B];
      const start = roof.pos.length / 3;
      for (const P of tri) {
        roof.pos.push(P[0], h + 0.04, P[1]);
        roof.nor.push(0, 1, 0);
        roof.uv.push(P[0] / 3.5, P[1] / 3.5);
      }
      roof.idx.push(start, start + 1, start + 2);
    }
    // Parapet around the roof edge.
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 1) continue;
      addQuad(
        roof,
        [p[0], h + 0.04, p[1]],
        [q[0], h + 0.04, q[1]],
        [q[0], h + 0.62, q[1]],
        [p[0], h + 0.62, p[1]]
      );
    }
    // Rooftop tank/stair box on larger buildings.
    if (b.area > 120 && roofRnd() > 0.35) {
      const cxp = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const czp = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const s = 1.4 + roofRnd() * 1.3;
      addQuad(roof, [cxp - s, h + 0.04, czp - s], [cxp + s, h + 0.04, czp - s], [cxp + s, h + 2.0, czp - s], [cxp - s, h + 2.0, czp - s]);
      addQuad(roof, [cxp + s, h + 0.04, czp + s], [cxp - s, h + 0.04, czp + s], [cxp - s, h + 2.0, czp + s], [cxp + s, h + 2.0, czp + s]);
      addQuad(roof, [cxp + s, h + 2.0, czp - s], [cxp + s, h + 2.0, czp + s], [cxp - s, h + 2.0, czp + s], [cxp - s, h + 2.0, czp - s]);
    }
  }
  const makeMesh = (b, material, name) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geo.setIndex(b.idx);
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    return mesh;
  };
  const wallNormal = maps.rough_plaster_03?.normal || null;
  facadeTextures.forEach((tex, i) => {
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      normalMap: wallNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: surface?.facadeRough || null,
      roughness: 1.0,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    const mesh = makeMesh(builders[i], mat, `buildings-facade-${i}`);
    group.add(mesh);
  });
  const roofMat = pbr(maps, 'rough_plaster_03', { color: 0x6f6b64, normalScale: 0.9, aoIntensity: 0.6 });
  group.add(makeMesh(roof, roofMat, 'buildings-roofs'));
  return group;
}

// ---------- Ponds with stepped ghats ----------

function buildPonds(map, M, maps) {
  const group = new THREE.Group();
  group.name = 'ponds';
  const normalMap = maps.waterNormal;
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: normalMap ? 0x3b666b : 0x34636b,
    roughness: 0.1,
    metalness: 0.12,
    normalMap: normalMap || null,
    normalScale: new THREE.Vector2(0.58, 0.58),
    clearcoat: 0.4,
    clearcoatRoughness: 0.14,
    transparent: true,
    opacity: 0.95,
    envMapIntensity: 1.0,
    side: THREE.DoubleSide,
  });
  const layers = [
    [8.0, 12.0, 0.75, 0.75],
    [6.6, 8.0, 0.56, 0.75],
    [4.6, 6.6, 0.56, 0.56],
    [3.2, 4.6, 0.34, 0.56],
    [1.8, 3.2, 0.34, 0.34],
    [0.7, 1.8, 0.13, 0.34],
    [0.0, 0.7, 0.04, 0.13],
  ];
  const offsets = [0, 0.7, 1.8, 3.2, 4.6, 6.6, 8, 12];
  for (const pond of map.ponds || []) {
    const rings = new Map(offsets.map((d) => [d, offsetRing(pond.points, d)]));
    for (const [di, do_, yi, yo] of layers) {
      const geo = ringGeometry(rings.get(di), rings.get(do_), yi, yo, 2.6);
      const mesh = new THREE.Mesh(geo, yi === yo ? M.ghatStone : M.ghatDark);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      group.add(mesh);
    }
    // Stone rim around the outer promenade.
    const rimGeo = ringGeometry(rings.get(12), offsetRing(pond.points, 12.45), 0.75, 0.88, 2.2);
    const rim = new THREE.Mesh(rimGeo, M.stoneLight);
    rim.receiveShadow = true;
    group.add(rim);
    // Stone outer skirt down to the ground.
    const skirtGeo = ringGeometry(offsetRing(pond.points, 12.45), offsetRing(pond.points, 12.7), 0.02, 0.88, 2.2);
    const skirt = new THREE.Mesh(skirtGeo, M.ghatDark);
    skirt.receiveShadow = true;
    group.add(skirt);
    // Water inside the lowest ledge.
    const water = flatPolygon(rings.get(0), 0.018, waterMat, 24);
    water.receiveShadow = false;
    water.renderOrder = 2;
    group.add(water);
  }
  return { group, waterMat };
}

// ---------- Parks, garden and ashoka avenue ----------

function buildParks(map, M) {
  const group = new THREE.Group();
  group.name = 'parks';
  // Paved Janaki Mandir complex from the OSM boundary.
  for (const poly of map.temple?.complex || []) group.add(flatPolygon(poly, 0.025, M.plazaPaving, 2.9));
  // City parks and the Ram Mandir courtyard.
  for (const park of map.parks || []) {
    if (park.kind === 'courtyard') {
      group.add(flatPolygon(park.points, 0.03, M.courtyardPaving, 2.8));
      const pts = openRing(park.points);
      // Low wall along all sides except the pond-side gate (edge 4 -> 5).
      for (let i = 0; i < pts.length; i++) {
        if (i === 4) continue;
        const p = pts[i];
        const q = pts[(i + 1) % pts.length];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 1) continue;
        const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 0.85, 0.42), M.stoneLight);
        wall.position.set((p[0] + q[0]) / 2, 0.445, (p[1] + q[1]) / 2);
        wall.rotation.y = -Math.atan2(q[1] - p[1], q[0] - p[0]);
        wall.castShadow = true;
        wall.receiveShadow = true;
        group.add(wall);
      }
    } else {
      group.add(flatPolygon(park.points, 0.021, M.parkGrass, 5.0));
    }
  }

  // Vivah Mandap garden, west of Janaki Mandir: grass, paved ashoka avenue, low marble rails.
  const garden = [[-120, -112], [-16, -112], [-16, -24], [-120, -24]];
  group.add(flatPolygon(garden, 0.034, M.parkGrass, 5.5));
  const avenue = new THREE.Mesh(new THREE.BoxGeometry(56.5, 0.09, 6.2), M.avenuePaving);
  // Scale the box UVs to metres so the paving tiles read correctly.
  {
    const uv = avenue.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 56.5 / 2.2, uv.getY(i) * 6.2 / 2.2);
  }
  avenue.position.set(-15.6, 0.058, -62.0);
  avenue.receiveShadow = true;
  group.add(avenue);
  for (const z of [-65.25, -58.75]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(56.4, 0.52, 0.26), M.marbleWarm);
    rail.position.set(-15.6, 0.32, z);
    rail.castShadow = true;
    rail.receiveShadow = true;
    group.add(rail);
    for (let x = -43.4; x <= 12.2; x += 4.64) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.95, 0.46), M.marbleWarm);
      post.position.set(x, 0.5, z);
      post.castShadow = true;
      group.add(post);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), M.marbleWarm);
      cap.position.set(x, 1.06, z);
      cap.castShadow = true;
      group.add(cap);
    }
  }
  // Two white gate piers where the avenue meets the road.
  for (const z of [-65.25, -58.75]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.6, 1.25), M.marbleWarm);
    pier.position.set(12.9, 1.3, z);
    pier.castShadow = true;
    pier.receiveShadow = true;
    group.add(pier);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.86, 0.9, 4), M.gold);
    cap.position.set(12.9, 3.05, z);
    cap.rotation.y = PI / 4;
    group.add(cap);
  }
  return group;
}

// ---------- Trees ----------

function makeLeafClusterTexture() {
  // A photo-style clump of leaves on twigs, drawn on a transparent canvas for alpha-tested cards.
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(9151);
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(74, 56, 38, 0.9)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const a = rnd() * Math.PI * 2;
    ctx.lineWidth = 2 + rnd() * 2;
    ctx.beginPath();
    ctx.moveTo(size / 2 + (rnd() - 0.5) * 30, size / 2 + (rnd() - 0.5) * 30);
    ctx.lineTo(size / 2 + Math.cos(a) * (60 + rnd() * 45), size / 2 + Math.sin(a) * (60 + rnd() * 45));
    ctx.stroke();
  }
  const greens = ['#243a1a', '#2d4a20', '#365a27', '#41692e', '#4c7635', '#58853d', '#648f46', '#2b451f'];
  for (let i = 0; i < 300; i++) {
    // Keep the leaves inside a round crown silhouette.
    const r = Math.sqrt(rnd()) * 108;
    const a = rnd() * Math.PI * 2;
    const cx = size / 2 + Math.cos(a) * r;
    const cy = size / 2 + Math.sin(a) * r;
    const len = 10 + rnd() * 11;
    const wid = 4.2 + rnd() * 4.2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rnd() * Math.PI * 2);
    ctx.fillStyle = greens[Math.floor(rnd() * greens.length)];
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.quadraticCurveTo(0, -wid, len, 0);
    ctx.quadraticCurveTo(0, wid, -len, 0);
    ctx.fill();
    ctx.strokeStyle = 'rgba(214, 226, 166, 0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-len * 0.85, 0);
    ctx.lineTo(len * 0.85, 0);
    ctx.stroke();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBarkTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(3131);
  ctx.fillStyle = '#5d4a38';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i++) {
    const light = rnd() > 0.5;
    ctx.fillStyle = light ? `rgba(140,116,90,${0.12 + rnd() * 0.2})` : `rgba(38,28,20,${0.12 + rnd() * 0.22})`;
    ctx.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 2.5, 8 + rnd() * 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function limbGeometry(a, b, rBottom, rTop) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(rTop, rBottom, len, 5, 1);
  geo.translate(0, len / 2, 0);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  geo.translate(a.x, a.y, a.z);
  return geo;
}

/** One tree shape: a tapered trunk, five limbs and many crossed leaf cards. */
function buildTreeVariant(kind, seed) {
  const rnd = mulberry32(seed);
  const ashoka = kind === 'ashoka';
  const height = ashoka ? 8.6 : 9.0;
  const crownRadius = ashoka ? 1.25 : 2.55;
  const trunkH = ashoka ? 3.4 : 4.4;
  const trunkR = ashoka ? 0.19 : 0.34;
  const parts = [];
  const trunk = new THREE.CylinderGeometry(trunkR * 0.62, trunkR, trunkH, 7, 2);
  trunk.translate(0, trunkH / 2, 0);
  parts.push(trunk);
  const limbCount = ashoka ? 4 : 5;
  for (let i = 0; i < limbCount; i++) {
    const a = (i / limbCount) * Math.PI * 2 + rnd() * 0.7;
    const reach = crownRadius * (0.35 + rnd() * 0.3);
    const top = new THREE.Vector3(Math.cos(a) * reach, trunkH + (ashoka ? 1.6 : 1.5) + rnd() * 0.9, Math.sin(a) * reach);
    parts.push(limbGeometry(new THREE.Vector3(0, trunkH - 0.35, 0), top, trunkR * 0.42, trunkR * 0.14));
  }
  const trunkGeo = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());

  const cards = [];
  const cardCount = ashoka ? 44 : 62;
  const cardSize = ashoka ? 1.5 : 2.25;
  for (let i = 0; i < cardCount; i++) {
    const t = i / cardCount;
    const a = i * 2.39996 + rnd() * 0.5; // golden-angle spiral gives an even crown
    const radial = ashoka ? 0.35 + 0.5 * Math.sqrt(rnd()) : 0.2 + 0.78 * Math.sqrt(rnd());
    const px = Math.cos(a) * crownRadius * radial;
    const pz = Math.sin(a) * crownRadius * radial;
    const py = ashoka
      ? trunkH + 0.5 + t * 4.0 + (rnd() - 0.5) * 0.6
      : trunkH + 0.6 + (t - 0.15) * 3.4 + (rnd() - 0.5) * 0.7;
    const card = new THREE.PlaneGeometry(cardSize * (0.85 + rnd() * 0.35), cardSize * (0.85 + rnd() * 0.35));
    const euler = new THREE.Euler((rnd() - 0.5) * 1.3, rnd() * Math.PI * 2, (rnd() - 0.5) * 1.1);
    card.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromEuler(euler), new THREE.Vector3(1, 1, 1)));
    cards.push(card);
  }
  const leafGeo = mergeGeometries(cards, false);
  cards.forEach((g) => g.dispose());
  // Up-facing normals give soft, even leaf lighting on every card.
  const pos = leafGeo.attributes.position;
  const nor = leafGeo.attributes.normal;
  const crownY = height * 0.72;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const l = Math.hypot(x, y - crownY, z) || 1;
    n.set((x / l) * 0.45, 0.8 + ((y - crownY) / l) * 0.35, (z / l) * 0.45).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  leafGeo.attributes.normal.needsUpdate = true;
  return { kind, height, crownRadius, trunk: trunkGeo, leaves: leafGeo, cardCount };
}

function buildTrees(map, M) {
  const group = new THREE.Group();
  group.name = 'trees';
  const rnd = mulberry32(20260712);
  const buildings = (map.buildings || []).map((b) => {
    const pts = openRing(b.points);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of pts) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    return { pts, minX, maxX, minZ, maxZ };
  });
  const landmarkKeepouts = [
    [-0.55, 2.95, 50, 38], // Janaki Mandir
    [-65.2, -63.0, 26.2, 26.2], // Vivah Mandap platform
    [140.4, 230.3, 17, 14], // Ram Mandir
    [239.2, 139.15, 15.5, 12], // Rajarshi Janak
    [-27.35, 306.85, 12.5, 9], // Hanuman
  ];
  const pondKeepouts = (map.ponds || []).map((p) => offsetRing(p.points, 13.1));
  const courtyards = (map.parks || []).filter((p) => p.kind === 'courtyard').map((p) => offsetRing(p.points, 2.5));
  const roadSegs = [];
  for (const r of map.roads || []) {
    const pts = r.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      const q = pts[i + 1];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.2) continue;
      roadSegs.push({
        x1: p[0], z1: p[1], x2: q[0], z2: q[1],
        minX: Math.min(p[0], q[0]), maxX: Math.max(p[0], q[0]),
        minZ: Math.min(p[1], q[1]), maxZ: Math.max(p[1], q[1]),
        pad: r.width / 2 + 2.0,
      });
    }
  }
  const inBuildings = (x, z, pad = 1.6) => {
    for (const b of buildings) {
      if (x < b.minX - pad || x > b.maxX + pad || z < b.minZ - pad || z > b.maxZ + pad) continue;
      if (pointInPoly(x, z, closeRing(b.pts))) return true;
    }
    return false;
  };
  const onRoad = (x, z, extra = 0) => {
    for (const s of roadSegs) {
      const pad = s.pad + extra;
      if (x < s.minX - pad || x > s.maxX + pad || z < s.minZ - pad || z > s.maxZ + pad) continue;
      const dx = s.x2 - s.x1;
      const dz = s.z2 - s.z1;
      const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (z - s.z1) * dz) / (dx * dx + dz * dz)));
      const px = s.x1 + dx * t;
      const pz = s.z1 + dz * t;
      if (dist2(x, z, px, pz) < pad * pad) return true;
    }
    return false;
  };
  // Keep a clear sightline from the start-screen camera to Janaki Mandir.
  const titleCam = { x: -45.54, z: -131.12 };
  const titleTarget = { x: -0.55, z: 2.95 };
  const titleRider = { x: -42.36, z: -121.64 };
  const distToSegment = (x, z, ax, az, bx, bz) => {
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
  };
  const inTitleView = (x, z) =>
    distToSegment(x, z, titleCam.x, titleCam.z, titleTarget.x, titleTarget.z) < 21 ||
    distToSegment(x, z, titleCam.x, titleCam.z, titleRider.x + 26, titleRider.z + 8) < 10 ||
    dist2(x, z, titleCam.x, titleCam.z) < 16 * 16;
  const canPlace = (x, z, opts = {}) => {
    const { allowPondEdge = false, allowCourtyard = false, extraRoad = 0 } = opts;
    if (Math.abs(x) > 980 || Math.abs(z) > 980) return false;
    if (inTitleView(x, z)) return false;
    for (const [lx, lz, rx, rz] of landmarkKeepouts) {
      if (Math.abs(x - lx) < rx && Math.abs(z - lz) < rz) return false;
    }
    if (!allowPondEdge) {
      for (const p of pondKeepouts) if (pointInPoly(x, z, p)) return false;
    }
    if (!allowCourtyard) {
      for (const c of courtyards) if (pointInPoly(x, z, c)) return false;
    }
    if (inBuildings(x, z)) return false;
    if (onRoad(x, z, extraRoad)) return false;
    return true;
  };

  const trees = [];
  const push = (x, z, h, r, style = 'broad', shade = 0) => {
    trees.push({ x, z, h, r, style, seed: (trees.length * 2654435761 + 17) >>> 0, shade });
  };

  // 1. Ashoka avenue along both sides of the paved causeway to Vivah Mandap.
  for (let x = -40.2; x <= 11.2; x += 5.72) {
    for (const z of [-62.0 - 5.35, -62.0 + 5.35]) {
      if (canPlace(x, z, { extraRoad: 1.0 })) push(x, z, 8.0 + rnd() * 1.5, 1.38 + rnd() * 0.24, 'ashoka', 1);
    }
  }
  // 2. Broadleaf trees in the Vivah Mandap garden (outside the platform and avenue).
  for (let gx = -116; gx <= -22; gx += 10.2) {
    for (let gz = -109; gz <= -29; gz += 10.2) {
      const x = gx + (rnd() - 0.5) * 5.5;
      const z = gz + (rnd() - 0.5) * 5.5;
      if (rnd() > 0.62) continue;
      if (Math.abs(x + 65.2) < 26.5 && Math.abs(z + 63.0) < 26.5) continue;
      if (x > -46 && Math.abs(z + 62) < 5.8) continue;
      if (canPlace(x, z, { extraRoad: 0.5 })) push(x, z, 6.8 + rnd() * 2.4, 2.25 + rnd() * 0.7, 'broad', 0);
    }
  }
  // 3. City parks.
  for (const park of map.parks || []) {
    if (park.kind === 'courtyard') continue;
    if (park.id === 312542749) continue; // Barah Bigah is far outside the ride area
    const pts = openRing(park.points);
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[1]);
    for (let gx = Math.min(...xs); gx <= Math.max(...xs); gx += 10.5) {
      for (let gz = Math.min(...zs); gz <= Math.max(...zs); gz += 10.5) {
        const x = gx + (rnd() - 0.5) * 6;
        const z = gz + (rnd() - 0.5) * 6;
        if (!pointInPoly(x, z, closeRing(pts))) continue;
        if (rnd() > 0.62) continue;
        if (canPlace(x, z, { extraRoad: 1.0 })) push(x, z, 6.6 + rnd() * 2.4, 2.2 + rnd() * 0.7, 'broad', 0);
      }
    }
  }
  // 4. Ring of trees outside the ghats of both ponds.
  for (const pond of map.ponds || []) {
    const ring = openRing(pond.points);
    let carry = 3.0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % ring.length];
      const dx = q[0] - p[0];
      const dz = q[1] - p[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const sign = ringArea(pond.points) >= 0 ? 1 : -1;
      const nx = (dz / len) * sign;
      const nz = (-dx / len) * sign;
      let d = carry;
      while (d < len) {
        const x = p[0] + (dx * d) / len + nx * 16.0;
        const z = p[1] + (dz * d) / len + nz * 16.0;
        if (rnd() > 0.18 && canPlace(x, z, { allowPondEdge: true, extraRoad: 1.2 })) {
          push(x, z, 7.4 + rnd() * 2.6, 2.35 + rnd() * 0.75, 'broad', 0);
        }
        d += 11.5;
      }
      carry = d - len;
    }
  }
  // 5. Trees along the outside (left) of the ride path. The temple side stays open.
  {
    const pts = map.ridePath || [];
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum.at(-1) || 0;
    const sample = (s) => {
      const d = Math.max(0, Math.min(total - 0.01, s));
      let i = 0;
      while (i < pts.length - 2 && cum[i + 1] < d) i++;
      const t = (d - cum[i]) / (cum[i + 1] - cum[i] || 1);
      const dx = (pts[i + 1][0] - pts[i][0]) / (cum[i + 1] - cum[i] || 1);
      const dz = (pts[i + 1][1] - pts[i][1]) / (cum[i + 1] - cum[i] || 1);
      return { x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, z: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t, dx, dz };
    };
    for (let s = 10; s < total; s += 10.5) {
      const q = sample(s + (rnd() - 0.5) * 5);
      // Keep the start-screen framing and the first seconds of the ride free of roadside trees.
      if (s > TITLE_S - 30 && s < TITLE_S + 48) continue;
      // Left of travel = (dz, -dx). This is the side away from the temple complex.
      const lx = q.dz;
      const lz = -q.dx;
      const x1 = q.x + lx * 10.9;
      const z1 = q.z + lz * 10.9;
      if (canPlace(x1, z1, { extraRoad: 0.8, allowCourtyard: true })) push(x1, z1, 6.8 + rnd() * 2.8, 2.25 + rnd() * 0.75, 'broad', 0);
      if (rnd() < 0.55) {
        const x2 = q.x + lx * 17.2 + q.dx * 2.5;
        const z2 = q.z + lz * 17.2 + q.dz * 2.5;
        if (canPlace(x2, z2, { extraRoad: 1.0 })) push(x2, z2, 7.2 + rnd() * 3.0, 2.4 + rnd() * 0.8, 'broad', 0);
      }
    }
  }
  // 5b. A few shade trees on the east side of the Janaki Mandir plaza (behind the temple from the start camera).
  for (const [x, z, h, r] of [[70, 21, 8.4, 2.7], [82, 2, 7.8, 2.5], [67, -34, 8.8, 2.8], [60, 34, 7.3, 2.3], [84, 33, 8.2, 2.6]]) {
    if (canPlace(x, z, { extraRoad: 0.8 })) push(x, z, h, r, 'broad', 0);
  }
  // 6. Sparse street trees and courtyard trees across the mapped city.
  for (let gx = -420; gx <= 500; gx += 25) {
    for (let gz = -430; gz <= 420; gz += 25) {
      const x = gx + (rnd() - 0.5) * 17;
      const z = gz + (rnd() - 0.5) * 17;
      if (rnd() > 0.24) continue;
      if (canPlace(x, z, { extraRoad: 1.5, allowCourtyard: false })) push(x, z, 6.0 + rnd() * 2.4, 2.0 + rnd() * 0.65, 'broad', 0);
    }
  }
  // 7. Outer green belt of the Terai: groves and tree lines beyond the mapped blocks.
  for (let gx = -930; gx <= 930; gx += 42) {
    for (let gz = -930; gz <= 930; gz += 42) {
      if (Math.abs(gx) < 400 && Math.abs(gz) < 400) continue;
      const x = gx + (rnd() - 0.5) * 32;
      const z = gz + (rnd() - 0.5) * 32;
      if (rnd() > 0.28) continue;
      if (canPlace(x, z, { extraRoad: 2.0, allowPondEdge: true })) push(x, z, 8.2 + rnd() * 4.2, 3.2 + rnd() * 1.5, 'broad', 0);
    }
  }

  // Build instanced leaf-card trees: two broadleaf shapes and one tall, narrow ashoka.
  const leafTex = makeLeafClusterTexture();
  const barkTex = makeBarkTexture();
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, color: 0xdfd6cb, roughness: 0.96, metalness: 0 });
  const leafMat = new THREE.MeshStandardMaterial({
    map: leafTex,
    color: 0xb9c4a6,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0,
  });
  const leafDepthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.4 });
  const variants = [
    buildTreeVariant('broad', 11),
    buildTreeVariant('broad', 29),
    buildTreeVariant('ashoka', 47),
  ];
  const buckets = variants.map(() => []);
  const dummy = new THREE.Object3D();
  for (const t of trees) {
    const vIndex = t.style === 'ashoka' ? 2 : (t.seed >>> 3) % 2;
    const v = variants[vIndex];
    // Scale each tree to the height and crown width chosen for its spot.
    dummy.position.set(t.x, 0, t.z);
    dummy.rotation.set(0, (t.seed % 6283) / 1000, 0);
    dummy.scale.set(t.r / v.crownRadius, t.h / v.height, t.r / v.crownRadius);
    dummy.updateMatrix();
    buckets[vIndex].push(dummy.matrix.clone());
  }
  let cardCount = 0;
  variants.forEach((v, i) => {
    const list = buckets[i];
    if (!list.length) return;
    const trunkMesh = new THREE.InstancedMesh(v.trunk, barkMat, list.length);
    const leafMesh = new THREE.InstancedMesh(v.leaves, leafMat, list.length);
    const tint = new THREE.Color();
    for (let k = 0; k < list.length; k++) {
      trunkMesh.setMatrixAt(k, list[k]);
      leafMesh.setMatrixAt(k, list[k]);
      // Small colour changes keep the grove from looking like one repeated tree.
      const r = mulberry32(i * 977 + k * 131);
      tint.setRGB(0.86 + r() * 0.2, 0.9 + r() * 0.14, 0.8 + r() * 0.18);
      leafMesh.setColorAt(k, tint);
    }
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    leafMesh.castShadow = true;
    leafMesh.receiveShadow = false;
    leafMesh.customDepthMaterial = leafDepthMat;
    trunkMesh.instanceMatrix.needsUpdate = true;
    leafMesh.instanceMatrix.needsUpdate = true;
    if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
    trunkMesh.computeBoundingSphere();
    leafMesh.computeBoundingSphere();
    trunkMesh.name = `trees-trunk-${i}`;
    leafMesh.name = `trees-leaves-${i}`;
    group.add(trunkMesh, leafMesh);
    cardCount += v.cardCount * list.length;
  });
  return { group, treeCount: trees.length, blobCount: cardCount };
}

// ---------- Landmark labels ----------

function makeLabelSprite(text, sub) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 1024, 256);
  const drawRound = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  drawRound(16, 30, 992, 196, 34);
  ctx.fillStyle = 'rgba(10, 18, 30, 0.82)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(233, 200, 142, 0.85)';
  ctx.stroke();
  ctx.fillStyle = '#e9c88e';
  ctx.beginPath();
  ctx.arc(88, 100, 16, 0, PI * 2);
  ctx.fill();
  ctx.textBaseline = 'middle';
  ctx.font = '700 62px Inter, "Segoe UI", sans-serif';
  ctx.fillStyle = '#fff6e6';
  ctx.fillText(text, 130, 100, 850);
  ctx.font = '500 34px Inter, "Segoe UI", sans-serif';
  ctx.fillStyle = '#c8d2e0';
  ctx.fillText(sub, 130, 168, 850);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(27, 6.75, 1);
  sprite.renderOrder = 60;
  return sprite;
}

function addLandmarkLabels(scene, map) {
  const labels = [];
  const specs = {
    'janaki-mandir': ['JANAKI MANDIR', 'Marble palace-temple · 1910', 27, 280],
    'vivah-mandap': ['VIVAH MANDAP', 'Pagoda wedding pavilion', 27, 240],
    'ram-mandir': ['RAM MANDIR', 'Brick pagoda · 1782', 24, 200],
    'rajarshi-janak-mandir': ['RAJARSHI JANAK MANDIR', 'Orange shikhara at Janak Chowk', 21, 200],
    'hanuman-mandir': ['HANUMAN MANDIR', 'Neighbourhood shrine', 15.5, 150],
  };
  for (const lm of map.landmarks || []) {
    const spec = specs[lm.id];
    if (!spec) continue;
    const sprite = makeLabelSprite(spec[0], spec[1]);
    sprite.position.set(lm.center[0], spec[2], lm.center[1]);
    sprite.userData.landmark = lm.id;
    sprite.userData.maxDist = spec[3];
    scene.add(sprite);
    labels.push(sprite);
  }
  return labels;
}

// ---------- World assembly ----------

export async function buildWorld({ scene, renderer, map, camera }) {
  // Warm atmospheric haze: distant rooftops layer into a soft amber-grey depth.
  scene.fog = new THREE.Fog(0xe2cfb6, 150, 1150);
  const sunDir = await setupSky(scene, renderer);

  const maps = await loadMaterialMaps(renderer);
  const surface = makeSurfaceMaps(renderer);
  const M = buildMaterials(maps, surface);

  // Textured terrain. Real terrain in Janakpur is flat, so the plane stays at y = 0.
  const groundGeo = new THREE.PlaneGeometry(4200, 4200, 1, 1);
  {
    const uv = groundGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 420, uv.getY(i) * 420);
  }
  const ground = new THREE.Mesh(groundGeo, M.ground);
  ground.rotation.x = -PI / 2;
  ground.position.y = -0.045;
  ground.receiveShadow = true;
  ground.name = 'ground';
  scene.add(ground);

  const ponds = buildPonds(map, M, maps);
  scene.add(ponds.group);

  scene.add(buildParks(map, M));
  scene.add(buildCityBuildings(map, M, maps, surface));
  scene.add(makeWarmHaze(surface));

  // TOWN 10 upgrades: modular building parts, bevels, street props, wires, AO, decals.
  const street = buildStreetDetails(map, M, maps, surface);
  scene.add(street.group);

  const temples = buildTemples(map, M);
  scene.add(temples.group);

  const trees = buildTrees(map, M);
  scene.add(trees.group);

  const labels = addLandmarkLabels(scene, map);

  const waterNormal = maps.waterNormal;
  function update(delta, t) {
    if (waterNormal) {
      waterNormal.offset.x = t * 0.011;
      waterNormal.offset.y = t * 0.007;
    }
    if (camera) {
      for (const label of labels) {
        const d = Math.hypot(label.position.x - camera.position.x, label.position.y - camera.position.y, label.position.z - camera.position.z);
        label.visible = d > 22 && d < label.userData.maxDist;
        const w = Math.max(8.5, Math.min(22, d * 0.13));
        label.scale.set(w, w / 4, 1);
      }
    }
  }

  return {
    materials: { road: M.roadAsphalt, path: M.roadPath },
    update,
    sunDir,
    labels,
    stats: {
      buildings: (map.buildings || []).length,
      trees: trees.treeCount,
      treeBlobs: trees.blobCount,
      ponds: (map.ponds || []).length,
      temples: temples.placed.length,
      ...street.stats,
    },
  };
}
