import { Minimap, type MapState, type MapPoint } from './Minimap';
import { icon } from './icons';
import './hud.css';

export interface HudOrb { icon: string; cost: number; cooldown: number }
export interface HudState extends MapState {
  hp: number; maxHP: number; stamina: number; maxStamina: number; aether: number;
  flasks: number; quick: string | null; quickCount: number; orbs: readonly (HudOrb | null)[];
  zone: string; objective: string; prompt: string; lock: boolean; targetX: number; targetY: number;
  boss: boolean; bossName: string; epithet: string; bossHP: number; bossMax: number;
  posture: number; notches: readonly number[]; segments: number;
  hits: number; damage: number; rank: string; time: number;
  paused: boolean; cutscene: boolean;
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const runes: Record<string, string> = {
  Health: 'M12 20 3 11Q0 0 12 6Q24 0 21 11Z',
  Stamina: 'M14 2 5 14H11L10 22 20 9H13Z',
  Aether: 'M12 2 20 12 12 22 4 12Z M12 6V18',
};
function meter(name: string) {
  return `<div class="meter ${name}" role="progressbar" aria-label="${name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
    ${runes[name] ? `<svg viewBox="0 0 24 24"><path d="${runes[name]}"/></svg>` : ''}
    <div class="track"><i></i><b></b><span></span></div><output></output></div>`;
}

class Meter {
  private value = -1;
  private max = -1;
  constructor(private el: HTMLElement) {}
  set(value: number, max: number) {
    value = Math.round(value);
    if (value === this.value && max === this.max) return;
    const ratio = clamp(value / Math.max(1, max));
    this.el.style.setProperty('--fill', String(ratio));
    this.el.classList.toggle('hurt', value < this.value);
    this.el.classList.toggle('low', ratio < 0.25);
    this.el.setAttribute('aria-valuenow', String(value));
    if (max !== this.max) this.el.setAttribute('aria-valuemax', String(max));
    this.el.querySelector('output')!.textContent = value + ' / ' + max;
    this.value = value;
    this.max = max;
  }
}

const debugFields = ['HP', 'Stamina', 'Aether', 'Boss HP', 'Markers', 'Cooldown'];
const mockPoints: MapPoint[] = [
  { kind: 'enemy', x: 0, z: 0 }, { kind: 'enemy', x: 0, z: 0 },
  { kind: 'boss', x: 0, z: 0 }, { kind: 'objective', x: 0, z: 0 },
];
const mockOrbs = ['glacial','cleave','phoenix','chrono'].map((id, i) =>
  ({ icon: id, cost: [25,35,40,100][i], cooldown: 0 }));

export class Hud {
  private root = document.createElement('div');
  private debug = document.createElement('form');
  private map: Minimap;
  private hidden = false;
  private debugLock = false;
  private state: HudState = {
    hp: 120, maxHP: 120, stamina: 100, maxStamina: 100, aether: 0, flasks: 0,
    quick: null, quickCount: 0, orbs: [], zone: '', objective: '', prompt: '',
    x: 0, z: 0, yaw: 0, facing: Math.PI, points: [], lock: false, targetX: 0, targetY: 0,
    boss: false, bossName: 'Frostfang', epithet: 'Warden of the Frozen Vale', bossHP: 650,
    bossMax: 650, posture: 65, notches: [55,20], segments: 1, hits: 0, damage: 0, rank: '',
    time: 0, paused: false, cutscene: false,
  };
  private preview: HudState = { ...this.state };
  private bars: Meter[];
  private slots: HTMLElement[];
  private sliders: HTMLInputElement[];
  private labels: Record<string, HTMLElement> = {};
  private lastNotches?: readonly number[];
  private lastSegments = 0;
  private lastX = -1;
  private lastY = -1;
  private lastHits = -1;
  private lastDamage = -1;
  private lastQuick: string | null = '';
  private lastCount = -1;
  private costs = [-1, -1, -1, -1];
  private sweeps = [0, 0, 0, 0];
  private lastFlasks = -1;

  constructor(private canvas: HTMLCanvasElement, openBag: () => void) {
    const root = this.root;
    root.id = 'hud';
    root.innerHTML = `
      <section class="vitals">${meter('Health')}${meter('Stamina')}${meter('Aether')}
        <button class="flask" title="Inventory (I)" aria-label="Open inventory"></button></section>
      <section class="boss"><h2></h2><p></p>${meter('Boss')}${meter('Posture')}</section>
      <section class="compass"><div><canvas></canvas></div><h3></h3><p aria-live="polite"></p></section>
      <section class="spells">${[1,2,3,4].map(n => `<div><kbd>${n}</kbd><span></span><i></i><b></b></div>`).join('')}</section>
      <div class="dot"></div><div class="reticle"></div><div class="prompt" aria-live="polite"></div>
      <section class="feedback"><div class="combo"><b></b><span></span></div>
      <div class="hints"><kbd>LMB</kbd> Attack &nbsp; <kbd>I</kbd> Inventory<br><kbd>Shift</kbd> Run &nbsp; <kbd>Space</kbd> Jump</div></section>`;
    for (const selector of ['.flask','.boss','.boss h2','.boss p','.Boss span','.compass h3','.compass p',
      '.reticle','.prompt','.combo','.combo b','.combo span','.hints']) {
      this.labels[selector] = root.querySelector<HTMLElement>(selector)!;
    }
    this.labels['.flask'].onclick = () => {
      this.labels['.flask'].blur();
      openBag();
    };
    this.bars = [...root.querySelectorAll<HTMLElement>('.meter')].map(el => new Meter(el));
    this.slots = [...root.querySelectorAll<HTMLElement>('.spells div')];
    this.map = new Minimap(root.querySelector('canvas')!);
    this.debug.id = 'hud-debug';
    this.debug.hidden = true;
    this.debug.innerHTML = `<b>HUD preview · F2</b>
      ${debugFields.map((label,i) => `<label>${label}<input type="range" min="0" max="100" value="${[72,60,45,78,35,40][i]}"></label>`).join('')}
      <label>Boss bar<input type="checkbox" checked></label>`;
    this.sliders = [...this.debug.querySelectorAll('input')];
    this.debug.onkeydown = e => { if (e.key.startsWith('Arrow')) e.stopPropagation(); };
    document.body.append(root, this.debug);
    const resize = () => root.style.setProperty('--hud-scale', String(Math.max(0.84, Math.min(1.3, innerHeight / 720))));
    resize();
    addEventListener('resize', resize);
    addEventListener('keydown', e => {
      if (this.state.paused || this.state.cutscene || e.ctrlKey || e.metaKey) return;
      if (e.code === 'KeyH' && !e.repeat) this.hidden = !this.hidden;
      else if (e.code === 'F2' && !e.repeat) {
        e.preventDefault();
        if (this.debug.hidden) {
          this.hidden = false;
          this.debugLock = document.pointerLockElement === canvas;
          if (this.debugLock) document.exitPointerLock();
          this.debug.hidden = false;
        } else this.closeDebug();
      } else if (e.key === '+' || e.key === '=') this.map.zoom(1);
      else if (e.key === '-') this.map.zoom(-1);
    });
  }

  private closeDebug() {
    this.debug.hidden = true;
    if (this.debugLock) this.canvas.requestPointerLock?.()?.catch(() => {});
    this.debugLock = false;
  }

  private fake(): HudState {
    const s = Object.assign(this.preview, this.state);
    const sliders = this.sliders;
    s.hp = s.maxHP * sliders[0].valueAsNumber / 100;
    s.stamina = s.maxStamina * sliders[1].valueAsNumber / 100;
    s.aether = sliders[2].valueAsNumber;
    s.bossHP = s.bossMax * sliders[3].valueAsNumber / 100;
    s.boss = sliders[6].checked;
    s.posture = sliders[3].valueAsNumber;
    const angle = sliders[4].valueAsNumber * 0.063;
    for (let i = 0; i < mockPoints.length; i++) {
      const r = i === 3 ? 25 : 6 + i * 2;
      mockPoints[i].x = s.x + r * Math.cos(angle + i * 1.6);
      mockPoints[i].z = s.z + r * Math.sin(angle + i * 1.6);
    }
    s.points = mockPoints;
    s.orbs = mockOrbs;
    mockOrbs[0].cooldown = sliders[5].valueAsNumber / 100;
    s.hits = 3; s.rank = 'S'; s.damage = 61;
    s.prompt = '[E] Absorb'; s.lock = true; s.targetX = 62; s.targetY = 45;
    return s;
  }

  private text(key: string, value: string) {
    const el = this.labels[key];
    if (el.textContent !== value) el.textContent = value;
  }

  setState(partial: Partial<HudState>) {
    Object.assign(this.state, partial);
    const hide = this.hidden || this.state.paused || this.state.cutscene;
    if (this.root.hidden !== hide) this.root.hidden = hide;
    if (hide) return;
    const s = this.debug.hidden ? this.state : this.fake();
    this.map.draw(s, performance.now());
    this.bars[0].set(s.hp, s.maxHP);
    this.bars[1].set(s.stamina, s.maxStamina);
    this.bars[2].set(s.aether, 100);
    this.bars[3].set(s.bossHP, s.bossMax);
    this.bars[4].set(s.posture, 100);
    const boss = this.labels['.boss'];
    const engaged = s.boss && s.bossHP > 0;
    if (boss.classList.contains('shown') !== engaged || !boss.hasAttribute('aria-hidden')) {
      boss.classList.toggle('shown', engaged);
      boss.setAttribute('aria-hidden', String(!engaged));
    }
    this.text('.boss h2', s.bossName);
    this.text('.boss p', s.epithet);
    if (s.notches !== this.lastNotches || s.segments !== this.lastSegments) {
      this.lastNotches = s.notches;
      this.lastSegments = s.segments;
      let html = '';
      for (let i = 1; i < s.segments; i++) html += `<em style="left:${100*i/s.segments}%"></em>`;
      for (const pct of s.notches) html += `<u style="left:${pct}%"></u>`;
      this.labels['.Boss span'].innerHTML = html;
    }
    this.text('.compass h3', s.zone);
    this.text('.compass p', s.objective);
    this.text('.prompt', s.prompt);
    this.labels['.prompt'].classList.toggle('shown', !!s.prompt);
    this.labels['.reticle'].classList.toggle('shown', s.lock);
    if (s.lock && (this.lastX !== s.targetX || this.lastY !== s.targetY)) {
      this.lastX = s.targetX;
      this.lastY = s.targetY;
      this.labels['.reticle'].style.transform = `translate(${s.targetX}vw,${s.targetY}vh) rotate(45deg)`;
    }
    this.labels['.hints'].classList.toggle('expired', s.time > 60);
    if (s.hits !== this.lastHits || s.damage !== this.lastDamage) {
      this.lastHits = s.hits;
      this.lastDamage = s.damage;
      this.labels['.combo'].classList.toggle('shown', s.hits > 0);
      this.text('.combo span', s.hits + (s.hits === 1 ? ' hit · ' : ' hits · ') + s.damage + ' DMG');
    }
    this.text('.combo b', s.rank);
    if (this.lastCount > s.quickCount && this.lastQuick === s.quick &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.labels['.flask'].animate([{ filter: 'brightness(2)' }, { filter: 'brightness(1)' }], 320);
    }
    if (this.lastQuick !== s.quick || this.lastCount !== s.quickCount || this.lastFlasks !== s.flasks) {
      this.lastQuick = s.quick;
      this.lastFlasks = s.flasks;
      this.lastCount = s.quickCount;
      this.labels['.flask'].innerHTML = `${icon('flask')} ${s.flasks}
        ${s.quick && s.quick !== 'flask' ? icon(s.quick) + s.quickCount : ''}<kbd>Q</kbd>`;
    }
    for (let i = 0; i < 4; i++) {
      const orb = s.orbs[i], el = this.slots[i];
      const id = orb?.icon ?? 'lock';
      if (el.dataset.id !== id) {
        el.dataset.id = id;
        el.children[1].innerHTML = icon(id);
      }
      const cost = orb?.cost ?? 0;
      if (this.costs[i] !== cost) {
        this.costs[i] = cost;
        el.children[3].textContent = orb ? String(cost) : '';
      }
      el.classList.toggle('dim', !!orb && orb.cost > s.aether);
      const degree = Math.round(clamp(orb?.cooldown ?? 0) * 360);
      if (this.sweeps[i] !== degree) {
        this.sweeps[i] = degree;
        (el.children[2] as HTMLElement).style.setProperty('--sweep', degree + 'deg');
      }
    }
  }
}
