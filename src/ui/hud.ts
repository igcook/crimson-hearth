import { ENEMY_STATS, SPELL_DEFS, VILLAGE_DEFS, WARCAMP_STAGE_NAMES, WAVES } from '../data/balance';
import { getWavePreviewCounts } from '../sim/waveManager';
import type { EnemyType, GameState, SimSpeed, SpellId } from '../types';
import { getEnemyIcon, getSpellIcon, ICONS } from './icons';

export interface HUDCallbacks {
  onStartWave: () => void;
  onTogglePause: () => void;
  onToggleSpeed: () => void;
  onToggleMute: () => void;
  onOpenMapSelect: () => void;
  onRestart: () => void;
  onArmSpell: (id: SpellId) => void;
}

const SPELL_ORDER: { id: SpellId; shortTag: string }[] = [
  { id: 'blood_mist', shortTag: 'Slow 55% · Silence' },
  { id: 'crimson_swoop', shortTag: '110 AP · Execute' },
  { id: 'blood_eclipse', shortTag: '9 Meteors · AoE' },
  { id: 'coven_verdict', shortTag: 'Stun 2.2s · Shred' },
];

export class GameHUD {
  private root: HTMLElement;
  private topBar: HTMLElement;
  private spellBar: HTMLElement;
  private spellTip: HTMLElement;
  private hints: HTMLElement;
  private toast: HTMLElement;

  private bloodValEl!: HTMLElement;
  private gateValEl!: HTMLElement;
  private gateBarFillEl!: HTMLElement;
  private gateChipEl!: HTMLElement;
  private civicBuffStripEl!: HTMLElement;

  private waveTitleEl!: HTMLElement;
  private warcampBadgeEl!: HTMLElement;
  private diffHudEl!: HTMLElement;
  private waveSubEl!: HTMLElement;
  private waveProgressTrackEl!: HTMLElement;
  private waveProgressFillEl!: HTMLElement;
  private waveRosterRowEl!: HTMLElement;
  private startWaveBtn!: HTMLButtonElement;

  private bossBarEl!: HTMLElement;
  private bossNameEl!: HTMLElement;
  private bossArmorEl!: HTMLElement;
  private bossHpTextEl!: HTMLElement;
  private bossHpFillEl!: HTMLElement;

  private pauseBtn!: HTMLButtonElement;
  private speedBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private spellSlots: Record<
    SpellId,
    { el: HTMLElement; fill: HTMLElement; text: HTMLElement }
  >;

  private lastBlood = -1;
  private lastStartBtnHtml = '';
  private lastRosterHtml = '';
  private lastCivicHtml = '';
  private lastBossName = '';
  private toastTimer = 0;

  constructor(container: HTMLElement, callbacks: HUDCallbacks) {
    this.root = container;

    // Top Bar
    this.topBar = document.createElement('div');
    this.topBar.className = 'hud-top-bar';
    this.topBar.innerHTML = `
      <div class="hud-left-stack">
        <div class="hud-panel filigree-panel">
          <div class="stat-chip">
            ${ICONS.blood}
            <div>
              <div class="stat-label">Blood</div>
              <div class="stat-value blood tabular" data-role="blood">240</div>
            </div>
          </div>
          <div class="divider-v"></div>
          <div class="stat-chip" data-role="gate-chip">
            ${ICONS.gate}
            <div class="gate-bar-wrap">
              <div class="gate-label-row">
                <span class="stat-label">Village Gate</span>
                <span class="stat-value gate-num tabular" data-role="gate">25/25</span>
              </div>
              <div class="gate-bar-track">
                <div class="gate-bar-fill" data-role="gate-fill" style="width:100%"></div>
              </div>
            </div>
          </div>
        </div>
        <div class="civic-buff-strip" data-role="civic-strip" style="display:none;"></div>
      </div>

      <div class="wave-center-group">
        <div class="wave-card filigree-panel">
          <span class="filigree-corner tl"></span>
          <span class="filigree-corner tr"></span>
          <span class="filigree-corner bl"></span>
          <span class="filigree-corner br"></span>
          <div class="wave-card-row">
            <div class="wave-title gothic-title tabular" data-role="wave-title">Wave 1 / 10</div>
            <span class="warcamp-badge stage-1" data-role="warcamp-badge">Scouting Camp</span>
            <span class="diff-hud-pill tabular" data-role="diff-hud">1.0x</span>
          </div>
          <div class="wave-subtitle" data-role="wave-sub">First Probe — prepare your defenses, then launch.</div>
          <div class="wave-progress-track" data-role="wave-prog-track" style="display:none;">
            <div class="wave-progress-fill" data-role="wave-prog-fill" style="width:0%"></div>
          </div>
          <button class="start-wave-btn" data-role="start-wave" type="button"></button>
          <div class="wave-roster-row" data-role="wave-roster"></div>
        </div>

        <div class="boss-hp-banner" data-role="boss-banner" style="display:none;">
          <div class="boss-hp-head">
            <div class="boss-title-wrap">
              <span class="boss-crown-icon">${ICONS.crown}</span>
              <span class="boss-name gothic-title" data-role="boss-name">Grand Inquisitor</span>
              <span class="boss-armor-pill tabular" data-role="boss-armor">${ICONS.shield}<span>12</span></span>
            </div>
            <div class="boss-hp-text tabular" data-role="boss-hp-text">1650 / 1650</div>
          </div>
          <div class="boss-hp-track">
            <div class="boss-hp-fill" data-role="boss-hp-fill" style="width:100%"></div>
          </div>
        </div>
      </div>

      <div class="hud-panel hud-controls-panel filigree-panel">
        <button class="ctrl-btn" data-role="pause" title="Pause (Space)" aria-label="Pause">${ICONS.pause}</button>
        <button class="ctrl-btn speed-btn tabular" data-role="speed" title="Cycle Speed (F): 1x / 2x / 3x" aria-label="Game Speed">1x</button>
        <button class="ctrl-btn" data-role="mute" title="Mute Audio (M)" aria-label="Mute Audio">${ICONS.soundOn}</button>
        <div class="divider-v" style="height:22px;"></div>
        <button class="ctrl-btn" data-role="restart" title="Restart Map" aria-label="Restart Map">${ICONS.restart}</button>
        <button class="ctrl-btn" data-role="maps" title="Map Select" aria-label="Map Select">${ICONS.map}</button>
      </div>
    `;
    this.root.appendChild(this.topBar);

    this.bloodValEl = this.topBar.querySelector('[data-role="blood"]')!;
    this.gateValEl = this.topBar.querySelector('[data-role="gate"]')!;
    this.gateBarFillEl = this.topBar.querySelector('[data-role="gate-fill"]')!;
    this.gateChipEl = this.topBar.querySelector('[data-role="gate-chip"]')!;
    this.civicBuffStripEl = this.topBar.querySelector('[data-role="civic-strip"]')!;

    this.waveTitleEl = this.topBar.querySelector('[data-role="wave-title"]')!;
    this.warcampBadgeEl = this.topBar.querySelector('[data-role="warcamp-badge"]')!;
    this.diffHudEl = this.topBar.querySelector('[data-role="diff-hud"]')!;
    this.waveSubEl = this.topBar.querySelector('[data-role="wave-sub"]')!;
    this.waveProgressTrackEl = this.topBar.querySelector('[data-role="wave-prog-track"]')!;
    this.waveProgressFillEl = this.topBar.querySelector('[data-role="wave-prog-fill"]')!;
    this.waveRosterRowEl = this.topBar.querySelector('[data-role="wave-roster"]')!;
    this.startWaveBtn = this.topBar.querySelector('[data-role="start-wave"]')!;

    this.bossBarEl = this.topBar.querySelector('[data-role="boss-banner"]')!;
    this.bossNameEl = this.topBar.querySelector('[data-role="boss-name"]')!;
    this.bossArmorEl = this.topBar.querySelector('[data-role="boss-armor"]')!;
    this.bossHpTextEl = this.topBar.querySelector('[data-role="boss-hp-text"]')!;
    this.bossHpFillEl = this.topBar.querySelector('[data-role="boss-hp-fill"]')!;

    this.pauseBtn = this.topBar.querySelector('[data-role="pause"]')!;
    this.speedBtn = this.topBar.querySelector('[data-role="speed"]')!;
    this.muteBtn = this.topBar.querySelector('[data-role="mute"]')!;

    this.startWaveBtn.addEventListener('click', () => callbacks.onStartWave());
    this.pauseBtn.addEventListener('click', () => callbacks.onTogglePause());
    this.speedBtn.addEventListener('click', () => callbacks.onToggleSpeed());
    this.muteBtn.addEventListener('click', () => callbacks.onToggleMute());
    this.topBar.querySelector('[data-role="restart"]')!.addEventListener('click', () => callbacks.onRestart());
    this.topBar.querySelector('[data-role="maps"]')!.addEventListener('click', () => callbacks.onOpenMapSelect());

    // Bottom 4-Spell Medallion Bar
    this.spellBar = document.createElement('div');
    this.spellBar.className = 'hud-spell-bar';
    const buildSpellSlot = (id: SpellId, shortTag: string) => {
      const def = SPELL_DEFS[id];
      const el = document.createElement('div');
      el.className = `spell-slot ready spell-${id}`;
      el.title = `${def.name} [${def.hotkey}] — ${def.description}`;
      el.innerHTML = `
        <span class="spell-shimmer" aria-hidden="true"></span>
        <span class="spell-hotkey">${def.hotkey}</span>
        <div class="spell-icon-box">${getSpellIcon(id)}</div>
        <div class="spell-info">
          <span class="spell-name">${def.name}</span>
          <span class="spell-desc">${shortTag}</span>
        </div>
        <div class="spell-cd-fill" style="height:0%"></div>
        <div class="spell-cd-overlay tabular" style="display:none"></div>
      `;
      el.addEventListener('click', () => callbacks.onArmSpell(id));
      this.spellBar.appendChild(el);
      return {
        el,
        fill: el.querySelector('.spell-cd-fill') as HTMLElement,
        text: el.querySelector('.spell-cd-overlay') as HTMLElement,
      };
    };

    const slots = {} as Record<SpellId, { el: HTMLElement; fill: HTMLElement; text: HTMLElement }>;
    for (const s of SPELL_ORDER) {
      slots[s.id] = buildSpellSlot(s.id, s.shortTag);
    }
    this.spellSlots = slots;
    this.root.appendChild(this.spellBar);

    this.spellTip = document.createElement('div');
    this.spellTip.className = 'spell-tip';
    this.spellTip.style.display = 'none';
    this.root.appendChild(this.spellTip);

    // Bottom-Left Keycap Legend (compact so zero collision at 1280x720)
    this.hints = document.createElement('div');
    this.hints.className = 'hud-hints';
    this.hints.innerHTML = `
      <div class="hint-row">
        <span><span class="keycap">WASD</span>Pan</span>
        <span><span class="keycap">Wheel</span>Zoom</span>
        <span><span class="keycap">R</span>Center</span>
      </div>
      <div class="hint-row">
        <span><span class="keycap">Space</span>Pause</span>
        <span><span class="keycap">F</span>1x/2x/3x</span>
        <span><span class="keycap">M</span>Mute</span>
      </div>
      <div class="hint-row">
        <span><span class="keycap">1-4</span>Spells</span>
        <span><span class="keycap">N</span>Wave</span>
        <span><span class="keycap">RMB</span>Drag</span>
      </div>
    `;
    this.root.appendChild(this.hints);

    // Toast positioned cleanly above spell bar (never overlaps Wave Card or roster pills)
    this.toast = document.createElement('div');
    this.toast.className = 'hud-toast gothic-title';
    this.root.appendChild(this.toast);
  }

  public showToast(msg: string, duration = 2.6): void {
    this.toast.innerHTML = `<span class="toast-dot"></span><span>${msg}</span><span class="toast-dot"></span>`;
    this.toast.classList.remove('visible');
    void this.toast.offsetWidth;
    this.toast.classList.add('visible');
    this.toastTimer = duration;
  }

  private renderCivicBuffs(state: GameState): void {
    let towerDmg = 0;
    let spellPower = 0;
    let cdReduction = 0;
    let gateHeal = 0;
    let killBlood = 0;

    for (const b of state.villageBuildings) {
      if (b.level <= 0) continue;
      const def = VILLAGE_DEFS[b.type];
      if (!def) continue;
      const stats = b.level === 2 ? def.lv2 : def.lv1;
      if (stats.towerDamageBonus) towerDmg += stats.towerDamageBonus;
      if (stats.spellPowerBonus) spellPower += stats.spellPowerBonus;
      if (stats.spellCooldownReduction) cdReduction += stats.spellCooldownReduction;
      if (stats.gateHealPerWave) gateHeal += stats.gateHealPerWave;
      if (stats.killBloodBonus) killBlood += stats.killBloodBonus;
    }

    const pills: string[] = [];
    if (towerDmg > 0) {
      pills.push(`<span class="civic-buff-pill buff-dmg">+${Math.round(towerDmg * 100)}% DMG</span>`);
    }
    if (spellPower > 0) {
      pills.push(`<span class="civic-buff-pill buff-spell">+${Math.round(spellPower * 100)}% SPELL</span>`);
    }
    if (cdReduction > 0) {
      pills.push(`<span class="civic-buff-pill buff-cd">-${Math.round(cdReduction * 100)}% CD</span>`);
    }
    if (gateHeal > 0) {
      pills.push(`<span class="civic-buff-pill buff-heal">+${gateHeal} HP/W</span>`);
    }
    if (killBlood > 0) {
      pills.push(`<span class="civic-buff-pill buff-blood">+${Math.round(killBlood * 100)}% BLOOD</span>`);
    }

    const html = pills.join('');
    if (html === this.lastCivicHtml) return;
    this.lastCivicHtml = html;
    this.civicBuffStripEl.innerHTML = html;
    this.civicBuffStripEl.style.display = pills.length > 0 ? 'flex' : 'none';
  }

  private updateBossBar(state: GameState): void {
    let bossCount = 0;
    let totalHp = 0;
    let totalMax = 0;
    let minArmor = Infinity;

    for (const e of state.enemies) {
      if (e.isBoss && !e.dead && !e.reachedGate) {
        bossCount++;
        totalHp += Math.max(0, e.hp);
        totalMax += Math.max(1, e.maxHp);
        const effArmor = Math.max(0, Math.round(e.armor - (e.armorShredTimer > 0 ? e.armorShredAmount : 0)));
        if (effArmor < minArmor) minArmor = effArmor;
      }
    }

    if (bossCount === 0) {
      this.bossBarEl.style.display = 'none';
      return;
    }

    this.bossBarEl.style.display = 'flex';
    const baseName = ENEMY_STATS.inquisitor.name;
    const label = bossCount > 1 ? `${baseName} (${bossCount})` : baseName;
    if (label !== this.lastBossName) {
      this.lastBossName = label;
      this.bossNameEl.textContent = label;
    }
    const armorSpan = this.bossArmorEl.querySelector('span');
    if (armorSpan) armorSpan.textContent = `${minArmor === Infinity ? 0 : minArmor}`;

    const pct = Math.max(0, Math.min(100, (totalHp / Math.max(1, totalMax)) * 100));
    this.bossHpFillEl.style.width = `${pct.toFixed(1)}%`;
    this.bossHpTextEl.textContent = `${Math.ceil(totalHp)} / ${Math.round(totalMax)}`;
  }

  public update(state: GameState, armedSpell: SpellId | null, muted: boolean, dt: number): void {
    const visible = state.phase === 'prep' || state.phase === 'wave';
    this.topBar.style.display = visible ? 'flex' : 'none';
    this.spellBar.style.display = visible ? 'flex' : 'none';
    this.hints.style.display = visible ? 'flex' : 'none';

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove('visible');
    }

    if (!visible) {
      this.spellTip.style.display = 'none';
      this.bossBarEl.style.display = 'none';
      return;
    }

    // Blood counter pulse on gain
    if (state.blood !== this.lastBlood) {
      if (this.lastBlood >= 0 && state.blood > this.lastBlood) {
        this.bloodValEl.classList.remove('pulse');
        void this.bloodValEl.offsetWidth;
        this.bloodValEl.classList.add('pulse');
      }
      this.lastBlood = state.blood;
      this.bloodValEl.textContent = String(state.blood);
    }

    // Gate HP
    this.gateValEl.textContent = `${state.gateHp}/${state.maxGateHp}`;
    const hpPct = Math.max(0, Math.min(100, (state.gateHp / Math.max(1, state.maxGateHp)) * 100));
    this.gateBarFillEl.style.width = `${hpPct}%`;
    this.gateChipEl.classList.toggle('gate-danger', hpPct <= 36);

    // Civic Buff Strip
    this.renderCivicBuffs(state);

    // Wave title & Warcamp stage badge + active difficulty pill
    const waveDef = WAVES[state.waveNumber - 1];
    this.waveTitleEl.textContent = `Wave ${state.waveNumber} / ${state.totalWaves}`;
    this.warcampBadgeEl.textContent = WARCAMP_STAGE_NAMES[state.warcampStage];
    this.warcampBadgeEl.className = `warcamp-badge stage-${state.warcampStage}`;
    const dm = state.difficultyMultiplier ?? 1.0;
    this.diffHudEl.textContent = `${dm.toFixed(2)}x`;
    this.diffHudEl.classList.toggle('diff-hard', dm >= 1.25);
    this.diffHudEl.classList.toggle('diff-easy', dm < 0.85);

    if (state.phase === 'prep') {
      this.waveProgressTrackEl.style.display = 'none';
      this.bossBarEl.style.display = 'none';
      this.waveSubEl.textContent = waveDef
        ? `${waveDef.title} — prepare your defenses, then launch.`
        : 'Prepare your defenses.';
      this.startWaveBtn.style.display = 'flex';
      this.waveRosterRowEl.style.display = 'flex';

      const timerTxt = state.prepTimer > 0 ? ` (${Math.ceil(state.prepTimer)}s)` : '';
      const earlyBadge =
        state.waveNumber > 1 && state.prepTimer > 0
          ? `<span class="early-bonus-pill">+Blood</span>`
          : '';
      const btnHtml = `<span>Start Wave ${state.waveNumber}${timerTxt}</span>${earlyBadge}`;
      if (btnHtml !== this.lastStartBtnHtml) {
        this.lastStartBtnHtml = btnHtml;
        this.startWaveBtn.innerHTML = btnHtml;
      }

      const counts = getWavePreviewCounts(
        state.waveNumber,
        state.enemyCountScale,
        state.difficultyMultiplier
      );
      const rosterHtml = (Object.keys(counts) as EnemyType[])
        .map((et) => {
          const isBoss = et === 'inquisitor' || ENEMY_STATS[et].isBoss;
          return `<span class="roster-pill${isBoss ? ' boss-pill' : ''}" title="${ENEMY_STATS[et].name}: ${ENEMY_STATS[et].description}">${getEnemyIcon(et)}<span>${counts[et]} ${ENEMY_STATS[et].shortName}</span></span>`;
        })
        .join('');
      if (rosterHtml !== this.lastRosterHtml) {
        this.lastRosterHtml = rosterHtml;
        this.waveRosterRowEl.innerHTML = rosterHtml;
      }
    } else {
      // Active wave: show progress bar + remaining count + dynamic Boss HP bar
      this.startWaveBtn.style.display = 'none';
      this.waveRosterRowEl.style.display = 'none';
      this.lastStartBtnHtml = '';
      this.waveProgressTrackEl.style.display = 'block';

      const total = Math.max(1, state.spawnQueue.length);
      const unspawned = state.spawnQueue.filter((t) => !t.spawned).length;
      const alive = state.enemies.length;
      const remaining = unspawned + alive;
      const pct = Math.max(0, Math.min(100, ((total - remaining) / total) * 100));
      this.waveProgressFillEl.style.width = `${pct}%`;
      this.waveSubEl.textContent = `${waveDef?.title ?? 'Assault'} — ${remaining} remaining`;

      this.updateBossBar(state);
    }

    // Controls: 0 = paused, 1 = 1x, 2 = 2x, 3 = 3x
    const speed: SimSpeed = state.simSpeed;
    this.pauseBtn.classList.toggle('active', speed === 0);
    this.pauseBtn.innerHTML = speed === 0 ? ICONS.play : ICONS.pause;

    this.speedBtn.classList.remove('active', 'speed-2x', 'speed-3x');
    if (speed === 2) {
      this.speedBtn.classList.add('active', 'speed-2x');
      this.speedBtn.textContent = '2x';
    } else if (speed === 3) {
      this.speedBtn.classList.add('active', 'speed-3x');
      this.speedBtn.textContent = '3x';
    } else {
      this.speedBtn.textContent = '1x';
    }

    this.muteBtn.innerHTML = muted ? ICONS.soundOff : ICONS.soundOn;
    this.muteBtn.classList.toggle('active', muted);

    // 4-Spell Bar
    for (const s of SPELL_ORDER) {
      const sState = state.spells[s.id];
      const slot = this.spellSlots[s.id];
      if (!sState) {
        slot.el.style.display = 'none';
        continue;
      }
      slot.el.style.display = 'flex';
      const ready = sState.cooldownRemaining <= 0.001;
      const isArmed = armedSpell === s.id;
      slot.el.classList.toggle('ready', ready);
      slot.el.classList.toggle('cooling', !ready);
      slot.el.classList.toggle('armed', isArmed);

      if (ready) {
        slot.fill.style.height = '0%';
        slot.text.style.display = 'none';
      } else {
        const pct = Math.min(100, (sState.cooldownRemaining / Math.max(1, sState.maxCooldown)) * 100);
        slot.fill.style.height = `${pct}%`;
        slot.text.style.display = 'flex';
        slot.text.textContent = `${Math.ceil(sState.cooldownRemaining)}s`;
      }
    }

    if (armedSpell) {
      const def = SPELL_DEFS[armedSpell];
      this.spellTip.style.display = 'block';
      this.spellTip.textContent = `${def.name}: Click battlefield to cast · Right-click or Esc to cancel`;
    } else {
      this.spellTip.style.display = 'none';
    }
  }

  public dispose(): void {
    this.topBar.remove();
    this.spellBar.remove();
    this.spellTip.remove();
    this.hints.remove();
    this.toast.remove();
  }
}
