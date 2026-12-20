import { SPELL_BLOODMOON, SPELL_FLOCK, SPELL_METEOR, SPELL_MIST, SPELL_NOVA, SPELL_PACT, SPELL_SWOOP, SPELL_VEIL } from '../data/balance';

/**
 * Shared spell-potency formulas. `spellPower` is a fractional bonus
 * (e.g. 0.08 = +8%). Combat (mist/flock slows, veil range/crit) and spells.ts
 * (cast effects) both read these helper values so the two stay in lockstep.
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

/* ---- V2 spells ---------------------------------------------------- */

export function flockRadiusFor(spellPower: number): number {
  return SPELL_FLOCK.radius * (1 + 0.15 * spellPower);
}

export function flockDurationFor(spellPower: number): number {
  return SPELL_FLOCK.duration * (1 + 0.15 * spellPower);
}

export function flockDpsFor(spellPower: number): number {
  return SPELL_FLOCK.dps * (1 + spellPower);
}

export function flockSlowFor(spellPower: number): number {
  return Math.min(0.5, SPELL_FLOCK.slow * (1 + spellPower));
}

export function meteorRadiusFor(spellPower: number): number {
  return SPELL_METEOR.radius * (1 + 0.15 * spellPower);
}

export function meteorDamageFor(spellPower: number): number {
  return SPELL_METEOR.damage * (1 + spellPower);
}

export function meteorStunFor(spellPower: number): number {
  return SPELL_METEOR.stunDuration * (1 + 0.25 * spellPower);
}

export function meteorBurnDpsFor(spellPower: number): number {
  return SPELL_METEOR.burnDps * (1 + spellPower);
}

export function pactBloodFor(spellPower: number, wavesCleared: number): number {
  return Math.round((SPELL_PACT.bloodBase + SPELL_PACT.bloodPerWave * wavesCleared) * (1 + spellPower));
}

export function veilDurationFor(spellPower: number): number {
  return SPELL_VEIL.duration * (1 + 0.2 * spellPower);
}
