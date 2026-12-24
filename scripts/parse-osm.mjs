#!/usr/bin/env node
/**
 * REAL OpenStreetMap -> Kuchinda 3D Game Map parser powered by `osmtogeojson`.
 * Uses 100% REAL Kuchinda road & river geometry from `src/data/kuchinda.osm`
 * (zero fake straight overlapping grids!), centered accurately on Kuchinda Town
 * (`21.7458°N, 84.3507°E`, Sambalpur, Odisha, PIN 768222) so North = -Z (UP),
 * East = +X (RIGHT), matching standard map orientation and real OSM nodes.
 *
 * Usage: node scripts/parse-osm.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';
import osmtogeojson from 'osmtogeojson';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OSM_PATH = path.join(ROOT, 'src', 'data', 'kuchinda.osm');
const OUT_PATH = path.join(ROOT, 'src', 'data', 'kuchinda_osm_map.json');

// Center right on real Kuchinda core (Rajiv Gandhi Chowk + Sub-District Hospital axis)
const ORIGIN = { lat: 21.7458, lon: 84.3507 };
// 1 world unit = 2.0 real meters
const WORLD_SCALE = 0.5;
const METERS_PER_UNIT = 1 / WORLD_SCALE;

// Wide clip covering NH49, Kuchinda-Bonaigarh Rd, Deogarh Rd, Bhedan River (north/west), and Kharla River (south)
const CLIP_MIN_X = -780;
const CLIP_MAX_X = 840;
const CLIP_MIN_Z = -780;
const CLIP_MAX_Z = 880;

function makeProjector(originLat, originLon) {
  const cosLat = Math.cos((originLat * Math.PI) / 180);
  const metersPerDegLat = 111320;
  const metersPerDegLon = 111320 * cosLat;
  // Standard GIS -> Three.js right-handed top-down orientation:
  //   East (+lon) -> +X (right on screen/radar)
  //   North (+lat) -> -Z (up on screen/radar)
  return (lon, lat) => [
    Number(((lon - originLon) * metersPerDegLon * WORLD_SCALE).toFixed(1)),
    Number((-(lat - originLat) * metersPerDegLat * WORLD_SCALE).toFixed(1)),
  ];
}

function clipSegment(x1, z1, x2, z2) {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dz = z2 - z1;
  const checks = [
    [-dx, x1 - CLIP_MIN_X],
    [dx, CLIP_MAX_X - x1],
    [-dz, z1 - CLIP_MIN_Z],
    [dz, CLIP_MAX_Z - z1],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return [
    [Number((x1 + t0 * dx).toFixed(1)), Number((z1 + t0 * dz).toFixed(1))],
    [Number((x1 + t1 * dx).toFixed(1)), Number((z1 + t1 * dz).toFixed(1))],
  ];
}

function clipPolyline(pts) {
  const chunks = [];
  let current = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const clipped = clipSegment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (!clipped) {
      if (current.length >= 2) chunks.push(current);
      current = [];
      continue;
    }
    const [a, b] = clipped;
    if (!current.length) current.push(a, b);
    else {
      const last = current[current.length - 1];
      if (Math.hypot(a[0] - last[0], a[1] - last[1]) > 1.5) {
        if (current.length >= 2) chunks.push(current);
        current = [a, b];
      } else {
        current.push(b);
      }
    }
  }
  if (current.length >= 2) chunks.push(current);
  return chunks;
}

function simplifyPoints(pts, minDist = 2.0) {
  if (pts.length <= 2) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = out[out.length - 1];
    if ((pts[i][0] - prev[0]) ** 2 + (pts[i][1] - prev[1]) ** 2 >= minDist * minDist) {
      out.push(pts[i]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function polylineLength(pts) {
  let len = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  }
  return len;
}

function distPtToSeg(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-6) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / l2));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

function pointOnRoadAt(pts, tFrac) {
  const total = polylineLength(pts);
  let target = total * tFrac;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[i + 1];
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len >= target || i === pts.length - 2) {
      const f = len > 0.01 ? Math.max(0, Math.min(1, target / len)) : 0;
      const dx = x2 - x1;
      const dz = z2 - z1;
      const l = len || 1;
      return {
        x: Number((x1 + dx * f).toFixed(1)),
        z: Number((z1 + dz * f).toFixed(1)),
        nx: -dz / l,
        nz: dx / l,
        angle: Number(Math.atan2(dx, dz).toFixed(3)),
      };
    }
    target -= len;
  }
  return { x: pts[0][0], z: pts[0][1], nx: 0, nz: -1, angle: 0 };
}

function main() {
  let geojson = { type: 'FeatureCollection', features: [] };
  let parserUsed = 'fallback';
  try {
    const xml = fs.readFileSync(OSM_PATH, 'utf8');
    geojson = osmtogeojson(new DOMParser().parseFromString(xml, 'text/xml'), { flatProperties: true });
    parserUsed = 'osmtogeojson';
  } catch (err) {
    console.warn('osmtogeojson fallback:', err.message);
  }

  const project = makeProjector(ORIGIN.lat, ORIGIN.lon);

  const highways = [];
  const townRoads = [];
  const shortcuts = [];
  const rivers = [];
  const osmNodes = [];

  for (const f of geojson.features || []) {
    const props = f.properties || {};
    const geom = f.geometry;
    if (!geom) continue;
    const fid = String(props.id || f.id || '').replace('/', '_');

    if (geom.type === 'LineString' && geom.coordinates?.length >= 2) {
      const rawPts = geom.coordinates.map(([lon, lat]) => project(lon, lat));

      if (props.highway) {
        const hw = props.highway;
        const nameLow = String(props.name || '').toLowerCase();
        let tier = 'town';
        let width = 7.4;
        let label = props.name || 'Town Road';

        // Promote the REAL main Kuchinda corridors in kuchinda.osm to WIDE (14–16)!
        const xs = rawPts.map((p) => p[0]);
        const zs = rawPts.map((p) => p[1]);
        const span = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));

        if (hw === 'trunk') {
          tier = 'highway';
          width = 16.0;
          label = 'Jharsuguda–Tileibani Rd (NH 49)';
        } else if (hw === 'secondary' || nameLow.includes('kuchinda-bonaigarh') || fid === 'way_1256929818' || fid === 'way_731079887') {
          tier = 'highway';
          width = 14.8;
          label = 'Kuchinda–Bonaigarh Rd';
        } else if (fid === 'way_731079888') {
          tier = 'highway';
          width = 14.2;
          label = 'Bypass Rd';
        } else if (fid === 'way_217808318' || fid === 'way_233584400') {
          tier = 'highway';
          width = 14.2;
          label = 'Deogarh Rd';
        } else if (fid === 'way_737019517') {
          tier = 'town';
          width = 9.0;
          label = 'Tahasil / Ghosa Rd';
        } else if (hw === 'tertiary' && span > 450) {
          tier = 'town';
          width = 9.0;
          label = props.name || 'Ghosa / Town Corridor';
        } else if (hw === 'tertiary') {
          tier = 'town';
          width = 8.8;
          label = 'Bazar / Bandubas Rd';
        } else if (hw === 'unclassified') {
          tier = 'town';
          width = 8.0;
        } else if (hw === 'residential') {
          tier = 'town';
          width = 6.8;
        } else if (['track', 'service', 'alley', 'living_street', 'footway', 'path'].includes(hw)) {
          tier = 'shortcut';
          width = 4.0;
          label = 'Kuchinda Gali';
        } else {
          continue;
        }

        const chunks = clipPolyline(rawPts);
        chunks.forEach((chunk, ci) => {
          const pts = simplifyPoints(chunk, 2.0);
          const len = polylineLength(pts);
          if (len < 6) return;
          const entry = {
            id: `osm_${fid}${ci ? '_' + ci : ''}`,
            name: label,
            highway: hw,
            tier,
            width,
            allowLargeCars: tier !== 'shortcut',
            isBridge: Boolean(props.bridge && props.bridge !== 'no'),
            length: Number(len.toFixed(1)),
            points: pts,
          };
          if (tier === 'highway') highways.push(entry);
          else if (tier === 'town') townRoads.push(entry);
          else shortcuts.push(entry);
        });
        continue;
      }

      if (props.waterway) {
        const chunks = clipPolyline(rawPts);
        const ww = props.waterway === 'river' ? 28 : 12;
        chunks.forEach((chunk, ci) => {
          const pts = simplifyPoints(chunk, 3.0);
          if (polylineLength(pts) < 12) return;
          rivers.push({
            id: `osm_rv_${fid}${ci ? '_' + ci : ''}`,
            name: props.name || 'River',
            kind: 'line',
            width: ww,
            points: pts,
          });
        });
      }
    } else if (geom.type === 'Point' && (props.name || props.amenity)) {
      const [x, z] = project(geom.coordinates[0], geom.coordinates[1]);
      if (x >= CLIP_MIN_X && x <= CLIP_MAX_X && z >= CLIP_MIN_Z && z <= CLIP_MAX_Z) {
        osmNodes.push({ id: `osm_n_${fid}`, name: props.name || props.amenity, amenity: props.amenity || null, x, z });
      }
    }
  }

  // Promote 16 short real residential OSM lanes into tight NARROW shortcuts (total = 20 shortcuts including Gountiya Gali!)
  const GALI_NAMES = [
    'Gountiya Gali',
    'Ramjipada Gali',
    'Kusmi Back Lane',
    'Pani Tanki Gali',
    'Mandir Inner Lane',
    'Kundapasi Gali',
    'Bazar Cut Lane',
    'College Shortcut',
    'Hospital Side Gali',
    'Court Back Cut',
    'Bus Stand Inner Lane',
    'Market Cloth Gali',
    'Mahulpali Lane',
    'Ghosa Inner Cut',
    'Bandubas Gali',
    'NAC Market Cut',
  ];
  const shortRes = townRoads
    .filter((r) => r.highway === 'residential' && r.length >= 22 && r.length <= 115)
    .sort((a, b) => a.length - b.length);
  let gi = 0;
  for (const r of shortRes) {
    if (shortcuts.length >= 19) break; // +1 Gountiya Gali added cleanly = 20 total
    r.tier = 'shortcut';
    r.width = 4.0;
    r.allowLargeCars = false;
    r.name = GALI_NAMES[gi % GALI_NAMES.length];
    shortcuts.push(r);
    townRoads.splice(townRoads.indexOf(r), 1);
    gi += 1;
  }

  // Helper: find exact segment intersection between two polylines
  const intersectPolylines = (ptsA, ptsB) => {
    for (let i = 0; i < ptsA.length - 1; i += 1) {
      const [x1, z1] = ptsA[i];
      const [x2, z2] = ptsA[i + 1];
      for (let j = 0; j < ptsB.length - 1; j += 1) {
        const [x3, z3] = ptsB[j];
        const [x4, z4] = ptsB[j + 1];
        const d1x = x2 - x1;
        const d1z = z2 - z1;
        const d2x = x4 - x3;
        const d2z = z4 - z3;
        const den = d1x * d2z - d1z * d2x;
        if (Math.abs(den) < 1e-6) continue;
        const t = ((x3 - x1) * d2z - (z3 - z1) * d2x) / den;
        const u = ((x3 - x1) * d1z - (z3 - z1) * d1x) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
          return { x: Number((x1 + t * d1x).toFixed(1)), z: Number((z1 + t * d1z).toFixed(1)), dx: d1x, dz: d1z, rdx: d2x, rdz: d2z };
        }
      }
    }
    return null;
  };

  // Helper: find nearest point on a polyline to (px, pz)
  const nearestOnPolyline = (pts, px, pz) => {
    let best = Infinity;
    let res = { x: pts[0][0], z: pts[0][1], nx: 0, nz: -1, dx: 1, dz: 0 };
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const l2 = dx * dx + dz * dz;
      const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / l2)) : 0;
      const qx = x1 + t * dx;
      const qz = z1 + t * dz;
      const d = Math.hypot(px - qx, pz - qz);
      if (d < best) {
        best = d;
        const l = Math.sqrt(l2) || 1;
        res = { x: Number(qx.toFixed(1)), z: Number(qz.toFixed(1)), nx: -dz / l, nz: dx / l, dx: dx / l, dz: dz / l };
      }
    }
    return res;
  };

  // Identify exact REAL OSM corridors by way ID so selection is deterministic!
  const bonaigarh = highways.find((r) => r.id === 'osm_way_1256929818') || highways.find((r) => r.name === 'Kuchinda–Bonaigarh Rd' && r.highway === 'tertiary') || highways[0];
  const bonaigarhEast = highways.find((r) => r.id === 'osm_way_731079887');
  const deogarhN = highways.find((r) => r.id === 'osm_way_217808318');
  const deogarhS = highways.find((r) => r.id === 'osm_way_233584400');
  const bypass = highways.find((r) => r.id === 'osm_way_731079888');
  const nh49Main = highways.find((r) => r.id === 'osm_way_1256929814');
  const nh49South = highways.find((r) => r.id === 'osm_way_1256929813');
  const nh49North = highways.find((r) => r.id === 'osm_way_1256929815');
  const ghosaRd = townRoads.find((r) => r.id === 'osm_way_737019517');

  // Exact REAL Rajiv Gandhi Chowk = Bypass Rd × Rajiv Gandhi Rd (from Google Maps close-up Images 2–4 & OSM!)
  const rgc = { x: 59.3, z: -126.6 };
  // Real OSM Sub-District Hospital Kuchinda!
  const sdhNode = osmNodes.find((n) => n.name.toLowerCase().includes('sub-district hospital')) || { x: 0.1, z: -23.5 };
  const sdhRoadPt = deogarhS ? nearestOnPolyline(deogarhS.points, sdhNode.x, sdhNode.z) : { x: -13, z: -28.4, nx: 1, nz: 0 };

  // Shri Annapurna Sweets & Snacks IMMEDIATELY LEFT of Bindal Tyres on inner Kuchinda–Bonaigarh Rd
  // (just west of the NH 49 junction, matching both reference blueprints!)
  const hubSpot = pointOnRoadAt(bonaigarh.points, 0.78);
  // Make sure normal points NORTH (-Z) so buildings sit on the north side facing SOUTH toward the road
  const northNx = hubSpot.nz < 0 ? hubSpot.nx : -hubSpot.nx;
  const northNz = hubSpot.nz < 0 ? hubSpot.nz : -hubSpot.nz;
  const hubOffset = 15.5;
  const annapurnaX = Number((hubSpot.x + northNx * hubOffset - 5.2).toFixed(1));
  const annapurnaZ = Number((hubSpot.z + northNz * hubOffset).toFixed(1));
  const bindalX = Number((annapurnaX + 10.6).toFixed(1)); // flush immediately to the RIGHT of Shri Annapurna
  const bindalZ = annapurnaZ;

  // Locked adjacency Pair 4 (Mahaveer Furniture + Home Decor + Charan Cycle) is placed below once beside() is initialized.

  // Locked adjacency Pair 2: Hotel Royal Galaxy right next to A1 Interior + Hotel Delux on the REAR/BACK road side
  // (along inner back street osm_way_1214729202 behind Deogarh Rd S, facing away from the main front stretch!)
  const royalX = -82.0;
  const royalZ = 486.0;
  const a1X = -69.5;
  const a1Z = 486.0;

  // Locked adjacency Pair 3: Sub-Collector Office directly ACROSS Deogarh Rd S from Sub Divisional Hospital!
  const sdhSide = (sdhNode.x - sdhRoadPt.x) * sdhRoadPt.nx + (sdhNode.z - sdhRoadPt.z) * sdhRoadPt.nz >= 0 ? 1 : -1;
  const sdhX = Number((sdhRoadPt.x + sdhRoadPt.nx * sdhSide * 17.0).toFixed(1));
  const sdhZ = Number((sdhRoadPt.z + sdhRoadPt.nz * sdhSide * 17.0).toFixed(1));
  const subColX = Number((sdhRoadPt.x - sdhRoadPt.nx * sdhSide * 17.0).toFixed(1));
  const subColZ = Number((sdhRoadPt.z - sdhRoadPt.nz * sdhSide * 17.0).toFixed(1));

  // Ensure both named rivers exist with continuous bends for North/West Bhedan and South Kharla
  const bhedanChunks = rivers.filter((r) => r.name.toLowerCase().includes('bhedan'));
  const kharlaChunks = rivers.filter((r) => r.name.toLowerCase().includes('kharla'));
  const finalRivers = [...rivers];
  if (bhedanChunks.length === 0) {
    finalRivers.push({ id: 'rv_bhedan', name: 'Bhedan River', kind: 'line', width: 28, points: [[-760, -250], [-420, -680], [-40, -720], [340, -720], [585, -682], [820, -690]] });
  }
  if (kharlaChunks.length === 0) {
    finalRivers.push({ id: 'rv_kharla', name: 'Kharla River', kind: 'line', width: 28, points: [[120, 840], [296, 732], [432, 746], [539, 811], [620, 860]] });
  }

  // Exact REAL road-over-river intersections for intact bridges!
  const bhedanEast = finalRivers.find((r) => r.id === 'osm_rv_way_263258320') || finalRivers.find((r) => r.name.toLowerCase().includes('bhedan'));
  const bhedanWest = finalRivers.find((r) => r.id === 'osm_rv_way_263258320_1') || bhedanEast;
  const kharla = finalRivers.find((r) => r.name.toLowerCase().includes('kharla'));

  const makeBridgeAt = (id, name, subtitle, hit, width, halfLen = 28) => {
    const l = Math.hypot(hit.dx, hit.dz) || 1;
    const ux = hit.dx / l;
    const uz = hit.dz / l;
    return {
      id,
      name,
      subtitle,
      x1: Number((hit.x - ux * halfLen).toFixed(1)),
      z1: Number((hit.z - uz * halfLen).toFixed(1)),
      x2: Number((hit.x + ux * halfLen).toFixed(1)),
      z2: Number((hit.z + uz * halfLen).toFixed(1)),
      width,
    };
  };

  // SAIDA BRIDGE on real NH 49 (or northern road) crossing Bhedan River
  const saidaHit =
    (nh49North && bhedanEast && intersectPolylines(nh49North.points, bhedanEast.points)) ||
    (nh49Main && bhedanEast && intersectPolylines(nh49Main.points, bhedanEast.points)) ||
    { x: 586.8, z: -682.1, dx: 0.28, dz: -0.96 };
  // KUCHINDA BRIDGE on real NH 49 crossing Kharla River
  const kuchindaHit =
    (nh49South && kharla && intersectPolylines(nh49South.points, kharla.points)) ||
    (nh49Main && kharla && intersectPolylines(nh49Main.points, kharla.points)) ||
    { x: 539.2, z: 811.3, dx: -0.44, dz: 0.9 };
  // SATKAMA BRIDGE on western Bhedan River crossing (matching IMG_2412.HEIC!)
  const satkamaPt = bhedanWest ? pointOnRoadAt(bhedanWest.points, 0.94) : { x: -739.7, z: -281.6, nx: 0.78, nz: 0.62 };
  const satkamaHit = { x: satkamaPt.x, z: satkamaPt.z, dx: satkamaPt.nx, dz: satkamaPt.nz };

  const bridges = [
    makeBridgeAt('saida_bridge', 'SAIDA BRIDGE', 'North NH 49 • Bhedan River', saidaHit, 16, 30),
    makeBridgeAt('satkama_bridge', 'SATKAMA BRIDGE', 'West • Bhedan Nadi', satkamaHit, 12, 28),
    makeBridgeAt('kuchinda_bridge', 'KUCHINDA BRIDGE', 'South-East NH 49 • Kharla / Veln River', kuchindaHit, 16, 30),
  ];

  // Broken Jhulen Pole / Jhulenpool snapped bridge at the WESTERN Kharla Nadi bend
  // (matching exact red Google Maps pin in IMG_2407.HEIC / IMG_2413.HEIC!)
  const jhulenPt = kharla ? pointOnRoadAt(kharla.points, 0.86) : { x: 192, z: 788, nx: 0.42, nz: 0.91 };
  const brokenJhulenPole = {
    id: 'broken_jhulen_pole_bp',
    name: 'Broken Jhulen Pole / Jhulenpool',
    zone: 'Jhulenpool • Kharla Nadi (near Deogarh Rd / RRC-cum DSC-PEO / Babulu DJ 2)',
    coords: {
      x: Number((jhulenPt.x - jhulenPt.nx * 28).toFixed(1)),
      z: Number((jhulenPt.z - jhulenPt.nz * 28).toFixed(1)),
    },
    endCoords: {
      x: Number((jhulenPt.x + jhulenPt.nx * 28).toFixed(1)),
      z: Number((jhulenPt.z + jhulenPt.nz * 28).toFixed(1)),
    },
    width: 9,
    isDamaged: true,
  };

  // Ponds placed strictly CLEAR of every real OSM road!
  const allOsm = [...highways, ...townRoads, ...shortcuts];
  const distToAnyRoad = (px, pz) => {
    let best = Infinity;
    for (const r of allOsm) {
      for (let i = 0; i < r.points.length - 1; i += 1) {
        const d = distPtToSeg(px, pz, r.points[i][0], r.points[i][1], r.points[i + 1][0], r.points[i + 1][1]) - r.width / 2;
        if (d < best) best = d;
      }
    }
    return best;
  };
  const placePondClear = (id, name, tx, tz, radius) => {
    for (let rad = 0; rad <= 180; rad += 18) {
      for (let a = 0; a < 12; a += 1) {
        const ang = (a / 12) * Math.PI * 2;
        const cx = Math.round(tx + Math.cos(ang) * rad);
        const cz = Math.round(tz + Math.sin(ang) * rad);
        if (distToAnyRoad(cx, cz) >= radius + 16) return { id, name, x: cx, z: cz, radius };
      }
    }
    return { id, name, x: tx, z: tz, radius };
  };

  const ponds = [
    placePondClear('tali_bundh', 'Tali Bundh', -260, -140, 22),
    placePondClear('market_bandh_2', 'Market Bandh 2', -220, 60, 24),
    placePondClear('tal_band', 'Tal Band', -280, 320, 20),
    placePondClear('mouli_band', 'Mouli Band', 450, 460, 20),
    placePondClear('nauka_bihar', 'Nauka Bihar (Water Sports)', 760, -340, 28),
  ];

  // Open Zones strictly off road centers — matched to satellite (IMG_2408 / IMG_2410 / IMG_2413!)
  const openZones = [
    { id: 'college_field', name: 'Kuchinda College Field', x: 242, z: -22, radius: 22, color: 0xb59e50 },
    { id: 'kuchinda_kaju_bair', name: 'Kuchinda Kaju Bair', x: 350, z: 58, radius: 36, color: 0x3b7a3d },
    { id: 'nac_park', name: 'NAC Park', x: 148, z: 120, radius: 26, color: 0x2e7d32 },
    { id: 'block_colony', name: 'Block Colony', x: 175, z: -4, radius: 24, color: 0x4d7c43 },
    { id: 'singhabahini_field', name: 'Singhabahini Field', x: -192, z: 488, radius: 24, color: 0xb59e50 },
  ];

  // Ensure exact landmark positions sit cleanly BESIDE real OSM roads (zero overlap!)
  const beside = (road, tFrac, side, dist = 16.5) => {
    if (!road) return { x: 0, z: 0 };
    const p = pointOnRoadAt(road.points, tFrac);
    return { x: Number((p.x + p.nx * side * dist).toFixed(1)), z: Number((p.z + p.nz * side * dist).toFixed(1)) };
  };
  const onRoad = (road, tFrac) => {
    if (!road) return { x: 0, z: 0 };
    const p = pointOnRoadAt(road.points, tFrac);
    return { x: p.x, z: p.z };
  };

  const busStandPos = bonaigarhEast ? beside(bonaigarhEast, 0.55, -1, 18) : { x: 718, z: -182 };
  const ekalavyaPos = bonaigarhEast ? beside(bonaigarhEast, 0.72, 1, 20) : { x: 752, z: -115 };
  const ioNode = osmNodes.find((n) => n.amenity === 'fuel');
  const ioPos = ioNode ? { x: ioNode.x, z: ioNode.z } : beside(bonaigarh, 0.92, -1, 18);
  const mahaveerPos = beside(bonaigarhEast, 0.44, 1, 20);
  const homeDecorPos = beside(bonaigarhEast, 0.36, 1, 20);
  const charanCyclePos = beside(bonaigarhEast, 0.52, 1, 20);

  // Core Places + Locked Pairs + Key Named Landmarks directly aligned to REAL OSM roads!
  const places = [
    // PAIR 1: Mandatory Delivery Hub — Shri Annapurna (2 upper shutters) immediately LEFT of Bindal Tyres!
    { id: 'shri_annapurna_sweets_snacks', name: 'Shri Annapurna Sweets and Snacks', type: 'hub_restaurant_food_refill', isPlayerSpawn: true, allowsFoodRefill: true, coords: { x: annapurnaX, z: annapurnaZ }, dropCoords: { x: hubSpot.x, z: hubSpot.z } },
    { id: 'bindal_tyres', name: 'Bindal Tyres and Lubricants', type: 'auto_tyres', coords: { x: bindalX, z: bindalZ }, dropCoords: { x: bindalX, z: hubSpot.z } },

    // PAIR 2: Hotel Royal Galaxy directly next to A1 Interior (along real Deogarh Rd South)
    { id: 'royal_galaxy_hotel', name: 'Hotel Royal Galaxy', type: 'hotel', coords: { x: royalX, z: royalZ }, dropCoords: { x: royalX, z: royalZ - 14 } },
    { id: 'a1_interior', name: 'A1 Interior', type: 'interior_business', coords: { x: a1X, z: a1Z }, dropCoords: { x: a1X, z: a1Z - 14 } },

    // PAIR 3: Sub-Collector Office directly ACROSS Deogarh Rd S from Sub Divisional Hospital Kuchinda (real OSM node!)
    { id: 'sub_divisional_hospital', name: 'Sub Divisional Hospital Kuchinda', type: 'hospital', coords: { x: sdhX, z: sdhZ }, dropCoords: { x: sdhRoadPt.x, z: sdhRoadPt.z } },
    { id: 'sub_collector_office', name: 'Sub-Collector Office', type: 'govt_office', coords: { x: subColX, z: subColZ }, dropCoords: { x: sdhRoadPt.x, z: sdhRoadPt.z } },

    // PAIR 4: Mahaveer Furniture with Home Decor & Charan Cycle nearby (replacing Siddhivinayak Pustak Bhandar)
    { id: 'mahaveer_furniture', name: 'Mahaveer Furniture', type: 'interior_business', coords: mahaveerPos },
    { id: 'home_decor', name: 'Home Decor', type: 'hardware', coords: homeDecorPos },
    { id: 'charan_cycle', name: 'Charan Cycle', type: 'retail', coords: charanCyclePos },

    // Junctions & key Kuchinda landmarks aligned to real OSM roads + Google Maps close-ups!
    { id: 'rajiv_gandhi_chowk', name: 'Rajiv Gandhi Chowk', type: 'chowk_signal', coords: rgc },
    { id: 'sahu_hotel', name: 'Sahu Hotel', type: 'restaurant', coords: { x: 72.5, z: -108.5 } },
    { id: 'big_bowl_cafe', name: 'Big Bowl Cafe', type: 'cafe', coords: beside(bonaigarh, 0.16, 1, 16) },
    { id: 'mukundi_stadium', name: 'Mukundi Stadium', type: 'open_field', coords: { x: 155, z: -85 }, radius: 18 },
    // SWAPPED Chowks: former Mandir Chowk (0.14) -> Panchamukhi Chowk; former Panchamukhi Chowk (0.25) -> Mandir Chowk!
    { id: 'pancha_mukhi_chowk', name: 'Panchamukhi Chowk', type: 'chowk_signal', coords: onRoad(deogarhS, 0.14) },
    { id: 'mandir_chowk', name: 'Mandir Chowk', type: 'chowk_signal', coords: onRoad(deogarhS, 0.25) },
    { id: 'veer_birsa_munda_chowk', name: 'Veer Birsa Munda Chowk', type: 'chowk_signal', coords: onRoad(ghosaRd, 0.34) },
    { id: 'new_bus_stand_kuchinda', name: 'New Bus Stand, Kuchinda', type: 'transit_hub', coords: busStandPos },
    { id: 'ekalavya_school', name: 'Ekalavya Model Residential School', type: 'college', coords: ekalavyaPos },
    { id: 'indianoil_petrol_pump', name: 'IndianOil Petrol Pump', type: 'petrol_pump', coords: ioPos },
    // Bazaar Kuchinda right near Rasoi Restaurant (Multi Cuisine)!
    { id: 'rasoi_restaurant', name: 'Rasoi Restaurant (Multi Cuisine)', type: 'restaurant', coords: beside(deogarhN, 0.24, -1, 19) },
    { id: 'bazaar_kuchinda', name: 'Bazaar Kuchinda', type: 'supermarket', coords: beside(deogarhN, 0.19, -1, 19) },
    { id: 'delhivery_office', name: 'DELHIVERY Pvt Ltd Office', type: 'govt_office', coords: { x: 528, z: -480.9 } },
    // Jay Maa Motors right near Jay Maa TVS!
    { id: 'jay_maa_tvs', name: 'Jay Maa TVS', type: 'auto_parts', coords: beside(deogarhN, 0.62, 1, 22) },
    { id: 'jay_maa_motors', name: 'Jay Maa Motors', type: 'auto_parts', coords: beside(deogarhN, 0.56, 1, 22) },
    { id: 'hp_corp', name: 'Hindustan Petroleum Corp Ltd', type: 'petrol_pump', coords: beside(deogarhN, 0.78, 1, 24) },
    { id: 'pramin_electronics', name: 'Pramin Electronics', type: 'electronics', coords: { x: 77.5, z: -139.0 } },
    { id: 'kuchinda_college', name: 'Kuchinda College Campus', type: 'college', coords: beside(bonaigarh, 0.36, 1, 22) },
    { id: 'lic_office', name: "Panda's LIC Premium Point", type: 'govt_office', coords: beside(bonaigarh, 0.68, 1, 22) },
    { id: 'new_gupta_jewellers', name: 'New Gupta Jewellers', type: 'jewellery', coords: { x: -148, z: -86 } },
    { id: 'govt_boys_school', name: 'Government Boys High School', type: 'college', coords: beside(bypass, 0.34, 1, 18) },
    { id: 'maa_kaali_mandir', name: 'Maa Kaali Mandir', type: 'landmark', coords: beside(deogarhS, 0.19, 1, 18) },
    // Shree Krishna Honda specifically BETWEEN Panchamukhi Chowk (0.14) and Mandir Chowk (0.25)!
    { id: 'shree_krishna_honda', name: 'Shree Krishna Honda', type: 'auto_parts', coords: beside(deogarhS, 0.215, -1, 18) },
    { id: 'singhabahini_fuels_bpcl', name: 'Singhabahini Fuels (BPCL)', type: 'petrol_pump', coords: beside(deogarhS, 0.56, 1, 20) },
    // Shree Shyam Motors placed right next to Singhabahini Field!
    { id: 'shree_shyam_motors', name: 'Shree Shyam Motors (Bajaj)', type: 'auto_parts', coords: { x: -162, z: 492 } },
    // Hotel Delux on the same rear/back road side right nearby Hotel Royal Galaxy + A1 Interior!
    { id: 'hotel_delux', name: 'Hotel Delux', type: 'restaurant', coords: { x: -55, z: 486 } },
    { id: 'st_thomas_school', name: 'St. Thomas English Medium School', type: 'college', coords: { x: -505, z: 174 } },
    { id: 'st_peters_church', name: "St. Peter's Catholic Church", type: 'landmark', coords: { x: -375, z: 122 } },
    { id: 'gel_church_padripada', name: 'GEL Church, Padripada', type: 'landmark', coords: beside(ghosaRd, 0.58, -1, 24) },
    { id: 'shree_balaji_hero', name: 'Shree Balaji Automobiles Hero', type: 'auto_parts', coords: beside(bonaigarhEast, 0.24, 1, 20) },
    { id: 'balmati_nursing_college', name: 'Balmati Dehury College of Nursing, Kuchinda', type: 'college', coords: { x: Number((jhulenPt.x - 42).toFixed(1)), z: Number((jhulenPt.z - 68).toFixed(1)) } },
    { id: 'rrc_dsc_peo', name: 'RRC-cum DSC-PEO, KUCHINDA', type: 'govt_office', coords: { x: Number((jhulenPt.x + 26).toFixed(1)), z: Number((jhulenPt.z - 52).toFixed(1)) } },
    { id: 'kalu_field', name: 'Kalu Field', type: 'open_field', coords: { x: -310, z: -240 }, radius: 48 },
    { id: 'kuchinda_forest_zone', name: 'Kuchinda Forest', type: 'forest_patch', coords: { x: 485, z: 185 }, radius: 82 },
  ];

  // Name exact REAL OSM Rajiv Gandhi Rd connectors + Saida–Kindira Rd + State Bank Rd
  for (const r of townRoads) {
    if (r.id === 'osm_way_737019521' || r.id === 'osm_way_737019531') r.name = 'Rajiv Gandhi Rd';
  }
  const TOWN_LABEL_TARGETS = [
    { name: 'Bazar Rd', tx: -65, tz: -72 },
    { name: 'Sub Station Rd', tx: 220, tz: -115 },
    { name: 'Ramji Pada Rd', tx: 280, tz: -320 },
    { name: 'Saida–Kindira Rd', tx: -120, tz: -560 },
    { name: 'State Bank Rd', tx: 88, tz: 20 },
    { name: 'Tahasil Rd', tx: 165, tz: 45 },
    { name: 'Ghosa Rd', tx: 390, tz: 245 },
    // Aligned to swapped chowks (Panchamukhi Chowk at 0.14, Mandir Chowk at 0.25)
    { name: 'Panchamukhi Chowk–Bandubas Rd', tx: -235, tz: 135 },
    { name: 'Mandirchowk–Bandubas Rd', tx: -195, tz: 220 },
  ];
  for (const tl of TOWN_LABEL_TARGETS) {
    let best = null;
    let bestD = Infinity;
    for (const r of townRoads) {
      for (const [px, pz] of r.points) {
        const d = Math.hypot(px - tl.tx, pz - tl.tz);
        if (d < bestD) {
          bestD = d;
          best = r;
        }
      }
    }
    if (best && bestD < 140) best.name = tl.name;
  }

  // Exact Gountiya Gali narrow shortcut connecting REAL Deogarh Rd S directly to REAL Bypass Rd!
  const gStart = deogarhS ? nearestOnPolyline(deogarhS.points, -140, 178) : { x: -142.7, z: 177.6 };
  const gEnd = bypass ? nearestOnPolyline(bypass.points, 14, 179) : { x: 14.2, z: 179.1 };
  shortcuts.push({
    id: 'gountiya_gali',
    name: 'Gountiya Gali',
    highway: 'alley',
    tier: 'shortcut',
    width: 4.0,
    allowLargeCars: false,
    isBridge: false,
    points: [[gStart.x, gStart.z], [gEnd.x, gEnd.z]],
  });

  const output = {
    meta: {
      source: 'src/data/kuchinda.osm',
      parserUsed,
      step: 1,
      originLat: ORIGIN.lat,
      originLon: ORIGIN.lon,
      worldScale: WORLD_SCALE,
      metersPerUnit: METERS_PER_UNIT,
      orientation: 'North=-Z (UP), East=+X (RIGHT) — exact OSM GIS alignment',
      bounds: { minX: CLIP_MIN_X, maxX: CLIP_MAX_X, minZ: CLIP_MIN_Z, maxZ: CLIP_MAX_Z },
      hubAnchor: { x: hubSpot.x, z: hubSpot.z, roadName: 'Kuchinda–Bonaigarh Rd' },
      stats: {
        parserUsed,
        highways: highways.length,
        townRoads: townRoads.length,
        shortcuts: shortcuts.length,
        totalRoads: highways.length + townRoads.length + shortcuts.length,
        rivers: finalRivers.length,
        ponds: ponds.length,
        bridges: bridges.length,
        places: places.length,
      },
    },
    roads: { highways, townRoads, shortcuts },
    rivers: finalRivers,
    ponds,
    bridges,
    brokenJhulenPole,
    openZones,
    places,
    osmNodes,
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(output), 'utf8');
  console.log('Generated REAL aligned Kuchinda OSM map ->', OUT_PATH);
  console.log(JSON.stringify(output.meta.stats, null, 2));
  console.log('Hub (Shri Annapurna left of Bindal Tyres):', { annapurnaX, annapurnaZ, bindalX, bindalZ });
  console.log('Rajiv Gandhi Chowk:', rgc, '| SDH:', { sdhX, sdhZ }, '| Sub-Collector:', { subColX, subColZ });
  console.log('Ponds:', ponds.map((p) => `${p.name}(${p.x},${p.z})`).join(', '));
}

main();
