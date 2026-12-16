import { LORE_TIPS } from '../narrative/DialogueScript';
import { saveSystem } from '../core/SaveSystem';
import { bus } from '../core/EventBus';
import type { Quality } from '../core/Engine';
import type { Difficulty } from '../combat/CombatConstants';
import { DISCOVERED_GLB_KEYS, PROCEDURAL_FALLBACK_KEYS } from '../core/AssetManifest';

export interface MenuCallbacks {
  onNewGame: () => void;
  onContinue: () => void;
  onResume: () => void;
  onOpenInventory?: () => void;
  onReturnTitle: () => void;
  onEnterFreeRoam: () => void;
  onQualityChange: (q: Quality) => void;
  onDifficultyChange: (d: Difficulty) => void;
  onSensitivityChange: (v: number) => void;
  onVolumeChange: (v: number) => void;
}

/**
 * Dark-Fantasy Glassmorphism Menus:
 * - Sleek Loading Screen with live Tripo .glb asset count & lore tips
 * - Title Screen (CONTINUE / NEW GAME / Difficulty / Quality / [I] AI PIPELINE INFO)
 * - Pause Menu (Esc) with Sensitivity, Volume, Quality, Controls Reference, Return to Title
 * - [I] AI Pipeline Info Modal (Architecture, Tripo 33-Asset Pipeline, 60 FPS Stack, Showcase Hotkeys)
 * - Ending Credits Overlay (Continue Free Roam / Return to Title)
 */
export class Menus {
  private readonly loadingEl: HTMLDivElement;
  private readonly loadBarFill: HTMLDivElement;
  private readonly loadStatus: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly continueBtn: HTMLButtonElement;
  private readonly pauseEl: HTMLDivElement;
  private readonly infoEl: HTMLDivElement;
  private readonly creditsEl: HTMLDivElement;
  private readonly creditsRoll: HTMLDivElement;
  private readonly creditsViewport: HTMLDivElement;
  private readonly creditsShade: HTMLDivElement;
  private readonly creditsSkip: HTMLButtonElement;
  private readonly creditsFinal: HTMLDivElement;
  private creditsAnim: Animation | null = null;

  private infoOpen = false;
  private pauseOpen = false;

  constructor(root: HTMLElement, cb: MenuCallbacks) {
    // 1. LOADING SCREEN
    this.loadingEl = document.createElement('div');
    this.loadingEl.style.cssText =
      'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      'background:radial-gradient(circle at 50% 40%, #1c1522 0%, #09070a 72%);z-index:90;pointer-events:auto;transition:opacity 0.6s ease;';
    const tip = LORE_TIPS[Math.floor(Math.random() * LORE_TIPS.length)];
    this.loadingEl.innerHTML = `
      <div style="font-family:var(--font-serif);font-size:36px;letter-spacing:0.28em;color:#ffe09e;text-shadow:0 0 32px rgba(255,180,80,0.4);">EMBERBOUND</div>
      <div style="font-family:var(--font-serif);font-size:13px;letter-spacing:0.42em;color:#b8a386;margin-top:6px;">REWIND THE WORLD</div>
      <div style="width:min(420px,78vw);height:6px;background:rgba(255,255,255,0.08);border:1px solid rgba(229,185,104,0.35);margin-top:32px;overflow:hidden;">
        <div id="eb-load-fill" style="height:100%;width:4%;background:linear-gradient(90deg,#e5b968,#38e8ff);transition:width 0.15s ease;"></div>
      </div>
      <div id="eb-load-status" style="font-size:12px;letter-spacing:0.14em;color:#cbbba0;margin-top:12px;">Baking Procedural PBR Textures & Shaders...</div>
      <div style="max-width:520px;text-align:center;font-size:12px;color:#8e8170;margin-top:34px;line-height:1.6;padding:0 24px;">“${tip}”</div>
    `;
    root.appendChild(this.loadingEl);
    this.loadBarFill = this.loadingEl.querySelector('#eb-load-fill') as HTMLDivElement;
    this.loadStatus = this.loadingEl.querySelector('#eb-load-status') as HTMLDivElement;

    // 2. TITLE SCREEN
    this.titleEl = document.createElement('div');
    this.titleEl.style.cssText =
      'position:fixed;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;' +
      'background:linear-gradient(180deg, rgba(10,8,14,0.22) 0%, rgba(10,8,14,0.68) 100%);z-index:50;pointer-events:auto;';

    const titleBox = document.createElement('div');
    titleBox.style.cssText = 'text-align:center;display:flex;flex-direction:column;align-items:center;gap:14px;';
    titleBox.innerHTML = `
      <div style="font-family:var(--font-serif);font-size:clamp(38px,5.6vw,68px);letter-spacing:0.24em;color:#ffe2a4;text-shadow:0 6px 40px rgba(0,0,0,0.9), 0 0 28px rgba(255,180,75,0.4);">EMBERBOUND</div>
      <div style="font-family:var(--font-serif);font-size:15px;letter-spacing:0.46em;color:#e5c38a;margin-top:-8px;margin-bottom:18px;">REWIND THE WORLD</div>
    `;

    const btnCol = document.createElement('div');
    btnCol.style.cssText = 'display:flex;flex-direction:column;gap:10px;width:270px;';

    this.continueBtn = document.createElement('button');
    this.continueBtn.className = 'eb-btn';
    this.continueBtn.textContent = 'Continue Journey';
    this.continueBtn.onclick = () => cb.onContinue();

    const newBtn = document.createElement('button');
    newBtn.className = 'eb-btn';
    newBtn.textContent = 'New Game';
    newBtn.onclick = () => cb.onNewGame();

    btnCol.append(this.continueBtn, newBtn);

    // Difficulty & Quality selector row
    const opts = document.createElement('div');
    opts.className = 'eb-panel';
    opts.style.cssText = 'margin-top:14px;padding:12px 18px;display:flex;flex-wrap:wrap;gap:18px;justify-content:center;align-items:center;';

    const diffGroup = document.createElement('div');
    diffGroup.style.cssText = 'display:flex;align-items:center;gap:6px;';
    diffGroup.innerHTML = '<span style="font-size:11px;letter-spacing:0.14em;color:#cbbba0;margin-right:4px;">DIFFICULTY</span>';
    const diffBtns: Record<Difficulty, HTMLButtonElement> = {} as Record<Difficulty, HTMLButtonElement>;
    for (const d of ['EMBERBOUND', 'STORY'] as Difficulty[]) {
      const b = document.createElement('button');
      b.className = `eb-btn secondary ${saveSystem.current.difficulty === d ? 'active' : ''}`;
      b.style.padding = '6px 12px';
      b.textContent = d;
      b.onclick = () => {
        Object.values(diffBtns).forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        cb.onDifficultyChange(d);
      };
      diffBtns[d] = b;
      diffGroup.appendChild(b);
    }

    const qualGroup = document.createElement('div');
    qualGroup.style.cssText = 'display:flex;align-items:center;gap:6px;';
    qualGroup.innerHTML = '<span style="font-size:11px;letter-spacing:0.14em;color:#cbbba0;margin-right:4px;">GRAPHICS</span>';
    const qualBtns: Record<Quality, HTMLButtonElement> = {} as Record<Quality, HTMLButtonElement>;
    for (const q of ['SMOOTH', 'HIGH', 'ULTRA'] as Quality[]) {
      const b = document.createElement('button');
      b.className = `eb-btn secondary ${saveSystem.current.quality === q ? 'active' : ''}`;
      b.style.padding = '6px 12px';
      b.textContent = q;
      b.onclick = () => {
        Object.values(qualBtns).forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        cb.onQualityChange(q);
      };
      qualBtns[q] = b;
      qualGroup.appendChild(b);
    }

    opts.append(diffGroup, qualGroup);

    titleBox.append(btnCol, opts);
    this.titleEl.appendChild(titleBox);

    // Subtle hidden corner drawer for Judge / Quick Play boss warps (bottom-right, collapsed by default)
    const warpWrap = document.createElement('div');
    warpWrap.style.cssText =
      'position:fixed;bottom:14px;right:16px;display:flex;flex-direction:column;align-items:flex-end;gap:6px;z-index:55;';

    const quick = document.createElement('div');
    quick.className = 'eb-panel';
    quick.style.cssText =
      'padding:8px 10px;display:none;flex-direction:column;gap:5px;min-width:178px;background:rgba(10,8,14,0.92);';
    quick.innerHTML =
      '<span style="font-size:10px;letter-spacing:0.14em;color:#cbbba0;text-align:center;margin-bottom:2px;">QUICK JUMP</span>';
    const jumps: Array<[string, () => void]> = [
      ['Boss 1 · Frostfang', () => bus.emit('system:warp', { zoneId: 1 })],
      ['Boss 2 · Mantis', () => bus.emit('system:warp', { zoneId: 2 })],
      ['Boss 3 · Phoenix', () => bus.emit('system:warp', { zoneId: 3 })],
      ['Final · Ignis Rex', () => bus.emit('system:warp', { zoneId: 4 })],
      ['Finale · Rewind', () => bus.emit('system:triggerClimax', {})],
      ['[P] AI Pipeline & Controls', () => this.toggleInfoModal()],
    ];
    for (const [label, go] of jumps) {
      const b = document.createElement('button');
      b.className = 'eb-btn secondary';
      b.style.cssText = 'padding:5px 10px;font-size:11px;width:100%;';
      b.textContent = label;
      b.onclick = () => {
        quick.style.display = 'none';
        go();
      };
      quick.appendChild(b);
    }

    const warpToggle = document.createElement('button');
    warpToggle.type = 'button';
    warpToggle.className = 'eb-btn secondary';
    warpToggle.style.cssText =
      'padding:4px 9px;font-size:10px;letter-spacing:0.14em;opacity:0.32;transition:opacity 0.2s;';
    warpToggle.textContent = '✦';
    warpToggle.title = 'Quick Jump';
    warpToggle.onmouseenter = () => { warpToggle.style.opacity = '0.92'; };
    warpToggle.onmouseleave = () => {
      if (quick.style.display === 'none') warpToggle.style.opacity = '0.32';
    };
    warpToggle.onclick = () => {
      const open = quick.style.display !== 'flex';
      quick.style.display = open ? 'flex' : 'none';
      warpToggle.style.opacity = open ? '0.95' : '0.32';
    };

    warpWrap.append(quick, warpToggle);
    this.titleEl.appendChild(warpWrap);
    root.appendChild(this.titleEl);

    // 3. PAUSE MENU (Esc)
    this.pauseEl = document.createElement('div');
    this.pauseEl.style.cssText =
      'position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(6,5,9,0.72);z-index:70;pointer-events:auto;';
    const pCard = document.createElement('div');
    pCard.className = 'eb-panel';
    pCard.style.cssText = 'width:min(460px,90vw);padding:26px 30px;display:flex;flex-direction:column;gap:14px;';
    pCard.innerHTML = `<div style="font-family:var(--font-serif);font-size:24px;letter-spacing:0.22em;color:#ffe09e;text-align:center;">PAUSED</div>`;

    const makeSlider = (label: string, min: number, max: number, step: number, val: number, onChange: (n: number) => void) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:12px;color:#d8cbb6;';
      const sp = document.createElement('span');
      sp.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(val);
      inp.style.width = '180px';
      inp.oninput = () => onChange(parseFloat(inp.value));
      wrap.append(sp, inp);
      return wrap;
    };

    pCard.appendChild(
      makeSlider('Mouse Sensitivity', 0.3, 2.5, 0.05, saveSystem.current.mouseSensitivity, (v) => cb.onSensitivityChange(v)),
    );
    pCard.appendChild(
      makeSlider('Master Volume', 0, 1, 0.05, saveSystem.current.masterVolume, (v) => cb.onVolumeChange(v)),
    );

    const ctrlRef = document.createElement('div');
    ctrlRef.style.cssText =
      'font-size:11px;line-height:1.65;color:#b8aa96;background:rgba(0,0,0,0.3);padding:10px 12px;border-radius:3px;border:1px solid rgba(229,185,104,0.18);';
    ctrlRef.innerHTML =
      `<strong style="color:#ffe09e;">COMBAT:</strong> WASD Move · Shift Dodge/Sprint · Space Jump/Aerial Dash · LMB/J 3-Hit Combo · RMB/K Parry/Ward · Tab/L/MMB Lock-On · Q Flask · I Inventory · E Interact/Absorb<br/>` +
      `<strong style="color:#38e8ff;">POWERS:</strong> [1] Glacial · [2] Dimension Cleave (Drag 1–3 Cuts) · [3] Phoenix · [F] Seraphic Wings · [T] Time Reverse · [R] Restore Scenery<br/>` +
      `<strong style="color:#ff9d5c;">SHOWCASE:</strong> F3 Perf · F5–F8 Boss Warps · F9 Climax & Rebirth · G Free-Fly Inspect`;
    pCard.appendChild(ctrlRef);

    const pBtns = document.createElement('div');
    pBtns.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-top:6px;';
    const resBtn = document.createElement('button');
    resBtn.className = 'eb-btn';
    resBtn.textContent = 'Resume';
    resBtn.onclick = () => cb.onResume();
    const restartBtn = document.createElement('button');
    restartBtn.className = 'eb-btn secondary';
    restartBtn.textContent = 'Restart (Scene 1)';
    restartBtn.onclick = () => {
      this.setPaused(false);
      cb.onNewGame();
    };
    const pBagBtn = document.createElement('button');
    pBagBtn.className = 'eb-btn secondary';
    pBagBtn.textContent = '[I] Inventory & Equipment';
    pBagBtn.onclick = () => {
      this.setPaused(false);
      cb.onOpenInventory?.();
    };
    const pInfoBtn = document.createElement('button');
    pInfoBtn.className = 'eb-btn secondary';
    pInfoBtn.textContent = '[P] AI Pipeline Info';
    pInfoBtn.onclick = () => this.toggleInfoModal();
    const titleBtn = document.createElement('button');
    titleBtn.className = 'eb-btn secondary';
    titleBtn.textContent = 'Return to Title';
    titleBtn.onclick = () => cb.onReturnTitle();
    pBtns.append(resBtn, restartBtn, pBagBtn, pInfoBtn, titleBtn);
    pCard.appendChild(pBtns);
    this.pauseEl.appendChild(pCard);
    root.appendChild(this.pauseEl);

    // 4. [I] AI PIPELINE INFO MODAL
    this.infoEl = document.createElement('div');
    this.infoEl.style.cssText =
      'position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(4,3,8,0.82);z-index:85;pointer-events:auto;';
    const iCard = document.createElement('div');
    iCard.className = 'eb-panel';
    iCard.style.cssText = 'width:min(680px,92vw);max-height:86vh;overflow-y:auto;padding:24px 28px;';
    iCard.innerHTML = `
      <div style="font-family:var(--font-serif);font-size:22px;letter-spacing:0.2em;color:#ffe09e;margin-bottom:14px;">EMBERBOUND — AI PRODUCTION PIPELINE</div>
      <div style="font-size:13px;line-height:1.65;color:#dfd4c2;display:grid;gap:12px;">
        <div><strong style="color:#e5b968;">1. Strict TypeScript + Custom GLSL Architecture:</strong> Modular zero-GC WebGL engine built on Three.js, Vite, EffectComposer, real-time 3D Plane Mesh Slicer, and 30Hz 8-second Time Reverse ring buffer.</div>
        <div><strong style="color:#e5b968;">2. Tripo AI 33-Asset Pipeline:</strong> Auto-discovered <strong>${DISCOVERED_GLB_KEYS.length}</strong> Tripo <code>.glb</code> models (Hero, Parents, Wardrobe, 4 Evolving Weapons, 5 Boss Models, 4 Fodder Mobs, Shrine, Village House) normalized via <code>Box3</code> + Hybrid Procedural Spring Animator, seamlessly paired with <strong>${PROCEDURAL_FALLBACK_KEYS.length}</strong> sculpted multi-part procedural dark-fantasy environment models.</div>
        <div><strong style="color:#e5b968;">3. Locked 60 FPS WebGL Stack:</strong> Single Sun Shadow snapped to world-space texels (ZERO shadow-casting PointLights), PMREM studio IBL, startup-baked CanvasTextures (zero per-pixel FBM loops), Half-Res Bloom + Single UberPostShader, InstancedMesh streaming (&lt;140 draw calls), and rolling Dynamic Resolution Scaling (DRS).</div>
        <div><strong style="color:#e5b968;">4. Procedural Web Audio DSP:</strong> 100% real-time Web Audio synthesizer (zero external audio files) with 5 adaptive musical states, 24-voice polyphony limiter, and Sakuga Cleave silence/sheathe acoustics.</div>
        <div><strong style="color:#38e8ff;">5. Judge Showcase Hotkeys:</strong> <code>F3</code> Live Perf Overlay · <code>F5</code> Frostfang Drake · <code>F6</code> Astral Mantis (+Ice) · <code>F7</code> Ashen Phoenix (+Cleave) · <code>F8</code> Ignis Rex (+Wings &amp; All Powers) · <code>F9</code> Parents’ Sacrifice &amp; Chrono Rebirth Ending · <code>R</code> Restore Scenery.</div>
      </div>
    `;
    const closeInfo = document.createElement('button');
    closeInfo.className = 'eb-btn';
    closeInfo.style.cssText = 'margin-top:18px;width:100%;';
    closeInfo.textContent = 'Close [P]';
    closeInfo.onclick = () => this.toggleInfoModal(false);
    iCard.appendChild(closeInfo);
    this.infoEl.appendChild(iCard);
    root.appendChild(this.infoEl);

    // 5. ENDING CREDITS — film-style roll inside the letterbox, then the final card + buttons
    this.creditsEl = document.createElement('div');
    this.creditsEl.style.cssText = 'position:fixed;inset:0;display:none;z-index:65;pointer-events:none;';

    const shade = document.createElement('div');
    shade.style.cssText =
      'position:absolute;top:10vh;bottom:10vh;right:0;width:46vw;' +
      'background:linear-gradient(90deg, rgba(6,5,9,0) 0%, rgba(6,5,9,0.55) 38%, rgba(6,5,9,0.72) 100%);';
    this.creditsShade = shade;

    const viewport = document.createElement('div');
    viewport.style.cssText =
      'position:absolute;top:10vh;bottom:10vh;right:4vw;width:min(520px,38vw);overflow:hidden;' +
      '-webkit-mask-image:linear-gradient(180deg,transparent 0%,#000 14%,#000 86%,transparent 100%);' +
      'mask-image:linear-gradient(180deg,transparent 0%,#000 14%,#000 86%,transparent 100%);';
    this.creditsRoll = document.createElement('div');
    this.creditsRoll.style.cssText = 'position:absolute;left:0;right:0;top:0;text-align:center;will-change:transform;';
    this.creditsRoll.innerHTML = buildCreditsHtml();
    viewport.appendChild(this.creditsRoll);
    this.creditsViewport = viewport;

    this.creditsSkip = document.createElement('button');
    this.creditsSkip.className = 'eb-btn secondary';
    this.creditsSkip.textContent = 'Skip Credits ▸';
    this.creditsSkip.style.cssText =
      'position:absolute;left:3vw;bottom:calc(10vh + 14px);pointer-events:auto;padding:6px 14px;font-size:12px;opacity:0.7;';
    this.creditsSkip.onclick = () => this.creditsAnim?.finish();

    this.creditsFinal = document.createElement('div');
    this.creditsFinal.style.cssText =
      'position:absolute;top:10vh;bottom:10vh;left:0;right:0;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      'text-align:center;opacity:0;transition:opacity 1.6s ease;pointer-events:none;' +
      'background:radial-gradient(ellipse at 50% 55%, rgba(6,5,9,0.62) 0%, rgba(6,5,9,0.25) 55%, rgba(6,5,9,0) 80%);';
    this.creditsFinal.innerHTML = `
      <div style="font-family:var(--font-serif);font-size:clamp(26px,3.4vw,44px);letter-spacing:0.26em;color:#ffe2a4;text-shadow:0 4px 28px #000;">THE WORLD IS REBORN</div>
      <div style="font-family:var(--font-serif);font-size:13px;letter-spacing:0.22em;color:#d6c5ab;margin:10px 0 6px;">EMBERBOUND: REWIND THE WORLD · KU HACKLAB TEAM 03</div>
      <div style="font-family:var(--font-serif);font-style:italic;font-size:14px;color:#bfae93;margin:0 0 26px;">Thank you for playing.</div>
    `;
    const cBtns = document.createElement('div');
    cBtns.style.cssText = 'display:flex;gap:14px;justify-content:center;flex-wrap:wrap;';
    const roamBtn = document.createElement('button');
    roamBtn.className = 'eb-btn';
    roamBtn.textContent = 'Continue Free Roam (All Powers)';
    roamBtn.onclick = () => cb.onEnterFreeRoam();
    const backBtn = document.createElement('button');
    backBtn.className = 'eb-btn secondary';
    backBtn.textContent = 'Return to Title';
    backBtn.onclick = () => cb.onReturnTitle();
    cBtns.append(roamBtn, backBtn);
    this.creditsFinal.appendChild(cBtns);

    this.creditsEl.append(shade, viewport, this.creditsSkip, this.creditsFinal);
    root.appendChild(this.creditsEl);
  }

  updateLoading(loaded: number, total: number, currentKey: string): void {
    const pct = total > 0 ? Math.round((loaded / total) * 100) : 100;
    this.loadBarFill.style.width = `${Math.max(4, pct)}%`;
    this.loadStatus.textContent = `Loading Tripo 3D Assets (${loaded} / ${total}) — ${currentKey}`;
  }

  hideLoading(): void {
    this.loadingEl.style.opacity = '0';
    setTimeout(() => {
      this.loadingEl.style.display = 'none';
    }, 550);
  }

  showTitle(show: boolean): void {
    this.titleEl.style.display = show ? 'flex' : 'none';
    this.continueBtn.style.display = saveSystem.hasExistingSave() ? 'block' : 'none';
  }

  setPaused(paused: boolean): void {
    this.pauseOpen = paused;
    this.pauseEl.style.display = paused ? 'flex' : 'none';
  }

  get isPaused(): boolean {
    return this.pauseOpen;
  }

  toggleInfoModal(force?: boolean): void {
    this.infoOpen = force !== undefined ? force : !this.infoOpen;
    this.infoEl.style.display = this.infoOpen ? 'flex' : 'none';
  }

  showCredits(show: boolean): void {
    this.creditsAnim?.cancel();
    this.creditsAnim = null;
    this.creditsFinal.style.opacity = '0';
    this.creditsFinal.style.pointerEvents = 'none';
    this.creditsEl.style.display = show ? 'block' : 'none';
    if (!show) return;
    this.creditsShade.style.opacity = '1';
    this.creditsViewport.style.visibility = 'visible';
    this.creditsSkip.style.display = 'block';
    const vh = this.creditsViewport.clientHeight;
    const h = this.creditsRoll.scrollHeight;
    const pxPerSec = 46;
    this.creditsAnim = this.creditsRoll.animate(
      [{ transform: `translateY(${vh}px)` }, { transform: `translateY(${-h}px)` }],
      { duration: ((vh + h) / pxPerSec) * 1000, easing: 'linear', fill: 'forwards' },
    );
    this.creditsAnim.onfinish = () => {
      this.creditsViewport.style.visibility = 'hidden';
      this.creditsShade.style.transition = 'opacity 1.2s ease';
      this.creditsShade.style.opacity = '0';
      this.creditsSkip.style.display = 'none';
      this.creditsFinal.style.opacity = '1';
      this.creditsFinal.style.pointerEvents = 'auto';
    };
  }
}

/** Team credits (roles summarised from the git history). Edit names/roles here. */
const CREDITS: { section: string; entries: { name: string; roles: string[] }[] }[] = [
  {
    section: 'Team 03 · KU HACKLAB',
    entries: [
      {
        name: 'MyNameIsBBB',
        roles: ['Technical Lead', 'Hero Rig & Character Animation', 'Combat Prototype & Training Duel', 'Inventory, Equipment & HUD', 'Field Mobs & Frostfang Encounter', 'Performance & Asset Optimisation'],
      },
      {
        name: 'Theerawit Waithayawan',
        roles: ['World & Rendering Lead', 'Open World, Terrain & Shaders', 'Boss Fights & Spell VFX', 'Seraphic Flight & Wings', 'Finale, Rewind & Ending Cinematics', 'Audio Integration & Polish'],
      },
      {
        name: 'Tanawat599',
        roles: ['Gameplay Systems', 'Progression, Loot & Chests', 'Roaming Enemies & Respawn', 'Projectile VFX', 'World Builds v1 – v8'],
      },
      {
        name: 'zawedut',
        roles: ['Cinematics & Audio', 'Opening Cutscene Direction', 'Music, SFX & Voice Assets', 'Open World & Content Planning'],
      },
    ],
  },
  {
    section: 'AI Collaborators',
    entries: [
      { name: 'Claude Code', roles: ['Anthropic'] },
      { name: 'Codex', roles: ['OpenAI'] },
      { name: 'Antigravity · Gemini', roles: ['Google'] },
    ],
  },
  {
    section: 'Art & Sound',
    entries: [
      { name: '3D Models', roles: ['Generated with Tripo', 'Rigged & animated procedurally in code'] },
      { name: 'Original Score', roles: ['Composed from team prompts with Gemini'] },
    ],
  },
  {
    section: 'Built With',
    entries: [{ name: 'three.js · TypeScript · Vite', roles: ['Web Audio API · no game engine'] }],
  },
  {
    section: 'Special Thanks',
    entries: [{ name: 'KU HACKLAB', roles: ['Bangkok Bank × MIT Media Lab', 'AI Game Making Hackathon organizers & mentors'] }],
  },
];

function buildCreditsHtml(): string {
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let html = `
    <div style="font-family:var(--font-serif);font-size:30px;letter-spacing:0.22em;color:#ffe2a4;text-shadow:0 3px 20px #000;">EMBERBOUND</div>
    <div style="font-family:var(--font-serif);font-size:13px;letter-spacing:0.4em;color:#d6c5ab;margin:6px 0 4px;">REWIND THE WORLD</div>
    <div style="width:120px;height:1px;margin:22px auto 54px;background:linear-gradient(90deg,transparent,#c9a45c,transparent);"></div>`;
  for (const sec of CREDITS) {
    html += `<div style="font-family:var(--font-serif);font-size:12px;letter-spacing:0.34em;color:#c9a45c;text-transform:uppercase;margin:0 0 22px;">${esc(sec.section)}</div>`;
    for (const e of sec.entries) {
      html += `<div style="margin:0 0 26px;">
        <div style="font-family:var(--font-serif);font-size:21px;letter-spacing:0.08em;color:#fff1d6;text-shadow:0 2px 14px #000;">${esc(e.name)}</div>
        ${e.roles.map((r) => `<div style="font-size:13px;line-height:1.7;letter-spacing:0.06em;color:#cdbda4;text-shadow:0 1px 8px #000;">${esc(r)}</div>`).join('')}
      </div>`;
    }
    html += '<div style="height:40px;"></div>';
  }
  html += `
    <div style="font-family:var(--font-serif);font-style:italic;font-size:15px;line-height:1.8;color:#e9d7b5;margin:30px 0 0;text-shadow:0 2px 14px #000;">
      For every parent who ever stood<br/>between their child and the fire.</div>`;
  return html;
}
