import * as THREE from 'three';
import { CharacterAnimator } from '../game/CharacterAnimator';
import type { AnimPose } from './ProceduralAnimator';

type Npc = 'npc_father' | 'npc_mother';

/**
 * Story NPCs (parents) on our shared CharacterAnimator + HeroRig: breathing idle, gaze and turn
 * toward the hero, talk/wave gestures, father's sparring stance, strike and hit reactions.
 * Exposes the small ProceduralAnimator surface StoryDirector uses.
 */
export class NpcAnimator {
  readonly root = new THREE.Group();
  private readonly character: CharacterAnimator;
  private ready = false;
  private oneShot = 0;
  private stance: 'idle' | 'talk' | 'wave' | 'sparring' = 'idle';
  private weapon: THREE.Object3D | null = null;
  private readonly lastPos = new THREE.Vector3();
  private gait = 0;
  /** Outro layers: 0..1 reunion hug, 0..1 raised-arm spirit shield (+ strain shake). */
  hugBlend = 0;
  shieldBlend = 0;
  shieldStrain = 0;
  /** Supper layers: 0..1 seated, 0..1 spooning stew. */
  sitBlend = 0;
  eatBlend = 0;
  private time = 0;
  private raise = 0;
  private swing = 0;
  private windup = 0;
  private strikeTime = 0;
  private spiritMat: THREE.MeshBasicMaterial | null = null;
  private readonly spiritU = { uSpTime: { value: 0 }, uSpCrack: { value: 0 }, uSpDissolve: { value: 0 } };
  private readonly savedMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();

  constructor(readonly model: Npc, preloaded: THREE.Object3D) {
    this.character = new CharacterAnimator(model, this.root, []);
    this.character.load(preloaded).then(() => {
      this.ready = true;
      if (this.weapon) this.attachWeapon(this.weapon);
    }).catch((e) => console.warn('NPC rig failed', model, e));
  }

  /** Grip a prop in the right hand once the rig exists (club for the father's sparring). */
  attachWeapon(obj: THREE.Object3D): void {
    this.weapon = obj;
    if (!this.ready) return;
    const wrist = this.root.getObjectByName('wrist.R');
    if (!wrist) return;
    const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    const grip = new THREE.Group();
    grip.position.set(-0.042, -0.018, 0.03); // middle of the right palm, from the wrist
    // Aim the club forward and a little down in the idle pose; the arm swings carry it from there.
    this.root.updateWorldMatrix(true, true);
    const held = this.root.getWorldQuaternion(new THREE.Quaternion()).invert()
      .multiply(wrist.getWorldQuaternion(new THREE.Quaternion()));
    const aim = new THREE.Vector3(-0.12, -0.3, 1).normalize().applyQuaternion(held.invert());
    grip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), aim);
    obj.scale.multiplyScalar(0.42 / Math.max(0.01, Math.max(size.x, size.y, size.z)));
    obj.position.set(0, -0.42 * 0.13, 0); // fist closes just above the butt of the handle
    grip.add(obj);
    wrist.add(grip);
  }

  setPose(pose: AnimPose, duration = 0.4): void {
    this.windup = pose === 'windup' ? Math.max(0.2, duration) : 0;
    this.strikeTime = pose === 'lunge' || pose.startsWith('attack') ? 0.75 : 0; // chop, then follow-through
    if (pose === 'windup') {
      this.stance = 'sparring';
      this.character.play('sparring');
    } else if (pose === 'lunge' || pose.startsWith('attack')) {
      this.oneShot = 0.75;
      this.stance = 'sparring';
      this.character.play('sparring');
    } else if (pose === 'stagger') {
      this.oneShot = Math.max(0.32, duration);
      this.character.play('hit');
    } else {
      this.stance = 'idle';
      this.oneShot = 0;
      this.character.play();
    }
  }

  /** Mother waves, father talks when the hero walks up; both idle otherwise. */
  setGreeting(active: boolean): void {
    if (this.stance === 'sparring' || this.oneShot > 0) return;
    const next = active ? (this.model === 'npc_mother' ? 'wave' : 'talk') : 'idle';
    if (next === this.stance) return;
    this.stance = next;
    this.character.play(next === 'idle' ? undefined : next);
  }

  /** Cutscene gesture. Unlike setGreeting it ignores how close the hero is. */
  setGesture(next: 'idle' | 'talk' | 'wave'): void {
    if (next === this.stance) return;
    this.stance = next;
    this.oneShot = 0;
    this.character.play(next === 'idle' ? undefined : next);
  }

  /** Swap to (or back from) a luminous rim-lit spirit body (Outro sacrifice): Fresnel rim glow,
   * light-cracks spidering across the form and a noise dissolve into motes. */
  setSpirit(on: boolean, hex = 0xffd76a): void {
    if (on) {
      if (!this.spiritMat) {
        const mat = new THREE.MeshBasicMaterial({
          color: hex, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const u = this.spiritU;
        mat.onBeforeCompile = (shader) => {
          Object.assign(shader.uniforms, u);
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vSpN; varying vec3 vSpV; varying vec3 vSpL;')
            .replace('#include <project_vertex>', `#include <project_vertex>
              vec3 spN = vec3(0.0, 0.0, 1.0);
              #ifdef USE_SKINNING
                spN = objectNormal;
              #endif
              vSpN = normalize(normalMatrix * spN);
              vSpV = normalize(-mvPosition.xyz);
              vSpL = position;`);
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
              uniform float uSpTime; uniform float uSpCrack; uniform float uSpDissolve;
              varying vec3 vSpN; varying vec3 vSpV; varying vec3 vSpL;
              float spH(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
            .replace('#include <dithering_fragment>', `#include <dithering_fragment>
              {
                float rim = pow(max(1.0 - abs(dot(normalize(vSpN), normalize(vSpV))), 0.0001), 2.4);
                vec3 q = vSpL * 60.0;
                float n = spH(floor(q * 0.5));
                if (n < uSpDissolve) discard;
                float edge = smoothstep(uSpDissolve + 0.08, uSpDissolve, n) * step(0.001, uSpDissolve);
                float c = abs(sin(q.x * 0.7 + sin(q.y * 0.5) * 3.0) * sin(q.y * 0.6 + sin(q.z * 0.5) * 3.0));
                float crack = pow(max(1.0 - c, 0.0001), 16.0) * uSpCrack;
                float flow = 0.75 + 0.25 * sin(vSpL.y * 9.0 - uSpTime * 3.0);
                gl_FragColor.rgb = diffuseColor.rgb * (0.22 * flow + rim * 1.7) + vec3(1.0, 0.96, 0.85) * (crack * 2.2 + edge * 2.5);
                gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0.0, 6.0);
              }`);
        };
        this.spiritMat = mat;
      }
      this.spiritMat.color.setHex(hex);
      this.root.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || this.savedMats.has(o)) return;
        this.savedMats.set(o, o.material);
        o.material = this.spiritMat!;
        o.castShadow = false;
      });
    } else {
      for (const [m, mat] of this.savedMats) {
        m.material = mat;
        m.castShadow = true;
      }
      this.savedMats.clear();
    }
  }

  /** Spirit body FX: crack 0..1 light fractures, dissolve 0..1 breaks the form into motes. */
  setSpiritFx(crack: number, dissolve: number, time: number): void {
    this.spiritU.uSpCrack.value = crack;
    this.spiritU.uSpDissolve.value = dissolve;
    this.spiritU.uSpTime.value = time;
  }

  setWeaponVisible(v: boolean): void {
    if (this.weapon) this.weapon.visible = v;
  }

  setSpiritOpacity(a: number): void {
    if (this.spiritMat) this.spiritMat.opacity = a;
  }

  triggerHitFlash(_color?: number, _duration?: number): void {}

  update(dt: number, hero?: THREE.Vector3, moveSpeed = 0): void {
    if (!this.ready || !this.root.visible) return;
    if (this.oneShot > 0) {
      this.oneShot -= dt;
      if (this.oneShot <= 0) this.character.play(this.stance === 'idle' ? undefined : this.stance);
    }
    // Scripted moves only set the root position: feed the real ground speed to the gait so feet step.
    const moved = Math.hypot(this.root.position.x - this.lastPos.x, this.root.position.z - this.lastPos.z);
    this.lastPos.copy(this.root.position);
    const speed = moveSpeed || (dt > 0 && moved < 1.5 ? Math.min(7, moved / dt) : 0); // big jumps are teleports
    // Smoothed so uneven scripted steps do not flicker between walking and standing.
    this.gait = moved < 1.5 ? THREE.MathUtils.damp(this.gait, speed, 12, dt) : 0;
    if (this.gait > 0.3) {
      if (moveSpeed > 0 && hero) this.character.face(hero, dt, this.gait);
      else this.character.update(dt, this.gait, 0, true);
    }
    else if (hero && this.stance !== 'sparring') this.character.face(hero, dt);
    else this.character.update(dt, 0, 0, true);
    this.time += dt;
    if (this.sitBlend > 0.001) this.character.sit(this.sitBlend, this.time, this.eatBlend);
    // Club swing: slow readable wind-up, fast chop, then ease back to guard.
    if (this.strikeTime > 0) {
      this.strikeTime -= dt;
      this.swing = Math.min(1, this.swing + dt / 0.14);
      this.raise = this.strikeTime > 0.25 ? 1 : Math.max(0, this.strikeTime / 0.25);
    } else if (this.windup > 0) {
      this.raise = Math.min(1, this.raise + dt / (this.windup * 0.7));
      this.swing = 0;
    } else {
      this.raise = Math.max(0, this.raise - dt * 5);
    }
    this.character.clubStrike(this.raise, this.swing);
    this.character.layer(this.hugBlend, this.shieldBlend, this.shieldStrain, dt);
  }
}
