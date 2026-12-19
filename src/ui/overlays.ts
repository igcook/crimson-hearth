import { ENEMY_STATS, TOWER_DEFS, WARCAMP_STAGE_NAMES } from '../data/balance';
import { MAPS } from '../data/maps';
import { computeDifficultyModifiers } from '../sim/gameState';
import { getWavePreviewCounts } from '../sim/waveManager';
import type { EnemyType, GameState, MapDefinition, TowerEntity } from '../types';
import { getEnemyIcon, getTowerIcon, ICONS } from './icons';

const STORAGE_KEY = 'crimson_hearth_completed_maps_v1';
const DIFFICULTY_KEY = 'crimson_hearth_difficulty_v1';

export function loadSavedDifficulty(): number {
  try {
    const raw = localStorage.getItem(DIFFICULTY_KEY);
    if (!raw) return 1.0;
    const val = Number(raw);
    if (Number.isFinite(val)) return Math.max(0.6, Math.min(2.0, val));
  } catch {
    // ignore storage errors
  }
  return 1.0;
}

export function saveDifficulty(mult: number): void {
  try {
    localStorage.setItem(DIFFICULTY_KEY, String(Math.max(0.6, Math.min(2.0, mult))));
  } catch {
    // ignore storage errors
  }
}

export function getCompletedMaps(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

export function markMapCompleted(mapId: string): void {
  try {
    const set = getCompletedMaps();
    set.add(mapId);
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
  } catch {
    // ignore storage errors
  }
}

function estimateTotalPathLength(map: MapDefinition): number {
  let maxLen = 0;
  for (const lane of map.paths) {
    let len = 0;
    for (let i = 1; i < lane.waypoints.length; i++) {
      const dx = lane.waypoints[i][0] - lane.waypoints[i - 1][0];
      const dz = lane.waypoints[i][1] - lane.waypoints[i - 1][1];
      len += Math.hypot(dx, dz);
    }
    if (len > maxLen) maxLen = len;
  }
  return Math.round(maxLen);
}

function buildMiniMapSvg(map: MapDefinition): string {
  const vbW = 280;
  const vbH = 148;
  const pad = 12;

  const spanX = Math.max(10, map.bounds.maxX - map.bounds.minX);
  const spanZ = Math.max(10, map.bounds.maxZ - map.bounds.minZ);
  const scale = Math.min((vbW - pad * 2) / spanX, (vbH - pad * 2) / spanZ);
  const offsetX = (vbW - spanX * scale) / 2;
  const offsetZ = (vbH - spanZ * scale) / 2;

  const px = (x: number) => (offsetX + (x - map.bounds.minX) * scale).toFixed(1);
  const pz = (z: number) => (offsetZ + (z - map.bounds.minZ) * scale).toFixed(1);

  const waterHtml = (map.waterPlanes ?? [])
    .map((w) => {
      const rw = Math.max(4, w.width * scale);
      const rh = Math.max(4, w.depth * scale);
      const rx = Number(px(w.x)) - rw / 2;
      const ry = Number(pz(w.z)) - rh / 2;
      const isCrimson = map.theme === 'cathedral' || (w.color?.toLowerCase().startsWith('#5') ?? false);
      const fill = isCrimson ? '#5c0c24' : '#0d2547';
      const stroke = isCrimson ? '#d9264b' : '#3060a0';
      return `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="0.9" opacity="0.92"/>`;
    })
    .join('');

  const pathsHtml = map.paths
    .map((lane) => {
      const d = lane.waypoints
        .map((pt, i) => `${i === 0 ? 'M' : 'L'}${px(pt[0])},${pz(pt[1])}`)
        .join(' ');
      const outerW = Math.max(6, lane.width * scale * 1.15);
      const innerW = Math.max(3, lane.width * scale * 0.65);
      if (lane.isShortcut) {
        return `
          <path d="${d}" fill="none" stroke="#1b1426" stroke-width="${(outerW + 1.5).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="${d}" fill="none" stroke="#7d4a6f" stroke-width="${innerW.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="5 3.5"/>
        `;
      }
      return `
        <path d="${d}" fill="none" stroke="#1d2033" stroke-width="${(outerW + 2).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${d}" fill="none" stroke="#5d6685" stroke-width="${outerW.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${d}" fill="none" stroke="#8a92b0" stroke-width="${(innerW * 0.5).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.45"/>
      `;
    })
    .join('');

  const bridgesHtml = (map.bridges ?? [])
    .map((b) => {
      const bw = Math.max(6, b.length * scale);
      const bh = Math.max(5, b.width * scale);
      const cx = Number(px(b.x));
      const cy = Number(pz(b.z));
      const deg = ((-b.rotationY * 180) / Math.PI).toFixed(1);
      return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${(cy - bh / 2).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="#7a6855" stroke="#ffd66b" stroke-width="1" transform="rotate(${deg} ${cx} ${cy})"/>`;
    })
    .join('');

  const towerDots = map.towerPlots
    .map(
      (p) =>
        `<circle cx="${px(p.x)}" cy="${pz(p.z)}" r="2.6" fill="#ffd66b" stroke="#0b0912" stroke-width="0.9"/>`
    )
    .join('');

  const villageDots = map.villagePlots
    .map((v) => {
      const vx = Number(px(v.x));
      const vz = Number(pz(v.z));
      return `<rect x="${(vx - 3).toFixed(1)}" y="${(vz - 3).toFixed(1)}" width="6" height="6" rx="1" fill="#4df0a4" stroke="#091f17" stroke-width="0.9"/>`;
    })
    .join('');

  const cx = Number(px(map.warcampAnchor.x));
  const cz = Number(pz(map.warcampAnchor.z));
  const gx = Number(px(map.villageGateAnchor.x));
  const gz = Number(pz(map.villageGateAnchor.z));

  return `<svg class="minimap-svg" viewBox="0 0 ${vbW} ${vbH}" fill="none" aria-hidden="true">
    <rect x="0.5" y="0.5" width="${vbW - 1}" height="${vbH - 1}" rx="3" fill="#121424" stroke="rgba(201,162,77,0.35)"/>
    <g opacity="0.2">
      <line x1="0" y1="${vbH * 0.33}" x2="${vbW}" y2="${vbH * 0.33}" stroke="#59648a" stroke-dasharray="3 5"/>
      <line x1="0" y1="${vbH * 0.66}" x2="${vbW}" y2="${vbH * 0.66}" stroke="#59648a" stroke-dasharray="3 5"/>
      <line x1="${vbW * 0.33}" y1="0" x2="${vbW * 0.33}" y2="${vbH}" stroke="#59648a" stroke-dasharray="3 5"/>
      <line x1="${vbW * 0.66}" y1="0" x2="${vbW * 0.66}" y2="${vbH}" stroke="#59648a" stroke-dasharray="3 5"/>
    </g>
    ${waterHtml}
    ${pathsHtml}
    ${bridgesHtml}
    ${villageDots}
    ${towerDots}
    <g>
      <circle cx="${cx}" cy="${cz}" r="7.5" fill="rgba(255,30,70,0.25)"/>
      <polygon points="${cx},${cz - 5.5} ${cx + 5.5},${cz} ${cx},${cz + 5.5} ${cx - 5.5},${cz}" fill="#ff1e46" stroke="#ffd66b" stroke-width="1.2"/>
    </g>
    <g>
      <circle cx="${gx}" cy="${gz}" r="8" fill="rgba(255,190,85,0.28)"/>
      <rect x="${gx - 4.5}" y="${gz - 4.5}" width="9" height="9" rx="2" fill="#ffbe55" stroke="#fff6d6" stroke-width="1.2"/>
      <circle cx="${gx}" cy="${gz}" r="2" fill="#7a1222"/>
    </g>
  </svg>`;
}

function getDifficultyClass(scale: number): string {
  if (scale >= 1.45) return 'diff-nightmare';
  if (scale >= 1.15) return 'diff-hard';
  if (scale >= 1.04) return 'diff-med';
  return 'diff-std';
}

const DIFF_PRESETS = [
  { label: 'Novice', value: 0.7 },
  { label: 'Standard', value: 1.0 },
  { label: 'Bloodmoon', value: 1.35 },
  { label: 'Eternal Night', value: 1.75 },
];

function getTowerDisplayName(tower: TowerEntity): string {
  const def = TOWER_DEFS[tower.type];
  if (tower.tier === 1) return def.lv1.name;
  if (tower.tier === 2) return def.lv2.name;
  return tower.branch === 'B' ? def.branchB.name : def.branchA.name;
}

export class GameOverlays {
  private root: HTMLElement;
  private titleEl: HTMLElement | null = null;
  private endEl: HTMLElement | null = null;
  private warcampCard: HTMLElement;

  constructor(container: HTMLElement) {
    this.root = container;
    this.warcampCard = document.createElement('div');
    this.warcampCard.className = 'warcamp-hover-card';
    this.warcampCard.style.display = 'none';
    this.root.appendChild(this.warcampCard);
  }

  public showTitleScreen(
    initialDifficulty: number,
    onSelectMap: (map: MapDefinition, difficultyMultiplier: number) => void
  ): void {
    this.hideEndModal();
    this.hideTitleScreen();

    let currentDiff = Math.max(0.6, Math.min(2.0, initialDifficulty));
    const completed = getCompletedMaps();
    const wrap = document.createElement('div');
    wrap.className = 'overlay-backdrop title-backdrop';

    const header = document.createElement('div');
    header.className = 'title-header';
    header.innerHTML = `
      <div class="title-crest">${ICONS.crest}</div>
      <h1 class="gothic-title">Crimson Hearth</h1>
      <div class="title-divider"><span class="title-diamond"></span></div>
      <div class="subtitle">Defend the Lantern Village · Command the Coven</div>
    `;
    wrap.appendChild(header);

    // Interactive Gothic Difficulty Slider Panel
    const diffPanel = document.createElement('div');
    diffPanel.className = 'difficulty-panel filigree-panel';
    diffPanel.innerHTML = `
      <div class="diff-top-row">
        <div class="diff-title-group">
          <span class="diff-heading gothic-title">Crusade Difficulty</span>
          <span class="diff-badge diff-std" data-role="diff-tier">Standard</span>
          <span class="diff-mult tabular" data-role="diff-mult">1.00x</span>
        </div>
        <div class="diff-preset-row" data-role="diff-presets">
          ${DIFF_PRESETS.map(
            (p) =>
              `<button type="button" class="diff-preset-btn" data-val="${p.value}">${p.label} ${p.value}x</button>`
          ).join('')}
        </div>
      </div>
      <div class="diff-slider-row">
        <input type="range" class="diff-slider" data-role="diff-slider" min="0.6" max="2.0" step="0.05" value="${currentDiff.toFixed(2)}" aria-label="Crusade Difficulty Multiplier" />
      </div>
      <div class="diff-mods-row tabular" data-role="diff-mods"></div>
    `;
    wrap.appendChild(diffPanel);

    const grid = document.createElement('div');
    grid.className = 'map-grid';
    const cardBadges: { map: MapDefinition; badge: HTMLElement }[] = [];

    for (const map of MAPS) {
      const done = completed.has(map.id);
      const pathLen = estimateTotalPathLength(map);
      const effScale = Number((map.difficultyScale * currentDiff).toFixed(2));
      const diffCls = getDifficultyClass(effScale);
      const card = document.createElement('div');
      card.className = `map-card${done ? ' is-cleared' : ''}`;
      card.innerHTML = `
        <div class="map-preview-frame">
          ${buildMiniMapSvg(map)}
          <div class="minimap-legend">
            <span><i class="lg-camp"></i>Camp</span>
            <span><i class="lg-gate"></i>Gate</span>
            <span><i class="lg-plot"></i>Tower</span>
            <span><i class="lg-civic"></i>Civic</span>
          </div>
          ${done ? `<span class="wax-seal">${ICONS.crown}<span>CLEARED</span></span>` : ''}
        </div>
        <div class="map-card-head">
          <h3 class="gothic-title">${map.name}</h3>
          <span class="diff-badge ${diffCls}" data-role="map-diff">${effScale.toFixed(2)}x</span>
        </div>
        <div class="map-sub">${map.subtitle}</div>
        <div class="map-desc">${map.description}</div>
        <div class="map-chip-row tabular">
          <span class="map-stat-chip">~${pathLen}m Path</span>
          <span class="map-stat-chip">${map.towerPlots.length} Plots</span>
          <span class="map-stat-chip">${map.villagePlots.length} Civic</span>
          <span class="map-stat-chip">${map.paths.length} ${map.paths.length === 1 ? 'Lane' : 'Lanes'}</span>
        </div>
        <div class="map-play-tag">
          <span>Begin the Vigil</span>
          <span class="play-arrow">Enter Night &rarr;</span>
        </div>
      `;
      const badgeEl = card.querySelector('[data-role="map-diff"]') as HTMLElement;
      cardBadges.push({ map, badge: badgeEl });
      card.addEventListener('click', () => {
        saveDifficulty(currentDiff);
        onSelectMap(map, currentDiff);
      });
      grid.appendChild(card);
    }

    const slider = diffPanel.querySelector('[data-role="diff-slider"]') as HTMLInputElement;
    const tierEl = diffPanel.querySelector('[data-role="diff-tier"]') as HTMLElement;
    const multEl = diffPanel.querySelector('[data-role="diff-mult"]') as HTMLElement;
    const modsEl = diffPanel.querySelector('[data-role="diff-mods"]') as HTMLElement;
    const presetBtns = Array.from(diffPanel.querySelectorAll('.diff-preset-btn')) as HTMLButtonElement[];

    const syncDifficultyUi = (val: number) => {
      currentDiff = Math.max(0.6, Math.min(2.0, val));
      const mods = computeDifficultyModifiers(currentDiff);
      const pct = ((currentDiff - 0.6) / 1.4) * 100;
      slider.style.setProperty('--fill-pct', `${pct.toFixed(1)}%`);
      slider.value = currentDiff.toFixed(2);
      multEl.textContent = `${mods.multiplier.toFixed(2)}x`;
      tierEl.textContent = mods.tierLabel;
      tierEl.className = `diff-badge ${getDifficultyClass(mods.multiplier)}`;

      const armorTxt =
        mods.armorBonus > 0 ? `+${mods.armorBonus}` : mods.armorBonus < 0 ? `${mods.armorBonus}` : '0';
      modsEl.innerHTML = `
        <span class="diff-mod-chip">Horde Size <b>${Math.round(mods.countMult * 100)}%</b></span>
        <span class="diff-mod-chip">Enemy HP <b>${Math.round(mods.hpMult * 100)}%</b></span>
        <span class="diff-mod-chip">Speed <b>${Math.round(mods.speedMult * 100)}%</b></span>
        <span class="diff-mod-chip">Start Blood <b>${mods.startingBlood}</b></span>
        <span class="diff-mod-chip">Elite Armor <b>${armorTxt}</b></span>
      `;

      for (const btn of presetBtns) {
        const bv = Number(btn.dataset.val);
        btn.classList.toggle('active', Math.abs(bv - mods.multiplier) < 0.03);
      }

      for (const { map, badge } of cardBadges) {
        const eff = map.difficultyScale * mods.multiplier;
        badge.textContent = `${eff.toFixed(2)}x`;
        badge.className = `diff-badge ${getDifficultyClass(eff)}`;
      }
      saveDifficulty(currentDiff);
    };

    slider.addEventListener('input', () => syncDifficultyUi(Number(slider.value)));
    for (const btn of presetBtns) {
      btn.addEventListener('click', () => syncDifficultyUi(Number(btn.dataset.val)));
    }
    syncDifficultyUi(currentDiff);

    wrap.appendChild(grid);
    this.root.appendChild(wrap);
    this.titleEl = wrap;
  }

  public hideTitleScreen(): void {
    this.titleEl?.remove();
    this.titleEl = null;
  }

  public showEndModal(
    state: GameState,
    victory: boolean,
    onRestart: () => void,
    onMapSelect: () => void
  ): void {
    this.hideEndModal();
    const wrap = document.createElement('div');
    wrap.className = 'overlay-backdrop';

    let mvpTower: TowerEntity | null = null;
    for (const t of state.towers) {
      if (!mvpTower) {
        mvpTower = t;
      } else if (
        t.damageDealt > mvpTower.damageDealt ||
        (t.damageDealt === mvpTower.damageDealt && t.kills > mvpTower.kills)
      ) {
        mvpTower = t;
      }
    }

    const mvpHtml =
      mvpTower && (mvpTower.damageDealt > 0 || mvpTower.kills > 0)
        ? `
          <div class="mvp-banner">
            <span class="mvp-icon">${getTowerIcon(mvpTower.type)}</span>
            <div class="mvp-info">
              <div class="mvp-label">${ICONS.crown}<span>MVP Tower</span></div>
              <div class="mvp-name gothic-title">${getTowerDisplayName(mvpTower)}</div>
            </div>
            <div class="mvp-nums tabular">
              <div class="mvp-dmg">${Math.round(mvpTower.damageDealt).toLocaleString()} DMG</div>
              <div class="mvp-kills">${mvpTower.kills} ${mvpTower.kills === 1 ? 'Kill' : 'Kills'}</div>
            </div>
          </div>
        `
        : '';

    const spellsCast = state.stats.spellsCast ?? 0;
    const mods = computeDifficultyModifiers(state.difficultyMultiplier ?? 1.0);

    const card = document.createElement('div');
    card.className = `modal-card ${victory ? 'victory' : 'defeat'}`;
    card.innerHTML = `
      <div class="modal-emblem">${victory ? ICONS.crown : ICONS.skull}</div>
      <h2 class="gothic-title">${victory ? 'Hearth Preserved' : 'Gate Breached'}</h2>
      <div class="modal-diff-row">
        <span class="diff-badge ${getDifficultyClass(mods.multiplier)}">${mods.tierLabel} · ${mods.multiplier.toFixed(2)}x</span>
      </div>
      <div class="modal-sub">
        ${
          victory
            ? 'The Grand Crusade breaks against the crimson dark. The lanterns burn on.'
            : `Fell on Wave ${state.waveNumber} of ${state.totalWaves}. Rebuild your killbox and strike again.`
        }
      </div>
      <div class="modal-stats modal-stats-6">
        <div class="modal-stat-box">
          <div class="num tabular">${state.stats.kills.toLocaleString()}</div>
          <div class="lbl">Hunters Slain</div>
        </div>
        <div class="modal-stat-box">
          <div class="num tabular">${state.stats.executions.toLocaleString()}</div>
          <div class="lbl">Executes</div>
        </div>
        <div class="modal-stat-box">
          <div class="num tabular">${spellsCast.toLocaleString()}</div>
          <div class="lbl">Spells Cast</div>
        </div>
        <div class="modal-stat-box">
          <div class="num tabular">${Math.round(state.stats.damageDealt).toLocaleString()}</div>
          <div class="lbl">Total Damage</div>
        </div>
        <div class="modal-stat-box">
          <div class="num tabular">${state.stats.bloodEarned.toLocaleString()}</div>
          <div class="lbl">Blood Harvested</div>
        </div>
        <div class="modal-stat-box">
          <div class="num tabular">${state.gateHp} / ${state.maxGateHp}</div>
          <div class="lbl">Gate HP</div>
        </div>
      </div>
      ${mvpHtml}
      <div class="modal-actions">
        <button class="primary-btn" data-role="retry">Play Again</button>
        <button class="secondary-btn" data-role="maps">Choose Map</button>
      </div>
    `;
    card.querySelector('[data-role="retry"]')!.addEventListener('click', onRestart);
    card.querySelector('[data-role="maps"]')!.addEventListener('click', onMapSelect);

    wrap.appendChild(card);
    this.root.appendChild(wrap);
    this.endEl = wrap;
  }

  public hideEndModal(): void {
    this.endEl?.remove();
    this.endEl = null;
  }

  public showWarcampTooltip(state: GameState, screenX: number, screenY: number): void {
    const counts = getWavePreviewCounts(
      state.waveNumber,
      state.enemyCountScale,
      state.difficultyMultiplier
    );
    const list = (Object.keys(counts) as EnemyType[])
      .map(
        (et) =>
          `<div class="warcamp-row">${getEnemyIcon(et)}<span><b>${counts[et]}×</b> ${ENEMY_STATS[et].name}</span></div>`
      )
      .join('');

    this.warcampCard.style.display = 'block';
    this.warcampCard.style.left = `${Math.min(window.innerWidth - 252, Math.max(16, screenX + 18))}px`;
    this.warcampCard.style.top = `${Math.min(window.innerHeight - 170, Math.max(84, screenY - 24))}px`;
    this.warcampCard.innerHTML = `
      <strong class="gothic-title">${WARCAMP_STAGE_NAMES[state.warcampStage]} (Tier ${state.warcampStage})</strong>
      <div class="warcamp-sub">${state.phase === 'prep' ? 'Mustering' : 'Deploying'} Wave ${state.waveNumber}:</div>
      <div class="warcamp-list">${list || 'Final Wave Complete'}</div>
    `;
  }

  public hideWarcampTooltip(): void {
    this.warcampCard.style.display = 'none';
  }

  public dispose(): void {
    this.hideTitleScreen();
    this.hideEndModal();
    this.warcampCard.remove();
  }
}
