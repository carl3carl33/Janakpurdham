// Builds public/data/janakpur-map.json from OpenStreetMap data around Janaki Mandir, Janakpur.
//
// Data (c) OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright
//
// Usage: node scripts/build-map.mjs
// Fetches from Overpass API (tries several public mirrors, falls back to raw files in /tmp if present).
//
// Output uses a local metric grid: origin at the OSM node "Janaki Mandir" (26.7304113 N, 85.9256600 E),
// +X = east, +Z = south, Y up, units = metres.

import fs from 'node:fs';
import path from 'node:path';

const ORIGIN = { lat: 26.7304113, lon: 85.92566 };
const RADIUS = 1200; // metres of road data around the temple
const MIRRORS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const UA = 'JanakpurThreejsDemo/1.0 (local dev)';

const M_PER_DEG_LAT = 110540;
const M_PER_DEG_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

/** Project lat/lon to local metres (+X east, +Z south). */
function project(lat, lon) {
  return [
    Number(((lon - ORIGIN.lon) * M_PER_DEG_LON).toFixed(1)),
    Number((-(lat - ORIGIN.lat) * M_PER_DEG_LAT).toFixed(1)),
  ];
}

async function overpass(query, cacheName) {
  if (process.env.OSM_CACHE) {
    const cached = `/tmp/${cacheName}`;
    if (fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, 'utf8'));
  }
  for (const host of MIRRORS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(host, {
          method: 'POST',
          headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(60000),
        });
        const text = await res.text();
        if (res.ok && text.trimStart().startsWith('{')) {
          return JSON.parse(text);
        }
      } catch {
        // try the next mirror
      }
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
  const cached = `/tmp/${cacheName}`;
  if (fs.existsSync(cached)) {
    console.warn(`Overpass failed; using cached ${cached}`);
    return JSON.parse(fs.readFileSync(cached, 'utf8'));
  }
  throw new Error(`Could not fetch ${cacheName} from any Overpass mirror`);
}

// --- Road classes ---
const ROAD_STYLE = {
  trunk: { width: 18, color: '#383c44' },
  primary: { width: 14, color: '#3b3f47' },
  secondary: { width: 12, color: '#3d4149' },
  tertiary: { width: 10, color: '#40444c' },
  unclassified: { width: 7, color: '#4a4e55' },
  residential: { width: 6, color: '#4c5057' },
  living_street: { width: 5, color: '#55595f' },
  pedestrian: { width: 5, color: '#b7aa92' },
  service: { width: 4, color: '#575b61' },
  track: { width: 3.5, color: '#6a6252' },
  cycleway: { width: 2.5, color: '#b7aa92' },
  footway: { width: 2.2, color: '#b7aa92' },
  path: { width: 2, color: '#a99c84' },
  steps: { width: 2, color: '#a99c84' },
};

// --- Ride path: Janki Road from the north-west, around the north and east side of the Janaki Mandir complex ---
const RIDE_WAYS = [
  { id: 89406703, from: '-170,-236', to: '96,-23' }, // (-170,-236) -> ... -> (96,-23)
  { id: 1128223644 }, // (96,-23) -> ... -> (102,57)
  { id: 206, from: '102.4,57.4' }, // Janki Road continues south-east to Station Road near Dhanush Sagar
];

function buildRidePath(waysById) {
  const pts = [];
  const push = (p) => {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) > 0.2) pts.push(p);
  };
  let started = false;
  for (const spec of RIDE_WAYS) {
    const el = waysById.get(spec.id);
    if (!el) throw new Error(`Ride way ${spec.id} missing from OSM data`);
    let seq = el.geometry.map((g) => project(g.lat, g.lon));
    if (spec.reverse) seq = seq.reverse();
    if (spec.from) {
      const [fx, fz] = spec.from.split(',').map(Number);
      const idx = seq.findIndex((p) => Math.hypot(p[0] - fx, p[1] - fz) < 2);
      if (idx > 0) seq = seq.slice(idx);
      started = true;
    }
    if (spec.to) {
      const [tx, tz] = spec.to.split(',').map(Number);
      const idx = seq.findIndex((p) => Math.hypot(p[0] - tx, p[1] - tz) < 2);
      if (idx > 0) seq = seq.slice(0, idx + 1);
    }
    if (!started && spec.from) started = true;
    for (const p of seq) push(p);
  }
  return pts;
}

const roadsQuery = `[out:json][timeout:60];way(around:${RADIUS},${ORIGIN.lat},${ORIGIN.lon})["highway"];out geom;`;
const shrineQuery = `[out:json][timeout:40];(relation(7081539);relation(7081543););out geom;`;

const roadsRaw = await overpass(roadsQuery, 'osm.json');
const shrineRaw = await overpass(shrineQuery, 'osm-temple-rel.json');

const waysById = new Map();
for (const el of roadsRaw.elements) if (el.type === 'way' && el.geometry) waysById.set(el.id, el);

const roads = [];
for (const el of roadsRaw.elements) {
  if (el.type !== 'way' || !el.geometry) continue;
  const cls = el.tags?.highway;
  const style = ROAD_STYLE[cls];
  if (!style) continue;
  const points = el.geometry.map((g) => project(g.lat, g.lon));
  if (points.length < 2) continue;
  roads.push({ cls, width: style.width, color: style.color, name: el.tags?.name ?? '', points });
}

// --- Temple building footprint (relation 7081543) and complex boundary (relation 7081539) ---
function findRelation(raw, id) {
  return raw.elements.find((e) => e.type === 'relation' && e.id === id);
}
const buildingRel = findRelation(shrineRaw, 7081543);
const complexRel = findRelation(shrineRaw, 7081539);
if (!buildingRel || !complexRel) throw new Error('Temple relations missing from OSM data');

const buildingOutline = buildingRel.members
  .filter((m) => m.role === 'outer' && m.geometry)
  .flatMap((m) => m.geometry.map((g) => project(g.lat, g.lon)));
const complexPolys = complexRel.members
  .filter((m) => m.role === 'outer' && m.geometry)
  .map((m) => m.geometry.map((g) => project(g.lat, g.lon)));

const xs = buildingOutline.map((p) => p[0]);
const zs = buildingOutline.map((p) => p[1]);
const center = [Number(((Math.min(...xs) + Math.max(...xs)) / 2).toFixed(2)), Number(((Math.min(...zs) + Math.max(...zs)) / 2).toFixed(2))];
const spanX = Math.max(...xs) - Math.min(...xs);
const spanZ = Math.max(...zs) - Math.min(...zs);

// Long axis of the building (its north edge, from point 0 to point 4 of the outer ring),
// as an angle from east (+X) toward south (+Z).
const longAxisTilt = Math.atan2(
  buildingOutline[4][1] - buildingOutline[0][1],
  buildingOutline[4][0] - buildingOutline[0][0]
);
// OBJ: 57.2 m (X, N-S after rotation) x 82.2 m (Z, long facade, E-W after rotation), front facade on +Z.
const rotationY = Math.PI / 2 - longAxisTilt;

const ridePath = buildRidePath(waysById);

const out = {
  source: '(c) OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright',
  origin: ORIGIN,
  units: 'metres; +X east, +Z south',
  temple: {
    name: 'Janaki Mandir',
    center,
    rotationY: Number(rotationY.toFixed(5)),
    scale: 1,
    footprint: buildingOutline,
    complex: complexPolys,
    realSize: [Number(spanX.toFixed(1)), Number(spanZ.toFixed(1))],
  },
  ridePath,
  rideRoadName: 'Janki Road',
  roads,
};

const outPath = path.resolve('public/data/janakpur-map.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(out));
console.log(
  `Wrote ${outPath}: ${roads.length} road ways, ${ridePath.length} ride path points, temple at ${center} (${spanX.toFixed(1)} x ${spanZ.toFixed(1)} m), rotationY ${rotationY.toFixed(4)} rad, ${(fs.statSync(outPath).size / 1024).toFixed(0)} KB`
);
