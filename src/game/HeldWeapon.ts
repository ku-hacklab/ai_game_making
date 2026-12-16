import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Inventory } from './Inventory';

// Fit the four existing Tripo exports around the grip, in the rig's local units.
const sizes: Record<string, [number, number]> = {
  wpn_0_club: [0.42, 0.17], wpn_1_frost_club: [0.51, 0.14],
  wpn_2_rift_blade: [0.68, 0.86], wpn_3_solar_greatsword: [0.78, 0.31],
};

export function bindWeapon(root: T.Group, inventory: Inventory) {
  let hand = root.getObjectByName('wrist.R');
  root.traverse(node => {
    if (!hand && node instanceof T.Bone && /rightHand$/i.test(node.name)) hand = node;
  });
  if (!hand) return;
  const grip = new T.Group();
  grip.position.set(-0.044, 0, 0.014);
  grip.rotation.set(-0.68, 0.28, -0.22);
  hand.add(grip);
  const loader = new GLTFLoader();
  const cache = new Map<string, Promise<T.Group>>();
  let current: string | null = null;

  async function load(id: string) {
    const { scene } = await loader.loadAsync(import.meta.env.BASE_URL + 'models/' + id + '.glb');
    const [size, pivot] = sizes[id];
    scene.name = id;
    scene.scale.setScalar(size);
    const flipped = id === 'wpn_2_rift_blade';
    if (flipped) scene.rotation.z = Math.PI;
    scene.position.y = size * pivot * (flipped ? 1 : -1);
    scene.traverse(node => {
      if (!(node instanceof T.Mesh)) return;
      node.castShadow = true;
      if (node.material instanceof T.MeshStandardMaterial) node.material.normalMap = null;
    });
    return scene;
  }

  function sync() {
    const id = inventory.equippedWeapon;
    if (id === current) return;
    current = id;
    grip.clear();
    if (!id) return;
    const model = cache.get(id) ?? load(id);
    cache.set(id, model);
    model.then(scene => {
      if (current === id) grip.add(scene);
    }).catch(() => {
      cache.delete(id);
      if (current === id) current = null;
      console.warn('Unable to display equipped model', id);
    });
  }
  inventory.onChange(sync);
  sync();
}
