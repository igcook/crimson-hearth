import {
  SKILL_BRANCHES,
  SKILL_NODES,
  SKILL_NODE_MAP,
  skillBlockReason,
  skillCostAtRank,
  skillRank,
  totalEssenceInvested,
  type SkillBranchDef,
  type SkillNodeDef,
} from '../data/meta';
import { purchaseSkill, type Profile } from '../meta/profile';
import type { MetaBonuses } from '../types';
import { icon } from './icons';

export interface SkillTreeCallbacks {
  /** Called after a successful purchase (the profile has already been mutated & saved). */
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
 * The Codex Sanguinis skill tree view. Renders three branch columns (Warlord /
 * Sanguine / Covenant) with SVG prerequisite links, node cards, a detail panel
 * with a Buy button, and a header showing Essence / invested / earned totals.
 * Buying calls `purchaseSkill(profile, id)` (mutates & saves the profile).
 */
export class SkillTreeView {
  private root: HTMLElement;
  private cb: SkillTreeCallbacks;
  private profile: Profile | null = null;
  private selectedId: string | null = null;
  private pendingFocus: string | null = null;
  private flashId: string | null = null;
  private flashTimer = 0;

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
    this.flashTimer = 0;
    this.root.removeEventListener('click', this.onClick);
    this.root.removeEventListener('keydown', this.onKeyDown);
    this.root.innerHTML = '';
    this.profile = null;
    this.pendingFocus = null;
    this.flashId = null;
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

    const branches = SKILL_BRANCHES.map((b) => this.branchHtml(b, profile)).join('');

    return `
      <div class="codex-view">
        <header class="codex-head">
          <div class="codex-title-wrap">
            <div class="codex-kicker">Metaprogression <span class="ck-sep">·</span> <span class="ck-ranks">${totalRanks} / ${maxRanks} ranks mastered</span></div>
            <h2 class="codex-title">Codex <span>Sanguinis</span></h2>
            <p class="codex-hint">${icon('info')} <span>Essence is earned from every run — victory or defeat — and every skill you learn applies to every future battlefield.</span></p>
          </div>
          <div class="codex-stats">
            <div class="codex-stat codex-essence" title="Unspent Essence — spend it on the skill nodes below.">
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

  private applyPendingFocus(): void {
    const f = this.pendingFocus;
    this.pendingFocus = null;
    if (!f) return;
    let el: HTMLElement | null = null;
    if (f === 'buy') {
      el = this.root.querySelector<HTMLElement>('[data-buy]:not([disabled])');
    }
    if (!el && f.startsWith('node:')) {
      const id = f.slice(5);
      el = this.root.querySelector<HTMLElement>(`[data-node="${id}"]`);
    }
    if (el) el.focus();
  }

  /* ================================================================ */
  /* Actions                                                          */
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
  /* Events (delegated on root — no duplicate listeners on re-render) */
  /* ================================================================ */

  private onClick = (e: MouseEvent): void => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;
    if (t.closest('[data-codex-close]')) {
      this.cb.onClose?.();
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
