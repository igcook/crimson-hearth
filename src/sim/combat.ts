import { ENEMY_STATS, GAME_CONFIG } from '../data/balance';
import type { EnemyEntity, GameState, GroundZoneEntity, TowerEntity } from '../types';
import { addBlood, getKillBloodMultiplier, getTowerDamageMultiplier, getTowerStats } from './gameState';
import type { MapPathing } from './pathing';

const CHAIN_FALLOFF = [1.0, 0.82, 0.68, 0.55, 0.45];

export function stepCombatSimulation(state: GameState, pathing: MapPathing, dt: number): void {
  // 1. Update Ground Zones (Blood Mist, Boiling Miasma, Tar, Scorch, Blood Eclipse)
  updateGroundZones(state, dt);

  // 2. Refresh Tower Auras (Coven Beacon buffs/immunity + Witch Hunter Holy Aura debuffs)
  updateTowerAuras(state);

  // 3. Update Enemies (movement, armor shred, stun, DoTs, heals, arbalest suppression, boss pulses)
  updateEnemies(state, pathing, dt);

  // 4. Update Towers (suppression, targeting, prism beam, chain arc, bone spikes, skulls, obelisk)
  updateTowers(state, dt);

  // 5. Update Projectiles (hits, splash, bleeds, tar snares, miasma pools, soul skulls, arbalest bolts)
  updateProjectiles(state, dt);

  // 6. Process deaths & reward Blood (including Blood Tithe & Blood Winery bonuses)
  cleanupEnemies(state);
}

function updateGroundZones(state: GameState, dt: number): void {
  for (const enemy of state.enemies) {
    enemy.mistSlowAmount = 0;
    enemy.mistSilenced = false;
  }

  const newZones: GroundZoneEntity[] = [];

  for (const zone of state.groundZones) {
    zone.elapsed += dt;
    if (zone.elapsed >= zone.duration) {
      zone.done = true;
      continue;
    }

    // Blood Eclipse meteor shower
    if (zone.kind === 'blood_eclipse') {
      const interval = zone.meteorInterval ?? 0.31;
      zone.tickAccum += dt;
      while ((zone.meteorsLeft ?? 0) > 0 && zone.tickAccum >= interval) {
        zone.tickAccum -= interval;
        zone.meteorsLeft = (zone.meteorsLeft ?? 1) - 1;

        const rSq = zone.radius * zone.radius;
        const candidates = state.enemies.filter((e) => {
          if (e.dead || e.reachedGate) return false;
          const dx = e.x - zone.x;
          const dz = e.z - zone.z;
          return dx * dx + dz * dz <= rSq;
        });

        let targetX = zone.x;
        let targetZ = zone.z;
        if (candidates.length > 0) {
          const pick = candidates[Math.floor(Math.random() * candidates.length)];
          targetX = pick.x + (Math.random() - 0.5) * 0.55;
          targetZ = pick.z + (Math.random() - 0.5) * 0.55;
        } else {
          const ang = Math.random() * Math.PI * 2;
          const dist = Math.sqrt(Math.random()) * zone.radius * 0.85;
          targetX = zone.x + Math.cos(ang) * dist;
          targetZ = zone.z + Math.sin(ang) * dist;
        }

        const impactRadius = 1.9;
        const impRSq = impactRadius * impactRadius;
        const meteorDmg = zone.meteorDamage ?? 78;

        for (const e of state.enemies) {
          if (e.dead || e.reachedGate) continue;
          const dx = e.x - targetX;
          const dz = e.z - targetZ;
          if (dx * dx + dz * dz <= impRSq) {
            const finalDmg = meteorDmg * (1 + e.curseDamageAmp);
            e.hp -= finalDmg;
            e.hitFlashTimer = 0.09;
            state.stats.damageDealt += finalDmg;
            if (e.hp <= 0) e.dead = true;
          }
        }

        newZones.push({
          id: state.nextEntityId++,
          kind: 'scorch',
          x: targetX,
          z: targetZ,
          radius: 1.45,
          elapsed: 0,
          duration: 3.5,
          dps: 0,
          slowAmount: 0,
          silencesAura: false,
          tickAccum: 0,
          done: false,
        });

        state.events.push({
          type: 'eclipse_meteor',
          x: targetX - 2.6,
          z: targetZ - 1.8,
          targetX,
          targetZ,
          radius: impactRadius,
        });
      }
      continue;
    }

    if (zone.kind === 'scorch' || zone.kind === 'tar') continue;

    const rSq = zone.radius * zone.radius;
    const applyTick = zone.dps > 0;
    if (applyTick) zone.tickAccum += dt;
    const shouldDealDot = applyTick && zone.tickAccum >= 0.25;
    if (shouldDealDot) zone.tickAccum -= 0.25;

    for (const enemy of state.enemies) {
      if (enemy.dead || enemy.reachedGate) continue;
      const dx = enemy.x - zone.x;
      const dz = enemy.z - zone.z;
      if (dx * dx + dz * dz <= rSq) {
        if (zone.kind === 'blood_mist') {
          enemy.mistSlowAmount = Math.max(enemy.mistSlowAmount, zone.slowAmount);
          if (zone.silencesAura) enemy.mistSilenced = true;
        }
        if (shouldDealDot) {
          // DoT ignores flat armor
          const raw = zone.dps * 0.25 * (1 + enemy.curseDamageAmp);
          enemy.hp -= raw;
          enemy.hitFlashTimer = Math.max(enemy.hitFlashTimer, 0.04);
          state.stats.damageDealt += raw;
          if (enemy.hp <= 0) {
            enemy.dead = true;
          }
        }
      }
    }
  }

  state.groundZones = state.groundZones.filter((z) => !z.done);
  if (newZones.length > 0) {
    state.groundZones.push(...newZones);
  }
}

function updateTowerAuras(state: GameState): void {
  // Reset flags
  for (const tower of state.towers) {
    tower.auraDebuffed = false;
    tower.beaconBuffed = false;
    tower.beaconImmune = false;
  }

  // First pass: Coven Beacon grants haste & Holy Aura / suppression immunity
  for (const src of state.towers) {
    if (src.type !== 'obelisk') continue;
    const stats = getTowerStats(src);
    if (!stats.hasteAura && !stats.grantsAuraImmunity) continue;
    const rSq = stats.range * stats.range;
    for (const target of state.towers) {
      if (target.id === src.id) continue;
      const dx = target.x - src.x;
      const dz = target.z - src.z;
      if (dx * dx + dz * dz <= rSq) {
        if (stats.hasteAura) target.beaconBuffed = true;
        if (stats.grantsAuraImmunity) {
          target.beaconImmune = true;
          target.suppressedTimer = 0;
        }
      }
    }
  }

  // Second pass: Witch Hunter Holy Aura slows unprotected towers
  const hunterStats = ENEMY_STATS.witch_hunter;
  const auraR = hunterStats.auraRadius ?? 5.2;
  const auraRSq = auraR * auraR;

  for (const enemy of state.enemies) {
    if (enemy.dead || enemy.reachedGate || enemy.type !== 'witch_hunter') continue;
    if (enemy.mistSilenced || enemy.stunTimer > 0) continue;
    for (const tower of state.towers) {
      if (tower.beaconImmune) continue;
      const dx = tower.x - enemy.x;
      const dz = tower.z - enemy.z;
      if (dx * dx + dz * dz <= auraRSq) {
        tower.auraDebuffed = true;
      }
    }
  }
}

function updateEnemies(state: GameState, pathing: MapPathing, dt: number): void {
  const hunterStats = ENEMY_STATS.witch_hunter;
  const auraR = hunterStats.auraRadius ?? 5.2;
  const auraRSq = auraR * auraR;
  const healPerSec = hunterStats.auraHealPerSec ?? 9;

  const arbStats = ENEMY_STATS.arbalest;
  const arbRange = arbStats.suppressRange ?? 5.5;
  const arbRangeSq = arbRange * arbRange;

  for (const enemy of state.enemies) {
    if (enemy.dead || enemy.reachedGate) continue;

    if (enemy.hitFlashTimer > 0) enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - dt);
    if (enemy.slowTimer > 0) {
      enemy.slowTimer = Math.max(0, enemy.slowTimer - dt);
      if (enemy.slowTimer === 0) enemy.slowAmount = 0;
    }
    if (enemy.snareTimer > 0) enemy.snareTimer = Math.max(0, enemy.snareTimer - dt);
    if (enemy.stunTimer > 0) enemy.stunTimer = Math.max(0, enemy.stunTimer - dt);
    if (enemy.armorShredTimer > 0) {
      enemy.armorShredTimer = Math.max(0, enemy.armorShredTimer - dt);
      if (enemy.armorShredTimer === 0) enemy.armorShredAmount = 0;
    }
    enemy.armor = Math.max(0, enemy.baseArmor - (enemy.armorShredTimer > 0 ? enemy.armorShredAmount : 0));

    if (enemy.curseTimer > 0) {
      enemy.curseTimer = Math.max(0, enemy.curseTimer - dt);
      if (enemy.curseTimer === 0) {
        enemy.curseDamageAmp = 0;
        enemy.curseSlowAmount = 0;
      }
    }
    if (enemy.bloodTitheTimer > 0) enemy.bloodTitheTimer = Math.max(0, enemy.bloodTitheTimer - dt);
    if (enemy.attackCooldown > 0) enemy.attackCooldown = Math.max(0, enemy.attackCooldown - dt);

    // Bleed DoT (ignores flat armor)
    if (enemy.bleedTimer > 0) {
      enemy.bleedTimer = Math.max(0, enemy.bleedTimer - dt);
      const dmg = enemy.bleedDps * dt * (1 + enemy.curseDamageAmp);
      enemy.hp -= dmg;
      state.stats.damageDealt += dmg;
      if (enemy.hp <= 0) {
        enemy.dead = true;
        continue;
      }
    }

    // Stunned enemies cannot move, attack, pulse, or radiate Holy Aura
    if (enemy.stunTimer > 0) {
      enemy.vx = 0;
      enemy.vz = 0;
      continue;
    }

    // Witch Hunter heals nearby allies (when not silenced by Blood Mist)
    if (enemy.type === 'witch_hunter' && !enemy.mistSilenced) {
      enemy.auraHealTick += dt;
      if (enemy.auraHealTick >= 0.5) {
        enemy.auraHealTick -= 0.5;
        const healAmt = healPerSec * 0.5;
        for (const ally of state.enemies) {
          if (ally.dead || ally.reachedGate || ally.hp >= ally.maxHp) continue;
          const dx = ally.x - enemy.x;
          const dz = ally.z - enemy.z;
          if (dx * dx + dz * dz <= auraRSq) {
            ally.hp = Math.min(ally.maxHp, ally.hp + healAmt);
          }
        }
      }
    }

    // Silver Arbalest suppresses nearby non-immune towers (when not mist-silenced)
    if (enemy.type === 'arbalest' && !enemy.mistSilenced && enemy.attackCooldown <= 0) {
      let bestTower: TowerEntity | null = null;
      let bestScore = Infinity;
      for (const tower of state.towers) {
        if (tower.beaconImmune) continue;
        const dx = tower.x - enemy.x;
        const dz = tower.z - enemy.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > arbRangeSq) continue;
        // Prefer unsuppressed towers first, then closest
        const score = dSq + (tower.suppressedTimer > 0.25 ? 100 : 0);
        if (score < bestScore) {
          bestScore = score;
          bestTower = tower;
        }
      }
      if (bestTower) {
        enemy.attackCooldown = arbStats.suppressCooldown ?? 4.8;
        state.projectiles.push({
          id: state.nextEntityId++,
          kind: 'arbalest_bolt',
          sourceTowerId: -1,
          startX: enemy.x,
          startY: 0.95,
          startZ: enemy.z,
          x: enemy.x,
          y: 0.95,
          z: enemy.z,
          targetId: bestTower.id,
          targetX: bestTower.x,
          targetZ: bestTower.z,
          speed: 19,
          flightTime: 0,
          elapsed: 0,
          damage: 0,
          armorPiercing: true,
          bonusVsSpecial: 0,
          splashRadius: 0,
          bleedDps: 0,
          bleedDuration: 0,
          miasmaDps: 0,
          miasmaDuration: 0,
          miasmaRadius: 0,
          slowAmount: 0,
          slowDuration: 0,
          snareDuration: 0,
          snareRadius: 0,
          armorShred: 0,
          armorShredDuration: 0,
          executeThreshold: 0,
          color: '#9be4ff',
          done: false,
        });
        state.events.push({
          type: 'tower_fired',
          kind: 'arbalest',
          x: enemy.x,
          z: enemy.z,
          targetX: bestTower.x,
          targetZ: bestTower.z,
        });
      } else {
        enemy.attackCooldown = 0.2;
      }
    }

    // Grand Inquisitor (Boss) rallying pulse every 5.0s
    if (enemy.isBoss) {
      enemy.bossPulseTimer -= dt;
      if (enemy.bossPulseTimer <= 0) {
        enemy.bossPulseTimer = 5.0;
        const bossAuraR = ENEMY_STATS.inquisitor.auraRadius ?? 6.2;
        const bossAuraRSq = bossAuraR * bossAuraR;
        for (const ally of state.enemies) {
          if (ally.dead || ally.reachedGate) continue;
          const dx = ally.x - enemy.x;
          const dz = ally.z - enemy.z;
          if (dx * dx + dz * dz <= bossAuraRSq) {
            ally.hp = Math.min(ally.maxHp, ally.hp + 45);
          }
        }
        state.events.push({
          type: 'boss_pulse',
          x: enemy.x,
          z: enemy.z,
          radius: bossAuraR,
        });
      }
    }

    // Multiplicative slow stack capped at MAX_TOTAL_SLOW
    let speedMult = 1.0;
    if (enemy.snareTimer > 0) {
      speedMult = 0.0;
    } else {
      const slowA = enemy.slowAmount;
      const slowB = enemy.curseSlowAmount;
      const slowC = enemy.mistSlowAmount;
      speedMult = (1 - slowA) * (1 - slowB) * (1 - slowC);
      speedMult = Math.max(1 - GAME_CONFIG.MAX_TOTAL_SLOW, speedMult);
    }

    const prevPhase = enemy.walkPhase;
    const moveDist = enemy.speed * speedMult * dt;
    enemy.distance += moveDist;

    const sample = pathing.sampleAtDistance(enemy.laneId, enemy.distance);
    const perpX = -sample.tz;
    const perpZ = sample.tx;
    const targetX = sample.x + perpX * enemy.laneOffset;
    const targetZ = sample.z + perpZ * enemy.laneOffset;
    enemy.vx = dt > 0 ? (targetX - enemy.x) / dt : 0;
    enemy.vz = dt > 0 ? (targetZ - enemy.z) / dt : 0;
    enemy.x = targetX;
    enemy.z = targetZ;
    enemy.heading = sample.heading;
    enemy.t = sample.t;

    const phaseSpeed =
      enemy.type === 'torchbearer'
        ? 16
        : enemy.type === 'knight'
        ? 7
        : enemy.isBoss
        ? 5.2
        : enemy.type === 'witch_hunter'
        ? 4.5
        : enemy.type === 'arbalest'
        ? 9.5
        : 11;
    enemy.walkPhase += dt * phaseSpeed * Math.max(0.25, speedMult);

    // Footstep dust puffs for armored Knight and Boss
    if ((enemy.type === 'knight' || enemy.isBoss) && speedMult > 0.1) {
      if (Math.floor(prevPhase / Math.PI) !== Math.floor(enemy.walkPhase / Math.PI)) {
        state.events.push({
          type: 'footstep_dust',
          x: enemy.x,
          z: enemy.z,
          radius: enemy.isBoss ? 1.05 : 0.55,
        });
      }
    }

    if (enemy.distance >= enemy.maxDistance) {
      enemy.reachedGate = true;
      const gateDmg = ENEMY_STATS[enemy.type].gateDamage;
      state.gateHp = Math.max(0, state.gateHp - gateDmg);
      state.stats.gateHitsTaken += gateDmg;
      state.events.push({
        type: 'enemy_reached_gate',
        x: enemy.x,
        z: enemy.z,
        amount: gateDmg,
      });
      if (state.gateHp <= 0 && state.phase !== 'defeat') {
        state.phase = 'defeat';
        state.events.push({ type: 'defeat' });
      }
    }
  }
}

function selectTarget(
  tower: TowerEntity,
  enemies: EnemyEntity[],
  range: number,
  excludeIds?: Set<number>
): EnemyEntity | null {
  const rSq = range * range;
  let best: EnemyEntity | null = null;

  for (const e of enemies) {
    if (e.dead || e.reachedGate) continue;
    if (excludeIds && excludeIds.has(e.id)) continue;
    const dx = e.x - tower.x;
    const dz = e.z - tower.z;
    if (dx * dx + dz * dz > rSq) continue;

    if (!best) {
      best = e;
      continue;
    }

    if (tower.targeting === 'DISRUPTOR') {
      const eIsDisruptor = e.type === 'witch_hunter' || e.type === 'arbalest';
      const bIsDisruptor = best.type === 'witch_hunter' || best.type === 'arbalest';
      if (eIsDisruptor !== bIsDisruptor) {
        if (eIsDisruptor) best = e;
        continue;
      }
      if (e.t > best.t) best = e;
    } else if (tower.targeting === 'STRONGEST') {
      if (e.hp > best.hp || (e.hp === best.hp && e.t > best.t)) best = e;
    } else if (tower.targeting === 'WEAKEST') {
      if (e.hp < best.hp || (e.hp === best.hp && e.t > best.t)) best = e;
    } else {
      // FIRST
      if (e.t > best.t) best = e;
    }
  }

  return best;
}

function updateTowers(state: GameState, dt: number): void {
  const hunterSlow = ENEMY_STATS.witch_hunter.auraSlowFactor ?? 0.35;
  const towerDamageMult = getTowerDamageMultiplier(state);

  for (const tower of state.towers) {
    const stats = getTowerStats(tower);
    if (tower.recoilTimer > 0) tower.recoilTimer = Math.max(0, tower.recoilTimer - dt);
    if (tower.suppressedTimer > 0) {
      tower.suppressedTimer = Math.max(0, tower.suppressedTimer - dt);
    }
    if (tower.beaconImmune) {
      tower.suppressedTimer = 0;
    }

    // Suppressed towers cannot fire, pulse, or maintain beams
    if (tower.suppressedTimer > 0) {
      tower.beamActive = false;
      tower.beamTargetId = null;
      tower.beamHeat = Math.max(0, tower.beamHeat - dt * 0.9);
      continue;
    }

    let rateMult = 1.0;
    if (tower.beaconBuffed) rateMult *= 1.28;
    if (tower.auraDebuffed) rateMult *= 1 - hunterSlow;

    // Obelisk pulses passively on 0.5s cadence
    if (tower.type === 'obelisk') {
      tower.pulseTimer += dt * (tower.beaconBuffed ? 1.15 : 1.0);
      if (tower.pulseTimer >= 0.5) {
        tower.pulseTimer -= 0.5;
        const rSq = stats.range * stats.range;
        let hitAny = false;
        for (const e of state.enemies) {
          if (e.dead || e.reachedGate) continue;
          const dx = e.x - tower.x;
          const dz = e.z - tower.z;
          if (dx * dx + dz * dz <= rSq) {
            e.curseDamageAmp = Math.max(e.curseDamageAmp, stats.damageAmp ?? 0.15);
            e.curseSlowAmount = Math.max(e.curseSlowAmount, stats.slowAmount ?? 0.15);
            e.curseTimer = 0.85;
            if (stats.bloodBonusMult) {
              e.bloodTitheTimer = 1.2;
            }
            hitAny = true;
          }
        }
        if (hitAny || (stats.grantsAuraImmunity && tower.tier === 3)) {
          state.events.push({
            type: 'obelisk_pulse',
            x: tower.x,
            z: tower.z,
            radius: stats.range,
            kind: tower.tier === 3 && tower.branch === 'B' ? 'beacon' : tower.tier === 3 ? 'tithe' : 'curse',
          });
        }
      }
      continue;
    }

    // Vein Prism sustained lock-on beam (Lv.1, Lv.2, 3A Helios Sanguis)
    if (tower.type === 'prism' && stats.isBeam) {
      let locked: EnemyEntity | null = null;
      if (tower.beamTargetId !== null) {
        const candidate = state.enemies.find(
          (e) => e.id === tower.beamTargetId && !e.dead && !e.reachedGate
        );
        if (candidate) {
          const dx = candidate.x - tower.x;
          const dz = candidate.z - tower.z;
          const maxR = stats.range + 0.15;
          if (dx * dx + dz * dz <= maxR * maxR) {
            locked = candidate;
          }
        }
      }

      if (!locked) {
        locked = selectTarget(tower, state.enemies, stats.range);
        tower.beamHeat = 0;
      }

      if (!locked) {
        tower.beamActive = false;
        tower.beamTargetId = null;
        tower.beamHeat = Math.max(0, tower.beamHeat - dt * 1.2);
        tower.cooldown = Math.min(tower.cooldown, 0.05);
        continue;
      }

      tower.beamActive = true;
      tower.beamTargetId = locked.id;
      tower.beamTargetX = locked.x;
      tower.beamTargetZ = locked.z;
      tower.aimAngle = Math.atan2(locked.x - tower.x, locked.z - tower.z);
      tower.beamHeat = Math.min(1, tower.beamHeat + dt / 2.2);

      tower.cooldown -= dt * rateMult;
      if (tower.cooldown <= 0) {
        tower.cooldown = 1 / stats.fireRate;
        const rampMax = stats.beamRampMax ?? 1.9;
        const rampMult = 1 + (rampMax - 1) * tower.beamHeat;
        const rawDmg = stats.damage * rampMult * towerDamageMult;
        applyHitToEnemy(
          state,
          locked,
          rawDmg,
          Boolean(stats.armorPiercing),
          stats.bonusVsSpecial ?? 0,
          tower.id
        );
        state.events.push({
          type: 'tower_fired',
          kind: 'prism_beam',
          x: tower.x,
          z: tower.z,
          targetX: locked.x,
          targetZ: locked.z,
          amount: tower.beamHeat,
        });
      }
      continue;
    }

    // Ensure non-beam towers never leave beam stuck on
    tower.beamActive = false;
    tower.beamTargetId = null;
    tower.beamHeat = 0;

    tower.cooldown -= dt * rateMult;
    if (tower.cooldown > 0) continue;

    const primary = selectTarget(tower, state.enemies, stats.range);
    if (!primary) {
      tower.cooldown = 0.05;
      continue;
    }

    tower.aimAngle = Math.atan2(primary.x - tower.x, primary.z - tower.z);
    tower.cooldown = 1 / stats.fireRate;
    tower.recoilTimer = 0.18;

    if (tower.type === 'prism' && stats.chainCount && stats.chainCount > 1) {
      // Bloodcoil Arc (3B): jump lightning across up to chainCount distinct enemies within 3.6u
      const hitList: EnemyEntity[] = [primary];
      const visited = new Set<number>([primary.id]);
      let curr = primary;
      const chainRangeSq = 3.6 * 3.6;

      while (hitList.length < stats.chainCount) {
        let next: EnemyEntity | null = null;
        let bestDistSq = chainRangeSq;
        for (const e of state.enemies) {
          if (e.dead || e.reachedGate || visited.has(e.id)) continue;
          const dx = e.x - curr.x;
          const dz = e.z - curr.z;
          const dSq = dx * dx + dz * dz;
          if (dSq <= bestDistSq) {
            bestDistSq = dSq;
            next = e;
          }
        }
        if (!next) break;
        hitList.push(next);
        visited.add(next.id);
        curr = next;
      }

      const chainPoints: { x: number; y: number; z: number }[] = [
        { x: tower.x, y: 2.65, z: tower.z },
      ];
      hitList.forEach((enemy, idx) => {
        const mult = CHAIN_FALLOFF[idx] ?? 0.5;
        const dmg = stats.damage * mult * towerDamageMult;
        const dealt = applyHitToEnemy(state, enemy, dmg, false, 0, tower.id);
        if (stats.slowAmount && !enemy.dead) {
          enemy.slowAmount = Math.max(enemy.slowAmount, stats.slowAmount);
          enemy.slowTimer = Math.max(enemy.slowTimer, stats.slowDuration ?? 1.0);
        }
        chainPoints.push({ x: enemy.x, y: 0.72, z: enemy.z });
        state.events.push({
          type: 'enemy_hit',
          x: enemy.x,
          z: enemy.z,
          amount: Math.round(dealt),
          color: '#d15bff',
        });
      });

      state.events.push({
        type: 'chain_arc',
        x: tower.x,
        z: tower.z,
        targetX: primary.x,
        targetZ: primary.z,
        chainPoints,
      });
    } else if (tower.type === 'crypt') {
      if (stats.multiTargetCount && stats.multiTargetCount > 1) {
        // Reaper Ossuary (3B): 2 homing spectral skulls that pierce & execute
        const chosen: EnemyEntity[] = [primary];
        const excluded = new Set<number>([primary.id]);
        for (let i = 1; i < stats.multiTargetCount; i++) {
          const next = selectTarget(tower, state.enemies, stats.range, excluded);
          if (next) {
            chosen.push(next);
            excluded.add(next.id);
          } else {
            chosen.push(chosen[i % chosen.length]);
          }
        }
        chosen.forEach((tgt, idx) => {
          const angleOff = (idx - 0.5) * 0.6;
          state.projectiles.push({
            id: state.nextEntityId++,
            kind: 'soul_skull',
            sourceTowerId: tower.id,
            startX: tower.x + Math.cos(angleOff) * 0.35,
            startY: 2.1,
            startZ: tower.z + Math.sin(angleOff) * 0.35,
            x: tower.x + Math.cos(angleOff) * 0.35,
            y: 2.1,
            z: tower.z + Math.sin(angleOff) * 0.35,
            targetId: tgt.id,
            targetX: tgt.x,
            targetZ: tgt.z,
            speed: stats.projectileSpeed ?? 17,
            flightTime: 0,
            elapsed: 0,
            damage: stats.damage * towerDamageMult,
            armorPiercing: true,
            bonusVsSpecial: 0,
            splashRadius: 0,
            bleedDps: 0,
            bleedDuration: 0,
            miasmaDps: 0,
            miasmaDuration: 0,
            miasmaRadius: 0,
            slowAmount: 0,
            slowDuration: 0,
            snareDuration: 0,
            snareRadius: 0,
            armorShred: 0,
            armorShredDuration: 0,
            executeThreshold: stats.executeThreshold ?? 0.16,
            color: '#42ffd8',
            done: false,
          });
        });
        state.events.push({ type: 'tower_fired', kind: 'reaper_ossuary', x: tower.x, z: tower.z });
      } else {
        // Bone Crypt I / II / 3A Bone Impaler: erupt obsidian bone spikes on road
        const strikeX = primary.x + primary.vx * 0.08;
        const strikeZ = primary.z + primary.vz * 0.08;
        const radius = stats.splashRadius ?? 1.6;
        const rSq = radius * radius;
        const snareR = stats.snareRadius ?? 0;
        const snareRSq = snareR * snareR;
        const shred = stats.armorShred ?? 0;
        const shredDur = stats.armorShredDuration ?? 4.0;

        for (const e of state.enemies) {
          if (e.dead || e.reachedGate) continue;
          const dx = e.x - strikeX;
          const dz = e.z - strikeZ;
          const dSq = dx * dx + dz * dz;
          if (dSq <= rSq) {
            applyHitToEnemy(
              state,
              e,
              stats.damage * towerDamageMult,
              Boolean(stats.armorPiercing),
              0,
              tower.id
            );
            if (!e.dead && shred > 0) {
              e.armorShredAmount = Math.max(e.armorShredTimer > 0 ? e.armorShredAmount : 0, shred);
              e.armorShredTimer = Math.max(e.armorShredTimer, shredDur);
              e.armor = Math.max(0, e.baseArmor - e.armorShredAmount);
            }
            if (!e.dead && stats.snareDuration && dSq <= snareRSq) {
              e.snareTimer = Math.max(e.snareTimer, stats.snareDuration);
            }
          }
        }

        state.events.push({
          type: 'bone_spike',
          x: strikeX,
          z: strikeZ,
          radius,
          kind: tower.tier === 3 ? 'impaler' : 'crypt',
        });
      }
    } else if (tower.type === 'spire') {
      if (stats.multiTargetCount && stats.multiTargetCount > 1) {
        // Bat Roost: launch up to 3 homing bats split across distinct targets
        const chosen: EnemyEntity[] = [primary];
        const excluded = new Set<number>([primary.id]);
        for (let i = 1; i < stats.multiTargetCount; i++) {
          const next = selectTarget(tower, state.enemies, stats.range, excluded);
          if (next) {
            chosen.push(next);
            excluded.add(next.id);
          } else {
            chosen.push(chosen[i % chosen.length]);
          }
        }
        chosen.forEach((tgt, idx) => {
          const angleOff = (idx - 1) * 0.55;
          state.projectiles.push({
            id: state.nextEntityId++,
            kind: 'bat',
            sourceTowerId: tower.id,
            startX: tower.x + Math.cos(angleOff) * 0.35,
            startY: 2.25,
            startZ: tower.z + Math.sin(angleOff) * 0.35,
            x: tower.x + Math.cos(angleOff) * 0.35,
            y: 2.25,
            z: tower.z + Math.sin(angleOff) * 0.35,
            targetId: tgt.id,
            targetX: tgt.x,
            targetZ: tgt.z,
            speed: stats.projectileSpeed ?? 16,
            flightTime: 0,
            elapsed: 0,
            damage: stats.damage * towerDamageMult,
            armorPiercing: false,
            bonusVsSpecial: 0,
            splashRadius: 0,
            bleedDps: stats.bleedDps ?? 0,
            bleedDuration: stats.bleedDuration ?? 0,
            miasmaDps: 0,
            miasmaDuration: 0,
            miasmaRadius: 0,
            slowAmount: 0,
            slowDuration: 0,
            snareDuration: 0,
            snareRadius: 0,
            armorShred: 0,
            armorShredDuration: 0,
            executeThreshold: 0,
            color: '#ff1e42',
            done: false,
          });
        });
        state.events.push({ type: 'tower_fired', kind: 'bat_roost', x: tower.x, z: tower.z });
      } else {
        const isImpale = Boolean(stats.armorPiercing);
        state.projectiles.push({
          id: state.nextEntityId++,
          kind: isImpale ? 'impale_lance' : 'spire_bolt',
          sourceTowerId: tower.id,
          startX: tower.x,
          startY: isImpale ? 2.55 : 2.15,
          startZ: tower.z,
          x: tower.x,
          y: isImpale ? 2.55 : 2.15,
          z: tower.z,
          targetId: primary.id,
          targetX: primary.x,
          targetZ: primary.z,
          speed: stats.projectileSpeed ?? 20,
          flightTime: 0,
          elapsed: 0,
          damage: stats.damage * towerDamageMult,
          armorPiercing: isImpale,
          bonusVsSpecial: stats.bonusVsSpecial ?? 0,
          splashRadius: 0,
          bleedDps: 0,
          bleedDuration: 0,
          miasmaDps: 0,
          miasmaDuration: 0,
          miasmaRadius: 0,
          slowAmount: 0,
          slowDuration: 0,
          snareDuration: 0,
          snareRadius: 0,
          armorShred: 0,
          armorShredDuration: 0,
          executeThreshold: 0,
          color: '#ff1e42',
          done: false,
        });
        state.events.push({
          type: 'tower_fired',
          kind: isImpale ? 'impale' : 'spire',
          x: tower.x,
          z: tower.z,
          targetX: primary.x,
          targetZ: primary.z,
        });
      }
    } else if (tower.type === 'cauldron') {
      // Slight predictive lead for moving enemies
      const ft = stats.flightTime ?? 0.54;
      const leadX = primary.x + primary.vx * ft * 0.45;
      const leadZ = primary.z + primary.vz * ft * 0.45;
      const isTar = Boolean(stats.slowAmount);
      state.projectiles.push({
        id: state.nextEntityId++,
        kind: 'cauldron_lob',
        sourceTowerId: tower.id,
        startX: tower.x,
        startY: 1.35,
        startZ: tower.z,
        x: tower.x,
        y: 1.35,
        z: tower.z,
        targetId: null,
        targetX: leadX,
        targetZ: leadZ,
        speed: 0,
        flightTime: ft,
        elapsed: 0,
        damage: stats.damage * towerDamageMult,
        armorPiercing: false,
        bonusVsSpecial: 0,
        splashRadius: stats.splashRadius ?? 2.0,
        bleedDps: 0,
        bleedDuration: 0,
        miasmaDps: stats.miasmaDps ?? 0,
        miasmaDuration: stats.miasmaDuration ?? 0,
        miasmaRadius: stats.miasmaRadius ?? 0,
        slowAmount: stats.slowAmount ?? 0,
        slowDuration: stats.slowDuration ?? 0,
        snareDuration: stats.snareDuration ?? 0,
        snareRadius: stats.snareRadius ?? 0,
        armorShred: 0,
        armorShredDuration: 0,
        executeThreshold: 0,
        color: isTar ? '#a832ff' : '#ff3c24',
        done: false,
      });
      state.events.push({ type: 'tower_fired', kind: 'cauldron', x: tower.x, z: tower.z });
    }
  }
}

function applyHitToEnemy(
  state: GameState,
  enemy: EnemyEntity,
  rawDamage: number,
  armorPiercing: boolean,
  bonusVsSpecial: number,
  sourceTowerId?: number
): number {
  const wasDead = enemy.dead;
  let dmg = rawDamage;
  if (
    bonusVsSpecial > 0 &&
    (enemy.type === 'knight' || enemy.type === 'witch_hunter' || enemy.isBoss)
  ) {
    dmg *= 1 + bonusVsSpecial;
  }
  const armored = armorPiercing ? dmg : Math.max(2, dmg - enemy.armor);
  const finalDmg = armored * (1 + enemy.curseDamageAmp);
  enemy.hp -= finalDmg;
  enemy.hitFlashTimer = 0.08;
  state.stats.damageDealt += finalDmg;

  const tower =
    sourceTowerId !== undefined && sourceTowerId > 0
      ? state.towers.find((t) => t.id === sourceTowerId)
      : undefined;
  if (tower) {
    tower.damageDealt += finalDmg;
  }

  if (enemy.hp <= 0) {
    enemy.dead = true;
    if (!wasDead && tower) {
      tower.kills += 1;
    }
  }
  return finalDmg;
}

function updateProjectiles(state: GameState, dt: number): void {
  for (const p of state.projectiles) {
    if (p.done) continue;

    // Enemy Silver Arbalest suppression bolt targeting a tower
    if (p.kind === 'arbalest_bolt') {
      const targetTower =
        p.targetId !== null ? state.towers.find((t) => t.id === p.targetId) : undefined;
      if (!targetTower) {
        p.done = true;
        continue;
      }
      p.targetX = targetTower.x;
      p.targetZ = targetTower.z;
      const dx = p.targetX - p.x;
      const dz = p.targetZ - p.z;
      const dy = 2.05 - p.y;
      const dist = Math.hypot(dx, dy, dz);
      const step = p.speed * dt;
      if (dist <= step + 0.25) {
        p.done = true;
        if (!targetTower.beaconImmune) {
          targetTower.suppressedTimer = Math.max(
            targetTower.suppressedTimer,
            ENEMY_STATS.arbalest.suppressDuration ?? 1.5
          );
          state.events.push({
            type: 'tower_suppressed',
            x: targetTower.x,
            z: targetTower.z,
          });
        }
      } else {
        p.x += (dx / dist) * step;
        p.y += (dy / dist) * step;
        p.z += (dz / dist) * step;
      }
      continue;
    }

    if (p.kind === 'cauldron_lob') {
      p.elapsed += dt;
      const u = Math.min(1, p.elapsed / p.flightTime);
      p.x = p.startX + (p.targetX - p.startX) * u;
      p.z = p.startZ + (p.targetZ - p.startZ) * u;
      const arcHeight = 2.9;
      p.y = p.startY * (1 - u) + 0.15 * u + Math.sin(u * Math.PI) * arcHeight;

      if (u >= 1) {
        p.done = true;
        const rSq = p.splashRadius * p.splashRadius;
        const snareRSq = p.snareRadius * p.snareRadius;
        for (const e of state.enemies) {
          if (e.dead || e.reachedGate) continue;
          const dx = e.x - p.targetX;
          const dz = e.z - p.targetZ;
          const dSq = dx * dx + dz * dz;
          if (dSq <= rSq) {
            applyHitToEnemy(state, e, p.damage, false, 0, p.sourceTowerId);
            if (p.slowAmount > 0 && !e.dead) {
              e.slowAmount = Math.max(e.slowAmount, p.slowAmount);
              e.slowTimer = Math.max(e.slowTimer, p.slowDuration);
            }
            if (p.snareDuration > 0 && dSq <= snareRSq && !e.dead) {
              e.snareTimer = Math.max(e.snareTimer, p.snareDuration);
            }
          }
        }
        if (p.miasmaDps > 0) {
          state.groundZones.push({
            id: state.nextEntityId++,
            kind: 'miasma',
            x: p.targetX,
            z: p.targetZ,
            radius: p.miasmaRadius || p.splashRadius,
            elapsed: 0,
            duration: p.miasmaDuration,
            dps: p.miasmaDps,
            slowAmount: 0,
            silencesAura: false,
            tickAccum: 0,
            done: false,
          });
        } else if (p.slowAmount > 0) {
          state.groundZones.push({
            id: state.nextEntityId++,
            kind: 'tar',
            x: p.targetX,
            z: p.targetZ,
            radius: p.splashRadius,
            elapsed: 0,
            duration: 2.2,
            dps: 0,
            slowAmount: 0,
            silencesAura: false,
            tickAccum: 0,
            done: false,
          });
        }
        state.events.push({
          type: 'cauldron_splash',
          x: p.targetX,
          z: p.targetZ,
          radius: p.splashRadius,
          color: p.color,
        });
      }
      continue;
    }

    // Homing bolt / lance / bat / soul_skull
    const target =
      p.targetId !== null
        ? state.enemies.find((e) => e.id === p.targetId && !e.dead && !e.reachedGate)
        : undefined;
    if (target) {
      p.targetX = target.x;
      p.targetZ = target.z;
    }
    const dx = p.targetX - p.x;
    const dz = p.targetZ - p.z;
    const targetY = target ? (target.isBoss ? 1.15 : 0.68) : 0.4;
    const dy = targetY - p.y;
    const dist = Math.hypot(dx, dy, dz);
    const step = p.speed * dt;

    if (dist <= step + 0.24) {
      p.done = true;
      if (target) {
        const dealt = applyHitToEnemy(
          state,
          target,
          p.damage,
          p.armorPiercing,
          p.bonusVsSpecial,
          p.sourceTowerId
        );
        if (p.bleedDps > 0 && !target.dead) {
          target.bleedDps = Math.max(target.bleedDps, p.bleedDps);
          target.bleedTimer = p.bleedDuration;
        }
        // Reaper Ossuary soul_skull execute check
        if (
          p.kind === 'soul_skull' &&
          !target.dead &&
          p.executeThreshold > 0 &&
          target.hp / target.maxHp <= p.executeThreshold
        ) {
          target.hp = 0;
          target.dead = true;
          state.stats.executions += 1;
          const srcTower = state.towers.find((t) => t.id === p.sourceTowerId);
          if (srcTower) srcTower.kills += 1;
          addBlood(state, 4, target.x, target.z, 'REAP +4');
          state.events.push({
            type: 'enemy_executed',
            x: target.x,
            z: target.z,
            label: 'REAP!',
            amount: 4,
          });
        } else {
          state.events.push({
            type: 'enemy_hit',
            x: target.x,
            z: target.z,
            amount: Math.round(dealt),
            color: p.kind === 'soul_skull' ? '#42ffd8' : p.armorPiercing ? '#ffd166' : '#ff4f6c',
          });
        }
      }
    } else {
      p.x += (dx / dist) * step;
      p.y += (dy / dist) * step;
      p.z += (dz / dist) * step;
    }
  }

  state.projectiles = state.projectiles.filter((p) => !p.done);
}

function cleanupEnemies(state: GameState): void {
  const killMult = getKillBloodMultiplier(state);

  const survivors: EnemyEntity[] = [];
  for (const e of state.enemies) {
    if (e.reachedGate) continue;
    if (e.dead) {
      const base = ENEMY_STATS[e.type].bloodReward;
      let totalMult = killMult;
      const tithed = e.bloodTitheTimer > 0;
      if (tithed) totalMult += 0.45;
      const reward = Math.max(1, Math.round(base * totalMult));
      state.stats.kills += 1;
      addBlood(state, reward, e.x, e.z, `+${reward}`);
      state.events.push({
        type: 'enemy_killed',
        x: e.x,
        z: e.z,
        kind: e.type,
        amount: reward,
      });
      if (tithed) {
        state.events.push({
          type: 'blood_tithe_orb',
          x: e.x,
          z: e.z,
        });
      }
      continue;
    }
    survivors.push(e);
  }
  state.enemies = survivors;
}
