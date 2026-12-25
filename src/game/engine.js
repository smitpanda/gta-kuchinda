import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import * as CANNON from 'cannon-es';
import kuchindaOsmMap from '../data/kuchinda_osm_map.json';
import gameLogger from '../utils/gameLogger.js';
import { HUB_ID, ODIA_CUSTOMER_NAMES, ORDER_ITEMS, RADIO_MODES } from './constants.js';
import { buildKuchindaOsmWorld } from './worldBuilder.js';
import { setGlobalTextureAnisotropy } from './textures.js';
import { SoundEngine } from './audio.js';
import { VEHICLE_PROFILES, createVehicleMesh, disposeVehicleInstance, updateEmergencyLightbar } from '../vehicles/VehicleFactory.js';
import { TrafficManager, PedestrianManager } from './worldTraffic.js';

const MAP_BOUNDS = kuchindaOsmMap.meta?.bounds || { minX: -780, maxX: 840, minZ: -780, maxZ: 880 };
const METERS_PER_UNIT = kuchindaOsmMap.meta?.metersPerUnit || 2.0;
const HUB_PLACE = (kuchindaOsmMap.places || []).find((p) => p.id === HUB_ID);
const HUB_POS = HUB_PLACE ? HUB_PLACE.coords : { x: 485.9, z: -168 };
const SDH_PLACE = (kuchindaOsmMap.places || []).find((p) => p.id === 'sub_divisional_hospital');
const SDH_RESPAWN = SDH_PLACE?.dropCoords
  ? { x: SDH_PLACE.dropCoords.x, z: SDH_PLACE.dropCoords.z, yaw: -0.355 }
  : { x: -13, z: -28.4, yaw: -0.355 };

function getCompassDir(dx, dz) {
  // North = -Z, East = +X, South = +Z, West = -X
  const deg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

const QUALITY_ORDER = ['perf', 'pc_high', 'mobile'];
const QUALITY_PRESETS = {
  perf: {
    label: '60 FPS',
    dprCap: 1.25,
    shadows: true,
    softShadows: true,
    shadowSize: 1024,
    shadowRange: 46, // ~92m tight player-centered soft shadow frustum
    bloomScale: 0.5, // half-res conservative bloom for crisp lights at high FPS
    bloomStrength: 0.32,
    anisotropy: 4,
    envIntensity: 0.85,
    useLightbarLights: false, // fast additive glow sprites + emissive bloom
    maxTraffic: 10,
    maxPeds: 14,
    cameraFar: 2200,
    labelCull: 380,
    fogDay: 0.00108,
    fogNight: 0.00155,
  },
  pc_high: {
    label: 'PC High',
    dprCap: 1.75,
    shadows: true,
    softShadows: true,
    shadowSize: 2048,
    shadowRange: 85,
    bloomScale: 1.0,
    bloomStrength: 0.36,
    anisotropy: 8,
    envIntensity: 0.98,
    useLightbarLights: true,
    maxTraffic: 16,
    maxPeds: 18,
    cameraFar: 2600,
    labelCull: 480,
    fogDay: 0.00092,
    fogNight: 0.00138,
  },
  mobile: {
    label: 'Mobile',
    dprCap: 1.5,
    shadows: false, // keep mobile locked smooth; contact-shadow AO blobs stay active under every vehicle
    softShadows: false,
    shadowSize: 512,
    shadowRange: 36,
    bloomScale: 0.35, // lightweight downscaled bloom so headlights/lamps/sparks still shimmer on phones
    bloomStrength: 0.24,
    anisotropy: 2,
    envIntensity: 0.72,
    useLightbarLights: false,
    maxTraffic: 8,
    maxPeds: 12,
    cameraFar: 1650,
    labelCull: 220,
    fogDay: 0.00135,
    fogNight: 0.0018,
  },
};

function detectDefaultQuality() {
  if (typeof window === 'undefined') return 'perf';
  const isMobile = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 820;
  return isMobile ? 'mobile' : 'perf';
}

function formatDistance(units) {
  const m = Math.round(units * METERS_PER_UNIT);
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m} m`;
}

/**
 * STEP 1 ONLY Engine:
 *   - Clean PBR road network (WIDE / MEDIUM / NARROW), rivers, ponds, intact bridges,
 *     Broken Jhulen Pole / Jhulenpool, core hub & locked landmark pairs.
 *   - ZERO traffic, ZERO pedestrians, ZERO vehicles, ZERO filler houses.
 *   - Smooth WASD/Arrow ground-or-aerial free camera exploration + synced mini-map!
 */
export class KuchindaGameEngine {
  constructor(container, onHudUpdate, onToggleLogs) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onToggleLogs = onToggleLogs;
    this.radarCanvas = null;

    this.keys = new Set();
    this.touch = { throttle: 0, steer: 0, gas: false, brake: false, boost: false, steerLeft: false, steerRight: false };
    this._camTarget = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._tmpUp = new THREE.Vector3(0, 1, 0);
    this._lastDustTime = 0;
    this._nearPool = [];
    this._inWater = false;
    this._waterTime = 0;
    this._waterBodyName = '';
    this._lastSplashTime = 0;
    this.fps = 60;
    this._fpsFrames = 0;
    this._fpsTimer = 0;
    this.shakeTime = 0;
    this.shakeMag = 0;
    this._bgSyncTimer = 0;
    this._lastCrashAlert = 0;
    this._lastNpcAlert = 0;
    this.isFallen = false;
    this.fallSide = 1;
    this.fallenRider = null;
    this._riderVel = new THREE.Vector3();
    this._riderPos = new THREE.Vector3();

    this.running = false;
    this.mode = 'freeroam';
    this.viewMode = 'ground'; // 'ground' | 'overview' | 'topdown'
    this.timeOfDay = 'day';
    this.nightFactor = 0;
    this.quality = detectDefaultQuality();
    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.hudTimer = 0;
    this.rafId = null;

    // Spawn cleanly in the open south lane of Kuchinda–Bonaigarh Rd in front of Shri Annapurna Hub, aligned west down the open highway
    this.spawnPos = { x: HUB_POS.x + 0.1, z: HUB_POS.z + 20.6, yaw: -1.23 };
    this.player = { x: this.spawnPos.x, z: this.spawnPos.z, yaw: this.spawnPos.yaw, speed: 0 };
    this.vehicleId = 'family_scooter';
    this.sirenOn = false;
    this.energy = 100;
    this.hp = 100;
    this.helmetOn = true;
    this.introActive = false;
    this.introTimer = 0;
    this.cash = 250;
    this.score = 0;
    this.streak = 0;
    this.deliveriesDone = 0;
    this.turboSec = 0;
    this.lowEnergyWarned = false;
    this.order = null;
    this.boost = 100;
    this.sound = new SoundEngine();
    this.vehicleObj = null;
    this.physicsWorld = null;
    this.chassisBody = null;
    this.raycastVehicle = null;
    this.toast = { text: 'WASD: Drive • E: Eat at Hub • G: Siren • H: Horn', tone: 'info', timer: 4.0 };

    this.initScene();
    this.initPhysics();
    this.initDeliveryBeacon();
    this.initDustPool();
    this.traffic = new TrafficManager(this.scene, kuchindaOsmMap);
    this.pedestrians = new PedestrianManager(this.scene, kuchindaOsmMap.places || [], this.world.mainMarketPos, 160, this.world.plotCrowds || []);
    this.spawnVehicle(this.vehicleId, false);
    this.bindEvents();

    gameLogger.logSystem('GTA: Kuchinda Full Scale booted (160 NPCs + 100+ vehicles + Energy + Delivery)', {
      source: kuchindaOsmMap.meta?.source || 'src/data/kuchinda.osm',
      vehicles: Object.keys(VEHICLE_PROFILES).length,
      aiTraffic: this.traffic.getActiveCount(),
      pedestrians: this.pedestrians.getActiveCount(),
      ...this.world.stats,
    });

    this.emitHud();
    this.loop();
  }

  initDeliveryBeacon() {
    this.deliveryBeacon = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 2.2, 42, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
    );
    beam.position.y = 21;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 5.4, 32),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.72;
    this.deliveryBeacon.add(beam, ring);
    this.deliveryBeacon.visible = false;
    this.scene.add(this.deliveryBeacon);

    // Sleek compact floating 3D delivery direction chevron (unobstructed view down the road!)
    this.deliveryArrow = new THREE.Group();
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 1.05);
    arrowShape.lineTo(0.68, -0.35);
    arrowShape.lineTo(0.24, -0.18);
    arrowShape.lineTo(0.24, -0.95);
    arrowShape.lineTo(-0.24, -0.95);
    arrowShape.lineTo(-0.24, -0.18);
    arrowShape.lineTo(-0.68, -0.35);
    arrowShape.closePath();
    const arrowGeo = new THREE.ExtrudeGeometry(arrowShape, { depth: 0.16, bevelEnabled: false });
    arrowGeo.rotateX(Math.PI / 2); // Tip points cleanly along local +Z, flat horizontal plane!
    arrowGeo.center();
    const arrowMesh = new THREE.Mesh(
      arrowGeo,
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x16a34a,
        emissiveIntensity: 0.7,
        roughness: 0.3,
        metalness: 0.25,
      })
    );
    this.deliveryArrow.add(arrowMesh);
    this.deliveryArrow.visible = false;
    this.scene.add(this.deliveryArrow);
  }

  initDustPool() {
    this._dustCount = 24;
    this._dustIdx = 0;
    this._dustDummy = new THREE.Object3D();
    this._dustItems = Array.from({ length: this._dustCount }, () => ({ x: 0, y: -10, z: 0, life: 0, s: 0.1 }));
    this._dustInst = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.42, 0),
      new THREE.MeshBasicMaterial({ color: 0xd6cfc2, transparent: true, opacity: 0.42, depthWrite: false }),
      this._dustCount
    );
    this._dustInst.frustumCulled = false;
    this.scene.add(this._dustInst);

    // Dedicated glowing spark burst pool for solid wall crashes & vehicle accidents
    this._sparkCount = 20;
    this._sparkIdx = 0;
    this._sparkItems = Array.from({ length: this._sparkCount }, () => ({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 }));
    this._sparkInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.14, 5, 4),
      new THREE.MeshBasicMaterial({ color: 0xfde047 }),
      this._sparkCount
    );
    this._sparkInst.frustumCulled = false;
    this.scene.add(this._sparkInst);

    // Reusable water-splash particle pool (zero allocation during water entry/sink!)
    this._splashCount = 18;
    this._splashIdx = 0;
    this._splashItems = Array.from({ length: this._splashCount }, () => ({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 }));
    this._splashInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.28, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.85, depthWrite: false }),
      this._splashCount
    );
    this._splashInst.frustumCulled = false;
    this.scene.add(this._splashInst);
  }

  spawnSplash(x, z, count = 8) {
    if (!this._splashItems) return;
    for (let i = 0; i < count; i += 1) {
      const sp = this._splashItems[this._splashIdx];
      this._splashIdx = (this._splashIdx + 1) % this._splashCount;
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 5.2;
      sp.x = x + (Math.random() - 0.5) * 1.2;
      sp.y = 0.25;
      sp.z = z + (Math.random() - 0.5) * 1.2;
      sp.vx = Math.cos(ang) * spd;
      sp.vy = 3.8 + Math.random() * 4.2;
      sp.vz = Math.sin(ang) * spd;
      sp.life = 0.65;
    }
  }

  spawnDust(x, z) {
    if (!this._dustItems || this.elapsed - this._lastDustTime < 0.075) return;
    this._lastDustTime = this.elapsed;
    const it = this._dustItems[this._dustIdx];
    this._dustIdx = (this._dustIdx + 1) % this._dustCount;
    it.x = x + (Math.random() - 0.5) * 1.1;
    it.y = 0.72;
    it.z = z + (Math.random() - 0.5) * 1.1;
    it.life = 0.52;
    it.s = 0.65 + Math.random() * 0.4;
  }

  spawnSpark(x, z) {
    const s = this._sparkItems[this._sparkIdx];
    this._sparkIdx = (this._sparkIdx + 1) % this._sparkCount;
    const ang = Math.random() * Math.PI * 2;
    const spd = 4 + Math.random() * 7;
    s.x = x;
    s.y = 1.25;
    s.z = z;
    s.vx = Math.cos(ang) * spd;
    s.vy = 3.2 + Math.random() * 4.5;
    s.vz = Math.sin(ang) * spd;
    s.life = 0.42;
  }

  updateDust(dt) {
    if (this._dustInst) {
      for (let i = 0; i < this._dustCount; i += 1) {
        const it = this._dustItems[i];
        if (it.life <= 0) {
          this._dustDummy.scale.setScalar(0);
        } else {
          it.life -= dt;
          it.y += dt * 1.1;
          const f = Math.max(0, it.life / 0.55);
          this._dustDummy.position.set(it.x, it.y, it.z);
          this._dustDummy.scale.setScalar(it.s * (1.8 - f * 0.8));
        }
        this._dustDummy.updateMatrix();
        this._dustInst.setMatrixAt(i, this._dustDummy.matrix);
      }
      this._dustInst.instanceMatrix.needsUpdate = true;
    }
    if (this._splashInst) {
      for (let i = 0; i < this._splashCount; i += 1) {
        const sp = this._splashItems[i];
        if (sp.life <= 0) {
          this._dustDummy.scale.setScalar(0);
        } else {
          sp.life -= dt;
          sp.x += sp.vx * dt;
          sp.y += sp.vy * dt;
          sp.z += sp.vz * dt;
          sp.vy -= 11.5 * dt;
          this._dustDummy.position.set(sp.x, Math.max(0.05, sp.y), sp.z);
          this._dustDummy.scale.setScalar(Math.max(0.25, sp.life * 2.2));
        }
        this._dustDummy.updateMatrix();
        this._splashInst.setMatrixAt(i, this._dustDummy.matrix);
      }
      this._splashInst.instanceMatrix.needsUpdate = true;
    }
    if (this._sparkInst) {
      for (let i = 0; i < this._sparkCount; i += 1) {
        const s = this._sparkItems[i];
        if (s.life <= 0) {
          this._dustDummy.scale.setScalar(0);
        } else {
          s.life -= dt;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.z += s.vz * dt;
          s.vy -= 12 * dt;
          this._dustDummy.position.set(s.x, Math.max(0.6, s.y), s.z);
          this._dustDummy.scale.setScalar(Math.max(0.2, s.life * 2.4));
        }
        this._dustDummy.updateMatrix();
        this._sparkInst.setMatrixAt(i, this._dustDummy.matrix);
      }
      this._sparkInst.instanceMatrix.needsUpdate = true;
    }
  }

  initPhysics() {
    this.physicsWorld = new CANNON.World({ gravity: new CANNON.Vec3(0, -13.5, 0) });
    this.physicsWorld.broadphase = new CANNON.SAPBroadphase(this.physicsWorld);
    this.physicsWorld.defaultContactMaterial.friction = 0.0;

    // Collision filter groups so wheel rays stay clean on roads while chassis scrapes/bounces off buildings
    this.GROUP_GROUND = 1;
    this.GROUP_CHASSIS = 2;
    this.GROUP_BUILDING = 4;

    // Explicit CANNON.Material types & ContactMaterial rules
    this.groundMaterial = new CANNON.Material('groundMaterial');
    this.wheelMaterial = new CANNON.Material('wheelMaterial');
    this.chassisMaterial = new CANNON.Material('chassisMaterial');
    this.buildingMaterial = new CANNON.Material('buildingMaterial');

    this.physicsWorld.addContactMaterial(
      new CANNON.ContactMaterial(this.wheelMaterial, this.groundMaterial, {
        friction: 0.55,
        restitution: 0.0,
        contactEquationStiffness: 1e6,
      })
    );
    this.physicsWorld.addContactMaterial(
      new CANNON.ContactMaterial(this.chassisMaterial, this.groundMaterial, {
        friction: 0.22,
        restitution: 0.0,
        contactEquationStiffness: 1e6,
      })
    );
    this.physicsWorld.addContactMaterial(
      new CANNON.ContactMaterial(this.chassisMaterial, this.buildingMaterial, {
        friction: 0.28,
        restitution: 0.22,
        contactEquationStiffness: 1e7,
        contactEquationRelaxation: 3,
      })
    );

    // Smooth flat driving surface aligned with highway asphalt height (y = 0.56)
    const groundBody = new CANNON.Body({
      mass: 0,
      material: this.groundMaterial,
      collisionFilterGroup: this.GROUP_GROUND,
      collisionFilterMask: this.GROUP_CHASSIS,
    });
    groundBody.addShape(new CANNON.Plane());
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    groundBody.position.set(0, 0.56, 0);
    this.physicsWorld.addBody(groundBody);

    // Static building box colliders for hero landmarks (solid wall scrape/bounce!)
    for (const c of this.world.colliders || []) {
      if (c.kind === 'pump') continue;
      const b = new CANNON.Body({
        mass: 0,
        material: this.buildingMaterial,
        collisionFilterGroup: this.GROUP_BUILDING,
        collisionFilterMask: this.GROUP_CHASSIS,
      });
      b.addShape(new CANNON.Box(new CANNON.Vec3(c.hw, 4.5, c.hd)));
      b.position.set(c.x, 4.5, c.z);
      this.physicsWorld.addBody(b);
    }

    // Properly rotated static side-railing colliders along intact bridges (ends stay wide open!)
    for (const rc of this.world.bridgeRailColliders || []) {
      const rb = new CANNON.Body({
        mass: 0,
        material: this.buildingMaterial,
        collisionFilterGroup: this.GROUP_BUILDING,
        collisionFilterMask: this.GROUP_CHASSIS,
      });
      rb.addShape(new CANNON.Box(new CANNON.Vec3(rc.hw, (rc.h || 1.5) * 0.5, rc.hd)));
      rb.position.set(rc.x, 0.56 + (rc.h || 1.5) * 0.5, rc.z);
      rb.quaternion.setFromEuler(0, rc.yaw || 0, 0);
      this.physicsWorld.addBody(rb);
    }

    // Reusable proximity pool of 24 static CANNON.Box colliders for nearby instanced town buildings!
    this._bgColliderPool = [];
    for (let i = 0; i < 24; i += 1) {
      const b = new CANNON.Body({
        mass: 0,
        material: this.buildingMaterial,
        collisionFilterGroup: this.GROUP_BUILDING,
        collisionFilterMask: this.GROUP_CHASSIS,
      });
      b.addShape(new CANNON.Box(new CANNON.Vec3(4, 4, 4)));
      b.position.set(0, -100, 0);
      this.physicsWorld.addBody(b);
      this._bgColliderPool.push(b);
    }
  }

  syncNearbyBuildingColliders(px, pz) {
    const all = this.world.bgBuildingColliders || [];
    if (!all.length || !this._bgColliderPool?.length) return;
    const near = this._nearPool;
    near.length = 0;
    const maxSq = 58 * 58;
    for (let i = 0; i < all.length; i += 1) {
      const b = all[i];
      const dSq = (b.x - px) * (b.x - px) + (b.z - pz) * (b.z - pz);
      if (dSq <= maxSq) {
        b._dSq = dSq;
        near.push(b);
      }
    }
    near.sort((a, b) => a._dSq - b._dSq);
    for (let i = 0; i < this._bgColliderPool.length; i += 1) {
      const body = this._bgColliderPool[i];
      const b = near[i];
      if (!b) {
        body.position.set(0, -100, 0);
        continue;
      }
      const { x, z, hw, hd, yaw, h } = b;
      body.shapes[0].halfExtents.set(Math.max(1, hw), Math.max(2, h * 0.5), Math.max(1, hd));
      body.shapes[0].updateConvexPolyhedronRepresentation?.();
      body.updateBoundingRadius();
      body.position.set(x, h * 0.5, z);
      body.quaternion.setFromEuler(0, yaw || 0, 0);
    }
  }

  triggerImpactEffects(impactSpeed, x, z, alertText = null) {
    const spec = VEHICLE_PROFILES[this.vehicleId] || VEHICLE_PROFILES.sedan;
    const strength = Math.min(1.0, Math.max(0.15, impactSpeed / 16));
    this.shakeTime = Math.max(this.shakeTime, 0.14 + strength * 0.22);
    this.shakeMag = Math.max(this.shakeMag, 0.18 + strength * 0.58);
    this.sound.playImpact(impactSpeed, spec.category, spec.id);
    const puffs = Math.min(8, 3 + Math.round(strength * 5));
    for (let i = 0; i < puffs; i += 1) this.spawnSpark(x, z);

    // HP damage with toggleable Helmet bonus (-55% crash damage on two-wheelers!)
    if (impactSpeed > 4.8) {
      const twoW = this.isTwoWheeler();
      let dmg = Math.round(Math.min(28, impactSpeed * (twoW ? 1.5 : 0.7)));
      if (twoW && this.helmetOn) dmg = Math.max(3, Math.round(dmg * 0.45));
      this.hp = Math.max(0, this.hp - dmg);
      if (this.hp <= 0) {
        this.hp = 100;
        this.respawnAtHospital('critical crash injuries');
        return;
      }
      if (twoW && !alertText) {
        this.showToast(this.helmetOn ? `🪖 Helmet Saved You! -${dmg} HP` : `⚠ No Helmet! -${dmg} HP (Press K)`);
        return;
      }
    }
    if (alertText) this.showToast(alertText);
  }

  toggleHelmet() {
    this.helmetOn = !this.helmetOn;
    this.applyHelmetVisibility();
    this.showToast(this.helmetOn ? '🪖 Helmet ON (-55% crash damage)' : 'Helmet OFF (Press K to equip)');
    this.emitHud();
  }

  applyHelmetVisibility() {
    const hGrp = this.vehicleObj?.riderMesh?.userData?.helmetGrp;
    if (hGrp) hGrp.visible = Boolean(this.helmetOn);
  }

  tryNewVehicle() {
    const ids = Object.keys(VEHICLE_PROFILES);
    const idx = ids.indexOf(this.vehicleId);
    const nextId = ids[(idx + 1) % ids.length];
    this.spawnVehicle(nextId, true);
    this.emitHud();
  }

  skipIntro() {
    if (!this.introActive) return;
    this.introActive = false;
    this.introTimer = 0;
    this.showToast('WASD / Touch: Drive • K: Helmet • G: Siren • V: Camera');
    this.emitHud();
  }

  isTwoWheeler() {
    const spec = VEHICLE_PROFILES[this.vehicleId];
    return spec && (spec.category === 'bike' || spec.category === 'scooter' || spec.category === 'cycle');
  }

  triggerBikeFall(hitX, hitZ) {
    if (!this.isTwoWheeler() || this.isFallen || !this.vehicleObj?.riderMesh) return;
    this.isFallen = true;
    this.fallSide = Math.random() > 0.5 ? 1 : -1;
    // Detach rider visually into world space for smooth tumbling ragdoll arc!
    const rider = this.vehicleObj.riderMesh;
    this.vehicleObj.body.getWorldPosition(this._riderPos);
    rider.visible = false;

    const rag = rider.clone();
    rag.visible = true;
    rag.position.set(this.player.x, 1.5, this.player.z);
    rag.rotation.set(0.3, this.player.yaw, 0);
    this.scene.add(rag);
    this.fallenRider = rag;

    const dirX = Math.sin(this.player.yaw) * 0.7 + Math.cos(this.player.yaw) * this.fallSide * 0.7;
    const dirZ = Math.cos(this.player.yaw) * 0.7 - Math.sin(this.player.yaw) * this.fallSide * 0.7;
    this._riderVel.set(dirX * 5.2, 4.4, dirZ * 5.2);

    this.triggerImpactEffects(10, hitX ?? this.player.x, hitZ ?? this.player.z, '💥 Bike & Rider Fell! Press F / E or Tap "Pick Up Bike"');
    this.emitHud();
  }

  pickUpBike() {
    if (!this.isFallen || !this.chassisBody || !this.vehicleObj) return;
    this.isFallen = false;
    if (this.fallenRider) {
      this.scene.remove(this.fallenRider);
      this.fallenRider = null;
    }
    if (this.vehicleObj.riderMesh) this.vehicleObj.riderMesh.visible = true;
    // Reset visual roll on bike body & wheels cleanly when picking up
    this.vehicleObj.body.rotation.z = 0;
    this.vehicleObj.root.rotation.z = 0;
    for (const w of this.vehicleObj.wheels) w.steerPivot.rotation.z = 0;
    this.chassisBody.position.y = Math.max(this.chassisBody.position.y + 0.9, 1.85);
    this.chassisBody.quaternion.setFromEuler(0, this.player.yaw, 0);
    this.chassisBody.angularVelocity.set(0, 0, 0);
    this.chassisBody.velocity.set(0, 0, 0);
    this.sound.playDeliveryChime();
    this.showToast('🏍 Back on the Bike!');
    this.emitHud();
  }

  antiFlip() {
    if (!this.chassisBody) return;
    this._inWater = false;
    this._waterTime = 0;
    this.chassisBody.collisionFilterMask = this.GROUP_GROUND | this.GROUP_BUILDING;
    this.chassisBody.position.y = Math.max(this.chassisBody.position.y + 1.8, 2.6);
    this.chassisBody.quaternion.setFromEuler(0, this.player.yaw, 0);
    this.chassisBody.angularVelocity.set(0, 0, 0);
    this.chassisBody.velocity.set(0, 0, 0);
    this.showToast('↻ Vehicle Righted & Unstuck (R)');
  }

  respawnAtHospital(waterName = 'river') {
    if (!this.chassisBody) return;
    this._inWater = false;
    this._waterTime = 0;
    this.isFallen = false;
    if (this.fallenRider) {
      this.scene.remove(this.fallenRider);
      this.fallenRider = null;
    }
    if (this.vehicleObj?.riderMesh) this.vehicleObj.riderMesh.visible = true;
    if (this.vehicleObj) {
      this.vehicleObj.body.rotation.x = 0;
      this.vehicleObj.body.rotation.z = 0;
      for (const w of this.vehicleObj.wheels) w.steerPivot.rotation.z = 0;
    }
    const spec = VEHICLE_PROFILES[this.vehicleId] || VEHICLE_PROFILES.sedan;
    const p = spec.physics;
    this.chassisBody.collisionFilterMask = this.GROUP_GROUND | this.GROUP_BUILDING;
    this.chassisBody.position.set(SDH_RESPAWN.x, 0.56 + spec.wheelR + p.restLen * 0.55 + 0.3, SDH_RESPAWN.z);
    this.chassisBody.quaternion.setFromEuler(0, SDH_RESPAWN.yaw, 0);
    this.chassisBody.velocity.set(0, 0, 0);
    this.chassisBody.angularVelocity.set(0, 0, 0);
    this.hp = 100;
    this.syncVehicleVisual(0.016, 0, false);
    this.sound.playDeliveryChime();
    gameLogger.logVehicle('water_respawn', spec.name, { waterName, respawn: 'Sub Divisional Hospital Kuchinda' });
    this.showToast(`🏥 Rescued from ${waterName} → Sub Divisional Hospital Kuchinda`);
    this.emitHud();
  }

  spawnVehicle(vehicleId, keepPos = false) {
    const spec = VEHICLE_PROFILES[vehicleId] || VEHICLE_PROFILES.sedan;
    const prevX = keepPos && this.chassisBody ? this.chassisBody.position.x : this.spawnPos.x;
    const prevZ = keepPos && this.chassisBody ? this.chassisBody.position.z : this.spawnPos.z;
    const prevYaw = keepPos ? this.player.yaw : this.spawnPos.yaw;

    if (this.vehicleObj) {
      this.scene.remove(this.vehicleObj.root);
      disposeVehicleInstance(this.vehicleObj);
      this.vehicleObj = null;
    }
    if (this.fallenRider) {
      this.scene.remove(this.fallenRider);
      this.fallenRider = null;
    }
    this.isFallen = false;
    if (this.raycastVehicle) {
      this.raycastVehicle.removeFromWorld(this.physicsWorld);
      this.raycastVehicle = null;
    }
    if (this.chassisBody) {
      this.physicsWorld.removeBody(this.chassisBody);
      this.chassisBody = null;
    }

    this.vehicleId = spec.id;
    this.sirenOn = false;
    this._inWater = false;
    this._waterTime = 0;
    this.sound.updateSiren(false, this.elapsed);

    // Build smooth beveled PBR mesh
    this.vehicleObj = createVehicleMesh(spec.id);
    this.scene.add(this.vehicleObj.root);

    // Build tuned cannon-es RaycastVehicle chassis with explicit chassisMaterial & filter mask
    const p = spec.physics;
    const chassisShape = new CANNON.Box(new CANNON.Vec3(spec.width * 0.48, spec.height * 0.34, spec.length * 0.47));
    this.chassisBody = new CANNON.Body({
      mass: p.mass,
      material: this.chassisMaterial,
      linearDamping: 0.14,
      angularDamping: 0.48,
      collisionFilterGroup: this.GROUP_CHASSIS,
      collisionFilterMask: this.GROUP_GROUND | this.GROUP_BUILDING,
    });
    this.chassisBody.addShape(chassisShape, new CANNON.Vec3(0, spec.height * 0.38 - p.comY, 0));
    this.chassisBody.position.set(prevX, 0.56 + spec.wheelR + p.restLen * 0.55 + 0.15, prevZ);
    this.chassisBody.quaternion.setFromEuler(0, prevYaw, 0);

    // Proportional collide-event impulse listener (camera shake, sparks, thud & two-wheeler dismount!)
    this.chassisBody.addEventListener('collide', (ev) => {
      if (ev.body.collisionFilterGroup !== this.GROUP_BUILDING) return;
      const impactV = Math.abs(ev.contact.getImpactVelocityAlongNormal());
      if (impactV > 3.2) {
        const contactPt = ev.contact.bi === this.chassisBody ? ev.contact.ri : ev.contact.rj;
        const hx = this.chassisBody.position.x + (contactPt?.x || 0);
        const hz = this.chassisBody.position.z + (contactPt?.z || 0);
        const msg = impactV > 10.5 && this.elapsed - this._lastCrashAlert > 2.0 ? '💥 WALL CRASH!' : null;
        if (msg) this._lastCrashAlert = this.elapsed;
        this.triggerImpactEffects(impactV, hx, hz, msg);
        this.chassisBody.velocity.scale(0.68, this.chassisBody.velocity);
        if (impactV > 4.6) this.triggerBikeFall(hx, hz);
      }
    });

    this.raycastVehicle = new CANNON.RaycastVehicle({
      chassisBody: this.chassisBody,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2,
    });

    const wheelOpts = {
      radius: spec.wheelR,
      directionLocal: new CANNON.Vec3(0, -1, 0),
      suspensionStiffness: p.stiffness,
      suspensionRestLength: p.restLen,
      frictionSlip: p.frictionSlip,
      dampingRelaxation: p.damping,
      dampingCompression: p.compression,
      maxSuspensionForce: p.mass * 42,
      rollInfluence: spec.category === 'heavy' || spec.category === 'emergency' ? 0.04 : 0.08,
      axleLocal: new CANNON.Vec3(-1, 0, 0),
      chassisConnectionPointLocal: new CANNON.Vec3(),
      maxSuspensionTravel: 0.32,
      customSlidingRotationalSpeed: -30,
      useCustomSlidingRotationalSpeed: true,
    };

    const fz = spec.wheelBase / 2;
    const rz = -spec.wheelBase / 2;
    const tx = spec.category === 'bike' || spec.category === 'scooter' || spec.category === 'cycle' ? spec.trackW / 2 : spec.trackW / 2;
    const connY = spec.wheelR * 0.35 - p.comY * 0.25;
    const coords = [
      [-tx, connY, fz, true],
      [tx, connY, fz, true],
      [-tx, connY, rz, false],
      [tx, connY, rz, false],
    ];
    coords.forEach(([wx, wy, wz, isFront]) => {
      wheelOpts.chassisConnectionPointLocal.set(wx, wy, wz);
      wheelOpts.isFrontWheel = isFront;
      this.raycastVehicle.addWheel(wheelOpts);
    });

    this.raycastVehicle.addToWorld(this.physicsWorld);
    this.applyHelmetVisibility();
    this.syncVehicleVisual(0.016, 0);
    gameLogger.logVehicle('spawn', spec.name, { id: spec.id, mass: p.mass, isEmergency: spec.isEmergency });
    this.showToast(`Driving: ${spec.name}`);
    this.emitHud();
  }

  toggleMute() {
    this.sound.unlock();
    const muted = this.sound.toggleMute();
    this.showToast(muted ? '🔇 Sound Muted' : '🔊 Sound ON');
    this.emitHud();
  }

  toggleSiren() {
    const spec = VEHICLE_PROFILES[this.vehicleId];
    if (!spec?.isEmergency) return;
    this.sound.unlock();
    this.sirenOn = !this.sirenOn;
    this.sound.updateSiren(this.sirenOn, this.elapsed, spec.sirenType || 'police');
    this.showToast(this.sirenOn ? '🚨 Emergency Siren ON (G)' : 'Siren OFF (G)');
    this.emitHud();
  }

  buyFood(item) {
    this.sound.unlock();
    const label = typeof item === 'string' ? item : item?.name || 'Rosi Gola';
    const price = typeof item === 'object' ? item?.price || 0 : 0;
    this.energy = 100;
    this.hp = Math.min(100, this.hp + 35);
    this.turboSec = 15;
    this.lowEnergyWarned = false;
    this.sound.playDeliveryChime();
    try {
      if (typeof gameLogger.logFoodRefill === 'function') {
        gameLogger.logFoodRefill(label, price);
      }
    } catch {
      // Safe logging fallback
    }
    this.showToast(`😋 ${label} • 100% Energy + 15s Boost!`);
    this.emitHud();
  }

  eatAtHub() {
    const dHub = Math.hypot(HUB_POS.x - this.player.x, HUB_POS.z - this.player.z);
    if (dHub > 32) {
      this.showToast('Visit Shri Annapurna Sweets & Snacks to Eat & Refill (E)');
      return;
    }
    this.buyFood({ name: 'Rosi Gola & Chena Podi Combo', price: 0 });
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcce6f6);
    this.scene.fog = new THREE.FogExp2(0xd7e7f2, 0.0014);

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(56, w / h, 0.5, 920);
    this.camera.position.set(this.player.x, 12, this.player.z + 24);

    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch (err) {
      gameLogger.logError(err, { source: 'webgl_renderer_init' });
      throw new Error(`WebGL initialization failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    // Realistic golden-hour / daylight HDRI sky dome for PMREM reflections (water, shutters, glass, clearcoat paint)
    try {
      const envScene = new THREE.Scene();
      const skyGeo = new THREE.SphereGeometry(50, 24, 16);
      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
          topColor: { value: new THREE.Color(0x4b9ee8) },
          midColor: { value: new THREE.Color(0xffe7b8) },
          botColor: { value: new THREE.Color(0x4c663d) },
          sunDir: { value: new THREE.Vector3(0.55, 0.58, 0.45).normalize() },
        },
        vertexShader: 'varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform vec3 topColor; uniform vec3 midColor; uniform vec3 botColor; uniform vec3 sunDir; varying vec3 vPos; void main() { vec3 d = normalize(vPos); float h = d.y; vec3 col = h > 0.0 ? mix(midColor, topColor, pow(h, 0.52)) : mix(midColor, botColor, pow(-h, 0.42)); float sun = pow(max(dot(d, sunDir), 0.0), 48.0); col += vec3(1.0, 0.92, 0.72) * sun * 1.45; gl_FragColor = vec4(col, 1.0); }',
      });
      envScene.add(new THREE.Mesh(skyGeo, skyMat));
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this._envRT = pmrem.fromScene(envScene, 0.03);
      this.scene.environment = this._envRT.texture;
      if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = 0.92;
      pmrem.dispose();
      skyGeo.dispose();
      skyMat.dispose();
    } catch {
      // Safe fallback
    }

    // Soft sky-blue top + warm Odisha sun-bounce ground HemisphereLight + PCFSoftShadowMap sun
    this.hemiLight = new THREE.HemisphereLight(0xcbe8ff, 0x7c6a4b, 0.98);
    this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xffe6bf, 1.42);
    this.sunLight.position.set(HUB_POS.x + 120, 180, HUB_POS.z + 90);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 520;
    const d = 160;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.045;
    this.sunLight.shadow.radius = 2.4;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Conservative EffectComposer + UnrealBloomPass (high threshold so ONLY headlights/lamps/signage/sparks glow!)
    this.composer = null;
    this.bloomPass = null;
    try {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(Math.max(1, w * 0.5), Math.max(1, h * 0.5)), 0.32, 0.38, 0.92);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    } catch {
      this.composer = null;
      this.bloomPass = null;
    }

    this.world = buildKuchindaOsmWorld(this.scene, kuchindaOsmMap);
    this.applyQualityPreset(this.quality);
  }

  applyQualityPreset(presetName) {
    const preset = QUALITY_PRESETS[presetName] || QUALITY_PRESETS.perf;
    this.quality = QUALITY_PRESETS[presetName] ? presetName : 'perf';
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.dprCap));
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.dprCap));
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      const bs = preset.bloomScale ?? 0.5;
      this.bloomPass.resolution.set(Math.max(1, Math.floor(w * bs)), Math.max(1, Math.floor(h * bs)));
      this.bloomPass.strength = preset.bloomStrength ?? 0.32;
    }
    this.camera.far = preset.cameraFar;
    this.camera.updateProjectionMatrix();
    this.renderer.shadowMap.enabled = preset.shadows;
    this.renderer.shadowMap.type = preset.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if ('environmentIntensity' in this.scene) {
      this.scene.environmentIntensity = preset.envIntensity;
    }
    const maxAniso = this.renderer.capabilities?.getMaxAnisotropy?.() || 4;
    setGlobalTextureAnisotropy(Math.min(maxAniso, preset.anisotropy));
    if (this.sunLight) {
      this.sunLight.castShadow = preset.shadows;
      const d = preset.shadowRange || 44;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.updateProjectionMatrix();
      if (preset.shadows && this.sunLight.shadow.mapSize.x !== preset.shadowSize) {
        this.sunLight.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          this.sunLight.shadow.map = null;
        }
      }
    }
  }

  cycleQuality() {
    const idx = QUALITY_ORDER.indexOf(this.quality);
    const next = QUALITY_ORDER[(idx + 1) % QUALITY_ORDER.length];
    this.applyQualityPreset(next);
    this.showToast(`Graphics: ${QUALITY_PRESETS[next].label}`);
    this.emitHud();
  }

  toggleDayNight() {
    this.timeOfDay = this.timeOfDay === 'day' ? 'night' : 'day';
    this.showToast(this.timeOfDay === 'night' ? 'Night Preview' : 'Day Preview');
    this.emitHud();
  }

  toggleViewMode() {
    const order = ['ground', 'overview', 'topdown'];
    this.viewMode = order[(order.indexOf(this.viewMode) + 1) % order.length];
    const isHigh = this.viewMode !== 'ground';
    // Raise camera.near in high/top-down views for rock-solid 24-bit depth precision (zero z-fighting!)
    this.camera.near = isHigh ? 25 : 0.8;
    this.camera.updateProjectionMatrix();
    const label =
      this.viewMode === 'topdown'
        ? 'Top-Down North-Up Map (V)'
        : this.viewMode === 'overview'
          ? 'Aerial Overview (V)'
          : 'Street Camera (V)';
    this.showToast(label);
    this.emitHud();
  }

  setRadarCanvas(canvas) {
    this.radarCanvas = canvas;
  }

  start() {
    this.sound.unlock();
    this.running = true;
    // Play smooth 3-second cinematic intro pan over Shri Annapurna Sweets & Snacks!
    this.introActive = true;
    this.introTimer = 3.0;
    this.emitHud();
  }

  setMode() {
    this.toggleViewMode();
  }

  startDeliveryOrder() {
    this.sound.unlock();
    const candidates = (kuchindaOsmMap.places || []).filter(
      (p) => p.id !== HUB_ID && p.id !== 'bindal_tyres' && p.type !== 'chowk_signal' && p.type !== 'forest_patch'
    );
    if (!candidates.length) return;
    const dest = candidates[Math.floor(Math.random() * candidates.length)];
    const customerName = ODIA_CUSTOMER_NAMES[Math.floor(Math.random() * ODIA_CUSTOMER_NAMES.length)];
    const items = [
      ORDER_ITEMS[Math.floor(Math.random() * ORDER_ITEMS.length)],
      ORDER_ITEMS[Math.floor(Math.random() * ORDER_ITEMS.length)],
    ];
    const dHub = Math.hypot(dest.coords.x - HUB_POS.x, dest.coords.z - HUB_POS.z);
    const payout = Math.round(90 + dHub * 0.25);
    const distNow = Math.hypot(dest.coords.x - this.player.x, dest.coords.z - this.player.z);
    const dirNow = getCompassDir(dest.coords.x - this.player.x, dest.coords.z - this.player.z);
    // Start directly with the hot order pointing straight to the ACTUAL delivery destination!
    this.order = {
      phase: 'dropoff',
      destinationId: dest.id,
      destinationName: dest.name,
      coords: dest.coords,
      customerName,
      items: [...new Set(items)],
      payout,
      timeLeft: Math.max(90, Math.round(60 + distNow * 0.16)),
    };
    this.sound.playDeliveryChime();
    gameLogger.logOrder('started', { customerName, destination: dest.name, payout, distM: Math.round(distNow * METERS_PER_UNIT), dir: dirNow });
    this.showToast(`📦 Deliver to ${dest.name} (${formatDistance(distNow)} ${dirNow})!`);
    this.emitHud();
  }

  completeDeliveryCheck(dt) {
    if (!this.order || !this.deliveryBeacon) {
      if (this.deliveryBeacon) this.deliveryBeacon.visible = false;
      if (this.deliveryArrow) this.deliveryArrow.visible = false;
      return;
    }
    const target = this.order.phase === 'pickup' ? this.world.hubDropPos || HUB_POS : this.order.coords;
    this.deliveryBeacon.position.set(target.x, 0, target.z);
    this.deliveryBeacon.visible = true;
    this.deliveryBeacon.rotation.y += dt * 1.4;

    if (this.deliveryArrow) {
      const dx = target.x - this.player.x;
      const dz = target.z - this.player.z;
      this.deliveryArrow.visible = true;
      this.deliveryArrow.position.set(
        this.player.x,
        Math.max(4.1, (this.vehicleObj?.root.position.y || 1.2) + 3.5) + Math.sin(this.elapsed * 4.5) * 0.2,
        this.player.z
      );
      this.deliveryArrow.rotation.y = Math.atan2(dx, dz);
    }

    if (this.order.phase === 'pickup') {
      if (Math.hypot(this.player.x - target.x, this.player.z - target.z) <= 18) {
        this.order.phase = 'dropoff';
        this.sound.playDeliveryChime();
        this.showToast(`Step 2/2: Deliver to ${this.order.destinationName}!`);
        this.emitHud();
      }
    } else {
      this.order.timeLeft = Math.max(0, this.order.timeLeft - dt);
      if (Math.hypot(this.player.x - target.x, this.player.z - target.z) <= 20) {
        this.streak += 1;
        this.deliveriesDone += 1;
        const tip = this.order.timeLeft > 20 ? 35 : 15;
        const total = this.order.payout + tip;
        this.cash += total;
        this.score += 100 + this.streak * 25;
        this.sound.playDeliveryChime();
        gameLogger.logOrder('completed', { customer: this.order.customerName, dest: this.order.destinationName, total });
        this.showToast(`🎉 Delivered to ${this.order.customerName}! +₹${total} (x${this.streak})`);
        this.order = null;
        this.deliveryBeacon.visible = false;
        if (this.deliveryArrow) this.deliveryArrow.visible = false;
        this.emitHud();
      }
    }
  }

  toggleRadio() {
    this.sound.unlock();
    const idx = RADIO_MODES.indexOf(this.sound.radioMode);
    const next = RADIO_MODES[(idx + 1) % RADIO_MODES.length];
    this.sound.setRadioMode(next);
    this.showToast(`Radio: ${next.toUpperCase()}`);
    this.emitHud();
  }

  setTouchInput(partial) {
    Object.assign(this.touch, partial);
  }

  triggerAction(action) {
    if (action === 'horn') {
      this.sound.unlock();
      const spec = VEHICLE_PROFILES[this.vehicleId];
      this.sound.playHorn(spec?.hornFreq || 360);
    }
    if (action === 'siren') this.toggleSiren();
    if (action === 'enterExit') this.toggleViewMode();
    if (action === 'respawn') {
      this._tmpUp.set(0, 1, 0);
      if (this.vehicleObj?.root) this._tmpUp.applyQuaternion(this.vehicleObj.root.quaternion);
      if (this._tmpUp.y < 0.55) {
        this.antiFlip();
      } else {
        this.spawnVehicle(this.vehicleId, false);
        this.showToast('Respawned at Shri Annapurna Sweets & Snacks');
      }
    }
    if (action === 'logs' && this.onToggleLogs) this.onToggleLogs();
  }

  showToast(text) {
    this.toast = { text, tone: 'info', timer: 3.0 };
  }

  bindEvents() {
    this._onKeyDown = (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) {
        if (this.introActive && (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter')) {
          this.skipIntro();
          return;
        }
        if (e.code === 'KeyV') this.toggleViewMode();
        if (e.code === 'KeyK') this.toggleHelmet();
        if (e.code === 'KeyN') this.toggleDayNight();
        if (e.code === 'KeyG') this.toggleSiren();
        if (e.code === 'KeyE') {
          if (this.isFallen) this.pickUpBike();
          else this.eatAtHub();
        }
        if (e.code === 'KeyF' && this.isFallen) this.pickUpBike();
        if (e.code === 'KeyH') this.triggerAction('horn');
        if (e.code === 'KeyR') this.triggerAction('respawn');
        if (e.code === 'KeyL' && this.onToggleLogs) this.onToggleLogs();
      }
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onResize = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      if (this.composer) this.composer.setSize(w, h);
      if (this.bloomPass) {
        const bs = (QUALITY_PRESETS[this.quality] || QUALITY_PRESETS.perf).bloomScale ?? 0.5;
        this.bloomPass.resolution.set(Math.max(1, Math.floor(w * bs)), Math.max(1, Math.floor(h * bs)));
      }
    };
    this._onBlur = () => {
      this.keys.clear();
      this.touch = { throttle: 0, steer: 0, gas: false, brake: false, boost: false, steerLeft: false, steerRight: false };
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('resize', this._onResize);
    window.addEventListener('blur', this._onBlur);
  }

  updatePlayer(dt) {
    if (!this.raycastVehicle || !this.chassisBody) return;
    const spec = VEHICLE_PROFILES[this.vehicleId] || VEHICLE_PROFILES.sedan;
    const p = spec.physics;

    // When bike & rider have fallen, slide softly to rest & animate tumbling rider arc!
    if (this.isFallen) {
      for (let i = 0; i < 4; i += 1) this.raycastVehicle.setBrake(p.brakeForce * 0.4, i);
      this.raycastVehicle.applyEngineForce(0, 2);
      this.raycastVehicle.applyEngineForce(0, 3);
      this.physicsWorld.step(1 / 60, dt, 3);
      this.syncVehicleVisual(dt, 0, false);
      // Tip ENTIRE two-wheeler (body + wheels) visually flat onto its side!
      const tip = THREE.MathUtils.lerp(this.vehicleObj.body.rotation.z, this.fallSide * 1.32, Math.min(1, dt * 7.5));
      this.vehicleObj.body.rotation.z = tip;
      for (const w of this.vehicleObj.wheels) w.steerPivot.rotation.z = tip;
      if (this.fallenRider) {
        if (this.fallenRider.position.y > 0.78 || this._riderVel.y > 0) {
          this.fallenRider.position.x += this._riderVel.x * dt;
          this.fallenRider.position.y += this._riderVel.y * dt;
          this.fallenRider.position.z += this._riderVel.z * dt;
          this._riderVel.y -= 13.5 * dt;
          this.fallenRider.rotation.x += dt * 4.5;
          this.fallenRider.rotation.z += dt * 3.2 * this.fallSide;
        } else {
          this.fallenRider.position.y = 0.76;
          this.fallenRider.rotation.x = THREE.MathUtils.lerp(this.fallenRider.rotation.x, Math.PI / 2, Math.min(1, dt * 6));
          this._riderVel.set(0, 0, 0);
        }
      }
      this.sound.updateEngine(false, 0, spec.category, false);
      return;
    }

    const forwardDot =
      this.chassisBody.velocity.x * Math.sin(this.player.yaw) +
      this.chassisBody.velocity.z * Math.cos(this.player.yaw);
    const touchBrakingForward = this.touch.brake && forwardDot > 1.4;
    const touchReverse = this.touch.brake && !touchBrakingForward;
    const touchGas = this.touch.gas || (this.touch.boost && !touchReverse);
    const fwd = THREE.MathUtils.clamp(
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) +
        (touchGas ? 1 : 0) -
        (touchReverse ? 0.82 : 0) +
        this.touch.throttle,
      -1,
      1
    );
    const steerIn = THREE.MathUtils.clamp(
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
        (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) +
        (this.touch.steerLeft ? 1 : 0) -
        (this.touch.steerRight ? 1 : 0) +
        this.touch.steer,
      -1,
      1
    );
    const brakeIn = this.keys.has('Space') || touchBrakingForward;
    const boostIn = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touch.boost) && this.boost > 2 && fwd > 0;

    if (boostIn) this.boost = Math.max(0, this.boost - dt * 28);
    else this.boost = Math.min(100, this.boost + dt * 16);

    // ~2-minute Energy / Hunger drain cycle (0.82%/s normal, 1.45%/s boosting)
    if (this.turboSec > 0) this.turboSec = Math.max(0, this.turboSec - dt);
    const drainRate = boostIn ? 1.45 : fwd !== 0 ? 0.82 : 0.4;
    this.energy = Math.max(0, this.energy - drainRate * dt);
    if (this.energy <= 25 && !this.lowEnergyWarned) {
      this.lowEnergyWarned = true;
      this.showToast('⚠ Low Energy! Eat at Shri Annapurna Sweets & Snacks (E)');
    }

    const speedMs = this.chassisBody.velocity.length();
    const speedKmh = speedMs * 3.6;
    const energyPenalty = this.energy <= 0 ? 0.55 : 1.0;
    const turboMult = this.turboSec > 0 ? 1.2 : 1.0;
    const forceMult = (boostIn ? 1.48 : 1.0) * energyPenalty * turboMult;
    const atTopSpeed = speedKmh >= p.maxSpeedKmh * (boostIn ? 1.25 : 1.0);
    // Negative engineForce drives along +Z in cannon-es default axle (-1,0,0) convention
    const engineForce = atTopSpeed ? 0 : -fwd * p.maxEngineForce * forceMult;
    const brake = brakeIn ? p.brakeForce : Math.abs(fwd) < 0.05 && speedMs < 2 ? p.brakeForce * 0.25 : 0;
    const steerAngle = THREE.MathUtils.clamp(steerIn, -1, 1) * p.maxSteer;

    this.raycastVehicle.applyEngineForce(engineForce, 2);
    this.raycastVehicle.applyEngineForce(engineForce, 3);
    this.raycastVehicle.setSteeringValue(steerAngle, 0);
    this.raycastVehicle.setSteeringValue(steerAngle, 1);
    for (let i = 0; i < 4; i += 1) this.raycastVehicle.setBrake(brake, i);

    // Water hazard check (safe on intact bridges; real sinking inside rivers, ponds, or Broken Jhulen Pole gap!)
    const waterHit = this.world.getWaterHazard?.(this.chassisBody.position.x, this.chassisBody.position.z);
    if (waterHit || this._inWater) {
      if (!this._inWater) {
        this._inWater = true;
        this._waterTime = 0;
        this._waterBodyName = waterHit?.name || 'Water';
        // Drop flat ground collision plane so the scooter/vehicle genuinely plunges & sinks below water surface!
        this.chassisBody.collisionFilterMask = this.GROUP_BUILDING;
        this.spawnSplash(this.chassisBody.position.x, this.chassisBody.position.z, 12);
        this.sound.playCrash();
        this.showToast(`💧 Splashed into ${this._waterBodyName}! Sinking...`);
      }
      this._waterTime += dt;
      // Apply heavy water drag & steady downward sink right beneath the blue water surface
      // (skip RaycastVehicle step so wheel rays cannot fight the sink against the flat ground plane!)
      const drag = Math.max(0.15, 1 - dt * 3.8);
      this.chassisBody.velocity.x *= drag;
      this.chassisBody.velocity.z *= drag;
      this.chassisBody.velocity.y = 0;
      this.chassisBody.position.x += this.chassisBody.velocity.x * dt;
      this.chassisBody.position.z += this.chassisBody.velocity.z * dt;
      this.chassisBody.position.y = Math.max(-1.85, this.chassisBody.position.y - dt * 1.45);
      if (this.elapsed - this._lastSplashTime > 0.32) {
        this._lastSplashTime = this.elapsed;
        this.spawnSplash(this.chassisBody.position.x, this.chassisBody.position.z, 5);
      }
      this.syncVehicleVisual(dt, 0, false);
      if (this.vehicleObj) {
        this.vehicleObj.body.rotation.z = Math.sin(this.elapsed * 3.2) * 0.16 + 0.14;
        this.vehicleObj.body.rotation.x = Math.cos(this.elapsed * 2.4) * 0.1 + 0.18;
      }
      this.sound.updateEngine(false, 0, spec.category, false);
      if (this._waterTime >= 2.1 || this.chassisBody.position.y <= -1.65) {
        if (this.vehicleObj) {
          this.vehicleObj.body.rotation.x = 0;
          this.vehicleObj.body.rotation.z = 0;
        }
        this.respawnAtHospital(this._waterBodyName);
      }
      return;
    }

    // Fixed timestep 1/60 with maxSubSteps = 3 prevents spiral-of-death lag spikes & wall tunneling
    this.physicsWorld.step(1 / 60, dt, 3);

    // Sync proximity static CANNON.Box pool around player every 0.25s (solid collisions on nearby town houses!)
    this._bgSyncTimer += dt;
    if (this._bgSyncTimer >= 0.25) {
      this._bgSyncTimer = 0;
      this.syncNearbyBuildingColliders(this.chassisBody.position.x, this.chassisBody.position.z);
    }

    // Fast proximity OBB/radius accident impulses vs 100+ AI vehicles & 160 NPCs
    const pRadius = Math.max(spec.width, spec.length) * 0.42;
    const pSpd = this.chassisBody.velocity.length();
    if (this.traffic) {
      const vHit = this.traffic.resolvePlayerCollisions(this.chassisBody.position.x, this.chassisBody.position.z, pRadius, pSpd);
      if (vHit) {
        const push = Math.max(2.5, pSpd * 0.55);
        this.chassisBody.velocity.x += vHit.nx * push;
        this.chassisBody.velocity.z += vHit.nz * push;
        this.chassisBody.position.x += vHit.nx * vHit.overlap * 0.65;
        this.chassisBody.position.z += vHit.nz * vHit.overlap * 0.65;
        if (pSpd > 5.0 && this.elapsed - this._lastCrashAlert > 1.8) {
          this._lastCrashAlert = this.elapsed;
          this.triggerImpactEffects(pSpd, vHit.hitX, vHit.hitZ, vHit.isPolice ? '🚨 POLICE COLLISION!' : '💥 ACCIDENT!');
        }
        if (pSpd > 4.2) this.triggerBikeFall(vHit.hitX, vHit.hitZ);
      }
    }
    if (this.pedestrians) {
      const nHit = this.pedestrians.resolvePlayerCollisions(this.chassisBody.position.x, this.chassisBody.position.z, pRadius, pSpd);
      if (nHit && this.elapsed - this._lastNpcAlert > 2.2) {
        this._lastNpcAlert = this.elapsed;
        this.sound.playCrash();
        this.showToast('⚠ Watch out for pedestrians!');
      }
    }

    // Keep vehicle upright & clamped safely inside map bounds
    const pos = this.chassisBody.position;
    if (pos.x < MAP_BOUNDS.minX + 10 || pos.x > MAP_BOUNDS.maxX - 10 || pos.z < MAP_BOUNDS.minZ + 10 || pos.z > MAP_BOUNDS.maxZ - 10) {
      this.chassisBody.position.x = THREE.MathUtils.clamp(pos.x, MAP_BOUNDS.minX + 10, MAP_BOUNDS.maxX - 10);
      this.chassisBody.position.z = THREE.MathUtils.clamp(pos.z, MAP_BOUNDS.minZ + 10, MAP_BOUNDS.maxZ - 10);
      this.chassisBody.velocity.scale(0.3, this.chassisBody.velocity);
    }

    this.syncVehicleVisual(dt, steerAngle, brakeIn);
    if (brakeIn && speedKmh > 28) {
      this.sound.playBrakeScreech();
      this.spawnDust(this.player.x, this.player.z);
    } else if (boostIn && speedKmh > 22) {
      this.spawnDust(this.player.x, this.player.z);
    }
    this.completeDeliveryCheck(dt);
    const isEv = spec.id === 'ev_coupe_suv' || spec.id === 'ev_scooter';
    this.sound.updateEngine(true, speedKmh / p.maxSpeedKmh, spec.category, isEv);
    this.sound.updateSiren(this.sirenOn && spec.isEmergency, this.elapsed, spec.sirenType || 'police');
  }

  syncVehicleVisual(dt, steerAngle, braking = false) {
    if (!this.vehicleObj || !this.chassisBody || !this.raycastVehicle) return;
    const spec = this.vehicleObj.spec;
    const p = spec.physics;
    this.vehicleObj.root.position.set(
      this.chassisBody.position.x,
      this.chassisBody.position.y - p.comY * 0.15,
      this.chassisBody.position.z
    );
    this.vehicleObj.root.quaternion.set(
      this.chassisBody.quaternion.x,
      this.chassisBody.quaternion.y,
      this.chassisBody.quaternion.z,
      this.chassisBody.quaternion.w
    );

    this._euler.setFromQuaternion(this.vehicleObj.root.quaternion, 'YXZ');
    this.player.x = this.chassisBody.position.x;
    this.player.z = this.chassisBody.position.z;
    this.player.yaw = this._euler.y;
    this.player.speed = this.chassisBody.velocity.length() * 3.6;

    // Spin & steer multi-part wheels
    const forwardSpeed = this.chassisBody.velocity.length();
    const spinDelta = (forwardSpeed / Math.max(0.15, spec.wheelR)) * dt;
    this.vehicleObj.wheels.forEach((w) => {
      if (w.isFront) w.steerPivot.rotation.y = steerAngle;
      w.spinGroup.rotation.x += spinDelta;
    });

    // Subtle body lean for bikes, scooters & cycle (skip while fallen!)
    if (spec.leanFactor && !this.isFallen) {
      const targetLean = -steerAngle * spec.leanFactor * Math.min(1, forwardSpeed / 12);
      this.vehicleObj.body.rotation.z = THREE.MathUtils.lerp(this.vehicleObj.body.rotation.z, targetLean, Math.min(1, dt * 8));
    }

    // Brake light glow + brightening additive sprites
    if (this.vehicleObj.tailMat) {
      this.vehicleObj.tailMat.emissiveIntensity = braking ? 2.8 : 0.7;
      const bSprites = this.vehicleObj.tailMat.userData?.brakeSprites;
      if (bSprites) {
        for (const s of bSprites) s.material.opacity = braking ? 0.95 : 0.25;
      }
    }

    // Dynamic flashing emergency lightbar (additive glow sprites always fast; PointLight only on PC High)
    if (this.vehicleObj.emergencyBar) {
      const qPreset = QUALITY_PRESETS[this.quality] || QUALITY_PRESETS.perf;
      updateEmergencyLightbar(this.vehicleObj.emergencyBar, this.sirenOn, this.elapsed, Boolean(qPreset.useLightbarLights));
    }
  }

  updateCamera(dt) {
    if (!this.running) {
      const ang = this.elapsed * 0.16;
      this._camTarget.set(this.player.x + Math.sin(ang) * 14, 6.2, this.player.z + Math.cos(ang) * 14);
      this.camera.position.lerp(this._camTarget, Math.min(1, dt * 3));
      this._camLook.set(HUB_POS.x + 2, 2.2, HUB_POS.z + 8);
      this.camera.lookAt(this._camLook);
      return;
    }

    // ~3-second cinematic restaurant intro orbiting Shri Annapurna Sweets & Snacks!
    if (this.introActive) {
      const t = 1 - Math.max(0, this.introTimer) / 3.0;
      const sweepAng = THREE.MathUtils.lerp(-0.62, 0.55, t);
      const radius = THREE.MathUtils.lerp(22, 16.5, t);
      this._camTarget.set(
        HUB_POS.x + Math.sin(sweepAng) * radius,
        THREE.MathUtils.lerp(11.5, 6.8, t),
        HUB_POS.z + Math.cos(sweepAng) * radius + 4.5
      );
      this.camera.position.lerp(this._camTarget, Math.min(1, dt * 5));
      this._camLook.set(HUB_POS.x + 2.5, 5.4, HUB_POS.z + 1.5);
      this.camera.lookAt(this._camLook);
      return;
    }

    if (this.viewMode === 'topdown') {
      // Pure North-up (-Z top of screen, +X right of screen) framing BOTH rivers & bridges!
      this._camTarget.set(45, 1620, 72);
      this._camLook.set(45, 0, 60);
    } else if (this.viewMode === 'overview') {
      // Angled North-up aerial view centered over the real Kuchinda OSM layout (zero flipped axes!)
      this._camTarget.set(this.player.x * 0.35 + 40, 620, this.player.z * 0.35 + 220);
      this._camLook.set(this.player.x * 0.35 + 40, 0, this.player.z * 0.35 + 10);
    } else {
      const spec = VEHICLE_PROFILES[this.vehicleId] || VEHICLE_PROFILES.sedan;
      const dist = spec.category === 'heavy' ? 16.5 : spec.category === 'cycle' || spec.category === 'scooter' || spec.category === 'bike' ? 8.2 : 10.6;
      const height = spec.category === 'heavy' ? 6.8 : 4.4;
      this._camTarget.set(
        this.player.x - Math.sin(this.player.yaw) * dist,
        height,
        this.player.z - Math.cos(this.player.yaw) * dist
      );
      this._camLook.set(
        this.player.x + Math.sin(this.player.yaw) * 7,
        spec.height * 0.7 + 0.6,
        this.player.z + Math.cos(this.player.yaw) * 7
      );
    }
    this.camera.position.lerp(this._camTarget, Math.min(1, dt * 6));
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const s = this.shakeMag * (this.shakeTime / 0.35);
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s * 0.7;
    }
    this.camera.lookAt(this._camLook);
  }

  updateLighting(dt) {
    const qPreset = QUALITY_PRESETS[this.quality] || QUALITY_PRESETS.pc_high;
    this.nightFactor = THREE.MathUtils.lerp(this.nightFactor, this.timeOfDay === 'night' ? 1 : 0, Math.min(1, dt * 3.5));
    const n = this.nightFactor;

    // Live scrolling river & pond caustics/ripples + Fresnel haze sync
    if (this.world.waterNormalTex) {
      this.world.waterNormalTex.offset.x = (this.elapsed * 0.045) % 1;
      this.world.waterNormalTex.offset.y = (this.elapsed * 0.025) % 1;
    }
    if (this.world.streetLampMat) {
      this.world.streetLampMat.emissiveIntensity = THREE.MathUtils.lerp(0.55, 2.35, n);
    }

    // Warm golden-daylight horizon blending into deep indigo night
    this.scene.background.setRGB(
      THREE.MathUtils.lerp(0.84, 0.06, n),
      THREE.MathUtils.lerp(0.90, 0.09, n),
      THREE.MathUtils.lerp(0.955, 0.17, n)
    );
    this.scene.fog.color.copy(this.scene.background);
    const baseFog = THREE.MathUtils.lerp(qPreset.fogDay, qPreset.fogNight, n);
    this.scene.fog.density =
      this.viewMode === 'topdown' ? baseFog * 0.08 : this.viewMode === 'overview' ? baseFog * 0.24 : baseFog;
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(1.08, 1.14, n);
    if (this.world.waterUniforms) {
      const wu = this.world.waterUniforms;
      wu.uTime.value = this.elapsed;
      wu.uFogColor.value.copy(this.scene.fog.color);
      wu.uFogDensity.value = this.scene.fog.density;
      wu.uNight.value = n;
    }
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.98, 0.58, n);
    this.sunLight.intensity = THREE.MathUtils.lerp(1.42, 0.46, n);
    if (this.sunLight.castShadow) {
      const sx = Math.round(this.player.x / 8) * 8;
      const sz = Math.round(this.player.z / 8) * 8;
      this.sunLight.target.position.set(sx, 0, sz);
      this.sunLight.position.set(sx + 110, 170, sz + 85);
    }

    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 3.8);
    if (this.world.hubPickupRing) {
      const hr = this.world.hubPickupRing;
      hr.haloRing.scale.setScalar(0.96 + pulse * 0.22);
      hr.haloRing.material.opacity = 0.28 + (1 - pulse) * 0.5;
      hr.innerDisc.material.opacity = 0.2 + pulse * 0.16;
      if (hr.glowBand) hr.glowBand.material.opacity = 0.24 + pulse * 0.26;
    }

    const labelSq = (this.viewMode === 'ground' ? qPreset.labelCull : 2600) ** 2;
    for (const l of this.world.labelSprites) {
      l.sprite.visible = (l.x - this.player.x) ** 2 + (l.z - this.player.z) ** 2 <= labelSq;
    }
  }

  drawRadar() {
    const canvas = this.radarCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    const half = size / 2;
    const scale = this.viewMode === 'topdown' ? 0.068 : this.viewMode === 'overview' ? 0.088 : 0.24;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    const toX = (wx) => half + (wx - this.player.x) * scale;
    const toY = (wz) => half + (wz - this.player.z) * scale;

    // 1. Rivers (blue lines)
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const rv of this.world.blueprintRivers || []) {
      ctx.lineWidth = Math.max(4, rv.width * scale);
      ctx.beginPath();
      ctx.moveTo(toX(rv.points[0][0]), toY(rv.points[0][1]));
      for (let i = 1; i < rv.points.length; i += 1) ctx.lineTo(toX(rv.points[i][0]), toY(rv.points[i][1]));
      ctx.stroke();
    }

    // 2. Ponds
    ctx.fillStyle = '#0284c7';
    for (const p of this.world.blueprintPonds || []) {
      ctx.beginPath();
      ctx.arc(toX(p.x), toY(p.z), Math.max(3, p.radius * scale), 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Parks / Forest
    ctx.fillStyle = 'rgba(34, 197, 94, 0.38)';
    for (const zItem of this.world.blueprintZones || []) {
      ctx.beginPath();
      ctx.arc(toX(zItem.x), toY(zItem.z), zItem.radius * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Exact 3-Tier Road Width Hierarchy synced with 3D world!
    const drawTier = (roads, color, minW) => {
      ctx.strokeStyle = color;
      for (const r of roads) {
        if (!r.points || r.points.length < 2) continue;
        ctx.lineWidth = Math.max(minW, r.width * scale);
        ctx.beginPath();
        ctx.moveTo(toX(r.points[0][0]), toY(r.points[0][1]));
        for (let i = 1; i < r.points.length; i += 1) ctx.lineTo(toX(r.points[i][0]), toY(r.points[i][1]));
        ctx.stroke();
      }
    };
    drawTier(this.world.shortcutRoads, 'rgba(245, 158, 11, 0.65)', 1.0); // NARROW
    drawTier(this.world.townRoads, '#6b7280', 1.8); // MEDIUM
    drawTier(this.world.highways, '#e5e7eb', 3.4); // WIDE

    // 5. Intact Bridges
    ctx.strokeStyle = '#38bdf8';
    for (const br of this.world.blueprintBridges || []) {
      ctx.lineWidth = Math.max(3.6, br.width * scale + 1);
      ctx.beginPath();
      ctx.moveTo(toX(br.x1), toY(br.z1));
      ctx.lineTo(toX(br.x2), toY(br.z2));
      ctx.stroke();
    }

    // 6. Broken Jhulen Pole / Jhulenpool warning diamond (clamped to rim)
    if (this.world.brokenJhulenPole) {
      const bx = (this.world.brokenJhulenPole.coords.x + this.world.brokenJhulenPole.endCoords.x) / 2;
      const bz = (this.world.brokenJhulenPole.coords.z + this.world.brokenJhulenPole.endCoords.z) / 2;
      const sx = toX(bx);
      const sy = toY(bz);
      const dx = sx - half;
      const dy = sy - half;
      const dist = Math.hypot(dx, dy);
      const maxR = half - 10;
      const ix = dist > maxR ? half + (dx / dist) * maxR : sx;
      const iy = dist > maxR ? half + (dy / dist) * maxR : sy;
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(ix, iy - 6);
      ctx.lineTo(ix + 5.5, iy);
      ctx.lineTo(ix, iy + 6);
      ctx.lineTo(ix - 5.5, iy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 7. Shri Annapurna hub dot + pulsing orange Pickup/Refill Zone ring!
    const drop = this.world.hubDropPos || HUB_POS;
    const pulseR = 6.2 + (0.5 + 0.5 * Math.sin(this.elapsed * 3.8)) * 3.5;
    ctx.strokeStyle = 'rgba(249, 115, 22, 0.88)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(toX(drop.x), toY(drop.z), pulseR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(toX(HUB_POS.x), toY(HUB_POS.z), 4.5, 0, Math.PI * 2);
    ctx.fill();

    const rgcMarkers = [
      { id: 'rajiv_gandhi_chowk', color: '#ef4444', r: 3.6 },
      { id: 'pramin_electronics', color: '#38bdf8', r: 3.0 },
      { id: 'sahu_hotel', color: '#fb923c', r: 3.0 },
      { id: 'mahaveer_furniture', color: '#a855f7', r: 3.0 },
      { id: 'shree_shyam_motors', color: '#3b82f6', r: 3.0 },
      { id: 'royal_galaxy_hotel', color: '#818cf8', r: 3.0 },
      { id: 'a1_interior', color: '#94a3b8', r: 2.6 },
      { id: 'hotel_delux', color: '#f43f5e', r: 2.8 },
      { id: 'kuchinda_main_market_complex', color: '#38bdf8', r: 4.2 },
    ];
    for (const m of rgcMarkers) {
      const pl = this.world.placesById?.get(m.id);
      if (!pl) continue;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(toX(pl.coords.x), toY(pl.coords.z), m.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // Main Market (Hospital Rd) marker + Active Delivery destination dot
    if (this.world.mainMarketPos) {
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(toX(this.world.mainMarketPos.x), toY(this.world.mainMarketPos.z), 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    if (this.order?.phase === 'dropoff' && this.order.coords) {
      const dx = this.order.coords.x - this.player.x;
      const dz = this.order.coords.z - this.player.z;
      const sx = toX(this.order.coords.x);
      const sy = toY(this.order.coords.z);
      // Bright green dashed route line from player straight to ACTUAL delivery destination
      ctx.save();
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2.0;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(half, half);
      ctx.lineTo(sx, sy);
      ctx.stroke();
      ctx.restore();

      // Clamped pulsing green destination chevron on radar rim when off-screen!
      const sdx = sx - half;
      const sdy = sy - half;
      const sDist = Math.hypot(sdx, sdy);
      const maxR = half - 10;
      const mx = sDist > maxR ? half + (sdx / sDist) * maxR : sx;
      const my = sDist > maxR ? half + (sdy / sDist) * maxR : sy;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(Math.atan2(dx, -dz));
      ctx.fillStyle = '#4ade80';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.lineTo(-5, 4.5);
      ctx.lineTo(5, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Player camera arrow (yaw = Math.PI means looking North/-Z UP on the North-up radar!)
    ctx.translate(half, half);
    ctx.rotate(Math.PI - this.player.yaw);
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(-4.5, 5);
    ctx.lineTo(4.5, 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.stroke();
  }

  emitHud() {
    const spec = VEHICLE_PROFILES[this.vehicleId] || VEHICLE_PROFILES.sedan;
    const targetCoords = this.order
      ? this.order.phase === 'pickup'
        ? this.world.hubDropPos || HUB_POS
        : this.order.coords
      : HUB_POS;
    const targetName = this.order
      ? this.order.phase === 'pickup'
        ? 'Shri Annapurna Pickup'
        : this.order.destinationName
      : 'Shri Annapurna Hub';
    const dtx = targetCoords.x - this.player.x;
    const dtz = targetCoords.z - this.player.z;
    const dTarget = Math.hypot(dtx, dtz);
    const targetDir = getCompassDir(dtx, dtz);
    const dHub = Math.hypot(HUB_POS.x - this.player.x, HUB_POS.z - this.player.z);
    this.onHudUpdate({
      running: this.running,
      mode: this.viewMode === 'overview' ? 'freeroam' : 'delivery',
      cash: this.cash,
      score: this.score,
      streak: this.streak,
      deliveriesDone: this.deliveriesDone,
      energy: Math.round(this.energy),
      hp: Math.round(this.hp),
      helmetOn: Boolean(this.helmetOn),
      isTwoWheeler: Boolean(this.isTwoWheeler()),
      introActive: Boolean(this.introActive),
      boost: Math.round(this.boost),
      speedKmh: Math.round(this.player.speed),
      vehicleId: spec.id,
      vehicleName:
        this.viewMode === 'topdown'
          ? 'Top-Down Map (V)'
          : this.viewMode === 'overview'
            ? 'Aerial View (V)'
            : spec.name,
      inVehicle: true,
      isFallen: Boolean(this.isFallen),
      isEmergency: Boolean(spec.isEmergency),
      sirenOn: Boolean(this.sirenOn && spec.isEmergency),
      nearbyVehicleName: null,
      nearHub: dHub <= 30,
      wantedLevel: 0,
      wantedClearSec: 0,
      radioMode: this.sound?.radioMode || RADIO_MODES[0],
      soundMuted: Boolean(this.sound?.muted),
      timeOfDay: this.timeOfDay,
      quality: QUALITY_PRESETS[this.quality]?.label || '60 FPS',
      fps: this.fps,
      aiTrafficCount: this.traffic ? this.traffic.getActiveCount() : 0,
      pedCount: this.pedestrians ? this.pedestrians.getActiveCount() : 0,
      turboSec: Math.ceil(this.turboSec),
      order: this.order ? { ...this.order, timeLeft: Math.ceil(this.order.timeLeft) } : null,
      target: {
        name: targetName,
        distance: Math.round(dTarget * METERS_PER_UNIT),
        distanceText: formatDistance(dTarget),
        direction: targetDir,
      },
      toast: this.toast ? { text: this.toast.text, tone: this.toast.tone } : null,
      banner: null,
    });
  }

  loop = () => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;
    this._fpsFrames += 1;
    this._fpsTimer += dt;
    if (this._fpsTimer >= 0.5) {
      this.fps = Math.min(120, Math.round(this._fpsFrames / this._fpsTimer));
      this._fpsFrames = 0;
      this._fpsTimer = 0;
    }
    if (this.toast) {
      this.toast.timer -= dt;
      if (this.toast.timer <= 0) this.toast = null;
    }
    if (this.introActive) {
      this.introTimer -= dt;
      if (this.introTimer <= 0) this.skipIntro();
    }
    if (this.running && !this.introActive) this.updatePlayer(dt);
    const activeSpec = VEHICLE_PROFILES[this.vehicleId];
    if (this.traffic) {
      this.traffic.update(
        dt,
        {
          x: this.player.x,
          z: this.player.z,
          yaw: this.player.yaw,
          speedMs: this.chassisBody ? this.chassisBody.velocity.length() : 0,
          isEmergency: Boolean(activeSpec?.isEmergency),
          sirenOn: Boolean(this.sirenOn),
        },
        () => this.sound.playHorn(440)
      );
    }
    if (this.pedestrians) this.pedestrians.update(dt, this.player.x, this.player.z);
    this.updateDust(dt);
    this.updateLighting(dt);
    this.updateCamera(dt);
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (this.running) this.drawRadar();

    this.hudTimer += dt;
    if (this.hudTimer >= 0.14) {
      this.hudTimer = 0;
      this.emitHud();
    }
  };

  dispose() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('blur', this._onBlur);
    if (this._sparkInst) {
      this._sparkInst.geometry.dispose();
      this._sparkInst.material.dispose();
    }
    if (this._dustInst) {
      this._dustInst.geometry.dispose();
      this._dustInst.material.dispose();
    }
    if (this._splashInst) {
      this._splashInst.geometry.dispose();
      this._splashInst.material.dispose();
    }
    if (this._envRT) this._envRT.dispose();
    if (this.composer) this.composer.dispose?.();
    if (this.traffic) this.traffic.dispose();
    if (this.pedestrians) this.pedestrians.dispose();
    if (this.sound) this.sound.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
