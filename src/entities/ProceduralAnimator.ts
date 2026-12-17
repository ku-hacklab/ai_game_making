import * as THREE from 'three';

export type AnimPose =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'dodge'
  | 'attack1'
  | 'attack2'
  | 'attack3'
  | 'parry'
  | 'windup'
  | 'lunge'
  | 'heavy_attack'
  | 'cast_prep'
  | 'cast_release'
  | 'recover'
  | 'stagger'
  | 'hover'
  | 'fly'
  | 'dead'
  | 'kneel';

/**
 * Hybrid Animation Engine:
 * - Drives embedded skeletal clips via THREE.AnimationMixer with 0.15s crossfades when present
 * - Always layers a responsive Procedural Spring/Transform Animator on top for static Tripo .glb models:
 *   breathing squash-stretch, stride bob + hip sway, velocity forward/banking lean,
 *   telegraphed windup recoil, lunge thrust, hit-flash emissive pulse + stagger tilt,
 *   aerial figure-8 hover sway, and articulated right-hand weaponPivot swing arcs!
 */
/** Optional limb layer (e.g. BossRig) driven from the current pose. */
export interface LimbLayer { pose(pose: AnimPose, t: number, dt: number, speed: number): void }

export class ProceduralAnimator {
  readonly root = new THREE.Group();
  limbs: LimbLayer | null = null;
  readonly bodyPivot = new THREE.Group();
  readonly weaponPivot = new THREE.Group();
  readonly wingPivot = new THREE.Group();

  private readonly model: THREE.Group;
  private readonly mixer: THREE.AnimationMixer | null = null;
  private readonly clips = new Map<string, THREE.AnimationAction>();
  private activeAction: THREE.AnimationAction | null = null;
  private readonly flashMats: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: THREE.Color; baseIntensity: number }> = [];

  private phase = Math.random() * Math.PI * 2;
  private pose: AnimPose = 'idle';
  private poseTimer = 0;
  private poseDuration = 0.4;
  private hitFlashTimer = 0;
  private flashLit = false;
  private hitFlashColor = new THREE.Color(0xffffff);
  private frozen = false;
  private height: number;

  // Smoothed spring transform values (zero-GC)
  private curPitch = 0;
  private curRoll = 0;
  private curYawOffset = 0;
  private curBobY = 0;
  private curScaleY = 1;
  private curScaleXZ = 1;

  constructor(model: THREE.Group, animations: THREE.AnimationClip[] = [], height = 1.65, isAerial = false) {
    this.model = model;
    this.height = height;
    this.root.add(this.bodyPivot);
    this.bodyPivot.add(this.model);

    // Articulated right-hand weapon anchor & back wing anchor
    this.weaponPivot.position.set(height * 0.24, height * 0.56, height * 0.14);
    this.wingPivot.position.set(0, height * 0.68, -height * 0.15);
    this.bodyPivot.add(this.weaponPivot, this.wingPivot);

    // Record materials for zero-GC hit-flash & freeze overlay
    this.model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            this.flashMats.push({
              mat: m,
              baseEmissive: m.emissive.clone(),
              baseIntensity: m.emissiveIntensity,
            });
          }
        }
      }
    });

    if (animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(this.model);
      for (const clip of animations) {
        const key = clip.name.toLowerCase();
        this.clips.set(key, this.mixer.clipAction(clip));
      }
      const first = animations[0];
      if (first) {
        this.activeAction = this.mixer.clipAction(first);
        this.activeAction.play();
      }
    }

    if (isAerial) this.pose = 'hover';
  }

  attachWeapon(weaponObj: THREE.Object3D): void {
    this.weaponPivot.clear();
    this.weaponPivot.add(weaponObj);
  }

  attachWings(wingsObj: THREE.Object3D): void {
    this.wingPivot.clear();
    this.wingPivot.add(wingsObj);
  }

  setPose(pose: AnimPose, duration = 0.4): void {
    if (this.pose !== pose || pose.startsWith('attack') || pose === 'lunge' || pose === 'stagger') {
      this.pose = pose;
      this.poseTimer = 0;
      this.poseDuration = Math.max(0.05, duration);
      this.crossfadeSkeletal(pose);
    }
  }

  triggerHitFlash(colorHex = 0xffddbb, duration = 0.14): void {
    this.hitFlashColor.setHex(colorHex);
    this.hitFlashTimer = Math.max(this.hitFlashTimer, duration);
  }

  setFrozen(frozen: boolean): void {
    this.frozen = frozen;
  }

  private crossfadeSkeletal(pose: AnimPose): void {
    if (!this.mixer || this.clips.size === 0) return;
    let target: THREE.AnimationAction | undefined;
    for (const [name, action] of this.clips) {
      if (name.includes(pose) || (pose.startsWith('attack') && name.includes('attack'))) {
        target = action;
        break;
      }
    }
    if (target && target !== this.activeAction) {
      target.reset().fadeIn(0.15).play();
      this.activeAction?.fadeOut(0.15);
      this.activeAction = target;
    }
  }

  update(dt: number, horizontalSpeed = 0, turnRate = 0): void {
    if (this.frozen) {
      this.updateHitFlash(dt);
      return;
    }

    this.mixer?.update(dt);
    this.limbs?.pose(this.pose, this.poseTimer + dt, dt, horizontalSpeed);
    this.phase += dt * (2.6 + Math.min(horizontalSpeed, 14) * 0.72);
    this.poseTimer += dt;
    const p = Math.min(1, this.poseTimer / this.poseDuration);

    // Target procedural transforms
    let tPitch = 0;
    let tRoll = THREE.MathUtils.clamp(-turnRate * 0.14, -0.28, 0.28);
    let tYaw = 0;
    let tBobY = 0;
    let tScaleY = 1.0 + Math.sin(this.phase * 0.65) * 0.018;
    let tScaleXZ = 1.0 - Math.sin(this.phase * 0.65) * 0.012;

    // Default weapon rest pose
    let wRotX = 0.35;
    let wRotY = -0.2;
    let wRotZ = -0.22;
    let wPosZ = this.height * 0.14;
    let wPosY = this.height * 0.56;

    switch (this.pose) {
      case 'idle': {
        tBobY = Math.sin(this.phase * 0.7) * 0.025;
        wRotX = 0.35 + Math.sin(this.phase * 0.7) * 0.04;
        break;
      }
      case 'walk':
      case 'run': {
        const amp = this.pose === 'run' ? 0.11 : 0.06;
        tBobY = Math.abs(Math.sin(this.phase)) * amp;
        tPitch = this.pose === 'run' ? 0.16 : 0.07;
        tRoll += Math.sin(this.phase) * (this.pose === 'run' ? 0.07 : 0.04);
        wRotX = 0.45 + Math.sin(this.phase) * 0.24;
        wRotZ = -0.2 + Math.cos(this.phase) * 0.12;
        break;
      }
      case 'jump': {
        tScaleY = 1.08;
        tScaleXZ = 0.94;
        tPitch = -0.1;
        wRotX = -0.45;
        break;
      }
      case 'dodge': {
        tPitch = 0.42;
        tScaleY = 0.86;
        tScaleXZ = 1.1;
        tYaw = Math.sin(p * Math.PI) * 0.55;
        wRotX = 1.1;
        break;
      }
      case 'attack1': {
        // Right diagonal slash
        const swing = THREE.MathUtils.smoothstep(p, 0.2, 0.72);
        tYaw = THREE.MathUtils.lerp(-0.55, 0.65, swing);
        tPitch = 0.18 * Math.sin(p * Math.PI);
        wRotX = THREE.MathUtils.lerp(-0.9, 1.55, swing);
        wRotY = THREE.MathUtils.lerp(-1.1, 1.35, swing);
        wRotZ = THREE.MathUtils.lerp(-0.85, 0.75, swing);
        wPosZ = this.height * (0.14 + Math.sin(p * Math.PI) * 0.26);
        break;
      }
      case 'attack2': {
        // Left reverse cleave
        const swing = THREE.MathUtils.smoothstep(p, 0.2, 0.72);
        tYaw = THREE.MathUtils.lerp(0.65, -0.7, swing);
        tPitch = 0.22 * Math.sin(p * Math.PI);
        wRotX = THREE.MathUtils.lerp(1.4, -0.5, swing);
        wRotY = THREE.MathUtils.lerp(1.4, -1.35, swing);
        wRotZ = THREE.MathUtils.lerp(0.85, -0.95, swing);
        wPosZ = this.height * (0.16 + Math.sin(p * Math.PI) * 0.3);
        break;
      }
      case 'attack3': {
        // Heavy overhead slam
        if (p < 0.36) {
          const r = p / 0.36;
          tPitch = -0.26 * r;
          tBobY = 0.24 * r;
          wRotX = THREE.MathUtils.lerp(0.3, -2.15, r);
          wPosY = this.height * (0.56 + 0.38 * r);
        } else {
          const s = THREE.MathUtils.smoothstep((p - 0.36) / 0.45, 0, 1);
          tPitch = THREE.MathUtils.lerp(-0.26, 0.42, s);
          tScaleY = 1.0 - Math.sin(s * Math.PI) * 0.14;
          tScaleXZ = 1.0 + Math.sin(s * Math.PI) * 0.12;
          wRotX = THREE.MathUtils.lerp(-2.15, 1.85, s);
          wPosY = this.height * (0.94 - 0.48 * s);
          wPosZ = this.height * (0.15 + 0.38 * s);
        }
        break;
      }
      case 'parry': {
        // Sekiro-style weapon-up guard: angled ~50° diagonally across upper chest/face
        tYaw = -0.38;
        tPitch = 0.12;
        tBobY = -0.09;
        wRotX = -0.22;
        wRotY = 0.72;
        wRotZ = 0.87;
        wPosZ = this.height * 0.36;
        wPosY = this.height * 0.74;
        break;
      }
      case 'windup': {
        // Dramatic telegraphed recoil/pullback
        const r = Math.min(1, p * 1.3);
        tPitch = -0.3 * r;
        tYaw = -0.35 * r;
        tScaleY = 1.0 + 0.08 * r;
        tScaleXZ = 1.0 - 0.05 * r;
        wRotX = -1.75 * r;
        break;
      }
      case 'lunge': {
        const s = Math.sin(p * Math.PI);
        tPitch = 0.42 * s;
        tScaleY = 1.0 - 0.1 * s;
        tScaleXZ = 1.0 + 0.09 * s;
        wRotX = 1.75 * s;
        wPosZ = this.height * (0.16 + 0.35 * s);
        break;
      }
      case 'heavy_attack': {
        // Weighty overhead/charge slam with clear anticipation & follow-through
        const slam = THREE.MathUtils.smoothstep(p, 0.12, 0.65);
        tPitch = THREE.MathUtils.lerp(-0.34, 0.52, slam);
        tScaleY = 1.0 - Math.sin(slam * Math.PI) * 0.16;
        tScaleXZ = 1.0 + Math.sin(slam * Math.PI) * 0.14;
        wRotX = THREE.MathUtils.lerp(-2.0, 1.95, slam);
        wPosZ = this.height * (0.14 + 0.4 * slam);
        break;
      }
      case 'cast_prep': {
        // Skill channeling: rear up, raise arms/weapon, vibrate slightly as energy gathers
        const c = Math.min(1, p * 1.25);
        const tremor = Math.sin(this.poseTimer * 36) * 0.03 * c;
        tPitch = -0.26 * c + tremor;
        tBobY = 0.12 * c;
        tScaleY = 1.0 + 0.09 * c;
        tScaleXZ = 1.0 - 0.05 * c;
        wRotX = -1.65 * c;
        wPosY = this.height * (0.56 + 0.24 * c);
        break;
      }
      case 'cast_release': {
        // Snappy forward projection thrust when releasing fireball/ice/dark/energy projectile
        const r = Math.sin(Math.min(1, p) * Math.PI);
        tPitch = 0.36 * r;
        tScaleY = 1.0 - 0.08 * r;
        tScaleXZ = 1.0 + 0.08 * r;
        wRotX = 1.45 * r;
        wPosZ = this.height * (0.16 + 0.36 * r);
        break;
      }
      case 'recover': {
        // Settle back into combat stance with subtle breathing recovery
        const settle = 1 - p;
        tPitch = 0.14 * settle;
        tBobY = -0.04 * settle + Math.sin(this.phase * 0.8) * 0.02;
        break;
      }
      case 'stagger': {
        const s = Math.sin(p * Math.PI);
        tPitch = -0.42 * s;
        tRoll = Math.sin(this.poseTimer * 28) * 0.18 * (1 - p);
        break;
      }
      case 'hover': {
        // Aerial figure-8 hover sway
        tBobY = Math.sin(this.phase * 0.8) * 0.32;
        tRoll = Math.sin(this.phase * 0.4) * 0.14;
        tPitch = Math.cos(this.phase * 0.4) * 0.08;
        break;
      }
      case 'fly': {
        tPitch = 0.38 + Math.min(horizontalSpeed * 0.015, 0.28);
        tBobY = Math.sin(this.phase * 0.9) * 0.15;
        tRoll = THREE.MathUtils.clamp(-turnRate * 0.32, -0.58, 0.58);
        wRotX = 1.25;
        break;
      }
      case 'kneel': {
        tPitch = 0.32;
        tBobY = -this.height * 0.16;
        tScaleY = 0.88;
        break;
      }
      case 'dead': {
        tPitch = Math.min(Math.PI * 0.48, p * Math.PI * 0.52);
        tBobY = -this.height * 0.15 * p;
        break;
      }
    }

    const k = Math.min(1, dt * 16);
    this.curPitch += (tPitch - this.curPitch) * k;
    this.curRoll += (tRoll - this.curRoll) * k;
    this.curYawOffset += (tYaw - this.curYawOffset) * k;
    this.curBobY += (tBobY - this.curBobY) * k;
    this.curScaleY += (tScaleY - this.curScaleY) * k;
    this.curScaleXZ += (tScaleXZ - this.curScaleXZ) * k;

    this.bodyPivot.position.y = this.curBobY;
    this.bodyPivot.rotation.set(this.curPitch, this.curYawOffset, this.curRoll);
    this.bodyPivot.scale.set(this.curScaleXZ, this.curScaleY, this.curScaleXZ);

    this.weaponPivot.rotation.x += (wRotX - this.weaponPivot.rotation.x) * Math.min(1, dt * 22);
    this.weaponPivot.rotation.y += (wRotY - this.weaponPivot.rotation.y) * Math.min(1, dt * 22);
    this.weaponPivot.rotation.z += (wRotZ - this.weaponPivot.rotation.z) * Math.min(1, dt * 22);
    this.weaponPivot.position.y += (wPosY - this.weaponPivot.position.y) * Math.min(1, dt * 22);
    this.weaponPivot.position.z += (wPosZ - this.weaponPivot.position.z) * Math.min(1, dt * 22);

    this.updateHitFlash(dt);
  }

  private updateHitFlash(dt: number): void {
    const flashing = this.hitFlashTimer > 0;
    if (!flashing && !this.flashLit) return;
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    // A faint tint that fades out: enough to read the hit without blowing out the model.
    const tint = Math.min(1, this.hitFlashTimer / 0.16) * 0.14;
    for (const entry of this.flashMats) {
      entry.mat.emissive.copy(entry.baseEmissive).lerp(this.hitFlashColor, tint);
      entry.mat.emissiveIntensity = tint > 0 ? entry.baseIntensity || 1 : entry.baseIntensity;
    }
    this.flashLit = this.hitFlashTimer > 0;
  }
}
