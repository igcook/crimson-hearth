import { MAPS, MAP_ORDER } from '../data/maps';
import {
  DIFFICULTY_ORDER,
  DIFFICULTY_PRESETS,
  SLIDER_BOUNDS,
  SLIDER_ORDER,
  STANDARD_SLIDERS,
  clampSliders,
  rewardMultiplierForSliders,
  roundSlider,
  type SliderKey,
} from '../data/difficulty';
import {
  ENEMIES,
  WAVE_COUNT,
  isBossEnemy,
  isMinibossEnemy,
  warcampStageForWave,
  warcampStageName,
  waveComposition,
  waveCountForMap,
  waveDef,
  waveTotalCount,
} from '../data/balance';
import { SKILL_NODES, skillBlockReason } from '../data/meta';
import { defaultProfile, isMapUnlocked, mapUnlockHint, type GameSettings, type Profile } from '../meta/profile';
import type { DifficultyId, DifficultySliders, MapDefinition, MapId, MapTheme, MatchStats, WeatherKind } from '../types';
import { icon } from './icons';
import { waveRosterHtml } from './hud';
import { SkillTreeView } from './skillTree';

const PROGRESS_KEY = 'crimson-hearth-progress-v1';

export type ProgressRecord = Partial<Record<MapId, boolean>>;

/** Legacy helper kept for the debug API / old saves (profile.ts migrates it into records). */
export function loadProgress(): ProgressRecord {
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') return parsed as ProgressRecord;
    return {};
  } catch {
    return {};
  }
}

export function markMapCompleted(mapId: MapId): void {
  try {
    const p = loadProgress();
    p[mapId] = true;
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch {
    /* localStorage may be unavailable; completion is simply not persisted */
  }
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export interface OverlaysCallbacks {
  onSelectMap(mapId: MapId): void;
  onResume(): void;
  onPlayAgain(): void;
  onEndMapSelect(): void;
  onNextMap?(mapId: MapId): void;
  onDifficultyChange?(id: DifficultyId, sliders: DifficultySliders): void;
  onSettingsChange?(patch: Partial<GameSettings>): void;
  onResetProfile?(): void;
  onOpenCodex?(): void;
}

type TitleTab = 'play' | 'codex' | 'settings';
type TitleMode = 'title' | 'maps' | 'codex';
type VolumeKey = 'sfxVolume' | 'musicVolume';
type ToggleKey = 'shake' | 'damageNumbers' | 'showRangeOnSelect';
const TAB_ORDER: TitleTab[] = ['play', 'codex', 'settings'];
const CUSTOM_ACCENT = '#5CFFB0';

/** Flavour bullets per map. Live counts (plots / lanes / theme) are prepended dynamically. */
const MAP_FEATURES: Partial<Record<MapId, string[]>> = {
  lantern_hollow: ['Sweeping S-curve from warcamp to village gate', 'Two generous killbox bends frame the lantern-lit hollow'],
  sunken_bridge: ['Waves split along two parallel ridge roads', 'A glowing abyssal ravine divides the battlefield around the Sunken Bridge'],
  moonlit_crossroads: [
    'Torchbearers sprint the short rocky flank while armor grinds the west highway',
    'Range and Coven Beacon cover both forks from the crossroads plots',
  ],
  emberfall_quarry: ['Quarry roads wind around glowing excavation pits', 'Long sightlines reward Bone Ballistas and Crimson Rays'],
  drowned_abbey: [
    'A drowned cloister split by flooded causeways and a mist-choked nave',
    "The crusade's holiest prize — unlocked by conquering Emberfall Quarry",
  ],
};

const THEME_LABEL: Record<MapTheme, string> = {
  forest: 'Whispering Forest',
  ravine: 'Sunken Ravine',
  crossroads: 'Moonlit Crossroads',
  quarry: 'Emberfall Quarry',
  abbey: 'Drowned Abbey',
};

const WEATHER_LABEL: Record<WeatherKind, string> = {
  fireflies: 'Fireflies',
  embers: 'Drifting Embers',
  leaves: 'Falling Leaves',
  mist: 'Rolling Mist',
  snow: 'Snowfall',
  ash: 'Ash Fall',
};

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'));
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function fmtMul(v: number): string {
  return `×${v.toFixed(2)}`;
}

function fmtSigned(v: number): string {
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v)}`;
}

function rewardPercent(mul: number): number {
  return Math.round((mul - 1) * 100);
}

/** Compact reward badge for difficulty cards, e.g. "+60% Essence" or "×1.00 Essence". */
function rewardShort(mul: number): string {
  const pct = rewardPercent(mul);
  if (pct === 0) return '×1.00 Essence';
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}% Essence`;
}

/** Reward readout for the custom panel, e.g. "+40% Essence" / "Standard Essence". */
function rewardPctText(mul: number): string {
  const pct = rewardPercent(mul);
  if (pct === 0) return 'Standard Essence';
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}% Essence`;
}

function difficultyChips(s: DifficultySliders): string[] {
  return [
    `HP ${fmtMul(s.hpMul)}`,
    `Speed ${fmtMul(s.speedMul)}`,
    `Horde ${fmtMul(s.densityMul)}`,
    `Armor ${fmtSigned(s.armorBonus)}`,
    `Elites ${Math.round(s.eliteChance * 100)}%`,
    `Gate ${fmtMul(s.gateHpMul)}`,
  ];
}

function sliderDisplay(key: SliderKey, v: number): string {
  switch (key) {
    case 'hpMul':
    case 'speedMul':
    case 'densityMul':
    case 'startBloodMul':
    case 'gateHpMul':
    case 'bloodRewardMul':
      return `×${v.toFixed(2)}`;
    case 'armorBonus':
      return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`;
    case 'eliteChance':
      return `${Math.round(v * 100)}%`;
    case 'prepTime':
      return `${Math.round(v)}s`;
    default:
      return String(v);
  }
}

function sliderFill(key: SliderKey, v: number): number {
  const b = SLIDER_BOUNDS[key];
  const span = b.max - b.min;
  if (span <= 0) return 0;
  return Math.max(0, Math.min(100, ((v - b.min) / span) * 100));
}

function mapFeatures(map: MapDefinition): string[] {
  const lanes = map.paths.length;
  const theme = THEME_LABEL[map.theme] ?? map.theme ?? 'Gothic';
  const live = `${map.towerPlots.length} tower plots · ${lanes} ${lanes === 1 ? 'lane' : 'lanes'} · ${theme} theme`;
  const custom = MAP_FEATURES[map.id];
  if (custom && custom.length > 0) return [live, ...custom.slice(0, 2)];
  const weather = WEATHER_LABEL[map.weather] ?? map.weather ?? '';
  return [live, map.subtitle, `Roaming difficulty: ${map.difficulty}${weather ? ` · Weather: ${weather}` : ''}`];
}

function presetAccent(id: DifficultyId): string {
  if (id === 'custom') return CUSTOM_ACCENT;
  return DIFFICULTY_PRESETS[id]?.accent ?? '#FFD166';
}

function presetName(id: DifficultyId): string {
  if (id === 'custom') return 'Custom Night';
  return DIFFICULTY_PRESETS[id]?.name ?? 'Nightfall';
}

/**
 * Title / Map Select / Codex / Settings layer, end-of-run summary and the
 * warcamp hover card. Rendered from a Profile + difficulty data; all dynamic
 * content is event-delegated from the persistent root so re-renders never
 * duplicate listeners.
 */
export class Overlays {
  private root: HTMLElement;
  private cb: OverlaysCallbacks;
  private titleLayer: HTMLElement;
  private endLayer: HTMLElement;
  private waveCard: HTMLElement;

  private titleOpen = false;
  private endOpen = false;
  private inGame = false;
  private activeTab: TitleTab = 'play';

  private profile: Profile | null = null;
  private selectedDifficulty: DifficultyId = 'normal';
  private customSliders: DifficultySliders = { ...STANDARD_SLIDERS };
  private showCustom = false;
  private resetArmed = false;
  private disarmTimer = 0;

  private body: HTMLElement | null = null;
  private essenceValue: HTMLElement | null = null;
  private essencePill: HTMLElement | null = null;
  private codexBadge: HTMLElement | null = null;
  private skillView: SkillTreeView | null = null;

  private endNextMap: MapId | null = null;
  private countUpTimer = 0;
  private lastWaveCardKey = '';

  constructor(root: HTMLElement, cb: OverlaysCallbacks) {
    this.root = root;
    this.cb = cb;
    root.innerHTML = `
      <div id="title-layer" class="overlay-layer title-layer hidden" aria-hidden="true"></div>
      <div id="end-layer" class="overlay-layer end-layer hidden" aria-hidden="true"></div>
      <div id="wave-card" class="wave-card panel hidden" role="tooltip"></div>
    `;
    this.titleLayer = root.querySelector<HTMLElement>('#title-layer')!;
    this.endLayer = root.querySelector<HTMLElement>('#end-layer')!;
    this.waveCard = root.querySelector<HTMLElement>('#wave-card')!;

    root.addEventListener('click', this.onClick);
    root.addEventListener('keydown', this.onKeyDown);
    root.addEventListener('input', this.onInput);
    root.addEventListener('change', this.onChange);
  }

  /* ================================================================ */
  /* Title / Map Select / Codex / Settings                            */
  /* ================================================================ */

  showTitle(mode: 'title' | 'maps' | 'codex', inGame: boolean, profile: Profile): void {
    this.destroySkillView();
    // Opening the title shell always supersedes an end-of-run summary (e.g. Open Codex).
    if (this.endOpen) this.hideEnd();
    this.titleOpen = true;
    this.inGame = !!inGame;
    this.profile = profile ?? defaultProfile();
    const p = this.profile;
    this.selectedDifficulty = DIFFICULTY_ORDER.includes(p.difficultyId) ? p.difficultyId : 'normal';
    this.customSliders = clampSliders(p.customSliders);
    this.showCustom = this.selectedDifficulty === 'custom';
    this.resetArmed = false;
    window.clearTimeout(this.disarmTimer);
    this.activeTab = mode === 'codex' ? 'codex' : 'play';
    this.buildTitleShell(mode);
    this.updateTabsUi();
    this.buildActiveTab();
    this.updateHeaderCounters(false);
  }

  hideTitle(): void {
    this.destroySkillView();
    window.clearTimeout(this.disarmTimer);
    this.titleOpen = false;
    this.body = null;
    this.essenceValue = null;
    this.essencePill = null;
    this.codexBadge = null;
    this.titleLayer.classList.add('hidden');
    this.titleLayer.setAttribute('aria-hidden', 'true');
    this.titleLayer.innerHTML = '';
  }

  isTitleOpen(): boolean {
    return this.titleOpen;
  }

  private buildTitleShell(mode: TitleMode): void {
    const inGame = this.inGame;
    const profile = this.profile!;
    const kicker = mode === 'codex' ? 'Codex Sanguinis' : inGame ? 'Battle Paused · Command Tent' : 'A Gothic Tower Defense';
    this.titleLayer.classList.remove('hidden');
    this.titleLayer.setAttribute('aria-hidden', 'false');
    this.titleLayer.classList.toggle('in-game', inGame);
    this.titleLayer.innerHTML = `
      <div class="title-screen ts-${this.activeTab}${inGame ? ' in-game' : ''}">
        <div class="title-bg-vignette" aria-hidden="true"></div>
        <header class="title-head">
          <div class="title-brand">
            <div class="title-kicker">${kicker}</div>
            <h1 class="game-title">
              <span class="title-blood">Crimson</span> <span class="title-hearth">Hearth</span>
              <span class="title-edition">Studio Edition</span>
            </h1>
          </div>
          <div class="title-head-right">
            <div class="essence-pill" id="title-essence-pill" title="Essence — earned from every run. Spend it in the Codex Sanguinis.">
              <span class="ep-ico">${icon('essence')}</span>
              <span class="ep-text"><span class="ep-label">Essence</span><b id="title-essence-value">${profile.essence}</b></span>
            </div>
            ${
              inGame
                ? `<button class="btn-resume" type="button" data-resume="1" title="Resume Battle (Esc)">${icon('play')}<span>Resume Battle</span><kbd>Esc</kbd></button>`
                : ''
            }
          </div>
        </header>
        <nav class="title-tabs" role="tablist" aria-label="Title sections">
          <button class="tt-tab" type="button" role="tab" id="tt-tab-play" data-tab="play" aria-controls="title-body">${icon('swords')}<span>Play / Maps</span></button>
          <button class="tt-tab" type="button" role="tab" id="tt-tab-codex" data-tab="codex" aria-controls="title-body">${icon('tree')}<span>Codex Sanguinis</span><span class="tt-badge hidden-cta" data-codex-badge>0</span></button>
          <button class="tt-tab" type="button" role="tab" id="tt-tab-settings" data-tab="settings" aria-controls="title-body">${icon('settings')}<span>Settings</span></button>
        </nav>
        <div id="title-body" class="title-body" role="tabpanel"></div>
        <footer class="title-footer">
          <span class="tf-keys"><kbd>WASD</kbd> Pan · <kbd>Wheel</kbd> Zoom · <kbd>Space</kbd> Pause · <kbd>F</kbd> Speed · <kbd>N</kbd> Wave · <kbd>1</kbd>–<kbd>4</kbd> Spells · <kbd>M</kbd> Mute</span>
          <span class="tf-note">Pure-code gothic diorama · no external assets</span>
        </footer>
      </div>
    `;
    this.body = this.titleLayer.querySelector<HTMLElement>('#title-body');
    this.essenceValue = this.titleLayer.querySelector<HTMLElement>('#title-essence-value');
    this.essencePill = this.titleLayer.querySelector<HTMLElement>('#title-essence-pill');
    this.codexBadge = this.titleLayer.querySelector<HTMLElement>('[data-codex-badge]');
  }

  private updateTabsUi(): void {
    const tabs = this.titleLayer.querySelectorAll<HTMLButtonElement>('[role="tab"][data-tab]');
    tabs.forEach((btn) => {
      const on = btn.dataset.tab === this.activeTab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
    });
    if (this.body) this.body.setAttribute('aria-labelledby', `tt-tab-${this.activeTab}`);
  }

  private updateHeaderCounters(pulse: boolean): void {
    const p = this.profile;
    if (!p) return;
    if (this.essenceValue) this.essenceValue.textContent = String(p.essence);
    let affordable = 0;
    for (const n of SKILL_NODES) {
      if (skillBlockReason(p.skills, p.essence, n.id) === '') affordable++;
    }
    if (this.codexBadge) {
      this.codexBadge.textContent = String(affordable);
      this.codexBadge.classList.toggle('hidden-cta', affordable === 0);
      this.codexBadge.title = affordable > 0 ? `${affordable} Codex ${affordable === 1 ? 'skill' : 'skills'} ready to learn` : '';
    }
    if (pulse && this.essencePill) {
      this.essencePill.classList.remove('pulse');
      void this.essencePill.offsetWidth;
      this.essencePill.classList.add('pulse');
    }
  }

  private setTab(tab: TitleTab): void {
    if (!this.titleOpen || !this.profile) return;
    if (this.activeTab === tab) return;
    this.destroySkillView();
    window.clearTimeout(this.disarmTimer);
    this.activeTab = tab;
    this.resetArmed = false;
    const screen = this.titleLayer.querySelector<HTMLElement>('.title-screen');
    if (screen) {
      screen.classList.remove('ts-play', 'ts-codex', 'ts-settings');
      screen.classList.add(`ts-${tab}`);
    }
    this.updateTabsUi();
    this.buildActiveTab();
    this.updateHeaderCounters(false);
  }

  private buildActiveTab(): void {
    const profile = this.profile;
    const body = this.body;
    if (!body || !profile) return;
    this.destroySkillView();
    body.className = `title-body tab-${this.activeTab}`;
    if (this.activeTab === 'play') {
      body.innerHTML = this.playHtml(profile);
      this.updateDifficultyUi();
    } else if (this.activeTab === 'codex') {
      body.innerHTML = `<div id="codex-root" class="codex-root"></div>`;
      const host = body.querySelector<HTMLElement>('#codex-root');
      if (host) {
        this.skillView = new SkillTreeView(host, {
          onChange: () => this.updateHeaderCounters(true),
          onClose: () => this.setTab('play'),
        });
        this.skillView.render(profile);
      }
    } else {
      body.innerHTML = this.settingsHtml(profile);
    }
    body.scrollTop = 0;
  }

  private destroySkillView(): void {
    if (this.skillView) {
      this.skillView.destroy();
      this.skillView = null;
    }
  }

  /* ================================================================ */
  /* Play / Maps tab                                                  */
  /* ================================================================ */

  private playHtml(profile: Profile): string {
    const cards = DIFFICULTY_ORDER.map((id) => this.diffCardHtml(id)).join('');
    const maps = MAP_ORDER.map((id, i) => this.mapCardHtml(id, i, profile)).join('');
    const abandon = this.inGame
      ? `<div class="abandon-note">${icon('info')}<span>You are in an active battle — starting a map abandons your current battle. Press <kbd>Esc</kbd> or <b>Resume Battle</b> to return.</span></div>`
      : '';
    return `
      ${abandon}
      <section class="diff-section" aria-label="Difficulty">
        <div class="sec-head">
          <h2 class="sec-title">${icon('flame')}<span>Difficulty</span></h2>
          <span class="sec-sub">The night's cruelty is repaid in Essence.</span>
          <span class="diff-current" data-diff-current></span>
          <button class="btn-link" type="button" data-toggle-custom aria-expanded="${this.showCustom ? 'true' : 'false'}">${icon('sliders')}<span data-toggle-custom-label>Custom sliders</span></button>
        </div>
        <div class="diff-cards" role="group" aria-label="Difficulty selection">${cards}</div>
        ${this.customPanelHtml()}
      </section>
      <section class="maps-section" aria-label="Battlefields">
        <div class="sec-head">
          <h2 class="sec-title">${icon('map')}<span>Battlefields</span></h2>
          <span class="sec-sub">Five crusades. Choose where to make your stand.</span>
          <span class="sec-note">${this.inGame ? 'Select a map to abandon this battle and restart on it.' : 'Later battlefields unlock as you conquer earlier ones.'}</span>
        </div>
        <div class="map-grid">${maps}</div>
      </section>
    `;
  }

  private diffCardHtml(id: DifficultyId): string {
    const selected = this.selectedDifficulty === id;
    if (id === 'custom') {
      const mul = rewardMultiplierForSliders(this.customSliders);
      return `
        <button class="diff-card diff-custom${selected ? ' selected' : ''}" type="button" data-diff="custom" aria-pressed="${selected ? 'true' : 'false'}" style="--acc:${CUSTOM_ACCENT}" title="Custom Night — tune nine sliders to forge your own difficulty and reward multiplier.">
          <span class="dc-top"><span class="dc-name">Custom Night</span><span class="dc-reward" data-custom-reward>${rewardShort(mul)}</span></span>
          <span class="dc-tagline">Forge your own night of horror</span>
          <span class="dc-chips">${difficultyChips(this.customSliders).map((c) => `<span class="dc-chip">${c}</span>`).join('')}</span>
          <span class="dc-foot">${icon('sliders')}<span>Tune 9 sliders below — reward scales live</span></span>
        </button>`;
    }
    const p = DIFFICULTY_PRESETS[id];
    if (!p) return '';
    const initial = p.name.charAt(0);
    return `
      <button class="diff-card${selected ? ' selected' : ''}" type="button" data-diff="${p.id}" aria-pressed="${selected ? 'true' : 'false'}" style="--acc:${p.accent}" title="${escapeHtml(p.description)}">
        <span class="dc-top"><span class="dc-name"><span class="dc-crest">${initial}</span>${p.name}</span><span class="dc-reward">${rewardShort(p.rewardMul)}</span></span>
        <span class="dc-tagline">${escapeHtml(p.tagline)}</span>
        <span class="dc-chips">${difficultyChips(p.sliders).map((c) => `<span class="dc-chip">${c}</span>`).join('')}</span>
        <span class="dc-foot">${icon('flame')}<span>${escapeHtml(p.description)}</span></span>
      </button>`;
  }

  private customPanelHtml(): string {
    const s = this.customSliders;
    const rows = SLIDER_ORDER.map((key) => {
      const b = SLIDER_BOUNDS[key];
      const v = s[key];
      return `
        <div class="slider-row" style="--fill:${sliderFill(key, v).toFixed(1)}%">
          <div class="sr-top"><span class="sr-label">${b.label}</span><output class="sr-val" data-val="${key}">${sliderDisplay(key, v)}</output></div>
          <input class="sr-range" type="range" data-slider="${key}" min="${b.min}" max="${b.max}" step="${b.step}" value="${v}" aria-label="${b.label}" />
          <div class="sr-ends"><span>${b.low}</span><span>${b.high}</span></div>
        </div>`;
    }).join('');
    const mul = rewardMultiplierForSliders(s);
    return `
      <div class="custom-panel panel chamfer${this.showCustom ? '' : ' hidden'}" id="custom-panel">
        <div class="cp-head">
          <div class="cp-title-wrap">
            <span class="cp-title">${icon('sliders')}<span>Custom Night</span></span>
            <span class="cp-sub">Turn nine dials to forge a night of your own. The reward multiplier is computed live from the dials.</span>
          </div>
          <div class="cp-reward" title="Essence reward multiplier for these dials">
            <span class="cp-reward-label">Reward Multiplier</span>
            <b class="cp-reward-mul" id="cp-reward-mul">×${mul.toFixed(2)}</b>
            <span class="cp-reward-pct" id="cp-reward-pct">${rewardPctText(mul)}</span>
          </div>
        </div>
        <div class="cp-grid">${rows}</div>
        <div class="cp-foot">
          <span class="cp-hint">${icon('info')}<span>Custom nights award Essence through the same formula as presets — crueller dials pay more.</span></span>
          <button class="btn-ghost" type="button" data-reset-sliders>${icon('reset')}<span>Reset to Standard</span></button>
        </div>
      </div>`;
  }

  private mapCardHtml(id: MapId, index: number, profile: Profile): string {
    const map = MAPS[id];
    if (!map) return '';
    const indexLabel = `Battlefield ${String(index + 1).padStart(2, '0')}`;
    const unlocked = isMapUnlocked(profile, id);
    const rec = profile.records[id];
    const accent = map.accent || '#c9a24d';
    const totalWaves = waveCountForMap(id);

    if (!unlocked) {
      const lanes = map.paths.length;
      return `
        <article class="map-card locked" data-locked-map="${id}" aria-disabled="true" style="--map-acc:${accent}">
          <div class="mc-top">
            <span class="mc-index">${indexLabel}</span>
            <span class="mc-lock-tag">${icon('lock')}<span>Locked</span></span>
          </div>
          <div class="mc-locked-title">
            <span class="mc-locked-ico">${icon('lock')}</span>
            <h3 class="mc-name">${escapeHtml(map.name)}</h3>
          </div>
          <p class="mc-locked-hint">${escapeHtml(mapUnlockHint(id) || 'Conquer earlier battlefields to unlock.')}</p>
          <div class="mc-locked-foot">${icon('map')}<span>${map.towerPlots.length} plots · ${lanes} ${lanes === 1 ? 'lane' : 'lanes'} · ${totalWaves} waves · ${escapeHtml(map.difficulty)}</span></div>
        </article>`;
    }

    const cleared = !!rec?.cleared;
    const current = profile.selectedMapId === id;
    const diffClass = String(map.difficulty || 'normal')
      .toLowerCase()
      .replace(/[^a-z]+/g, '-');
    const lanes = map.paths.length;
    const themeLabel = THEME_LABEL[map.theme] ?? map.theme ?? 'Gothic';
    const weatherLabel = WEATHER_LABEL[map.weather] ?? map.weather ?? '';
    const features = mapFeatures(map)
      .map((f) => `<li>${escapeHtml(f)}</li>`)
      .join('');

    const hasRecord = !!rec && rec.runs > 0;
    const recordHtml = hasRecord
      ? `<div class="mc-record">
           <div class="mc-best">
             <span class="mc-best-item" title="Best wave reached on this battlefield (${totalWaves}-wave campaign)"><em>Best Wave</em><b>${Math.min(totalWaves, rec!.bestWave)} / ${totalWaves}</b></span>
             <span class="mc-best-item" title="Highest Gate HP held at victory"><em>Best Gate</em><b>${rec!.bestGateHp > 0 ? rec!.bestGateHp : '—'}</b></span>
             <span class="mc-best-item" title="Most Essence earned in a single run"><em>Best Essence</em><b>${rec!.bestEssence}</b></span>
             <span class="mc-best-item" title="Fastest victory"><em>Fastest</em><b>${rec!.fastestVictorySeconds !== null ? formatDuration(rec!.fastestVictorySeconds) : '—'}</b></span>
           </div>
         </div>`
      : `<div class="mc-record mc-unplayed">${icon('info')}<span>No campaigns recorded yet — be the first vampire to hold this gate.</span></div>`;

    const pips = DIFFICULTY_ORDER.map((d) => {
      const on = !!rec?.clearedDifficulties.includes(d);
      const nm = presetName(d);
      return `<span class="mc-pip${on ? ' on' : ''}" style="--pip:${presetAccent(d)}" title="${on ? `Cleared on ${escapeHtml(nm)}` : `Not yet cleared on ${escapeHtml(nm)}`}"></span>`;
    }).join('');

    return `
      <article class="map-card${cleared ? ' cleared' : ''}${current ? ' current' : ''}" data-map="${id}" tabindex="0" role="button" aria-label="Play ${escapeHtml(map.name)}${cleared ? ' — cleared' : ''}" style="--map-acc:${accent}">
        <div class="mc-top">
          <span class="mc-index">${indexLabel}${current ? `<span class="mc-current-tag">${icon('star')} Last Played</span>` : ''}</span>
          <span class="mc-diff diff-${diffClass}">${escapeHtml(map.difficulty)}</span>
        </div>
        <h3 class="mc-name">${escapeHtml(map.name)}</h3>
        <p class="mc-sub">${escapeHtml(map.subtitle)}</p>
        <div class="mc-meta">
          <span>${icon('spire')} ${map.towerPlots.length} tower plots</span>
          <span>${icon('map')} ${lanes} ${lanes === 1 ? 'lane' : 'lanes'}</span>
          <span class="mc-waves" title="${totalWaves} waves must be survived to conquer ${escapeHtml(map.name)}">${icon('flame')} ${totalWaves} waves</span>
          <span title="${escapeHtml(themeLabel)} theme · Weather: ${escapeHtml(weatherLabel)}">${icon('tree')} ${escapeHtml(themeLabel)}</span>
        </div>
        <ul class="mc-features">${features}</ul>
        ${recordHtml}
        <div class="mc-foot">
          <span class="mc-clear-badge${cleared ? ' on' : ''}">${cleared ? `${icon('check')}<span>Cleared</span>` : '<span>Not yet cleared</span>'}</span>
          <span class="mc-pips" title="Difficulty pips: Story · Nightfall · Veteran · Nightmare · Custom">${pips}</span>
          <span class="mc-play">${icon('swords')}<span>${this.inGame ? 'Play This Map' : 'Begin Defense'}</span>${icon('arrow_right')}</span>
        </div>
      </article>`;
  }

  /* ================================================================ */
  /* Difficulty interaction                                           */
  /* ================================================================ */

  private selectDifficulty(id: DifficultyId): void {
    if (!DIFFICULTY_ORDER.includes(id)) return;
    this.selectedDifficulty = id;
    // Choosing a preset collapses the custom slider panel; Custom Night opens it.
    this.showCustom = id === 'custom';
    if (this.profile) this.profile.difficultyId = id;
    this.updateDifficultyUi();
    let sliders: DifficultySliders;
    if (id === 'custom') sliders = { ...this.customSliders };
    else sliders = { ...(DIFFICULTY_PRESETS[id]?.sliders ?? STANDARD_SLIDERS) };
    this.cb.onDifficultyChange?.(id, sliders);
  }

  private currentRewardMul(): number {
    if (this.selectedDifficulty === 'custom') return rewardMultiplierForSliders(this.customSliders);
    return DIFFICULTY_PRESETS[this.selectedDifficulty]?.rewardMul ?? 1;
  }

  /** Highlight the selected difficulty card, reward readouts and custom panel visibility. */
  private updateDifficultyUi(): void {
    const body = this.body;
    if (!body || this.activeTab !== 'play') return;

    const selected = this.selectedDifficulty;
    body.querySelectorAll<HTMLElement>('[data-diff]').forEach((card) => {
      const on = card.dataset.diff === selected;
      card.classList.toggle('selected', on);
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    // Selected difficulty readout
    const cur = body.querySelector<HTMLElement>('[data-diff-current]');
    if (cur) {
      const accent = presetAccent(selected);
      cur.style.setProperty('--acc', accent);
      cur.innerHTML = `<span class="dcs-label">Selected</span><b>${escapeHtml(presetName(selected))}</b><span class="dcs-dot">·</span><span class="dcs-reward">${rewardShort(this.currentRewardMul())}</span>`;
    }

    // Custom panel visibility + toggle button
    const panel = body.querySelector<HTMLElement>('#custom-panel');
    if (panel) {
      panel.classList.toggle('hidden', !this.showCustom);
      panel.classList.toggle('is-active', selected === 'custom');
    }
    const toggle = body.querySelector<HTMLButtonElement>('[data-toggle-custom]');
    if (toggle) {
      toggle.setAttribute('aria-expanded', this.showCustom ? 'true' : 'false');
      toggle.classList.toggle('on', this.showCustom);
      const label = toggle.querySelector<HTMLElement>('[data-toggle-custom-label]');
      if (label) label.textContent = this.showCustom ? 'Hide custom sliders' : 'Custom sliders';
    }

    this.updateCustomRewardUi();
  }

  private updateCustomRewardUi(): void {
    const body = this.body;
    if (!body) return;
    const mul = rewardMultiplierForSliders(this.customSliders);
    const cardReward = body.querySelector<HTMLElement>('[data-custom-reward]');
    if (cardReward) cardReward.textContent = rewardShort(mul);
    const mulEl = body.querySelector<HTMLElement>('#cp-reward-mul');
    if (mulEl) mulEl.textContent = `×${mul.toFixed(2)}`;
    const pctEl = body.querySelector<HTMLElement>('#cp-reward-pct');
    if (pctEl) pctEl.textContent = rewardPctText(mul);
  }

  private onSliderInput(input: HTMLInputElement): void {
    const key = input.dataset.slider as SliderKey;
    if (!SLIDER_ORDER.includes(key)) return;
    const b = SLIDER_BOUNDS[key];
    const raw = Number(input.value);
    if (!Number.isFinite(raw)) return;
    const v = roundSlider(key, Math.min(b.max, Math.max(b.min, raw)));
    this.customSliders[key] = v;
    const row = input.closest<HTMLElement>('.slider-row');
    if (row) row.style.setProperty('--fill', `${sliderFill(key, v).toFixed(1)}%`);
    const out = row?.querySelector<HTMLElement>('.sr-val');
    if (out) out.textContent = sliderDisplay(key, v);

    // Touching a custom dial switches the active night to Custom Night.
    this.selectedDifficulty = 'custom';
    this.showCustom = true;
    if (this.profile) this.profile.difficultyId = 'custom';
    this.updateDifficultyUi();
    this.cb.onDifficultyChange?.('custom', { ...this.customSliders });
  }

  private resetSliders(): void {
    this.customSliders = { ...STANDARD_SLIDERS };
    const panel = this.body?.querySelector<HTMLElement>('#custom-panel');
    if (panel) {
      for (const key of SLIDER_ORDER) {
        const v = this.customSliders[key];
        const range = panel.querySelector<HTMLInputElement>(`[data-slider="${key}"]`);
        if (range) range.value = String(v);
        const row = range?.closest<HTMLElement>('.slider-row') ?? null;
        if (row) row.style.setProperty('--fill', `${sliderFill(key, v).toFixed(1)}%`);
        const out = panel.querySelector<HTMLElement>(`[data-val="${key}"]`);
        if (out) out.textContent = sliderDisplay(key, v);
      }
    }
    this.selectedDifficulty = 'custom';
    this.showCustom = true;
    if (this.profile) this.profile.difficultyId = 'custom';
    this.updateDifficultyUi();
    this.cb.onDifficultyChange?.('custom', { ...this.customSliders });
  }

  /* ================================================================ */
  /* Settings tab                                                     */
  /* ================================================================ */

  private settingsHtml(profile: Profile): string {
    const s = profile.settings;
    const pct = (v: number): string => `${Math.round(clamp01(v) * 100)}%`;
    const toggle = (key: ToggleKey, title: string, sub: string): string => `
      <label class="sp-toggle-row">
        <span class="sp-row-text"><b>${title}</b><small>${sub}</small></span>
        <input class="sp-switch" type="checkbox" data-setting-toggle="${key}" ${s[key] ? 'checked' : ''} aria-label="${title}" />
        <span class="sp-switch-ui" aria-hidden="true"></span>
      </label>`;
    return `
      <section class="settings-wrap" aria-label="Settings">
        <div class="settings-panel panel chamfer">
          <div class="sp-head">
            <span class="sp-ico">${icon('settings')}</span>
            <div>
              <h2 class="sp-title">Settings</h2>
              <p class="sp-sub">Audio and battlefield comfort. Every change is saved to your profile immediately.</p>
            </div>
          </div>

          <div class="sp-group">
            <div class="sp-group-title">${icon('music')}<span>Audio</span></div>
            <div class="sp-row sp-slider-row" style="--fill:${(clamp01(s.sfxVolume) * 100).toFixed(1)}%">
              <span class="sp-ico-sm">${icon('sound')}</span>
              <span class="sp-row-text"><b>SFX Volume</b><small>Builds, spells, gate impacts and battle cries</small></span>
              <input class="sr-range" type="range" data-setting-range="sfxVolume" min="0" max="1" step="0.05" value="${clamp01(s.sfxVolume)}" aria-label="SFX volume" />
              <output class="sp-val" data-set-val="sfxVolume">${pct(s.sfxVolume)}</output>
            </div>
            <div class="sp-row sp-slider-row" style="--fill:${(clamp01(s.musicVolume) * 100).toFixed(1)}%">
              <span class="sp-ico-sm">${icon('music')}</span>
              <span class="sp-row-text"><b>Music Volume</b><small>Adaptive score that swells with the waves</small></span>
              <input class="sr-range" type="range" data-setting-range="musicVolume" min="0" max="1" step="0.05" value="${clamp01(s.musicVolume)}" aria-label="Music volume" />
              <output class="sp-val" data-set-val="musicVolume">${pct(s.musicVolume)}</output>
            </div>
          </div>

          <div class="sp-group">
            <div class="sp-group-title">${icon('sliders')}<span>Battlefield</span></div>
            ${toggle('shake', 'Screen Shake', 'Camera shake on impacts, spells and boss blows')}
            ${toggle('damageNumbers', 'Damage Numbers', 'Floating combat numbers over struck enemies')}
            ${toggle('showRangeOnSelect', 'Range Preview', 'Show the range ring when inspecting a tower')}
          </div>

          <div class="sp-danger">
            <div class="sp-danger-text">
              <b>${icon('reset')}<span>Reset Profile</span></b>
              <small>Erases all Essence, Codex Sanguinis skills, map records and settings. This cannot be undone.</small>
            </div>
            <button class="btn-danger${this.resetArmed ? ' armed' : ''}" type="button" data-reset-profile>${this.resetArmed ? 'Click again to confirm' : 'Reset Profile'}</button>
          </div>
        </div>
      </section>`;
  }

  private onSettingRange(input: HTMLInputElement): void {
    const key = input.dataset.settingRange as VolumeKey;
    if (key !== 'sfxVolume' && key !== 'musicVolume') return;
    const raw = Number(input.value);
    if (!Number.isFinite(raw)) return;
    const v = clamp01(raw);
    const row = input.closest<HTMLElement>('.sp-slider-row');
    if (row) row.style.setProperty('--fill', `${(v * 100).toFixed(1)}%`);
    const out = row?.querySelector<HTMLElement>('.sp-val');
    if (out) out.textContent = `${Math.round(v * 100)}%`;
    if (this.profile) this.profile.settings[key] = v;
    const patch: Partial<GameSettings> = {};
    patch[key] = v;
    this.cb.onSettingsChange?.(patch);
  }

  private onSettingToggle(input: HTMLInputElement): void {
    const key = input.dataset.settingToggle as ToggleKey;
    if (key !== 'shake' && key !== 'damageNumbers' && key !== 'showRangeOnSelect') return;
    const value = !!input.checked;
    if (this.profile) this.profile.settings[key] = value;
    const patch: Partial<GameSettings> = {};
    patch[key] = value;
    this.cb.onSettingsChange?.(patch);
  }

  private onResetProfileClick(): void {
    if (!this.resetArmed) {
      this.resetArmed = true;
      window.clearTimeout(this.disarmTimer);
      this.disarmTimer = window.setTimeout(() => {
        this.resetArmed = false;
        this.syncResetButton();
      }, 3500);
      this.syncResetButton();
      return;
    }
    this.resetArmed = false;
    window.clearTimeout(this.disarmTimer);
    this.cb.onResetProfile?.();
    // main usually resets the shared profile & re-renders; refresh defensively if still open.
    if (this.titleOpen && this.activeTab === 'settings' && this.body?.isConnected) {
      this.buildActiveTab();
      this.updateHeaderCounters(false);
    }
  }

  private syncResetButton(): void {
    const btn = this.body?.querySelector<HTMLButtonElement>('[data-reset-profile]');
    if (!btn) return;
    btn.classList.toggle('armed', this.resetArmed);
    btn.textContent = this.resetArmed ? 'Click again to confirm' : 'Reset Profile';
  }

  /* ================================================================ */
  /* Victory / Defeat summary                                         */
  /* ================================================================ */

  showEnd(
    result: 'victory' | 'defeat',
    map: MapDefinition,
    stats: MatchStats,
    gateHp: number,
    gateMaxHp: number,
    extra?: { profile: Profile; essenceEarned: number; difficultyName: string; difficultyAccent: string },
  ): void {
    this.endOpen = true;
    this.cancelCountUp();
    this.endLayer.classList.remove('hidden');
    this.endLayer.setAttribute('aria-hidden', 'false');
    const victory = result === 'victory';
    const safeMax = Math.max(1, Math.round(gateMaxHp));
    const safeHp = Math.max(0, Math.min(safeMax, Math.round(gateHp)));
    // Per-map campaign length (Lantern Hollow 10 … Drowned Abbey 20).
    const totalWaves = waveCountForMap(map.id);
    const clearedWaves = Math.max(0, Math.min(totalWaves, Math.round(stats.wavesCleared)));

    const stat = (iconName: string, label: string, value: string, cls = ''): string =>
      `<div class="end-stat${cls ? ` ${cls}` : ''}"><span class="es-ico">${icon(iconName)}</span><div class="es-text"><span class="es-label">${label}</span><span class="es-value">${value}</span></div></div>`;

    const nextId = this.findNextMap(map.id, victory, extra?.profile);
    this.endNextMap = nextId;
    const nextMap = nextId ? MAPS[nextId] : null;

    const diffName = extra?.difficultyName ?? '';
    const diffAccent = extra?.difficultyAccent ?? '#FFD166';
    const diffBadge = diffName
      ? `<span class="end-diff" style="--acc:${diffAccent}"><span class="end-diff-dot"></span>${escapeHtml(diffName)}</span>`
      : '';
    const essenceHtml = extra
      ? `
        <div class="end-essence" style="--acc:${diffAccent}">
          <div class="ee-ico">${icon('essence')}</div>
          <div class="ee-main">
            <div class="ee-label">Essence Earned</div>
            <div class="ee-num" data-essence-num>+${Math.max(0, Math.round(extra.essenceEarned))}</div>
          </div>
          <div class="ee-side">
            <span class="ee-balance">Codex Balance <b>${extra.profile.essence}</b></span>
            <span class="ee-note">Spend in the Codex Sanguinis</span>
          </div>
        </div>`
      : '';

    this.endLayer.innerHTML = `
      <div class="end-backdrop"></div>
      <div class="end-card panel ${victory ? 'end-victory' : 'end-defeat'}" role="dialog" aria-modal="true" aria-label="${victory ? 'Victory' : 'Defeat'}">
        <div class="end-crest">${icon(victory ? 'trophy' : 'skull')}</div>
        <div class="end-kicker">${escapeHtml(map.name)}</div>
        <h2 class="end-title">${victory ? 'Victory' : 'The Gate Has Fallen'}</h2>
        <div class="end-badges">
          ${diffBadge}
          <span class="end-badge-sub">${icon(victory ? 'crown' : 'flame')}<span>${victory ? 'Crusade Broken' : `Wave ${clearedWaves} of ${totalWaves}`}</span></span>
        </div>
        <p class="end-flavor">${
          victory
            ? 'The crusade breaks against your crimson walls. Lanterns still burn, the village is safe, and the night belongs to you.'
            : 'The lanterns gutter and the human banners pour through the broken gate. The night is long — rise again, and the Codex remembers.'
        }</p>
        ${essenceHtml}
        <div class="end-stats">
          ${stat('swords', 'Waves Cleared', `${clearedWaves} / ${totalWaves}`, 'es-primary')}
          ${stat('skull', 'Humans Slain', `${Math.round(stats.kills)}`)}
          ${stat('star', 'Elites Slain', `${Math.round(stats.elitesKilled)}`)}
          ${stat('crown', 'Bosses Slain', `${Math.round(stats.bossesKilled)}`)}
          ${stat('execute', 'Executions', `${Math.round(stats.executions)}`)}
          ${stat('blood', 'Blood Earned', `${Math.round(stats.bloodEarned)}`)}
          ${stat('shield', 'Gate Integrity', `${safeHp} / ${safeMax}`)}
          ${stat('clock', 'Battle Time', formatDuration(stats.timePlayed))}
        </div>
        <div class="end-actions">
          <button class="btn-end btn-end-primary" type="button" data-action="play-again">${icon('restart')}<span>Play Again</span></button>
          <button class="btn-end btn-end-secondary" type="button" data-action="end-maps">${icon('map')}<span>Map Select</span></button>
          <button class="btn-end btn-end-codex" type="button" data-action="open-codex" title="Spend your Essence in the Codex Sanguinis">${icon('tree')}<span>Open Codex</span></button>
          ${
            victory && nextId && nextMap
              ? `<button class="btn-end btn-end-next" type="button" data-action="next-map" title="Advance to ${escapeHtml(nextMap.name)}">${icon('arrow_right')}<span>Next Map: ${escapeHtml(nextMap.name)}</span></button>`
              : ''
          }
        </div>
      </div>
    `;

    if (extra) this.startEssenceCountUp(Math.max(0, Math.round(extra.essenceEarned)));
  }

  hideEnd(): void {
    this.cancelCountUp();
    this.endOpen = false;
    this.endNextMap = null;
    this.endLayer.classList.add('hidden');
    this.endLayer.setAttribute('aria-hidden', 'true');
    this.endLayer.innerHTML = '';
  }

  isEndOpen(): boolean {
    return this.endOpen;
  }

  private findNextMap(mapId: MapId, victory: boolean, profile?: Profile): MapId | null {
    if (!victory) return null;
    const idx = MAP_ORDER.indexOf(mapId);
    if (idx < 0 || idx >= MAP_ORDER.length - 1) return null;
    const nextId = MAP_ORDER[idx + 1];
    if (!nextId || !MAPS[nextId]) return null;
    if (profile && !isMapUnlocked(profile, nextId)) return null;
    return nextId;
  }

  private startEssenceCountUp(total: number): void {
    const el = this.endLayer.querySelector<HTMLElement>('[data-essence-num]');
    if (!el) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || total <= 0) {
      el.textContent = `+${total}`;
      el.classList.add('counted');
      return;
    }
    const dur = Math.min(1300, 550 + total * 3);
    const t0 = performance.now();
    el.textContent = '+0';
    const step = (): void => {
      if (!this.endOpen) {
        this.countUpTimer = 0;
        return;
      }
      const k = Math.min(1, Math.max(0, (performance.now() - t0) / dur));
      const eased = 1 - Math.pow(1 - k, 3);
      const val = k >= 1 ? total : Math.round(total * eased);
      el.textContent = `+${val}`;
      if (k < 1) {
        this.countUpTimer = window.setTimeout(step, 16);
      } else {
        this.countUpTimer = 0;
        el.classList.remove('counted');
        void el.offsetWidth;
        el.classList.add('counted');
      }
    };
    this.countUpTimer = window.setTimeout(step, 16);
  }

  private cancelCountUp(): void {
    if (this.countUpTimer) {
      window.clearTimeout(this.countUpTimer);
      this.countUpTimer = 0;
    }
  }

  /* ================================================================ */
  /* Warcamp / Start Wave hover card                                  */
  /* ================================================================ */

  showWaveCard(waveNumber: number, anchor: HTMLElement | { x: number; y: number } | null): void {
    if (!anchor) {
      this.hideWaveCard();
      return;
    }
    // Clamp to the shared WAVES table length (per-map campaign length is handled by callers).
    const n = Math.max(1, Math.min(WAVE_COUNT, Math.floor(Number(waveNumber)) || 1));
    const key = String(n);
    if (key !== this.lastWaveCardKey) {
      this.lastWaveCardKey = key;
      const def = waveDef(n);
      const stage = warcampStageForWave(n);
      const total = waveTotalCount(n);

      // Boss / miniboss callouts are detected from the wave's actual composition (no hardcoded wave numbers).
      const comp = waveComposition(n);
      const bossGroups = comp.filter((c) => isBossEnemy(c.type));
      const miniGroups = comp.filter((c) => isMinibossEnemy(c.type));
      const bossCount = bossGroups.reduce((sum, c) => sum + c.count, 0);
      const bossNames = bossGroups.map((c) => `${ENEMIES[c.type].name}${c.count > 1 ? ` ×${c.count}` : ''}`).join(' + ');
      const miniNames = miniGroups.map((c) => `${ENEMIES[c.type].name}${c.count > 1 ? ` ×${c.count}` : ''}`).join(' + ');
      const apocalyptic = bossGroups.some((c) => ENEMIES[c.type].enrageThreshold !== undefined);
      let bossNote = '';
      if (bossCount > 0) {
        if (apocalyptic) {
          bossNote = `<div class="wc-boss-note wc-final-note">${icon('flame')}<span><b>Final Boss Wave:</b> ${escapeHtml(bossNames)} lead the final assault. The Seraph ignites into Daybreak at half health — silence its auras with Blood Mist and hold the gate until the last light dies.</span></div>`;
        } else {
          const many = bossCount > 1;
          bossNote = `<div class="wc-boss-note">${icon('skull')}<span><b>Boss Wave${many ? ` · ${bossCount} Bosses` : ''}:</b> ${escapeHtml(bossNames)} ${many ? 'command' : 'commands'} the assault. Silence auras with Blood Mist, and save Blood Moon and Crimson Swoop for the stand.</span></div>`;
        }
      }
      const miniMany = miniGroups.length > 1 || (miniGroups[0]?.count ?? 0) > 1;
      const miniNote = miniGroups.length
        ? `<div class="wc-miniboss-note">${icon('crusader')}<span><b>Miniboss${miniMany ? 'es' : ''}:</b> ${escapeHtml(miniNames)} ${miniMany ? 'rally nearby humans with heals and haste every few seconds — silence their rallies with Blood Mist and burn them down first.' : 'rallies nearby humans with heals and haste every few seconds — silence the rally with Blood Mist and burn him down first.'}</span></div>`
        : '';

      this.waveCard.innerHTML = `
        <div class="wc-head">
          <span class="wc-title">Wave ${n} · ${escapeHtml(def.title)}</span>
          <span class="wc-stage stage-${stage}">${escapeHtml(warcampStageName(stage))}</span>
        </div>
        <p class="wc-lesson">${escapeHtml(def.lesson)}</p>
        ${waveRosterHtml(n)}
        ${miniNote}
        ${bossNote}
        <div class="wc-foot">${total} humans muster outside the warcamp. Press <kbd>N</kbd> or click <b>Start Wave</b> to begin — early starts grant bonus Blood.</div>
      `;
    }
    this.waveCard.classList.remove('hidden');
    const W = window.innerWidth;
    const H = window.innerHeight;
    const cardW = this.waveCard.offsetWidth || 336;
    const cardH = this.waveCard.offsetHeight || 300;
    let x: number;
    let y: number;
    if (anchor instanceof HTMLElement) {
      const rect = anchor.getBoundingClientRect();
      x = rect.left + rect.width / 2 - cardW / 2;
      y = rect.bottom + 10;
    } else {
      x = anchor.x - cardW / 2;
      y = anchor.y + 18;
    }
    x = Math.max(12, Math.min(W - cardW - 12, x));
    y = Math.max(12, Math.min(H - cardH - 12, y));
    this.waveCard.style.left = `${Math.round(x)}px`;
    this.waveCard.style.top = `${Math.round(y)}px`;
  }

  hideWaveCard(): void {
    if (this.waveCard.classList.contains('hidden')) return;
    this.waveCard.classList.add('hidden');
    this.lastWaveCardKey = '';
  }

  /* ================================================================ */
  /* Delegated events                                                 */
  /* ================================================================ */

  private selectMap(mapId: MapId): void {
    if (!mapId || !MAPS[mapId]) return;
    this.cb.onSelectMap(mapId);
  }

  private onClick = (e: MouseEvent): void => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;

    // End-screen actions (end layer sits above the title layer)
    if (this.endOpen) {
      const act = t.closest<HTMLElement>('[data-action]');
      if (act) {
        const a = act.dataset.action;
        if (a === 'play-again') {
          e.stopPropagation();
          this.cb.onPlayAgain();
          return;
        }
        if (a === 'end-maps') {
          e.stopPropagation();
          this.cb.onEndMapSelect();
          return;
        }
        if (a === 'open-codex') {
          e.stopPropagation();
          this.cb.onOpenCodex?.();
          return;
        }
        if (a === 'next-map') {
          const id = this.endNextMap;
          if (id) {
            e.stopPropagation();
            this.cb.onNextMap?.(id);
          }
          return;
        }
      }
    }

    if (!this.titleOpen) return;

    if (t.closest('[data-resume]')) {
      e.stopPropagation();
      this.cb.onResume();
      return;
    }

    const tabBtn = t.closest<HTMLElement>('[data-tab]');
    if (tabBtn && tabBtn.dataset.tab) {
      this.setTab(tabBtn.dataset.tab as TitleTab);
      return;
    }

    // The hosted SkillTreeView owns clicks inside the codex root.
    if (t.closest('#codex-root')) return;

    const diffCard = t.closest<HTMLElement>('[data-diff]');
    if (diffCard && diffCard.dataset.diff) {
      this.selectDifficulty(diffCard.dataset.diff as DifficultyId);
      return;
    }

    if (t.closest('[data-toggle-custom]')) {
      this.showCustom = !this.showCustom;
      this.updateDifficultyUi();
      return;
    }

    if (t.closest('[data-reset-sliders]')) {
      this.resetSliders();
      return;
    }

    if (t.closest('[data-reset-profile]')) {
      this.onResetProfileClick();
      return;
    }

    const mapCard = t.closest<HTMLElement>('[data-map]');
    if (mapCard && !mapCard.classList.contains('locked') && mapCard.dataset.map) {
      this.selectMap(mapCard.dataset.map as MapId);
    }
  };

  private onInput = (e: Event): void => {
    if (!this.titleOpen) return;
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (t.dataset.slider) {
      this.onSliderInput(t);
      return;
    }
    if (t.dataset.settingRange) {
      this.onSettingRange(t);
    }
  };

  private onChange = (e: Event): void => {
    if (!this.titleOpen) return;
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (t.dataset.settingToggle) {
      this.onSettingToggle(t);
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.titleOpen) return;
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;

    // Roving arrow navigation between title tabs.
    const tab = t.closest<HTMLElement>('[role="tab"][data-tab]');
    if (tab && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      const idx = TAB_ORDER.indexOf(this.activeTab);
      const next = TAB_ORDER[(idx + (e.key === 'ArrowRight' ? 1 : TAB_ORDER.length - 1)) % TAB_ORDER.length];
      this.setTab(next);
      this.titleLayer.querySelector<HTMLElement>(`[role="tab"][data-tab="${next}"]`)?.focus();
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      const active = t.closest<HTMLElement>('[data-map]:not(.locked)');
      if (active && document.activeElement === active && active.dataset.map) {
        e.preventDefault();
        this.selectMap(active.dataset.map as MapId);
      }
    }
  };

  destroy(): void {
    this.destroySkillView();
    this.cancelCountUp();
    window.clearTimeout(this.disarmTimer);
    this.root.removeEventListener('click', this.onClick);
    this.root.removeEventListener('keydown', this.onKeyDown);
    this.root.removeEventListener('input', this.onInput);
    this.root.removeEventListener('change', this.onChange);
    this.root.innerHTML = '';
    this.titleOpen = false;
    this.endOpen = false;
    this.body = null;
    this.profile = null;
  }
}
