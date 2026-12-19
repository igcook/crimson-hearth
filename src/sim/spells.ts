import {
  SPELLS,
  SPELL_ORDER,
  getCivicPerks,
  spellCooldownFor,
} from '../data/balance';
import { hvToWorld, worldToHv } from '../data/maps';
import type { GameState, SpellId } from '../types';
import { applyDamage, executeEnemy } from './combat';
import { getMapLanes, nearestLanePoint } from './pathing';
import {
  bloodMoonDurationFor,
  mistDurationFor,
  mistRadiusFor,
  novaBurnDpsFor,
  novaDamageFor,
  novaRadiusFor,
  novaStunFor,
  swoopDamageFor,
  swoopHalfLengthFor,
  swoopHalfWidthFor,
  swoopThresholdFor,
} from './spellScaling';

/** Recompute effective cooldown maxima from the Village Belfry civic perk + Codex spell haste. */
export function refreshSpellCooldownMaxes(state: GameState): void {
  const cdr = getCivicPerks(state.buildings).spellCooldownReduction + (state.meta.spellHaste ?? 0);
  for (const id of SPELL_ORDER) {
    const s = state.spells[id];
    const oldMax = s.cooldownMax;
    s.cooldownMax = spellCooldownFor(id, cdr);
    // Preserve proportional progress on an active cooldown when the max shrinks.
    if (s.cooldown > 0 && oldMax > 0) {
      s.cooldown = Math.min(s.cooldown * (s.cooldownMax / oldMax), s.cooldownMax);
    }
  }
}

/** Tick spell cooldowns; emits `spellReady` when a spell comes off cooldown. */
export function updateSpells(state: GameState, dt: number): void {
  for (const id of SPELL_ORDER) {
    const s = state.spells[id];
    if (s.cooldown > 0) {
      s.cooldown -= dt;
      if (s.cooldown <= 0) {
        s.cooldown = 0;
        state.events.push({ type: 'spellReady', spell: id });
      }
    }
  }
}

export function canCastSpell(state: GameState, spell: SpellId): boolean {
  if (state.phase === 'defeat' || state.phase === 'victory') return false;
  return state.spells[spell].cooldown <= 0;
}

export function spellDeniedReason(state: GameState, spell: SpellId): string {
  if (state.phase === 'defeat' || state.phase === 'victory') return 'The battle is over.';
  const s = state.spells[spell];
  if (s.cooldown > 0) return `${SPELLS[spell].name} is on cooldown (${s.cooldown.toFixed(1)}s).`;
  return '';
}

/** Clamp a target point into the playable hv rectangle. */
function clampToMap(state: GameState, x: number, z: number): [number, number] {
  const b = state.map.hvBounds;
  const [h, v] = worldToHv(x, z);
  const hc = Math.min(Math.max(h, b.minH + 0.4), b.maxH - 0.4);
  const vc = Math.min(Math.max(v, b.minV + 0.4), b.maxV - 0.4);
  return hvToWorld(hc, vc);
}

/**
 * Cast an active spell at a ground point. Returns true on success.
 * Calls spend the cooldown immediately and push a `spellCast` event.
 */
export function tryCastSpell(state: GameState, spell: SpellId, x: number, z: number): boolean {
  const s = state.spells[spell];
  if (state.phase === 'defeat' || state.phase === 'victory') {
    state.events.push({ type: 'spellDenied', spell, reason: 'The battle is over.' });
    return false;
  }
  if (s.cooldown > 0) {
    state.events.push({ type: 'spellDenied', spell, reason: `${SPELLS[spell].name} is on cooldown.` });
    return false;
  }
  const finiteX = Number.isFinite(x) ? x : state.map.villageGateAnchor.x;
  const finiteZ = Number.isFinite(z) ? z : state.map.villageGateAnchor.z;
  const [cx, cz] = clampToMap(state, finiteX, finiteZ);
  s.cooldown = s.cooldownMax;
  const sp = state.meta.spellPower ?? 0;

  if (spell === 'mist') {
    const radius = mistRadiusFor(sp);
    const duration = mistDurationFor(sp);
    state.zones.push({
      id: state.nextProjectileId++,
      kind: 'mist',
      x: cx,
      z: cz,
      radius,
      remaining: duration,
      duration,
      dps: 0,
    });
    state.events.push({ type: 'spellCast', spell: 'mist', x: cx, z: cz, angle: 0 });
    return true;
  }

  if (spell === 'nova') {
    const radius = novaRadiusFor(sp);
    const dmg = novaDamageFor(sp);
    const stunDur = novaStunFor(sp);
    const burnDps = novaBurnDpsFor(sp);
    const burnDur = 3.0;
    const r2 = radius * radius;
    const now = state.clock;
    // Snapshot the targets first so deaths during iteration don't disturb the loop.
    const hits = state.enemies.filter((e) => !e.dead && (e.x - cx) ** 2 + (e.z - cz) ** 2 <= r2);
    for (const e of hits) {
      applyDamage(state, e, dmg, { armorPiercing: true, sourceTowerId: null });
      if (e.dead) continue;
      if (!e.rootImmune) e.rootUntil = Math.max(e.rootUntil, now + stunDur);
      if (e.burnUntil > now) e.burnDps = Math.max(e.burnDps, burnDps);
      else e.burnDps = burnDps;
      e.burnUntil = now + burnDur;
    }
    state.events.push({ type: 'spellCast', spell: 'nova', x: cx, z: cz, angle: 0 });
    return true;
  }

  if (spell === 'bloodmoon') {
    state.bloodMoonUntil = state.clock + bloodMoonDurationFor(state.meta.bloodMoonDuration ?? 0);
    state.events.push({ type: 'spellCast', spell: 'bloodmoon', x: cx, z: cz, angle: 0 });
    return true;
  }

  // Crimson Swoop: align the crescent tangent to the nearest road segment.
  const lanes = getMapLanes(state.map);
  const nearest = nearestLanePoint(lanes, cx, cz);
  const angle = nearest.angle;
  const halfLen = swoopHalfLengthFor(sp);
  const halfWid = swoopHalfWidthFor(sp);
  const dmg = swoopDamageFor(sp);
  const threshold = swoopThresholdFor(state.meta.executeThreshold ?? 0);
  const sinA = Math.sin(angle);
  const cosA = Math.cos(angle);
  const hits = state.enemies.filter((e) => {
    if (e.dead) return false;
    const dx = e.x - cx;
    const dz = e.z - cz;
    const fwd = dx * sinA + dz * cosA; // along the arc's +Z axis
    const side = dx * cosA - dz * sinA; // along local +X
    const nx = fwd / halfLen;
    const nz = side / halfWid;
    return nx * nx + nz * nz <= 1;
  });
  for (const e of hits) {
    if (e.dead) continue;
    applyDamage(state, e, dmg, { armorPiercing: true, sourceTowerId: null });
    if (!e.dead && e.hp / e.maxHp < threshold) {
      executeEnemy(state, e, null);
    }
  }

  state.events.push({ type: 'spellCast', spell: 'swoop', x: cx, z: cz, angle });
  return true;
}
