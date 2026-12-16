import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { catalog, type Inventory } from '../game/Inventory';
import type { PlayerLike } from '../game/PlayerLike';
import type { Hud, HudOrb, HudState } from './Hud';
import type { MapPoint } from './Minimap';

export interface SpellCooldowns { iceCd: number; iceMax: number; cleaveCd: number; cleaveMax: number; phoenixCd: number; phoenixMax: number }

const _proj = new THREE.Vector3();

/** Feeds our Hud + Minimap from the world branch's bus events and player/spell state. No per-frame allocation. */
export class HudBridge {
  private readonly frame: Partial<HudState> & { orbs: (HudOrb | null)[] } = {
    orbs: [null, null, null, null], boss: false, prompt: '', objective: '', zone: '', rank: '',
    hits: 0, damage: 0, lock: false, targetX: 0, targetY: 0, cutscene: true, time: 0,
  };
  private storyPrompt = '';
  private executePrompt = '';
  private idle = 0;
  private visible = false;

  constructor(private readonly hud: Hud, private readonly inventory: Inventory) {
    const f = this.frame;
    bus.on('boss:intro', ({ name, epithet, maxHp, phaseThresholds }) => {
      hud.setState({ bossName: name, epithet, bossMax: maxHp, bossHP: maxHp, posture: 0,
        notches: phaseThresholds.map((t) => Math.round(t * 100)), segments: 1 });
      f.boss = true;
    });
    bus.on('boss:update', ({ hp, maxHp, posture, maxPosture }) => {
      f.boss = hp > 0;
      f.bossHP = hp;
      f.bossMax = maxHp;
      f.posture = (posture / Math.max(1, maxPosture)) * 100;
    });
    bus.on('boss:defeated', () => { f.boss = false; this.executePrompt = ''; });
    bus.on('boss:executePrompt', ({ visible, label }) => {
      this.executePrompt = visible ? `[E] ${label ?? 'Absorb soul'}` : '';
    });
    bus.on('story:prompt', ({ visible, key, text }) => {
      this.storyPrompt = visible ? `[${key ?? 'E'}] ${text ?? ''}` : '';
    });
    bus.on('story:objective', ({ text }) => { f.objective = text; });
    bus.on('story:zoneChanged', ({ name }) => { f.zone = name; });
    bus.on('combat:styleRank', ({ rank }) => { f.rank = rank; });
  }

  /** Story hides the combat HUD in Act 0 and during cutscenes. */
  setVisible(v: boolean): void { this.visible = v; }
  setPaused(paused: boolean): void { this.hud.setState({ paused }); }
  setZone(name: string): void { this.frame.zone = name; }

  meleeHit(damage: number): void {
    this.frame.hits = (this.frame.hits ?? 0) + 1;
    this.frame.damage = damage;
    this.idle = 0;
  }

  update(dt: number, player: PlayerLike, camera: THREE.Camera, cds: SpellCooldowns, camYaw: number,
    points: readonly MapPoint[]): void {
    const f = this.frame, inv = this.inventory;
    this.idle += dt;
    if (this.idle > 1.4) f.hits = 0;
    f.time = (f.time ?? 0) + dt;
    f.cutscene = !this.visible;
    f.hp = player.hp; f.maxHP = player.maxHp;
    f.stamina = player.stamina; f.maxStamina = player.maxStamina;
    f.aether = player.aether; f.flasks = player.flasks;
    f.wing = player.unlockedFlight ? (player.flying ? 2 : 1) : 0;
    f.grace = !!player.parentsGraceReady;
    f.quick = inv.quickSlot; f.quickCount = inv.count(inv.quickSlot ?? '');
    f.x = player.position.x; f.z = player.position.z; f.yaw = camYaw; f.facing = player.yaw;
    f.points = points;
    f.prompt = this.executePrompt || this.storyPrompt;
    const slots = inv.equippedOrbs;
    for (let i = 0; i < 4; i++) {
      const id = slots[i];
      const def = id ? catalog.find((d) => d.id === id) : undefined;
      if (!def) { f.orbs[i] = null; continue; }
      const orb = f.orbs[i] ?? { icon: '', cost: 0, cooldown: 0 };
      orb.icon = def.icon; orb.cost = def.aether ?? 0;
      orb.cooldown = id === 'glacial' ? cds.iceCd / cds.iceMax : id === 'cleave' ? cds.cleaveCd / cds.cleaveMax
        : id === 'phoenix' ? cds.phoenixCd / cds.phoenixMax : 0;
      f.orbs[i] = orb;
    }
    const target = player.lockedTarget;
    f.lock = false;
    if (target?.alive) {
      _proj.copy(target.position);
      _proj.y += target.height * 0.58;
      _proj.project(camera);
      f.lock = _proj.z < 1 && Math.abs(_proj.x) < 0.95 && Math.abs(_proj.y) < 0.95;
      f.targetX = Math.round((1 + _proj.x) * 500) / 10;
      f.targetY = Math.round((1 - _proj.y) * 500) / 10;
    }
    this.hud.setState(f);
  }
}
