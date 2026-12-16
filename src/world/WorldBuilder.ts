import * as THREE from 'three';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from './TerrainSystem';
import type { WorldInteractivity } from './WorldInteractivity';
import type { FoliageAndClutter } from './FoliageAndClutter';
import type { BakedTextures } from '../shaders/TextureBaker';
import {
  FLOATING_ROCK_STEPPING_STONES,
  GOTHIC_BRIDGE_POS,
  WIND_GEYSERS,
  ZONES,
} from './WorldMapConfig';
import { bus } from '../core/EventBus';
import { WorldMorphUniforms } from '../shaders/WorldMorphInjector';
import { OpenWorldDressing } from './OpenWorldDressing';

export interface ShrineNode {
  zoneId: number;
  position: THREE.Vector3;
  flameLight: THREE.PointLight; // Non-shadow warm glow
  flameSprite: THREE.Mesh;
  activated: boolean;
}

/**
 * Constructs the entire 5-Zone 420m × 420m Action World strictly under < 140 Draw Calls:
 * - Instanced Village Houses + Beveled Stone Foundation Plinths + Contact Grounding Shadows
 * - Trees, boulders, arches, towers & statues sunk 0.18m-0.32m into terrain (ZERO floating props!)
 * - 5 Auto-Flow Hearthfire Shrines & 4 Glowing Wind Geysers
 * - Zone 4 Floating Ash Citadel (y = 92m sky island, stepping stones, Skybridge, Citadel Gate, Colosseum)
 */
export class WorldBuilder {
  readonly shrines: ShrineNode[] = [];
  /** Shrine of the First Dawn / Winged Cliff Pedestal overlooking Zone 3's Shattered Chasm (post-Boss 2 Wing Awakening). */
  readonly wingPedestalPos = new THREE.Vector3();
  private wingBeaconMesh: THREE.Mesh | null = null;
  private readonly geyserRings: THREE.Mesh[] = [];
  private readonly zoneStaticGroups: THREE.Group[] = [];
  private readonly citadelFloorPieces: THREE.Mesh[] = [];
  private citadelShattered = false;

  constructor(
    scene: THREE.Scene,
    assets: AssetManager,
    terrain: TerrainSystem,
    interactivity: WorldInteractivity,
    clutter: FoliageAndClutter,
    textures: BakedTextures,
  ) {
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group();
      scene.add(g);
      this.zoneStaticGroups.push(g);
    }

    const yAt = (x: number, z: number) => terrain.getTerrainHeight(x, z);
    // Footprint-aware grounding: lowest of 5 samples across the base radius, sunk 0.30m (no edge ever floats on slopes)
    const groundAt = (x: number, z: number, r: number) =>
      Math.min(
        terrain.computeBaseHeight(x, z),
        terrain.computeBaseHeight(x + r, z),
        terrain.computeBaseHeight(x - r, z),
        terrain.computeBaseHeight(x, z + r),
        terrain.computeBaseHeight(x, z - r),
      ) - 0.3;

    // =========================================================================
    // ZONE 0: VILLAGE OF HOME (0, 140)
    // =========================================================================
    const houseSpots: Array<[number, number, number]> = [
      [-17, 134, 0.45],
      [17, 134, -0.45],
      [-21, 150, 1.15],
      [21, 150, -1.15],
      [-12, 160, 0.22],
      [12, 160, -0.22],
    ];

    // Instance all 6 Village Houses (1 draw call instead of 6+!) + Beveled Stone Foundation Plinths (1 draw call!)
    const houseParts = assets.extractInstancedParts('env_village_house');
    const dummy = new THREE.Object3D();
    for (const part of houseParts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, houseSpots.length);
      im.castShadow = true;
      im.receiveShadow = true;
      im.matrixAutoUpdate = false;
      houseSpots.forEach(([hx, hz, rot], idx) => {
        const hy = yAt(hx, hz);
        dummy.position.set(hx, hy - 0.12, hz);
        dummy.rotation.set(0, rot, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      this.zoneStaticGroups[0].add(im);
    }

    // Beveled stone foundation plinths under every cottage so zero edges ever float on slopes
    const plinthShape = new THREE.Shape();
    plinthShape.moveTo(-4.1, -3.5);
    plinthShape.lineTo(4.1, -3.5);
    plinthShape.lineTo(4.1, 3.5);
    plinthShape.lineTo(-4.1, 3.5);
    plinthShape.closePath();
    // Unit depth, scaled per house so each plinth reaches below the lowest ground under its footprint.
    const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, {
      depth: 1,
      bevelEnabled: true,
      bevelSize: 0.12,
      bevelThickness: 0.1,
      bevelSegments: 2,
    });
    plinthGeo.rotateX(Math.PI / 2);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0xa89f94,
      map: textures.rockAlbedo,
      normalMap: textures.rockNormal,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.85,
    });
    const plinthIM = new THREE.InstancedMesh(plinthGeo, plinthMat, houseSpots.length);
    plinthIM.receiveShadow = true;
    plinthIM.matrixAutoUpdate = false;
    houseSpots.forEach(([hx, hz, rot], idx) => {
      const hy = yAt(hx, hz);
      let low = hy;
      const c = Math.cos(rot), sn = Math.sin(rot);
      for (let u = -4.2; u <= 4.2; u += 1.05) {
        for (let v = -3.6; v <= 3.6; v += 0.9) low = Math.min(low, yAt(hx + u * c + v * sn, hz - u * sn + v * c));
      }
      dummy.position.set(hx, hy + 0.18, hz);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.set(1, Math.max(0.72, hy + 0.18 - low + 0.35), 1);
      dummy.updateMatrix();
      plinthIM.setMatrixAt(idx, dummy.matrix);
      clutter.registerContactShadow(hx, hy, hz, 5.8);
    });
    plinthIM.instanceMatrix.needsUpdate = true;
    this.zoneStaticGroups[0].add(plinthIM);

    // Relocated well off to the right edge of the Village plaza (+10.5, 126) so the central Golden Corridor (x = -8..+8) is 100% clear!
    const wellY = yAt(10.5, 126);
    const well = assets.instantiate('env_village_well').root;
    well.position.set(10.5, wellY - 0.16, 126);
    this.zoneStaticGroups[0].add(well);
    clutter.registerContactShadow(10.5, wellY, 126, 2.2);

    // Oak grove (sunk 0.26m into earth + contact shadows!)
    const oakCoords: Array<[number, number]> = [
      [-28, 122], [28, 122], [-34, 138], [34, 138], [-32, 156], [32, 156],
      [-20, 172], [20, 172], [-12, 112], [14, 110], [-25, 102], [24, 100],
      [-40, 126], [38, 118],
    ];
    interactivity.addBatch(
      'env_tree_oak',
      0,
      oakCoords.map(([x, z], i) => {
        const y = yAt(x, z);
        const sc = 0.92 + (i % 3) * 0.12;
        clutter.registerContactShadow(x, y, z, 3.2 * sc);
        return { x, y: y - 0.26, z, rotY: i * 1.1, scale: sc };
      }),
      { radius: 1.4, height: 11, flammable: true },
    );

    // =========================================================================
    // ZONE 1: FROSTFANG RIVER VALLEY (-95, 35)
    // =========================================================================
    const bridge = assets.instantiate('env_gothic_bridge').root;
    // Rotate perpendicular across the E-W river channel & sink piers firmly into the riverbed!
    bridge.position.set(GOTHIC_BRIDGE_POS.x, -0.45, GOTHIC_BRIDGE_POS.z);
    bridge.rotation.y = Math.PI * 0.5 - 0.14;
    this.zoneStaticGroups[1].add(bridge);

    const pineCoords: Array<[number, number]> = [
      [-55, 42], [-66, 36], [-78, 46], [-115, 55], [-132, 42], [-140, 22],
      [-136, 4], [-126, -12], [-80, 16], [-74, 28], [-112, -16], [-94, -18],
      [-64, 10], [-145, 58], [-46, 52],
    ];
    interactivity.addBatch(
      'env_tree_snow_pine',
      1,
      pineCoords.map(([x, z], i) => {
        const y = terrain.computeBaseHeight(x, z);
        const sc = 0.9 + (i % 4) * 0.1;
        clutter.registerContactShadow(x, y, z, 2.8 * sc);
        return { x, y: groundAt(x, z, 1.4 * sc), z, rotY: i * 0.9, scale: sc };
      }),
      { radius: 1.3, height: 12, flammable: true },
    );

    // 6 Destructible env_ice_pillars ringing Frostfang Drake Arena (-105, 15)
    const icePillarPlacements: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      const px = -105 + Math.cos(a) * 16.5;
      const pz = 15 + Math.sin(a) * 16.5;
      const py = yAt(px, pz);
      clutter.registerContactShadow(px, py, pz, 2.4);
      icePillarPlacements.push({ x: px, y: groundAt(px, pz, 1.4), z: pz, rotY: a });
    }
    interactivity.addBatch('env_ice_pillar', 1, icePillarPlacements, {
      radius: 1.4,
      height: 7.5,
      flammable: false,
      isIcePillar: true,
    });

    // =========================================================================
    // ZONE 2: CURSED ANCIENT FOREST (-80, -85)
    // =========================================================================
    const cursedTreeCoords: Array<[number, number]> = [
      [-110, -45], [-98, -42], [-66, -48], [-54, -64], [-116, -72], [-118, -96],
      [-112, -120], [-95, -134], [-68, -136], [-46, -122], [-42, -92], [-50, -76],
      [-104, -84], [-60, -64], [-125, -58], [-38, -108],
    ];
    interactivity.addBatch(
      'env_tree_cursed',
      2,
      cursedTreeCoords.map(([x, z], i) => {
        const y = yAt(x, z);
        const sc = 0.95 + (i % 3) * 0.12;
        clutter.registerContactShadow(x, y, z, 3.4 * sc);
        return { x, y: groundAt(x, z, 1.6 * sc), z, rotY: i * 1.3, scale: sc };
      }),
      { radius: 1.5, height: 13, flammable: true },
    );

    const boulderCoords: Array<[number, number]> = [
      [-94, -36], [-72, -40], [-102, -64], [-58, -82], [-96, -118], [-52, -106], [-32, -96], [-18, -94],
    ];
    interactivity.addBatch(
      'env_forest_boulder',
      2,
      boulderCoords.map(([x, z], i) => {
        const y = terrain.computeBaseHeight(x, z);
        const sc = 0.85 + (i % 3) * 0.25;
        clutter.registerContactShadow(x, y, z, 2.5 * sc);
        return { x, y: groundAt(x, z, 1.8 * sc) - 0.06, z, rotY: i * 1.7, scale: sc };
      }),
      { radius: 1.8, height: 3.5, flammable: false },
    );

    const archPlacements: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ax = -75 + Math.cos(a) * 23;
      const az = -105 + Math.sin(a) * 23;
      const ay = yAt(ax, az);
      clutter.registerContactShadow(ax, ay, az, 4.2);
      archPlacements.push({ x: ax, y: groundAt(ax, az, 2.2), z: az, rotY: -a + Math.PI * 0.5 });
    }
    interactivity.addBatch('env_ruin_arch', 2, archPlacements, { radius: 2.2, height: 9.5, flammable: false });

    // =========================================================================
    // ZONE 3: SKY-SHATTERED SPIRE (45, -105) -> Summit (65, -125, y = 34m)
    // =========================================================================
    const towerCoords: Array<[number, number]> = [
      [18, -76], [48, -72], [86, -106], [42, -142],
    ];
    interactivity.addBatch(
      'env_watchtower',
      3,
      towerCoords.map(([x, z], i) => {
        const y = yAt(x, z);
        clutter.registerContactShadow(x, y, z, 4.5);
        return { x, y: groundAt(x, z, 2.8) - 0.05, z, rotY: i * 0.8 };
      }),
      { radius: 2.8, height: 16, flammable: false },
    );

    const deadwoodCoords: Array<[number, number]> = [
      [12, -88], [26, -68], [44, -84], [74, -88], [92, -122], [84, -148], [52, -154], [28, -120],
    ];
    interactivity.addBatch(
      'env_tree_deadwood',
      3,
      deadwoodCoords.map(([x, z], i) => {
        return { x, y: groundAt(x, z, 1.2), z, rotY: i * 1.4 };
      }),
      { radius: 1.2, height: 10, flammable: true },
    );

    // =========================================================================
    // ZONE 4: FLOATING ASH CITADEL (y = 92m directly above Zone 3 peak!)
    // =========================================================================
    const rockParts = assets.extractInstancedParts('env_floating_rock');
    const allRocks: THREE.Vector3[] = [...FLOATING_ROCK_STEPPING_STONES];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      allRocks.push(new THREE.Vector3(65 + Math.cos(a) * 32, 104 + (i % 2) * 8, -135 + Math.sin(a) * 32));
    }
    for (const part of rockParts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, allRocks.length);
      im.castShadow = true;
      im.receiveShadow = true;
      im.matrixAutoUpdate = false;
      allRocks.forEach((pos, idx) => {
        dummy.position.set(pos.x, pos.y - 5.8, pos.z);
        dummy.rotation.set(0, idx * 1.2, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);
        terrain.registerElevatedDisk(pos.x, pos.z, 7.2, pos.y);
      });
      im.instanceMatrix.needsUpdate = true;
      this.zoneStaticGroups[4].add(im);
    }

    // Underside magma glow (1 additive instanced draw) + storm-lit cloud sea below the citadel (1 draw)
    this.buildZone4Underglow(allRocks, textures);

    const stoneDeckMat = new THREE.MeshStandardMaterial({
      color: 0x2a2228,
      map: textures.rockAlbedo,
      normalMap: textures.rockNormal,
      roughness: 0.78,
      metalness: 0.2,
      envMapIntensity: 1.05,
    });
    const skybridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(14, 2.4, 34), stoneDeckMat);
    skybridgeDeck.position.set(65, 90.8, -86);
    skybridgeDeck.receiveShadow = true;
    this.zoneStaticGroups[4].add(skybridgeDeck);
    terrain.registerElevatedRect(65, -86, 7.2, 17.5, 92.0, 0);

    const arenaMain = new THREE.Mesh(new THREE.CylinderGeometry(35, 29, 3.2, 24), stoneDeckMat);
    arenaMain.position.set(65, 90.4, -135);
    arenaMain.receiveShadow = true;
    this.zoneStaticGroups[4].add(arenaMain);
    this.citadelFloorPieces.push(arenaMain);
    terrain.registerElevatedDisk(65, -135, 35.5, 92.0);

    const gate = assets.instantiate('env_citadel_gate').root;
    gate.position.set(65, 92, -103);
    this.zoneStaticGroups[4].add(gate);

    const statuePlacements: Array<{ x: number; y: number; z: number; rotY: number }> = [
      { x: 59.5, y: 92, z: -76, rotY: Math.PI / 2 },
      { x: 70.5, y: 92, z: -76, rotY: -Math.PI / 2 },
      { x: 59.5, y: 92, z: -90, rotY: Math.PI / 2 },
      { x: 70.5, y: 92, z: -90, rotY: -Math.PI / 2 },
    ];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      statuePlacements.push({
        x: 65 + Math.cos(a) * 29,
        y: 92,
        z: -135 + Math.sin(a) * 29,
        rotY: -a - Math.PI / 2,
      });
    }
    interactivity.addBatch('env_knight_statue', 4, statuePlacements, { radius: 1.5, height: 6.0, flammable: false });

    // =========================================================================
    // 5 AUTO-FLOW HEARTHFIRE SHRINES
    // =========================================================================
    const flameGeo = new THREE.OctahedronGeometry(0.42, 1);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa838 });

    for (const z of ZONES) {
      const sy = z.id === 4 ? z.shrinePos.y : yAt(z.shrinePos.x, z.shrinePos.z);
      const shrineObj = assets.instantiate('env_hearthfire_shrine').root;
      shrineObj.position.set(z.shrinePos.x, sy - 0.14, z.shrinePos.z);
      this.zoneStaticGroups[z.id].add(shrineObj);
      clutter.registerContactShadow(z.shrinePos.x, sy, z.shrinePos.z, 2.5);

      const flameSprite = new THREE.Mesh(flameGeo, flameMat);
      flameSprite.position.set(z.shrinePos.x, sy + 2.35, z.shrinePos.z);
      this.zoneStaticGroups[z.id].add(flameSprite);

      const flameLight = new THREE.PointLight(0xff8e36, 2.2, 16, 1.8);
      flameLight.castShadow = false;
      flameLight.position.set(z.shrinePos.x, sy + 2.6, z.shrinePos.z);
      this.zoneStaticGroups[z.id].add(flameLight);

      this.shrines.push({
        zoneId: z.id,
        position: new THREE.Vector3(z.shrinePos.x, sy, z.shrinePos.z),
        flameLight,
        flameSprite,
        activated: z.id === 0,
      });
    }

    // Shrine of the First Dawn / Winged Cliff Pedestal at the Zone 2 -> Zone 3 Shattered Chasm edge (-18, -92)
    const wpX = -18;
    const wpZ = -92;
    const wpY = yAt(wpX, wpZ);
    this.wingPedestalPos.set(wpX, wpY, wpZ);
    const wingShrine = assets.instantiate('env_hearthfire_shrine').root;
    wingShrine.position.set(wpX, wpY - 0.14, wpZ);
    this.zoneStaticGroups[2].add(wingShrine);
    clutter.registerContactShadow(wpX, wpY, wpZ, 2.6);

    const beaconGeo = new THREE.CylinderGeometry(0.42, 0.72, 16, 10, 1, true);
    beaconGeo.translate(0, 8, 0);
    this.wingBeaconMesh = new THREE.Mesh(
      beaconGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffe49e,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.wingBeaconMesh.position.set(wpX, wpY, wpZ);
    this.zoneStaticGroups[2].add(this.wingBeaconMesh);

    const wingLight = new THREE.PointLight(0xffdc88, 2.6, 20, 1.6);
    wingLight.castShadow = false;
    wingLight.position.set(wpX, wpY + 3.0, wpZ);
    this.zoneStaticGroups[2].add(wingLight);

    // =========================================================================
    // 4 WIND GEYSERS
    // =========================================================================
    const geyserGeo = new THREE.TorusGeometry(2.1, 0.14, 8, 24);
    geyserGeo.rotateX(Math.PI / 2);
    const geyserMat = new THREE.MeshBasicMaterial({
      color: 0x62f2ff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const g of WIND_GEYSERS) {
      const gy = yAt(g.pos.x, g.pos.z) + 0.5;
      g.pos.y = gy;
      const ring = new THREE.Mesh(geyserGeo, geyserMat);
      ring.position.set(g.pos.x, gy, g.pos.z);
      this.zoneStaticGroups[g.zoneId].add(ring);
      this.geyserRings.push(ring);
    }

    // Finalize ALL contact shadows across all 5 zones into 1 single draw call!
    // Open-world wilds: rock fields, ruin POIs, landmark silhouettes and biome forests between the zones
    new OpenWorldDressing(scene, assets, terrain, clutter, textures);

    clutter.finalizeContactShadows();
  }

  setCitadelShattered(shattered: boolean): void {
    this.citadelShattered = shattered;
    for (const m of this.citadelFloorPieces) {
      m.position.y = shattered ? 88.2 : 90.4;
    }
  }

  update(
    dt: number,
    elapsed: number,
    activeZoneId: number,
    heroPos: THREE.Vector3,
    heroVel: THREE.Vector3,
    onShrineActivated?: (zoneId: number) => void,
  ): void {
    for (let i = 0; i < this.zoneStaticGroups.length; i++) {
      this.zoneStaticGroups[i].visible =
        Math.abs(i - activeZoneId) <= 1 || (activeZoneId === 3 && i === 4) || (activeZoneId === 4 && i === 3);
    }

    for (const s of this.shrines) {
      s.flameSprite.rotation.y += dt * 2.4;
      s.flameSprite.scale.setScalar(0.92 + Math.sin(elapsed * 6 + s.zoneId) * 0.12);
      if (!s.activated && heroPos.distanceTo(s.position) < 6.5) {
        s.activated = true;
        onShrineActivated?.(s.zoneId);
        bus.emit('story:subtitle', {
          speaker: 'Hearthfire Shrine',
          text: `${ZONES[s.zoneId].name} Shrine Kindled — Checkpoint Saved & Vitality Restored.`,
          duration: 3.6,
          color: '#ffb454',
        });
      }
    }

    for (let i = 0; i < WIND_GEYSERS.length; i++) {
      const g = WIND_GEYSERS[i];
      const ring = this.geyserRings[i];
      ring.rotation.z += dt * 3.0;
      ring.position.y = g.pos.y + Math.sin(elapsed * 4 + i) * 0.25;
      if (heroPos.distanceTo(g.pos) < 2.6 && heroVel.y < 6) {
        heroVel.copy(g.launchVel);
        bus.emit('audio:sfx', { name: 'aerial_dash', intensity: 0.7 });
      }
    }

    if (this.citadelShattered) {
      for (const m of this.citadelFloorPieces) {
        m.position.y = 88.2 + Math.sin(elapsed * 1.5) * 0.25;
      }
    }
  }

  /** Magma underglow beneath each floating basalt island + storm-lit cloud sea under the citadel (2 draw calls). */
  private buildZone4Underglow(rocks: readonly THREE.Vector3[], textures: BakedTextures): void {
    const glowGeo = new THREE.CircleGeometry(1, 24);
    glowGeo.rotateX(Math.PI / 2); // faces downward
    const glowMat = new THREE.MeshBasicMaterial({
      map: textures.softParticle,
      color: 0xff5a1f,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const glowIM = new THREE.InstancedMesh(glowGeo, glowMat, rocks.length);
    const d = new THREE.Object3D();
    rocks.forEach((p, i) => {
      d.position.set(p.x, p.y - 8.6, p.z);
      d.rotation.set(0, i * 0.7, 0);
      d.scale.setScalar(7.5);
      d.updateMatrix();
      glowIM.setMatrixAt(i, d.matrix);
    });
    glowIM.instanceMatrix.needsUpdate = true;
    glowIM.matrixAutoUpdate = false;
    glowIM.renderOrder = 3;
    this.zoneStaticGroups[4].add(glowIM);

    const cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: WorldMorphUniforms.uTime, uNoiseTex: { value: textures.noise } },
      vertexShader: /* glsl */ `
        varying vec3 vWp;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWp = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform sampler2D uNoiseTex;
        varying vec3 vWp;
        void main() {
          vec2 p = vWp.xz;
          float n1 = texture2D(uNoiseTex, p * 0.004 + vec2(uTime * 0.004, uTime * 0.002)).b;
          float n2 = texture2D(uNoiseTex, p * 0.011 - vec2(uTime * 0.006, -uTime * 0.003)).r;
          float dens = smoothstep(0.38, 0.8, n1 * 0.7 + n2 * 0.45);
          // Distant lightning flicker lighting the cloud tops from within
          float flash = pow(max(sin(uTime * 0.9 + n1 * 9.0) * sin(uTime * 2.3), 0.0), 18.0);
          vec3 col = mix(vec3(0.16, 0.05, 0.06), vec3(0.62, 0.22, 0.16), n2);
          col += vec3(0.85, 0.6, 0.95) * flash * dens * 1.4;
          float radial = 1.0 - smoothstep(130.0, 230.0, length(p - vec2(65.0, -125.0)));
          // Only visible once the player is up at the citadel (keeps Zone 3's view of the sky clean)
          float camGate = smoothstep(55.0, 75.0, cameraPosition.y);
          gl_FragColor = vec4(col, dens * radial * camGate * 0.82);
        }
      `,
    });
    const cloudSea = new THREE.Mesh(new THREE.PlaneGeometry(460, 460, 1, 1).rotateX(-Math.PI / 2), cloudMat);
    cloudSea.position.set(65, 64, -125);
    cloudSea.renderOrder = 1;
    cloudSea.frustumCulled = false;
    this.zoneStaticGroups[4].add(cloudSea);
  }
}
