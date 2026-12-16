import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const mobs = {
  mob_ice_crawler: { height: 1.3, attacks: ['bite', 'frostSpit'], speed: 3.6 },
  mob_rift_beetle: { height: 1.7, attacks: ['charge', 'orbSpit'], speed: 2.7 },
  mob_cinder_gargoyle: { height: 2.4, attacks: ['dive', 'fireBreath'], speed: 3.2 },
  mob_obsidian_knight: { height: 2.5, attacks: ['combo', 'guard'], speed: 1.9 },
} as const;
export type MobKind = keyof typeof mobs;
export type Strike = typeof mobs[MobKind]['attacks'][number];
export type MobMotion = Strike | 'idle' | 'walk' | 'windup' | 'recover' | 'hit' | 'stagger' | 'frozen' | 'death';
const { smoothstep, clamp } = T.MathUtils;
const cache = new Map<MobKind, Promise<T.Group>>();
const loader = new GLTFLoader();

export function mobTemplate(kind: MobKind) {
  let asset = cache.get(kind);
  if (!asset) {
    asset = prepare(kind);
    cache.set(kind, asset);
  }
  return asset;
}

// Bind only clearly separated extremities. Leave the torso, shell, cape and
// adjoining abdominal plates rigid. All coordinates refer to the raw GLBs.
async function prepare(kind: MobKind) {
  const { scene, animations } = await loader.loadAsync(import.meta.env.BASE_URL + 'models/' + kind + '.glb');
  scene.animations = animations;
  const mesh = scene.getObjectByProperty('isMesh', true);
  if (!(mesh instanceof T.Mesh)) throw new Error('Missing mesh: ' + kind);
  if (mesh instanceof T.SkinnedMesh || animations.length || scene.children.length !== 1) return scene;
  const bones: T.Bone[] = [];
  function joint(x: number, y: number, z: number) {
    const b = new T.Bone();
    b.name = 'mobJoint' + bones.length;
    b.position.set(x,y,z);
    if (bones.length) bones[0].add(b);
    bones.push(b);
    return b;
  }
  joint(0,0,0);
  const crawler = kind === 'mob_ice_crawler', beetle = kind === 'mob_rift_beetle';
  const wings = kind === 'mob_cinder_gargoyle';
  if (crawler || beetle) {
    for (const z of crawler ? [0.29, 0.035] : [0.16, -0.06, -0.26]) {
      for (const side of [-1,1]) joint(side * (crawler ? 0.115 : 0.18), crawler ? 0.115 : 0.19, z);
    }
  } else if (wings) {
    for (const side of [-1,1]) joint(side * 0.115, 0.62, -0.055);
  } else {
    for (const side of [-1,1]) joint(side * 0.168, 0.7, 0);
    for (const side of [-1,1]) joint(side * 0.085, 0.43, 0.02);
    const { scene: sword } = await loader.loadAsync(import.meta.env.BASE_URL + 'models/wpn_3_solar_greatsword.glb');
    sword.scale.setScalar(0.8);
    sword.rotation.set(1.4, 0, 0.25);
    sword.position.set(-0.165, -0.03, -0.1);
    bones[1].add(sword);
  }
  const geo = mesh.geometry;
  const pos = geo.attributes.position;
  const ids = new Uint16Array(pos.count * 4), weights = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i)), y = pos.getY(i), z = pos.getZ(i);
    let joint = pos.getX(i) < 0 ? 1 : 2;
    let weight: number;
    if (crawler) {
      if (z < 0.16) joint += 2;
      weight = smoothstep(x,0.065,0.118) * (1 - smoothstep(y,0.066,0.146));
    } else if (beetle) {
      if (z < 0.035) joint += z < -0.19 ? 4 : 2;
      weight = smoothstep(x,0.04,0.105) * (1 - smoothstep(y,0.11,0.225));
    } else if (wings) {
      weight = smoothstep(x,0.13,0.265) * (1 - smoothstep(z,0.005,0.09));
    } else if (y > 0.55) {
      weight = smoothstep(x,0.15,0.245) * smoothstep(y,0.55,0.63);
    } else {
      joint += 2;
      weight = smoothstep(z,-0.065,0.025) * (1 - smoothstep(y,0.20,0.43)) * smoothstep(x,0.025,0.09);
    }
    ids[i*4+1] = joint;
    weights[i*4] = 1 - weight;
    weights[i*4+1] = weight;
  }
  geo.setAttribute('skinIndex', new T.BufferAttribute(ids,4));
  geo.setAttribute('skinWeight', new T.BufferAttribute(weights,4));
  const skin = new T.SkinnedMesh(geo, mesh.material);
  skin.add(bones[0]);
  skin.bind(new T.Skeleton(bones));
  scene.remove(mesh);
  scene.add(skin);
  return scene;
}

const frost = new T.MeshStandardMaterial({color: 0x67caff, emissive: 0x16447b, roughness: 0.22});
const bolt = new T.SphereGeometry(1,12,8);
// Tapered, translucent plume. Vertex alpha softens the trailing edge.
const flame = new T.ConeGeometry(0.45, 2.6, 20, 14, true);
const plume = flame.attributes.position;
const rgba = new Float32Array(plume.count * 4);
for (let i = 0; i < plume.count; i++) {
  const t = (1.3 - plume.getY(i)) / 2.6;
  const angle = Math.atan2(plume.getZ(i), plume.getX(i));
  const turbulence = 0.12 * Math.sin(5 * angle + 14 * t) + 0.1 * Math.sin(9 * angle - 9 * t);
  const radius = (1 + turbulence) * (1.5 - 0.7 * t);
  plume.setXYZ(i, plume.getX(i) * radius, plume.getY(i) + turbulence * t, plume.getZ(i) * radius);
  rgba.set([1, 0.68 * (1-t) ** 3 + 0.04, 0.1 * (1-t) ** 4, clamp((1-t) * 1.6 + turbulence,0,1)], i*4);
}
flame.setAttribute('color', new T.BufferAttribute(rgba, 4));
const effects = {
  frostSpit: new T.MeshBasicMaterial({ color: 0xa0f8ff }),
  orbSpit: new T.MeshBasicMaterial({ color: 0xb259ff }),
  fireBreath: new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }),
};

// Model-specific pose writer. CharacterAnimator owns timing, mixing and fades.
export class MobRig {
  private bones: T.Bone[] = [];
  private surfaces: {mesh:T.Mesh; normal:T.Material; fade:T.Material}[] = [];
  private effect: T.Mesh = new T.Mesh(bolt, effects.frostSpit);
  private stride = 0;
  private altitude = 0;

  constructor(readonly kind: MobKind, scene: T.Object3D, private pivot: T.Group) {
    scene.traverse(o => {
      if (o instanceof T.Bone && o.name.startsWith('mobJoint')) this.bones.push(o);
      if (o instanceof T.Mesh) {
        const fade = o.material.clone();
        fade.transparent = true;
        fade.depthWrite = false;
        this.surfaces.push({mesh:o,normal:o.material,fade});
      }
    });
    this.effect.visible = false;
    pivot.add(this.effect);
  }

  dispose() {
    for (const surface of this.surfaces) {
      surface.fade.dispose();
      if (surface.mesh instanceof T.SkinnedMesh) surface.mesh.skeleton.dispose();
    }
  }

  appearance(frozen: boolean, opacity: number) {
    for (let i = 0; i < this.surfaces.length; i++) {
      const s = this.surfaces[i];
      s.mesh.material = frozen ? frost : opacity < 1 ? s.fade : s.normal;
      s.fade.opacity = opacity;
      s.mesh.castShadow = opacity > 0.5;
    }
  }

  pose(motion: MobMotion, t: number, dt: number) {
    const walking = motion === 'walk';
    const knight = this.kind === 'mob_obsidian_knight';
    const wings = this.kind === 'mob_cinder_gargoyle';
    const beetle = this.kind === 'mob_rift_beetle';
    const fall = motion === 'death' ? smoothstep(t,0,0.75) : 0;
    const recoil = motion === 'hit' ? Math.sin(Math.PI * clamp(t / 0.34,0,1)) : 0;
    const stagger = motion === 'stagger' ? Math.sin(Math.PI * clamp(t / 1.1,0,1)) : 0;
    const wind = motion === 'windup' ? smoothstep(t,0,0.45) : 0;
    const recover = motion === 'recover' ? 1 - smoothstep(t,0,0.65) : 0;
    const strike = Math.sin(Math.PI * clamp(t / 0.75,0,1));
    const rush = motion === 'bite' || motion === 'charge' || motion === 'dive' ? strike : 0;
    const idle = motion === 'idle';
    const moving = walking || rush > 0.05;
    this.stride += dt * (moving ? (knight ? 6 : beetle ? 11 : 17) * (walking ? 1 : 1.6) : 2.6);
    const step = Math.sin(this.stride);
    let bob = walking ? Math.abs(step) * (knight ? 0.12 : 0.08) : 0.03 * (1 + step);
    let pitch = recover * 0.3 - wind * 0.32 - recoil * 0.42 + stagger * 0.45 + (idle ? 0.03 * step : 0);
    let yaw = idle ? 0.07 * Math.sin(this.stride * 0.45) : 0, roll = (walking ? 0.08 : 0.03) * step + stagger * 0.16;
    if (wings) {
      this.altitude += dt * 3.4;
      bob = (0.68 + 0.135 * Math.sin(this.altitude)) * (1 - fall) - rush * 0.51;
      pitch += rush * 0.56 + (motion === 'fireBreath' ? 0.2 * strike : 0);
      for (let i = 1; i < this.bones.length; i++) {
        const side = i === 1 ? -1 : 1;
        this.bones[i].rotation.set(0, side * Math.sin(this.altitude) * 0.38,
          side * (Math.cos(this.altitude) * 0.26 - rush * 0.55 - fall * 0.7));
      }
    } else if (knight) {
      const combo = motion === 'combo';
      const guard = motion === 'guard';
      const swing = Math.min(2, Math.floor(t / 0.5));
      const phase = clamp(t * 2 - swing,0,1);
      const arc = (smoothstep(phase,0.12,0.79) * 2 - 1) * (swing === 1 ? -1 : 1);
      if (combo) {
        yaw = swing === 2 ? 0.33 * (1 - arc) : arc * 0.66;
        pitch += swing === 2 ? arc * 0.28 : 0.12;
      }
      for (let i = 1; i < this.bones.length; i++) {
        const side = i % 2 ? -1 : 1;
        const limb = this.bones[i];
        if (i > 2) limb.rotation.x = walking ? side * step * 0.31 : 0;
        else {
          const raised = guard || (i === 1 && combo);
          const lift = guard ? -1.18 : swing === 2 ? -1.52 + 0.92 * arc : -1.08;
          limb.rotation.set(raised ? lift : -0.17 - wind * 0.45 - (walking ? side * step * 0.19 : 0),
            guard ? -side * 0.48 : raised ? arc * 0.58 : 0, -side * 0.94, 'YXZ');
        }
      }
    } else {
      pitch += rush * (beetle ? 0.21 : 0.08);
      for (let i = 1; i < this.bones.length; i++) {
        const side = i % 2 ? -1 : 1;
        const group = i === 3 || i === 4 ? -side : side;
        const wave = moving ? group * step : idle ? group * 0.12 * Math.sin(this.stride * 0.7 + i) : 0;
        this.bones[i].rotation.set(0.5 * wave, 0, side * Math.max(0, wave) * 0.16);
      }
    }
    this.pivot.position.set(0, bob - stagger * 0.12 + fall * (knight ? 0.25 : -0.18),
      rush * (wings ? 1.65 : 1.1) - wind * 0.4 - recoil * 0.38);
    this.pivot.rotation.set(pitch - fall * (knight ? 1.46 : 0.12),yaw,roll + (knight ? 0 : fall * 0.79));
    this.pivot.scale.y = 1 - 0.18 * wind - 0.12 * stagger - (knight ? 0 : fall * 0.54) + (idle ? 0.025 * step : 0);
    this.effect.visible = motion === 'frostSpit' || motion === 'orbSpit' || motion === 'fireBreath';
    if (motion === 'frostSpit' || motion === 'orbSpit' || motion === 'fireBreath') {
      const fire = motion === 'fireBreath';
      this.effect.geometry = fire ? flame : bolt;
      this.effect.material = effects[motion];
      this.effect.rotation.set(fire ? -1.18 : 0, fire ? t * 8 : 0, 0);
      this.effect.position.set(0, fire ? 1.82 - 0.5 * strike : beetle ? 0.82 : 0.68,
        fire ? 0.48 + 1.2 * strike : (beetle ? 0.96 : 2) + t * 4.6);
      this.effect.scale.setScalar(fire ? strike : strike * 0.2);
    }
  }
}
