import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VEHICLE_SPECS } from './constants.js';
import { createContactShadowTexture } from './textures.js';

let sharedShadowTex = null;
const plateTexCache = new Map();
const sharedGeo = {};
const gltfLoader = new GLTFLoader();
let manifestPromise = null;

function loadModelManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch('./models/manifest.json')
      .then((r) => (r.ok ? r.json() : { models: {} }))
      .catch(() => ({ models: {} }));
  }
  return manifestPromise;
}

/**
 * Loads an external high-detail .glb vehicle/prop model from `public/models/` when listed
 * in `public/models/manifest.json`. Silently preserves the smooth-shaded clearcoat procedural
 * fallback when no custom .glb is provided (zero 404s or console errors).
 */
export async function tryLoadGLTFModel(modelKey, targetGroup, options = {}) {
  const { scale = 1, yOffset = 0, rotationY = 0 } = options;
  const manifest = await loadModelManifest();
  const relPath = manifest?.models?.[modelKey];
  if (!relPath) return false;
  return new Promise((resolve) => {
    gltfLoader.load(
      `./models/${relPath}`,
      (gltf) => {
        const root = gltf.scene;
        root.scale.setScalar(scale);
        root.position.y = yOffset;
        root.rotation.y = rotationY;
        root.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        targetGroup.clear();
        targetGroup.add(root);
        resolve(true);
      },
      undefined,
      () => resolve(false)
    );
  });
}

// Shared realistic automotive clearcoat & glass PBR materials for high-segment fallbacks
export function createCarPaintMaterial(color) {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.65,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.25,
  });
}

export function createCarGlassMaterial() {
  return new THREE.MeshPhysicalMaterial({
    color: 0x0b1724,
    metalness: 0.9,
    roughness: 0.05,
    reflectivity: 1.0,
    clearcoat: 1.0,
    envMapIntensity: 1.4,
  });
}

function getShadowTexture() {
  if (!sharedShadowTex) sharedShadowTex = createContactShadowTexture();
  return sharedShadowTex;
}

function getBox(w, h, d) {
  const key = `b_${w}_${h}_${d}`;
  if (!sharedGeo[key]) sharedGeo[key] = new THREE.BoxGeometry(w, h, d);
  return sharedGeo[key];
}

function getCyl(rTop, rBot, h, seg = 14) {
  const key = `c_${rTop}_${rBot}_${h}_${seg}`;
  if (!sharedGeo[key]) sharedGeo[key] = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  return sharedGeo[key];
}

function getPlateTexture(text) {
  if (plateTexCache.has(text)) return plateTexCache.get(text);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 28, 64);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 5;
  ctx.strokeRect(2, 2, 252, 60);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('IND', 14, 42);
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 28px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 140, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  plateTexCache.set(text, tex);
  return tex;
}

// Build a sculpted extruded side-profile body oriented so +Z is FORWARD, +Y is UP, centered on X.
function buildExtrudedProfile(pointsXZ, width, bevelSize = 0.09, bevelThickness = 0.09) {
  const shape = new THREE.Shape();
  // In Shape coordinates: X maps to world Z (forward), Y maps to world Y (up)
  shape.moveTo(pointsXZ[0][0], pointsXZ[0][1]);
  for (let i = 1; i < pointsXZ.length; i += 1) {
    shape.lineTo(pointsXZ[i][0], pointsXZ[i][1]);
  }
  shape.closePath();

  const innerDepth = Math.max(0.2, width - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 2,
    curveSegments: 4,
  });
  // Center along Z (extrude axis) then rotate +90deg around Y so shape X -> -Z, shape Y -> +Y
  geo.translate(0, 0, -innerDepth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function addShadowDisc(group, width, length) {
  const mat = new THREE.MeshBasicMaterial({
    map: getShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.42, length * 1.32), mat);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.045;
  group.add(disc);
}

function addWheel(group, x, y, z, radius, thickness, isFront, wheelList, frontPivots, thinSpokes = false) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);

  const spinGroup = new THREE.Group();
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.92, metalness: 0.04 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.84, roughness: 0.18 });
  const spokeMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.75, roughness: 0.25 });

  const tire = new THREE.Mesh(getCyl(radius, radius, thickness, 14), tireMat);
  tire.rotation.z = Math.PI / 2;
  const rimR = thinSpokes ? radius * 0.82 : radius * 0.6;
  const rim = new THREE.Mesh(
    thinSpokes ? new THREE.TorusGeometry(rimR, 0.025, 6, 16) : getCyl(rimR, rimR, thickness + 0.03, 12),
    rimMat
  );
  if (thinSpokes) rim.rotation.y = Math.PI / 2;
  else rim.rotation.z = Math.PI / 2;

  const spokeCount = thinSpokes ? 4 : 3;
  for (let i = 0; i < spokeCount; i += 1) {
    const sp = new THREE.Mesh(getBox(thickness + 0.042, rimR * 1.85, thinSpokes ? 0.022 : radius * 0.14), spokeMat);
    sp.rotation.x = (i / spokeCount) * Math.PI;
    spinGroup.add(sp);
  }

  spinGroup.add(tire, rim);
  pivot.add(spinGroup);
  group.add(pivot);

  wheelList.push(spinGroup);
  if (isFront) frontPivots.push(pivot);
}

function addWheelArch(group, x, y, z, radius, width, mat) {
  const arch = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.09, 0.075, 6, 12, Math.PI), mat);
  arch.rotation.y = Math.PI / 2;
  arch.position.set(x, y, z);
  arch.scale.set(1.06, 1.0, width * 3.8);
  group.add(arch);
}

function addRiderMesh(group, style = 'upright') {
  const rider = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc68642, roughness: 0.72 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: style === 'sport' ? 0x1e293b : 0xf59e0b, roughness: 0.65 });
  const pantMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.8 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: style === 'sport' ? 0x0f172a : 0xe2e8f0, roughness: 0.22, metalness: 0.6 });

  const lean = style === 'sport' ? 0.28 : style === 'cycle' ? 0.18 : 0.04;
  const torso = new THREE.Mesh(getBox(0.38, 0.56, 0.24), jacketMat);
  torso.position.set(0, 1.24, style === 'sport' ? -0.18 : -0.22);
  torso.rotation.x = lean;

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), style === 'cycle' ? skinMat : helmetMat);
  head.position.set(0, 1.62, style === 'sport' ? -0.05 : -0.18);

  const lLeg = new THREE.Mesh(getBox(0.13, 0.52, 0.15), pantMat);
  lLeg.position.set(-0.19, 0.72, -0.08);
  lLeg.rotation.x = -0.35;
  const rLeg = lLeg.clone();
  rLeg.position.x = 0.19;

  rider.add(torso, head, lLeg, rLeg);
  rider.visible = false;
  group.add(rider);
  return rider;
}

const PLATE_TEXT = {
  tata_safari: 'OD-15 B 7682',
  xev_9s: 'OD-15 E 9009',
  swift_dzire: 'OD-15 D 4210',
  alto: 'OD-15 A 1588',
  police_jeep: 'OD-15 P 0100',
};

export function createVehicleMesh(specId, customColor = null) {
  const spec = VEHICLE_SPECS[specId] || VEHICLE_SPECS.alto;
  const group = new THREE.Group();
  const wheels = [];
  const frontPivots = [];
  let policeBar = null;
  let riderMesh = null;

  const bodyColor = customColor ?? spec.defaultColor;
  // Glossy metallic paint catches PMREM sky/horizon reflections!
  const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.24, metalness: 0.68 });
  const accentMat = new THREE.MeshStandardMaterial({ color: spec.accentColor, roughness: 0.26, metalness: 0.6 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e232b, roughness: 0.8, metalness: 0.12 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x09101c, roughness: 0.08, metalness: 0.9 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.16, metalness: 0.92 });
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const headlightBeams = [];
  const addBeam = (x, y, z, widthScale = 1, len = 10) => {
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(1.7 * widthScale, len), beamMat);
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(x, y, z + len / 2);
    group.add(beam);
    headlightBeams.push(beam);
  };

  if (spec.category === 'cycle') {
    const frameMat = new THREE.MeshStandardMaterial({ color: bodyColor, metalness: 0.65, roughness: 0.28 });
    const topBar = new THREE.Mesh(getCyl(0.028, 0.028, 0.98, 8), frameMat);
    topBar.rotation.x = Math.PI / 2;
    topBar.position.set(0, 0.72, 0.04);
    const downTube = new THREE.Mesh(getCyl(0.028, 0.028, 0.86, 8), frameMat);
    downTube.position.set(0, 0.5, 0.16);
    downTube.rotation.x = 0.55;
    const seatTube = new THREE.Mesh(getCyl(0.026, 0.026, 0.72, 8), frameMat);
    seatTube.position.set(0, 0.64, -0.26);
    seatTube.rotation.x = -0.18;
    const fork = new THREE.Mesh(getCyl(0.026, 0.022, 0.72, 8), chromeMat);
    fork.position.set(0, 0.64, 0.54);
    fork.rotation.x = 0.22;
    const handle = new THREE.Mesh(getCyl(0.022, 0.022, 0.62, 8), trimMat);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(0, 1.04, 0.48);
    const basket = new THREE.Mesh(getBox(0.32, 0.22, 0.24), chromeMat);
    basket.position.set(0, 0.94, 0.66);
    const seat = new THREE.Mesh(getBox(0.22, 0.07, 0.28), trimMat);
    seat.position.set(0, 0.98, -0.28);
    const rack = new THREE.Mesh(getBox(0.24, 0.05, 0.46), chromeMat);
    rack.position.set(0, 0.74, -0.64);
    group.add(topBar, downTube, seatTube, fork, handle, basket, seat, rack);
    addWheel(group, 0, 0.34, 0.64, 0.34, 0.065, true, wheels, frontPivots, true);
    addWheel(group, 0, 0.34, -0.62, 0.34, 0.065, false, wheels, frontPivots, true);
    riderMesh = addRiderMesh(group, 'cycle');
  } else if (spec.category === 'scooter') {
    // Sculpted beveled Honda Activa step-through body
    const bodyGeo = buildExtrudedProfile(
      [
        [-0.84, 0.36],
        [0.42, 0.3],
        [0.54, 0.38],
        [0.64, 0.94],
        [0.46, 0.98],
        [0.34, 0.46],
        [-0.12, 0.46],
        [-0.22, 0.78],
        [-0.82, 0.74],
      ],
      0.62,
      0.06,
      0.07
    );
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    const frontBadge = new THREE.Mesh(getBox(0.22, 0.48, 0.08), chromeMat);
    frontBadge.position.set(0, 0.68, 0.66);
    frontBadge.rotation.x = -0.18;
    const seat = new THREE.Mesh(getBox(0.46, 0.14, 0.7), trimMat);
    seat.position.set(0, 0.8, -0.34);
    const grab = new THREE.Mesh(getBox(0.46, 0.06, 0.16), chromeMat);
    grab.position.set(0, 0.84, -0.78);
    const handlePod = new THREE.Mesh(getBox(0.68, 0.14, 0.2), accentMat);
    handlePod.position.set(0, 1.06, 0.46);
    const hl = new THREE.Mesh(getBox(0.24, 0.14, 0.08), lightMat);
    hl.position.set(0, 1.04, 0.58);
    const tl = new THREE.Mesh(getBox(0.28, 0.1, 0.06), tailMat);
    tl.position.set(0, 0.66, -0.88);
    group.add(body, frontBadge, seat, grab, handlePod, hl, tl);
    addBeam(0, 0.12, 0.7, 0.85, 8.5);
    addWheel(group, 0, 0.25, 0.64, 0.25, 0.14, true, wheels, frontPivots);
    addWheel(group, 0, 0.25, -0.62, 0.25, 0.14, false, wheels, frontPivots);
    riderMesh = addRiderMesh(group, 'upright');
  } else if (spec.category === 'bike' || spec.category === 'sports_bike' || spec.category === 'police_bike') {
    const isSport = spec.category === 'sports_bike';
    // Sculpted motorcycle tank + fairing + tail profile
    const tankGeo = buildExtrudedProfile(
      isSport
        ? [
            [-0.86, 0.76],
            [-0.36, 0.66],
            [0.02, 0.68],
            [0.24, 0.98],
            [0.54, 0.94],
            [0.72, 0.74],
            [0.52, 0.5],
            [-0.28, 0.46],
            [-0.84, 0.66],
          ]
        : [
            [-0.82, 0.72],
            [-0.22, 0.72],
            [0.06, 0.94],
            [0.48, 0.92],
            [0.52, 0.68],
            [0.26, 0.48],
            [-0.36, 0.46],
            [-0.8, 0.62],
          ],
      isSport ? 0.52 : 0.4,
      0.045,
      0.055
    );
    const body = new THREE.Mesh(tankGeo, isSport ? bodyMat : accentMat);
    const engineBlock = new THREE.Mesh(getBox(0.36, 0.34, 0.48), trimMat);
    engineBlock.position.set(0, 0.48, 0.08);
    const forks = new THREE.Mesh(getCyl(0.032, 0.028, 0.72, 8), chromeMat);
    forks.position.set(0, 0.66, 0.64);
    forks.rotation.x = 0.32;
    const exhaust = new THREE.Mesh(getCyl(0.058, 0.072, 0.76, 10), chromeMat);
    exhaust.rotation.x = Math.PI / 2 - 0.14;
    exhaust.position.set(0.26, 0.39, -0.46);
    const seat = new THREE.Mesh(getBox(0.36, 0.11, isSport ? 0.76 : 0.84), trimMat);
    seat.position.set(0, isSport ? 0.78 : 0.76, -0.34);
    const handle = new THREE.Mesh(getCyl(0.026, 0.026, 0.78, 8), chromeMat);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(0, 1.04, 0.48);
    const visor = new THREE.Mesh(getBox(0.28, 0.2, 0.08), glassMat);
    visor.position.set(0, 1.06, 0.68);
    visor.rotation.x = -0.32;
    const hl = new THREE.Mesh(getBox(0.22, 0.16, 0.08), lightMat);
    hl.position.set(0, 0.88, isSport ? 0.78 : 0.66);
    const tl = new THREE.Mesh(getBox(0.22, 0.09, 0.06), tailMat);
    tl.position.set(0, 0.72, -0.88);
    group.add(body, engineBlock, forks, exhaust, seat, handle, visor, hl, tl);
    addBeam(0, 0.12, 0.85, 0.9, 10.5);
    addWheel(group, 0, 0.32, 0.74, 0.32, 0.16, true, wheels, frontPivots);
    addWheel(group, 0, 0.32, -0.74, 0.32, 0.16, false, wheels, frontPivots);
    riderMesh = addRiderMesh(group, isSport ? 'sport' : 'upright');

    if (spec.category === 'police_bike') {
      const red = new THREE.Mesh(getBox(0.14, 0.12, 0.14), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
      const blue = new THREE.Mesh(getBox(0.14, 0.12, 0.14), new THREE.MeshBasicMaterial({ color: 0x3b82f6 }));
      red.position.set(-0.14, 1.2, 0.5);
      blue.position.set(0.14, 1.2, 0.5);
      group.add(red, blue);
      policeBar = { red, blue };
    }
  } else {
    // Sculpted beveled 4-wheel Cars & SUVs — every silhouette is genuinely distinct!
    const { width, length } = spec;
    const isSuv = spec.category === 'suv' || spec.category === 'police_jeep';
    const isEvCoupe = spec.category === 'ev_suv';
    const isSedan = spec.category === 'sedan';
    const wheelR = isSuv || isEvCoupe ? 0.4 : 0.33;
    const hlHalf = length / 2;

    let profilePts;
    if (isSuv) {
      // Tata Safari / Police Jeep — bold upright SUV with sloped windshield & long flat roof
      profilePts = [
        [-hlHalf + 0.12, 0.44],
        [hlHalf - 0.1, 0.44],
        [hlHalf, 0.66],
        [hlHalf - 0.08, 1.06],
        [hlHalf * 0.36, 1.12],
        [hlHalf * 0.08, 1.78],
        [-hlHalf + 0.28, 1.82],
        [-hlHalf + 0.06, 1.18],
        [-hlHalf, 0.58],
      ];
    } else if (isEvCoupe) {
      // Mahindra XEV 9S — sleek SUV-coupe fastback silhouette!
      profilePts = [
        [-hlHalf + 0.14, 0.42],
        [hlHalf - 0.12, 0.42],
        [hlHalf, 0.72],
        [hlHalf - 0.16, 1.04],
        [hlHalf * 0.24, 1.1],
        [-0.08, 1.66],
        [-hlHalf * 0.48, 1.6],
        [-hlHalf + 0.08, 1.08],
        [-hlHalf, 0.68],
      ];
    } else if (isSedan) {
      // Maruti Suzuki Swift Dzire — classic 3-box sedan with clear rear boot!
      profilePts = [
        [-hlHalf + 0.12, 0.38],
        [hlHalf - 0.1, 0.38],
        [hlHalf, 0.62],
        [hlHalf - 0.16, 0.88],
        [hlHalf * 0.32, 0.94],
        [hlHalf * 0.04, 1.44],
        [-hlHalf * 0.42, 1.44],
        [-hlHalf * 0.68, 0.98],
        [-hlHalf + 0.06, 0.92],
        [-hlHalf, 0.54],
      ];
    } else {
      // Maruti Suzuki Alto — compact nimble hatchback!
      profilePts = [
        [-hlHalf + 0.1, 0.36],
        [hlHalf - 0.1, 0.36],
        [hlHalf, 0.58],
        [hlHalf - 0.18, 0.86],
        [hlHalf * 0.26, 0.92],
        [-0.02, 1.42],
        [-hlHalf + 0.3, 1.4],
        [-hlHalf + 0.06, 0.88],
        [-hlHalf, 0.5],
      ];
    }

    const sculptedBody = new THREE.Mesh(
      buildExtrudedProfile(profilePts, width, 0.09, 0.11),
      bodyMat
    );
    group.add(sculptedBody);

    // Tinted glass greenhouse inset slightly over upper cabin
    const winW = width * 0.88;
    const winLen = isSuv ? length * 0.56 : isEvCoupe ? length * 0.5 : isSedan ? length * 0.42 : length * 0.52;
    const winH = isSuv ? 0.52 : 0.4;
    const winY = isSuv ? 1.42 : isEvCoupe ? 1.32 : 1.15;
    const winZ = isSuv ? -0.26 : isEvCoupe ? -0.2 : isSedan ? -0.05 : -0.24;
    const glass = new THREE.Mesh(getBox(winW, winH, winLen), glassMat);
    glass.position.set(0, winY, winZ);
    group.add(glass);

    // Bumpers, chrome grille, side mirrors
    const fBumper = new THREE.Mesh(getBox(width * 1.02, 0.2, 0.24), trimMat);
    fBumper.position.set(0, 0.46, hlHalf - 0.02);
    const rBumper = fBumper.clone();
    rBumper.position.z = -hlHalf + 0.02;
    const grille = new THREE.Mesh(getBox(width * 0.58, 0.24, 0.08), chromeMat);
    grille.position.set(0, 0.72, hlHalf + 0.02);
    const mirrorL = new THREE.Mesh(getBox(0.24, 0.12, 0.14), bodyMat);
    const mirrorR = mirrorL.clone();
    mirrorL.position.set(-width * 0.54, isSuv ? 1.18 : 0.96, winZ + winLen * 0.44);
    mirrorR.position.set(width * 0.54, isSuv ? 1.18 : 0.96, winZ + winLen * 0.44);
    group.add(fBumper, rBumper, grille, mirrorL, mirrorR);

    // Headlights & taillights
    const hlL = new THREE.Mesh(getBox(0.36, 0.16, 0.08), lightMat);
    const hlR = hlL.clone();
    hlL.position.set(-width * 0.34, 0.76, hlHalf + 0.02);
    hlR.position.set(width * 0.34, 0.76, hlHalf + 0.02);
    const tlL = new THREE.Mesh(getBox(0.38, 0.15, 0.08), tailMat);
    const tlR = tlL.clone();
    tlL.position.set(-width * 0.34, isSuv ? 0.88 : 0.78, -hlHalf - 0.02);
    tlR.position.set(width * 0.34, isSuv ? 0.88 : 0.78, -hlHalf - 0.02);
    group.add(hlL, hlR, tlL, tlR);

    // Odisha rear license plate (OD-15 ...)
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.16),
      new THREE.MeshBasicMaterial({ map: getPlateTexture(PLATE_TEXT[spec.id] || 'OD-15 K 7682') })
    );
    plate.rotation.y = Math.PI;
    plate.position.set(0, 0.58, -hlHalf - 0.095);
    group.add(plate);

    // Distinctive brand details
    if (isSuv) {
      // Roof rails + rear tailgate spare wheel cover (Tata Safari!)
      const railL = new THREE.Mesh(getBox(0.08, 0.09, length * 0.52), chromeMat);
      const railR = railL.clone();
      railL.position.set(-width * 0.34, 1.9, -0.32);
      railR.position.set(width * 0.34, 1.9, -0.32);
      const spare = new THREE.Mesh(getCyl(0.36, 0.36, 0.24, 14), trimMat);
      spare.rotation.x = Math.PI / 2;
      spare.position.set(0, 1.06, -hlHalf - 0.08);
      const spareCap = new THREE.Mesh(getCyl(0.28, 0.28, 0.26, 12), chromeMat);
      spareCap.rotation.x = Math.PI / 2;
      spareCap.position.copy(spare.position);
      group.add(railL, railR, spare, spareCap);
    }

    if (isEvCoupe) {
      // Full-width cyan DRL & connected rear LED tailbar (Mahindra XEV 9S!)
      const drl = new THREE.Mesh(getBox(width * 0.9, 0.08, 0.09), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      drl.position.set(0, 0.88, hlHalf + 0.04);
      const rBar = new THREE.Mesh(getBox(width * 0.88, 0.08, 0.08), tailMat);
      rBar.position.set(0, 0.92, -hlHalf - 0.04);
      group.add(drl, rBar);
    }

    if (spec.category === 'police_jeep') {
      const red = new THREE.Mesh(getBox(0.45, 0.18, 0.28), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
      const blue = new THREE.Mesh(getBox(0.45, 0.18, 0.28), new THREE.MeshBasicMaterial({ color: 0x3b82f6 }));
      red.position.set(-0.28, 1.92, 0.05);
      blue.position.set(0.28, 1.92, 0.05);
      group.add(red, blue);
      policeBar = { red, blue };
    }

    addBeam(-width * 0.3, 0.12, hlHalf, 0.82, 13.0);
    addBeam(width * 0.3, 0.12, hlHalf, 0.82, 13.0);

    const wheelZ = length * 0.31;
    const wheelX = width * 0.5 - 0.03;
    addWheel(group, -wheelX, wheelR, wheelZ, wheelR, 0.24, true, wheels, frontPivots);
    addWheel(group, wheelX, wheelR, wheelZ, wheelR, 0.24, true, wheels, frontPivots);
    addWheel(group, -wheelX, wheelR, -wheelZ, wheelR, 0.24, false, wheels, frontPivots);
    addWheel(group, wheelX, wheelR, -wheelZ, wheelR, 0.24, false, wheels, frontPivots);

    // Curved wheel arches around all 4 tyres
    addWheelArch(group, -wheelX, wheelR, wheelZ, wheelR, 0.24, trimMat);
    addWheelArch(group, wheelX, wheelR, wheelZ, wheelR, 0.24, trimMat);
    addWheelArch(group, -wheelX, wheelR, -wheelZ, wheelR, 0.24, trimMat);
    addWheelArch(group, wheelX, wheelR, -wheelZ, wheelR, 0.24, trimMat);
  }

  addShadowDisc(group, spec.width, spec.length);
  group.traverse((obj) => {
    if (obj.isMesh && obj.material && obj.material.type === 'MeshStandardMaterial') {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  group.userData = { specId, policeBar, wheels, frontPivots, beamMat, headlightBeams, tailMat, riderMesh };
  return group;
}

export function createPersonMesh(shirtColor = 0xf59e0b, pantsColor = 0x1e293b, isPolice = false) {
  const group = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc68642, roughness: 0.75 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: isPolice ? 0xc2a878 : shirtColor, roughness: 0.8 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: isPolice ? 0x9c8256 : pantsColor, roughness: 0.85 });

  const leftLeg = new THREE.Mesh(getBox(0.2, 0.65, 0.2), pantsMat);
  leftLeg.position.set(-0.12, 0.32, 0);
  const rightLeg = new THREE.Mesh(getBox(0.2, 0.65, 0.2), pantsMat);
  rightLeg.position.set(0.12, 0.32, 0);

  const torso = new THREE.Mesh(getBox(0.52, 0.68, 0.28), shirtMat);
  torso.position.set(0, 0.98, 0);

  const head = new THREE.Mesh(getBox(0.32, 0.32, 0.32), skinMat);
  head.position.set(0, 1.52, 0);

  const leftArm = new THREE.Mesh(getBox(0.15, 0.56, 0.15), shirtMat);
  leftArm.position.set(-0.34, 0.98, 0);
  const rightArm = new THREE.Mesh(getBox(0.15, 0.56, 0.15), shirtMat);
  rightArm.position.set(0.34, 0.98, 0);

  group.add(leftLeg, rightLeg, torso, head, leftArm, rightArm);

  if (isPolice) {
    const cap = new THREE.Mesh(getBox(0.38, 0.12, 0.38), new THREE.MeshStandardMaterial({ color: 0x3f2e1f }));
    cap.position.set(0, 1.72, 0.04);
    const belt = new THREE.Mesh(getBox(0.55, 0.08, 0.31), new THREE.MeshStandardMaterial({ color: 0x111827 }));
    belt.position.set(0, 0.68, 0);
    group.add(cap, belt);
  }

  addShadowDisc(group, 0.62, 0.62);
  group.userData = { leftLeg, rightLeg, leftArm, rightArm };
  return group;
}
