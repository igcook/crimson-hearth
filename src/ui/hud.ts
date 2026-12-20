import {
  CORE,
  DEFAULT_SPELL_LOADOUT,
  ENEMIES,
  ENEMY_VARIANTS,
  SPELLS,
  SPELL_BLOODMOON,
  SPELL_ORDER,
  SPELL_SLOT_COUNT,
  SPELL_VEIL,
  WAVE_COUNT,
  isBossEnemy,
  isMinibossEnemy,
  warcampStageName,
  warcampStageSubtitle,
  waveComposition,
  waveCountForMap,
  waveDef,
  waveTotalCount,
} from '../data/balance';
import type { EnemyVariant, GameState, SpellId } from '../types';
import { icon } from './icons';

/** One bar in the stacked boss / miniboss HUD. */
export interface BossBarInfo {
  name: string;
  hpFrac: number;
  shieldFrac?: number;
  kind: 'boss' | 'miniboss';
  enraged?: boolean;
}

export interface HudUiState {
  paused: boolean;
  speed: 1 | 2;
  muted: boolean;
  armedSpell: SpellId | null;
  difficultyName?: string;
  difficultyAccent?: string;
  /** Ordered priority list of living bosses / minibosses (primary first). HUD renders stacked bars. */
  bosses?: BossBarInfo[];
  /** Legacy single-boss fields remain optional (fallback only when `bosses` is undefined). */
  bossName?: string;
  bossHpFrac?: number;
  bossShieldFrac?: number;
  bloodMoonFrac?: number;
  veilFrac?: number;
}

export interface HudCallbacks {
  onStartWave(): void;
  onTogglePause(): void;
  onToggleSpeed(): void;
  onToggleMute(): void;
  onOpenMaps(): void;
  onArmSpell(spell: SpellId): void;
  onWaveHover(show: boolean, anchor: HTMLElement | null): void;
  onOpenSettings?(): void;
}

/** Short, single-glance blurbs under each spell medallion (all 8 spells). */
const SPELL_BLURBS: Record<SpellId, string> = {
  mist: 'Slow 50% · Silence auras · 5s',
  swoop: '85 AP slash · Execute below 15% HP',
  nova: '140 AP burst · Stun 1.2s · Burn',
  bloodmoon: '+40% tower haste · −20% enemy speed',
  flock: 'Swarm 4.5s · Silence + 16/s DoT',
  meteor: '260 AP comet · Stun 1s · Ignite',
  pact: 'Instant Blood +110 · +6 per wave',
  veil: '+30% range · +20% crit · Aura ward',
};

const TOAST_KINDS = new Set(['info', 'gold', 'crimson', 'warn', 'essence']);
const TOAST_ICONS: Record<string, string> = {
  info: 'info',
  gold: 'blood',
  crimson: 'flame',
  warn: 'shield',
  essence: 'essence',
};

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'));
}

/** Always produce exactly `SPELL_SLOT_COUNT` unique, valid spell ids (backfilled from the starters). */
function sanitizeSlots(slots: readonly SpellId[] | undefined | null): SpellId[] {
  const out: SpellId[] = [];
  const push = (s: SpellId): void => {
    if (out.length >= SPELL_SLOT_COUNT || out.includes(s)) return;
    if (Object.prototype.hasOwnProperty.call(SPELLS, s)) out.push(s);
  };
  if (Array.isArray(slots)) for (const s of slots) push(s);
  for (const s of DEFAULT_SPELL_LOADOUT) push(s);
  for (const s of SPELL_ORDER) push(s);
  return out.slice(0, SPELL_SLOT_COUNT);
}

/** Normalize `ui.bosses` (or the legacy single-boss fields) into a clean ordered list. */
function resolveBossBars(ui: HudUiState): BossBarInfo[] {
  const out: BossBarInfo[] = [];
  if (ui.bosses !== undefined) {
    for (const b of ui.bosses) {
      if (!b || typeof b.name !== 'string') continue;
      const name = b.name.trim();
      if (!name) continue;
      out.push({
        name,
        hpFrac: clamp01(b.hpFrac),
        shieldFrac: clamp01(b.shieldFrac ?? 0),
        kind: b.kind === 'miniboss' ? 'miniboss' : 'boss',
        enraged: !!b.enraged,
      });
    }
    return out;
  }
  const legacy = (ui.bossName ?? '').trim();
  if (legacy) {
    out.push({
      name: legacy,
      hpFrac: clamp01(ui.bossHpFrac ?? 1),
      shieldFrac: clamp01(ui.bossShieldFrac ?? 0),
      kind: 'boss',
      enraged: false,
    });
  }
  return out;
}

interface SlotRefs {
  id: SpellId;
  num: number;
  btn: HTMLButtonElement;
  cdText: HTMLElement;
  ready: boolean | null;
  cooling: boolean | null;
  ended: boolean | null;
  cdSec: number;
  cdFrac: number;
  armed: boolean;
}

interface BossRefs {
  el: HTMLElement;
  fill: HTMLElement;
  shield: HTMLElement;
  shieldTag: HTMLElement;
  shieldVal: HTMLElement;
  lastHp: number;
  lastShield: number;
  lastShieldTag: string;
  lastLow: boolean | null;
  lastEnraged: boolean | null;
}

/**
 * Pure DOM HUD (V2): top bar (Blood, Gate HP, per-map wave panel with difficulty
 * + warcamp stage badges, Start Wave CTA, upcoming roster, pause / speed / mute /
 * maps / settings), Blood Moon + Umbral Veil buff chips, stacked boss / miniboss
 * health bars (primary large bar + compact bars, miniboss & Daybreak enraged
 * states), four dynamic spell medallions driven by `state.spellSlots` with
 * radial cooldown sweep, and a typed toast stack. Only values that actually
 * changed are written to the DOM each frame.
 */
export class Hud {
  private root: HTMLElement;
  private cb: HudCallbacks;
  private el: HTMLElement;

  private bloodBox!: HTMLElement;
  private bloodValue!: HTMLElement;
  private gateBox!: HTMLElement;
  private gateValue!: HTMLElement;
  private gateFill!: HTMLElement;
  private wavePanel!: HTMLElement;
  private waveLabel!: HTMLElement;
  private diffBadge!: HTMLElement;
  private diffText!: HTMLElement;
  private stageBadge!: HTMLElement;
  private stageText!: HTMLElement;
  private waveSub!: HTMLElement;
  private progressFill!: HTMLElement;
  private startBtn!: HTMLButtonElement;
  private startMain!: HTMLElement;
  private startBonus!: HTMLElement;
  private roster!: HTMLElement;
  private pauseBtn!: HTMLButtonElement;
  private speedBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private mapsBtn!: HTMLButtonElement;
  private settingsBtn!: HTMLButtonElement;
  private bloodmoonChip!: HTMLElement;
  private bloodmoonSec!: HTMLElement;
  private bloodmoonFill!: HTMLElement;
  private veilChip!: HTMLElement;
  private veilSec!: HTMLElement;
  private veilFill!: HTMLElement;
  private bossStack!: HTMLElement;
  private toasts!: HTMLElement;
  private spellBar!: HTMLElement;

  /* Spell slot refs — rebuilt whenever `state.spellSlots` changes. */
  private slots: SlotRefs[] = [];
  private slotsKey = '';

  /* Boss stack refs — rebuilt whenever the ordered boss roster changes. */
  private bossEntries: BossRefs[] = [];
  private bossSig = '';
  private bossOn = false;

  /* Change caches — -1 / '' / null mean "not yet applied". */
  private lastBlood = -1;
  private lastGate = -1;
  private lastGateMax = -1;
  private lastWaveLabel = '';
  private lastStageName = '';
  private lastSub = '';
  private lastStartLabel = '';
  private lastStartBonus = '';
  private lastStartVisible: boolean | null = null;
  private lastRosterKey: string | null = null;
  private lastProgress = -1;
  private lastPaused: boolean | null = null;
  private lastSpeed: 0 | 1 | 2 = 0;
  private lastMuted: boolean | null = null;
  private lastDiffInit = false;
  private diffVisible = false;
  private lastDiffName = '';
  private lastDiffAccent = '';
  private lastMoonVisible: boolean | null = null;
  private lastMoonSec = '';
  private lastMoonFrac = -1;
  private lastVeilVisible: boolean | null = null;
  private lastVeilSec = '';
  private lastVeilFrac = -1;

  constructor(root: HTMLElement, cb: HudCallbacks) {
    this.root = root;
    this.cb = cb;
    root.innerHTML = this.template();
    this.el = this.q('hud');

    this.bloodBox = this.q('hud-blood');
    this.bloodValue = this.q('hud-blood-value');
    this.gateBox = this.q('hud-gate');
    this.gateValue = this.q('hud-gate-value');
    this.gateFill = this.q('hud-gate-fill');
    this.wavePanel = this.q('hud-wave-panel');
    this.waveLabel = this.q('hud-wave-label');
    this.diffBadge = this.q('hud-diff-badge');
    this.diffText = this.ref('diff-text');
    this.stageBadge = this.q('hud-stage-badge');
    this.stageText = this.ref('stage-text');
    this.waveSub = this.q('hud-wave-sub');
    this.progressFill = this.q('hud-wave-progress-fill');
    this.startBtn = this.q<HTMLButtonElement>('hud-start-wave');
    this.startMain = this.ref('start-main');
    this.startBonus = this.q('hud-start-bonus');
    this.roster = this.q('hud-wave-roster');
    this.pauseBtn = this.q<HTMLButtonElement>('hud-pause');
    this.speedBtn = this.q<HTMLButtonElement>('hud-speed');
    this.muteBtn = this.q<HTMLButtonElement>('hud-mute');
    this.mapsBtn = this.q<HTMLButtonElement>('hud-maps');
    this.settingsBtn = this.q<HTMLButtonElement>('hud-settings');
    this.bloodmoonChip = this.q('hud-bloodmoon');
    this.bloodmoonSec = this.q('hud-bloodmoon-sec');
    this.bloodmoonFill = this.q('hud-bloodmoon-fill');
    this.veilChip = this.q('hud-veil');
    this.veilSec = this.q('hud-veil-sec');
    this.veilFill = this.q('hud-veil-fill');
    this.bossStack = this.q('hud-boss');
    this.toasts = this.q('hud-toasts');
    this.spellBar = this.q('hud-spell-bar');

    // Render the default 4-slot loadout immediately so the shell is never empty.
    this.rebuildSlots(sanitizeSlots(null));

    this.bind();
  }

  private q<T extends HTMLElement = HTMLElement>(id: string): T {
    return this.root.querySelector<T>(`#${id}`)!;
  }

  private ref<T extends HTMLElement = HTMLElement>(name: string): T {
    return this.root.querySelector<T>(`[data-ref="${name}"]`)!;
  }

  private template(): string {
    return `
      <div id="hud" class="hud hud-hidden">
        <header class="hud-top">
          <div class="hud-left panel chamfer">
            <div id="hud-blood" class="stat blood-stat" title="Blood — spend it on towers and village buildings.">
              <span class="stat-icon blood-icon">${icon('blood')}</span>
              <div class="stat-text">
                <span class="stat-label">Blood</span>
                <span id="hud-blood-value" class="stat-value">${CORE.startingBlood}</span>
              </div>
            </div>
            <div class="stat-divider"></div>
            <div id="hud-gate" class="stat gate-stat" title="Village Gate — if it falls, the humans win.">
              <span class="stat-icon gate-icon">${icon('gate')}</span>
              <div class="stat-text gate-text">
                <span class="stat-label">Village Gate <b id="hud-gate-value">${CORE.gateMaxHp} / ${CORE.gateMaxHp}</b></span>
                <div class="gate-bar"><div id="hud-gate-fill" class="gate-fill" style="width:100%"></div></div>
              </div>
            </div>
          </div>

          <div class="hud-center">
            <div id="hud-wave-panel" class="wave-panel panel chamfer">
              <div class="wave-head">
                <span id="hud-wave-label" class="wave-label">Wave 1 / ${WAVE_COUNT}</span>
                <span id="hud-diff-badge" class="diff-badge" title="Difficulty"><span class="diff-dot"></span><span class="diff-text" data-ref="diff-text"></span></span>
                <span id="hud-stage-badge" class="stage-badge">
                  <span class="stage-dot"></span><span data-ref="stage-text">Scouting Camp</span>
                </span>
              </div>
              <div id="hud-wave-sub" class="wave-sub">The camp awaits your command.</div>
              <div class="wave-progress"><div id="hud-wave-progress-fill" class="wave-progress-fill"></div></div>
              <button id="hud-start-wave" class="btn-start" type="button" title="Start the next wave early for bonus Blood (N)">
                <span class="btn-start-ico">${icon('swords')}</span>
                <span data-ref="start-main" class="btn-start-main">Start Wave 1</span>
                <span id="hud-start-bonus" class="btn-start-bonus">+15 Blood</span>
              </button>
              <div id="hud-wave-roster" class="wave-roster empty"></div>
            </div>
          </div>

          <div class="hud-right panel chamfer controls">
            <button id="hud-pause" class="hud-btn" type="button" title="Pause / Resume (Space)" aria-label="Pause or resume">${icon('pause')}</button>
            <button id="hud-speed" class="hud-btn speed-btn" type="button" title="Toggle 1x / 2x speed (F)" aria-label="Toggle game speed">1x</button>
            <button id="hud-mute" class="hud-btn" type="button" title="Mute / Unmute (M)" aria-label="Mute or unmute audio">${icon('sound')}</button>
            <button id="hud-maps" class="hud-btn" type="button" title="Map Select / Title (Esc)" aria-label="Open map select">${icon('map')}</button>
            <button id="hud-settings" class="hud-btn" type="button" title="Settings" aria-label="Open settings">${icon('settings')}</button>
          </div>
        </header>

        <div id="hud-buffs" class="buff-chips">
          <div id="hud-bloodmoon" class="bloodmoon-chip buff-chip hidden" title="Blood Moon is risen: towers strike faster, humans slow, and kills grant bonus Blood.">
            <span class="bm-ico">${icon('bloodmoon')}</span>
            <span class="bm-text"><span class="bm-label">Blood Moon</span><b id="hud-bloodmoon-sec">8.0s</b></span>
            <span class="bm-bar"><i id="hud-bloodmoon-fill"></i></span>
          </div>
          <div id="hud-veil" class="veil-chip buff-chip hidden" title="Umbral Veil is risen: towers gain +30% range and +20% critical strike chance, and are immune to Holy Aura slows and tower-disabling bolts.">
            <span class="bm-ico">${icon('veil')}</span>
            <span class="bm-text"><span class="bm-label">Umbral Veil</span><b id="hud-veil-sec">8.0s</b></span>
            <span class="bm-bar"><i id="hud-veil-fill"></i></span>
          </div>
        </div>

        <div id="hud-boss" class="boss-stack hidden" role="status" aria-live="polite"></div>

        <div id="hud-spell-bar" class="spell-bar" role="group" aria-label="Vampire spells"></div>

        <div id="hud-toasts" class="hud-toasts" aria-live="polite"></div>
      </div>
    `;
  }

  private bind(): void {
    this.startBtn.addEventListener('click', () => this.cb.onStartWave());
    const hover = (show: boolean) => this.cb.onWaveHover(show, this.startBtn);
    this.startBtn.addEventListener('mouseenter', () => hover(true));
    this.startBtn.addEventListener('mouseleave', () => hover(false));
    this.startBtn.addEventListener('focus', () => hover(true));
    this.startBtn.addEventListener('blur', () => hover(false));

    this.wavePanel.addEventListener('mouseenter', () => this.cb.onWaveHover(true, this.wavePanel));
    this.wavePanel.addEventListener('mouseleave', () => this.cb.onWaveHover(false, this.wavePanel));

    this.pauseBtn.addEventListener('click', () => this.cb.onTogglePause());
    this.speedBtn.addEventListener('click', () => this.cb.onToggleSpeed());
    this.muteBtn.addEventListener('click', () => this.cb.onToggleMute());
    this.mapsBtn.addEventListener('click', () => this.cb.onOpenMaps());
    if (this.cb.onOpenSettings) {
      this.settingsBtn.addEventListener('click', () => this.cb.onOpenSettings?.());
    } else {
      this.settingsBtn.classList.add('hidden-cta');
    }
  }

  /* ================================================================ */
  /* Dynamic spell medallions (from state.spellSlots)                 */
  /* ================================================================ */

  private medallionHtml(id: SpellId, index: number): string {
    const def = SPELLS[id];
    const key = index + 1;
    const tip = `${def.name} [${key}] — ${def.description} Cooldown ${def.cooldown}s.`;
    return `
      <button id="spell-${id}" class="spell-medallion" data-spell="${id}" data-slot="${index}" type="button" aria-pressed="false" style="--spell-acc:${def.accent}" title="${escapeHtml(tip)}">
        <span class="sm-key">[${key}]</span>
        <span class="sm-disc">
          <span class="sm-sweep"></span>
          <span class="sm-icon">${icon(id)}</span>
          <span class="sm-cd-text"></span>
          <span class="sm-armed-tag">Armed</span>
        </span>
        <span class="sm-name">${escapeHtml(def.name)}</span>
        <span class="sm-desc">${escapeHtml(SPELL_BLURBS[id])}</span>
      </button>`;
  }

  /** Rebuild the 4 spell medallions when the loadout signature changes. */
  private rebuildSlots(slots: SpellId[]): void {
    this.slotsKey = slots.join('|');
    this.spellBar.innerHTML = slots.map((id, i) => this.medallionHtml(id, i)).join('');
    this.slots = slots.map((id, i) => {
      const btn = this.spellBar.querySelector<HTMLButtonElement>(`[data-slot="${i}"]`)!;
      const cdText = btn.querySelector<HTMLElement>('.sm-cd-text');
      btn.addEventListener('click', () => this.cb.onArmSpell(id));
      return {
        id,
        num: i + 1,
        btn,
        cdText: cdText ?? document.createElement('span'),
        ready: null,
        cooling: null,
        ended: null,
        cdSec: -1,
        cdFrac: -1,
        armed: false,
      };
    });
  }

  /* ================================================================ */
  /* Stacked boss / miniboss bars                                     */
  /* ================================================================ */

  private largeBossHtml(b: BossBarInfo, index: number): string {
    const kindIcon = b.kind === 'miniboss' ? 'crusader' : 'skull';
    const kindLabel = b.kind === 'miniboss' ? 'Miniboss' : 'Boss';
    return `
      <div class="boss-bar boss-primary boss-kind-${b.kind}" data-boss-index="${index}" data-kind="${b.kind}" style="--i:${index}">
        <div class="boss-head">
          <span class="boss-tag">${icon(kindIcon)}<span>${kindLabel}</span></span>
          <span class="boss-name">${escapeHtml(b.name)}</span>
          <span class="boss-tags-right">
            <span class="boss-enraged-tag" title="Daybreak — enraged!">${icon('flame')}<span>Daybreak</span></span>
            <span class="boss-shield-tag">${icon('shield')}<b></b></span>
          </span>
        </div>
        <div class="boss-track">
          <span class="boss-orn boss-orn-l"></span>
          <div class="boss-track-inner">
            <div class="boss-fill"></div>
            <div class="boss-shield"></div>
            <div class="boss-ticks"></div>
          </div>
          <span class="boss-orn boss-orn-r"></span>
        </div>
      </div>`;
  }

  private compactBossHtml(b: BossBarInfo, index: number): string {
    const kindIcon = b.kind === 'miniboss' ? 'crusader' : 'skull';
    const kindLabel = b.kind === 'miniboss' ? 'Miniboss' : 'Boss';
    return `
      <div class="boss-bar boss-compact boss-kind-${b.kind}" data-boss-index="${index}" data-kind="${b.kind}" style="--i:${index}">
        <div class="boss-mini-head">
          <span class="boss-mini-tag">${icon(kindIcon)}<span>${kindLabel}</span></span>
          <span class="boss-mini-name">${escapeHtml(b.name)}</span>
          <span class="boss-mini-tags">
            <span class="boss-enraged-tag" title="Daybreak — enraged!">${icon('flame')}<span>Daybreak</span></span>
            <span class="boss-shield-tag">${icon('shield')}<b></b></span>
          </span>
        </div>
        <div class="boss-track boss-track-compact">
          <div class="boss-track-inner">
            <div class="boss-fill"></div>
            <div class="boss-shield"></div>
            <div class="boss-ticks"></div>
          </div>
        </div>
      </div>`;
  }

  /** Rebuild the stacked bars whenever the ordered boss/miniboss roster identity changes. */
  private rebuildBossStack(bars: BossBarInfo[]): void {
    this.bossSig = bars.map((b) => `${b.kind}:${b.name}`).join('|');
    this.bossEntries = [];
    if (bars.length === 0) {
      this.bossStack.innerHTML = '';
      this.bossStack.classList.add('hidden');
      this.bossStack.classList.remove('enter', 'mode-large', 'mode-compact');
      this.el.style.removeProperty('--boss-stack-bottom');
      return;
    }
    // Only a full boss as the primary (first) entry earns the large bar; minibosses always stay compact.
    const primaryLarge = bars[0].kind === 'boss';
    this.bossStack.classList.toggle('mode-large', primaryLarge);
    this.bossStack.classList.toggle('mode-compact', !primaryLarge);
    this.bossStack.innerHTML = bars
      .map((b, i) => (i === 0 && b.kind === 'boss' ? this.largeBossHtml(b, i) : this.compactBossHtml(b, i)))
      .join('');
    const nodes = Array.from(this.bossStack.querySelectorAll<HTMLElement>('.boss-bar'));
    this.bossEntries = nodes.map((el) => ({
      el,
      fill: el.querySelector<HTMLElement>('.boss-fill')!,
      shield: el.querySelector<HTMLElement>('.boss-shield')!,
      shieldTag: el.querySelector<HTMLElement>('.boss-shield-tag')!,
      shieldVal: el.querySelector<HTMLElement>('.boss-shield-tag b')!,
      lastHp: -1,
      lastShield: -1,
      lastShieldTag: '',
      lastLow: null,
      lastEnraged: null,
    }));
    this.bossStack.classList.remove('hidden');
    // Restart the staggered entrance animation whenever the roster changes.
    this.bossStack.classList.remove('enter');
    void this.bossStack.offsetWidth;
    this.bossStack.classList.add('enter');
    // Keep the toast stack clear of however many bars are currently visible.
    const bottom = Math.round(this.bossStack.offsetTop + this.bossStack.offsetHeight);
    this.el.style.setProperty('--boss-stack-bottom', `${bottom}px`);
  }

  private toggleBossOn(on: boolean): void {
    if (on === this.bossOn) return;
    this.bossOn = on;
    this.el.classList.toggle('boss-on', on);
    this.el.classList.toggle('has-bosses', on);
  }

  private updateBossEntry(entry: BossRefs, b: BossBarInfo): void {
    const hp = clamp01(b.hpFrac);
    if (Math.abs(hp - entry.lastHp) > 0.0015) {
      entry.fill.style.width = `${(hp * 100).toFixed(1)}%`;
      entry.el.style.setProperty('--boss-hp', hp.toFixed(4));
      const low = hp <= 0.25;
      if (low !== entry.lastLow) {
        entry.fill.classList.toggle('low', low);
        entry.lastLow = low;
      }
      entry.lastHp = hp;
    }
    const shield = clamp01(b.shieldFrac ?? 0);
    if (Math.abs(shield - entry.lastShield) > 0.0015) {
      entry.el.style.setProperty('--boss-shield', shield.toFixed(4));
      entry.shield.classList.toggle('on', shield > 0.002);
      entry.lastShield = shield;
    }
    const shieldTag = shield > 0.002 ? `Shield ${Math.round(shield * 100)}%` : '';
    if (shieldTag !== entry.lastShieldTag) {
      entry.shieldTag.classList.toggle('on', shieldTag !== '');
      entry.shieldVal.textContent = shieldTag;
      entry.lastShieldTag = shieldTag;
    }
    const enraged = !!b.enraged;
    if (enraged !== entry.lastEnraged) {
      entry.el.classList.toggle('enraged', enraged);
      entry.lastEnraged = enraged;
    }
  }

  /** Clear cached values/animations between matches so a fresh run updates cleanly. */
  reset(): void {
    this.lastBlood = -1;
    this.lastGate = -1;
    this.lastGateMax = -1;
    this.lastWaveLabel = '';
    this.lastStageName = '';
    this.lastSub = '';
    this.lastStartLabel = '';
    this.lastStartBonus = '';
    this.lastStartVisible = null;
    this.lastRosterKey = null;
    this.lastProgress = -1;
    this.lastPaused = null;
    this.lastSpeed = 0;
    this.lastMuted = null;
    this.lastDiffInit = false;
    this.diffVisible = false;
    this.lastDiffName = '';
    this.lastDiffAccent = '';
    this.lastMoonVisible = null;
    this.lastMoonSec = '';
    this.lastMoonFrac = -1;
    this.lastVeilVisible = null;
    this.lastVeilSec = '';
    this.lastVeilFrac = -1;
    this.bossSig = '';
    this.bossEntries = [];
    this.bossOn = true; // force toggleBossOn(false) to strip the classes

    this.slots = [];
    this.slotsKey = '';
    this.spellBar.innerHTML = '';

    this.roster.innerHTML = '';
    this.roster.classList.add('empty');
    this.toasts.innerHTML = '';
    this.bloodBox.classList.remove('pulse');
    this.gateBox.classList.remove('hit');
    this.diffBadge.classList.remove('on');
    this.bossStack.innerHTML = '';
    this.bossStack.classList.add('hidden');
    this.bossStack.classList.remove('enter', 'mode-large', 'mode-compact');
    this.el.style.removeProperty('--boss-stack-bottom');
    this.toggleBossOn(false);
    this.bloodmoonChip.classList.add('hidden');
    this.veilChip.classList.add('hidden');
  }

  show(): void {
    this.el.classList.remove('hud-hidden');
  }

  hide(): void {
    this.el.classList.add('hud-hidden');
  }

  setHidden(hidden: boolean): void {
    this.el.classList.toggle('hud-hidden', hidden);
  }

  /** Update the HUD from simulation + UI state. Cheap when nothing changed. */
  update(state: GameState, ui: HudUiState): void {
    /* ---- Blood ---- */
    const blood = Math.floor(state.blood);
    if (blood !== this.lastBlood) {
      if (this.lastBlood >= 0 && blood > this.lastBlood) {
        this.bloodBox.classList.remove('pulse');
        // Force reflow so the pulse animation restarts.
        void this.bloodBox.offsetWidth;
        this.bloodBox.classList.add('pulse');
      }
      this.bloodValue.textContent = String(blood);
      this.lastBlood = blood;
    }

    /* ---- Gate HP (max comes from state, never hardcoded) ---- */
    const hp = Math.max(0, state.gateHp);
    const gateMax = Math.max(1, state.gateMaxHp);
    if (hp !== this.lastGate || gateMax !== this.lastGateMax) {
      this.gateValue.textContent = `${Math.round(hp)} / ${Math.round(gateMax)}`;
      const frac = clamp01(hp / gateMax);
      this.gateFill.style.width = `${(frac * 100).toFixed(1)}%`;
      this.gateFill.classList.toggle('mid', frac <= 0.6 && frac > 0.25);
      this.gateFill.classList.toggle('low', frac <= 0.25);
      if (this.lastGate >= 0 && hp < this.lastGate) {
        this.gateBox.classList.remove('hit');
        void this.gateBox.offsetWidth;
        this.gateBox.classList.add('hit');
      }
      this.lastGate = hp;
      this.lastGateMax = gateMax;
    }

    /* ---- Wave headline (per-map campaign length) ---- */
    const totalWaves = waveCountForMap(state.map.id);
    const waveNum = Math.min(Math.max(1, state.waveIndex + 1), totalWaves);
    const waveLabel = `Wave ${waveNum} / ${totalWaves}`;
    if (waveLabel !== this.lastWaveLabel) {
      this.waveLabel.textContent = waveLabel;
      this.lastWaveLabel = waveLabel;
    }

    /* ---- Difficulty badge (hidden by default) ---- */
    const diffName = (ui.difficultyName ?? '').trim();
    if (!this.lastDiffInit || diffName !== this.lastDiffName) {
      this.diffText.textContent = diffName;
      this.lastDiffName = diffName;
    }
    const diffVisible = diffName.length > 0;
    if (!this.lastDiffInit || diffVisible !== this.diffVisible) {
      this.diffBadge.classList.toggle('on', diffVisible);
      this.diffBadge.classList.toggle('hidden-cta', !diffVisible);
      this.diffBadge.setAttribute('aria-hidden', diffVisible ? 'false' : 'true');
      this.diffVisible = diffVisible;
    }
    if (diffVisible) {
      const accent = ui.difficultyAccent || '#ffd166';
      if (accent !== this.lastDiffAccent) {
        this.diffBadge.style.setProperty('--diff-acc', accent);
        this.diffBadge.title = `${diffName} difficulty`;
        this.lastDiffAccent = accent;
      }
    }
    this.lastDiffInit = true;

    /* ---- Warcamp stage badge ---- */
    const stageName = warcampStageName(state.warcampStage);
    if (stageName !== this.lastStageName) {
      this.stageBadge.classList.remove('stage-1', 'stage-2', 'stage-3');
      this.stageBadge.classList.add(`stage-${state.warcampStage}`);
      this.stageBadge.title = `${stageName} — ${warcampStageSubtitle(state.warcampStage)} (hover the warcamp to inspect the upcoming wave)`;
      this.stageText.textContent = stageName;
      this.lastStageName = stageName;
    }

    /* ---- Wave sub-line ---- */
    const interwave = state.phase === 'interwave';
    const def = waveDef(waveNum);
    let sub: string;
    if (interwave) {
      if (state.waveIndex === 0) {
        sub = `${def.title} — place your towers, then start when ready.`;
      } else if (state.prepTimer > 0.05) {
        sub = `${def.title} marches in ${state.prepTimer.toFixed(1)}s — start early for bonus Blood.`;
      } else {
        sub = `${def.title} marches now...`;
      }
    } else if (state.phase === 'wave') {
      const alive = state.enemies.length;
      const spawnedLeft = state.spawnQueue.length - state.spawnCursor;
      sub = spawnedLeft > 0 ? `${def.title} — ${alive} on the road, more coming` : `${def.title} — ${alive} remaining`;
    } else {
      sub = def.title;
    }
    if (sub !== this.lastSub) {
      this.waveSub.textContent = sub;
      this.lastSub = sub;
    }

    /* ---- Start Wave CTA ---- */
    const showStart = interwave;
    if (showStart !== this.lastStartVisible) {
      this.startBtn.classList.toggle('hidden-cta', !showStart);
      this.startBtn.tabIndex = showStart ? 0 : -1;
      this.lastStartVisible = showStart;
    }
    if (showStart) {
      const label = `Start Wave ${waveNum}`;
      if (label !== this.lastStartLabel) {
        this.startMain.textContent = label;
        this.lastStartLabel = label;
      }
      let bonusText = '';
      if (state.waveIndex === 0) bonusText = `+${CORE.idleEarlyBonus} Blood`;
      else if (state.prepTimer > 0.05) {
        const frac = Math.min(1, state.prepTimer / Math.max(0.01, state.prepDuration));
        bonusText = `+${Math.max(1, Math.min(CORE.maxPrepBonus, Math.ceil(CORE.maxPrepBonus * frac)))} Blood`;
      }
      if (bonusText !== this.lastStartBonus) {
        this.startBonus.textContent = bonusText;
        this.startBonus.classList.toggle('hidden-cta', bonusText === '');
        this.lastStartBonus = bonusText;
      }
    }

    /* ---- Upcoming roster badges (interwave only) ---- */
    const rosterKey = interwave ? String(waveNum) : '';
    if (rosterKey !== this.lastRosterKey) {
      this.lastRosterKey = rosterKey;
      if (interwave) {
        this.roster.classList.remove('empty');
        this.roster.innerHTML = waveRosterHtml(waveNum);
      } else {
        this.roster.innerHTML = '';
        this.roster.classList.add('empty');
      }
    }

    /* ---- Wave progress ---- */
    let progress = 0;
    if (state.phase === 'wave' && state.spawnQueue.length > 0) {
      const total = state.spawnQueue.length;
      const cleared = Math.max(0, state.spawnCursor - state.enemies.length);
      progress = clamp01(cleared / total);
    } else if (interwave && state.waveIndex > 0) {
      progress = clamp01(1 - state.prepTimer / Math.max(0.01, state.prepDuration));
    } else if (state.phase === 'victory') {
      progress = 1;
    }
    if (Math.abs(progress - this.lastProgress) > 0.002) {
      this.progressFill.style.width = `${(progress * 100).toFixed(1)}%`;
      this.lastProgress = progress;
    }

    /* ---- Blood Moon chip ---- */
    const moonFracRaw = ui.bloodMoonFrac ?? 0;
    const moonVisible = moonFracRaw > 0;
    if (moonVisible !== this.lastMoonVisible) {
      this.bloodmoonChip.classList.toggle('hidden', !moonVisible);
      this.lastMoonVisible = moonVisible;
    }
    if (moonVisible) {
      const frac = clamp01(moonFracRaw);
      if (Math.abs(frac - this.lastMoonFrac) > 0.004) {
        this.bloodmoonFill.style.width = `${(frac * 100).toFixed(1)}%`;
        this.lastMoonFrac = frac;
      }
      let remaining: number;
      if (state.bloodMoonUntil > 0) {
        remaining = Math.max(0, state.bloodMoonUntil - state.clock);
      } else {
        const totalDur = SPELL_BLOODMOON.duration + (state.meta?.bloodMoonDuration ?? 0);
        remaining = frac * totalDur;
      }
      const secText = `${remaining.toFixed(1)}s`;
      if (secText !== this.lastMoonSec) {
        this.bloodmoonSec.textContent = secText;
        this.lastMoonSec = secText;
      }
    }

    /* ---- Umbral Veil chip (mirror of Blood Moon, stacked beneath it) ---- */
    const veilFracRaw = ui.veilFrac ?? 0;
    const veilVisible = veilFracRaw > 0;
    if (veilVisible !== this.lastVeilVisible) {
      this.veilChip.classList.toggle('hidden', !veilVisible);
      this.lastVeilVisible = veilVisible;
    }
    if (veilVisible) {
      const frac = clamp01(veilFracRaw);
      if (Math.abs(frac - this.lastVeilFrac) > 0.004) {
        this.veilFill.style.width = `${(frac * 100).toFixed(1)}%`;
        this.lastVeilFrac = frac;
      }
      let remaining: number;
      if (state.veilUntil > 0) {
        remaining = Math.max(0, state.veilUntil - state.clock);
      } else {
        const totalDur = SPELL_VEIL.duration * (1 + 0.2 * (state.meta?.spellPower ?? 0));
        remaining = frac * totalDur;
      }
      const secText = `${remaining.toFixed(1)}s`;
      if (secText !== this.lastVeilSec) {
        this.veilSec.textContent = secText;
        this.lastVeilSec = secText;
      }
    }

    /* ---- Stacked boss / miniboss bars ---- */
    const bars = resolveBossBars(ui);
    const bossSig = bars.map((b) => `${b.kind}:${b.name}`).join('|');
    if (bossSig !== this.bossSig) {
      this.toggleBossOn(bars.length > 0);
      this.rebuildBossStack(bars);
    }
    if (bars.length > 0) {
      const count = Math.min(bars.length, this.bossEntries.length);
      for (let i = 0; i < count; i++) this.updateBossEntry(this.bossEntries[i], bars[i]);
    }

    /* ---- Controls ---- */
    const paused = !!ui.paused;
    if (paused !== this.lastPaused) {
      this.pauseBtn.classList.toggle('active-crimson', paused);
      this.pauseBtn.innerHTML = paused ? icon('play') : icon('pause');
      this.pauseBtn.title = paused ? 'Resume (Space)' : 'Pause (Space)';
      this.pauseBtn.setAttribute('aria-label', paused ? 'Resume battle' : 'Pause battle');
      this.pauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      this.lastPaused = paused;
    }
    if (ui.speed !== this.lastSpeed) {
      this.speedBtn.textContent = ui.speed === 2 ? '2x' : '1x';
      this.speedBtn.classList.toggle('active-gold', ui.speed === 2);
      this.speedBtn.setAttribute('aria-label', `Game speed ${ui.speed}x`);
      this.lastSpeed = ui.speed;
    }
    const muted = !!ui.muted;
    if (muted !== this.lastMuted) {
      this.muteBtn.innerHTML = muted ? icon('mute') : icon('sound');
      this.muteBtn.classList.toggle('active-crimson', muted);
      this.muteBtn.title = muted ? 'Unmute (M)' : 'Mute (M)';
      this.muteBtn.setAttribute('aria-label', muted ? 'Unmute audio' : 'Mute audio');
      this.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      this.lastMuted = muted;
    }

    /* ---- Dynamic spell medallions (from state.spellSlots) ---- */
    const rawSlots = state.spellSlots as readonly SpellId[] | undefined;
    const rawKey = Array.isArray(rawSlots) && rawSlots.length === SPELL_SLOT_COUNT ? rawSlots.join('|') : '';
    if (rawKey !== this.slotsKey || this.slots.length === 0) {
      this.rebuildSlots(sanitizeSlots(rawSlots));
    }
    this.applyArmed(ui.armedSpell ?? null);
    const ended = state.phase === 'defeat' || state.phase === 'victory';
    for (const slot of this.slots) {
      const id = slot.id;
      const s = state.spells?.[id] ?? { cooldown: 0, cooldownMax: 1 };
      const cooling = s.cooldown > 0;
      const ready = !cooling && !ended;
      if (ready !== slot.ready) {
        slot.btn.classList.toggle('ready', ready);
        slot.ready = ready;
      }
      if (cooling !== slot.cooling) {
        slot.btn.classList.toggle('cooling', cooling);
        slot.cooling = cooling;
      }
      if (ended !== slot.ended) {
        slot.btn.classList.toggle('ended', ended);
        slot.btn.setAttribute('aria-disabled', ended ? 'true' : 'false');
        slot.ended = ended;
      }
      const frac = cooling ? clamp01(s.cooldown / Math.max(0.01, s.cooldownMax)) : 0;
      if (cooling !== (slot.cdFrac >= 0) || Math.abs(frac - Math.max(0, slot.cdFrac)) > 0.003) {
        slot.btn.style.setProperty('--cd', frac.toFixed(3));
        slot.cdFrac = frac;
      }
      const sec = cooling ? Math.ceil(s.cooldown) : 0;
      if (sec !== slot.cdSec) {
        slot.cdText.textContent = sec > 0 ? String(sec) : '';
        slot.cdSec = sec;
      }
    }
  }

  /** Toggle armed state on the medallions without a full update pass. */
  private applyArmed(spell: SpellId | null): void {
    const next = spell ?? null;
    for (const slot of this.slots) {
      const armed = next !== null && slot.id === next;
      if (armed !== slot.armed) {
        slot.btn.classList.toggle('armed', armed);
        slot.btn.setAttribute('aria-pressed', armed ? 'true' : 'false');
        slot.armed = armed;
      }
    }
  }

  setSpellArmed(spell: SpellId | null): void {
    this.applyArmed(spell);
  }

  toast(text: string, kind: string = 'info'): void {
    const box = this.toasts;
    if (!box) return;
    const safeKind = TOAST_KINDS.has(kind) ? kind : 'info';
    while (box.children.length >= 4) box.removeChild(box.firstElementChild!);
    const t = document.createElement('div');
    t.className = `hud-toast toast-${safeKind}`;
    t.setAttribute('role', 'status');
    const ico = document.createElement('span');
    ico.className = 'toast-ico';
    ico.innerHTML = icon(TOAST_ICONS[safeKind] ?? 'info');
    const label = document.createElement('span');
    label.className = 'toast-text';
    label.textContent = text;
    t.appendChild(ico);
    t.appendChild(label);
    box.appendChild(t);
    window.setTimeout(() => {
      if (t.isConnected) {
        t.classList.add('out');
        window.setTimeout(() => t.remove(), 380);
      }
    }, 3200);
  }

  destroy(): void {
    this.root.innerHTML = '';
    this.slots = [];
    this.bossEntries = [];
  }
}

/**
 * Compact upcoming-wave roster: enemy icon badges with counts, BOSS badges for
 * every boss group (`isBossEnemy`) and MINIBOSS badges for miniboss groups
 * (`isMinibossEnemy`) — detected from the wave's actual composition, never
 * hardcoded wave numbers — plus variant hints, a Boss Wave / Final Boss Wave
 * hint when bosses are present and a Miniboss Wave hint for minibosses.
 * Shared by the HUD wave panel and the warcamp hover card.
 */
export function waveRosterHtml(waveNumber: number): string {
  // Clamp to the shared WAVES table length (per-map campaign length is handled by callers).
  const n = Math.max(1, Math.min(WAVE_COUNT, Math.floor(Number(waveNumber)) || 1));
  const comp = waveComposition(n);
  const def = waveDef(n);
  const total = waveTotalCount(n);
  const badges: string[] = [];
  const forcedVariants = new Map<EnemyVariant, number>();

  for (const g of def.groups) {
    if (g.variant && g.variant !== 'normal') {
      forcedVariants.set(g.variant, (forcedVariants.get(g.variant) ?? 0) + g.count);
    }
  }

  let bossCount = 0;
  let hasMiniboss = false;
  let hasApocalyptic = false;
  const bossParts: string[] = [];
  const miniParts: string[] = [];

  for (const { type, count } of comp) {
    const e = ENEMIES[type];
    const tip = `${e.name} ×${count} — ${e.role}${e.armor > 0 ? ` · ${e.armor} armor` : ''}`;
    const boss = isBossEnemy(type);
    const mini = isMinibossEnemy(type);
    if (boss || mini) {
      if (boss) {
        bossCount += count;
        bossParts.push(count > 1 ? `${e.name} ×${count}` : e.name);
        // An enrage-threshold boss is the apocalyptic finale (e.g. the Dawnbringer Seraph).
        if (e.enrageThreshold !== undefined) hasApocalyptic = true;
      } else {
        hasMiniboss = true;
        miniParts.push(count > 1 ? `${e.name} ×${count}` : e.name);
      }
      const badgeCls = boss ? 'wr-boss' : 'wr-miniboss';
      const label = boss ? 'BOSS' : 'MINIBOSS';
      const extra = count > 1 ? ` ×${count}` : '';
      badges.push(
        `<span class="wr-badge ${badgeCls}" style="--acc:${e.accent}" title="${escapeHtml(tip)} (${label})">${icon(type)}<b>${label}${extra}</b></span>`,
      );
    } else {
      const cls = [count >= 8 ? 'swarm' : '', e.armor >= 4 ? 'armored' : ''].filter(Boolean).join(' ');
      badges.push(
        `<span class="wr-badge ${cls}" style="--acc:${e.accent}" title="${escapeHtml(tip)}">${icon(type)}<b>×${count}</b></span>`,
      );
    }
  }

  const hints: string[] = [];
  if (forcedVariants.size > 0) {
    for (const [v, count] of forcedVariants) {
      const vd = ENEMY_VARIANTS[v];
      const tip = `${vd.name} champions ×${count}: +${Math.round((vd.hpMul - 1) * 100)}% HP, +${vd.armorBonus} armor, +${Math.round((vd.bloodMul - 1) * 100)}% Blood.`;
      hints.push(
        `<span class="wr-badge wr-variant" style="--acc:${vd.accent}" title="${escapeHtml(tip)}">${icon('crown')}<b>${count} ${vd.name}</b></span>`,
      );
    }
  } else {
    hints.push(
      `<span class="wr-badge wr-variant wr-variant-hint" style="--acc:#c45bff" title="Veteran champions (+35% HP, +1 armor, +15% Blood) and Elite champions (+80% HP, +3 armor, +8% speed, +30% Blood) can reinforce this wave — more on higher difficulties.">${icon('crown')}<b>Champions</b></span>`,
    );
  }
  if (hasApocalyptic) {
    const title = `Apocalyptic Boss Wave — ${bossParts.join(' + ')} descend on the crusade. The Dawnbringer Seraph ignites into Daybreak at half health: silence its auras with Blood Mist and hold the gate until the last light dies.`;
    hints.push(
      `<span class="wr-badge wr-boss-hint wr-final-hint" style="--acc:#ffd36a" title="${escapeHtml(title)}">${icon('crown')}<b>Final Boss Wave</b></span>`,
    );
  } else if (bossCount > 0) {
    const many = bossCount > 1;
    const title = `Boss Wave${many ? ` · ${bossCount} bosses` : ''} — ${bossParts.join(' + ')} ${many ? 'command' : 'commands'} the assault. Silence auras with Blood Mist and save your ultimates for the stand.`;
    hints.push(
      `<span class="wr-badge wr-boss-hint" style="--acc:#ffd166" title="${escapeHtml(title)}">${icon('skull')}<b>Boss Wave</b></span>`,
    );
  }
  if (hasMiniboss) {
    const title = `Miniboss Wave — ${miniParts.join(' + ')} rallies nearby humans with heals and haste every few seconds. Silence the rally with Blood Mist and burn him down first.`;
    hints.push(
      `<span class="wr-badge wr-miniboss-hint" style="--acc:#ffb347" title="${escapeHtml(title)}">${icon('flame')}<b>Miniboss Wave</b></span>`,
    );
  }

  return `<div class="wr-roster" data-wave="${n}" data-total="${total}" data-has-boss="${bossCount > 0 ? '1' : '0'}" data-has-miniboss="${hasMiniboss ? '1' : '0'}" aria-label="${escapeHtml(def.title)} — ${total} humans">${badges.join('')}${hints.join('')}</div>`;
}
