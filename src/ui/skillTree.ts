import {
  GRIMOIRE_SPELLS,
  SKILL_BRANCHES,
  SKILL_NODES,
  SKILL_NODE_MAP,
  skillBlockReason,
  skillCostAtRank,
  skillRank,
  totalEssenceInvested,
  type GrimoireSpellDef,
  type SkillBranchDef,
  type SkillNodeDef,
} from '../data/meta';
import { SPELLS, SPELL_SLOT_COUNT } from '../data/balance';
import {
  assignSpellSlot,
  isSpellUnlocked,
  loadoutForProfile,
  purchaseSkill,
  purchaseSpellUnlock,
  spellUnlockCostFor,
  type Profile,
} from '../meta/profile';
import type { MetaBonuses, SpellId } from '../types';
import { icon } from './icons';

export interface SkillTreeCallbacks {
  /** Called after a successful purchase / unlock / slot change (the profile has already been mutated & saved). */
  onChange?(): void;
  /** Called when the built-in Back button / Escape asks to leave the Codex. */
  onClose?(): void;
}

interface NodeState {
  rank: number;
  cost: number | null;
  maxed: boolean;
  locked: boolean;
  affordable: boolean;
  /** Human readable block reason from `skillBlockReason` ('' when purchasable). */
  reason: string;
  /** Prerequisite nodes whose rank requirement is not yet met. */
  unmet: SkillNodeDef[];
}

interface GrimFlash {
  unlockSpell?: SpellId;
  spellId?: SpellId;
  slots?: number[];
}

const EFFECT_LABELS: Record<keyof MetaBonuses, { label: string; kind: 'pct' | 'flat' | 'sec' | 'mult' }> = {
  towerDamage: { label: 'tower damage', kind: 'pct' },
  towerFireRate: { label: 'tower attack speed', kind: 'pct' },
  towerRange: { label: 'tower range', kind: 'pct' },
  critChance: { label: 'critical strike chance', kind: 'pct' },
  critMult: { label: 'critical multiplier', kind: 'mult' },
  armorPierce: { label: 'armor pierce', kind: 'flat' },
  upgradeDiscount: { label: 'upgrade cost', kind: 'pct' },
  buildDiscount: { label: 'build cost', kind: 'pct' },
  startBlood: { label: 'starting Blood', kind: 'flat' },
  killBlood: { label: 'Blood from kills', kind: 'pct' },
  civicIncome: { label: 'civic income', kind: 'pct' },
  civicDiscount: { label: 'civic cost', kind: 'pct' },
  spellHaste: { label: 'spell cooldowns', kind: 'pct' },
  spellPower: { label: 'spell power', kind: 'pct' },
  gateMaxHp: { label: 'max Gate HP', kind: 'flat' },
  gateRepair: { label: 'Gate HP repaired per wave', kind: 'flat' },
  sellRateBonus: { label: 'sell refund rate', kind: 'pct' },
  essenceGain: { label: 'Essence gain', kind: 'pct' },
  bloodMoonDuration: { label: 'Blood Moon duration', kind: 'sec' },
  executeThreshold: { label: 'execute threshold', kind: 'pct' },
};

/** Short, single-glance effect blurbs for the Grimoire slot cards & collection. */
const SPELL_SHORT: Record<SpellId, string> = {
  mist: 'Slow 50% · Silence auras · 5s',
  swoop: '85 AP slash · Execute below 15% HP',
  nova: '140 AP burst · Stun 1.2s · Burn',
  bloodmoon: '+40% tower haste · −20% enemy speed',
  flock: 'Swarm 4.5s · Silence + 16/s DoT',
  meteor: '260 AP comet · Stun 1s · Ignite',
  pact: 'Instant Blood +110 · +6 per wave',
  veil: '+30% range · +20% crit · Aura ward · 8s',
};

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'));
}

/** Format the cumulative effect of a node at `rank` (e.g. "+8% tower damage"). */
function formatEffectTotal(def: SkillNodeDef, rank: number): string {
  if (rank <= 0) return '';
  const parts: string[] = [];
  for (const key of Object.keys(def.effect) as (keyof MetaBonuses)[]) {
    const per = def.effect[key];
    if (per === undefined) continue;
    const meta = EFFECT_LABELS[key];
    const value = per * rank;
    if (!meta) {
      parts.push(`${value >= 0 ? '+' : '−'}${Math.abs(value)}`);
      continue;
    }
    const sign = value >= 0 ? '+' : '−';
    const mag = Math.abs(value);
    if (meta.kind === 'pct') parts.push(`${sign}${Math.round(mag * 100)}% ${meta.label}`);
    else if (meta.kind === 'sec') parts.push(`${sign}${Number(mag.toFixed(2))}s ${meta.label}`);
    else if (meta.kind === 'mult') parts.push(`${sign}${mag.toFixed(2)}× ${meta.label}`);
    else parts.push(`${sign}${Number(mag.toFixed(2))} ${meta.label}`);
  }
  return parts.join(' · ');
}

/* Branch grid geometry: 3 columns (col -1, 0, 1) × 5 tiers (0..4). */
const colCenter = (col: number): number => (((col + 1) + 0.5) / 3) * 100;
const rowCenter = (tier: number): number => ((tier + 0.5) / 5) * 100;

/**
 * The Codex Sanguinis view (V2):
 *  - three skill branch columns (Warlord / Sanguine / Covenant) with SVG prerequisite
 *    links, node cards, and a detail panel with a Buy button (purchaseSkill);
 *  - the Forbidden Grimoire below: 4 battle spell slots, all 8 spells of the
 *    collection (4 starters + 4 unlockable forbidden spells), Unlock buttons
 *    (purchaseSpellUnlock) and intuitive slot swapping (assignSpellSlot).
 * Buying / unlocking / placing mutates & saves the profile, re-renders, then
 * calls `cb.onChange`.
 */
export class SkillTreeView {
  private root: HTMLElement;
  private cb: SkillTreeCallbacks;
  private profile: Profile | null = null;
  private selectedId: string | null = null;
  private pendingFocus: string | null = null;
  private flashId: string | null = null;
  private flashTimer = 0;

  /* Forbidden Grimoire state */
  private selectedSpell: SpellId | null = null;
  private selectedSlot: number | null = null;
  private grNotice = '';
  private grFlash: GrimFlash | null = null;
  private grFlashTimer = 0;

  constructor(root: HTMLElement, callbacks: SkillTreeCallbacks = {}) {
    this.root = root;
    this.cb = callbacks;
    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('keydown', this.onKeyDown);
  }

  render(profile: Profile): void {
    this.profile = profile;
    this.renderCurrent();
  }

  destroy(): void {
    window.clearTimeout(this.flashTimer);
    window.clearTimeout(this.grFlashTimer);
    this.flashTimer = 0;
    this.grFlashTimer = 0;
    this.root.removeEventListener('click', this.onClick);
    this.root.removeEventListener('keydown', this.onKeyDown);
    this.root.innerHTML = '';
    this.profile = null;
    this.pendingFocus = null;
    this.flashId = null;
    this.selectedSpell = null;
    this.selectedSlot = null;
    this.grNotice = '';
    this.grFlash = null;
  }

  /* ================================================================ */
  /* Rendering                                                        */
  /* ================================================================ */

  private renderCurrent(): void {
    const profile = this.profile;
    if (!profile) {
      this.root.innerHTML = '';
      return;
    }
    if (!this.selectedId || !SKILL_NODE_MAP[this.selectedId]) {
      this.selectedId = SKILL_NODES[0]?.id ?? null;
    }
    // Drop stale Grimoire selections (e.g. after a profile reset or external purchase).
    if (this.selectedSpell && !isSpellUnlocked(profile, this.selectedSpell)) this.selectedSpell = null;
    if (this.selectedSlot !== null && (this.selectedSlot < 0 || this.selectedSlot >= SPELL_SLOT_COUNT)) this.selectedSlot = null;
    const prevScroll = this.findScroller()?.scrollTop ?? 0;
    this.root.innerHTML = this.html(profile);
    const scroller = this.findScroller();
    if (scroller && prevScroll > 0) scroller.scrollTop = prevScroll;
    if (this.pendingFocus) this.applyPendingFocus();
  }

  private findScroller(): HTMLElement | null {
    const view = this.root.querySelector<HTMLElement>('.codex-view');
    if (!view) return null;
    return view.scrollHeight > view.clientHeight + 4 ? view : null;
  }

  private html(profile: Profile): string {
    const skills = profile.skills;
    const invested = totalEssenceInvested(skills);
    const earned = profile.totalEssenceEarned;
    let totalRanks = 0;
    let maxRanks = 0;
    for (const n of SKILL_NODES) {
      totalRanks += skillRank(skills, n.id);
      maxRanks += n.maxRank;
    }
    const spellsUnlocked = GRIMOIRE_SPELLS.reduce((sum, g) => sum + (isSpellUnlocked(profile, g.id) ? 1 : 0), 0);

    const branches = SKILL_BRANCHES.map((b) => this.branchHtml(b, profile)).join('');

    return `
      <div class="codex-view">
        <header class="codex-head">
          <div class="codex-title-wrap">
            <div class="codex-kicker">Metaprogression <span class="ck-sep">·</span> <span class="ck-ranks">${totalRanks} / ${maxRanks} ranks mastered</span></div>
            <h2 class="codex-title">Codex <span>Sanguinis</span></h2>
            <p class="codex-hint">${icon('info')} <span>Essence is earned from every run — victory or defeat — and every skill and spell you learn applies to every future battlefield.</span></p>
          </div>
          <div class="codex-stats">
            <div class="codex-stat codex-essence" title="Unspent Essence — spend it on skill nodes and forbidden spells.">
              <span class="cs-ico">${icon('essence')}</span>
              <span class="cs-text"><span class="cs-label">Essence</span><b class="cs-val" data-codex-essence>${profile.essence}</b></span>
            </div>
            <div class="codex-stat" title="Total Essence invested into Codex skills.">
              <span class="cs-ico gold">${icon('tree')}</span>
              <span class="cs-text"><span class="cs-label">Invested</span><b class="cs-val">${invested}</b></span>
            </div>
            <div class="codex-stat" title="Lifetime Essence earned across all runs.">
              <span class="cs-ico pale">${icon('trophy')}</span>
              <span class="cs-text"><span class="cs-label">Total Earned</span><b class="cs-val">${earned}</b></span>
            </div>
            <button class="codex-grim-jump" type="button" data-jump="grimoire" title="Jump to the Forbidden Grimoire — unlock and swap battle spells">
              ${icon('grimoire')}<span>Grimoire</span><b>${spellsUnlocked} / ${GRIMOIRE_SPELLS.length}</b>
            </button>
            ${
              this.cb.onClose
                ? `<button class="codex-back" type="button" data-codex-close title="Back (Esc)">${icon('arrow_left')}<span>Back</span></button>`
                : ''
            }
          </div>
        </header>

        <div class="codex-branches" role="group" aria-label="Skill paths">
          ${branches}
        </div>

        ${this.detailHtml(profile)}

        ${this.grimoireHtml(profile)}
      </div>
    `;
  }

  private branchHtml(b: SkillBranchDef, profile: Profile): string {
    const skills = profile.skills;
    const nodes = SKILL_NODES.filter((n) => n.branch === b.id);
    let ranks = 0;
    let maxRanks = 0;
    for (const n of nodes) {
      ranks += skillRank(skills, n.id);
      maxRanks += n.maxRank;
    }

    const links: string[] = [];
    for (const n of nodes) {
      for (const req of n.requires) {
        const from = SKILL_NODE_MAP[req.id];
        if (!from) continue;
        const x1 = colCenter(from.col).toFixed(2);
        const y1 = rowCenter(from.tier).toFixed(2);
        const x2 = colCenter(n.col).toFixed(2);
        const y2 = rowCenter(n.tier).toFixed(2);
        const dy = ((rowCenter(n.tier) - rowCenter(from.tier)) * 0.5).toFixed(2);
        const d = `M ${x1} ${y1} C ${x1} ${(Number(y1) + Number(dy)).toFixed(2)}, ${x2} ${(Number(y2) - Number(dy)).toFixed(2)}, ${x2} ${y2}`;
        const lit = skillRank(skills, req.id) >= req.rank;
        links.push(
          `<path class="st-link ${lit ? 'lit' : 'dim'}" data-from="${from.id}" data-to="${n.id}" d="${d}" vector-effect="non-scaling-stroke"/>`,
        );
      }
    }

    return `
      <section class="st-branch" data-branch="${b.id}" style="--br:${b.accent}" aria-label="${escapeHtml(b.title)}">
        <div class="st-branch-head">
          <span class="st-branch-ico">${icon(b.icon)}</span>
          <div class="st-branch-titlewrap">
            <div class="st-branch-name">${escapeHtml(b.name)}</div>
            <div class="st-branch-title">${escapeHtml(b.title)}</div>
          </div>
          <span class="st-branch-ranks" title="${ranks} of ${maxRanks} ranks learned on this path"><b>${ranks}</b> / ${maxRanks}</span>
        </div>
        <p class="st-branch-blurb">${escapeHtml(b.blurb)}</p>
        <div class="st-grid">
          <svg class="st-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">${links.join('')}</svg>
          ${nodes.map((n) => this.nodeHtml(n, profile)).join('')}
        </div>
      </section>
    `;
  }

  private nodeState(profile: Profile, def: SkillNodeDef): NodeState {
    const skills = profile.skills;
    const rank = skillRank(skills, def.id);
    const unmet = def.requires
      .filter((r) => skillRank(skills, r.id) < r.rank)
      .map((r) => SKILL_NODE_MAP[r.id])
      .filter((n): n is SkillNodeDef => !!n);
    const locked = unmet.length > 0;
    const maxed = rank >= def.maxRank;
    const reason = skillBlockReason(skills, profile.essence, def.id);
    return {
      rank,
      cost: skillCostAtRank(def.id, rank),
      maxed,
      locked,
      affordable: reason === '',
      reason,
      unmet,
    };
  }

  private pipsHtml(def: SkillNodeDef, rank: number): string {
    const out: string[] = [];
    for (let i = 0; i < def.maxRank; i++) out.push(`<i class="st-pip${i < rank ? ' on' : ''}"></i>`);
    return out.join('');
  }

  private nodeHtml(n: SkillNodeDef, profile: Profile): string {
    const st = this.nodeState(profile, n);
    const cls = ['st-node'];
    if (st.maxed) cls.push('mastered');
    else if (st.locked) cls.push('locked');
    else if (st.affordable) cls.push('affordable');
    else cls.push('unaffordable');
    if (this.selectedId === n.id) cls.push('selected');
    if (this.flashId === n.id) cls.push('just-bought');

    const reqNames = st.unmet.map((r) => r.name).join(', ');
    let foot: string;
    if (st.maxed) {
      foot = `<span class="st-node-status st-mastered-tag">${icon('star')} Mastered</span>`;
    } else if (st.locked) {
      foot = `<span class="st-node-status st-locked-tag">${icon('lock')} ${escapeHtml(reqNames)}</span>`;
    } else {
      foot = `<span class="st-node-cost">${icon('essence')}<b>${st.cost ?? 0}</b></span>`;
    }

    const stateText = st.maxed
      ? 'Mastered'
      : st.locked
        ? `Locked — requires ${reqNames}`
        : st.affordable
          ? `Ready to learn for ${st.cost} Essence`
          : `${st.cost} Essence — not enough Essence`;
    const aria = `${n.name}. Rank ${st.rank} of ${n.maxRank}. ${stateText}. ${n.perRank} per rank.`;

    return `
      <button type="button" class="${cls.join(' ')}" data-node="${n.id}" style="grid-column:${n.col + 2};grid-row:${n.tier + 1}" aria-pressed="${this.selectedId === n.id ? 'true' : 'false'}" aria-label="${escapeHtml(aria)}">
        <span class="st-node-top">
          <span class="st-node-ico">${icon(n.icon)}</span>
          <span class="st-node-pips" aria-hidden="true">${this.pipsHtml(n, st.rank)}</span>
        </span>
        ${st.locked ? `<span class="st-node-lock" aria-hidden="true">${icon('lock')}</span>` : ''}
        <span class="st-node-name">${escapeHtml(n.name)}</span>
        <span class="st-node-effect">${escapeHtml(n.perRank)}</span>
        ${foot}
      </button>
    `;
  }

  private detailHtml(profile: Profile): string {
    const id = this.selectedId;
    const def = id ? SKILL_NODE_MAP[id] : undefined;
    if (!def) {
      return `<aside class="codex-detail codex-detail-empty"><div class="cd-empty">${icon('tree')} Select a node in the Codex to inspect its secrets.</div></aside>`;
    }
    const branch = SKILL_BRANCHES.find((b) => b.id === def.branch) ?? SKILL_BRANCHES[0];
    const st = this.nodeState(profile, def);
    const canBuy = st.affordable;
    const cur = st.rank;
    const maxRank = def.maxRank;
    const pips = this.pipsHtml(def, cur);

    const curEffect = cur > 0 ? formatEffectTotal(def, cur) || def.perRank : '';
    const nextTotal = cur < maxRank ? formatEffectTotal(def, cur + 1) : '';
    const nextPreview = cur >= maxRank
      ? 'Path complete — Mastered'
      : cur > 0 && nextTotal
        ? `${def.perRank} → total ${nextTotal}`
        : def.perRank;

    const reqText =
      def.requires.length > 0
        ? def.requires.map((r) => `${SKILL_NODE_MAP[r.id]?.name ?? r.id}${r.rank > 1 ? ` (rank ${r.rank})` : ''}`).join(' · ')
        : 'None — open from the start';

    let badge: string;
    if (st.maxed) badge = '<span class="cd-badge maxed">Mastered</span>';
    else if (st.locked) badge = '<span class="cd-badge locked">Locked</span>';
    else if (canBuy) badge = '<span class="cd-badge ready">Ready to learn</span>';
    else badge = '<span class="cd-badge poor">Not enough Essence</span>';

    const actionLabel = st.maxed
      ? `${icon('check')} Mastered`
      : cur === 0
        ? `Learn Rank 1 — ${st.cost ?? 0} Essence`
        : `Upgrade to Rank ${cur + 1} — ${st.cost ?? 0} Essence`;
    const hint = canBuy
      ? cur === 0
        ? 'Inscribe this talent into your Codex.'
        : 'Deepen this talent — the bonus stacks with every rank.'
      : st.reason;

    const cls = ['codex-detail'];
    if (canBuy) cls.push('can-buy');
    if (st.maxed) cls.push('is-maxed');
    if (this.flashId === def.id) cls.push('just-bought');

    return `
      <aside class="${cls.join(' ')}" style="--br:${branch.accent}" aria-live="polite" aria-label="Selected skill details">
        <div class="cd-main">
          <div class="cd-icon${st.locked ? ' locked' : ''}">${icon(def.icon)}${st.locked ? `<span class="cd-icon-lock">${icon('lock')}</span>` : ''}</div>
          <div class="cd-text">
            <div class="cd-kicker">
              <span class="cd-branch">${escapeHtml(branch.title)}</span>
              <span class="cd-dot">·</span>
              <span>Tier ${def.tier + 1}</span>
              ${badge}
            </div>
            <div class="cd-name">
              <span>${escapeHtml(def.name)}</span>
              <span class="cd-pips" title="${cur} / ${maxRank} ranks" aria-hidden="true">${pips}</span>
              <span class="cd-rank-text">Rank ${cur} / ${maxRank}</span>
            </div>
            <p class="cd-desc">${escapeHtml(def.description)}</p>
          </div>
        </div>

        <div class="cd-effects">
          <div class="cd-eff">
            <span class="cd-eff-label">Per Rank</span>
            <b>${escapeHtml(def.perRank)}</b>
          </div>
          <div class="cd-eff cd-eff-cur">
            <span class="cd-eff-label">Current · Rank ${cur} / ${maxRank}</span>
            <b>${cur > 0 ? escapeHtml(curEffect) : 'Not yet learned'}</b>
          </div>
          <div class="cd-eff cd-eff-next">
            <span class="cd-eff-label">Next Rank Preview</span>
            <b>${escapeHtml(nextPreview)}</b>
          </div>
          <div class="cd-eff cd-eff-req">
            <span class="cd-eff-label">Requires</span>
            <b>${escapeHtml(reqText)}</b>
          </div>
        </div>

        <div class="cd-action">
          <div class="cd-cost-row">
            <span class="cd-cost-label">${cur === 0 ? 'Learn' : cur < maxRank ? `Rank ${cur + 1}` : 'Complete'}</span>
            <span class="cd-cost${st.maxed ? ' maxed' : ''}">${st.maxed ? `${icon('star')} Mastered` : `${icon('essence')} ${st.cost ?? 0}`}</span>
          </div>
          <button class="cd-buy${canBuy ? '' : ' disabled'}" type="button" data-buy ${canBuy ? '' : 'disabled'} aria-disabled="${canBuy ? 'false' : 'true'}">${actionLabel}</button>
          <div class="cd-reason${canBuy ? '' : ' blocked'}">${escapeHtml(hint)}</div>
        </div>
      </aside>
    `;
  }

  /* ================================================================ */
  /* Forbidden Grimoire: spell slots + collection                     */
  /* ================================================================ */

  private grimoireHtml(profile: Profile): string {
    const loadout = loadoutForProfile(profile);
    const total = GRIMOIRE_SPELLS.length;
    const unlockedCount = GRIMOIRE_SPELLS.reduce((sum, g) => sum + (isSpellUnlocked(profile, g.id) ? 1 : 0), 0);
    const starters = GRIMOIRE_SPELLS.filter((g) => g.starter).length;
    const forbidden = total - starters;
    const slotsHtml = loadout.map((id, i) => this.slotCardHtml(id, i, loadout)).join('');
    const cardsHtml = GRIMOIRE_SPELLS.map((g) => this.grimoireCardHtml(g, profile, loadout)).join('');

    let hint: string;
    let hintKind: 'info' | 'active' | 'notice';
    if (this.selectedSpell) {
      hint = `Placing ${SPELLS[this.selectedSpell].name} — choose a slot (Slot 1–4) above, or use the [1]–[4] buttons on its card.`;
      hintKind = 'active';
    } else if (this.selectedSlot !== null) {
      hint = `Slot ${this.selectedSlot + 1} (${SPELLS[loadout[this.selectedSlot]].name}) selected — click any unlocked spell below to equip it here.`;
      hintKind = 'active';
    } else if (this.grNotice) {
      hint = this.grNotice;
      hintKind = 'notice';
    } else {
      hint = 'Select an unlocked spell, then choose a slot — slots always stay at 4. Swapping two equipped spells exchanges their slots; a replaced spell remains unlocked.';
      hintKind = 'info';
    }
    const hintIcon = hintKind === 'notice' ? 'check' : hintKind === 'active' ? 'swap' : 'info';

    return `
      <section class="grimoire" id="codex-grimoire" aria-label="Forbidden Grimoire">
        <header class="gr-head">
          <div class="gr-title-wrap">
            <div class="gr-kicker">Forbidden Grimoire <span class="ck-sep">·</span> <span class="ck-ranks">Spells unlocked ${unlockedCount} / ${total}</span></div>
            <h3 class="gr-title">${icon('grimoire')}<span>Blood Sorcery</span></h3>
            <p class="gr-sub">Unlock forbidden spells with Essence and equip any 4 into your battle slots. Equip an already-slotted spell in another slot to swap the two; a replaced spell stays unlocked in your Grimoire forever.</p>
          </div>
          <div class="gr-head-right">
            <div class="gr-stat" title="Spells permanently unlocked (starter + forbidden).">
              <span class="gr-stat-label">Spells Unlocked</span>
              <b>${unlockedCount} / ${total}</b>
            </div>
            <button class="gr-jump" type="button" data-jump="branches" title="Jump back to the skill branches">${icon('tree')}<span>Skills</span></button>
          </div>
        </header>

        <div class="gr-slots-wrap">
          <div class="gr-slots-head">
            <span class="gr-slots-title">${icon('swap')}<span>Battle Loadout · Slots 1–4</span></span>
            <span class="gr-slots-hint ${hintKind}" data-gr-hint>${icon(hintIcon)}<span>${escapeHtml(hint)}</span></span>
          </div>
          <div class="gr-slots" role="group" aria-label="Equipped spell slots">${slotsHtml}</div>
        </div>

        <div class="gr-collection">
          <div class="gr-collection-head">
            <span class="gr-collection-title">${icon('star')}<span>Grimoire Collection</span></span>
            <span class="gr-collection-sub">${starters} starter spells · ${forbidden} forbidden spells</span>
            <span class="gr-collection-count" data-gr-count>${unlockedCount} / ${total} owned</span>
          </div>
          <div class="gr-grid">${cardsHtml}</div>
        </div>
      </section>
    `;
  }

  private slotCardHtml(id: SpellId, index: number, loadout: SpellId[]): string {
    const def = SPELLS[id];
    const selSlot = this.selectedSlot === index;
    const selHere = this.selectedSpell === id;
    const selSpellIdx = this.selectedSpell ? loadout.indexOf(this.selectedSpell) : -1;
    const changed = !!this.grFlash?.slots?.includes(index);
    const cls = ['gr-slot'];
    if (selSlot) cls.push('selected');
    if (this.selectedSpell) cls.push('choosing', selHere ? 'holds-selected' : 'drop-ready');
    if (selSpellIdx >= 0 && selSpellIdx !== index) cls.push('swap-target');
    if (changed) cls.push('just-changed');

    let tag: string;
    let ariaState: string;
    if (selSlot) {
      tag = 'Selected — choose a spell below';
      ariaState = 'Selected. Choose an unlocked spell below to equip it here.';
    } else if (this.selectedSpell) {
      if (selHere) {
        tag = 'Selected spell sits here';
        ariaState = 'Holds the selected spell.';
      } else if (selSpellIdx >= 0) {
        tag = `Swap with Slot ${selSpellIdx + 1}`;
        ariaState = `Click to swap with Slot ${selSpellIdx + 1}.`;
      } else {
        tag = 'Replace with selected spell';
        ariaState = 'Click to replace this spell with the selected spell. The replaced spell stays unlocked.';
      }
    } else if (this.selectedSlot !== null) {
      tag = 'Click an unlocked spell to place it here';
      ariaState = 'Another slot is selected.';
    } else if (changed) {
      tag = 'Updated';
      ariaState = 'Updated.';
    } else {
      tag = `Cooldown ${def.cooldown}s`;
      ariaState = 'Select this slot, then choose an unlocked spell to equip it here.';
    }
    const aria = `Slot ${index + 1}: ${def.name}. ${ariaState}`;

    return `
      <button type="button" class="${cls.join(' ')}" data-slot="${index}" data-slot-spell="${id}" aria-pressed="${selSlot ? 'true' : 'false'}" aria-label="${escapeHtml(aria)}" style="--acc:${def.accent}">
        <span class="gr-slot-top">
          <span class="gr-slot-num">Slot ${index + 1}</span>
          <span class="gr-slot-key">[${index + 1}]</span>
        </span>
        <span class="gr-slot-body">
          <span class="gr-slot-ico">${icon(id)}</span>
          <span class="gr-slot-text">
            <span class="gr-slot-name">${escapeHtml(def.name)}</span>
            <span class="gr-slot-effect">${escapeHtml(SPELL_SHORT[id])}</span>
          </span>
        </span>
        <span class="gr-slot-tag">${escapeHtml(tag)}</span>
      </button>
    `;
  }

  private grimoireCardHtml(g: GrimoireSpellDef, profile: Profile, loadout: SpellId[]): string {
    const id = g.id;
    const unlocked = isSpellUnlocked(profile, id);
    const slotIdx = loadout.indexOf(id);
    const cost = spellUnlockCostFor(profile, id);
    const isSelected = this.selectedSpell === id;
    const changed = this.grFlash?.spellId === id;
    const justUnlocked = this.grFlash?.unlockSpell === id;

    const cls = ['gr-card'];
    if (unlocked) cls.push(slotIdx >= 0 ? 'equipped' : 'unlocked');
    else cls.push('locked');
    if (isSelected) cls.push('selected');
    if (unlocked && this.selectedSlot !== null) cls.push('slot-armed');
    if (justUnlocked) cls.push('just-unlocked');
    if (changed) cls.push('just-changed');

    const statusBadge = slotIdx >= 0
      ? `<span class="gr-badge equipped">${icon('check')}<span>Equipped · Slot ${slotIdx + 1}</span></span>`
      : unlocked
        ? `<span class="gr-badge unlocked">${icon('lock_open')}<span>Unlocked</span></span>`
        : `<span class="gr-badge locked">${icon('lock')}<span>Locked</span></span>`;

    // Status badge lives in the wrapping tag row under the name so long names are never truncated.
    const selectContent = `
      <span class="gr-card-ico">${icon(g.icon)}${unlocked ? '' : `<span class="gr-card-lock">${icon('lock')}</span>`}</span>
      <span class="gr-card-title">
        <span class="gr-card-name">${escapeHtml(g.name)}</span>
        <span class="gr-card-tags">
          <span class="${g.starter ? 'gr-starter-tag' : 'gr-forbidden-tag'}">${g.starter ? 'Starter' : 'Forbidden'}</span>
          <span class="gr-cd" title="Base cooldown before Codex / Belfry reductions">${icon('clock')}<span>${g.cooldown}s</span></span>
          ${statusBadge}
        </span>
      </span>`;

    const selectEl = unlocked
      ? `<button type="button" class="gr-select" data-select-spell="${id}" aria-pressed="${isSelected ? 'true' : 'false'}" title="${isSelected ? 'Selected — click a slot above or choose another spell' : `Select ${escapeHtml(g.name)} to equip it in a slot`}">${selectContent}</button>`
      : `<div class="gr-select gr-select-locked">${selectContent}</div>`;

    let actions: string;
    if (unlocked) {
      const picks = Array.from({ length: SPELL_SLOT_COUNT }, (_, i) => {
        const cur = slotIdx === i;
        const label = cur ? `${escapeHtml(g.name)} is equipped in Slot ${i + 1}` : `Place ${escapeHtml(g.name)} in Slot ${i + 1}`;
        return `<button type="button" class="gr-pick${cur ? ' current' : ''}" data-place-spell="${id}" data-place-slot="${i}" aria-pressed="${cur ? 'true' : 'false'}" aria-label="${label}" title="${cur ? `Equipped in Slot ${i + 1}` : `Place ${escapeHtml(g.name)} in Slot ${i + 1}`}">${i + 1}</button>`;
      }).join('');
      let placeHint: string;
      if (isSelected) placeHint = 'Selected — choose a slot above';
      else if (this.selectedSlot !== null) placeHint = `Click to place in Slot ${this.selectedSlot + 1}`;
      else placeHint = 'or select, then pick a slot';
      actions = `
        <div class="gr-card-actions">
          <span class="gr-pick-label">${icon('swap')}<span>Place in</span></span>
          <span class="gr-picks" role="group" aria-label="Place ${escapeHtml(g.name)} in a slot">${picks}</span>
          <span class="gr-place-hint">${escapeHtml(placeHint)}</span>
        </div>`;
    } else {
      const price = cost ?? 0;
      const canAfford = cost !== null && profile.essence >= price;
      const need = Math.max(0, price - profile.essence);
      const reason = canAfford
        ? `<div class="gr-need ok">${icon('check')}<span>You have enough Essence — one-time permanent unlock</span></div>`
        : `<div class="gr-need">${icon('lock')}<span>Need ${need} more Essence to unlock</span></div>`;
      actions = `
        <div class="gr-card-actions gr-locked-actions">
          <span class="gr-price" title="One-time Essence cost to unlock this spell permanently">${icon('essence')}<b>${price}</b><span>Essence</span></span>
          <button type="button" class="gr-unlock${canAfford ? '' : ' disabled'}" data-unlock="${id}" ${canAfford ? '' : 'disabled'} aria-disabled="${canAfford ? 'false' : 'true'}" title="${canAfford ? `Unlock ${escapeHtml(g.name)} permanently for ${price} Essence` : `Need ${need} more Essence to unlock ${escapeHtml(g.name)}`}">${icon(canAfford ? 'lock_open' : 'lock')}<span>Unlock — ${price}</span></button>
        </div>
        ${reason}`;
    }

    return `
      <article class="${cls.join(' ')}" data-gr-spell="${id}" data-unlocked="${unlocked ? '1' : '0'}" data-slotted="${slotIdx >= 0 ? String(slotIdx + 1) : ''}" style="--acc:${g.accent}">
        <div class="gr-card-head">
          ${selectEl}
        </div>
        <p class="gr-card-desc">${escapeHtml(g.description)}</p>
        ${actions}
      </article>
    `;
  }

  private applyPendingFocus(): void {
    const f = this.pendingFocus;
    this.pendingFocus = null;
    if (!f) return;
    let el: HTMLElement | null = null;
    if (f === 'buy') {
      el = this.root.querySelector<HTMLElement>('[data-buy]:not([disabled])');
    }
    if (!el && f.startsWith('node:')) {
      el = this.root.querySelector<HTMLElement>(`[data-node="${f.slice(5)}"]`);
    }
    if (!el && f.startsWith('select:')) {
      el = this.root.querySelector<HTMLElement>(`[data-select-spell="${f.slice(7)}"]`);
    }
    if (!el && f.startsWith('slot:')) {
      el = this.root.querySelector<HTMLElement>(`[data-slot="${f.slice(5)}"]`);
    }
    if (!el && f.startsWith('place:')) {
      const parts = f.split(':');
      const id = parts[1] ?? '';
      const slot = parts[2] ?? '';
      el = this.root.querySelector<HTMLElement>(`[data-place-spell="${id}"][data-place-slot="${slot}"]`);
    }
    if (el) el.focus();
  }

  /* ================================================================ */
  /* Actions: skill tree                                              */
  /* ================================================================ */

  private markFlash(id: string): void {
    this.flashId = id;
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => {
      this.flashId = null;
      this.root.querySelectorAll('.just-bought').forEach((el) => el.classList.remove('just-bought'));
    }, 950);
  }

  private buySelected(): void {
    const profile = this.profile;
    const id = this.selectedId;
    if (!profile || !id) return;
    if (skillBlockReason(profile.skills, profile.essence, id) !== '') return;
    if (!purchaseSkill(profile, id)) return;
    this.markFlash(id);
    const canBuyAgain = skillBlockReason(profile.skills, profile.essence, id) === '';
    this.pendingFocus = canBuyAgain ? 'buy' : `node:${id}`;
    this.renderCurrent();
    this.cb.onChange?.();
  }

  private selectNode(id: string): void {
    if (!SKILL_NODE_MAP[id]) return;
    if (this.selectedId === id) return;
    this.selectedId = id;
    this.pendingFocus = `node:${id}`;
    this.renderCurrent();
  }

  /* ================================================================ */
  /* Actions: Forbidden Grimoire                                      */
  /* ================================================================ */

  private markGrimFlash(flash: GrimFlash): void {
    this.grFlash = flash;
    window.clearTimeout(this.grFlashTimer);
    this.grFlashTimer = window.setTimeout(() => {
      this.grFlash = null;
      this.root.querySelectorAll('.just-unlocked, .just-changed').forEach((el) => el.classList.remove('just-unlocked', 'just-changed'));
    }, 1050);
  }

  private clearGrimSelection(): void {
    this.selectedSpell = null;
    this.selectedSlot = null;
  }

  /** Buy a forbidden spell unlock (mutates & saves), then select it ready to be slotted. */
  private unlockSpell(id: SpellId): void {
    const profile = this.profile;
    if (!profile) return;
    const def = SPELLS[id];
    if (!def) return;
    if (isSpellUnlocked(profile, id)) return;
    if (!purchaseSpellUnlock(profile, id)) return;
    this.selectedSpell = id;
    this.selectedSlot = null;
    this.grNotice = `${def.name} unlocked! Choose a slot (Slot 1–4) above, or press [1]–[4] on its card, to equip it.`;
    this.markGrimFlash({ unlockSpell: id });
    this.pendingFocus = `select:${id}`;
    this.renderCurrent();
    this.cb.onChange?.();
  }

  /**
   * Place `id` into `slotIndex` via `assignSpellSlot` (swap if already slotted,
   * replace otherwise — the replaced spell stays unlocked). Clears selections,
   * flashes the changed slot(s), re-renders and notifies onChange.
   */
  private placeSpell(id: SpellId, slotIndex: number, focusMode: 'card-pick' | 'slot-card' | 'slot-first'): void {
    const profile = this.profile;
    if (!profile) return;
    if (!isSpellUnlocked(profile, id)) return;
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= SPELL_SLOT_COUNT) return;
    const before = loadoutForProfile(profile);
    const existing = before.indexOf(id);
    if (existing === slotIndex) {
      // Already equipped in that exact slot — nothing to change; just drop any armed selection.
      this.clearGrimSelection();
      this.pendingFocus = focusMode === 'card-pick' ? `place:${id}:${slotIndex}` : focusMode === 'slot-first' ? `select:${id}` : `slot:${slotIndex}`;
      this.renderCurrent();
      return;
    }
    const replaced = before[slotIndex];
    if (!assignSpellSlot(profile, slotIndex, id)) return;
    const spellName = SPELLS[id].name;
    const replacedName = SPELLS[replaced].name;
    if (existing >= 0) {
      this.grNotice = `Swapped ${spellName} and ${replacedName}: ${spellName} → Slot ${slotIndex + 1}, ${replacedName} → Slot ${existing + 1}.`;
    } else {
      this.grNotice = `${spellName} equipped in Slot ${slotIndex + 1} — ${replacedName} stays unlocked in your Grimoire.`;
    }
    this.clearGrimSelection();
    this.markGrimFlash({ spellId: id, slots: existing >= 0 ? [slotIndex, existing] : [slotIndex] });
    if (focusMode === 'card-pick') this.pendingFocus = `place:${id}:${slotIndex}`;
    else if (focusMode === 'slot-first') this.pendingFocus = `select:${id}`;
    else this.pendingFocus = `slot:${slotIndex}`;
    this.renderCurrent();
    this.cb.onChange?.();
  }

  /** Click on an unlocked spell card: place it if a slot is armed, otherwise select / deselect it. */
  private onSpellCardClick(id: SpellId): void {
    const profile = this.profile;
    if (!profile || !isSpellUnlocked(profile, id)) return;
    if (this.selectedSlot !== null) {
      this.placeSpell(id, this.selectedSlot, 'slot-first');
      return;
    }
    this.selectedSpell = this.selectedSpell === id ? null : id;
    this.pendingFocus = `select:${id}`;
    this.renderCurrent();
  }

  /** Click on a slot card: place the selected spell there, or select / deselect this slot. */
  private onSlotCardClick(index: number): void {
    const profile = this.profile;
    if (!profile) return;
    if (this.selectedSpell !== null) {
      this.placeSpell(this.selectedSpell, index, 'slot-card');
      return;
    }
    this.selectedSlot = this.selectedSlot === index ? null : index;
    this.pendingFocus = `slot:${index}`;
    this.renderCurrent();
  }

  /** Smooth-scroll the Codex scroller between the skill branches and the Grimoire. */
  private jumpTo(target: 'grimoire' | 'branches'): void {
    const scroller = this.root.querySelector<HTMLElement>('.codex-view');
    const el = this.root.querySelector<HTMLElement>(target === 'grimoire' ? '#codex-grimoire' : '.codex-branches');
    if (!scroller || !el) return;
    const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 6;
    const y = Math.max(0, Math.round(top));
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try {
      scroller.scrollTo({ top: y, behavior: reduce ? 'auto' : 'smooth' });
    } catch {
      scroller.scrollTop = y;
    }
  }

  /* ================================================================ */
  /* Events (delegated on root — no duplicate listeners on re-render) */
  /* ================================================================ */

  private onClick = (e: MouseEvent): void => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;
    if (t.closest('[data-codex-close]')) {
      this.cb.onClose?.();
      return;
    }
    const jump = t.closest<HTMLElement>('[data-jump]');
    if (jump) {
      e.preventDefault();
      this.jumpTo(jump.dataset.jump === 'grimoire' ? 'grimoire' : 'branches');
      return;
    }
    if (t.closest('[data-buy]')) {
      e.preventDefault();
      this.buySelected();
      return;
    }
    const nodeBtn = t.closest<HTMLElement>('[data-node]');
    if (nodeBtn && nodeBtn.dataset.node) {
      this.selectNode(nodeBtn.dataset.node);
      return;
    }

    /* ---- Forbidden Grimoire ---- */
    const unlockBtn = t.closest<HTMLElement>('[data-unlock]');
    if (unlockBtn) {
      e.preventDefault();
      const id = unlockBtn.dataset.unlock as SpellId | undefined;
      if (id) this.unlockSpell(id);
      return;
    }
    const pick = t.closest<HTMLElement>('[data-place-spell]');
    if (pick) {
      e.preventDefault();
      const id = pick.dataset.placeSpell as SpellId | undefined;
      const slot = Number(pick.dataset.placeSlot);
      if (id && Number.isInteger(slot)) this.placeSpell(id, slot, 'card-pick');
      return;
    }
    const selBtn = t.closest<HTMLElement>('[data-select-spell]');
    if (selBtn && selBtn.dataset.selectSpell) {
      e.preventDefault();
      this.onSpellCardClick(selBtn.dataset.selectSpell as SpellId);
      return;
    }
    const slotBtn = t.closest<HTMLElement>('[data-slot]');
    if (slotBtn && slotBtn.dataset.slot !== undefined && slotBtn.closest('#codex-grimoire')) {
      e.preventDefault();
      const idx = Number(slotBtn.dataset.slot);
      if (Number.isInteger(idx)) this.onSlotCardClick(idx);
      return;
    }
    const grCard = t.closest<HTMLElement>('[data-gr-spell]');
    if (grCard && grCard.dataset.unlocked === '1' && grCard.dataset.grSpell) {
      this.onSpellCardClick(grCard.dataset.grSpell as SpellId);
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      if (this.cb.onClose) {
        e.preventDefault();
        e.stopPropagation();
        this.cb.onClose();
      }
      return;
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;
    const nodeBtn = t.closest<HTMLElement>('[data-node]');
    if (!nodeBtn || !nodeBtn.dataset.node) return;
    const cur = SKILL_NODE_MAP[nodeBtn.dataset.node];
    if (!cur) return;
    const sameBranch = SKILL_NODES.filter((n) => n.branch === cur.branch);
    let next: SkillNodeDef | undefined;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const dir = e.key === 'ArrowLeft' ? -1 : 1;
      const row = sameBranch.filter((n) => n.tier === cur.tier && (n.col - cur.col) * dir > 0);
      row.sort((a, b) => Math.abs(a.col - cur.col) - Math.abs(b.col - cur.col));
      next = row[0];
    } else {
      const dir = e.key === 'ArrowUp' ? -1 : 1;
      let bestTier = dir > 0 ? Infinity : -Infinity;
      for (const n of sameBranch) {
        if (dir > 0 && n.tier > cur.tier && n.tier < bestTier) bestTier = n.tier;
        if (dir < 0 && n.tier < cur.tier && n.tier > bestTier) bestTier = n.tier;
      }
      if (bestTier !== Infinity && bestTier !== -Infinity) {
        const row = sameBranch.filter((n) => n.tier === bestTier);
        row.sort((a, b) => Math.abs(a.col - cur.col) - Math.abs(b.col - cur.col));
        next = row[0];
      }
    }
    if (next) {
      e.preventDefault();
      this.selectNode(next.id);
    }
  };
}
