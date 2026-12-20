import {
  CORE,
  ENEMIES,
  SPELL_BLOODMOON,
  SPELL_VEIL,
  TOWERS,
  getCivicPerks,
  getTowerLevelDefFromState,
  isAuraEnemy,
  isBonusVulnerable,
} from '../data/balance';
import type {
  EnemyState,
  EnemyType,
  GameState,
  ProjectileKind,
  ProjectileState,
  TowerBranch,
  TowerLevelDef,
  TowerState,
  TowerType,
} from '../types';
import { getMapLanes, sampleLane, type Lane, type LaneSample } from './pathing';
import { mistSlowFor } from './spellScaling';
import { spawnEnemyAt } from './enemySpawn';

/* ------------------------------------------------------------------ */
/* Deterministic RNG (crit rolls etc.)                                 */
/* ------------------------------------------------------------------ */

const rngState = new WeakMap<GameState, number>();

/** Deterministic per-state RNG (mulberry32-style). Never call for non-combat randomness. */
function nextRandom(state: GameState): number {
  let s = rngState.get(state);
  if (s === undefined) s = 0x13579bdf;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  rngState.set(state, s);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Roll a critical hit against `chance` (0..1). Chance 0 never consumes RNG; chance >= 1 always crits. */
export function rollCrit(state: GameState, chance: number): boolean {
  if (chance <= 0) return false;
  if (chance >= 1) return true;
  return nextRandom(state) < chance;
}

/** True while the Umbral Veil global buff is active (range / crit / aura & disable immunity). */
export function isVeilActive(state: Pick<GameState, 'clock' | 'veilUntil'>): boolean {
  return state.clock < state.veilUntil;
}

/** Effective tower range multiplier: meta range × Umbral Veil range bonus. */
export function towerRangeMul(state: GameState): number {
  return (1 + state.meta.towerRange) * (isVeilActive(state) ? 1 + SPELL_VEIL.rangeBonus : 1);
}

function critChanceFor(state: GameState, def: Pick<TowerLevelDef, 'critChance'>): number {
  const veilBonus = isVeilActive(state) ? SPELL_VEIL.critBonus : 0;
  return Math.max(0, (def.critChance ?? 0) + state.meta.critChance + veilBonus);
}

function critMultFor(state: GameState, def: Pick<TowerLevelDef, 'critMult'>): number {
  return Math.max(def.critMult ?? 0, state.meta.critMult);
}

/** Seraph "Daybreak" enrage: triggers once when HP falls to/below the threshold while alive. */
function checkEnrage(state: GameState, enemy: EnemyState): void {
  if (enemy.dead || enemy.enraged) return;
  const def = ENEMIES[enemy.type];
  if (def.enrageThreshold === undefined) return;
  if (enemy.hp > def.enrageThreshold * enemy.maxHp) return;
  enemy.enraged = true;
  enemy.speed *= def.enrageSpeedMul ?? 1;
  state.events.push({ type: 'enrage', enemyType: enemy.type, x: enemy.x, z: enemy.z });
}

/** Pick another living boss (if any) when the currently referenced boss dies/leaks. */
function handoverBossId(state: GameState, deadId: number): void {
  if (state.bossId !== deadId) return;
  let next: EnemyState | null = null;
  for (const e of state.enemies) {
    if (e.dead || e.id === deadId) continue;
    if (!ENEMIES[e.type].boss) continue;
    if (!next || e.id < next.id) next = e;
  }
  state.bossId = next ? next.id : null;
}

/* ------------------------------------------------------------------ */
/* Public helpers                                                      */
/* ------------------------------------------------------------------ */

export interface DamageOptions {
  armorPiercing?: boolean;
  bonusVsArmored?: number;
  dot?: boolean;
  sourceTowerId?: string | null;
  /**
   * Scales the armor subtraction & minimum-damage floor. Continuous beams pass
   * `dt` so armor behaves as "armor per second" instead of being subtracted in
   * full from every 1/60s damage tick.
   */
  armorScale?: number;
}

/** @deprecated Prefer `isBonusVulnerable` from balance; kept for backwards compatibility. */
export function isArmoredOrDisruptor(enemy: Pick<EnemyState, 'type'>): boolean {
  return isBonusVulnerable(enemy.type);
}

/**
 * Apply one packet of damage to an enemy, honouring effective armor (silver
 * armor - shred - meta pierce + cleric ward), armor piercing, obelisk damage
 * amplification, paladin absorb shields and death handling.
 */
export function applyDamage(
  state: GameState,
  enemy: EnemyState,
  raw: number,
  opts: DamageOptions = {},
): number {
  if (enemy.dead) return 0;
  const now = state.clock;
  let amount = raw;
  if (opts.bonusVsArmored && isBonusVulnerable(enemy.type)) {
    amount *= 1 + opts.bonusVsArmored;
  }
  if (!opts.armorPiercing && !opts.dot) {
    const shred = enemy.armorShredUntil > now ? enemy.armorShred : 0;
    const ward = enemy.warded ? ENEMIES.cleric.wardArmor ?? 6 : 0;
    const effArmor = Math.max(0, enemy.armor - shred - state.meta.armorPierce + ward);
    const armorScale = opts.armorScale ?? 1;
    amount = Math.max(CORE.minDamageAfterArmor * armorScale, amount - effArmor * armorScale);
  }
  // Cursed enemies take amplified damage from every source (direct & DoT).
  if (enemy.cursedUntil > now) {
    amount *= 1 + enemy.curseAmp;
  }
  if (amount <= 0) return 0;

  // Absorb shields (Templar Paladin) soak damage before HP.
  let remaining = amount;
  let absorbed = 0;
  if (enemy.shield > 0) {
    absorbed = Math.min(enemy.shield, remaining);
    enemy.shield -= absorbed;
    enemy.shieldAbsorbed += absorbed;
    remaining -= absorbed;
    if (enemy.shield <= 0) {
      enemy.shield = 0;
      state.events.push({ type: 'shieldBreak', x: enemy.x, z: enemy.z });
    }
  }
  enemy.lastDamagedAt = now;

  const hpBefore = enemy.hp;
  if (remaining > 0) enemy.hp -= remaining;
  const hpLoss = Math.min(Math.max(0, hpBefore), remaining);
  state.stats.damageDealt += hpLoss + absorbed;
  if (!opts.dot) {
    enemy.hitFlash = CORE.hitFlashDuration;
  }
  if (enemy.hp <= 0) {
    killEnemy(state, enemy, opts.sourceTowerId ?? null, false);
  } else {
    checkEnrage(state, enemy);
  }
  return amount;
}

/** Crimson Swoop execution: instantly slay a low-HP enemy + bonus Blood. */
export function executeEnemy(state: GameState, enemy: EnemyState, sourceTowerId: string | null = null): void {
  if (enemy.dead) return;
  killEnemy(state, enemy, sourceTowerId, true);
}

/**
 * Percentage-based ally heals (Zealot death burst, Crusader rally) heal bosses
 * and minibosses for at most 1% of their max HP — otherwise a single summoned
 * Zealot dying beside the Seraph would restore huge chunks of its health bar.
 */
const PERCENT_HEAL_BOSS_CAP = 0.01;

function percentAllyHeal(target: EnemyState, healPct: number): number {
  const tdef = ENEMIES[target.type];
  const isSpecial = tdef.boss === true || tdef.miniboss === true;
  const pct = isSpecial ? Math.min(healPct, PERCENT_HEAL_BOSS_CAP) : healPct;
  return target.maxHp * Math.max(0, pct);
}

function zealotBurst(state: GameState, source: EnemyState): void {
  const def = ENEMIES.zealot;
  const now = state.clock;
  const radius = def.deathRadius ?? 2.8;
  const healPct = def.deathHealPct ?? 0.08;
  const haste = def.deathHaste ?? 0.3;
  const hasteDur = def.deathHasteDuration ?? 2.0;
  const r2 = radius * radius;
  for (const e of state.enemies) {
    if (e.dead || e === source) continue;
    const dx = e.x - source.x;
    const dz = e.z - source.z;
    if (dx * dx + dz * dz > r2) continue;
    if (e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + percentAllyHeal(e, healPct));
    const activeHaste = e.hasteUntil > now ? e.hasteMult : 0;
    e.hasteMult = Math.max(activeHaste, haste);
    e.hasteUntil = Math.max(e.hasteUntil, now + hasteDur);
  }
  state.events.push({ type: 'enemyHaste', x: source.x, z: source.z, radius });
}

function killEnemy(state: GameState, enemy: EnemyState, sourceTowerId: string | null, executed: boolean): void {
  if (enemy.dead) return;
  enemy.dead = true;
  enemy.hp = 0;
  enemy.shield = 0;
  const now = state.clock;
  const perks = getCivicPerks(state.buildings);
  const meta = state.meta;
  const tithe = enemy.titheUntil > now;
  const moon = state.bloodMoonUntil > now;
  const killMul =
    (1 + perks.killBloodBonus + meta.killBlood) *
    (tithe ? 1.4 : 1) *
    (moon ? 1 + SPELL_BLOODMOON.killBloodBonus : 1);
  let blood = Math.floor(enemy.bloodReward * killMul);
  if (executed) {
    blood += 5; // +5 bonus Blood per execution (spell event reports the +5)
    state.stats.executions += 1;
  }
  state.blood += blood;
  state.stats.bloodEarned += blood;
  state.stats.kills += 1;
  if (sourceTowerId) {
    const tower = state.towers.find((t) => t.id === sourceTowerId);
    if (tower) tower.kills += 1;
  }
  if (enemy.variant === 'elite') state.stats.elitesKilled += 1;
  const def = ENEMIES[enemy.type];
  const events = state.events;
  if (executed) {
    events.push({ type: 'execute', x: enemy.x, z: enemy.z, bonus: 5 });
  }
  events.push({
    type: 'enemyDied',
    enemyType: enemy.type,
    x: enemy.x,
    z: enemy.z,
    blood,
    titheBonus: tithe,
    byTowerId: sourceTowerId,
    variant: enemy.variant,
  });
  if (def.boss) {
    handoverBossId(state, enemy.id);
    state.stats.bossesKilled += 1;
    events.push({ type: 'bossDeath', enemyType: enemy.type, x: enemy.x, z: enemy.z });
  }
  if (tithe) {
    events.push({ type: 'bloodOrb', x: enemy.x, z: enemy.z });
  }
  if (enemy.type === 'zealot') {
    zealotBurst(state, enemy);
  }
}

/* ------------------------------------------------------------------ */
/* Targeting                                                           */
/* ------------------------------------------------------------------ */

function compareTargets(mode: TowerState['targeting'], a: EnemyState, b: EnemyState): number {
  switch (mode) {
    case 'strongest':
      return b.hp - a.hp || b.t - a.t;
    case 'weakest':
      return a.hp - b.hp || b.t - a.t;
    case 'disruptor': {
      const ra = isAuraEnemy(a.type) ? 1 : 0;
      const rb = isAuraEnemy(b.type) ? 1 : 0;
      return rb - ra || b.t - a.t;
    }
    case 'first':
    default:
      return b.t - a.t;
  }
}

/** Enemies within (meta + veil scaled) tower range sorted by the tower's targeting priority. */
export function pickTargets(
  state: GameState,
  tower: Pick<TowerState, 'x' | 'z' | 'targeting'>,
  def: Pick<TowerLevelDef, 'range'>,
  maxCount: number,
): EnemyState[] {
  const range = def.range * towerRangeMul(state);
  const r2 = range * range;
  const list: EnemyState[] = [];
  for (const e of state.enemies) {
    if (e.dead) continue;
    const dx = e.x - tower.x;
    const dz = e.z - tower.z;
    if (dx * dx + dz * dz <= r2) list.push(e);
  }
  list.sort((a, b) => compareTargets(tower.targeting, a, b));
  return maxCount > 0 ? list.slice(0, maxCount) : list;
}

/* ------------------------------------------------------------------ */
/* Small geometry / status helpers                                     */
/* ------------------------------------------------------------------ */

function distToSegmentSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz;
  let t = len2 > 1e-9 ? ((px - ax) * abx + (pz - az) * abz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

function pointSegDistSq(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = len2 > 1e-9 ? ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  return dx * dx + dy * dy + dz * dz;
}

function applyBurn(e: EnemyState, dps: number | undefined, duration: number | undefined, now: number): void {
  if (!dps || !duration) return;
  if (e.burnUntil > now) e.burnDps = Math.max(e.burnDps, dps);
  else e.burnDps = dps;
  e.burnUntil = now + duration;
}

function applyTarSlow(e: EnemyState, amount: number, duration: number, now: number): void {
  const cur = e.slowTarUntil > now ? e.slowTarAmount : 0;
  e.slowTarAmount = Math.max(cur, amount);
  e.slowTarUntil = Math.max(e.slowTarUntil, now + duration);
}

function moveEnemyAlongLane(state: GameState, e: EnemyState, newDist: number): void {
  const lanes = getMapLanes(state.map);
  const lane = lanes[e.laneIndex] ?? lanes[0];
  e.dist = Math.max(0, Math.min(lane.length, newDist));
  const s = sampleLane(lane, e.dist);
  e.x = s.x;
  e.z = s.z;
  e.dirX = s.dirX;
  e.dirZ = s.dirZ;
  e.laneLength = lane.length;
  e.t = e.dist / lane.length;
}

/* ------------------------------------------------------------------ */
/* Projectiles                                                         */
/* ------------------------------------------------------------------ */

interface HomingInit {
  kind: ProjectileKind;
  towerId: string;
  towerType: TowerType;
  x: number;
  y: number;
  z: number;
  targetId: number;
  speed: number;
  damage: number;
  armorPiercing: boolean;
  bonusVsArmored: number;
  bleedDps: number;
  bleedDuration: number;
  colorKind: ProjectileState['colorKind'];
}

function spawnHomingProjectile(state: GameState, init: HomingInit): ProjectileState {
  const enemy = state.enemies.find((e) => e.id === init.targetId && !e.dead);
  let vx = 0;
  let vy = 0;
  let vz = 0;
  if (enemy) {
    const dx = enemy.x - init.x;
    const dy = 0.72 - init.y;
    const dz = enemy.z - init.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    vx = (dx / len) * init.speed;
    vy = (dy / len) * init.speed;
    vz = (dz / len) * init.speed;
  }
  const proj: ProjectileState = {
    id: state.nextProjectileId++,
    kind: init.kind,
    x: init.x,
    y: init.y,
    z: init.z,
    vx,
    vy,
    vz,
    targetId: init.targetId,
    damage: init.damage,
    armorPiercing: init.armorPiercing,
    bonusVsArmored: init.bonusVsArmored,
    bleedDps: init.bleedDps,
    bleedDuration: init.bleedDuration,
    towerId: init.towerId,
    towerType: init.towerType,
    fromX: 0,
    fromY: 0,
    fromZ: 0,
    toX: 0,
    toY: 0,
    toZ: 0,
    elapsed: 0,
    flightTime: 0,
    arcHeight: 0,
    splashRadius: 0,
    branch: null,
    colorKind: init.colorKind,
    pierceLeft: 0,
    rootDuration: 0,
    pullBack: 0,
    crit: false,
  };
  state.projectiles.push(proj);
  return proj;
}

function spawnCauldronLob(
  state: GameState,
  tower: TowerState,
  def: TowerLevelDef,
  target: EnemyState,
): void {
  const flightTime = def.flightTime ?? 0.55;
  // Lead the target slightly along its current heading & slow factor.
  const lead = flightTime * 0.72;
  const targetSpeed = target.speed * (1 - Math.min(CORE.maxSlow, target.slowFactor));
  const tx = target.x + target.dirX * targetSpeed * lead;
  const tz = target.z + target.dirZ * targetSpeed * lead;
  const branch: TowerBranch | null = tower.level === 3 ? tower.branch : null;
  const proj: ProjectileState = {
    id: state.nextProjectileId++,
    kind: 'cauldron_glob',
    x: tower.x,
    y: 1.62,
    z: tower.z,
    vx: 0,
    vy: 0,
    vz: 0,
    targetId: -1,
    damage: def.damage * (1 + state.meta.towerDamage),
    armorPiercing: false,
    bonusVsArmored: 0,
    bleedDps: 0,
    bleedDuration: 0,
    towerId: tower.id,
    towerType: 'cauldron',
    fromX: tower.x,
    fromY: 1.62,
    fromZ: tower.z,
    toX: tx,
    toY: 0.35,
    toZ: tz,
    elapsed: 0,
    flightTime,
    arcHeight: 2.25,
    splashRadius: def.splashRadius ?? 1.8,
    branch,
    colorKind: branch === 'A' ? 'miasma' : branch === 'B' ? 'tar' : 'cauldron',
    pierceLeft: 0,
    rootDuration: 0,
    pullBack: 0,
    crit: false,
  };
  state.projectiles.push(proj);
  state.events.push({ type: 'cauldronLob', x: tower.x, z: tower.z });
  tower.shotsFired += 1;
}

/* ---- Ballista sniper bolts --------------------------------------- */

interface BurstEntry {
  towerId: string;
  remaining: number;
  timer: number;
  interval: number;
}

/** Per-state pending Repeater Ballista burst volleys (module-level, no state bloat). */
const pendingBursts = new WeakMap<GameState, BurstEntry[]>();

/** Drop any queued Repeater bolts (called at wave boundaries / cleanup). */
export function clearPendingBursts(state: GameState): void {
  pendingBursts.delete(state);
}

function aimBallistaAt(state: GameState, proj: ProjectileState, target: EnemyState, speed: number): void {
  const lanes = getMapLanes(state.map);
  const lane = lanes[target.laneIndex] ?? lanes[0];
  const dx0 = target.x - proj.x;
  const dy0 = 0.72 - proj.y;
  const dz0 = target.z - proj.z;
  const dist = Math.hypot(dx0, dy0, dz0);
  const flight = dist / Math.max(1, speed);
  const now = state.clock;
  const slow = Math.min(CORE.maxSlow, Math.max(0, target.slowFactor));
  const hasted = target.hasteUntil > now ? 1 + target.hasteMult : 1;
  const rooted = !target.rootImmune && target.rootUntil > now;
  const tSpeed = rooted ? 0 : target.speed * hasted * (1 - slow);
  const futureDist = Math.min(lane.length, Math.max(0, target.dist + tSpeed * flight));
  const aim = sampleLane(lane, futureDist);
  let dx = aim.x - proj.x;
  let dy = 0.72 - proj.y;
  let dz = aim.z - proj.z;
  let len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) {
    dx = dx0;
    dy = dy0;
    dz = dz0;
    len = Math.hypot(dx, dy, dz) || 1;
  }
  proj.vx = (dx / len) * speed;
  proj.vy = (dy / len) * speed;
  proj.vz = (dz / len) * speed;
  proj.toX = aim.x;
  proj.toY = 0.72;
  proj.toZ = aim.z;
}

function fireBallistaBolt(
  state: GameState,
  tower: TowerState,
  def: TowerLevelDef,
  target: EnemyState,
  burst: boolean,
): void {
  const meta = state.meta;
  const speed = def.projectileSpeed ?? 30;
  const crit = rollCrit(state, critChanceFor(state, def));
  const mult = critMultFor(state, def);
  const damage = def.damage * (1 + meta.towerDamage) * (crit ? mult : 1);
  const x = tower.x;
  const y = 1.85;
  const z = tower.z;
  const proj: ProjectileState = {
    id: state.nextProjectileId++,
    kind: burst ? 'repeater_bolt' : 'ballista_bolt',
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    targetId: target.id,
    damage,
    armorPiercing: def.armorPiercing ?? false,
    bonusVsArmored: def.bonusVsArmored ?? 0,
    bleedDps: 0,
    bleedDuration: 0,
    towerId: tower.id,
    towerType: 'ballista',
    fromX: x,
    fromY: y,
    fromZ: z,
    toX: target.x,
    toY: 0.72,
    toZ: target.z,
    elapsed: 0,
    flightTime: 0,
    arcHeight: 0,
    splashRadius: 0,
    branch: tower.level === 3 ? tower.branch : null,
    colorKind: burst ? 'repeater' : 'ballista',
    pierceLeft: Math.max(0, (def.pierceCount ?? 1) - 1),
    rootDuration: def.rootDuration ?? 0,
    pullBack: def.pullBack ?? 0,
    crit,
  };
  aimBallistaAt(state, proj, target, speed);
  state.projectiles.push(proj);
  tower.shotsFired += 1;
}

function fireBallistaVolley(state: GameState, tower: TowerState, def: TowerLevelDef): boolean {
  const primary = pickTargets(state, tower, def, 1)[0];
  if (!primary) return false;
  const burstCount = Math.max(1, Math.floor(def.burstCount ?? 1));
  const burst = burstCount > 1;
  fireBallistaBolt(state, tower, def, primary, burst);
  state.events.push({
    type: 'ballistaShot',
    x: tower.x,
    z: tower.z,
    heavy: tower.level === 3 && tower.branch === 'A',
    repeater: burst,
  });
  if (burst) {
    let list = pendingBursts.get(state);
    if (!list) {
      list = [];
      pendingBursts.set(state, list);
    }
    const idx = list.findIndex((b) => b.towerId === tower.id);
    if (idx >= 0) list.splice(idx, 1);
    const interval = def.burstInterval ?? 0.12;
    list.push({ towerId: tower.id, remaining: burstCount - 1, timer: interval, interval });
  }
  return true;
}

function processPendingBursts(state: GameState, dt: number): void {
  const list = pendingBursts.get(state);
  if (!list || list.length === 0) return;
  const now = state.clock;
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    const tower = state.towers.find((t) => t.id === entry.towerId);
    if (!tower || tower.type !== 'ballista') continue;
    if (now < tower.disabledUntil) {
      // Disabled towers cannot loose bolts; hold the burst until they recover.
      list[w++] = entry;
      continue;
    }
    entry.timer -= dt;
    let guard = 0;
    while (entry.timer <= 0 && entry.remaining > 0 && guard++ < 8) {
      entry.timer += Math.max(0.01, entry.interval);
      entry.remaining -= 1;
      const def = getTowerLevelDefFromState(tower);
      const target = pickTargets(state, tower, def, 1)[0];
      if (target) fireBallistaBolt(state, tower, def, target, true);
    }
    if (entry.remaining > 0) list[w++] = entry;
  }
  list.length = w;
}

/** Enemies already skewered by an in-flight sniper bolt (never hit the same target twice). */
const boltHitSets = new WeakMap<ProjectileState, Set<number>>();

function findNextAlongRay(
  state: GameState,
  fromX: number,
  fromZ: number,
  dirX: number,
  dirZ: number,
  excludeId: number,
  rayHalfWidth: number,
  maxAhead: number,
  excludeIds?: Set<number>,
): EnemyState | null {
  let best: EnemyState | null = null;
  let bestAlong = Infinity;
  for (const e of state.enemies) {
    if (e.dead || e.id === excludeId || excludeIds?.has(e.id)) continue;
    const rx = e.x - fromX;
    const rz = e.z - fromZ;
    const along = rx * dirX + rz * dirZ;
    if (along <= 0.02 || along > maxAhead) continue;
    const perp = Math.abs(rx * dirZ - rz * dirX);
    if (perp > rayHalfWidth) continue;
    if (along < bestAlong - 1e-9) {
      bestAlong = along;
      best = e;
    }
  }
  return best;
}

function updateBallistaProjectile(state: GameState, p: ProjectileState, dt: number): boolean {
  p.elapsed += dt;
  if (p.elapsed > 4) return false;
  const now = state.clock;
  const speed = Math.hypot(p.vx, p.vy, p.vz) || 30;
  let dirX = p.vx;
  let dirZ = p.vz;
  let dl = Math.hypot(dirX, dirZ);
  if (dl < 1e-6) {
    dirX = 0;
    dirZ = 1;
    dl = 1;
  }
  dirX /= dl;
  dirZ /= dl;

  let hitSet = boltHitSets.get(p);
  if (!hitSet) {
    hitSet = new Set<number>();
    boltHitSets.set(p, hitSet);
  }

  let target = state.enemies.find((e) => e.id === p.targetId && !e.dead) ?? null;
  if (!target) {
    // Primary died mid-flight: skewer the next living enemy ahead on the forward ray if any.
    const next = findNextAlongRay(state, p.x, p.z, dirX, dirZ, -1, 1.5, 14, hitSet);
    if (!next) return false;
    p.targetId = next.id;
    target = next;
    aimBallistaAt(state, p, next, speed);
  }

  const ox = p.x;
  const oy = p.y;
  const oz = p.z;
  const nx = p.x + p.vx * dt;
  const ny = p.y + p.vy * dt;
  const nz = p.z + p.vz * dt;
  p.x = nx;
  p.y = ny;
  p.z = nz;

  const tx = target.x;
  const ty = 0.72;
  const tz = target.z;
  let hit = pointSegDistSq(tx, ty, tz, ox, oy, oz, nx, ny, nz) <= 0.6 * 0.6;
  if (!hit) {
    // Guard against fast targets that slip just behind the bolt tip in one tick.
    const rx = tx - nx;
    const rz = tz - nz;
    const along = rx * dirX + rz * dirZ;
    const horiz = Math.hypot(rx, rz);
    if (along < 0 && along > -0.6 && horiz < 0.6) hit = true;
  }
  if (!hit) return true;

  // Impact!
  hitSet.add(target.id);
  applyDamage(state, target, p.damage, {
    armorPiercing: p.armorPiercing,
    bonusVsArmored: p.bonusVsArmored,
    sourceTowerId: p.towerId,
  });
  if (!target.dead && !target.rootImmune) {
    if (p.rootDuration > 0) target.rootUntil = Math.max(target.rootUntil, now + p.rootDuration);
    if (p.pullBack > 0) moveEnemyAlongLane(state, target, target.dist - p.pullBack);
  }

  if (p.pierceLeft > 0) {
    const hl = Math.hypot(p.vx, p.vz) || 1;
    const next = findNextAlongRay(state, p.x, p.z, p.vx / hl, p.vz / hl, target.id, 1.5, 14, hitSet);
    if (next) {
      p.pierceLeft -= 1;
      p.targetId = next.id;
      aimBallistaAt(state, p, next, speed);
      return true;
    }
  }
  return false;
}

function impactCauldron(state: GameState, proj: ProjectileState): void {
  const events = state.events;
  const now = state.clock;
  const tower = state.towers.find((t) => t.id === proj.towerId) ?? null;
  const def = tower ? getTowerLevelDefFromState(tower) : null;
  const cx = proj.toX;
  const cz = proj.toZ;
  const r2 = proj.splashRadius * proj.splashRadius;

  for (const e of state.enemies) {
    if (e.dead) continue;
    const dx = e.x - cx;
    const dz = e.z - cz;
    if (dx * dx + dz * dz <= r2) {
      applyDamage(state, e, proj.damage, { armorPiercing: false, sourceTowerId: proj.towerId });
    }
  }

  if (proj.branch === 'A' && def?.poolRadius && def.poolDuration && def.poolDps) {
    state.zones.push({
      id: state.nextProjectileId++,
      kind: 'miasma',
      x: cx,
      z: cz,
      radius: def.poolRadius,
      remaining: def.poolDuration,
      duration: def.poolDuration,
      dps: def.poolDps,
    });
  }

  if (proj.branch === 'B' && def) {
    const slowAmt = def.slowAmount ?? 0.45;
    const slowDur = def.slowDuration ?? 3.0;
    const snareDur = def.snareDuration ?? 0.45;
    const snareR = def.snareRadius ?? 1.2;
    const sr2 = snareR * snareR;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const dx = e.x - cx;
      const dz = e.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= r2) {
        applyTarSlow(e, slowAmt, slowDur, now);
        if (d2 <= sr2 && !e.rootImmune) {
          e.rootUntil = Math.max(e.rootUntil, now + snareDur);
        }
      }
    }
  }

  events.push({
    type: 'cauldronImpact',
    x: cx,
    z: cz,
    radius: proj.splashRadius,
    branch: proj.branch,
    colorKind: proj.colorKind,
  });
}

function updateProjectiles(state: GameState, dt: number): void {
  const now = state.clock;
  const projs = state.projectiles;
  let writeIdx = 0;

  for (let i = 0; i < projs.length; i++) {
    const p = projs[i];
    let keep = true;

    if (p.kind === 'cauldron_glob') {
      p.elapsed += dt;
      const f = Math.min(1, p.elapsed / Math.max(0.01, p.flightTime));
      p.x = p.fromX + (p.toX - p.fromX) * f;
      p.z = p.fromZ + (p.toZ - p.fromZ) * f;
      p.y = p.fromY + (p.toY - p.fromY) * f + Math.sin(Math.PI * f) * p.arcHeight;
      if (f >= 1) {
        impactCauldron(state, p);
        keep = false;
      }
    } else if (p.kind === 'ballista_bolt' || p.kind === 'repeater_bolt') {
      keep = updateBallistaProjectile(state, p, dt);
    } else {
      let target = state.enemies.find((e) => e.id === p.targetId && !e.dead);
      if (!target) {
        if (p.kind === 'bat') {
          // Bats reacquire the nearest living target within a short leash.
          let best: EnemyState | null = null;
          let bestD = 3.4 * 3.4;
          for (const e of state.enemies) {
            if (e.dead) continue;
            const dx = e.x - p.x;
            const dz = e.z - p.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestD) {
              bestD = d2;
              best = e;
            }
          }
          if (best) {
            target = best;
            p.targetId = best.id;
          }
        }
        if (!target) keep = false;
      }
      if (keep && target) {
        const tx = target.x;
        const ty = 0.72;
        const tz = target.z;
        const dx = tx - p.x;
        const dy = ty - p.y;
        const dz = tz - p.z;
        const dist = Math.hypot(dx, dy, dz);
        const step = p.vx !== 0 || p.vy !== 0 || p.vz !== 0 ? Math.hypot(p.vx, p.vy, p.vz) : 18;
        const speed = step || 18;
        if (dist <= speed * dt + 0.24) {
          // Impact!
          applyDamage(state, target, p.damage, {
            armorPiercing: p.armorPiercing,
            bonusVsArmored: p.bonusVsArmored,
            sourceTowerId: p.towerId,
          });
          if (p.kind === 'bat' && !target.dead && p.bleedDps > 0) {
            const cur = target.bleedUntil > now ? target.bleedDps : 0;
            target.bleedDps = Math.max(cur, p.bleedDps);
            target.bleedUntil = now + p.bleedDuration;
          }
          keep = false;
        } else {
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;
          p.vx = nx * speed;
          p.vy = ny * speed;
          p.vz = nz * speed;
          p.x += nx * speed * dt;
          p.y += ny * speed * dt;
          p.z += nz * speed * dt;
        }
      }
    }

    if (keep) {
      projs[writeIdx++] = p;
    }
  }
  projs.length = writeIdx;
}

/* ------------------------------------------------------------------ */
/* Tower firing                                                        */
/* ------------------------------------------------------------------ */

/** Turn off every active beam (victory / defeat cleanup) so VFX/SFX can stop cleanly. */
export function extinguishAllBeams(state: GameState): void {
  for (const t of state.towers) {
    if (t.beamActive) {
      state.events.push({ type: 'beamEnd', towerId: t.id });
      t.beamActive = false;
    }
    t.aimActive = false;
    t.beamHeat = 0;
    t.beamTargetIds = [];
  }
  clearPendingBursts(state);
}

function beamOff(state: GameState, tower: TowerState): void {
  if (tower.beamActive) state.events.push({ type: 'beamEnd', towerId: tower.id });
  tower.beamActive = false;
  tower.aimActive = false;
  tower.beamHeat = 0;
  tower.beamTargetIds = [];
}

function towerSpeedMult(state: GameState, tower: TowerState, auraSlow: number): number {
  let m = 1 + state.meta.towerFireRate;
  if (tower.beaconBoosted) m *= 1 + (TOWERS.obelisk.levels.branchB.level.beaconAttackSpeed ?? 0.25);
  if (state.bloodMoonUntil > state.clock) m *= 1 + SPELL_BLOODMOON.towerHaste;
  if (auraSlow > 0) m *= Math.max(0.05, 1 - auraSlow);
  return m;
}

/* ---- Beam: Crimson Ray / Eclipse Ray / Prism of Ruin ------------- */

function updateBeamTower(
  state: GameState,
  tower: TowerState,
  def: TowerLevelDef,
  speedMult: number,
  dt: number,
): void {
  const now = state.clock;
  const meta = state.meta;
  const range = def.range * towerRangeMul(state);
  const multi = def.multiTargets ?? 1;
  const prevPrimaryId = tower.beamTargetIds.length > 0 ? tower.beamTargetIds[0] : -1;

  let targets: EnemyState[] = [];
  if (multi > 1) {
    targets = pickTargets(state, tower, def, multi);
  } else {
    let primary: EnemyState | null = null;
    if (prevPrimaryId >= 0) {
      const prev = state.enemies.find((e) => e.id === prevPrimaryId && !e.dead);
      if (prev) {
        const dx = prev.x - tower.x;
        const dz = prev.z - tower.z;
        if (dx * dx + dz * dz <= range * range) primary = prev;
      }
    }
    if (!primary) primary = pickTargets(state, tower, def, 1)[0] ?? null;
    if (primary) targets = [primary];
  }
  if (targets.length === 0) {
    beamOff(state, tower);
    return;
  }

  const primary = targets[0];
  if (!tower.beamActive) {
    state.events.push({
      type: 'beamStart',
      towerId: tower.id,
      x: tower.x,
      z: tower.z,
      branch: tower.level === 3 ? tower.branch : null,
      targets: targets.length,
    });
    tower.shotsFired += 1;
  }
  tower.beamActive = true;
  tower.aimActive = true;
  tower.aimX = primary.x;
  tower.aimZ = primary.z;
  const rampPerSec = def.rampPerSec ?? 0;
  const rampMax = def.rampMax ?? 0;
  tower.beamHeat = Math.min(rampMax, tower.beamHeat + rampPerSec * dt * speedMult);
  tower.beamTargetIds = targets.map((e) => e.id);

  const tickDmg = def.damage * (1 + meta.towerDamage) * (1 + tower.beamHeat) * speedMult * dt;
  const armorPiercing = def.armorPiercing ?? false;

  if (multi > 1) {
    // Prism of Ruin: each strand rolls its own crit every tick.
    const chance = critChanceFor(state, def);
    const mult = critMultFor(state, def);
    for (const e of targets) {
      if (e.dead) continue;
      let dmg = tickDmg;
      if (rollCrit(state, chance)) dmg *= mult;
      applyDamage(state, e, dmg, { armorPiercing, sourceTowerId: tower.id, armorScale: dt });
    }
    return;
  }

  const pierce = (def.pierceCount ?? 1) > 1;
  if (!pierce) {
    if (!primary.dead) applyDamage(state, primary, tickDmg, { armorPiercing, sourceTowerId: tower.id, armorScale: dt });
    return;
  }

  // Eclipse Ray: damage every enemy near the beam segment tower → primary (extended to 1.4× range).
  let ux = primary.x - tower.x;
  let uz = primary.z - tower.z;
  const ul = Math.hypot(ux, uz);
  if (ul < 1e-5) {
    ux = primary.dirX;
    uz = primary.dirZ;
  } else {
    ux /= ul;
    uz /= ul;
  }
  const reach = range * 1.4;
  const ex = tower.x + ux * reach;
  const ez = tower.z + uz * reach;
  const halfWidth = (def.beamWidth ?? 0.26) / 2 + 0.3;
  const hw2 = halfWidth * halfWidth;
  for (const e of state.enemies) {
    if (e.dead) continue;
    if (distToSegmentSq(e.x, e.z, tower.x, tower.z, ex, ez) > hw2) continue;
    applyDamage(state, e, tickDmg, { armorPiercing, sourceTowerId: tower.id, armorScale: dt });
    if (e.dead) continue;
    if (def.armorShredPerSec) {
      if (e.armorShredUntil <= now) e.armorShred = 0;
      e.armorShred = Math.min(12, e.armorShred + def.armorShredPerSec * dt);
      e.armorShredUntil = now + 0.4;
    }
    applyBurn(e, def.burnDps, def.burnDuration, now);
  }
}

/* ---- Tesla: Stormfang Coil ---------------------------------------- */

function fireTesla(state: GameState, tower: TowerState, def: TowerLevelDef): boolean {
  const now = state.clock;
  const meta = state.meta;
  const primary = pickTargets(state, tower, def, 1)[0];
  if (!primary) return false;

  const baseDmg = def.damage * (1 + meta.towerDamage);
  const falloff = def.chainFalloff ?? 0.8;
  const chainCount = def.chainCount ?? 2;
  const chainRadius = def.chainRadius ?? 2.6;
  const chance = critChanceFor(state, def);
  const mult = critMultFor(state, def);
  const stunChance = def.stunChance ?? 0;
  const stunDur = def.stunDuration ?? 0;
  const points: { x: number; y: number; z: number }[] = [{ x: tower.x, y: 1.6, z: tower.z }];
  const hitIds = new Set<number>();
  let current: EnemyState | null = primary;

  for (let j = 0; current && j <= chainCount; j++) {
    const hitEnemy: EnemyState = current;
    hitIds.add(hitEnemy.id);
    points.push({ x: hitEnemy.x, y: 0.75, z: hitEnemy.z });
    const px = hitEnemy.x;
    const pz = hitEnemy.z;
    let dmg = baseDmg * Math.pow(falloff, j);
    if (rollCrit(state, chance)) dmg *= mult;
    const stunRoll = stunChance > 0 && stunDur > 0 ? nextRandom(state) : 1;
    applyDamage(state, hitEnemy, dmg, { armorPiercing: def.armorPiercing ?? false, sourceTowerId: tower.id });
    if (!hitEnemy.dead) {
      if (stunRoll < stunChance && !hitEnemy.rootImmune) {
        hitEnemy.rootUntil = Math.max(hitEnemy.rootUntil, now + stunDur);
      }
      if (def.bleedDps && def.bleedDuration) {
        const cur = hitEnemy.bleedUntil > now ? hitEnemy.bleedDps : 0;
        hitEnemy.bleedDps = Math.max(cur, def.bleedDps);
        hitEnemy.bleedUntil = now + def.bleedDuration;
      }
    }
    // Next jump: nearest un-hit living enemy within chainRadius of the last hit.
    let next: EnemyState | null = null;
    let bestD = chainRadius * chainRadius;
    for (const e of state.enemies) {
      if (e.dead || hitIds.has(e.id)) continue;
      const dx = e.x - px;
      const dz = e.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD || (d2 === bestD && next !== null && e.id < next.id)) {
        bestD = d2;
        next = e;
      }
    }
    current = next;
  }

  state.events.push({
    type: 'teslaZap',
    x: tower.x,
    z: tower.z,
    points,
    heavy: tower.level === 3 && tower.branch === 'A',
  });
  tower.shotsFired += 1;
  return true;
}

/* ---- Furnace: Bloodflame Furnace ---------------------------------- */

function furnacePulse(state: GameState, tower: TowerState, def: TowerLevelDef): void {
  const now = state.clock;
  const meta = state.meta;
  const range = def.range * towerRangeMul(state);
  const r2 = range * range;
  const ax = tower.aimX - tower.x;
  const az = tower.aimZ - tower.z;
  const aimLen = Math.hypot(ax, az);
  const coneHalf = (((def.coneAngle ?? 60) * Math.PI) / 180) / 2;
  const cosCone = Math.cos(coneHalf);
  const baseDmg = def.damage * (1 + meta.towerDamage);
  const chance = critChanceFor(state, def);
  const mult = critMultFor(state, def);

  for (const e of state.enemies) {
    if (e.dead) continue;
    const dx = e.x - tower.x;
    const dz = e.z - tower.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > r2) continue;
    if (aimLen >= 1e-5 && d2 >= 1e-8) {
      const cos = (dx * ax + dz * az) / (Math.sqrt(d2) * aimLen);
      if (cos < cosCone - 1e-9) continue;
    }
    let dmg = baseDmg;
    if (rollCrit(state, chance)) dmg *= mult;
    applyDamage(state, e, dmg, { armorPiercing: def.armorPiercing ?? false, sourceTowerId: tower.id });
    if (e.dead) continue;
    applyBurn(e, def.burnDps, def.burnDuration, now);
    if (def.armorShred) {
      const cur = e.armorShredUntil > now ? e.armorShred : 0;
      e.armorShred = Math.max(cur, def.armorShred);
      e.armorShredUntil = now + 3;
    }
    if (def.slowAmount && def.slowDuration) applyTarSlow(e, def.slowAmount, def.slowDuration, now);
  }

  state.events.push({
    type: 'flamePulse',
    towerId: tower.id,
    x: tower.x,
    z: tower.z,
    angle: Math.atan2(tower.aimX - tower.x, tower.aimZ - tower.z),
    branch: tower.level === 3 ? tower.branch : null,
  });
  tower.shotsFired += 1;
}

function updateFurnaceTower(
  state: GameState,
  tower: TowerState,
  def: TowerLevelDef,
  speedMult: number,
  dt: number,
): void {
  const primary = pickTargets(state, tower, def, 1)[0];
  if (!primary) {
    tower.aimActive = false;
    return;
  }
  tower.aimActive = true;
  tower.aimX = primary.x;
  tower.aimZ = primary.z;
  tower.cooldown -= dt * speedMult;
  const rate = Math.max(0.01, def.fireRate);
  let guard = 0;
  while (tower.cooldown <= 0 && guard++ < 64) {
    tower.cooldown += 1 / rate;
    furnacePulse(state, tower, def);
  }
  if (tower.cooldown < 0 && guard >= 1) tower.cooldown = 0;
}

/* ---- Spire & Cauldron --------------------------------------------- */

function fireProjectileTower(state: GameState, tower: TowerState, def: TowerLevelDef): boolean {
  const meta = state.meta;
  const events = state.events;
  const dmgMul = 1 + meta.towerDamage;

  if (tower.type === 'spire') {
    const chance = critChanceFor(state, def);
    const mult = critMultFor(state, def);
    if (tower.level === 3 && tower.branch === 'B') {
      // Bat Roost: 3 homing bats per volley, up to 3 distinct targets.
      const targets = pickTargets(state, tower, def, 3);
      if (targets.length === 0) return false;
      const batCount = def.batCount ?? 3;
      const originY = 2.55;
      for (let i = 0; i < batCount; i++) {
        const target = targets[i % targets.length];
        const spread = (i - (batCount - 1) / 2) * 0.34;
        const crit = rollCrit(state, chance);
        spawnHomingProjectile(state, {
          kind: 'bat',
          towerId: tower.id,
          towerType: 'spire',
          x: tower.x + spread,
          y: originY + (i % 2) * 0.12,
          z: tower.z + (i - 1) * 0.12,
          targetId: target.id,
          speed: def.projectileSpeed ?? 13.5,
          damage: def.damage * dmgMul * (crit ? mult : 1),
          armorPiercing: def.armorPiercing ?? false,
          bonusVsArmored: def.bonusVsArmored ?? 0,
          bleedDps: def.bleedDps ?? CORE.bleedDps,
          bleedDuration: def.bleedDuration ?? CORE.bleedDuration,
          colorKind: 'bat',
        });
      }
      events.push({ type: 'batsVolley', x: tower.x, z: tower.z });
      tower.shotsFired += 1;
      return true;
    }
    const targets = pickTargets(state, tower, def, 1);
    if (targets.length === 0) return false;
    const target = targets[0];
    const impale = tower.level === 3 && tower.branch === 'A';
    const crit = rollCrit(state, chance);
    spawnHomingProjectile(state, {
      kind: impale ? 'impale_lance' : 'spire_bolt',
      towerId: tower.id,
      towerType: 'spire',
      x: tower.x,
      y: impale ? 2.75 : 2.2,
      z: tower.z,
      targetId: target.id,
      speed: def.projectileSpeed ?? 18,
      damage: def.damage * dmgMul * (crit ? mult : 1),
      armorPiercing: def.armorPiercing ?? false,
      bonusVsArmored: def.bonusVsArmored ?? 0,
      bleedDps: 0,
      bleedDuration: 0,
      colorKind: impale ? 'impale' : 'spire',
    });
    events.push({ type: 'spireShot', x: tower.x, z: tower.z, heavy: impale });
    tower.shotsFired += 1;
    return true;
  }

  if (tower.type === 'cauldron') {
    const targets = pickTargets(state, tower, def, 1);
    if (targets.length === 0) return false;
    spawnCauldronLob(state, tower, def, targets[0]);
    return true;
  }

  return false;
}

/* ------------------------------------------------------------------ */
/* Main combat tick                                                    */
/* ------------------------------------------------------------------ */

export function updateCombat(state: GameState, dt: number): void {
  if (state.phase === 'defeat') return;
  const now = state.clock;
  const enemies = state.enemies;
  const towers = state.towers;
  const lanes = getMapLanes(state.map);
  const cues: LaneSample = { x: 0, z: 0, dirX: 0, dirZ: 1 };
  const meta = state.meta;

  /* 1. Tick ground zones and expire finished ones. */
  for (const z of state.zones) z.remaining -= dt;
  if (state.zones.length > 0) {
    let w = 0;
    for (let i = 0; i < state.zones.length; i++) {
      if (state.zones[i].remaining > 0) state.zones[w++] = state.zones[i];
    }
    state.zones.length = w;
  }

  /* 2. Hit flash timers, mist/flock membership (both silence), flock slow & Seraph enrage sync. */
  const mistZoneSet = new Set<EnemyState>();
  const flockSlowMult = new Map<EnemyState, number>();
  for (const e of enemies) {
    if (e.dead) continue;
    if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
    e.inMist = false;
    checkEnrage(state, e);
    if (state.zones.length > 0) {
      for (const z of state.zones) {
        if ((z.kind !== 'mist' && z.kind !== 'flock') || z.remaining <= 0) continue;
        const dx = e.x - z.x;
        const dz = e.z - z.z;
        const rr = z.radius + 0.25; // slight leniency for figures on the fog rim
        if (dx * dx + dz * dz > rr * rr) continue;
        e.inMist = true;
        if (z.kind === 'mist') {
          mistZoneSet.add(e);
        } else {
          // Carrion Flock: silence (via inMist) + multiplicative slow (cap 0.5 per zone).
          const s = Math.min(0.5, Math.max(0, z.slow ?? 0));
          flockSlowMult.set(e, (flockSlowMult.get(e) ?? 1) * (1 - s));
        }
      }
    }
  }

  /* 3. Enemy status flags, cleric wards & non-stacking healing auras. */
  for (const e of enemies) {
    if (e.dead) continue;
    e.silenced = e.inMist;
    e.auraActive = !e.inMist && isAuraEnemy(e.type);
    e.warded = false;
    e.slowResist = 0;
    e.healedByAura = false;
    if (e.hasteUntil <= now) e.hasteMult = 0;
  }
  for (const c of enemies) {
    if (c.dead || c.type !== 'cleric' || !c.auraActive) continue;
    const def = ENEMIES.cleric;
    const r = def.wardRadius ?? def.auraRadius ?? 3.6;
    const r2 = r * r;
    const resist = def.wardSlowResist ?? 0.5;
    for (const e of enemies) {
      if (e.dead) continue;
      const dx = e.x - c.x;
      const dz = e.z - c.z;
      if (dx * dx + dz * dz <= r2) {
        e.warded = true;
        if (resist > e.slowResist) e.slowResist = resist;
      }
    }
  }
  for (const e of enemies) {
    if (e.dead) continue;
    let rate = 0;
    for (const h of enemies) {
      if (h.dead || !h.auraActive) continue;
      const hdef = ENEMIES[h.type];
      const heal = hdef.auraHealPerSec ?? 0;
      if (heal <= 0 || heal <= rate) continue;
      const r = hdef.auraRadius ?? 0;
      if (r <= 0) continue;
      const dx = e.x - h.x;
      const dz = e.z - h.z;
      if (dx * dx + dz * dz <= r * r) rate = heal;
    }
    if (rate > 0) {
      e.healedByAura = true;
      if (e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + rate * dt);
    }
  }

  /* 4. Tower aura flags: Coven Beacon boosts & immunizes, Umbral Veil protects, hostile auras slow. */
  const rangeMul = towerRangeMul(state);
  const veilActive = isVeilActive(state);
  const towerAuraSlow = new Map<TowerState, number>();
  for (const t of towers) {
    t.auraSlowed = false;
    t.beaconBoosted = false;
    t.beaconProtected = false;
  }
  const beacons: TowerState[] = [];
  for (const t of towers) {
    if (t.type === 'obelisk' && t.level === 3 && t.branch === 'B') beacons.push(t);
  }
  const beaconRange = TOWERS.obelisk.levels.branchB.level.range * rangeMul;
  const beaconRange2 = beaconRange * beaconRange;
  for (const t of towers) {
    for (const b of beacons) {
      const dx = t.x - b.x;
      const dz = t.z - b.z;
      if (dx * dx + dz * dz <= beaconRange2) {
        t.beaconBoosted = true;
        t.beaconProtected = true;
        break;
      }
    }
    if (!t.beaconProtected && !veilActive) {
      let slow = 0;
      for (const h of enemies) {
        if (h.dead || !h.auraActive) continue;
        const hdef = ENEMIES[h.type];
        const r = hdef.auraRadius ?? (h.type === 'witch_hunter' ? CORE.witchHunterAuraRadius : 0);
        let s = hdef.auraSlow ?? (h.type === 'witch_hunter' ? CORE.witchHunterAttackSlow : 0);
        if (h.enraged && hdef.enrageAuraSlowBonus) s += hdef.enrageAuraSlowBonus;
        if (s <= slow || r <= 0) continue;
        const dx = t.x - h.x;
        const dz = t.z - h.z;
        if (dx * dx + dz * dz <= r * r) slow = s;
      }
      if (slow > 0) {
        t.auraSlowed = true;
        towerAuraSlow.set(t, Math.min(0.95, slow));
      }
    }
  }

  /* 5. Obelisk curses (continuous aura, refreshed each tick). */
  const obelisks: { tower: TowerState; range: number; amp: number; slow: number; tithe: boolean }[] = [];
  for (const t of towers) {
    if (t.type !== 'obelisk') continue;
    const def = getTowerLevelDefFromState(t);
    obelisks.push({
      tower: t,
      range: def.range * rangeMul,
      amp: def.damageAmp ?? 0,
      slow: def.slowPct ?? 0,
      tithe: (def.titheBonus ?? 0) > 0,
    });
  }
  if (obelisks.length > 0) {
    for (const e of enemies) {
      if (e.dead) continue;
      let bestAmp = 0;
      let bestSlow = 0;
      let tithe = false;
      let touched = false;
      for (const o of obelisks) {
        const dx = e.x - o.tower.x;
        const dz = e.z - o.tower.z;
        if (dx * dx + dz * dz <= o.range * o.range) {
          touched = true;
          if (o.amp > bestAmp) bestAmp = o.amp;
          if (o.slow > bestSlow) bestSlow = o.slow;
          if (o.tithe) tithe = true;
        }
      }
      if (touched) {
        e.cursedUntil = now + 0.14;
        e.curseAmp = bestAmp;
        e.curseSlow = bestSlow;
        if (tithe) e.titheUntil = now + 0.14;
      }
    }
  }

  /* 6. DoTs: Boiling Miasma & Carrion Flock pools, Bleed & Burn (armor-ignoring, curse-amplified). */
  for (const z of state.zones) {
    if (z.remaining <= 0) continue;
    if (z.kind !== 'miasma' && z.kind !== 'flock') continue;
    if (z.dps <= 0) continue;
    const rr = z.kind === 'flock' ? z.radius + 0.25 : z.radius;
    const r2 = rr * rr;
    for (const e of enemies) {
      if (e.dead) continue;
      const dx = e.x - z.x;
      const dz = e.z - z.z;
      if (dx * dx + dz * dz <= r2) {
        applyDamage(state, e, z.dps * dt, { dot: true, armorPiercing: true });
      }
    }
  }
  for (const e of enemies) {
    if (e.dead) continue;
    if (e.bleedUntil > now && e.bleedDps > 0) {
      applyDamage(state, e, e.bleedDps * dt, { dot: true, armorPiercing: true });
    } else {
      e.bleedDps = 0;
    }
    if (e.dead) continue;
    if (e.burnUntil > now && e.burnDps > 0) {
      applyDamage(state, e, e.burnDps * dt, { dot: true, armorPiercing: true });
    } else {
      e.burnDps = 0;
    }
  }

  /* 6b. Enemy abilities: crossbow bolts, smites (Inquisitor / Seraph), Seraph summons, Crusader rally. */
  const pendingSummons: { type: EnemyType; laneIndex: number; lane: Lane; dist: number }[] = [];
  for (const e of enemies) {
    if (e.dead) continue;
    if (e.type === 'crossbowman') {
      if (e.inMist) continue; // silenced by Blood Mist / Carrion Flock: timer paused
      e.disableTimer -= dt;
      if (e.disableTimer > 0) continue;
      const def = ENEMIES.crossbowman;
      const interval = def.disableInterval ?? 5.5;
      const dur = def.disableDuration ?? 1.8;
      const range = def.disableRange ?? 5.6;
      const range2 = range * range;
      let best: TowerState | null = null;
      let bestD = range2;
      for (const t of towers) {
        if (now < t.disabledUntil || t.beaconProtected || veilActive) continue;
        const dx = t.x - e.x;
        const dz = t.z - e.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD) {
          bestD = d2;
          best = t;
        }
      }
      if (best) {
        best.disabledUntil = now + dur;
        state.events.push({
          type: 'towerDisabled',
          towerId: best.id,
          x: best.x,
          z: best.z,
          fromX: e.x,
          fromZ: e.z,
          duration: dur,
          source: 'crossbow',
        });
        e.disableTimer = interval;
      } else {
        e.disableTimer = 0.4; // no tower in reach: retry shortly
      }
    } else if (e.type === 'inquisitor' || e.type === 'seraph') {
      const def = ENEMIES[e.type];
      const smiteRange = e.type === 'seraph' ? 8.5 : 8;
      const smiteRange2 = smiteRange * smiteRange;
      const targetCount = Math.max(1, Math.floor(def.smiteTargets ?? 1));
      const dur = def.smiteDisable ?? 2.4;

      // Smite (paused while silenced: auraActive false in Blood Mist / Carrion Flock).
      if (e.auraActive) {
        e.smiteTimer -= dt;
        if (e.smiteTimer <= 0) {
          const picks: { tower: TowerState; d2: number; idx: number }[] = [];
          for (let ti = 0; ti < towers.length; ti++) {
            const t = towers[ti];
            if (now < t.disabledUntil || t.beaconProtected || veilActive) continue;
            const dx = t.x - e.x;
            const dz = t.z - e.z;
            const d2 = dx * dx + dz * dz;
            if (d2 <= smiteRange2) picks.push({ tower: t, d2, idx: ti });
          }
          if (picks.length > 0) {
            picks.sort((a, b) => a.d2 - b.d2 || a.idx - b.idx);
            const chosen = picks.slice(0, targetCount);
            for (const pick of chosen) {
              const t = pick.tower;
              t.disabledUntil = now + dur;
              state.events.push({
                type: 'towerDisabled',
                towerId: t.id,
                x: t.x,
                z: t.z,
                fromX: e.x,
                fromZ: e.z,
                duration: dur,
                source: 'inquisitor',
              });
            }
            const enrageSmiteMul = e.enraged && def.enrageSmiteMul !== undefined ? def.enrageSmiteMul : 1;
            e.smiteTimer = (def.smiteInterval ?? 6.5) * enrageSmiteMul;
          } else {
            e.smiteTimer = 0.5;
          }
        }
      }

      // Seraph summons: paused while silenced, stops once summonMax is reached.
      if (e.type === 'seraph' && def.summonInterval) {
        const summonMax = def.summonMax ?? 0;
        if (e.auraActive && e.summoned < summonMax) {
          e.summonTimer -= dt;
          if (e.summonTimer <= 0) {
            const summonType: EnemyType = def.summonType ?? 'zealot';
            const perCast = Math.max(1, Math.floor(def.summonCount ?? 1));
            const count = Math.min(perCast, summonMax - e.summoned);
            if (count > 0) {
              const lane = lanes[e.laneIndex] ?? lanes[0];
              for (let i = 0; i < count; i++) {
                const dist = Math.max(0, e.dist - 0.7 - i * 0.55);
                pendingSummons.push({ type: summonType, laneIndex: lane.index, lane, dist });
              }
              e.summoned += count;
              state.events.push({
                type: 'summon',
                enemyType: e.type,
                summonedType: summonType,
                x: e.x,
                z: e.z,
                count,
              });
            }
            const enrageSummonMul = e.enraged && def.enrageSummonMul !== undefined ? def.enrageSummonMul : 1;
            e.summonTimer = def.summonInterval * enrageSummonMul;
          }
        }
      }
    } else if (e.type === 'crusader') {
      if (e.inMist) continue; // silenced by Blood Mist / Carrion Flock: rally timer paused
      e.rallyTimer -= dt;
      if (e.rallyTimer > 0) continue;
      const def = ENEMIES.crusader;
      const radius = def.rallyRadius ?? 3.6;
      const r2 = radius * radius;
      const healPct = def.rallyHealPct ?? 0.04;
      const haste = def.rallyHaste ?? 0.25;
      for (const b of enemies) {
        if (b.dead) continue;
        const dx = b.x - e.x;
        const dz = b.z - e.z;
        if (dx * dx + dz * dz > r2) continue;
        if (b.hp < b.maxHp) b.hp = Math.min(b.maxHp, b.hp + percentAllyHeal(b, healPct));
        const activeHaste = b.hasteUntil > now ? b.hasteMult : 0;
        b.hasteMult = Math.max(activeHaste, haste);
        b.hasteUntil = Math.max(b.hasteUntil, now + 2.5);
      }
      state.events.push({ type: 'enemyHaste', x: e.x, z: e.z, radius });
      e.rallyTimer = def.rallyInterval ?? 6.5;
    }
  }
  if (pendingSummons.length > 0) {
    for (const s of pendingSummons) {
      spawnEnemyAt(state, s.type, s.laneIndex, s.lane, s.dist, 'normal');
    }
  }

  /* 7. Enemy movement, slows, roots, haste, shield recharge & gate leaks. */
  for (const e of enemies) {
    if (e.dead) continue;
    if (e.shieldMax > 0 && e.shield < e.shieldMax) {
      const def = ENEMIES[e.type];
      if (now - e.lastDamagedAt >= (def.shieldRecharge ?? 5)) {
        e.shield = e.shieldMax;
        state.events.push({ type: 'shieldRecharge', x: e.x, z: e.z });
      }
    }
    let remainingSlow = 1;
    if (e.slowTarUntil > now) remainingSlow *= 1 - Math.min(1, Math.max(0, e.slowTarAmount));
    if (e.cursedUntil > now) remainingSlow *= 1 - Math.min(1, Math.max(0, e.curseSlow));
    if (mistZoneSet.has(e)) remainingSlow *= 1 - Math.min(1, Math.max(0, mistSlowFor(meta.spellPower)));
    const flockSlow = flockSlowMult.get(e);
    if (flockSlow !== undefined) remainingSlow *= flockSlow;
    if (state.bloodMoonUntil > now) remainingSlow *= 1 - SPELL_BLOODMOON.enemySlow;
    let slow = 1 - remainingSlow;
    slow *= 1 - Math.min(0.8, Math.max(0, e.slowResist));
    if (slow > CORE.maxSlow) slow = CORE.maxSlow;
    if (slow < 0) slow = 0;
    e.slowFactor = slow;

    const rooted = !e.rootImmune && e.rootUntil > now;
    let spd = e.speed;
    if (e.hasteUntil > now) spd *= 1 + e.hasteMult;
    const moveSpeed = rooted ? 0 : spd * (1 - slow);
    e.dist += moveSpeed * dt;
    const lane = lanes[e.laneIndex] ?? lanes[0];
    if (e.dist >= lane.length) {
      // Reached the village gate!
      e.dist = lane.length;
      const end = sampleLane(lane, lane.length, cues);
      e.x = end.x;
      e.z = end.z;
      e.dead = true;
      e.hp = 0;
      handoverBossId(state, e.id);
      state.gateHp = Math.max(0, state.gateHp - e.gateDamage);
      state.stats.leaks += 1;
      state.events.push({
        type: 'enemyLeaked',
        enemyType: e.type,
        damage: e.gateDamage,
        gateHp: state.gateHp,
        x: e.x,
        z: e.z,
      });
      if (state.gateHp <= 0) {
        state.phase = 'defeat';
        state.events.push({ type: 'gameOver', result: 'defeat' });
        // Stop simulating the rest of this tick; the match is over.
        state.enemies = enemies.filter((en) => !en.dead);
        state.projectiles = [];
        extinguishAllBeams(state);
        return;
      }
      continue;
    }
    const s = sampleLane(lane, e.dist, cues);
    e.x = s.x;
    e.z = s.z;
    e.dirX = s.dirX;
    e.dirZ = s.dirZ;
    e.laneLength = lane.length;
    e.t = e.dist / lane.length;
  }

  /* 8. Towers fire according to their aura-modified attack speed. */
  for (const t of towers) {
    const def = getTowerLevelDefFromState(t);
    const kind = TOWERS[t.type].targetKind;
    if (kind === 'support') {
      t.beamActive = false;
      t.aimActive = false;
      t.beamHeat = 0;
      t.beamTargetIds = [];
      continue;
    }
    const disabled = now < t.disabledUntil;
    const speedMult = towerSpeedMult(state, t, towerAuraSlow.get(t) ?? 0);

    if (t.type === 'beam') {
      if (disabled) {
        beamOff(state, t);
        continue;
      }
      updateBeamTower(state, t, def, speedMult, dt);
      continue;
    }
    if (t.type === 'furnace') {
      if (disabled) {
        t.aimActive = false;
        continue;
      }
      updateFurnaceTower(state, t, def, speedMult, dt);
      continue;
    }
    if (disabled) continue;

    t.cooldown -= dt * speedMult;
    if (t.cooldown > 0) continue;
    let fired = false;
    if (t.type === 'tesla') fired = fireTesla(state, t, def);
    else if (t.type === 'ballista') fired = fireBallistaVolley(state, t, def);
    else fired = fireProjectileTower(state, t, def);
    // Only commit the shot cooldown if we actually attacked; otherwise stay ready.
    t.cooldown = fired ? 1 / Math.max(0.01, def.fireRate) : 0;
  }

  /* 9. Resolve Repeater Ballista burst volleys. */
  processPendingBursts(state, dt);

  /* 10. Advance projectiles & resolve impacts. */
  updateProjectiles(state, dt);

  /* 11. Sweep the dead. */
  let w = 0;
  for (let i = 0; i < enemies.length; i++) {
    if (!enemies[i].dead) enemies[w++] = enemies[i];
  }
  enemies.length = w;
}
