import * as THREE from 'three';
import { createContactShadowTexture, createRubberRoughnessTexture } from '../game/textures.js';

/**
 * 16 Distinct High-Detail Procedural PBR Vehicles for "GTA: Kuchinda — Shri Annapurna Edition"
 * ZERO boxy/blocky low-poly look, ZERO external .glb downloads.
 * Uses smooth beveled ExtrudeGeometry profiles, MeshPhysicalMaterial (clearcoat),
 * tinted reflective glass, headlights/brake lights, mirrors, spinning/steering wheels,
 * grounded contact shadows, and dynamic flashing emergency lightbars.
 */

export const GARAGE_CATEGORIES = [
  { id: 'cars', label: 'Cars', ids: ['hatchback', 'sedan', 'coupe'] },
  { id: 'suvs', label: 'SUVs', ids: ['safari_suv', 'ev_coupe_suv', 'offroad_suv'] },
  { id: 'two_wheelers', label: '2-Wheelers', ids: ['dominar_bike', 'sport_bike', 'ev_scooter', 'family_scooter', 'cycle'] },
  { id: 'heavy_emergency', label: 'Heavy & Emergency', ids: ['bus', 'truck', 'ambulance', 'police_car', 'fire_truck'] },
];

export const VEHICLE_PROFILES = {
  // --- CARS (3) ---
  hatchback: {
    id: 'hatchback', name: 'Hatchback (Alto Style)', group: 'cars', category: 'car', isLarge: false, isEmergency: false,
    color: 0xd93829, accent: 0x1e293b, length: 3.55, width: 1.66, height: 1.46, wheelR: 0.34, wheelW: 0.24, wheelBase: 2.32, trackW: 1.42,
    hornFreq: 410,
    physics: { mass: 880, comY: -0.25, stiffness: 34, damping: 2.8, compression: 4.1, restLen: 0.38, maxEngineForce: 2900, brakeForce: 62, maxSteer: 0.54, frictionSlip: 3.1, maxSpeedKmh: 118, steerSpeed: 4.2 },
  },
  sedan: {
    id: 'sedan', name: 'Sedan (Swift Dzire Style)', group: 'cars', category: 'car', isLarge: false, isEmergency: false,
    color: 0xcbd5e1, accent: 0x334155, length: 4.15, width: 1.78, height: 1.46, wheelR: 0.36, wheelW: 0.25, wheelBase: 2.6, trackW: 1.52,
    hornFreq: 350,
    physics: { mass: 1080, comY: -0.28, stiffness: 36, damping: 3.0, compression: 4.2, restLen: 0.38, maxEngineForce: 3700, brakeForce: 76, maxSteer: 0.5, frictionSlip: 3.2, maxSpeedKmh: 142, steerSpeed: 3.9 },
  },
  coupe: {
    id: 'coupe', name: 'Sport Coupe', group: 'cars', category: 'car', isLarge: false, isEmergency: false,
    color: 0xf59e0b, accent: 0x0f172a, length: 4.25, width: 1.88, height: 1.28, wheelR: 0.37, wheelW: 0.28, wheelBase: 2.65, trackW: 1.6,
    hornFreq: 330,
    physics: { mass: 1220, comY: -0.35, stiffness: 44, damping: 3.5, compression: 4.6, restLen: 0.32, maxEngineForce: 5200, brakeForce: 96, maxSteer: 0.48, frictionSlip: 2.85, maxSpeedKmh: 178, steerSpeed: 4.4 },
  },

  // --- SUVs (3) ---
  safari_suv: {
    id: 'safari_suv', name: 'Tata Safari SUV', group: 'suvs', category: 'suv', isLarge: true, isEmergency: false,
    color: 0x1b3a6b, accent: 0x94a3b8, length: 4.65, width: 2.02, height: 1.84, wheelR: 0.44, wheelW: 0.3, wheelBase: 2.85, trackW: 1.72,
    hornFreq: 255,
    physics: { mass: 1850, comY: -0.4, stiffness: 40, damping: 3.4, compression: 4.4, restLen: 0.46, maxEngineForce: 6200, brakeForce: 115, maxSteer: 0.45, frictionSlip: 3.2, maxSpeedKmh: 152, steerSpeed: 3.4 },
  },
  ev_coupe_suv: {
    id: 'ev_coupe_suv', name: 'Mahindra XEV 9S', group: 'suvs', category: 'suv', isLarge: true, isEmergency: false,
    color: 0x8f3a2c, accent: 0x38bdf8, length: 4.72, width: 2.08, height: 1.68, wheelR: 0.43, wheelW: 0.3, wheelBase: 2.9, trackW: 1.78,
    hornFreq: 300,
    physics: { mass: 1920, comY: -0.46, stiffness: 45, damping: 3.6, compression: 4.6, restLen: 0.42, maxEngineForce: 7800, brakeForce: 130, maxSteer: 0.47, frictionSlip: 3.4, maxSpeedKmh: 172, steerSpeed: 3.8 },
  },
  offroad_suv: {
    id: 'offroad_suv', name: 'Offroad 4x4 SUV', group: 'suvs', category: 'suv', isLarge: true, isEmergency: false,
    color: 0x2f5233, accent: 0x18181b, length: 4.35, width: 1.98, height: 1.92, wheelR: 0.48, wheelW: 0.34, wheelBase: 2.65, trackW: 1.72,
    hornFreq: 240,
    physics: { mass: 1780, comY: -0.38, stiffness: 36, damping: 3.0, compression: 4.0, restLen: 0.54, maxEngineForce: 6800, brakeForce: 108, maxSteer: 0.48, frictionSlip: 3.55, maxSpeedKmh: 136, steerSpeed: 3.5 },
  },

  // --- MOTORCYCLES (2) ---
  dominar_bike: {
    id: 'dominar_bike', name: 'Bajaj Dominar 400', group: 'two_wheelers', category: 'bike', isLarge: false, isEmergency: false,
    color: 0x15803d, accent: 0x111827, length: 2.25, width: 0.88, height: 1.24, wheelR: 0.34, wheelW: 0.14, wheelBase: 1.48, trackW: 0.65,
    hornFreq: 470, leanFactor: 0.48,
    physics: { mass: 360, comY: -0.48, stiffness: 42, damping: 3.5, compression: 4.4, restLen: 0.36, maxEngineForce: 2200, brakeForce: 48, maxSteer: 0.58, frictionSlip: 3.6, maxSpeedKmh: 158, steerSpeed: 5.2 },
  },
  sport_bike: {
    id: 'sport_bike', name: 'Faired Sport Bike', group: 'two_wheelers', category: 'bike', isLarge: false, isEmergency: false,
    color: 0xe11d48, accent: 0x0f172a, length: 2.2, width: 0.82, height: 1.18, wheelR: 0.33, wheelW: 0.14, wheelBase: 1.44, trackW: 0.64,
    hornFreq: 510, leanFactor: 0.54,
    physics: { mass: 330, comY: -0.48, stiffness: 46, damping: 3.8, compression: 4.6, restLen: 0.34, maxEngineForce: 2450, brakeForce: 52, maxSteer: 0.58, frictionSlip: 3.5, maxSpeedKmh: 185, steerSpeed: 5.4 },
  },

  // --- SCOOTIES (2) ---
  ev_scooter: {
    id: 'ev_scooter', name: 'EV Scooter (Ather Style)', group: 'two_wheelers', category: 'scooter', isLarge: false, isEmergency: false,
    color: 0x38bdf8, accent: 0x0f172a, length: 1.92, width: 0.78, height: 1.16, wheelR: 0.27, wheelW: 0.12, wheelBase: 1.32, trackW: 0.6,
    hornFreq: 560, leanFactor: 0.38,
    physics: { mass: 260, comY: -0.44, stiffness: 36, damping: 3.2, compression: 4.2, restLen: 0.32, maxEngineForce: 1650, brakeForce: 36, maxSteer: 0.6, frictionSlip: 3.6, maxSpeedKmh: 102, steerSpeed: 5.4 },
  },
  family_scooter: {
    id: 'family_scooter', name: 'Activa (Annapurna Delivery)', group: 'two_wheelers', category: 'scooter', isLarge: false, isEmergency: false,
    color: 0x64748b, accent: 0xf97316, length: 1.95, width: 0.8, height: 1.18, wheelR: 0.26, wheelW: 0.12, wheelBase: 1.3, trackW: 0.6,
    hornFreq: 520, leanFactor: 0.36, hasDeliveryBox: true,
    physics: { mass: 275, comY: -0.44, stiffness: 34, damping: 3.1, compression: 4.0, restLen: 0.32, maxEngineForce: 1450, brakeForce: 34, maxSteer: 0.6, frictionSlip: 3.6, maxSpeedKmh: 92, steerSpeed: 5.4 },
  },

  // --- CYCLE (1) ---
  cycle: {
    id: 'cycle', name: 'Indian Roadster Cycle', group: 'two_wheelers', category: 'cycle', isLarge: false, isEmergency: false,
    color: 0x1e293b, accent: 0xd97706, length: 1.82, width: 0.56, height: 1.12, wheelR: 0.35, wheelW: 0.06, wheelBase: 1.18, trackW: 0.52,
    hornFreq: 1380, leanFactor: 0.45,
    physics: { mass: 120, comY: -0.42, stiffness: 30, damping: 2.8, compression: 4.0, restLen: 0.34, maxEngineForce: 540, brakeForce: 22, maxSteer: 0.65, frictionSlip: 3.8, maxSpeedKmh: 42, steerSpeed: 6.0 },
  },

  // --- HEAVY COMMERCIAL (2) ---
  bus: {
    id: 'bus', name: 'Kuchinda Passenger Bus', group: 'heavy_emergency', category: 'heavy', isLarge: true, isEmergency: false,
    color: 0xea580c, accent: 0xfef3c7, length: 9.2, width: 2.55, height: 3.15, wheelR: 0.54, wheelW: 0.38, wheelBase: 5.4, trackW: 2.15,
    hornFreq: 175, twinRear: true,
    physics: { mass: 6800, comY: -0.95, stiffness: 38, damping: 4.2, compression: 4.8, restLen: 0.52, maxEngineForce: 16500, brakeForce: 320, maxSteer: 0.34, frictionSlip: 3.0, maxSpeedKmh: 92, steerSpeed: 2.1 },
  },
  truck: {
    id: 'truck', name: 'NH 49 Cargo Truck', group: 'heavy_emergency', category: 'heavy', isLarge: true, isEmergency: false,
    color: 0x0284c7, accent: 0xfacc15, length: 7.8, width: 2.48, height: 3.25, wheelR: 0.54, wheelW: 0.4, wheelBase: 4.7, trackW: 2.1,
    hornFreq: 155, twinRear: true,
    physics: { mass: 7600, comY: -1.0, stiffness: 40, damping: 4.4, compression: 5.0, restLen: 0.54, maxEngineForce: 18500, brakeForce: 300, maxSteer: 0.36, frictionSlip: 2.9, maxSpeedKmh: 88, steerSpeed: 2.2 },
  },

  // --- EMERGENCY (3) ---
  ambulance: {
    id: 'ambulance', name: 'SDH Kuchinda Ambulance', group: 'heavy_emergency', category: 'emergency', isLarge: true, isEmergency: true,
    color: 0xf8fafc, accent: 0xdc2626, length: 5.35, width: 2.12, height: 2.38, wheelR: 0.42, wheelW: 0.28, wheelBase: 3.25, trackW: 1.8,
    hornFreq: 320, sirenType: 'ambulance',
    physics: { mass: 2350, comY: -0.62, stiffness: 42, damping: 3.6, compression: 4.6, restLen: 0.44, maxEngineForce: 8200, brakeForce: 160, maxSteer: 0.44, frictionSlip: 3.3, maxSpeedKmh: 146, steerSpeed: 3.4 },
  },
  police_car: {
    id: 'police_car', name: 'Odisha Police Patrol SUV', group: 'heavy_emergency', category: 'emergency', isLarge: true, isEmergency: true,
    color: 0xf8fafc, accent: 0x1d4ed8, length: 4.65, width: 2.02, height: 1.88, wheelR: 0.44, wheelW: 0.3, wheelBase: 2.85, trackW: 1.72,
    hornFreq: 290, sirenType: 'police',
    physics: { mass: 1820, comY: -0.45, stiffness: 46, damping: 3.8, compression: 4.8, restLen: 0.44, maxEngineForce: 7600, brakeForce: 145, maxSteer: 0.49, frictionSlip: 3.4, maxSpeedKmh: 168, steerSpeed: 4.0 },
  },
  fire_truck: {
    id: 'fire_truck', name: 'Kuchinda Fire Tender', group: 'heavy_emergency', category: 'emergency', isLarge: true, isEmergency: true,
    color: 0xdc2626, accent: 0xf8fafc, length: 7.4, width: 2.46, height: 3.05, wheelR: 0.52, wheelW: 0.38, wheelBase: 4.45, trackW: 2.08,
    hornFreq: 165, sirenType: 'fire', twinRear: true,
    physics: { mass: 6400, comY: -0.92, stiffness: 42, damping: 4.2, compression: 4.9, restLen: 0.52, maxEngineForce: 17500, brakeForce: 310, maxSteer: 0.37, frictionSlip: 3.1, maxSpeedKmh: 112, steerSpeed: 2.5 },
  },
};

export const ALL_VEHICLE_IDS = Object.keys(VEHICLE_PROFILES);

// --- Shared Geometries & PBR Materials (mobile/iPhone friendly!) ---
let shadowTex = null;
let rubberRoughTex = null;
const matCache = new Map();
const geoCache = new Map();

function getGeo(key, creator) {
  if (!geoCache.has(key)) {
    const g = creator();
    g.userData = g.userData || {};
    g.userData.shared = true;
    geoCache.set(key, g);
  }
  return geoCache.get(key);
}

function markSharedMat(mat) {
  mat.userData = mat.userData || {};
  mat.userData.shared = true;
  return mat;
}

function getPaintMat(color, metalness = 0.62, roughness = 0.2) {
  const key = `paint_${color}_${metalness}_${roughness}`;
  if (!matCache.has(key)) {
    matCache.set(key, markSharedMat(new THREE.MeshPhysicalMaterial({
      color, metalness, roughness, clearcoat: 1.0, clearcoatRoughness: 0.06, reflectivity: 0.95, envMapIntensity: 1.48,
    })));
  }
  return matCache.get(key);
}

function getGlassMat() {
  if (!matCache.has('glass')) {
    matCache.set('glass', markSharedMat(new THREE.MeshPhysicalMaterial({
      color: 0x0b1724, metalness: 0.9, roughness: 0.05, reflectivity: 1.0, clearcoat: 1.0, envMapIntensity: 1.5,
    })));
  }
  return matCache.get('glass');
}

function getRubberMat() {
  if (!matCache.has('rubber')) {
    if (!rubberRoughTex) rubberRoughTex = createRubberRoughnessTexture();
    matCache.set('rubber', markSharedMat(new THREE.MeshStandardMaterial({
      color: 0x15161a, roughness: 0.94, roughnessMap: rubberRoughTex, metalness: 0.04,
    })));
  }
  return matCache.get('rubber');
}

function getAlloyMat() {
  if (!matCache.has('alloy')) {
    matCache.set('alloy', markSharedMat(new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.25, metalness: 0.88 })));
  }
  return matCache.get('alloy');
}

function getTrimMat() {
  if (!matCache.has('trim')) {
    matCache.set('trim', markSharedMat(new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.72, metalness: 0.2 })));
  }
  return matCache.get('trim');
}

function getChromeMat() {
  if (!matCache.has('chrome')) {
    matCache.set('chrome', markSharedMat(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.14, metalness: 0.95 })));
  }
  return matCache.get('chrome');
}

function getHeadlightMat() {
  if (!matCache.has('headlight')) {
    matCache.set('headlight', markSharedMat(new THREE.MeshStandardMaterial({ color: 0xfffbeb, emissive: 0xffe8a3, emissiveIntensity: 1.15, roughness: 0.15 })));
  }
  return matCache.get('headlight');
}

let glowSpriteTex = null;
function getGlowSpriteTexture() {
  if (glowSpriteTex) return glowSpriteTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  glowSpriteTex = new THREE.CanvasTexture(c);
  return glowSpriteTex;
}

export function disposeVehicleInstance(vehicleObj) {
  if (!vehicleObj?.root) return;
  vehicleObj.root.traverse((obj) => {
    if (obj.geometry && !obj.geometry.userData?.shared) {
      obj.geometry.dispose();
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && !m.userData?.shared) {
          if (m.map && m.map !== shadowTex && m.map !== glowSpriteTex) m.map.dispose();
          m.dispose();
        }
      }
    }
  });
}

function makePlateTexture(text, bg = '#f8fafc', fg = '#0f172a', badge = '#1d4ed8') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = badge;
  ctx.fillRect(0, 0, 28, 64);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 5;
  ctx.strokeRect(2, 2, 252, 60);
  ctx.fillStyle = '#fff';
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('IND', 14, 42);
  ctx.fillStyle = fg;
  ctx.font = '800 28px ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 142, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeDecalTexture(text, sub = '', bg = '#dc2626', fg = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = fg;
  ctx.font = '800 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, sub ? 24 : 33);
  if (sub) {
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText(sub, 128, 48);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Smooth beveled profile extruded along X so +Z is forward and +Y is up.
function buildBeveledBody(pointsZY, width, bevelSize = 0.08, bevelThickness = 0.08) {
  const s = new THREE.Shape();
  s.moveTo(-pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i += 1) s.lineTo(-pointsZY[i][0], pointsZY[i][1]);
  s.closePath();
  const depth = Math.max(0.16, width - bevelThickness * 2);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness, bevelSize, bevelSegments: 2, curveSegments: 5 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

function addContactShadow(group, w, l) {
  if (!shadowTex) shadowTex = createContactShadowTexture();
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w * 1.44, l * 1.24),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.82 })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.04;
  group.add(m);
}

function buildWheelMesh(radius, width, spoked = false, twin = false) {
  const steerPivot = new THREE.Group();
  const spinGroup = new THREE.Group();
  steerPivot.add(spinGroup);

  const offsets = twin ? [-width * 0.28, width * 0.28] : [0];
  const eachW = twin ? width * 0.44 : width;

  for (const ox of offsets) {
    if (spoked) {
      const tyre = new THREE.Mesh(
        getGeo(`st_${radius}`, () => new THREE.TorusGeometry(radius - 0.03, 0.035, 10, 24)),
        getRubberMat()
      );
      tyre.rotation.y = Math.PI / 2;
      tyre.position.x = ox;
      const rim = new THREE.Mesh(
        getGeo(`sr_${radius}`, () => new THREE.TorusGeometry(radius - 0.065, 0.015, 8, 24)),
        getChromeMat()
      );
      rim.rotation.y = Math.PI / 2;
      rim.position.x = ox;
      spinGroup.add(tyre, rim);
      for (let i = 0; i < 6; i += 1) {
        const spoke = new THREE.Mesh(getGeo(`sp_${radius}`, () => new THREE.CylinderGeometry(0.008, 0.008, radius * 1.78, 4)), getChromeMat());
        spoke.rotation.x = (i / 6) * Math.PI;
        spoke.position.x = ox;
        spinGroup.add(spoke);
      }
    } else {
      const tyre = new THREE.Mesh(
        getGeo(`wt_${radius}_${eachW.toFixed(2)}`, () => new THREE.CylinderGeometry(radius, radius, eachW, 20)),
        getRubberMat()
      );
      tyre.rotation.z = Math.PI / 2;
      tyre.position.x = ox;
      tyre.castShadow = true;
      const rim = new THREE.Mesh(
        getGeo(`wr_${radius}_${eachW.toFixed(2)}`, () => new THREE.CylinderGeometry(radius * 0.6, radius * 0.6, eachW + 0.02, 14)),
        getAlloyMat()
      );
      rim.rotation.z = Math.PI / 2;
      rim.position.x = ox;
      const hub = new THREE.Mesh(
        getGeo(`wh_${radius}`, () => new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, eachW + 0.04, 10)),
        getTrimMat()
      );
      hub.rotation.z = Math.PI / 2;
      hub.position.x = ox;
      spinGroup.add(tyre, rim, hub);
    }
  }
  return { steerPivot, spinGroup };
}

function addLightsAndMirrors(body, w, l, frontY, rearY, mirrorX, mirrorY, mirrorZ, zPad = 0.09) {
  const hlMat = getHeadlightMat();
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xb91c1c, emissiveIntensity: 0.9, roughness: 0.18 });
  const frontZ = l / 2 + zPad;
  const rearZ = -l / 2 - zPad;
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.46, w * 0.22), 0.18, 0.1), hlMat);
    hl.position.set(side * (w * 0.34), frontY, frontZ);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.48, w * 0.24), 0.17, 0.1), tailMat);
    tl.position.set(side * (w * 0.34), rearY, rearZ);
    // Indicator amber strip
    const ind = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.11), new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.4 }));
    ind.position.set(side * (w * 0.46), rearY, rearZ);
    body.add(hl, tl, ind);

    if (mirrorX != null) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.14), getTrimMat());
      m.position.set(side * mirrorX, mirrorY, mirrorZ);
      body.add(m);
    }
  }
  // Grounded rear bumper bar
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.2, 0.14), getTrimMat());
  bumper.position.set(0, Math.max(0.42, rearY - 0.36), rearZ - 0.02);
  body.add(bumper);
  // Crisp LED headlight cones + brightening brake-light glow sprites!
  const spTex = getGlowSpriteTexture();
  const brakeSprites = [];
  const coneMat = new THREE.MeshBasicMaterial({ color: 0xfff8d6, transparent: true, opacity: 0.11, depthWrite: false, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.95, 3.6, 10, 1, true), coneMat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(side * (w * 0.32), frontY - 0.12, frontZ + 1.85);
    body.add(cone);
    const bSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: spTex, color: 0xff2222, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    bSp.scale.set(0.85, 0.85, 1);
    bSp.position.set(side * (w * 0.34), rearY, rearZ - 0.14);
    body.add(bSp);
    brakeSprites.push(bSp);
  }
  tailMat.userData.brakeSprites = brakeSprites;
  return tailMat;
}

function addEmergencyLightbar(body, y, z, width, mode = 'police') {
  const base = new THREE.Mesh(new THREE.BoxGeometry(width, 0.1, 0.32), getTrimMat());
  base.position.set(0, y, z);
  const leftColor = 0xef4444;
  const rightColor = mode === 'fire' ? 0xf59e0b : 0x3b82f6;
  const matL = new THREE.MeshStandardMaterial({ color: leftColor, emissive: leftColor, emissiveIntensity: 0.6, roughness: 0.15 });
  const matR = new THREE.MeshStandardMaterial({ color: rightColor, emissive: rightColor, emissiveIntensity: 0.6, roughness: 0.15 });
  const podL = new THREE.Mesh(new THREE.BoxGeometry(width * 0.42, 0.18, 0.26), matL);
  podL.position.set(-width * 0.24, y + 0.11, z);
  const podR = new THREE.Mesh(new THREE.BoxGeometry(width * 0.42, 0.18, 0.26), matR);
  podR.position.set(width * 0.24, y + 0.11, z);
  // Zero-bloom lightweight additive glow sprites (fast on 60 FPS & Mobile!)
  const spTex = getGlowSpriteTexture();
  const spriteL = new THREE.Sprite(new THREE.SpriteMaterial({ map: spTex, color: leftColor, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  spriteL.scale.set(1.35, 1.35, 1);
  spriteL.position.set(-width * 0.24, y + 0.16, z);
  const spriteR = new THREE.Sprite(new THREE.SpriteMaterial({ map: spTex, color: rightColor, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  spriteR.scale.set(1.35, 1.35, 1);
  spriteR.position.set(width * 0.24, y + 0.16, z);
  const glowL = new THREE.PointLight(leftColor, 0, 16, 1.6);
  glowL.position.set(-width * 0.3, y + 0.55, z);
  const glowR = new THREE.PointLight(rightColor, 0, 16, 1.6);
  glowR.position.set(width * 0.3, y + 0.55, z);
  body.add(base, podL, podR, spriteL, spriteR, glowL, glowR);
  return { matL, matR, spriteL, spriteR, glowL, glowR, leftColor, rightColor };
}

function buildPlate(text, w, y, z, flip = false) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.14), new THREE.MeshBasicMaterial({ map: makePlateTexture(text) }));
  m.position.set(0, y, z);
  if (flip) m.rotation.y = Math.PI;
  return m;
}

function createRiderOrDriver(kind = 'bike', outfitColor = 0x1e3a8a) {
  const grp = new THREE.Group();
  const torsoKey = `r_t_${outfitColor}`;
  if (!matCache.has(torsoKey)) matCache.set(torsoKey, markSharedMat(new THREE.MeshStandardMaterial({ color: outfitColor, roughness: 0.72 })));
  const torsoMat = matCache.get(torsoKey);
  if (!matCache.has('r_skin')) matCache.set('r_skin', markSharedMat(new THREE.MeshStandardMaterial({ color: 0xb67b56, roughness: 0.78 })));
  const skinMat = matCache.get('r_skin');
  const helmKey = kind === 'cycle' ? 'r_hc' : 'r_hb';
  if (!matCache.has(helmKey)) matCache.set(helmKey, markSharedMat(new THREE.MeshStandardMaterial({ color: kind === 'cycle' ? 0xf59e0b : 0xf8fafc, roughness: 0.25, metalness: 0.35 })));
  const helmMat = matCache.get(helmKey);
  const visorMat = getGlassMat();
  const limbMat = getTrimMat();

  const torso = new THREE.Mesh(getGeo('r_torso', () => new THREE.CylinderGeometry(0.18, 0.2, 0.56, 8)), torsoMat);
  torso.position.y = 0.28;
  const head = new THREE.Mesh(
    getGeo(kind === 'car' ? 'r_head_c' : 'r_head_b', () => new THREE.SphereGeometry(kind === 'car' ? 0.14 : 0.145, 10, 8)),
    skinMat
  );
  head.position.y = 0.68;
  grp.add(torso, head);

  if (kind === 'bike' || kind === 'scooter' || kind === 'cycle') {
    const helmetGrp = new THREE.Group();
    const shell = new THREE.Mesh(
      getGeo(kind === 'cycle' ? 'r_hc_geo' : 'r_hb_geo', () => new THREE.SphereGeometry(kind === 'cycle' ? 0.165 : 0.18, 10, 8)),
      helmMat
    );
    shell.position.y = 0.70;
    helmetGrp.add(shell);
    if (kind !== 'cycle') {
      const visor = new THREE.Mesh(getGeo('r_visor', () => new THREE.BoxGeometry(0.22, 0.08, 0.12)), visorMat);
      visor.position.set(0, 0.69, 0.13);
      helmetGrp.add(visor);
    }
    grp.add(helmetGrp);
    grp.userData.helmetGrp = helmetGrp;
  }
  if (kind !== 'car') {
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(getGeo('r_arm', () => new THREE.CylinderGeometry(0.045, 0.04, 0.42, 6)), torsoMat);
      arm.rotation.x = Math.PI / 2 - 0.35;
      arm.position.set(side * 0.19, 0.44, 0.2);
      const leg = new THREE.Mesh(getGeo('r_leg', () => new THREE.CylinderGeometry(0.06, 0.05, 0.44, 6)), limbMat);
      leg.rotation.x = -0.35;
      leg.position.set(side * 0.14, -0.04, 0.12);
      grp.add(arm, leg);
    }
  }
  return grp;
}

export function createVehicleMesh(vehicleId) {
  const spec = VEHICLE_PROFILES[vehicleId] || VEHICLE_PROFILES.sedan;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  addContactShadow(root, spec.width, spec.length);

  const wheels = []; // { steerPivot, spinGroup, isFront }
  const paint = getPaintMat(spec.color);
  const accent = getPaintMat(spec.accent, 0.5, 0.28);
  const glass = getGlassMat();
  const trim = getTrimMat();
  const chrome = getChromeMat();

  let tailMat = null;
  let emergencyBar = null;
  let riderMesh = null;

  // --- TWO-WHEELERS & CYCLE ---
  if (spec.category === 'bike' || spec.category === 'scooter' || spec.category === 'cycle') {
    const fz = spec.wheelBase / 2;
    const rz = -spec.wheelBase / 2;
    const spoked = spec.category === 'cycle';
    const fw = buildWheelMesh(spec.wheelR, spec.wheelW, spoked);
    fw.steerPivot.position.set(0, spec.wheelR, fz);
    const rw = buildWheelMesh(spec.wheelR, spec.wheelW, spoked);
    rw.steerPivot.position.set(0, spec.wheelR, rz);
    root.add(fw.steerPivot, rw.steerPivot);
    wheels.push({ ...fw, isFront: true }, { ...rw, isFront: false });

    if (spec.category === 'cycle') {
      // Classic Indian Roadster bicycle frame, basket, handlebar, saddle & pedals
      const tube = (a, b, r = 0.022, mat = paint) => {
        const va = new THREE.Vector3(...a);
        const vb = new THREE.Vector3(...b);
        const len = va.distanceTo(vb);
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
        cyl.position.copy(va).add(vb).multiplyScalar(0.5);
        cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
        body.add(cyl);
      };
      tube([0, 0.35, rz], [0, 0.35, -0.05]);
      tube([0, 0.35, rz], [0, 0.78, -0.18]);
      tube([0, 0.35, -0.05], [0, 0.85, -0.2]);
      tube([0, 0.35, -0.05], [0, 0.86, fz - 0.12]);
      tube([0, 0.78, -0.18], [0, 0.86, fz - 0.12]);
      tube([0, 0.35, fz], [0, 0.96, fz - 0.14], 0.02, chrome);
      const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 8), chrome);
      handlebar.rotation.z = Math.PI / 2;
      handlebar.position.set(0, 1.0, fz - 0.15);
      const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.28), trim);
      saddle.position.set(0, 0.88, -0.2);
      const basket = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.24), new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.8 }));
      basket.position.set(0, 0.82, fz + 0.06);
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), chrome);
      bell.position.set(0.16, 1.04, fz - 0.14);
      const pedalBar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.05), trim);
      pedalBar.position.set(0, 0.35, -0.05);
      body.add(handlebar, saddle, basket, bell, pedalBar);
      riderMesh = createRiderOrDriver('cycle', 0x0284c7);
      riderMesh.position.set(0, 0.9, -0.2);
      riderMesh.rotation.x = 0.24;
      body.add(riderMesh);
    } else if (spec.category === 'scooter') {
      const floor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.85), trim);
      floor.position.set(0, 0.32, 0.04);
      const apron = new THREE.Mesh(buildBeveledBody([[-0.18, 0.3], [0.22, 0.34], [0.4, 0.88], [0.22, 1.0], [0.05, 0.94]], 0.48, 0.06, 0.06), paint);
      apron.position.z = fz - 0.3;
      const rearBody = new THREE.Mesh(buildBeveledBody([[-0.56, 0.36], [0.1, 0.36], [0.16, 0.72], [-0.46, 0.74]], 0.5, 0.06, 0.06), paint);
      rearBody.position.z = -0.32;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.72), trim);
      seat.position.set(0, 0.78, -0.32);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.66, 10), chrome);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(0, 1.02, fz - 0.16);
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), getHeadlightMat());
      hl.position.set(0, 0.92, fz + 0.02);
      tailMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.7 });
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.06), tailMat);
      tl.position.set(0, 0.72, -0.9);
      body.add(floor, apron, rearBody, seat, bar, hl, tl);
      if (spec.hasDeliveryBox) {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.48, 0.52), getPaintMat(0xf97316, 0.25, 0.35));
        box.position.set(0, 1.05, -0.78);
        const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.16), new THREE.MeshBasicMaterial({ map: makeDecalTexture('ANNAPURNA', 'HOT DELIVERY', '#7c2d12', '#fef3c7') }));
        logo.position.set(0, 1.06, -1.05);
        logo.rotation.y = Math.PI;
        body.add(box, logo);
      }
      riderMesh = createRiderOrDriver('scooter', spec.hasDeliveryBox ? 0xf97316 : 0x0284c7);
      riderMesh.position.set(0, 0.84, -0.2);
      riderMesh.rotation.x = 0.12;
      body.add(riderMesh);
    } else {
      // Motorcycle (Dominar / Faired Sport Bike)
      const isSport = spec.id === 'sport_bike';
      const tankProfile = isSport
        ? [[-0.5, 0.5], [0.55, 0.5], [0.76, 0.92], [0.22, 1.02], [-0.2, 0.88], [-0.62, 0.82]]
        : [[-0.48, 0.5], [0.5, 0.52], [0.58, 0.86], [0.25, 1.0], [-0.22, 0.84], [-0.64, 0.86]];
      const chassis = new THREE.Mesh(buildBeveledBody(tankProfile, isSport ? 0.48 : 0.44, 0.06, 0.06), paint);
      const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.48), accent);
      engineBlock.position.set(0, 0.45, 0.02);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.68), trim);
      seat.position.set(0, 0.82, -0.34);
      const forkL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.78, 8), chrome);
      forkL.position.set(-0.11, 0.65, fz - 0.14);
      forkL.rotation.x = -0.3;
      const forkR = forkL.clone();
      forkR.position.x = 0.11;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.68, 8), trim);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(0, 1.04, fz - 0.24);
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.68, 10), chrome);
      exhaust.rotation.x = Math.PI / 2 - 0.18;
      exhaust.position.set(0.24, 0.42, -0.45);
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.12), getHeadlightMat());
      hl.position.set(0, 0.9, fz - 0.04);
      tailMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.7 });
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.06), tailMat);
      tl.position.set(0, 0.84, -0.82);
      body.add(chassis, engineBlock, seat, forkL, forkR, bar, exhaust, hl, tl);
      if (isSport) {
        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.06), glass);
        visor.position.set(0, 1.08, fz - 0.12);
        visor.rotation.x = -0.58;
        body.add(visor);
      }
      riderMesh = createRiderOrDriver('bike', isSport ? 0x1e293b : 0x15803d);
      riderMesh.position.set(0, 0.86, -0.28);
      riderMesh.rotation.x = isSport ? 0.42 : 0.22;
      body.add(riderMesh);
    }
    return { root, body, wheels, tailMat, emergencyBar, riderMesh, spec };
  }

  // --- 4-WHEEL VEHICLES (Cars, SUVs, Heavy Commercial, Emergency) ---
  const fz = spec.wheelBase / 2;
  const rz = -spec.wheelBase / 2;
  const tx = spec.trackW / 2;
  for (const [x, z, isFront] of [[-tx, fz, true], [tx, fz, true], [-tx, rz, false], [tx, rz, false]]) {
    const wh = buildWheelMesh(spec.wheelR, spec.wheelW, false, Boolean(spec.twinRear && !isFront));
    wh.steerPivot.position.set(x, spec.wheelR, z);
    root.add(wh.steerPivot);
    wheels.push({ ...wh, isFront });
  }

  const hl = spec.length / 2;
  if (spec.category === 'car') {
    const profile =
      spec.id === 'hatchback'
        ? [[-hl, 0.36], [hl, 0.36], [hl, 0.76], [hl * 0.56, 0.88], [hl * 0.16, 1.44], [-hl * 0.72, 1.44], [-hl * 0.96, 0.94], [-hl, 0.58]]
        : spec.id === 'coupe'
          ? [[-hl, 0.32], [hl, 0.32], [hl, 0.7], [hl * 0.42, 0.82], [-hl * 0.08, 1.26], [-hl * 0.6, 1.22], [-hl * 0.96, 0.8], [-hl, 0.52]]
          : [[-hl, 0.36], [hl, 0.36], [hl, 0.78], [hl * 0.52, 0.9], [hl * 0.1, 1.44], [-hl * 0.48, 1.42], [-hl * 0.74, 0.94], [-hl, 0.84]];
    const shell = new THREE.Mesh(buildBeveledBody(profile, spec.width, 0.08, 0.09), paint);
    shell.castShadow = true;
    shell.receiveShadow = true;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.88, 0.46, spec.length * (spec.id === 'hatchback' ? 0.52 : 0.42)), glass);
    cabin.position.set(0, spec.id === 'coupe' ? 1.0 : 1.14, spec.id === 'coupe' ? -0.18 : -0.15);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.52, 0.24, 0.08), trim);
    grille.position.set(0, 0.56, hl + 0.1);
    const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(spec.width * 0.68, 0.34), glass);
    rearGlass.position.set(0, spec.id === 'coupe' ? 1.02 : 1.15, -hl - 0.1);
    rearGlass.rotation.y = Math.PI;
    body.add(shell, cabin, grille, rearGlass, buildPlate('OD-15 A 2409', spec.width, 0.52, -hl - 0.13, true));
    tailMat = addLightsAndMirrors(body, spec.width, spec.length, 0.68, 0.74, spec.width * 0.54, 0.96, hl * 0.32, 0.09);
    if (spec.id === 'coupe') {
      const spoiler = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.86, 0.08, 0.28), accent);
      spoiler.position.set(0, 0.94, -hl + 0.16);
      body.add(spoiler);
    }
  } else if (spec.category === 'suv' || spec.id === 'police_car') {
    const profile =
      spec.id === 'ev_coupe_suv'
        ? [[-hl, 0.44], [hl, 0.44], [hl, 0.96], [hl * 0.52, 1.08], [hl * 0.12, 1.66], [-hl * 0.46, 1.62], [-hl * 0.95, 1.14], [-hl, 0.7]]
        : [[-hl, 0.46], [hl, 0.46], [hl, 1.02], [hl * 0.56, 1.14], [hl * 0.24, 1.82], [-hl * 0.88, 1.8], [-hl, 1.15]];
    const shell = new THREE.Mesh(buildBeveledBody(profile, spec.width, 0.09, 0.1), paint);
    shell.castShadow = true;
    shell.receiveShadow = true;
    const glassBand = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.92, 0.48, spec.length * 0.56), glass);
    glassBand.position.set(0, spec.id === 'ev_coupe_suv' ? 1.32 : 1.46, -0.18);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.6, 0.34, 0.08), trim);
    grille.position.set(0, 0.76, hl + 0.11);
    const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(spec.width * 0.74, 0.42), glass);
    rearGlass.position.set(0, spec.id === 'ev_coupe_suv' ? 1.32 : 1.46, -hl - 0.11);
    rearGlass.rotation.y = Math.PI;
    body.add(shell, glassBand, grille, rearGlass, buildPlate('OD-15 B 7682', spec.width, 0.64, -hl - 0.14, true));
    tailMat = addLightsAndMirrors(body, spec.width, spec.length, 0.88, 0.94, spec.width * 0.55, 1.18, hl * 0.34, 0.1);

    if (spec.id === 'safari_suv' || spec.id === 'offroad_suv') {
      const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 16), getRubberMat());
      spare.rotation.x = Math.PI / 2;
      spare.position.set(0, 1.05, -hl - 0.1);
      body.add(spare);
      for (const sx of [-0.66, 0.66]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, spec.length * 0.52), accent);
        rail.position.set(sx, 1.88, -0.35);
        body.add(rail);
      }
    }
    if (spec.id === 'offroad_suv' || spec.id === 'police_car') {
      const bullBar = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.82, 0.42, 0.2), trim);
      bullBar.position.set(0, 0.7, hl + 0.08);
      body.add(bullBar);
    }
    if (spec.id === 'ev_coupe_suv') {
      const drl = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.86, 0.08, 0.1), new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0x38bdf8, emissiveIntensity: 1.4 }));
      drl.position.set(0, 0.95, hl + 0.01);
      body.add(drl);
    }
    if (spec.id === 'police_car') {
      for (const side of [-1, 1]) {
        const stripe = new THREE.Mesh(new THREE.PlaneGeometry(spec.length * 0.7, 0.24), new THREE.MeshBasicMaterial({ map: makeDecalTexture('ODISHA POLICE', 'KUCHINDA', '#1d4ed8', '#ffffff') }));
        stripe.position.set(side * (spec.width / 2 + 0.015), 0.92, -0.1);
        stripe.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        body.add(stripe);
      }
      emergencyBar = addEmergencyLightbar(body, 1.88, 0.25, 1.24, 'police');
    }
  } else if (spec.id === 'ambulance') {
    const profile = [[-hl, 0.42], [hl, 0.42], [hl, 1.15], [hl * 0.78, 1.45], [hl * 0.56, 2.32], [-hl, 2.32]];
    const shell = new THREE.Mesh(buildBeveledBody(profile, spec.width, 0.1, 0.1), paint);
    shell.castShadow = true;
    const wind = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.86, 0.68, 0.12), glass);
    wind.position.set(0, 1.72, hl * 0.68 + 0.11);
    wind.rotation.x = -0.34;
    const rearZ = -hl - 0.11;
    const rearSplit = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.72, 0.05), trim);
    rearSplit.position.set(0, 1.34, rearZ);
    const rearStripe = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.96, 0.24, 0.05), new THREE.MeshBasicMaterial({ color: 0xdc2626 }));
    rearStripe.position.set(0, 1.24, rearZ - 0.005);
    const rearHeader = new THREE.Mesh(
      new THREE.PlaneGeometry(1.76, 0.32),
      new THREE.MeshBasicMaterial({ map: makeDecalTexture('AMBULANCE', '108 • SDH KUCHINDA', '#dc2626', '#ffffff') })
    );
    rearHeader.position.set(0, 2.08, rearZ - 0.01);
    rearHeader.rotation.y = Math.PI;
    for (const rx of [-0.46, 0.46]) {
      const rw = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.48), glass);
      rw.position.set(rx, 1.66, rearZ - 0.01);
      rw.rotation.y = Math.PI;
      body.add(rw);
    }
    const rCross1 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.04), new THREE.MeshBasicMaterial({ color: 0xdc2626 }));
    const rCross2 = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.36, 0.04), new THREE.MeshBasicMaterial({ color: 0xdc2626 }));
    rCross1.position.set(0, 1.0, rearZ - 0.02);
    rCross2.position.set(0, 1.0, rearZ - 0.02);
    for (const side of [-1, 1]) {
      const band = new THREE.Mesh(new THREE.PlaneGeometry(spec.length * 0.62, 0.3), new THREE.MeshBasicMaterial({ map: makeDecalTexture('AMBULANCE', '108 • SDH KUCHINDA', '#dc2626', '#ffffff') }));
      band.position.set(side * (spec.width / 2 + 0.02), 1.35, -0.45);
      band.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      body.add(band);
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.52, 0.16), new THREE.MeshBasicMaterial({ color: 0xdc2626 }));
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.52), new THREE.MeshBasicMaterial({ color: 0xdc2626 }));
      c1.position.set(side * (spec.width / 2 + 0.02), 1.85, -0.45);
      c2.position.set(side * (spec.width / 2 + 0.02), 1.85, -0.45);
      body.add(c1, c2);
    }
    body.add(shell, wind, rearSplit, rearStripe, rearHeader, rCross1, rCross2, buildPlate('OD-15 1080', spec.width, 0.72, rearZ - 0.02, true));
    tailMat = addLightsAndMirrors(body, spec.width, spec.length, 0.9, 0.88, spec.width * 0.56, 1.48, hl * 0.62, 0.12);
    emergencyBar = addEmergencyLightbar(body, 2.42, 1.0, 1.38, 'ambulance');
  } else if (spec.id === 'bus') {
    const profile = [[-hl, 0.52], [hl, 0.52], [hl, 2.75], [hl * 0.94, 3.08], [-hl * 0.96, 3.08], [-hl, 2.85]];
    const shell = new THREE.Mesh(buildBeveledBody(profile, spec.width, 0.14, 0.14), paint);
    shell.castShadow = true;
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 1.01, 0.92, spec.length * 0.84), glass);
    winBand.position.set(0, 2.15, 0.05);
    const wind = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.88, 1.25, 0.14), glass);
    wind.position.set(0, 2.02, hl - 0.02);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 1.02, 0.34, spec.length * 0.96), accent);
    stripe.position.set(0, 1.28, 0);
    const destBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(1.72, 0.34),
      new THREE.MeshBasicMaterial({ map: makeDecalTexture('KUCHINDA BUS STAND', 'SAMBALPUR • NH 49', '#0f172a', '#fde047') })
    );
    destBoard.position.set(0, 2.78, hl + 0.16);
    const rearWin = new THREE.Mesh(new THREE.PlaneGeometry(spec.width * 0.82, 0.9), glass);
    rearWin.position.set(0, 2.15, -hl - 0.16);
    rearWin.rotation.y = Math.PI;
    const rearDest = destBoard.clone();
    rearDest.position.set(0, 2.76, -hl - 0.165);
    rearDest.rotation.y = Math.PI;
    body.add(shell, winBand, wind, stripe, destBoard, rearWin, rearDest, buildPlate('OD-15 B 4949', spec.width, 0.8, -hl - 0.17, true));
    tailMat = addLightsAndMirrors(body, spec.width, spec.length, 0.95, 1.05, spec.width * 0.56, 1.95, hl * 0.84, 0.16);
  } else if (spec.id === 'truck') {
    const cab = new THREE.Mesh(buildBeveledBody([[1.2, 0.56], [hl, 0.56], [hl, 2.38], [hl - 0.38, 2.86], [1.2, 2.86]], spec.width * 0.96, 0.1, 0.1), paint);
    cab.castShadow = true;
    const wind = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.82, 0.84, 0.12), glass);
    wind.position.set(0, 2.15, hl - 0.02);
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(spec.width, 2.35, spec.length * 0.66), accent);
    cargo.position.set(0, 2.02, -hl * 0.34);
    cargo.castShadow = true;
    const cargoBanner = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.length * 0.54, 0.68),
      new THREE.MeshBasicMaterial({ map: makeDecalTexture('ALL INDIA PERMIT', 'NH 49 • ODISHA GOODS', '#7c2d12', '#fef08a') })
    );
    for (const side of [-1, 1]) {
      const p = cargoBanner.clone();
      p.position.set(side * (spec.width / 2 + 0.02), 2.1, -hl * 0.34);
      p.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      body.add(p);
    }
    const grille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.68, 0.65, 0.1), trim);
    grille.position.set(0, 1.22, hl + 0.12);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.92, 0.34, spec.length * 0.96), trim);
    bed.position.set(0, 0.72, 0);
    const rearBadge = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.width * 0.76, 0.62),
      new THREE.MeshBasicMaterial({ map: makeDecalTexture('HORN OK PLEASE', 'ODISHA • NH 49', '#7c2d12', '#fef08a') })
    );
    rearBadge.position.set(0, 2.0, -hl - 0.13);
    rearBadge.rotation.y = Math.PI;
    body.add(cab, wind, cargo, grille, bed, rearBadge, buildPlate('OD-15 T 7682', spec.width, 0.82, -hl - 0.13, true));
    tailMat = addLightsAndMirrors(body, spec.width, spec.length, 0.96, 0.92, spec.width * 0.58, 1.98, hl - 0.5, 0.12);
  } else if (spec.id === 'fire_truck') {
    const cab = new THREE.Mesh(buildBeveledBody([[1.1, 0.54], [hl, 0.54], [hl, 2.48], [hl - 0.25, 2.86], [1.1, 2.86]], spec.width * 0.98, 0.1, 0.1), paint);
    cab.castShadow = true;
    const rear = new THREE.Mesh(new THREE.BoxGeometry(spec.width, 2.1, spec.length * 0.64), paint);
    rear.position.set(0, 1.72, -hl * 0.35);
    rear.castShadow = true;
    const wind = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.84, 0.9, 0.12), glass);
    wind.position.set(0, 2.12, hl - 0.02);
    // Silver equipment shutters & hose reels along sides
    const shutterMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.72, roughness: 0.28 });
    for (const side of [-1, 1]) {
      for (const sz of [-2.4, -0.8]) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.35, 1.25), shutterMat);
        s.position.set(side * (spec.width / 2 + 0.015), 1.62, sz);
        body.add(s);
      }
      const badge = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.32), new THREE.MeshBasicMaterial({ map: makeDecalTexture('FIRE SERVICE', 'KUCHINDA • 101', '#f8fafc', '#dc2626') }));
      badge.position.set(side * (spec.width / 2 + 0.02), 2.52, -1.4);
      badge.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      body.add(badge);
    }
    // Extendable silver roof ladder
    const ladderMat = chrome;
    for (const lx of [-0.36, 0.36]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, spec.length * 0.62), ladderMat);
      rail.position.set(lx, 2.92, -0.95);
      body.add(rail);
    }
    for (let lz = -3.0; lz <= 1.0; lz += 0.55) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.72, 6), ladderMat);
      rung.rotation.z = Math.PI / 2;
      rung.position.set(0, 2.92, lz);
      body.add(rung);
    }
    const rearShutter = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.72, 1.4, 0.08), shutterMat);
    rearShutter.position.set(0, 1.62, -hl - 0.12);
    const rearFireSign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.78, 0.34),
      new THREE.MeshBasicMaterial({ map: makeDecalTexture('FIRE SERVICE', 'KUCHINDA • 101', '#f8fafc', '#dc2626') })
    );
    rearFireSign.position.set(0, 2.52, -hl - 0.13);
    rearFireSign.rotation.y = Math.PI;
    body.add(cab, rear, wind, rearShutter, rearFireSign, buildPlate('OD-15 1010', spec.width, 0.8, -hl - 0.13, true));
    tailMat = addLightsAndMirrors(body, spec.width, spec.length, 0.96, 0.92, spec.width * 0.56, 1.98, hl - 0.45, 0.12);
    emergencyBar = addEmergencyLightbar(body, 2.92, hl - 1.2, 1.62, 'fire');
  }

  // Visible driver silhouette inside 4-wheel vehicles (cars, SUVs, bus, truck, ambulance, police, fire truck)
  const drv = createRiderOrDriver('car', spec.isEmergency ? 0x1e3a8a : 0x334155);
  if (spec.category === 'car') {
    drv.position.set(-0.34, 0.62, -0.05);
  } else if (spec.category === 'suv' || spec.id === 'police_car') {
    drv.position.set(-0.42, 0.9, 0.05);
  } else if (spec.id === 'ambulance') {
    drv.position.set(-0.48, 1.15, hl * 0.42);
  } else if (spec.id === 'bus') {
    drv.position.set(-0.62, 1.48, hl - 0.95);
  } else {
    drv.position.set(-0.56, 1.56, hl - 1.1);
  }
  drv.scale.setScalar(0.82);
  body.add(drv);

  return { root, body, wheels, tailMat, emergencyBar, riderMesh: drv, spec };
}

export function updateEmergencyLightbar(emergencyBar, active, elapsed, usePointLight = true) {
  if (!emergencyBar) return;
  if (!active) {
    emergencyBar.matL.emissiveIntensity = 0.25;
    emergencyBar.matR.emissiveIntensity = 0.25;
    if (emergencyBar.spriteL) emergencyBar.spriteL.material.opacity = 0;
    if (emergencyBar.spriteR) emergencyBar.spriteR.material.opacity = 0;
    emergencyBar.glowL.intensity = 0;
    emergencyBar.glowR.intensity = 0;
    return;
  }
  const flash = Math.floor(elapsed * 7.5) % 2 === 0;
  emergencyBar.matL.emissiveIntensity = flash ? 3.2 : 0.2;
  emergencyBar.matR.emissiveIntensity = flash ? 0.2 : 3.2;
  if (emergencyBar.spriteL) emergencyBar.spriteL.material.opacity = flash ? 0.92 : 0;
  if (emergencyBar.spriteR) emergencyBar.spriteR.material.opacity = flash ? 0 : 0.92;
  emergencyBar.glowL.intensity = usePointLight && flash ? 14 : 0;
  emergencyBar.glowR.intensity = usePointLight && !flash ? 14 : 0;
}
