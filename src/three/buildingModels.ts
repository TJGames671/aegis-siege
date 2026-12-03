import * as THREE from 'three';
import { SimStructure } from '../engine/battleEngine';
import { BattlefieldMaterials } from './materials';

export interface StructureMeshRig {
  root: THREE.Group;
  intactGroup: THREE.Group;
  rubbleGroup: THREE.Group;
  turretHead?: THREE.Object3D;
  radarDish?: THREE.Object3D;
  barrelGroup?: THREE.Object3D;
  hitFlashMeshes: THREE.Mesh[];
}

export function createStructureMeshRig(
  s: SimStructure,
  mats: BattlefieldMaterials
): StructureMeshRig {
  const root = new THREE.Group();
  const intactGroup = new THREE.Group();
  const rubbleGroup = new THREE.Group();
  rubbleGroup.visible = false;
  root.add(intactGroup, rubbleGroup);

  const hitFlashMeshes: THREE.Mesh[] = [];
  const reg = <T extends THREE.Mesh>(m: T): T => {
    m.castShadow = true;
    m.receiveShadow = true;
    hitFlashMeshes.push(m);
    return m;
  };

  // Shared Rubble Crater mesh shown when destroyed
  const crater = new THREE.Mesh(
    new THREE.CylinderGeometry(s.radius * 0.08, s.radius * 0.11, 0.45, 10),
    mats.rubbleMat
  );
  crater.position.y = 0.2;
  crater.receiveShadow = true;
  rubbleGroup.add(crater);
  for (let i = 0; i < 4; i++) {
    const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), mats.rockDarkMat);
    chunk.position.set(Math.cos(i * 1.6) * 0.9, 0.3, Math.sin(i * 1.6) * 0.9);
    chunk.rotation.set(i, i * 0.7, 0);
    rubbleGroup.add(chunk);
  }

  let turretHead: THREE.Object3D | undefined;
  let radarDish: THREE.Object3D | undefined;
  let barrelGroup: THREE.Object3D | undefined;

  if (s.kind === 'fort') {
    // Attacker Vanguard Fort: Reinforced concrete military bunker + deployment ramp + radar tower
    const foundation = reg(new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.4, 8.6), mats.concreteMat));
    foundation.position.y = 0.7;
    intactGroup.add(foundation);

    const mainBunker = reg(new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.6, 6.8), mats.darkArmorMat));
    mainBunker.position.set(-0.4, 2.3, 0);
    intactGroup.add(mainBunker);

    // Armored deployment bay opening facing east
    const bay = reg(new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.8, 3.8), mats.gunmetalMat));
    bay.position.set(2.4, 1.7, 0);
    intactGroup.add(bay);

    const bayGlow = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.3, 2.8), mats.iceBlueEmissive);
    bayGlow.position.set(3.12, 1.6, 0);
    intactGroup.add(bayGlow);

    // Command observation tower + rotating radar dish
    const tower = reg(new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.4, 2.4), mats.titaniumMat));
    tower.position.set(-1.2, 4.4, -1.6);
    intactGroup.add(tower);

    const radar = new THREE.Group();
    radar.position.set(-1.2, 5.9, -1.6);
    const mast = reg(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.8, 8), mats.gunmetalMat));
    const dish = reg(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.35, 0.35, 12), mats.titaniumMat));
    dish.rotation.z = Math.PI / 3;
    dish.position.y = 0.45;
    radar.add(mast, dish);
    intactGroup.add(radar);
    radarDish = radar;

    // Perimeter floodlight beacons
    [
      [3.5, 2.0, -3.6],
      [3.5, 2.0, 3.6],
    ].forEach(([lx, ly, lz]) => {
      const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.35), mats.iceBlueEmissive);
      beacon.position.set(lx, ly, lz);
      intactGroup.add(beacon);
    });
  } else if (s.kind === 'main_base') {
    const dir = s.side === 'attacker' ? 1 : -1;
    const beaconMat = s.side === 'attacker' ? mats.iceBlueEmissive : mats.amberEmissive;
    const coreMat = s.side === 'attacker' ? mats.iceBlueEmissive : mats.crimsonEmissive;

    // Multi-tiered Command Citadel (Blue Team faces East, Red Team faces West)
    const lowerBase = reg(
      new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.6, 1.8, 8), mats.concreteMat)
    );
    lowerBase.position.y = 0.9;
    intactGroup.add(lowerBase);

    const midTier = reg(
      new THREE.Mesh(new THREE.CylinderGeometry(5.0, 5.8, 2.2, 8), mats.darkArmorMat)
    );
    midTier.position.y = 2.8;
    intactGroup.add(midTier);

    // 4 Corner Bastion Buttresses
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const wing = reg(new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.4, 2.6), mats.gunmetalMat));
      wing.position.set(Math.cos(a) * 4.7, 2.1, Math.sin(a) * 4.7);
      wing.rotation.y = a;
      intactGroup.add(wing);

      const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), beaconMat);
      beacon.position.set(Math.cos(a) * 5.2, 3.9, Math.sin(a) * 5.2);
      intactGroup.add(beacon);
    }

    // Upper Command Deck & Reactor Spire
    const upperKeep = reg(new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 5.2), mats.titaniumMat));
    upperKeep.position.set(-dir * 0.4, 4.9, 0);
    intactGroup.add(upperKeep);

    const spire = reg(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.1, 3.2, 8), mats.darkArmorMat));
    spire.position.set(-dir * 0.4, 7.4, 0);
    intactGroup.add(spire);

    const reactorCore = new THREE.Mesh(new THREE.SphereGeometry(1.15, 16, 14), coreMat);
    reactorCore.position.set(dir * 1.3, 5.2, 0);
    intactGroup.add(reactorCore);

    // Rotating Defense Turret Head on Citadel front
    const head = new THREE.Group();
    head.position.set(dir * 2.5, 4.1, 0);
    const dome = reg(new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 10), mats.gunmetalMat));
    const twinBarrel = new THREE.Group();
    [-0.25, 0.25].forEach((bz) => {
      const b = reg(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 2.2, 8), mats.titaniumMat));
      b.rotation.z = Math.PI / 2;
      b.position.set(1.0, 0.1, bz);
      twinBarrel.add(b);
    });
    head.add(dome, twinBarrel);
    intactGroup.add(head);
    turretHead = head;
    barrelGroup = twinBarrel;
  } else if (s.kind === 'obstacle') {
    if (s.id === 'obs_center_pylon') {
      // Plasma Pylon Chokepoint Barrier
      const basePad = reg(new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.4, 0.65, 8), mats.concreteMat));
      basePad.position.y = 0.32;
      const pylonBody = reg(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.35, 3.2, 6), mats.darkArmorMat));
      pylonBody.position.y = 2.0;
      const energyRing = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.16, 8, 20), mats.amberEmissive);
      energyRing.rotation.x = Math.PI / 2;
      energyRing.position.y = 2.75;
      const cap = reg(new THREE.Mesh(new THREE.ConeGeometry(1.05, 1.0, 6), mats.titaniumMat));
      cap.position.y = 4.05;
      intactGroup.add(basePad, pylonBody, energyRing, cap);
    } else {
      // Heavy Armored Blast Barricade with Hazard Chevrons & Steel Buttresses
      const plinth = reg(new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.45, 4.4), mats.concreteMat));
      plinth.position.y = 0.22;
      const wall = reg(new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.1, 4.0), mats.gunmetalMat));
      wall.position.y = 1.45;
      const hazardBand = reg(new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.48, 3.8), mats.hazardMat));
      hazardBand.position.y = 1.95;

      [-1.3, 0, 1.3].forEach((bz) => {
        const strut = reg(new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.5, 0.28), mats.darkArmorMat));
        strut.position.set(0, 1.05, bz);
        intactGroup.add(strut);
      });

      intactGroup.add(plinth, wall, hazardBand);
    }
  } else {
    // Defending Turrets: Rail Turret, Plasma Cannon, Shield Bunker
    const base = reg(new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.35, 0.85, 8), mats.concreteMat));
    base.position.y = 0.42;
    intactGroup.add(base);

    const sideRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.22, 0.08, 6, 20),
      s.side === 'attacker' ? mats.iceBlueEmissive : mats.crimsonEmissive
    );
    sideRing.rotation.x = Math.PI / 2;
    sideRing.position.y = 0.16;
    intactGroup.add(sideRing);

    if (s.defenseType === 'shield_bunker') {
      const bunker = reg(new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.85, 1.55, 8), mats.darkArmorMat));
      bunker.position.y = 1.4;
      const dome = reg(new THREE.Mesh(new THREE.SphereGeometry(1.25, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), mats.gunmetalMat));
      dome.position.y = 2.1;
      const emitterRing = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.1, 8, 24), mats.emeraldEmissive);
      emitterRing.rotation.x = Math.PI / 2;
      emitterRing.position.y = 1.85;
      intactGroup.add(bunker, dome, emitterRing);

      const head = new THREE.Group();
      head.position.y = 1.9;
      const barrels = new THREE.Group();
      const gun = reg(new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.28, 0.35), mats.titaniumMat));
      gun.position.x = 0.85;
      barrels.add(gun);
      head.add(barrels);
      intactGroup.add(head);
      turretHead = head;
      barrelGroup = barrels;
    } else if (s.defenseType === 'plasma_cannon') {
      const collar = reg(new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.6, 0.9, 8), mats.darkArmorMat));
      collar.position.y = 1.25;
      intactGroup.add(collar);

      const head = new THREE.Group();
      head.position.y = 2.05;
      const yoke = reg(new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1.5), mats.gunmetalMat));
      const barrels = new THREE.Group();
      const mortar = reg(
        new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 2.1, 10), mats.darkArmorMat)
      );
      mortar.rotation.z = Math.PI / 2 - 0.18;
      mortar.position.set(1.0, 0.25, 0);
      const plasmaRing = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.08, 8, 16), mats.amberEmissive);
      plasmaRing.rotation.y = Math.PI / 2;
      plasmaRing.position.set(1.45, 0.32, 0);
      barrels.add(mortar, plasmaRing);
      head.add(yoke, barrels);
      intactGroup.add(head);
      turretHead = head;
      barrelGroup = barrels;
    } else {
      // Rail Turret
      const pedestal = reg(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, 0.9, 8), mats.gunmetalMat));
      pedestal.position.y = 1.25;
      intactGroup.add(pedestal);

      const head = new THREE.Group();
      head.position.y = 2.0;
      const housing = reg(new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.72, 1.3), mats.darkArmorMat));
      const barrels = new THREE.Group();
      [-0.28, 0.28].forEach((bz) => {
        const rail = reg(new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.18, 0.18), mats.titaniumMat));
        rail.position.set(1.15, 0.05, bz);
        const coil = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.22), mats.iceBlueEmissive);
        coil.position.set(1.2, 0.05, bz);
        barrels.add(rail, coil);
      });
      head.add(housing, barrels);
      intactGroup.add(head);
      turretHead = head;
      barrelGroup = barrels;
    }
  }

  return {
    root,
    intactGroup,
    rubbleGroup,
    turretHead,
    radarDish,
    barrelGroup,
    hitFlashMeshes,
  };
}
