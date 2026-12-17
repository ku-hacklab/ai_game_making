import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { HeroRig, type Human } from './HeroRig';
import { MobRig, mobs, mobTemplate, type MobKind, type MobMotion } from './MobRig';
import type { Block } from './HeroRig';

const mobActions = ['idle','walk','windup','recover','hit','stagger','frozen','death'] as const;
export const animations = {
  mob_ice_crawler: [...mobActions, ...mobs.mob_ice_crawler.attacks],
  mob_rift_beetle: [...mobActions, ...mobs.mob_rift_beetle.attacks],
  mob_cinder_gargoyle: [...mobActions, ...mobs.mob_cinder_gargoyle.attacks],
  mob_obsidian_knight: [...mobActions, ...mobs.mob_obsidian_knight.attacks],
  hero_boy: ['idle','walk','run','jump','fall','land','attack1','attack2','attack3','dodge','hit','death'],
  npc_father: ['idle','talk','sparring','attack','hit'],
  npc_mother: ['idle','talk','wave'],
} as const;
type Motion = typeof animations[Human][number] | MobMotion;
const height = { hero_boy: 1.7, npc_father: 1.91, npc_mother: 1.74 };
const fade = 0.15;
function isMob(id: Human | MobKind): id is MobKind { return id in mobs; }

// Reduce the two 1.25M-triangle static meshes before generating skin weights.
async function simplify(source: T.Mesh) {
  const geo = source.geometry;
  const index = geo.index;
  if (!index || index.count < 300000) return;
  await MeshoptSimplifier.ready;
  const [indices] = MeshoptSimplifier.simplify(new Uint32Array(index.array),
    geo.attributes.position.array as Float32Array, 3, 15000, 0.045);
  const [remap, count] = MeshoptSimplifier.compactMesh(indices);
  const compact = new T.BufferGeometry();
  compact.setIndex(new T.BufferAttribute(indices, 1));
  for (const name of ['position', 'normal', 'uv']) {
    const a = geo.attributes[name];
    const data = new Float32Array(count * a.itemSize);
    for (let i = 0; i < remap.length; i++) {
      if (remap[i] >= count) continue;
      for (let j = 0; j < a.itemSize; j++) data[remap[i] * a.itemSize + j] = a.array[i * a.itemSize + j];
    }
    compact.setAttribute(name, new T.BufferAttribute(data, a.itemSize));
  }
  source.geometry = compact;
  geo.dispose();
}

function boneKey(name: string) {
  return name.replace(/^mixamorig\d*:?/i, '').toLowerCase();
}

function match(name: string, motion: Motion) {
  const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalized.includes(motion.toLowerCase()) || (motion === 'death' && normalized.includes('die'));
}

export class CharacterAnimator {
  private rig!: HeroRig;
  private visual = new T.Group();
  private mixer?: T.AnimationMixer;
  private clips = new Map<Motion, T.AnimationAction>();
  private action?: T.AnimationAction;
  private joints: { bone: T.Bone; from: T.Quaternion; rest: T.Quaternion; driver?: T.Bone }[] = [];
  private state?: Motion;
  private elapsed = 0;
  private preview?: Motion;
  private previewTime = 0;
  private gaze = 0;
  private nearby = 0;
  private reactionTime = 0;
  private reaction: Motion = 'idle';
  private previousGround = true;
  private hipStart = new T.Vector3();
  private previousTilt = 0;
  private previousLift = 0;
  private manualFade = false;
  private replay = false;

  private mob?: MobRig;
  private previousPosition = new T.Vector3();
  private previousRotation = new T.Quaternion();
  private previousScale = new T.Vector3();

  constructor(readonly model: Human | MobKind, readonly root: T.Group, private blocks: Block[]) {}

  /** `template` reuses an already-loaded model (e.g. from AssetManager) instead of fetching the GLB again. */
  async load(preloaded?: T.Object3D) {
    const id = this.model;
    const gltf = isMob(id) ? null : preloaded ? { scene: preloaded, animations: [] as T.AnimationClip[] } :
      await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/' + id + '.glb');
    const template = gltf ? gltf.scene : await mobTemplate(id as MobKind);
    const clips = gltf?.animations ?? template.animations;
    const skinned = !!template.getObjectByProperty('isSkinnedMesh', true);
    const scene = skinned || !gltf ? clone(template) : template;
    const bounds = new T.Box3().setFromObject(scene);
    // The knight's sword is attached after export and isn't part of its height.
    const body = scene.getObjectByProperty('isSkinnedMesh', true);
    if (isMob(id) && body instanceof T.SkinnedMesh && body.skeleton.bones[0]?.name === 'mobJoint0') {
      body.geometry.computeBoundingBox();
      bounds.copy(body.geometry.boundingBox!);
    }
    const scale = (isMob(id) ? mobs[id].height : height[id]) / (bounds.max.y - bounds.min.y);
    scene.scale.multiplyScalar(scale);
    bounds.getCenter(scene.position).setY(bounds.min.y).multiplyScalar(-scale);
    scene.traverse(node => {
      if (!(node instanceof T.Mesh)) return;
      node.castShadow = node.receiveShadow = true;
      if (node.material instanceof T.MeshStandardMaterial) node.material.normalMap = null;
    });
    const source = scene.getObjectByProperty('isMesh', true);
    if (!(source instanceof T.Mesh)) throw new Error('Missing mesh: ' + this.model);
    if (isMob(id)) this.mob = new MobRig(id, scene, this.visual);
    else {
      if (!skinned) await simplify(source);
      this.rig = new HeroRig(skinned ? null : source, this.root, this.blocks, scale, id);
    }
    if (clips.length) {
      this.mixer = new T.AnimationMixer(scene);
      for (const clip of clips) {
        for (const track of clip.tracks) {
          if (!/(hips|root)\.position$/i.test(track.name)) continue;
          for (let i = 0; i < track.values.length; i += 3) {
            track.values[i] = track.values[0];
            track.values[i+2] = track.values[2];
          }
        }
      }
      for (const motion of animations[this.model]) {
        const clip = clips.find(c => match(c.name, motion)) ??
          (motion.startsWith('attack') ? clips.find(c => match(c.name, 'attack')) : undefined);
        const action = clip ?? (isMob(id) && mobs[id].attacks.some(name => name === motion)
          ? clips.find(c => match(c.name, 'attack')) : undefined);
        if (action) this.clips.set(motion, this.mixer.clipAction(action));
      }
    }
    const drivers = new Map<string,T.Bone>();
    for (const bone of this.rig?.bones ?? []) {
      const [part, side] = bone.name.split('.');
      const alias: Record<string,string> = { elbow:'forearm', wrist:'hand', thigh:'upleg', knee:'leg', ankle:'foot', chest:'spine2' };
      drivers.set((side ? side === 'L' ? 'left' : 'right' : '') + (alias[part] ?? part), bone);
      drivers.set(boneKey(bone.name), bone);
    }
    scene.traverse(bone => {
      if (bone instanceof T.Bone) this.joints.push({ bone, from: bone.quaternion.clone(),
        rest: bone.quaternion.clone(), driver: skinned ? drivers.get(boneKey(bone.name)) : undefined });
    });
    this.visual.add(scene);
    this.root.add(this.visual);
    this.reset();
  }

  reset() {
    this.mixer?.stopAllAction();
    this.action = undefined;
    this.state = this.preview = undefined;
    this.replay = false;
    this.reactionTime = this.previewTime = 0;
    this.previousGround = true;
    if (this.mob) {
      this.visual.visible = true;
      this.mob.appearance(false, 1);
      this.sample('idle',0,0,0,true,0);
      return;
    }
    this.rig.reset();
    this.update(0, 0, 0, true);
  }

  play(motion?: Motion) {
    this.replay = this.preview === motion && motion !== undefined;
    this.preview = motion;
    this.previewTime = 0;
  }

  react(motion: 'dodge' | 'hit') {
    this.reaction = motion;
    this.reactionTime = motion === 'hit' ? 0.32 : 0.42;
  }

  face(player: T.Vector3, dt: number, speed = 0) {
    const x = player.x - this.root.position.x, z = player.z - this.root.position.z;
    const near = x*x + z*z < 16;
    const delta = Math.atan2(x,z) - this.root.rotation.y;
    const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
    this.nearby = near ? this.nearby + dt : 0;
    this.gaze = T.MathUtils.damp(this.gaze, near ? T.MathUtils.clamp(angle,-0.72,0.72) : 0, 13, dt);
    if (this.nearby > 0.22 || speed > 0.1) this.root.rotation.y += angle * (1 - Math.exp(-5 * dt));
    this.update(dt, speed, 0, true);
  }

  update(dt: number, speed: number, vy: number, ground: boolean, stage = 0, phase = 0, dead = false) {
    this.previewTime += dt;
    this.reactionTime = Math.max(0, this.reactionTime - dt);
    let motion: Motion = speed > 5 ? 'run' : speed > 0.1 ? 'walk' : 'idle';
    if (!ground) motion = vy > 0 ? 'jump' : 'fall';
    else if (!this.previousGround || (this.state === 'land' && this.elapsed < 0.17)) motion = 'land';
    this.previousGround = ground;
    if (stage) motion = stage === 1 ? 'attack1' : stage === 2 ? 'attack2' : 'attack3';
    if (this.reactionTime) motion = this.reaction;
    if (dead) motion = 'death';
    if (this.preview) {
      motion = this.preview;
      speed = motion === 'walk' ? 4 : motion === 'run' ? 7 : 0;
      ground = motion !== 'jump' && motion !== 'fall';
      vy = motion === 'jump' ? 7 : motion === 'fall' ? -7 : 0;
      phase = this.previewTime % 1;
    }
    this.sample(motion, dt, speed, vy, ground, phase);
  }

  /** Additive story layers over the current pose (reunion hug / spirit shield). Call after update/face. */
  layer(hug: number, shield = 0, strain = 0, dt = 0) {
    if (!this.rig) return;
    if (shield > 0.001) this.rig.shield(shield, strain);
    if (hug > 0.001) this.rig.hug(hug, this.model === 'npc_mother' ? -1 : 1);
    if (dt > 0) this.rig.finish(dt); // damped, follow-through blending of the final pose
  }
  /** Parents' extra story poses, applied on top of the current pose. */
  sit(weight: number, t: number, eat: number) { this.rig?.sit(weight, t, eat); }
  clubStrike(raise: number, swing: number) { this.rig?.clubStrike(raise, swing); }

  restartMotion() { this.elapsed = 0; this.action?.reset(); }

  mobPose(motion: MobMotion, dt: number, frozen: boolean) {
    if (!this.mob) return;
    if (!frozen) this.sample(motion, dt, 0, 0, true, 0);
    const alpha = motion === 'death' ? 1 - T.MathUtils.smoothstep(this.elapsed, 0.75, 1.55) : 1;
    this.mob.appearance(frozen, alpha);
    this.visual.visible = alpha > 0;
  }

  dispose() {
    this.mixer?.stopAllAction();
    if (this.mixer) this.mixer.uncacheRoot(this.mixer.getRoot());
    this.mob?.dispose();
    this.root.remove(this.visual);
  }

  private sample(motion: Motion, dt: number, speed: number, vy: number, ground: boolean, phase: number) {
    const next = this.clips.get(motion);
    const changed = motion !== this.state || this.replay;
    if (changed) {
      this.elapsed = 0;
      this.previousTilt = this.visual.rotation.x;
      this.previousLift = this.visual.position.y;
      if (this.mob) {
        this.previousPosition.copy(this.visual.position);
        this.previousRotation.copy(this.visual.quaternion);
        this.previousScale.copy(this.visual.scale);
      } else this.hipStart.copy(this.rig.bones[0].position);
      for (const joint of this.joints) joint.from.copy(joint.bone.quaternion);
      this.manualFade = !!this.state && (!next || !this.action);
      if (next) {
        next.reset();
        next.clampWhenFinished = motion === 'death';
        next.setLoop(motion === 'death' ? T.LoopOnce : T.LoopRepeat, Infinity).play();
        if (this.action && this.action !== next) next.crossFadeFrom(this.action, fade, false);
      } else if (this.action) this.mixer?.stopAllAction();
      this.action = next;
    }
    this.replay = false;
    const first = !this.state;
    this.state = motion;
    this.elapsed += dt;
    const blend = first ? 1 : T.MathUtils.smoothstep(this.elapsed, 0, fade);
    let lift = 0, tilt = 0;
    if (next && this.mixer) {
      next.timeScale = motion === 'walk' ? speed / 4 : motion === 'run' ? speed / 7 : 1;
      this.mixer.update(dt);
    } else if (this.mob) {
      this.mob.pose(motion as MobMotion, this.elapsed, dt);
    } else {
      if (this.model === 'hero_boy') this.rig.update(speed, vy, ground, dt, !!this.preview);
      else if (motion === 'walk' || motion === 'run') this.rig.stroll(speed, dt);
      else {
        this.rig.tickTime(dt);
        this.rig.social(motion, this.elapsed, this.gaze);
      }
      if (motion.startsWith('attack')) this.rig.attack(motion === 'attack2' ? 2 : motion === 'attack3' ? 3 : 1, phase);
      const duration = motion === 'death' ? 0.85 : motion === 'hit' ? 0.32 : 0.42;
      const t = Math.min(1, (this.preview && motion !== 'death' ? this.previewTime % 1.5 : this.elapsed) / duration);
      if (motion !== 'land' || this.preview) this.rig.reaction(motion, t);
      if (motion === 'death') {
        const collapse = T.MathUtils.smoothstep(this.elapsed, 0.12, 0.85);
        tilt = -collapse * 1.54;
        lift = 0.14 * collapse;
      } else if (this.preview && !ground) lift = 0.35 + 0.16 * Math.sin(this.previewTime * 4);
      if (this.mixer) {
        for (const j of this.joints) {
          if (j.driver) j.bone.quaternion.copy(j.rest).multiply(j.driver.quaternion);
        }
      }
    }
    if (this.manualFade && blend < 1) {
      // Grounded leg IK already blends its own stride and contact targets.
      const keepFeet = !this.preview && !this.mixer && this.model === 'hero_boy' &&
        motion !== 'death' && motion !== 'dodge';
      for (const j of this.joints) {
        if (!keepFeet || !/^(thigh|knee|ankle)/.test(j.bone.name)) j.bone.quaternion.slerp(j.from, 1 - blend);
      }
      if (!this.mob && !keepFeet) this.rig.bones[0].position.lerp(this.hipStart, 1 - blend);
    }
    if (this.mob) {
      if (blend < 1 && !first) {
        this.visual.position.lerp(this.previousPosition, 1 - blend);
        this.visual.quaternion.slerp(this.previousRotation, 1 - blend);
        this.visual.scale.lerp(this.previousScale, 1 - blend);
      }
      return;
    }
    this.visual.position.y = T.MathUtils.lerp(this.previousLift, lift, blend);
    this.visual.rotation.x = T.MathUtils.lerp(this.previousTilt, tilt, blend);
  }
}
