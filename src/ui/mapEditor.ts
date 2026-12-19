import type { LanePathDef, MapDefinition, PropKind, PropDef, TowerPlotDef } from '../types';

type EditorMode = 'none' | 'waypoint' | 'plot' | 'prop';

const PROP_KINDS: PropKind[] = ['rock', 'deadtree', 'pine', 'lantern', 'ruin', 'mushroom', 'grave', 'stump', 'bush', 'obelisk_ruin'];

export interface EditorDraft {
  waypoints: { laneId: string; x: number; z: number }[];
  plots: { x: number; z: number }[];
  props: { kind: PropKind; x: number; z: number }[];
}

/**
 * Lightweight `?editor=1` coordinate helper. Lets a designer click on the
 * terrain to append path waypoints, tower plots or props to a draft and copy
 * the merged MapDefinition JSON to the clipboard.
 */
export class MapEditor {
  private root: HTMLElement;
  private map: MapDefinition | null = null;
  private mode: EditorMode = 'none';
  private laneId = '';
  private propKind: PropKind = 'rock';
  private draft: EditorDraft = { waypoints: [], plots: [], props: [] };
  private lastWorld: { x: number; z: number } | null = null;
  private statusText = 'Click mode: off (normal play)';

  constructor(root: HTMLElement) {
    this.root = root;
    this.root.innerHTML = `
      <div id="map-editor" class="map-editor panel">
        <div class="ed-head">
          <span class="ed-title">Map Coordinate Editor</span>
          <span class="ed-tag">?editor=1</span>
        </div>
        <div class="ed-mapname" data-ed="mapname">No map loaded</div>
        <div class="ed-section">
          <div class="ed-label">Click Mode</div>
          <div class="ed-modes">
            <button type="button" class="ed-mode active" data-ed-mode="none">Inspect / Play</button>
            <button type="button" class="ed-mode" data-ed-mode="waypoint">Add Path Waypoint</button>
            <button type="button" class="ed-mode" data-ed-mode="plot">Place Tower Plot</button>
            <button type="button" class="ed-mode" data-ed-mode="prop">Place Prop</button>
          </div>
        </div>
        <div class="ed-row">
          <label class="ed-label" for="ed-lane">Lane</label>
          <select id="ed-lane" class="ed-select" data-ed="lane"></select>
        </div>
        <div class="ed-row">
          <label class="ed-label" for="ed-prop">Prop kind</label>
          <select id="ed-prop" class="ed-select" data-ed="prop">${PROP_KINDS.map((k) => `<option value="${k}">${k}</option>`).join('')}</select>
        </div>
        <div class="ed-coords">
          <span class="ed-label">Cursor (world)</span>
          <span class="ed-coordval" data-ed="coords">x —, z —</span>
        </div>
        <div class="ed-counts" data-ed="counts">Waypoints 0 · Plots 0 · Props 0</div>
        <div class="ed-status" data-ed="status">${this.statusText}</div>
        <div class="ed-actions">
          <button type="button" class="ed-btn ed-btn-primary" data-ed-action="copy">Copy Map JSON</button>
          <button type="button" class="ed-btn" data-ed-action="clear">Clear Draft</button>
        </div>
        <textarea class="ed-json" data-ed="json" readonly spellcheck="false" aria-label="Exported map JSON fallback"></textarea>
      </div>
    `;

    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('change', this.onChange);
    this.root.addEventListener('keydown', (e) => {
      // Keep WASD/hotkeys from leaking into the game while typing in the editor.
      e.stopPropagation();
    });
  }

  /** Refresh selectors & draft state after a map is loaded into the editor. */
  setMap(map: MapDefinition): void {
    if (this.map?.id === map.id) return;
    this.map = map;
    this.draft = { waypoints: [], plots: [], props: [] };
    this.laneId = map.paths[0]?.id ?? 'custom_lane';
    const laneSel = this.root.querySelector<HTMLSelectElement>('[data-ed="lane"]')!;
    laneSel.innerHTML = `${map.paths.map((p) => `<option value="${p.id}">${p.id} — ${p.name}</option>`).join('')}<option value="custom_lane">+ new lane: custom_lane</option>`;
    laneSel.value = this.laneId;
    const nameEl = this.root.querySelector<HTMLElement>('[data-ed="mapname"]');
    if (nameEl) nameEl.textContent = `${map.name} (${map.id})`;
    this.refresh();
  }

  private onClick = (e: MouseEvent): void => {
    const target = e.target as HTMLElement;
    const modeBtn = target.closest<HTMLElement>('[data-ed-mode]');
    if (modeBtn) {
      e.stopPropagation();
      this.setMode(modeBtn.dataset.edMode as EditorMode);
      return;
    }
    const actionBtn = target.closest<HTMLElement>('[data-ed-action]');
    if (actionBtn) {
      e.stopPropagation();
      if (actionBtn.dataset.edAction === 'copy') void this.copyJson();
      else if (actionBtn.dataset.edAction === 'clear') this.clearDraft();
      return;
    }
    // Don't let clicks inside the panel fall through to the battlefield.
    e.stopPropagation();
  };

  private onChange = (e: Event): void => {
    const t = e.target as HTMLSelectElement;
    if (t.dataset.ed === 'lane') this.laneId = t.value;
    else if (t.dataset.ed === 'prop') this.propKind = t.value as PropKind;
    e.stopPropagation();
  };

  private setMode(mode: EditorMode): void {
    this.mode = mode;
    this.root.querySelectorAll<HTMLElement>('[data-ed-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.edMode === mode);
    });
    const labels: Record<EditorMode, string> = {
      none: 'Click mode: off (normal play)',
      waypoint: `Click terrain to append waypoint to "${this.laneId}"`,
      plot: 'Click terrain to place a tower plot',
      prop: `Click terrain to place a "${this.propKind}" prop`,
    };
    this.statusText = labels[mode];
    this.refresh();
  }

  getMode(): EditorMode {
    return this.mode;
  }

  /** True when clicks should be consumed by the editor instead of gameplay. */
  isCapturingClicks(): boolean {
    return this.mode !== 'none';
  }

  /** Update live world coordinates under the cursor. */
  updateCursor(x: number | null, z: number | null): void {
    this.lastWorld = x === null || z === null ? null : { x, z };
    const el = this.root.querySelector<HTMLElement>('[data-ed="coords"]');
    if (!el) return;
    el.textContent = x === null || z === null ? 'x —, z —' : `x ${x.toFixed(2)}, z ${z.toFixed(2)}`;
  }

  /** Record a click at world (x, z) using the active mode. Returns true if consumed. */
  recordClick(x: number, z: number): boolean {
    if (this.mode === 'none') return false;
    if (this.mode === 'waypoint') {
      if (!this.laneId) this.laneId = 'custom_lane';
      this.draft.waypoints.push({ laneId: this.laneId, x: round2(x), z: round2(z) });
    } else if (this.mode === 'plot') {
      this.draft.plots.push({ x: round2(x), z: round2(z) });
    } else if (this.mode === 'prop') {
      this.draft.props.push({ kind: this.propKind, x: round2(x), z: round2(z) });
    }
    this.statusText = `Recorded ${this.mode} at (${x.toFixed(2)}, ${z.toFixed(2)})`;
    this.refresh();
    return true;
  }

  clearDraft(): void {
    this.draft = { waypoints: [], plots: [], props: [] };
    this.statusText = 'Draft cleared.';
    this.refresh();
  }

  /** Build the merged MapDefinition containing all draft additions. */
  buildMergedMap(): MapDefinition | null {
    if (!this.map) return null;
    const map = this.map;
    const lanes: LanePathDef[] = map.paths.map((p) => ({ ...p, waypoints: p.waypoints.map((w) => [w[0], w[1]] as [number, number]) }));
    for (const wp of this.draft.waypoints) {
      let lane = lanes.find((l) => l.id === wp.laneId);
      if (!lane) {
        lane = { id: wp.laneId, name: 'Custom Lane', width: 1.5, waypoints: [] };
        lanes.push(lane);
      }
      lane.waypoints.push([wp.x, wp.z]);
    }
    const towerPlots: TowerPlotDef[] = [
      ...map.towerPlots.map((p) => ({ ...p })),
      ...this.draft.plots.map((p, i) => ({ id: `plot_draft_${i + 1}`, x: p.x, z: p.z })),
    ];
    const props: PropDef[] = [
      ...map.props.map((p) => ({ ...p })),
      ...this.draft.props.map((p, i) => ({ kind: p.kind, x: p.x, z: p.z, rotationY: (i % 8) * 0.785 })),
    ];
    return {
      ...map,
      paths: lanes,
      towerPlots,
      props,
      _editorDraft: {
        waypointsAdded: this.draft.waypoints.length,
        plotsAdded: this.draft.plots.length,
        propsAdded: this.draft.props.length,
      },
    } as MapDefinition;
  }

  private refresh(): void {
    const counts = this.root.querySelector<HTMLElement>('[data-ed="counts"]');
    if (counts) {
      counts.textContent = `Waypoints ${this.draft.waypoints.length} · Plots ${this.draft.plots.length} · Props ${this.draft.props.length}`;
    }
    const status = this.root.querySelector<HTMLElement>('[data-ed="status"]');
    if (status) status.textContent = this.statusText;
  }

  private async copyJson(): Promise<void> {
    const merged = this.buildMergedMap();
    if (!merged) {
      this.statusText = 'No map loaded.';
      this.refresh();
      return;
    }
    const json = JSON.stringify(merged, null, 2);
    const ta = this.root.querySelector<HTMLTextAreaElement>('[data-ed="json"]');
    if (ta) ta.value = json;
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(json);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied && ta) {
      try {
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        ta.blur();
      } catch {
        copied = false;
      }
    }
    this.statusText = copied ? 'Map JSON copied to clipboard!' : 'Clipboard blocked — JSON shown in the box below (select & copy).';
    this.refresh();
    void this.lastWorld;
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
