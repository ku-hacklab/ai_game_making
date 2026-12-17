import * as THREE from 'three';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import { cottageTextures, Paint, ShapeBatch, type Surface } from './CottageKit';
import { getPlantMaterial, plantGeometry, potGeometry } from '../world/Botanical';

const SOIL = new Paint(0x2b1d13);

const RUIN_ASH_COUNT = 64;
const SMOKE_COUNT = 12;
const MOTE_COUNT = 46;
const WALL_H = 3.2;
const _flameM = new THREE.Matrix4();
const _flameQ = new THREE.Quaternion();
const _flameP = new THREE.Vector3();
const _flameS = new THREE.Vector3();
const _flameE = new THREE.Euler();

export interface RoomBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorY: number;
  /** Furniture footprints the hero can't walk through. */
  blocks: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
}

/**
 * Boy's home at the Village of Home:
 * - Outside: env_village_house.glb, with chimney smoke, stepping stones and flower pots.
 * - Inside: a furnished cottage room (plaster, timber, stone hearth) merged into a few draw calls.
 * - Intact for Scenes 1-3, half-ruined and charred from Scene 4 on.
 * - Interior lights never cast shadows; the room shell itself blocks the sun.
 */
export class PrologueHouse {
  readonly group = new THREE.Group();
  readonly origin = new THREE.Vector3();
  readonly floorY: number;

  /** Local-to-world key anchors for CutsceneDirector & StoryDirector */
  readonly bedPos = new THREE.Vector3();
  readonly bedStandPos = new THREE.Vector3();
  readonly windowLookPos = new THREE.Vector3();
  readonly tablePos = new THREE.Vector3();
  readonly doorInsidePos = new THREE.Vector3();
  readonly doorOutsidePos = new THREE.Vector3();

  private readonly bounds: RoomBounds;
  private readonly interiorGroup = new THREE.Group();
  private readonly exteriorGroup = new THREE.Group();
  private exteriorModel!: THREE.Group;
  private readonly exteriorRuinedDebris = new THREE.Group();
  private readonly exteriorGarden = new THREE.Group();
  private readonly intactGroup = new THREE.Group();
  private readonly ruinedGroup = new THREE.Group();
  private readonly tinted: Array<{ mat: THREE.MeshStandardMaterial; home: number; ruin: number }> = [];
  private readonly beamMat: THREE.MeshBasicMaterial;
  private readonly beams = new THREE.Group();
  private readonly windowLight: THREE.PointLight; // castShadow = false!
  private readonly hearthLight: THREE.PointLight; // castShadow = false!
  /** Soft morning fill on the shaded front of the house (exterior only, no shadow). */
  private readonly porchLight: THREE.PointLight;
  private readonly terrain: TerrainSystem;
  private readonly lantern = new THREE.Group();
  private readonly flames: THREE.Mesh[] = [];
  /** Hearth and candle flames: one instanced draw. [x, y, z, scale, yaw] per flame. */
  private readonly flameSpecs: Array<[number, number, number, number, number]> = [];
  private flameInst: THREE.InstancedMesh | null = null;
  private readonly doorGlowMesh: THREE.Mesh;
  private readonly ashPoints: THREE.Points;
  private readonly ashPositions: Float32Array;
  private readonly smokePoints: THREE.Points;
  private readonly smokePositions = new Float32Array(SMOKE_COUNT * 3);
  private readonly motePoints: THREE.Points;
  private readonly motePositions = new Float32Array(MOTE_COUNT * 3);
  private ruined = false;
  private swing = 0;
  /** Chimney mouth in exterior-group space. */
  private readonly chimney = [0, 6.75, 1.6] as const;

  constructor(scene: THREE.Scene, assets: AssetManager, terrain: TerrainSystem) {
    this.terrain = terrain;
    const cx = 0;
    const cz = 152;
    // The yard slopes up behind the house. Sit the floor above the highest ground under the room,
    // otherwise the hill pokes through the boards.
    let top = -Infinity;
    for (let x = -4.4; x <= 4.4; x += 0.8) {
      for (let z = -3.8; z <= 3.8; z += 0.6) top = Math.max(top, terrain.getTerrainHeight(cx + x, cz + z));
    }
    const groundY = terrain.getTerrainHeight(cx, cz) + 0.14;
    this.floorY = Math.max(groundY, top + 0.14);
    this.origin.set(cx, this.floorY, cz);
    this.group.position.copy(this.origin);
    const yard = groundY - this.floorY; // yard level in house-local space

    // Key world anchors. The GLB's front door is at x = 0, the room's door at x = 1.5 (swapped behind a fade).
    this.bedPos.set(cx - 2.57, this.floorY + 0.42, cz + 1.45);
    this.bedStandPos.set(cx - 1.15, this.floorY, cz + 1.35);
    this.windowLookPos.set(cx - 2.45, this.floorY, cz - 2.75);
    this.tablePos.set(cx + 0.7, this.floorY, cz + 0.35);
    this.doorInsidePos.set(cx + 1.5, this.floorY, cz - 2.9);
    this.doorOutsidePos.set(cx, terrain.getTerrainHeight(cx, cz - 5.2), cz - 5.2);

    this.bounds = {
      minX: cx - 3.45,
      maxX: cx + 3.45,
      minZ: cz - 2.95,
      maxZ: cz + 2.95,
      floorY: this.floorY,
      blocks: [
        { minX: cx - 3.65, maxX: cx - 1.64, minZ: cz + 0.15, maxZ: cz + 3 }, // bed + nightstand
        { minX: cx - 0.35, maxX: cx + 1.75, minZ: cz - 0.45, maxZ: cz + 1.15 }, // table
        { minX: cx + 2.55, maxX: cx + 3.6, minZ: cz - 1.35, maxZ: cz + 0.85 }, // hearth
        { minX: cx + 1.9, maxX: cx + 3.6, minZ: cz + 1.45, maxZ: cz + 3 }, // wardrobe
        { minX: cx + 2.7, maxX: cx + 3.6, minZ: cz - 3, maxZ: cz - 2 }, // barrel
      ],
    };

    const tex = cottageTextures();
    const std = (
      color: number,
      ruin: number,
      map: THREE.Texture | null,
      roughness = 0.88,
      extra: THREE.MeshStandardMaterialParameters = {},
    ) => {
      const mat = new THREE.MeshStandardMaterial({ color, map, roughness, metalness: 0, envMapIntensity: 0.42, ...extra });
      this.tinted.push({ mat, home: color, ruin });
      return mat;
    };
    const wall = std(0xfff0d6, 0x5a4c46, tex.plaster, 0.95);
    const floor = std(0xa9764a, 0x3a2d26, tex.boards, 0.72);
    const boards = std(0x8a5c3a, 0x30241f, tex.boards, 0.84);
    const beamWood = std(0x5c3b25, 0x241b18, tex.grain, 0.86);
    const wood = std(0xa06c42, 0x2e231d, tex.grain, 0.7);
    const stone = std(0xb3a695, 0x564f4a, tex.stone, 0.95);
    const linen = std(0xf6ecd8, 0x6a605a, tex.cloth, 0.95);
    const curtain = std(0xb04a32, 0x3a2420, tex.cloth, 0.95, { side: THREE.DoubleSide });
    const quilt = std(0xffffff, 0x4a3c38, tex.quilt, 0.95);
    // Untextured props share one vertex-colour material (one draw call for all of them)
    const painted = std(0xffffff, 0x5e534e, null, 0.8);
    painted.vertexColors = true;
    const clay = new Paint(0xb86f45);
    const glaze = new Paint(0x4d7f86);
    const iron = new Paint(0x2d2b2c);
    const bread = new Paint(0xc98a42);
    const green = new Paint(0x64803c);
    const petal = new Paint(0xe8b23c);
    const soot = new Paint(0x17110e);
    const wainscot = std(0x8c9f7c, 0x3c3a32, tex.boards, 0.82);
    const wax = new THREE.MeshStandardMaterial({ color: 0xf3e2bd, roughness: 0.6, emissive: 0xffa040, emissiveIntensity: 0.35 });
    const ember = new THREE.MeshStandardMaterial({ color: 0x2a1008, emissive: 0xff4d12, emissiveIntensity: 2.2 });
    const charred = new THREE.MeshStandardMaterial({ color: 0x3a302c, map: tex.grain, roughness: 0.95, envMapIntensity: 0.5 });
    const charredStone = new THREE.MeshStandardMaterial({ color: 0x6c625b, map: tex.stone, roughness: 0.95, envMapIntensity: 0.5 });

    this.buildExterior(assets, yard, painted, { stone, clay, green, petal, charred, charredStone });

    // ----------------------------------------------------------------- SHELL
    const shell = new ShapeBatch(painted);
    const F = 0; // square edges for anything that has to meet flush
    shell.box(stone, [8.7, 1.2, 7.5], [0, -0.74, 0], [0, 0, 0], F);
    shell.box(floor, [8, 0.14, 6.8], [0, -0.07, 0], [0, 0, 0], F, 0.4);
    const W = (w: number, h: number, d: number, x: number, y: number, z: number) =>
      shell.box(wall, [w, h, d], [x, y, z], [0, 0, 0], F, -0.36);
    W(8.2, WALL_H, 0.24, 0, WALL_H / 2, 3.42);
    W(0.24, WALL_H, 7, -4.0, WALL_H / 2, 0);
    // Front wall around the window (x -2.8..-0.4, y 1.1..2.6) and the doorway (x 0.6..2.4, y 0..2.5)
    W(1.3, WALL_H, 0.24, -3.45, WALL_H / 2, -3.4);
    W(2.4, 1.1, 0.24, -1.6, 0.55, -3.4);
    W(2.4, WALL_H - 2.6, 0.24, -1.6, (WALL_H + 2.6) / 2, -3.4);
    W(1.0, WALL_H, 0.24, 0.1, WALL_H / 2, -3.4);
    W(1.8, WALL_H - 2.5, 0.24, 1.5, (WALL_H + 2.5) / 2, -3.4);
    W(1.7, WALL_H, 0.24, 3.25, WALL_H / 2, -3.4);

    // Half-timber frame on every wall
    const B = (size: [number, number, number], pos: [number, number, number], rot: [number, number, number] = [0, 0, 0]) =>
      shell.box(beamWood, size, pos, rot, 0.025, 0.4);
    for (const x of [-3.82, -1.35, 1.35, 3.82]) B([0.2, WALL_H, 0.16], [x, WALL_H / 2, 3.26]);
    for (const z of [-3.2, -0.35, 3.2]) B([0.16, WALL_H, 0.2], [-3.84, WALL_H / 2, z]);
    for (const x of [-3.82, -2.94, -0.26, 3.82]) B([0.2, WALL_H, 0.12], [x, WALL_H / 2, -3.25]);
    B([7.8, 0.17, 0.15], [0, 2.1, 3.27]);
    B([0.15, 0.17, 6.6], [-3.85, 2.1, 0]);
    B([0.15, 0.13, 1.9], [-3.86, 2.62, 1.35], [0.55, 0, 0]);
    B([1.75, 0.13, 0.1], [2.6, 2.62, 3.27], [0, 0, 0.5]);
    // Painted wainscot boards, chair rail, skirting and crown moulding
    shell.box(wainscot, [7.7, 0.95, 0.06], [0, 0.48, 3.28], [0, 0, 0], F, -0.45);
    shell.box(wainscot, [0.06, 0.95, 6.6], [-3.86, 0.48, 0], [0, 0, 0], F, -0.45);
    shell.box(wainscot, [1.0, 0.95, 0.06], [-3.3, 0.48, -3.26], [0, 0, 0], F, -0.45);
    shell.box(wainscot, [0.85, 0.95, 0.06], [0.08, 0.48, -3.26], [0, 0, 0], F, -0.45);
    shell.box(wainscot, [1.35, 0.95, 0.06], [3.15, 0.48, -3.26], [0, 0, 0], F, -0.45);
    B([7.8, 0.08, 0.14], [0, 0.98, 3.26]);
    B([0.14, 0.08, 6.6], [-3.84, 0.98, 0]);
    for (const [x, w] of [[-3.3, 1.05], [0.08, 0.9], [3.15, 1.4]] as const) B([w, 0.08, 0.12], [x, 0.98, -3.22]);
    B([7.8, 0.1, 0.1], [0, 0.06, 3.24]);
    B([0.1, 0.1, 6.6], [-3.82, 0.06, 0]);
    B([7.8, 0.12, 0.1], [0, WALL_H - 0.07, 3.24], [0.6, 0, 0]);
    B([0.1, 0.12, 6.6], [-3.82, WALL_H - 0.07, 0], [0, 0, -0.6]);
    // Window frame, sill and slim glazing bars
    B([2.66, 0.14, 0.42], [-1.6, 1.07, -3.34]);
    B([2.66, 0.16, 0.34], [-1.6, 2.66, -3.38]);
    B([0.14, 1.6, 0.34], [-2.83, 1.85, -3.38]);
    B([0.14, 1.6, 0.34], [-0.37, 1.85, -3.38]);
    B([0.06, 1.5, 0.07], [-1.6, 1.85, -3.4]);
    B([2.4, 0.05, 0.07], [-1.6, 2.12, -3.4]);
    // Door frame, threshold
    B([0.18, 2.6, 0.36], [0.56, 1.3, -3.38]);
    B([0.18, 2.6, 0.36], [2.44, 1.3, -3.38]);
    B([2.2, 0.2, 0.38], [1.5, 2.58, -3.38]);
    B([1.8, 0.06, 0.5], [1.5, 0.02, -3.4]);
    shell.build(this.interiorGroup, true);

    // ------------------------------------------------------------- FURNITURE
    const f = new ShapeBatch(painted);
    // Bed (shifted -0.22m in X and lowered 0.06m so hero sits cleanly on the edge without quilt clipping)
    for (const [x, z, h] of [[-3.30, 2.66, 1.35], [-1.84, 2.66, 1.35], [-3.30, 0.46, 0.72], [-1.84, 0.46, 0.72]]) {
      f.box(beamWood, [0.12, h, 0.12], [x, h / 2, z], [0, 0, 0], 0.03);
      f.ball(beamWood, 0.085, [x, h + 0.04, z]);
    }
    f.box(wood, [1.4, 0.62, 0.07], [-2.57, 0.82, 2.66], [0, 0, 0], 0.03);
    f.box(wood, [1.4, 0.34, 0.07], [-2.57, 0.41, 0.46], [0, 0, 0], 0.03);
    f.box(wood, [0.08, 0.2, 2.1], [-3.29, 0.27, 1.56]);
    f.box(wood, [0.08, 0.2, 2.1], [-1.85, 0.27, 1.56]);
    f.box(linen, [1.36, 0.24, 2.1], [-2.57, 0.37, 1.56], [0, 0, 0], 0.09);
    f.box(quilt, [1.5, 0.12, 1.3], [-2.57, 0.47, 1.14], [0, 0, 0], 0.055, -0.75);
    f.box(quilt, [0.05, 0.34, 1.28], [-1.82, 0.34, 1.14], [0, 0, 0.06], 0.02, -0.75);
    f.box(linen, [1.48, 0.07, 0.24], [-2.57, 0.53, 1.76], [0, 0, 0], 0.03);
    f.box(linen, [0.86, 0.2, 0.46], [-2.57, 0.54, 2.28], [-0.12, 0, 0], 0.095);
    // Nightstand with candle and books
    f.box(wood, [0.42, 0.05, 0.42], [-3.5, 0.62, 2.9], [0, 0, 0], 0.015);
    f.box(beamWood, [0.36, 0.58, 0.36], [-3.5, 0.3, 2.9], [0, 0, 0], 0.015);
    // Table laid for supper
    f.box(wood, [1.9, 0.08, 1.16], [0.7, 0.79, 0.35], [0, 0, 0], 0.03, 0.6);
    f.box(beamWood, [1.6, 0.1, 0.9], [0.7, 0.71, 0.35], [0, 0, 0], 0.01);
    for (const x of [-0.08, 1.48]) for (const z of [-0.06, 0.76]) f.box(beamWood, [0.1, 0.72, 0.1], [x, 0.36, z], [0, 0, 0], 0.025);
    f.box(beamWood, [1.5, 0.06, 0.06], [0.7, 0.2, 0.35]);
    f.box(linen, [0.52, 0.012, 1.3], [0.7, 0.838, 0.35], [0, 0, 0], 0.004, -1.4);
    for (const [x, z] of [[-0.3, 0.35], [0.35, 1.02], [1.05, 1.02], [0.7, -0.32], [1.9, 0.38]]) {
      f.cyl(wood, 0.2, 0.19, 0.05, [x, 0.47, z], [0, 0, 0], 18);
      for (let i = 0; i < 3; i++) {
        const a = i * 2.094 + x;
        f.cyl(beamWood, 0.022, 0.028, 0.47, [x + Math.cos(a) * 0.13, 0.23, z + Math.sin(a) * 0.13], [-Math.sin(a) * 0.14, 0, Math.cos(a) * 0.14], 7);
      }
    }
    const bowl: Array<[number, number]> = [[0.001, 0], [0.07, 0], [0.13, 0.05], [0.15, 0.1], [0.138, 0.1], [0.11, 0.055], [0.001, 0.045]];
    for (const [x, z] of [[-0.02, 0.35], [1.42, 0.35], [0.72, 0.74], [0.42, -0.06]]) {
      f.lathe(clay, bowl, [x, 0.83, z]);
      f.cyl(bread, 0.118, 0.1, 0.02, [x, 0.895, z], [0, 0, 0], 16); // stew
      f.box(wood, [0.02, 0.012, 0.2], [x + 0.19, 0.838, z], [0, 0.2, 0], 0.004);
    }
    f.box(wood, [0.62, 0.03, 0.3], [0.68, 0.86, 0.3], [0, 0.18, 0], 0.012);
    f.ball(bread, 0.15, [0.6, 0.94, 0.3], [1.35, 0.62, 0.85], [0, 0.18, 0]);
    f.ball(bread, 0.09, [0.86, 0.92, 0.26], [0.5, 0.95, 1]);
    const jug: Array<[number, number]> = [[0.001, 0], [0.08, 0], [0.115, 0.09], [0.1, 0.19], [0.06, 0.25], [0.075, 0.31], [0.06, 0.31]];
    f.lathe(glaze, jug, [1.12, 0.83, 0.12]);
    f.add(glaze, new THREE.TorusGeometry(0.07, 0.014, 8, 16, Math.PI), [1.21, 1.0, 0.12], [0, 0, -Math.PI / 2]);
    f.add(new THREE.MeshStandardMaterial({ map: tex.rug, roughness: 1, envMapIntensity: 0.4 }), new THREE.CircleGeometry(1.75, 40), [0.7, 0.012, 0.35], [-Math.PI / 2, 0, 0], [1.1, 0.82, 1]);

    // Stone hearth on the right-hand wall
    f.box(stone, [1.15, 0.14, 2.1], [3.3, 0.07, -0.25], [0, 0, 0], 0.03, 0.7);
    f.box(stone, [0.8, 1.35, 0.4], [3.48, 0.74, -1.05], [0, 0, 0], 0.04, 0.7);
    f.box(stone, [0.8, 1.35, 0.4], [3.48, 0.74, 0.55], [0, 0, 0], 0.04, 0.7);
    f.box(stone, [0.8, 0.36, 2.0], [3.48, 1.36, -0.25], [0, 0, 0], 0.04, 0.7);
    f.box(stone, [0.62, WALL_H - 1.55, 1.45], [3.6, (WALL_H + 1.55) / 2, -0.25], [0, 0, 0], 0.04, 0.7);
    f.box(soot, [0.1, 1.2, 1.25], [3.82, 0.7, -0.25], [0, 0, 0], F);
    f.box(beamWood, [1.0, 0.12, 2.3], [3.42, 1.6, -0.25], [0, 0, 0], 0.03);
    for (const [x, y, z, r] of [[3.36, 0.22, -0.42, 0.25], [3.4, 0.22, -0.08, -0.2], [3.4, 0.34, -0.24, 0.05]]) {
      f.cyl(beamWood, 0.07, 0.075, 0.66, [x, y, z], [Math.PI / 2, 0, r], 10);
    }
    for (let i = 0; i < 9; i++) f.ball(ember, 0.035 + (i % 3) * 0.012, [3.2 + (i % 4) * 0.1, 0.16, -0.6 + i * 0.085]);
    // Cauldron on its hook
    f.cyl(iron, 0.012, 0.012, 0.5, [3.4, 1.06, -0.25], [0, 0, 0], 6);
    f.ball(iron, 0.2, [3.4, 0.72, -0.25], [1, 0.82, 1]);
    f.add(iron, new THREE.TorusGeometry(0.18, 0.022, 8, 20), [3.4, 0.84, -0.25], [Math.PI / 2, 0, 0]);
    // Mantel: jars, plate, candles
    f.lathe(clay, [[0.001, 0], [0.07, 0], [0.1, 0.1], [0.06, 0.2], [0.07, 0.23], [0.001, 0.23]], [3.2, 1.66, -1.05]);
    f.lathe(glaze, [[0.001, 0], [0.05, 0], [0.075, 0.07], [0.04, 0.16], [0.05, 0.18], [0.001, 0.18]], [3.2, 1.66, -0.82]);
    f.cyl(clay, 0.17, 0.17, 0.02, [3.26, 1.84, 0.62], [0, 0, 1.35], 20);

    // Back wall: shelf with crockery and books, herbs, toy sword
    f.box(wood, [1.9, 0.05, 0.28], [0.1, 1.72, 3.14], [0, 0, 0], 0.012);
    f.box(wood, [1.9, 0.05, 0.28], [0.1, 1.28, 3.14], [0, 0, 0], 0.012);
    for (const x of [-0.8, 1.0]) f.box(beamWood, [0.06, 0.62, 0.22], [x, 1.46, 3.16], [0, 0, 0], 0.012);
    const books: Surface[] = [clay, green, curtain, glaze, bread, green, clay];
    books.forEach((m, i) => f.box(m, [0.055, 0.24 + (i % 3) * 0.035, 0.18], [-0.66 + i * 0.066, 1.44 + (i % 3) * 0.017, 3.14], [0, 0, i === 6 ? -0.22 : 0], 0.008));
    for (const x of [0.1, 0.36, 0.62]) f.lathe(x > 0.5 ? glaze : clay, bowl, [x, 1.305, 3.12]);
    for (const x of [-0.62, -0.32, -0.02, 0.28]) f.cyl(linen, 0.13, 0.13, 0.016, [x, 1.88, 3.2], [1.42, 0, 0], 20);
    f.lathe(clay, jug, [0.66, 1.745, 3.12]);
    // Wooden toy sword resting on two pegs: blade, guard, grip and pommel along one axis
    {
      const a = 0.38; // tilt from vertical
      const dx = -Math.sin(a), dy = Math.cos(a);
      const at = (d: number, z: number): [number, number, number] => [-2.35 + dx * d, 1.66 + dy * d, z];
      f.box(wood, [0.075, 0.7, 0.024], at(0.17, 3.19), [0, 0, a], 0.01);
      f.box(beamWood, [0.26, 0.05, 0.05], at(-0.2, 3.19), [0, 0, a], 0.012);
      f.cyl(beamWood, 0.022, 0.022, 0.2, at(-0.32, 3.19), [0, 0, a], 8);
      f.ball(beamWood, 0.034, at(-0.44, 3.19));
      for (const d of [-0.12, 0.34]) f.cyl(iron, 0.013, 0.013, 0.1, [-2.35 + dx * d - 0.045, 1.66 + dy * d - 0.03, 3.25], [Math.PI / 2, 0, 0], 6);
    }
    // Barrel, sack and broom beside the door
    f.lathe(wood, [[0.001, 0], [0.25, 0], [0.31, 0.22], [0.32, 0.42], [0.31, 0.62], [0.25, 0.84], [0.001, 0.84]], [3.28, 0, -2.75]);
    for (const y of [0.16, 0.68]) f.add(iron, new THREE.TorusGeometry(0.296, 0.014, 6, 24), [3.28, y, -2.75], [Math.PI / 2, 0, 0]);
    for (const [x, y, z] of [[3.2, 0.9, -2.8], [3.34, 0.9, -2.68], [3.25, 0.96, -2.7]]) f.ball(curtain, 0.065, [x, y, z]);
    f.ball(linen, 0.25, [3.3, 0.22, -2.12], [0.95, 1.05, 0.9]);
    f.cyl(wood, 0.016, 0.016, 1.35, [0.1, 0.78, -3.17], [0.08, 0, 0.08], 7);
    f.cyl(bread, 0.05, 0.13, 0.34, [0.15, 0.18, -3.12], [0.08, 0, 0.08], 10);
    // Flower pots on the sill
    // Sculpted terracotta sill pots with arching alpha-card leaves + blossoms (no spheres)
    for (const [x, s, seed] of [[-2.5, 1, 3], [-0.68, 0.85, 7]]) {
      const { pot, soil } = potGeometry(0.1 * s, 0.17 * s);
      f.add(clay, pot, [x, 1.14, -3.24]);
      f.add(SOIL, soil, [x, 1.14, -3.24]);
      f.add(getPlantMaterial(), plantGeometry(0.26 * s, seed, { leaves: 7, blossoms: 3, bloom: 0 }), [x, 1.14 + 0.15 * s, -3.24]);
    }
    // Curtains on a rod
    f.cyl(iron, 0.018, 0.018, 3.0, [-1.6, 2.78, -3.12], [0, 0, Math.PI / 2], 8);
    f.curtain(curtain, 0.62, 1.85, [-2.78, 1.86, -3.1], 0.5);
    f.curtain(curtain, 0.62, 1.85, [-0.42, 1.86, -3.1], -0.5);
    // Lived-in clutter: firewood by the hearth, herbs drying from the beam, apples, boots, cloak
    for (let i = 0; i < 9; i++) {
      const row = Math.floor(i / 4), k = i % 4;
      f.cyl(i % 2 ? beamWood : wood, 0.07, 0.075, 0.62, [3.3 + (k - 1.5) * 0.15 + row * 0.07, 0.08 + row * 0.13, 1.25], [Math.PI / 2, 0, 0], 7);
    }
    for (let i = 0; i < 5; i++) {
      const x = -0.1 + i * 0.36;
      f.cyl(iron, 0.004, 0.004, 0.3, [x, WALL_H - 0.36, -0.8], [0, 0, 0], 4);
      f.cyl(i % 2 ? green : petal, 0.035, 0.012, 0.2, [x, WALL_H - 0.58, -0.8], [0, i, 0], 6);
    }
    f.cyl(wood, 0.2, 0.17, 0.2, [-3.45, 0.1, -2.8], [0, 0, 0], 12);
    f.add(SOIL, new THREE.CircleGeometry(0.17, 14).rotateX(-Math.PI / 2), [-3.45, 0.19, -2.8]);
    f.add(getPlantMaterial(), plantGeometry(0.42, 11, { leaves: 6, ferns: 3, blossoms: 2, bloom: 1 }), [-3.45, 0.19, -2.8]);
    for (const dz of [0, 0.16]) {
      f.box(soot, [0.11, 0.2, 0.1], [-1.4, 0.1, 0.25 + dz], [0, 0.15, 0], 0.03);
      f.box(soot, [0.11, 0.05, 0.24], [-1.4, 0.025, 0.18 + dz], [0, 0.15, 0], 0.02);
    }
    f.cyl(iron, 0.015, 0.015, 0.14, [0.1, 1.85, -3.22], [Math.PI / 2, 0, 0], 6);
    f.curtain(curtain, 0.42, 1.05, [0.1, 1.33, -3.18], 0.2);
    f.box(clay, [0.5, 0.012, 0.36], [-3.2, 0.012, 0.7], [0, 0.3, 0], 0.004, -1.4);
    // Door leaf, swung open against the wall
    f.box(wood, [0.07, 2.42, 1.2], [2.5, 1.23, -2.62], [0, 0.22, 0], 0.015, 0.5);
    for (const y of [0.5, 1.95]) f.box(iron, [0.085, 0.06, 1.02], [2.5, y, -2.62], [0, 0.22, 0], 0.01);
    f.build(this.interiorGroup, false);

    const wardrobe = assets.instantiate('prop_wardrobe').root;
    wardrobe.position.set(2.85, 0, 2.3);
    wardrobe.rotation.y = -Math.PI * 0.75;
    this.interiorGroup.add(wardrobe);

    // ---------------------------------------------- INTACT: right wall, ceiling
    const up = new ShapeBatch(painted);
    up.box(wall, [0.24, WALL_H, 7], [4.0, WALL_H / 2, 0], [0, 0, 0], F, -0.36);
    for (const z of [-3.2, 1.5, 3.2]) up.box(beamWood, [0.16, WALL_H, 0.2], [3.84, WALL_H / 2, z], [0, 0, 0], 0.025, 0.4);
    up.box(boards, [8.3, 0.12, 7.1], [0, WALL_H + 0.06, 0], [0, 0, 0], F, 0.4);
    for (const z of [-2.4, -0.8, 0.8, 2.4]) up.box(beamWood, [7.9, 0.2, 0.18], [0, WALL_H - 0.1, z], [0, 0, 0], 0.03, 0.4);
    up.box(beamWood, [0.24, 0.24, 6.9], [-1.2, WALL_H - 0.14, 0], [0, 0, 0], 0.03, 0.4);
    // Drying herbs on the beams
    for (const [x, z] of [[2.1, 0.8], [2.4, 0.8], [2.7, 0.8], [-0.2, 2.4], [0.1, 2.4]]) {
      up.cyl(green, 0.02, 0.1, 0.34, [x, WALL_H - 0.4, z], [0, 0, 0.06], 7);
      // Bundle of dried blossoms hanging head-down (cards, not balls)
      up.add(getPlantMaterial(), plantGeometry(0.16, Math.round(x * 10 + z), { leaves: 3, blossoms: 2, bloom: 0 }).rotateX(Math.PI), [x, WALL_H - 0.5, z]);
    }
    up.build(this.intactGroup, true);

    // Hanging lantern over the table (swings when the ground shakes)
    const lamp = new ShapeBatch(painted);
    lamp.cyl(iron, 0.008, 0.008, 0.62, [0, -0.31, 0], [0, 0, 0], 6);
    lamp.cyl(iron, 0.03, 0.13, 0.1, [0, -0.66, 0], [0, 0, 0], 8);
    lamp.cyl(iron, 0.12, 0.12, 0.03, [0, -0.97, 0], [0, 0, 0], 8);
    for (let i = 0; i < 4; i++) lamp.cyl(iron, 0.008, 0.008, 0.28, [Math.cos(i * 1.571) * 0.1, -0.83, Math.sin(i * 1.571) * 0.1], [0, 0, 0], 5);
    lamp.cyl(wax, 0.035, 0.035, 0.12, [0, -0.89, 0], [0, 0, 0], 10);
    lamp.build(this.lantern, false);
    this.lantern.position.set(0.7, WALL_H - 0.18, 0.8);
    this.intactGroup.add(this.lantern);

    // Fire and candle flames
    const flameMat = new THREE.MeshBasicMaterial({
      map: tex.flame, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
    });
    const flameGeo = new THREE.PlaneGeometry(1, 1.5).translate(0, 0.68, 0);
    const addFlame = (parent: THREE.Object3D, x: number, y: number, z: number, s: number, yaw: number) => {
      if (parent === this.intactGroup) {
        this.flameSpecs.push([x, y, z, s, yaw]);
        return;
      }
      const m = new THREE.Mesh(flameGeo, flameMat);
      m.position.set(x, y, z);
      m.rotation.y = yaw;
      m.scale.setScalar(s);
      m.userData.s = s;
      this.flames.push(m);
      parent.add(m);
    };
    addFlame(this.intactGroup, 3.32, 0.17, -0.25, 0.62, Math.PI / 2);
    addFlame(this.intactGroup, 3.42, 0.17, -0.42, 0.46, Math.PI / 2 + 0.7);
    addFlame(this.intactGroup, 3.42, 0.17, -0.06, 0.42, Math.PI / 2 - 0.7);
    const candles = new ShapeBatch(painted);
    for (const [x, y, z, yaw] of [[-3.5, 0.65, 2.9, 2.4], [3.2, 1.66, 0.25, Math.PI / 2], [3.2, 1.66, 0.4, Math.PI / 2], [0.16, 0.845, 0.62, 2.4]]) {
      const h = 0.13 + (x > 3 ? (z - 0.2) * 0.3 : 0.02);
      candles.cyl(wax, 0.022, 0.026, h, [x, y + h / 2, z], [0, 0, 0], 9);
      candles.cyl(iron, 0.06, 0.06, 0.012, [x, y + 0.006, z], [0, 0, 0], 12);
      addFlame(this.intactGroup, x, y + h, z, 0.075, yaw);
    }
    candles.build(this.intactGroup, false);
    addFlame(this.lantern, 0, -0.83, 0, 0.07, 2.4);
    this.flameInst = new THREE.InstancedMesh(flameGeo, flameMat, this.flameSpecs.length);
    this.flameInst.frustumCulled = false;
    this.intactGroup.add(this.flameInst);
    this.updateFlames(0);

    // Soft halos around the hearth and the lantern
    const halo = (parent: THREE.Object3D, x: number, y: number, z: number, s: number, o: number) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex.glow, color: 0xff9a44, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      sp.position.set(x, y, z);
      sp.scale.setScalar(s);
      parent.add(sp);
    };
    halo(this.intactGroup, 3.1, 0.5, -0.25, 2.0, 0.22);
    halo(this.lantern, 0, -0.84, 0, 0.9, 0.2);
    this.interiorGroup.add(this.intactGroup);

    // -------------------------------------------------- HALF-RUINED (Scene 4+)
    const r = new ShapeBatch();
    r.box(charredStone, [0.26, 2.2, 3.2], [4.0, 1.1, 1.8], [0, 0, 0], F);
    r.box(charredStone, [0.26, 0.9, 2.8], [4.0, 0.45, -1.9], [0, 0, 0], F);
    r.box(charred, [4.4, 0.22, 4.2], [-2.1, 3.75, 1.5], [-0.32, 0, 0.12]);
    r.box(charred, [3.8, 0.16, 0.18], [1.6, 1.2, -0.5], [0.2, 0.35, -0.68]);
    r.box(charred, [2.6, 0.14, 0.22], [2.2, 0.12, -1.4], [0.04, -0.5, 0.08]);
    r.box(charred, [1.8, 0.18, 0.32], [0.4, 0.14, -1.9], [0.08, 0.72, -0.05]);
    r.box(charredStone, [0.9, 0.45, 0.85], [3.1, 0.22, -2.2], [0.1, 0.4, -0.15], 0.08);
    r.build(this.ruinedGroup, true);
    this.ruinedGroup.visible = false;
    this.interiorGroup.add(this.ruinedGroup);

    // ------------------------------------------- LIGHT SHAFTS THROUGH THE WINDOW
    this.beamMat = new THREE.MeshBasicMaterial({
      map: tex.beam, color: 0xffe096, transparent: true, opacity: 0.18,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
    });
    const shafts = new ShapeBatch();
    for (let i = 0; i < 3; i++) {
      shafts.add(this.beamMat, new THREE.PlaneGeometry(2.2, 4.4).translate(0, -2.2, 0), [-1.6, 2.55 - i * 0.45, -3.25], [-0.98, 0, 0.1]);
    }
    shafts.build(this.beams, false).forEach((m) => { m.receiveShadow = false; });
    this.interiorGroup.add(this.beams);
    for (let i = 0; i < MOTE_COUNT; i++) {
      this.motePositions[i * 3] = -2.9 + ((i * 0.618) % 1) * 3.6;
      this.motePositions[i * 3 + 1] = 0.4 + ((i * 0.377) % 1) * 2.2;
      this.motePositions[i * 3 + 2] = -3 + ((i * 0.754) % 1) * 4.2;
    }
    this.motePoints = this.points(this.motePositions, tex.glow, 0xffe9b8, 0.028, 0.7, THREE.AdditiveBlending);
    this.interiorGroup.add(this.motePoints);

    // --- NON-SHADOW INTERIOR LIGHTS (strictly castShadow = false) ---
    this.windowLight = new THREE.PointLight(0xffd68a, 3.2, 13, 1.5);
    this.windowLight.castShadow = false;
    this.windowLight.position.set(-1.6, 2.2, -2.4);
    this.interiorGroup.add(this.windowLight);
    this.hearthLight = new THREE.PointLight(0xff9c4a, 0, 11, 1.5);
    this.hearthLight.castShadow = false;
    this.hearthLight.position.set(2.35, 1.1, -0.2);
    this.interiorGroup.add(this.hearthLight);
    this.porchLight = new THREE.PointLight(0xfff1d6, 0, 26, 1.1);
    this.porchLight.castShadow = false;
    this.porchLight.position.set(5.5, 5.5, -10.5);
    this.exteriorGroup.add(this.porchLight);

    // Doorway marker that guides the player in and out
    this.doorGlowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 1.5),
      new THREE.MeshBasicMaterial({
        map: tex.glow, color: 0xffe09e, transparent: true, opacity: 0.32,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    this.doorGlowMesh.rotation.x = -Math.PI / 2;
    this.group.add(this.doorGlowMesh);

    // --- DRIFTING SMOKE & ASH PARTICLES FOR RUINED STATE ---
    this.ashPositions = new Float32Array(RUIN_ASH_COUNT * 3);
    for (let i = 0; i < RUIN_ASH_COUNT; i++) {
      this.ashPositions[i * 3] = (Math.random() - 0.5) * 9.5;
      this.ashPositions[i * 3 + 1] = Math.random() * 5.2;
      this.ashPositions[i * 3 + 2] = (Math.random() - 0.5) * 8.5;
    }
    this.ashPoints = this.points(this.ashPositions, tex.puff, 0x9e9a98, 0.12, 0.65);
    this.ashPoints.visible = false;
    this.group.add(this.ashPoints);

    this.smokePoints = this.points(this.smokePositions, tex.puff, 0xd8d2cc, 1.5, 0.2);
    this.exteriorGroup.add(this.smokePoints);

    this.group.add(this.interiorGroup);
    this.setRuined(false);
    this.setInteriorMode(false);
    scene.add(this.group);
  }

  private points(
    data: Float32Array,
    map: THREE.Texture,
    color: number,
    size: number,
    opacity: number,
    blending: THREE.Blending = THREE.NormalBlending,
  ): THREE.Points {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data, 3));
    const p = new THREE.Points(geo, new THREE.PointsMaterial({ map, color, size, opacity, transparent: true, depthWrite: false, blending }));
    p.frustumCulled = false;
    return p;
  }

  private buildExterior(
    assets: AssetManager,
    yard: number,
    painted: THREE.Material,
    m: Record<'stone' | 'clay' | 'green' | 'petal' | 'charred' | 'charredStone', Surface>,
  ): void {
    this.exteriorGroup.position.y = yard;
    this.exteriorModel = assets.instantiate('env_village_house').root;
    this.exteriorModel.position.set(0, -0.26, 0);
    this.exteriorModel.rotation.y = Math.PI;
    this.exteriorGroup.add(this.exteriorModel);

    const garden = new ShapeBatch(painted);
    // Stepping stones from the door to the yard
    for (let i = 0; i < 5; i++) {
      garden.cyl(m.stone, 0.36 - (i % 2) * 0.05, 0.4, 0.14, [(i % 2 ? 0.16 : -0.12), -0.14, -3.75 - i * 0.78], [0, i, 0], 9);
    }
    // Flower tubs either side of the door
    for (const x of [-1.25, 1.2]) {
      const { pot, soil } = potGeometry(0.25, 0.4);
      garden.add(m.clay, pot, [x, -0.14, -3.6]);
      garden.add(SOIL, soil, [x, -0.14, -3.6]);
      garden.add(getPlantMaterial(), plantGeometry(0.62, x > 0 ? 5 : 9, { leaves: 9, ferns: 3, blossoms: 5, bloom: x > 0 ? 2 : 0 }), [x, 0.22, -3.6]);
    }
    garden.build(this.exteriorGarden, true);
    this.exteriorGroup.add(this.exteriorGarden);

    // Charred rubble & fallen beams around the house when ruined (Scene 4+)
    const d = new ShapeBatch();
    d.box(m.charred, [2.8, 0.16, 0.22], [-2.4, 0.12, -3.9], [0.06, 0.45, 0.08]);
    d.box(m.charred, [2.2, 0.18, 0.24], [2.6, 0.14, -3.7], [0.04, -0.62, -0.05]);
    d.box(m.charredStone, [1.1, 0.45, 0.9], [-1.6, 0.22, -4.3], [0.12, 0.35, -0.1], 0.08);
    d.build(this.exteriorRuinedDebris, true);
    this.exteriorGroup.add(this.exteriorRuinedDebris);
    this.group.add(this.exteriorGroup);
  }

  setWindowLight(colorHex: number, intensity: number, beamOpacity = 0.18): void {
    this.windowLight.color.setHex(colorHex);
    this.windowLight.intensity = intensity;
    this.beamMat.color.setHex(colorHex);
    this.beamMat.opacity = beamOpacity;
    this.beams.visible = beamOpacity > 0.005;
  }

  /** Ground tremor: sets the lantern swinging. */
  shake(amount: number): void {
    this.swing = Math.max(this.swing, amount);
  }

  /** Terrain height in house-local units (0 = room floor). */
  groundLocal(x: number, z: number): number {
    return this.terrain.getTerrainHeight(this.origin.x + x, this.origin.z + z) - this.floorY;
  }

  /** Morning fill on the front of the house for the opening establishing shot. */
  setPorchFill(intensity: number): void {
    this.porchLight.intensity = intensity;
  }

  setDoorHighlight(visible: boolean): void {
    this.doorGlowMesh.visible = visible;
  }

  /** Toggle between the furnished room (Scenes 1/3/4 indoor) and env_village_house.glb (Yard/Wide/Journey). */
  setInteriorMode(inside: boolean): void {
    this.interiorGroup.visible = inside;
    this.exteriorGroup.visible = !inside;
    if (inside) this.doorGlowMesh.position.set(1.5, 0.05, -3.0);
    else this.doorGlowMesh.position.set(0, this.doorOutsidePos.y - this.floorY + 0.14, -4.3);
  }

  setRuined(ruined: boolean): void {
    this.ruined = ruined;
    this.intactGroup.visible = !ruined;
    this.ruinedGroup.visible = ruined;
    this.exteriorRuinedDebris.visible = ruined;
    this.exteriorGarden.visible = !ruined;
    this.smokePoints.visible = !ruined;
    this.motePoints.visible = !ruined;
    this.ashPoints.visible = ruined;
    this.swing = 0;
    for (const t of this.tinted) t.mat.color.setHex(ruined ? t.ruin : t.home);
    if (ruined) {
      this.exteriorModel.position.set(0, -0.78, 0);
      this.exteriorModel.rotation.set(0.05, Math.PI, -0.09);
      this.hearthLight.intensity = 0;
      this.setWindowLight(0x7c8694, 1.1, 0.0);
    } else {
      this.exteriorModel.position.set(0, -0.26, 0);
      this.exteriorModel.rotation.set(0, Math.PI, 0);
      this.setWindowLight(0xffd68a, 3.2, 0.18);
    }
  }

  private updateFlames(elapsed: number): void {
    const inst = this.flameInst;
    if (!inst) return;
    for (let i = 0; i < this.flameSpecs.length; i++) {
      const [x, y, z, sc, yaw] = this.flameSpecs[i];
      _flameP.set(x, y, z);
      _flameQ.setFromEuler(_flameE.set(0, yaw, 0));
      _flameS.set(
        sc * (1 + 0.08 * Math.sin(elapsed * 9 + i * 2.1)),
        sc * (1 + 0.16 * Math.sin(elapsed * 13 + i * 1.7) + 0.07 * Math.sin(elapsed * 23 + i)),
        sc,
      );
      inst.setMatrixAt(i, _flameM.compose(_flameP, _flameQ, _flameS));
    }
    inst.instanceMatrix.needsUpdate = true;
  }

  getInteriorBounds(): RoomBounds {
    return this.bounds;
  }

  update(dt: number, elapsed: number): void {
    if (this.doorGlowMesh.visible) {
      (this.doorGlowMesh.material as THREE.MeshBasicMaterial).opacity = 0.4 + Math.sin(elapsed * 3.5) * 0.16;
    }
    if (!this.ruined && this.interiorGroup.visible) {
      const flick = Math.sin(elapsed * 11) * 0.5 + Math.sin(elapsed * 17.3 + 1) * 0.3 + Math.sin(elapsed * 29) * 0.2;
      this.hearthLight.intensity = 7.5 + flick * 1.1;
      this.updateFlames(elapsed);
      for (let i = 0; i < this.flames.length; i++) {
        const fl = this.flames[i];
        const s = fl.userData.s as number;
        fl.scale.set(
          s * (1 + 0.08 * Math.sin(elapsed * 9 + i * 2.1)),
          s * (1 + 0.16 * Math.sin(elapsed * 13 + i * 1.7) + 0.07 * Math.sin(elapsed * 23 + i)),
          s,
        );
      }
      this.swing = Math.max(0, this.swing - dt * 0.09);
      const sway = 0.018 + this.swing * 0.42;
      this.lantern.rotation.set(Math.sin(elapsed * 2.9) * sway * 0.7, 0, Math.sin(elapsed * 2.5 + 0.8) * sway);
      const p = this.motePositions;
      for (let i = 0; i < MOTE_COUNT; i++) {
        p[i * 3] += Math.sin(elapsed * 0.4 + i) * 0.05 * dt;
        p[i * 3 + 1] += Math.sin(elapsed * 0.31 + i * 1.9) * 0.06 * dt;
        p[i * 3 + 2] += Math.cos(elapsed * 0.35 + i * 0.7) * 0.05 * dt;
      }
      (this.motePoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else if (!this.ruined) {
      const p = this.smokePositions;
      for (let i = 0; i < SMOKE_COUNT; i++) {
        const k = (elapsed * 0.1 + i / SMOKE_COUNT) % 1;
        p[i * 3] = this.chimney[0] + k * 1.5 + Math.sin(elapsed * 0.7 + i) * 0.15 * k;
        p[i * 3 + 1] = this.chimney[1] + k * 4.2;
        p[i * 3 + 2] = this.chimney[2] + Math.sin(i * 2.3) * 0.3 * k;
      }
      (this.smokePoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    if (this.ruined) {
      const p = this.ashPositions;
      for (let i = 0; i < RUIN_ASH_COUNT; i++) {
        const i3 = i * 3;
        p[i3] += Math.sin(elapsed * 0.8 + i) * 0.18 * dt;
        p[i3 + 1] += (0.28 + (i % 4) * 0.08) * dt;
        p[i3 + 2] += Math.cos(elapsed * 0.6 + i) * 0.14 * dt;
        if (p[i3 + 1] > 5.4) {
          p[i3 + 1] = 0.1;
          p[i3] = ((i * 1.73) % 9.0) - 4.5;
          p[i3 + 2] = ((i * 2.17) % 8.0) - 4.0;
        }
      }
      (this.ashPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}

/**
 * Wooden + Straw Training Dummy for Scene 2 Combo Practice (pure primitives, zero allocations).
 */
export class TrainingDummy {
  readonly group = new THREE.Group();
  readonly pivot = new THREE.Group();
  readonly position = new THREE.Vector3();

  private wobbleVelX = 0;
  private wobbleVelZ = 0;
  private wobbleX = 0;
  private wobbleZ = 0;
  private flashTimer = 0;
  private readonly torsoMat: THREE.MeshStandardMaterial;

  constructor(parent: THREE.Object3D, x: number, y: number, z: number) {
    this.position.set(x, y, z);
    this.group.position.copy(this.position);
    this.group.add(this.pivot);

    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3c22, roughness: 0.9 });
    this.torsoMat = new THREE.MeshStandardMaterial({ color: 0xc29e65, roughness: 0.92, emissive: 0x000000 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0x876238, roughness: 0.95 });

    // Base block
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.24, 10), woodMat);
    base.position.y = 0.12;
    this.group.add(base);

    // Vertical post
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.75, 8), woodMat);
    post.position.y = 0.9;
    this.pivot.add(post);

    // Crossbar arms
    const arms = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.11, 0.11), woodMat);
    arms.position.y = 1.28;
    this.pivot.add(arms);

    // Straw torso
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.72, 10), this.torsoMat);
    torso.position.y = 1.18;
    this.pivot.add(torso);

    // Rope belt
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.035, 6, 14), ropeMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 1.04;
    this.pivot.add(belt);

    // Straw head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), this.torsoMat);
    head.position.y = 1.72;
    this.pivot.add(head);

    parent.add(this.group);
  }

  hit(dirX: number, dirZ: number, heavy: boolean): void {
    const strength = heavy ? 8.5 : 5.2;
    this.wobbleVelX += dirZ * strength;
    this.wobbleVelZ -= dirX * strength;
    this.flashTimer = 0.16;
    this.torsoMat.emissive.setHex(heavy ? 0xffaa44 : 0xffe090);
    this.torsoMat.emissiveIntensity = 0.85;
  }

  update(dt: number): void {
    // Spring-damper wobble
    const k = 42;
    const damp = 7.5;
    this.wobbleVelX += (-k * this.wobbleX - damp * this.wobbleVelX) * dt;
    this.wobbleVelZ += (-k * this.wobbleZ - damp * this.wobbleVelZ) * dt;
    this.wobbleX += this.wobbleVelX * dt;
    this.wobbleZ += this.wobbleVelZ * dt;
    this.pivot.rotation.x = THREE.MathUtils.clamp(this.wobbleX, -0.55, 0.55);
    this.pivot.rotation.z = THREE.MathUtils.clamp(this.wobbleZ, -0.55, 0.55);

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.torsoMat.emissive.setHex(0x000000);
        this.torsoMat.emissiveIntensity = 0;
      }
    }
  }
}
