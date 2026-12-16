import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { STYLE_RANKS, type StyleRankLetter } from '../combat/CombatConstants';
import type { PlayerController } from '../combat/PlayerController';
import type { SliceLineScreen } from '../core/InputManager';
import type { MapPoint } from './Minimap';
import type { Inventory } from '../game/Inventory';

const _proj = new THREE.Vector3();

export interface SpellHudState {
  iceCd: number;
  iceMax: number;
  cleaveCd: number;
  cleaveMax: number;
  phoenixCd: number;
  phoenixMax: number;
}

interface SlotDom {
  root: HTMLDivElement;
  cdMask: HTMLDivElement;
  cdText: HTMLDivElement;
  costEl: HTMLDivElement;
}

/**
 * Clean, isolated AAA Dark-Fantasy Diegetic HUD:
 * - Strict pointer-events: none on root & every non-interactive element (NEVER steals mouse clicks)
 * - Centered auto-cleaning Zone Title Banner (0.6s in -> 2.2s hold -> 0.8s out)
 * - Top-Left: HP (with delayed red damage-drain ghost bar), Stamina, Aether, Ember Flask [Q], Bag [I]
 * - Top-Right: Animated Style Rank (C -> SSS) + Parents' Grace halo + Objective whisper + F3 hint
 * - Bottom-Center: 5-slot Spell & Flight Hotbar ([1] Ice, [2] Cleave, [3] Inferno, [F] Flight, [T] Rewind)
 *   with radial cooldown sweep + Boss HP & Posture Bar directly above (only when engaged)
 * - Center: Precision crosshair + Lock-On diamond reticle + [E] / HOLD [T] prompts
 */
export class HUDManager {
  private readonly rootLayer: HTMLDivElement;
  private readonly combatLayer: HTMLDivElement;
  private readonly sliceSvg: SVGSVGElement;

  // Top-Left Vitals
  private readonly hpGhostEl: HTMLDivElement;
  private readonly hpFillEl: HTMLDivElement;
  private readonly hpTextEl: HTMLSpanElement;
  private readonly stamFillEl: HTMLDivElement;
  private readonly aetherFillEl: HTMLDivElement;
  private readonly flaskCountEl: HTMLSpanElement;

  // Top-Right Style & Objective
  private readonly styleLetterEl: HTMLDivElement;
  private readonly styleTitleEl: HTMLDivElement;
  private readonly graceBadgeEl: HTMLDivElement;
  private readonly objectiveEl: HTMLDivElement;

  // Bottom-Center Boss + Spell Hotbar
  private readonly bossBoxEl: HTMLDivElement;
  private readonly bossNameEl: HTMLDivElement;
  private readonly bossHpFillEl: HTMLDivElement;
  private readonly bossPostureFillEl: HTMLDivElement;
  private readonly bossNotchLayer: HTMLDivElement;
  private readonly slots: {
    ice: SlotDom;
    cleave: SlotDom;
    inferno: SlotDom;
    flight: SlotDom;
    rewind: SlotDom;
  };

  // Center / Narrative Overlays
  private readonly crosshairEl: HTMLDivElement;
  private readonly lockReticleEl: HTMLDivElement;
  private readonly zoneBannerEl: HTMLDivElement;
  private readonly zoneNameEl: HTMLDivElement;
  private readonly bossTitleCard: HTMLDivElement;
  private readonly comboBannerEl: HTMLDivElement;
  private readonly sparringEl: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly subtitleEl: HTMLDivElement;
  private readonly inspectPill: HTMLButtonElement;
  private readonly skipHintEl: HTMLDivElement;
  private readonly skipBarFill: HTMLDivElement;

  // Timers & state
  private combatVisible = false;
  private paused = false;
  private ghostHpRatio = 1.0;
  private subtitleTimer = 0;
  private bossTitleTimer = 0;
  private comboBannerTimer = 0;
  private zoneBannerTimer = 0;
  private zoneBannerPhase: 'HIDDEN' | 'SHOW' | 'FADE' = 'HIDDEN';
  private bossEngaged = false;

  onToggleInspectClick?: () => void;
  onOpenBagClick?: () => void;

  constructor(root: HTMLElement, _canvas: HTMLCanvasElement) {
    this.injectHudStyles();

    this.rootLayer = document.createElement('div');
    this.rootLayer.className = 'eb-hud-root';
    root.appendChild(this.rootLayer);

    this.combatLayer = document.createElement('div');
    this.combatLayer.className = 'eb-hud-combat';
    this.combatLayer.style.display = 'none';
    this.rootLayer.appendChild(this.combatLayer);

    // ─── TOP-LEFT: VITALS (HP + Ghost Drain, Stamina, Aether, Flask, Bag) ───
    const vitals = document.createElement('div');
    vitals.className = 'eb-hud-vitals';
    vitals.innerHTML = `
      <div class="eb-vital-row">
        <div class="eb-bar-label"><span>VITALITY</span><span id="eb-hp-num">120 / 120</span></div>
        <div class="eb-bar-track eb-bar-hp">
          <div class="eb-bar-ghost" id="eb-hp-ghost"></div>
          <div class="eb-bar-fill" id="eb-hp-fill"></div>
        </div>
      </div>
      <div class="eb-vital-row">
        <div class="eb-bar-track eb-bar-stam"><div class="eb-bar-fill" id="eb-stam-fill"></div></div>
      </div>
      <div class="eb-vital-row">
        <div class="eb-bar-track eb-bar-aether"><div class="eb-bar-fill" id="eb-aether-fill"></div></div>
      </div>
      <div class="eb-flask-row">
        <div class="eb-flask-pill">
          <span class="eb-key-chip">Q</span>
          <span class="eb-flask-flame">◆</span>
          <span>EMBER FLASK</span>
          <span class="eb-flask-cnt" id="eb-flask-cnt">3</span>
        </div>
        <button class="eb-bag-btn" id="eb-bag-btn" type="button"><span class="eb-key-chip">I</span> BAG</button>
      </div>
    `;
    this.combatLayer.appendChild(vitals);

    this.hpGhostEl = vitals.querySelector('#eb-hp-ghost') as HTMLDivElement;
    this.hpFillEl = vitals.querySelector('#eb-hp-fill') as HTMLDivElement;
    this.hpTextEl = vitals.querySelector('#eb-hp-num') as HTMLSpanElement;
    this.stamFillEl = vitals.querySelector('#eb-stam-fill') as HTMLDivElement;
    this.aetherFillEl = vitals.querySelector('#eb-aether-fill') as HTMLDivElement;
    this.flaskCountEl = vitals.querySelector('#eb-flask-cnt') as HTMLSpanElement;
    const bagBtn = vitals.querySelector('#eb-bag-btn') as HTMLButtonElement;
    bagBtn.onclick = () => this.onOpenBagClick?.();

    // ─── TOP-RIGHT: STYLE RANK, OBJECTIVE WHISPER, F3 HINT ───
    const topRight = document.createElement('div');
    topRight.className = 'eb-hud-topright';
    topRight.innerHTML = `
      <div class="eb-style-card">
        <div class="eb-style-letter" id="eb-style-letter">C</div>
        <div class="eb-style-meta">
          <div class="eb-style-title" id="eb-style-title">SPARK</div>
          <div class="eb-grace-badge" id="eb-grace-badge">✦ PARENTS’ GRACE</div>
        </div>
      </div>
      <div class="eb-obj-whisper" id="eb-obj-whisper"></div>
      <div class="eb-perf-hint">[F3] PERF · [P] INFO · [ESC] PAUSE</div>
    `;
    this.combatLayer.appendChild(topRight);

    this.styleLetterEl = topRight.querySelector('#eb-style-letter') as HTMLDivElement;
    this.styleTitleEl = topRight.querySelector('#eb-style-title') as HTMLDivElement;
    this.graceBadgeEl = topRight.querySelector('#eb-grace-badge') as HTMLDivElement;
    this.objectiveEl = topRight.querySelector('#eb-obj-whisper') as HTMLDivElement;

    // ─── BOTTOM-CENTER: BOSS BAR + 5-SLOT SPELL & FLIGHT HOTBAR ───
    const bottomWrap = document.createElement('div');
    bottomWrap.className = 'eb-hud-bottom';

    this.bossBoxEl = document.createElement('div');
    this.bossBoxEl.className = 'eb-boss-box';
    this.bossBoxEl.style.display = 'none';
    this.bossBoxEl.innerHTML = `
      <div class="eb-boss-header" id="eb-boss-name"></div>
      <div class="eb-boss-hp-track">
        <div class="eb-boss-hp-fill" id="eb-boss-hp-fill"></div>
        <div class="eb-boss-notches" id="eb-boss-notches"></div>
      </div>
      <div class="eb-boss-posture-track">
        <div class="eb-boss-posture-fill" id="eb-boss-posture-fill"></div>
      </div>
    `;
    bottomWrap.appendChild(this.bossBoxEl);

    this.bossNameEl = this.bossBoxEl.querySelector('#eb-boss-name') as HTMLDivElement;
    this.bossHpFillEl = this.bossBoxEl.querySelector('#eb-boss-hp-fill') as HTMLDivElement;
    this.bossPostureFillEl = this.bossBoxEl.querySelector('#eb-boss-posture-fill') as HTMLDivElement;
    this.bossNotchLayer = this.bossBoxEl.querySelector('#eb-boss-notches') as HTMLDivElement;

    const hotbar = document.createElement('div');
    hotbar.className = 'eb-hotbar';
    const mkSlot = (key: string, label: string, glyph: string, cost: string, accent: string): SlotDom => {
      const slot = document.createElement('div');
      slot.className = 'eb-slot locked';
      slot.style.setProperty('--slot-accent', accent);
      slot.innerHTML = `
        <div class="eb-slot-key">${key}</div>
        <div class="eb-slot-glyph">${glyph}</div>
        <div class="eb-slot-label">${label}</div>
        <div class="eb-slot-cost">${cost}</div>
        <div class="eb-slot-cd-mask"></div>
        <div class="eb-slot-cd-text"></div>
      `;
      hotbar.appendChild(slot);
      return {
        root: slot,
        cdMask: slot.querySelector('.eb-slot-cd-mask') as HTMLDivElement,
        cdText: slot.querySelector('.eb-slot-cd-text') as HTMLDivElement,
        costEl: slot.querySelector('.eb-slot-cost') as HTMLDivElement,
      };
    };

    this.slots = {
      ice: mkSlot('1', 'ICE', '❄', '25', '#52e0ff'),
      cleave: mkSlot('2', 'CLEAVE', '✦', '35', '#c066ff'),
      inferno: mkSlot('3', 'INFERNO', '🜂', '40', '#ff7b38'),
      flight: mkSlot('F', 'FLIGHT', '✧', 'WING', '#ffd670'),
      rewind: mkSlot('T', 'REWIND', '↺', 'TIME', '#7ef2ff'),
    };
    bottomWrap.appendChild(hotbar);
    this.combatLayer.appendChild(bottomWrap);

    // ─── CENTER: PRECISION CROSSHAIR & LOCK-ON RETICLE ───
    this.crosshairEl = document.createElement('div');
    this.crosshairEl.className = 'eb-crosshair';
    this.combatLayer.appendChild(this.crosshairEl);

    this.lockReticleEl = document.createElement('div');
    this.lockReticleEl.className = 'eb-lock-reticle';
    this.lockReticleEl.style.display = 'none';
    this.combatLayer.appendChild(this.lockReticleEl);

    // ─── CENTERED AUTO-CLEANING ZONE TITLE BANNER ───
    this.zoneBannerEl = document.createElement('div');
    this.zoneBannerEl.className = 'eb-zone-banner';
    this.zoneBannerEl.innerHTML = `
      <div class="eb-zone-rule"></div>
      <div class="eb-zone-name" id="eb-zone-name"></div>
      <div class="eb-zone-rule"></div>
    `;
    this.zoneNameEl = this.zoneBannerEl.querySelector('#eb-zone-name') as HTMLDivElement;
    this.rootLayer.appendChild(this.zoneBannerEl);

    // ─── BOSS TITLE CARD, COMBO BANNER, SPARRING, PROMPTS, SUBTITLES ───
    this.bossTitleCard = document.createElement('div');
    this.bossTitleCard.className = 'eb-boss-card';
    this.rootLayer.appendChild(this.bossTitleCard);

    this.comboBannerEl = document.createElement('div');
    this.comboBannerEl.className = 'eb-combo-banner';
    this.rootLayer.appendChild(this.comboBannerEl);

    this.sparringEl = document.createElement('div');
    this.sparringEl.className = 'eb-sparring-pill';
    this.rootLayer.appendChild(this.sparringEl);

    this.promptEl = document.createElement('div');
    this.promptEl.className = 'eb-prompt-pill';
    this.rootLayer.appendChild(this.promptEl);

    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'eb-subtitle-bar';
    this.rootLayer.appendChild(this.subtitleEl);

    // Interactive [G] World Inspect pill (ONLY interactive top button)
    this.inspectPill = document.createElement('button');
    this.inspectPill.type = 'button';
    this.inspectPill.className = 'eb-inspect-pill';
    this.inspectPill.textContent = '[G] WORLD INSPECT / FREE FLY';
    this.inspectPill.onclick = () => this.onToggleInspectClick?.();
    this.rootLayer.appendChild(this.inspectPill);

    // Dimension Cleave drag-line SVG overlay
    this.sliceSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.sliceSvg.setAttribute('viewBox', '0 0 1000 1000');
    this.sliceSvg.setAttribute('preserveAspectRatio', 'none');
    this.sliceSvg.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:28;display:none;';
    root.appendChild(this.sliceSvg);

    // Hold [Space] to skip cutscene indicator
    this.skipHintEl = document.createElement('div');
    this.skipHintEl.style.cssText =
      'position:fixed;bottom:3.2vh;right:24px;display:none;z-index:42;padding:7px 14px;' +
      'background:rgba(10,8,14,0.78);border:1px solid rgba(229,185,104,0.38);border-radius:3px;' +
      'font-size:12px;letter-spacing:0.08em;color:#f3e4c8;min-width:190px;';
    this.skipHintEl.innerHTML =
      `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">` +
      `<span>Hold <strong style="color:#ffe09e;">Space</strong> to Skip</span>` +
      `</div>` +
      `<div style="height:4px;background:rgba(255,255,255,0.12);margin-top:6px;border-radius:2px;overflow:hidden;">` +
      `<div class="skip-fill" style="height:100%;width:0%;background:linear-gradient(90deg,#e5b968,#ffe8a8);"></div>` +
      `</div>`;
    this.skipBarFill = this.skipHintEl.querySelector('.skip-fill') as HTMLDivElement;
    this.rootLayer.appendChild(this.skipHintEl);

    this.bindEvents();
  }

  private injectHudStyles(): void {
    if (document.getElementById('eb-hud-clean-css')) return;
    const style = document.createElement('style');
    style.id = 'eb-hud-clean-css';
    style.textContent = `
      .eb-hud-root, .eb-hud-combat {
        position: fixed; inset: 0; pointer-events: none; z-index: 30;
        user-select: none; -webkit-user-select: none;
      }
      .eb-hud-vitals {
        position: fixed; top: 18px; left: 20px; width: 280px;
        display: flex; flex-direction: column; gap: 6px;
        background: linear-gradient(135deg, rgba(10,8,14,0.78), rgba(16,12,20,0.62));
        border: 1px solid rgba(229,185,104,0.28);
        border-radius: 4px; padding: 10px 12px;
        box-shadow: 0 8px 26px rgba(0,0,0,0.48);
        backdrop-filter: blur(6px);
      }
      .eb-vital-row { display: flex; flex-direction: column; gap: 3px; }
      .eb-bar-label {
        display: flex; justify-content: space-between; font-size: 10px;
        letter-spacing: 0.16em; color: #d8c7a8; font-family: var(--font-serif);
      }
      .eb-bar-track {
        position: relative; width: 100%; overflow: hidden;
        background: rgba(8,6,10,0.88); border: 1px solid rgba(255,255,255,0.1);
        border-radius: 2px;
      }
      .eb-bar-hp { height: 11px; }
      .eb-bar-stam { height: 7px; }
      .eb-bar-aether { height: 7px; }
      .eb-bar-ghost {
        position: absolute; inset: 0; width: 100%;
        background: linear-gradient(90deg, #b8292f, #ff6b4a);
        transition: width 0.08s linear;
      }
      .eb-bar-fill { position: relative; height: 100%; width: 100%; }
      .eb-bar-hp .eb-bar-fill { background: linear-gradient(90deg, #8c1722, #e03c3c); }
      .eb-bar-stam .eb-bar-fill { background: linear-gradient(90deg, #277a47, #5cd67f); }
      .eb-bar-aether .eb-bar-fill { background: linear-gradient(90deg, #1a66b8, #4ce2ff); }
      .eb-flask-row {
        display: flex; align-items: center; justify-content: space-between; margin-top: 3px;
      }
      .eb-flask-pill {
        display: inline-flex; align-items: center; gap: 6px;
        font-size: 11px; letter-spacing: 0.12em; color: #f4dfc0;
        font-family: var(--font-serif);
      }
      .eb-flask-flame { color: #ff9a3c; text-shadow: 0 0 8px #ff7b24; }
      .eb-flask-cnt { color: #ffd97a; font-weight: 700; font-size: 13px; }
      .eb-key-chip {
        display: inline-block; padding: 1px 5px; font-size: 10px;
        border: 1px solid rgba(229,185,104,0.45); border-radius: 3px;
        background: rgba(24,18,28,0.85); color: #ffe09e; font-family: ui-monospace, monospace;
      }
      .eb-bag-btn {
        pointer-events: auto; cursor: pointer;
        display: inline-flex; align-items: center; gap: 5px;
        padding: 3px 8px; border-radius: 3px;
        background: rgba(24,18,28,0.82); border: 1px solid rgba(229,185,104,0.34);
        color: #f4dfc0; font-family: var(--font-serif); font-size: 10px; letter-spacing: 0.14em;
        transition: border-color 0.2s, background 0.2s;
      }
      .eb-bag-btn:hover { background: rgba(46,34,50,0.92); border-color: #ffd97a; }

      .eb-hud-topright {
        position: fixed; top: 18px; right: 20px;
        display: flex; flex-direction: column; align-items: flex-end; gap: 6px;
      }
      .eb-style-card {
        display: flex; align-items: center; gap: 10px;
        padding: 6px 14px; border-radius: 4px;
        background: linear-gradient(135deg, rgba(12,9,16,0.8), rgba(22,16,28,0.65));
        border: 1px solid rgba(229,185,104,0.3);
        backdrop-filter: blur(6px);
      }
      .eb-style-letter {
        font-family: var(--font-serif); font-size: 28px; font-weight: 700;
        line-height: 1; color: #c7cbd4; text-shadow: 0 0 14px rgba(255,215,120,0.45);
      }
      .eb-style-meta { display: flex; flex-direction: column; align-items: flex-start; }
      .eb-style-title {
        font-family: var(--font-serif); font-size: 11px; letter-spacing: 0.2em; color: #f2e2c4;
      }
      .eb-grace-badge {
        display: none; font-size: 10px; letter-spacing: 0.14em;
        color: #7ee8ff; text-shadow: 0 0 10px rgba(126,232,255,0.75);
      }
      .eb-obj-whisper {
        max-width: 300px; text-align: right;
        font-family: var(--font-serif); font-size: 12px; letter-spacing: 0.08em;
        color: #f3e2c2; text-shadow: 0 2px 10px rgba(0,0,0,0.92);
      }
      .eb-perf-hint {
        font-size: 10px; letter-spacing: 0.14em; color: rgba(220,204,178,0.68);
        font-family: ui-monospace, monospace; text-shadow: 0 1px 6px rgba(0,0,0,0.9);
      }

      .eb-hud-bottom {
        position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%);
        display: flex; flex-direction: column; align-items: center; gap: 10px;
      }
      .eb-boss-box {
        width: min(560px, 78vw); padding: 8px 14px; border-radius: 4px;
        background: linear-gradient(180deg, rgba(10,7,12,0.82), rgba(16,10,16,0.72));
        border: 1px solid rgba(229,185,104,0.34);
        box-shadow: 0 10px 30px rgba(0,0,0,0.6);
      }
      .eb-boss-header {
        font-family: var(--font-serif); font-size: 13px; letter-spacing: 0.2em;
        color: #ffe2a8; margin-bottom: 5px; text-align: center;
      }
      .eb-boss-hp-track {
        position: relative; height: 11px; background: rgba(10,6,10,0.92);
        border: 1px solid rgba(229,185,104,0.3); border-radius: 2px; overflow: hidden;
      }
      .eb-boss-hp-fill {
        height: 100%; width: 100%;
        background: linear-gradient(90deg, #7c141d, #dc322f, #ff6c3b);
        transition: width 0.08s linear;
      }
      .eb-boss-notches { position: absolute; inset: 0; pointer-events: none; }
      .eb-boss-notch {
        position: absolute; top: 0; bottom: 0; width: 2px;
        background: rgba(255,224,158,0.72);
      }
      .eb-boss-posture-track {
        height: 4px; margin-top: 4px; background: rgba(12,10,14,0.9);
        border-radius: 2px; overflow: hidden;
      }
      .eb-boss-posture-fill {
        height: 100%; width: 0%;
        background: linear-gradient(90deg, #d89b2c, #ffe47a);
        transition: width 0.08s linear;
      }

      .eb-hotbar { display: flex; gap: 8px; align-items: center; }
      .eb-slot {
        position: relative; width: 58px; height: 58px; border-radius: 5px;
        background: linear-gradient(160deg, rgba(14,11,18,0.88), rgba(22,18,28,0.78));
        border: 1px solid color-mix(in srgb, var(--slot-accent, #e5b968) 55%, rgba(255,255,255,0.12));
        box-shadow: 0 6px 18px rgba(0,0,0,0.55);
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        overflow: hidden;
      }
      .eb-slot.locked { opacity: 0.34; filter: grayscale(0.85); }
      .eb-slot.active-glow { box-shadow: 0 0 18px var(--slot-accent); border-color: var(--slot-accent); }
      .eb-slot-key {
        position: absolute; top: 3px; left: 5px; font-size: 9px;
        font-family: ui-monospace, monospace; color: #ffe09e;
      }
      .eb-slot-glyph { font-size: 20px; line-height: 1; color: var(--slot-accent); }
      .eb-slot-label {
        font-family: var(--font-serif); font-size: 8px; letter-spacing: 0.1em;
        color: #ede2cc; margin-top: 2px;
      }
      .eb-slot-cost {
        position: absolute; top: 3px; right: 5px; font-size: 8px;
        color: #82e3ff; font-family: ui-monospace, monospace;
      }
      .eb-slot-cd-mask {
        position: absolute; inset: 0; pointer-events: none; opacity: 0;
      }
      .eb-slot-cd-text {
        position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
        font-family: ui-monospace, monospace; font-size: 14px; font-weight: 700;
        color: #ffffff; text-shadow: 0 2px 8px #000;
      }

      .eb-crosshair {
        position: fixed; top: 50%; left: 50%; width: 6px; height: 6px;
        transform: translate(-50%, -50%) rotate(45deg);
        border: 1px solid rgba(255,232,184,0.65);
        box-shadow: 0 0 6px rgba(0,0,0,0.85);
      }
      .eb-lock-reticle {
        position: fixed; width: 26px; height: 26px;
        transform: translate(-50%, -50%) rotate(45deg);
        border: 2px solid #ffd970;
        box-shadow: 0 0 14px rgba(255,217,112,0.85), inset 0 0 8px rgba(255,217,112,0.45);
      }

      .eb-zone-banner {
        position: fixed; top: 18%; left: 50%; transform: translateX(-50%);
        display: none; flex-direction: column; align-items: center; gap: 8px;
        opacity: 0; transition: opacity 0.6s ease;
        text-align: center; white-space: nowrap;
      }
      .eb-zone-rule {
        width: 240px; height: 1px;
        background: linear-gradient(90deg, transparent, rgba(229,185,104,0.85), transparent);
      }
      .eb-zone-name {
        font-family: var(--font-serif); font-size: 28px; letter-spacing: 0.28em;
        color: #ffe5ad; text-shadow: 0 4px 26px rgba(0,0,0,0.95);
      }

      .eb-boss-card {
        position: fixed; top: 34%; left: 50%; transform: translate(-50%, -50%);
        text-align: center; opacity: 0; transition: opacity 0.55s ease;
      }
      .eb-combo-banner {
        position: fixed; top: 26%; left: 50%; transform: translateX(-50%);
        text-align: center; opacity: 0; transition: opacity 0.35s ease;
      }
      .eb-sparring-pill {
        position: fixed; top: 56px; left: 50%; transform: translateX(-50%);
        display: none; padding: 8px 20px; border-radius: 4px;
        background: rgba(12,9,16,0.82); border: 1px solid rgba(229,185,104,0.38);
        font-family: var(--font-serif); font-size: 13px; letter-spacing: 0.1em; color: #ffe09e;
      }
      .eb-prompt-pill {
        position: fixed; bottom: 23%; left: 50%; transform: translateX(-50%);
        display: none; padding: 9px 22px; border-radius: 4px;
        background: rgba(12,9,16,0.84); border: 1px solid rgba(229,185,104,0.42);
        font-family: var(--font-serif); font-size: 14px; letter-spacing: 0.18em;
        color: #ffe2a8; text-transform: uppercase;
        box-shadow: 0 8px 24px rgba(0,0,0,0.65);
      }
      .eb-subtitle-bar {
        position: fixed; bottom: 13.5vh; left: 50%; transform: translateX(-50%);
        max-width: min(760px, 86vw); text-align: center;
        padding: 10px 22px; background: rgba(8,6,10,0.76);
        border-top: 1px solid rgba(229,185,104,0.34);
        border-bottom: 1px solid rgba(229,185,104,0.34);
        font-family: var(--font-serif); font-size: 16px; line-height: 1.45;
        opacity: 0; transition: opacity 0.35s ease;
      }
      .eb-inspect-pill {
        pointer-events: auto; cursor: pointer; display: none;
        position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
        padding: 5px 14px; border-radius: 4px; z-index: 40;
        background: rgba(12,10,16,0.78); border: 1px solid rgba(229,185,104,0.36);
        color: #ffe2a8; font-family: var(--font-serif); font-size: 10px; letter-spacing: 0.14em;
        transition: background 0.2s, border-color 0.2s;
      }
      .eb-inspect-pill:hover, .eb-inspect-pill.active {
        background: rgba(34,54,68,0.88); border-color: #52e0ff; color: #e8fbff;
      }
    `;
    document.head.appendChild(style);
  }

  private bindEvents(): void {
    bus.on('story:letterbox', ({ active }) => {
      document.body.classList.toggle('cinematic', active);
    });

    bus.on('story:skipProgress', ({ visible, progress }) => {
      this.skipHintEl.style.display = visible ? 'block' : 'none';
      this.skipBarFill.style.width = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
    });

    bus.on('story:subtitle', ({ speaker, text, duration, color }) => {
      const spk = speaker
        ? `<div style="font-size:11px;letter-spacing:0.24em;color:${color ?? '#e5b968'};margin-bottom:4px;text-transform:uppercase;">${speaker}</div>`
        : '';
      this.subtitleEl.innerHTML = `${spk}<div style="color:#f6efe2;">${text}</div>`;
      this.subtitleEl.style.opacity = '1';
      this.subtitleTimer = duration;
    });

    bus.on('story:prompt', ({ visible, key, text, highlight }) => {
      this.promptEl.style.display = visible ? 'block' : 'none';
      if (visible) {
        this.promptEl.innerHTML = `<span style="color:#52e0ff;margin-right:10px;">[${key ?? 'E'}]</span>${text ?? ''}`;
        this.promptEl.style.animation = highlight ? 'pulseGold 1.4s infinite' : 'none';
      }
    });

    bus.on('story:objective', ({ text }) => {
      this.objectiveEl.textContent = text;
    });

    bus.on('story:sparringStep', ({ text }) => {
      this.sparringEl.style.display = text ? 'block' : 'none';
      this.sparringEl.textContent = text;
    });

    bus.on('story:zoneChanged', ({ name }) => {
      this.zoneNameEl.textContent = name.toUpperCase();
      this.zoneBannerEl.style.display = 'flex';
      // Trigger smooth 0.6s fade-in -> 2.2s hold -> 0.8s fade-out with guaranteed cleanup
      this.zoneBannerEl.style.transition = 'opacity 0.6s ease';
      void this.zoneBannerEl.offsetWidth;
      this.zoneBannerEl.style.opacity = '1';
      this.zoneBannerPhase = 'SHOW';
      this.zoneBannerTimer = 2.8;
    });

    bus.on('combat:styleRank', ({ rank, parentsGraceActive }) => {
      const tier = STYLE_RANKS.find((r) => r.letter === (rank as StyleRankLetter)) ?? STYLE_RANKS[0];
      this.styleLetterEl.textContent = tier.letter;
      this.styleLetterEl.style.color = tier.color;
      this.styleTitleEl.textContent = tier.title;
      this.graceBadgeEl.style.display = parentsGraceActive ? 'block' : 'none';
    });

    bus.on('boss:intro', ({ name, epithet, maxHp, phaseThresholds }) => {
      this.bossEngaged = true;
      this.bossBoxEl.style.display = 'block';
      this.bossNameEl.textContent = `${name} — ${epithet}`;
      this.bossHpFillEl.style.width = '100%';
      this.bossPostureFillEl.style.width = '0%';
      this.bossNotchLayer.innerHTML = phaseThresholds
        .map((p) => `<div class="eb-boss-notch" style="left:${Math.round(p * 100)}%;"></div>`)
        .join('');
      this.bossTitleCard.innerHTML =
        `<div style="font-family:var(--font-serif);font-size:40px;letter-spacing:0.24em;color:#ffe09e;text-shadow:0 4px 32px #000;">${name}</div>` +
        `<div style="font-family:var(--font-serif);font-size:15px;letter-spacing:0.28em;color:#d6b88c;margin-top:6px;">${epithet}</div>`;
      this.bossTitleCard.style.opacity = '1';
      this.bossTitleTimer = 2.8;
      void maxHp;
    });

    bus.on('boss:update', ({ hp, maxHp, posture, maxPosture }) => {
      this.bossEngaged = hp > 0;
      this.bossBoxEl.style.display = this.bossEngaged ? 'block' : 'none';
      const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
      const posPct = Math.max(0, Math.min(100, (posture / Math.max(1, maxPosture)) * 100));
      this.bossHpFillEl.style.width = `${hpPct.toFixed(1)}%`;
      this.bossPostureFillEl.style.width = `${posPct.toFixed(1)}%`;
    });

    bus.on('boss:defeated', () => {
      this.bossEngaged = false;
      this.bossBoxEl.style.display = 'none';
    });

    bus.on('boss:executePrompt', ({ visible, label }) => {
      bus.emit('story:prompt', { visible, key: 'E', text: label ?? 'ABSORB SOUL', highlight: true });
    });

    bus.on('vfx:comboBanner', ({ title, subtitle, color }) => {
      this.comboBannerEl.innerHTML =
        `<div style="font-family:var(--font-serif);font-size:30px;letter-spacing:0.22em;color:${color};text-shadow:0 0 26px ${color};">${title}</div>` +
        `<div style="font-size:12px;letter-spacing:0.24em;color:#f5ebd8;margin-top:3px;">${subtitle}</div>`;
      this.comboBannerEl.style.opacity = '1';
      this.comboBannerTimer = 2.1;
    });
  }

  setCombatHudVisible(visible: boolean): void {
    this.combatVisible = visible;
    this.combatLayer.style.display = visible && !this.paused ? 'block' : 'none';
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.combatLayer.style.display = this.combatVisible && !paused ? 'block' : 'none';
  }

  setInspectButtonVisible(visible: boolean): void {
    this.inspectPill.style.display = visible ? 'block' : 'none';
  }

  setInspectModeActive(active: boolean): void {
    this.inspectPill.classList.toggle('active', active);
    this.inspectPill.textContent = active
      ? '[G] FREE FLY INSPECT ON · Space/E Up · C Down · Shift Boost'
      : '[G] WORLD INSPECT / FREE FLY';
  }

  renderSlicePreview(lines: SliceLineScreen[], active: SliceLineScreen | null): void {
    const all = active ? [...lines, active] : lines;
    if (all.length === 0) {
      this.sliceSvg.style.display = 'none';
      return;
    }
    this.sliceSvg.style.display = 'block';
    let html = '';
    for (const l of all) {
      const x1 = l.x1 * 1000;
      const y1 = (1 - l.y1) * 1000;
      const x2 = l.x2 * 1000;
      const y2 = (1 - l.y2) * 1000;
      html += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#38e8ff" stroke-width="5" stroke-opacity="0.72" />`;
      html += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffffff" stroke-width="1.8" />`;
    }
    this.sliceSvg.innerHTML = html;
  }

  private updateSlot(slot: SlotDom, unlocked: boolean, cd: number, maxCd: number, activeGlow = false): void {
    slot.root.classList.toggle('locked', !unlocked);
    slot.root.classList.toggle('active-glow', unlocked && activeGlow);
    if (!unlocked || cd <= 0.05) {
      slot.cdMask.style.opacity = '0';
      slot.cdText.textContent = '';
      return;
    }
    const ratio = Math.min(1, Math.max(0, cd / Math.max(0.1, maxCd)));
    const deg = Math.round(ratio * 360);
    slot.cdMask.style.opacity = '1';
    slot.cdMask.style.background = `conic-gradient(rgba(6,4,10,0.82) ${deg}deg, transparent ${deg}deg)`;
    slot.cdText.textContent = cd.toFixed(1);
  }

  update(
    unscaledDt: number,
    player: PlayerController,
    camera: THREE.Camera,
    spellState: SpellHudState,
    _camYaw = 0,
    _mapPoints: readonly MapPoint[] = [],
    inventory?: Inventory,
  ): void {
    if (this.combatVisible && !this.paused) {
      const hpRatio = Math.max(0, Math.min(1, player.hp / Math.max(1, player.maxHp)));
      if (this.ghostHpRatio > hpRatio) {
        this.ghostHpRatio = Math.max(hpRatio, this.ghostHpRatio - unscaledDt * 0.32);
      } else {
        this.ghostHpRatio = hpRatio;
      }
      this.hpFillEl.style.width = `${(hpRatio * 100).toFixed(1)}%`;
      this.hpGhostEl.style.width = `${(this.ghostHpRatio * 100).toFixed(1)}%`;
      this.hpTextEl.textContent = `${Math.ceil(player.hp)} / ${Math.round(player.maxHp)}`;

      const stamRatio = Math.max(0, Math.min(1, player.stamina / Math.max(1, player.maxStamina)));
      const aetherRatio = Math.max(0, Math.min(1, player.aether / Math.max(1, player.maxAether)));
      this.stamFillEl.style.width = `${(stamRatio * 100).toFixed(1)}%`;
      this.aetherFillEl.style.width = `${(aetherRatio * 100).toFixed(1)}%`;
      const flaskCount = inventory ? inventory.count(inventory.quickSlot ?? 'flask') : player.flasks;
      this.flaskCountEl.textContent = String(flaskCount);

      // 5-Slot Hotbar sync
      this.updateSlot(this.slots.ice, player.unlockedIce, spellState.iceCd, spellState.iceMax);
      this.updateSlot(this.slots.cleave, player.unlockedCleave, spellState.cleaveCd, spellState.cleaveMax);
      this.updateSlot(this.slots.inferno, player.unlockedPhoenix, spellState.phoenixCd, spellState.phoenixMax);
      this.updateSlot(this.slots.flight, player.unlockedFlight, 0, 1, player.flying);
      this.updateSlot(this.slots.rewind, player.unlockedTimeReverse, 0, 1);

      // Lock-on 3D reticle projection
      if (player.lockedTarget && player.lockedTarget.alive) {
        _proj.copy(player.lockedTarget.position);
        _proj.y += player.lockedTarget.height * 0.58;
        _proj.project(camera);
        if (_proj.z < 1 && _proj.z > -1) {
          this.lockReticleEl.style.display = 'block';
          this.lockReticleEl.style.left = `${((_proj.x * 0.5 + 0.5) * 100).toFixed(2)}vw`;
          this.lockReticleEl.style.top = `${((-_proj.y * 0.5 + 0.5) * 100).toFixed(2)}vh`;
        } else {
          this.lockReticleEl.style.display = 'none';
        }
      } else {
        this.lockReticleEl.style.display = 'none';
      }
    }

    // Auto-cleaning timers (guaranteed hide, never stuck)
    if (this.subtitleTimer > 0) {
      this.subtitleTimer -= unscaledDt;
      if (this.subtitleTimer <= 0) this.subtitleEl.style.opacity = '0';
    }
    if (this.bossTitleTimer > 0) {
      this.bossTitleTimer -= unscaledDt;
      if (this.bossTitleTimer <= 0) this.bossTitleCard.style.opacity = '0';
    }
    if (this.comboBannerTimer > 0) {
      this.comboBannerTimer -= unscaledDt;
      if (this.comboBannerTimer <= 0) this.comboBannerEl.style.opacity = '0';
    }
    if (this.zoneBannerPhase === 'SHOW') {
      this.zoneBannerTimer -= unscaledDt;
      if (this.zoneBannerTimer <= 0) {
        this.zoneBannerEl.style.transition = 'opacity 0.8s ease';
        this.zoneBannerEl.style.opacity = '0';
        this.zoneBannerPhase = 'FADE';
        this.zoneBannerTimer = 0.85;
      }
    } else if (this.zoneBannerPhase === 'FADE') {
      this.zoneBannerTimer -= unscaledDt;
      if (this.zoneBannerTimer <= 0) {
        this.zoneBannerEl.style.display = 'none';
        this.zoneBannerPhase = 'HIDDEN';
      }
    }
  }
}
