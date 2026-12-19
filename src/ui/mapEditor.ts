import * as THREE from 'three';
import type { CameraController } from '../render/cameraController';

type EditorMode = 'waypoint' | 'plot' | 'prop';

export class MapEditorOverlay {
  private root: HTMLElement;
  private mode: EditorMode = 'waypoint';
  private waypoints: [number, number][] = [];
  private plots: { id: string; x: number; z: number }[] = [];
  private props: { type: string; x: number; z: number }[] = [];
  private coordEl: HTMLElement;
  private logEl: HTMLElement;
  private active = false;

  constructor(container: HTMLElement, cameraCtrl: CameraController, domCanvas: HTMLElement) {
    this.active = new URLSearchParams(window.location.search).get('editor') === '1';
    this.root = document.createElement('div');
    this.coordEl = document.createElement('div');
    this.logEl = document.createElement('div');

    if (!this.active) return;

    this.root.className = 'map-editor-panel';
    this.root.innerHTML = `
      <h4>Map Editor (?editor=1)</h4>
      <div class="tabular" data-role="coords">x: 0.0, z: 0.0</div>
      <div class="editor-modes">
        <button class="editor-btn active" data-mode="waypoint">Click: Add Path Waypoint</button>
        <button class="editor-btn" data-mode="plot">Click: Place Tower Plot</button>
        <button class="editor-btn" data-mode="prop">Click: Place Prop</button>
      </div>
      <div style="display:flex;gap:6px;">
        <button class="editor-btn" style="flex:1;text-align:center;" data-action="copy">Copy JSON</button>
        <button class="editor-btn" style="text-align:center;" data-action="clear">Clear</button>
      </div>
      <div data-role="log" style="color:var(--text-muted);font-size:10px;">0 pts · 0 plots · 0 props</div>
    `;
    container.appendChild(this.root);

    this.coordEl = this.root.querySelector('[data-role="coords"]')!;
    this.logEl = this.root.querySelector('[data-role="log"]')!;

    this.root.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mode = (btn as HTMLElement).dataset.mode as EditorMode;
        this.root.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    this.root.querySelector('[data-action="copy"]')!.addEventListener('click', () => {
      const json = JSON.stringify(
        { waypoints: this.waypoints, towerPlots: this.plots, props: this.props },
        null,
        2
      );
      void navigator.clipboard?.writeText(json);
      this.logEl.textContent = 'Copied JSON to clipboard!';
    });

    this.root.querySelector('[data-action="clear"]')!.addEventListener('click', () => {
      this.waypoints = [];
      this.plots = [];
      this.props = [];
      this.updateLog();
    });

    const tmpHit = new THREE.Vector3();
    domCanvas.addEventListener('pointermove', (e) => {
      if (cameraCtrl.raycastGround(e.clientX, e.clientY, tmpHit)) {
        this.coordEl.textContent = `x: ${tmpHit.x.toFixed(1)}, z: ${tmpHit.z.toFixed(1)}`;
      }
    });
  }

  public isEnabled(): boolean {
    return this.active;
  }

  public recordClick(x: number, z: number): void {
    if (!this.active) return;
    const rx = Number(x.toFixed(1));
    const rz = Number(z.toFixed(1));
    if (this.mode === 'waypoint') {
      this.waypoints.push([rx, rz]);
    } else if (this.mode === 'plot') {
      this.plots.push({ id: `p_${this.plots.length + 1}`, x: rx, z: rz });
    } else {
      this.props.push({ type: 'rock_cluster', x: rx, z: rz });
    }
    this.updateLog();
  }

  private updateLog(): void {
    this.logEl.textContent = `${this.waypoints.length} pts · ${this.plots.length} plots · ${this.props.length} props`;
  }

  public dispose(): void {
    this.root.remove();
  }
}
