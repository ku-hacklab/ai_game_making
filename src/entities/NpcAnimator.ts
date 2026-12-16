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
  /** Outro layers: 0..1 reunion hug, 0..1 raised-arm spirit shield (+ strain shake). */
  hugBlend = 0;
  shieldBlend = 0;
  shieldStrain = 0;
  private spiritMat: THREE.MeshBasicMaterial | null = null;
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
    grip.position.set(-0.044, 0, 0.014);
    grip.rotation.set(-0.68, 0.28, -0.22);
    obj.scale.multiplyScalar(0.42 / Math.max(0.01, Math.max(size.x, size.y, size.z)));
    obj.position.set(0, -0.42 * 0.17, 0);
    grip.add(obj);
    wrist.add(grip);
  }

  setPose(pose: AnimPose, duration = 0.4): void {
    if (pose === 'windup') {
      this.stance = 'sparring';
      this.character.play('sparring');
    } else if (pose === 'lunge' || pose.startsWith('attack')) {
      this.oneShot = Math.max(0.35, duration);
      this.character.play('attack');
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

  /** Swap to (or back from) a luminous additive spirit body for the sacrifice cutscene. */
  setSpirit(on: boolean, hex = 0xffd76a): void {
    if (on) {
      if (!this.spiritMat) {
        this.spiritMat = new THREE.MeshBasicMaterial({
          color: hex, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false,
        });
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

  setWeaponVisible(v: boolean): void {
    if (this.weapon) this.weapon.visible = v;
  }

  setSpiritOpacity(a: number): void {
    if (this.spiritMat) this.spiritMat.opacity = a;
  }

  triggerHitFlash(_color?: number, _duration?: number): void {}

  update(dt: number, hero?: THREE.Vector3): void {
    if (!this.ready || !this.root.visible) return;
    if (this.oneShot > 0) {
      this.oneShot -= dt;
      if (this.oneShot <= 0) this.character.play(this.stance === 'idle' ? undefined : this.stance);
    }
    if (hero && this.stance !== 'sparring') this.character.face(hero, dt);
    else this.character.update(dt, 0, 0, true);
    this.character.layer(this.hugBlend, this.shieldBlend, this.shieldStrain);
  }
}
