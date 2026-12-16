import * as THREE from 'three';
import { ObjectPool } from '../core/ObjectPool';
import type { BakedTextures } from '../shaders/TextureBaker';
import { bus } from '../core/EventBus';

interface PooledParticle {
  mesh: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  gravity: number;
  startScale: number;
  endScale: number;
}

interface PooledRing {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}

interface PooledRiftPlane {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  blazing: boolean;
}

interface PooledDecal {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

/**
 * Zero-GC Pooled VFX System:
 * - Sparks, ice shards, embers, steam plumes, water spray
 * - Shockwave rings (slam, parry nova, aerial dash sonic ring, steam dome)
 * - 3D Space-Time Rift Tear Planes (with optional Blazing Rift fire wall upgrade!)
 * - Scorched ground decals
 */
export class VFXManager {
  private readonly particles: ObjectPool<PooledParticle>;
  private readonly rings: ObjectPool<PooledRing>;
  private readonly rifts: ObjectPool<PooledRiftPlane>;
  private readonly decals: ObjectPool<PooledDecal>;

  // Blazing Rift active zones queried by combat loop
  readonly activeFireWalls: Array<{ pos: THREE.Vector3; radius: number; remaining: number }> = [];

  constructor(scene: THREE.Scene, textures: BakedTextures) {
    // 1. Particle Sprite Pool (260 cap)
    this.particles = new ObjectPool<PooledParticle>(
      120,
      260,
      () => {
        const mat = new THREE.SpriteMaterial({
          map: textures.softParticle,
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Sprite(mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, vel: new THREE.Vector3(), age: 0, maxAge: 1, gravity: 0, startScale: 0.4, endScale: 0.05 };
      },
      (p) => {
        p.mesh.visible = false;
        p.age = 0;
      },
    );

    // 2. Shockwave Ring Pool (28 cap)
    const ringGeo = new THREE.RingGeometry(0.75, 1.0, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.rings = new ObjectPool<PooledRing>(
      12,
      28,
      () => {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(ringGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, age: 0, maxAge: 0.5, startScale: 0.5, endScale: 6.0 };
      },
      (r) => {
        r.mesh.visible = false;
        r.mesh.rotation.set(0, 0, 0);
        r.age = 0;
      },
    );

    // 3. Space-Time Rift Tear Planes Pool (12 cap)
    const riftGeo = new THREE.PlaneGeometry(14, 0.45);
    this.rifts = new ObjectPool<PooledRiftPlane>(
      6,
      12,
      () => {
        const mat = new THREE.MeshBasicMaterial({
          color: 0x38e8ff,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(riftGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, age: 0, maxAge: 0.7, blazing: false };
      },
      (r) => {
        r.mesh.visible = false;
        r.age = 0;
        r.blazing = false;
      },
    );

    // 4. Scorch Ground Decal Pool (18 cap)
    const decalGeo = new THREE.PlaneGeometry(5.5, 5.5);
    decalGeo.rotateX(-Math.PI / 2);
    this.decals = new ObjectPool<PooledDecal>(
      8,
      18,
      () => {
        const mat = new THREE.MeshBasicMaterial({
          map: textures.scorchDecal,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(decalGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, age: 0, maxAge: 10 };
      },
      (d) => {
        d.mesh.visible = false;
        d.age = 0;
      },
    );

    bus.on('combat:perfectParry', ({ position }) => {
      this.spawnBurst(position, 0xffd24c, 28, 12, 0.55, 0.45, -14);
      this.spawnRing(position, 0xffe484, 0.4, 5.5, 0.35);
    });
  }

  spawnBurst(
    origin: THREE.Vector3,
    colorHex: number,
    count: number,
    speed: number,
    scale = 0.5,
    lifetime = 0.6,
    gravity = -12,
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles.acquire();
      p.mesh.visible = true;
      p.mesh.position.copy(origin);
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.25) * Math.PI;
      const spd = speed * (0.4 + Math.random() * 0.75);
      p.vel.set(Math.cos(theta) * Math.cos(phi) * spd, Math.sin(phi) * spd + 1.5, Math.sin(theta) * Math.cos(phi) * spd);
      p.age = 0;
      p.maxAge = lifetime * (0.7 + Math.random() * 0.5);
      p.gravity = gravity;
      p.startScale = scale * (0.7 + Math.random() * 0.6);
      p.endScale = 0.04;
      const mat = p.mesh.material as THREE.SpriteMaterial;
      mat.color.setHex(colorHex);
      mat.opacity = 1;
      p.mesh.scale.setScalar(p.startScale);
    }
  }

  spawnRing(
    origin: THREE.Vector3,
    colorHex: number,
    startScale: number,
    endScale: number,
    duration = 0.4,
    verticalLookAt?: THREE.Vector3,
  ): void {
    const r = this.rings.acquire();
    r.mesh.visible = true;
    r.mesh.position.copy(origin);
    if (verticalLookAt) {
      r.mesh.lookAt(verticalLookAt);
      r.mesh.rotateX(Math.PI / 2);
    } else {
      r.mesh.rotation.set(0, 0, 0);
      r.mesh.position.y += 0.12;
    }
    r.age = 0;
    r.maxAge = duration;
    r.startScale = startScale;
    r.endScale = endScale;
    const mat = r.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.92;
    r.mesh.scale.setScalar(startScale);
  }

  spawnRiftPlane(
    center: THREE.Vector3,
    normal: THREE.Vector3,
    blazing = false,
  ): void {
    const r = this.rifts.acquire();
    r.mesh.visible = true;
    r.mesh.position.copy(center);
    r.mesh.lookAt(center.x + normal.x, center.y + normal.y, center.z + normal.z);
    r.mesh.rotateY(Math.PI / 2);
    r.age = 0;
    r.maxAge = blazing ? 5.0 : 0.72;
    r.blazing = blazing;
    const mat = r.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(blazing ? 0xff481c : 0x38e8ff);
    mat.opacity = 0.95;
    r.mesh.scale.set(1.2, blazing ? 3.4 : 1.0, 1);

    if (blazing) {
      this.activeFireWalls.push({ pos: center.clone(), radius: 4.8, remaining: 5.0 });
    }
  }

  spawnScorchDecal(pos: THREE.Vector3, scale = 1.0, duration = 12.0): void {
    const d = this.decals.acquire();
    d.mesh.visible = true;
    d.mesh.position.set(pos.x, pos.y + 0.08, pos.z);
    d.mesh.rotation.y = Math.random() * Math.PI * 2;
    d.mesh.scale.setScalar(scale);
    d.age = 0;
    d.maxAge = duration;
    (d.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85;
  }

  clearAll(): void {
    this.particles.releaseAll();
    this.rings.releaseAll();
    this.rifts.releaseAll();
    this.decals.releaseAll();
    this.activeFireWalls.length = 0;
  }

  update(dt: number): void {
    this.particles.forEachActive((p) => {
      p.age += dt;
      if (p.age >= p.maxAge) return true;
      p.vel.y += p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const t = p.age / p.maxAge;
      const sc = p.startScale + (p.endScale - p.startScale) * t;
      p.mesh.scale.setScalar(sc);
      (p.mesh.material as THREE.SpriteMaterial).opacity = 1 - t;
      return false;
    });

    this.rings.forEachActive((r) => {
      r.age += dt;
      if (r.age >= r.maxAge) return true;
      const t = r.age / r.maxAge;
      const ease = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(r.startScale + (r.endScale - r.startScale) * ease);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      return false;
    });

    this.rifts.forEachActive((r) => {
      r.age += dt;
      if (r.age >= r.maxAge) return true;
      const t = r.age / r.maxAge;
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.blazing ? (1 - t * 0.65) : (1 - t);
      if (r.blazing && Math.random() < dt * 8) {
        this.spawnBurst(r.mesh.position, 0xff6b22, 2, 4.5, 0.55, 0.45, 2.5);
      }
      return false;
    });

    this.decals.forEachActive((d) => {
      d.age += dt;
      if (d.age >= d.maxAge) return true;
      const fade = d.age > d.maxAge - 2 ? (d.maxAge - d.age) * 0.5 : 1;
      (d.mesh.material as THREE.MeshBasicMaterial).opacity = fade * 0.85;
      return false;
    });

    for (let i = this.activeFireWalls.length - 1; i >= 0; i--) {
      this.activeFireWalls[i].remaining -= dt;
      if (this.activeFireWalls[i].remaining <= 0) {
        this.activeFireWalls.splice(i, 1);
      }
    }
  }
}
