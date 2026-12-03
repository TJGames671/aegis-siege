export type UnitTypeId =
  | 'vanguard'
  | 'aegis'
  | 'spectre'
  | 'pyroclast'
  | 'valkyrie'
  | 'titan';

export type LaneId = 'north' | 'center' | 'south';

export type DefenseStructureType =
  | 'rail_turret'
  | 'plasma_cannon'
  | 'shield_bunker'
  | 'barricade';

export type UnitCommandMode = 'hold' | 'attack' | 'retreat';

export interface UnitAbilityConfig {
  name: string;
  cooldownSec: number;
  summary: string;
  color: string;
}

export interface UnitConfig {
  id: UnitTypeId;
  name: string;
  role: string;
  energyCost: number;
  unlockGold: number;
  baseHp: number;
  baseDamage: number;
  attackCooldown: number;
  range: number;
  speed: number;
  isFlying: boolean;
  structureMultiplier: number;
  forestPenalty: number;
  portraitUrl?: string;
  accentColor: string;
  strengths: string;
  weaknesses: string;
  ability: UnitAbilityConfig;
}

export interface DefenseStructureConfig {
  type: DefenseStructureType;
  name: string;
  description: string;
  buildCostResources: number;
  baseHp: number;
  baseDamage: number;
  attackCooldown: number;
  range: number;
  isBlocker: boolean;
  accentColor: string;
}

export interface DefenseSlotConfig {
  slotId: string;
  label: string;
  x: number;
  y: number;
  lane: LaneId;
  allowedTypes: DefenseStructureType[];
}

export interface DefensePlacement {
  slotId: string;
  type: DefenseStructureType;
  level: number;
  hp: number;
  maxHp: number;
}

export interface DailyMission {
  id: string;
  title: string;
  type: 'wins' | 'kills' | 'structures';
  target: number;
  progress: number;
  rewardGold: number;
  rewardResources: number;
  claimed: boolean;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  commanderTag: string;
  gold: number;
  resources: number;
  wins: number;
  losses: number;
  rating: number;
  unlockedUnits: UnitTypeId[];
  unitLevels: Record<string, number>;
  defenses: DefensePlacement[];
  dailyMissions: DailyMission[];
  lastMissionReset: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  photoURL: string;
  commanderTag: string;
  wins: number;
  losses: number;
  rating: number;
  defensePower: number;
  defenses: DefensePlacement[];
  updatedAt?: unknown;
}

export interface FriendRequest {
  id: string;
  fromUid: string;
  toUid: string;
  fromName: string;
  fromTag: string;
  toName: string;
  toTag: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReplayEvent {
  t: number;
  type?: 'spawn' | 'order' | 'ability';
  side: 'attacker' | 'defender';
  unitId: UnitTypeId;
  lane: LaneId;
  level: number;
  order?: UnitCommandMode;
}

export type BattleMode = 'bot' | 'pvp_online' | 'pvp_private';

export interface MatchRecord {
  id?: string;
  ownerUid: string;
  participantUids: string[];
  mode: BattleMode;
  attackerUid: string;
  attackerName: string;
  defenderUid: string;
  defenderName: string;
  winner: 'attacker' | 'defender';
  kills: number;
  unitsLost: number;
  timeElapsedSec: number;
  goldEarned: number;
  resourcesEarned: number;
  replaySeed: number;
  defenderLayout: DefensePlacement[];
  attackerLayout?: DefensePlacement[];
  isMutualAttack?: boolean;
  events: ReplayEvent[];
  createdAt?: unknown;
}

export interface PrivateLobby {
  code: string;
  hostUid: string;
  hostName: string;
  hostTag: string;
  guestUid: string;
  guestName: string;
  hostRole: 'attacker' | 'defender';
  status: 'waiting' | 'ready' | 'in_progress' | 'finished';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BotFortressPreset {
  id: string;
  name: string;
  difficulty: 'Recruit' | 'Veteran' | 'Commander';
  energyRegenMultiplier: number;
  rewardGold: number;
  rewardResources: number;
  mainBaseHp: number;
  defenses: DefensePlacement[];
  description: string;
}

export interface BattleResultSummary {
  mode: BattleMode;
  playerRole: 'attacker' | 'defender';
  winner: 'attacker' | 'defender';
  kills: number;
  unitsLost: number;
  structuresDestroyed: number;
  timeElapsedSec: number;
  goldEarned: number;
  resourcesEarned: number;
  attackerUid: string;
  attackerName: string;
  defenderUid: string;
  defenderName: string;
  replaySeed: number;
  defenderLayout: DefensePlacement[];
  attackerLayout?: DefensePlacement[];
  isMutualAttack?: boolean;
  events: ReplayEvent[];
  opponentUid?: string;
}

export interface LobbyMember {
  uid: string;
  displayName: string;
  side: 'attacker' | 'defender';
}

export interface ActiveBattleConfig {
  mode: BattleMode;
  selfUid?: string;
  playerRole: 'attacker' | 'defender';
  opponentUid: string;
  opponentName: string;
  defenderLayout: DefensePlacement[];
  attackerLayout?: DefensePlacement[];
  mainBaseHp: number;
  attackerMainBaseHp?: number;
  botPreset?: BotFortressPreset;
  roomCode?: string;
  replaySeed: number;
  rewardGold: number;
  rewardResources: number;
  attackerUnitLevels: Record<string, number>;
  defenderUnitLevels: Record<string, number>;
  isAsyncRaid?: boolean;
  isMutualAttack?: boolean;
}
