import * as THREE from 'three';
import type { TerrainSystem } from '../world/TerrainSystem';

export type CameraMode = 'TITLE_ORBIT' | 'GAMEPLAY' | 'WARDROBE_POV' | 'CUTSCENE';

/** Box the gameplay camera must stay inside while the hero is indoors (world space). */
export interface CameraRoom { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }

const _targetPos = new THREE.Vector3();
const _desiredPos = new THREE.Vector3();
const _lookAtPos = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _right = new THREE.Vector3();

/**
 * Third-Person Spring Camera with:
 * - Soulsborne Target Lock-On framing both Hero and Target
 * - Terrain/ground anti-clip clamp
 * - 6-DOF Trauma Shake (squared trauma curve)
 * - Dynamic FOV Surge (sprint, cleave focus, aerial dash)
 * - Seamless Cutscene Dolly, Title Orbit, and 1st-Person Wardrobe POV
 */
export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  private readonly terrain: TerrainSystem;

  mode: CameraMode = 'TITLE_ORBIT';
  yaw = Math.PI; // Facing -Z (looking out of Village toward world)
  pitch = 0.24;
  distance = 6.2;
  targetDistance = 6.2;
  baseFov = 62;
  private fovSurge = 0;
  private fovSurgeTimer = 0;
  private fovSurgeMax = 0.3;

  // 6-DOF Trauma Shake
  private trauma = 0;
  private shakeTime = 0;

  // Smooth spring position & lookAt
  private readonly curPos = new THREE.Vector3(0, 12, 165);
  private readonly curLook = new THREE.Vector3(0, 5, 140);

  // Cutscene / Wardrobe overrides
  private readonly cutscenePos = new THREE.Vector3();
  private readonly cutsceneLook = new THREE.Vector3();
  private cutsceneRoll = 0;
  private cutsceneFov: number | null = null;
  /** Follow the cutscene pose exactly (timeline cameras) instead of easing towards it. */
  private cutsceneExact = false;
  private readonly orbitCenter = new THREE.Vector3(0, 6.5, 140);
  private orbitAngle = 0;
  private room: CameraRoom | null = null;

  constructor(camera: THREE.PerspectiveCamera, terrain: TerrainSystem) {
    this.camera = camera;
    this.terrain = terrain;
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1.0, this.trauma + amount);
  }

  triggerFovSurge(delta: number, duration: number): void {
    this.fovSurge = delta;
    this.fovSurgeTimer = duration;
    this.fovSurgeMax = Math.max(0.05, duration);
  }

  /** Keeps the gameplay camera inside a room instead of behind its walls. Null = outdoors. */
  setRoom(room: CameraRoom | null): void {
    this.room = room;
    if (room) this.distance = Math.min(this.distance, 3.4);
  }

  setCutscenePose(pos: THREE.Vector3, lookAt: THREE.Vector3, snap = false, roll = 0, fov: number | null = null, exact = false): void {
    this.mode = 'CUTSCENE';
    this.cutscenePos.copy(pos);
    this.cutsceneLook.copy(lookAt);
    this.cutsceneRoll = roll;
    this.cutsceneFov = fov;
    this.cutsceneExact = exact;
    if (exact && fov !== null && (snap || Math.abs(this.camera.fov - fov) > 0.01)) {
      // A cut must not zoom on its first frames; timeline FOV is already smooth between keys.
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (snap) {
      this.curPos.copy(pos);
      this.curLook.copy(lookAt);
      this.camera.position.copy(pos);
      this.camera.lookAt(lookAt);
      if (roll !== 0) this.camera.rotation.z += roll;
    }
  }

  setWardrobePOV(pos: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.mode = 'WARDROBE_POV';
    this.cutscenePos.copy(pos);
    this.cutsceneLook.copy(lookAt);
    this.curPos.copy(pos);
    this.curLook.copy(lookAt);
  }

  setTitleOrbit(center: THREE.Vector3): void {
    this.mode = 'TITLE_ORBIT';
    this.orbitCenter.copy(center);
  }

  setGameplayMode(snapTarget?: THREE.Vector3): void {
    this.mode = 'GAMEPLAY';
    this.cutsceneExact = false;
    this.cutsceneRoll = 0;
    this.cutsceneFov = null;
    if (this.room) {
      this.distance = 3.4;
      this.targetDistance = 3.4;
    }
    if (snapTarget) {
      const cosP = Math.cos(this.pitch);
      const sinP = Math.sin(this.pitch);
      this.curLook.set(snapTarget.x, snapTarget.y + 1.55, snapTarget.z);
      this.curPos.set(
        snapTarget.x - Math.sin(this.yaw) * cosP * this.distance,
        snapTarget.y + 1.55 + sinP * this.distance + 0.35,
        snapTarget.z - Math.cos(this.yaw) * cosP * this.distance,
      );
      if (this.room) this.fitRoom(this.curLook, this.curPos);
      // Immediately commit camera matrix on frame 0 so there is ZERO 1-frame snap/flash!
      this.camera.position.copy(this.curPos);
      this.camera.lookAt(this.curLook);
    }
  }

  update(
    dt: number,
    unscaledDt: number,
    heroPos: THREE.Vector3,
    mouseDeltaX: number,
    mouseDeltaY: number,
    lockOnTarget: THREE.Vector3 | null,
    isFlying: boolean,
    isSprinting: boolean,
    isCleaveFocus: boolean,
  ): void {
    this.shakeTime += unscaledDt * 24;
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - unscaledDt * 1.65);
    }

    // FOV management
    let targetFov = this.mode === 'CUTSCENE' && this.cutsceneFov !== null ? this.cutsceneFov : this.baseFov;
    if (this.mode !== 'CUTSCENE') {
      if (isCleaveFocus) targetFov -= 8;
      else if (isFlying) targetFov += 8;
      else if (isSprinting) targetFov += 4;
    }

    if (this.fovSurgeTimer > 0) {
      this.fovSurgeTimer = Math.max(0, this.fovSurgeTimer - unscaledDt);
      targetFov += this.fovSurge * (this.fovSurgeTimer / this.fovSurgeMax);
    }
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, unscaledDt * 10);
      this.camera.updateProjectionMatrix();
    }

    if (this.mode === 'TITLE_ORBIT') {
      this.orbitAngle += unscaledDt * 0.14;
      const r = 24;
      _desiredPos.set(
        this.orbitCenter.x + Math.cos(this.orbitAngle) * r,
        this.orbitCenter.y + 8.5 + Math.sin(this.orbitAngle * 0.7) * 1.8,
        this.orbitCenter.z + Math.sin(this.orbitAngle) * r,
      );
      this.curPos.lerp(_desiredPos, Math.min(1, unscaledDt * 2.5));
      this.curLook.lerp(this.orbitCenter, Math.min(1, unscaledDt * 3.0));
      this.camera.position.copy(this.curPos);
      this.camera.lookAt(this.curLook);
      return;
    }

    if (this.mode === 'WARDROBE_POV') {
      // Subtle breathing sway peering through wooden slats
      _desiredPos.copy(this.cutscenePos);
      _desiredPos.y += Math.sin(this.shakeTime * 0.12) * 0.03;
      this.camera.position.copy(_desiredPos);
      this.camera.lookAt(this.cutsceneLook);
      this.applyTraumaShake();
      return;
    }

    if (this.mode === 'CUTSCENE') {
      if (this.cutsceneExact) {
        this.curPos.copy(this.cutscenePos);
        this.curLook.copy(this.cutsceneLook);
      } else {
        this.curPos.lerp(this.cutscenePos, Math.min(1, unscaledDt * 5.2));
        this.curLook.lerp(this.cutsceneLook, Math.min(1, unscaledDt * 6.0));
      }
      this.camera.position.copy(this.curPos);
      this.camera.lookAt(this.curLook);
      if (Math.abs(this.cutsceneRoll) > 0.0005) {
        this.camera.rotation.z += this.cutsceneRoll;
      }
      this.applyTraumaShake();
      return;
    }

    // GAMEPLAY MODE — NaN-proof yaw/pitch/heroPos
    if (!Number.isFinite(this.yaw)) this.yaw = Math.PI;
    if (!Number.isFinite(this.pitch)) this.pitch = 0.24;
    const safeMouseX = Number.isFinite(mouseDeltaX) ? THREE.MathUtils.clamp(mouseDeltaX, -220, 220) : 0;
    const safeMouseY = Number.isFinite(mouseDeltaY) ? THREE.MathUtils.clamp(mouseDeltaY, -220, 220) : 0;
    // Aerial Lock-On Framing: when targeting a flying/elevated boss (dy > 4m), pull back +2.5m..+4.5m & raise pivot +1.2m!
    const aerialDeltaY = lockOnTarget ? Math.max(0, lockOnTarget.y - heroPos.y - 4.0) : 0;
    const aerialFactor = THREE.MathUtils.clamp(aerialDeltaY / 10.0, 0, 1);
    const aerialDistBonus = aerialFactor > 0 ? 2.5 + aerialFactor * 2.0 : 0;
    const aerialPivotBonus = aerialFactor * 1.2;

    if (this.room) this.targetDistance = 3.4;
    else this.targetDistance = (isFlying ? 7.8 : lockOnTarget ? 6.8 : 5.8) + aerialDistBonus;
    this.distance += (this.targetDistance - this.distance) * Math.min(1, unscaledDt * 6);

    if (lockOnTarget) {
      // Smoothly orient yaw/pitch to frame BOTH hero and locked target (comfortably framed even for aerial bosses!)
      _toTarget.subVectors(lockOnTarget, heroPos);
      const desiredYaw = Math.atan2(_toTarget.x, _toTarget.z);
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 8.5);
      const hDist = Math.max(3.5, Math.hypot(_toTarget.x, _toTarget.z));
      const rawPitch = 0.24 - (_toTarget.y / hDist) * (aerialFactor > 0 ? 0.36 : 0.45);
      const desiredPitch = THREE.MathUtils.clamp(rawPitch, -0.32, 0.55);
      this.pitch += (desiredPitch - this.pitch) * Math.min(1, dt * 5.5);
    } else {
      this.yaw -= safeMouseX * 0.0024;
      this.pitch = THREE.MathUtils.clamp(this.pitch + safeMouseY * 0.0022, -0.45, 1.15);
    }

    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);
    _targetPos.set(heroPos.x, heroPos.y + 1.55 + aerialPivotBonus, heroPos.z);

    // Slight over-shoulder right offset when locked on so player never obscures target
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const shoulderOffset = lockOnTarget ? 0.65 : 0.0;

    _desiredPos.set(
      _targetPos.x - Math.sin(this.yaw) * cosP * this.distance + _right.x * shoulderOffset,
      _targetPos.y + sinP * this.distance + 0.35,
      _targetPos.z - Math.cos(this.yaw) * cosP * this.distance + _right.z * shoulderOffset,
    );

    // Ground collision clamp (camera never clips beneath terrain!)
    const groundAtCam = this.terrain.getTerrainHeight(_desiredPos.x, _desiredPos.z, _desiredPos.y);
    if (_desiredPos.y < groundAtCam + 0.65) {
      _desiredPos.y = groundAtCam + 0.65;
    }

    if (this.room) this.fitRoom(_targetPos, _desiredPos);

    const posLerp = Math.min(1, unscaledDt * (isFlying ? 9.5 : 13.5));
    if (!Number.isFinite(this.curPos.x) || !Number.isFinite(this.curPos.y) || !Number.isFinite(this.curPos.z)) {
      this.curPos.copy(_desiredPos);
    } else {
      this.curPos.lerp(_desiredPos, posLerp);
    }

    if (lockOnTarget) {
      _lookAtPos.lerpVectors(_targetPos, lockOnTarget, 0.45);
      _lookAtPos.y = Math.max(_lookAtPos.y, heroPos.y + 1.1);
    } else {
      _lookAtPos.copy(_targetPos);
    }
    if (!Number.isFinite(this.curLook.x) || !Number.isFinite(this.curLook.y) || !Number.isFinite(this.curLook.z)) {
      this.curLook.copy(_lookAtPos);
    } else {
      this.curLook.lerp(_lookAtPos, Math.min(1, unscaledDt * 16));
    }

    this.camera.position.copy(this.curPos);
    this.camera.lookAt(this.curLook);
    this.applyTraumaShake();
  }

  /** Pulls `pos` towards `target` until it is inside the room. */
  private fitRoom(target: THREE.Vector3, pos: THREE.Vector3): void {
    const r = this.room!;
    let k = 1;
    const limit = (from: number, to: number, min: number, max: number) => {
      if (to > max) k = Math.min(k, Math.max(0, (max - from) / (to - from)));
      else if (to < min) k = Math.min(k, Math.max(0, (min - from) / (to - from)));
    };
    limit(target.x, pos.x, r.minX, r.maxX);
    limit(target.z, pos.z, r.minZ, r.maxZ);
    pos.x = target.x + (pos.x - target.x) * k;
    pos.z = target.z + (pos.z - target.z) * k;
    // Backed against a wall: rise instead of sitting inside the hero's head
    pos.y = THREE.MathUtils.clamp(pos.y + (1 - k) * 0.5, r.minY, r.maxY);
  }

  private applyTraumaShake(): void {
    if (this.trauma <= 0.001) return;
    const mag = this.trauma * this.trauma;
    const t = this.shakeTime;
    this.camera.position.x += Math.sin(t * 1.7) * mag * 0.42;
    this.camera.position.y += Math.cos(t * 2.3) * mag * 0.36;
    this.camera.rotation.z += Math.sin(t * 1.9 + 1.1) * mag * 0.048;
  }

  /** Forward XZ unit vector of camera for movement basis. */
  getForwardXZ(out: THREE.Vector3): THREE.Vector3 {
    out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).normalize();
    return out;
  }
}
