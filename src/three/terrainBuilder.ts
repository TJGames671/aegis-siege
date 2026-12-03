import * as THREE from 'three';
import {
  BRIDGES,
  FORESTS,
  FORT_POS,
  MAIN_BASE_POS,
  MAP_HEIGHT,
  MAP_WIDTH,
  MOUNTAINS,
  RIVER_BOUNDS,
} from '../data/gameData';
import { LaneId } from '../types/game';
import { BattlefieldMaterials } from './materials';

export const WORLD_SCALE = 0.1; // 1200x680 sim -> 120x68 3D valley units

export function simToWorldX(simX: number): number {
  return (simX - MAP_WIDTH / 2) * WORLD_SCALE;
}

export function simToWorldZ(simY: number): number {
  return (simY - MAP_HEIGHT / 2) * WORLD_SCALE;
}

const RIVER_MIN_X = simToWorldX(RIVER_BOUNDS.x);
const RIVER_MAX_X = simToWorldX(RIVER_BOUNDS.x + RIVER_BOUNDS.width);
const RIVER_CENTER_X = (RIVER_MIN_X + RIVER_MAX_X) / 2;
const RIVER_HALF_W = (RIVER_MAX_X - RIVER_MIN_X) / 2;

export const WATER_LEVEL = -0.62;
export const BRIDGE_DECK_Y = 0.35;

export function isOnBridgeWorld(wx: number, wz: number): boolean {
  if (wx < RIVER_MIN_X - 1.2 || wx > RIVER_MAX_X + 1.2) return false;
  return BRIDGES.some((b) => {
    const zMin = simToWorldZ(b.y);
    const zMax = simToWorldZ(b.y + b.height);
    return wz >= zMin && wz <= zMax;
  });
}

/**
 * Deterministic terrain heightfield shared by terrain mesh, buildings, trees, and units.
 */
export function groundHeightAt(wx: number, wz: number): number {
  // Subtle natural valley undulation
  let h =
    Math.sin(wx * 0.08) * Math.cos(wz * 0.09) * 0.35 +
    Math.sin(wx * 0.19 + 1.4) * Math.sin(wz * 0.15) * 0.15;

  // Flatten Fort & Citadel plateaus slightly for clean structure grounding
  const fortX = simToWorldX(FORT_POS.x);
  const fortZ = simToWorldZ(FORT_POS.y);
  const distFort = Math.hypot(wx - fortX, wz - fortZ);
  if (distFort < 14) {
    const t = Math.max(0, 1 - distFort / 14);
    h = THREE.MathUtils.lerp(h, 0.9, t * 0.85);
  }

  const baseX = simToWorldX(MAIN_BASE_POS.x);
  const baseZ = simToWorldZ(MAIN_BASE_POS.y);
  const distBase = Math.hypot(wx - baseX, wz - baseZ);
  if (distBase < 18) {
    const t = Math.max(0, 1 - distBase / 18);
    h = THREE.MathUtils.lerp(h, 1.35, t * 0.85);
  }

  // Outer perimeter mountain rim elevation outside playable valley
  const edgeX = Math.max(0, Math.abs(wx) - 62);
  const edgeZ = Math.max(0, Math.abs(wz) - 35);
  const rim = Math.hypot(edgeX, edgeZ);
  if (rim > 0) {
    h += Math.min(18, rim * 0.28 + Math.sin(wx * 0.13) * Math.cos(wz * 0.13) * 1.8);
  }

  // Carve river canyon
  const riverDist = Math.abs(wx - RIVER_CENTER_X);
  if (riverDist < RIVER_HALF_W + 2.4) {
    const bankT = THREE.MathUtils.smoothstep(
      riverDist,
      RIVER_HALF_W - 0.8,
      RIVER_HALF_W + 2.4
    );
    h = THREE.MathUtils.lerp(-2.3, h, bankT);
  }

  return h;
}

export function unitSupportHeightAt(wx: number, wz: number): number {
  if (isOnBridgeWorld(wx, wz)) {
    return BRIDGE_DECK_Y;
  }
  return groundHeightAt(wx, wz);
}

function buildTerrainMesh(mats: BattlefieldMaterials): THREE.Mesh {
  const width = 260;
  const depth = 190;
  const segX = 160;
  const segZ = 120;

  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color(0x28382e);
  const cLoam = new THREE.Color(0x303634);
  const cBank = new THREE.Color(0x3a3731);
  const cHighRock = new THREE.Color(0x454d58);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i);
    const wz = pos.getZ(i);
    const wy = groundHeightAt(wx, wz);
    pos.setY(i, wy);

    if (wy < -0.45) {
      tmp.copy(cBank);
    } else if (wy > 2.2) {
      tmp.copy(cHighRock);
    } else if (wx > 8) {
      tmp.copy(cLoam).lerp(cGrass, 0.35);
    } else {
      tmp.copy(cGrass);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mats.terrainMat);
  mesh.receiveShadow = true;
  return mesh;
}

function buildRiverWater(mats: BattlefieldMaterials): THREE.Mesh {
  const riverWidth = RIVER_HALF_W * 2 + 4.4;
  const riverLength = 190;
  const geo = new THREE.PlaneGeometry(riverWidth, riverLength, 24, 96);
  const mesh = new THREE.Mesh(geo, mats.waterMat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(RIVER_CENTER_X, WATER_LEVEL, 0);
  mesh.receiveShadow = true;
  return mesh;
}

function buildSteelBridges(mats: BattlefieldMaterials): THREE.Group {
  const group = new THREE.Group();

  for (const b of BRIDGES) {
    const bGroup = new THREE.Group();
    const cx = simToWorldX(b.x + b.width / 2);
    const cz = simToWorldZ(b.y + b.height / 2);
    const len = b.width * WORLD_SCALE + 2.6;
    const wid = b.height * WORLD_SCALE;

    bGroup.position.set(cx, 0, cz);

    // 1. Concrete bank abutments (west & east)
    const abutmentGeo = new THREE.BoxGeometry(2.2, 2.8, wid + 1.0);
    const westAbut = new THREE.Mesh(abutmentGeo, mats.concreteMat);
    westAbut.position.set(-len / 2 + 0.6, -0.7, 0);
    westAbut.castShadow = true;
    westAbut.receiveShadow = true;
    bGroup.add(westAbut);

    const eastAbut = new THREE.Mesh(abutmentGeo, mats.concreteMat);
    eastAbut.position.set(len / 2 - 0.6, -0.7, 0);
    eastAbut.castShadow = true;
    eastAbut.receiveShadow = true;
    bGroup.add(eastAbut);

    // 2. Support concrete piers in river
    const pierGeo = new THREE.CylinderGeometry(0.45, 0.65, 2.8, 8);
    [-len * 0.22, len * 0.22].forEach((px) => {
      [-wid * 0.36, wid * 0.36].forEach((pz) => {
        const pier = new THREE.Mesh(pierGeo, mats.concreteMat);
        pier.position.set(px, -1.0, pz);
        pier.castShadow = true;
        bGroup.add(pier);
      });
    });

    // 3. Bridge roadbed deck
    const deckGeo = new THREE.BoxGeometry(len, 0.36, wid);
    const deck = new THREE.Mesh(deckGeo, mats.bridgeDeckMat);
    deck.position.set(0, BRIDGE_DECK_Y - 0.18, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    bGroup.add(deck);

    // 4. Steel side trusses & overhead ribs
    const girderGeo = new THREE.BoxGeometry(len, 0.35, 0.32);
    [-wid / 2 + 0.15, wid / 2 - 0.15].forEach((gz) => {
      const lowerRail = new THREE.Mesh(girderGeo, mats.bridgeSteelMat);
      lowerRail.position.set(0, BRIDGE_DECK_Y + 0.25, gz);
      lowerRail.castShadow = true;
      bGroup.add(lowerRail);

      const topChord = new THREE.Mesh(
        new THREE.BoxGeometry(len * 0.72, 0.26, 0.26),
        mats.bridgeSteelMat
      );
      topChord.position.set(0, BRIDGE_DECK_Y + 1.55, gz);
      topChord.castShadow = true;
      bGroup.add(topChord);

      // Vertical & diagonal truss struts
      for (let sx = -len * 0.34; sx <= len * 0.34; sx += 2.2) {
        const post = new THREE.Mesh(
          new THREE.BoxGeometry(0.22, 1.4, 0.22),
          mats.bridgeSteelMat
        );
        post.position.set(sx, BRIDGE_DECK_Y + 0.85, gz);
        post.castShadow = true;
        bGroup.add(post);
      }
    });

    // 5. Amber guide beacons at corners
    const beaconGeo = new THREE.BoxGeometry(0.32, 0.4, 0.32);
    [
      [-len / 2 + 0.6, -wid / 2 + 0.2],
      [-len / 2 + 0.6, wid / 2 - 0.2],
      [len / 2 - 0.6, -wid / 2 + 0.2],
      [len / 2 - 0.6, wid / 2 - 0.2],
    ].forEach(([bx, bz]) => {
      const beacon = new THREE.Mesh(beaconGeo, mats.amberEmissive);
      beacon.position.set(bx, BRIDGE_DECK_Y + 0.6, bz);
      bGroup.add(beacon);
    });

    group.add(bGroup);
  }

  return group;
}

function buildMountains(mats: BattlefieldMaterials): THREE.Group {
  const group = new THREE.Group();

  // Playable valley mountain massifs
  MOUNTAINS.forEach((m, idx) => {
    const cx = simToWorldX(m.x + m.w / 2);
    const cz = simToWorldZ(m.y + m.h / 2);
    const rx = (m.w * WORLD_SCALE) / 2;
    const rz = (m.h * WORLD_SCALE) / 2;

    const ridge = new THREE.Group();
    ridge.position.set(cx, groundHeightAt(cx, cz) - 0.3, cz);

    // 4-6 jagged sculpted rock peaks per mountain massif
    const peakCount = 5;
    for (let p = 0; p < peakCount; p++) {
      const angle = (p / peakCount) * Math.PI * 2 + idx * 0.7;
      const dist = p === 0 ? 0 : 0.42;
      const px = Math.cos(angle) * rx * dist;
      const pz = Math.sin(angle) * rz * dist;
      const radius = p === 0 ? Math.min(rx, rz) * 0.92 : Math.min(rx, rz) * (0.52 + (p % 2) * 0.16);
      const height = p === 0 ? 6.8 + (idx % 3) * 1.1 : 3.6 + (p % 3) * 0.9;

      const peakGeo = new THREE.ConeGeometry(radius, height, 6 + (p % 2));
      // Perturb vertices for realistic craggy strata
      const posAttr = peakGeo.attributes.position;
      for (let vi = 0; vi < posAttr.count; vi++) {
        const vx = posAttr.getX(vi);
        const vy = posAttr.getY(vi);
        const vz = posAttr.getZ(vi);
        if (vy < height * 0.42) {
          const j = Math.sin(vx * 2.1 + vz * 1.7 + idx) * 0.35;
          posAttr.setXYZ(vi, vx * (1 + j * 0.25), vy, vz * (1 - j * 0.2));
        }
      }
      peakGeo.computeVertexNormals();

      const peak = new THREE.Mesh(peakGeo, p % 2 === 0 ? mats.rockMat : mats.rockDarkMat);
      peak.position.set(px, height * 0.46, pz);
      peak.rotation.y = angle;
      peak.castShadow = true;
      peak.receiveShadow = true;
      ridge.add(peak);
    }

    // Scree boulders around mountain base
    for (let b = 0; b < 6; b++) {
      const ba = (b / 6) * Math.PI * 2 + idx;
      const boulder = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.65 + (b % 3) * 0.28, 0),
        mats.rockDarkMat
      );
      boulder.position.set(
        Math.cos(ba) * rx * 0.85,
        0.35,
        Math.sin(ba) * rz * 0.85
      );
      boulder.scale.set(1.2, 0.72, 1.0);
      boulder.rotation.set(b, ba, 0);
      boulder.castShadow = true;
      boulder.receiveShadow = true;
      ridge.add(boulder);
    }

    group.add(ridge);
  });

  // Distant atmospheric background peaks beyond playable perimeter
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    const distX = 76 + (i % 3) * 14;
    const distZ = 48 + ((i + 1) % 3) * 10;
    const px = Math.cos(angle) * distX;
    const pz = Math.sin(angle) * distZ;
    const h = 14 + (i % 4) * 5;
    const r = 9 + (i % 3) * 3;
    const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mats.rockDarkMat);
    peak.position.set(px, groundHeightAt(px, pz) + h * 0.32, pz);
    peak.rotation.y = i * 0.8;
    group.add(peak);
  }

  return group;
}

function buildForests(mats: BattlefieldMaterials): THREE.Group {
  const group = new THREE.Group();

  // Collect all tree positions across the 4 forest zones + outer perimeter woods
  const treeCoords: { x: number; z: number; scale: number; tint: number }[] = [];

  FORESTS.forEach((f, fIdx) => {
    const xMin = simToWorldX(f.x) + 0.9;
    const xMax = simToWorldX(f.x + f.w) - 0.9;
    const zMin = simToWorldZ(f.y) + 0.9;
    const zMax = simToWorldZ(f.y + f.h) - 0.9;

    const cols = 4;
    const rows = 3;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const jx = Math.sin((r * 7 + c * 13 + fIdx) * 3.1) * 0.9;
        const jz = Math.cos((r * 11 + c * 5 + fIdx) * 2.7) * 0.9;
        const wx = THREE.MathUtils.lerp(xMin, xMax, c / (cols - 1)) + jx;
        const wz = THREE.MathUtils.lerp(zMin, zMax, r / (rows - 1)) + jz;
        const scale = 0.86 + ((r * 3 + c + fIdx) % 5) * 0.08;
        const tint = ((r + c * 2 + fIdx) % 4) * 0.06;
        treeCoords.push({ x: wx, z: wz, scale, tint });
      }
    }

    // Subtle mossy tactical zone outline on forest floor
    const zoneRing = new THREE.Mesh(
      new THREE.RingGeometry(
        Math.min(xMax - xMin, zMax - zMin) * 0.52,
        Math.min(xMax - xMin, zMax - zMin) * 0.56,
        28
      ),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const cx = (xMin + xMax) / 2;
    const cz = (zMin + zMax) / 2;
    zoneRing.rotation.x = -Math.PI / 2;
    zoneRing.position.set(cx, groundHeightAt(cx, cz) + 0.08, cz);
    group.add(zoneRing);
  });

  // Outer perimeter pines for natural horizon framing
  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2;
    const wx = Math.cos(a) * (66 + (i % 3) * 6);
    const wz = Math.sin(a) * (39 + (i % 2) * 5);
    if (Math.abs(wx - RIVER_CENTER_X) < 7) continue;
    treeCoords.push({ x: wx, z: wz, scale: 1.05 + (i % 3) * 0.14, tint: (i % 3) * 0.05 });
  }

  const count = treeCoords.length;
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 1.5, 7);
  trunkGeo.translate(0, 0.75, 0);

  const tier1Geo = new THREE.ConeGeometry(1.15, 1.9, 7);
  tier1Geo.translate(0, 2.0, 0);
  const tier2Geo = new THREE.ConeGeometry(0.9, 1.7, 7);
  tier2Geo.translate(0, 2.95, 0);
  const tier3Geo = new THREE.ConeGeometry(0.6, 1.4, 7);
  tier3Geo.translate(0, 3.8, 0);

  const trunks = new THREE.InstancedMesh(trunkGeo, mats.pineTrunkMat, count);
  const tier1 = new THREE.InstancedMesh(tier1Geo, mats.pineFoliageMat, count);
  const tier2 = new THREE.InstancedMesh(tier2Geo, mats.pineFoliageMat, count);
  const tier3 = new THREE.InstancedMesh(tier3Geo, mats.pineFoliageMat, count);

  trunks.castShadow = true;
  tier1.castShadow = true;
  tier2.castShadow = true;
  tier3.castShadow = true;
  tier1.receiveShadow = true;
  tier2.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const baseGreen = new THREE.Color(0x1b4d37);
  const col = new THREE.Color();

  treeCoords.forEach((t, i) => {
    const y = groundHeightAt(t.x, t.z);
    dummy.position.set(t.x, y - 0.05, t.z);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();

    trunks.setMatrixAt(i, dummy.matrix);
    tier1.setMatrixAt(i, dummy.matrix);
    tier2.setMatrixAt(i, dummy.matrix);
    tier3.setMatrixAt(i, dummy.matrix);

    col.copy(baseGreen).offsetHSL(t.tint * 0.25, 0, t.tint * 0.35);
    tier1.setColorAt(i, col);
    tier2.setColorAt(i, col.clone().offsetHSL(0, 0, 0.03));
    tier3.setColorAt(i, col.clone().offsetHSL(0, 0, 0.06));
  });

  trunks.instanceMatrix.needsUpdate = true;
  tier1.instanceMatrix.needsUpdate = true;
  tier2.instanceMatrix.needsUpdate = true;
  tier3.instanceMatrix.needsUpdate = true;
  if (tier1.instanceColor) tier1.instanceColor.needsUpdate = true;
  if (tier2.instanceColor) tier2.instanceColor.needsUpdate = true;
  if (tier3.instanceColor) tier3.instanceColor.needsUpdate = true;

  trunks.computeBoundingSphere();
  tier1.computeBoundingSphere();
  tier2.computeBoundingSphere();
  tier3.computeBoundingSphere();

  group.add(trunks, tier1, tier2, tier3);
  return group;
}

export function createLaneGuides(): Record<LaneId, THREE.Mesh> {
  const guides = {} as Record<LaneId, THREE.Mesh>;
  const lanes: { id: LaneId; z: number }[] = [
    { id: 'north', z: simToWorldZ(136) },
    { id: 'center', z: simToWorldZ(340) },
    { id: 'south', z: simToWorldZ(544) },
  ];

  lanes.forEach((l) => {
    const geo = new THREE.PlaneGeometry(98, 5.5);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0.42, l.z);
    guides[l.id] = mesh;
  });

  return guides;
}

export function buildBattlefieldTerrain(mats: BattlefieldMaterials): {
  group: THREE.Group;
  laneGuides: Record<LaneId, THREE.Mesh>;
} {
  const group = new THREE.Group();
  group.add(buildTerrainMesh(mats));
  group.add(buildRiverWater(mats));
  group.add(buildSteelBridges(mats));
  group.add(buildMountains(mats));
  group.add(buildForests(mats));

  const laneGuides = createLaneGuides();
  group.add(laneGuides.north, laneGuides.center, laneGuides.south);

  return { group, laneGuides };
}
