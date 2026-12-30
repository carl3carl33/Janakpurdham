// Adds the 3D world layers to public/data/janakpur-map.json:
// ponds, parks, OSM building footprints, nearby temple landmarks and the full Janki Road ride path.
//
// Data (c) OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright
// Usage: OSM_CACHE=1 node scripts/build-world.mjs   (uses cached Overpass/OSM API files in /tmp)
//        node scripts/build-world.mjs               (fetches fresh data)

import fs from 'node:fs';
import path from 'node:path';

const MAP_PATH = path.resolve('public/data/janakpur-map.json');
const map = JSON.parse(fs.readFileSync(MAP_PATH, 'utf8'));
const ORIGIN = map.origin;
const M_PER_DEG_LAT = 110540;
const M_PER_DEG_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const MIRRORS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const UA = 'JanakpurThreejsDemo/1.0 (local dev)';

function project(lat, lon) {
  return [
    Number(((lon - ORIGIN.lon) * M_PER_DEG_LON).toFixed(1)),
    Number((-(lat - ORIGIN.lat) * M_PER_DEG_LAT).toFixed(1)),
  ];
}
const closeRing = (pts) => {
  const out = pts.map((p) => [...p]);
  if (out.length && (out[0][0] !== out.at(-1)[0] || out[0][1] !== out.at(-1)[1])) out.push([...out[0]]);
  return out;
};
const centreOf = (pts) => {
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  return [Number(((Math.min(...xs) + Math.max(...xs)) / 2).toFixed(2)), Number(((Math.min(...zs) + Math.max(...zs)) / 2).toFixed(2))];
};
const same = (a, b) => Math.abs(a[0] - b[0]) < 0.15 && Math.abs(a[1] - b[1]) < 0.15;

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
          signal: AbortSignal.timeout(70000),
        });
        const text = await res.text();
        if (res.ok && text.trimStart().startsWith('{')) return JSON.parse(text);
      } catch {
        // try the next mirror
      }
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
  throw new Error(`Could not fetch ${cacheName} from any Overpass mirror`);
}

async function fullRelation(id) {
  const cache = `/tmp/osm-rel/${id}.json`;
  const oldCache = `/tmp/full-${id}.json`;
  if (fs.existsSync(cache)) return JSON.parse(fs.readFileSync(cache, 'utf8'));
  if (fs.existsSync(oldCache)) return JSON.parse(fs.readFileSync(oldCache, 'utf8'));
  const res = await fetch(`https://api.openstreetmap.org/api/0.6/relation/${id}/full.json`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`OSM API failed for relation ${id}: ${res.status}`);
  const data = await res.json();
  fs.mkdirSync('/tmp/osm-rel', { recursive: true });
  fs.writeFileSync(cache, JSON.stringify(data));
  return data;
}

/** Join multipolygon member ways of one role into closed rings. */
function relationRings(full, role) {
  const nodes = new Map();
  const ways = new Map();
  let rel = null;
  for (const e of full.elements) {
    if (e.type === 'node') nodes.set(e.id, project(e.lat, e.lon));
    else if (e.type === 'way') ways.set(e.id, e.nodes);
    else if (e.type === 'relation') rel = e;
  }
  const segments = rel.members
    .filter((m) => m.type === 'way' && m.role === role && ways.has(m.ref))
    .map((m) => ways.get(m.ref).map((n) => nodes.get(n)).filter(Boolean));
  const rings = [];
  while (segments.length) {
    let ring = segments.shift();
    let grew = true;
    while (grew && !same(ring[0], ring.at(-1))) {
      grew = false;
      for (let i = 0; i < segments.length; i++) {
        const s = segments[i];
        if (same(ring.at(-1), s[0])) ring = ring.concat(s.slice(1));
        else if (same(ring.at(-1), s.at(-1))) ring = ring.concat(s.slice(0, -1).reverse());
        else continue;
        segments.splice(i, 1);
        grew = true;
        break;
      }
    }
    rings.push(closeRing(ring));
  }
  return rings;
}

// --- Detail query: buildings (450 m), parks, ponds, temples ---
const detailQuery = `[out:json][timeout:90];
(
  way(around:450,${ORIGIN.lat},${ORIGIN.lon})["building"];
  way(around:450,${ORIGIN.lat},${ORIGIN.lon})["leisure"="park"];
  way(around:650,${ORIGIN.lat},${ORIGIN.lon})["natural"="water"];
  way(around:650,${ORIGIN.lat},${ORIGIN.lon})["amenity"="place_of_worship"];
);
out geom tags;`;
const detail = await overpass(detailQuery, 'janakpur-detail.json');
const detailWays = new Map();
for (const e of detail.elements) if (e.type === 'way' && e.geometry) detailWays.set(e.id, e);

// --- Janaki Mandir temple relations ---
const [templeRel, complexRel, gardenRel] = await Promise.all([
  fullRelation(7081543),
  fullRelation(7081539),
  fullRelation(7081540),
]);
const templeOuter = relationRings(templeRel, 'outer');
const complexOuter = relationRings(complexRel, 'outer');
const gardenOuter = relationRings(gardenRel, 'outer');
if (!templeOuter.length || !complexOuter.length) throw new Error('Janaki Mandir relation rings missing');
map.temple.footprint = templeOuter[0];
map.temple.complex = complexOuter;
map.temple.garden = gardenOuter;

// --- Ponds ---
const ponds = [];
for (const [id, name] of [[89406696, 'Dhanush Sagar'], [89406697, 'Ganga Sagar']]) {
  const el = detailWays.get(id);
  if (!el) throw new Error(`Pond way ${id} missing`);
  const points = closeRing(el.geometry.map((g) => project(g.lat, g.lon)));
  ponds.push({ id, name, center: centreOf(points), points });
}

// --- Parks and paved temple courtyards ---
const parks = [];
for (const el of detail.elements) {
  if (el.type !== 'way' || !el.geometry || el.tags?.leisure !== 'park') continue;
  const points = closeRing(el.geometry.map((g) => project(g.lat, g.lon)));
  if (points.length < 4) continue;
  const kind = el.id === 353720405 ? 'courtyard' : 'park';
  parks.push({ id: el.id, name: el.tags.name || (kind === 'courtyard' ? 'Ram Mandir courtyard' : 'City park'), kind, points });
}
// Ram Mandir Area is tagged amenity=place_of_worship, not leisure=park, so add it explicitly.
if (detailWays.has(353720405) && !parks.some((p) => p.id === 353720405)) {
  const ramEl = detailWays.get(353720405);
  parks.push({
    id: 353720405,
    name: 'Ram Mandir courtyard',
    kind: 'courtyard',
    points: closeRing(ramEl.geometry.map((g) => project(g.lat, g.lon))),
  });
}

// --- Nearby temple landmarks (positions from OSM footprints / mapped coordinates) ---
const bibah = closeRing(detailWays.get(415014511).geometry.map((g) => project(g.lat, g.lon)));
const bibahCentre = centreOf(bibah);
const rajarshi = closeRing(detailWays.get(1315840345).geometry.map((g) => project(g.lat, g.lon)));
const hanuman = closeRing(detailWays.get(353719115).geometry.map((g) => project(g.lat, g.lon)));
const ramArea = closeRing(detailWays.get(353720405).geometry.map((g) => project(g.lat, g.lon)));
const ramCentre = project(26.7283275, 85.9270717); // Ram Mandir, west bank of Dhanush Sagar

// Vivah Mandap is rotated slightly with its OSM platform. Its front (+Z) faces east toward the ashoka avenue.
const v0 = bibah[0];
const v1 = bibah[1];
const v2 = bibah[2];
const edgeTilt = Math.atan2(v2[1] - v1[1], v2[0] - v1[0]);
const vivahRotation = Math.PI / 2 - edgeTilt;

const landmarks = [
  {
    id: 'janaki-mandir',
    name: 'Janaki Mandir',
    kind: 'janaki',
    center: map.temple.center,
    rotationY: map.temple.rotationY,
    height: 24,
    note: 'Marble palace-temple, completed 1910',
    source: 'OSM relation 7081543',
  },
  {
    id: 'vivah-mandap',
    name: 'Ram Janaki Vivah Mandap',
    kind: 'vivah-mandap',
    center: bibahCentre,
    rotationY: Number(vivahRotation.toFixed(5)),
    height: 25,
    footprint: bibah,
    note: 'Pagoda wedding pavilion with four corner shrines',
    source: 'OSM way 415014511',
  },
  {
    id: 'ram-mandir',
    name: 'Ram Mandir',
    kind: 'ram-mandir',
    center: ramCentre,
    rotationY: 2.15,
    height: 21,
    courtyard: ramArea,
    note: 'Brick pagoda temple, 1782',
    source: 'Mapped location 26.7283275 N, 85.9270717 E',
  },
  {
    id: 'rajarshi-janak-mandir',
    name: 'Rajarshi Janak Mandir',
    kind: 'rajarshi-janak',
    center: centreOf(rajarshi),
    rotationY: 0,
    height: 18,
    footprint: rajarshi,
    note: 'Orange shikhara temple at Janak Chowk',
    source: 'OSM way 1315840345',
  },
  {
    id: 'hanuman-mandir',
    name: 'Hanuman Mandir',
    kind: 'hanuman',
    center: centreOf(hanuman),
    rotationY: 0,
    height: 12,
    footprint: hanuman,
    note: 'Small neighbourhood temple',
    source: 'OSM way 353719115',
  },
];

// --- Generic city buildings (extruded at runtime) ---
const SKIP_BUILDINGS = new Set([415014511, 353719115, 1315840345, 415014509, 7081540]);
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
function floorsFor(tags, area, id) {
  const levels = parseFloat(tags['building:levels']);
  if (Number.isFinite(levels)) return Math.max(1, Math.min(8, Math.round(levels)));
  const h = hash(String(id));
  switch (tags.amenity) {
    case 'hospital': return 5;
    case 'hotel': return 4;
    case 'office': return 4;
    case 'school':
    case 'college': return 3;
    case 'bank': return 3;
    case 'police': return 2;
  }
  switch (tags.building) {
    case 'commercial': return 3;
    case 'retail': return 2;
    case 'apartments': return 4 + (h % 2);
    case 'house': return area > 110 ? 2 : 1 + (h % 2);
    case 'residential': return 2 + (h % 2);
    case 'temple': return 1;
    default: {
      // Most buildings in the old city are low-rise; keep the skyline close to the real town.
      if (area > 300) return 3;
      if (area > 110) return 2;
      return 1 + (h % 2);
    }
  }
}
function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length - 1; i++) a += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
  return Math.abs(a / 2);
}
const buildings = [];
for (const el of detail.elements) {
  if (el.type !== 'way' || !el.geometry || !el.tags?.building || SKIP_BUILDINGS.has(el.id)) continue;
  const points = closeRing(el.geometry.map((g) => project(g.lat, g.lon)));
  if (points.length < 4) continue;
  const area = polygonArea(points);
  const floors = floorsFor(el.tags, area, el.id);
  buildings.push({
    id: el.id,
    points,
    floors,
    height: Number((floors * 3.2).toFixed(1)),
    facade: hash('f' + el.id) % 5,
    kind: el.tags.amenity || el.tags.building || 'residential',
    name: el.tags.name || '',
    area: Math.round(area),
  });
}

// --- Extend the ride along Janki Road (way 206) from [102.4, 57.4] to Station Road near Dhanush Sagar ---
const oldPath = map.ridePath;
const endPoint = oldPath.at(-1);
let extended = oldPath.map((p) => [...p]);
if (Math.hypot(endPoint[0] - 102.4, endPoint[1] - 57.4) < 1 && !map.ridePathExtended) {
  const way206 = map.roads.find(
    (r) => r.cls === 'tertiary' && r.name === 'Janki Road' && r.points.length > 10 && r.points.some((p) => Math.hypot(p[0] - 274.6, p[1] - 138.8) < 0.5)
  );
  if (!way206) throw new Error('Janki Road way 206 missing; rebuild the road map first');
  const idx = way206.points.findIndex((p) => Math.hypot(p[0] - 102.4, p[1] - 57.4) < 0.5);
  if (idx < 0) throw new Error('Junction [102.4, 57.4] not found on Janki Road');
  for (const p of way206.points.slice(idx + 1)) {
    const last = extended.at(-1);
    if (Math.hypot(last[0] - p[0], last[1] - p[1]) > 0.2) extended.push([...p]);
  }
  map.ridePathExtended = true;
}
map.ridePath = extended;
map.landmarks = landmarks;
map.ponds = ponds;
map.parks = parks;
map.buildings = buildings;
map.textureSources = {
  note: 'PBR texture sets (CC0) from Poly Haven: https://polyhaven.com',
  sets: ['leafy_grass', 'sparse_grass', 'stone_tiles_02', 'precast_stone_paving', 'brick_wall_001', 'marble_01', 'rough_plaster_03', 'grey_roof_01', 'dark_wooden_planks', 'asphalt_02'],
};

fs.writeFileSync(MAP_PATH, JSON.stringify(map));
console.log(
  `Updated ${MAP_PATH}: ${buildings.length} buildings, ${parks.length} parks, ${ponds.length} ponds, ${landmarks.length} landmarks, ride path ${extended.length} points (${(fs.statSync(MAP_PATH).size / 1024).toFixed(0)} KB)`
);
console.log('Vivah Mandap centre', bibahCentre, 'rotationY', vivahRotation.toFixed(4), 'front axis', [Math.sin(vivahRotation).toFixed(2), Math.cos(vivahRotation).toFixed(2)]);
console.log('Ram Mandir centre', ramCentre, 'Rajarshi centre', landmarks[3].center, 'Hanuman centre', landmarks[4].center);
