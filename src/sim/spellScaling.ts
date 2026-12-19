import { SPELL_BLOODMOON, SPELL_MIST, SPELL_NOVA, SPELL_SWOOP } from '../data/balance';

/**
 * Shared spell-potency formulas. `spellPower` is a fractional bonus
 * (e.g. 0.08 = +8%). Combat (mist slow) and spells.ts (cast effects) both
 * read these helper values so the two stay in lockstep.
 */

export function mistRadiusFor(spellPower: number): number {
  return SPELL_MIST.radius * (1 + 0.15 * spellPower);
}

export function mistDurationFor(spellPower: number): number {
  return SPELL_MIST.duration * (1 + 0.15 * spellPower);
}

export function mistSlowFor(spellPower: number): number {
  return SPELL_MIST.slow * (1 + spellPower);
}

export function novaRadiusFor(spellPower: number): number {
  return SPELL_NOVA.radius * (1 + 0.15 * spellPower);
}

export function novaDamageFor(spellPower: number): number {
  return SPELL_NOVA.damage * (1 + spellPower);
}

export function novaStunFor(spellPower: number): number {
  return SPELL_NOVA.stunDuration * (1 + 0.25 * spellPower);
}

export function novaBurnDpsFor(spellPower: number): number {
  return SPELL_NOVA.burnDps * (1 + spellPower);
}

export function swoopDamageFor(spellPower: number): number {
  return SPELL_SWOOP.damage * (1 + spellPower);
}

export function swoopHalfLengthFor(spellPower: number): number {
  return SPELL_SWOOP.halfLength * (1 + 0.15 * spellPower);
}

export function swoopHalfWidthFor(spellPower: number): number {
  return SPELL_SWOOP.halfWidth * (1 + 0.15 * spellPower);
}

export function swoopThresholdFor(executeThresholdBonus: number): number {
  return Math.min(0.9, SPELL_SWOOP.executeThreshold + Math.max(0, executeThresholdBonus));
}

export function bloodMoonDurationFor(metaDurationBonus: number): number {
  return SPELL_BLOODMOON.duration + Math.max(0, metaDurationBonus);
}
