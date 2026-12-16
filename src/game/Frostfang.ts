import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Inventory } from './Inventory';

type Mode = 'idle' | 'chase' | 'windup' | 'strike' | 'recover' | 'stagger' | 'dead';
const home = new T.Vector3(-13, 0, 1);
const { smoothstep, damp } = T.MathUtils;

export class Frostfang {
  readonly root = new T.Group();
  readonly maxHP = 650;
  readonly marker = { x: home.x, z: home.z, kind: 'boss' as const };
  hp = this.maxHP;
  posture = 100;
  private mode: Mode = 'idle';
  private timer = 0;
  private gait = 0;
  private flash = 0;
  private slam = false;
  private readonly body = new T.Bone();
  private readonly head = new T.Bone();
  private readonly legs: T.Bone[] = [];
  private readonly warning = new T.Mesh(new T.RingGeometry(0.93, 1, 48),
    new T.MeshBasicMaterial({ color: 0xff5635, transparent: true, depthWrite: false }));
  private material!: T.MeshStandardMaterial;
  private mesh!: T.SkinnedMesh;

  constructor(private inventory: Inventory) {
    this.root.name = 'Frostfang';
    this.warning.rotation.x = -Math.PI / 2;
    this.warning.position.y = 0.022;
    this.root.add(this.warning);
    this.reset();
  }

  async load() {
    const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/boss_frostfang.glb');
    const source = scene.getObjectByProperty('isMesh', true);
    if (!(source instanceof T.Mesh)) throw new Error('Missing Frostfang');
    this.material = source.material;
    this.material.normalMap = null;
    const geo = source.geometry;
    const pos = geo.attributes.position;
    const indices = new Uint16Array(pos.count * 4);
    const weights = new Float32Array(pos.count * 4);
    this.body.position.y = 0.28;
    this.head.position.set(0, 0.04, 0.19);
    this.body.add(this.head);
    for (const z of [-0.09, 0.16]) for (const x of [-0.078, 0.078]) {
      const leg = new T.Bone();
      leg.position.set(x, -0.07, z);
      this.legs.push(leg);
      this.body.add(leg);
    }
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i), y = pos.getY(i);
      const head = smoothstep(z, 0.18, 0.34) * smoothstep(y, 0.1, 0.21);
      const paw = (1 - smoothstep(y, 0.1, 0.26)) * smoothstep(z, -0.26, -0.17) * (1 - head);
      indices[i*4+1] = 1;
      indices[i*4+2] = 2 + (z > 0.04 ? 2 : 0) + (pos.getX(i) > 0 ? 1 : 0);
      weights[i*4] = 1 - head - paw;
      weights[i*4+1] = head;
      weights[i*4+2] = paw;
    }
    geo.setAttribute('skinWeight', new T.BufferAttribute(weights, 4));
    geo.setAttribute('skinIndex', new T.BufferAttribute(indices, 4));
    const mesh = new T.SkinnedMesh(geo, this.material);
    mesh.add(this.body);
    mesh.bind(new T.Skeleton([this.body, this.head, ...this.legs]));
    mesh.scale.setScalar(3.6);
    mesh.castShadow = mesh.receiveShadow = true;
    this.root.add(mesh);
    this.mesh = mesh;
  }

  get engaged() { return this.mode !== 'idle' && this.mode !== 'dead'; }
  get warningText() {
    if (this.mode === 'stagger') return 'Staggered · Strike now';
    if (this.mode !== 'windup' && this.mode !== 'strike') return '';
    return this.slam ? 'Frost slam · Jump' : 'Bite · C to dodge';
  }

  private enter(mode: Mode) {
    this.mode = mode;
    this.timer = 0;
  }

  reset() {
    this.enter('idle');
    this.hp = this.maxHP;
    this.posture = 100;
    this.root.position.copy(home);
    this.root.rotation.y = 1.1;
    this.root.visible = true;
    this.warning.visible = false;
    this.slam = false;
    this.flash = this.gait = 0;
  }

  hit(damage: number) {
    if (!this.engaged) return;
    this.hp = Math.max(0, Math.round((this.hp - damage) * 100) / 100);
    this.flash = 1;
    this.posture = Math.max(0, this.posture - 16);
    if (!this.hp) {
      this.enter('dead');
      this.inventory.grantBossLoot('frostfang');
    } else if (!this.posture && this.mode !== 'stagger') this.enter('stagger');
  }

  step(dt: number, player: T.Vector3, immune: boolean) {
    this.timer += dt;
    const p = this.root.position;
    const dx = player.x - p.x, dz = player.z - p.z;
    const dist = Math.hypot(dx, dz);
    this.mesh.castShadow = dist < 11;
    const facing = Math.atan2(dx, dz);
    const delta = facing - this.root.rotation.y;
    const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
    const fast = this.hp < this.maxHP * 0.55;
    const windup = fast ? 0.75 : 1;
    let damage = 0;
    let speed = 0;
    if (this.mode === 'idle' && dist < 7 && player.x < -7 && this.inventory.hp) this.enter('chase');
    if (this.engaged && (player.distanceToSquared(home) > 225 || player.x > -6.8)) this.reset();
    if (this.mode === 'chase') {
      this.root.rotation.y += angle * (1 - Math.exp(-9 * dt));
      if (dist > 2.25) {
        speed = Math.min(fast ? 4.6 : 3.3, (dist - 2.2) / dt);
        p.x = Math.min(-7.6, p.x + dx * speed * dt / dist);
        p.z += dz * speed * dt / dist;
      } else if (Math.abs(angle) < 0.35) this.enter('windup');
    } else if (this.mode === 'windup' && this.timer >= windup) {
      this.enter('strike');
    } else if (this.mode === 'strike' && this.timer >= 0.16) {
      const connects = this.slam ? dist < 3.5 && player.y < 0.5 : dist < 3 && Math.abs(angle) < 0.95;
      if (connects && !immune && this.inventory.hp) {
        damage = this.slam ? 23 : 16;
        this.inventory.takeDamage(damage);
      }
      this.enter('recover');
    } else if (this.mode === 'recover' && this.timer > (fast ? 0.85 : 1.18)) {
      this.slam = !this.slam;
      this.enter('chase');
    } else if (this.mode === 'stagger' && this.timer > 1.55) {
      this.posture = 100;
      this.enter('chase');
    }

    this.marker.x = p.x;
    this.marker.z = p.z;
    this.warning.visible = this.mode === 'windup' || this.mode === 'strike';
    this.warning.scale.setScalar(this.slam ? 3.5 : 3);
    this.warning.material.color.setHex(this.slam ? 0x55cfff : 0xff4625);
    this.warning.material.opacity = this.mode === 'strike' ? 1 : 0.35 + 0.65 * this.timer / windup;
    this.flash = Math.max(0, this.flash - dt * 5);
    this.material.emissive.setRGB(this.flash * 0.7, this.flash * 0.3, this.flash * 0.2);
    this.gait += dt * (speed ? speed * 3.6 : 2);
    const wind = this.mode === 'windup' ? smoothstep(this.timer, 0, windup) :
      this.mode === 'strike' ? 1 - smoothstep(this.timer, 0, 0.16) : 0;
    const strike = this.mode === 'strike' ? 1 - wind :
      this.mode === 'recover' ? 1 - smoothstep(this.timer, 0, 0.45) : 0;
    const down = this.mode === 'dead' ? smoothstep(this.timer, 0, 0.8) : 0;
    this.body.rotation.z = down * 1.45;
    this.body.rotation.x = damp(this.body.rotation.x, (this.slam ? -0.38 : 0.12) * wind + strike * 0.24, 25, dt);
    this.body.position.y = 0.28 + Math.sin(this.gait * 2) * 0.008 - down * 0.15 -
      (this.mode === 'stagger' ? 0.065 : 0) + (this.slam ? wind * 0.08 : 0);
    this.body.position.z = strike * 0.14 - wind * 0.055;
    this.head.rotation.x = -wind * 0.56 + strike * 0.35 + Math.sin(this.gait) * 0.045;
    for (let i = 0; i < 4; i++) {
      const leg = this.legs[i];
      const swing = speed ? Math.sin(this.gait) * (i === 0 || i === 3 ? 0.48 : -0.48) : 0;
      leg.rotation.x = damp(leg.rotation.x, swing - (i > 1 && this.slam ? wind * 0.8 : 0), 24, dt);
    }
    if (down && this.timer > 2) this.root.visible = false;
    return damage;
  }
}
