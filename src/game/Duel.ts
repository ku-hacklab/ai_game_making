import type { InputManager } from '../core/InputManager';

export const patterns = [
  { color: 0xffcc56, hint: 'PARRY', windup: 0.9, range: 2.8 },
  { color: 0xff4533, hint: 'DODGE', windup: 1.05, range: 3.1 },
  { color: 0x43efff, hint: 'JUMP', windup: 1.15, range: 3.6 },
] as const;
export const arenaRadius = 11;
export type Sound = 'hit' | 'swing' | 'hurt' | 'parry' | 'dodge' | 'warn' | 'jump';
type Phase = 'pursue' | 'windup' | 'recover' | 'stunned';
type Actor = { x: number; z: number; yaw: number; hp: number };

function confine(actor: Actor) {
  const r = Math.hypot(actor.x, actor.z);
  if (r > arenaRadius) {
    actor.x *= arenaRadius / r;
    actor.z *= arenaRadius / r;
  }
}

export class Duel {
  hero = { x: 0, z: 3, yaw: Math.PI, hp: 100 };
  foe = { x: 0, z: -2, yaw: 0, hp: 180 };
  height = 0;
  private vy = 0;
  stamina = 100;
  aether = 0;
  locked = true;
  phase: Phase = 'pursue';
  timer = 0;
  pattern = 0;
  combo = 0;
  streak = 0;
  swing = 0;
  private chain = 0;
  private strikePending = false;
  parry = 0;
  dodge = 0;
  private dx = 0;
  private dz = 0;
  private cooldown = 0;
  private regenDelay = 0;
  freeze = 0;
  impact = 0;
  event = '';
  moving = false;

  readonly story: boolean;
  private sound: (s: Sound) => void;
  constructor(story: boolean, sound: (s: Sound) => void) {
    this.story = story;
    this.sound = sound;
  }
  get attack() { return patterns[this.pattern]; }
  get finished() { return this.hero.hp <= 0 || this.foe.hp <= 0; }
  private spend(cost: number) {
    this.stamina -= cost;
    this.regenDelay = 0.55;
  }
  private flash(sound: Sound, label: string) {
    if (sound === 'hurt') this.streak = 0;
    if (sound === 'hit' || sound === 'parry') this.streak++;
    this.event = label;
    this.impact = 1;
    this.freeze = sound === 'parry' ? 0.09 : 0.045;
    this.sound(sound);
  }

  update(dt: number, input: InputManager, yaw: number) {
    if (this.finished) return;
    this.impact = Math.max(0, this.impact - dt * 2.4);
    if (this.freeze > 0) { this.freeze -= dt; return; }
    const h = this.hero, f = this.foe;
    this.cooldown -= dt;
    this.regenDelay -= dt;
    this.chain -= dt;
    this.parry = Math.max(0, this.parry - dt);
    this.dodge = Math.max(0, this.dodge - dt);
    this.swing = Math.max(0, this.swing - dt);
    if (this.regenDelay <= 0) this.stamina = Math.min(100, this.stamina + dt * 28);
    if (input.take('lock')) this.locked = !this.locked;

    const side = input.axis('KeyD', 'KeyA'), forward = input.axis('KeyW', 'KeyS');
    const length = Math.hypot(side, forward);
    this.moving = length > 0;
    const x = (side * Math.cos(yaw) - forward * Math.sin(yaw)) / (length || 1);
    const z = (-forward * Math.cos(yaw) - side * Math.sin(yaw)) / (length || 1);
    if (this.locked) h.yaw = Math.atan2(f.x - h.x, f.z - h.z);
    else if (length && !this.swing) h.yaw = Math.atan2(x, z);
    if (this.cooldown <= 0 && !this.height) {
      if (this.stamina >= 20 && input.take('dodge')) {
        this.spend(20);
        this.dx = length ? x : -Math.sin(h.yaw);
        this.dz = length ? z : -Math.cos(h.yaw);
        this.dodge = 0.34;
        this.cooldown = 0.41;
        this.sound('dodge');
      } else if (this.stamina >= 10 && input.take('parry')) {
        this.spend(10);
        this.parry = this.story ? 0.27 : 0.18;
        this.cooldown = 0.43;
        this.sound('swing');
      } else if (input.take('jump')) {
        this.vy = 7;
        this.sound('jump');
      } else if (this.stamina >= 12 && input.take('attack')) {
        this.spend(12);
        this.combo = this.chain > 0 ? this.combo % 3 + 1 : 1;
        this.swing = 0.31;
        this.strikePending = true;
        this.cooldown = this.combo === 3 ? 0.5 : 0.32;
        this.chain = 0.85;
        this.sound('swing');
      }
    }
    this.vy -= 20 * dt;
    this.height = Math.max(0, this.height + this.vy * dt);
    if (!this.height) this.vy = 0;
    const sprint = input.sprint && length && !this.swing && !this.dodge && this.stamina > 0;
    if (sprint) this.spend(Math.min(this.stamina, dt * 14));
    const speed = this.swing ? 2 : sprint ? 7 : 4.4;
    h.x += dt * (this.dodge ? this.dx * 9 : x * speed);
    h.z += dt * (this.dodge ? this.dz * 9 : z * speed);
    confine(h);
    const distance = Math.hypot(h.x - f.x, h.z - f.z);
    const ux = distance ? (h.x - f.x) / distance : 0;
    const uz = distance ? (h.z - f.z) / distance : 1;
    if (distance < 1.35) {
      h.x = f.x + ux * 1.35;
      h.z = f.z + uz * 1.35;
      confine(h);
    }
    if (this.strikePending && this.swing <= 0.155) {
      this.strikePending = false;
      if (distance <= 2.65 && -ux * Math.sin(h.yaw) - uz * Math.cos(h.yaw) > 0.25) {
        this.swing = 0.155; // Hold the extended contact pose during hit-stop.
        f.hp = Math.max(0, f.hp - [0, 14, 18, 30][this.combo]);
        this.aether = Math.min(100, this.aether + 5);
        this.flash('hit', 'STRIKE  ' + this.combo);
        if (this.finished) return;
      }
    }
    this.timer -= dt;
    if (this.phase === 'pursue') {
      f.yaw = Math.atan2(ux, uz);
      if (distance > 2.3) {
        f.x += ux * dt * 2.4;
        f.z += uz * dt * 2.4;
      } else {
        this.phase = 'windup';
        this.timer = this.attack.windup;
        this.sound('warn');
      }
    } else if (this.timer <= 0 && this.phase === 'windup') {
      this.phase = 'recover';
      this.timer = 0.95;
      if (distance <= this.attack.range) {
        if (this.pattern === 0 && this.parry > 0) {
          this.phase = 'stunned';
          this.timer = 1.7;
          this.aether = Math.min(100, this.aether + 25);
          this.flash('parry', 'PERFECT PARRY');
        } else if (this.dodge > 0.06 || (this.pattern === 2 && this.height > 0.35)) {
          this.flash('dodge', 'EVADED');
        } else {
          h.hp = Math.max(0, h.hp - (this.story ? 10 : 20));
          this.flash('hurt', 'HIT');
        }
      }
      this.pattern = (this.pattern + 1) % patterns.length;
    } else if (this.timer <= 0) this.phase = 'pursue';
  }
}
