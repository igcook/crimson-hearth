import * as THREE from 'three';
import './ui/styles.css';
import { SoundEngine } from './audio/sfx';
import { GAME_CONFIG, SPELL_DEFS, WARCAMP_STAGE_NAMES } from './data/balance';
import { getMapById, MAPS } from './data/maps';
import { PALETTE } from './data/palette';
import { CameraController } from './render/cameraController';
import { RenderEngine } from './render/engine';
import { buildMapScene, type BuiltMapScene } from './render/mapRenderer';
import { MeshFactory } from './render/meshFactory';
import { SceneSync } from './render/sceneSync';
import { VFXManager } from './render/vfxManager';
import { stepCombatSimulation } from './sim/combat';
import {
  buildTower,
  createInitialGameState,
  cycleTowerTargeting,
  sellTower,
  upgradeTower,
  upgradeVillageBuilding,
} from './sim/gameState';
import { MapPathing } from './sim/pathing';
import { canCastSpell, castSpell, updateSpells } from './sim/spells';
import { buildStagingUnits, startWaveEarlyOrNow, updateWaveManager } from './sim/waveManager';
import type { GameState, MapDefinition, SpellId } from './types';
import { GameHUD } from './ui/hud';
import { MapEditorOverlay } from './ui/mapEditor';
import { GameOverlays, loadSavedDifficulty, markMapCompleted } from './ui/overlays';
import { RadialMenu } from './ui/radialMenu';

class CrimsonHearthApp {
  private engine: RenderEngine;
  private cameraCtrl: CameraController;
  private factory: MeshFactory;
  private vfx: VFXManager;
  private sceneSync: SceneSync;
  private audio: SoundEngine;
  private hud: GameHUD;
  private radial: RadialMenu;
  private overlays: GameOverlays;
  private editor: MapEditorOverlay;

  private currentMap: MapDefinition = MAPS[0];
  private difficultyMultiplier = loadSavedDifficulty();
  private pathing!: MapPathing;
  private mapScene: BuiltMapScene | null = null;
  private state!: GameState;

  private armedSpell: SpellId | null = null;
  private cursorGround = new THREE.Vector3();
  private cursorValid = false;
  private raycaster = new THREE.Raycaster();
  private mouseNdc = new THREE.Vector2();

  private rafId = 0;
  private lastFrameMs = 0;
  private accumulator = 0;
  private realTime = 0;

  constructor() {
    const canvasContainer = document.getElementById('canvas-container')!;
    const hudRoot = document.getElementById('hud-root')!;

    this.engine = new RenderEngine(canvasContainer);
    this.cameraCtrl = new CameraController(this.engine);
    this.factory = new MeshFactory();
    this.vfx = new VFXManager(this.engine, hudRoot);
    this.vfx.setMeshFactory(this.factory);
    this.sceneSync = new SceneSync(this.engine.scene, this.factory, this.vfx);
    this.audio = new SoundEngine();
    this.overlays = new GameOverlays(hudRoot);
    this.editor = new MapEditorOverlay(hudRoot, this.cameraCtrl, this.engine.renderer.domElement);

    this.radial = new RadialMenu(hudRoot, this.engine, this.vfx, {
      onBuildTower: (plotId, type) => {
        this.audio.unlock();
        const t = buildTower(this.state, this.currentMap, plotId, type);
        if (t) this.audio.playBuild();
      },
      onUpgradeTower: (towerId, branch) => {
        this.audio.unlock();
        if (upgradeTower(this.state, towerId, branch)) this.audio.playUpgrade();
      },
      onSellTower: (towerId) => {
        this.audio.unlock();
        if (sellTower(this.state, towerId) > 0) this.audio.playSell();
      },
      onCycleTargeting: (towerId) => {
        this.audio.unlock();
        const mode = cycleTowerTargeting(this.state, towerId);
        if (mode) this.hud.showToast(`Targeting: ${mode}`, 1.2);
      },
      onUpgradeVillage: (plotId) => {
        this.audio.unlock();
        if (upgradeVillageBuilding(this.state, plotId)) this.audio.playUpgrade();
      },
      onClose: () => {},
    });

    this.hud = new GameHUD(hudRoot, {
      onStartWave: () => {
        this.audio.unlock();
        if (startWaveEarlyOrNow(this.state, this.pathing, true)) {
          this.radial.close();
        }
      },
      onTogglePause: () => {
        this.audio.unlock();
        this.togglePause();
      },
      onToggleSpeed: () => {
        this.audio.unlock();
        this.toggleSpeed();
      },
      onToggleMute: () => {
        this.audio.unlock();
        this.audio.toggleMute();
      },
      onOpenMapSelect: () => {
        this.audio.unlock();
        this.showTitle();
      },
      onRestart: () => {
        this.audio.unlock();
        this.loadMap(this.currentMap, false);
      },
      onArmSpell: (id) => {
        this.audio.unlock();
        this.armSpell(id);
      },
    });

    this.bindInput();

    // Load Map 1 in title backdrop mode so the full gothic diorama is alive behind the menu
    this.loadMap(MAPS[0], true);

    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame((now) => this.loop(now));
  }

  private loadMap(map: MapDefinition, startInTitle: boolean): void {
    this.radial.close();
    this.vfx.clearAll();
    this.sceneSync.clearAll();
    this.armedSpell = null;
    this.overlays.hideEndModal();

    if (this.mapScene) {
      this.mapScene.dispose();
      this.mapScene = null;
    }

    this.currentMap = map;
    this.engine.applyMapTheme(map.theme ?? 'hollow');
    this.pathing = new MapPathing(map);
    this.mapScene = buildMapScene(map, this.pathing, this.factory);
    this.engine.scene.add(this.mapScene.root);

    this.state = createInitialGameState(map, startInTitle, this.difficultyMultiplier);
    buildStagingUnits(this.state, this.pathing);

    this.cameraCtrl.configure(map.bounds, map.cameraCenter, map.cameraDefaultZoom);
    this.accumulator = 0;

    if (startInTitle) {
      this.overlays.showTitleScreen(this.difficultyMultiplier, (selected, diffMult) => {
        this.audio.unlock();
        this.difficultyMultiplier = diffMult;
        this.overlays.hideTitleScreen();
        this.loadMap(selected, false);
        this.hud.showToast(`${selected.name} (${diffMult.toFixed(2)}x) — Place towers, then Start Wave`, 3.2);
      });
    } else {
      this.overlays.hideTitleScreen();
    }
  }

  private showTitle(): void {
    this.loadMap(getMapById(this.currentMap.id), true);
  }

  private togglePause(): void {
    if (this.state.phase !== 'prep' && this.state.phase !== 'wave') return;
    this.state.simSpeed = this.state.simSpeed === 0 ? 1 : 0;
  }

  private toggleSpeed(): void {
    if (this.state.phase !== 'prep' && this.state.phase !== 'wave') return;
    if (this.state.simSpeed === 0 || this.state.simSpeed === 1) {
      this.state.simSpeed = 2;
    } else if (this.state.simSpeed === 2) {
      this.state.simSpeed = 3;
    } else {
      this.state.simSpeed = 1;
    }
  }

  private armSpell(id: SpellId): void {
    if (this.armedSpell === id) {
      this.armedSpell = null;
      return;
    }
    if (!canCastSpell(this.state, id)) {
      this.hud.showToast(`${SPELL_DEFS[id].name} recharging`, 1.1);
      return;
    }
    this.radial.close();
    this.armedSpell = id;
  }

  private bindInput(): void {
    const dom = this.engine.renderer.domElement;

    dom.addEventListener('pointermove', (e) => {
      const rect = dom.getBoundingClientRect();
      this.mouseNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      this.cursorValid = this.cameraCtrl.raycastGround(e.clientX, e.clientY, this.cursorGround);

      // Hovering warcamp shows upcoming wave card
      if (
        this.mapScene &&
        !this.armedSpell &&
        (this.state.phase === 'prep' || this.state.phase === 'wave')
      ) {
        this.raycaster.setFromCamera(this.mouseNdc, this.engine.camera);
        const hits = this.raycaster.intersectObject(this.mapScene.warcampHitbox, false);
        if (hits.length > 0) {
          this.overlays.showWarcampTooltip(this.state, e.clientX, e.clientY);
        } else {
          this.overlays.hideWarcampTooltip();
        }
      } else {
        this.overlays.hideWarcampTooltip();
      }
    });

    dom.addEventListener('pointerdown', (e) => {
      this.audio.unlock();

      if (e.button === 2) {
        this.armedSpell = null;
        this.radial.close();
        return;
      }

      if (e.button !== 0) return;
      if (this.state.phase !== 'prep' && this.state.phase !== 'wave') return;

      const rect = dom.getBoundingClientRect();
      this.mouseNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );

      // 1. Cast armed spell
      if (this.armedSpell) {
        if (this.cameraCtrl.raycastGround(e.clientX, e.clientY, this.cursorGround)) {
          if (castSpell(this.state, this.pathing, this.armedSpell, this.cursorGround.x, this.cursorGround.z)) {
            this.armedSpell = null;
          }
        }
        return;
      }

      // 2. Editor click hook (?editor=1)
      if (this.editor.isEnabled() && this.cameraCtrl.raycastGround(e.clientX, e.clientY, this.cursorGround)) {
        this.editor.recordClick(this.cursorGround.x, this.cursorGround.z);
        this.vfx.spawnRing(this.cursorGround.x, this.cursorGround.z, 0.8, PALETTE.apothecaryEmerald, 0.4);
      }

      if (!this.mapScene) return;
      this.raycaster.setFromCamera(this.mouseNdc, this.engine.camera);

      // 3. Check tower plots
      const plotHits = this.raycaster.intersectObjects(this.mapScene.plotHitboxes, false);
      if (plotHits.length > 0) {
        const plotId = plotHits[0].object.userData.plotId as string;
        const existing = this.state.towers.find((t) => t.plotId === plotId);
        if (existing) {
          this.radial.openTower(existing.id);
        } else {
          const pDef = this.currentMap.towerPlots.find((p) => p.id === plotId)!;
          this.radial.openEmptyPlot(plotId, pDef.x, pDef.z);
        }
        return;
      }

      // 4. Check village civic plots
      const vHits = this.raycaster.intersectObjects(this.mapScene.villageHitboxes, false);
      if (vHits.length > 0) {
        const vpId = vHits[0].object.userData.villagePlotId as string;
        this.radial.openVillage(vpId);
        return;
      }

      // Clicking empty ground closes radial menu
      this.radial.close();
    });

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      this.audio.unlock();

      if (e.code === 'Escape') {
        this.armedSpell = null;
        this.radial.close();
      } else if (e.code === 'Digit1') {
        this.armSpell('blood_mist');
      } else if (e.code === 'Digit2') {
        this.armSpell('crimson_swoop');
      } else if (e.code === 'Digit3') {
        this.armSpell('blood_eclipse');
      } else if (e.code === 'Digit4') {
        this.armSpell('coven_verdict');
      } else if (e.code === 'Space') {
        e.preventDefault();
        this.togglePause();
      } else if (e.code === 'KeyF') {
        this.toggleSpeed();
      } else if (e.code === 'KeyN') {
        if (this.state.phase === 'prep') {
          startWaveEarlyOrNow(this.state, this.pathing, true);
          this.radial.close();
        }
      } else if (e.code === 'KeyR') {
        this.cameraCtrl.recenter();
      } else if (e.code === 'KeyM') {
        this.audio.toggleMute();
      }
    });
  }

  private processSimEvents(): void {
    if (this.state.events.length === 0) return;
    const events = this.state.events.splice(0, this.state.events.length);

    for (const ev of events) {
      switch (ev.type) {
        case 'tower_built':
          if (ev.x !== undefined && ev.z !== undefined) {
            this.vfx.spawnBurst(ev.x, 0.7, ev.z, 12, 'crimson', 3.4);
            this.vfx.spawnRing(ev.x, ev.z, 1.5, PALETTE.crimson, 0.35);
            this.vfx.spawnConstructionPillar(ev.x, ev.z, PALETTE.crimson);
          }
          break;
        case 'tower_upgraded':
        case 'village_built':
        case 'village_upgraded':
          if (ev.x !== undefined && ev.z !== undefined) {
            this.vfx.spawnBurst(ev.x, 1.2, ev.z, 16, 'gold', 3.8);
            this.vfx.spawnRing(ev.x, ev.z, 2.0, PALETTE.covenGold, 0.45);
            this.vfx.spawnConstructionPillar(ev.x, ev.z, PALETTE.covenGold);
          }
          break;
        case 'tower_sold':
          if (ev.x !== undefined && ev.z !== undefined && ev.label) {
            this.vfx.spawnFloatingText(ev.x, 1.6, ev.z, ev.label, '#ffd166');
            this.vfx.spawnBurst(ev.x, 0.8, ev.z, 10, 'smoke', 2.8);
          }
          break;
        case 'tower_fired':
          if (ev.kind === 'impale') {
            this.audio.playImpaleFire();
            if (ev.x !== undefined && ev.z !== undefined && ev.targetX !== undefined && ev.targetZ !== undefined) {
              this.vfx.spawnBeam(ev.x, 3.25, ev.z, ev.targetX, 0.72, ev.targetZ, PALETTE.crimsonBright);
            }
          } else if (ev.kind === 'prism_beam') {
            this.audio.playPrismHum(ev.amount ?? 0.5);
          } else if (ev.kind === 'arbalest') {
            this.audio.playArbalestShot();
          } else if (ev.kind === 'spire' || ev.kind === 'bat_roost' || ev.kind === 'reaper_ossuary') {
            this.audio.playSpireFire();
          }
          break;
        case 'tower_suppressed':
          if (ev.x !== undefined && ev.z !== undefined) {
            this.vfx.spawnBurst(ev.x, 2.0, ev.z, 10, 'cyan', 3.4);
            this.vfx.spawnRing(ev.x, ev.z, 1.4, PALETTE.silverBolt, 0.35);
            this.vfx.spawnFloatingText(ev.x, 2.8, ev.z, 'SUPPRESSED!', '#9be4ff');
          }
          break;
        case 'chain_arc':
          this.audio.playChainArc();
          if (ev.chainPoints && ev.chainPoints.length >= 2) {
            this.vfx.spawnChainArc(ev.chainPoints);
          }
          break;
        case 'bone_spike':
          this.audio.playBoneSpike();
          if (ev.x !== undefined && ev.z !== undefined) {
            this.vfx.spawnBoneSpikes(ev.x, ev.z, ev.radius ?? 1.6, ev.kind ?? 'crypt');
          }
          break;
        case 'eclipse_meteor':
          this.audio.playMeteorImpact();
          this.cameraCtrl.addShake(0.24);
          if (ev.x !== undefined && ev.z !== undefined && ev.targetX !== undefined && ev.targetZ !== undefined) {
            this.vfx.spawnEclipseMeteor(ev.x, ev.z, ev.targetX, ev.targetZ, ev.radius ?? 1.9);
          }
          break;
        case 'verdict_nova':
          this.audio.playVerdictBoom();
          this.cameraCtrl.addShake(0.75);
          if (ev.x !== undefined && ev.z !== undefined) {
            this.vfx.spawnVerdictNova(ev.x, ev.z, ev.radius ?? 4.0);
          }
          break;
        case 'boss_spawned':
          this.audio.playBossHorn();
          this.cameraCtrl.addShake(0.45);
          this.hud.showToast(`BOSS: ${ev.label ?? 'GRAND INQUISITOR'} enters the valley!`, 3.6);
          if (ev.x !== undefined && ev.z !== undefined) {
            this.vfx.spawnRing(ev.x, ev.z, 4.5, PALETTE.inquisitorGold, 0.75);
            this.vfx.flashLight(ev.x, 2.4, ev.z, PALETTE.inquisitorGold, 35, 18, 0.55);
          }
          break;
        case 'boss_pulse':
          this.audio.playBossHorn();
          if (ev.x !== undefined && ev.z !== undefined) {
            this.vfx.spawnRing(ev.x, ev.z, ev.radius ?? 6.2, 0xd4a448, 0.65);
            this.vfx.spawnBurst(ev.x, 1.4, ev.z, 14, 'gold', 4.4);
            this.vfx.flashLight(ev.x, 2.0, ev.z, 0xd4a448, 14, 13, 0.3);
          }
          break;
        case 'cauldron_splash':
          this.audio.playCauldronSplash();
          if (ev.x !== undefined && ev.z !== undefined) {
            const isViolet = ev.color === '#a832ff';
            this.vfx.spawnBurst(ev.x, 0.25, ev.z, 12, isViolet ? 'violet' : 'orange', 3.4);
            this.vfx.spawnRing(
              ev.x,
              ev.z,
              ev.radius ?? 2.0,
              isViolet ? PALETTE.clottingViolet : PALETTE.torchFlame,
              0.38
            );
            this.vfx.flashLight(
              ev.x,
              0.9,
              ev.z,
              isViolet ? PALETTE.clottingViolet : PALETTE.torchFlame,
              18,
              9,
              0.22
            );
          }
          break;
        case 'obelisk_pulse':
          if (ev.x !== undefined && ev.z !== undefined) {
            const col =
              ev.kind === 'beacon'
                ? PALETTE.covenGold
                : ev.kind === 'tithe'
                ? PALETTE.crimson
                : PALETTE.clottingViolet;
            this.vfx.spawnRing(ev.x, ev.z, ev.radius ?? 4.2, col, 0.55);
          }
          break;
        case 'enemy_killed':
          this.audio.playBloodHarvest();
          if (ev.x !== undefined && ev.z !== undefined) {
            const isBoss = ev.kind === 'inquisitor';
            this.vfx.spawnBurst(ev.x, isBoss ? 1.2 : 0.65, ev.z, isBoss ? 36 : 10, 'death', isBoss ? 6.8 : 3.8);
            this.vfx.spawnBloodSplatter(ev.x, ev.z, isBoss ? 2.1 : ev.kind === 'knight' ? 1.35 : 0.95);
            if (isBoss) {
              this.cameraCtrl.addShake(0.65);
              this.vfx.spawnRing(ev.x, ev.z, 5.2, PALETTE.inquisitorGold, 0.65);
              this.vfx.flashLight(ev.x, 2.0, ev.z, PALETTE.crimsonBright, 44, 20, 0.5);
            }
            if (ev.amount) {
              this.vfx.spawnFloatingText(ev.x, isBoss ? 2.3 : 1.35, ev.z, `+${ev.amount}`, '#ff6b85', isBoss);
            }
          }
          break;
        case 'enemy_executed':
          if (ev.x !== undefined && ev.z !== undefined) {
            this.vfx.spawnBurst(ev.x, 0.85, ev.z, 18, 'crimson', 5.2);
            this.vfx.spawnFloatingText(
              ev.x,
              1.9,
              ev.z,
              `${ev.label ?? 'EXECUTE!'} +${ev.amount ?? 6}`,
              '#ffd166',
              true
            );
          }
          break;
        case 'blood_tithe_orb':
          if (ev.x !== undefined && ev.z !== undefined) {
            this.vfx.spawnBurst(ev.x, 0.9, ev.z, 5, 'crimson', 2.4);
            this.vfx.spawnFloatingText(ev.x, 1.65, ev.z, 'TITHE', '#ff1e42');
          }
          break;
        case 'enemy_reached_gate':
          this.audio.playGateHit();
          this.cameraCtrl.addShake(0.45);
          this.vfx.spawnBurst(
            this.currentMap.villageGateAnchor.x,
            1.4,
            this.currentMap.villageGateAnchor.z,
            16,
            'orange',
            4.2
          );
          this.vfx.spawnFloatingText(
            this.currentMap.villageGateAnchor.x,
            2.6,
            this.currentMap.villageGateAnchor.z,
            `-${ev.amount ?? 1} HP`,
            '#ff4f6c',
            true
          );
          break;
        case 'footstep_dust':
          if (ev.x !== undefined && ev.z !== undefined) {
            this.vfx.spawnRing(ev.x, ev.z, ev.radius ?? 0.55, 0x8088a0, 0.25);
          }
          break;
        case 'spell_cast':
          if (ev.kind === 'blood_mist' && ev.x !== undefined && ev.z !== undefined) {
            this.audio.playBloodMist();
            this.vfx.spawnBurst(ev.x, 0.45, ev.z, 18, 'crimson', 3.8);
            this.vfx.flashLight(ev.x, 1.8, ev.z, PALETTE.crimson, 24, 13, 0.4);
          } else if (ev.kind === 'crimson_swoop' && ev.x !== undefined && ev.z !== undefined) {
            this.audio.playCrimsonSwoop();
            this.cameraCtrl.addShake(0.58);
            this.vfx.spawnCrimsonSlash(ev.x, ev.z, ev.angle ?? 0);
          } else if (ev.kind === 'blood_eclipse' && ev.x !== undefined && ev.z !== undefined) {
            this.audio.playBloodEclipseCast();
            this.cameraCtrl.addShake(0.35);
            this.vfx.spawnRing(ev.x, ev.z, ev.radius ?? 4.4, PALETTE.crimson, 0.65);
            this.vfx.flashLight(ev.x, 4.2, ev.z, PALETTE.bloodMoon, 38, 22, 0.55);
          }
          break;
        case 'wave_start':
          this.audio.playWarcampHorn(this.state.warcampStage);
          this.hud.showToast(`Wave ${ev.amount} — ${ev.label ?? ''}`, 2.4);
          break;
        case 'warcamp_upgrade':
          if (ev.stage) {
            this.hud.showToast(
              `Warcamp Fortified: ${WARCAMP_STAGE_NAMES[ev.stage]}!`,
              3.4
            );
          }
          break;
        case 'income_popup':
          if (ev.label) {
            this.vfx.spawnFloatingText(
              this.currentMap.villageGateAnchor.x,
              3.2,
              this.currentMap.villageGateAnchor.z,
              ev.label,
              ev.color ?? '#ffd166',
              true
            );
          }
          break;
        case 'victory':
          this.audio.playVictory();
          this.radial.close();
          markMapCompleted(this.currentMap.id);
          this.overlays.showEndModal(
            this.state,
            true,
            () => this.loadMap(this.currentMap, false),
            () => this.showTitle()
          );
          break;
        case 'defeat':
          this.audio.playDefeat();
          this.radial.close();
          this.overlays.showEndModal(
            this.state,
            false,
            () => this.loadMap(this.currentMap, false),
            () => this.showTitle()
          );
          break;
        default:
          break;
      }
    }
  }

  private loop(nowMs: number): void {
    this.rafId = requestAnimationFrame((t) => this.loop(t));
    const rawDt = Math.min(GAME_CONFIG.MAX_FRAME_DT, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.realTime += rawDt;

    // Camera stays responsive even while paused or on title screen
    this.cameraCtrl.update(rawDt);

    // Subtle slow sway on title screen for cinematic ambience
    if (this.state.phase === 'title') {
      // keep map centered nicely
    }

    // Fixed-timestep simulation loop
    const simMult = this.state.phase === 'prep' || this.state.phase === 'wave' ? this.state.simSpeed : 0;
    if (simMult > 0) {
      this.accumulator += rawDt * simMult;
      while (this.accumulator >= GAME_CONFIG.FIXED_DT) {
        this.accumulator -= GAME_CONFIG.FIXED_DT;
        this.state.elapsedTime += GAME_CONFIG.FIXED_DT;
        updateSpells(this.state, GAME_CONFIG.FIXED_DT);
        updateWaveManager(this.state, this.pathing, GAME_CONFIG.FIXED_DT);
        stepCombatSimulation(this.state, this.pathing, GAME_CONFIG.FIXED_DT);
      }
    }

    this.processSimEvents();

    // Update spell targeting reticle
    if (this.armedSpell && this.cursorValid) {
      const def = SPELL_DEFS[this.armedSpell];
      const angle =
        this.armedSpell === 'crimson_swoop'
          ? this.pathing.findNearestRoadTangent(this.cursorGround.x, this.cursorGround.z).angle
          : 0;
      this.vfx.updateSpellReticle(
        this.armedSpell,
        this.cursorGround.x,
        this.cursorGround.z,
        def.radius,
        angle
      );
    } else {
      this.vfx.updateSpellReticle(null, 0, 0, 1);
    }

    if (this.mapScene) {
      this.sceneSync.sync(this.state, this.currentMap, this.mapScene, this.engine.camera, this.realTime, rawDt);
    }
    this.vfx.update(rawDt);
    this.hud.update(this.state, this.armedSpell, this.audio.isMuted(), rawDt);
    this.radial.update(this.state);

    this.engine.render();
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.mapScene?.dispose();
    this.sceneSync.dispose();
    this.vfx.dispose();
    this.factory.dispose();
    this.cameraCtrl.dispose();
    this.radial.dispose();
    this.hud.dispose();
    this.overlays.dispose();
    this.editor.dispose();
    this.engine.dispose();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new CrimsonHearthApp();
});
