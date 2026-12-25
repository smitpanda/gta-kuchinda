import * as THREE from 'three';
import { PLACE_TYPE_STYLE, HUB_ID } from './constants.js';
import {
  createAsphaltBumpTexture,
  createAsphaltNormalTexture,
  createAsphaltRoughnessTexture,
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createBuildingRoughnessTexture,
  createCurbPBRTexture,
  createGroundNormalTexture,
  createGroundRoughnessTexture,
  createGroundTexture,
  createLabelSprite,
  createPaverTexture,
  createPlasterNormalTexture,
  createRoofTexture,
  createShutterNormalTexture,
  createShutterTexture,
  createSignTexture,
  createWaterCausticsTexture,
  createWaterNormalTexture,
} from './textures.js';

function distToSegmentSq(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 0.0001) return (px - x1) ** 2 + (pz - z1) ** 2;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return (px - (x1 + t * dx)) ** 2 + (pz - (z1 + t * dz)) ** 2;
}

function projectToSegment(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 0.0001) return { projX: x1, projZ: z1, t: 0, distSq: (px - x1) ** 2 + (pz - z1) ** 2 };
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  const projX = x1 + t * dx;
  const projZ = z1 + t * dz;
  return { projX, projZ, t, distSq: (px - projX) ** 2 + (pz - projZ) ** 2 };
}

function getBankColor(id) {
  if (id.includes('sbi')) return 0x0284c7;
  if (id.includes('axis')) return 0x9d174d;
  if (id.includes('hdfc')) return 0x1e3a8a;
  if (id.includes('canara')) return 0x06b6d4;
  return 0x991b1b;
}

function getPumpColors(id) {
  if (id.includes('hp_')) return { primary: 0x1d4ed8, accent: 0xef4444 };
  if (id.includes('indianoil')) return { primary: 0xf97316, accent: 0x1d4ed8 };
  return { primary: 0xfacc15, accent: 0x15803d };
}

// Fast spatial grid for O(1) road-corridor queries
function createSegmentGrid(segments, cellSize = 48) {
  const cells = new Map();
  const key = (cx, cz) => `${cx},${cz}`;
  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i];
    const minX = Math.floor(Math.min(s.x1, s.x2) / cellSize) - 1;
    const maxX = Math.floor(Math.max(s.x1, s.x2) / cellSize) + 1;
    const minZ = Math.floor(Math.min(s.z1, s.z2) / cellSize) - 1;
    const maxZ = Math.floor(Math.max(s.z1, s.z2) / cellSize) + 1;
    for (let cx = minX; cx <= maxX; cx += 1) {
      for (let cz = minZ; cz <= maxZ; cz += 1) {
        const k = key(cx, cz);
        let list = cells.get(k);
        if (!list) {
          list = [];
          cells.set(k, list);
        }
        list.push(i);
      }
    }
  }
  return {
    segments,
    findNearest(px, pz) {
      const cx = Math.floor(px / cellSize);
      const cz = Math.floor(pz / cellSize);
      let bestDistSq = Infinity;
      let best = null;
      const seen = new Set();
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          const list = cells.get(key(cx + dx, cz + dz));
          if (!list) continue;
          for (let j = 0; j < list.length; j += 1) {
            const idx = list[j];
            if (seen.has(idx)) continue;
            seen.add(idx);
            const s = segments[idx];
            const p = projectToSegment(px, pz, s.x1, s.z1, s.x2, s.z2);
            if (p.distSq < bestDistSq) {
              bestDistSq = p.distSq;
              best = { ...s, projX: p.projX, projZ: p.projZ, t: p.t, dist: Math.sqrt(p.distSq) };
            }
          }
        }
      }
      return best;
    },
    isNearAny(px, pz, pad = 0) {
      const cx = Math.floor(px / cellSize);
      const cz = Math.floor(pz / cellSize);
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          const list = cells.get(key(cx + dx, cz + dz));
          if (!list) continue;
          for (let j = 0; j < list.length; j += 1) {
            const s = segments[list[j]];
            const r = s.halfW + pad;
            if (distToSegmentSq(px, pz, s.x1, s.z1, s.x2, s.z2) <= r * r) return true;
          }
        }
      }
      return false;
    },
  };
}

// Smooth +Y-normal mitered polyline ribbon geometry (seamless curves, zero wedge cracks)
function buildRoadRibbonGeometry(roads, yHeight, uvRepeatLen = 14) {
  const positions = [];
  const uvs = [];
  const indices = [];
  let vertOffset = 0;

  for (const r of roads) {
    const pts = r.points;
    if (!pts || pts.length < 2) continue;
    const hw = r.width / 2;
    let distAcc = 0;

    for (let i = 0; i < pts.length; i += 1) {
      const [px, pz] = pts[i];
      let nx = 0;
      let nz = 1;
      if (i === 0) {
        const dx = pts[1][0] - px;
        const dz = pts[1][1] - pz;
        const len = Math.hypot(dx, dz) || 1;
        nx = -dz / len;
        nz = dx / len;
      } else if (i === pts.length - 1) {
        const dx = px - pts[i - 1][0];
        const dz = pz - pts[i - 1][1];
        const len = Math.hypot(dx, dz) || 1;
        nx = -dz / len;
        nz = dx / len;
        distAcc += len;
      } else {
        const dx1 = px - pts[i - 1][0];
        const dz1 = pz - pts[i - 1][1];
        const l1 = Math.hypot(dx1, dz1) || 1;
        const n1x = -dz1 / l1;
        const n1z = dx1 / l1;

        const dx2 = pts[i + 1][0] - px;
        const dz2r = pts[i + 1][1] - pz;
        const l2 = Math.hypot(dx2, dz2r) || 1;
        const n2x = -dz2r / l2;
        const n2z = dx2 / l2;

        let bx = n1x + n2x;
        let bz = n1z + n2z;
        const bl = Math.hypot(bx, bz);
        if (bl < 0.001) {
          nx = n1x;
          nz = n1z;
        } else {
          bx /= bl;
          bz /= bl;
          const dot = bx * n1x + bz * n1z;
          const scale = dot > 0.45 ? Math.min(1.65, 1 / dot) : 1.0;
          nx = bx * scale;
          nz = bz * scale;
        }
        distAcc += l1;
      }

      const v = distAcc / uvRepeatLen;
      positions.push(px - nx * hw, yHeight, pz - nz * hw, px + nx * hw, yHeight, pz + nz * hw);
      uvs.push(0, v, 1, v);

      if (i < pts.length - 1) {
        const a = vertOffset + i * 2;
        // CCW winding from +Y so normals point straight UP
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    vertOffset += pts.length * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * STEP 1 ONLY world builder:
 *   - Real osmtogeojson road width hierarchy (WIDE / MEDIUM / NARROW) with PBR bump/roughness surfaces
 *   - Rivers, ponds, open areas, intact bridges, and Broken Jhulen Pole / Jhulenpool landmark
 *   - Core hub (Shri Annapurna left of Bindal Tyres) + locked adjacency pairs + key town landmarks
 *   - ZERO traffic, ZERO pedestrians, ZERO vehicles, ZERO filler houses!
 */
export function buildKuchindaOsmWorld(scene, osmData) {
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  const colliders = [];
  const waterHazards = [];
  const bridgeDecks = [];
  const bridgeRailColliders = [];
  const brokenBridgeGaps = [];
  const shortcuts = [];
  const labelSprites = [];
  const waterMeshes = [];
  const placesById = new Map();

  const highways = osmData.roads?.highways || [];
  const townRoads = osmData.roads?.townRoads || [];
  const shortcutRoads = osmData.roads?.shortcuts || [];
  const osmRivers = osmData.rivers || [];
  const osmPonds = osmData.ponds || [];
  const osmBridges = osmData.bridges || [];
  const osmZones = osmData.openZones || [];
  const brokenBridgeData = osmData.brokenJhulenPole || null;
  const allRoads = [...highways, ...townRoads, ...shortcutRoads];

  const allRoadSegments = [];
  const junctionCounts = new Map();
  const roadKey = (x, z) => `${Math.round(x / 6)},${Math.round(z / 6)}`;

  for (const r of allRoads) {
    for (let i = 0; i < r.points.length - 1; i += 1) {
      const [x1, z1] = r.points[i];
      const [x2, z2] = r.points[i + 1];
      allRoadSegments.push({
        id: r.id,
        name: r.name,
        tier: r.tier,
        highway: r.highway,
        x1,
        z1,
        x2,
        z2,
        halfW: r.width / 2,
        allowLargeCars: Boolean(r.allowLargeCars),
        isBridge: Boolean(r.isBridge),
      });
      if (r.tier === 'shortcut') {
        shortcuts.push({
          id: r.id,
          name: r.name,
          x1,
          z1,
          x2,
          z2,
          halfW: r.width / 2,
          allowLargeCars: Boolean(r.allowLargeCars),
        });
      }
    }
    for (const [x, z] of r.points) {
      const k = roadKey(x, z);
      const prev = junctionCounts.get(k);
      if (!prev) junctionCounts.set(k, { x, z, count: 1, width: r.width });
      else {
        prev.count += 1;
        if (r.width > prev.width) prev.width = r.width;
      }
    }
  }

  const roadGrid = createSegmentGrid(allRoadSegments, 48);
  const hubAnchor = osmData.meta?.hubAnchor || { x: 485.9, z: -152 };
  const hubPlace = (osmData.places || []).find((p) => p.id === HUB_ID);
  const hubPos = hubPlace ? hubPlace.coords : { x: 485.9, z: -168 };

  const bounds = osmData.meta?.bounds || { minX: -780, maxX: 840, minZ: -780, maxZ: 880 };
  const spanX = bounds.maxX - bounds.minX + 700;
  const spanZ = bounds.maxZ - bounds.minZ + 700;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;

  // 1. Realistic grass/laterite ground plane (y = -0.05) with PBR normalMap + rounded plateau horizon hills
  const groundTex = createGroundTexture();
  groundTex.repeat.set(32, 32);
  const groundNormal = createGroundNormalTexture();
  groundNormal.repeat.set(32, 32);
  const groundRough = createGroundRoughnessTexture();
  groundRough.repeat.set(32, 32);
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    normalMap: groundNormal,
    roughnessMap: groundRough,
    normalScale: new THREE.Vector2(0.58, 0.58),
    roughness: 0.96,
    metalness: 0.0,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(spanX, spanZ), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(centerX, -0.05, centerZ);
  ground.receiveShadow = true;
  worldGroup.add(ground);

  const hillGeo = new THREE.SphereGeometry(1, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2);
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x5c7c48, roughness: 1.0 });
  const hillInst = new THREE.InstancedMesh(hillGeo, hillMat, 24);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 24; i += 1) {
    const ang = (i / 24) * Math.PI * 2;
    const dist = 1260 + (i % 3) * 140;
    const hw = 210 + (i % 4) * 55;
    const hh = 38 + (i % 5) * 14;
    dummy.position.set(centerX + Math.cos(ang) * dist, -2, centerZ + Math.sin(ang) * dist);
    dummy.rotation.set(0, ang * 1.7, 0);
    dummy.scale.set(hw, hh, hw * 0.85);
    dummy.updateMatrix();
    hillInst.setMatrixAt(i, dummy.matrix);
  }
  hillInst.instanceMatrix.needsUpdate = true;
  worldGroup.add(hillInst);

  // 2. Textured PBR Road Network (map + normalMap + roughnessMap + concrete curbs!)
  const hwTex = createAsphaltTexture(true);
  const townTex = createAsphaltTexture(false);
  const asphaltBump = createAsphaltBumpTexture();
  const asphaltNormal = createAsphaltNormalTexture();
  const asphaltRough = createAsphaltRoughnessTexture();
  const curbTex = createCurbPBRTexture();
  const scPaverTex = createPaverTexture();
  const plasterNormal = createPlasterNormalTexture();
  const shutterNormal = createShutterNormalTexture();
  const waterNormalTex = createWaterNormalTexture();
  waterNormalTex.repeat.set(16, 16);

  const buildShoulder = (roads, extraW, yH) =>
    buildRoadRibbonGeometry(
      roads.map((r) => ({ ...r, width: r.width + extraW })),
      yH,
      14
    );

  // NARROW shortcut lanes (3.8 – 4.4 units, textured dusty pavers + normal relief)
  if (shortcutRoads.length > 0) {
    const scMesh = new THREE.Mesh(
      buildRoadRibbonGeometry(shortcutRoads, 0.05, 5.5),
      new THREE.MeshStandardMaterial({
        map: scPaverTex,
        normalMap: asphaltNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        color: 0xbcb3a4,
        roughness: 0.94,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        side: THREE.DoubleSide,
      })
    );
    scMesh.receiveShadow = true;
    worldGroup.add(scMesh);
  }

  // MEDIUM town roads (7.4 – 9.2 units, weathered asphalt + concrete curbs)
  if (townRoads.length > 0) {
    const tkMesh = new THREE.Mesh(
      buildShoulder(townRoads, 1.0, 0.14),
      new THREE.MeshStandardMaterial({
        map: curbTex,
        normalMap: plasterNormal,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.9,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        side: THREE.DoubleSide,
      })
    );
    const trMesh = new THREE.Mesh(
      buildRoadRibbonGeometry(townRoads, 0.24, 12),
      new THREE.MeshStandardMaterial({
        map: townTex,
        normalMap: asphaltNormal,
        normalScale: new THREE.Vector2(0.7, 0.7),
        bumpMap: asphaltBump,
        bumpScale: 0.025,
        roughnessMap: asphaltRough,
        roughness: 0.9,
        metalness: 0.06,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        side: THREE.DoubleSide,
      })
    );
    tkMesh.receiveShadow = true;
    trMesh.receiveShadow = true;
    worldGroup.add(tkMesh, trMesh);
  }

  // WIDE main corridors (14.2 – 16.0 units, weathered paved shoulders + concrete curbs + double-yellow PBR asphalt)
  if (highways.length > 0) {
    const shoulderMesh = new THREE.Mesh(
      buildShoulder(highways, 3.0, 0.32),
      new THREE.MeshStandardMaterial({
        map: curbTex,
        color: 0xc2b9a9,
        normalMap: plasterNormal,
        normalScale: new THREE.Vector2(0.4, 0.4),
        roughness: 0.94,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        side: THREE.DoubleSide,
      })
    );
    const hkMesh = new THREE.Mesh(
      buildShoulder(highways, 1.1, 0.42),
      new THREE.MeshStandardMaterial({
        map: curbTex,
        color: 0xe3dfd6,
        normalMap: plasterNormal,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.86,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        side: THREE.DoubleSide,
      })
    );
    const hrMesh = new THREE.Mesh(
      buildRoadRibbonGeometry(highways, 0.56, 16),
      new THREE.MeshStandardMaterial({
        map: hwTex,
        normalMap: asphaltNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        bumpMap: asphaltBump,
        bumpScale: 0.025,
        roughnessMap: asphaltRough,
        roughness: 0.88,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        side: THREE.DoubleSide,
      })
    );
    shoulderMesh.receiveShadow = true;
    hkMesh.receiveShadow = true;
    hrMesh.receiveShadow = true;
    worldGroup.add(shoulderMesh, hkMesh, hrMesh);
  }

  // Smooth circular intersection caps where roads meet
  const junctions = Array.from(junctionCounts.values()).filter((j) => j.count >= 2);
  if (junctions.length > 0) {
    const discGeo = new THREE.CircleGeometry(1, 14);
    discGeo.rotateX(-Math.PI / 2);
    const jInst = new THREE.InstancedMesh(
      discGeo,
      new THREE.MeshStandardMaterial({ color: 0x333b46, roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -4 }),
      junctions.length
    );
    junctions.forEach((j, i) => {
      dummy.position.set(j.x, j.width >= 12 ? 0.52 : 0.22, j.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(j.width * 0.58, 1, j.width * 0.58);
      dummy.updateMatrix();
      jInst.setMatrixAt(i, dummy.matrix);
    });
    jInst.instanceMatrix.needsUpdate = true;
    worldGroup.add(jInst);
  }

  // Grounded red entrance bollards ONLY well inside narrow shortcut lanes (never on main highway asphalt!)
  const bollardTransforms = [];
  for (const sc of shortcutRoads) {
    if (sc.allowLargeCars || sc.points.length < 2) continue;
    const [x0, z0] = sc.points[0];
    const [x1, z1] = sc.points[1];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    if (len < 16) continue;
    const inset = 11.5;
    const bx0 = x0 + (dx / len) * inset;
    const bz0 = z0 + (dz / len) * inset;
    // Skip if still within clearance of any highway/town road centerline
    let tooClose = false;
    for (const r of [...highways, ...townRoads]) {
      for (let i = 0; i < r.points.length - 1; i += 1) {
        const d = Math.sqrt(distToSegmentSq(bx0, bz0, r.points[i][0], r.points[i][1], r.points[i + 1][0], r.points[i + 1][1]));
        if (d < r.width / 2 + 2.5) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) break;
    }
    if (tooClose) continue;
    const nx = -dz / len;
    const nz = dx / len;
    for (const side of [-1, 1]) {
      bollardTransforms.push({
        x: bx0 + nx * side * (sc.width * 0.48),
        z: bz0 + nz * side * (sc.width * 0.48),
      });
    }
  }
  if (bollardTransforms.length > 0) {
    const bInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.14, 0.18, 0.9, 8),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 }),
      bollardTransforms.length
    );
    bollardTransforms.forEach((b, i) => {
      dummy.position.set(b.x, 0.45, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      bInst.setMatrixAt(i, dummy.matrix);
    });
    bInst.instanceMatrix.needsUpdate = true;
    worldGroup.add(bInst);
  }

  // 3. Rivers & Ponds — lightweight animated Fresnel + ripple normal + caustics water shader!
  const waterCausticsTex = createWaterCausticsTexture();
  const waterUniforms = {
    uTime: { value: 0 },
    uNormalMap: { value: waterNormalTex },
    uCausticsMap: { value: waterCausticsTex },
    uSunDir: { value: new THREE.Vector3(0.55, 0.62, 0.45).normalize() },
    uFogColor: { value: new THREE.Color(0xdce7f0) },
    uFogDensity: { value: 0.0011 },
    uNight: { value: 0.0 },
  };
  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    transparent: true,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uNormalMap;
      uniform sampler2D uCausticsMap;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uNight;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        // World-space UVs keep ripple & caustic scale uniform across all rivers and ponds!
        vec2 wuv = vWorldPos.xz * 0.035;
        vec3 n1 = texture2D(uNormalMap, wuv + vec2(uTime * 0.042, uTime * 0.024)).rgb * 2.0 - 1.0;
        vec3 n2 = texture2D(uNormalMap, wuv * 1.45 - vec2(uTime * 0.031, -uTime * 0.037)).rgb * 2.0 - 1.0;
        vec3 N = normalize(vec3((n1.x + n2.x) * 0.32, 1.0, (n1.y + n2.y) * 0.32));
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Shallow turquoise bank tint vs deep river sapphire
        float bankEdge = 1.0 - smoothstep(0.0, 0.28, min(vUv.x, 1.0 - vUv.x));
        vec3 deepCol = mix(vec3(0.03, 0.34, 0.56), vec3(0.02, 0.11, 0.22), uNight);
        vec3 shallowCol = mix(vec3(0.08, 0.62, 0.72), vec3(0.04, 0.18, 0.28), uNight);
        vec3 baseCol = mix(deepCol, shallowCol, bankEdge * 0.72);

        // Animated sunlit caustics shimmering beneath ripples
        vec2 cuv1 = vWorldPos.xz * 0.07 + N.xz * 0.14 + vec2(uTime * 0.055, uTime * 0.032);
        vec2 cuv2 = vWorldPos.xz * 0.095 - N.xz * 0.12 - vec2(uTime * 0.038, -uTime * 0.048);
        vec3 caust = texture2D(uCausticsMap, cuv1).rgb * texture2D(uCausticsMap, cuv2).rgb;
        float caustStrength = mix(0.65 + bankEdge * 0.55, 0.14, uNight);
        baseCol += vec3(0.45, 0.92, 1.0) * caust * caustStrength;

        // Fresnel sky rim reflection + soft sun specular sparkle glint
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 skyRefl = mix(vec3(0.68, 0.86, 0.98), vec3(0.09, 0.16, 0.30), uNight);
        vec3 col = mix(baseCol, skyRefl, fresnel * 0.62);

        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 64.0);
        col += mix(vec3(1.0, 0.94, 0.78), vec3(0.45, 0.6, 0.95), uNight) * spec * mix(0.95, 0.28, uNight);

        // Distance-matched FogExp2 so far rivers blend into horizon haze
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, mix(0.91, 0.84, bankEdge * 0.25));
      }
    `,
  });
  const bankMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    color: 0x9b8059,
    normalMap: groundNormal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.96,
    side: THREE.DoubleSide,
  });

  for (const rv of osmRivers) {
    if (!rv.points || rv.points.length < 2) continue;
    const bankMesh = new THREE.Mesh(
      buildRoadRibbonGeometry([{ points: rv.points, width: (rv.width || 24) + 8 }], 0.015, 26),
      bankMat
    );
    const riverMesh = new THREE.Mesh(
      buildRoadRibbonGeometry([{ points: rv.points, width: rv.width || 24 }], 0.032, 22),
      waterMat
    );
    worldGroup.add(bankMesh, riverMesh);
    waterMeshes.push(riverMesh);

    const mid = rv.points[Math.floor(rv.points.length / 2)];
    const rLabel = rv.name && rv.name.toLowerCase().includes('river') ? rv.name : `${rv.name || 'Kuchinda'} River`;
    const rSprite = createLabelSprite(rLabel, { bg: 'rgba(3,105,161,0.9)', fg: '#e0f2fe', border: '#38bdf8', scale: 0.98 });
    rSprite.position.set(mid[0], 5.6, mid[1]);
    worldGroup.add(rSprite);
    labelSprites.push({ sprite: rSprite, x: mid[0], z: mid[1] });
  }

  // Official Ponds (strictly off driving lanes)
  for (const bpPond of osmPonds) {
    const rim = new THREE.Mesh(new THREE.CircleGeometry(bpPond.radius + 2.4, 24), bankMat);
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(bpPond.x, 0.01, bpPond.z);
    const pond = new THREE.Mesh(new THREE.CircleGeometry(bpPond.radius, 24), waterMat);
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(bpPond.x, 0.04, bpPond.z);
    worldGroup.add(rim, pond);
    waterMeshes.push(pond);
    const pSprite = createLabelSprite(bpPond.name, { bg: 'rgba(3,105,161,0.86)', border: '#38bdf8', scale: 0.85 });
    pSprite.position.set(bpPond.x, 4.0, bpPond.z);
    worldGroup.add(pSprite);
    labelSprites.push({ sprite: pSprite, x: bpPond.x, z: bpPond.z });
  }

  // 4. Intact Bridges (Kuchinda Bridge, Saida Bridge, Satkama Bridge) with piers, deck & railings
  const bpDeckMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.86 });
  const bpRailMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45, metalness: 0.25 });
  const bpPierMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92 });
  for (const br of osmBridges) {
    const dx = br.x2 - br.x1;
    const dz = br.z2 - br.z1;
    const len = Math.hypot(dx, dz);
    // In Three.js (+Y up), local +Z rotates to (sin(a), 0, cos(a)) → MUST use +Math.atan2(dx, dz)!
    const angle = Math.atan2(dx, dz);
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const cx = (br.x1 + br.x2) / 2;
    const cz = (br.z1 + br.z2) / 2;
    const bGrp = new THREE.Group();
    bGrp.position.set(cx, 0, cz);
    bGrp.rotation.y = angle;
    // Smooth flush deck aligned with highway asphalt (y = 0.56; top surface at y = 0.62, zero sideways lip/wall!)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(br.width, 0.24, len + 8), bpDeckMat);
    deck.position.y = 0.50;
    deck.receiveShadow = true;
    deck.castShadow = false;
    // Subtle asphalt curb/side railings strictly along outer left/right edges (ends completely open!)
    const railOffset = br.width / 2 + 0.18;
    const railL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.15, len), bpRailMat);
    railL.position.set(-railOffset, 1.18, 0);
    const railR = railL.clone();
    railR.position.x = railOffset;
    bGrp.add(deck, railL, railR);
    for (const pz of [-len * 0.34, 0, len * 0.34]) {
      for (const px of [-br.width * 0.34, br.width * 0.34]) {
        const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 2.2, 10), bpPierMat);
        pier.position.set(px, -0.7, pz);
        bGrp.add(pier);
      }
    }
    worldGroup.add(bGrp);
    bridgeDecks.push({ x1: br.x1, z1: br.z1, x2: br.x2, z2: br.z2, halfW: br.width / 2 + 2.2 });
    // Properly rotated physics side railings ONLY (open straight through bridge ends for smooth driving!)
    for (const side of [-1, 1]) {
      const localX = side * railOffset;
      bridgeRailColliders.push({
        x: cx + localX * cosA,
        z: cz - localX * sinA,
        hw: 0.25,
        hd: len * 0.48,
        yaw: angle,
        h: 1.5,
      });
    }
    const bSprite = createLabelSprite(br.name, { bg: 'rgba(15,23,42,0.92)', fg: '#e0f2fe', border: '#38bdf8', scale: 1.05 });
    bSprite.position.set(cx, 6.2, cz);
    worldGroup.add(bSprite);
    labelSprites.push({ sprite: bSprite, x: cx, z: cz });
  }

  // 5. Iconic Broken Jhulen Pole / Jhulenpool snapped bridge landmark!
  if (brokenBridgeData) {
    buildBrokenSuspensionBridge(worldGroup, brokenBridgeData, brokenBridgeGaps, labelSprites);
  }

  // 6. Open Zones (College Field, Kuchinda Kaju Bair, NAC Park, Kuchinda Forest)
  for (const zItem of osmZones) {
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(zItem.radius, 28),
      new THREE.MeshStandardMaterial({ color: zItem.color, roughness: 0.96 })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(zItem.x, 0.015, zItem.z);
    disc.receiveShadow = true;
    worldGroup.add(disc);
    const zSprite = createLabelSprite(zItem.name, { bg: 'rgba(20,83,45,0.9)', border: '#86efac', scale: 0.9 });
    zSprite.position.set(zItem.x, 4.8, zItem.z);
    worldGroup.add(zSprite);
    labelSprites.push({ sprite: zSprite, x: zItem.x, z: zItem.z });
  }

  const forestPlace = (osmData.places || []).find((p) => p.type === 'forest_patch');
  if (forestPlace) {
    const fc = forestPlace.coords;
    const fRadius = forestPlace.radius || 74;
    const patch = new THREE.Mesh(
      new THREE.CircleGeometry(fRadius, 28),
      new THREE.MeshStandardMaterial({ color: 0x315c2b, roughness: 1 })
    );
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(fc.x, 0.01, fc.z);
    worldGroup.add(patch);
    const fSprite = createLabelSprite('Kuchinda Forest', { bg: 'rgba(20,83,45,0.92)', border: '#4ade80', scale: 1.05 });
    fSprite.position.set(fc.x, 11, fc.z);
    worldGroup.add(fSprite);
    labelSprites.push({ sprite: fSprite, x: fc.x, z: fc.z });

    // Only Kuchinda Forest trees (rounded InstancedMesh foliage, zero extra filler houses!)
    const treeCount = 110;
    const tInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.44, 3.2, 8), new THREE.MeshStandardMaterial({ color: 0x5d4037, roughness: 0.94 }), treeCount);
    const cInst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.5, 1), new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.88 }), treeCount);
    for (let i = 0; i < treeCount; i += 1) {
      const ang = (i * 2.39996) % (Math.PI * 2);
      const rad = Math.sqrt((i + 0.5) / treeCount) * (fRadius - 5);
      const tx = fc.x + Math.cos(ang) * rad;
      const tz = fc.z + Math.sin(ang) * rad;
      const sc = 0.85 + (i % 5) * 0.14;
      dummy.position.set(tx, 1.6 * sc, tz);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      tInst.setMatrixAt(i, dummy.matrix);
      dummy.position.set(tx, 4.3 * sc, tz);
      dummy.scale.set(sc * 1.15, sc * 0.85, sc * 1.05);
      dummy.updateMatrix();
      cInst.setMatrixAt(i, dummy.matrix);
    }
    tInst.instanceMatrix.needsUpdate = true;
    cInst.instanceMatrix.needsUpdate = true;
    tInst.castShadow = false;
    cInst.castShadow = false;
    worldGroup.add(tInst, cInst);
  }

  // 7. Core Hub, Locked Adjacency Pairs, Hero Shopfronts & Instanced Town Context
  const buildingRough = createBuildingRoughnessTexture();
  const facadeMats = {
    market: new THREE.MeshStandardMaterial({ map: createBuildingFacadeTexture('market'), normalMap: plasterNormal, roughnessMap: buildingRough, normalScale: new THREE.Vector2(0.42, 0.42), roughness: 0.86 }),
    home2F: new THREE.MeshStandardMaterial({ map: createBuildingFacadeTexture('home2F'), normalMap: plasterNormal, roughnessMap: buildingRough, normalScale: new THREE.Vector2(0.42, 0.42), roughness: 0.88 }),
    shop1F: new THREE.MeshStandardMaterial({ map: createBuildingFacadeTexture('shop1F'), normalMap: plasterNormal, roughnessMap: buildingRough, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.84 }),
    hotel: new THREE.MeshStandardMaterial({ map: createBuildingFacadeTexture('hotel'), normalMap: plasterNormal, roughnessMap: buildingRough, normalScale: new THREE.Vector2(0.36, 0.36), roughness: 0.78 }),
    office: new THREE.MeshStandardMaterial({ map: createBuildingFacadeTexture('office'), normalMap: plasterNormal, roughnessMap: buildingRough, normalScale: new THREE.Vector2(0.34, 0.34), roughness: 0.72, metalness: 0.08 }),
  };
  const roofSlabMat = new THREE.MeshStandardMaterial({ map: createRoofTexture(), normalMap: plasterNormal, roughnessMap: buildingRough, normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.9 });
  const shutterTex = createShutterTexture();

  const kaluPlace = (osmData.places || []).find((p) => p.type === 'open_field');
  let hubPickupRing = null;

  for (const place of osmData.places || []) {
    placesById.set(place.id, place);
    const { x, z } = place.coords;
    const placeId = place.id;
    if (placeId === 'kuchinda_main_market_complex') {
      // Rendered with custom Plot B multi-storey complex & Bus Stop in buildCommercialPlots()
    } else if (placeId === HUB_ID) {
      hubPickupRing = buildAnnapurnaHub(worldGroup, place, shutterTex, shutterNormal, colliders, labelSprites);
    } else if (place.id === 'bindal_tyres') {
      buildBindalTyres(worldGroup, place, colliders, labelSprites);
    } else if (place.type === 'chowk_signal') {
      buildChowkLandmark(worldGroup, place, labelSprites);
    } else if (place.type === 'open_field') {
      const fr = place.radius || 48;
      const field = new THREE.Mesh(new THREE.CircleGeometry(fr, 28), new THREE.MeshStandardMaterial({ color: 0xb7a96c, roughness: 0.98 }));
      field.rotation.x = -Math.PI / 2;
      field.position.set(x, -0.015, z);
      worldGroup.add(field);
      const sp = createLabelSprite(place.name, { bg: 'rgba(133,77,14,0.9)', border: '#fde047', scale: 1.0 });
      sp.position.set(x, 5.2, z);
      worldGroup.add(sp);
      labelSprites.push({ sprite: sp, x, z });
    } else if (place.type === 'forest_patch') {
      // Rendered above with InstancedMesh trees
    } else {
      const style = PLACE_TYPE_STYLE[place.type] || PLACE_TYPE_STYLE.retail;
      buildDistinctBuilding(worldGroup, place, style, colliders, labelSprites, facadeMats, roofSlabMat);
    }
  }

  // Optimized instanced background town houses & roadside trees (5 draw calls total, zero road/pond/landmark overlaps!)
  const mainMarketPos = buildMainMarketNearHospital(worldGroup, osmData.places || [], labelSprites);

  // Build Plots A, B (Biggest Kuchinda Main Market Complex + Bus Stop), and C north of Shri Annapurna Hub!
  const plotCrowds = buildCommercialPlots(worldGroup, facadeMats, roofSlabMat, shutterTex, shutterNormal, colliders, labelSprites);

  const bgStats = buildInstancedTownContext(
    worldGroup,
    allRoads,
    osmData.places || [],
    osmRivers,
    osmPonds,
    osmZones,
    brokenBridgeData,
    roadGrid,
    facadeMats,
    mainMarketPos,
    plotCrowds
  );

  // Hidden placeholder objects expected by engine lifecycle
  const beamGroup = new THREE.Group();
  beamGroup.visible = false;
  const ringMesh = new THREE.Mesh(new THREE.RingGeometry(1, 1.2, 8), new THREE.MeshBasicMaterial());
  ringMesh.visible = false;

  // Instanced roadside streetlights along main corridors (2 draw calls total, warm emissive heads!)
  const streetLampMat = buildInstancedStreetlights(worldGroup, highways);

  const hubDropPos = hubPickupRing ? { x: hubPickupRing.x, z: hubPickupRing.z } : { x: hubPos.x, z: hubPos.z + 9.2 };

  return {
    colliders,
    waterHazards,
    bridgeDecks,
    brokenBridgeGaps,
    shortcuts,
    allRoadSegments,
    highways,
    townRoads,
    shortcutRoads,
    trafficLights: [],
    policeNPCs: [],
    people: [],
    labelSprites,
    forestTrees: [],
    waterMeshes,
    waterNormalTex,
    waterUniforms,
    streetLampMat,
    placesById,
    dropoffs: [],
    waypointBeam: beamGroup,
    ringMesh,
    hubPickupRing,
    pickups: [],
    chunks: [],
    blueprintRivers: osmRivers,
    blueprintBridges: osmBridges,
    blueprintPonds: osmPonds,
    blueprintZones: osmZones,
    brokenJhulenPole: brokenBridgeData,
    groundMat,
    hillMat,
    roadGrid,
    router: { computeRoute: (sx, sz, tx, tz) => [[sx, sz], [tx, tz]] },
    hubPos,
    hubDropPos,
    mainMarketPos,
    plotCrowds,
    kaluPos: kaluPlace ? kaluPlace.coords : { x: -310, z: -240 },
    kaluRadius: kaluPlace?.radius || 48,
    stats: {
      step: 'Step 2 (Hub, Locked Shopfronts & Instanced Town — No Traffic/Pedestrians/Vehicles)',
      parserUsed: osmData.meta?.parserUsed || 'osmtogeojson',
      highways: highways.length,
      townRoads: townRoads.length,
      shortcuts: shortcutRoads.length,
      roads: allRoads.length,
      rivers: osmRivers.length,
      ponds: osmPonds.length,
      bridges: osmBridges.length,
      bgBuildings: bgStats.buildings,
      roadsideTrees: bgStats.trees,
      brokenBridge: brokenBridgeData ? brokenBridgeData.name : 'None',
    },
    bgBuildingColliders: bgStats.colliders || [],
    bridgeRailColliders,
    getNearbyColliders: () => colliders,
    isOverBridgeDeck: (px, pz) => {
      for (let i = 0; i < bridgeDecks.length; i += 1) {
        const br = bridgeDecks[i];
        if (distToSegmentSq(px, pz, br.x1, br.z1, br.x2, br.z2) <= br.halfW * br.halfW) {
          return true;
        }
      }
      return false;
    },
    getBrokenBridgeGapHit: (px, pz) => {
      for (let i = 0; i < brokenBridgeGaps.length; i += 1) {
        const gb = brokenBridgeGaps[i];
        const dx = gb.x2 - gb.x1;
        const dz = gb.z2 - gb.z1;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 1) continue;
        const t = ((px - gb.x1) * dx + (pz - gb.z1) * dz) / lenSq;
        if (t < gb.gapStart || t > gb.gapEnd) continue;
        const cx = gb.x1 + dx * t;
        const cz = gb.z1 + dz * t;
        if (Math.hypot(px - cx, pz - cz) <= gb.halfW) return { name: gb.name, type: 'broken_bridge' };
      }
      return null;
    },
    getWaterHazard: (px, pz) => {
      // Safe when driving on any intact bridge deck!
      for (let i = 0; i < bridgeDecks.length; i += 1) {
        const br = bridgeDecks[i];
        if (distToSegmentSq(px, pz, br.x1, br.z1, br.x2, br.z2) <= br.halfW * br.halfW) return null;
      }
      // Broken bridge gap drop-off triggers water sink!
      for (let i = 0; i < brokenBridgeGaps.length; i += 1) {
        const gb = brokenBridgeGaps[i];
        const dx = gb.x2 - gb.x1;
        const dz = gb.z2 - gb.z1;
        const lenSq = dx * dx + dz * dz;
        if (lenSq >= 1) {
          const t = ((px - gb.x1) * dx + (pz - gb.z1) * dz) / lenSq;
          if (t >= gb.gapStart && t <= gb.gapEnd) {
            const cx = gb.x1 + dx * t;
            const cz = gb.z1 + dz * t;
            if (Math.hypot(px - cx, pz - cz) <= gb.halfW) return { name: gb.name, type: 'broken_bridge' };
          }
        }
      }
      // Ponds / Bandhs
      for (let i = 0; i < osmPonds.length; i += 1) {
        const p = osmPonds[i];
        const r = Math.max(4, p.radius - 1.0);
        if ((px - p.x) * (px - p.x) + (pz - p.z) * (pz - p.z) <= r * r) {
          return { name: p.name, type: 'pond' };
        }
      }
      // Rivers (Kharla / Bhedan)
      for (let i = 0; i < osmRivers.length; i += 1) {
        const rv = osmRivers[i];
        const pts = rv.points;
        if (!pts || pts.length < 2) continue;
        const halfR = Math.max(4, (rv.width || 28) * 0.5 - 1.2);
        const halfRSq = halfR * halfR;
        for (let j = 0; j < pts.length - 1; j += 1) {
          if (distToSegmentSq(px, pz, pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1]) <= halfRSq) {
            const nm = rv.name && rv.name.toLowerCase().includes('river') ? rv.name : `${rv.name || 'Kuchinda'} River`;
            return { name: nm, type: 'river' };
          }
        }
      }
      return null;
    },
    getShortcutAt: () => null,
  };
}

function buildChowkLandmark(worldGroup, place, labelSprites) {
  const { x, z } = place.coords;
  const isRgc = place.id === 'rajiv_gandhi_chowk';
  const r = isRgc ? 2.4 : 2.8;
  const island = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r + 0.35, 0.42, 16),
    new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.85 })
  );
  // Sit cleanly above highway asphalt (y = 0.56) with zero z-fighting or duplicate slabs
  island.position.set(x, 0.78, z);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.9, 2.2, 8), new THREE.MeshStandardMaterial({ color: 0x78350f }));
  ped.position.set(x, 1.9, z);
  const orb = new THREE.Mesh(
    new THREE.OctahedronGeometry(isRgc ? 0.9 : 0.75, 0),
    new THREE.MeshStandardMaterial({ color: isRgc ? 0xef4444 : 0xf59e0b, metalness: 0.55, roughness: 0.25 })
  );
  orb.position.set(x, 3.8, z);
  worldGroup.add(island, ped, orb);

  const sprite = createLabelSprite(place.name, {
    bg: isRgc ? 'rgba(153,27,27,0.94)' : 'rgba(124,45,18,0.9)',
    border: isRgc ? '#fde047' : '#fbbf24',
    scale: isRgc ? 1.0 : 0.9,
  });
  sprite.position.set(x, 7.6, z);
  worldGroup.add(sprite);
  labelSprites.push({ sprite, x, z });
}

function getLandmarkTheme(place) {
  const map = {
    pramin_electronics: { title: 'PRAMIN ELECTRONICS', sub: 'SALES & SERVICE', bg: '#0c4a6e', fg: '#f0f9ff', acc: '#38bdf8', awning: 0x0284c7, roofSign: true },
    sahu_hotel: { title: 'SAHU HOTEL', sub: 'RAJIV GANDHI CHOWK', bg: '#7c2d12', fg: '#fef3c7', acc: '#f59e0b', awning: 0xea580c, roofSign: true },
    mahaveer_furniture: { title: 'MAHAVEER FURNITURE', sub: 'WOOD & STEEL SHOWROOM', bg: '#451a03', fg: '#fef3c7', acc: '#f59e0b', awning: 0x92400e, roofSign: true },
    home_decor: { title: 'HOME DECOR', sub: 'PAINTS & INTERIORS', bg: '#134e4a', fg: '#f0fdfa', acc: '#2dd4bf', awning: 0x0f766e },
    charan_cycle: { title: 'CHARAN CYCLE', sub: 'CYCLES & SPARES', bg: '#7f1d1d', fg: '#fef2f2', acc: '#fbbf24', awning: 0xdc2626 },
    royal_galaxy_hotel: { title: 'HOTEL ROYAL GALAXY', sub: 'AC ROOMS & DINING', bg: '#312e81', fg: '#fef9c3', acc: '#facc15', awning: 0x4338ca, roofSign: true, h: 11.2, w: 11.5 },
    a1_interior: { title: 'A1 INTERIOR', sub: 'MODULAR DESIGN', bg: '#1e293b', fg: '#f8fafc', acc: '#fb923c', awning: 0x475569 },
    sub_collector_office: { title: 'SUB-COLLECTOR OFFICE', sub: 'KUCHINDA • GOVT', bg: '#1e3a8a', fg: '#f8fafc', acc: '#facc15', awning: 0x1d4ed8, portico: true, h: 9.2, w: 12.2 },
    sub_divisional_hospital: { title: 'SDH KUCHINDA', sub: 'SUB-DIVISIONAL HOSPITAL', bg: '#0f172a', fg: '#ffffff', acc: '#ef4444', awning: 0xef4444, h: 9.5, w: 12.5 },
    jay_maa_tvs: { title: 'JAY MAA TVS', sub: 'AUTHORIZED SHOWROOM', bg: '#1e3a8a', fg: '#ffffff', acc: '#38bdf8', awning: 0x2563eb, roofSign: true },
    jay_maa_motors: { title: 'JAY MAA MOTORS', sub: 'MULTI-BRAND AUTO', bg: '#0f172a', fg: '#fef3c7', acc: '#f97316', awning: 0xea580c },
    bazaar_kuchinda: { title: 'BAZAAR KUCHINDA', sub: 'SUPERMARKET', bg: '#14532d', fg: '#fef08a', acc: '#4ade80', awning: 0x16a34a, roofSign: true },
    rasoi_restaurant: { title: 'RASOI RESTAURANT', sub: 'MULTI CUISINE', bg: '#7c2d12', fg: '#fffbeb', acc: '#fb923c', awning: 0xea580c },
    shree_krishna_honda: { title: 'SHREE KRISHNA HONDA', sub: 'SALES & SERVICE', bg: '#991b1b', fg: '#ffffff', acc: '#fca5a5', awning: 0xdc2626, roofSign: true },
    new_bus_stand_kuchinda: { title: 'NEW BUS STAND', sub: 'KUCHINDA TRANSIT HUB', bg: '#0f172a', fg: '#fef08a', acc: '#38bdf8', busStand: true },
    hotel_delux: { title: 'HOTEL DELUX', sub: 'FAMILY RESTAURANT', bg: '#7f1d1d', fg: '#fef3c7', acc: '#fbbf24', awning: 0xb91c1c },
    new_gupta_jewellers: { title: 'NEW GUPTA JEWELLERS', sub: 'HALLMARK GOLD', bg: '#4c0519', fg: '#fef08a', acc: '#facc15', awning: 0x9f1239 },
    ekalavya_school: { title: 'EKALAVYA SCHOOL', sub: 'RESIDENTIAL CAMPUS', bg: '#7c2d12', fg: '#fffbeb', acc: '#fde047', awning: 0xb45309, h: 8.6, w: 13.0 },
    shree_shyam_motors: { title: 'SHREE SHYAM MOTORS', sub: 'BAJAJ SHOWROOM', bg: '#1e3a8a', fg: '#ffffff', acc: '#60a5fa', awning: 0x1d4ed8 },
    shree_balaji_hero: { title: 'SHREE BALAJI HERO', sub: 'AUTOMOBILES', bg: '#991b1b', fg: '#ffffff', acc: '#f87171', awning: 0xdc2626 },
    balmati_nursing_college: { title: 'BALMATI NURSING', sub: 'COLLEGE, KUCHINDA', bg: '#1e3a8a', fg: '#f8fafc', acc: '#7dd3fc', awning: 0x0284c7 },
    rrc_dsc_peo: { title: 'RRC-CUM DSC-PEO', sub: 'KUCHINDA (LAD)', bg: '#334155', fg: '#f8fafc', acc: '#fbbf24', awning: 0x475569 },
    lic_office: { title: "PANDA'S LIC POINT", sub: 'PREMIUM OFFICE', bg: '#1e3a8a', fg: '#fef08a', acc: '#facc15', awning: 0x1d4ed8 },
    big_bowl_cafe: { title: 'BIG BOWL CAFE', sub: 'SNACKS & COFFEE', bg: '#451a03', fg: '#fef3c7', acc: '#fb923c', awning: 0xd97706 },
  };
  return map[place.id] || null;
}

function buildDistinctBuilding(worldGroup, place, baseStyle, colliders, labelSprites, facadeMats, roofSlabMat) {
  const { x, z } = place.coords;
  const theme = getLandmarkTheme(place);
  const style = {
    ...baseStyle,
    w: theme?.w || baseStyle.w,
    d: theme?.d || baseStyle.d,
    h: theme?.h || baseStyle.h,
  };
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  const roofColor = place.type === 'bank' ? getBankColor(place.id) : place.type === 'petrol_pump' ? getPumpColors(place.id).primary : style.roof;

  if (place.type === 'petrol_pump') {
    const colors = getPumpColors(place.id);
    const apron = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.16, 9.6), new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.92 }));
    apron.position.y = 0.08;
    apron.receiveShadow = true;
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.85, 8.2), new THREE.MeshStandardMaterial({ color: colors.primary, roughness: 0.42 }));
    canopy.position.set(0, 4.5, 0);
    canopy.castShadow = true;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(11.3, 0.32, 8.4), new THREE.MeshBasicMaterial({ color: colors.accent }));
    trim.position.set(0, 4.05, 0);
    const pumpTitle = place.id.includes('hp_') ? 'HINDUSTAN PETROLEUM' : place.id.includes('indianoil') ? 'INDIANOIL' : 'SINGHABAHINI BPCL';
    const fascia = new THREE.Mesh(
      new THREE.BoxGeometry(8.8, 0.95, 0.22),
      new THREE.MeshBasicMaterial({ map: createSignTexture(pumpTitle, 'FUEL STATION', '#0f172a', '#ffffff', '#facc15') })
    );
    fascia.position.set(0, 4.6, 4.2);
    grp.add(apron, canopy, trim, fascia);
    const pMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.35, roughness: 0.4 });
    const dispMat = new THREE.MeshStandardMaterial({ color: colors.accent, roughness: 0.5, metalness: 0.2 });
    for (const px of [-4.2, 4.2]) {
      for (const pz of [-2.8, 2.8]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.4, 0.4), pMat);
        pillar.position.set(px, 2.2, pz);
        pillar.castShadow = true;
        grp.add(pillar);
      }
    }
    for (const dx of [-2.2, 2.2]) {
      const disp = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.85, 0.55), dispMat);
      disp.position.set(dx, 1.0, 0);
      disp.castShadow = true;
      grp.add(disp);
    }
    worldGroup.add(grp);
    colliders.push({ x, z, hw: 2.6, hd: 1.2, kind: 'pump', label: place.name });
  } else if (theme?.busStand) {
    const plat = new THREE.Mesh(new THREE.BoxGeometry(16, 0.45, 9.5), new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.9 }));
    plat.position.y = 0.225;
    plat.receiveShadow = true;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.65, 7.6), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.48, metalness: 0.3 }));
    roof.position.set(0, 4.8, -0.4);
    roof.castShadow = true;
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(14.8, 3.8, 0.55), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 }));
    backWall.position.set(0, 2.2, -3.5);
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(11.4, 1.35, 0.24),
      new THREE.MeshBasicMaterial({ map: createSignTexture(theme.title, theme.sub, theme.bg, theme.fg, theme.acc) })
    );
    sign.position.set(0, 5.2, 3.45);
    grp.add(plat, roof, backWall, sign);
    const colMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.4 });
    for (const cx of [-6.4, -2.1, 2.1, 6.4]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 4.5, 8), colMat);
      col.position.set(cx, 2.5, 2.2);
      grp.add(col);
    }
    worldGroup.add(grp);
    colliders.push({ x, z, hw: 8.1, hd: 4.8, kind: 'building', label: place.name });
  } else {
    const facadeMat =
      place.type === 'hotel'
        ? facadeMats.hotel
        : place.type === 'bank' || place.type === 'hospital' || place.type === 'govt_office' || place.type === 'college'
          ? facadeMats.office
          : place.type === 'general_store' || place.type === 'retail' || place.type === 'auto_parts' || place.type === 'supermarket'
            ? facadeMats.shop1F
            : facadeMats.home2F;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(style.w + 0.6, 0.36, style.d + 0.6), new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.94 }));
    plinth.position.y = 0.18;
    plinth.receiveShadow = true;
    const body = new THREE.Mesh(new THREE.BoxGeometry(style.w, style.h, style.d), facadeMat);
    body.position.y = style.h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(style.w + 0.7, 0.54, style.d + 0.7),
      place.type === 'bank' || place.type === 'hospital' ? new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.7 }) : roofSlabMat
    );
    roof.position.y = style.h + 0.27;
    roof.castShadow = true;
    roof.receiveShadow = true;
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(style.w + 0.5, 0.55, style.d + 0.5), new THREE.MeshStandardMaterial({ color: theme?.awning || 0x78716c, roughness: 0.78 }));
    parapet.position.y = style.h + 0.72;
    grp.add(plinth, body, roof, parapet);

    // Subtle rooftop water tank for Kuchinda town authenticity
    if (style.h >= 6.0 && (place.id.charCodeAt(0) % 2 === 0)) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 1.25, 10), new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.65 }));
      tank.position.set(style.w * 0.28, style.h + 1.55, -style.d * 0.22);
      grp.add(tank);
    }

    // Readable front awning + fascia signboard
    if (theme) {
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(style.w - 0.2, 0.28, 1.45),
        new THREE.MeshStandardMaterial({ color: theme.awning, roughness: 0.65 })
      );
      awning.position.set(0, 3.25, style.d / 2 + 0.62);
      awning.rotation.x = 0.14;
      grp.add(awning);

      const signW = Math.min(style.w - 0.3, 9.6);
      const signTex = createSignTexture(theme.title, theme.sub, theme.bg, theme.fg, theme.acc);
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(signW, 1.42, 0.22),
        new THREE.MeshBasicMaterial({ map: signTex })
      );
      sign.position.set(0, Math.min(style.h - 0.9, 4.35), style.d / 2 + 0.16);
      grp.add(sign);

      if (theme.roofSign) {
        const rSign = new THREE.Mesh(
          new THREE.BoxGeometry(signW * 0.96, 1.5, 0.22),
          new THREE.MeshBasicMaterial({ map: signTex })
        );
        rSign.position.set(0, style.h + 1.75, style.d / 2 - 0.25);
        grp.add(rSign);
      }

      if (theme.portico) {
        const portRoof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.4, 2.5), new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.55 }));
        portRoof.position.set(0, 3.9, style.d / 2 + 1.2);
        grp.add(portRoof);
        for (const px of [-2.3, 2.3]) {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 3.8, 8), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 }));
          p.position.set(px, 1.9, style.d / 2 + 2.1);
          grp.add(p);
        }
      }

      if (place.id === 'charan_cycle') {
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.11, 8, 20), new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.65, roughness: 0.3 }));
        wheel.position.set(style.w / 2 - 1.1, 2.3, style.d / 2 + 0.25);
        grp.add(wheel);
      }
    }

    if (place.type === 'hospital') {
      const cMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.52, 0.2), cMat);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.52, 2.1, 0.2), cMat);
      c1.position.set(0, style.h - 1.7, style.d / 2 + 0.22);
      c2.position.set(0, style.h - 1.7, style.d / 2 + 0.22);
      grp.add(c1, c2);
    }
    worldGroup.add(grp);
    colliders.push({ x, z, hw: style.w / 2 + 0.15, hd: style.d / 2 + 0.15, kind: 'building', label: place.name });
  }

  const sprite = createLabelSprite(place.name, { scale: 0.85 });
  sprite.position.set(x, style.h + (theme?.roofSign ? 3.9 : 2.9), z);
  worldGroup.add(sprite);
  labelSprites.push({ sprite, x, z });
}

function buildAnnapurnaHub(worldGroup, place, shutterTex, shutterNormal, colliders, labelSprites) {
  const { x, z } = place.coords;
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  // Ground-level solid plinth + neutral closed lower shops (collision-only, no entry/clipping)
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.36, 9.0), new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.94 }));
  plinth.position.y = 0.18;
  plinth.receiveShadow = true;
  const lower = new THREE.Mesh(new THREE.BoxGeometry(11.6, 4.1, 8.4), new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.86 }));
  lower.position.y = 2.05;
  lower.castShadow = true;
  lower.receiveShadow = true;
  const lowShutterMat = new THREE.MeshStandardMaterial({
    map: shutterTex,
    normalMap: shutterNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    metalness: 0.45,
    roughness: 0.36,
  });
  for (const sx of [-3.3, 0.1, 3.5]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.85, 0.22), lowShutterMat);
    s.position.set(sx, 1.45, 4.24);
    g.add(s);
  }

  // Upper-floor centerpiece QSR (2 open-front glowing shutters above ground level!)
  const upper = new THREE.Mesh(new THREE.BoxGeometry(11.6, 4.4, 8.4), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.68 }));
  upper.position.y = 6.3;
  upper.castShadow = true;
  const warmGlowMat = new THREE.MeshBasicMaterial({ color: 0xfde68a });
  const counterMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.6 });
  for (const bx of [-2.45, 2.45]) {
    const recess = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.75, 0.28), warmGlowMat);
    recess.position.set(bx, 5.85, 4.12);
    // Raised metallic corrugated shutter lip at top of open QSR bay
    const rolledLip = new THREE.Mesh(
      new THREE.BoxGeometry(3.95, 0.42, 0.36),
      new THREE.MeshStandardMaterial({
        map: shutterTex,
        normalMap: shutterNormal,
        normalScale: new THREE.Vector2(1.0, 1.0),
        color: 0xfde68a,
        metalness: 0.55,
        roughness: 0.28,
      })
    );
    rolledLip.position.set(bx, 7.1, 4.25);
    // Sweet display counter silhouette inside upper open front
    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 0.55), counterMat);
    counter.position.set(bx, 4.95, 4.18);
    g.add(recess, rolledLip, counter);
  }

  // Balcony slab + iron railing + striped maroon/saffron overhanging awning
  const balcony = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.38, 1.65), new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.68 }));
  balcony.position.set(0, 4.22, 4.78);
  const railBar = new THREE.Mesh(new THREE.BoxGeometry(12.0, 0.14, 0.14), new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.7, roughness: 0.28 }));
  railBar.position.set(0, 5.15, 5.5);
  const awning = new THREE.Mesh(new THREE.BoxGeometry(12.0, 0.28, 1.95), new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.62 }));
  awning.position.set(0, 7.65, 5.05);
  awning.rotation.x = 0.22;
  const awningTrim = new THREE.Mesh(new THREE.BoxGeometry(12.05, 0.22, 0.2), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
  awningTrim.position.set(0, 7.38, 5.95);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(12.3, 0.58, 9.0), new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.7 }));
  roof.position.y = 8.75;
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(11.9, 0.52, 8.6), new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.65 }));
  parapet.position.y = 9.25;
  const waterTank = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.4, 12), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 }));
  waterTank.position.set(-4.0, 10.1, -2.5);

  // High-contrast centerpiece fascia signboard with warm emissive glow!
  const hubSignTex = createSignTexture('SHRI ANNAPURNA', 'SWEETS & SNACKS • REFILL & PICKUP HUB', '#7c2d12', '#fef3c7', '#facc15');
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(11.2, 2.05, 0.36),
    new THREE.MeshStandardMaterial({
      map: hubSignTex,
      emissiveMap: hubSignTex,
      emissive: new THREE.Color(0xffd27a),
      emissiveIntensity: 0.72,
      roughness: 0.32,
      metalness: 0.15,
    })
  );
  sign.position.set(0, 9.45, 4.42);

  // Warm interior QSR point light glow (subtle, radius 26)
  const warmLight = new THREE.PointLight(0xffb347, 16, 28, 1.5);
  warmLight.position.set(0, 6.2, 6.5);

  g.add(plinth, lower, upper, balcony, railBar, awning, awningTrim, roof, parapet, waterTank, sign, warmLight);
  worldGroup.add(g);
  colliders.push({ x, z, hw: 6.0, hd: 4.5, kind: 'hub_building', label: place.name });

  // Glowing orange Delivery Pickup / Energy Refill Zone ring centered directly in front of Shri Annapurna!
  const drop = { x, z: z + 9.2 };
  const ringGrp = new THREE.Group();
  ringGrp.position.set(drop.x, 0.74, drop.z);
  const outerRing = new THREE.Mesh(
    new THREE.RingGeometry(4.2, 5.2, 36),
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.96, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8 })
  );
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.renderOrder = 10;
  const innerDisc = new THREE.Mesh(
    new THREE.CircleGeometry(4.2, 36),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -7 })
  );
  innerDisc.rotation.x = -Math.PI / 2;
  innerDisc.renderOrder = 9;
  const haloRing = new THREE.Mesh(
    new THREE.RingGeometry(5.5, 6.2, 36),
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.72, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -9 })
  );
  haloRing.rotation.x = -Math.PI / 2;
  haloRing.position.y = 0.03;
  haloRing.renderOrder = 11;
  const glowBand = new THREE.Mesh(
    new THREE.CylinderGeometry(4.4, 4.4, 0.85, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false })
  );
  glowBand.position.y = 0.42;
  glowBand.renderOrder = 12;
  ringGrp.add(outerRing, innerDisc, haloRing, glowBand);
  worldGroup.add(ringGrp);

  const zoneSprite = createLabelSprite('PICKUP & REFILL ZONE', { bg: 'rgba(154,52,18,0.94)', fg: '#fef3c7', border: '#fb923c', scale: 0.78 });
  zoneSprite.position.set(drop.x, 2.8, drop.z);
  worldGroup.add(zoneSprite);
  labelSprites.push({ sprite: zoneSprite, x: drop.x, z: drop.z });

  const sprite = createLabelSprite('Shri Annapurna Sweets & Snacks ★ HUB', { bg: 'rgba(124,45,18,0.96)', fg: '#fef3c7', border: '#facc15', scale: 1.12 });
  sprite.position.set(x, 12.6, z);
  worldGroup.add(sprite);
  labelSprites.push({ sprite, x, z });

  return { group: ringGrp, outerRing, innerDisc, haloRing, x: drop.x, z: drop.z };
}

function buildBindalTyres(worldGroup, place, colliders, labelSprites) {
  const { x, z } = place.coords;
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.34, 8.2), new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.94 }));
  plinth.position.y = 0.17;
  const body = new THREE.Mesh(new THREE.BoxGeometry(9.2, 5.6, 7.6), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.82 }));
  body.position.y = 2.8;
  body.castShadow = true;
  body.receiveShadow = true;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.48, 8.0), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78 }));
  roof.position.y = 5.8;
  const awning = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.28, 1.7), new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.58 }));
  awning.position.set(0, 3.7, 4.55);
  awning.rotation.x = 0.18;
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(8.8, 1.65, 0.28),
    new THREE.MeshBasicMaterial({ map: createSignTexture('BINDAL TYRES', 'AND LUBRICANTS', '#0f172a', '#f8fafc', '#ef4444') })
  );
  sign.position.set(0, 5.1, 3.92);

  // Stacked rubber tyres on both corners of the storefront apron!
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.92, metalness: 0.08 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.75 });
  for (const sx of [-3.6, -2.5, 2.5, 3.6]) {
    const stackH = Math.abs(sx) > 3 ? 4 : 3;
    for (let i = 0; i < stackH; i += 1) {
      const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.19, 8, 16), tyreMat);
      tyre.rotation.x = Math.PI / 2;
      tyre.position.set(sx, 0.2 + i * 0.36, 4.35);
      g.add(tyre);
    }
  }
  // Centre upright display tyre + lubricant oil drums (blue/yellow!)
  const dispTyre = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.22, 10, 20), tyreMat);
  dispTyre.position.set(-1.1, 1.05, 4.05);
  const dispRim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.22, 12), rimMat);
  dispRim.rotation.x = Math.PI / 2;
  dispRim.position.set(-1.1, 1.05, 4.05);
  const drumColors = [0x0284c7, 0xfacc15, 0xef4444];
  drumColors.forEach((col, i) => {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.15, 12), new THREE.MeshStandardMaterial({ color: col, roughness: 0.42, metalness: 0.3 }));
    drum.position.set(0.3 + i * 0.78, 0.62, 4.35);
    g.add(drum);
  });

  g.add(plinth, body, roof, awning, sign, dispTyre, dispRim);
  worldGroup.add(g);
  colliders.push({ x, z, hw: 4.85, hd: 4.2, kind: 'building', label: place.name });
  const sprite = createLabelSprite(place.name, { bg: 'rgba(15,23,42,0.92)', border: '#ef4444', scale: 0.9 });
  sprite.position.set(x, 7.9, z);
  worldGroup.add(sprite);
  labelSprites.push({ sprite, x, z });
}

function buildInstancedTownContext(worldGroup, allRoads, places, rivers, ponds, zones, brokenBridge, roadGrid, facadeMats, mainMarketPos = null, plotCrowds = []) {
  let seed = 202612;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const isInWaterOrZone = (px, pz, pad = 12) => {
    for (const p of ponds) {
      if ((px - p.x) ** 2 + (pz - p.z) ** 2 <= (p.radius + pad) ** 2) return true;
    }
    for (const z of zones) {
      if ((px - z.x) ** 2 + (pz - z.z) ** 2 <= (z.radius + pad * 0.6) ** 2) return true;
    }
    for (const rv of rivers) {
      for (let i = 0; i < rv.points.length - 1; i += 1) {
        if (distToSegmentSq(px, pz, rv.points[i][0], rv.points[i][1], rv.points[i + 1][0], rv.points[i + 1][1]) <= ((rv.width || 26) * 0.6 + pad) ** 2) return true;
      }
    }
    if (brokenBridge) {
      if (distToSegmentSq(px, pz, brokenBridge.coords.x, brokenBridge.coords.z, brokenBridge.endCoords.x, brokenBridge.endCoords.z) <= 28 ** 2) return true;
    }
    if (mainMarketPos && (px - mainMarketPos.x) ** 2 + (pz - mainMarketPos.z) ** 2 <= 30 ** 2) return true;
    for (const cp of plotCrowds || []) {
      const rr = cp.clearRadius || 24;
      if ((px - cp.x) ** 2 + (pz - cp.z) ** 2 <= rr * rr) return true;
    }
    for (const pl of places) {
      const r =
        pl.id === HUB_ID
          ? 36
          : pl.type === 'forest_patch'
            ? (pl.radius || 82) + 8
            : pl.type === 'open_field'
              ? (pl.radius || 48) + 8
              : 20;
      if ((px - pl.coords.x) ** 2 + (pz - pl.coords.z) ** 2 <= r * r) return true;
    }
    return false;
  };

  const bSlots = [[], [], []]; // 0: 1F shop, 1: 2F house, 2: 3F cream apartment
  const tSlots = [];

  for (const r of allRoads) {
    if (r.tier === 'shortcut') continue;
    for (let i = 0; i < r.points.length - 1; i += 1) {
      const [x1, z1] = r.points[i];
      const [x2, z2] = r.points[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 16) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const yaw = -Math.atan2(dx, dz);
      const step = r.tier === 'highway' ? 36 : 30;
      for (let d = step * 0.5; d < len - 6; d += step) {
        const bx = x1 + (dx / len) * d;
        const bz = z1 + (dz / len) * d;
        for (const side of [-1, 1]) {
          const offset = r.width / 2 + 12 + rand() * 5;
          const px = bx + nx * side * offset;
          const pz = bz + nz * side * offset;
          if (Math.hypot(px, pz) > 740) continue;
          if (isInWaterOrZone(px, pz, 10)) continue;
          if (roadGrid.isNearAny(px, pz, 7.8)) continue;

          if (rand() < 0.24 && tSlots.length < 110) {
            tSlots.push({ x: px, z: pz, s: 0.72 + rand() * 0.45 });
          } else {
            const bucket = rand() < 0.42 ? 0 : rand() < 0.8 ? 1 : 2;
            const total = bSlots[0].length + bSlots[1].length + bSlots[2].length;
            if (total >= 520) continue;
            // Avoid clustering too tightly on top of an existing slot
            let dup = false;
            for (const list of bSlots) {
              for (let k = Math.max(0, list.length - 28); k < list.length; k += 1) {
                if ((list[k].x - px) ** 2 + (list[k].z - pz) ** 2 < 165) {
                  dup = true;
                  break;
                }
              }
              if (dup) break;
            }
            if (dup) continue;
            const w = bucket === 0 ? 6.5 + rand() * 2.5 : 7.5 + rand() * 3.0;
            const dp = 6.0 + rand() * 2.2;
            const h = bucket === 0 ? 3.8 + rand() * 1.1 : bucket === 1 ? 6.0 + rand() * 1.4 : 8.2 + rand() * 1.8;
            bSlots[bucket].push({ x: px, z: pz, w, d: dp, h, yaw });
          }
        }
      }
    }
  }

  const dummy = new THREE.Object3D();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const bgRoofMat = new THREE.MeshStandardMaterial({ color: 0x9b958a, roughness: 0.88 });
  const makeMultiMat = (wallMat) => [wallMat, wallMat, bgRoofMat, bgRoofMat, wallMat, wallMat];
  const bMats = [
    makeMultiMat(new THREE.MeshStandardMaterial({ map: facadeMats.shop1F.map, color: 0xefe5d5, roughness: 0.88 })),
    makeMultiMat(new THREE.MeshStandardMaterial({ map: facadeMats.home2F.map, color: 0xe8e2d8, roughness: 0.9 })),
    makeMultiMat(new THREE.MeshStandardMaterial({ map: facadeMats.hotel.map, color: 0xe6e8eb, roughness: 0.84 })),
  ];

  let buildingCount = 0;
  bSlots.forEach((list, idx) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(unitBox, bMats[idx], list.length);
    list.forEach((b, i) => {
      dummy.position.set(b.x, b.h / 2, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = false;
    inst.receiveShadow = true;
    worldGroup.add(inst);
    buildingCount += list.length;
  });

  if (tSlots.length > 0) {
    const tInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.38, 2.8, 7), new THREE.MeshStandardMaterial({ color: 0x5d4037, roughness: 0.94 }), tSlots.length);
    const cInst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.2, 1), new THREE.MeshStandardMaterial({ color: 0x3b7a3d, roughness: 0.88 }), tSlots.length);
    tSlots.forEach((t, i) => {
      dummy.position.set(t.x, 1.4 * t.s, t.z);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      tInst.setMatrixAt(i, dummy.matrix);
      dummy.position.set(t.x, 3.8 * t.s, t.z);
      dummy.scale.set(t.s * 1.1, t.s * 0.85, t.s);
      dummy.updateMatrix();
      cInst.setMatrixAt(i, dummy.matrix);
    });
    tInst.instanceMatrix.needsUpdate = true;
    cInst.instanceMatrix.needsUpdate = true;
    worldGroup.add(tInst, cInst);
  }

  const bgColliders = bSlots.flat().map((b) => ({
    x: b.x,
    z: b.z,
    hw: b.w / 2,
    hd: b.d / 2,
    yaw: b.yaw,
    h: b.h,
  }));
  return { buildings: buildingCount, trees: tSlots.length, colliders: bgColliders };
}

function buildInstancedStreetlights(worldGroup, highways) {
  const spots = [];
  for (const r of highways) {
    for (let i = 0; i < r.points.length - 1; i += 1) {
      const [x1, z1] = r.points[i];
      const [x2, z2] = r.points[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 30) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const side = i % 2 === 0 ? 1 : -1;
      const step = 64;
      for (let d = 16; d < len - 12; d += step) {
        if (spots.length >= 96) break;
        const px = x1 + (dx / len) * d + nx * side * (r.width / 2 + 1.9);
        const pz = z1 + (dz / len) * d + nz * side * (r.width / 2 + 1.9);
        spots.push({ x: px, z: pz });
      }
    }
  }
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: new THREE.Color(0xffb347),
    emissiveIntensity: 0.45,
    roughness: 0.25,
  });
  if (!spots.length) return lampMat;

  const poleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.11, 0.16, 6.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 }),
    spots.length
  );
  const bulbInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 8, 6), lampMat, spots.length);
  const dummy = new THREE.Object3D();
  spots.forEach((s, i) => {
    dummy.position.set(s.x, 3.1, s.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(s.x, 6.3, s.z);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(i, dummy.matrix);
  });
  poleInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  worldGroup.add(poleInst, bulbInst);
  return lampMat;
}

/**
 * Busy Main Market placed right near Sub Divisional Hospital Kuchinda
 * (keeping Hospital ambulance driveway & Bazaar Kuchinda near Rasoi completely clear!).
 */
function buildMainMarketNearHospital(worldGroup, places, labelSprites) {
  const sdh = places.find((p) => p.id === 'sub_divisional_hospital');
  const mx = sdh ? sdh.coords.x + 22 : 24;
  const mz = sdh ? sdh.coords.z - 22 : -44;
  const grp = new THREE.Group();
  grp.position.set(mx, 0, mz);

  const plaza = new THREE.Mesh(
    new THREE.BoxGeometry(22, 0.24, 15),
    new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.94 })
  );
  plaza.position.y = 0.12;
  plaza.receiveShadow = true;
  grp.add(plaza);

  const canopyColors = [0xea580c, 0x0284c7, 0x16a34a, 0xdc2626, 0xf59e0b, 0x7c3aed];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
  const tableMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 });

  let ci = 0;
  for (const rz of [-4.2, 4.2]) {
    for (const cx of [-6.8, 0, 6.8]) {
      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(5.2, 0.28, 3.6),
        new THREE.MeshStandardMaterial({ color: canopyColors[ci % canopyColors.length], roughness: 0.65 })
      );
      canopy.position.set(cx, 3.1, rz);
      canopy.rotation.x = rz > 0 ? -0.14 : 0.14;
      const table = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.95, 1.9), tableMat);
      table.position.set(cx, 0.65, rz);
      grp.add(canopy, table);
      for (const px of [-2.2, 2.2]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.0, 6), poleMat);
        pole.position.set(cx + px, 1.6, rz);
        grp.add(pole);
      }
      ci += 1;
    }
  }

  const mSign = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 1.65, 0.3),
    new THREE.MeshStandardMaterial({
      map: createSignTexture('MAIN MARKET', 'NEAR SDH HOSPITAL • KUCHINDA', '#14532d', '#fef08a', '#4ade80'),
      roughness: 0.4,
    })
  );
  mSign.position.set(0, 5.2, 0);
  const sPost = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 5.0, 8), poleMat);
  sPost.position.set(0, 2.5, 0);
  grp.add(sPost, mSign);
  worldGroup.add(grp);

  const sprite = createLabelSprite('Main Market (Hospital Rd)', { bg: 'rgba(20,83,45,0.94)', fg: '#fef08a', border: '#4ade80', scale: 0.96 });
  sprite.position.set(mx, 7.6, mz);
  worldGroup.add(sprite);
  labelSprites.push({ sprite, x: mx, z: mz });

  return { x: mx, z: mz };
}

function buildBrokenSuspensionBridge(worldGroup, place, brokenBridgeGaps, labelSprites) {
  const { coords, endCoords, width = 9 } = place;
  const dx = endCoords.x - coords.x;
  const dz = endCoords.z - coords.z;
  const len = Math.hypot(dx, dz);
  // Align local +Z straight along the end-of-road approach vector!
  const angle = Math.atan2(dx, dz);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const cx = (coords.x + endCoords.x) / 2;
  const cz = (coords.z + endCoords.z) / 2;

  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  grp.rotation.y = angle;

  const deckMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 });
  const rustMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, metalness: 0.4, roughness: 0.82 });

  // Snapped concrete deck halves with visible central river gap & tilted broken girder!
  const halfLen = len * 0.34;
  const southDeck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.55, halfLen), deckMat);
  southDeck.position.set(0, 0.8, -len / 2 + halfLen / 2);
  southDeck.rotation.x = 0.08;
  const northDeck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.55, halfLen), deckMat);
  northDeck.position.set(0, 0.8, len / 2 - halfLen / 2);
  northDeck.rotation.x = -0.09;
  const snappedGirder = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.45, len * 0.24), rustMat);
  snappedGirder.position.set(0.5, 0.2, 0);
  snappedGirder.rotation.set(0.28, 0.14, 0.1);
  grp.add(southDeck, northDeck, snappedGirder);

  // Suspension steel towers grounded with concrete piers
  for (const tz of [-len * 0.42, len * 0.42]) {
    for (const tx of [-width / 2 - 0.35, width / 2 + 0.35]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.65, 10.2, 0.65), steelMat);
      tower.position.set(tx, 5.1, tz);
      const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 2.2, 8), deckMat);
      pier.position.set(tx, -0.4, tz);
      grp.add(tower, pier);
    }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(width + 1.4, 0.55, 0.55), steelMat);
    cross.position.set(0, 9.8, tz);
    grp.add(cross);
  }
  for (const side of [-1, 1]) {
    const xPos = side * (width / 2 + 0.35);
    const pts1 = [new THREE.Vector3(xPos, 9.8, -len * 0.42), new THREE.Vector3(xPos, 5.2, -len * 0.2), new THREE.Vector3(xPos, 1.2, -len * 0.04)];
    const pts2 = [new THREE.Vector3(xPos, 9.8, len * 0.42), new THREE.Vector3(xPos, 4.9, len * 0.18), new THREE.Vector3(xPos, 1.8, len * 0.06)];
    grp.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts1), 12, 0.13, 6, false), rustMat),
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts2), 12, 0.13, 6, false), rustMat)
    );
  }
  worldGroup.add(grp);

  // Grounded warning signboard on the side shoulder (perpendicular to the road end, never blocking approach!)
  const sideX = coords.x + (width / 2 + 4.4) * cosA;
  const sideZ = coords.z - (width / 2 + 4.4) * sinA;
  const signPost = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.2, 8), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
  signPost.position.set(sideX, 2.1, sideZ);
  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(7.8, 1.9, 0.25),
    new THREE.MeshBasicMaterial({ map: createSignTexture('BROKEN JHULEN POLE', 'END OF ROAD • CLOSED', '#7f1d1d', '#fef08a', '#ef4444') })
  );
  signBoard.position.set(sideX, 4.3, sideZ);
  signBoard.rotation.y = angle + Math.PI;
  worldGroup.add(signPost, signBoard);

  brokenBridgeGaps.push({
    id: place.id,
    name: place.name,
    x1: coords.x,
    z1: coords.z,
    x2: endCoords.x,
    z2: endCoords.z,
    halfW: width / 2 + 1.0,
    gapStart: 0.33,
    gapEnd: 0.67,
  });

  const sprite = createLabelSprite('⚠ BROKEN JHULEN POLE / JHULENPOOL', { bg: 'rgba(127,29,29,0.95)', fg: '#fef08a', border: '#ef4444', scale: 1.08 });
  sprite.position.set(cx, 12.6, cz);
  worldGroup.add(sprite);
  labelSprites.push({ sprite, x: cx, z: cz });
}

/**
 * Three Roadside Commercial Plots North-West of Shri Annapurna Hub:
 *  - Plot A ({ x: 20, z: -176 }): Pawan Garments (Mobile, Pharmacy, Hardware)
 *  - Plot B ({ x: 27.2, z: -84 }): BIGGEST Kuchinda Main Market Complex + Bus Stop on Bypass Rd
 *  - Plot C ({ x: -16, z: -69 }): Lower Junction Corner Commercial Shops (Grocery, Medico, Electronics)
 */
function buildCommercialPlots(worldGroup, facadeMats, roofSlabMat, shutterTex, shutterNormal, colliders, labelSprites) {
  const shutterMat = new THREE.MeshStandardMaterial({
    map: shutterTex,
    normalMap: shutterNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    metalness: 0.45,
    roughness: 0.36,
  });
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.4 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  const parkedCarColors = [0xd93829, 0xf8fafc, 0x0284c7, 0xf59e0b];

  const addParkedScooterOrCar = (parent, px, pz, yaw, isCar, colorHex) => {
    const v = new THREE.Group();
    v.position.set(px, 0.08, pz);
    v.rotation.y = yaw;
    if (isCar) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.68, 3.8), new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.3, metalness: 0.5 }));
      b.position.y = 0.58;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.52, 1.9), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.85 }));
      cab.position.set(0, 1.12, -0.15);
      v.add(b, cab);
    } else {
      const sc = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.62, 1.45), new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.32, metalness: 0.45 }));
      sc.position.y = 0.55;
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.25, 0.25), poleMat);
      st.position.set(0, 0.98, 0.45);
      v.add(sc, st);
    }
    parent.add(v);
  };

  // --- PLOT B: BIGGEST KUCHINDA MAIN MARKET COMPLEX & BUS STOP (replaces single small white house!) ---
  const bx = 27.2;
  const bz = -84;
  const bYaw = 0.34;
  const bGrp = new THREE.Group();
  bGrp.position.set(bx, 0, bz);
  bGrp.rotation.y = bYaw;

  // Ground plaza apron (raised cleanly above grass, strictly inside the trapezoidal plot between Deogarh Rd & Bypass Rd)
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(18.5, 0.24, 33.5), new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.94 }));
  plaza.position.y = 0.12;
  plaza.receiveShadow = true;
  bGrp.add(plaza);

  // Main 3-storey central market building
  const coreH = 11.4;
  const core = new THREE.Mesh(new THREE.BoxGeometry(12.2, coreH, 16.4), facadeMats.market);
  core.position.set(-1.1, coreH / 2 + 0.15, 0);
  core.castShadow = true;
  core.receiveShadow = true;
  const coreRoof = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.58, 17.0), roofSlabMat);
  coreRoof.position.set(-1.1, coreH + 0.42, 0);
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.65, 16.8), new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.62 }));
  parapet.position.set(-1.1, coreH + 0.9, 0);
  bGrp.add(core, coreRoof, parapet);

  // North & South connected 2-storey retail shutter-shop wings
  const wingColors = [0xea580c, 0x0284c7, 0x16a34a, 0xd97706];
  for (const [wz, labelTitle, subTitle, accColor] of [
    [-11.2, 'QUALITY COLLECTION', 'FASHION & GARMENTS', '#facc15'],
    [11.2, 'GUPTA BOOK STORE', 'BOOKS & STATIONERY', '#4ade80'],
  ]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(11.4, 7.2, 6.4), facadeMats.home2F);
    wing.position.set(-1.1, 3.75, wz);
    wing.castShadow = true;
    const wRoof = new THREE.Mesh(new THREE.BoxGeometry(11.9, 0.45, 6.9), roofSlabMat);
    wRoof.position.set(-1.1, 7.55, wz);
    const wSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 1.35, 5.8),
      new THREE.MeshBasicMaterial({ map: createSignTexture(labelTitle, subTitle, '#0f172a', '#ffffff', accColor) })
    );
    wSign.position.set(4.7, 4.9, wz);
    bGrp.add(wing, wRoof, wSign);
  }

  // Row of colorful ground-floor shutter shops + awnings along the main eastern Bypass Rd frontage!
  for (let s = 0; s < 5; s += 1) {
    const sz = -10.8 + s * 5.4;
    const shut = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.8, 3.2), shutterMat);
    shut.position.set(5.05, 1.6, sz);
    const aw = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.22, 3.9),
      new THREE.MeshStandardMaterial({ color: wingColors[s % wingColors.length], roughness: 0.62 })
    );
    aw.position.set(5.85, 3.45, sz);
    aw.rotation.z = -0.2;
    bGrp.add(shut, aw);
  }

  // Rooftop water tanks & iconic central market fascia signboards (readable from BOTH highways!)
  for (const tz of [-5.2, 5.2]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 1.35, 10), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 }));
    tank.position.set(-3.2, coreH + 1.85, tz);
    bGrp.add(tank);
  }
  const mainSignTex = createSignTexture('KUCHINDA MAIN MARKET', 'COMMERCIAL COMPLEX • BUS STOP', '#0c4a6e', '#fef08a', '#38bdf8');
  const eastSign = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.1, 13.8), new THREE.MeshBasicMaterial({ map: mainSignTex }));
  eastSign.position.set(5.15, coreH + 1.8, 0);
  const westSign = eastSign.clone();
  westSign.position.x = -7.35;
  bGrp.add(eastSign, westSign);

  // Market forecourt streetlights
  for (const lz of [-13.5, 0, 13.5]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.8, 6), poleMat);
    pole.position.set(7.6, 2.9, lz);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 5), lampMat);
    bulb.position.set(7.6, 5.95, lz);
    bGrp.add(pole, bulb);
  }

  // Parked scooters & cars along north/south forecourt ends
  addParkedScooterOrCar(bGrp, 6.4, -13.2, Math.PI / 2, false, 0xea580c);
  addParkedScooterOrCar(bGrp, 6.4, -11.4, Math.PI / 2, false, 0x0284c7);
  addParkedScooterOrCar(bGrp, 6.4, 11.4, Math.PI / 2, false, 0x16a34a);
  addParkedScooterOrCar(bGrp, 6.8, 14.5, 0, true, parkedCarColors[0]);
  addParkedScooterOrCar(bGrp, -5.0, 15.2, Math.PI / 2, true, parkedCarColors[1]);

  worldGroup.add(bGrp);
  // Solid Plot B market building collider
  colliders.push({ x: bx, z: bz, hw: 6.2, hd: 14.2, kind: 'building', label: 'Kuchinda Main Market Complex' });

  // Dedicated KUCHINDA MARKET BUS STOP shelter along eastern Bypass Rd edge of Plot B!
  const bsx = 37.8;
  const bsz = -81.0;
  const bsGrp = new THREE.Group();
  bsGrp.position.set(bsx, 0, bsz);
  bsGrp.rotation.y = 0.29;
  const bsPad = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.24, 9.2), plinthMat);
  bsPad.position.y = 0.12;
  const bsBack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.8, 8.6), new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.6 }));
  bsBack.position.set(-1.2, 1.5, 0);
  const bsRoof = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.34, 9.2), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.45, metalness: 0.35 }));
  bsRoof.position.set(0.1, 3.05, 0);
  const bsTrim = new THREE.Mesh(new THREE.BoxGeometry(3.28, 0.16, 9.26), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
  bsTrim.position.set(0.1, 2.88, 0);
  const bsBench = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.48, 6.2), new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.72 }));
  bsBench.position.set(-0.55, 0.46, 0);
  const bsSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 1.15, 7.6),
    new THREE.MeshBasicMaterial({ map: createSignTexture('KUCHINDA MARKET BUS STOP', '10s CITY BUS SERVICE', '#0f172a', '#fde047', '#38bdf8') })
  );
  bsSign.position.set(1.55, 3.4, 0);
  // Road lay-by yellow dashed marking along Bypass Rd curb (non-blocking flush strip)
  const layby = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 14.0),
    new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.78, polygonOffset: true, polygonOffsetFactor: -6 })
  );
  layby.rotation.x = -Math.PI / 2;
  layby.position.set(2.45, 0.59, 0);
  bsGrp.add(bsPad, bsBack, bsRoof, bsTrim, bsBench, bsSign, layby);
  for (const bzPost of [-3.9, 3.9]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.9, 6), poleMat);
    p.position.set(1.2, 1.5, bzPost);
    bsGrp.add(p);
  }
  worldGroup.add(bsGrp);

  const mktSprite = createLabelSprite('★ Kuchinda Main Market Complex & Bus Stop', { bg: 'rgba(12,74,110,0.96)', fg: '#fef08a', border: '#38bdf8', scale: 1.08 });
  mktSprite.position.set(bx, 15.8, bz);
  worldGroup.add(mktSprite);
  labelSprites.push({ sprite: mktSprite, x: bx, z: bz });

  // Helper for Plot A & Plot C 2-storey roadside commercial strips
  const buildCommercialStrip = (cx, cz, yaw, labelName, shops) => {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = yaw;
    const totalLen = shops.length * 6.4 + 2;
    const apron = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.22, totalLen + 2), plinthMat);
    apron.position.y = 0.11;
    g.add(apron);
    shops.forEach((sh, idx) => {
      const sz = -totalLen / 2 + 4.2 + idx * 6.4;
      const b = new THREE.Mesh(new THREE.BoxGeometry(8.2, 6.8, 5.8), facadeMats.shop1F);
      b.position.set(0, 3.55, sz);
      b.castShadow = true;
      const rf = new THREE.Mesh(new THREE.BoxGeometry(8.7, 0.42, 6.3), roofSlabMat);
      rf.position.set(0, 7.1, sz);
      const aw = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.2, 5.5), new THREE.MeshStandardMaterial({ color: sh.color, roughness: 0.6 }));
      aw.position.set(4.5, 3.25, sz);
      aw.rotation.z = -0.2;
      const shut = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.65, 3.6), shutterMat);
      shut.position.set(4.12, 1.5, sz);
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 1.25, 5.2),
        new THREE.MeshBasicMaterial({ map: createSignTexture(sh.title, sh.sub, sh.bg, '#ffffff', '#facc15') })
      );
      sign.position.set(4.2, 4.7, sz);
      g.add(b, rf, aw, shut, sign);
    });
    addParkedScooterOrCar(g, 5.1, -totalLen * 0.25, 0, false, 0x0284c7);
    worldGroup.add(g);
    colliders.push({ x: cx, z: cz, hw: 4.4, hd: totalLen * 0.46, kind: 'building', label: labelName });

    const sp = createLabelSprite(labelName, { bg: 'rgba(15,23,42,0.9)', fg: '#fef3c7', border: '#fbbf24', scale: 0.86 });
    sp.position.set(cx, 10.2, cz);
    worldGroup.add(sp);
    labelSprites.push({ sprite: sp, x: cx, z: cz });
  };

  // --- PLOT A (Pawan Garments — West of Deogarh Rd fork) ---
  buildCommercialStrip(20, -176, 0.48, 'Pawan Garments', [
    { title: 'MOBILE ZONE', sub: 'SALES & REPAIR', bg: '#0c4a6e', color: 0x0284c7 },
    { title: 'OM MEDICOS', sub: '24H PHARMACY', bg: '#14532d', color: 0x16a34a },
    { title: 'KUCHINDA HARDWARE', sub: 'PAINTS & TOOLS', bg: '#7c2d12', color: 0xea580c },
  ]);

  // --- PLOT C (Lower Junction Corner Commercial Shops — SW corner at Deogarh Rd × Bazar Rd) ---
  buildCommercialStrip(-16, -69, 0.32, 'Junction Corner Shops', [
    { title: 'DESH DUKAN', sub: 'GENERAL & GROCERY', bg: '#78350f', color: 0xd97706 },
    { title: 'AHAR KENDRA', sub: '5 RUPEES MEALS', bg: '#14532d', color: 0x15803d },
    { title: 'BALAK ELECTRONICS', sub: 'TV • FAN • APPLIANCES', bg: '#1e3a8a', color: 0x2563eb },
  ]);

  // Return crowd & clearance specs for PedestrianManager + buildInstancedTownContext
  return [
    { id: 'plot_b_market', x: bx, z: bz, clearRadius: 28, crowdCount: 7, radius: 13.5 },
    { id: 'plot_b_bus_stop', x: bsx, z: bsz, clearRadius: 12, crowdCount: 3, radius: 4.0 },
    { id: 'plot_a_fork', x: 20, z: -176, clearRadius: 22, crowdCount: 4, radius: 11.0 },
    { id: 'plot_c_corner', x: -16, z: -69, clearRadius: 18, crowdCount: 4, radius: 10.0 },
  ];
}
