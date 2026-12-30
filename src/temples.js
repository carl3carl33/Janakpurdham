// Procedural 3D models for the temples around Janaki Mandir, Janakpur.
// Shapes follow the reference photos in public/reference/:
//   Ram Mandir .......... red-brick Nepali pagoda, three grey roof tiers, carved timber, gilt finials
//   Vivah Mandap ........ white marble pagoda pavilion, glass-fronted hall, four corner shrines
//   Rajarshi Janak ...... orange shikhara temple with a cream-and-maroon gate at Janak Chowk
//   Hanuman Mandir ...... small orange shikhara shrine with a porch
// Every model has its front on local +Z and its base at y = 0.

import * as THREE from 'three';

const PI = Math.PI;
const rng = (seed) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};
const shadow = (mesh, cast = true, receive = true) => {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
};

// ---------- Geometry helpers ----------

function scaleBoxUV(geo, w, h, d, uTile, vTile) {
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let face = 0; face < 6; face++) {
    for (let k = 0; k < 4; k++) {
      const i = face * 4 + k;
      uv.setXY(i, (uv.getX(i) * dims[face][0]) / uTile, (uv.getY(i) * dims[face][1]) / vTile);
    }
  }
  uv.needsUpdate = true;
}

function box(parent, mat, w, h, d, x = 0, y = 0, z = 0, opts = {}) {
  const { tileU = 2.2, tileV = 1.8, rotY = 0, cast = true, receive = true, name = '' } = opts;
  const geo = new THREE.BoxGeometry(w, h, d);
  scaleBoxUV(geo, w, h, d, tileU, tileV);
  const mesh = shadow(new THREE.Mesh(geo, mat), cast, receive);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function cyl(parent, mat, rTop, rBottom, h, x = 0, y = 0, z = 0, seg = 14, opts = {}) {
  const { cast = true, receive = true, open = false } = opts;
  const geo = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open);
  const mesh = shadow(new THREE.Mesh(geo, mat), cast, receive);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function strut(parent, mat, from, to, thick = 0.16) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const len = a.distanceTo(b);
  const geo = new THREE.BoxGeometry(thick, len, thick);
  const mesh = shadow(new THREE.Mesh(geo, mat));
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  parent.add(mesh);
  return mesh;
}

/** Window with a wooden frame, dark or glowing glass, and mullions. Faces local +Z before rotY. */
function addWindow(parent, x, y, z, w, h, rotY, mats, opts = {}) {
  const { fill = mats.glassWarm, frame = mats.wood, shutters = null, bars = true, sill = true } = opts;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  const fd = 0.18;
  // fill
  const fillMesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), fill);
  fillMesh.position.z = 0.02;
  g.add(fillMesh);
  // frame
  box(g, frame, w + 0.26, fd, fd, 0, h / 2 + 0.06, 0, { tileU: 1, tileV: 1 });
  box(g, frame, w + 0.26, fd, fd, 0, -h / 2 - 0.06, 0, { tileU: 1, tileV: 1 });
  box(g, frame, fd, h + 0.24, fd, -w / 2 - 0.05, 0, 0, { tileU: 1, tileV: 1 });
  box(g, frame, fd, h + 0.24, fd, w / 2 + 0.05, 0, 0, { tileU: 1, tileV: 1 });
  if (bars) {
    box(g, frame, 0.07, h, 0.12, 0, 0, 0.07, { tileU: 1, tileV: 1 });
    box(g, frame, w, 0.07, 0.12, 0, h * 0.08, 0.07, { tileU: 1, tileV: 1 });
  }
  if (shutters) {
    box(g, shutters, w * 0.26, h * 0.96, 0.09, -w / 2 - w * 0.14, 0, 0.09, { tileU: 1, tileV: 1 });
    box(g, shutters, w * 0.26, h * 0.96, 0.09, w / 2 + w * 0.14, 0, 0.09, { tileU: 1, tileV: 1 });
  }
  if (sill) box(g, mats.marble, w + 0.5, 0.12, 0.34, 0, -h / 2 - 0.16, 0.06, { tileU: 1.4, tileV: 1.4 });
  return g;
}

/**
 * Curved pagoda roof with upturned corners. a = eave half-width, b = top half-width, h = rise.
 * Returns a Group with the roof surface and a gilt eave trim.
 */
function pagodaRoof(a, b, h, roofMat, goldMat, opts = {}) {
  const { eaveLift = 0.8, power = 1.6, trim = 0.085, uvTile = 2.4 } = opts;
  const n = 8;
  const pos = [];
  const uv = [];
  const idx = [];
  const pointAt = (side, u, t) => {
    const w = a + (b - a) * t;
    const s = u * w;
    const lift = eaveLift * Math.pow(1 - t, 2.2);
    const y = h * Math.pow(t, power) + lift * Math.pow(Math.abs(u), 4);
    if (side === 0) return [s, y, w];
    if (side === 1) return [w, y, -s];
    if (side === 2) return [-s, y, -w];
    return [-w, y, s];
  };
  for (let side = 0; side < 4; side++) {
    const start = pos.length / 3;
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      for (let i = 0; i <= n; i++) {
        const u = -1 + (2 * i) / n;
        pos.push(...pointAt(side, u, t));
        uv.push(((u + 1) * 0.5 * a) / uvTile, (t * Math.hypot(a - b, h)) / uvTile);
      }
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const p = start + j * (n + 1) + i;
        idx.push(p, p + n + 1, p + 1, p + 1, p + n + 1, p + n + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const group = new THREE.Group();
  const roof = shadow(new THREE.Mesh(geo, roofMat));
  group.add(roof);

  if (trim > 0) {
    const pts = [];
    for (let side = 0; side < 4; side++) {
      for (let i = 0; i < n; i++) {
        const u = -1 + (2 * i) / n;
        const [x, y, z] = pointAt(side, u, 0);
        pts.push(new THREE.Vector3(x, y + 0.04, z));
      }
    }
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const trimMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, trim, 6, true), goldMat);
    group.add(trimMesh);
  }
  return group;
}

function finial(goldMat, scale = 1) {
  const g = new THREE.Group();
  const profile = [
    [0.0, 0.0], [0.5, 0.03], [0.56, 0.2], [0.27, 0.38], [0.36, 0.58], [0.52, 0.8],
    [0.28, 1.02], [0.2, 1.3], [0.3, 1.5], [0.13, 1.74], [0.08, 2.0], [0.03, 2.35], [0.0, 2.8],
  ].map(([r, y]) => new THREE.Vector2(r * scale, y * scale));
  const mesh = shadow(new THREE.Mesh(new THREE.LatheGeometry(profile, 14), goldMat));
  g.add(mesh);
  return g;
}

function flag(parent, x, y, z, colorMat, opts = {}) {
  const { poleH = 2.8, w = 1.7, h = 1.05, dir = 1 } = opts;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  cyl(g, new THREE.MeshStandardMaterial({ color: 0x4a4036, roughness: 0.6, metalness: 0.3 }), 0.035, 0.05, poleH, 0, poleH / 2, 0, 6);
  const geo = new THREE.PlaneGeometry(w, h, 6, 3);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) + w / 2) / w;
    p.setZ(i, Math.sin(u * PI * 1.6) * 0.13 * u);
    p.setY(i, p.getY(i) - u * 0.16);
  }
  geo.computeVertexNormals();
  const cloth = new THREE.Mesh(geo, colorMat);
  cloth.position.set(dir * (w / 2 + 0.04), poleH - h / 2 - 0.05, 0);
  g.add(cloth);
  return g;
}

/**
 * Multi-tier pagoda tower.
 * tiers: [{ a, b, h, drum, lift? }] from bottom to top. a/b are half-widths of eave/top.
 */
function pagodaTower(mats, cfg) {
  const {
    baseW, baseH, tiers, wallMat, frameMat, roofMat, trimMat = mats.maroon,
    windowFill = mats.glassWarm, windowFrame = mats.wood, windowsPerFace = 2,
    windowShutters = null, baseTile = 1.9, strutMat = mats.wood, finialScale = 1,
    strutCount = 3, finialMat = mats.gold,
  } = cfg;
  const g = new THREE.Group();
  box(g, wallMat, baseW, baseH, baseW, 0, baseH / 2, 0, { tileU: baseTile, tileV: 1.5 });
  // Stone footing and string courses.
  box(g, mats.stoneLight, baseW + 0.55, 0.55, baseW + 0.55, 0, 0.275, 0, { tileU: 1.8, tileV: 1.8 });
  box(g, mats.stoneLight, baseW + 0.2, 0.24, baseW + 0.2, 0, baseH - 0.2, 0, { tileU: 1.8, tileV: 1.8 });
  box(g, trimMat, baseW + 0.14, 0.3, baseW + 0.14, 0, baseH * 0.63, 0, { tileU: 1, tileV: 1 });

  // Windows on the four faces.
  if (windowsPerFace > 0) {
    const winW = baseW * (windowsPerFace === 1 ? 0.34 : 0.25);
    const winH = baseH * 0.4;
    const offsets = windowsPerFace === 1 ? [0] : [-baseW * 0.215, baseW * 0.215];
    const sides = [
      [0, baseW / 2 + 0.04, 0],
      [-baseW / 2 - 0.04, -PI / 2, 0],
      [0, -baseW / 2 - 0.04, PI],
      [baseW / 2 + 0.04, PI / 2, 0],
    ];
    for (const [x, z, rot] of sides) {
      for (const off of offsets) {
        const px = rot === 0 || Math.abs(rot) === PI ? off : x;
        const pz = Math.abs(rot) === PI / 2 ? off : z;
        addWindow(g, px, baseH * 0.42, pz, winW, winH, rot, mats, {
          fill: windowFill, frame: windowFrame, shutters: windowShutters, sill: true,
        });
      }
      // small carved lintel above the windows
      const lx = rot === 0 || Math.abs(rot) === PI ? 0 : x;
      const lz = Math.abs(rot) === PI / 2 ? 0 : z;
      box(g, windowFrame, windowsPerFace === 1 ? winW + 1.0 : baseW * 0.78, 0.2, 0.22, lx, baseH * 0.42 + winH / 2 + 0.42, lz, { rotY: rot, tileU: 1, tileV: 1 });
    }
  }

  let y = baseH;
  let wallHalf = baseW / 2;
  for (let ti = 0; ti < tiers.length; ti++) {
    const tier = tiers[ti];
    const { a, b, h, drum = 1.2, lift = 0.8 } = tier;
    // Eave bracket band.
    box(g, trimMat, a * 1.62, 0.26, a * 1.62, 0, y + 0.12, 0, { tileU: 1, tileV: 1 });
    // Slanted wooden struts under the eave.
    const lowY = Math.max(0.3, y - 1.5);
    const half = wallHalf;
    for (let k = 0; k < strutCount; k++) {
      const u = strutCount === 1 ? 0 : (-0.72 + (1.44 * k) / (strutCount - 1));
      const outX = u * a * 0.82;
      const inX = u * half * 0.9;
      const edge = a * 0.985;
      const topY = y + 0.16;
      strut(g, strutMat, [inX, lowY, half + 0.05], [outX, topY, edge], 0.17);
      strut(g, strutMat, [inX, lowY, -half - 0.05], [outX, topY, -edge], 0.17);
      strut(g, strutMat, [half + 0.05, lowY, inX], [edge, topY, outX], 0.17);
      strut(g, strutMat, [-half - 0.05, lowY, inX], [-edge, topY, outX], 0.17);
    }
    const roof = pagodaRoof(a, b, h, roofMat, mats.gold, { eaveLift: lift });
    roof.position.y = y + 0.2;
    g.add(roof);
    y += 0.2 + h;

    if (ti < tiers.length - 1 || drum > 0) {
      const dw = Math.max(0.9, b * 1.84);
      box(g, wallMat, dw, drum, dw, 0, y + drum / 2, 0, { tileU: baseTile, tileV: 1.5 });
      box(g, trimMat, dw + 0.16, 0.2, dw + 0.16, 0, y + drum * 0.55, 0, { tileU: 1, tileV: 1 });
      // little clerestory windows in the drum
      const drumWin = Math.min(1.3, dw * 0.26);
      const drumH = drum * 0.42;
      for (const [x, z, rot] of [[0, dw / 2 + 0.03, 0], [0, -dw / 2 - 0.03, PI], [dw / 2 + 0.03, 0, PI / 2], [-dw / 2 - 0.03, 0, -PI / 2]]) {
        addWindow(g, x, y + drum * 0.48, z, drumWin, drumH, rot, mats, { fill: windowFill, frame: windowFrame, bars: false, sill: false });
      }
      y += drum;
      wallHalf = dw / 2;
    }
  }
  // Top collar and finial.
  const topW = Math.max(0.9, wallHalf * 1.15);
  box(g, trimMat, topW, 0.32, topW, 0, y + 0.16, 0, { tileU: 1, tileV: 1 });
  const fin = finial(finialMat, finialScale);
  fin.position.y = y + 0.2;
  g.add(fin);
  g.userData.topY = y + 0.2 + 2.8 * finialScale;
  return g;
}

/** Square-plan curved shikhara (North Indian temple tower). */
function shikhara(mats, height, baseR, mat, opts = {}) {
  const g = new THREE.Group();
  const H = height;
  const profile = [
    [1.06, 0.0], [1.11, 0.06], [1.02, 0.12], [0.98, 0.22], [0.92, 0.4], [0.8, 0.58],
    [0.62, 0.75], [0.4, 0.88], [0.2, 0.955], [0.08, 0.99], [0.0, 1.0],
  ].map(([r, y]) => new THREE.Vector2(r * baseR, y * H));
  const geo = new THREE.LatheGeometry(profile, 4, PI / 4, PI * 2);
  geo.computeVertexNormals();
  const flat = mat.clone();
  flat.flatShading = true;
  flat.needsUpdate = true;
  const mesh = shadow(new THREE.Mesh(geo, flat));
  g.add(mesh);
  // Cream base band and three horizontal bands (bhumi amalaka).
  box(g, mats.stoneLight, baseR * 2.4, H * 0.1, baseR * 2.4, 0, H * 0.05, 0, { tileU: 2, tileV: 2 });
  for (const f of [0.2, 0.42, 0.64]) {
    const rr = baseR * (f < 0.3 ? 1.0 : f < 0.5 ? 0.86 : 0.65) * 2.16;
    box(g, mats.stoneLight, rr, H * 0.022, rr, 0, H * f, 0, { tileU: 2, tileV: 2 });
  }
  // Gilded amalaka and kalasha.
  const am = shadow(new THREE.Mesh(new THREE.SphereGeometry(baseR * 0.34, 14, 8), mats.gold));
  am.scale.set(1, 0.42, 1);
  am.position.y = H * 0.995;
  g.add(am);
  const fin = finial(mats.gold, opts.finialScale ?? 0.75);
  fin.position.y = H * 1.01;
  g.add(fin);
  g.userData.topY = H * 1.01 + 2.8 * (opts.finialScale ?? 0.75);
  return g;
}

function steps(parent, mats, width, count, rise, run, zFront, baseY = 0) {
  for (let i = 0; i < count; i++) {
    const h = (i + 1) * rise;
    box(parent, mats.stoneLight, width, h, run + 0.04, 0, baseY + h / 2, zFront + (count - 1 - i) * run, { tileU: 1.8, tileV: 1.4 });
  }
}

// ---------- Ram Mandir ----------
function buildRamMandir(mats) {
  const g = new THREE.Group();
  g.name = 'model-ram-mandir';
  const brick = mats.brick.clone();
  brick.color.set(0xf2d6c6);

  // Stone plinth.
  box(g, mats.stone, 28, 1.4, 18.5, 0, 0.7, 0, { tileU: 2.4, tileV: 2.4 });
  box(g, mats.marble, 28.6, 0.18, 19.1, 0, 1.45, 0, { tileU: 2.4, tileV: 2.4 });
  steps(g, mats, 8.5, 5, 0.24, 0.5, 9.25, 0.0);

  // Main (left) pagoda tower.
  const main = pagodaTower(mats, {
    baseW: 8.7, baseH: 6.6, wallMat: brick, frameMat: mats.wood, roofMat: mats.roof,
    windowFill: mats.lattice, windowFrame: mats.wood, windowsPerFace: 2, finialScale: 1.05,
    tiers: [
      { a: 6.7, b: 3.1, h: 2.7, drum: 1.35, lift: 0.85 },
      { a: 4.25, b: 2.1, h: 2.35, drum: 1.2, lift: 0.7 },
      { a: 3.0, b: 0.95, h: 2.25, drum: 0.0, lift: 0.6 },
    ],
  });
  main.position.set(-4.7, 1.52, -1.6);
  g.add(main);
  flag(main, 0.0, main.userData.topY - 0.3, 0, mats.flagSaffron, { poleH: 2.6, w: 1.7, h: 0.95 });

  // Smaller (right) pagoda tower.
  const second = pagodaTower(mats, {
    baseW: 7.3, baseH: 5.9, wallMat: brick, frameMat: mats.wood, roofMat: mats.roof,
    windowFill: mats.lattice, windowFrame: mats.wood, windowsPerFace: 2, finialScale: 0.9,
    tiers: [
      { a: 5.55, b: 2.6, h: 2.45, drum: 1.2, lift: 0.8 },
      { a: 3.6, b: 1.7, h: 2.1, drum: 1.0, lift: 0.65 },
      { a: 2.5, b: 0.8, h: 2.0, drum: 0.0, lift: 0.55 },
    ],
  });
  second.position.set(5.0, 1.52, -1.1);
  g.add(second);

  // Entrance porch: carved timber pillars, brick side walls, and a low pagoda roof.
  const porch = new THREE.Group();
  porch.position.set(0, 1.52, 5.6);
  g.add(porch);
  box(porch, brick, 9.6, 3.5, 3.6, 0, 1.75, 0, { tileU: 1.7, tileV: 1.4 });
  box(porch, mats.wood, 9.9, 0.3, 3.9, 0, 3.55, 0, { tileU: 1.2, tileV: 1.2 });
  // dark entrance doors
  addWindow(porch, 0, 1.95, 1.84, 2.0, 2.4, 0, mats, { fill: mats.lattice, frame: mats.wood, bars: true, sill: false });
  for (const x of [-4.35, -2.2, 2.2, 4.35]) {
    cyl(porch, mats.wood, 0.22, 0.26, 3.5, x, 1.75, 2.25, 8);
    box(porch, mats.gold, 0.46, 0.16, 0.46, x, 3.55, 2.25, { tileU: 1, tileV: 1 });
  }
  const porchRoof = pagodaRoof(5.5, 1.2, 2.1, mats.roof, mats.gold, { eaveLift: 0.65 });
  porchRoof.position.y = 3.75;
  porch.add(porchRoof);
  // Three struts on the front of the porch roof.
  for (const u of [-0.7, 0, 0.7]) strut(porch, mats.wood, [u * 4.4, 1.9, 2.25], [u * 4.3, 3.85, 5.1], 0.18);

  // Bell pavilion in the front-right corner of the courtyard.
  const bell = new THREE.Group();
  bell.position.set(11.2, 0, 8.7);
  g.add(bell);
  box(bell, mats.stone, 4.2, 0.5, 4.2, 0, 0.25, 0, { tileU: 1.2, tileV: 1.2 });
  for (const [x, z] of [[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]]) {
    box(bell, mats.stoneLight, 0.42, 3.3, 0.42, x, 2.1, z, { tileU: 1, tileV: 1.8 });
    box(bell, mats.flagRed, 0.5, 0.3, 0.5, x, 3.75, z, { tileU: 1, tileV: 1 });
  }
  box(bell, mats.stoneLight, 4.3, 0.32, 4.3, 0, 4.02, 0, { tileU: 1.5, tileV: 1.5 });
  box(bell, mats.wood, 3.9, 0.28, 3.9, 0, 4.3, 0, { tileU: 1.2, tileV: 1.2 });
  const bellRoof = pagodaRoof(2.75, 0.5, 1.5, mats.roof, mats.gold, { eaveLift: 0.45, trim: 0.06 });
  bellRoof.position.y = 4.45;
  bell.add(bellRoof);
  const dome = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.72, 16, 10, 0, PI * 2, 0, PI / 2), mats.flagSaffron));
  dome.position.y = 5.95;
  bell.add(dome);
  const bellFin = finial(mats.gold, 0.35);
  bellFin.position.y = 6.45;
  bell.add(bellFin);
  // Brass bell hanging from the beam.
  const bellBody = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.62, 0.95, 16, 1, true), mats.brass));
  bellBody.position.set(0, 3.2, 0);
  bell.add(bellBody);
  const bellCap = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 8), mats.brass));
  bellCap.position.set(0, 3.68, 0);
  bell.add(bellCap);
  cyl(bell, mats.brass, 0.07, 0.09, 0.5, 0, 3.95, 0, 8);

  // Low boundary wall at the back of the plinth with little shrines.
  for (const x of [-11.5, 11.5]) {
    box(g, mats.brick, 2.4, 1.6, 2.4, x, 2.3, -6.8, { tileU: 1.2, tileV: 1.1 });
    const mini = pagodaRoof(1.9, 0.35, 1.1, mats.roof, mats.gold, { eaveLift: 0.35, trim: 0.05 });
    mini.position.set(x, 3.1, -6.8);
    g.add(mini);
  }
  return g;
}

// ---------- Vivah Mandap ----------
function buildVivahMandap(mats) {
  const g = new THREE.Group();
  g.name = 'model-vivah-mandap';
  const white = mats.marble;

  // Raised marble platform (OSM footprint is ~44.5 m square).
  box(g, white, 43.5, 1.8, 43.5, 0, 1.25, 0, { tileU: 3.0, tileV: 3.0 });
  box(g, mats.marbleWarm, 44.1, 0.3, 44.1, 0, 0.55, 0, { tileU: 3.0, tileV: 3.0 });
  box(g, mats.marbleWarm, 44.0, 0.22, 44.0, 0, 2.2, 0, { tileU: 3.0, tileV: 3.0 });
  steps(g, mats, 12.5, 6, 0.3, 0.55, 22.0, 0.0);

  // Balustrade around the platform (open at the front steps).
  const yB = 2.31;
  for (const x of [-21.4, 21.4]) {
    box(g, white, 0.38, 0.85, 42.4, x, yB + 0.42, 0, { tileU: 1.6, tileV: 1.6 });
    for (let z = -21; z <= 21; z += 4.2) box(g, mats.marbleWarm, 0.62, 1.15, 0.62, x, yB + 0.57, z, { tileU: 1.2, tileV: 1.2 });
  }
  box(g, white, 42.4, 0.85, 0.38, 0, yB + 0.42, -21.4, { tileU: 1.6, tileV: 1.6 });
  for (let x = -21; x <= 21; x += 4.2) box(g, mats.marbleWarm, 0.62, 1.15, 0.62, x, yB + 0.57, -21.4, { tileU: 1.2, tileV: 1.2 });
  for (const s of [-1, 1]) {
    box(g, white, 14.2, 0.85, 0.38, s * 14.5, yB + 0.42, 21.4, { tileU: 1.6, tileV: 1.6 });
    for (const x of [7.6, 10.7, 13.8, 16.9, 20.0]) box(g, mats.marbleWarm, 0.62, 1.15, 0.62, s * x, yB + 0.57, 21.4, { tileU: 1.2, tileV: 1.2 });
  }

  // Central hall.
  const hall = new THREE.Group();
  hall.position.y = 2.31;
  g.add(hall);
  const H = 7.2;
  box(hall, white, 17.4, H, 17.4, 0, H / 2, 0, { tileU: 2.6, tileV: 2.6 });
  // Base and cornice bands with maroon trim.
  box(hall, mats.marbleWarm, 18.2, 0.55, 18.2, 0, 0.3, 0, { tileU: 2.6, tileV: 2.6 });
  box(hall, mats.marbleWarm, 18.0, 0.45, 18.0, 0, H - 0.3, 0, { tileU: 2.6, tileV: 2.6 });
  box(hall, mats.maroon, 18.25, 0.2, 18.25, 0, H - 1.05, 0, { tileU: 1, tileV: 1 });
  // Corner pilasters.
  for (const [x, z] of [[-8.75, -8.75], [8.75, -8.75], [-8.75, 8.75], [8.75, 8.75]]) {
    box(hall, mats.marbleWarm, 0.85, H, 0.85, x, H / 2, z, { tileU: 1.8, tileV: 2.4 });
    box(hall, mats.gold, 1.05, 0.22, 1.05, x, H - 0.05, z, { tileU: 1, tileV: 1 });
  }
  // Warm glass windows with timber frames and maroon shutters.
  const baseY = 3.9;
  for (const x of [-5.5, -2.0, 2.0, 5.5]) {
    addWindow(hall, x, baseY, 8.74, 2.25, 3.5, 0, mats, { fill: mats.glassWarm, frame: mats.wood, shutters: mats.maroon, sill: true });
    addWindow(hall, -x, baseY, -8.74, 2.25, 3.5, PI, mats, { fill: mats.glassWarm, frame: mats.wood, shutters: mats.maroon, sill: true });
  }
  for (const z of [-5.4, -1.8, 1.8, 5.4]) {
    addWindow(hall, 8.74, baseY, z, 2.1, 3.5, PI / 2, mats, { fill: mats.glassWarm, frame: mats.wood, shutters: mats.maroon, sill: true });
    addWindow(hall, -8.74, baseY, z, 2.1, 3.5, -PI / 2, mats, { fill: mats.glassWarm, frame: mats.wood, shutters: mats.maroon, sill: true });
  }
  // Front glass entrance and a small columned porch.
  for (const x of [-6.9, -4.2, 4.2, 6.9]) {
    cyl(hall, mats.marbleWarm, 0.3, 0.34, 5.4, x, 2.7, 10.0, 12);
    box(hall, mats.gold, 0.78, 0.24, 0.78, x, 5.48, 10.0, { tileU: 1, tileV: 1 });
    box(hall, mats.marbleWarm, 0.72, 0.3, 0.72, x, 0.35, 10.0, { tileU: 1, tileV: 1 });
  }
  box(hall, white, 15.2, 0.42, 2.6, 0, 5.8, 9.9, { tileU: 2.4, tileV: 2.4 });
  box(hall, mats.maroon, 15.0, 0.18, 2.5, 0, 5.58, 9.9, { tileU: 1, tileV: 1 });
  const porchRoof = pagodaRoof(8.1, 2.0, 1.9, mats.roof, mats.gold, { eaveLift: 0.65 });
  porchRoof.position.set(0, 6.15, 9.9);
  porchRoof.scale.z = 0.34;
  hall.add(porchRoof);

  // Lower tier roof.
  const roof1 = pagodaRoof(13.6, 4.7, 4.1, mats.roof, mats.gold, { eaveLift: 1.0 });
  roof1.position.y = H + 0.15;
  hall.add(roof1);
  for (const side of [0, 1, 2, 3]) {
    for (const u of [-0.68, 0, 0.68]) {
      const s = u * 8.0;
      const strutTopY = H + 0.45;
      const eave = 12.5;
      if (side === 0) strut(hall, mats.wood, [s, H - 1.7, 8.72], [s * 1.36, strutTopY, eave], 0.19);
      if (side === 2) strut(hall, mats.wood, [s, H - 1.7, -8.72], [s * 1.36, strutTopY, -eave], 0.19);
      if (side === 1) strut(hall, mats.wood, [8.72, H - 1.7, s], [eave, strutTopY, s * 1.36], 0.19);
      if (side === 3) strut(hall, mats.wood, [-8.72, H - 1.7, s], [-eave, strutTopY, s * 1.36], 0.19);
    }
  }

  // Clerestory drum and upper roof.
  let y = H + 0.15 + 4.1;
  box(hall, white, 8.9, 3.0, 8.9, 0, y + 1.5, 0, { tileU: 2.4, tileV: 2.4 });
  box(hall, mats.maroon, 9.1, 0.22, 9.1, 0, y + 0.55, 0, { tileU: 1, tileV: 1 });
  for (const [x, z, rot] of [[0, 4.47, 0], [0, -4.47, PI], [4.47, 0, PI / 2], [-4.47, 0, -PI / 2]]) {
    addWindow(hall, x, y + 1.7, z, 1.9, 1.5, rot, mats, { fill: mats.glassWarm, frame: mats.wood, bars: true, sill: true });
  }
  y += 3.0;
  const roof2 = pagodaRoof(8.3, 1.5, 4.3, mats.roof, mats.gold, { eaveLift: 1.0 });
  roof2.position.y = y + 0.12;
  hall.add(roof2);
  y += 0.12 + 4.3;
  box(hall, mats.maroon, 2.5, 0.35, 2.5, 0, y + 0.16, 0, { tileU: 1, tileV: 1 });
  const fin = finial(mats.gold, 1.25);
  fin.position.y = y + 0.22;
  hall.add(fin);
  const hallTop = 2.31 + y + 0.22 + 2.8 * 1.25;
  g.userData.topY = hallTop;
  flag(hall, 0.0, y + 0.2 + 2.8 * 1.25 - 0.25, 0, mats.flagSaffron, { poleH: 3.2, w: 2.1, h: 1.15 });

  // Four corner shrines.
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const shrine = pagodaTower(mats, {
      baseW: 4.4, baseH: 3.2, wallMat: white, frameMat: mats.marbleWarm, roofMat: mats.roof,
      windowFill: mats.glassWarm, windowFrame: mats.wood, windowShutters: mats.maroon, windowsPerFace: 1,
      baseTile: 2.2, finialScale: 0.45, strutCount: 1,
      tiers: [
        { a: 3.55, b: 1.55, h: 1.75, drum: 0.85, lift: 0.55 },
        { a: 2.2, b: 0.62, h: 1.55, drum: 0.0, lift: 0.45 },
      ],
    });
    shrine.position.set(sx * 16.7, 2.31, sz * 16.7);
    g.add(shrine);
  }
  // Small front lamps on the platform edge.
  for (const x of [-7.8, 7.8]) {
    cyl(g, mats.stoneLight, 0.42, 0.52, 1.2, x, 2.9, 20.7, 10);
    const bowl = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.3, 0.42, 12), mats.gold));
    bowl.position.set(x, 3.72, 20.7);
    g.add(bowl);
  }
  return g;
}

// ---------- Rajarshi Janak Mandir ----------
function buildRajarshiJanak(mats) {
  const g = new THREE.Group();
  g.name = 'model-rajarshi-janak-mandir';
  const saffron = mats.orangePlaster;
  const cream = mats.plasterCream;

  // Paved compound and boundary wall (OSM footprint is ~28 x 20 m).
  box(g, mats.paving, 26.5, 0.16, 17.5, 0, 0.08, 0, { tileU: 2.6, tileV: 2.6 });
  // Side and back walls.
  for (const x of [-12.8, 12.8]) {
    box(g, cream, 0.45, 1.9, 16.8, x, 1.1, 0, { tileU: 2.2, tileV: 2.0 });
    box(g, saffron, 0.62, 0.22, 17.0, x, 2.15, 0, { tileU: 2, tileV: 2 });
    for (let z = -8; z <= 8; z += 4) {
      box(g, saffron, 0.8, 2.7, 0.8, x, 1.5, z, { tileU: 1.6, tileV: 1.8 });
      box(g, mats.stoneLight, 1.0, 0.22, 1.0, x, 2.95, z, { tileU: 1, tileV: 1 });
      const cap = shadow(new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.55, 4), mats.gold));
      cap.position.set(x, 3.32, z);
      cap.rotation.y = PI / 4;
      g.add(cap);
    }
  }
  box(g, cream, 25.6, 1.9, 0.45, 0, 1.1, -8.4, { tileU: 2.2, tileV: 2.0 });
  box(g, saffron, 25.8, 0.22, 0.62, 0, 2.15, -8.4, { tileU: 2, tileV: 2 });
  for (const s of [-1, 1]) {
    box(g, cream, 9.5, 1.9, 0.45, s * 8.0, 1.1, 8.4, { tileU: 2.2, tileV: 2.0 });
    box(g, saffron, 9.6, 0.22, 0.62, s * 8.0, 2.15, 8.4, { tileU: 2, tileV: 2 });
  }

  // Ornate entrance gate facing south toward Dhanush Sagar.
  for (const x of [-3.1, 3.1]) {
    box(g, cream, 1.25, 4.9, 1.3, x, 2.55, 8.45, { tileU: 2, tileV: 2 });
    box(g, saffron, 1.55, 0.45, 1.6, x, 0.35, 8.45, { tileU: 2, tileV: 2 });
    box(g, saffron, 1.55, 0.45, 1.6, x, 4.65, 8.45, { tileU: 2, tileV: 2 });
    box(g, mats.gold, 1.7, 0.25, 1.75, x, 5.05, 8.45, { tileU: 1, tileV: 1 });
    const kal = finial(mats.gold, 0.3);
    kal.position.set(x, 5.2, 8.45);
    g.add(kal);
  }
  const arch = new THREE.Mesh(new THREE.TorusGeometry(3.1, 0.36, 10, 28, PI), mats.flagRed);
  arch.position.set(0, 4.6, 8.45);
  shadow(arch);
  g.add(arch);
  box(g, saffron, 4.5, 1.05, 0.9, 0, 6.7, 8.45, { tileU: 2, tileV: 2 });
  const pediment = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.9, 3), mats.flagSaffron);
  pediment.rotation.x = PI / 2;
  pediment.rotation.z = PI;
  pediment.scale.set(1, 1, 0.42);
  pediment.position.set(0, 9.2, 8.45);
  shadow(pediment);
  g.add(pediment);
  const gateFin = finial(mats.gold, 0.36);
  gateFin.position.set(0, 10.2, 8.45);
  g.add(gateFin);

  // Main shrine platform.
  box(g, mats.stone, 13.0, 1.3, 11.0, 0, 0.65, -1.8, { tileU: 2.2, tileV: 2.2 });
  box(g, mats.marble, 13.5, 0.2, 11.5, 0, 1.36, -1.8, { tileU: 2.2, tileV: 2.2 });
  steps(g, mats, 6.0, 4, 0.3, 0.5, 5.2, 0.16);

  // Orange wall block under the tower.
  const towerBaseY = 1.46;
  box(g, saffron, 8.1, 4.6, 8.1, 0, towerBaseY + 2.3, -2.0, { tileU: 2.0, tileV: 2.0 });
  box(g, cream, 8.5, 0.5, 8.5, 0, towerBaseY + 0.3, -2.0, { tileU: 2, tileV: 2 });
  box(g, mats.marbleWarm, 8.42, 0.35, 8.42, 0, towerBaseY + 4.45, -2.0, { tileU: 2, tileV: 2 });
  // Door and niches on the base.
  addWindow(g, 0, towerBaseY + 1.9, 2.1, 2.1, 2.8, 0, mats, { fill: mats.lattice, frame: mats.wood, sill: false });
  for (const z of [-3.8, -0.2]) {
    addWindow(g, 4.1, towerBaseY + 2.15, -2.0 + z, 1.25, 1.8, PI / 2, mats, { fill: mats.amberGlass, frame: mats.stoneLight, bars: false });
    addWindow(g, -4.1, towerBaseY + 2.15, -2.0 + z, 1.25, 1.8, -PI / 2, mats, { fill: mats.amberGlass, frame: mats.stoneLight, bars: false });
  }

  // Curved orange shikhara.
  const shik = shikhara(mats, 11.3, 4.05, saffron, { finialScale: 0.85 });
  shik.position.set(0, towerBaseY + 4.55, -2.0);
  g.add(shik);
  flag(shik, 0, shik.userData.topY - 0.2, 0, mats.flagSaffron, { poleH: 2.8, w: 1.9, h: 1.05 });

  // Attached mandapa / porch in front with three small domes.
  box(g, saffron, 7.8, 4.0, 4.6, 0, towerBaseY + 2.0, 4.0, { tileU: 2.0, tileV: 2.0 });
  box(g, cream, 8.2, 0.45, 5.0, 0, towerBaseY + 3.75, 4.0, { tileU: 2, tileV: 2 });
  addWindow(g, 0, towerBaseY + 1.85, 6.34, 2.0, 2.6, 0, mats, { fill: mats.lattice, frame: mats.wood, sill: false });
  for (const x of [-3.5, 3.5]) {
    addWindow(g, x, towerBaseY + 1.9, 6.34, 1.25, 1.9, 0, mats, { fill: mats.amberGlass, frame: mats.stoneLight, bars: false });
    cyl(g, mats.marble, 0.34, 0.4, 3.8, x * 1.06, towerBaseY + 1.9, 6.15, 12);
    const cap = shadow(new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.65, 8), mats.gold));
    cap.position.set(x * 1.06, towerBaseY + 4.2, 6.15);
    g.add(cap);
  }
  // Three chhatri domes over the mandapa.
  for (const [dx, dy, dz, r] of [[0, 3.9, 4.0, 1.65], [-2.9, 3.3, 3.6, 1.0], [2.9, 3.3, 3.6, 1.0]]) {
    cyl(g, cream, r * 0.55, r * 0.62, 1.5, dx, towerBaseY + dy - 0.6, dz, 14);
    box(g, mats.gold, r * 1.55, 0.16, r * 1.55, dx, towerBaseY + dy + 0.18, dz, { tileU: 1, tileV: 1 });
    const dome = shadow(new THREE.Mesh(new THREE.SphereGeometry(r, 18, 10, 0, PI * 2, 0, PI / 2), saffron));
    dome.scale.y = 0.95;
    dome.position.set(dx, towerBaseY + dy + 0.22, dz);
    g.add(dome);
    cyl(g, mats.gold, 0.05, 0.07, 0.7, dx, towerBaseY + dy + 0.22 + r * 0.95 + 0.2, dz, 6);
    const finialBall = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mats.gold));
    finialBall.position.set(dx, towerBaseY + dy + 0.22 + r * 0.95 + 0.58, dz);
    g.add(finialBall);
  }

  // Two small side shrines inside the courtyard.
  for (const s of [-1, 1]) {
    box(g, cream, 2.6, 2.0, 2.6, s * 9.6, 1.16, 4.8, { tileU: 1.6, tileV: 1.6 });
    const mini = shikhara(mats, 3.4, 1.15, saffron, { finialScale: 0.3 });
    mini.position.set(s * 9.6, 2.16, 4.8);
    g.add(mini);
  }
  return g;
}

// ---------- Hanuman Mandir ----------
function buildHanumanMandir(mats) {
  const g = new THREE.Group();
  g.name = 'model-hanuman-mandir';
  const saffron = mats.orangePlaster;
  const cream = mats.plasterCream;

  box(g, mats.paving, 21, 0.16, 14.5, 0, 0.08, 0, { tileU: 2.6, tileV: 2.6 });
  // Low compound wall with an opening at the front.
  for (const x of [-10.4, 10.4]) {
    box(g, cream, 0.35, 1.35, 14.2, x, 0.8, 0, { tileU: 2.2, tileV: 1.8 });
    box(g, saffron, 0.5, 0.22, 14.4, x, 1.52, 0, { tileU: 2, tileV: 2 });
    for (const z of [-7, -3.5, 0, 3.5, 7]) box(g, saffron, 0.62, 1.95, 0.62, x, 1.05, z, { tileU: 1.4, tileV: 1.6 });
  }
  box(g, cream, 20.8, 1.35, 0.35, 0, 0.8, -7.1, { tileU: 2.2, tileV: 1.8 });
  box(g, saffron, 21, 0.22, 0.5, 0, 1.52, -7.1, { tileU: 2, tileV: 2 });
  for (const s of [-1, 1]) {
    box(g, cream, 7.8, 1.35, 0.35, s * 6.5, 0.8, 7.1, { tileU: 2.2, tileV: 1.8 });
    box(g, saffron, 7.9, 0.22, 0.5, s * 6.5, 1.52, 7.1, { tileU: 2, tileV: 2 });
    box(g, saffron, 0.85, 3.6, 0.85, s * 2.5, 1.95, 7.1, { tileU: 1.6, tileV: 1.6 });
    box(g, mats.gold, 1.05, 0.25, 1.05, s * 2.5, 3.82, 7.1, { tileU: 1, tileV: 1 });
  }
  const arch = shadow(new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.25, 8, 24, PI), mats.flagSaffron));
  arch.position.set(0, 3.55, 7.1);
  g.add(arch);

  // Shrine.
  box(g, mats.stone, 7.6, 1.0, 7.2, 0, 0.58, -0.6, { tileU: 2.2, tileV: 2.2 });
  steps(g, mats, 4.0, 3, 0.28, 0.48, 3.0, 0.16);
  const baseY = 1.1;
  box(g, saffron, 5.4, 3.4, 5.4, 0, baseY + 1.7, -0.8, { tileU: 1.9, tileV: 1.8 });
  box(g, cream, 5.8, 0.42, 5.8, 0, baseY + 0.25, -0.8, { tileU: 2, tileV: 2 });
  box(g, mats.marbleWarm, 5.6, 0.28, 5.6, 0, baseY + 3.2, -0.8, { tileU: 2, tileV: 2 });
  addWindow(g, 0, baseY + 1.55, 1.94, 1.8, 2.2, 0, mats, { fill: mats.lattice, frame: mats.wood, sill: false });
  const shik = shikhara(mats, 7.6, 2.75, saffron, { finialScale: 0.6 });
  shik.position.set(0, baseY + 3.3, -0.8);
  g.add(shik);
  flag(shik, 0, shik.userData.topY - 0.15, 0, mats.flagRed, { poleH: 2.2, w: 1.5, h: 0.85 });

  // Porch pillars and small roof.
  for (const x of [-2.25, 2.25]) {
    cyl(g, cream, 0.26, 0.32, 3.6, x, baseY + 1.8, 2.9, 12);
    box(g, mats.gold, 0.7, 0.22, 0.7, x, baseY + 3.65, 2.9, { tileU: 1, tileV: 1 });
  }
  box(g, cream, 5.8, 0.35, 2.6, 0, baseY + 3.9, 2.5, { tileU: 2, tileV: 2 });
  const pRoof = pagodaRoof(3.6, 0.7, 1.5, mats.roof, mats.gold, { eaveLift: 0.45, trim: 0.055 });
  pRoof.position.set(0, baseY + 4.08, 2.6);
  pRoof.scale.z = 0.72;
  g.add(pRoof);
  return g;
}

/** Build all standalone temple models and place them on their OSM positions. */
export function buildTemples(map, mats) {
  const group = new THREE.Group();
  group.name = 'temples';
  const builders = {
    'ram-mandir': buildRamMandir,
    'vivah-mandap': buildVivahMandap,
    'rajarshi-janak': buildRajarshiJanak,
    hanuman: buildHanumanMandir,
  };
  const placed = [];
  for (const lm of map.landmarks || []) {
    const builder = builders[lm.kind];
    if (!builder) continue;
    const model = builder(mats);
    model.position.set(lm.center[0], 0.03, lm.center[1]);
    model.rotation.y = lm.rotationY || 0;
    group.add(model);
    placed.push({ id: lm.id, name: lm.name, top: model.userData.topY || lm.height || 15, center: lm.center });
  }
  return { group, placed };
}
