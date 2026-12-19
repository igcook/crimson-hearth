import {
  BUILDINGS,
  TARGETING_DESCRIPTIONS,
  TARGETING_LABELS,
  TOWERS,
  TOWER_ORDER,
  getTowerLevelDef,
  getTowerLevelDefFromState,
} from '../data/balance';
import type { Engine } from '../render/engine';
import { civicNextCost, towerBuildCost, towerSellQuote, towerUpgradeCost } from '../sim/gameState';
import type {
  GameState,
  TowerBranch,
  TowerBranchDef,
  TowerLevelDef,
  TowerState,
  TowerType,
} from '../types';
import { icon } from './icons';

export type RadialMode = 'none' | 'build' | 'tower' | 'village';

export interface RadialActions {
  build(plotId: string, type: TowerType): void;
  upgrade(towerId: string): void;
  specialize(towerId: string, branch: TowerBranch): void;
  cycleTargeting(towerId: string): void;
  sell(towerId: string): void;
  civic(plotId: string): void;
  /** Show a 3D translucent range ring on the ground plane. */
  previewRange(x: number, z: number, radius: number, color: string): void;
  /** Hide the radial menu's range preview (main decides if another indicator remains). */
  hideRangePreview(): void;
  sfxClick(): void;
}

/* ================================================================== */
/* Layout constants (CSS px, relative to the projected plot anchor)   */
/* ================================================================== */

/** Base clearance kept below the top HUD chrome and above the bottom spell bar. Refined every refresh from the real HUD rects. */
const SAFE_TOP = 84;
const SAFE_BOTTOM = 94;
/** Gap between measured HUD rects and radial chrome. */
const HUD_GAP = 10;
/** Build ring: 7 sigils on two arcs (Core 3 top, Arcane 4 bottom). */
const BUILD_R = 132;
const BUILD_RING = 170;
const BUILD_EXT = 174;
/** Tower ring: upgrade / 3A+3B / target / sell around the hub. */
const TOWER_R = 118;
const TOWER_RING = 152;
const TOWER_EXT = 158;
const PANEL_GAP = 10;
const PANEL_W = 318;
const TIP_W = 300;
const VILLAGE_W = 348;
const DEG = Math.PI / 180;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function polar(deg: number, r: number): { x: number; y: number } {
  return { x: Math.cos(deg * DEG) * r, y: Math.sin(deg * DEG) * r };
}

/** Slot positions for the 7 build sigils: top arc = Core (spire, cauldron, obelisk), bottom arc = Arcane (ray, coil, ballista, furnace). */
const BUILD_POS: Record<TowerType, { x: number; y: number }> = {
  spire: polar(-148, BUILD_R),
  cauldron: polar(-90, BUILD_R),
  obelisk: polar(-32, BUILD_R),
  beam: polar(32, BUILD_R),
  tesla: polar(71.3, BUILD_R),
  ballista: polar(109.7, BUILD_R),
  furnace: polar(148, BUILD_R),
};

const TOWER_POS = {
  upgrade: polar(-90, TOWER_R),
  branchA: polar(-142, TOWER_R),
  branchB: polar(-38, TOWER_R),
  target: polar(148, TOWER_R),
  sell: polar(32, TOWER_R),
};

/* ================================================================== */
/* Pure formatting / stat helpers (all undefined-safe)                 */
/* ================================================================== */

function fmt(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return '0';
  const f = 10 ** digits;
  const r = Math.round(n * f) / f;
  return Number.isInteger(r) ? String(r) : r.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
}

function pct(x: number | undefined | null): string {
  return `${Math.round((x ?? 0) * 100)}%`;
}

function esc(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortTowerName(type: TowerType): string {
  const map: Record<TowerType, string> = {
    spire: 'Spire',
    cauldron: 'Cauldron',
    obelisk: 'Obelisk',
    beam: 'Ray',
    tesla: 'Coil',
    ballista: 'Ballista',
    furnace: 'Furnace',
  };
  return map[type] ?? TOWERS[type].name;
}

function shortBranchName(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first || name;
}

function effectiveRange(state: GameState, def: TowerLevelDef): number {
  return def.range * (1 + (state.meta?.towerRange ?? 0));
}

/** Headline damage per second: damage × fireRate (volley-adjusted for burst snipers; beam DPS = damage × 1). */
function dpsOf(def: TowerLevelDef): number {
  const burst = def.burstCount && def.burstCount > 1 ? def.burstCount : 1;
  return (def.damage ?? 0) * (def.fireRate ?? 0) * burst;
}

function dpsUnitLabel(type: TowerType): string {
  const kind = TOWERS[type].targetKind;
  return kind === 'beam' || kind === 'cone' ? 'DPS/s' : 'DPS';
}

interface Metric {
  key: string;
  label: string;
  value: number;
  text: string;
}

function metricsFor(type: TowerType, def: TowerLevelDef): Metric[] {
  const kind = TOWERS[type].targetKind;
  const out: Metric[] = [];
  const add = (key: string, label: string, value: number, text: string): void => {
    out.push({ key, label, value, text });
  };
  if (kind === 'support') {
    add('range', 'Aura', def.range, `${fmt(def.range)}u`);
    if (def.damageAmp) add('amp', 'Amp', def.damageAmp, `+${pct(def.damageAmp)}`);
    if (def.slowPct) add('slow', 'Slow', def.slowPct, pct(def.slowPct));
    if (def.titheBonus) add('tithe', 'Tithe', def.titheBonus, `+${pct(def.titheBonus)}`);
    if (def.beaconAttackSpeed) add('speed', 'Ally Spd', def.beaconAttackSpeed, `+${pct(def.beaconAttackSpeed)}`);
    return out;
  }
  const dps = dpsOf(def);
  const critText = (): string => `${pct(def.critChance)} ×${fmt(def.critMult ?? 1.6, 2)}`;
  switch (kind) {
    case 'beam':
      add('dps', 'Base DPS', def.damage, `${fmt(def.damage)}/s`);
      add('peak', 'Peak DPS', def.damage * (1 + (def.rampMax ?? 0)), `${fmt(def.damage * (1 + (def.rampMax ?? 0)))}/s`);
      if (def.rampMax) add('ramp', 'Ramp Cap', def.rampMax, `+${pct(def.rampMax)}`);
      if (def.rampPerSec) add('ramprate', 'Ramp', def.rampPerSec, `+${pct(def.rampPerSec)}/s`);
      add('range', 'Range', def.range, `${fmt(def.range)}u`);
      if (def.beamWidth) add('width', 'Width', def.beamWidth, `${fmt(def.beamWidth, 2)}u`);
      if (def.multiTargets && def.multiTargets > 1) add('strands', 'Strands', def.multiTargets, `${def.multiTargets}`);
      if (def.critChance) add('crit', 'Crit', def.critChance, critText());
      break;
    case 'cone':
      add('dps', 'DPS', dps, `${fmt(dps)}/s`);
      add('tick', 'Tick', def.damage, fmt(def.damage));
      add('rate', 'Ticks', def.fireRate, `${fmt(def.fireRate)}/s`);
      add('range', 'Range', def.range, `${fmt(def.range)}u`);
      if (def.coneAngle) add('arc', 'Arc', def.coneAngle, `${fmt(def.coneAngle)}°`);
      if (def.burnDps) add('burn', 'Burn', def.burnDps, `${fmt(def.burnDps)}/s`);
      if (def.armorShred) add('shred', 'Melt', def.armorShred, `-${fmt(def.armorShred)} armor`);
      if (def.slowAmount) add('slow', 'Slow', def.slowAmount, pct(def.slowAmount));
      break;
    case 'chain':
      add('dps', 'DPS', dps, `${fmt(dps)}/s`);
      add('dmg', 'Dmg', def.damage, fmt(def.damage));
      add('rate', 'Rate', def.fireRate, `${fmt(def.fireRate)}/s`);
      add('range', 'Range', def.range, `${fmt(def.range)}u`);
      if (def.chainCount) add('chains', 'Chains', def.chainCount, `${def.chainCount}`);
      if (def.chainFalloff) add('falloff', 'Falloff', def.chainFalloff, pct(def.chainFalloff));
      if (def.stunChance) add('stun', 'Stun', def.stunChance, `${pct(def.stunChance)} · ${fmt(def.stunDuration ?? 0)}s`);
      if (def.bleedDps) add('bleed', 'Bleed', def.bleedDps, `${fmt(def.bleedDps)}/s`);
      if (def.critChance) add('crit', 'Crit', def.critChance, critText());
      break;
    case 'sniper':
      add('dps', 'DPS', dps, `${fmt(dps)}/s`);
      add('dmg', 'Dmg', def.damage, fmt(def.damage));
      add('rate', 'Rate', def.fireRate, `${fmt(def.fireRate)}/s`);
      add('range', 'Range', def.range, `${fmt(def.range)}u`);
      if (def.pierceCount && def.pierceCount > 1) add('pierce', 'Pierce', def.pierceCount, `${def.pierceCount}`);
      if (def.burstCount && def.burstCount > 1) add('burst', 'Burst', def.burstCount, `${def.burstCount}×`);
      if (def.critChance) add('crit', 'Crit', def.critChance, critText());
      if (def.rootDuration) add('root', 'Root', def.rootDuration, `${fmt(def.rootDuration)}s`);
      break;
    default:
      add('dps', 'DPS', dps, `${fmt(dps)}/s`);
      add('dmg', 'Dmg', def.damage, fmt(def.damage));
      add('rate', 'Rate', def.fireRate, `${fmt(def.fireRate)}/s`);
      add('range', 'Range', def.range, `${fmt(def.range)}u`);
      if (def.splashRadius) add('splash', 'Splash', def.splashRadius, `${fmt(def.splashRadius)}u`);
      if (def.batCount) add('bats', 'Bats', def.batCount, `${def.batCount}×`);
      if (def.bleedDps) add('bleed', 'Bleed', def.bleedDps, `${fmt(def.bleedDps)}/s`);
      if (def.poolDps) add('pool', 'Pool', def.poolDps, `${fmt(def.poolDps)}/s`);
      if (def.slowAmount) add('slow', 'Slow', def.slowAmount, pct(def.slowAmount));
      if (def.snareDuration) add('snare', 'Snare', def.snareDuration, `${fmt(def.snareDuration, 2)}s`);
      if (def.critChance) add('crit', 'Crit', def.critChance, critText());
      break;
  }
  return out;
}

/** Special traits / mechanics as readable bullet lines. Undefined fields are simply skipped. */
function traitsFor(type: TowerType, def: TowerLevelDef): string[] {
  const t: string[] = [];
  const kind = TOWERS[type].targetKind;
  if (def.armorPiercing) t.push('Armor-piercing — ignores enemy armor');
  if (def.bonusVsArmored) t.push(`+${pct(def.bonusVsArmored)} damage vs armored & aura foes`);
  if (kind === 'support') {
    if (def.damageAmp) t.push(`Cursed foes take +${pct(def.damageAmp)} damage`);
    if (def.slowPct) t.push(`Enemies inside aura are ${pct(def.slowPct)} slower`);
    if (def.titheBonus) t.push(`+${pct(def.titheBonus)} Blood from kills inside the aura`);
    if (def.beaconAttackSpeed) t.push(`Allied towers: +${pct(def.beaconAttackSpeed)} attack speed & immune to Holy Aura`);
    return t;
  }
  if (def.splashRadius) {
    t.push(`Lobbed splash — ${fmt(def.splashRadius)}u radius${def.flightTime ? ` (${fmt(def.flightTime, 2)}s flight)` : ''}`);
  }
  if (def.batCount) t.push(`${def.batCount} homing bats per volley, up to ${def.batCount} targets`);
  if (def.bleedDps) t.push(`Bleed ${fmt(def.bleedDps)}/s for ${fmt(def.bleedDuration ?? 3)}s (ignores armor)`);
  if (def.poolRadius || def.poolDps) {
    t.push(`Miasma pool ${fmt(def.poolRadius ?? 0)}u: ${fmt(def.poolDps ?? 0)}/s for ${fmt(def.poolDuration ?? 0)}s (ignores armor)`);
  }
  if (def.slowAmount) t.push(`${pct(def.slowAmount)} slow for ${fmt(def.slowDuration ?? 0)}s`);
  if (def.snareDuration) t.push(`Snares for ${fmt(def.snareDuration, 2)}s within ${fmt(def.snareRadius ?? 0)}u of center`);
  if (kind === 'beam') {
    if (def.rampPerSec || def.rampMax) t.push(`Ramps +${pct(def.rampPerSec ?? 0)}/s while locked on, up to +${pct(def.rampMax ?? 0)}`);
    if (def.multiTargets && def.multiTargets > 1) {
      t.push(`${def.multiTargets} simultaneous beams at up to ${def.multiTargets} targets`);
    } else if ((def.pierceCount ?? 0) > 1) {
      t.push(
        (def.pierceCount ?? 0) >= 50
          ? `Beam pierces every enemy in a ${fmt(def.beamWidth ?? 0)}u line`
          : `Beam pierces ${def.pierceCount} enemies`,
      );
    } else if (def.beamWidth) {
      t.push(`Beam width ${fmt(def.beamWidth, 2)}u`);
    }
    if (def.armorShredPerSec) t.push(`Melts ${fmt(def.armorShredPerSec)} armor/s while beamed`);
    if (def.burnDps) t.push(`Ignites for ${fmt(def.burnDps)}/s over ${fmt(def.burnDuration ?? 0)}s`);
  }
  if (kind === 'chain') {
    if (def.chainCount) {
      t.push(`Arcs to ${def.chainCount} extra foes within ${fmt(def.chainRadius ?? 0)}u (${pct(def.chainFalloff ?? 0)} falloff per jump)`);
    }
    if (def.stunChance) t.push(`${pct(def.stunChance)} chance to stun for ${fmt(def.stunDuration ?? 0)}s`);
  }
  if (kind === 'sniper') {
    if ((def.pierceCount ?? 0) > 1) t.push(`Bolts pierce ${def.pierceCount} enemies`);
    if (def.rootDuration) t.push(`Roots hit enemies for ${fmt(def.rootDuration)}s`);
    if (def.pullBack) t.push(`Drags enemies ${fmt(def.pullBack)}u back down the road`);
    if (def.burstCount && def.burstCount > 1) {
      t.push(`Fires a ${def.burstCount}-bolt burst every ${fmt(1 / Math.max(def.fireRate ?? 0.01, 0.01), 2)}s`);
    }
  }
  if (kind === 'cone') {
    if (def.coneAngle) t.push(`${fmt(def.coneAngle)}° cone (${fmt(def.range)}u reach)`);
    if (def.burnDps) t.push(`Ignites for ${fmt(def.burnDps)}/s over ${fmt(def.burnDuration ?? 0)}s`);
    if (def.armorShred) t.push(`Melts ${fmt(def.armorShred)} armor for 3s`);
    if (def.slowAmount) t.push(`Choking ash slows by ${pct(def.slowAmount)} for ${fmt(def.slowDuration ?? 0)}s`);
  }
  if (def.critChance) t.push(`${pct(def.critChance)} crit chance for ×${fmt(def.critMult ?? 1.6, 2)} damage`);
  return t;
}

interface Tile {
  label: string;
  value: string;
  hot: boolean;
}

const TILE_LABELS: Record<string, string> = {
  dps: 'DPS',
  peak: 'Peak/s',
  range: 'RANGE',
  width: 'WIDTH',
  strands: 'BEAMS',
  tick: 'TICK',
  rate: 'RATE',
  arc: 'ARC',
  dmg: 'DMG',
  chains: 'CHAINS',
  pierce: 'PIERCE',
  burst: 'BURST',
  amp: 'AMP',
  slow: 'SLOW',
  tithe: 'TITHE',
  speed: 'ALLY',
  splash: 'SPLASH',
  bats: 'BATS',
  pool: 'POOL',
};

function tilesFor(type: TowerType, def: TowerLevelDef): Tile[] {
  const kind = TOWERS[type].targetKind;
  const list = metricsFor(type, def);
  const byKey = new Map(list.map((m) => [m.key, m] as const));
  let keys: string[];
  switch (kind) {
    case 'support':
      keys = ['range', 'amp', 'slow', 'tithe', 'speed'];
      break;
    case 'beam':
      keys = ['dps', 'peak', 'range', 'width', 'strands'];
      break;
    case 'cone':
      keys = ['dps', 'tick', 'rate', 'range', 'arc'];
      break;
    case 'chain':
      keys = ['dps', 'dmg', 'rate', 'range', 'chains'];
      break;
    case 'sniper':
      keys = ['dps', 'dmg', 'rate', 'range', def.burstCount && def.burstCount > 1 ? 'burst' : 'pierce'];
      break;
    case 'lob':
      keys = ['dps', 'dmg', 'rate', 'range', 'splash'];
      break;
    default:
      keys = ['dps', 'dmg', 'rate', 'range', def.batCount ? 'bats' : 'dps'];
      break;
  }
  const out: Tile[] = [];
  const seen = new Set<string>();
  for (const k of keys) {
    if (seen.has(k)) continue;
    const m = byKey.get(k);
    if (!m) continue;
    seen.add(k);
    let label: string;
    if (k === 'dps') label = kind === 'beam' || kind === 'cone' ? 'DPS/s' : 'DPS';
    else if (k === 'range' && kind === 'support') label = 'AURA';
    else if (k === 'rate' && kind === 'cone') label = 'TICKS/s';
    else label = TILE_LABELS[k] ?? m.label.toUpperCase();
    out.push({ label, value: m.text, hot: out.length === 0 });
    if (out.length >= 5) break;
  }
  return out;
}

/* ================================================================== */
/* HTML fragment builders                                              */
/* ================================================================== */

function tipWrap(accent: string, inner: string): string {
  return `<div class="rm-tip-in" style="--acc:${accent}">${inner}</div>`;
}

function tilesHtml(tiles: Tile[]): string {
  if (!tiles.length) return '';
  return `<div class="rm-tip-tiles">${tiles
    .map(
      (t, i) =>
        `<div class="rm-tile${i === 0 ? ' hot' : ''}"><span class="rm-tile-v">${esc(t.value)}</span><span class="rm-tile-l">${esc(t.label)}</span></div>`,
    )
    .join('')}</div>`;
}

function traitsHtml(traits: string[]): string {
  if (!traits.length) return '';
  return `<div class="rm-tip-traits">${traits.map((t) => `<span class="rm-trait">${esc(t)}</span>`).join('')}</div>`;
}

function branchRowHtml(tag: string, b: TowerBranchDef): string {
  return `<div class="rm-tip-branch"><span class="rm-tb-tag">${tag}</span><span class="rm-tb-name">${esc(b.name)}</span><span class="rm-tb-badge">${esc(b.perkBadge)}</span></div>`;
}

function buildTipHtml(state: GameState, type: TowerType): string {
  const base = TOWERS[type];
  const def = base.levels.lv1;
  const cost = towerBuildCost(state, type);
  const traits = traitsFor(type, def);
  const foot =
    state.blood >= cost
      ? `Click to build for ${cost} Blood`
      : `Needs ${Math.max(0, Math.ceil(cost - state.blood))} more Blood`;
  return tipWrap(
    base.accent,
    `
    <div class="rm-tip-head">
      <span class="rm-tip-ico">${icon(type)}</span>
      <div class="rm-tip-headtext">
        <div class="rm-tip-title">${esc(base.name)}</div>
        <div class="rm-tip-sub">${esc(base.role)}</div>
      </div>
      <span class="rm-tip-cost">${icon('blood')}${cost}</span>
    </div>
    <p class="rm-tip-desc">${esc(base.description)}</p>
    ${tilesHtml(tilesFor(type, def))}
    ${traitsHtml(traits)}
    <div class="rm-tip-branches">
      <div class="rm-tip-branches-h">Level 3 Specializations</div>
      ${branchRowHtml('3A', base.levels.branchA)}
      ${branchRowHtml('3B', base.levels.branchB)}
    </div>
    <div class="rm-tip-foot">${foot} · ${esc(def.blurb)}</div>`,
  );
}

function buildDefaultTipHtml(state: GameState): string {
  return tipWrap(
    '#FFD166',
    `
    <div class="rm-tip-head">
      <span class="rm-tip-ico">${icon('blood')}</span>
      <div class="rm-tip-headtext">
        <div class="rm-tip-title">Build a Tower</div>
        <div class="rm-tip-sub">Hover a sigil to preview range &amp; stats</div>
      </div>
    </div>
    <p class="rm-tip-desc">Seven dark arts await. Core sigils cover single targets, splash and support; Arcane sigils bring beams, chain lightning, snipers and flame.</p>
    <div class="rm-tip-rows">
      <span><b>Core</b> Spire · Cauldron · Obelisk</span>
      <span><b>Arcane</b> Crimson Ray · Stormfang Coil · Bone Ballista · Bloodflame Furnace</span>
      <span><b>Blood</b> You hold ${Math.floor(state.blood)} Blood. Every tower can be upgraded to Lv. 2 and then specialized into 3A or 3B.</span>
    </div>
    <div class="rm-tip-foot">Darkened sigils can still be inspected and range-previewed. Right-click or Esc closes this ring.</div>`,
  );
}

function upgradeTipHtml(type: TowerType, next: TowerLevelDef, cost: number | null): string {
  const base = TOWERS[type];
  return tipWrap(
    base.accent,
    `
    <div class="rm-tip-head">
      <span class="rm-tip-ico">${icon('up')}</span>
      <div class="rm-tip-headtext">
        <div class="rm-tip-title">${esc(next.name)}</div>
        <div class="rm-tip-sub">Upgrade · Level 2</div>
      </div>
      <span class="rm-tip-cost">${icon('blood')}${cost ?? '—'}</span>
    </div>
    <p class="rm-tip-desc">${esc(next.blurb)}</p>
    ${tilesHtml(tilesFor(type, next))}
    ${traitsHtml(traitsFor(type, next))}
    <div class="rm-tip-foot">${cost === null ? 'Upgrade unavailable.' : `Click the Upgrade sigil to pay ${cost} Blood.`}</div>`,
  );
}

function branchTipHtml(
  type: TowerType,
  letter: TowerBranch,
  bdef: TowerBranchDef,
  lvl: TowerLevelDef,
  cost: number | null,
): string {
  const base = TOWERS[type];
  return tipWrap(
    base.accent,
    `
    <div class="rm-tip-head">
      <span class="rm-tip-ico">${icon(letter === 'A' ? 'branchA' : 'branchB')}</span>
      <div class="rm-tip-headtext">
        <div class="rm-tip-title">${esc(bdef.name)}</div>
        <div class="rm-tip-sub">Level 3${letter} Specialization</div>
      </div>
      <span class="rm-tip-cost">${icon('blood')}${cost ?? '—'}</span>
    </div>
    <span class="rm-tip-badge">${esc(bdef.perkBadge)}</span>
    <p class="rm-tip-desc">${esc(bdef.description)}</p>
    ${tilesHtml(tilesFor(type, lvl))}
    ${traitsHtml(traitsFor(type, lvl))}
    <div class="rm-tip-foot">${cost === null ? 'Specialization unavailable.' : `Click to specialize for ${cost} Blood.`} ${esc(lvl.blurb)}</div>`,
  );
}

function targetingTipHtml(tower: TowerState): string {
  const modes = Object.keys(TARGETING_LABELS) as (keyof typeof TARGETING_LABELS)[];
  const rows = modes
    .map((mode) => {
      const on = mode === tower.targeting;
      return `<span class="${on ? 'on' : ''}"><b>${esc(TARGETING_LABELS[mode])}</b>${on ? '◂ current — ' : ''}${esc(TARGETING_DESCRIPTIONS[mode])}</span>`;
    })
    .join('');
  return tipWrap(
    '#FFD166',
    `
    <div class="rm-tip-head">
      <span class="rm-tip-ico">${icon('target')}</span>
      <div class="rm-tip-headtext">
        <div class="rm-tip-title">Targeting Priority</div>
        <div class="rm-tip-sub">Currently: ${esc(TARGETING_LABELS[tower.targeting])}</div>
      </div>
    </div>
    <p class="rm-tip-desc">Click to cycle how this tower picks its target. Disruptor hunts aura enemies (Witch Hunters, Chaplains, Inquisitors) first.</p>
    <div class="rm-tip-rows">${rows}</div>
    <div class="rm-tip-foot">Click the Targeting sigil to cycle priority.</div>`,
  );
}

function sellTipHtml(state: GameState, tower: TowerState, cur: TowerLevelDef, refund: number): string {
  const base = TOWERS[tower.type];
  const lvl =
    tower.level === 3 ? `Level 3${tower.branch ?? ''}` : tower.level === 2 ? 'Level 2' : 'Level 1';
  return tipWrap(
    '#FF8A9C',
    `
    <div class="rm-tip-head">
      <span class="rm-tip-ico">${icon('sell')}</span>
      <div class="rm-tip-headtext">
        <div class="rm-tip-title">Sell Tower</div>
        <div class="rm-tip-sub">${esc(base.name)} · ${lvl}</div>
      </div>
      <span class="rm-tip-cost">+${refund}</span>
    </div>
    <p class="rm-tip-desc">Dismantle ${esc(cur.name)} and recover ${refund} Blood of the ${tower.invested} Blood invested.</p>
    <div class="rm-tip-rows">
      <span><b>Kills</b> ${tower.kills ?? 0}</span>
      <span><b>Shots fired</b> ${tower.shotsFired ?? 0}</span>
      <span><b>Refund now</b> +${refund} Blood${state.blood !== undefined ? ` (you hold ${Math.floor(state.blood)})` : ''}</span>
    </div>
    <div class="rm-tip-foot">Click to sell. This cannot be undone.</div>`,
  );
}

/** Current → candidate stat deltas + newly gained traits, capped for a compact preview block. */
function deltaHtml(type: TowerType, from: TowerLevelDef, to: TowerLevelDef): string {
  const cur = new Map(metricsFor(type, from).map((m) => [m.key, m] as const));
  const nxt = metricsFor(type, to);
  const rows: string[] = [];
  const MAX_ROWS = 5;
  for (const m of nxt) {
    const c = cur.get(m.key);
    if (!c) continue;
    if (Math.abs(m.value - c.value) < 1e-6) continue;
    if (rows.length >= MAX_ROWS) break;
    const up = m.value > c.value;
    const diff = c.value !== 0 ? Math.round(((m.value - c.value) / Math.abs(c.value)) * 100) : 100;
    const diffTxt = c.value !== 0 ? `${up ? '+' : ''}${diff}%` : 'NEW';
    rows.push(
      `<div class="rm-delta"><span class="lbl">${esc(m.label)}</span><span class="old">${esc(c.text)}</span><span class="arr">→</span><span class="new">${esc(m.text)}</span><span class="${up ? 'up' : 'down'}">${esc(diffTxt)}</span></div>`,
    );
  }
  for (const m of nxt) {
    if (cur.has(m.key)) continue;
    if (rows.length >= MAX_ROWS) break;
    rows.push(
      `<div class="rm-delta"><span class="lbl">${esc(m.label)}</span><span class="new">${esc(m.text)}</span><span class="up">NEW</span></div>`,
    );
  }
  const curTraits = new Set(traitsFor(type, from));
  const added = traitsFor(type, to).filter((t) => !curTraits.has(t));
  if (rows.length === 0 && added.length === 0) {
    return `<div class="rm-next-empty">No headline stat changes — improvements are tactical.</div>`;
  }
  return `<div class="rm-deltas">${rows.join('')}</div>${
    added.length
      ? `<div class="rm-newtraits">${added
          .slice(0, 3)
          .map((t) => `<span class="rm-newtrait">${esc(t)}</span>`)
          .join('')}${added.length > 3 ? `<span class="rm-newtrait">+${added.length - 3} more</span>` : ''}</div>`
      : ''
  }`;
}

/** Big headline stat block for the tower dossier (support towers show aura radius + values). */
function bigStatHtml(type: TowerType, def: TowerLevelDef): string {
  const kind = TOWERS[type].targetKind;
  if (kind === 'support') {
    const bits: string[] = [];
    if (def.damageAmp) bits.push(`+${pct(def.damageAmp)} amp`);
    if (def.slowPct) bits.push(`${pct(def.slowPct)} slow`);
    if (def.titheBonus) bits.push(`+${pct(def.titheBonus)} tithe`);
    if (def.beaconAttackSpeed) bits.push(`+${pct(def.beaconAttackSpeed)} ally spd`);
    return `<div class="rm-big"><div class="rm-big-val">${fmt(def.range)}u</div><div class="rm-big-label">Aura</div><div class="rm-big-sub">${esc(bits.join(' · '))}</div></div>`;
  }
  let sub: string;
  if (kind === 'beam') sub = `${fmt(def.damage)}/s base · max +${pct(def.rampMax)}`;
  else if (kind === 'cone') sub = `${fmt(def.damage)} dmg × ${fmt(def.fireRate)} ticks/s`;
  else {
    const burst = def.burstCount && def.burstCount > 1 ? def.burstCount : 1;
    sub =
      burst > 1
        ? `${fmt(def.damage)} dmg × ${burst} bolts × ${fmt(def.fireRate)}/s`
        : `${fmt(def.damage)} dmg × ${fmt(def.fireRate)}/s`;
  }
  return `<div class="rm-big"><div class="rm-big-val" data-live="dps">${fmt(dpsOf(def))}</div><div class="rm-big-label">${dpsUnitLabel(type)}</div><div class="rm-big-sub">${esc(sub)}</div></div>`;
}

interface BtnOpts {
  x: number;
  y: number;
  i: number;
  accent: string;
  iconName: string;
  label: string;
  action: string;
  arg?: string;
  hover: string;
  cost?: number | null;
  sub?: string;
  tag?: string;
  cls?: string;
  poor?: boolean;
  hardDisabled?: boolean;
  tip?: boolean;
  ariaLabel: string;
}

function ringBtnHtml(o: BtnOpts): string {
  const disabled = !!o.hardDisabled;
  const cls = [
    'rm-btn',
    'rm-btn-sm',
    o.cls ?? '',
    o.poor ? 'unaffordable' : '',
    disabled ? 'is-disabled' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const hasCost = o.cost !== undefined && o.cost !== null;
  return `<button class="${cls}" style="left:${o.x.toFixed(1)}px;top:${o.y.toFixed(1)}px;--acc:${o.accent};--i:${o.i}" data-action="${o.action}"${
    o.arg ? ` data-arg="${o.arg}"` : ''
  } data-hover="${o.hover}"${disabled ? ' data-disabled="1" aria-disabled="true"' : ''}${
    o.tip === false ? ' data-tip="0"' : ''
  } type="button" aria-label="${esc(o.ariaLabel)}">${o.tag ? `<span class="rm-btn-tag">${esc(o.tag)}</span>` : ''}<span class="rm-btn-ico">${icon(
    o.iconName,
  )}</span><span class="rm-btn-label">${esc(o.label)}</span>${
    hasCost ? `<span class="rm-btn-cost">${icon('blood')}${o.cost}</span>` : ''
  }${o.sub ? `<span class="rm-btn-sub">${esc(o.sub)}</span>` : ''}</button>`;
}

function hubCloseHtml(i: number): string {
  return `<button class="rm-x rm-hub-x" style="--i:${i}" data-action="close" type="button" title="Close (Esc)" aria-label="Close">${icon('close')}</button>`;
}

/* ================================================================== */
/* Injected stylesheet (scoped under #radial-root)                    */
/* ================================================================== */

const RADIAL_CSS = `
#radial-root, #radial-root *, #radial-root *::before, #radial-root *::after { box-sizing: border-box; }
#radial-root .rm-layer { position: absolute; inset: 0; pointer-events: none; }
#radial-root .rm-wrap {
  position: fixed; left: 0; top: 0; width: 0; height: 0; pointer-events: none; z-index: 1;
  --rm-gold: #c9a24d; --rm-gold-b: #ffd166; --rm-text: #f1e8d8;
  --rm-serif: Georgia, 'Palatino Linotype', 'Book Antiqua', 'Times New Roman', serif;
  --rm-sans: 'Segoe UI', 'Trebuchet MS', system-ui, sans-serif;
  font-family: var(--rm-sans); color: var(--rm-text); line-height: 1.3; text-align: left;
  -webkit-font-smoothing: antialiased; letter-spacing: normal;
}

/* ---- Connector stem from clamped anchor to the plot ---- */
#radial-root .rm-stem {
  position: absolute; left: 0; top: 0; height: 2px; margin-top: -1px; width: 0; transform-origin: 0 50%;
  background: repeating-linear-gradient(90deg, rgba(255,209,102,.85) 0 6px, rgba(255,209,102,0) 6px 12px);
  opacity: .72; filter: drop-shadow(0 0 4px rgba(255,209,102,.55)); z-index: 0; pointer-events: none;
}
#radial-root .rm-stem::after {
  content: ''; position: absolute; right: -5px; top: -3px; width: 8px; height: 8px; border-radius: 50%;
  background: #ffd166; box-shadow: 0 0 10px rgba(255,209,102,.9), 0 0 2px #000;
}
#radial-root .rm-stem.off { display: none; }

/* ---- Ring backdrop ---- */
#radial-root .rm-ring {
  position: absolute; border-radius: 50%; pointer-events: none; z-index: 1;
  background: radial-gradient(circle, rgba(8,7,14,.74) 0%, rgba(8,7,14,.52) 46%, rgba(8,7,14,.24) 66%, rgba(8,7,14,0) 74%);
  border: 1px solid rgba(201,162,77,.42);
  box-shadow: 0 0 0 5px rgba(8,7,14,.28), 0 0 36px rgba(0,0,0,.62), inset 0 0 34px rgba(0,0,0,.55), inset 0 0 0 1px rgba(255,209,102,.06);
  animation: rmRingIn .24s ease-out backwards;
}
#radial-root .rm-ring::before { content: ''; position: absolute; inset: 13px; border-radius: 50%; border: 1px dashed rgba(201,162,77,.22); }
#radial-root .rm-ring::after {
  content: ''; position: absolute; inset: -9px; border-radius: 50%; pointer-events: none; opacity: .85;
  background: conic-gradient(from 0deg, transparent 0 9%, rgba(255,209,102,.5) 10%, transparent 11% 23%, rgba(255,209,102,.5) 24%, transparent 25% 36%, rgba(255,209,102,.5) 37%, transparent 38% 49%, rgba(255,209,102,.5) 50%, transparent 51% 61%, rgba(255,209,102,.5) 62%, transparent 63% 74%, rgba(255,209,102,.5) 75%, transparent 76% 86%, rgba(255,209,102,.5) 87%, transparent 88% 100%);
  -webkit-mask: radial-gradient(circle closest-side, transparent 95.5%, #000 96.5% 99%, transparent 99.6%);
  mask: radial-gradient(circle closest-side, transparent 95.5%, #000 96.5% 99%, transparent 99.6%);
  animation: rmSpin 48s linear infinite;
}

/* ---- Center hub ---- */
#radial-root .rm-hub {
  position: absolute; left: 0; top: 0; transform: translate(-50%, -50%); width: 86px; height: 86px; border-radius: 50%;
  z-index: 3; pointer-events: none; display: flex; flex-direction: column; align-items: center; justify-content: center;
  text-align: center; gap: 1px; padding: 4px 6px;
  background: radial-gradient(circle at 35% 28%, color-mix(in srgb, var(--acc, #ffd166) 18%, #2a2338) 0%, #0b0a13 74%);
  border: 2px solid color-mix(in srgb, var(--acc, #ffd166) 62%, #c9a24d);
  box-shadow: 0 0 22px color-mix(in srgb, var(--acc, #ffd166) 34%, transparent), inset 0 0 16px rgba(0,0,0,.7), 0 8px 18px rgba(0,0,0,.55);
  animation: rmPop .24s cubic-bezier(.2, 1.35, .4, 1) backwards;
}
#radial-root .rm-hub.rm-hub-sm { width: 76px; height: 76px; }
#radial-root .rm-hub-ico { color: var(--acc, #ffd166); line-height: 0; }
#radial-root .rm-hub-ico .svg-icon { width: 26px; height: 26px; filter: drop-shadow(0 0 6px color-mix(in srgb, var(--acc, #ffd166) 60%, transparent)); }
#radial-root .rm-hub-sm .rm-hub-ico .svg-icon { width: 21px; height: 21px; }
#radial-root .rm-hub-name {
  font-family: var(--rm-serif); font-size: 10.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase;
  color: #fff0da; max-width: 74px; line-height: 1.05; text-shadow: 0 1px 0 #000;
}
#radial-root .rm-hub-sm .rm-hub-name { font-size: 9.5px; max-width: 64px; }
#radial-root .rm-hub-sub { font-size: 8.5px; color: #bfb2a0; max-width: 72px; line-height: 1.1; letter-spacing: .03em; }

/* ---- Arc captions ---- */
#radial-root .rm-cap {
  position: absolute; top: 0; transform: translate(-50%, -50%); padding: 1px 7px; z-index: 5; pointer-events: none;
  font-size: 8px; font-weight: 800; letter-spacing: .18em; line-height: 14px; color: #e9d6a8; white-space: nowrap;
  background: linear-gradient(180deg, rgba(22,18,32,.97), rgba(8,7,14,.97));
  border: 1px solid rgba(201,162,77,.5); border-radius: 8px; box-shadow: 0 3px 8px rgba(0,0,0,.55);
}
#radial-root .rm-cap-arcane { color: #f0c8ff; border-color: rgba(190,130,255,.55); text-shadow: 0 0 8px rgba(190,120,255,.55); }

/* ---- Action buttons ---- */
#radial-root .rm-actions { position: absolute; left: 0; top: 0; width: 0; height: 0; z-index: 4; pointer-events: none; }
#radial-root .rm-btn {
  position: absolute; transform: translate(-50%, -50%); width: 62px; height: 62px; border-radius: 50%;
  padding: 5px 3px 4px; margin: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0;
  cursor: pointer; pointer-events: auto; text-align: center; font-family: var(--rm-sans); color: #f3e8d7;
  appearance: none; -webkit-appearance: none; -webkit-tap-highlight-color: transparent;
  background: radial-gradient(circle at 35% 26%, color-mix(in srgb, var(--acc, #ffd166) 22%, #2e2640) 0%, #15111f 52%, #090812 100%);
  border: 2px solid color-mix(in srgb, var(--acc, #ffd166) 44%, rgba(201,162,77,.78));
  box-shadow: 0 8px 16px rgba(0,0,0,.62), inset 0 0 14px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.08);
  transition: transform .14s cubic-bezier(.2, 1.3, .4, 1), border-color .14s, box-shadow .14s, filter .14s;
  animation: rmPop .26s cubic-bezier(.2, 1.35, .4, 1) backwards; animation-delay: calc(var(--i, 0) * 24ms);
}
#radial-root .rm-btn.rm-btn-lg { width: 62px; height: 62px; }
#radial-root .rm-btn.rm-btn-sm { width: 60px; height: 60px; }
#radial-root .rm-btn:hover, #radial-root .rm-btn:focus-visible {
  transform: translate(-50%, -50%) scale(1.11); border-color: var(--acc, #ffd166); z-index: 6; outline: none;
  box-shadow: 0 0 22px color-mix(in srgb, var(--acc, #ffd166) 54%, transparent), 0 8px 18px rgba(0,0,0,.65), inset 0 0 12px color-mix(in srgb, var(--acc, #ffd166) 20%, transparent);
}
#radial-root .rm-btn:active { transform: translate(-50%, -50%) scale(1.03); }
#radial-root .rm-btn:focus-visible { outline: 2px solid #ffd166; outline-offset: 2px; }
#radial-root .rm-btn-ico { color: var(--acc, #ffd166); line-height: 0; }
#radial-root .rm-btn-ico .svg-icon { width: 19px; height: 19px; display: block; filter: drop-shadow(0 0 5px color-mix(in srgb, var(--acc, #ffd166) 62%, transparent)); }
#radial-root .rm-btn-sm .rm-btn-ico .svg-icon { width: 17px; height: 17px; }
#radial-root .rm-btn-label {
  font-family: var(--rm-serif); font-size: 9.8px; font-weight: 700; letter-spacing: .035em; line-height: 1.04; text-transform: uppercase;
  color: #fff0da; max-width: 54px; margin-top: 1px; text-shadow: 0 1px 0 #000;
}
#radial-root .rm-btn-cost {
  display: inline-flex; align-items: center; gap: 2px; font-size: 11px; font-weight: 800; color: #ffd166;
  font-variant-numeric: tabular-nums; line-height: 1.1; margin-top: 1px;
}
#radial-root .rm-btn-cost .svg-icon { width: 10px; height: 10px; color: #ff4a66; }
#radial-root .rm-btn-sub {
  font-size: 8.5px; font-weight: 700; color: #ffe2a6; line-height: 1.08; max-width: 52px; margin-top: 1px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: .02em;
}
#radial-root .rm-btn-tag {
  position: absolute; top: -7px; left: 50%; transform: translateX(-50%); padding: 0 5px; pointer-events: none;
  font-size: 8px; font-weight: 800; letter-spacing: .08em; line-height: 13px; color: #1a0c10;
  background: linear-gradient(180deg, #ffe08a, #d99a2e); border: 1px solid #7a4d12; border-radius: 2px; white-space: nowrap;
}
#radial-root .rm-btn.unaffordable { filter: grayscale(.8) brightness(.6); border-color: rgba(150,140,130,.35); }
#radial-root .rm-btn.unaffordable:hover, #radial-root .rm-btn.unaffordable:focus-visible { filter: grayscale(.52) brightness(.8); }
#radial-root .rm-btn[aria-disabled='true'] { cursor: not-allowed; }

/* ---- Close buttons ---- */
#radial-root .rm-x {
  width: 26px; height: 26px; flex: none; display: grid; place-items: center; padding: 0; margin: 0; cursor: pointer;
  background: rgba(255,255,255,.04); border: 1px solid rgba(201,162,77,.38); color: #d9ccb9;
  transition: border-color .14s, color .14s, background .14s, box-shadow .14s;
}
#radial-root .rm-x .svg-icon { width: 12px; height: 12px; display: block; }
#radial-root .rm-x:hover, #radial-root .rm-x:focus-visible { border-color: #ff5a7a; color: #fff; background: rgba(255,90,122,.16); box-shadow: 0 0 12px rgba(255,90,122,.4); outline: none; }
#radial-root .rm-hub-x {
  position: absolute; left: 26px; top: -38px; width: 24px; height: 24px; border-radius: 50%; z-index: 6; pointer-events: auto;
  background: radial-gradient(circle at 35% 28%, #2c243c, #0c0a14); box-shadow: 0 4px 10px rgba(0,0,0,.6);
  animation: rmFadeIn .24s ease-out backwards; animation-delay: calc(var(--i, 0) * 24ms);
}
@keyframes rmFadeIn { from { opacity: 0; } to { opacity: 1; } }

/* ---- Settled state: stop replaying pop-in on state-driven rebuilds ---- */
#radial-root .rm-wrap.settled .rm-btn,
#radial-root .rm-wrap.settled .rm-hub,
#radial-root .rm-wrap.settled .rm-hub-x,
#radial-root .rm-wrap.settled .rm-ring,
#radial-root .rm-wrap.settled .rm-panel { animation: none !important; }

/* ================================================================== */
/* Panels (tower dossier + village card)                               */
/* ================================================================== */
#radial-root .rm-panel {
  position: absolute; left: 0; top: 0; width: 318px; max-width: calc(100vw - 16px); pointer-events: auto; z-index: 5;
  padding: 11px 12px 10px; color: var(--rm-text); font-family: var(--rm-sans, 'Segoe UI', system-ui, sans-serif);
  background: linear-gradient(165deg, rgba(24,21,36,.985) 0%, rgba(12,10,20,.985) 46%, rgba(7,6,12,.99) 100%);
  border: 1px solid rgba(201,162,77,.6);
  clip-path: polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px);
  box-shadow: inset 0 0 0 1px rgba(255,209,102,.06), inset 0 0 30px rgba(0,0,0,.35);
  filter: drop-shadow(0 14px 16px rgba(0,0,0,.6));
  animation: rmPanelIn .2s ease-out backwards;
  max-height: calc(100vh - 32px); overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;
  scrollbar-width: thin; scrollbar-color: rgba(201,162,77,.5) transparent;
}
#radial-root .rm-panel.off { display: none; }
#radial-root .rm-panel::-webkit-scrollbar { width: 6px; }
#radial-root .rm-panel::-webkit-scrollbar-thumb { background: rgba(201,162,77,.45); }
#radial-root .rm-panel::before {
  content: ''; position: absolute; left: 0; top: 0; width: 100%; height: 2px; pointer-events: none; z-index: 1;
  background: linear-gradient(90deg, transparent, var(--acc, #c9a24d) 28%, #ffd166 50%, var(--acc, #c9a24d) 72%, transparent);
  opacity: .9;
}
#radial-root .rm-panel.rm-village { width: 348px; }
#radial-root .rm-phead, #radial-root .rm-vhead { display: flex; align-items: flex-start; gap: 9px; }
#radial-root .rm-vhead { align-items: center; }
#radial-root .rm-pico {
  flex: 0 0 32px; width: 32px; height: 32px; display: grid; place-items: center; color: var(--acc, #ffd166);
  border: 1px solid color-mix(in srgb, var(--acc, #ffd166) 55%, #c9a24d);
  background: radial-gradient(circle at 35% 28%, #2c243c, #0c0a14); transform: rotate(45deg); margin: 4px 4px 0 6px;
  box-shadow: 0 0 10px color-mix(in srgb, var(--acc, #ffd166) 28%, transparent);
}
#radial-root .rm-vhead .rm-pico { margin: 2px 4px 0 6px; }
#radial-root .rm-pico .svg-icon { width: 18px; height: 18px; transform: rotate(-45deg); filter: drop-shadow(0 0 4px color-mix(in srgb, var(--acc, #ffd166) 55%, transparent)); }
#radial-root .rm-ptitle { flex: 1; min-width: 0; }
#radial-root .rm-pname { font-family: var(--rm-serif); font-size: 15.5px; font-weight: 700; line-height: 1.12; color: #fff1dd; letter-spacing: .02em; text-shadow: 0 1px 0 #000; }
#radial-root .rm-psub { margin-top: 2px; font-size: 9px; letter-spacing: .07em; text-transform: uppercase; color: #b6a996; line-height: 1.3; font-weight: 600; }

/* ---- Chips ---- */
#radial-root .rm-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
#radial-root .rm-chip {
  position: relative; display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; overflow: hidden;
  font-size: 9px; font-weight: 700; letter-spacing: .03em; line-height: 1.35; white-space: nowrap;
  border: 1px solid rgba(201,162,77,.3); background: rgba(255,255,255,.035); color: #d7cbb9; border-radius: 2px;
}
#radial-root .rm-chip .svg-icon { width: 10px; height: 10px; }
#radial-root .rm-chip b { font-weight: 800; color: #ffe2a6; font-variant-numeric: tabular-nums; }
#radial-root .rm-chip.off { display: none; }
#radial-root .rm-chip.chip-disabled { border-color: rgba(255,80,110,.65); background: rgba(255,30,66,.18); color: #ffc2cc; }
#radial-root .rm-chip.chip-disabled .svg-icon { color: #ff5a7a; }
#radial-root .rm-chip.chip-slow { border-color: rgba(190,140,255,.55); background: rgba(140,90,255,.15); color: #e3d3ff; }
#radial-root .rm-chip.chip-beacon { border-color: rgba(255,209,102,.6); background: rgba(255,209,102,.13); color: #ffe6a8; }
#radial-root .rm-chip.chip-ward { border-color: rgba(120,220,255,.5); background: rgba(120,220,255,.1); color: #d6f1ff; }
#radial-root .rm-chip.chip-ramp { border-color: rgba(255,110,90,.55); background: rgba(255,80,60,.13); color: #ffd5c2; padding-bottom: 4px; }
#radial-root .rm-ramp-bar {
  position: absolute; left: 0; bottom: 0; height: 2px; width: 0%; display: block;
  background: linear-gradient(90deg, #ffb347, #ff1e42); box-shadow: 0 0 6px #ff5a3a; transition: width .1s linear;
}

/* ---- Live stat panel ---- */
#radial-root .rm-now {
  margin-top: 8px; border: 1px solid rgba(201,162,77,.24); padding: 6px 8px 6px;
  background: linear-gradient(160deg, rgba(10,9,17,.74), rgba(6,5,11,.62)); display: flex; gap: 9px; align-items: stretch;
}
#radial-root .rm-big {
  flex: 0 0 88px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;
  padding: 2px 6px 2px 0; border-right: 1px solid rgba(201,162,77,.2);
}
#radial-root .rm-big-val {
  font-family: var(--rm-serif); font-size: 23px; font-weight: 700; line-height: 1; color: #ffe9b0;
  text-shadow: 0 0 14px color-mix(in srgb, var(--acc, #ffd166) 48%, transparent); font-variant-numeric: tabular-nums;
}
#radial-root .rm-big-label { font-size: 8px; font-weight: 800; letter-spacing: .14em; color: #ff8a9c; margin-top: 3px; text-transform: uppercase; }
#radial-root .rm-big-sub { font-size: 8px; color: #a5998a; line-height: 1.18; margin-top: 3px; }
#radial-root .rm-kv { flex: 1; min-width: 0; display: grid; grid-template-columns: 1fr 1fr; column-gap: 9px; row-gap: 1px; align-content: center; }
#radial-root .rm-kv-row {
  display: flex; justify-content: space-between; align-items: baseline; gap: 5px; font-size: 9.5px; line-height: 1.45;
  color: #a99d8d; border-bottom: 1px dotted rgba(201,162,77,.14); min-width: 0;
}
#radial-root .rm-kv-row span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#radial-root .rm-kv-row b { color: #f2e3c8; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }

/* ---- Next-level preview ---- */
#radial-root .rm-next {
  margin-top: 7px; border: 1px solid rgba(255,209,102,.34); padding: 6px 8px 6px;
  background: linear-gradient(160deg, rgba(46,34,22,.4), rgba(10,9,16,.62));
}
#radial-root .rm-next-head {
  display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; margin-bottom: 3px;
  font-family: var(--rm-serif); font-size: 10.6px; font-weight: 700; letter-spacing: .045em; text-transform: uppercase; color: #ffe8bd; line-height: 1.25;
}
#radial-root .rm-next-head span { min-width: 0; overflow-wrap: anywhere; }
#radial-root .rm-next-head small { flex: none; padding-top: 1px; font-family: var(--rm-sans); font-size: 7.8px; letter-spacing: .06em; color: #c9ab70; text-transform: uppercase; font-weight: 700; white-space: nowrap; }
#radial-root .rm-deltas { display: flex; flex-direction: column; gap: 1px; }
#radial-root .rm-delta { display: flex; align-items: baseline; gap: 4px; font-size: 9.5px; color: #a99d8d; line-height: 1.45; font-variant-numeric: tabular-nums; }
#radial-root .rm-delta .lbl { flex: 0 0 50px; color: #b9ad9e; letter-spacing: .04em; text-transform: uppercase; font-size: 8px; font-weight: 800; }
#radial-root .rm-delta .old { color: #8f8477; }
#radial-root .rm-delta .arr { color: #7c705f; }
#radial-root .rm-delta .new { color: #fff0d2; font-weight: 700; }
#radial-root .rm-delta .up, #radial-root .rm-delta .down { margin-left: auto; font-weight: 800; font-size: 8.5px; padding-left: 4px; }
#radial-root .rm-delta .up { color: #8dffb0; }
#radial-root .rm-delta .down { color: #ff8a9c; }
#radial-root .rm-newtraits { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 4px; }
#radial-root .rm-newtrait {
  font-size: 8.5px; font-weight: 700; padding: 1px 5px; color: #ffe08a; border: 1px solid rgba(255,209,102,.4);
  background: rgba(255,209,102,.07); border-radius: 2px; line-height: 1.4;
}
#radial-root .rm-newtrait::before { content: '+ '; opacity: .8; }
#radial-root .rm-next-empty { font-size: 9.5px; color: #a99d8d; line-height: 1.4; }

/* ---- Primary CTA (upgrade / build) ---- */
#radial-root .rm-cta {
  width: 100%; margin: 7px 0 0; padding: 8px 10px; display: flex; align-items: center; justify-content: center; gap: 7px;
  background: linear-gradient(180deg, #c32445 0%, #7e1128 100%); border: 1px solid #ffd166; color: #fff2e2; cursor: pointer;
  font-family: var(--rm-serif); font-size: 12px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; line-height: 1.2;
  clip-path: polygon(8px 0, calc(100% - 8px) 0, 100% 100%, 0 100%); transition: filter .14s, transform .14s, box-shadow .14s;
  appearance: none; -webkit-appearance: none;
}
#radial-root .rm-cta > .svg-icon { width: 13px; height: 13px; color: #ffd166; }
#radial-root .rm-cta-cost {
  display: inline-flex; align-items: center; gap: 2px; color: #ffd166; font-family: var(--rm-sans); letter-spacing: 0;
  font-size: 12.5px; font-weight: 800; font-variant-numeric: tabular-nums;
}
#radial-root .rm-cta-cost .svg-icon { width: 11px; height: 11px; color: #ff6a80; }
#radial-root .rm-cta:hover, #radial-root .rm-cta:focus-visible { filter: brightness(1.16); transform: translateY(-1px); outline: none; box-shadow: 0 0 16px rgba(255,90,122,.35); }
#radial-root .rm-cta.unaffordable { filter: grayscale(.85) brightness(.58); cursor: not-allowed; }
#radial-root .rm-cta.unaffordable:hover, #radial-root .rm-cta.unaffordable:focus-visible { filter: grayscale(.85) brightness(.64); transform: none; box-shadow: none; }

/* ---- Level 3 branch cards ---- */
#radial-root .rm-branches { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin-top: 7px; }
#radial-root .rm-bcard {
  position: relative; display: flex; flex-direction: column; align-items: flex-start; text-align: left; gap: 3px; min-width: 0;
  padding: 7px 8px 7px; margin: 0; cursor: pointer; color: #e9dcc9; font-family: var(--rm-sans); appearance: none; -webkit-appearance: none;
  background: linear-gradient(165deg, rgba(34,27,48,.94), rgba(10,9,17,.96));
  border: 1px solid color-mix(in srgb, var(--acc, #ffd166) 36%, rgba(201,162,77,.5));
  clip-path: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px);
  transition: border-color .14s, transform .14s, box-shadow .14s, filter .14s, background .14s;
}
#radial-root .rm-bcard:hover, #radial-root .rm-bcard:focus-visible {
  transform: translateY(-2px); border-color: var(--acc, #ffd166); outline: none;
  background: linear-gradient(165deg, color-mix(in srgb, var(--acc, #ffd166) 16%, rgba(34,27,48,.95)), rgba(10,9,17,.96));
  box-shadow: 0 0 18px color-mix(in srgb, var(--acc, #ffd166) 30%, transparent);
}
#radial-root .rm-bcard.unaffordable { filter: grayscale(.8) brightness(.6); cursor: not-allowed; }
#radial-root .rm-bcard.unaffordable:hover, #radial-root .rm-bcard.unaffordable:focus-visible { transform: none; filter: grayscale(.58) brightness(.76); box-shadow: none; border-color: color-mix(in srgb, var(--acc, #ffd166) 36%, rgba(201,162,77,.5)); }
#radial-root .rm-bc-top { display: flex; align-items: center; gap: 5px; width: 100%; }
#radial-root .rm-bc-tag {
  font-size: 8px; font-weight: 800; letter-spacing: .07em; color: #1a0c10; background: linear-gradient(180deg, #ffe08a, #d99a2e);
  padding: 0 4px; line-height: 13px; border-radius: 2px;
}
#radial-root .rm-bc-ico { color: var(--acc, #ffd166); line-height: 0; }
#radial-root .rm-bc-ico .svg-icon { width: 14px; height: 14px; filter: drop-shadow(0 0 4px color-mix(in srgb, var(--acc, #ffd166) 55%, transparent)); }
#radial-root .rm-bc-cost { margin-left: auto; display: inline-flex; align-items: center; gap: 2px; font-size: 11.5px; font-weight: 800; color: #ffd166; font-variant-numeric: tabular-nums; }
#radial-root .rm-bc-cost .svg-icon { width: 10px; height: 10px; color: #ff4a66; }
#radial-root .rm-bc-name { font-family: var(--rm-serif); font-size: 12px; font-weight: 700; line-height: 1.1; color: #fff1dd; letter-spacing: .02em; }
#radial-root .rm-bc-badge {
  align-self: flex-start; font-size: 7.5px; font-weight: 800; letter-spacing: .07em; color: #ffe08a; border: 1px solid rgba(255,209,102,.5);
  background: rgba(255,209,102,.08); padding: 1px 4px; line-height: 1.3; border-radius: 1px;
}
#radial-root .rm-bc-desc { font-size: 9px; line-height: 1.4; color: #b8ab9a; margin: 0; display: block; }
#radial-root .rm-bc-stats {
  margin-top: auto; padding-top: 4px; border-top: 1px solid rgba(201,162,77,.16); width: 100%; display: flex; justify-content: space-between;
  gap: 4px; font-size: 8.5px; font-weight: 800; color: #ecd9b3; letter-spacing: .02em; font-variant-numeric: tabular-nums;
}
#radial-root .rm-bc-stats span { white-space: nowrap; }

/* ---- Lv3 specialization banner ---- */
#radial-root .rm-spec {
  margin-top: 7px; display: flex; gap: 8px; align-items: flex-start; padding: 7px 8px;
  border: 1px solid color-mix(in srgb, var(--acc, #ffd166) 45%, rgba(201,162,77,.5));
  background: linear-gradient(160deg, color-mix(in srgb, var(--acc, #ffd166) 12%, rgba(20,17,30,.82)), rgba(8,7,14,.72));
}
#radial-root .rm-spec-ico { color: var(--acc, #ffd166); line-height: 0; flex: none; margin-top: 1px; }
#radial-root .rm-spec-ico .svg-icon { width: 22px; height: 22px; filter: drop-shadow(0 0 5px color-mix(in srgb, var(--acc, #ffd166) 55%, transparent)); }
#radial-root .rm-spec-text { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; }
#radial-root .rm-spec-name { font-family: var(--rm-serif); font-size: 12.5px; font-weight: 700; color: #fff1dd; line-height: 1.15; letter-spacing: .02em; }
#radial-root .rm-spec-badge {
  font-size: 7.5px; font-weight: 800; letter-spacing: .07em; color: #ffe08a; border: 1px solid rgba(255,209,102,.5);
  background: rgba(255,209,102,.08); padding: 1px 4px; line-height: 1.3; border-radius: 1px;
}
#radial-root .rm-spec-desc { font-size: 9.5px; line-height: 1.42; color: #c3b6a4; margin: 0; display: block; }

/* ---- Footer ---- */
#radial-root .rm-foot {
  margin-top: 7px; padding-top: 6px; border-top: 1px solid rgba(201,162,77,.16); display: flex; justify-content: space-between;
  gap: 8px; font-size: 9px; color: #9d9182; letter-spacing: .03em; line-height: 1.35;
}
#radial-root .rm-foot b { color: #ffe2a6; font-weight: 800; font-variant-numeric: tabular-nums; }

/* ================================================================== */
/* Tooltip card                                                        */
/* ================================================================== */
#radial-root .rm-tip {
  position: absolute; left: 0; top: 0; width: 300px; pointer-events: none; z-index: 8; padding: 10px 12px 10px;
  color: var(--rm-text); font-family: var(--rm-sans, 'Segoe UI', system-ui, sans-serif);
  background: linear-gradient(160deg, rgba(22,19,33,.985) 0%, rgba(9,8,15,.98) 100%);
  border: 1px solid rgba(201,162,77,.58);
  clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px);
  box-shadow: inset 0 0 0 1px rgba(255,209,102,.05), inset 0 0 24px rgba(0,0,0,.3);
  filter: drop-shadow(0 12px 14px rgba(0,0,0,.55));
  animation: rmTipIn .16s ease-out backwards;
}
#radial-root .rm-tip.off { display: none; }
#radial-root .rm-tip-in { display: block; }
#radial-root .rm-tip-head { display: flex; gap: 8px; align-items: flex-start; }
#radial-root .rm-tip-ico { flex: 0 0 28px; color: var(--acc, #ffd166); line-height: 0; }
#radial-root .rm-tip-ico .svg-icon { width: 28px; height: 28px; filter: drop-shadow(0 0 5px color-mix(in srgb, var(--acc, #ffd166) 55%, transparent)); }
#radial-root .rm-tip-headtext { flex: 1; min-width: 0; }
#radial-root .rm-tip-title { font-family: var(--rm-serif); font-size: 15px; font-weight: 700; color: #fff1dd; letter-spacing: .03em; line-height: 1.1; }
#radial-root .rm-tip-sub { margin-top: 2px; font-size: 8.8px; color: #b6a996; text-transform: uppercase; letter-spacing: .08em; line-height: 1.3; font-weight: 600; }
#radial-root .rm-tip-cost { display: inline-flex; align-items: center; gap: 2px; font-weight: 800; color: #ffd166; font-size: 14px; white-space: nowrap; font-variant-numeric: tabular-nums; }
#radial-root .rm-tip-cost .svg-icon { width: 13px; height: 13px; color: #ff4a66; }
#radial-root .rm-tip-badge {
  display: inline-block; margin-top: 6px; padding: 1px 6px; font-size: 8px; font-weight: 800; letter-spacing: .1em; line-height: 1.5;
  color: #ffe08a; border: 1px solid rgba(255,209,102,.55); background: rgba(255,209,102,.08);
}
#radial-root .rm-tip-desc { margin: 6px 0 0; font-size: 10.8px; line-height: 1.44; color: #cfc3b4; }
#radial-root .rm-tip-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(48px, 1fr)); gap: 4px; margin: 7px 0 0; }
#radial-root .rm-tile {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; padding: 4px 2px 3px; min-width: 0;
  background: rgba(8,7,14,.62); border: 1px solid rgba(201,162,77,.22); text-align: center;
}
#radial-root .rm-tile.hot {
  border-color: color-mix(in srgb, var(--acc, #ffd166) 55%, rgba(201,162,77,.4));
  background: linear-gradient(180deg, color-mix(in srgb, var(--acc, #ffd166) 16%, rgba(8,7,14,.72)), rgba(8,7,14,.72));
}
#radial-root .rm-tile-v { font-family: var(--rm-serif); font-size: 12.5px; font-weight: 700; color: #ffe9b5; line-height: 1.12; font-variant-numeric: tabular-nums; white-space: nowrap; }
#radial-root .rm-tile-l { font-size: 7px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; color: #a89c8b; line-height: 1.25; white-space: nowrap; }
#radial-root .rm-tip-traits { display: flex; flex-direction: column; gap: 2px; margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(201,162,77,.18); }
#radial-root .rm-trait { position: relative; padding-left: 10px; font-size: 9.8px; line-height: 1.4; color: #cfc3b4; }
#radial-root .rm-trait::before {
  content: ''; position: absolute; left: 2px; top: 5px; width: 4px; height: 4px; transform: rotate(45deg);
  background: var(--acc, #ffd166); box-shadow: 0 0 5px var(--acc, #ffd166);
}
#radial-root .rm-tip-branches { margin-top: 7px; padding-top: 6px; border-top: 1px solid rgba(201,162,77,.2); display: flex; flex-direction: column; gap: 4px; }
#radial-root .rm-tip-branches-h { font-size: 7.5px; font-weight: 800; letter-spacing: .13em; text-transform: uppercase; color: #a89c8b; }
#radial-root .rm-tip-branch { display: flex; align-items: center; gap: 5px; min-width: 0; }
#radial-root .rm-tb-tag {
  flex: none; font-size: 8px; font-weight: 800; color: #1a0c10; background: linear-gradient(180deg, #ffe08a, #d99a2e);
  padding: 0 4px; line-height: 13px; border-radius: 2px; letter-spacing: .06em;
}
#radial-root .rm-tb-name { font-family: var(--rm-serif); font-size: 11.5px; font-weight: 700; color: #fff1dd; letter-spacing: .02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#radial-root .rm-tb-badge {
  margin-left: auto; flex: none; font-size: 7px; font-weight: 800; letter-spacing: .07em; color: #ffe08a; border: 1px solid rgba(255,209,102,.45);
  background: rgba(255,209,102,.07); padding: 1px 4px; line-height: 1.3; white-space: nowrap;
}
#radial-root .rm-tip-rows { display: flex; flex-direction: column; gap: 3px; margin-top: 7px; padding-top: 6px; border-top: 1px solid rgba(201,162,77,.2); }
#radial-root .rm-tip-rows span { font-size: 9.8px; color: #cfc3b4; line-height: 1.4; }
#radial-root .rm-tip-rows b { color: #ffd166; font-weight: 700; margin-right: 5px; }
#radial-root .rm-tip-rows .on { color: #fff0da; }
#radial-root .rm-tip-rows .on b { color: #ff8a9c; }
#radial-root .rm-tip-foot {
  margin-top: 7px; padding-top: 6px; border-top: 1px solid rgba(201,162,77,.18); font-size: 9.8px; color: #b8ab99;
  font-style: italic; line-height: 1.4;
}

/* ================================================================== */
/* Village civic card                                                  */
/* ================================================================== */
#radial-root .rm-vpips { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
#radial-root .rm-piprow { display: inline-flex; gap: 4px; align-items: center; }
#radial-root .rm-pip { width: 8px; height: 8px; transform: rotate(45deg); background: rgba(255,255,255,.1); border: 1px solid rgba(201,162,77,.4); display: inline-block; }
#radial-root .rm-pip.on { background: var(--acc, #ffd166); border-color: var(--acc, #ffd166); box-shadow: 0 0 7px var(--acc, #ffd166); }
#radial-root .rm-desc { margin: 9px 0 6px; font-size: 10.8px; line-height: 1.46; color: #c5b9a9; }
#radial-root .rm-vblock { border: 1px solid rgba(201,162,77,.24); background: rgba(6,6,12,.5); padding: 7px 9px; margin-top: 6px; }
#radial-root .rm-vblock.next { border-color: rgba(255,209,102,.42); background: linear-gradient(160deg, rgba(42,31,22,.42), rgba(10,9,16,.6)); }
#radial-root .rm-vheadrow {
  display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; font-family: var(--rm-serif);
  font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: #ffe8bd;
}
#radial-root .rm-vcost { display: inline-flex; align-items: center; gap: 3px; color: #ffd166; font-family: var(--rm-sans); font-weight: 800; letter-spacing: 0; font-variant-numeric: tabular-nums; }
#radial-root .rm-vcost .svg-icon { width: 12px; height: 12px; color: #ff4a66; }
#radial-root .rm-vrow { display: flex; justify-content: space-between; gap: 10px; font-size: 10.5px; padding: 2px 0; color: #beb2a2; line-height: 1.35; }
#radial-root .rm-vrow b { color: #ffe2a6; font-weight: 700; text-align: right; }
#radial-root .rm-empty { padding: 8px 9px; margin-top: 6px; border: 1px dashed rgba(201,162,77,.35); background: rgba(6,6,12,.35); font-size: 10.2px; line-height: 1.45; color: #beb2a2; }
#radial-root .rm-tiers { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 6px; }
#radial-root .rm-tier { border: 1px solid rgba(201,162,77,.2); background: rgba(8,7,14,.5); padding: 6px 7px 6px; opacity: .66; min-width: 0; }
#radial-root .rm-tier.current {
  opacity: 1; border-color: color-mix(in srgb, var(--acc, #ffd166) 55%, rgba(201,162,77,.4));
  box-shadow: inset 0 0 14px color-mix(in srgb, var(--acc, #ffd166) 12%, transparent);
}
#radial-root .rm-tier.next { opacity: 1; border-color: rgba(255,209,102,.5); border-style: dashed; }
#radial-root .rm-tier-h { display: flex; justify-content: space-between; align-items: center; gap: 4px; font-size: 8px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; color: #ffd166; margin-bottom: 3px; }
#radial-root .rm-tier-h small { font-size: 7px; color: #c2a56b; letter-spacing: .06em; }
#radial-root .rm-tier-inc { font-family: var(--rm-serif); font-size: 13px; font-weight: 700; color: #fff0d6; line-height: 1.12; }
#radial-root .rm-tier-inc small { font-family: var(--rm-sans); font-size: 8px; color: #a99d8d; font-weight: 600; letter-spacing: .02em; }
#radial-root .rm-tier-perk { font-size: 8.8px; line-height: 1.33; color: #d9c9a8; margin-top: 3px; }
#radial-root .rm-tier-name { font-size: 7.8px; color: #8f8477; margin-top: 3px; letter-spacing: .02em; line-height: 1.3; }
#radial-root .rm-vnext-desc { margin: 5px 0 0; font-size: 9.5px; line-height: 1.4; color: #b0a493; font-style: italic; }
#radial-root .rm-max { margin-top: 7px; text-align: center; font-size: 10.5px; color: #ffe08a; font-style: italic; letter-spacing: .03em; }

/* ================================================================== */
/* Short viewports (<= ~760p): compress the panel so it fits between   */
/* the top HUD chrome and the spell bar without needing to scroll.     */
/* ================================================================== */
@media (max-height: 800px) {
  #radial-root .rm-panel { padding: 8px 10px 7px; clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px); }
  #radial-root .rm-phead, #radial-root .rm-vhead { gap: 7px; }
  #radial-root .rm-pico { flex-basis: 26px; width: 26px; height: 26px; margin: 3px 3px 0 5px; }
  #radial-root .rm-vhead .rm-pico { margin: 1px 3px 0 5px; }
  #radial-root .rm-pico .svg-icon { width: 15px; height: 15px; }
  #radial-root .rm-pname { font-size: 14px; }
  #radial-root .rm-psub { font-size: 8.2px; margin-top: 1px; letter-spacing: .05em; line-height: 1.22; }
  #radial-root .rm-x { width: 22px; height: 22px; }
  #radial-root .rm-chips { margin-top: 4px; gap: 3px; }
  #radial-root .rm-chip { padding: 1px 5px; font-size: 8.3px; line-height: 1.3; }
  #radial-root .rm-now { margin-top: 5px; padding: 4px 7px; gap: 7px; }
  #radial-root .rm-big { flex-basis: 76px; padding-right: 4px; }
  #radial-root .rm-big-val { font-size: 19px; }
  #radial-root .rm-big-label { font-size: 7.4px; margin-top: 2px; }
  #radial-root .rm-big-sub { font-size: 7.2px; margin-top: 2px; line-height: 1.12; }
  #radial-root .rm-kv-row { font-size: 8.7px; line-height: 1.34; }
  #radial-root .rm-next { margin-top: 5px; padding: 4px 7px 5px; }
  #radial-root .rm-next-head { font-size: 9.7px; margin-bottom: 2px; line-height: 1.2; }
  #radial-root .rm-deltas { gap: 0; }
  #radial-root .rm-delta { font-size: 8.7px; line-height: 1.3; }
  #radial-root .rm-delta .lbl { flex-basis: 46px; font-size: 7.2px; }
  #radial-root .rm-newtraits { margin-top: 3px; gap: 2px; }
  #radial-root .rm-newtrait { font-size: 7.7px; padding: 0 4px; line-height: 1.32; }
  #radial-root .rm-next-empty { font-size: 8.7px; line-height: 1.3; }
  #radial-root .rm-cta { margin-top: 5px; padding: 5px 9px; font-size: 11px; }
  #radial-root .rm-cta-cost { font-size: 11.4px; }
  #radial-root .rm-branches { margin-top: 5px; gap: 5px; }
  #radial-root .rm-bcard { padding: 5px 6px 5px; gap: 2px; }
  #radial-root .rm-bc-tag { line-height: 12px; }
  #radial-root .rm-bc-name { font-size: 10.8px; line-height: 1.08; }
  #radial-root .rm-bc-badge { font-size: 6.9px; padding: 0 3px; line-height: 1.3; }
  #radial-root .rm-bc-desc { font-size: 8.1px; line-height: 1.31; }
  #radial-root .rm-bc-cost { font-size: 10.6px; }
  #radial-root .rm-bc-stats { padding-top: 2px; font-size: 7.8px; }
  #radial-root .rm-spec { margin-top: 5px; padding: 5px 7px; gap: 6px; }
  #radial-root .rm-spec-name { font-size: 11.2px; }
  #radial-root .rm-spec-desc { font-size: 8.6px; line-height: 1.33; }
  #radial-root .rm-foot { margin-top: 4px; padding-top: 4px; font-size: 8.2px; line-height: 1.25; }
  /* village */
  #radial-root .rm-vpips { margin-top: 2px; }
  #radial-root .rm-desc { margin: 5px 0 4px; font-size: 9.7px; line-height: 1.36; }
  #radial-root .rm-empty { padding: 5px 7px; margin-top: 4px; font-size: 9.2px; line-height: 1.34; }
  #radial-root .rm-vblock { padding: 5px 7px; margin-top: 4px; }
  #radial-root .rm-vheadrow { font-size: 10.4px; margin-bottom: 2px; }
  #radial-root .rm-vrow { font-size: 9.6px; padding: 1px 0; line-height: 1.3; }
  #radial-root .rm-tiers { gap: 4px; margin-top: 4px; }
  #radial-root .rm-tier { padding: 4px 6px; }
  #radial-root .rm-tier-h { margin-bottom: 2px; }
  #radial-root .rm-tier-inc { font-size: 11.4px; }
  #radial-root .rm-tier-perk { font-size: 8.1px; line-height: 1.26; margin-top: 2px; }
  #radial-root .rm-tier-name { font-size: 7px; margin-top: 2px; }
  #radial-root .rm-vnext-desc { margin-top: 3px; font-size: 8.6px; line-height: 1.3; }
  #radial-root .rm-max { margin-top: 4px; font-size: 9.5px; }
}

/* ================================================================== */
/* Animations                                                          */
/* ================================================================== */
@keyframes rmPop {
  from { opacity: 0; transform: translate(-50%, -50%) scale(.45); }
  to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
}
@keyframes rmRingIn {
  from { opacity: 0; transform: scale(.82); }
  to { opacity: 1; transform: scale(1); }
}
@keyframes rmPanelIn {
  from { opacity: 0; transform: translateY(9px) scale(.975); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes rmTipIn {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes rmSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  #radial-root .rm-btn, #radial-root .rm-hub, #radial-root .rm-hub-x, #radial-root .rm-ring, #radial-root .rm-ring::after,
  #radial-root .rm-panel, #radial-root .rm-tip { animation: none !important; }
}
`;

/* ================================================================== */
/* RadialMenu                                                          */
/* ================================================================== */

type HoverKey = string | null;

interface LiveRefs {
  kills?: HTMLElement | null;
  shots?: HTMLElement | null;
  dps?: HTMLElement | null;
  chipDisabled?: HTMLElement | null;
  chipDisabledText?: HTMLElement | null;
  chipSlow?: HTMLElement | null;
  chipBeacon?: HTMLElement | null;
  chipWard?: HTMLElement | null;
  chipRamp?: HTMLElement | null;
  chipRampText?: HTMLElement | null;
  chipRampBar?: HTMLElement | null;
}

/**
 * 3D-projected radial build / upgrade / command menu + village civic card.
 *
 * - Build mode: 7 sigils on two arcs (Core 3 top, Arcane 4 bottom) around the plot hub.
 * - Tower mode: command ring around the hub + a persistent dossier panel (live stats, status chips,
 *   next-level preview deltas, Lv3 branch cards) on the side with more room.
 * - Village mode: civic building card with tier breakdown and build/upgrade CTA.
 *
 * The DOM is rebuilt only when the selection/affordability/progression signature changes; every
 * frame `refresh()` only runs cheap live updates (countdowns, beam heat, kills/shots) and
 * re-projects the anchor with viewport clamping.
 */
export class RadialMenu {
  private root: HTMLElement;
  private engine: Engine;
  private actions: RadialActions;
  private layer: HTMLElement;

  private mode: RadialMode = 'none';
  private plotId: string | null = null;
  private towerId: string | null = null;
  private state: GameState | null = null;
  private signature = '';

  private hoverKey: HoverKey = null;
  private hoverTip = true;

  private anchorX = 0;
  private anchorY = 0;
  private projX = 0;
  private projY = 0;
  private lastAnchorKey = '';

  private wrap: HTMLElement | null = null;
  private stemEl: HTMLElement | null = null;
  private ringEl: HTMLElement | null = null;
  private hubEl: HTMLElement | null = null;
  private actionsEl: HTMLElement | null = null;
  private panelEl: HTMLElement | null = null;
  private tipEl: HTMLElement | null = null;
  private tipHtml = '';
  private nextKey = '';

  private panelSide: 'left' | 'right' = 'right';
  private tipSide: 'left' | 'right' = 'right';
  private panelW = PANEL_W;
  private panelH = 380;
  private tipW = TIP_W;
  private tipH = 0;
  private villageLayoutKey = '';

  /* Dynamic HUD safe area, measured from the live HUD DOM on every refresh. */
  private hudWaveEl: HTMLElement | null = null;
  private hudCenterEl: HTMLElement | null = null;
  private hudSpellEl: HTMLElement | null = null;
  private safeTop = SAFE_TOP;
  private safeBottom = SAFE_BOTTOM;
  private waveLeft = 0;
  private waveRight = 0;
  private hasWave = false;
  private safeKey = '';
  private lastSafeKey = '';

  private live: LiveRefs = {};
  private liveMemo: Record<string, string> = {};

  constructor(root: HTMLElement, engine: Engine, actions: RadialActions) {
    this.root = root;
    this.engine = engine;
    this.actions = actions;

    this.ensureStyle();
    let layer = root.querySelector<HTMLElement>(':scope > .rm-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'rm-layer';
      root.appendChild(layer);
    }
    this.layer = layer;

    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('pointerover', this.onPointerOver);
    this.root.addEventListener('pointerout', this.onPointerOut);
    this.root.addEventListener('focusin', this.onFocusIn);
    this.root.addEventListener('focusout', this.onFocusOut);
  }

  /* ================================================================ */
  /* Public API                                                       */
  /* ================================================================ */

  isOpen(): boolean {
    return this.mode !== 'none';
  }

  getMode(): RadialMode {
    return this.mode;
  }

  getSelectedPlotId(): string | null {
    return this.plotId;
  }

  getSelectedTowerId(): string | null {
    return this.towerId;
  }

  openBuild(plotId: string, state: GameState): void {
    this.mode = 'build';
    this.plotId = plotId;
    this.towerId = null;
    this.state = state;
    this.hoverKey = null;
    this.hoverTip = true;
    this.signature = '';
    this.ensureShell('ring');
    if (this.ringEl) {
      this.ringEl.style.width = `${BUILD_RING * 2}px`;
      this.ringEl.style.height = `${BUILD_RING * 2}px`;
      this.ringEl.style.left = `${-BUILD_RING}px`;
      this.ringEl.style.top = `${-BUILD_RING}px`;
    }
    this.refresh(state);
  }

  openTower(towerId: string, state: GameState): void {
    const tower = state.towers.find((t) => t.id === towerId);
    if (!tower) {
      this.close();
      return;
    }
    this.mode = 'tower';
    this.towerId = towerId;
    this.plotId = tower.plotId;
    this.state = state;
    this.hoverKey = null;
    this.hoverTip = true;
    this.signature = '';
    this.ensureShell('ring');
    if (this.ringEl) {
      this.ringEl.style.width = `${TOWER_RING * 2}px`;
      this.ringEl.style.height = `${TOWER_RING * 2}px`;
      this.ringEl.style.left = `${-TOWER_RING}px`;
      this.ringEl.style.top = `${-TOWER_RING}px`;
    }
    this.refresh(state);
  }

  openVillage(plotId: string, state: GameState): void {
    this.mode = 'village';
    this.plotId = plotId;
    this.towerId = null;
    this.state = state;
    this.hoverKey = null;
    this.hoverTip = true;
    this.signature = '';
    this.ensureShell('village');
    this.refresh(state);
  }

  close(): void {
    if (this.mode === 'none') return;
    this.mode = 'none';
    this.plotId = null;
    this.towerId = null;
    this.signature = '';
    this.hoverKey = null;
    this.hoverTip = true;
    this.lastAnchorKey = '';
    this.tipHtml = '';
    this.nextKey = '';
    if (this.layer) this.layer.innerHTML = '';
    this.wrap = null;
    this.stemEl = null;
    this.ringEl = null;
    this.hubEl = null;
    this.actionsEl = null;
    this.panelEl = null;
    this.tipEl = null;
    this.live = {};
    this.liveMemo = {};
    this.actions.hideRangePreview();
  }

  /** Called by main when a spell gets armed to hide the range preview. */
  hidePreview(): void {
    this.actions.hideRangePreview();
  }

  /** Re-apply the current hover range preview (e.g. after cancelling spell arming). */
  reapplyPreview(): void {
    if (this.mode === 'none' || !this.wrap) return;
    this.applyHover();
  }

  /* ================================================================ */
  /* Shell & style                                                    */
  /* ================================================================ */

  private ensureStyle(): void {
    if (this.root.querySelector('#radial-styles')) return;
    this.root.innerHTML = '';
    const style = document.createElement('style');
    style.id = 'radial-styles';
    style.textContent = RADIAL_CSS;
    this.root.appendChild(style);
  }

  private ensureShell(kind: 'ring' | 'village'): void {
    this.layer.innerHTML = '';
    this.live = {};
    this.liveMemo = {};
    this.tipHtml = '';
    this.nextKey = '';
    this.stemEl = null;
    this.ringEl = null;
    this.hubEl = null;
    this.actionsEl = null;
    this.panelEl = null;
    this.tipEl = null;

    const wrap = document.createElement('div');
    wrap.className = `rm-wrap ${kind === 'village' ? 'mode-village' : 'mode-ring'}`;
    if (kind === 'village') {
      wrap.innerHTML = `<div class="rm-stem off"></div><div class="rm-panel rm-village"></div>`;
    } else {
      wrap.innerHTML = `<div class="rm-stem off"></div><div class="rm-ring"></div><div class="rm-hub"></div><div class="rm-actions"></div><div class="rm-panel off"></div><div class="rm-tip off"></div>`;
    }
    this.layer.appendChild(wrap);
    this.wrap = wrap;
    this.stemEl = wrap.querySelector<HTMLElement>('.rm-stem');
    this.ringEl = wrap.querySelector<HTMLElement>('.rm-ring');
    this.hubEl = wrap.querySelector<HTMLElement>('.rm-hub');
    this.actionsEl = wrap.querySelector<HTMLElement>('.rm-actions');
    this.panelEl = wrap.querySelector<HTMLElement>('.rm-panel');
    this.tipEl = wrap.querySelector<HTMLElement>('.rm-tip');

    this.lastAnchorKey = '';
    this.panelSide = 'right';
    this.tipSide = 'right';
    this.tipW = TIP_W;
    this.tipH = 0;
    this.panelW = kind === 'village' ? VILLAGE_W : PANEL_W;
    this.panelH = kind === 'village' ? 420 : 380;
    this.villageLayoutKey = '';
    this.lastSafeKey = '';
  }

  /* ================================================================ */
  /* Signature & rendering                                            */
  /* ================================================================ */

  private computeSignature(state: GameState): string {
    const baseId = `${this.mode}:${this.plotId ?? ''}:${this.towerId ?? ''}`;
    if (this.mode === 'build') {
      let s = baseId;
      for (const t of TOWER_ORDER) {
        s += `|${t}:${state.blood >= towerBuildCost(state, t) ? 1 : 0}`;
      }
      return s;
    }
    if (this.mode === 'tower') {
      const tw = state.towers.find((t) => t.id === this.towerId);
      if (!tw) return baseId;
      let s = `${baseId}|${tw.type}|${tw.level}|${tw.branch ?? '-'}|${tw.targeting}|${tw.invested}`;
      if (tw.level === 1) {
        const up = towerUpgradeCost(state, tw);
        s += `|u:${up ?? 'x'}:${up !== null && state.blood >= up ? 1 : 0}`;
      } else if (tw.level === 2) {
        const a = towerUpgradeCost(state, tw, 'A');
        const b = towerUpgradeCost(state, tw, 'B');
        s += `|a:${a ?? 'x'}:${a !== null && state.blood >= a ? 1 : 0}`;
        s += `|b:${b ?? 'x'}:${b !== null && state.blood >= b ? 1 : 0}`;
      }
      s += `|r:${towerSellQuote(state, tw)}`;
      return s;
    }
    if (this.mode === 'village' && this.plotId) {
      const b = state.buildings.find((x) => x.plotId === this.plotId);
      if (!b) return baseId;
      const c = civicNextCost(state, this.plotId);
      return `${baseId}|${b.type}|${b.level}|${c ?? 'x'}:${c !== null && state.blood >= c ? 1 : 0}`;
    }
    return baseId;
  }

  private renderBuild(state: GameState): void {
    const plot = state.map.towerPlots.find((p) => p.id === this.plotId);
    if (!plot) return;
    const idx = state.map.towerPlots.indexOf(plot) + 1;
    const total = state.map.towerPlots.length;

    if (this.hubEl) {
      this.hubEl.className = 'rm-hub rm-hub-lg';
      this.hubEl.style.setProperty('--acc', '#FFD166');
      this.hubEl.innerHTML = `<span class="rm-hub-ico">${icon('blood')}</span><span class="rm-hub-name">Tower Plot</span><span class="rm-hub-sub">Empty${total > 1 ? ` · #${idx}` : ''}</span>`;
    }

    if (this.actionsEl) {
      const buttons = TOWER_ORDER.map((type, i) => {
        const p = BUILD_POS[type];
        const base = TOWERS[type];
        const cost = towerBuildCost(state, type);
        const poor = state.blood < cost;
        const cls = `rm-btn-lg build-btn${poor ? ' unaffordable' : ''}`;
        return `<button class="rm-btn ${cls}" style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;--acc:${base.accent};--i:${i}" data-action="build" data-arg="${type}" data-hover="build:${type}" data-poor="${
          poor ? 1 : 0
        }" type="button" aria-label="${esc(base.name)} — ${cost} Blood"><span class="rm-btn-ico">${icon(type)}</span><span class="rm-btn-label">${esc(
          shortTowerName(type),
        )}</span><span class="rm-btn-cost">${icon('blood')}${cost}</span></button>`;
      }).join('');
      const caps = `<span class="rm-cap rm-cap-core" style="left:${BUILD_R}px">CORE</span><span class="rm-cap rm-cap-arcane" style="left:${-BUILD_R}px">ARCANE</span>`;
      this.actionsEl.innerHTML = `${caps}${buttons}${hubCloseHtml(TOWER_ORDER.length)}`;
    }
  }

  private renderTower(state: GameState): void {
    const tower = state.towers.find((t) => t.id === this.towerId);
    const plot = state.map.towerPlots.find((p) => p.id === this.plotId);
    if (!tower || !plot) return;
    const base = TOWERS[tower.type];
    const cur = getTowerLevelDefFromState(tower);
    const acc = base.accent;
    const lvText = tower.level === 3 ? `Lv. 3${tower.branch ?? 'A'}` : `Lv. ${tower.level}`;
    const refund = towerSellQuote(state, tower);

    /* ---- Hub ---- */
    if (this.hubEl) {
      this.hubEl.className = 'rm-hub rm-hub-sm';
      this.hubEl.style.setProperty('--acc', acc);
      this.hubEl.innerHTML = `<span class="rm-hub-ico">${icon(tower.type)}</span><span class="rm-hub-name">${esc(
        shortTowerName(tower.type),
      )}</span><span class="rm-hub-sub">${esc(lvText)}</span>`;
    }

    /* ---- Command ring ---- */
    if (this.actionsEl) {
      const btns: string[] = [];
      if (tower.level === 1) {
        const cost = towerUpgradeCost(state, tower);
        const poor = cost === null || state.blood < cost;
        btns.push(
          ringBtnHtml({
            x: TOWER_POS.upgrade.x,
            y: TOWER_POS.upgrade.y,
            i: 0,
            accent: acc,
            iconName: 'up',
            label: 'Upgrade',
            action: 'upgrade',
            hover: 'upgrade',
            cost: cost ?? null,
            poor,
            hardDisabled: poor,
            ariaLabel: 'Upgrade tower to level 2',
          }),
        );
      } else if (tower.level === 2) {
        (['A', 'B'] as TowerBranch[]).forEach((letter, i) => {
          const bdef = letter === 'A' ? base.levels.branchA : base.levels.branchB;
          const pos = letter === 'A' ? TOWER_POS.branchA : TOWER_POS.branchB;
          const cost = towerUpgradeCost(state, tower, letter);
          const poor = cost === null || state.blood < cost;
          btns.push(
            ringBtnHtml({
              x: pos.x,
              y: pos.y,
              i,
              accent: acc,
              iconName: letter === 'A' ? 'branchA' : 'branchB',
              label: shortBranchName(bdef.name),
              action: 'specialize',
              arg: letter,
              hover: `branch:${letter}`,
              cost: cost ?? null,
              tag: `3${letter}`,
              poor,
              hardDisabled: poor,
              ariaLabel: `Specialize: ${bdef.name}`,
            }),
          );
        });
      }
      btns.push(
        ringBtnHtml({
          x: TOWER_POS.target.x,
          y: TOWER_POS.target.y,
          i: 2,
          accent: '#FFD166',
          iconName: 'target',
          label: 'Target',
          action: 'target',
          hover: 'target',
          sub: TARGETING_LABELS[tower.targeting],
          ariaLabel: `Targeting priority: ${TARGETING_LABELS[tower.targeting]}. Click to cycle.`,
        }),
      );
      btns.push(
        ringBtnHtml({
          x: TOWER_POS.sell.x,
          y: TOWER_POS.sell.y,
          i: 3,
          accent: '#FF8A9C',
          iconName: 'sell',
          label: 'Sell',
          action: 'sell',
          hover: 'sell',
          sub: `+${refund}`,
          ariaLabel: `Sell tower for ${refund} Blood`,
        }),
      );
      btns.push(hubCloseHtml(4));
      this.actionsEl.innerHTML = btns.join('');
    }

    /* ---- Dossier panel ---- */
    const panel = this.panelEl;
    if (!panel) return;
    const kind = base.targetKind;
    const ms = metricsFor(tower.type, cur);
    const skipKey = kind === 'support' ? 'range' : 'dps';
    const kvRows = ms
      .filter((m) => m.key !== skipKey)
      .map((m) => `<div class="rm-kv-row"><span>${esc(m.label)}</span><b>${esc(m.text)}</b></div>`)
      .join('');
    const lvlSub =
      tower.level === 3
        ? `Lv. 3${tower.branch ?? 'A'} · ${base.name}`
        : `Lv. ${tower.level} · ${base.name}`;
    const phead = `<div class="rm-phead">
      <span class="rm-pico">${icon(tower.type)}</span>
      <div class="rm-ptitle">
        <div class="rm-pname">${esc(cur.name)}</div>
        <div class="rm-psub">${esc(lvlSub)} · Target: ${esc(TARGETING_LABELS[tower.targeting])}</div>
      </div>
      <button class="rm-x" data-action="close" type="button" title="Close (Esc)" aria-label="Close">${icon('close')}</button>
    </div>`;

    const chips = `<div class="rm-chips">
      <span class="rm-chip chip-disabled off" data-chip="disabled">${icon('clock')}<span>Disabled</span><b data-live="disText">0.0s</b></span>
      <span class="rm-chip chip-slow off" data-chip="slowed">${icon('mist')}<span>Slowed by Holy Aura −35%</span></span>
      <span class="rm-chip chip-beacon off" data-chip="beacon">${icon('up')}<span>Coven Beacon +25%</span></span>
      <span class="rm-chip chip-ward off" data-chip="ward">${icon('shield')}<span>Coven Ward · Aura Immune</span></span>
      <span class="rm-chip chip-ramp off" data-chip="ramp">${icon('speed')}<b data-live="rampText">Ramp +0%</b><i class="rm-ramp-bar" data-live="rampBar"></i></span>
      <span class="rm-chip chip-stat">${icon('skull')}<b data-live="kills">0</b><span>kills</span></span>
      <span class="rm-chip chip-stat">${icon('target')}<b data-live="shots">0</b><span>shots</span></span>
    </div>`;

    const nowHtml = `<div class="rm-now">${bigStatHtml(tower.type, cur)}<div class="rm-kv">${kvRows}</div></div>`;

    let nextBlock = '';
    let actionBlock = '';
    if (tower.level === 1) {
      const upCost = towerUpgradeCost(state, tower);
      const poor = upCost === null || state.blood < upCost;
      nextBlock = `<div class="rm-next" data-next></div>`;
      actionBlock = `<button class="rm-cta${poor ? ' unaffordable' : ''}" data-action="upgrade" data-hover="upgrade"${
        poor ? ' data-disabled="1" aria-disabled="true"' : ''
      } type="button" aria-label="Upgrade to level 2 for ${upCost ?? 0} Blood">${icon('up')}<span>Upgrade to Lv. 2</span><span class="rm-cta-cost">${icon(
        'blood',
      )}${upCost ?? '—'}</span></button>`;
    } else if (tower.level === 2) {
      nextBlock = `<div class="rm-next" data-next></div>`;
      const cards = (['A', 'B'] as TowerBranch[])
        .map((letter, i) => {
          const bdef = letter === 'A' ? base.levels.branchA : base.levels.branchB;
          const lvl = getTowerLevelDef(tower.type, 3, letter);
          const cost = towerUpgradeCost(state, tower, letter);
          const poor = cost === null || state.blood < cost;
          const ts = tilesFor(tower.type, lvl);
          const pick = ts.length > 2 ? [ts[0], ts[ts.length - 1]] : ts;
          return `<button class="rm-bcard branch-${letter}${poor ? ' unaffordable' : ''}" style="--acc:${acc};--i:${i}" data-action="specialize" data-arg="${letter}" data-hover="branch:${letter}" data-tip="0"${
            poor ? ' data-disabled="1" aria-disabled="true"' : ''
          } type="button" aria-label="Specialize into ${esc(bdef.name)} for ${cost ?? 0} Blood">
            <span class="rm-bc-top"><span class="rm-bc-tag">3${letter}</span><span class="rm-bc-ico">${icon(letter === 'A' ? 'branchA' : 'branchB')}</span><span class="rm-bc-cost">${icon(
              'blood',
            )}${cost ?? '—'}</span></span>
            <span class="rm-bc-name">${esc(bdef.name)}</span>
            <span class="rm-bc-badge">${esc(bdef.perkBadge)}</span>
            <span class="rm-bc-desc">${esc(bdef.description)}</span>
            <span class="rm-bc-stats">${pick.map((t) => `<span>${esc(t.label)} ${esc(t.value)}</span>`).join('')}</span>
          </button>`;
        })
        .join('');
      actionBlock = `<div class="rm-branches">${cards}</div>`;
    } else {
      const letter: TowerBranch = tower.branch === 'B' ? 'B' : 'A';
      const bdef = letter === 'A' ? base.levels.branchA : base.levels.branchB;
      actionBlock = `<div class="rm-spec">
        <span class="rm-spec-ico">${icon(letter === 'A' ? 'branchA' : 'branchB')}</span>
        <span class="rm-spec-text">
          <span class="rm-spec-name">3${letter} · ${esc(bdef.name)}</span>
          <span class="rm-spec-badge">${esc(bdef.perkBadge)}</span>
          <span class="rm-spec-desc">${esc(bdef.description)}</span>
        </span>
      </div>`;
    }

    const foot = `<div class="rm-foot"><span>Invested <b>${tower.invested}</b> Blood</span><span>Sell refund <b>+${refund}</b></span></div>`;

    panel.className = 'rm-panel rm-tower';
    panel.style.setProperty('--acc', acc);
    panel.innerHTML = `${phead}${chips}${nowHtml}${nextBlock}${actionBlock}${foot}`;
    this.nextKey = '';
    this.queryLive();
  }

  private renderVillage(state: GameState): void {
    const vp = state.map.villagePlots.find((v) => v.id === this.plotId);
    const b = state.buildings.find((x) => x.plotId === this.plotId);
    const el = this.panelEl;
    if (!vp || !b || !el) return;
    const def = BUILDINGS[b.type];
    if (!def) return;
    const level = b.level;
    const plotId = this.plotId ?? '';
    const cost = civicNextCost(state, plotId);
    const poor = cost !== null && state.blood < cost;
    const incomeMul = 1 + (state.meta?.civicIncome ?? 0);
    const inc = (n: number): number => Math.round(n * incomeMul);
    const cur = level === 1 ? def.lv1 : level === 2 ? def.lv2 : null;
    const next = level === 0 ? def.lv1 : def.lv2;
    const pips = `<span class="rm-pip${level >= 1 ? ' on' : ''}"></span><span class="rm-pip${level >= 2 ? ' on' : ''}"></span>`;
    const lvLabel = level === 0 ? 'Empty Plot' : level === 2 ? 'Level 2 · Mastered' : 'Level 1';
    const tier = (lvl: 1 | 2): string => {
      const d = lvl === 1 ? def.lv1 : def.lv2;
      const cls = level === lvl ? ' current' : level === lvl - 1 ? ' next' : '';
      const tag = level === lvl ? 'Current' : level === lvl - 1 ? 'Next' : '';
      return `<div class="rm-tier${cls}">
        <div class="rm-tier-h"><span>Level ${lvl}</span>${tag ? `<small>${tag}</small>` : ''}</div>
        <div class="rm-tier-inc">+${inc(d.income)} <small>Blood / wave</small></div>
        <div class="rm-tier-perk">${esc(d.perkLabel)}</div>
        <div class="rm-tier-name">${esc(d.name)}</div>
      </div>`;
    };

    let body = '';
    if (cur) {
      body += `<div class="rm-vblock">
        <div class="rm-vrow"><span>Income next wave</span><b>+${inc(cur.income)} Blood</b></div>
        <div class="rm-vrow"><span>Civic Perk</span><b>${esc(cur.perkLabel)}</b></div>
      </div>`;
    } else {
      body += `<div class="rm-empty">A cleared, lantern-lit foundation pad. Raise a civic building here to earn Blood every wave and aid the defense.</div>`;
    }
    body += `<div class="rm-tiers">${tier(1)}${tier(2)}</div>`;
    if (cost !== null) {
      const verb = level === 0 ? 'Build' : 'Upgrade';
      body += `<div class="rm-vblock next">
        <div class="rm-vheadrow"><span>${level === 0 ? 'Construct' : 'Upgrade to Level 2'}</span><span class="rm-vcost">${icon('blood')}${cost}</span></div>
        <div class="rm-vrow"><span>Income next wave</span><b>+${inc(next.income)} Blood</b></div>
        <div class="rm-vrow"><span>Civic Perk</span><b>${esc(next.perkLabel)}</b></div>
        <p class="rm-vnext-desc">${esc(next.description)}</p>
      </div>
      <button class="rm-cta rm-vbuild${poor ? ' unaffordable' : ''}" data-action="civic"${poor ? ' data-disabled="1" aria-disabled="true"' : ''} type="button" aria-label="${verb} ${esc(
        def.name,
      )} for ${cost} Blood">${icon('up')}<span>${verb}</span><span class="rm-cta-cost">${icon('blood')}${cost}</span></button>`;
    } else {
      body += `<div class="rm-max">Mastered — the village prospers.</div>`;
    }

    el.className = 'rm-panel rm-village';
    el.style.setProperty('--acc', def.accent);
    el.innerHTML = `
      <div class="rm-vhead">
        <span class="rm-pico">${icon(b.type)}</span>
        <div class="rm-ptitle">
          <div class="rm-pname">${esc(def.name)}</div>
          <div class="rm-vpips"><span class="rm-psub" style="margin-top:0">${esc(lvLabel)}</span><span class="rm-piprow">${pips}</span></div>
        </div>
        <button class="rm-x" data-action="close" type="button" title="Close (Esc)" aria-label="Close">${icon('close')}</button>
      </div>
      <p class="rm-desc">${esc(def.description)}</p>
      ${body}`;

    // Measure the width now; updatePosition re-applies the dynamic max-height and measures the final height.
    this.panelW = el.offsetWidth || VILLAGE_W;
    this.villageLayoutKey = '';
  }

  /* ================================================================ */
  /* Live (per-frame) updates                                         */
  /* ================================================================ */

  private queryLive(): void {
    this.liveMemo = {};
    const root = this.panelEl;
    if (!root) {
      this.live = {};
      return;
    }
    const q = (sel: string): HTMLElement | null => root.querySelector<HTMLElement>(sel);
    this.live = {
      kills: q('[data-live="kills"]'),
      shots: q('[data-live="shots"]'),
      dps: q('[data-live="dps"]'),
      chipDisabled: q('[data-chip="disabled"]'),
      chipDisabledText: q('[data-live="disText"]'),
      chipSlow: q('[data-chip="slowed"]'),
      chipBeacon: q('[data-chip="beacon"]'),
      chipWard: q('[data-chip="ward"]'),
      chipRamp: q('[data-chip="ramp"]'),
      chipRampText: q('[data-live="rampText"]'),
      chipRampBar: q('[data-live="rampBar"]'),
    };
  }

  /** Update countdowns, status chips, beam heat, kills & shots. Returns true when a chip toggled visibility. */
  private updateLive(state: GameState, tower: TowerState): boolean {
    const L = this.live;
    const memo = this.liveMemo;
    let visChanged = false;

    const write = (key: string, el: HTMLElement | null | undefined, val: string): void => {
      if (!el || memo[key] === val) return;
      memo[key] = val;
      el.textContent = val;
    };
    const show = (key: string, el: HTMLElement | null | undefined, on: boolean): void => {
      if (!el) return;
      const v = on ? '1' : '0';
      if (memo[key] === v) return;
      memo[key] = v;
      el.classList.toggle('off', !on);
      visChanged = true;
    };

    const clock = state.clock ?? 0;
    const disabledUntil = tower.disabledUntil ?? 0;
    const disabledLeft = disabledUntil - clock;
    const isDisabled = disabledLeft > 0;
    show('chipDisabled', L.chipDisabled, isDisabled);
    if (isDisabled) write('disText', L.chipDisabledText, `${Math.max(0, disabledLeft).toFixed(1)}s`);
    show('chipSlow', L.chipSlow, !!tower.auraSlowed);
    show('chipBeacon', L.chipBeacon, !!tower.beaconBoosted);
    show('chipWard', L.chipWard, !!tower.beaconProtected && !tower.beaconBoosted);
    write('kills', L.kills, String(tower.kills ?? 0));
    write('shots', L.shots, String(tower.shotsFired ?? 0));

    if (tower.type === 'beam' && (L.chipRamp || L.dps)) {
      const def = getTowerLevelDefFromState(tower);
      const heat = clamp(tower.beamHeat ?? 0, 0, 1);
      const rampMax = def.rampMax ?? 0;
      const firing = (tower.beamActive ?? false) || heat > 0.01;
      show('chipRamp', L.chipRamp, firing);
      if (firing) {
        write('rampText', L.chipRampText, `Ramp +${Math.round(heat * rampMax * 100)}% · Heat ${Math.round(heat * 100)}%`);
        if (L.chipRampBar) {
          const w = `${Math.round(heat * 100)}%`;
          if (memo.rampBar !== w) {
            memo.rampBar = w;
            L.chipRampBar.style.width = w;
          }
        }
      }
      write('dps', L.dps, fmt(dpsOf(def) * (1 + rampMax * heat)));
    }
    return visChanged;
  }

  /* ================================================================ */
  /* Per-frame refresh                                                */
  /* ================================================================ */

  refresh(state: GameState): void {
    if (this.mode === 'none' || !this.wrap) return;
    this.state = state;

    if (this.mode === 'tower') {
      const tw = state.towers.find((t) => t.id === this.towerId);
      if (!tw) {
        this.close();
        return;
      }
    }

    this.measureHud();
    const safeChanged = this.safeKey !== this.lastSafeKey;
    this.lastSafeKey = this.safeKey;

    let dirty = safeChanged;
    const sig = this.computeSignature(state);
    if (sig !== this.signature) {
      const first = this.signature === '';
      this.signature = sig;
      if (!first) this.wrap.classList.add('settled');
      if (this.mode === 'build') this.renderBuild(state);
      else if (this.mode === 'tower') this.renderTower(state);
      else this.renderVillage(state);

      // Drop hover state that points at a control which no longer exists (e.g. Upgrade after Lv1→Lv2).
      if (this.hoverKey !== null && !this.wrap.querySelector(`[data-hover="${this.hoverKey}"]`)) {
        this.hoverKey = null;
        this.hoverTip = true;
      }
      this.applyHover();
      dirty = true;
    }

    if (this.mode === 'tower' && this.towerId) {
      const tw = state.towers.find((t) => t.id === this.towerId);
      if (tw) {
        const vis = this.updateLive(state, tw);
        if (vis) dirty = true;
      }
    }

    this.updatePosition(state);
    if (dirty) this.positionAll();
  }

  /* ================================================================ */
  /* Placement                                                        */
  /* ================================================================ */

  /**
   * Measure the real HUD chrome so the radial UI never hides it:
   * - safeTop sits below the top-centre wave HUD block (`.hud-center` / `#hud-wave-panel`),
   * - safeBottom clears the bottom `.spell-bar`,
   * - waveLeft/waveRight describe the wave panel's horizontal band so side panels can step
   *   out from underneath it (only panels that overlap that band need the tall safeTop).
   */
  private measureHud(): void {
    const H = window.innerHeight;
    const W = window.innerWidth;
    const live = (el: HTMLElement | null, sel: string): HTMLElement | null => {
      if (el && el.isConnected) return el;
      return document.querySelector<HTMLElement>(sel);
    };
    this.hudWaveEl = live(this.hudWaveEl, '#hud-wave-panel');
    this.hudCenterEl = live(this.hudCenterEl, '.hud-center');
    this.hudSpellEl = live(this.hudSpellEl, '.spell-bar');

    const waveRect = this.hudWaveEl ? this.hudWaveEl.getBoundingClientRect() : null;
    const centerRect = this.hudCenterEl ? this.hudCenterEl.getBoundingClientRect() : null;
    const waveVisible = !!waveRect && waveRect.width >= 2 && waveRect.height >= 2;
    const centerVisible = !!centerRect && centerRect.width >= 2 && centerRect.height >= 2;

    let safeTop = SAFE_TOP;
    const bottoms: number[] = [];
    if (centerVisible) bottoms.push(centerRect!.bottom);
    if (waveVisible) bottoms.push(waveRect!.bottom);
    for (const b of bottoms) {
      if (b > 40 && b < H - 60) safeTop = Math.max(safeTop, b + HUD_GAP);
    }

    const band = waveVisible ? waveRect! : centerVisible ? centerRect! : null;
    const hasWave = !!band;
    const waveLeft = band ? band.left : 0;
    const waveRight = band ? band.right : 0;

    let safeBottom = SAFE_BOTTOM;
    if (this.hudSpellEl) {
      const sr = this.hudSpellEl.getBoundingClientRect();
      if (sr.width >= 2 && sr.height >= 2 && sr.top > H * 0.45 && sr.top < H - 20) {
        safeBottom = Math.max(safeBottom, H - sr.top + HUD_GAP);
      }
    }

    // Keep the insets sane on very small windows.
    this.safeTop = Math.min(safeTop, Math.max(SAFE_TOP, H * 0.62));
    this.safeBottom = Math.min(safeBottom, Math.max(SAFE_BOTTOM, H * 0.42));
    this.hasWave = hasWave;
    this.waveLeft = waveLeft;
    this.waveRight = waveRight;
    this.safeKey = `${Math.round(this.safeTop)}|${Math.round(this.safeBottom)}|${Math.round(waveLeft)}|${Math.round(
      waveRight,
    )}|${hasWave ? 1 : 0}|${W}x${H}`;
  }

  /** True when [x, x + w] overlaps the horizontal span of the top-centre wave HUD panel. */
  private overlapsWaveX(x: number, w: number): boolean {
    if (!this.hasWave) return false;
    return x < this.waveRight + 4 && x + w > this.waveLeft - 4;
  }

  /** Minimum top offset for a panel occupying [x, x + w]: only panels under the wave band must clear the full safeTop. */
  private topClearFor(x: number, w: number): number {
    return this.overlapsWaveX(x, w) ? Math.max(SAFE_TOP, this.safeTop) : SAFE_TOP;
  }

  private updatePosition(state: GameState): void {
    if (!this.wrap) return;
    const W = window.innerWidth;
    const H = window.innerHeight;

    let wx = 0;
    let wy = 1.2;
    let wz = 0;
    if (this.mode === 'village') {
      const vp = state.map.villagePlots.find((v) => v.id === this.plotId);
      if (!vp) return;
      wx = vp.x;
      wz = vp.z;
      wy = 1.2;
    } else {
      const plot = state.map.towerPlots.find((p) => p.id === this.plotId);
      if (!plot) return;
      wx = plot.x;
      wz = plot.z;
      wy = this.mode === 'tower' ? 1.9 : 0.85;
    }

    const scr = this.engine.projectToScreen(wx, wy, wz);
    this.projX = scr.x;
    this.projY = scr.y;

    const bandTop = this.safeTop;
    const bandBottom = H - this.safeBottom;

    if (this.mode === 'village') {
      const cw = this.panelW || VILLAGE_W;
      const padX = 10;
      const x = W - padX * 2 >= cw ? clamp(scr.x, padX + cw / 2, W - padX - cw / 2) : W / 2;
      const clear = this.topClearFor(x - cw / 2, cw);
      // Cap the card height to the safe band under/outside the wave panel and measure it (only when inputs change).
      const el = this.panelEl;
      if (el && !el.classList.contains('off')) {
        const maxH = Math.max(160, Math.floor(H - this.safeBottom - clear - 8));
        const vKey = `${maxH}|${W}x${H}`;
        if (this.villageLayoutKey !== vKey) {
          this.villageLayoutKey = vKey;
          el.style.maxHeight = `${maxH}px`;
          this.panelW = el.offsetWidth || cw;
          this.panelH = el.offsetHeight || this.panelH;
        }
      }
      const ch = this.panelH || 420;
      const minY = clear + ch / 2;
      const maxY = H - this.safeBottom - ch / 2;
      const y = minY <= maxY ? clamp(scr.y - 18, minY, maxY) : clear + (H - this.safeBottom - clear) / 2;
      this.anchorX = x;
      this.anchorY = y;
    } else {
      const ext = this.mode === 'build' ? BUILD_EXT : TOWER_EXT;
      const padX = ext + 6;
      const x = W >= padX * 2 + 8 ? clamp(scr.x, padX, W - padX) : W / 2;
      const minY = bandTop + ext;
      const maxY = bandBottom - ext;
      let y: number;
      if (minY <= maxY) {
        y = clamp(scr.y, minY, maxY);
      } else {
        // Safe band shorter than the ring: centre inside the band (keeps HUD clearance symmetric) without leaving the viewport.
        const mid = bandTop + (bandBottom - bandTop) / 2;
        const lo = Math.min(ext + 4, H / 2);
        const hi = Math.max(H - ext - 4, H / 2);
        y = clamp(mid, lo, hi);
      }
      this.anchorX = x;
      this.anchorY = y;
    }

    const key = `${Math.round(this.anchorX)},${Math.round(this.anchorY)},${W},${H}`;
    if (key !== this.lastAnchorKey) {
      this.lastAnchorKey = key;
      this.wrap.style.left = `${this.anchorX.toFixed(1)}px`;
      this.wrap.style.top = `${this.anchorY.toFixed(1)}px`;
      this.updateStem();
      this.positionAll();
    }
  }

  private updateStem(): void {
    const stem = this.stemEl;
    if (!stem) return;
    const dx = this.projX - this.anchorX;
    const dy = this.projY - this.anchorY;
    const len = Math.hypot(dx, dy);
    if (len < 18) {
      stem.classList.add('off');
      return;
    }
    stem.classList.remove('off');
    const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    stem.style.width = `${Math.round(len - 4)}px`;
    stem.style.transform = `rotate(${ang.toFixed(2)}deg)`;
  }

  /**
   * Position the dossier panel and tooltip beside the ring, clamped inside the HUD-safe viewport.
   * The tower dossier prefers the side of the ring that is NOT underneath the top-centre wave panel
   * (toward the nearest screen edge) when it fits there; otherwise it stays on the inner side and its
   * top is clamped below the wave HUD. Panels are height-capped to the remaining safe band (internal
   * scroll if content still overflows) so they never cover the HUD chrome.
   */
  private positionAll(): void {
    if (!this.wrap) return;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const ax = this.anchorX;
    const ay = this.anchorY;

    if (this.mode === 'village') {
      const el = this.panelEl;
      if (el) {
        this.panelW = el.offsetWidth || VILLAGE_W;
        this.panelH = el.offsetHeight || this.panelH;
        el.style.left = `${Math.round(-this.panelW / 2)}px`;
        el.style.top = `${Math.round(-this.panelH / 2)}px`;
      }
      return;
    }

    let pvx: number | null = null;
    let pvy = 0;
    if (this.panelEl && this.mode === 'tower') {
      const panel = this.panelEl;
      this.panelW = panel.offsetWidth || PANEL_W;
      const off = TOWER_EXT + PANEL_GAP;
      const rawX = (side: 'left' | 'right'): number => (side === 'right' ? ax + off : ax - off - this.panelW);
      const fits = (side: 'left' | 'right'): boolean => {
        const r = rawX(side);
        return r >= 8 && r + this.panelW <= W - 8;
      };
      const xOf = (side: 'left' | 'right'): number => clamp(rawX(side), 8, Math.max(8, W - 8 - this.panelW));
      const inner: 'left' | 'right' = ax < W / 2 ? 'right' : 'left';
      const outer: 'left' | 'right' = inner === 'right' ? 'left' : 'right';
      let side: 'left' | 'right' = inner;
      if (this.overlapsWaveX(xOf(inner), this.panelW) && fits(outer) && !this.overlapsWaveX(xOf(outer), this.panelW)) {
        side = outer;
      }
      this.panelSide = side;
      pvx = xOf(side);
      const clear = this.topClearFor(pvx, this.panelW);
      const maxH = Math.max(180, Math.floor(H - this.safeBottom - clear - 8));
      panel.style.maxHeight = `${maxH}px`;
      this.panelH = panel.offsetHeight || this.panelH;
      const maxY = Math.max(clear, H - this.safeBottom - this.panelH);
      pvy = clamp(ay - this.panelH * 0.5, clear, maxY);
      panel.style.left = `${Math.round(pvx - ax)}px`;
      panel.style.top = `${Math.round(pvy - ay)}px`;
    }

    this.tipSide = this.computeTipSide();

    const tip = this.tipEl;
    if (tip && !tip.classList.contains('off')) {
      this.tipW = tip.offsetWidth || TIP_W;
      this.tipH = tip.offsetHeight || 240;
      const off = this.mode === 'build' ? BUILD_RING + 10 : TOWER_EXT + PANEL_GAP;
      const rawX = this.tipSide === 'right' ? ax + off : ax - off - this.tipW;
      const vx = clamp(rawX, 8, Math.max(8, W - 8 - this.tipW));
      const minY = this.safeTop;
      const maxY = Math.max(minY, H - this.safeBottom - this.tipH);
      const vy = clamp(ay - this.tipH * 0.5, minY, maxY);
      let tipX = vx;
      // Tower mode: if the tooltip would cover the dossier panel, slide it just past the panel.
      if (this.mode === 'tower' && pvx !== null) {
        const overlapX = tipX < pvx + this.panelW + 6 && tipX + this.tipW > pvx - 6;
        const overlapY = vy < pvy + this.panelH + 4 && vy + this.tipH > pvy - 4;
        if (overlapX && overlapY) {
          const beside = this.tipSide === 'left' ? pvx - 8 - this.tipW : pvx + this.panelW + 8;
          if (beside >= 8 && beside + this.tipW <= W - 8) tipX = beside;
        }
      }
      tip.style.left = `${Math.round(tipX - ax)}px`;
      tip.style.top = `${Math.round(vy - ay)}px`;
    }
  }

  private computeTipSide(): 'left' | 'right' {
    const W = window.innerWidth;
    const ax = this.anchorX;
    const off = this.mode === 'build' ? BUILD_RING + 10 : TOWER_EXT + PANEL_GAP;
    const need = TIP_W + 10;
    const canR = W - ax - off >= need;
    const canL = ax - off >= need;
    if (this.mode === 'tower') {
      // Prefer the side opposite the dossier panel so the tooltip never covers it.
      const opp: 'left' | 'right' = this.panelSide === 'right' ? 'left' : 'right';
      if (opp === 'left' ? canL : canR) return opp;
      const same: 'left' | 'right' = opp === 'left' ? 'right' : 'left';
      if (same === 'left' ? canL : canR) return same;
    }
    if (canR && canL) return W - ax >= ax ? 'right' : 'left';
    if (canR) return 'right';
    if (canL) return 'left';
    return W - ax >= ax ? 'right' : 'left';
  }

  /* ================================================================ */
  /* Hover preview, tooltip & next-level delta                        */
  /* ================================================================ */

  private setHover(key: HoverKey, tipOk = true): void {
    if (key === this.hoverKey && (key === null || tipOk === this.hoverTip)) return;
    this.hoverKey = key;
    this.hoverTip = key === null ? true : tipOk;
    this.applyHover();
  }

  private applyHover(): void {
    const state = this.state;
    if (!state || this.mode === 'none' || !this.wrap) return;
    if (this.mode === 'village') return;
    const plot = state.map.towerPlots.find((p) => p.id === this.plotId);
    if (!plot) return;
    const key = this.hoverKey;
    let tip = '';
    let showTip = false;

    if (this.mode === 'build') {
      if (key && key.startsWith('build:')) {
        const type = key.slice(6) as TowerType;
        if (TOWERS[type]) {
          const base = TOWERS[type];
          this.actions.previewRange(plot.x, plot.z, effectiveRange(state, base.levels.lv1), base.accent);
          tip = buildTipHtml(state, type);
          showTip = true;
        } else {
          this.actions.hideRangePreview();
        }
      } else {
        this.actions.hideRangePreview();
      }
      if (!showTip) {
        tip = buildDefaultTipHtml(state);
        showTip = true;
      }
    } else if (this.mode === 'tower' && this.towerId) {
      const tower = state.towers.find((t) => t.id === this.towerId);
      if (!tower) return;
      const base = TOWERS[tower.type];
      const cur = getTowerLevelDefFromState(tower);
      let previewDef: TowerLevelDef = cur;

      if (key === 'upgrade' && tower.level === 1) {
        const next = getTowerLevelDef(tower.type, 2, null);
        previewDef = next;
        tip = upgradeTipHtml(tower.type, next, towerUpgradeCost(state, tower));
        showTip = true;
      } else if ((key === 'branch:A' || key === 'branch:B') && tower.level === 2) {
        const letter: TowerBranch = key === 'branch:B' ? 'B' : 'A';
        const bdef = letter === 'A' ? base.levels.branchA : base.levels.branchB;
        const lvl = getTowerLevelDef(tower.type, 3, letter);
        previewDef = lvl;
        if (this.hoverTip) {
          tip = branchTipHtml(tower.type, letter, bdef, lvl, towerUpgradeCost(state, tower, letter));
          showTip = true;
        }
      } else if (key === 'target') {
        tip = targetingTipHtml(tower);
        showTip = true;
      } else if (key === 'sell') {
        tip = sellTipHtml(state, tower, cur, towerSellQuote(state, tower));
        showTip = true;
      }
      // Range ring: always visible while a tower is selected (hovered upgrade shows the candidate range).
      this.actions.previewRange(plot.x, plot.z, effectiveRange(state, previewDef), base.accent);
      this.updateNextPreview(tower);
    }

    const el = this.tipEl;
    if (el) {
      if (showTip && tip) {
        if (this.tipHtml !== tip) {
          this.tipHtml = tip;
          el.innerHTML = tip;
        }
        el.classList.remove('off');
      } else {
        if (this.tipHtml !== '') {
          this.tipHtml = '';
          el.innerHTML = '';
        }
        el.classList.add('off');
      }
    }
    this.positionAll();
  }

  /** Refresh the "next level" delta block for the hovered upgrade / branch (defaults: Lv2 at Lv1, 3A at Lv2). */
  private updateNextPreview(tower: TowerState): void {
    if (!this.panelEl || tower.level === 3) return;
    const el = this.panelEl.querySelector<HTMLElement>('[data-next]');
    if (!el) return;
    const base = TOWERS[tower.type];
    const cur = getTowerLevelDefFromState(tower);
    let key: string;
    let title: string;
    let small: string;
    let to: TowerLevelDef;
    if (tower.level === 1) {
      to = getTowerLevelDef(tower.type, 2, null);
      key = `lv2:${tower.type}`;
      title = `Upgrade → ${to.name}`;
      small = 'Lv. 2 preview';
    } else {
      const letter: TowerBranch = this.hoverKey === 'branch:B' ? 'B' : 'A';
      const hovered = this.hoverKey === 'branch:A' || this.hoverKey === 'branch:B';
      to = getTowerLevelDef(tower.type, 3, letter);
      key = `${letter}:${tower.type}:${hovered ? 'h' : 'd'}`;
      title = `Specialize → ${base.levels[letter === 'A' ? 'branchA' : 'branchB'].name}`;
      small = hovered ? `3${letter} preview` : `3${letter} · hover a card`;
    }
    if (this.nextKey === key) return;
    this.nextKey = key;
    el.innerHTML = `<div class="rm-next-head"><span>${esc(title)}</span><small>${esc(small)}</small></div><div class="rm-next-body">${deltaHtml(
      tower.type,
      cur,
      to,
    )}</div>`;
    this.positionAll();
  }

  /* ================================================================ */
  /* Events (delegated)                                               */
  /* ================================================================ */

  private onClick = (e: MouseEvent): void => {
    const origin = e.target as Element | null;
    const target = origin && typeof origin.closest === 'function' ? origin.closest<HTMLElement>('[data-action]') : null;
    if (!target || !this.root.contains(target)) return;
    e.stopPropagation();
    e.preventDefault();
    const action = target.dataset.action;
    if (action === 'close') {
      this.actions.sfxClick();
      this.close();
      return;
    }
    this.actions.sfxClick();
    if (target.dataset.disabled === '1' || target.getAttribute('aria-disabled') === 'true') return;
    switch (action) {
      case 'build':
        if (this.plotId && target.dataset.arg) this.actions.build(this.plotId, target.dataset.arg as TowerType);
        break;
      case 'upgrade':
        if (this.towerId) this.actions.upgrade(this.towerId);
        break;
      case 'specialize':
        if (this.towerId && target.dataset.arg) this.actions.specialize(this.towerId, target.dataset.arg as TowerBranch);
        break;
      case 'target':
        if (this.towerId) this.actions.cycleTargeting(this.towerId);
        break;
      case 'sell':
        if (this.towerId) this.actions.sell(this.towerId);
        break;
      case 'civic':
        if (this.plotId) this.actions.civic(this.plotId);
        break;
      default:
        break;
    }
  };

  private onPointerOver = (e: PointerEvent): void => {
    const origin = e.target as Element | null;
    const target = origin && typeof origin.closest === 'function' ? origin.closest<HTMLElement>('[data-hover]') : null;
    if (!target) return;
    this.setHover(target.dataset.hover || null, target.dataset.tip !== '0');
  };

  private onPointerOut = (e: PointerEvent): void => {
    const origin = e.target as Element | null;
    const target = origin && typeof origin.closest === 'function' ? origin.closest<HTMLElement>('[data-hover]') : null;
    if (!target) return;
    const related = e.relatedTarget as Element | null;
    if (related && target.contains(related)) return;
    const next = related && typeof related.closest === 'function' ? related.closest<HTMLElement>('[data-hover]') : null;
    if (next) {
      this.setHover(next.dataset.hover || null, next.dataset.tip !== '0');
      return;
    }
    // Keep the hover preview only while a keyboard-focused (:focus-visible) control still owns focus;
    // a mouse click leaves focus on the button but should still clear when the pointer leaves.
    const active = document.activeElement as HTMLElement | null;
    if (active && target.contains(active) && target.dataset.hover === this.hoverKey) {
      let keyboardFocus = false;
      try {
        keyboardFocus = active.matches(':focus-visible');
      } catch {
        keyboardFocus = false;
      }
      if (keyboardFocus) return;
    }
    this.setHover(null, true);
  };

  private onFocusIn = (e: FocusEvent): void => {
    const origin = e.target as Element | null;
    const target = origin && typeof origin.closest === 'function' ? origin.closest<HTMLElement>('[data-hover]') : null;
    if (target) this.setHover(target.dataset.hover || null, target.dataset.tip !== '0');
  };

  private onFocusOut = (e: FocusEvent): void => {
    const origin = e.target as Element | null;
    const target = origin && typeof origin.closest === 'function' ? origin.closest<HTMLElement>('[data-hover]') : null;
    if (!target) return;
    const related = e.relatedTarget as Element | null;
    const next = related && typeof related.closest === 'function' ? related.closest<HTMLElement>('[data-hover]') : null;
    if (next) {
      this.setHover(next.dataset.hover || null, next.dataset.tip !== '0');
      return;
    }
    if (target.dataset.hover === this.hoverKey) this.setHover(null, true);
  };
}
