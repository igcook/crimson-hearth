import * as THREE from 'three';
import { TOWER_DEFS, VILLAGE_DEFS } from '../data/balance';
import { PALETTE } from '../data/palette';
import { getSellRefund, getTowerStats } from '../sim/gameState';
import type {
  GameState,
  TowerEntity,
  TowerLevelStats,
  TowerType,
  VillageBuildingEntity,
} from '../types';
import { getTowerIcon, getVillageIcon, ICONS } from './icons';
import type { RenderEngine } from '../render/engine';
import type { VFXManager } from '../render/vfxManager';

export interface RadialCallbacks {
  onBuildTower: (plotId: string, type: TowerType) => void;
  onUpgradeTower: (towerId: number, branch?: 'A' | 'B') => void;
  onSellTower: (towerId: number) => void;
  onCycleTargeting: (towerId: number) => void;
  onUpgradeVillage: (plotId: string) => void;
  onClose: () => void;
}

type Selection =
  | { kind: 'empty_plot'; plotId: string; x: number; z: number }
  | { kind: 'tower'; towerId: number }
  | { kind: 'village'; plotId: string }
  | null;

const TOWER_ORDER: { type: TowerType; shortLabel: string; color: number }[] = [
  { type: 'spire', shortLabel: 'Spire', color: PALETTE.crimson },
  { type: 'cauldron', shortLabel: 'Cauldron', color: PALETTE.ashEmber },
  { type: 'prism', shortLabel: 'Prism', color: PALETTE.crimsonBright },
  { type: 'crypt', shortLabel: 'Crypt', color: PALETTE.soulTeal },
  { type: 'obelisk', shortLabel: 'Obelisk', color: PALETTE.clottingViolet },
];

function formatDmgStat(s: TowerLevelStats): string {
  if (s.damage <= 0) return 'AURA';
  if (s.isBeam && s.beamRampMax) {
    const baseDps = Math.round(s.damage * s.fireRate);
    const maxDps = Math.round(baseDps * s.beamRampMax);
    return `${baseDps}–${maxDps}/s`;
  }
  if (s.multiTargetCount && s.multiTargetCount > 1) {
    return `${s.damage}×${s.multiTargetCount}`;
  }
  if (s.chainCount && s.chainCount > 1) {
    return `${s.damage} ⤳${s.chainCount}`;
  }
  return `${s.damage}`;
}

function formatRateStat(s: TowerLevelStats): string {
  if (s.damage <= 0) return 'PULSE';
  if (s.isBeam) return 'BEAM';
  return `${s.fireRate.toFixed(2)}/s`;
}

function formatStatBadgesHtml(s: TowerLevelStats): string {
  const perk = s.perkTag
    ? `<span class="stat-badge perk">${s.perkTag}</span>`
    : s.armorPiercing
    ? `<span class="stat-badge perk">PIERCE</span>`
    : s.slowAmount
    ? `<span class="stat-badge perk">SLOW ${Math.round(s.slowAmount * 100)}%</span>`
    : '';
  return `
    <div class="tt-stat-row">
      <span class="stat-badge dmg">${ICONS.damage}<span>${formatDmgStat(s)}</span></span>
      <span class="stat-badge rng">${ICONS.range}<span>${s.range.toFixed(1)}u</span></span>
      <span class="stat-badge rate">${ICONS.speed}<span>${formatRateStat(s)}</span></span>
      ${perk}
    </div>
  `;
}

function formatShortBranchLabel(name: string): string {
  if (name.length <= 14) return name;
  const parts = name.split(' ');
  return parts.length >= 2 ? parts[0] : name.slice(0, 12);
}

export class RadialMenu {
  private root: HTMLElement;
  private engine: RenderEngine;
  private vfx: VFXManager;
  private callbacks: RadialCallbacks;
  private selection: Selection = null;
  private hoveredRange: { x: number; z: number; radius: number; color: number } | null = null;
  private lastKey = '';
  private currentClampedY = 360;

  // Targeted live-update refs for open tower status card so hover state is never torn down
  private towerDmgEl: HTMLElement | null = null;
  private towerKillsEl: HTMLElement | null = null;
  private towerBadgesEl: HTMLElement | null = null;

  constructor(
    container: HTMLElement,
    engine: RenderEngine,
    vfx: VFXManager,
    callbacks: RadialCallbacks
  ) {
    this.engine = engine;
    this.vfx = vfx;
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'radial-menu-root';
    this.root.style.display = 'none';
    container.appendChild(this.root);
  }

  public isOpen(): boolean {
    return this.selection !== null;
  }

  public openEmptyPlot(plotId: string, x: number, z: number): void {
    this.selection = { kind: 'empty_plot', plotId, x, z };
    this.hoveredRange = null;
    this.lastKey = '';
    this.clearLiveRefs();
  }

  public openTower(towerId: number): void {
    this.selection = { kind: 'tower', towerId };
    this.hoveredRange = null;
    this.lastKey = '';
    this.clearLiveRefs();
  }

  public openVillage(plotId: string): void {
    this.selection = { kind: 'village', plotId };
    this.hoveredRange = null;
    this.lastKey = '';
    this.clearLiveRefs();
  }

  public close(): void {
    this.selection = null;
    this.hoveredRange = null;
    this.lastKey = '';
    this.clearLiveRefs();
    this.root.style.display = 'none';
    this.root.innerHTML = '';
    this.vfx.hideRangeRing();
  }

  private clearLiveRefs(): void {
    this.towerDmgEl = null;
    this.towerKillsEl = null;
    this.towerBadgesEl = null;
  }

  private positionTooltip(tt: HTMLElement, isBuildRing: boolean): void {
    tt.style.left = '0px';
    if (this.currentClampedY < 335) {
      // Flip below the ring when close to top Wave Card
      tt.style.top = isBuildRing ? '138px' : '122px';
      tt.style.transform = 'translate(-50%, 0)';
    } else {
      tt.style.top = isBuildRing ? '-142px' : '-138px';
      tt.style.transform = 'translate(-50%, -100%)';
    }
  }

  private createTooltip(
    title: string,
    body: string,
    stats?: TowerLevelStats,
    compareFrom?: TowerLevelStats,
    isBuildRing = false,
    accentClass = ''
  ): HTMLElement {
    const tt = document.createElement('div');
    tt.className = `radial-tooltip ${accentClass}`;
    this.positionTooltip(tt, isBuildRing);

    const compareHtml =
      stats && compareFrom
        ? `<div class="tt-compare">
            <span>DMG ${formatDmgStat(compareFrom)} &rarr; <b>${formatDmgStat(stats)}</b></span>
            <span>RNG ${compareFrom.range.toFixed(1)} &rarr; <b>${stats.range.toFixed(1)}</b></span>
          </div>`
        : '';

    tt.innerHTML = `
      <strong>${title}</strong>
      ${stats ? formatStatBadgesHtml(stats) : ''}
      ${compareHtml}
      <div class="tt-body">${body}</div>
    `;
    return tt;
  }

  private buildRadialSpokesSvg(points: { x: number; y: number }[], radius: number): string {
    const size = radius * 2 + 40;
    const half = size / 2;
    const lines = points
      .map(
        (p) =>
          `<line x1="${half}" y1="${half}" x2="${half + p.x}" y2="${half + p.y}" stroke="rgba(255,214,107,0.34)" stroke-width="1.3" stroke-dasharray="3 3"/>`
      )
      .join('');
    return `<svg class="radial-spokes-svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle cx="${half}" cy="${half}" r="${radius}" fill="none" stroke="rgba(201,162,77,0.22)" stroke-width="1.2"/>
      ${lines}
    </svg>`;
  }

  private updateTowerLiveStats(tower: TowerEntity): void {
    if (this.towerDmgEl) {
      this.towerDmgEl.textContent = Math.round(tower.damageDealt).toLocaleString();
    }
    if (this.towerKillsEl) {
      this.towerKillsEl.textContent = String(tower.kills);
    }
    if (this.towerBadgesEl) {
      const badges: string[] = [];
      if (tower.suppressedTimer > 0) {
        badges.push(`<span class="status-tag suppressed">SUPPRESSED</span>`);
      }
      if (tower.auraDebuffed && !tower.beaconImmune) {
        badges.push(`<span class="status-tag aura">HOLY AURA (-35%)</span>`);
      }
      if (tower.beaconBuffed) {
        badges.push(`<span class="status-tag haste">COVEN HASTE (+28%)</span>`);
      }
      if (tower.beaconImmune) {
        badges.push(`<span class="status-tag immune">DEBUFF IMMUNE</span>`);
      }
      this.towerBadgesEl.innerHTML = badges.join('');
      this.towerBadgesEl.style.display = badges.length > 0 ? 'flex' : 'none';
    }
  }

  public update(state: GameState): void {
    if (!this.selection || (state.phase !== 'prep' && state.phase !== 'wave')) {
      if (this.root.style.display !== 'none') this.close();
      return;
    }

    let worldX = 0;
    let worldZ = 0;
    let tower: TowerEntity | undefined;
    let village: VillageBuildingEntity | undefined;

    const sel = this.selection;
    if (sel.kind === 'empty_plot') {
      worldX = sel.x;
      worldZ = sel.z;
    } else if (sel.kind === 'tower') {
      const targetTowerId = sel.towerId;
      tower = state.towers.find((t) => t.id === targetTowerId);
      if (!tower) {
        this.close();
        return;
      }
      worldX = tower.x;
      worldZ = tower.z;
    } else {
      const targetPlotId = sel.plotId;
      village = state.villageBuildings.find((b) => b.plotId === targetPlotId);
      if (!village) {
        this.close();
        return;
      }
      worldX = village.x;
      worldZ = village.z;
    }

    const screen = this.engine.projectToScreen(new THREE.Vector3(worldX, 0.85, worldZ));
    // Generous clamping so pentagon radial buttons & tooltips never clip off-screen or behind the center Wave Card
    const clampedX = Math.max(165, Math.min(window.innerWidth - 165, screen.x));
    const minY = Math.abs(clampedX - window.innerWidth * 0.5) < 285 ? 280 : 185;
    const clampedY = Math.max(minY, Math.min(window.innerHeight - 175, screen.y));
    this.currentClampedY = clampedY;

    this.root.style.display = 'block';
    this.root.style.left = `${Math.round(clampedX)}px`;
    this.root.style.top = `${Math.round(clampedY)}px`;

    // Show 3D range ring
    if (this.hoveredRange) {
      this.vfx.showRangeRing(
        this.hoveredRange.x,
        this.hoveredRange.z,
        this.hoveredRange.radius,
        this.hoveredRange.color
      );
    } else if (tower) {
      const stats = getTowerStats(tower);
      const col =
        tower.type === 'obelisk'
          ? tower.tier === 3 && tower.branch === 'B'
            ? PALETTE.covenGold
            : PALETTE.clottingViolet
          : tower.type === 'crypt'
          ? PALETTE.soulTeal
          : PALETTE.crimson;
      this.vfx.showRangeRing(tower.x, tower.z, stats.range, col);
    } else {
      this.vfx.hideRangeRing();
    }

    // Build structural render key (excludes fast-changing damageDealt/timers)
    const renderKey =
      this.selection.kind === 'empty_plot'
        ? `ep_${this.selection.plotId}_${state.blood}`
        : this.selection.kind === 'tower' && tower
        ? `tw_${tower.id}_${tower.tier}_${tower.branch}_${tower.targeting}_${state.blood}`
        : `vg_${village?.plotId}_${village?.level}_${state.blood}`;

    if (renderKey === this.lastKey) {
      if (tower) this.updateTowerLiveStats(tower);
      return;
    }

    this.lastKey = renderKey;
    this.clearLiveRefs();
    this.root.innerHTML = '';

    if (this.selection.kind === 'empty_plot') {
      this.renderBuildRing(state, this.selection.plotId, worldX, worldZ);
    } else if (this.selection.kind === 'tower' && tower) {
      this.renderTowerRing(state, tower);
      this.updateTowerLiveStats(tower);
    } else if (this.selection.kind === 'village' && village) {
      this.renderVillageCard(state, village);
    }
  }

  private renderBuildRing(state: GameState, plotId: string, x: number, z: number): void {
    const radius = 98;
    const pts = TOWER_ORDER.map((_, i) => {
      const angle = -Math.PI / 2 + (i * Math.PI * 2) / TOWER_ORDER.length;
      return {
        x: Math.round(Math.cos(angle) * radius),
        y: Math.round(Math.sin(angle) * radius),
      };
    });

    const ringWrap = document.createElement('div');
    ringWrap.className = 'radial-ring-wrap';
    ringWrap.innerHTML = this.buildRadialSpokesSvg(pts, radius);
    this.root.appendChild(ringWrap);

    const dot = document.createElement('div');
    dot.className = 'radial-center-dot';
    this.root.appendChild(dot);

    let tooltipEl: HTMLElement | null = null;

    TOWER_ORDER.forEach((item, i) => {
      const def = TOWER_DEFS[item.type];
      const lv1 = def.lv1;
      const canAfford = state.blood >= lv1.cost;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `radial-btn tower-type-${item.type}${canAfford ? '' : ' disabled'}`;
      btn.style.left = `${pts[i].x}px`;
      btn.style.top = `${pts[i].y}px`;
      btn.style.animationDelay = `${i * 22}ms`;
      btn.innerHTML = `
        <span class="radial-icon-wrap">${getTowerIcon(item.type)}</span>
        <span class="radial-btn-label">${item.shortLabel}</span>
        <span class="radial-btn-cost tabular">${lv1.cost}</span>
      `;
      btn.addEventListener('mouseenter', () => {
        this.hoveredRange = { x, z, radius: lv1.range, color: item.color };
        tooltipEl?.remove();
        tooltipEl = this.createTooltip(
          `${def.name} · ${lv1.cost} Blood`,
          `<span class="tt-role">${def.role}</span><br>${lv1.description}`,
          lv1,
          undefined,
          true
        );
        this.root.appendChild(tooltipEl);
      });
      btn.addEventListener('mouseleave', () => {
        this.hoveredRange = null;
        tooltipEl?.remove();
        tooltipEl = null;
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!canAfford) return;
        this.callbacks.onBuildTower(plotId, item.type);
        this.close();
      });
      this.root.appendChild(btn);
    });
  }

  private renderTowerRing(state: GameState, tower: TowerEntity): void {
    const def = TOWER_DEFS[tower.type];
    const stats = getTowerStats(tower);
    const refund = getSellRefund(tower);
    let tooltipEl: HTMLElement | null = null;

    const spokePts: { x: number; y: number }[] = [];
    if (tower.tier === 1) spokePts.push({ x: 0, y: -92 });
    if (tower.tier === 2) {
      spokePts.push({ x: -84, y: -76 }, { x: 84, y: -76 });
    }
    if (tower.type !== 'obelisk') {
      spokePts.push({ x: -82, y: 66 }, { x: 82, y: 66 });
    } else {
      spokePts.push({ x: 0, y: 78 });
    }

    const ringWrap = document.createElement('div');
    ringWrap.className = 'radial-ring-wrap';
    ringWrap.innerHTML = this.buildRadialSpokesSvg(spokePts, 88);
    this.root.appendChild(ringWrap);

    const dot = document.createElement('div');
    dot.className = 'radial-center-dot';
    this.root.appendChild(dot);

    const statusBadge = document.createElement('div');
    statusBadge.className = 'radial-tooltip tower-status-card';
    this.positionTooltip(statusBadge, false);
    const tierTag = tower.tier === 3 ? `3${tower.branch}` : `Lv.${tower.tier}`;
    statusBadge.innerHTML = `
      <div class="tt-head-row">
        <strong>${stats.name}</strong>
        <span class="tier-chip">${tierTag}</span>
      </div>
      ${formatStatBadgesHtml(stats)}
      <div class="tt-live-stats tabular">
        <span>DMG DEALT <b data-role="dmg-dealt">0</b></span>
        <span>KILLS <b data-role="kills">0</b></span>
      </div>
      <div class="tt-status-row" data-role="status-badges" style="display:none;"></div>
    `;
    this.towerDmgEl = statusBadge.querySelector('[data-role="dmg-dealt"]');
    this.towerKillsEl = statusBadge.querySelector('[data-role="kills"]');
    this.towerBadgesEl = statusBadge.querySelector('[data-role="status-badges"]');
    this.root.appendChild(statusBadge);

    const showTip = (
      title: string,
      body: string,
      nextStats?: TowerLevelStats,
      compareFrom?: TowerLevelStats,
      accentClass = ''
    ) => {
      tooltipEl?.remove();
      statusBadge.style.display = 'none';
      tooltipEl = this.createTooltip(title, body, nextStats, compareFrom, false, accentClass);
      this.root.appendChild(tooltipEl);
    };
    const clearTip = () => {
      tooltipEl?.remove();
      tooltipEl = null;
      statusBadge.style.display = 'block';
    };

    const addBtn = (
      x: number,
      y: number,
      extraClass: string,
      icon: string,
      label: string,
      costText: string,
      disabled: boolean,
      onClick: () => void,
      onEnter?: () => void,
      delayMs = 0
    ) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `radial-btn ${extraClass}${disabled ? ' disabled' : ''}`;
      btn.style.left = `${x}px`;
      btn.style.top = `${y}px`;
      btn.style.animationDelay = `${delayMs}ms`;
      btn.innerHTML = `<span class="radial-icon-wrap">${icon}</span><span class="radial-btn-label">${label}</span><span class="radial-btn-cost tabular">${costText}</span>`;
      btn.addEventListener('mouseenter', () => onEnter?.());
      btn.addEventListener('mouseleave', () => {
        this.hoveredRange = null;
        clearTip();
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (disabled) return;
        onClick();
      });
      this.root.appendChild(btn);
    };

    // Upgrade buttons depending on tier
    if (tower.tier === 1) {
      const next = def.lv2;
      addBtn(
        0,
        -92,
        'upgrade-lv2',
        ICONS.upgrade,
        'Upgrade II',
        String(next.cost),
        state.blood < next.cost,
        () => {
          this.callbacks.onUpgradeTower(tower.id);
          this.close();
        },
        () => {
          this.hoveredRange = { x: tower.x, z: tower.z, radius: next.range, color: PALETTE.covenGold };
          showTip(next.name, next.description, next, stats);
        },
        0
      );
    } else if (tower.tier === 2) {
      const bA = def.branchA;
      const bB = def.branchB;
      addBtn(
        -84,
        -76,
        'branch-a',
        ICONS.upgrade,
        formatShortBranchLabel(bA.name),
        `3A · ${bA.cost}`,
        state.blood < bA.cost,
        () => {
          this.callbacks.onUpgradeTower(tower.id, 'A');
          this.close();
        },
        () => {
          this.hoveredRange = { x: tower.x, z: tower.z, radius: bA.range, color: PALETTE.crimson };
          showTip(`${bA.name} (Branch 3A)`, bA.description, bA, stats, 'accent-a');
        },
        0
      );
      addBtn(
        84,
        -76,
        'branch-b',
        ICONS.upgrade,
        formatShortBranchLabel(bB.name),
        `3B · ${bB.cost}`,
        state.blood < bB.cost,
        () => {
          this.callbacks.onUpgradeTower(tower.id, 'B');
          this.close();
        },
        () => {
          this.hoveredRange = {
            x: tower.x,
            z: tower.z,
            radius: bB.range,
            color: tower.type === 'crypt' ? PALETTE.soulTeal : PALETTE.clottingViolet,
          };
          showTip(`${bB.name} (Branch 3B)`, bB.description, bB, stats, 'accent-b');
        },
        30
      );
    }

    // Targeting mode cycle (all attack towers)
    if (tower.type !== 'obelisk') {
      addBtn(
        -82,
        66,
        'target-btn',
        ICONS.target,
        tower.targeting,
        'AIM',
        false,
        () => {
          this.callbacks.onCycleTargeting(tower.id);
        },
        () =>
          showTip(
            'Target Priority',
            'Cycles FIRST, STRONGEST, WEAKEST, and DISRUPTOR (Witch Hunters & Arbalests first).'
          ),
        50
      );
    }

    // Sell button
    addBtn(
      tower.type !== 'obelisk' ? 82 : 0,
      tower.type !== 'obelisk' ? 66 : 78,
      'sell',
      ICONS.sell,
      'Sell',
      `+${refund}`,
      false,
      () => {
        this.callbacks.onSellTower(tower.id);
        this.close();
      },
      () => showTip('Sell Tower', `Refunds 75% of total invested Blood (+${refund}).`),
      75
    );
  }

  private renderVillageCard(state: GameState, building: VillageBuildingEntity): void {
    const def = VILLAGE_DEFS[building.type];
    const card = document.createElement('div');
    card.className = 'civic-card';
    card.addEventListener('click', (e) => e.stopPropagation());

    const flipClass = this.currentClampedY < 260 ? ' flip-down' : '';
    if (flipClass) card.classList.add('flip-down');

    const pipHtml = `
      <span class="civic-pips" aria-label="Level ${building.level} of 2">
        <span class="civic-pip${building.level >= 1 ? ' filled' : ''}"></span>
        <span class="civic-pip${building.level >= 2 ? ' filled' : ''}"></span>
      </span>
    `;

    const currentIncome =
      building.level === 2
        ? def.lv2.incomePerWave
        : building.level === 1
        ? def.lv1.incomePerWave
        : 0;

    if (building.level >= 2) {
      card.innerHTML = `
        <div class="civic-head">
          <span class="civic-icon-box">${getVillageIcon(building.type)}</span>
          <div class="civic-head-text">
            <h3 class="gothic-title">${def.name}</h3>
            <div class="civic-meta-row">${pipHtml}<span class="civic-income-chip tabular">+${currentIncome}/W</span></div>
          </div>
        </div>
        <p>${def.description}</p>
        <div class="civic-tier-box active">
          <span class="civic-tier-tag">MAX · LV.2</span>
          <span class="civic-perk-line">${def.lv2.perkLabel}</span>
        </div>
        <button class="civic-action-btn maxed" disabled>Sanctum Complete</button>
      `;
    } else {
      const nextLv = building.level === 0 ? 1 : 2;
      const nextStats = nextLv === 1 ? def.lv1 : def.lv2;
      const canAfford = state.blood >= nextStats.cost;
      const currentBlock =
        building.level === 1
          ? `<div class="civic-tier-box current">
              <span class="civic-tier-tag">CURRENT · LV.1</span>
              <span class="civic-perk-cur">${def.lv1.perkLabel}</span>
            </div>`
          : '';

      card.innerHTML = `
        <div class="civic-head">
          <span class="civic-icon-box">${getVillageIcon(building.type)}</span>
          <div class="civic-head-text">
            <h3 class="gothic-title">${def.name}</h3>
            <div class="civic-meta-row">${pipHtml}<span class="civic-income-chip tabular">+${nextStats.incomePerWave}/W</span></div>
          </div>
        </div>
        <p>${def.description}</p>
        ${currentBlock}
        <div class="civic-tier-box next">
          <span class="civic-tier-tag">${building.level === 0 ? 'CONSTRUCT · LV.1' : 'NEXT · LV.2'}</span>
          <span class="civic-perk-line">${nextStats.perkLabel}</span>
        </div>
        <button class="civic-action-btn" ${canAfford ? '' : 'disabled'}>
          ${building.level === 0 ? 'Construct' : 'Upgrade Lv.2'} · ${nextStats.cost} Blood
        </button>
      `;
      const btn = card.querySelector('button')!;
      btn.addEventListener('click', () => {
        if (!canAfford) return;
        this.callbacks.onUpgradeVillage(building.plotId);
        this.close();
      });
    }

    this.root.appendChild(card);
  }

  public dispose(): void {
    this.close();
    this.root.remove();
  }
}
