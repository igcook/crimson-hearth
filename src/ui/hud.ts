import {
  CORE,
  ENEMIES,
  ENEMY_VARIANTS,
  SPELLS,
  SPELL_BLOODMOON,
  SPELL_ORDER,
  WAVE_COUNT,
  warcampStageName,
  warcampStageSubtitle,
  waveComposition,
  waveDef,
  waveTotalCount,
} from '../data/balance';
import type { EnemyVariant, GameState, SpellId } from '../types';
import { icon } from './icons';

export interface HudUiState {
  paused: boolean;
  speed: 1 | 2;
  muted: boolean;
  armedSpell: SpellId | null;
  difficultyName?: string;
  difficultyAccent?: string;
  bossName?: string;
  bossHpFrac?: number;
  bossShieldFrac?: number;
  bloodMoonFrac?: number;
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

/** Short, single-glance blurbs under each spell medallion. */
const SPELL_BLURBS: Record<SpellId, string> = {
  mist: 'Slow 50% · Silence auras · 5s',
  swoop: '85 AP slash · Execute below 15% HP',
  nova: '140 AP burst · Stun 1.2s · Burn',
  bloodmoon: '+40% tower haste · −20% enemy speed',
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

interface SpellRefs {
  btn: HTMLButtonElement;
  cdText: HTMLElement;
}

/**
 * Pure DOM HUD: top bar (Blood, Gate HP, wave panel with difficulty + warcamp
 * stage badges, Start Wave CTA, upcoming roster, pause / speed / mute / maps),
 * Blood Moon chip, gothic boss health bar, four bottom spell medallions with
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
  private bossBar!: HTMLElement;
  private bossName!: HTMLElement;
  private bossFill!: HTMLElement;
  private bossShield!: HTMLElement;
  private bossShieldTag!: HTMLElement;
  private bossShieldVal!: HTMLElement;
  private toasts!: HTMLElement;
  private spellRefs: Record<SpellId, SpellRefs>;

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
  private armedInit = false;
  private armed: Record<SpellId, boolean> = { mist: false, swoop: false, nova: false, bloodmoon: false };
  private spellReady: Record<SpellId, boolean | null> = { mist: null, swoop: null, nova: null, bloodmoon: null };
  private spellCooling: Record<SpellId, boolean | null> = { mist: null, swoop: null, nova: null, bloodmoon: null };
  private spellEnded: Record<SpellId, boolean | null> = { mist: null, swoop: null, nova: null, bloodmoon: null };
  private spellCdSec: Record<SpellId, number> = { mist: -1, swoop: -1, nova: -1, bloodmoon: -1 };
  private spellCdFrac: Record<SpellId, number> = { mist: -1, swoop: -1, nova: -1, bloodmoon: -1 };
  private lastDiffInit = false;
  private diffVisible = false;
  private lastDiffName = '';
  private lastDiffAccent = '';
  private bossVisible: boolean | null = null;
  private lastBossName = '';
  private lastBossHp = -1;
  private lastBossShield = -1;
  private lastBossShieldTag = '';
  private lastMoonVisible: boolean | null = null;
  private lastMoonSec = '';
  private lastMoonFrac = -1;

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
    this.bossBar = this.q('hud-boss');
    this.bossName = this.q('hud-boss-name');
    this.bossFill = this.q('hud-boss-fill');
    this.bossShield = this.q('hud-boss-shield');
    this.bossShieldTag = this.q('hud-boss-shield-tag');
    this.bossShieldVal = this.q('hud-boss-shield-val');
    this.toasts = this.q('hud-toasts');

    this.spellRefs = {} as Record<SpellId, SpellRefs>;
    for (const id of SPELL_ORDER) {
      const btn = this.q<HTMLButtonElement>(`spell-${id}`);
      const cdText = btn.querySelector<HTMLElement>('.sm-cd-text');
      this.spellRefs[id] = { btn, cdText: cdText ?? document.createElement('span') };
    }

    this.bind();
  }

  private q<T extends HTMLElement = HTMLElement>(id: string): T {
    return this.root.querySelector<T>(`#${id}`)!;
  }

  private ref<T extends HTMLElement = HTMLElement>(name: string): T {
    return this.root.querySelector<T>(`[data-ref="${name}"]`)!;
  }

  private template(): string {
    const spellBtn = (id: SpellId): string => {
      const def = SPELLS[id];
      return `
        <button id="spell-${id}" class="spell-medallion" data-spell="${id}" type="button" aria-pressed="false" style="--spell-acc:${def.accent}">
          <span class="sm-key">[${def.hotkey}]</span>
          <span class="sm-disc">
            <span class="sm-sweep"></span>
            <span class="sm-icon">${icon(id)}</span>
            <span class="sm-cd-text"></span>
            <span class="sm-armed-tag">Armed</span>
          </span>
          <span class="sm-name">${def.name}</span>
          <span class="sm-desc">${SPELL_BLURBS[id]}</span>
        </button>`;
    };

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

        <div id="hud-bloodmoon" class="bloodmoon-chip hidden" title="Blood Moon is risen: towers strike faster, humans slow, and kills grant bonus Blood.">
          <span class="bm-ico">${icon('bloodmoon')}</span>
          <span class="bm-text"><span class="bm-label">Blood Moon</span><b id="hud-bloodmoon-sec">8.0s</b></span>
          <span class="bm-bar"><i id="hud-bloodmoon-fill"></i></span>
        </div>

        <div id="hud-boss" class="boss-bar hidden" role="status" aria-live="polite">
          <div class="boss-head">
            <span class="boss-tag">${icon('skull')} Boss</span>
            <span id="hud-boss-name" class="boss-name"></span>
            <span id="hud-boss-shield-tag" class="boss-shield-tag">${icon('shield')} <b id="hud-boss-shield-val"></b></span>
          </div>
          <div class="boss-track">
            <span class="boss-orn boss-orn-l"></span>
            <div class="boss-track-inner">
              <div id="hud-boss-fill" class="boss-fill"></div>
              <div id="hud-boss-shield" class="boss-shield"></div>
              <div class="boss-ticks"></div>
            </div>
            <span class="boss-orn boss-orn-r"></span>
          </div>
        </div>

        <div class="spell-bar" role="group" aria-label="Vampire spells">
          ${SPELL_ORDER.map(spellBtn).join('')}
        </div>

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

    for (const id of SPELL_ORDER) {
      const btn = this.spellRefs[id].btn;
      btn.addEventListener('click', () => this.cb.onArmSpell(id));
      btn.title = `${SPELLS[id].name} [${SPELLS[id].hotkey}] — ${SPELLS[id].description}`;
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
    this.armedInit = false;
    for (const id of SPELL_ORDER) {
      this.armed[id] = false;
      this.spellReady[id] = null;
      this.spellCooling[id] = null;
      this.spellEnded[id] = null;
      this.spellCdSec[id] = -1;
      this.spellCdFrac[id] = -1;
    }
    this.lastDiffInit = false;
    this.diffVisible = false;
    this.lastDiffName = '';
    this.lastDiffAccent = '';
    this.bossVisible = null;
    this.lastBossName = '';
    this.lastBossHp = -1;
    this.lastBossShield = -1;
    this.lastBossShieldTag = '';
    this.lastMoonVisible = null;
    this.lastMoonSec = '';
    this.lastMoonFrac = -1;

    this.roster.innerHTML = '';
    this.roster.classList.add('empty');
    this.toasts.innerHTML = '';
    this.bloodBox.classList.remove('pulse');
    this.gateBox.classList.remove('hit');
    this.diffBadge.classList.remove('on');
    this.bossBar.classList.add('hidden');
    this.bossBar.classList.remove('enter');
    this.bossBar.style.setProperty('--boss-hp', '1');
    this.bossBar.style.setProperty('--boss-shield', '0');
    this.bossFill.classList.remove('low');
    this.bossShield.classList.remove('on');
    this.bossShieldTag.classList.remove('on');
    this.el.classList.remove('boss-on');
    this.bloodmoonChip.classList.add('hidden');
    for (const id of SPELL_ORDER) {
      const { btn, cdText } = this.spellRefs[id];
      btn.classList.remove('ready', 'cooling', 'armed', 'ended');
      btn.setAttribute('aria-pressed', 'false');
      btn.style.setProperty('--cd', '0');
      cdText.textContent = '';
    }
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

    /* ---- Wave headline ---- */
    const waveNum = Math.min(Math.max(1, state.waveIndex + 1), WAVE_COUNT);
    const waveLabel = `Wave ${waveNum} / ${WAVE_COUNT}`;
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

    /* ---- Boss bar ---- */
    const bossName = (ui.bossName ?? '').trim();
    const bossVisible = bossName.length > 0;
    if (bossVisible !== this.bossVisible) {
      this.bossBar.classList.toggle('hidden', !bossVisible);
      this.el.classList.toggle('boss-on', bossVisible);
      if (bossVisible) {
        // Restart the entrance animation every time a boss walks onto the field.
        this.bossBar.classList.remove('enter');
        void this.bossBar.offsetWidth;
        this.bossBar.classList.add('enter');
      } else {
        this.bossBar.classList.remove('enter');
      }
      this.bossVisible = bossVisible;
    }
    if (bossVisible) {
      if (bossName !== this.lastBossName) {
        this.bossName.textContent = bossName;
        this.lastBossName = bossName;
      }
      const bossHp = clamp01(ui.bossHpFrac ?? 1);
      if (Math.abs(bossHp - this.lastBossHp) > 0.0015) {
        this.bossFill.style.width = `${(bossHp * 100).toFixed(1)}%`;
        this.bossFill.classList.toggle('low', bossHp <= 0.25);
        this.bossBar.style.setProperty('--boss-hp', bossHp.toFixed(4));
        this.lastBossHp = bossHp;
      }
      const shield = clamp01(ui.bossShieldFrac ?? 0);
      if (Math.abs(shield - this.lastBossShield) > 0.0015) {
        this.bossBar.style.setProperty('--boss-shield', shield.toFixed(4));
        this.bossShield.classList.toggle('on', shield > 0.002);
        this.lastBossShield = shield;
      }
      const shieldTag = shield > 0.002 ? `Shield ${Math.round(shield * 100)}%` : '';
      if (shieldTag !== this.lastBossShieldTag) {
        this.bossShieldTag.classList.toggle('on', shieldTag !== '');
        this.bossShieldVal.textContent = shieldTag;
        this.lastBossShieldTag = shieldTag;
      }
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

    /* ---- Spell medallions ---- */
    this.applyArmed(ui.armedSpell ?? null);
    const ended = state.phase === 'defeat' || state.phase === 'victory';
    for (const id of SPELL_ORDER) {
      const { btn, cdText } = this.spellRefs[id];
      const s = state.spells[id];
      const cooling = s.cooldown > 0;
      const ready = !cooling && !ended;
      if (ready !== this.spellReady[id]) {
        btn.classList.toggle('ready', ready);
        this.spellReady[id] = ready;
      }
      if (cooling !== this.spellCooling[id]) {
        btn.classList.toggle('cooling', cooling);
        this.spellCooling[id] = cooling;
      }
      if (ended !== this.spellEnded[id]) {
        btn.classList.toggle('ended', ended);
        btn.setAttribute('aria-disabled', ended ? 'true' : 'false');
        this.spellEnded[id] = ended;
      }
      const frac = cooling ? clamp01(s.cooldown / Math.max(0.01, s.cooldownMax)) : 0;
      if (cooling !== (this.spellCdFrac[id] >= 0) || Math.abs(frac - Math.max(0, this.spellCdFrac[id])) > 0.003) {
        btn.style.setProperty('--cd', frac.toFixed(3));
        this.spellCdFrac[id] = frac;
      }
      const sec = cooling ? Math.ceil(s.cooldown) : 0;
      if (sec !== this.spellCdSec[id]) {
        cdText.textContent = sec > 0 ? String(sec) : '';
        this.spellCdSec[id] = sec;
      }
    }
  }

  /** Toggle armed state on the medallions without a full update pass. */
  private applyArmed(spell: SpellId | null): void {
    const next = spell ?? null;
    for (const id of SPELL_ORDER) {
      const armed = next === id;
      if (!this.armedInit || armed !== this.armed[id]) {
        const btn = this.spellRefs[id].btn;
        btn.classList.toggle('armed', armed);
        btn.setAttribute('aria-pressed', armed ? 'true' : 'false');
        this.armed[id] = armed;
      }
    }
    this.armedInit = true;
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
  }
}

/**
 * Compact upcoming-wave roster: enemy icon badges with counts, a dedicated
 * boss badge for wave 10 (boss waves), and variant hint chips. Shared by the
 * HUD wave panel and the warcamp hover card.
 */
export function waveRosterHtml(waveNumber: number): string {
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

  let hasBoss = false;
  for (const { type, count } of comp) {
    const e = ENEMIES[type];
    const tip = `${e.name} ×${count} — ${e.role}${e.armor > 0 ? ` · ${e.armor} armor` : ''}`;
    if (e.boss) {
      hasBoss = true;
      badges.push(
        `<span class="wr-badge wr-boss" style="--acc:${e.accent}" title="${escapeHtml(tip)} (BOSS)">${icon(type)}<b>Boss</b></span>`,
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
  if (n === WAVE_COUNT || hasBoss) {
    hints.push(
      `<span class="wr-badge wr-boss-hint" style="--acc:#ffd166" title="Boss Wave — the Grand Inquisitor commands the entire crusade. Silence his auras with Blood Mist and time Blood Moon and Crimson Swoop for the final stand.">${icon('flame')}<b>Boss Wave</b></span>`,
    );
  }

  return `<div class="wr-roster" data-wave="${n}" data-total="${total}" aria-label="${escapeHtml(def.title)} — ${total} humans">${badges.join('')}${hints.join('')}</div>`;
}
