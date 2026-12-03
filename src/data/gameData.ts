import {
  BotFortressPreset,
  DailyMission,
  DefensePlacement,
  DefenseSlotConfig,
  DefenseStructureConfig,
  DefenseStructureType,
  LaneId,
  UnitConfig,
  UnitTypeId,
} from '../types/game';

export const MAP_WIDTH = 1200;
export const MAP_HEIGHT = 680;
export const MATCH_DURATION_SEC = 600; // 10 minutes
export const MAX_ENERGY = 10;
export const BASE_ENERGY_REGEN = 1.0;

export const FORT_POS = { x: 98, y: 340, radius: 46, maxHp: 2000 };
export const MAIN_BASE_POS = { x: 1096, y: 340, radius: 52, defaultMaxHp: 2400 };

export const RIVER_BOUNDS = { x: 530, y: 0, width: 88, height: MAP_HEIGHT };

export const BRIDGES: { id: LaneId; x: number; y: number; width: number; height: number }[] = [
  { id: 'north', x: 520, y: 102, width: 108, height: 68 },
  { id: 'center', x: 520, y: 306, width: 108, height: 68 },
  { id: 'south', x: 520, y: 510, width: 108, height: 68 },
];

export const MOUNTAINS: { x: number; y: number; w: number; h: number }[] = [
  { x: 250, y: 0, w: 92, h: 78 },
  { x: 355, y: 205, w: 112, h: 90 },
  { x: 355, y: 385, w: 112, h: 90 },
  { x: 250, y: 602, w: 92, h: 78 },
  { x: 735, y: 0, w: 105, h: 76 },
  { x: 755, y: 215, w: 92, h: 82 },
  { x: 755, y: 383, w: 92, h: 82 },
  { x: 735, y: 604, w: 105, h: 76 },
];

export const FORESTS: { x: number; y: number; w: number; h: number; label: string }[] = [
  { x: 215, y: 105, w: 130, h: 105, label: 'North Pines' },
  { x: 215, y: 470, w: 130, h: 105, label: 'South Pines' },
  { x: 650, y: 185, w: 95, h: 100, label: 'East Thicket' },
  { x: 650, y: 395, w: 95, h: 100, label: 'River Woods' },
];

export const FIXED_OBSTACLES: {
  id: string;
  name: string;
  lane: LaneId;
  x: number;
  y: number;
  radius: number;
  maxHp: number;
}[] = [
  {
    id: 'obs_north_barricade',
    name: 'North Choke Barricade',
    lane: 'north',
    x: 492,
    y: 136,
    radius: 22,
    maxHp: 320,
  },
  {
    id: 'obs_center_pylon',
    name: 'Center Plasma Pylon',
    lane: 'center',
    x: 492,
    y: 340,
    radius: 24,
    maxHp: 420,
  },
  {
    id: 'obs_south_debris',
    name: 'South Choke Debris',
    lane: 'south',
    x: 492,
    y: 544,
    radius: 22,
    maxHp: 320,
  },
];

export const MUTUAL_BRIDGE_OBSTACLES: {
  id: string;
  name: string;
  lane: LaneId;
  x: number;
  y: number;
  radius: number;
  maxHp: number;
}[] = [
  {
    id: 'obs_north_barricade',
    name: 'North Bridge Barricade',
    lane: 'north',
    x: 574,
    y: 136,
    radius: 22,
    maxHp: 320,
  },
  {
    id: 'obs_center_pylon',
    name: 'Center Bridge Pylon',
    lane: 'center',
    x: 574,
    y: 340,
    radius: 24,
    maxHp: 420,
  },
  {
    id: 'obs_south_debris',
    name: 'South Bridge Debris',
    lane: 'south',
    x: 574,
    y: 544,
    radius: 22,
    maxHp: 320,
  },
];

const LEFT_MIRROR_X_MAP: Record<string, number> = {
  slot_north_bridge: 460,
  slot_center_bridge: 460,
  slot_south_bridge: 460,
  slot_gate_barricade: 334,
  slot_north_citadel: 256,
  slot_south_citadel: 256,
};

export function getLeftMirroredSlotCoords(
  slotId: string,
  fallbackX: number,
  fallbackY: number
): { x: number; y: number } {
  return {
    x: LEFT_MIRROR_X_MAP[slotId] ?? Math.max(180, 1148 - fallbackX),
    y: fallbackY,
  };
}

export const LANE_WAYPOINTS: Record<LaneId, { x: number; y: number }[]> = {
  north: [
    { x: 165, y: 260 },
    { x: 290, y: 148 },
    { x: 485, y: 136 },
    { x: 625, y: 136 },
    { x: 895, y: 155 },
    { x: 1045, y: 300 },
    { x: MAIN_BASE_POS.x, y: MAIN_BASE_POS.y },
  ],
  center: [
    { x: 185, y: 340 },
    { x: 320, y: 340 },
    { x: 485, y: 340 },
    { x: 625, y: 340 },
    { x: 870, y: 340 },
    { x: MAIN_BASE_POS.x, y: MAIN_BASE_POS.y },
  ],
  south: [
    { x: 165, y: 420 },
    { x: 290, y: 532 },
    { x: 485, y: 544 },
    { x: 625, y: 544 },
    { x: 895, y: 525 },
    { x: 1045, y: 380 },
    { x: MAIN_BASE_POS.x, y: MAIN_BASE_POS.y },
  ],
};

export const UNIT_CATALOG: Record<UnitTypeId, UnitConfig> = {
  vanguard: {
    id: 'vanguard',
    name: 'Vanguard Striker',
    role: 'Rapid Assault Infantry',
    energyCost: 2,
    unlockGold: 0,
    baseHp: 145,
    baseDamage: 22,
    attackCooldown: 0.72,
    range: 92,
    speed: 74,
    isFlying: false,
    structureMultiplier: 1.0,
    forestPenalty: 0.2,
    portraitUrl: '/src/assets/images/unit_vanguard_striker_1795873687537.jpg',
    accentColor: '#38BDF8',
    strengths: 'Low energy cost, fast flanker, strong in groups',
    weaknesses: 'Vulnerable to Plasma Cannon splash & heavy armor',
    ability: {
      name: 'Overdrive Surge',
      cooldownSec: 12,
      summary: '+55% speed & +45% fire rate for all active Vanguards for 5s.',
      color: '#38BDF8',
    },
  },
  aegis: {
    id: 'aegis',
    name: 'Aegis Bastion',
    role: 'Heavy Siege Vanguard',
    energyCost: 4,
    unlockGold: 0,
    baseHp: 460,
    baseDamage: 32,
    attackCooldown: 1.05,
    range: 64,
    speed: 44,
    isFlying: false,
    structureMultiplier: 1.2,
    forestPenalty: 0.4,
    portraitUrl: '/src/assets/images/unit_aegis_bastion_1795873687137.jpg',
    accentColor: '#F59E0B',
    strengths: 'High armor absorbs turret fire at bridge chokepoints',
    weaknesses: 'Slowed heavily by dense forest zones',
    ability: {
      name: 'Kinetic Aegis Dome',
      cooldownSec: 16,
      summary: 'Projects a +180 shield dome and repairs 120 armor for 5s.',
      color: '#F59E0B',
    },
  },
  spectre: {
    id: 'spectre',
    name: 'Spectre Sniper',
    role: 'Long-Range Recon',
    energyCost: 3,
    unlockGold: 0,
    baseHp: 110,
    baseDamage: 66,
    attackCooldown: 1.55,
    range: 205,
    speed: 64,
    isFlying: false,
    structureMultiplier: 0.9,
    forestPenalty: 0.0,
    portraitUrl: '/src/assets/images/unit_spectre_sniper_1795873688588.jpg',
    accentColor: '#60A5FA',
    strengths: 'Outranges light turrets, immune to forest movement penalty',
    weaknesses: 'Fragile hull if flanked or caught unescorted',
    ability: {
      name: 'Rail Overcharge',
      cooldownSec: 14,
      summary: 'Fires a 2.2x damage hyper-rail shot at +45% extended range.',
      color: '#60A5FA',
    },
  },
  pyroclast: {
    id: 'pyroclast',
    name: 'Pyroclast Breacher',
    role: 'Structural Demolition',
    energyCost: 4,
    unlockGold: 220,
    baseHp: 220,
    baseDamage: 48,
    attackCooldown: 1.15,
    range: 105,
    speed: 58,
    isFlying: false,
    structureMultiplier: 2.5,
    forestPenalty: 0.25,
    portraitUrl: '/src/assets/images/unit_pyroclast_breacher_1795873688319.jpg',
    accentColor: '#FB923C',
    strengths: '2.5x thermal damage vs Obstacles, Turrets & Main Base',
    weaknesses: 'Medium HP, needs escort across open bridges',
    ability: {
      name: 'Thermite Barrage',
      cooldownSec: 15,
      summary: 'Unleashes explosive thermite shells dealing heavy siege splash.',
      color: '#FB923C',
    },
  },
  valkyrie: {
    id: 'valkyrie',
    name: 'Valkyrie Drone',
    role: 'Orbital Air Interceptor',
    energyCost: 5,
    unlockGold: 360,
    baseHp: 185,
    baseDamage: 42,
    attackCooldown: 0.85,
    range: 120,
    speed: 96,
    isFlying: true,
    structureMultiplier: 1.15,
    forestPenalty: 0.0,
    accentColor: '#2DD4BF',
    strengths: 'Flies directly over rivers, mountains, forests & barricades',
    weaknesses: 'Targeted rapidly by Spectre Snipers & Rail Turrets',
    ability: {
      name: 'EMP Disruption',
      cooldownSec: 16,
      summary: 'Emits an EMP shockwave stunning nearby turrets & enemies for 2.8s.',
      color: '#2DD4BF',
    },
  },
  titan: {
    id: 'titan',
    name: 'Titan Colossus',
    role: 'Orbital Siege Walker',
    energyCost: 7,
    unlockGold: 620,
    baseHp: 820,
    baseDamage: 88,
    attackCooldown: 1.45,
    range: 145,
    speed: 35,
    isFlying: false,
    structureMultiplier: 1.65,
    forestPenalty: 0.45,
    portraitUrl: '/src/assets/images/unit_titan_colossus_1795873688641.jpg',
    accentColor: '#FBBF24',
    strengths: 'Massive armor & dual artillery cannons shatter fortified bases',
    weaknesses: 'Very high energy cost & slow traversal speed',
    ability: {
      name: 'Orbital Bombardment',
      cooldownSec: 20,
      summary: 'Calls down twin orbital strikes dealing 260 AoE siege damage.',
      color: '#FBBF24',
    },
  },
};

export const UNIT_ORDER: UnitTypeId[] = [
  'vanguard',
  'aegis',
  'spectre',
  'pyroclast',
  'valkyrie',
  'titan',
];

export const DEFENSE_CATALOG: Record<DefenseStructureType, DefenseStructureConfig> = {
  rail_turret: {
    type: 'rail_turret',
    name: 'Rail Turret',
    description: 'High-velocity kinetic turret effective against infantry and air drones.',
    buildCostResources: 80,
    baseHp: 460,
    baseDamage: 26,
    attackCooldown: 0.78,
    range: 195,
    isBlocker: false,
    accentColor: '#38BDF8',
  },
  plasma_cannon: {
    type: 'plasma_cannon',
    name: 'Plasma Mortar',
    description: 'Heavy thermal battery that punishes armored walkers and bridge swarms.',
    buildCostResources: 120,
    baseHp: 560,
    baseDamage: 56,
    attackCooldown: 1.55,
    range: 215,
    isBlocker: false,
    accentColor: '#F59E0B',
  },
  shield_bunker: {
    type: 'shield_bunker',
    name: 'Aegis Bunker',
    description: 'Reinforced defensive pillbox with sustained suppression fire.',
    buildCostResources: 95,
    baseHp: 820,
    baseDamage: 18,
    attackCooldown: 0.9,
    range: 155,
    isBlocker: false,
    accentColor: '#34D399',
  },
  barricade: {
    type: 'barricade',
    name: 'Choke Barricade',
    description: 'Destructible reinforced wall that blocks ground movement until shattered.',
    buildCostResources: 55,
    baseHp: 640,
    baseDamage: 0,
    attackCooldown: 99,
    range: 0,
    isBlocker: true,
    accentColor: '#94A3B8',
  },
};

export const DEFENSE_SLOTS: DefenseSlotConfig[] = [
  {
    slotId: 'slot_north_bridge',
    label: 'North Bridge Watch',
    x: 688,
    y: 136,
    lane: 'north',
    allowedTypes: ['rail_turret', 'plasma_cannon', 'shield_bunker'],
  },
  {
    slotId: 'slot_center_bridge',
    label: 'Center Bridge Battery',
    x: 688,
    y: 340,
    lane: 'center',
    allowedTypes: ['rail_turret', 'plasma_cannon', 'shield_bunker'],
  },
  {
    slotId: 'slot_south_bridge',
    label: 'South Bridge Watch',
    x: 688,
    y: 544,
    lane: 'south',
    allowedTypes: ['rail_turret', 'plasma_cannon', 'shield_bunker'],
  },
  {
    slotId: 'slot_gate_barricade',
    label: 'Citadel Approach Gate',
    x: 860,
    y: 340,
    lane: 'center',
    allowedTypes: ['barricade', 'shield_bunker'],
  },
  {
    slotId: 'slot_north_citadel',
    label: 'North Citadel Bastion',
    x: 938,
    y: 215,
    lane: 'north',
    allowedTypes: ['rail_turret', 'plasma_cannon', 'shield_bunker'],
  },
  {
    slotId: 'slot_south_citadel',
    label: 'South Citadel Bastion',
    x: 938,
    y: 465,
    lane: 'south',
    allowedTypes: ['rail_turret', 'plasma_cannon', 'shield_bunker'],
  },
];

export const DEFAULT_PLAYER_DEFENSES: DefensePlacement[] = [
  { slotId: 'slot_north_bridge', type: 'rail_turret', level: 1, hp: 460, maxHp: 460 },
  { slotId: 'slot_center_bridge', type: 'rail_turret', level: 1, hp: 460, maxHp: 460 },
  { slotId: 'slot_south_bridge', type: 'rail_turret', level: 1, hp: 460, maxHp: 460 },
  { slotId: 'slot_gate_barricade', type: 'barricade', level: 1, hp: 640, maxHp: 640 },
];

export const BOT_FORTRESSES: BotFortressPreset[] = [
  {
    id: 'bot_alpha',
    name: 'Outpost Alpha',
    difficulty: 'Recruit',
    energyRegenMultiplier: 0.85,
    rewardGold: 130,
    rewardResources: 90,
    mainBaseHp: 2100,
    description: 'Lightly fortified river crossing with Level 1 Rail Turrets.',
    defenses: [
      { slotId: 'slot_north_bridge', type: 'rail_turret', level: 1, hp: 460, maxHp: 460 },
      { slotId: 'slot_center_bridge', type: 'rail_turret', level: 1, hp: 460, maxHp: 460 },
      { slotId: 'slot_south_bridge', type: 'rail_turret', level: 1, hp: 460, maxHp: 460 },
      { slotId: 'slot_gate_barricade', type: 'barricade', level: 1, hp: 640, maxHp: 640 },
    ],
  },
  {
    id: 'bot_iron',
    name: 'Iron Ridge',
    difficulty: 'Veteran',
    energyRegenMultiplier: 1.05,
    rewardGold: 220,
    rewardResources: 150,
    mainBaseHp: 2600,
    description: 'Balanced defense network with Plasma Mortars and inner bastions.',
    defenses: [
      { slotId: 'slot_north_bridge', type: 'rail_turret', level: 2, hp: 575, maxHp: 575 },
      { slotId: 'slot_center_bridge', type: 'plasma_cannon', level: 2, hp: 700, maxHp: 700 },
      { slotId: 'slot_south_bridge', type: 'rail_turret', level: 2, hp: 575, maxHp: 575 },
      { slotId: 'slot_gate_barricade', type: 'barricade', level: 2, hp: 800, maxHp: 800 },
      { slotId: 'slot_north_citadel', type: 'shield_bunker', level: 2, hp: 1025, maxHp: 1025 },
    ],
  },
  {
    id: 'bot_orbital',
    name: 'Orbital Bastion',
    difficulty: 'Commander',
    energyRegenMultiplier: 1.25,
    rewardGold: 340,
    rewardResources: 240,
    mainBaseHp: 3200,
    description: 'All six defense slots fortified with heavy Level 3-4 batteries.',
    defenses: [
      { slotId: 'slot_north_bridge', type: 'plasma_cannon', level: 3, hp: 840, maxHp: 840 },
      { slotId: 'slot_center_bridge', type: 'plasma_cannon', level: 4, hp: 980, maxHp: 980 },
      { slotId: 'slot_south_bridge', type: 'rail_turret', level: 3, hp: 690, maxHp: 690 },
      { slotId: 'slot_gate_barricade', type: 'barricade', level: 4, hp: 1120, maxHp: 1120 },
      { slotId: 'slot_north_citadel', type: 'rail_turret', level: 3, hp: 690, maxHp: 690 },
      { slotId: 'slot_south_citadel', type: 'shield_bunker', level: 3, hp: 1230, maxHp: 1230 },
    ],
  },
];

export function getUnitStatsAtLevel(unitId: UnitTypeId, level: number) {
  const cfg = UNIT_CATALOG[unitId];
  const mult = 1 + (Math.max(1, level) - 1) * 0.18;
  return {
    hp: Math.round(cfg.baseHp * mult),
    damage: Math.round(cfg.baseDamage * mult),
    upgradeCostGold: 120 * Math.max(1, level),
  };
}

export function getDefenseStatsAtLevel(type: DefenseStructureType, level: number) {
  const cfg = DEFENSE_CATALOG[type];
  const mult = 1 + (Math.max(1, level) - 1) * 0.25;
  return {
    maxHp: Math.round(cfg.baseHp * mult),
    damage: Math.round(cfg.baseDamage * mult),
    upgradeCostResources: Math.round(cfg.buildCostResources * (0.9 + level * 0.55)),
  };
}

export function calculateDefensePower(defenses: DefensePlacement[]): number {
  return defenses.reduce((sum, d) => {
    const ratio = d.maxHp > 0 ? d.hp / d.maxHp : 1;
    return sum + Math.round((100 + d.level * 85) * (0.4 + 0.6 * ratio));
  }, 0);
}

export function createDailyMissions(): DailyMission[] {
  return [
    {
      id: 'm_wins',
      title: 'Win 2 Siege Battles',
      type: 'wins',
      target: 2,
      progress: 0,
      rewardGold: 180,
      rewardResources: 100,
      claimed: false,
    },
    {
      id: 'm_kills',
      title: 'Eliminate 20 Enemy Units',
      type: 'kills',
      target: 20,
      progress: 0,
      rewardGold: 140,
      rewardResources: 90,
      claimed: false,
    },
    {
      id: 'm_structures',
      title: 'Destroy 6 Turrets or Obstacles',
      type: 'structures',
      target: 6,
      progress: 0,
      rewardGold: 160,
      rewardResources: 120,
      claimed: false,
    },
  ];
}

export function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}
