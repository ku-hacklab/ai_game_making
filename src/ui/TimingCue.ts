/**
 * Timing bar for father's training: a marker runs toward the hit; press the key while it is inside
 * the bright zone. Replaces the growing ring on the ground, which was hard to read.
 */
const CSS = `
#timing-cue { position: fixed; left: 50%; top: 66%; translate: -50% 0; width: min(420px, 80vw); z-index: 5;
  pointer-events: none; text-align: center; font: 700 22px/1.2 Cinzel, Georgia, serif; color: #fff1cf;
  text-shadow: 0 2px 4px #000; --zone: #ffd24c }
#timing-cue[hidden] { display: none }
#timing-cue .bar { position: relative; height: 26px; margin-top: 8px; border: 2px solid #c8a24a; border-radius: 14px;
  background: #14100cd9; overflow: hidden; box-shadow: 0 3px 10px #000a }
#timing-cue .zone { position: absolute; top: 0; bottom: 0; right: 0; background: var(--zone); opacity: .55 }
#timing-cue .mark { position: absolute; top: 0; bottom: 0; width: 8px; margin-left: -4px; background: #fff; box-shadow: 0 0 10px 3px #fff }
#timing-cue.now .zone { opacity: 1 }
#timing-cue.now .label { color: var(--zone); scale: 1.25 }
#timing-cue .label { transition: scale .08s }`;

export class TimingCue {
  private readonly el = document.createElement('div');
  private readonly label: HTMLElement;
  private readonly zone: HTMLElement;
  private readonly mark: HTMLElement;
  private key = '';
  private start = 1;

  constructor() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    this.el.id = 'timing-cue';
    this.el.hidden = true;
    this.el.innerHTML = '<div class="label"></div><div class="bar"><div class="zone"></div><div class="mark"></div></div>';
    document.body.append(this.el);
    this.label = this.el.querySelector('.label')!;
    this.zone = this.el.querySelector('.zone')!;
    this.mark = this.el.querySelector('.mark')!;
  }

  /** `zone` is the share of the bar (from the right) in which the press counts. */
  show(key: string, zone: number, color: string): void {
    this.key = key;
    this.start = 1 - zone;
    this.el.style.setProperty('--zone', color);
    this.zone.style.width = `${zone * 100}%`;
    this.set(0);
    this.el.hidden = false;
  }

  set(progress: number): void {
    const p = Math.max(0, Math.min(1, progress));
    this.mark.style.left = `${p * 100}%`;
    const now = p >= this.start;
    this.el.classList.toggle('now', now);
    const text = now ? `PRESS ${this.key} NOW!` : `Wait… ${this.key}`;
    if (this.label.textContent !== text) this.label.textContent = text;
  }

  hide(): void {
    this.el.hidden = true;
  }
}
