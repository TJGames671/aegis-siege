import {
  BASE_ENERGY_REGEN,
  DEFENSE_CATALOG,
  DEFENSE_SLOTS,
  FIXED_OBSTACLES,
  FORESTS,
  FORT_POS,
  getDefenseStatsAtLevel,
  getLeftMirroredSlotCoords,
  getUnitStatsAtLevel,
  LANE_WAYPOINTS,
  MAIN_BASE_POS,
  MATCH_DURATION_SEC,
  MAX_ENERGY,
  MUTUAL_BRIDGE_OBSTACLES,
  UNIT_CATALOG,
} from '../data/gameData';
import {
  ActiveBattleConfig,
  DefensePlacement,
  LaneId,
  ReplayEvent,
  UnitCommandMode,
  UnitTypeId,
} from '../types/game';
import { tacticalAudio } from '../lib/audio';

export interface SimUnit {
  id: number;
  side: 'attacker' | 'defender';
  unitId: UnitTypeId;
  lane: LaneId;
  level: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  damage: number;
  range: number;
  speed: number;
  attackCooldown: number;
  cooldownTimer: number;
  isFlying: boolean;
  structureMultiplier: number;
  forestPenalty: number;
  waypointIndex: number;
  hitFlash: number;
  recoil: number;
  facing: number;
  inForest: boolean;
  shieldHp: number;
  shieldTimer: number;
  overdriveTimer: number;
  stunTimer: number;
}

export interface SimStructure {
  id: string;
  name: string;
  side: 'attacker' | 'defender' | 'neutral';
  kind: 'fort' | 'main_base' | 'turret' | 'obstacle';
  defenseType?: DefensePlacement['type'];
  lane: LaneId | 'all';
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  damage: number;
  range: number;
  attackCooldown: number;
  cooldownTimer: number;
  isBlocker: boolean;
  level: number;
  hitFlash: number;
  aimAngle: number;
  recoil: number;
  stunTimer: number;
  destroyed: boolean;
}

export interface SimProjectile {
  x: number;
  y: number;
  tx: number;
  ty: number;
  startX: number;
  startY: number;
  progress: number;
  speed: number;
  color: string;
  heavy: boolean;
}

export interface SimParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface SimShockwave {
  x: number;
  y: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface SimFloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return function () {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

export class BattleEngine {
  public config: ActiveBattleConfig;
  public isReplay: boolean;
  public elapsed = 0;
  public attackerEnergy = 5.0;
  public defenderEnergy = 5.0;
  public units: SimUnit[] = [];
  public structures: SimStructure[] = [];
  public projectiles: SimProjectile[] = [];
  public particles: SimParticle[] = [];
  public shockwaves: SimShockwave[] = [];
  public floatingTexts: SimFloatingText[] = [];
  public events: ReplayEvent[] = [];
  public attackerOrder: UnitCommandMode = 'attack';
  public defenderOrder: UnitCommandMode = 'attack';
  public attackerAbilityCooldowns: Record<UnitTypeId, number> = {
    vanguard: 0,
    aegis: 0,
    spectre: 0,
    pyroclast: 0,
    valkyrie: 0,
    titan: 0,
  };
  public defenderAbilityCooldowns: Record<UnitTypeId, number> = {
    vanguard: 0,
    aegis: 0,
    spectre: 0,
    pyroclast: 0,
    valkyrie: 0,
    titan: 0,
  };
  public kills = 0;
  public unitsLost = 0;
  public structuresDestroyed = 0;
  public winner: 'attacker' | 'defender' | null = null;
  public shakeIntensity = 0;
  public hitstopTimer = 0;

  private rng: () => number;
  private nextUnitId = 1;
  private botSpawnTimer = 2.0;
  private replayCursor = 0;
  private replaySourceEvents: ReplayEvent[] = [];
  private audioEnabled: boolean;

  public get isMutualAttack(): boolean {
    if (typeof this.config.isMutualAttack === 'boolean') {
      return this.config.isMutualAttack;
    }
    return (
      this.config.mode === 'pvp_private' ||
      (this.config.mode === 'pvp_online' && !this.config.isAsyncRaid)
    );
  }

  private getSideWaypoints(side: 'attacker' | 'defender', lane: LaneId): { x: number; y: number }[] {
    if (side === 'attacker') {
      return LANE_WAYPOINTS[lane];
    }
    return [
      ...LANE_WAYPOINTS[lane].slice(0, -1).reverse(),
      { x: FORT_POS.x, y: FORT_POS.y },
    ];
  }

  constructor(
    config: ActiveBattleConfig,
    options?: { isReplay?: boolean; replayEvents?: ReplayEvent[]; silent?: boolean }
  ) {
    this.config = config;
    this.isReplay = Boolean(options?.isReplay);
    this.replaySourceEvents = options?.replayEvents
      ? [...options.replayEvents].sort((a, b) => a.t - b.t)
      : [];
    this.audioEnabled = !options?.silent;
    this.rng = mulberry32(config.replaySeed || 424242);
    this.initStructures();
  }

  private initStructures() {
    this.structures = [];
    const mutual = this.isMutualAttack;

    // Left Base (Blue Team: Vanguard Fort in 1-side siege, or armed Blue Citadel in mutual PvP)
    const blueMaxHp = mutual
      ? this.config.attackerMainBaseHp || MAIN_BASE_POS.defaultMaxHp
      : FORT_POS.maxHp;
    this.structures.push({
      id: mutual ? 'attacker_main_base' : 'attacker_fort',
      name: mutual ? 'Blue Citadel' : 'Vanguard Fort',
      side: 'attacker',
      kind: mutual ? 'main_base' : 'fort',
      lane: 'all',
      x: FORT_POS.x,
      y: FORT_POS.y,
      radius: mutual ? MAIN_BASE_POS.radius : FORT_POS.radius,
      hp: blueMaxHp,
      maxHp: blueMaxHp,
      damage: mutual ? 34 : 0,
      range: mutual ? 205 : 0,
      attackCooldown: mutual ? 1.15 : 99,
      cooldownTimer: 0,
      isBlocker: mutual,
      level: 1,
      hitFlash: 0,
      aimAngle: 0,
      recoil: 0,
      stunTimer: 0,
      destroyed: false,
    });

    // Right Base (Red Team: Command Citadel)
    this.structures.push({
      id: 'defender_main_base',
      name: mutual ? 'Red Citadel' : 'Command Citadel',
      side: 'defender',
      kind: 'main_base',
      lane: 'all',
      x: MAIN_BASE_POS.x,
      y: MAIN_BASE_POS.y,
      radius: MAIN_BASE_POS.radius,
      hp: this.config.mainBaseHp,
      maxHp: this.config.mainBaseHp,
      damage: 34,
      range: 205,
      attackCooldown: 1.15,
      cooldownTimer: 0,
      isBlocker: true,
      level: 1,
      hitFlash: 0,
      aimAngle: Math.PI,
      recoil: 0,
      stunTimer: 0,
      destroyed: false,
    });

    // Fixed Destructible Chokepoint Obstacles (Neutral center bridge barriers in mutual PvP)
    const obsSource = mutual ? MUTUAL_BRIDGE_OBSTACLES : FIXED_OBSTACLES;
    for (const obs of obsSource) {
      this.structures.push({
        id: obs.id,
        name: obs.name,
        side: mutual ? 'neutral' : 'defender',
        kind: 'obstacle',
        lane: obs.lane,
        x: obs.x,
        y: obs.y,
        radius: obs.radius,
        hp: obs.maxHp,
        maxHp: obs.maxHp,
        damage: 0,
        range: 0,
        attackCooldown: 99,
        cooldownTimer: 0,
        isBlocker: true,
        level: 1,
        hitFlash: 0,
        aimAngle: 0,
        recoil: 0,
        stunTimer: 0,
        destroyed: false,
      });
    }

    // Left Player (Blue) Built Defensive Structures in Mutual PvP
    if (mutual && this.config.attackerLayout) {
      for (const def of this.config.attackerLayout) {
        const slot = DEFENSE_SLOTS.find((s) => s.slotId === def.slotId);
        if (!slot) continue;
        const cfg = DEFENSE_CATALOG[def.type];
        const stats = getDefenseStatsAtLevel(def.type, def.level);
        const startHp = Math.min(stats.maxHp, Math.max(100, def.hp || stats.maxHp));
        const pos = getLeftMirroredSlotCoords(slot.slotId, slot.x, slot.y);
        this.structures.push({
          id: `att_${def.slotId}`,
          name: cfg.name,
          side: 'attacker',
          kind: cfg.isBlocker ? 'obstacle' : 'turret',
          defenseType: def.type,
          lane: slot.lane,
          x: pos.x,
          y: pos.y,
          radius: cfg.isBlocker ? 23 : 24,
          hp: startHp,
          maxHp: stats.maxHp,
          damage: stats.damage,
          range: cfg.range,
          attackCooldown: cfg.attackCooldown,
          cooldownTimer: 0.25,
          isBlocker: cfg.isBlocker,
          level: def.level,
          hitFlash: 0,
          aimAngle: 0,
          recoil: 0,
          stunTimer: 0,
          destroyed: false,
        });
      }
    }

    // Right Player (Red) Built Defensive Structures
    for (const def of this.config.defenderLayout) {
      const slot = DEFENSE_SLOTS.find((s) => s.slotId === def.slotId);
      if (!slot) continue;
      const cfg = DEFENSE_CATALOG[def.type];
      const stats = getDefenseStatsAtLevel(def.type, def.level);
      const startHp = Math.min(stats.maxHp, Math.max(100, def.hp || stats.maxHp));
      this.structures.push({
        id: def.slotId,
        name: cfg.name,
        side: 'defender',
        kind: cfg.isBlocker ? 'obstacle' : 'turret',
        defenseType: def.type,
        lane: slot.lane,
        x: slot.x,
        y: slot.y,
        radius: cfg.isBlocker ? 23 : 24,
        hp: startHp,
        maxHp: stats.maxHp,
        damage: stats.damage,
        range: cfg.range,
        attackCooldown: cfg.attackCooldown,
        cooldownTimer: 0.25,
        isBlocker: cfg.isBlocker,
        level: def.level,
        hitFlash: 0,
        aimAngle: Math.PI,
        recoil: 0,
        stunTimer: 0,
        destroyed: false,
      });
    }
  }

  public canSpawn(side: 'attacker' | 'defender', unitId: UnitTypeId): boolean {
    if (this.winner) return false;
    const cost = UNIT_CATALOG[unitId].energyCost;
    const energy = side === 'attacker' ? this.attackerEnergy : this.defenderEnergy;
    return energy >= cost;
  }

  public spawnUnit(
    side: 'attacker' | 'defender',
    unitId: UnitTypeId,
    lane: LaneId,
    options?: { skipEnergy?: boolean; record?: boolean; levelOverride?: number }
  ): boolean {
    if (this.winner) return false;
    const cfg = UNIT_CATALOG[unitId];
    if (!options?.skipEnergy) {
      if (side === 'attacker') {
        if (this.attackerEnergy < cfg.energyCost) return false;
        this.attackerEnergy -= cfg.energyCost;
      } else {
        if (this.defenderEnergy < cfg.energyCost) return false;
        this.defenderEnergy -= cfg.energyCost;
      }
    }

    const level =
      options?.levelOverride ??
      (side === 'attacker'
        ? this.config.attackerUnitLevels[unitId] || 1
        : this.config.defenderUnitLevels[unitId] || 1);

    const stats = getUnitStatsAtLevel(unitId, level);
    const jitterY = (this.rng() - 0.5) * 26;
    const jitterX = (this.rng() - 0.5) * 14;

    const startX = side === 'attacker' ? FORT_POS.x + 42 + jitterX : MAIN_BASE_POS.x - 42 + jitterX;
    const startY =
      side === 'attacker'
        ? FORT_POS.y + (lane === 'north' ? -36 : lane === 'south' ? 36 : 0) + jitterY
        : this.isMutualAttack
          ? MAIN_BASE_POS.y + (lane === 'north' ? -36 : lane === 'south' ? 36 : 0) + jitterY
          : lane === 'north'
            ? 200 + jitterY
            : lane === 'south'
              ? 480 + jitterY
              : 340 + jitterY;

    const unit: SimUnit = {
      id: this.nextUnitId++,
      side,
      unitId,
      lane,
      level,
      x: startX,
      y: startY,
      vx: 0,
      vy: 0,
      hp: stats.hp,
      maxHp: stats.hp,
      damage: stats.damage,
      range: cfg.range,
      speed: cfg.speed,
      attackCooldown: cfg.attackCooldown,
      cooldownTimer: 0.15,
      isFlying: cfg.isFlying,
      structureMultiplier: cfg.structureMultiplier,
      forestPenalty: cfg.forestPenalty,
      waypointIndex: 0,
      hitFlash: 0,
      recoil: 0,
      facing: side === 'attacker' ? 0 : Math.PI,
      inForest: false,
      shieldHp: 0,
      shieldTimer: 0,
      overdriveTimer: 0,
      stunTimer: 0,
    };

    this.units.push(unit);

    if (options?.record !== false && !this.isReplay) {
      if (this.events.length < 398) {
        this.events.push({
          t: Number(this.elapsed.toFixed(2)),
          type: 'spawn',
          side,
          unitId,
          lane,
          level,
        });
      }
    }

    if (this.audioEnabled) {
      tacticalAudio.playSpawn(side === this.config.playerRole);
    }
    this.emitParticles(startX, startY, cfg.accentColor, 7, 45);
    return true;
  }

  public setSideOrder(
    side: 'attacker' | 'defender',
    order: UnitCommandMode,
    options?: { record?: boolean }
  ) {
    if (this.winner) return;
    if (side === 'attacker') {
      this.attackerOrder = order;
    } else {
      this.defenderOrder = order;
    }

    // Recompute closest forward waypoint when resuming attack from fort/retreat
    if (order === 'attack' && (side === 'attacker' || this.isMutualAttack)) {
      for (const u of this.units) {
        if (u.side !== side || u.isFlying) continue;
        const wps = this.getSideWaypoints(side, u.lane);
        let nextIdx = wps.findIndex((wp) =>
          side === 'attacker' ? wp.x > u.x + 14 : wp.x < u.x - 14
        );
        if (nextIdx === -1) nextIdx = wps.length - 1;
        u.waypointIndex = nextIdx;
      }
    }

    const label =
      order === 'hold' ? 'HOLD FORT' : order === 'retreat' ? 'RETREAT' : 'ASSAULT';
    const color =
      order === 'hold' ? '#F59E0B' : order === 'retreat' ? '#34D399' : '#38BDF8';
    const anchor = side === 'attacker' ? FORT_POS : MAIN_BASE_POS;
    this.floatingTexts.push({
      x: anchor.x,
      y: anchor.y - 45,
      text: label,
      color,
      life: 1.0,
    });
    this.emitShockwave(anchor.x, anchor.y, 95, color, 0.55);

    if (options?.record !== false && !this.isReplay && this.events.length < 398) {
      this.events.push({
        t: Number(this.elapsed.toFixed(2)),
        type: 'order',
        side,
        unitId: 'vanguard',
        lane: 'center',
        level: 1,
        order,
      });
    }
  }

  public triggerUnitAbility(
    side: 'attacker' | 'defender',
    unitId: UnitTypeId,
    options?: { record?: boolean }
  ): boolean {
    if (this.winner) return false;
    const cooldowns =
      side === 'attacker' ? this.attackerAbilityCooldowns : this.defenderAbilityCooldowns;
    if ((cooldowns[unitId] || 0) > 0) return false;

    const casters = this.units.filter(
      (u) => u.side === side && u.unitId === unitId && u.hp > 0
    );
    if (casters.length === 0) return false;

    const cfg = UNIT_CATALOG[unitId];
    cooldowns[unitId] = cfg.ability.cooldownSec;

    if (unitId === 'vanguard') {
      for (const u of casters) {
        u.overdriveTimer = 5.0;
        this.emitParticles(u.x, u.y, '#38BDF8', 10, 65);
        this.emitShockwave(u.x, u.y, 48, '#38BDF8', 0.4);
      }
      const lead = casters[0];
      this.floatingTexts.push({
        x: lead.x,
        y: lead.y - 24,
        text: 'OVERDRIVE!',
        color: '#38BDF8',
        life: 0.9,
      });
    } else if (unitId === 'aegis') {
      for (const u of casters) {
        u.shieldHp = Math.min(260, u.shieldHp + 180);
        u.shieldTimer = 5.0;
        u.hp = Math.min(u.maxHp, u.hp + 120);
        this.emitShockwave(u.x, u.y, 65, '#F59E0B', 0.55);
        this.emitParticles(u.x, u.y, '#F59E0B', 10, 50);
      }
      const lead = casters[0];
      this.floatingTexts.push({
        x: lead.x,
        y: lead.y - 28,
        text: 'AEGIS DOME!',
        color: '#F59E0B',
        life: 0.95,
      });
    } else if (unitId === 'spectre') {
      for (const u of casters) {
        const extRange = u.range * 1.45;
        let bestUnit: SimUnit | null = null;
        let bestHp = -1;
        for (const other of this.units) {
          if (other.side === side || other.hp <= 0) continue;
          if (dist(u.x, u.y, other.x, other.y) <= extRange && other.hp > bestHp) {
            bestHp = other.hp;
            bestUnit = other;
          }
        }

        if (bestUnit) {
          const dmg = Math.round(u.damage * 2.2);
          u.facing = Math.atan2(bestUnit.y - u.y, bestUnit.x - u.x);
          u.recoil = 1;
          this.projectiles.push({
            x: u.x,
            y: u.y,
            startX: u.x,
            startY: u.y,
            tx: bestUnit.x,
            ty: bestUnit.y,
            progress: 0,
            speed: 18,
            color: '#93C5FD',
            heavy: true,
          });
          this.applyDamageToUnit(bestUnit, dmg);
          this.floatingTexts.push({
            x: bestUnit.x,
            y: bestUnit.y - 28,
            text: `RAIL -${dmg}`,
            color: '#60A5FA',
            life: 0.9,
          });
        } else if (this.isMutualAttack || side === 'attacker') {
          const targetStruct = this.structures.find(
            (s) =>
              !s.destroyed &&
              s.side !== side &&
              dist(u.x, u.y, s.x, s.y) - s.radius <= extRange
          );
          if (targetStruct) {
            const dmg = Math.round(u.damage * 2.0);
            u.facing = Math.atan2(targetStruct.y - u.y, targetStruct.x - u.x);
            this.projectiles.push({
              x: u.x,
              y: u.y,
              startX: u.x,
              startY: u.y,
              tx: targetStruct.x,
              ty: targetStruct.y,
              progress: 0,
              speed: 18,
              color: '#93C5FD',
              heavy: true,
            });
            this.damageStructure(targetStruct, dmg);
          }
        }
        this.emitParticles(u.x, u.y, '#60A5FA', 8, 55);
      }
      if (this.audioEnabled) tacticalAudio.playLaser(true);
    } else if (unitId === 'pyroclast') {
      for (const u of casters) {
        const extRange = u.range * 1.4;
        let impactX = u.x + (side === 'attacker' ? 110 : -110);
        let impactY = u.y;
        const canHitStructs = this.isMutualAttack || side === 'attacker';
        const nearStruct = canHitStructs
          ? this.structures.find(
              (s) => !s.destroyed && s.side !== side && dist(u.x, u.y, s.x, s.y) <= extRange + s.radius
            )
          : undefined;
        const nearEnemy = this.units.find(
          (e) => e.side !== side && e.hp > 0 && dist(u.x, u.y, e.x, e.y) <= extRange
        );
        if (nearStruct) {
          impactX = nearStruct.x;
          impactY = nearStruct.y;
        } else if (nearEnemy) {
          impactX = nearEnemy.x;
          impactY = nearEnemy.y;
        }

        this.projectiles.push({
          x: u.x,
          y: u.y,
          startX: u.x,
          startY: u.y,
          tx: impactX,
          ty: impactY,
          progress: 0,
          speed: 7.5,
          color: '#FB923C',
          heavy: true,
        });
        this.emitShockwave(impactX, impactY, 95, '#FB923C', 0.55);
        this.emitParticles(impactX, impactY, '#FB923C', 18, 120);

        for (const e of this.units) {
          if (e.side !== side && e.hp > 0 && dist(impactX, impactY, e.x, e.y) <= 95) {
            this.applyDamageToUnit(e, Math.round(u.damage * 1.45));
          }
        }
        if (canHitStructs) {
          for (const s of this.structures) {
            if (!s.destroyed && s.side !== side && dist(impactX, impactY, s.x, s.y) <= 95 + s.radius) {
              this.damageStructure(s, Math.round(u.damage * 2.6));
            }
          }
        }
      }
      if (this.audioEnabled) tacticalAudio.playExplosion(false);
    } else if (unitId === 'valkyrie') {
      for (const u of casters) {
        const pulseRadius = 175;
        this.emitShockwave(u.x, u.y, pulseRadius, '#2DD4BF', 0.6);
        this.emitParticles(u.x, u.y, '#2DD4BF', 16, 110);
        for (const e of this.units) {
          if (e.side !== side && e.hp > 0 && dist(u.x, u.y, e.x, e.y) <= pulseRadius) {
            e.stunTimer = 2.8;
            this.applyDamageToUnit(e, 45);
          }
        }
        if (this.isMutualAttack || side === 'attacker') {
          for (const s of this.structures) {
            if (!s.destroyed && s.side !== side && dist(u.x, u.y, s.x, s.y) <= pulseRadius + s.radius) {
              s.stunTimer = 2.8;
              this.floatingTexts.push({
                x: s.x,
                y: s.y - 26,
                text: 'EMP STUN',
                color: '#2DD4BF',
                life: 0.9,
              });
            }
          }
        }
      }
      if (this.audioEnabled) tacticalAudio.playLaser(true);
    } else if (unitId === 'titan') {
      const lead = casters.reduce((best, cur) =>
        side === 'attacker' ? (cur.x > best.x ? cur : best) : cur.x < best.x ? cur : best
      );
      let targetX = lead.x + (side === 'attacker' ? 190 : -190);
      let targetY = lead.y;
      const canHitStructs = this.isMutualAttack || side === 'attacker';

      if (canHitStructs) {
        const prioStruct = this.structures.find(
          (s) => !s.destroyed && s.side !== side && dist(lead.x, lead.y, s.x, s.y) <= 290
        );
        if (prioStruct) {
          targetX = prioStruct.x;
          targetY = prioStruct.y;
        } else {
          const prioEnemy = this.units.find(
            (e) => e.side !== side && e.hp > 0 && dist(lead.x, lead.y, e.x, e.y) <= 290
          );
          if (prioEnemy) {
            targetX = prioEnemy.x;
            targetY = prioEnemy.y;
          }
        }
      } else {
        const prioEnemy = this.units.find(
          (e) => e.side !== side && e.hp > 0 && dist(lead.x, lead.y, e.x, e.y) <= 290
        );
        if (prioEnemy) {
          targetX = prioEnemy.x;
          targetY = prioEnemy.y;
        }
      }

      const blastRadius = 115;
      this.shakeIntensity = Math.max(this.shakeIntensity, 10);
      this.hitstopTimer = 0.05;
      this.emitShockwave(targetX, targetY, blastRadius, '#FBBF24', 0.7);
      this.emitParticles(targetX, targetY, '#FBBF24', 28, 160);
      this.emitParticles(targetX, targetY, '#EF4444', 18, 120);
      this.floatingTexts.push({
        x: targetX,
        y: targetY - 34,
        text: 'ORBITAL STRIKE!',
        color: '#FBBF24',
        life: 1.0,
      });

      for (const e of this.units) {
        if (e.side !== side && e.hp > 0 && dist(targetX, targetY, e.x, e.y) <= blastRadius) {
          this.applyDamageToUnit(e, 220);
        }
      }
      if (canHitStructs) {
        for (const s of this.structures) {
          if (!s.destroyed && s.side !== side && dist(targetX, targetY, s.x, s.y) <= blastRadius + s.radius) {
            this.damageStructure(s, 260);
          }
        }
      }
      if (this.audioEnabled) tacticalAudio.playExplosion(true);
    }

    if (options?.record !== false && !this.isReplay && this.events.length < 398) {
      this.events.push({
        t: Number(this.elapsed.toFixed(2)),
        type: 'ability',
        side,
        unitId,
        lane: 'center',
        level: 1,
      });
    }
    return true;
  }

  public step(rawDt: number) {
    if (this.winner) return;
    const dt = Math.min(rawDt, 0.05);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.updateVfx(dt * 0.35);
      return;
    }

    this.elapsed += dt;

    // 10-minute siege victory rule
    if (this.elapsed >= MATCH_DURATION_SEC) {
      this.elapsed = MATCH_DURATION_SEC;
      const defBase = this.structures.find((s) => s.id === 'defender_main_base');
      const attBase = this.structures.find((s) => s.id === 'attacker_main_base');
      if (this.isMutualAttack) {
        const attPct = attBase && !attBase.destroyed ? attBase.hp / Math.max(1, attBase.maxHp) : 0;
        const defPct = defBase && !defBase.destroyed ? defBase.hp / Math.max(1, defBase.maxHp) : 0;
        this.winner = attPct > defPct ? 'attacker' : 'defender';
      } else {
        this.winner = defBase && !defBase.destroyed && defBase.hp > 0 ? 'defender' : 'attacker';
      }
      if (this.audioEnabled) {
        tacticalAudio.playResult(this.winner === this.config.playerRole);
      }
      return;
    }

    // Regenerate energy
    const defenderRegenMult = this.config.botPreset
      ? this.config.botPreset.energyRegenMultiplier
      : 1.0;
    this.attackerEnergy = Math.min(MAX_ENERGY, this.attackerEnergy + BASE_ENERGY_REGEN * dt);
    this.defenderEnergy = Math.min(
      MAX_ENERGY,
      this.defenderEnergy + BASE_ENERGY_REGEN * defenderRegenMult * dt
    );

    // Tick unit ability cooldowns
    (Object.keys(this.attackerAbilityCooldowns) as UnitTypeId[]).forEach((uid) => {
      if (this.attackerAbilityCooldowns[uid] > 0) {
        this.attackerAbilityCooldowns[uid] = Math.max(
          0,
          this.attackerAbilityCooldowns[uid] - dt
        );
      }
      if (this.defenderAbilityCooldowns[uid] > 0) {
        this.defenderAbilityCooldowns[uid] = Math.max(
          0,
          this.defenderAbilityCooldowns[uid] - dt
        );
      }
    });

    // Replay event consumption OR AI Defender logic
    if (this.isReplay) {
      while (
        this.replayCursor < this.replaySourceEvents.length &&
        this.replaySourceEvents[this.replayCursor].t <= this.elapsed
      ) {
        const ev = this.replaySourceEvents[this.replayCursor++];
        if (ev.type === 'order' && ev.order) {
          this.setSideOrder(ev.side, ev.order, { record: false });
        } else if (ev.type === 'ability') {
          this.triggerUnitAbility(ev.side, ev.unitId, { record: false });
        } else {
          this.spawnUnit(ev.side, ev.unitId, ev.lane, {
            skipEnergy: true,
            record: false,
            levelOverride: ev.level,
          });
        }
      }
    } else if (this.config.mode === 'bot' || this.config.isAsyncRaid) {
      this.runDefenderAI(dt);
    }

    // Update Structures (Turrets + Bases fire at nearby opposing units)
    this.updateStructures(dt);

    // Update Units
    this.updateUnits(dt);

    // Update Visual Effects
    this.updateVfx(dt);

    // Check Citadel Destruction
    const defBase = this.structures.find((s) => s.id === 'defender_main_base');
    if (!defBase || defBase.destroyed || defBase.hp <= 0) {
      this.winner = 'attacker';
      if (this.audioEnabled) {
        tacticalAudio.playResult(this.config.playerRole === 'attacker');
      }
      return;
    }

    if (this.isMutualAttack) {
      const attBase = this.structures.find((s) => s.id === 'attacker_main_base');
      if (!attBase || attBase.destroyed || attBase.hp <= 0) {
        this.winner = 'defender';
        if (this.audioEnabled) {
          tacticalAudio.playResult(this.config.playerRole === 'defender');
        }
      }
    }
  }

  private runDefenderAI(dt: number) {
    this.botSpawnTimer -= dt;
    if (this.botSpawnTimer > 0) return;

    // Inspect attacker pressure per lane
    const lanePressure: Record<LaneId, number> = { north: 0, center: 0, south: 0 };
    for (const u of this.units) {
      if (u.side === 'attacker') {
        lanePressure[u.lane] += 1 + u.x / 600;
      }
    }

    let targetLane: LaneId = 'center';
    if (lanePressure.north >= lanePressure.center && lanePressure.north >= lanePressure.south) {
      targetLane = 'north';
    } else if (lanePressure.south >= lanePressure.center && lanePressure.south >= lanePressure.north) {
      targetLane = 'south';
    } else if (lanePressure.north === 0 && lanePressure.center === 0 && lanePressure.south === 0) {
      const lanes: LaneId[] = ['north', 'center', 'south'];
      targetLane = lanes[Math.floor(this.rng() * lanes.length)];
    }

    const roll = this.rng();
    let unitToSpawn: UnitTypeId = 'vanguard';
    if (this.defenderEnergy >= 5 && roll > 0.72) {
      unitToSpawn = 'valkyrie';
    } else if (this.defenderEnergy >= 4 && roll > 0.42) {
      unitToSpawn = 'aegis';
    } else if (this.defenderEnergy >= 3 && roll > 0.18) {
      unitToSpawn = 'spectre';
    }

    if (this.canSpawn('defender', unitToSpawn)) {
      this.spawnUnit('defender', unitToSpawn, targetLane);
      this.botSpawnTimer = 2.4 + this.rng() * 2.2;
    } else {
      this.botSpawnTimer = 0.8;
    }
  }

  private updateStructures(dt: number) {
    for (const s of this.structures) {
      if (s.destroyed) continue;
      if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - dt * 5);
      if (s.recoil > 0) s.recoil = Math.max(0, s.recoil - dt * 6);
      if (s.stunTimer > 0) {
        s.stunTimer = Math.max(0, s.stunTimer - dt);
        continue;
      }
      if (s.damage <= 0) continue;

      s.cooldownTimer -= dt;
      if (s.cooldownTimer > 0) continue;

      let bestTarget: SimUnit | null = null;
      let bestDist = Infinity;
      for (const u of this.units) {
        if (u.side === s.side || u.hp <= 0) continue;
        const d = dist(s.x, s.y, u.x, u.y);
        if (d <= s.range && d < bestDist) {
          bestDist = d;
          bestTarget = u;
        }
      }

      if (bestTarget) {
        s.cooldownTimer = s.attackCooldown;
        s.aimAngle = Math.atan2(bestTarget.y - s.y, bestTarget.x - s.x);
        s.recoil = 1;
        const color =
          s.defenseType === 'plasma_cannon'
            ? '#F59E0B'
            : s.side === 'attacker'
              ? '#38BDF8'
              : s.kind === 'main_base'
                ? '#EF4444'
                : '#FB7185';
        this.projectiles.push({
          x: s.x,
          y: s.y,
          startX: s.x,
          startY: s.y,
          tx: bestTarget.x,
          ty: bestTarget.y,
          progress: 0,
          speed: s.defenseType === 'plasma_cannon' ? 4.5 : 8.5,
          color,
          heavy: s.defenseType === 'plasma_cannon',
        });

        this.applyDamageToUnit(bestTarget, s.damage);
        if (this.audioEnabled) {
          tacticalAudio.playLaser(s.defenseType === 'plasma_cannon');
        }
      }
    }
  }

  private updateUnits(dt: number) {
    for (const u of this.units) {
      if (u.hp <= 0) continue;
      if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt * 6);
      if (u.recoil > 0) u.recoil = Math.max(0, u.recoil - dt * 7);
      if (u.shieldTimer > 0) {
        u.shieldTimer = Math.max(0, u.shieldTimer - dt);
        if (u.shieldTimer <= 0) u.shieldHp = 0;
      }
      if (u.overdriveTimer > 0) u.overdriveTimer = Math.max(0, u.overdriveTimer - dt);
      if (u.stunTimer > 0) {
        u.stunTimer = Math.max(0, u.stunTimer - dt);
        u.vx = 0;
        u.vy = 0;
        continue;
      }
      if (u.cooldownTimer > 0) {
        const rateMult = u.overdriveTimer > 0 ? 1.45 : 1.0;
        u.cooldownTimer -= dt * rateMult;
      }

      // Check forest terrain modifier
      u.inForest =
        !u.isFlying &&
        FORESTS.some(
          (f) => u.x >= f.x && u.x <= f.x + f.w && u.y >= f.y && u.y <= f.y + f.h
        );

      const sideOrder = u.side === 'attacker' ? this.attackerOrder : this.defenderOrder;
      const fortStagingX =
        u.side === 'attacker' ? FORT_POS.x + 56 : MAIN_BASE_POS.x - 56;
      const fortStagingY =
        (u.side === 'attacker' ? FORT_POS.y : MAIN_BASE_POS.y) +
        (u.lane === 'north' ? -38 : u.lane === 'south' ? 38 : 0);

      // Acquire target unit
      let targetUnit: SimUnit | null = null;
      let targetUnitDist = Infinity;
      for (const other of this.units) {
        if (other.side === u.side || other.hp <= 0) continue;
        const d = dist(u.x, u.y, other.x, other.y);
        if (d < targetUnitDist && d <= Math.max(u.range + 45, 165)) {
          targetUnitDist = d;
          targetUnit = other;
        }
      }

      // Acquire target opposing structure
      let targetStruct: SimStructure | null = null;
      let targetStructDist = Infinity;
      const canAttackStructures = this.isMutualAttack || u.side === 'attacker';
      if (canAttackStructures) {
        for (const s of this.structures) {
          if (s.destroyed || s.side === u.side) continue;
          const d = dist(u.x, u.y, s.x, s.y) - s.radius;
          const sameLaneBlocker = s.isBlocker && (s.lane === u.lane || s.lane === 'all');
          const isAhead = u.side === 'attacker' ? s.x > u.x - 10 : s.x < u.x + 10;
          if (
            (d <= u.range || (sameLaneBlocker && d <= u.range + 45 && isAhead)) &&
            d < targetStructDist
          ) {
            targetStructDist = d;
            targetStruct = s;
          }
        }
      }

      const canHitUnit = targetUnit !== null && targetUnitDist <= u.range;
      const canHitStruct = targetStruct !== null && targetStructDist <= u.range;

      // Retreating units disengage immediately and withdraw to Fort perimeter for field repair
      if (sideOrder === 'retreat') {
        const dx = fortStagingX - u.x;
        const dy = fortStagingY - u.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > 14) {
          const speedMult = (u.inForest ? 1 - u.forestPenalty : 1) * 1.28;
          const stepDist = u.speed * speedMult * dt;
          u.vx = (dx / d) * u.speed * speedMult;
          u.vy = (dy / d) * u.speed * speedMult;
          u.x += (dx / d) * Math.min(stepDist, d);
          u.y += (dy / d) * Math.min(stepDist, d);
          u.facing = Math.atan2(dy, dx);
        } else {
          u.vx = 0;
          u.vy = 0;
          u.facing = u.side === 'attacker' ? 0 : Math.PI;
          if (u.hp < u.maxHp) {
            u.hp = Math.min(u.maxHp, u.hp + 6 * dt);
          }
          if (canHitUnit && targetUnit && u.cooldownTimer <= 0) {
            this.fireUnitAtUnit(u, targetUnit);
          }
        }
        continue;
      }

      // Holding units stay inside their Fort staging area and defend against nearby threats
      if (sideOrder === 'hold') {
        if (canHitUnit && targetUnit) {
          if (u.cooldownTimer <= 0) this.fireUnitAtUnit(u, targetUnit);
          u.vx = 0;
          u.vy = 0;
          continue;
        }
        const dx = fortStagingX - u.x;
        const dy = fortStagingY - u.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > 16) {
          const speedMult = u.inForest ? 1 - u.forestPenalty : 1;
          const stepDist = u.speed * speedMult * dt;
          u.vx = (dx / d) * u.speed * speedMult;
          u.vy = (dy / d) * u.speed * speedMult;
          u.x += (dx / d) * Math.min(stepDist, d);
          u.y += (dy / d) * Math.min(stepDist, d);
          u.facing = Math.atan2(dy, dx);
        } else {
          u.vx = 0;
          u.vy = 0;
          u.facing = u.side === 'attacker' ? 0 : Math.PI;
          if (u.hp < u.maxHp) {
            u.hp = Math.min(u.maxHp, u.hp + 4 * dt);
          }
        }
        continue;
      }

      // Check if blocked by a lane obstacle directly ahead (ground units only)
      const blockingObstacle =
        canAttackStructures && !u.isFlying
          ? this.structures.find(
              (s) =>
                !s.destroyed &&
                s.side !== u.side &&
                s.isBlocker &&
                (s.lane === u.lane || s.lane === 'all') &&
                (u.side === 'attacker' ? s.x > u.x - 8 : s.x < u.x + 8) &&
                dist(u.x, u.y, s.x, s.y) <= s.radius + Math.max(24, u.range * 0.75)
            )
          : undefined;

      if (blockingObstacle && u.cooldownTimer <= 0) {
        this.fireUnitAtStructure(u, blockingObstacle);
        continue;
      }

      if (canHitUnit && targetUnit) {
        if (u.cooldownTimer <= 0) {
          this.fireUnitAtUnit(u, targetUnit);
        }
        u.vx = 0;
        u.vy = 0;
        continue;
      }

      if (canHitStruct && targetStruct) {
        if (u.cooldownTimer <= 0) {
          this.fireUnitAtStructure(u, targetStruct);
        }
        u.vx = 0;
        u.vy = 0;
        continue;
      }

      // Movement
      let destX = u.x;
      let destY = u.y;

      if (u.side === 'attacker' || this.isMutualAttack) {
        if (u.isFlying) {
          const enemyBase = u.side === 'attacker' ? MAIN_BASE_POS : FORT_POS;
          destX = enemyBase.x;
          destY = enemyBase.y;
        } else {
          const waypoints = this.getSideWaypoints(u.side, u.lane);
          const wp = waypoints[Math.min(u.waypointIndex, waypoints.length - 1)];
          destX = wp.x;
          destY = wp.y;
          if (dist(u.x, u.y, wp.x, wp.y) < 18 && u.waypointIndex < waypoints.length - 1) {
            u.waypointIndex++;
          }
        }
      } else {
        // One-sided Bot/Async Defender patrols and intercepts attackers in defender territory
        let intercept: SimUnit | null = null;
        let interceptDist = Infinity;
        for (const enemy of this.units) {
          if (enemy.side !== 'attacker' || enemy.hp <= 0) continue;
          if (enemy.x < 575) continue;
          const d = dist(u.x, u.y, enemy.x, enemy.y);
          if (d < interceptDist && (enemy.lane === u.lane || enemy.x > 800)) {
            interceptDist = d;
            intercept = enemy;
          }
        }

        if (intercept) {
          destX = Math.max(595, intercept.x);
          destY = intercept.y;
        } else {
          destX = u.lane === 'north' ? 660 : u.lane === 'south' ? 660 : 655;
          destY = u.lane === 'north' ? 136 : u.lane === 'south' ? 544 : 340;
        }
      }

      if (blockingObstacle) {
        if (u.cooldownTimer <= 0) {
          this.fireUnitAtStructure(u, blockingObstacle);
        }
        continue;
      }

      const dx = destX - u.x;
      const dy = destY - u.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 4) {
        const overdriveMult = u.overdriveTimer > 0 ? 1.55 : 1.0;
        const speedMult = (u.inForest ? 1 - u.forestPenalty : 1) * overdriveMult;
        const stepDist = u.speed * speedMult * dt;
        u.vx = (dx / d) * u.speed * speedMult;
        u.vy = (dy / d) * u.speed * speedMult;
        u.x += (dx / d) * Math.min(stepDist, d);
        u.y += (dy / d) * Math.min(stepDist, d);
        u.facing = Math.atan2(dy, dx);
      }
    }

    // Remove dead units & tally kills/losses
    const survivors: SimUnit[] = [];
    for (const u of this.units) {
      if (u.hp <= 0) {
        this.emitParticles(u.x, u.y, UNIT_CATALOG[u.unitId].accentColor, 14, 90);
        if (this.audioEnabled) tacticalAudio.playExplosion(false);
        if (u.side === this.config.playerRole) {
          this.unitsLost++;
        } else {
          this.kills++;
        }
      } else {
        survivors.push(u);
      }
    }
    this.units = survivors;
  }

  private fireUnitAtUnit(attacker: SimUnit, target: SimUnit) {
    attacker.cooldownTimer = attacker.attackCooldown;
    attacker.recoil = 1;
    attacker.facing = Math.atan2(target.y - attacker.y, target.x - attacker.x);

    const color = attacker.side === 'attacker' ? '#38BDF8' : '#F87171';
    this.projectiles.push({
      x: attacker.x,
      y: attacker.y,
      startX: attacker.x,
      startY: attacker.y,
      tx: target.x,
      ty: target.y,
      progress: 0,
      speed: attacker.unitId === 'spectre' ? 14 : 9,
      color,
      heavy: attacker.unitId === 'titan' || attacker.unitId === 'spectre',
    });

    // Forest cover grants 15% evasion
    if (target.inForest && this.rng() < 0.15) {
      this.floatingTexts.push({
        x: target.x,
        y: target.y - 18,
        text: 'COVER',
        color: '#94A3B8',
        life: 0.65,
      });
      return;
    }

    this.applyDamageToUnit(target, attacker.damage);
    if (this.audioEnabled) {
      tacticalAudio.playLaser(attacker.unitId === 'titan');
    }
  }

  private fireUnitAtStructure(attacker: SimUnit, target: SimStructure) {
    attacker.cooldownTimer = attacker.attackCooldown;
    attacker.recoil = 1;
    attacker.facing = Math.atan2(target.y - attacker.y, target.x - attacker.x);

    const dmg = Math.round(attacker.damage * attacker.structureMultiplier);
    this.projectiles.push({
      x: attacker.x,
      y: attacker.y,
      startX: attacker.x,
      startY: attacker.y,
      tx: target.x,
      ty: target.y,
      progress: 0,
      speed: 8.5,
      color:
        attacker.unitId === 'pyroclast'
          ? '#FB923C'
          : attacker.side === 'attacker'
            ? '#38BDF8'
            : '#F87171',
      heavy: attacker.unitId === 'pyroclast' || attacker.unitId === 'titan',
    });

    this.damageStructure(target, dmg);
  }

  private damageStructure(target: SimStructure, dmg: number) {
    if (target.destroyed) return;
    target.hp = Math.max(0, target.hp - dmg);
    target.hitFlash = 1;
    this.emitParticles(target.x, target.y, '#F59E0B', 6, 55);
    this.floatingTexts.push({
      x: target.x + (this.rng() - 0.5) * 16,
      y: target.y - target.radius - 6,
      text: `-${dmg}`,
      color: '#F8FAFC',
      life: 0.75,
    });

    if (target.hp <= 0 && !target.destroyed) {
      target.destroyed = true;
      if (target.side !== this.config.playerRole) {
        this.structuresDestroyed++;
        this.kills++;
      }
      this.hitstopTimer = target.kind === 'main_base' ? 0.075 : 0.045;
      this.shakeIntensity = target.kind === 'main_base' ? 14 : 7;
      this.emitShockwave(target.x, target.y, target.kind === 'main_base' ? 140 : 85, '#F59E0B', 0.65);
      this.emitParticles(target.x, target.y, '#F59E0B', 28, 150);
      this.emitParticles(target.x, target.y, '#EF4444', 18, 110);
      if (this.audioEnabled) {
        tacticalAudio.playExplosion(true);
      }
    }
  }

  private applyDamageToUnit(target: SimUnit, dmg: number) {
    let remaining = dmg;
    if (target.shieldHp > 0) {
      const absorbed = Math.min(target.shieldHp, remaining);
      target.shieldHp -= absorbed;
      remaining -= absorbed;
      this.emitParticles(target.x, target.y, '#F59E0B', 3, 35);
      if (remaining <= 0) {
        this.floatingTexts.push({
          x: target.x + (this.rng() - 0.5) * 10,
          y: target.y - 16,
          text: 'BLOCKED',
          color: '#FBBF24',
          life: 0.5,
        });
        return;
      }
    }

    target.hp = Math.max(0, target.hp - remaining);
    target.hitFlash = 1;
    this.emitParticles(target.x, target.y, '#F8FAFC', 4, 40);
    this.floatingTexts.push({
      x: target.x + (this.rng() - 0.5) * 10,
      y: target.y - 16,
      text: `-${remaining}`,
      color: target.side === 'defender' ? '#FBBF24' : '#FCA5A5',
      life: 0.6,
    });
  }

  private emitShockwave(x: number, y: number, maxRadius: number, color: string, maxLife: number) {
    if (this.shockwaves.length > 24) this.shockwaves.shift();
    this.shockwaves.push({
      x,
      y,
      maxRadius,
      life: maxLife,
      maxLife,
      color,
    });
  }

  private emitParticles(x: number, y: number, color: string, count: number, maxSpeed: number) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 260) this.particles.shift();
      const angle = this.rng() * Math.PI * 2;
      const spd = (0.25 + this.rng() * 0.75) * maxSpeed;
      const life = 0.25 + this.rng() * 0.35;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life,
        maxLife: life,
        size: 1.8 + this.rng() * 3.2,
        color,
      });
    }
  }

  private updateVfx(dt: number) {
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 22);

    this.projectiles = this.projectiles.filter((p) => {
      p.progress += p.speed * dt;
      p.x = p.startX + (p.tx - p.startX) * Math.min(1, p.progress);
      p.y = p.startY + (p.ty - p.startY) * Math.min(1, p.progress);
      return p.progress < 1;
    });

    this.particles = this.particles.filter((pt) => {
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      return pt.life > 0;
    });

    this.shockwaves = this.shockwaves.filter((sw) => {
      sw.life -= dt;
      return sw.life > 0;
    });

    this.floatingTexts = this.floatingTexts.filter((ft) => {
      ft.life -= dt;
      ft.y -= 26 * dt;
      return ft.life > 0;
    });
  }

  public static createReplayAtTime(
    config: ActiveBattleConfig,
    events: ReplayEvent[],
    targetTimeSec: number
  ): BattleEngine {
    const engine = new BattleEngine(config, {
      isReplay: true,
      replayEvents: events,
      silent: true,
    });
    const fixedStep = 1 / 30;
    const steps = Math.floor(targetTimeSec / fixedStep);
    for (let i = 0; i < steps; i++) {
      if (engine.winner) break;
      engine.step(fixedStep);
    }
    engine.audioEnabled = true;
    return engine;
  }
}
