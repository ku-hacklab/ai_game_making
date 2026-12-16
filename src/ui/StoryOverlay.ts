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
  private readonly timers = [0, 0, 0, 0];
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
  }
}
