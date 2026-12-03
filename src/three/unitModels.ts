import * as THREE from 'three';
import { UnitTypeId } from '../types/game';
import { BattlefieldMaterials } from './materials';

export interface UnitMeshRig {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  weaponPivot?: THREE.Object3D;
  shieldDome?: THREE.Mesh;
  teamRing: THREE.Mesh;
  hitFlashMeshes: THREE.Mesh[];
}

export function createUnitMeshRig(
  unitId: UnitTypeId,
  side: 'attacker' | 'defender',
  mats: BattlefieldMaterials
): UnitMeshRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const hitFlashMeshes: THREE.Mesh[] = [];
  const register = <T extends THREE.Mesh>(m: T): T => {
    m.castShadow = true;
    m.receiveShadow = true;
    hitFlashMeshes.push(m);
    return m;
  };

  // Grounded Faction Ring + Soft Contact Shadow Disc
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(unitId === 'titan' ? 1.85 : unitId === 'aegis' ? 1.35 : 0.95, 20),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.04;
  root.add(shadowDisc);

  const ringRadius = unitId === 'titan' ? 2.0 : unitId === 'aegis' ? 1.45 : 1.05;
  const teamRing = new THREE.Mesh(
    new THREE.RingGeometry(ringRadius * 0.82, ringRadius, 24),
    new THREE.MeshBasicMaterial({
      color: side === 'attacker' ? 0x38bdf8 : 0xef4444,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  teamRing.rotation.x = -Math.PI / 2;
  teamRing.position.y = 0.06;
  root.add(teamRing);

  let leftLeg: THREE.Object3D | undefined;
  let rightLeg: THREE.Object3D | undefined;
  let weaponPivot: THREE.Object3D | undefined;
  let shieldDome: THREE.Mesh | undefined;

  if (unitId === 'vanguard') {
    // Matches Armory Vanguard Striker: dark tungsten exo-armor, amber visor, rail carbine
    const lLeg = new THREE.Group();
    lLeg.position.set(0, 0.72, -0.22);
    lLeg.add(register(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.72, 0.28), mats.darkArmorMat)));
    const lShin = register(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.32), mats.gunmetalMat));
    lShin.position.y = -0.2;
    lLeg.add(lShin);
    lLeg.children.forEach((c) => (c.position.y -= 0.36));
    body.add(lLeg);
    leftLeg = lLeg;

    const rLeg = lLeg.clone();
    rLeg.position.z = 0.22;
    body.add(rLeg);
    rightLeg = rLeg;

    // Exo-armor torso + backpack
    const torso = register(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.78, 0.68), mats.darkArmorMat));
    torso.position.y = 1.15;
    body.add(torso);

    const chestPlate = register(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.45, 0.62), mats.gunmetalMat));
    chestPlate.position.set(0.05, 1.24, 0);
    body.add(chestPlate);

    const backpack = register(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.54, 0.48), mats.titaniumMat));
    backpack.position.set(-0.38, 1.22, 0);
    body.add(backpack);

    // Shoulder pauldrons
    [-0.44, 0.44].forEach((pz) => {
      const pauldron = register(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.24), mats.gunmetalMat));
      pauldron.position.set(0, 1.48, pz);
      body.add(pauldron);
    });

    // Helmet + amber visor
    const helmet = register(new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 12), mats.darkArmorMat));
    helmet.position.set(0.03, 1.78, 0);
    body.add(helmet);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.11, 0.34), mats.amberEmissive);
    visor.position.set(0.2, 1.78, 0);
    body.add(visor);

    // Rail carbine with amber strip
    const gun = new THREE.Group();
    gun.position.set(0.32, 1.24, 0.24);
    const receiver = register(new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.16, 0.12), mats.gunmetalMat));
    receiver.position.x = 0.25;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.14), mats.amberEmissive);
    strip.position.set(0.28, 0.02, 0);
    gun.add(receiver, strip);
    body.add(gun);
    weaponPivot = gun;
    body.scale.setScalar(1.05);
  } else if (unitId === 'aegis') {
    // Matches Armory Aegis Bastion: heavy gunmetal siege mech, left-arm ballistic shield, shoulder rotary autocannon
    const lLeg = new THREE.Group();
    lLeg.position.set(0, 1.0, -0.45);
    const thigh = register(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.6, 0.42), mats.gunmetalMat));
    thigh.position.y = -0.3;
    const foot = register(new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.45, 0.5), mats.darkArmorMat));
    foot.position.set(0.08, -0.78, 0);
    lLeg.add(thigh, foot);
    body.add(lLeg);
    leftLeg = lLeg;

    const rLeg = lLeg.clone();
    rLeg.position.z = 0.45;
    body.add(rLeg);
    rightLeg = rLeg;

    // Armored mech torso & angled cockpit
    const pelvis = register(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.42, 1.1), mats.darkArmorMat));
    pelvis.position.y = 1.15;
    body.add(pelvis);

    const hull = register(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.95, 1.28), mats.gunmetalMat));
    hull.position.set(0.05, 1.78, 0);
    body.add(hull);

    const cockpit = register(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.72), mats.titaniumMat));
    cockpit.position.set(0.35, 1.95, 0);
    body.add(cockpit);

    const optics = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.46), mats.amberEmissive);
    optics.position.set(0.7, 1.96, 0);
    body.add(optics);

    // Massive Layered Titanium Ballistic Riot Shield (left side)
    const shieldGroup = new THREE.Group();
    shieldGroup.position.set(0.55, 1.48, -0.82);
    const shieldPlate = register(new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.85, 0.95), mats.titaniumMat));
    const shieldTrim = register(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.7), mats.hazardMat));
    shieldTrim.position.y = 0.45;
    shieldGroup.add(shieldPlate, shieldTrim);
    body.add(shieldGroup);

    // Shoulder-mounted Rotary Autocannon (right shoulder)
    const cannon = new THREE.Group();
    cannon.position.set(0.15, 2.38, 0.46);
    const housing = register(new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.34, 0.34), mats.darkArmorMat));
    const barrel = register(
      new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.2, 8), mats.gunmetalMat)
    );
    barrel.rotation.z = Math.PI / 2;
    barrel.position.x = 0.85;
    const muzzleGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 8), mats.amberEmissive);
    muzzleGlow.rotation.z = Math.PI / 2;
    muzzleGlow.position.x = 1.2;
    cannon.add(housing, barrel, muzzleGlow);
    body.add(cannon);
    weaponPivot = cannon;

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2.05, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.24,
        wireframe: true,
        depthWrite: false,
      })
    );
    dome.position.y = 1.65;
    dome.visible = false;
    root.add(dome);
    shieldDome = dome;

    body.scale.setScalar(1.1);
  } else if (unitId === 'spectre') {
    // Matches Armory Spectre Sniper: hooded tactical cloak, ice-blue optic scope, long-barrel railgun
    const lLeg = new THREE.Group();
    lLeg.position.set(0, 0.72, -0.18);
    const legMesh = register(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.24), mats.darkArmorMat));
    legMesh.position.y = -0.36;
    lLeg.add(legMesh);
    body.add(lLeg);
    leftLeg = lLeg;

    const rLeg = lLeg.clone();
    rLeg.position.z = 0.18;
    body.add(rLeg);
    rightLeg = rLeg;

    // Draped Hooded Cloak
    const cloak = register(new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.25, 8, 1, true), mats.cloakMat));
    cloak.position.set(-0.08, 1.2, 0);
    body.add(cloak);

    const torso = register(new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.72, 0.56), mats.darkArmorMat));
    torso.position.y = 1.15;
    body.add(torso);

    // Hood & ice-blue optical goggles
    const hood = register(new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), mats.cloakMat));
    hood.position.set(0.02, 1.76, 0);
    body.add(hood);

    const scopeVisor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.32), mats.iceBlueEmissive);
    scopeVisor.position.set(0.22, 1.76, 0);
    body.add(scopeVisor);

    // Long-barrel Precision Railgun with glowing Ice-Blue Scope
    const sniper = new THREE.Group();
    sniper.position.set(0.25, 1.3, 0.22);
    const bodyGun = register(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.12), mats.gunmetalMat));
    bodyGun.position.x = 0.2;
    const longBarrel = register(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.08), mats.titaniumMat));
    longBarrel.position.x = 0.85;
    const opticScope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.07, 0.44, 8),
      mats.iceBlueEmissive
    );
    opticScope.rotation.z = Math.PI / 2;
    opticScope.position.set(0.25, 0.14, 0);
    sniper.add(bodyGun, longBarrel, opticScope);
    body.add(sniper);
    weaponPivot = sniper;
    body.scale.setScalar(1.05);
  } else if (unitId === 'pyroclast') {
    // Matches Armory Pyroclast Breacher: heavy blast armor, glowing orange thermal vents, drum plasma launcher
    const lLeg = new THREE.Group();
    lLeg.position.set(0, 0.75, -0.24);
    const legMesh = register(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.75, 0.32), mats.gunmetalMat));
    legMesh.position.y = -0.375;
    lLeg.add(legMesh);
    body.add(lLeg);
    leftLeg = lLeg;

    const rLeg = lLeg.clone();
    rLeg.position.z = 0.24;
    body.add(rLeg);
    rightLeg = rLeg;

    const torso = register(new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.82, 0.78), mats.gunmetalMat));
    torso.position.y = 1.2;
    body.add(torso);

    // Glowing orange thermal collar vents
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.16, 10), mats.orangeEmissive);
    collar.position.set(0, 1.62, 0);
    body.add(collar);

    const helmet = register(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.46), mats.darkArmorMat));
    helmet.position.set(0.02, 1.84, 0);
    body.add(helmet);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.36), mats.orangeEmissive);
    visor.position.set(0.22, 1.84, 0);
    body.add(visor);

    // Drum-fed Plasma Breacher Launcher
    const launcher = new THREE.Group();
    launcher.position.set(0.35, 1.22, 0.26);
    const frame = register(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.26, 0.2), mats.darkArmorMat));
    frame.position.x = 0.35;
    const drum = register(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.26, 10), mats.gunmetalMat));
    drum.rotation.x = Math.PI / 2;
    drum.position.set(0.28, -0.14, 0);
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.24), mats.orangeEmissive);
    core.position.set(0.55, 0.02, 0);
    launcher.add(frame, drum, core);
    body.add(launcher);
    weaponPivot = launcher;
    body.scale.setScalar(1.12);
  } else if (unitId === 'valkyrie') {
    // Matches Armory Valkyrie Drone SVG: swept-wing orbital drone, teal-cyan core, twin amber wingtip thrusters
    const hoverGroup = new THREE.Group();
    hoverGroup.position.y = 3.2;

    const fuselage = register(new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.75, 6), mats.darkArmorMat));
    fuselage.rotation.z = -Math.PI / 2;
    hoverGroup.add(fuselage);

    // Swept wings
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0.3, 0);
    wingShape.lineTo(-0.45, 1.45);
    wingShape.lineTo(-0.75, 1.35);
    wingShape.lineTo(-0.3, 0);
    wingShape.lineTo(-0.75, -1.35);
    wingShape.lineTo(-0.45, -1.45);
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.1, bevelEnabled: false });
    wingGeo.rotateX(Math.PI / 2);
    const wings = register(new THREE.Mesh(wingGeo, mats.gunmetalMat));
    wings.position.y = 0.05;
    hoverGroup.add(wings);

    const core = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), mats.tealEmissive);
    core.position.set(0.18, 0.12, 0);
    hoverGroup.add(core);

    [-1.32, 1.32].forEach((tz) => {
      const pod = register(
        new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.45, 8), mats.titaniumMat)
      );
      pod.rotation.z = Math.PI / 2;
      pod.position.set(-0.55, 0.02, tz);
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), mats.amberEmissive);
      glow.position.set(-0.78, 0.02, tz);
      hoverGroup.add(pod, glow);
    });

    body.add(hoverGroup);
    weaponPivot = hoverGroup;
  } else {
    // Titan Colossus: towering dual-cannon orbital siege walker matching Armory Titan portrait
    const lLeg = new THREE.Group();
    lLeg.position.set(0, 1.45, -0.62);
    const upper = register(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.85, 0.56), mats.titaniumMat));
    upper.position.y = -0.42;
    const lower = register(new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.85, 0.64), mats.darkArmorMat));
    lower.position.y = -1.05;
    const foot = register(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.34, 0.72), mats.gunmetalMat));
    foot.position.set(0.14, -1.32, 0);
    lLeg.add(upper, lower, foot);
    body.add(lLeg);
    leftLeg = lLeg;

    const rLeg = lLeg.clone();
    rLeg.position.z = 0.62;
    body.add(rLeg);
    rightLeg = rLeg;

    // Massive armored chassis
    const torso = register(new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.35, 1.75), mats.gunmetalMat));
    torso.position.y = 2.25;
    body.add(torso);

    const chestArmor = register(new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.8, 1.45), mats.titaniumMat));
    chestArmor.position.set(0.12, 2.42, 0);
    body.add(chestArmor);

    // Glowing amber helmet optics
    const headPod = register(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.52, 0.72), mats.darkArmorMat));
    headPod.position.set(0.32, 2.55, 0);
    body.add(headPod);
    const optics = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.5), mats.amberEmissive);
    optics.position.set(0.68, 2.58, 0);
    body.add(optics);

    // Blue energy forearm conduits
    [-0.95, 0.95].forEach((az) => {
      const arm = register(new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.44, 0.44), mats.darkArmorMat));
      arm.position.set(0.28, 1.98, az);
      const conduit = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.48), mats.iceBlueEmissive);
      conduit.position.set(0.32, 1.98, az);
      body.add(arm, conduit);
    });

    // Twin Shoulder-Mounted Dual-Barrel Plasma Artillery Cannons
    const cannonRack = new THREE.Group();
    cannonRack.position.set(0, 3.12, 0);
    [-0.58, 0.58].forEach((cz) => {
      const mount = register(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.42), mats.darkArmorMat));
      mount.position.set(-0.05, 0, cz);
      cannonRack.add(mount);

      [-0.1, 0.1].forEach((bo) => {
        const barrel = register(
          new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.55, 8), mats.titaniumMat)
        );
        barrel.rotation.z = Math.PI / 2;
        barrel.position.set(0.9, 0.04, cz + bo);
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.22, 8), mats.amberEmissive);
        tip.rotation.z = Math.PI / 2;
        tip.position.set(1.62, 0.04, cz + bo);
        cannonRack.add(barrel, tip);
      });
    });
    body.add(cannonRack);
    weaponPivot = cannonRack;
    body.scale.setScalar(1.18);
  }

  return { root, body, leftLeg, rightLeg, weaponPivot, shieldDome, teamRing, hitFlashMeshes };
}
