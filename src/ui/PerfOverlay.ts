import type { EngineStats, Quality } from '../core/Engine';
import { bus } from '../core/EventBus';

/** F3 Live Performance & WebGL Telemetry Overlay with inline Quality Preset toggle. */
export class PerfOverlay {
  private readonly el: HTMLDivElement;
  private readonly textEl: HTMLPreElement;
  private visible = false;
  private activeZone = 'Village of Home';

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'eb-panel';
    this.el.style.cssText =
      'position:fixed;bottom:16px;left:16px;padding:10px 14px;display:none;z-index:60;' +
      'pointer-events:auto;font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#ffe09e;min-width:215px;';

    this.textEl = document.createElement('pre');
    this.textEl.style.cssText = 'margin:0 0 8px 0;line-height:1.45;';
    this.el.appendChild(this.textEl);

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:4px;';
    for (const q of ['SMOOTH', 'HIGH', 'ULTRA'] as Quality[]) {
      const btn = document.createElement('button');
      btn.className = 'eb-btn secondary';
      btn.style.cssText = 'padding:3px 7px;font-size:10px;letter-spacing:0.08em;';
      btn.textContent = q;
      btn.onclick = () => bus.emit('system:quality', { quality: q });
      row.appendChild(btn);
    }
    this.el.appendChild(row);
    root.appendChild(this.el);

    bus.on('story:zoneChanged', ({ name }) => {
      this.activeZone = name;
    });
  }

  toggle(): void {
    this.visible = !this.visible;
    this.el.style.display = this.visible ? 'block' : 'none';
  }

  update(stats: EngineStats): void {
    if (!this.visible) return;
    const drawWarn = stats.drawCalls > 140 ? ' [!]' : ' [OK]';
    this.textEl.textContent =
      `FPS:        ${stats.fps.toFixed(0)} (${stats.frameMs.toFixed(1)} ms)\n` +
      `DRAW CALLS: ${stats.drawCalls}${drawWarn}\n` +
      `TRIANGLES:  ${(stats.triangles / 1000).toFixed(1)}k\n` +
      `DRS SCALE:  ${stats.dpr.toFixed(2)}x (${stats.quality})\n` +
      `ZONE:       ${this.activeZone}`;
  }
}
