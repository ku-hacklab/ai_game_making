import * as THREE from 'three';
import { createMoltenSeamMaterial } from '../shaders/SpellShaders';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { VFXManager } from '../vfx/VFXManager';

export interface SlicedChunk {
  mesh: THREE.Group;
  velocity: THREE.Vector3;
  angVel: THREE.Vector3;
  slideDir: THREE.Vector3;
  generation: number;
  tensionTimer: number; // Suspended 0.35s before sliding off on "KASHING!"
  released: boolean;
  heat: number;
  seamMat: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
}

const MAX_ACTIVE_CHUNKS = 12;
const MAX_GENERATIONS = 2;

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _nA = new THREE.Vector3();
const _nB = new THREE.Vector3();
const _nC = new THREE.Vector3();
const _uvA = new THREE.Vector2();
const _uvB = new THREE.Vector2();
const _uvC = new THREE.Vector2();

interface ClipVert {
  p: THREE.Vector3;
  n: THREE.Vector3;
  uv: THREE.Vector2;
}

function interpVert(a: ClipVert, b: ClipVert, t: number): ClipVert {
  return {
    p: new THREE.Vector3().lerpVectors(a.p, b.p, t),
    n: new THREE.Vector3().lerpVectors(a.n, b.n, t).normalize(),
    uv: new THREE.Vector2().lerpVectors(a.uv, b.uv, t),
  };
}

/**
 * True Real-Time 3D Plane Mesh Slicer:
 * - Converts screen-space drag lines into 3D world cutting THREE.Planes
 * - Clips every triangle of intersected meshes into Front & Back non-indexed BufferGeometries
 *   (interpolating position, normal, uv cleanly at every edge intersection)
 * - Projects intersection segments onto cut-plane 2D orthonormal basis, triangulates cross-section caps,
 *   and assigns Molten Cooling Cut-Seam Material (uHeat 1.0 -> 0.0 over 3.5s)
 * - Enforces 60 FPS caps: max 2 recursive slice generations, max 12 active chunks globally with full .dispose()
 */
export class MeshSlicer {
  readonly chunks: SlicedChunk[] = [];
  private readonly scene: THREE.Scene;
  private readonly terrain: TerrainSystem;
  private readonly vfx: VFXManager;

  constructor(scene: THREE.Scene, terrain: TerrainSystem, vfx: VFXManager) {
    this.scene = scene;
    this.terrain = terrain;
    this.vfx = vfx;
  }

  /** Builds a 3D world cutting plane passing through camera eye + both unprojected screen endpoints. */
  screenSegmentToWorldPlane(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    camera: THREE.Camera,
  ): { plane: THREE.Plane; rayMid: THREE.Vector3; p1World: THREE.Vector3; p2World: THREE.Vector3 } {
    const ndc1 = new THREE.Vector3(x1 * 2 - 1, y1 * 2 - 1, 0.5).unproject(camera);
    const ndc2 = new THREE.Vector3(x2 * 2 - 1, y2 * 2 - 1, 0.5).unproject(camera);
    const eye = camera.position.clone();
    const d1 = ndc1.clone().sub(eye).normalize();
    const d2 = ndc2.clone().sub(eye).normalize();
    const p1World = eye.clone().addScaledVector(d1, 22);
    const p2World = eye.clone().addScaledVector(d2, 22);
    const plane = new THREE.Plane().setFromCoplanarPoints(eye, p1World, p2World);
    const rayMid = p1World.clone().lerp(p2World, 0.5);
    return { plane, rayMid, p1World, p2World };
  }

  /** Slices a promoted Three.js Object3D hierarchy along a world THREE.Plane into two suspended dynamic halves. */
  sliceObject(targetRoot: THREE.Object3D, worldPlane: THREE.Plane, generation = 0, tensionSec = 0.35): boolean {
    if (generation >= MAX_GENERATIONS) return false;
    targetRoot.updateMatrixWorld(true);

    const frontGroup = new THREE.Group();
    const backGroup = new THREE.Group();
    const seamMat = createMoltenSeamMaterial();
    let slicedAny = false;

    const frontCapPts: THREE.Vector3[] = [];

    targetRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
      const geo = obj.geometry;
      if (!geo.attributes.position) return;

      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const worldMat = obj.matrixWorld;
      const normalMat = new THREE.Matrix3().getNormalMatrix(worldMat);

      const posAttr = geo.attributes.position;
      const normAttr = geo.attributes.normal;
      const uvAttr = geo.attributes.uv;
      const index = geo.index;
      const triCount = index ? index.count / 3 : posAttr.count / 3;
      // Guard ultra-high-poly meshes by striding or bounding-box culling first
      const bbox = new THREE.Box3().setFromObject(obj);
      if (!worldPlane.intersectsBox(bbox)) {
        const center = bbox.getCenter(new THREE.Vector3());
        const clone = obj.clone();
        clone.applyMatrix4(worldMat);
        if (worldPlane.distanceToPoint(center) >= 0) frontGroup.add(clone);
        else backGroup.add(clone);
        return;
      }

      const fPos: number[] = [];
      const fNorm: number[] = [];
      const fUv: number[] = [];
      const bPos: number[] = [];
      const bNorm: number[] = [];
      const bUv: number[] = [];

      const pushTri = (arrP: number[], arrN: number[], arrU: number[], a: ClipVert, b: ClipVert, c: ClipVert) => {
        arrP.push(a.p.x, a.p.y, a.p.z, b.p.x, b.p.y, b.p.z, c.p.x, c.p.y, c.p.z);
        arrN.push(a.n.x, a.n.y, a.n.z, b.n.x, b.n.y, b.n.z, c.n.x, c.n.y, c.n.z);
        arrU.push(a.uv.x, a.uv.y, b.uv.x, b.uv.y, c.uv.x, c.uv.y);
      };

      const readVert = (idx: number): ClipVert => {
        _vA.fromBufferAttribute(posAttr, idx).applyMatrix4(worldMat);
        if (normAttr) _nA.fromBufferAttribute(normAttr, idx).applyMatrix3(normalMat).normalize();
        else _nA.set(0, 1, 0);
        if (uvAttr) _uvA.fromBufferAttribute(uvAttr, idx);
        else _uvA.set(0, 0);
        return { p: _vA.clone(), n: _nA.clone(), uv: _uvA.clone() };
      };

      for (let t = 0; t < triCount; t++) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

        const v0 = readVert(i0);
        const v1 = readVert(i1);
        const v2 = readVert(i2);

        const d0 = worldPlane.distanceToPoint(v0.p);
        const d1 = worldPlane.distanceToPoint(v1.p);
        const d2 = worldPlane.distanceToPoint(v2.p);

        const s0 = d0 >= 0;
        const s1 = d1 >= 0;
        const s2 = d2 >= 0;

        if (s0 && s1 && s2) {
          pushTri(fPos, fNorm, fUv, v0, v1, v2);
        } else if (!s0 && !s1 && !s2) {
          pushTri(bPos, bNorm, bUv, v0, v1, v2);
        } else {
          slicedAny = true;
          const verts = [v0, v1, v2];
          const dists = [d0, d1, d2];
          const frontPoly: ClipVert[] = [];
          const backPoly: ClipVert[] = [];

          for (let e = 0; e < 3; e++) {
            const cur = verts[e];
            const nxt = verts[(e + 1) % 3];
            const dc = dists[e];
            const dn = dists[(e + 1) % 3];

            if (dc >= 0) frontPoly.push(cur);
            else backPoly.push(cur);

            if ((dc >= 0) !== (dn >= 0)) {
              const frac = dc / (dc - dn);
              const hit = interpVert(cur, nxt, Math.min(1, Math.max(0, frac)));
              frontPoly.push(hit);
              backPoly.push(hit);
              frontCapPts.push(hit.p);
            }
          }

          if (frontPoly.length >= 3) {
            pushTri(fPos, fNorm, fUv, frontPoly[0], frontPoly[1], frontPoly[2]);
            if (frontPoly.length === 4) {
              pushTri(fPos, fNorm, fUv, frontPoly[0], frontPoly[2], frontPoly[3]);
            }
          }
          if (backPoly.length >= 3) {
            pushTri(bPos, bNorm, bUv, backPoly[0], backPoly[1], backPoly[2]);
            if (backPoly.length === 4) {
              pushTri(bPos, bNorm, bUv, backPoly[0], backPoly[2], backPoly[3]);
            }
          }
        }
      }

      if (fPos.length > 0) {
        const fg = new THREE.BufferGeometry();
        fg.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
        fg.setAttribute('normal', new THREE.Float32BufferAttribute(fNorm, 3));
        fg.setAttribute('uv', new THREE.Float32BufferAttribute(fUv, 2));
        const fm = new THREE.Mesh(fg, mat);
        fm.castShadow = true;
        fm.receiveShadow = true;
        frontGroup.add(fm);
      }

      if (bPos.length > 0) {
        const bg = new THREE.BufferGeometry();
        bg.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
        bg.setAttribute('normal', new THREE.Float32BufferAttribute(bNorm, 3));
        bg.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
        const bm = new THREE.Mesh(bg, mat);
        bm.castShadow = true;
        bm.receiveShadow = true;
        backGroup.add(bm);
      }
    });

    if (!slicedAny) {
      seamMat.dispose();
      return false;
    }

    // Build 2D orthonormal basis cross-section cap fan with Molten Cooling Cut-Seam Material!
    if (frontCapPts.length >= 3) {
      const capGeo = this.buildCrossSectionCap(frontCapPts, worldPlane.normal);
      if (capGeo) {
        const capF = new THREE.Mesh(capGeo, seamMat);
        const capB = new THREE.Mesh(capGeo.clone(), seamMat);
        frontGroup.add(capF);
        backGroup.add(capB);
      }
    }

    // Recenter each half's pivot around its centroid so tumbling feels physically weighty
    const centerGroup = (grp: THREE.Group): THREE.Vector3 => {
      const box = new THREE.Box3().setFromObject(grp);
      const c = box.getCenter(new THREE.Vector3());
      grp.children.forEach((ch) => ch.position.sub(c));
      grp.position.copy(c);
      return c;
    };

    const frontCenter = centerGroup(frontGroup);
    const backCenter = centerGroup(backGroup);

    // Slide cleanly along exact cut plane tangent + slight separation along normal
    const tangent = new THREE.Vector3().crossVectors(worldPlane.normal, new THREE.Vector3(0, 1, 0));
    if (tangent.lengthSq() < 0.01) tangent.set(1, 0, 0);
    tangent.normalize();

    this.addChunk(frontGroup, worldPlane.normal.clone().multiplyScalar(2.6).addScaledVector(tangent, 4.2), generation + 1, tensionSec, seamMat);
    this.addChunk(backGroup, worldPlane.normal.clone().multiplyScalar(-2.0).addScaledVector(tangent, -2.5), generation + 1, tensionSec, seamMat.clone());

    // Emit molten hairline sparks along seam
    this.vfx.spawnBurst(frontCenter.clone().lerp(backCenter, 0.5), 0x38e8ff, 20, 8, 0.45, 0.5, -10);
    return true;
  }

  private buildCrossSectionCap(pts: THREE.Vector3[], planeNormal: THREE.Vector3): THREE.BufferGeometry | null {
    // Project intersection points onto 2D orthonormal basis on the cut plane
    const centroid = new THREE.Vector3();
    for (let i = 0; i < pts.length; i++) centroid.add(pts[i]);
    centroid.divideScalar(pts.length);

    const n = planeNormal.clone().normalize();
    const uAxis = new THREE.Vector3().crossVectors(Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), n).normalize();
    const vAxis = new THREE.Vector3().crossVectors(n, uAxis).normalize();

    const projected = pts.map((p) => {
      const rel = p.clone().sub(centroid);
      const u = rel.dot(uAxis);
      const v = rel.dot(vAxis);
      return { p, u, v, ang: Math.atan2(v, u) };
    });
    projected.sort((a, b) => a.ang - b.ang);

    const verts: number[] = [];
    const norms: number[] = [];
    const uvs: number[] = [];
    for (let i = 0; i < projected.length; i++) {
      const a = projected[i];
      const b = projected[(i + 1) % projected.length];
      verts.push(centroid.x, centroid.y, centroid.z, a.p.x, a.p.y, a.p.z, b.p.x, b.p.y, b.p.z);
      norms.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
      uvs.push(0.5, 0.5, 0.5 + a.u * 0.25, 0.5 + a.v * 0.25, 0.5 + b.u * 0.25, 0.5 + b.v * 0.25);
    }

    if (verts.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    return geo;
  }

  private addChunk(
    mesh: THREE.Group,
    slideDir: THREE.Vector3,
    generation: number,
    tensionTimer: number,
    seamMat: THREE.ShaderMaterial,
  ): void {
    // Enforce global 60 FPS cap of 12 active dynamic sliced chunks (dissolve + dispose oldest)
    while (this.chunks.length >= MAX_ACTIVE_CHUNKS) {
      const oldest = this.chunks.shift()!;
      this.disposeChunk(oldest);
    }
    this.scene.add(mesh);
    this.chunks.push({
      mesh,
      velocity: new THREE.Vector3(),
      angVel: new THREE.Vector3((Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 2.2),
      slideDir,
      generation,
      tensionTimer,
      released: false,
      heat: 1.0,
      seamMat,
      age: 0,
      maxAge: 14.0,
    });
  }

  private disposeChunk(ch: SlicedChunk): void {
    this.vfx.spawnBurst(ch.mesh.position, 0xff7b38, 10, 4, 0.45, 0.5, 2.5);
    this.scene.remove(ch.mesh);
    ch.mesh.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    ch.seamMat.dispose();
  }

  clearAll(): void {
    while (this.chunks.length > 0) {
      this.disposeChunk(this.chunks.pop()!);
    }
  }

  update(dt: number, elapsed: number): void {
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const ch = this.chunks[i];
      ch.age += dt;
      ch.heat = Math.max(0, 1 - ch.age / 3.5);
      ch.seamMat.uniforms.uHeat.value = ch.heat;
      ch.seamMat.uniforms.uTime.value = elapsed;

      if (ch.tensionTimer > 0) {
        // 0.35s Suspended Anime Tension — frozen along hairline molten seam!
        ch.tensionTimer -= dt;
        if (ch.tensionTimer <= 0 && !ch.released) {
          ch.released = true;
          ch.velocity.copy(ch.slideDir);
          ch.velocity.y += 2.2;
          this.vfx.spawnBurst(ch.mesh.position, 0xffa84c, 12, 7.5, 0.45, 0.55, -14);
        }
        continue;
      }

      // Slide cleanly off cut plane and tumble under gravity
      ch.velocity.y -= 20.0 * dt;
      ch.mesh.position.addScaledVector(ch.velocity, dt);
      ch.mesh.rotation.x += ch.angVel.x * dt;
      ch.mesh.rotation.y += ch.angVel.y * dt;
      ch.mesh.rotation.z += ch.angVel.z * dt;

      const groundY = this.terrain.getTerrainHeight(ch.mesh.position.x, ch.mesh.position.z, ch.mesh.position.y + 3);
      if (ch.mesh.position.y < groundY + 0.65) {
        ch.mesh.position.y = groundY + 0.65;
        ch.velocity.x *= 0.65;
        ch.velocity.z *= 0.65;
        ch.velocity.y = Math.abs(ch.velocity.y) > 3.5 ? -ch.velocity.y * 0.25 : 0;
        ch.angVel.multiplyScalar(0.72);
      }

      if (ch.age >= ch.maxAge) {
        this.disposeChunk(ch);
        this.chunks.splice(i, 1);
      }
    }
  }
}

// Keep unused scratch refs clean
void _vB;
void _vC;
void _nB;
void _nC;
void _uvB;
void _uvC;
