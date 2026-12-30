// TOWN 10 upgrades: procedural surfaces, bevels, modular building parts, street props,
// overhead wires, contact ambient occlusion, weathering decals and warm distance haze.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;
const PATH_CLS = new Set(['footway', 'path', 'cycleway', 'pedestrian', 'steps']);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const makeCanvas = (w, h = w) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
function canvasTexture(canvas, { srgb = false, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  return t;
}
/** Convert a grayscale height canvas into a tangent-space normal map canvas. */
function heightToNormalCanvas(heightCanvas, strength) {
  const S = heightCanvas.width;
  const H = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, S, H).data;
  const out = makeCanvas(S, H);
  const octx = out.getContext('2d');
  const img = octx.createImageData(S, H);
  const at = (x, y) => src[(((y + H) % H) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx;
      let ny = dy;
      let nz = 1;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      const i = (y * S + x) * 4;
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

// ---------- Procedural surface maps ----------

function makeAsphaltMaps(aniso) {
  const S = 512;
  const a = makeCanvas(S), h = makeCanvas(S), r = makeCanvas(S);
  const ac = a.getContext('2d'), hc = h.getContext('2d'), rc = r.getContext('2d');
  const rnd = mulberry32(4401);
  ac.fillStyle = '#46484b';
  ac.fillRect(0, 0, S, S);
  hc.fillStyle = '#808080';
  hc.fillRect(0, 0, S, S);
  rc.fillStyle = '#dcdcdc';
  rc.fillRect(0, 0, S, S);
  // Tar repair patches (some darker fresh tar, some pale worn patches).
  for (let i = 0; i < 6; i++) {
    const x = rnd() * S, y = rnd() * S, w = 60 + rnd() * 150, ht = 40 + rnd() * 100;
    const dark = rnd() > 0.45;
    ac.fillStyle = dark ? 'rgba(28,29,31,0.26)' : 'rgba(124,124,124,0.10)';
    ac.fillRect(x, y, w, ht);
    hc.fillStyle = dark ? 'rgba(70,70,70,0.3)' : 'rgba(148,148,148,0.22)';
    hc.fillRect(x, y, w, ht);
    rc.fillStyle = dark ? 'rgba(186,186,186,0.5)' : 'rgba(238,238,238,0.4)';
    rc.fillRect(x, y, w, ht);
  }
  // Aggregate stones and tar grain.
  for (let i = 0; i < 9500; i++) {
    const x = rnd() * S, y = rnd() * S, sz = 0.8 + rnd() * 1.8;
    const v = Math.floor(48 + rnd() * 118);
    ac.fillStyle = rnd() < 0.16
      ? `rgba(${150 + rnd() * 40 | 0},${126 + rnd() * 28 | 0},${98 + rnd() * 24 | 0},0.5)`
      : `rgba(${v},${v},${v + 4},0.55)`;
    ac.fillRect(x, y, sz, sz);
    const hv = Math.floor(90 + rnd() * 120);
    hc.fillStyle = `rgba(${hv},${hv},${hv},0.6)`;
    hc.fillRect(x, y, sz, sz);
  }
  // Two smoother, darker wheel tracks running along the road (canvas x = along road).
  for (const cy of [S * 0.3, S * 0.7]) {
    for (const ctx of [ac, rc]) {
      const g = ctx.createLinearGradient(0, cy - 34, 0, cy + 34);
      const col = ctx === ac ? '96,98,101' : '168,168,168';
      g.addColorStop(0, `rgba(${col},0)`);
      g.addColorStop(0.5, ctx === ac ? 'rgba(96,98,101,0.13)' : 'rgba(168,168,168,0.5)');
      g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, cy - 34, S, 68);
    }
  }
  // Oil stains.
  for (let i = 0; i < 7; i++) {
    const g = rc.createRadialGradient(0, 0, 2, 0, 0, 18 + rnd() * 22);
    g.addColorStop(0, 'rgba(128,128,128,0.55)');
    g.addColorStop(1, 'rgba(128,128,128,0)');
    rc.save();
    rc.translate(rnd() * S, rnd() * S);
    rc.fillStyle = g;
    rc.fillRect(-50, -50, 100, 100);
    rc.restore();
    ac.save();
    ac.translate(rnd() * S, rnd() * S);
    ac.fillStyle = 'rgba(18,18,20,0.25)';
    ac.beginPath();
    ac.ellipse(0, 0, 14 + rnd() * 18, 8 + rnd() * 12, rnd() * 3, 0, PI * 2);
    ac.fill();
    ac.restore();
  }
  // Cracks (dark grooves in the height map so the normal map shows depth).
  for (let i = 0; i < 8; i++) {
    let x = rnd() * S, y = rnd() * S;
    const ang = rnd() * PI * 2;
    for (const [ctx, lw, col] of [[ac, 1.8, 'rgba(16,16,18,0.7)'], [hc, 2.6, 'rgba(10,10,10,0.9)'], [rc, 2, 'rgba(238,238,238,0.6)']]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x, y);
      let px = x, py = y;
      for (let k = 0; k < 14; k++) {
        px += Math.cos(ang) + (rnd() - 0.5) * 1.8;
        py += Math.sin(ang) + (rnd() - 0.5) * 1.8;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }
  return {
    albedo: canvasTexture(a, { srgb: true, aniso }),
    normal: canvasTexture(heightToNormalCanvas(h, 1.7), { aniso }),
    rough: canvasTexture(r, { aniso }),
  };
}

function makeCobbleMaps(aniso) {
  const S = 512;
  const a = makeCanvas(S), h = makeCanvas(S), r = makeCanvas(S);
  const ac = a.getContext('2d'), hc = h.getContext('2d'), rc = r.getContext('2d');
  const rnd = mulberry32(7711);
  ac.fillStyle = '#6f6254';
  ac.fillRect(0, 0, S, S);
  hc.fillStyle = '#1c1c1c';
  hc.fillRect(0, 0, S, S);
  rc.fillStyle = '#f2f2f2';
  rc.fillRect(0, 0, S, S);
  const cols = 7, rows = 8;
  const cw = S / cols, ch = S / rows;
  const stones = ['#b9ad9a', '#a89b87', '#c3b7a3', '#9e9384', '#b3a48d', '#958c80'];
  for (let row = 0; row < rows; row++) {
    for (let col = -1; col <= cols; col++) {
      const cx = (col + (row % 2 ? 0.5 : 0)) * cw + cw / 2 + (rnd() - 0.5) * 4;
      const cy = row * ch + ch / 2 + (rnd() - 0.5) * 4;
      const rx = cw * 0.43, ry = ch * 0.41;
      for (const dx of [0, S]) {
        // Albedo: domed stone, lighter at the crown, darker at gaps.
        const g = ac.createRadialGradient(cx + dx - rx * 0.25, cy - ry * 0.3, 1, cx + dx, cy, rx * 1.2);
        g.addColorStop(0, stones[Math.floor(rnd() * stones.length)]);
        g.addColorStop(0.72, '#8a7f70');
        g.addColorStop(1, '#4c4339');
        ac.fillStyle = g;
        ac.beginPath();
        ac.ellipse(cx + dx, cy, rx, ry, 0, 0, PI * 2);
        ac.fill();
        // Height: bright crown falling quickly into the dark joint.
        const hg = hc.createRadialGradient(cx + dx, cy, 1, cx + dx, cy, rx * 1.08);
        hg.addColorStop(0, '#f0f0f0');
        hg.addColorStop(0.7, '#9a9a9a');
        hg.addColorStop(1, '#101010');
        hc.fillStyle = hg;
        hc.beginPath();
        hc.ellipse(cx + dx, cy, rx, ry, 0, 0, PI * 2);
        hc.fill();
        // Roughness: matte worn tops, glossy wet stone on some.
        rc.fillStyle = rnd() < 0.18 ? 'rgba(84,84,84,0.9)' : `rgba(${176 + rnd() * 40 | 0},${176 + rnd() * 40 | 0},${176 + rnd() * 40 | 0},0.9)`;
        rc.beginPath();
        rc.ellipse(cx + dx, cy, rx, ry, 0, 0, PI * 2);
        rc.fill();
      }
    }
  }
  return {
    albedo: canvasTexture(a, { srgb: true, aniso }),
    normal: canvasTexture(heightToNormalCanvas(h, 3.2), { aniso }),
    rough: canvasTexture(r, { aniso }),
  };
}

function makeBrickMaps(aniso) {
  const S = 512;
  const a = makeCanvas(S), h = makeCanvas(S), r = makeCanvas(S);
  const ac = a.getContext('2d'), hc = h.getContext('2d'), rc = r.getContext('2d');
  const rnd = mulberry32(5502);
  ac.fillStyle = '#b3a595';
  ac.fillRect(0, 0, S, S);
  hc.fillStyle = '#262626';
  hc.fillRect(0, 0, S, S);
  rc.fillStyle = '#f2f2f2';
  rc.fillRect(0, 0, S, S);
  const rows = 16, bw = 64, bh = S / rows, gap = 3;
  const tones = ['#a9522f', '#b45d36', '#96482c', '#bd6a44', '#8c4a34', '#a65b3d', '#7d4634'];
  for (let row = 0; row < rows; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = -bw; x < S + bw; x += bw) {
      const bx = x + off + gap, by = row * bh + gap, w = bw - gap * 2, ht = bh - gap * 2;
      const col = tones[Math.floor(rnd() * tones.length)];
      ac.fillStyle = col;
      ac.fillRect(bx, by, w, ht);
      // Soot and lime bloom on some bricks.
      if (rnd() < 0.3) {
        ac.fillStyle = `rgba(40,30,24,${0.08 + rnd() * 0.16})`;
        ac.fillRect(bx, by, w, ht * (0.3 + rnd() * 0.7));
      }
      if (rnd() < 0.2) {
        ac.fillStyle = `rgba(235,224,206,${0.08 + rnd() * 0.14})`;
        ac.fillRect(bx + rnd() * w * 0.4, by + rnd() * ht * 0.4, w * 0.4, ht * 0.5);
      }
      const hv = Math.floor(150 + rnd() * 95);
      hc.fillStyle = `rgb(${hv},${hv},${hv})`;
      hc.fillRect(bx, by, w, ht);
      // Bevel: dark edge on the brick height so the normal map slopes down to the mortar.
      hc.strokeStyle = 'rgba(70,70,70,0.85)';
      hc.lineWidth = 2;
      hc.strokeRect(bx + 1, by + 1, w - 2, ht - 2);
      const rv = Math.floor(178 + rnd() * 56);
      rc.fillStyle = `rgb(${rv},${rv},${rv})`;
      rc.fillRect(bx, by, w, ht);
    }
  }
  // Mortar grain.
  for (let i = 0; i < 1200; i++) {
    ac.fillStyle = `rgba(${rnd() > 0.5 ? '240,232,218' : '72,60,50'},${0.04 + rnd() * 0.06})`;
    ac.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 4, 2 + rnd() * 3);
  }
  return {
    albedo: canvasTexture(a, { srgb: true, aniso }),
    normal: canvasTexture(heightToNormalCanvas(h, 2.6), { aniso }),
    rough: canvasTexture(r, { aniso }),
  };
}

function makePlasterMaps(aniso) {
  const S = 512;
  const a = makeCanvas(S), h = makeCanvas(S), r = makeCanvas(S);
  const ac = a.getContext('2d'), hc = h.getContext('2d'), rc = r.getContext('2d');
  const rnd = mulberry32(6613);
  ac.fillStyle = '#d9ccb5';
  ac.fillRect(0, 0, S, S);
  hc.fillStyle = '#808080';
  hc.fillRect(0, 0, S, S);
  rc.fillStyle = '#dcdcdc';
  rc.fillRect(0, 0, S, S);
  // Trowel sweeps.
  for (let i = 0; i < 90; i++) {
    const x = rnd() * S, y = rnd() * S, len = 40 + rnd() * 110, ang = (rnd() - 0.5) * 0.9;
    for (const [ctx, col, lw] of [
      [ac, rnd() > 0.5 ? 'rgba(246,238,222,0.10)' : 'rgba(110,94,74,0.08)', 8 + rnd() * 10],
      [hc, rnd() > 0.5 ? 'rgba(175,175,175,0.35)' : 'rgba(95,95,95,0.35)', 6 + rnd() * 8],
      [rc, rnd() > 0.5 ? 'rgba(245,245,245,0.4)' : 'rgba(175,175,175,0.4)', 10 + rnd() * 14],
    ]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - Math.cos(ang) * len, y - Math.sin(ang) * len);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    }
  }
  // Damp stains.
  for (let i = 0; i < 10; i++) {
    const x = rnd() * S, y = rnd() * S, rad = 20 + rnd() * 60;
    const g = ac.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, 'rgba(96,82,62,0.14)');
    g.addColorStop(1, 'rgba(96,82,62,0)');
    ac.fillStyle = g;
    ac.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    rc.fillStyle = 'rgba(120,120,120,0.5)';
    rc.beginPath();
    rc.arc(x, y, rad * 0.5, 0, PI * 2);
    rc.fill();
  }
  // Grain.
  for (let i = 0; i < 3600; i++) {
    const x = rnd() * S, y = rnd() * S, sz = 1 + rnd() * 2.5;
    ac.fillStyle = `rgba(${rnd() > 0.5 ? '250,244,232' : '70,58,44'},${0.02 + rnd() * 0.05})`;
    ac.fillRect(x, y, sz, sz);
    hc.fillStyle = `rgba(${rnd() > 0.5 ? '150,150,150' : '105,105,105'},0.5)`;
    hc.fillRect(x, y, sz, sz);
  }
  return {
    albedo: canvasTexture(a, { srgb: true, aniso }),
    normal: canvasTexture(heightToNormalCanvas(h, 1.0), { aniso }),
    rough: canvasTexture(r, { aniso }),
  };
}

function makeFacadeRoughTexture(aniso) {
  const S = 512;
  const c = makeCanvas(S);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(8814);
  ctx.fillStyle = '#e2e2e2';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 90; i++) {
    const v = Math.floor(188 + rnd() * 66);
    ctx.fillStyle = `rgba(${v},${v},${v},${0.25 + rnd() * 0.4})`;
    ctx.fillRect(rnd() * S, rnd() * S, 20 + rnd() * 120, 14 + rnd() * 80);
  }
  // Rain-washed bands are a little glossier than the surrounding plaster.
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = 'rgba(150,150,150,0.35)';
    ctx.fillRect(rnd() * S, 0, 10 + rnd() * 24, S);
  }
  // Window glass does not use this map (painted in), so keep plaster matte overall.
  return canvasTexture(c, { aniso });
}

function makeShutterMaps(aniso) {
  const W = 256, H = 512;
  const a = makeCanvas(W, H), h = makeCanvas(W, H), r = makeCanvas(W, H);
  const ac = a.getContext('2d'), hc = h.getContext('2d'), rc = r.getContext('2d');
  const rnd = mulberry32(3319);
  ac.fillStyle = '#7d858a';
  ac.fillRect(0, 0, W, H);
  hc.fillStyle = '#808080';
  hc.fillRect(0, 0, W, H);
  rc.fillStyle = '#b4b4b4';
  rc.fillRect(0, 0, W, H);
  // Rolling shutter slats.
  for (let y = 0; y < H; y += 16) {
    const g = ac.createLinearGradient(0, y, 0, y + 16);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(0.45, 'rgba(90,100,108,0.25)');
    g.addColorStop(1, 'rgba(18,22,26,0.45)');
    ac.fillStyle = g;
    ac.fillRect(0, y, W, 16);
    const hg = hc.createLinearGradient(0, y, 0, y + 16);
    hg.addColorStop(0, '#e8e8e8');
    hg.addColorStop(0.55, '#b0b0b0');
    hg.addColorStop(0.85, '#3c3c3c');
    hg.addColorStop(1, '#c0c0c0');
    hc.fillStyle = hg;
    hc.fillRect(0, y, W, 16);
  }
  // Faded paint patches.
  for (let i = 0; i < 16; i++) {
    ac.fillStyle = rnd() > 0.5 ? 'rgba(208,214,214,0.18)' : 'rgba(60,72,80,0.2)';
    ac.fillRect(rnd() * W, rnd() * H, 30 + rnd() * 90, 20 + rnd() * 120);
  }
  // Rust drips and streaks.
  for (let i = 0; i < 28; i++) {
    const x = rnd() * W, y = rnd() * H * 0.75, len = 40 + rnd() * 190;
    const g = ac.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, `rgba(126,72,36,${0.3 + rnd() * 0.35})`);
    g.addColorStop(1, 'rgba(126,72,36,0)');
    ac.fillStyle = g;
    ac.fillRect(x, y, 2 + rnd() * 7, len);
    rc.fillStyle = 'rgba(238,238,238,0.65)';
    rc.fillRect(x, y, 3 + rnd() * 7, len);
  }
  // Grime along the bottom.
  const dg = ac.createLinearGradient(0, H - 150, 0, H);
  dg.addColorStop(0, 'rgba(40,34,28,0)');
  dg.addColorStop(1, 'rgba(40,34,28,0.55)');
  ac.fillStyle = dg;
  ac.fillRect(0, H - 150, W, 150);
  return {
    albedo: canvasTexture(a, { srgb: true, aniso }),
    normal: canvasTexture(heightToNormalCanvas(h, 1.8), { aniso }),
    rough: canvasTexture(r, { aniso }),
  };
}

function makeAwningTexture(aniso) {
  const S = 256;
  const c = makeCanvas(S);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(7742);
  ctx.fillStyle = '#f1ede3';
  ctx.fillRect(0, 0, S, S);
  // 8 stripes across the width; the material colour tints the pale stripes.
  for (let i = 0; i < 8; i += 2) {
    ctx.fillStyle = '#b9b3a8';
    ctx.fillRect((i * S) / 8, 0, S / 8, S);
  }
  for (let i = 0; i < 1500; i++) {
    ctx.fillStyle = `rgba(${rnd() > 0.5 ? '250,246,236' : '86,74,58'},${0.02 + rnd() * 0.05})`;
    ctx.fillRect(rnd() * S, rnd() * S, 1.5 + rnd() * 3, 1.5 + rnd() * 3);
  }
  // Water stains and a little sag shading.
  for (let i = 0; i < 7; i++) {
    const x = rnd() * S, y = rnd() * S;
    const g = ctx.createRadialGradient(x, y, 2, x, y, 26 + rnd() * 34);
    g.addColorStop(0, 'rgba(96,82,60,0.16)');
    g.addColorStop(1, 'rgba(96,82,60,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 60, y - 60, 120, 120);
  }
  const edge = ctx.createLinearGradient(0, S - 60, 0, S);
  edge.addColorStop(0, 'rgba(60,50,40,0)');
  edge.addColorStop(1, 'rgba(60,50,40,0.38)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, S - 60, S, 60);
  return canvasTexture(c, { srgb: true, aniso });
}

function makeSignTexture(aniso) {
  const W = 512, H = 192;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(9931);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  // Painted border and abstract lettering blocks (no readable words needed at distance).
  ctx.strokeStyle = 'rgba(250,250,250,0.9)';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, W - 20, H - 20);
  let x = 40;
  while (x < W - 70) {
    const w = 16 + rnd() * 30;
    const h = 48 + rnd() * 44;
    ctx.fillStyle = 'rgba(28,26,24,0.78)';
    ctx.fillRect(x, H / 2 - h / 2, w, h);
    if (rnd() < 0.5) ctx.clearRect(x + w * 0.3, H / 2 - h * 0.15, w * 0.4, h * 0.3), (ctx.fillStyle = 'rgba(255,255,255,0.92)'), ctx.fillRect(x + w * 0.3, H / 2 - h * 0.15, w * 0.4, h * 0.3);
    x += w + 14 + rnd() * 12;
  }
  // Fading: pale blotches, scratches and dust.
  for (let i = 0; i < 26; i++) {
    const bx = rnd() * W, by = rnd() * H, r = 14 + rnd() * 46;
    const g = ctx.createRadialGradient(bx, by, 2, bx, by, r);
    g.addColorStop(0, `rgba(246,236,220,${0.22 + rnd() * 0.3})`);
    g.addColorStop(1, 'rgba(246,236,220,0)');
    ctx.fillStyle = g;
    ctx.fillRect(bx - r, by - r, r * 2, r * 2);
  }
  for (let i = 0; i < 20; i++) {
    ctx.strokeStyle = `rgba(80,66,50,${0.12 + rnd() * 0.2})`;
    ctx.lineWidth = 1 + rnd() * 2;
    ctx.beginPath();
    const sx = rnd() * W, sy = rnd() * H;
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + (rnd() - 0.5) * 90, sy + (rnd() - 0.5) * 30);
    ctx.stroke();
  }
  const edge = ctx.createLinearGradient(0, 0, 0, H);
  edge.addColorStop(0, 'rgba(50,42,34,0.42)');
  edge.addColorStop(0.14, 'rgba(50,42,34,0)');
  edge.addColorStop(0.86, 'rgba(50,42,34,0)');
  edge.addColorStop(1, 'rgba(50,42,34,0.42)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, W, H);
  return canvasTexture(c, { srgb: true, aniso });
}

function makeRailingTexture(aniso) {
  const W = 256, H = 128;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#2b2825';
  // Top and bottom rails.
  ctx.fillRect(0, 6, W, 10);
  ctx.fillRect(0, H - 14, W, 8);
  // Upright bars.
  for (let x = 8; x < W; x += 20) ctx.fillRect(x, 12, 5, H - 24);
  // A decorative middle band.
  ctx.fillRect(0, H / 2 - 3, W, 5);
  const t = canvasTexture(c, { srgb: true, aniso });
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function makeDecalTexture(aniso) {
  const S = 512;
  const c = makeCanvas(S);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(2214);
  ctx.clearRect(0, 0, S, S);
  // Rain streaks from the slab above (canvas top = top of the wall band).
  for (let i = 0; i < 34; i++) {
    const x = rnd() * S;
    const w = 3 + rnd() * 16;
    const len = 140 + rnd() * 300;
    const g = ctx.createLinearGradient(0, 0, 0, len);
    g.addColorStop(0, `rgba(56,46,36,${0.32 + rnd() * 0.28})`);
    g.addColorStop(0.5, 'rgba(56,46,36,0.14)');
    g.addColorStop(1, 'rgba(56,46,36,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, w, len);
  }
  // Rusty pipe-style drips.
  for (let i = 0; i < 6; i++) {
    const x = rnd() * S;
    const g = ctx.createLinearGradient(0, 0, 0, 240 + rnd() * 140);
    g.addColorStop(0, 'rgba(122,70,34,0.4)');
    g.addColorStop(1, 'rgba(122,70,34,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 2 + rnd() * 5, 340);
  }
  // Faded sun-bleached paint blotches.
  for (let i = 0; i < 14; i++) {
    const x = rnd() * S, y = 60 + rnd() * 300, r = 20 + rnd() * 60;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, `rgba(244,236,220,${0.09 + rnd() * 0.1})`);
    g.addColorStop(1, 'rgba(244,236,220,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Mud splash and dust at the base of the wall (canvas bottom).
  const base = ctx.createLinearGradient(0, S - 170, 0, S);
  base.addColorStop(0, 'rgba(74,60,44,0)');
  base.addColorStop(0.6, 'rgba(74,60,44,0.34)');
  base.addColorStop(1, 'rgba(66,54,40,0.58)');
  ctx.fillStyle = base;
  ctx.fillRect(0, S - 170, S, 170);
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = `rgba(66,54,40,${0.12 + rnd() * 0.3})`;
    const r = 1 + rnd() * 5;
    ctx.beginPath();
    ctx.arc(rnd() * S, S - rnd() * 110, r, 0, PI * 2);
    ctx.fill();
  }
  return canvasTexture(c, { srgb: true, aniso });
}

function makeAoBandTexture(aniso) {
  const c = makeCanvas(32, 128);
  const ctx = c.getContext('2d');
  // Canvas top = top of the wall band (transparent), bottom = ground contact (dark).
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  g.addColorStop(0.85, 'rgba(255,255,255,0.62)');
  g.addColorStop(1, 'rgba(255,255,255,0.86)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 128);
  return canvasTexture(c, { aniso });
}

function makeBlobTexture(aniso) {
  const c = makeCanvas(128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.62)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.32)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = canvasTexture(c, { aniso });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function makeHazeTexture(aniso) {
  const c = makeCanvas(16, 256);
  const ctx = c.getContext('2d');
  // Canvas bottom (v = 0) is the horizon haze, canvas top (v = 1) fades to the sky.
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(233,206,170,0)');
  g.addColorStop(0.55, 'rgba(236,206,166,0.22)');
  g.addColorStop(0.82, 'rgba(240,203,156,0.6)');
  g.addColorStop(1, 'rgba(244,201,148,0.92)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 256);
  const t = canvasTexture(c, { srgb: true, aniso });
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Procedural maps shared by the world, street parts and props. */
export function makeSurfaceMaps(renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return {
    asphalt: makeAsphaltMaps(aniso),
    cobble: makeCobbleMaps(aniso),
    brick: makeBrickMaps(aniso),
    plaster: makePlasterMaps(aniso),
    shutter: makeShutterMaps(aniso),
    facadeRough: makeFacadeRoughTexture(aniso),
    awning: makeAwningTexture(aniso),
    sign: makeSignTexture(aniso),
    railing: makeRailingTexture(aniso),
    decal: makeDecalTexture(aniso),
    aoBand: makeAoBandTexture(aniso),
    blob: makeBlobTexture(aniso),
    haze: makeHazeTexture(aniso),
  };
}

/** A warm low haze ring that sits on the horizon and layers the distant rooftops. */
export function makeWarmHaze(surface) {
  const geo = new THREE.CylinderGeometry(1180, 1180, 270, 48, 1, true);
  const mat = new THREE.MeshBasicMaterial({
    map: surface.haze,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 108;
  mesh.renderOrder = -1;
  mesh.name = 'warm-haze';
  return mesh;
}

// ---------- Geometry helpers ----------

const geomCache = new Map();
/** Beveled, chamfered box: the softened edges catch the low sun. Centered at the origin. */
function chamferBox(w, h, d, ch = 0.04, bevel = 0.014) {
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${ch.toFixed(3)}|${bevel.toFixed(3)}`;
  const hit = geomCache.get(key);
  if (hit) return hit;
  const hw = w / 2, hd = d / 2;
  const c = Math.min(ch, hw * 0.45, hd * 0.45);
  const b = Math.min(bevel, h * 0.2, c * 0.5);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + c, -hd);
  shape.lineTo(hw - c, -hd);
  shape.lineTo(hw, -hd + c);
  shape.lineTo(hw, hd - c);
  shape.lineTo(hw - c, hd);
  shape.lineTo(-hw + c, hd);
  shape.lineTo(-hw, hd - c);
  shape.lineTo(-hw, -hd + c);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h - 2 * b,
    bevelEnabled: b > 0.0005,
    bevelSize: b,
    bevelThickness: b,
    bevelSegments: 1,
    curveSegments: 1,
    steps: 1,
  });
  geo.translate(0, 0, -(h - 2 * b) / 2);
  geo.rotateX(-PI / 2);
  geomCache.set(key, geo);
  return geo;
}

const boxCache = new Map();
/** Cheap box for high-count parts where a full bevel would cost too many vertices. */
function plainBox(w, h, d) {
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`;
  let geo = boxCache.get(key);
  if (!geo) {
    geo = new THREE.BoxGeometry(w, h, d);
    boxCache.set(key, geo);
  }
  return geo;
}

function pushGeo(bucket, baseGeo, matrix) {
  const g = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo.clone();
  if (matrix) g.applyMatrix4(matrix);
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') g.deleteAttribute(key);
  }
  bucket.push(g);
}

const _euler = new THREE.Euler();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);
const _pos = new THREE.Vector3();
function localMatrix(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _euler.set(rx, ry, rz);
  _quat.setFromEuler(_euler);
  _scale.set(sx, sy, sz);
  _pos.set(x, y, z);
  return new THREE.Matrix4().compose(_pos, _quat, _scale);
}
/** Right-handed basis: local X lies along the wall, local Z points out of the wall. */
function wallBasis(x, y, z, nx, nz) {
  const m = new THREE.Matrix4();
  m.makeBasis(new THREE.Vector3(nz, 0, -nx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 0, nz));
  m.setPosition(x, y, z);
  return m;
}

function openRing(pts) {
  return pts.length > 1 && Math.abs(pts[0][0] - pts.at(-1)[0]) < 0.02 && Math.abs(pts[0][1] - pts.at(-1)[1]) < 0.02 ? pts.slice(0, -1) : pts;
}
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
function pointInPoly(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const closeRing = (pts) => {
  const ring = pts.map((p) => [p[0], p[1]]);
  if (ring.length && (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1])) ring.push([ring[0][0], ring[0][1]]);
  return ring;
};
function distToSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

// ---------- Street props ----------

function buildScooterGeos() {
  const body = [], dark = [];
  const put = (b, geo, x, y, z, rx = 0, ry = 0, rz = 0) => pushGeo(b, geo, localMatrix(x, y, z, rx, ry, rz));
  // Painted parts: rear body, front shield, front fender.
  put(body, chamferBox(0.42, 0.4, 0.86, 0.12, 0.02), 0, 0.58, -0.4);
  put(body, chamferBox(0.44, 0.74, 0.15, 0.07, 0.02), 0, 0.74, 0.42, -0.2);
  put(body, chamferBox(0.24, 0.14, 0.5, 0.07, 0.02), 0, 0.55, 0.66);
  // Dark parts: seat, floorboard, column, handlebar, wheels, headlight.
  put(dark, chamferBox(0.36, 0.13, 0.7, 0.06, 0.02), 0, 0.84, -0.42);
  put(dark, chamferBox(0.42, 0.07, 0.56, 0.04, 0.015), 0, 0.33, 0.06);
  put(dark, new THREE.CylinderGeometry(0.035, 0.045, 0.56, 8), 0, 1.02, 0.5, -0.2);
  put(dark, new THREE.CylinderGeometry(0.028, 0.028, 0.64, 8), 0, 1.25, 0.45, 0, 0, PI / 2);
  put(dark, new THREE.SphereGeometry(0.095, 10, 8), 0, 1.06, 0.58);
  const wheel = new THREE.CylinderGeometry(0.26, 0.26, 0.11, 14);
  put(dark, wheel, 0, 0.26, 0.68, 0, 0, PI / 2);
  put(dark, wheel, 0, 0.26, -0.62, 0, 0, PI / 2);
  return { body: mergeGeometries(body, false), dark: mergeGeometries(dark, false) };
}

function buildStoolGeo() {
  const parts = [];
  const put = (geo, x, y, z, rx = 0, rz = 0) => pushGeo(parts, geo, localMatrix(x, y, z, rx, 0, rz));
  const top = new THREE.CylinderGeometry(0.18, 0.17, 0.055, 14);
  put(top, 0, 0.43, 0);
  const leg = new THREE.CylinderGeometry(0.022, 0.026, 0.44, 6);
  put(new THREE.CylinderGeometry(0.022, 0.026, 0.44, 6), 0.12, 0.21, 0, 0, 0.16);
  put(leg, -0.06, 0.21, 0.1, 0.17, 0);
  put(leg, -0.06, 0.21, -0.1, -0.17, 0);
  return mergeGeometries(parts, false);
}

function buildCrateGeos() {
  const wood = [];
  const put = (b, geo, x, y, z, rx = 0, ry = 0, rz = 0) => pushGeo(b, geo, localMatrix(x, y, z, rx, ry, rz));
  // Open wooden crate with slatted sides.
  put(wood, plainBox(0.56, 0.035, 0.4), 0, 0.09, 0);
  for (const y of [0.16, 0.26, 0.36]) {
    put(wood, plainBox(0.56, 0.075, 0.028), 0, y, 0.19);
    put(wood, plainBox(0.56, 0.075, 0.028), 0, y, -0.19);
    put(wood, plainBox(0.028, 0.075, 0.4), 0.27, y, 0);
    put(wood, plainBox(0.028, 0.075, 0.4), -0.27, y, 0);
  }
  for (const x of [-0.26, 0.26]) for (const z of [-0.18, 0.18]) put(wood, plainBox(0.04, 0.42, 0.04), x, 0.21, z);
  // Fruit piles: two layers of round fruit sitting in the crate (low-poly so instances stay light).
  const fruit = [];
  const ball = new THREE.SphereGeometry(0.058, 6, 4);
  for (let ix = 0; ix < 4; ix++) {
    for (let iz = 0; iz < 2; iz++) {
      put(fruit, ball, -0.19 + ix * 0.125 + (iz % 2) * 0.03, 0.42, -0.09 + iz * 0.16);
    }
  }
  for (let ix = 0; ix < 3; ix++) {
    put(fruit, ball, -0.125 + ix * 0.125, 0.52, 0.02);
  }
  return { wood: mergeGeometries(wood, false), fruit: mergeGeometries(fruit, false) };
}

function buildPoleGeo() {
  const parts = [];
  const put = (geo, x, y, z, rx = 0, ry = 0, rz = 0) => pushGeo(parts, geo, localMatrix(x, y, z, rx, ry, rz));
  put(new THREE.CylinderGeometry(0.1, 0.16, 8.6, 8), 0, 4.3, 0);
  put(chamferBox(1.7, 0.09, 0.09, 0.02, 0.01), 0, 7.5, 0);
  put(chamferBox(1.1, 0.08, 0.08, 0.02, 0.01), 0, 6.9, 0);
  for (const x of [-0.66, 0, 0.66]) put(new THREE.CylinderGeometry(0.045, 0.055, 0.16, 6), x, 7.62, 0);
  return mergeGeometries(parts, false);
}

/** A soft dark contact-shadow blob under a prop. */
function addBlob(bucket, x, z, w, d, yaw) {
  const geo = new THREE.PlaneGeometry(w, d);
  const m = localMatrix(x, 0.012, z, -PI / 2, 0, yaw);
  // Plane XY -> XZ facing up; apply the yaw before laying it flat.
  const rot = localMatrix(0, 0, 0, 0, yaw, 0);
  m.copy(localMatrix(x, 0.012, z));
  m.multiply(rot).multiply(localMatrix(0, 0, 0, -PI / 2));
  pushGeo(bucket, geo, m);
}

// ---------- Main assembly ----------

export function buildStreetDetails(map, M, maps, surface) {
  const group = new THREE.Group();
  group.name = 'street-details';
  const buildings = (map.buildings || []).map((b) => {
    const pts = openRing(b.points);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    let cx = 0, cz = 0;
    for (const p of pts) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
      cx += p[0];
      cz += p[1];
    }
    return { b, pts, minX, maxX, minZ, maxZ, cx: cx / Math.max(1, pts.length), cz: cz / Math.max(1, pts.length) };
  });
  const inBuilding = (x, z, pad = 0.6) => {
    for (const B of buildings) {
      if (x < B.minX - pad || x > B.maxX + pad || z < B.minZ - pad || z > B.maxZ + pad) continue;
      if (pointInPoly(x, z, closeRing(B.pts))) return true;
    }
    return false;
  };
  const pondRings = (map.ponds || []).map((p) => closeRing(p.points));
  const inPond = (x, z, pad = 2) => {
    for (const ring of pondRings) {
      if (distToRing(x, z, ring) < pad + 0.8) return true;
    }
    return false;
  };
  const distToRing = (x, z, ring) => {
    let best = Infinity;
    for (let i = 0; i < ring.length - 1; i++) {
      const d = distToSegment(x, z, ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]);
      if (d < best) best = d;
    }
    return best;
  };
  // Temple keepouts (complex polygons and the five landmark boxes).
  const templePolys = (map.temple?.complex || []).map((p) => closeRing(p));
  const templeBoxes = [
    [-0.55, 2.95, 46, 34], [-65.2, -63.0, 28, 28], [140.4, 230.3, 19, 16], [239.2, 139.15, 17, 14], [-27.35, 306.85, 14, 11],
  ];
  const inTemple = (x, z) => {
    for (const [lx, lz, rx, rz] of templeBoxes) if (Math.abs(x - lx) < rx && Math.abs(z - lz) < rz) return true;
    for (const poly of templePolys) if (pointInPoly(x, z, poly)) return true;
    return false;
  };
  const courtyards = (map.parks || []).filter((p) => p.kind === 'courtyard').map((p) => closeRing(p.points));

  const ridePath = map.ridePath || [];
  const distToRidePath = (x, z) => {
    let best = Infinity;
    for (let i = 0; i < ridePath.length - 1; i++) {
      const d = distToSegment(x, z, ridePath[i][0], ridePath[i][1], ridePath[i + 1][0], ridePath[i + 1][1]);
      if (d < best) best = d;
    }
    return best;
  };

  // Road segments for placement and road-facing checks.
  const roadSegs = [];
  for (const r of map.roads || []) {
    if (PATH_CLS.has(r.cls)) continue;
    const pts = r.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.3) continue;
      roadSegs.push({
        x1: p[0], z1: p[1], x2: q[0], z2: q[1], len, width: r.width, cls: r.cls,
        tx: (q[0] - p[0]) / len, tz: (q[1] - p[1]) / len,
        minX: Math.min(p[0], q[0]), maxX: Math.max(p[0], q[0]),
        minZ: Math.min(p[1], q[1]), maxZ: Math.max(p[1], q[1]),
      });
    }
  }
  const distToRoads = (x, z, maxD) => {
    let best = Infinity;
    for (const s of roadSegs) {
      if (x < s.minX - maxD || x > s.maxX + maxD || z < s.minZ - maxD || z > s.maxZ + maxD) continue;
      const d = distToSegment(x, z, s.x1, s.z1, s.x2, s.z2);
      if (d < best) best = d;
    }
    return best;
  };

  // ----- Materials for the new parts -----
  const decalMat = new THREE.MeshStandardMaterial({
    map: surface.decal, transparent: true, depthWrite: false, roughness: 1, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide,
  });
  const aoMat = new THREE.MeshBasicMaterial({
    map: surface.aoBand, color: 0x000000, transparent: true, opacity: 0.62, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide,
  });
  const blobMat = new THREE.MeshBasicMaterial({
    map: surface.blob, color: 0x000000, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide,
  });
  const matConcrete = new THREE.MeshStandardMaterial({
    map: surface.plaster.albedo, normalMap: surface.plaster.normal, roughnessMap: surface.plaster.rough,
    normalScale: new THREE.Vector2(0.7, 0.7), color: 0xb9b0a2, roughness: 1, metalness: 0, side: THREE.DoubleSide,
  });
  const matRail = new THREE.MeshStandardMaterial({ color: 0x2c2825, metalness: 0.72, roughness: 0.34, envMapIntensity: 1.1 });
  const matRailPanel = new THREE.MeshStandardMaterial({
    map: surface.railing, alphaTest: 0.45, side: THREE.DoubleSide, metalness: 0.65, roughness: 0.42, color: 0xffffff,
  });
  const matShutterWood = new THREE.MeshStandardMaterial({
    map: surface.plaster.albedo, normalMap: surface.plaster.normal, normalScale: new THREE.Vector2(0.4, 0.4),
    color: 0x6f4c34, roughness: 0.8, metalness: 0.05, side: THREE.DoubleSide,
  });
  const matTank = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.5, metalness: 0.08, envMapIntensity: 0.9 });
  const matShutter = new THREE.MeshStandardMaterial({
    map: surface.shutter.albedo, normalMap: surface.shutter.normal, roughnessMap: surface.shutter.rough,
    normalScale: new THREE.Vector2(1.1, 1.1), color: 0xffffff, roughness: 1, metalness: 0.32, side: THREE.DoubleSide,
  });
  const matAC = new THREE.MeshStandardMaterial({ color: 0xd6d3cb, roughness: 0.48, metalness: 0.3 });
  const matPole = new THREE.MeshStandardMaterial({
    map: surface.plaster.albedo, normalMap: surface.plaster.normal, color: 0x9d988f, roughness: 0.92, metalness: 0,
  });
  const matBrick = new THREE.MeshStandardMaterial({
    map: surface.brick.albedo, normalMap: surface.brick.normal, roughnessMap: surface.brick.rough,
    normalScale: new THREE.Vector2(1.0, 1.0), roughness: 1, metalness: 0, side: THREE.DoubleSide,
  });
  const awningColors = [0xb63a2e, 0x2f7a52, 0x2e639c, 0xc4762c];
  const awningMats = awningColors.map((color) => new THREE.MeshStandardMaterial({
    map: surface.awning, color, roughness: 0.82, metalness: 0, side: THREE.DoubleSide,
  }));
  const signColors = [0xb5382e, 0x26639b, 0x2a7b52, 0xc8871f, 0x7b3d8f, 0x2e8a8a];
  const signMats = signColors.map((color) => new THREE.MeshStandardMaterial({
    map: surface.sign, color, roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide,
  }));

  // ----- Buckets of merged geometry -----
  const buckets = {
    concrete: [], rail: [], railPanel: [], shutterWood: [], tank: [], shutter: [], ac: [], brick: [],
    awn0: [], awn1: [], awn2: [], awn3: [], sign0: [], sign1: [], sign2: [], sign3: [], sign4: [], sign5: [],
    decal: [], ao: [], blob: [],
  };

  const rnd = mulberry32(20261230);
  const FOCUS_RADIUS = 90; // metres from the ride path that get full 3D modules
  let moduleCount = 0;
  let decalCount = 0;
  let aoCount = 0;

  // ----- 7. Ambient occlusion: dark contact band where every wall meets the ground -----
  for (const B of buildings) {
    const pts = B.pts;
    const sign = ringArea(B.pts) >= 0 ? 1 : -1;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.6) continue;
      const tx = (q[0] - p[0]) / len, tz = (q[1] - p[1]) / len;
      const nx = tz * sign, nz = -tx * sign;
      // Subdivide long walls so the band follows the wall.
      const mx = (p[0] + q[0]) / 2 + nx * 0.035, mz = (p[1] + q[1]) / 2 + nz * 0.035;
      const geo = new THREE.PlaneGeometry(len, 1.15);
      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * (len / 4.5));
      const basis = wallBasis(mx, 0.04 + 0.575, mz, nx, nz);
      pushGeo(buckets.ao, geo, basis);
      aoCount++;
    }
  }

  // ----- 2. Modular parts, 1. bevels, 9. weathering decals on buildings near the ride -----
  const fhOf = (h, floors) => h / Math.max(1, floors);
  for (const B of buildings) {
    const focus = distToRidePath(B.cx, B.cz) < FOCUS_RADIUS || Math.hypot(B.cx, B.cz) < 150;
    if (!focus) continue;
    const b = B.b;
    const pts = B.pts;
    const h = b.height || 6.4;
    const floors = Math.max(1, Math.round(b.floors || Math.round(h / 3.1)));
    const fh = fhOf(h, floors);
    const p = (b.facade || 0) % 7;
    const sign = ringArea(B.pts) >= 0 ? 1 : -1;
    const area = b.area || 0;

    // Rooftop water tank on a raised stand (modular part).
    if (area > 45 && rnd() < 0.55) {
      const vx = pts[0][0] - B.cx, vz = pts[0][1] - B.cz;
      const scale = 0.34 + rnd() * 0.16;
      const tx = B.cx + vx * scale, tz = B.cz + vz * scale;
      const yaw = rnd() * PI;
      const tankBase = h + 0.04;
      const put = (bucket, geo, x, y, z) => pushGeo(bucket, geo, localMatrix(tx + x, tankBase + y, tz + z, 0, yaw, 0));
      put(buckets.tank, new THREE.CylinderGeometry(0.74, 0.76, 1.3, 14), 0, 0.7 + 0.68, 0);
      put(buckets.tank, new THREE.CylinderGeometry(0.3, 0.78, 0.2, 14), 0, 0.7 + 1.3 + 0.09, 0);
      const leg = chamferBox(0.1, 0.72, 0.1, 0.015, 0.008);
      for (const lx of [-0.5, 0.5]) for (const lz of [-0.5, 0.5]) put(buckets.rail, leg, lx, 0.36, lz);
      moduleCount += 5;
    }

    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 2.6) continue;
      const tx = (c[0] - a[0]) / len, tz = (c[1] - a[1]) / len;
      const nx = tz * sign, nz = -tx * sign;
      const midX = (a[0] + c[0]) / 2, midZ = (a[1] + c[1]) / 2;
      const roadDist = distToRoads(midX, midZ, 26);
      const faceRoad = roadDist < 18; // wall is near a road
      const wallPoint = (s, out) => [a[0] + tx * s + nx * out, a[1] + tz * s + nz * out];
      const addAt = (bucket, geo, s, y, out, rx = 0, extraY = 0) => {
        const [x, z] = wallPoint(s, out);
        const basis = wallBasis(x, y + extraY, z, nx, nz);
        if (rx) basis.multiply(localMatrix(0, 0, 0, rx));
        pushGeo(bucket, geo, basis);
      };

      // Weathering decal along the wall base (rain streaks, dust, faded paint, rusty drips).
      if (h >= 3.2 && rnd() < 0.72) {
        const dw = len - 0.06;
        const dh = Math.min(h - 0.15, 3.6);
        const geo = new THREE.PlaneGeometry(dw, dh);
        const uv = geo.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * (dw / 3.6));
        addAt(buckets.decal, geo, len / 2, 0.06 + dh / 2, 0.045);
        decalCount++;
      }

      // Shop front, ground floor, road-facing walls.
      if (faceRoad && floors >= 1 && len >= 4.2 && rnd() < 0.6) {
        const w = Math.min(len - 1.4, 6.4);
        const sC = len / 2;
        // Rolling shutter door.
        const shW = w * 0.62, shH = Math.min(2.45, fh - 0.55);
        if (shH > 1.6) {
          const sh = new THREE.PlaneGeometry(shW, shH);
          const uv = sh.attributes.uv;
          for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * (shW / 2.0)), uv.setY(k, uv.getY(k) * (shH / 2.4));
          addAt(buckets.shutter, sh, sC, 0.06 + shH / 2, 0.05);
          // Brick jambs around the shutter (procedural brick, raised beveled posts).
          const jamb = chamferBox(0.34, shH + 0.12, 0.24, 0.03, 0.012);
          addAt(buckets.brick, jamb, sC - shW / 2 - 0.17, 0.06 + shH / 2, 0.12);
          addAt(buckets.brick, jamb, sC + shW / 2 + 0.17, 0.06 + shH / 2, 0.12);
          const lintel = chamferBox(shW + 0.72, 0.28, 0.3, 0.035, 0.014);
          addAt(buckets.brick, lintel, sC, 0.06 + shH + 0.29, 0.15);
          moduleCount += 4;
        }
        // Painted signboard above the awning.
        const signW = Math.min(len - 0.9, w * 0.9);
        addAt(buckets[`sign${Math.floor(rnd() * 6)}`], chamferBox(signW, 0.62, 0.13, 0.03, 0.014), sC, 3.62, 0.1);
        moduleCount++;
        // Striped fabric awning with a beveled front rail.
        const awnW = Math.min(len - 0.8, w + 0.5);
        const awn = new THREE.PlaneGeometry(awnW, 1.32);
        {
          const uv = awn.attributes.uv;
          for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * (awnW / 1.15)), uv.setY(k, uv.getY(k) * 1.15);
        }
        const awnBucket = buckets[`awn${Math.floor(rnd() * 4)}`];
        addAt(awnBucket, awn, sC, 3.08, 0.64, 0.3);
        const rod = new THREE.CylinderGeometry(0.02, 0.02, 1.3, 6);
        for (const sx of [-awnW / 2 + 0.1, awnW / 2 - 0.1]) {
          const [rx0, rz0] = wallPoint(sC + sx, 0.1);
          // Tilt the support rod to follow the sloped awning sheet.
          const m = wallBasis(rx0, 2.86, rz0, nx, nz).multiply(localMatrix(0, 0, 0.62, PI / 2 - 0.3, 0, 0));
          pushGeo(buckets.rail, rod, m);
        }
        moduleCount += 2;
      }

      // Per-floor: balconies, window sills, shutters, AC units aligned to the painted bays.
      const tileCount = Math.max(1, Math.ceil(len / 10.5));
      const bayU = [86, 256, 426];
      for (let t = 0; t < floors; t++) {
        const yCanvas = (cv) => (t + 1 - cv / 512) * fh;
        for (let k = 0; k < tileCount; k++) {
          for (let bi = 0; bi < 3; bi++) {
            const s = k * 10.5 + (bayU[bi] / 512) * 10.5;
            if (s < 1.3 || s > len - 1.3) continue;
            const bayIndex = k * 3 + bi;
            // Balcony with a satin iron railing on most bays (upper floors and non-shop ground walls).
            const hasShopHere = faceRoad && t === 0;
            if ((p + bi) % 3 !== 2 && t < 2 && !hasShopHere && len >= 5) {
              const slabTop = yCanvas(344);
              if (slabTop > 0.4) {
                addAt(buckets.concrete, plainBox(2.86, 0.13, 0.84), s, slabTop - 0.065, 0.42);
                const railH = 0.92;
                const front = new THREE.PlaneGeometry(2.86, railH);
                {
                  const uv = front.attributes.uv;
                  for (let kk = 0; kk < uv.count; kk++) uv.setX(kk, uv.getX(kk) * (2.86 / 0.83));
                }
                addAt(buckets.railPanel, front, s, slabTop + railH / 2, 0.825);
                const side = new THREE.PlaneGeometry(0.84, railH);
                {
                  const uv = side.attributes.uv;
                  for (let kk = 0; kk < uv.count; kk++) uv.setX(kk, uv.getX(kk) * (0.84 / 0.83));
                }
                const sideRot = new THREE.Matrix4().makeRotationY(PI / 2);
                for (const sgn of [-1.41, 1.41]) {
                  const [px, pz] = wallPoint(s + sgn, 0.42);
                  const m = wallBasis(px, slabTop + railH / 2, pz, nx, nz).multiply(sideRot);
                  pushGeo(buckets.railPanel, side, m);
                }
                // Front top rail (satin metal catches the low sun).
                addAt(buckets.rail, plainBox(2.86, 0.05, 0.06), s, slabTop + railH + 0.02, 0.825);
                // Two small brackets under the slab.
                const br = plainBox(0.07, 0.09, 0.62);
                addAt(buckets.concrete, br, s - 1.15, slabTop - 0.2, 0.3);
                addAt(buckets.concrete, br, s + 1.15, slabTop - 0.2, 0.3);
                moduleCount += 4;
              }
            }
            // Raised window sill under the painted window.
            if (len >= 4) {
              addAt(buckets.concrete, plainBox(2.02, 0.09, 0.24), s, yCanvas(310), 0.09);
            }
            // Timber shutters beside the painted window on some bays.
            if ((p + bi) % 3 === 0 && len >= 5) {
              const winMid = yCanvas(203);
              if (winMid > 0.9) {
                const sh = plainBox(0.42, 1.52, 0.07);
                addAt(buckets.shutterWood, sh, s - 1.22, winMid, 0.06, 0, 0);
                addAt(buckets.shutterWood, sh, s + 1.22, winMid, 0.06, 0, 0);
                moduleCount += 2;
              }
            }
            // Beveled AC outdoor unit under some windows.
            if ((p * 2 + bi) % 4 === 1 && s + 1.5 < len && t < floors - 0 && len >= 5) {
              const acY = yCanvas(282);
              if (acY > 0.8) {
                addAt(buckets.ac, chamferBox(0.86, 0.6, 0.42, 0.034, 0.016), s + 1.45, acY, 0.23);
                addAt(buckets.rail, plainBox(0.9, 0.04, 0.46), s + 1.45, acY - 0.33, 0.23);
                moduleCount += 2;
              }
            }
          }
        }
      }
    }
  }

  // ----- 6. Street props: scooters, stools and fruit crates on the road shoulders -----
  const propRnd = mulberry32(8251);
  const scooters = [];
  const stools = [];
  const crates = [];
  const propBlobs = [];
  const titleCam = { x: -45.54, z: -131.12 };
  const canPlaceProp = (x, z) => {
    if (Math.hypot(x, z) < 12) return false;
    if (inBuilding(x, z, 0.5)) return false;
    if (inPond(x, z, 1.6)) return false;
    if (inTemple(x, z)) return false;
    for (const poly of courtyards) if (pointInPoly(x, z, poly)) return false;
    if (Math.hypot(x - titleCam.x, z - titleCam.z) < 5.5) return false;
    return true;
  };
  const propColors = {
    scooter: [0xb5352c, 0x2d5f9a, 0x2a2c2f, 0xb9bcc0, 0x3f6f4a, 0xd9d6cf, 0x2f7b86, 0x8a3030],
    stool: [0xb08248, 0x8a5a32, 0x4f7f86, 0xb34b3d, 0x6d7b4f, 0xc9a25a],
    crate: [0xb08554, 0x9a7444, 0xc49a66, 0x8a6a40],
    fruit: [0xe08a1e, 0xb8332a, 0x7f9a3a, 0xd9b23a, 0xd46c1e],
  };
  const pushScooter = (x, z, yaw) => {
    scooters.push({ x, z, yaw, color: propColors.scooter[Math.floor(propRnd() * propColors.scooter.length)] });
    propBlobs.push({ x, z, w: 2.1, d: 1.0, yaw });
  };
  const pushStool = (x, z, yaw) => {
    stools.push({ x, z, yaw, color: propColors.stool[Math.floor(propRnd() * propColors.stool.length)] });
    propBlobs.push({ x, z, w: 0.62, d: 0.62, yaw: 0 });
  };
  const pushCrate = (x, z, yaw) => {
    crates.push({ x, z, yaw, color: propColors.crate[Math.floor(propRnd() * propColors.crate.length)], fruit: propColors.fruit[Math.floor(propRnd() * propColors.fruit.length)] });
    propBlobs.push({ x, z, w: 0.92, d: 0.72, yaw });
  };
  let propCount = 0;
  for (const s of roadSegs) {
    const midX = (s.x1 + s.x2) / 2, midZ = (s.z1 + s.z2) / 2;
    if (Math.hypot(midX, midZ) > 330 && distToRidePath(midX, midZ) > 60) continue;
    if (s.width > 16) continue;
    const rx = -s.tz, rz = s.tx;
    const off0 = s.width / 2 + 0.95;
    for (let d = 5 + propRnd() * 6; d < s.len - 2; d += 11 + propRnd() * 9) {
      for (const side of [-1, 1]) {
        if (propRnd() > 0.42) continue;
        const off = off0 + propRnd() * 0.9;
        const x = s.x1 + s.tx * d + rx * side * off;
        const z = s.z1 + s.tz * d + rz * side * off;
        if (!canPlaceProp(x, z)) continue;
        // Face the road, with a little natural scatter.
        const yaw = Math.atan2(-side * rx, -side * rz) + (propRnd() - 0.5) * 0.5;
        const r = propRnd();
        if (r < 0.34) {
          pushScooter(x, z, yaw);
          propCount++;
        } else if (r < 0.58) {
          pushStool(x, z, propRnd() * PI * 2);
          propCount++;
        } else if (r < 0.8) {
          pushCrate(x, z, yaw + (propRnd() - 0.5) * 0.3);
          propCount++;
        } else {
          // A small stall cluster: crate, stacked crate and two stools.
          const cx = x + s.tx * 0.35, cz = z + s.tz * 0.35;
          if (canPlaceProp(cx, cz)) {
            pushCrate(cx, cz, yaw);
            propCount++;
          }
          const cx2 = x - rx * side * 0.55, cz2 = z - rz * side * 0.55;
          if (canPlaceProp(cx2, cz2)) {
            pushCrate(cx2, cz2, yaw + 0.15);
            propCount++;
          }
          const sx = x + s.tx * 1.05, sz = z + s.tz * 1.05;
          if (canPlaceProp(sx, sz)) {
            pushStool(sx, sz, propRnd() * PI * 2);
            pushStool(sx + rx * side * 0.5, sz + rz * side * 0.5, propRnd() * PI * 2);
            propCount += 2;
          }
        }
      }
    }
  }
  for (const bl of propBlobs) addBlob(buckets.blob, bl.x, bl.z, bl.w, bl.d, bl.yaw);

  // ----- 6b. Overhead electrical wires along the ride road, on concrete poles -----
  const poleRnd = mulberry32(6137);
  const poles = [];
  {
    const pts = ridePath;
    if (pts.length > 1) {
      let cum = 0;
      let next = 14;
      let prev = null;
      const wirePos = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        const segLen = Math.hypot(q[0] - p[0], q[1] - p[1]);
        while (next <= cum + segLen) {
          const t = (next - cum) / segLen;
          const px = p[0] + (q[0] - p[0]) * t, pz = p[1] + (q[1] - p[1]) * t;
          const dx = (q[0] - p[0]) / segLen, dz = (q[1] - p[1]) / segLen;
          // Left side of travel, just off the shoulder (the tree line sits further out).
          const lx = dz, lz = -dx;
          const side = poleRnd() > 0.5 ? 1 : -1;
          const x = px + lx * side * 6.9, z = pz + lz * side * 6.9;
          const blocked = inBuilding(x, z, 0.6) || inPond(x, z, 1.5) || inTemple(x, z) || Math.hypot(x - titleCam.x, z - titleCam.z) < 4;
          if (!blocked) {
            const yaw = Math.atan2(lx * side, lz * side); // crossarm across the road direction
            poles.push({ x, z, yaw });
            // Wire attachment points on the crossarm (three insulators).
            const armX = Math.cos(yaw), armZ = -Math.sin(yaw);
            const cur = { x, z, top: 7.68, armX, armZ };
            if (prev && Math.hypot(x - prev.x, z - prev.z) < 46) {
              for (const off of [-0.6, 0, 0.6]) {
                const ax = prev.x + prev.armX * off, az = prev.z + prev.armZ * off;
                const bx = cur.x + cur.armX * off, bz = cur.z + cur.armZ * off;
                const dist = Math.hypot(bx - ax, bz - az);
                const sag = 0.55 + dist * 0.028;
                const segs = 8;
                let lx0 = ax, ly0 = prev.top, lz0 = az;
                for (let k = 1; k <= segs; k++) {
                  const tt = k / segs;
                  const cx = ax + (bx - ax) * tt;
                  const cz = az + (bz - az) * tt;
                  const cy = prev.top + (cur.top - prev.top) * tt - sag * 4 * tt * (1 - tt);
                  wirePos.push(lx0, ly0, lz0, cx, cy, cz);
                  lx0 = cx; ly0 = cy; lz0 = cz;
                }
              }
            }
            prev = cur;
          } else {
            prev = null;
          }
          next += 31 + poleRnd() * 7;
        }
        cum += segLen;
      }
      if (wirePos.length) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePos, 3));
        const wires = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1b1b1d, transparent: true, opacity: 0.82 }));
        wires.name = 'overhead-wires';
        group.add(wires);
      }
    }
  }

  // ----- Compose merged meshes -----
  const addMerged = (list, material, name, cast = true, receive = true) => {
    if (!list.length) return null;
    const merged = mergeGeometries(list, false);
    if (!merged) return null;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    group.add(mesh);
    list.forEach((g) => g.dispose());
    return mesh;
  };
  addMerged(buckets.concrete, matConcrete, 'modules-concrete', true, true);
  addMerged(buckets.rail, matRail, 'modules-rails', true, true);
  addMerged(buckets.railPanel, matRailPanel, 'modules-rail-panels', true, false);
  addMerged(buckets.shutterWood, matShutterWood, 'modules-shutters', true, true);
  addMerged(buckets.tank, matTank, 'modules-tanks', true, true);
  addMerged(buckets.shutter, matShutter, 'modules-shop-shutters', false, true);
  addMerged(buckets.ac, matAC, 'modules-ac', true, true);
  addMerged(buckets.brick, matBrick, 'modules-brick', true, true);
  for (let i = 0; i < 4; i++) addMerged(buckets[`awn${i}`], awningMats[i], `modules-awnings-${i}`, true, true);
  for (let i = 0; i < 6; i++) addMerged(buckets[`sign${i}`], signMats[i], `modules-signs-${i}`, true, false);
  addMerged(buckets.decal, decalMat, 'weather-decals', false, false);
  addMerged(buckets.ao, aoMat, 'contact-ao', false, false);
  addMerged(buckets.blob, blobMat, 'prop-contact-shadows', false, false);

  // ----- Instanced props -----
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const makeInstanced = (geo, mat, list, name, { cast = true, receive = true, colorKey = null } = {}) => {
    if (!geo || !list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      dummy.position.set(it.x, 0, it.z);
      dummy.rotation.set(0, it.yaw || 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (colorKey) mesh.setColorAt(i, tmpColor.setHex(it[colorKey]));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.name = name;
    mesh.computeBoundingSphere();
    group.add(mesh);
    return mesh;
  };

  const scooterGeos = buildScooterGeos();
  const matScooterBody = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.36, metalness: 0.3, envMapIntensity: 1.1 });
  const matScooterDark = new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.62, metalness: 0.2 });
  makeInstanced(scooterGeos.body, matScooterBody, scooters, 'props-scooter-body', { colorKey: 'color' });
  makeInstanced(scooterGeos.dark, matScooterDark, scooters, 'props-scooter-dark');

  const stoolGeo = buildStoolGeo();
  const matStool = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.08 });
  makeInstanced(stoolGeo, matStool, stools, 'props-stools', { colorKey: 'color' });

  const crateGeos = buildCrateGeos();
  const matCrate = new THREE.MeshStandardMaterial({
    map: surface.plaster.albedo, normalMap: surface.plaster.normal, normalScale: new THREE.Vector2(0.6, 0.6),
    color: 0xffffff, roughness: 0.82, metalness: 0,
  });
  const matFruit = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0 });
  makeInstanced(crateGeos.wood, matCrate, crates, 'props-crates', { colorKey: 'color' });
  const fruitList = crates.map((c) => ({ x: c.x, z: c.z, yaw: c.yaw, color: c.fruit }));
  makeInstanced(crateGeos.fruit, matFruit, fruitList, 'props-fruit', { colorKey: 'color' });

  const poleGeo = buildPoleGeo();
  makeInstanced(poleGeo, matPole, poles, 'props-poles');

  return {
    group,
    stats: {
      modules: moduleCount,
      decals: decalCount,
      aoBands: aoCount,
      props: propCount,
      poles: poles.length,
    },
  };
}
