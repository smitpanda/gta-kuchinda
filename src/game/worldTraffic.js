import * as THREE from 'three';

function polylineLen(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    sum += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  }
  return sum;
}

function polylineDistAt(pts, dist) {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[i + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (acc + len >= dist || i === pts.length - 2) {
      const f = len > 0.01 ? Math.max(0, Math.min(1, (dist - acc) / len)) : 0;
      const l = len || 1;
      return { x: x1 + dx * f, z: z1 + dz * f, dx: dx / l, dz: dz / l, nx: -dz / l, nz: dx / l };
    }
    acc += len;
  }
  return { x: pts[0][0], z: pts[0][1], dx: 1, dz: 0, nx: 0, nz: 1 };
}

function isNearBrokenBridge(pts, brokenBridge) {
  if (!brokenBridge) return false;
  const bx = (brokenBridge.coords.x + brokenBridge.endCoords.x) / 2;
  const bz = (brokenBridge.coords.z + brokenBridge.endCoords.z) / 2;
  return pts.some(([px, pz]) => Math.hypot(px - bx, pz - bz) < 46);
}

/**
 * Lightweight O(1) Spatial Grid Hash — avoids O(N²) checks across 260+ entities!
 */
class SpatialGrid {
  constructor(cellSize = 20) {
    this.cellSize = cellSize;
    this.buckets = new Map();
    this._pool = [];
  }

  clear() {
    for (const arr of this.buckets.values()) {
      arr.length = 0;
      this._pool.push(arr);
    }
    this.buckets.clear();
  }

  _key(cx, cz) {
    return (cx + 128) * 512 + (cz + 128);
  }

  insert(x, z, item) {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    const k = this._key(cx, cz);
    let arr = this.buckets.get(k);
    if (!arr) {
      arr = this._pool.length ? this._pool.pop() : [];
      this.buckets.set(k, arr);
    }
    arr.push(item);
  }

  forEachNear(x, z, fn) {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        const arr = this.buckets.get(this._key(cx + dx, cz + dz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i += 1) fn(arr[i]);
      }
    }
  }
}

export const vehicleSpatialGrid = new SpatialGrid(22);
export const npcSpatialGrid = new SpatialGrid(14);

/**
 * High-Throughput InstancedMesh Traffic Manager (60 FPS safe on PC & Mobile!).
 * Maintains AT LEAST 100 ACTIVE VEHICLES across Kuchinda roads (cars, bikes,
 * SUVs, police patrols with flashing beacons) PLUS timed spawners:
 *  - Ambulance dispatched every 10s from Sub Divisional Hospital Kuchinda
 *  - Passenger Bus dispatched every 10s from New Bus Stand Kuchinda
 * Includes O(1) spatial-grid forward look-ahead braking, NPC yielding,
 * emergency siren pull-aside, brake-light brightening, and gentle stuck horn!
 */
export class TrafficManager {
  constructor(scene, osmData) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.dummy = new THREE.Object3D();
    this.tmpColor = new THREE.Color();

    const highways = osmData.roads?.highways || [];
    const townRoads = osmData.roads?.townRoads || [];
    const brokenBridge = osmData.brokenJhulenPole || null;

    this.mainRoads = highways.filter((r) => r.points?.length >= 2 && !isNearBrokenBridge(r.points, brokenBridge));
    this.townCorridors = townRoads.filter((r) => r.points?.length >= 2 && (r.length || polylineLen(r.points)) >= 48 && !isNearBrokenBridge(r.points, brokenBridge));
    this.allCorridors = [...this.mainRoads, ...this.townCorridors];

    // Pick anchor corridors for timed Ambulance (Hospital / Deogarh Rd / Bonaigarh Rd) & Bus (New Bus Stand / NH 49)
    this.ambulanceRoutes = [
      highways.find((r) => r.id === 'osm_way_233584400'), // Deogarh Rd S (Hospital)
      highways.find((r) => r.id === 'osm_way_217808318'), // Deogarh Rd N
      highways.find((r) => r.id === 'osm_way_1256929818'), // Kuchinda–Bonaigarh Rd
      highways.find((r) => r.id === 'osm_way_731079888'), // Bypass Rd
    ].filter(Boolean);
    this.busRoutes = [
      highways.find((r) => r.id === 'osm_way_731079888'), // Bypass Rd (passes Kuchinda Market Bus Stop!)
      highways.find((r) => r.id === 'osm_way_731079887'), // Bonaigarh East (New Bus Stand)
      highways.find((r) => r.id === 'osm_way_1256929818'), // Kuchinda–Bonaigarh Rd
      highways.find((r) => r.id === 'osm_way_1256929814'), // NH 49
      highways.find((r) => r.id === 'osm_way_217808318'), // Deogarh Rd N
    ].filter(Boolean);

    // Build shared InstancedMesh groups (ULTRA-LOW DRAW CALLS: ~9 draw calls for 108+ vehicles!)
    const paintCarMat = new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.55 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0b1724, roughness: 0.08, metalness: 0.9 });
    const redMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const blueMat = new THREE.MeshBasicMaterial({ color: 0x3b82f6 });

    // 1. Cars / SUVs / Police (78 total: 72 civilian + 6 flashing Police Patrols) + driver silhouettes!
    this.carAgents = [];
    this.carBodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.78, 0.72, 4.1), paintCarMat, 78);
    this.carCabinInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.52, 0.54, 2.25), glassMat, 78);
    this.carDriverInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.18, 6, 5), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 }), 78);
    this.carBrakeInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.62, 0.16, 0.12), new THREE.MeshBasicMaterial({ color: 0xff2222 }), 78);
    this.policeLightL = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.16, 0.24), redMat, 6);
    this.policeLightR = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.16, 0.24), blueMat, 6);

    const carColors = [0xd93829, 0xcbd5e1, 0xf59e0b, 0x1b3a6b, 0x0284c7, 0x15803d, 0x8f3a2c, 0x475569, 0xf8fafc, 0x7c3aed];
    const bonRoad = highways.find((r) => r.id === 'osm_way_1256929818');

    for (let i = 0; i < 78; i += 1) {
      const isPolice = i >= 72;
      const road =
        i < 4 && bonRoad
          ? bonRoad
          : this.allCorridors[i % Math.max(1, this.allCorridors.length)] || highways[0];
      const len = polylineLen(road.points);
      const dir = i % 2 === 0 ? 1 : -1;
      const startDist =
        i < 4 && bonRoad
          ? (0.48 + i * 0.11) * len
          : ((i * 0.193) % 0.94) * len;
      this.carAgents.push({
        isPolice,
        policeIdx: isPolice ? i - 72 : -1,
        points: road.points,
        len,
        dist: startDist,
        dir,
        laneOffset: road.width >= 12 ? 3.2 : 1.7,
        speed: isPolice ? 16 + (i % 3) * 2 : 10 + (i % 6) * 1.9,
        curSpeed: isPolice ? 16 : 10,
        yieldOff: 0,
        braking: false,
        stuckTime: 0,
        wx: 0,
        wz: 0,
      });
      this.tmpColor.setHex(isPolice ? 0xf8fafc : carColors[i % carColors.length]);
      this.carBodyInst.setColorAt(i, this.tmpColor);
    }
    this.carBodyInst.instanceColor.needsUpdate = true;

    // 2. Bikes & Scooters (20 active 2-wheelers with helmeted riders!)
    this.bikeAgents = [];
    this.bikeBodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.75, 2.0), paintCarMat, 20);
    this.bikeRiderInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.24, 0.92, 6), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 }), 20);
    this.bikeHelmInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.18, 6, 5), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.3 }), 20);
    const bikeColors = [0x15803d, 0xe11d48, 0x38bdf8, 0xf97316, 0x1c1c20, 0xfacc15];
    for (let i = 0; i < 20; i += 1) {
      const road = this.allCorridors[(i * 3) % Math.max(1, this.allCorridors.length)] || highways[0];
      const len = polylineLen(road.points);
      this.bikeAgents.push({
        points: road.points,
        len,
        dist: ((i * 0.23) % 0.92) * len,
        dir: i % 2 === 0 ? 1 : -1,
        laneOffset: road.width >= 12 ? 4.4 : 2.1,
        speed: 11 + (i % 5) * 2.0,
      });
      this.tmpColor.setHex(bikeColors[i % bikeColors.length]);
      this.bikeBodyInst.setColorAt(i, this.tmpColor);
    }
    this.bikeBodyInst.instanceColor.needsUpdate = true;

    // 3. Timed Ambulances (cap 6, dispatched every 10s from Sub Divisional Hospital Kuchinda!)
    this.ambulances = [];
    this.ambBodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.12, 1.85, 5.2), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.25 }), 6);
    this.ambStripeInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.18, 0.28, 5.26), redMat, 6);
    this.ambLightL = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.2, 0.3), redMat, 6);
    this.ambLightR = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.2, 0.3), blueMat, 6);
    for (let i = 0; i < 6; i += 1) this.ambulances.push({ active: false, points: null, len: 0, dist: 0, dir: 1, speed: 19, laneOffset: 3.0 });

    // 4. Timed Passenger Buses (cap 6, dispatched every 10s from New Bus Stand Kuchinda!)
    this.buses = [];
    this.busBodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 2.55, 9.0), new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.36, metalness: 0.28 }), 6);
    this.busGlassInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.55, 0.85, 7.6), glassMat, 6);
    for (let i = 0; i < 6; i += 1) this.buses.push({ active: false, points: null, len: 0, dist: 0, dir: 1, speed: 12.5, laneOffset: 3.4 });

    // Pre-dispatch 3 ambulances + 3 buses right at startup so total starts >= 104 immediately!
    this.ambTimer = 0;
    this.busTimer = 0;
    this.ambRouteIdx = 0;
    this.busRouteIdx = 0;
    for (let k = 0; k < 3; k += 1) {
      this.dispatchAmbulance(k * 0.22);
      this.dispatchBus(k * 0.25);
    }

    // Never frustrate frustum culling for dynamic instanced pools
    for (const im of [
      this.carBodyInst, this.carCabinInst, this.carDriverInst, this.carBrakeInst, this.policeLightL, this.policeLightR,
      this.bikeBodyInst, this.bikeRiderInst, this.bikeHelmInst,
      this.ambBodyInst, this.ambStripeInst, this.ambLightL, this.ambLightR,
      this.busBodyInst, this.busGlassInst,
    ]) {
      im.frustumCulled = false;
      this.group.add(im);
    }

    this.flashElapsed = 0;
    this._frameCount = 0;
    this._lastHornTime = -10;
  }

  dispatchAmbulance(startFrac = 0.02) {
    if (!this.ambulanceRoutes.length) return;
    const slot = this.ambulances.find((a) => !a.active) || this.ambulances[this.ambRouteIdx % this.ambulances.length];
    const road = this.ambulanceRoutes[this.ambRouteIdx % this.ambulanceRoutes.length];
    this.ambRouteIdx += 1;
    const len = polylineLen(road.points);
    slot.active = true;
    slot.points = road.points;
    slot.len = len;
    slot.dir = this.ambRouteIdx % 2 === 0 ? 1 : -1;
    slot.dist = slot.dir > 0 ? len * startFrac : len * (1 - startFrac);
    slot.laneOffset = road.width >= 12 ? 3.2 : 1.9;
  }

  dispatchBus(startFrac = 0.02) {
    if (!this.busRoutes.length) return;
    const slot = this.buses.find((b) => !b.active) || this.buses[this.busRouteIdx % this.buses.length];
    const road = this.busRoutes[this.busRouteIdx % this.busRoutes.length];
    this.busRouteIdx += 1;
    const len = polylineLen(road.points);
    slot.active = true;
    slot.points = road.points;
    slot.len = len;
    slot.dir = this.busRouteIdx % 2 === 0 ? 1 : -1;
    slot.dist = slot.dir > 0 ? len * startFrac : len * (1 - startFrac);
    slot.laneOffset = road.width >= 12 ? 3.5 : 2.1;
  }

  getActiveCount() {
    const ambOn = this.ambulances.filter((a) => a.active).length;
    const busOn = this.buses.filter((b) => b.active).length;
    return this.carAgents.length + this.bikeAgents.length + ambOn + busOn;
  }

  update(dt, playerState = null, onAiHorn = null) {
    this.flashElapsed += dt;
    this._frameCount = (this._frameCount + 1) % 60;
    const flash = Math.floor(this.flashElapsed * 7) % 2 === 0;
    const d = this.dummy;
    const pX = playerState?.x ?? 99999;
    const pZ = playerState?.z ?? 99999;

    // Rebuild O(1) vehicle spatial grid for smart braking, yielding & NPC dodging
    vehicleSpatialGrid.clear();
    if (playerState) {
      vehicleSpatialGrid.insert(playerState.x, playerState.z, {
        id: 'player',
        x: playerState.x,
        z: playerState.z,
        fx: Math.sin(playerState.yaw || 0),
        fz: Math.cos(playerState.yaw || 0),
        speed: playerState.speedMs || 0,
        isEmergency: Boolean(playerState.isEmergency && playerState.sirenOn),
        isPlayer: true,
      });
    }
    for (let i = 0; i < this.carAgents.length; i += 1) {
      const a = this.carAgents[i];
      if (a.wx !== 0 || a.wz !== 0) {
        vehicleSpatialGrid.insert(a.wx, a.wz, { id: `c${i}`, x: a.wx, z: a.wz, fx: a.fx || 0, fz: a.fz || 1, speed: a.curSpeed || 0, isEmergency: a.isPolice });
      }
    }
    for (let i = 0; i < this.bikeAgents.length; i += 1) {
      const a = this.bikeAgents[i];
      if (a.wx) vehicleSpatialGrid.insert(a.wx, a.wz, { id: `b${i}`, x: a.wx, z: a.wz, fx: a.fx || 0, fz: a.fz || 1, speed: a.speed, isEmergency: false });
    }
    for (let i = 0; i < this.ambulances.length; i += 1) {
      const a = this.ambulances[i];
      if (a.active && a.wx !== undefined) vehicleSpatialGrid.insert(a.wx, a.wz, { id: `a${i}`, x: a.wx, z: a.wz, fx: a.fx || 0, fz: a.fz || 1, speed: a.speed, isEmergency: true });
    }
    for (let i = 0; i < this.buses.length; i += 1) {
      const b = this.buses[i];
      if (b.active && b.wx !== undefined) vehicleSpatialGrid.insert(b.wx, b.wz, { id: `u${i}`, x: b.wx, z: b.wz, fx: b.fx || 0, fz: b.fz || 1, speed: b.speed, isEmergency: false });
    }

    // 10-second timed spawners!
    this.ambTimer += dt;
    if (this.ambTimer >= 10) {
      this.ambTimer = 0;
      this.dispatchAmbulance(0.01);
    }
    this.busTimer += dt;
    if (this.busTimer >= 10) {
      this.busTimer = 0;
      this.dispatchBus(0.01);
    }

    // Update 78 cars / SUVs / Police patrols with smart forward look-ahead & emergency yield!
    for (let i = 0; i < this.carAgents.length; i += 1) {
      const a = this.carAgents[i];
      const nearPlayer = (a.wx - pX) ** 2 + (a.wz - pZ) ** 2 <= 65 * 65;
      const runBrain = nearPlayer || (this._frameCount + i) % 3 === 0;

      const basePt = polylineDistAt(a.points, a.dist);
      const fx = basePt.dx * a.dir;
      const fz = basePt.dz * a.dir;
      a.fx = fx;
      a.fz = fz;

      if (runBrain) {
        const myId = `c${i}`;
        let targetSpeed = a.speed;
        let blockedByPlayer = false;
        let yieldTarget = 0;

        // Forward cone check against other vehicles & player + emergency yield behind
        vehicleSpatialGrid.forEachNear(a.wx, a.wz, (other) => {
          if (other.id === myId) return;
          const dx = other.x - a.wx;
          const dz = other.z - a.wz;
          const fwdDot = dx * fx + dz * fz;
          const latDist = Math.abs(dx * -fz + dz * fx);

          // Vehicle directly ahead in same lane (6–12m look-ahead)
          if (fwdDot > 2.2 && fwdDot < 12.5 && latDist < 2.6) {
            if (fwdDot < 6.4) {
              targetSpeed = 0;
              if (other.isPlayer) blockedByPlayer = true;
            } else {
              targetSpeed = Math.min(targetSpeed, a.speed * ((fwdDot - 6.0) / 6.5));
            }
          }
          // Siren vehicle approaching from behind -> gently pull slightly aside!
          if (!a.isPolice && other.isEmergency && fwdDot < -1.0 && fwdDot > -20.0 && latDist < 4.5) {
            yieldTarget = 1.65;
          }
        });

        // Slow/stop for NPCs standing or crossing ahead!
        if (targetSpeed > 0.5) {
          npcSpatialGrid.forEachNear(a.wx, a.wz, (npc) => {
            const dx = npc.x - a.wx;
            const dz = npc.z - a.wz;
            const fwdDot = dx * fx + dz * fz;
            const latDist = Math.abs(dx * -fz + dz * fx);
            if (fwdDot > 1.8 && fwdDot < 9.5 && latDist < 2.3) {
              targetSpeed = fwdDot < 5.0 ? 0 : Math.min(targetSpeed, 3.0);
            }
          });
        }

        a.targetSpeed = targetSpeed;
        a.braking = targetSpeed < a.speed * 0.65;
        a.yieldTarget = yieldTarget;
        if (blockedByPlayer) {
          a.stuckTime = (a.stuckTime || 0) + dt * (nearPlayer ? 1 : 3);
          if (a.stuckTime > 2.6 && onAiHorn && this.flashElapsed - this._lastHornTime > 4.5) {
            this._lastHornTime = this.flashElapsed;
            a.stuckTime = 0;
            onAiHorn();
          }
        } else {
          a.stuckTime = 0;
        }
      }

      const desired = a.targetSpeed !== undefined ? a.targetSpeed : a.speed;
      a.curSpeed = (a.curSpeed ?? a.speed) + (desired - (a.curSpeed ?? a.speed)) * Math.min(1, dt * (desired < (a.curSpeed ?? a.speed) ? 6.5 : 3.2));
      a.yieldOff = (a.yieldOff || 0) + ((a.yieldTarget || 0) - (a.yieldOff || 0)) * Math.min(1, dt * 2.5);

      a.dist += a.dir * a.curSpeed * dt;
      if (a.dist >= a.len - 4) { a.dist = a.len - 4; a.dir = -1; }
      else if (a.dist <= 4) { a.dist = 4; a.dir = 1; }
      const pt = polylineDistAt(a.points, a.dist);
      const effLane = a.laneOffset + a.yieldOff;
      const wx = pt.x + pt.nx * effLane * a.dir;
      const wz = pt.z + pt.nz * effLane * a.dir;
      const yaw = Math.atan2(pt.dx * a.dir, pt.dz * a.dir);

      if (a.isPolice) {
        d.position.set(wx - pt.nx * 0.25, 1.88, wz - pt.nz * 0.25);
        d.scale.setScalar(flash ? 1.25 : 0.45);
        d.updateMatrix();
        this.policeLightL.setMatrixAt(a.policeIdx, d.matrix);

        d.position.set(wx + pt.nx * 0.25, 1.88, wz + pt.nz * 0.25);
        d.scale.setScalar(flash ? 0.45 : 1.25);
        d.updateMatrix();
        this.policeLightR.setMatrixAt(a.policeIdx, d.matrix);
      }
      if (a.knockT > 0) {
        a.knockT = Math.max(0, a.knockT - dt);
        a.knockX = (a.knockX || 0) * (1 - Math.min(1, dt * 3.5));
        a.knockZ = (a.knockZ || 0) * (1 - Math.min(1, dt * 3.5));
        a.spinOff = (a.spinOff || 0) + (a.spinVel || 0) * dt;
        a.spinVel = (a.spinVel || 0) * (1 - Math.min(1, dt * 3.2));
      } else {
        a.knockX = 0;
        a.knockZ = 0;
        a.spinOff = (a.spinOff || 0) * (1 - Math.min(1, dt * 4));
      }
      a.wx = wx + (a.knockX || 0);
      a.wz = wz + (a.knockZ || 0);
      d.position.set(a.wx, 0.92, a.wz);
      d.rotation.set(0, yaw + (a.spinOff || 0), 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.carBodyInst.setMatrixAt(i, d.matrix);
      d.position.set(a.wx, 1.48, a.wz);
      d.updateMatrix();
      this.carCabinInst.setMatrixAt(i, d.matrix);
      // Driver silhouette visible inside every AI car
      d.position.set(a.wx - Math.cos(yaw) * 0.34, 1.48, a.wz + Math.sin(yaw) * 0.34);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.carDriverInst.setMatrixAt(i, d.matrix);

      // Lightweight brake-light brightening cue when stopping/yielding!
      if (a.braking) {
        d.position.set(a.wx - Math.sin(yaw) * 2.08, 0.96, a.wz - Math.cos(yaw) * 2.08);
        d.rotation.set(0, yaw, 0);
        d.scale.set(1, 1, 1);
      } else {
        d.scale.setScalar(0);
      }
      d.updateMatrix();
      this.carBrakeInst.setMatrixAt(i, d.matrix);
    }
    this.carBodyInst.instanceMatrix.needsUpdate = true;
    this.carCabinInst.instanceMatrix.needsUpdate = true;
    this.carDriverInst.instanceMatrix.needsUpdate = true;
    this.carBrakeInst.instanceMatrix.needsUpdate = true;
    this.policeLightL.instanceMatrix.needsUpdate = true;
    this.policeLightR.instanceMatrix.needsUpdate = true;

    // Update 20 bikes / scooters (including fallen bike + dismounted AI rider animation!)
    for (let i = 0; i < this.bikeAgents.length; i += 1) {
      const a = this.bikeAgents[i];
      if (!(a.knockT > 0)) {
        a.dist += a.dir * a.speed * dt;
        if (a.dist >= a.len - 4) { a.dist = a.len - 4; a.dir = -1; }
        else if (a.dist <= 4) { a.dist = 4; a.dir = 1; }
      }
      const pt = polylineDistAt(a.points, a.dist);
      const wx = pt.x + pt.nx * a.laneOffset * a.dir;
      const wz = pt.z + pt.nz * a.laneOffset * a.dir;
      const yaw = Math.atan2(pt.dx * a.dir, pt.dz * a.dir);
      const fallen = a.knockT > 0;
      if (fallen) {
        a.knockT = Math.max(0, a.knockT - dt);
        a.knockX = (a.knockX || 0) * (1 - Math.min(1, dt * 2.2));
        a.knockZ = (a.knockZ || 0) * (1 - Math.min(1, dt * 2.2));
      } else {
        a.knockX = 0;
        a.knockZ = 0;
      }
      a.wx = wx + (a.knockX || 0);
      a.wz = wz + (a.knockZ || 0);

      d.position.set(a.wx, fallen ? 0.72 : 0.9, a.wz);
      d.rotation.set(0, yaw, fallen ? 1.32 : 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.bikeBodyInst.setMatrixAt(i, d.matrix);

      // AI rider tumbles slightly off-seat when knocked down!
      const rx = fallen ? a.wx + Math.cos(yaw) * 1.4 : a.wx;
      const rz = fallen ? a.wz - Math.sin(yaw) * 1.4 : a.wz;
      d.position.set(rx, fallen ? 0.74 : 1.45, rz);
      d.rotation.set(fallen ? 1.4 : 0, yaw, 0);
      d.updateMatrix();
      this.bikeRiderInst.setMatrixAt(i, d.matrix);
      d.position.set(rx, fallen ? 0.8 : 2.04, rz);
      d.rotation.set(0, yaw, 0);
      d.updateMatrix();
      this.bikeHelmInst.setMatrixAt(i, d.matrix);
    }
    this.bikeBodyInst.instanceMatrix.needsUpdate = true;
    this.bikeRiderInst.instanceMatrix.needsUpdate = true;
    this.bikeHelmInst.instanceMatrix.needsUpdate = true;

    // Update timed Ambulances
    for (let i = 0; i < this.ambulances.length; i += 1) {
      const a = this.ambulances[i];
      if (!a.active || !a.points) {
        d.scale.setScalar(0);
        d.updateMatrix();
        this.ambBodyInst.setMatrixAt(i, d.matrix);
        this.ambStripeInst.setMatrixAt(i, d.matrix);
        this.ambLightL.setMatrixAt(i, d.matrix);
        this.ambLightR.setMatrixAt(i, d.matrix);
        continue;
      }
      a.dist += a.dir * a.speed * dt;
      if (a.dist >= a.len - 5 || a.dist <= 5) {
        a.dir *= -1;
        a.dist = Math.max(6, Math.min(a.len - 6, a.dist));
      }
      const pt = polylineDistAt(a.points, a.dist);
      const wx = pt.x + pt.nx * a.laneOffset * a.dir;
      const wz = pt.z + pt.nz * a.laneOffset * a.dir;
      const yaw = Math.atan2(pt.dx * a.dir, pt.dz * a.dir);

      d.position.set(wx, 1.48, wz);
      d.rotation.set(0, yaw, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.ambBodyInst.setMatrixAt(i, d.matrix);
      a.wx = wx;
      a.wz = wz;
      d.position.set(wx, 1.38, wz);
      d.updateMatrix();
      this.ambStripeInst.setMatrixAt(i, d.matrix);

      d.position.set(wx - pt.nx * 0.35, 2.52, wz - pt.nz * 0.35);
      d.scale.setScalar(flash ? 1.35 : 0.45);
      d.updateMatrix();
      this.ambLightL.setMatrixAt(i, d.matrix);
      d.position.set(wx + pt.nx * 0.35, 2.52, wz + pt.nz * 0.35);
      d.scale.setScalar(flash ? 0.45 : 1.35);
      d.updateMatrix();
      this.ambLightR.setMatrixAt(i, d.matrix);
    }
    this.ambBodyInst.instanceMatrix.needsUpdate = true;
    this.ambStripeInst.instanceMatrix.needsUpdate = true;
    this.ambLightL.instanceMatrix.needsUpdate = true;
    this.ambLightR.instanceMatrix.needsUpdate = true;

    // Update timed Passenger Buses
    for (let i = 0; i < this.buses.length; i += 1) {
      const b = this.buses[i];
      if (!b.active || !b.points) {
        d.scale.setScalar(0);
        d.updateMatrix();
        this.busBodyInst.setMatrixAt(i, d.matrix);
        this.busGlassInst.setMatrixAt(i, d.matrix);
        continue;
      }
      b.dist += b.dir * b.speed * dt;
      if (b.dist >= b.len - 6 || b.dist <= 6) {
        b.dir *= -1;
        b.dist = Math.max(7, Math.min(b.len - 7, b.dist));
      }
      const pt = polylineDistAt(b.points, b.dist);
      const wx = pt.x + pt.nx * b.laneOffset * b.dir;
      const wz = pt.z + pt.nz * b.laneOffset * b.dir;
      const yaw = Math.atan2(pt.dx * b.dir, pt.dz * b.dir);

      d.position.set(wx, 1.82, wz);
      d.rotation.set(0, yaw, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.busBodyInst.setMatrixAt(i, d.matrix);
      b.wx = wx;
      b.wz = wz;
      d.position.set(wx, 2.15, wz);
      d.updateMatrix();
      this.busGlassInst.setMatrixAt(i, d.matrix);
    }
    this.busBodyInst.instanceMatrix.needsUpdate = true;
    this.busGlassInst.instanceMatrix.needsUpdate = true;
  }

  resolvePlayerCollisions(px, pz, pRadius, pSpeedMs) {
    const checkList = [
      { list: this.carAgents, r: 2.05, kind: 'car' },
      { list: this.bikeAgents, r: 1.05, kind: 'bike' },
      { list: this.ambulances, r: 2.55, kind: 'ambulance' },
      { list: this.buses, r: 3.3, kind: 'bus' },
    ];
    for (const grp of checkList) {
      for (const a of grp.list) {
        if (a.active === false || a.wx === undefined) continue;
        const dx = px - a.wx;
        const dz = pz - a.wz;
        const minD = pRadius + grp.r;
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD && dSq > 0.0001) {
          const dist = Math.sqrt(dSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minD - dist;
          if (grp.kind === 'car' || grp.kind === 'bike') {
            a.knockT = 1.6;
            a.knockX = (a.knockX || 0) - nx * (1.2 + Math.min(3.5, pSpeedMs * 0.25));
            a.knockZ = (a.knockZ || 0) - nz * (1.2 + Math.min(3.5, pSpeedMs * 0.25));
            a.spinVel = (Math.random() > 0.5 ? 1 : -1) * Math.min(6, 1.8 + pSpeedMs * 0.22);
          }
          return {
            kind: grp.kind,
            isPolice: Boolean(a.isPolice),
            nx,
            nz,
            overlap,
            impactSpeed: pSpeedMs,
            hitX: (px + a.wx) * 0.5,
            hitZ: (pz + a.wz) * 0.5,
          };
        }
      }
    }
    return null;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    this.scene.remove(this.group);
  }
}

/**
 * High-Throughput InstancedMesh Crowd Manager — ALWAYS 160 active NPCs!
 * ONLY 3 draw calls total (torso, head, legs) for buttery 60+ FPS on PC & Mobile.
 */
export class PedestrianManager {
  constructor(scene, places, mainMarketPos = null, count = 160, plotCrowds = []) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.dummy = new THREE.Object3D();
    this.peds = [];

    const anchors = [
      ...(mainMarketPos ? [{ coords: mainMarketPos, weight: 4 }] : []),
      { id: 'shri_annapurna_sweets_snacks', weight: 3 },
      { id: 'bindal_tyres', weight: 2 },
      { id: 'rajiv_gandhi_chowk', weight: 3 },
      { id: 'pramin_electronics', weight: 1 },
      { id: 'sahu_hotel', weight: 1 },
      { id: 'bazaar_kuchinda', weight: 3 },
      { id: 'rasoi_restaurant', weight: 1 },
      { id: 'new_bus_stand_kuchinda', weight: 3 },
      { id: 'sub_divisional_hospital', weight: 2 },
      { id: 'sub_collector_office', weight: 1 },
      { id: 'mahaveer_furniture', weight: 2 },
      { id: 'home_decor', weight: 1 },
      { id: 'royal_galaxy_hotel', weight: 2 },
      { id: 'shree_krishna_honda', weight: 1 },
      { id: 'shree_shyam_motors', weight: 1 },
      { id: 'hotel_delux', weight: 1 },
    ];

    const expanded = [];
    for (const a of anchors) {
      if (a.coords) {
        for (let w = 0; w < a.weight; w += 1) expanded.push(a.coords);
      } else {
        const pl = places.find((p) => p.id === a.id);
        if (pl) {
          for (let w = 0; w < a.weight; w += 1) expanded.push(pl.coords);
        }
      }
    }
    if (!expanded.length) return;

    this.torsoInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.27, 0.86, 6),
      new THREE.MeshStandardMaterial({ roughness: 0.82 }),
      count
    );
    this.headInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.18, 6, 5),
      new THREE.MeshStandardMaterial({ color: 0xb67b56, roughness: 0.78 }),
      count
    );
    this.legInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.32, 0.62, 0.16),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 }),
      count
    );

    const outfits = [0xea580c, 0x0284c7, 0xbe123c, 0x15803d, 0xf8fafc, 0xd97706, 0x7e22ce, 0x0f766e, 0x2563eb, 0xdb2777];
    const tmpCol = new THREE.Color();

    const dedicatedSlots = [];
    for (const pc of plotCrowds || []) {
      const c = pc.crowdCount || 0;
      for (let k = 0; k < c; k += 1) {
        dedicatedSlots.push({ x: pc.x, z: pc.z, r: pc.radius || 9, isBusStop: pc.id === 'plot_b_bus_stop' });
      }
    }

    for (let i = 0; i < count; i += 1) {
      const ds = dedicatedSlots[i];
      const base = ds || expanded[i % expanded.length];
      const ang = (i * 2.39996) % (Math.PI * 2);
      const rad = ds ? (ds.isBusStop ? 1.2 + (i % 3) * 1.4 : ds.r * 0.55 + (i % 4) * 1.8) : 11 + (i % 5) * 3.8;
      const cx = base.x + Math.cos(ang) * rad;
      const cz = base.z + Math.sin(ang) * rad;
      const walkAng = (i * 1.57) % (Math.PI * 2);

      this.peds.push({
        cx,
        cz,
        dx: Math.cos(walkAng),
        dz: Math.sin(walkAng),
        span: ds?.isBusStop ? 1.5 : 4.5 + (i % 4) * 2.2,
        phase: i * 0.9,
        speed: ds?.isBusStop ? 0.35 : 1.25 + (i % 5) * 0.22,
      });

      tmpCol.setHex(outfits[i % outfits.length]);
      this.torsoInst.setColorAt(i, tmpCol);
    }
    this.torsoInst.instanceColor.needsUpdate = true;

    for (const im of [this.torsoInst, this.headInst, this.legInst]) {
      im.frustumCulled = false;
      this.group.add(im);
    }
  }

  getActiveCount() {
    return this.peds.length;
  }

  update(dt, playerX = 99999, playerZ = 99999) {
    this._frameCount = ((this._frameCount || 0) + 1) % 60;
    const d = this.dummy;
    npcSpatialGrid.clear();

    for (let i = 0; i < this.peds.length; i += 1) {
      const p = this.peds[i];
      const baseWx = p.wx ?? p.cx;
      const baseWz = p.wz ?? p.cz;
      const nearPlayer = (baseWx - playerX) ** 2 + (baseWz - playerZ) ** 2 <= 55 * 55;
      const runBrain = nearPlayer || (this._frameCount + i) % 4 === 0;

      // Smart NPC avoidance brain (Stop & Yield / Dodge / Resume Calmly)
      if (runBrain && !(p.knockT > 0)) {
        let yielding = false;
        let faceYaw = null;
        let dodgeDx = 0;
        let dodgeDz = 0;

        vehicleSpatialGrid.forEachNear(baseWx, baseWz, (v) => {
          const dx = baseWx - v.x;
          const dz = baseWz - v.z;
          const dist = Math.hypot(dx, dz);
          const dangerR = v.isEmergency || v.speed > 12 ? 8.5 : 6.2;
          if (dist < dangerR && dist > 0.1) {
            yielding = true;
            faceYaw = Math.atan2(v.x - baseWx, v.z - baseWz);
            // Dodge perpendicular away from vehicle's heading vector when close!
            const closeR = v.isEmergency ? 6.8 : 4.8;
            if (dist < closeR) {
              const sideSign = dx * -v.fz + dz * v.fx >= 0 ? 1 : -1;
              dodgeDx += -v.fz * sideSign * 2.4;
              dodgeDz += v.fx * sideSign * 2.4;
            }
          }
        });

        p.yielding = yielding;
        p.faceYaw = faceYaw;
        p.dodgeTx = Math.max(-4.2, Math.min(4.2, dodgeDx));
        p.dodgeTz = Math.max(-4.2, Math.min(4.2, dodgeDz));
      }

      if (!p.yielding && !(p.knockT > 0)) {
        p.phase += dt * p.speed;
      }
      p.dodgeX = (p.dodgeX || 0) + ((p.dodgeTx || 0) - (p.dodgeX || 0)) * Math.min(1, dt * (p.yielding ? 5.5 : 2.2));
      p.dodgeZ = (p.dodgeZ || 0) + ((p.dodgeTz || 0) - (p.dodgeZ || 0)) * Math.min(1, dt * (p.yielding ? 5.5 : 2.2));

      const s = Math.sin(p.phase * 0.55) * p.span;
      const wx = p.cx + p.dx * s + (p.dodgeX || 0);
      const wz = p.cz + p.dz * s + (p.dodgeZ || 0);
      const dir = Math.cos(p.phase * 0.55) >= 0 ? 1 : -1;
      const yaw = p.yielding && p.faceYaw !== null ? p.faceYaw : Math.atan2(p.dx * dir, p.dz * dir);
      const bob = p.yielding ? 0 : Math.abs(Math.sin(p.phase * 3.2)) * 0.08;

      if (p.knockT > 0) {
        p.knockT = Math.max(0, p.knockT - dt);
        p.knockX = (p.knockX || 0) + (p.kvx || 0) * dt;
        p.knockZ = (p.knockZ || 0) + (p.kvz || 0) * dt;
        p.kvx = (p.kvx || 0) * (1 - Math.min(1, dt * 4));
        p.kvz = (p.kvz || 0) * (1 - Math.min(1, dt * 4));
        p.tumble = Math.min(Math.PI * 0.48, p.knockT * 1.4);
      } else {
        p.knockX = (p.knockX || 0) * (1 - Math.min(1, dt * 3));
        p.knockZ = (p.knockZ || 0) * (1 - Math.min(1, dt * 3));
        p.tumble = 0;
      }

      const tx = wx + (p.knockX || 0);
      const tz = wz + (p.knockZ || 0);
      p.wx = tx;
      p.wz = tz;
      npcSpatialGrid.insert(tx, tz, { x: tx, z: tz });

      d.position.set(tx, 1.06 + bob - (p.tumble ? 0.42 : 0), tz);
      d.rotation.set(p.tumble || 0, yaw, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.torsoInst.setMatrixAt(i, d.matrix);

      d.position.set(tx, 1.66 + bob - (p.tumble ? 0.6 : 0), tz);
      d.updateMatrix();
      this.headInst.setMatrixAt(i, d.matrix);

      d.position.set(tx, 0.34, tz);
      d.rotation.set(p.tumble ? p.tumble : Math.sin(p.phase * 3.2) * 0.14, yaw, 0);
      d.updateMatrix();
      this.legInst.setMatrixAt(i, d.matrix);
    }
    this.torsoInst.instanceMatrix.needsUpdate = true;
    this.headInst.instanceMatrix.needsUpdate = true;
    this.legInst.instanceMatrix.needsUpdate = true;
  }

  resolvePlayerCollisions(px, pz, pRadius, pSpeedMs) {
    if (pSpeedMs < 1.2) return null;
    for (let i = 0; i < this.peds.length; i += 1) {
      const p = this.peds[i];
      if (p.wx === undefined || (p.knockT || 0) > 0.6) continue;
      const dx = p.wx - px;
      const dz = p.wz - pz;
      const minD = pRadius + 0.55;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        const force = 5 + Math.min(12, pSpeedMs * 0.8);
        p.knockT = 2.2;
        p.kvx = nx * force;
        p.kvz = nz * force;
        return { hitX: p.wx, hitZ: p.wz, speed: pSpeedMs };
      }
    }
    return null;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    this.scene.remove(this.group);
    this.peds = [];
  }
}
