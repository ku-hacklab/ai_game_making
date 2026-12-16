import { MobManager } from './MobManager';
import { CharacterAnimator } from './CharacterAnimator';
import { animationPanel } from '../ui/AnimationPanel';
import { Frostfang } from './Frostfang';
import { Hud } from '../ui/Hud';
import { Combo, PracticeTarget } from './Combo';
import { Inventory, catalog } from './Inventory';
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
  const inventory = new Inventory();
  const boss = new Frostfang(inventory);
  const mobs = new MobManager(engine.scene);
  const father = new CharacterAnimator('npc_father', new T.Group(), blocks);
  const mother = new CharacterAnimator('npc_mother', new T.Group(), blocks);
  father.root.position.set(-2.25, 0, 5.1);
  mother.root.position.set(3.25, 0, 6.18);
  await Promise.all([mobs.load(), player.load(), boss.load(), father.load(), mother.load()]);
  engine.scene.add(father.root, mother.root);
  animationPanel([player.animator, father, mother], canvas, mobs);
  engine.scene.add(boss.root);
  engine.scene.add(player.root);
  const input = new Input(canvas);
  bindWeapon(player.root, inventory);
  const target = new PracticeTarget();
  engine.scene.add(target.root);
  const combo = new Combo();
  combo.reset(inventory.maxStamina);
  const hud = new Hud(canvas, () => menu.toggle());
  const menu = new InventoryUI(inventory, canvas, paused => {
    input.clear();
    engine.paused = paused;
    hud.setState({ paused });
  });
  if (import.meta.env.DEV) Object.assign(window, { inventory });
  const sync = () => hud.setState({
    hp: inventory.hp, maxHP: inventory.maxHP, maxStamina: inventory.maxStamina,
    quick: inventory.quickSlot, quickCount: inventory.count(inventory.quickSlot ?? ''),
    flasks: inventory.count('flask'),
    orbs: inventory.equippedOrbs.map(id => {
      const d = catalog.find(item => item.id === id);
      return d ? { icon: d.icon, cost: d.aether ?? 0, cooldown: 0 } : null;
    }),
  });
  inventory.onChange(sync);
  sync();
  const dummy = target.root.position;
  const projected = new T.Vector3();
  const training = [{ kind: 'objective' as const, x: dummy.x, z: dummy.z }, ...mobs.actors.map(m => m.marker)];
  const nearby = [...training, boss.marker];
  const arena = [boss.marker];
  const lockPoint = new T.Vector3();
  hud.setState({ bossName: 'Frostfang', bossMax: boss.maxHP, notches: [55] });
  const frame = {
    points: nearby, zone: '', objective: '', boss: false, bossHP: 0, posture: 0,
    x: 0, z: 0, yaw: 0, facing: 0, time: 0, stamina: 0, aether: 0, hits: 0,
    damage: 0, rank: '', lock: false, targetX: 0, targetY: 0, prompt: '',
  };
  canvas.addEventListener('mousedown', e => {
    if (e.button === 0 && !engine.paused && inventory.hp && inventory.equippedWeapon) combo.click();
  });
  const rig = new CameraRig(engine.camera, surfaces);
  engine.debugInfo = () => player.debug();
  let remaining = 0;
  const step = 1 / 120;
  engine.onUpdate((dt, time) => {
    inventory.advance(dt);
    if (input.reset) {
      boss.reset();
      if (!inventory.hp) inventory.revive();
      player.reset();
      combo.reset(inventory.maxStamina);
      target.hp = 300;
      input.clear();
      input.yaw = 0;
      input.pitch = 0.29;
      rig.snap();
      remaining = 0;
    }
    const p = player.root.position;
    remaining += dt;
    while (remaining >= step) {
      if (!inventory.hp) {
        player.animate(step, 0, 0, true);
        frame.lock = false;
        remaining -= step;
        continue;
      }
      player.step(input, step);
      if (boss.step(step, p, player.evading)) player.react();
      const dx = dummy.x - p.x, dz = dummy.z - p.z;
      const dist = Math.hypot(dx, dz);
      const facing = player.root.rotation.y;
      const inReach = dist < 1.72 && p.y < 1.15 &&
        dx * Math.sin(facing) + dz * Math.cos(facing) > dist * 0.35;
      const bx = boss.root.position.x - p.x, bz = boss.root.position.z - p.z;
      const range = Math.hypot(bx, bz);
      const bossReach = boss.engaged && range < 2.9 && p.y < 1.5 &&
        bx * Math.sin(facing) + bz * Math.cos(facing) >= range * 0.25;
      const hit = combo.step(step, inventory.maxStamina, inventory.damage,
        inventory.hp > 0 && (inReach || bossReach));
      if (hit && bossReach) boss.hit(combo.damage);
      target.update(step, hit && inReach ? combo.damage : 0);
      player.animate(step, combo.stage, combo.phase);
      frame.lock = inReach || bossReach;
      if (frame.lock) lockPoint.copy(bossReach ? boss.root.position : dummy);
      remaining -= step;
    }
    mobs.update(dt, p, input.yaw);
    father.face(p, dt);
    mother.face(p, dt);
    engine.followSun(player.root.position);
    rig.update(player.root.position, input, dt);
    frame.boss = boss.engaged && inventory.hp > 0;
    frame.bossHP = boss.hp;
    frame.posture = boss.posture;
    frame.points = !boss.hp ? training : boss.engaged ? arena : nearby;
    frame.zone = boss.engaged ? 'Frozen Vale' : 'Training Grounds';
    frame.objective = !boss.hp ? 'Frost Club and Glacial Sovereign acquired.' :
      boss.engaged ? 'Defeat Frostfang.' : 'Find Frostfang west of the ramp.';
    frame.x = p.x;
    frame.z = p.z;
    frame.facing = player.root.rotation.y;
    frame.yaw = input.yaw;
    frame.time = time;
    frame.stamina = combo.stamina;
    frame.aether = combo.aether;
    frame.hits = combo.hits;
    frame.damage = combo.damage;
    frame.rank = combo.hits >= 3 ? 'A' : combo.hits === 2 ? 'B' : 'C';
    if (frame.lock) {
      engine.camera.updateMatrixWorld();
      projected.copy(lockPoint).setY(1.2).project(engine.camera);
      frame.targetX = Math.round((1 + projected.x) * 500) / 10;
      frame.targetY = Math.round((1 - projected.y) * 500) / 10;
      frame.lock = projected.z < 1 && projected.z > -1 && Math.abs(projected.x) < 0.95 && Math.abs(projected.y) < 0.95;
    }
    frame.prompt = !inventory.hp ? 'Defeated · R to retry' :
      boss.warningText || (frame.lock ? '[LMB] Strike' : '');
    hud.setState(frame);
  });
}
