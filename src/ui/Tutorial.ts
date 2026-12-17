/**
 * Contextual "how to play" card in the bottom-right corner of the HUD. One tip at a time, each shown once per
 * run: it appears when the move becomes available and leaves after the player tries it (or times out).
 * It lives inside #hud, so it hides together with the HUD during cutscenes, menus and inventory.
 */
export interface TutorialState {
  stage: string;
  x: number;
  z: number;
  hpRatio: number;
  flying: boolean;
  ice: boolean;
  cleave: boolean;
  phoenix: boolean;
  flight: boolean;
  timeReverse: boolean;
}

interface Tip {
  id: string;
  keys: string[];
  title: string;
  lines: string[];
  when: (s: TutorialState) => boolean;
  /** Key codes (or mouse buttons) that count as having tried it. Empty: walking a few metres. */
  tried: string[];
  /** Training lessons stay up for as long as the lesson lasts. */
  sticky?: boolean;
}

const EXPLORE = ['PROLOGUE_YARD_TALK', 'JOURNEY', 'FREE_ROAM'];
const roam = (s: TutorialState) => s.stage === 'JOURNEY' || s.stage === 'FREE_ROAM';

// Order is priority: lessons first, then newly unlocked powers, then the basics.
const TIPS: Tip[] = [
  { id: 'combo', keys: ['LMB ×3'], title: 'ATTACK', lines: ['Click three times for a combo.', 'Hit the training dummy.'],
    when: (s) => s.stage === 'PROLOGUE_TRAIN_COMBO', tried: [], sticky: true },
  { id: 'dodge', keys: ['SHIFT'], title: 'DODGE', lines: ['Tap SHIFT when the bar turns red.', 'Stand close to Father.'],
    when: (s) => s.stage === 'PROLOGUE_TRAIN_DODGE', tried: [], sticky: true },
  { id: 'parry', keys: ['RMB', 'K'], title: 'PARRY', lines: ['Press when the marker reaches the gold zone.'],
    when: (s) => s.stage === 'PROLOGUE_TRAIN_PARRY', tried: [], sticky: true },
  { id: 'flask', keys: ['Q'], title: 'HEAL', lines: ['Health is low. Drink a flask.'],
    when: (s) => s.hpRatio < 0.5 && roam(s), tried: ['KeyQ'] },
  { id: 'air', keys: ['SPACE', 'C', 'SHIFT'], title: 'FLIGHT', lines: ['SPACE up · C down', 'SHIFT for an aerial dash.', 'Press F again to land.'],
    when: (s) => s.flying, tried: ['ShiftLeft', 'ShiftRight', 'KeyC'] },
  { id: 'wings', keys: ['F'], title: 'FLY', lines: ['Spread the Seraphic Wings.'],
    when: (s) => s.flight && roam(s), tried: ['KeyF'] },
  { id: 'ice', keys: ['1'], title: 'GLACIAL', lines: ['Cast ice. It costs Aether.'],
    when: (s) => s.ice && roam(s), tried: ['Digit1'] },
  { id: 'cleave', keys: ['2', 'DRAG'], title: 'DIMENSION CLEAVE', lines: ['Hold 2 and drag up to 3 cuts.', 'Release to slice.'],
    when: (s) => s.cleave && roam(s), tried: ['Digit2'] },
  { id: 'phoenix', keys: ['3'], title: 'PHOENIX', lines: ['Unleash the phoenix flame.'],
    when: (s) => s.phoenix && roam(s), tried: ['Digit3'] },
  { id: 'time', keys: ['T'], title: 'TIME REVERSE', lines: ['Hold T to rewind the last seconds.'],
    when: (s) => s.timeReverse && roam(s), tried: ['KeyT', 'Digit4'] },
  { id: 'move', keys: ['WASD'], title: 'MOVE', lines: ['Hold SHIFT to sprint.', 'The camera follows the mouse.'],
    when: (s) => EXPLORE.includes(s.stage) || s.stage === 'PROLOGUE_HOUSE_FREE', tried: [] },
  { id: 'jump', keys: ['SPACE', 'SHIFT'], title: 'JUMP & DODGE', lines: ['SPACE to jump.', 'Tap SHIFT to dodge.'],
    when: (s) => EXPLORE.includes(s.stage), tried: ['Space'] },
  { id: 'lock', keys: ['TAB', 'I', 'E'], title: 'LOCK ON · BAG', lines: ['TAB locks on to an enemy.', 'I opens the bag, E interacts.'],
    when: roam, tried: ['Tab', 'KeyI'] },
];

const CSS = `
#hud .tutorial { right: var(--right); bottom: calc(var(--bottom) + 130px); width: 224px; transform-origin: bottom right; padding: 9px 12px 10px;
  background: #14100ce0; border: 1px solid var(--gold); border-radius: 9px; box-shadow: 0 3px 10px #0008;
  opacity: 0; translate: 12px 0; transition: opacity .3s, translate .3s }
#hud .tutorial.shown { opacity: 1; translate: 0 0 }
#hud .tutorial kbd { display: inline-block; min-width: 28px; margin-right: 4px; padding: 4px 7px; text-align: center;
  font: 600 12px/1 system-ui, sans-serif; color: #fff1cf; border: 1px solid var(--gold); border-radius: 5px }
#hud .tutorial h4 { margin: 6px 0 2px; font-size: 15px; color: #ffdf88 }
#hud .tutorial p { margin: 0; font: 12px/1.45 system-ui, sans-serif; color: #f4ead2 }
#hud .hints { display: none } /* the tutorial card teaches the controls */
@media (max-width: 760px) { #hud .tutorial { width: 190px; bottom: calc(var(--bottom) + 200px); scale: .85 } }`;

export class Tutorial {
  private readonly el = document.createElement('section');
  private readonly seen = new Set<string>();
  private readonly pressed = new Set<string>();
  private tip: Tip | null = null;
  private age = 0;
  private leaving = 0;
  private gap = 0;
  private walked = 0;
  private lastX = 0;
  private lastZ = 0;

  constructor(private readonly hud: HTMLElement) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    this.el.className = 'tutorial';
    this.el.setAttribute('aria-live', 'polite');
    hud.append(this.el);
    addEventListener('keydown', (e) => this.pressed.add(e.code));
  }

  update(dt: number, s: TutorialState): void {
    if (s.stage === 'TITLE') { // a new run teaches again
      this.seen.clear();
      this.close(false);
      return;
    }
    const step = Math.hypot(s.x - this.lastX, s.z - this.lastZ);
    this.lastX = s.x;
    this.lastZ = s.z;
    if (this.hud.hidden) { this.pressed.clear(); return; }

    const tip = this.tip;
    // A lesson or a more urgent tip replaces whatever is up.
    const next = TIPS.find((t) => !this.seen.has(t.id) && t.when(s));
    if (tip && next && next !== tip && TIPS.indexOf(next) < TIPS.indexOf(tip) && (next.sticky || next.id === 'air' || next.id === 'flask')) {
      this.close(false);
    }
    if (!this.tip) {
      this.gap -= dt;
      if (next && (this.gap <= 0 || next.sticky)) this.open(next);
      this.pressed.clear();
      return;
    }

    const t = this.tip;
    this.age += dt;
    if (step < 2) this.walked += step; // ignore teleports
    if (!t.when(s)) {
      this.close(!t.sticky && this.age > 2);
    } else if (!t.sticky) {
      const tried = t.id === 'move' ? this.walked > 6 : t.tried.some((k) => this.pressed.has(k));
      if (tried && !this.leaving) this.leaving = 1.8;
      if (this.leaving) this.leaving -= dt;
      if ((this.leaving < 0 && this.age > 3) || this.age > 14) this.close(true);
    }
    this.pressed.clear();
  }

  private open(tip: Tip): void {
    this.tip = tip;
    this.age = this.leaving = this.walked = 0;
    this.el.innerHTML = `${tip.keys.map((k) => `<kbd>${k}</kbd>`).join('')}<h4>${tip.title}</h4>${tip.lines.map((l) => `<p>${l}</p>`).join('')}`;
    this.el.classList.add('shown');
  }

  private close(done: boolean): void {
    if (!this.tip) return;
    if (done) this.seen.add(this.tip.id);
    this.tip = null;
    this.leaving = 0;
    this.gap = 1.2;
    this.el.classList.remove('shown');
  }
}
