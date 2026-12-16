import * as T from 'three';
import type { Input } from './Input';

export class CameraRig {
  private target = new T.Vector3();
  private focus = new T.Vector3();
  private direction = new T.Vector3();
  private ray = new T.Raycaster();
  private distance = 5;
  private initialized = false;

  constructor(private camera: T.PerspectiveCamera, private surfaces: T.Mesh[]) {}

  snap() { this.initialized = false; this.distance = 5; }

  update(feet: T.Vector3, input: Input, dt: number) {
    this.target.copy(feet);
    this.target.y += 1.18;
    this.focus.lerp(this.target, this.initialized ? 1 - Math.exp(-18 * dt) : 1);
    this.initialized = true;
    this.direction.setFromSphericalCoords(1, Math.PI / 2 - input.pitch, input.yaw);
    this.ray.set(this.focus, this.direction);
    this.ray.far = 5.3;
    const hit = this.ray.intersectObjects(this.surfaces, false)[0];
    const groundLimit = this.direction.y < 0 ? (this.focus.y - 0.2) / -this.direction.y : Infinity;
    // Retract immediately, ease back out after clearing a wall.
    const limit = Math.min(5, groundLimit, hit ? hit.distance - 0.25 : Infinity);
    this.distance = Math.max(0.05, Math.min(limit, T.MathUtils.damp(this.distance, 5, 9, dt)));
    this.camera.position.copy(this.focus).addScaledVector(this.direction, this.distance);
    this.camera.lookAt(this.focus);
  }
}
