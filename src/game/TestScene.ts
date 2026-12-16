import { Inventory } from './Inventory';
import { bindWeapon } from './HeldWeapon';
import { InventoryUI } from '../ui/InventoryUI';
import * as T from 'three';
import type { Engine } from '../core/Engine';
import { CameraRig } from './CameraRig';
import { Player } from './Player';
import { Input } from './Input';

export interface Block {
  bounds: T.Box3;
  ramp: boolean;
}

export async function testScene(engine: Engine, canvas: HTMLCanvasElement) {
  const blocks: Block[] = [];
  const surfaces: T.Mesh[] = [];
  const material = (color: number) => new T.MeshStandardMaterial({ color, roughness: 1 });
  const floor = new T.Mesh(new T.PlaneGeometry(100, 100), material(0xaaaaaa));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const grid = new T.GridHelper(100, 100, 0x808080, 0x808080);
  grid.position.y = 0.004;
  grid.material.transparent = true;
  grid.material.opacity = 0.32;
  engine.scene.add(floor, grid);

  function block(x: number, z: number, width: number, depth: number, height: number,
                 color: number, ramp = false) {
    const geometry = new T.BoxGeometry(width, height, depth);
    if (ramp) {
      // Collapse the +Z edge to floor level. The slope rises toward -Z.
      const p = geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        if (p.getZ(i) > 0) p.setY(i, -height / 2);
      }
      geometry.computeVertexNormals();
    }
    const mesh = new T.Mesh(geometry, material(color));
    mesh.position.set(x, height / 2, z);
    mesh.castShadow = mesh.receiveShadow = true;
    engine.scene.add(mesh);
    surfaces.push(mesh);
    blocks.push({ bounds: new T.Box3().setFromObject(mesh), ramp });
  }

  block(0, 2, 3, 2, 0.5, 0xcacaca);
  block(0, -1, 3, 2, 1, 0x999999);
  block(0, -4, 3, 2, 2, 0xbababa);
  block(-5, 0, 3, 6, 2, 0xbcbcbc, true);
  block(-5, -4, 3, 2, 2, 0x949494);
  for (let i = 0; i < 4; i++) block(5, 2 - i, 3, 1, (i + 1) * 0.28, 0xbdbdbd);
  block(5, -3, 3, 3, 1.12, 0x999999);
  block(0, -10, 15, 0.6, 5, 0x858585);

  const player = new Player(blocks);
  await player.load();
  engine.scene.add(player.root);
  const input = new Input(canvas);
  const inventory = new Inventory();
  bindWeapon(player.root, inventory);
  new InventoryUI(inventory, canvas, paused => {
    input.clear();
    engine.paused = paused;
  });
  if (import.meta.env.DEV) Object.assign(window, { inventory });
  const rig = new CameraRig(engine.camera, surfaces);
  engine.debugInfo = () => player.debug();
  let remaining = 0;
  const step = 1 / 120;
  engine.onUpdate(dt => {
    inventory.advance(dt);
    if (input.reset) {
      player.reset();
      input.clear();
      input.yaw = 0;
      input.pitch = 0.29;
      rig.snap();
      remaining = 0;
    }
    remaining += dt;
    while (remaining >= step) {
      player.step(input, step);
      remaining -= step;
    }
    engine.followSun(player.root.position);
    rig.update(player.root.position, input, dt);
  });
}
