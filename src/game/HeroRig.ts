import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Duel } from './Duel';

function joint(parent: T.Object3D, x: number, y: number) {
  const bone = new T.Bone();
  bone.position.set(x, y, 0);
  parent.add(bone);
  return bone;
}

// The team's hero_boy is a single unrigged T-pose, 1 unit tall, facing +Z.
// Bind in model space once, keeping the GLB and its original textures intact.
export async function loadHero() {
  const loader = new GLTFLoader();
  const [hero, club] = await Promise.all(['hero_boy', 'wpn_0_club'].map(name =>
    loader.loadAsync(import.meta.env.BASE_URL + 'models/' + name + '.glb')));
  // These two exports contain NaNs in VEC3 tangents. Let three.js derive
  // the tangent frame from UVs so invalid lighting cannot spread into bloom.
  for (const { scene } of [hero, club]) {
    scene.traverse(node => {
      if (node instanceof T.Mesh) node.geometry.deleteAttribute('tangent');
    });
  }
  const source = hero.scene.children[0];
  if (!(source instanceof T.Mesh)) throw new Error('Expected the M1 hero mesh');
  const geometry = source.geometry as T.BufferGeometry;
  const skin = new T.SkinnedMesh(geometry, source.material);
  const hips = joint(skin, 0, 0.45);
  const spine = joint(hips, 0, 0.1);
  const head = joint(spine, 0, 0.28);
  const bones = [hips, spine, head];
  const sides = [-1, 1].map(sign => {
    const arm = joint(spine, sign * 0.12, 0.22);
    const elbow = joint(arm, sign * 0.14, -0.022);
    const thigh = joint(hips, sign * 0.067, 0);
    const knee = joint(thigh, sign * 0.012, -0.225);
    bones.push(arm, elbow, thigh, knee);
    return { arm, elbow, thigh, knee, sign };
  });
  const pos = geometry.getAttribute('position');
  const ids = new Uint16Array(pos.count * 4);
  const weights = new Float32Array(pos.count * 4);
  const smooth = T.MathUtils.smoothstep;
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i)), y = pos.getY(i);
    const side = pos.getX(i) < 0 ? 3 : 7;
    let first = 0, second = 1, blend = smooth(y, 0.48, 0.64);
    if (y > 0.81 && x < 0.09) {
      first = 1; second = 2; blend = smooth(y, 0.81, 0.87);
    } else if (y > 0.67 && x > 0.09) {
      if (x < 0.2) {
        first = 1; second = side; blend = smooth(x, 0.09, 0.17);
      } else {
        first = side; second = side + 1; blend = smooth(x, 0.22, 0.3);
      }
    } else if (y < 0.5) {
      if (y > 0.3) {
        second = side + 2; blend = 1 - smooth(y, 0.33, 0.5);
      } else {
        first = side + 2; second = side + 3; blend = 1 - smooth(y, 0.18, 0.28);
      }
    }
    ids[4 * i] = first;
    ids[4 * i + 1] = second;
    weights[4 * i] = 1 - blend;
    weights[4 * i + 1] = blend;
  }
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(ids, 4));
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
  skin.bind(new T.Skeleton(bones));
  skin.castShadow = true;
  skin.frustumCulled = false;
  skin.scale.setScalar(1.95);

  const grip = new T.Group();
  sides[0].elbow.add(grip);
  grip.position.set(-0.139, -0.006, 0.01);
  grip.add(club.scene);
  club.scene.scale.setScalar(0.55);
  club.scene.position.y = -0.09;
  club.scene.traverse(node => { if (node instanceof T.Mesh) node.castShadow = true; });
  const rotation = new T.Euler();
  const offset = new T.Quaternion();
  function pose(game: Duel, time: number) {
    const step = game.moving && !game.height ? Math.sin(time * 13) : 0;
    const progress = 1 - game.swing / 0.31;
    const arc = Math.sin(Math.PI * progress);
    const sweep = -Math.sin(2 * Math.PI * progress) * (game.combo === 2 ? -1 : 1);
    const guard = game.parry > 0 ? 1 : 0;
    const roll = game.dodge / 0.34;
    hips.position.y = 0.45 + Math.abs(step) * 0.022 - roll * 0.085;
    spine.rotation.x = roll * 0.95 + (game.moving ? 0.17 : 0.04) + arc * 0.2;
    spine.rotation.y = sweep * 0.82 + step * 0.12 + Math.sin(time * 2) * 0.025;
    head.rotation.y = -spine.rotation.y * 0.5;
    for (const { arm, elbow, thigh, knee, sign } of sides) {
      const stride = step * sign;
      thigh.rotation.x = stride * 0.55 - game.height * (0.45 + 0.2 * sign) - roll * 0.8;
      knee.rotation.x = Math.max(0, stride) * 0.66 + game.height * 0.8 + roll;
      const lead = sign < 0;
      arm.rotation.set(0, -sign * (lead ? 0.32 + arc * 0.98 + guard * 0.84 : 0.09 + stride * 0.38),
        -sign * (1.23 - (lead ? arc * 0.94 + guard * 0.6 : 0)), 'YZX');
      elbow.rotation.y = -sign * (lead ? 0.8 + guard * 0.38 - arc * 0.54 : 0.34);
    }
    // Keep the grip anchored in the palm while turning the club relative to the torso.
    offset.copy(sides[0].arm.quaternion).multiply(sides[0].elbow.quaternion).invert();
    rotation.set(0.38 + arc * 1.19, sweep * 0.6, 0.38 - guard * 1.32 - arc * 0.35, 'YXZ');
    grip.quaternion.setFromEuler(rotation).premultiply(offset);
  }
  return { skin, pose };
}
