import { bus } from '../core/EventBus';
import type { SliceLineScreen } from '../core/InputManager';

/**
 * Cinematic story layer kept from the world branch: subtitles, letterbox, boss title card,
 * zone banner, sparring tracker, combo banner, Dimension Cleave preview and the [G] inspect pill.
 * Gameplay HUD (vitals, boss bar, minimap, orbs, prompts, objective) lives in ui/Hud.ts.
 */
export class StoryOverlay {
  private readonly layer = document.createElement('div');
  private readonly subtitle: HTMLDivElement;
  private readonly sparring: HTMLDivElement;
  private readonly zone: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly inspect: HTMLButtonElement;
  private readonly slice: SVGSVGElement;
  private readonly fade = document.createElement('div');
  private readonly skip = document.createElement('div');
  private readonly xpWrap = document.createElement('div');
  private readonly xpLevelEl = document.createElement('span');
  private readonly xpTextEl = document.createElement('span');
  private readonly xpFillEl = document.createElement('div');
  private readonly lootToastEl = document.createElement('div');
  private readonly timers = [0, 0, 0, 0, 0];
  onToggleInspectClick?: () => void;

  constructor(root: HTMLElement) {
    this.layer.className = 'story-overlay';
    root.appendChild(this.layer);
    const div = (cls: string) => {
      const el = document.createElement('div');
      el.className = cls;
      this.layer.appendChild(el);
      return el;
    };
    this.subtitle = div('so-subtitle');
    this.sparring = div('so-sparring');
    this.zone = div('so-zone');
    this.title = div('so-title');
    this.banner = div('so-banner');
    this.inspect = document.createElement('button');
    this.inspect.className = 'so-inspect';
    this.inspect.hidden = true;
    this.inspect.onclick = () => this.onToggleInspectClick?.();
    this.layer.appendChild(this.inspect);
    this.setInspectModeActive(false);
    this.skip.className = 'so-skip';
    this.skip.innerHTML = '<span>Hold <kbd>Space</kbd> to skip</span><i><em></em></i>';
    this.layer.appendChild(this.skip);

    // Compact XP & Level bar (bottom-left above vitals)
    this.xpWrap.style.cssText =
      'position:fixed;bottom:14px;left:22px;width:236px;padding:6px 10px;border-radius:3px;' +
      'background:rgba(10,8,14,0.72);border:1px solid rgba(229,185,104,0.34);pointer-events:none;display:none;z-index:32;';
    const xpRow = document.createElement('div');
    xpRow.style.cssText = 'display:flex;justify-content:space-between;font-size:11px;letter-spacing:0.12em;color:#f2e2c4;margin-bottom:4px;';
    this.xpLevelEl.style.cssText = 'font-family:var(--font-serif);color:#ffe09e;font-weight:700;';
    this.xpLevelEl.textContent = 'LV 1';
    this.xpTextEl.style.cssText = 'color:#cbbba0;font-size:10px;';
    this.xpTextEl.textContent = '0 / 40 XP';
    xpRow.append(this.xpLevelEl, this.xpTextEl);
    const xpTrack = document.createElement('div');
    xpTrack.style.cssText = 'height:5px;background:rgba(255,255,255,0.1);border-radius:2px;overflow:hidden;';
    this.xpFillEl.style.cssText = 'height:100%;width:0%;background:linear-gradient(90deg,#e5b968,#52e5ff);transition:width 0.25s ease;';
    xpTrack.appendChild(this.xpFillEl);
    this.xpWrap.append(xpRow, xpTrack);
    this.layer.appendChild(this.xpWrap);

    // Right-side Loot Pickup Toast
    this.lootToastEl.style.cssText =
      'position:fixed;right:24px;top:46%;padding:8px 16px;border-radius:3px;opacity:0;transition:opacity 0.3s ease;' +
      'background:rgba(10,8,14,0.84);border:1px solid rgba(229,185,104,0.45);' +
      'font-family:var(--font-serif);font-size:13px;letter-spacing:0.12em;color:#ffe09e;pointer-events:none;z-index:36;';
    this.layer.appendChild(this.lootToastEl);
    // Radial HOLD ring (HOLD [T] TO REWIND THE WORLD)
    const hold = document.createElement('div');
    hold.style.cssText = 'position:fixed;left:50%;top:62%;translate:-50% -50%;display:none;flex-direction:column;align-items:center;gap:6px;pointer-events:none;z-index:40;' +
      'font-family:var(--font-serif);letter-spacing:0.18em;font-size:12px;color:#ffe9b0;text-shadow:0 0 8px #52e5ff;';
    hold.innerHTML = `<svg width="74" height="74" viewBox="0 0 74 74"><circle cx="37" cy="37" r="31" fill="none" stroke="rgba(255,255,255,0.15)" stroke-width="4"/>
      <circle class="hr" cx="37" cy="37" r="31" fill="none" stroke="url(#hrg)" stroke-width="4" stroke-linecap="round" stroke-dasharray="194.8" stroke-dashoffset="194.8" transform="rotate(-90 37 37)"/>
      <defs><linearGradient id="hrg"><stop offset="0" stop-color="#ffd56b"/><stop offset="1" stop-color="#52e5ff"/></linearGradient></defs>
      <text x="37" y="43" text-anchor="middle" fill="#fff3d0" font-size="16" font-family="serif">T</text></svg><span></span>`;
    root.appendChild(hold);
    const holdArc = hold.querySelector<SVGCircleElement>('.hr')!;
    const holdLabel = hold.querySelector('span')!;
    const holdKey = hold.querySelector('text')!;
    bus.on('story:holdProgress', ({ visible, progress, label, key }) => {
      const k = key ?? 'T';
      if (holdKey.textContent !== k) holdKey.textContent = k;
      hold.style.display = visible ? 'flex' : 'none';
      holdArc.style.strokeDashoffset = String(194.8 * (1 - Math.max(0, Math.min(1, progress))));
      if (label !== undefined && holdLabel.textContent !== label) holdLabel.textContent = label;
    });
    const skipFill = this.skip.querySelector('em')!;
    bus.on('story:skipProgress', ({ visible, progress }) => {
      this.skip.classList.toggle('shown', visible);
      skipFill.style.width = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
    });
    this.fade.className = 'so-fade';
    root.appendChild(this.fade);
    this.slice = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.slice.setAttribute('viewBox', '0 0 1000 1000');
    this.slice.setAttribute('preserveAspectRatio', 'none');
    this.slice.classList.add('so-slice');
    root.appendChild(this.slice);

    const show = (el: HTMLElement, i: number, seconds: number) => {
      el.classList.add('shown');
      this.timers[i] = seconds;
    };
    bus.on('story:letterbox', ({ active }) => document.body.classList.toggle('cinematic', active));
    bus.on('story:subtitle', ({ speaker, text, duration, color }) => {
      this.subtitle.replaceChildren();
      if (!text) {
        this.subtitle.classList.remove('shown');
        this.timers[0] = 0;
        return;
      }
      if (speaker) {
        const s = document.createElement('small');
        s.textContent = speaker;
        if (color) s.style.color = color;
        this.subtitle.appendChild(s);
      }
      this.subtitle.append(text);
      show(this.subtitle, 0, duration);
    });
    bus.on('story:sparringStep', ({ text }) => {
      this.sparring.textContent = text;
      this.sparring.classList.toggle('shown', !!text);
    });
    bus.on('story:zoneChanged', ({ name }) => {
      this.zone.textContent = name;
      show(this.zone, 1, 3.2);
    });
    bus.on('boss:intro', ({ name, epithet }) => {
      this.title.innerHTML = '<b></b><span></span>';
      this.title.children[0].textContent = name;
      this.title.children[1].textContent = epithet;
      show(this.title, 2, 2.8);
    });
    bus.on('vfx:comboBanner', ({ title, subtitle, color }) => {
      this.banner.innerHTML = '<b></b><span></span>';
      (this.banner.children[0] as HTMLElement).style.color = color;
      this.banner.children[0].textContent = title;
      this.banner.children[1].textContent = subtitle;
      show(this.banner, 3, 2.1);
    });

    bus.on('player:xp', ({ level, xp, nextLevelXp }) => {
      this.xpLevelEl.textContent = `LV ${level}`;
      if (level >= 10) {
        this.xpTextEl.textContent = 'MAX LEVEL';
        this.xpFillEl.style.width = '100%';
      } else {
        this.xpTextEl.textContent = `${xp} / ${nextLevelXp} XP`;
        const floors = [0, 40, 100, 180, 280, 400, 540, 700, 880, 1080];
        const floor = floors[Math.max(0, level - 1)] ?? 0;
        const pct = Math.max(0, Math.min(100, ((xp - floor) / Math.max(1, nextLevelXp - floor)) * 100));
        this.xpFillEl.style.width = `${pct.toFixed(1)}%`;
      }
    });

    bus.on('player:levelUp', ({ level }) => {
      this.banner.innerHTML = '<b></b><span></span>';
      (this.banner.children[0] as HTMLElement).style.color = '#ffe09e';
      this.banner.children[0].textContent = `LEVEL ${level}`;
      this.banner.children[1].textContent = '+10 MAX HP · +5% DAMAGE · HEALTH RESTORED';
      show(this.banner, 3, 1.8);
    });

    bus.on('loot:picked', ({ itemId, amount }) => {
      const labels: Record<string, string> = {
        flask: `+${amount} Ember Flask`,
        whetstone: `+${amount} Whetstone`,
        charm: 'Ash Charm (+10 Stamina)',
        soul_orb: `+${amount} XP`,
        ember_shard: 'Ember Shard (+10% HP)',
      };
      this.lootToastEl.textContent = labels[itemId] ?? `+${amount} ${itemId}`;
      this.lootToastEl.style.opacity = '1';
      this.timers[4] = 2.4;
    });
  }

  setXpBarVisible(visible: boolean): void {
    this.xpWrap.style.display = visible ? 'block' : 'none';
  }

  private loading = false;

  /**
   * Loading card between zones: fade the card in, run the heavy swap (teleport, streaming, sky
   * re-bake) behind it, let a dozen frames settle so first-use shader stalls stay hidden, then dissolve.
   */
  transition(title: string, lore: string, work: () => void): void {
    if (this.loading) return;
    this.loading = true;
    const el = this.fade;
    el.innerHTML = '<div class="so-load"><small>Entering</small><b></b><p></p><i><em></em></i></div>';
    el.querySelector('b')!.textContent = title;
    el.querySelector('p')!.textContent = lore;
    el.classList.add('loading');
    el.style.transition = 'opacity .25s ease-out';
    el.style.opacity = '1';
    const frames = (n: number, done: () => void): void => {
      if (n <= 0) done();
      else requestAnimationFrame(() => frames(n - 1, done));
    };
    setTimeout(() => {
      const start = performance.now();
      work();
      frames(12, () => {
        setTimeout(() => {
          el.style.transition = 'opacity .7s ease-in';
          el.style.opacity = '0';
          setTimeout(() => { el.classList.remove('loading'); this.loading = false; }, 700);
        }, Math.max(0, 1100 - (performance.now() - start)));
      });
    }, 280);
  }

  /** Zone transition: cut to black, then dissolve back in (hides teleports and respawns). */
  fadeFromBlack(seconds: number): void {
    const el = this.fade;
    el.style.transition = 'none';
    el.style.opacity = '1';
    void el.offsetWidth;
    el.style.transition = `opacity ${seconds}s ease-in`;
    el.style.opacity = '0';
  }

  setInspectButtonVisible(visible: boolean): void {
    this.inspect.hidden = !visible;
  }

  setInspectModeActive(active: boolean): void {
    this.inspect.classList.toggle('active', active);
    this.inspect.textContent = active ? '[G] Free fly · Space/E up · C down · Shift boost' : '[G] World inspect';
  }

  renderSlicePreview(lines: SliceLineScreen[], active: SliceLineScreen | null): void {
    const all = active ? [...lines, active] : lines;
    this.slice.style.display = all.length ? 'block' : 'none';
    let html = '';
    for (const l of all) {
      const c = `x1="${l.x1 * 1000}" y1="${(1 - l.y1) * 1000}" x2="${l.x2 * 1000}" y2="${(1 - l.y2) * 1000}"`;
      html += `<line ${c} stroke="#38e8ff" stroke-width="5" stroke-opacity="0.7"/><line ${c} stroke="#fff" stroke-width="1.8"/>`;
    }
    this.slice.innerHTML = html;
  }

  update(dt: number): void {
    const els = [this.subtitle, this.zone, this.title, this.banner];
    for (let i = 0; i < 4; i++) {
      if (this.timers[i] <= 0) continue;
      this.timers[i] -= dt;
      if (this.timers[i] <= 0) els[i].classList.remove('shown');
    }
    if (this.timers[4] > 0) {
      this.timers[4] -= dt;
      if (this.timers[4] <= 0) this.lootToastEl.style.opacity = '0';
    }
  }
}
