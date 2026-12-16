import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { STYLE_RANKS, type StyleRankLetter } from '../combat/CombatConstants';
import type { PlayerController } from '../combat/PlayerController';
import type { SliceLineScreen } from '../core/InputManager';
import { Minimap, type MapPoint } from './Minimap';

const _proj = new THREE.Vector3();

export interface SpellHudState {
  iceCd: number;
  iceMax: number;
  cleaveCd: number;
  cleaveMax: number;
  phoenixCd: number;
  phoenixMax: number;
}

/**
 * Diegetic Dark-Fantasy HUD:
 * - Hidden in Act 0 Golden Morning, smoothly fades in at Act 1 Ashes Awakening
 * - Top-Left: HP, Stamina, Aether, Ember Flasks ([Q])
 * - Top-Right: Style Rank Badge (C->SSS) with decay bar & Parents' Grace halo
 * - Bottom-Center: Dynamic Spell & Wing Hotbar (slots appear ONLY as unlocked!) + Boss HP/Posture Bar
 * - Center-Screen: Subtle crosshair, Soulsborne Lock-On diamond reticle, Cleave SVG slash preview,
 *   Boss Title Card, Elemental Overkill Combo Banner, Sparring Step tracker, Subtitles & [E]/[T] Prompts
 */
export class HUDManager {
  private readonly combatLayer: HTMLDivElement;
  private readonly overlayLayer: HTMLDivElement;

  // Bars
  private readonly hpFill: HTMLDivElement;
  private readonly hpText: HTMLSpanElement;
  private readonly stamFill: HTMLDivElement;
  private readonly aetherFill: HTMLDivElement;
  private readonly flaskText: HTMLSpanElement;
  private readonly weaponLabel: HTMLDivElement;

  // Style Rank
  private readonly styleBadge: HTMLDivElement;
  private readonly styleLetter: HTMLDivElement;
  private readonly styleTitle: HTMLDivElement;
  private readonly styleProgress: HTMLDivElement;
  private readonly graceBadge: HTMLDivElement;
  private lastRank: StyleRankLetter = 'C';

  // Spell Hotbar
  private readonly spellBar: HTMLDivElement;
  private readonly spellSlots: Record<'ice' | 'cleave' | 'phoenix' | 'flight' | 'rewind', HTMLDivElement>;

  // Boss Bar & Title Card
  private readonly bossContainer: HTMLDivElement;
  private readonly bossNameEl: HTMLDivElement;
  private readonly bossHpFill: HTMLDivElement;
  private readonly bossPostureFill: HTMLDivElement;
  private readonly bossEggWrap: HTMLDivElement;
  private readonly bossEggFill: HTMLDivElement;
  private readonly bossEggLabel: HTMLDivElement;
  private readonly bossTitleCard: HTMLDivElement;
  private bossTitleTimer = 0;

  // Center Reticle, Subtitles, Objective, Prompts, Sparring, Combo Banner
  private readonly lockReticle: HTMLDivElement;
  private readonly subtitleEl: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly objectiveEl: HTMLDivElement;
  private readonly sparringEl: HTMLDivElement;
  private readonly comboBannerEl: HTMLDivElement;
  private readonly zoneBannerEl: HTMLDivElement;
  private readonly inspectPill: HTMLButtonElement;
  private readonly bagBtn: HTMLButtonElement;
  private readonly minimap: Minimap;
  private readonly sliceSvg: SVGSVGElement;
  onToggleInspectClick?: () => void;
  onOpenBagClick?: () => void;

  private subtitleTimer = 0;
  private comboBannerTimer = 0;
  private zoneBannerTimer = 0;

  constructor(root: HTMLElement) {
    this.combatLayer = document.createElement('div');
    this.combatLayer.style.cssText = 'position:fixed;inset:0;opacity:0;transition:opacity 0.7s ease;pointer-events:none;z-index:15;';
    root.appendChild(this.combatLayer);

    this.overlayLayer = document.createElement('div');
    this.overlayLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:35;';
    root.appendChild(this.overlayLayer);

    // --- TOP-LEFT VITALS ---
    const vitals = document.createElement('div');
    vitals.className = 'eb-panel';
    vitals.style.cssText = 'position:fixed;top:18px;left:18px;padding:12px 16px;width:274px;';

    const makeBar = (label: string, color: string, height = 9) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'margin-bottom:7px;';
      const head = document.createElement('div');
      head.style.cssText = 'display:flex;justify-content:space-between;font-size:10px;letter-spacing:0.14em;color:#cbbba0;margin-bottom:3px;';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const val = document.createElement('span');
      head.append(lbl, val);
      const track = document.createElement('div');
      track.style.cssText = `height:${height}px;background:rgba(255,255,255,0.08);border:1px solid rgba(229,185,104,0.22);border-radius:2px;overflow:hidden;`;
      const fill = document.createElement('div');
      fill.style.cssText = `height:100%;width:100%;background:${color};transition:width 0.08s linear;`;
      track.appendChild(fill);
      wrap.append(head, track);
      vitals.appendChild(wrap);
      return { fill, val };
    };

    const hpBar = makeBar('VITALITY', 'linear-gradient(90deg,#961d28,#e63946)', 11);
    this.hpFill = hpBar.fill;
    this.hpText = hpBar.val;
    const stamBar = makeBar('STAMINA', 'linear-gradient(90deg,#2d7d46,#5cd67d)', 7);
    this.stamFill = stamBar.fill;
    const aetherBar = makeBar('AETHER', 'linear-gradient(90deg,#1d6396,#4be0ff)', 7);
    this.aetherFill = aetherBar.fill;

    const foot = document.createElement('div');
    foot.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-top:8px;padding-top:7px;border-top:1px solid rgba(229,185,104,0.18);';
    this.flaskText = document.createElement('span');
    this.flaskText.style.cssText = 'font-size:12px;color:#ffbd59;font-weight:600;letter-spacing:0.06em;';
    this.weaponLabel = document.createElement('div');
    this.weaponLabel.style.cssText = 'font-family:var(--font-serif);font-size:11px;color:#e5b968;letter-spacing:0.08em;';
    foot.append(this.flaskText, this.weaponLabel);
    vitals.appendChild(foot);

    // Quick-access [I] Inventory & Equipment button integrated cleanly below vitals
    this.bagBtn = document.createElement('button');
    this.bagBtn.className = 'eb-btn secondary';
    this.bagBtn.style.cssText = 'margin-top:8px;width:100%;padding:5px 10px;font-size:11px;letter-spacing:0.16em;';
    this.bagBtn.textContent = '[I] INVENTORY & GEAR';
    this.bagBtn.onclick = () => this.onOpenBagClick?.();
    vitals.appendChild(this.bagBtn);
    this.combatLayer.appendChild(vitals);

    // --- TOP-RIGHT STYLE RANK & MEDIEVAL COMPASS MINIMAP ---
    const topRight = document.createElement('div');
    topRight.style.cssText = 'position:fixed;top:18px;right:18px;display:flex;align-items:flex-start;gap:12px;';

    const compassWrap = document.createElement('div');
    compassWrap.className = 'eb-panel';
    compassWrap.style.cssText =
      'width:126px;height:126px;border-radius:50%;padding:4px;display:grid;place-items:center;' +
      'background:radial-gradient(circle, rgba(218,195,152,0.92) 0%, rgba(164,132,84,0.88) 78%, rgba(48,32,20,0.96) 100%);' +
      'border:2px solid rgba(229,185,104,0.68);';
    const compassCanvas = document.createElement('canvas');
    compassCanvas.style.cssText = 'width:116px;height:116px;border-radius:50%;display:block;';
    compassWrap.appendChild(compassCanvas);
    this.minimap = new Minimap(compassCanvas);

    this.styleBadge = document.createElement('div');
    this.styleBadge.className = 'eb-panel';
    this.styleBadge.style.cssText = 'padding:12px 18px;text-align:center;min-width:128px;';
    this.styleLetter = document.createElement('div');
    this.styleLetter.style.cssText = 'font-family:var(--font-serif);font-size:38px;font-weight:700;line-height:1;color:#9fb4c7;';
    this.styleLetter.textContent = 'C';
    this.styleTitle = document.createElement('div');
    this.styleTitle.style.cssText = 'font-size:10px;letter-spacing:0.24em;color:#cbbba0;margin-top:2px;';
    this.styleTitle.textContent = 'SPARK';
    const sTrack = document.createElement('div');
    sTrack.style.cssText = 'height:4px;background:rgba(255,255,255,0.1);margin-top:8px;border-radius:2px;overflow:hidden;';
    this.styleProgress = document.createElement('div');
    this.styleProgress.style.cssText = 'height:100%;width:0%;background:#ffd966;';
    sTrack.appendChild(this.styleProgress);
    this.graceBadge = document.createElement('div');
    this.graceBadge.style.cssText = 'margin-top:7px;font-size:10px;letter-spacing:0.12em;color:#ffe09e;display:none;animation:pulseGold 1.8s infinite;';
    this.graceBadge.textContent = '✦ PARENTS’ GRACE';
    this.styleBadge.append(this.styleLetter, this.styleTitle, sTrack, this.graceBadge);
    topRight.append(compassWrap, this.styleBadge);
    this.combatLayer.appendChild(topRight);

    // --- TOP-CENTER OBJECTIVE & ZONE BANNER ---
    this.objectiveEl = document.createElement('div');
    this.objectiveEl.style.cssText =
      'position:fixed;top:16px;left:50%;transform:translateX(-50%);padding:6px 18px;display:none;' +
      'background:rgba(12,10,14,0.62);border:1px solid rgba(229,185,104,0.28);border-radius:2px;' +
      'font-size:12px;letter-spacing:0.12em;color:#f2e2c4;text-transform:uppercase;white-space:nowrap;';
    this.overlayLayer.appendChild(this.objectiveEl);

    this.sparringEl = document.createElement('div');
    this.sparringEl.className = 'eb-panel';
    this.sparringEl.style.cssText =
      'position:fixed;top:56px;left:50%;transform:translateX(-50%);padding:8px 20px;display:none;' +
      'font-family:var(--font-serif);font-size:14px;color:#ffe09e;letter-spacing:0.08em;';
    this.overlayLayer.appendChild(this.sparringEl);

    this.zoneBannerEl = document.createElement('div');
    this.zoneBannerEl.style.cssText =
      'position:fixed;top:19%;left:50%;transform:translateX(-50%);text-align:center;opacity:0;transition:opacity 0.6s ease;' +
      'font-family:var(--font-serif);font-size:28px;letter-spacing:0.26em;color:#ffe2a8;text-shadow:0 4px 26px rgba(0,0,0,0.9);';
    this.overlayLayer.appendChild(this.zoneBannerEl);

    // --- BOSS HP & POSTURE BAR ---
    this.bossContainer = document.createElement('div');
    this.bossContainer.className = 'eb-panel';
    this.bossContainer.style.cssText =
      'position:fixed;bottom:104px;left:50%;transform:translateX(-50%);width:min(620px,82vw);padding:12px 18px;display:none;';
    this.bossNameEl = document.createElement('div');
    this.bossNameEl.style.cssText =
      'font-family:var(--font-serif);font-size:15px;letter-spacing:0.22em;color:#ffe09e;margin-bottom:6px;text-align:center;';
    const bHpTrack = document.createElement('div');
    bHpTrack.style.cssText = 'height:12px;background:rgba(255,255,255,0.08);border:1px solid rgba(229,185,104,0.4);position:relative;overflow:hidden;';
    this.bossHpFill = document.createElement('div');
    this.bossHpFill.style.cssText = 'height:100%;width:100%;background:linear-gradient(90deg,#8b1120,#f03e3e);transition:width 0.1s linear;';
    bHpTrack.appendChild(this.bossHpFill);

    const bPostTrack = document.createElement('div');
    bPostTrack.style.cssText = 'height:5px;background:rgba(255,255,255,0.08);margin-top:5px;overflow:hidden;';
    this.bossPostureFill = document.createElement('div');
    this.bossPostureFill.style.cssText = 'height:100%;width:0%;background:linear-gradient(90deg,#e5b968,#fff0a8);transition:width 0.1s linear;';
    bPostTrack.appendChild(this.bossPostureFill);

    this.bossEggWrap = document.createElement('div');
    this.bossEggWrap.style.cssText = 'margin-top:8px;display:none;';
    this.bossEggLabel = document.createElement('div');
    this.bossEggLabel.style.cssText = 'font-size:11px;letter-spacing:0.16em;color:#ffae42;text-align:center;margin-bottom:3px;';
    const eggTrack = document.createElement('div');
    eggTrack.style.cssText = 'height:7px;background:rgba(255,255,255,0.1);overflow:hidden;';
    this.bossEggFill = document.createElement('div');
    this.bossEggFill.style.cssText = 'height:100%;width:100%;background:linear-gradient(90deg,#ff5518,#ffd24c);';
    eggTrack.appendChild(this.bossEggFill);
    this.bossEggWrap.append(this.bossEggLabel, eggTrack);

    this.bossContainer.append(this.bossNameEl, bHpTrack, bPostTrack, this.bossEggWrap);
    this.combatLayer.appendChild(this.bossContainer);

    // --- ELDEN RING STYLE BOSS TITLE CARD ---
    this.bossTitleCard = document.createElement('div');
    this.bossTitleCard.style.cssText =
      'position:fixed;top:36%;left:50%;transform:translate(-50%,-50%);text-align:center;opacity:0;transition:opacity 0.6s ease;pointer-events:none;';
    this.overlayLayer.appendChild(this.bossTitleCard);

    // --- BOTTOM-CENTER SPELL & WING HOTBAR (Slots appear ONLY when unlocked!) ---
    this.spellBar = document.createElement('div');
    this.spellBar.style.cssText =
      'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);display:flex;gap:10px;align-items:center;';
    const makeSpellSlot = (key: string, title: string, accent: string, cost: string) => {
      const slot = document.createElement('div');
      slot.className = 'eb-panel';
      slot.style.cssText =
        `width:84px;padding:7px 6px;text-align:center;display:none;position:relative;overflow:hidden;border-color:${accent};`;
      slot.innerHTML =
        `<div style="font-size:10px;font-weight:700;color:${accent};letter-spacing:0.12em;">[${key}]</div>` +
        `<div style="font-family:var(--font-serif);font-size:10px;color:#f3eadb;margin-top:2px;">${title}</div>` +
        `<div style="font-size:9px;color:#9bb0c4;margin-top:2px;">${cost}</div>` +
        `<div class="cd-mask" style="position:absolute;inset:0;background:rgba(5,4,8,0.72);display:none;place-items:center;font-size:15px;font-weight:700;color:#fff;"></div>`;
      this.spellBar.appendChild(slot);
      return slot;
    };
    this.spellSlots = {
      ice: makeSpellSlot('1', 'GLACIAL', '#7fd4ff', '25 AE'),
      cleave: makeSpellSlot('2', 'CLEAVE', '#38e8ff', '35 AE'),
      phoenix: makeSpellSlot('3', 'PHOENIX', '#ff7b38', '40 AE'),
      flight: makeSpellSlot('F', 'WINGS', '#ffd966', 'FLY'),
      rewind: makeSpellSlot('T', 'REWIND', '#6be8ff', 'HOLD'),
    };
    this.combatLayer.appendChild(this.spellBar);

    // --- LOCK-ON DIAMOND RETICLE & SUBTLE CROSSHAIR ---
    const crosshair = document.createElement('div');
    crosshair.style.cssText =
      'position:fixed;left:50%;top:50%;width:4px;height:4px;border-radius:50%;background:rgba(255,230,180,0.45);transform:translate(-50%,-50%);';
    this.combatLayer.appendChild(crosshair);

    this.lockReticle = document.createElement('div');
    this.lockReticle.style.cssText =
      'position:fixed;width:24px;height:24px;border:2px solid #ffe08a;transform:translate(-50%,-50%) rotate(45deg);' +
      'box-shadow:0 0 14px rgba(255,224,138,0.9);display:none;';
    this.combatLayer.appendChild(this.lockReticle);

    // --- DIMENSION CLEAVE INTERACTIVE DRAG PREVIEW SVG ---
    this.sliceSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.sliceSvg.setAttribute('viewBox', '0 0 1000 1000');
    this.sliceSvg.setAttribute('preserveAspectRatio', 'none');
    this.sliceSvg.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:28;display:none;';
    root.appendChild(this.sliceSvg);

    // --- ELEMENTAL OVERKILL COMBO BANNER ---
    this.comboBannerEl = document.createElement('div');
    this.comboBannerEl.style.cssText =
      'position:fixed;top:27%;left:50%;transform:translateX(-50%);text-align:center;opacity:0;transition:opacity 0.35s ease;';
    this.overlayLayer.appendChild(this.comboBannerEl);

    // --- INTERACT / EXECUTE / REWIND PROMPT ---
    this.promptEl = document.createElement('div');
    this.promptEl.className = 'eb-panel';
    this.promptEl.style.cssText =
      'position:fixed;bottom:24%;left:50%;transform:translateX(-50%);padding:10px 22px;display:none;' +
      'font-family:var(--font-serif);font-size:15px;letter-spacing:0.18em;color:#ffe09e;text-transform:uppercase;';
    this.overlayLayer.appendChild(this.promptEl);

    // --- ATMOSPHERIC SUBTITLES ---
    this.subtitleEl = document.createElement('div');
    this.subtitleEl.style.cssText =
      'position:fixed;bottom:12.5vh;left:50%;transform:translateX(-50%);max-width:min(760px,86vw);text-align:center;' +
      'padding:10px 22px;background:rgba(8,6,10,0.72);border-top:1px solid rgba(229,185,104,0.3);border-bottom:1px solid rgba(229,185,104,0.3);' +
      'font-family:var(--font-serif);font-size:17px;line-height:1.45;opacity:0;transition:opacity 0.35s ease;';
    this.overlayLayer.appendChild(this.subtitleEl);

    // --- [G] WORLD INSPECT / FREE FLY TOGGLE PILL ---
    this.inspectPill = document.createElement('button');
    this.inspectPill.className = 'eb-btn secondary';
    this.inspectPill.style.cssText =
      'position:fixed;bottom:16px;right:16px;padding:7px 14px;font-size:11px;letter-spacing:0.14em;z-index:40;display:none;';
    this.inspectPill.textContent = '[G] WORLD INSPECT: OFF';
    this.inspectPill.onclick = () => this.onToggleInspectClick?.();
    this.overlayLayer.appendChild(this.inspectPill);

    this.bindEvents();
  }

  private bindEvents(): void {
    bus.on('story:letterbox', ({ active }) => {
      document.body.classList.toggle('cinematic', active);
    });

    bus.on('story:subtitle', ({ speaker, text, duration, color }) => {
      const spk = speaker ? `<div style="font-size:11px;letter-spacing:0.24em;color:${color ?? '#e5b968'};margin-bottom:4px;text-transform:uppercase;">${speaker}</div>` : '';
      this.subtitleEl.innerHTML = `${spk}<div style="color:#f6efe2;">${text}</div>`;
      this.subtitleEl.style.opacity = '1';
      this.subtitleTimer = duration;
    });

    bus.on('story:prompt', ({ visible, key, text, highlight }) => {
      this.promptEl.style.display = visible ? 'block' : 'none';
      if (visible) {
        this.promptEl.innerHTML = `<span style="color:#38e8ff;margin-right:10px;">[${key ?? 'E'}]</span>${text ?? ''}`;
        this.promptEl.style.animation = highlight ? 'pulseGold 1.4s infinite' : 'none';
      }
    });

    bus.on('story:objective', ({ text }) => {
      this.objectiveEl.textContent = text;
      this.objectiveEl.style.display = text ? 'block' : 'none';
    });

    bus.on('story:sparringStep', ({ text }) => {
      this.sparringEl.style.display = text ? 'block' : 'none';
      this.sparringEl.textContent = text;
    });

    bus.on('story:zoneChanged', ({ name }) => {
      this.zoneBannerEl.textContent = name.toUpperCase();
      this.zoneBannerEl.style.opacity = '1';
      this.zoneBannerTimer = 3.2;
    });

    bus.on('combat:styleRank', ({ rank, progress, parentsGraceActive }) => {
      const tier = STYLE_RANKS.find((r) => r.letter === rank) ?? STYLE_RANKS[0];
      this.styleLetter.textContent = tier.letter;
      this.styleLetter.style.color = tier.color;
      this.styleTitle.textContent = tier.title;
      this.styleProgress.style.width = `${Math.round(progress * 100)}%`;
      this.styleProgress.style.background = tier.color;
      this.graceBadge.style.display = parentsGraceActive ? 'block' : 'none';
      if (rank !== this.lastRank) {
        this.lastRank = rank;
        this.styleLetter.style.animation = 'none';
        void this.styleLetter.offsetWidth;
        this.styleLetter.style.animation = 'rankPop 0.35s ease';
      }
    });

    bus.on('boss:intro', ({ name, epithet }) => {
      this.bossNameEl.textContent = `${name} — ${epithet}`;
      this.bossContainer.style.display = 'block';
      this.bossTitleCard.innerHTML =
        `<div style="font-family:var(--font-serif);font-size:40px;letter-spacing:0.24em;color:#ffe09e;text-shadow:0 4px 32px #000;">${name}</div>` +
        `<div style="font-family:var(--font-serif);font-size:16px;letter-spacing:0.28em;color:#d6b88c;margin-top:6px;">${epithet}</div>`;
      this.bossTitleCard.style.opacity = '1';
      this.bossTitleTimer = 2.8;
    });

    bus.on('boss:update', ({ hp, maxHp, posture, maxPosture, eggTimer, eggHp, eggMaxHp }) => {
      this.bossContainer.style.display = hp > 0 ? 'block' : 'none';
      this.bossHpFill.style.width = `${Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100))}%`;
      this.bossPostureFill.style.width = `${Math.max(0, Math.min(100, (posture / Math.max(1, maxPosture)) * 100))}%`;
      if (eggTimer !== undefined && eggTimer > 0 && eggHp !== undefined && eggMaxHp !== undefined) {
        this.bossEggWrap.style.display = 'block';
        this.bossEggLabel.textContent = `SOLAR EGG REBIRTH TRIAL — SHATTER IN ${eggTimer.toFixed(1)}s`;
        this.bossEggFill.style.width = `${Math.max(0, Math.min(100, (eggHp / Math.max(1, eggMaxHp)) * 100))}%`;
      } else {
        this.bossEggWrap.style.display = 'none';
      }
    });

    bus.on('boss:defeated', () => {
      this.bossContainer.style.display = 'none';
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
    this.combatLayer.style.opacity = visible ? '1' : '0';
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
      html += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#38e8ff" stroke-width="5" stroke-opacity="0.7" />`;
      html += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffffff" stroke-width="1.8" />`;
    }
    this.sliceSvg.innerHTML = html;
  }

  update(
    unscaledDt: number,
    player: PlayerController,
    camera: THREE.Camera,
    spellState: SpellHudState,
    camYaw = 0,
    mapPoints: readonly MapPoint[] = [],
  ): void {
    // Update teammate's 20Hz Medieval Compass Minimap
    this.minimap.draw(
      {
        x: player.position.x,
        z: player.position.z,
        yaw: camYaw,
        facing: player.yaw,
        points: mapPoints,
      },
      performance.now(),
    );
    // Vitals
    this.hpFill.style.width = `${Math.max(0, Math.min(100, (player.hp / Math.max(1, player.maxHp)) * 100))}%`;
    this.hpText.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;
    this.stamFill.style.width = `${Math.max(0, Math.min(100, (player.stamina / Math.max(1, player.maxStamina)) * 100))}%`;
    this.aetherFill.style.width = `${Math.max(0, Math.min(100, (player.aether / Math.max(1, player.maxAether)) * 100))}%`;
    this.flaskText.textContent = `[Q] FLASK ×${player.flasks}`;
    this.weaponLabel.textContent = player.currentWeapon.name;

    // Spell slots visibility & cooldown overlay
    const updateSlot = (el: HTMLDivElement, unlocked: boolean, cd: number) => {
      el.style.display = unlocked ? 'block' : 'none';
      const mask = el.querySelector('.cd-mask') as HTMLDivElement | null;
      if (mask) {
        if (cd > 0.05) {
          mask.style.display = 'grid';
          mask.textContent = cd.toFixed(1);
        } else {
          mask.style.display = 'none';
        }
      }
    };
    updateSlot(this.spellSlots.ice, player.unlockedIce, spellState.iceCd);
    updateSlot(this.spellSlots.cleave, player.unlockedCleave, spellState.cleaveCd);
    updateSlot(this.spellSlots.phoenix, player.unlockedPhoenix, spellState.phoenixCd);
    updateSlot(this.spellSlots.flight, player.unlockedFlight, 0);
    updateSlot(this.spellSlots.rewind, player.unlockedTimeReverse, 0);

    // Soulsborne Lock-On 3D->2D Diamond Reticle
    if (player.lockedTarget && player.lockedTarget.alive) {
      _proj.copy(player.lockedTarget.position);
      _proj.y += player.lockedTarget.height * 0.58;
      _proj.project(camera);
      if (_proj.z < 1) {
        const sx = (_proj.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-_proj.y * 0.5 + 0.5) * window.innerHeight;
        this.lockReticle.style.display = 'block';
        this.lockReticle.style.left = `${sx}px`;
        this.lockReticle.style.top = `${sy}px`;
      } else {
        this.lockReticle.style.display = 'none';
      }
    } else {
      this.lockReticle.style.display = 'none';
    }

    // Banner / Subtitle timers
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
    if (this.zoneBannerTimer > 0) {
      this.zoneBannerTimer -= unscaledDt;
      if (this.zoneBannerTimer <= 0) this.zoneBannerEl.style.opacity = '0';
    }
  }
}
