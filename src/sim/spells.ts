import { SPELL_DEFS } from '../data/balance';
import type { GameState, SpellId } from '../types';
import { addBlood, getSpellCooldownMultiplier, getSpellPowerMultiplier } from './gameState';
import type { MapPathing } from './pathing';

export function updateSpells(state: GameState, dt: number): void {
  const mult = getSpellCooldownMultiplier(state);
  for (const id of Object.keys(state.spells) as SpellId[]) {
    const s = state.spells[id];
    s.maxCooldown = SPELL_DEFS[id].cooldown * mult;
    if (s.cooldownRemaining > 0) {
      s.cooldownRemaining = Math.max(0, s.cooldownRemaining - dt);
    }
  }
}

export function canCastSpell(state: GameState, id: SpellId): boolean {
  if (state.phase !== 'prep' && state.phase !== 'wave') return false;
  return state.spells[id].cooldownRemaining <= 0.001;
}

export function castSpell(
  state: GameState,
  pathing: MapPathing,
  id: SpellId,
  x: number,
  z: number
): boolean {
  if (!canCastSpell(state, id)) return false;

  const def = SPELL_DEFS[id];
  const cdMult = getSpellCooldownMultiplier(state);
  const spellPower = getSpellPowerMultiplier(state);
  state.spells[id].maxCooldown = def.cooldown * cdMult;
  state.spells[id].cooldownRemaining = state.spells[id].maxCooldown;
  state.stats.spellsCast += 1;

  if (id === 'blood_mist') {
    state.groundZones.push({
      id: state.nextEntityId++,
      kind: 'blood_mist',
      x,
      z,
      radius: def.radius,
      elapsed: 0,
      duration: def.duration,
      dps: 0,
      slowAmount: def.slowAmount ?? 0.55,
      silencesAura: true,
      tickAccum: 0,
      done: false,
    });
    state.events.push({
      type: 'spell_cast',
      kind: 'blood_mist',
      x,
      z,
      radius: def.radius,
    });
    return true;
  }

  if (id === 'blood_eclipse') {
    const meteorCount = def.meteorCount ?? 9;
    const interval = def.duration / Math.max(1, meteorCount);
    state.groundZones.push({
      id: state.nextEntityId++,
      kind: 'blood_eclipse',
      x,
      z,
      radius: def.radius,
      elapsed: 0,
      duration: def.duration + 0.25,
      dps: 0,
      slowAmount: 0,
      silencesAura: false,
      tickAccum: Math.max(0, interval - 0.08),
      meteorsLeft: meteorCount,
      meteorInterval: interval,
      meteorDamage: (def.damage ?? 78) * spellPower,
      done: false,
    });
    state.events.push({
      type: 'spell_cast',
      kind: 'blood_eclipse',
      x,
      z,
      radius: def.radius,
    });
    return true;
  }

  if (id === 'coven_verdict') {
    const radius = def.radius;
    const rSq = radius * radius;
    const damage = (def.damage ?? 135) * spellPower;
    const stunDur = def.stunDuration ?? 2.2;
    const shredAmt = def.armorShred ?? 8;
    const bloodPerHit = def.bloodPerHit ?? 4;
    let bloodHits = 0;

    state.events.push({
      type: 'verdict_nova',
      x,
      z,
      radius,
    });
    state.events.push({
      type: 'spell_cast',
      kind: 'coven_verdict',
      x,
      z,
      radius,
    });

    for (const enemy of state.enemies) {
      if (enemy.dead || enemy.reachedGate) continue;
      const dx = enemy.x - x;
      const dz = enemy.z - z;
      if (dx * dx + dz * dz <= rSq) {
        const amplified = damage * (1 + enemy.curseDamageAmp);
        enemy.hp -= amplified;
        enemy.hitFlashTimer = 0.12;
        enemy.stunTimer = Math.max(enemy.stunTimer, stunDur);
        enemy.armorShredAmount = Math.max(enemy.armorShredTimer > 0 ? enemy.armorShredAmount : 0, shredAmt);
        enemy.armorShredTimer = Math.max(enemy.armorShredTimer, 5.0);
        enemy.armor = Math.max(0, enemy.baseArmor - enemy.armorShredAmount);
        state.stats.damageDealt += amplified;

        state.events.push({
          type: 'enemy_hit',
          x: enemy.x,
          z: enemy.z,
          amount: Math.round(amplified),
          color: '#ffd66b',
        });

        if (bloodHits < 10) {
          bloodHits += 1;
        }

        if (enemy.hp <= 0) {
          enemy.dead = true;
        }
      }
    }

    if (bloodHits > 0) {
      const drained = bloodHits * bloodPerHit;
      addBlood(state, drained, x, z, `VERDICT +${drained}`);
    }
    return true;
  }

  // Crimson Swoop: oriented tangent to nearest road
  const tangent = pathing.findNearestRoadTangent(x, z);
  const angle = tangent.angle;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const halfLen = (def.arcLength ?? 6.2) * 0.5;
  const halfWid = (def.arcWidth ?? 3.0) * 0.5;
  const damage = (def.damage ?? 110) * spellPower;
  const execThreshold = def.executeThreshold ?? 0.18;
  const execBonus = def.executeBonusBlood ?? 6;

  state.events.push({
    type: 'spell_cast',
    kind: 'crimson_swoop',
    x,
    z,
    angle,
    radius: halfLen,
  });

  for (const enemy of state.enemies) {
    if (enemy.dead || enemy.reachedGate) continue;
    const dx = enemy.x - x;
    const dz = enemy.z - z;
    // Transform into oriented rectangle space
    const localAlong = dx * cos + dz * sin;
    const localAcross = -dx * sin + dz * cos;
    if (Math.abs(localAlong) <= halfLen + 0.45 && Math.abs(localAcross) <= halfWid + 0.45) {
      const amplified = damage * (1 + enemy.curseDamageAmp);
      enemy.hp -= amplified;
      enemy.hitFlashTimer = 0.09;
      state.stats.damageDealt += amplified;
      state.events.push({
        type: 'enemy_hit',
        x: enemy.x,
        z: enemy.z,
        amount: Math.round(amplified),
        color: '#ff1e42',
      });

      if (enemy.hp <= 0) {
        // Leave normal kill accounting & blood reward to cleanupEnemies so kills aren't double-counted
        enemy.dead = true;
      } else if (enemy.hp / enemy.maxHp <= execThreshold) {
        enemy.hp = 0;
        enemy.dead = true;
        state.stats.executions += 1;
        addBlood(state, execBonus, enemy.x, enemy.z, `EXEC +${execBonus}`);
        state.events.push({
          type: 'enemy_executed',
          x: enemy.x,
          z: enemy.z,
          label: 'EXECUTE!',
          amount: execBonus,
        });
      }
    }
  }

  return true;
}
