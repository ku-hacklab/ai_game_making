import * as THREE from 'three';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';

const RUIN_ASH_COUNT = 64;

/**
 * Boy's Home (Interior + Exterior Shell) at Village of Home (0, baseY, 152):
 * - Uses prop_wardrobe.glb from public/models/ + clean primitive furniture (bed, table, stools)
 * - Front wall has a wide doorway (x: 0.6..2.4) and large window (x: -2.8..-0.4) looking out over the village
 * - Supports intact morning state (Scenes 1-3) and half-ruined charred state (Scene 4+)
 * - Strictly ZERO shadow-casting lights (all interior/window fill lights have castShadow = false)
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

  private readonly interiorGroup = new THREE.Group();
  private readonly exteriorGroup = new THREE.Group();
  private readonly exteriorModel: THREE.Group;
  private readonly exteriorRuinedDebris = new THREE.Group();
  private readonly intactGroup = new THREE.Group();
  private readonly ruinedGroup = new THREE.Group();
  private readonly wallMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly floorMat: THREE.MeshStandardMaterial;
  private readonly sunbeamMat: THREE.MeshBasicMaterial;
  private readonly sunbeamMesh: THREE.Mesh;
  private readonly windowLight: THREE.PointLight; // castShadow = false!
  private readonly hearthLight: THREE.PointLight; // castShadow = false!
  private readonly doorGlowMesh: THREE.Mesh;
  private readonly ashPoints: THREE.Points;
  private readonly ashPositions: Float32Array;
  private ruined = false;

  constructor(scene: THREE.Scene, assets: AssetManager, terrain: TerrainSystem) {
    const cx = 0;
    const cz = 152;
    const baseY = terrain.getTerrainHeight(cx, cz);
    this.floorY = baseY + 0.14;
    this.origin.set(cx, this.floorY, cz);
    this.group.position.copy(this.origin);

    // Key world anchors
    this.bedPos.set(cx - 2.35, this.floorY + 0.44, cz + 1.45);
    this.bedStandPos.set(cx - 1.25, this.floorY, cz + 1.35);
    this.windowLookPos.set(cx - 1.55, this.floorY, cz - 2.25);
    this.tablePos.set(cx + 0.35, this.floorY, cz + 0.1);
    this.doorInsidePos.set(cx + 1.5, this.floorY, cz - 2.9);
    this.doorOutsidePos.set(cx + 1.5, terrain.getTerrainHeight(cx + 1.5, cz - 5.2), cz - 5.2);

    // Shared materials (tinted dynamically between warm home <-> charred ruin)
    this.wallMat = new THREE.MeshStandardMaterial({ color: 0xd9c6a5, roughness: 0.9, metalness: 0.02 });
    this.woodMat = new THREE.MeshStandardMaterial({ color: 0x6b472b, roughness: 0.85, metalness: 0.04 });
    this.floorMat = new THREE.MeshStandardMaterial({ color: 0x7c5534, roughness: 0.88, metalness: 0.03 });
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x472e1b, roughness: 0.88, metalness: 0.05 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6c665f, roughness: 0.92, metalness: 0.02 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x5c3424, roughness: 0.88, metalness: 0.04 });
    const charredMat = new THREE.MeshStandardMaterial({ color: 0x241e1c, roughness: 0.95, metalness: 0.02 });

    const addBox = (
      parent: THREE.Group,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      rx = 0,
      ry = 0,
      rz = 0,
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.receiveShadow = true;
      m.castShadow = false;
      parent.add(m);
      return m;
    };

    // --- EXTERIOR MODEL (env_village_house.glb from public/models/) ---
    this.exteriorModel = assets.instantiate('env_village_house').root;
    this.exteriorModel.position.set(0, -0.26, 0);
    this.exteriorModel.rotation.y = Math.PI;
    this.exteriorGroup.add(this.exteriorModel);

    // Charred rubble & fallen beams around exterior house when ruined (Scene 4+)
    addBox(this.exteriorRuinedDebris, 2.8, 0.16, 0.22, -2.4, 0.12, -3.9, charredMat, 0.06, 0.45, 0.08);
    addBox(this.exteriorRuinedDebris, 2.2, 0.18, 0.24, 2.6, 0.14, -3.7, charredMat, 0.04, -0.62, -0.05);
    addBox(this.exteriorRuinedDebris, 1.1, 0.45, 0.9, -1.6, 0.22, -4.3, stoneMat, 0.12, 0.35, -0.1);
    this.exteriorRuinedDebris.visible = false;
    this.exteriorGroup.add(this.exteriorRuinedDebris);
    this.exteriorGroup.visible = false;
    this.group.add(this.exteriorGroup);

    this.group.add(this.interiorGroup);

    // --- PERMANENT BASE: STONE FOUNDATION + WOODEN FLOOR + LOWER WALLS ---
    addBox(this.interiorGroup, 8.6, 0.55, 7.4, 0, -0.28, 0, stoneMat);
    addBox(this.interiorGroup, 8.0, 0.14, 6.8, 0, -0.07, 0, this.floorMat);

    // Back wall (z = +3.4)
    addBox(this.interiorGroup, 8.0, 3.6, 0.24, 0, 1.8, 3.4, this.wallMat);
    // Left wall (x = -4.0)
    addBox(this.interiorGroup, 0.24, 3.6, 6.8, -4.0, 1.8, 0, this.wallMat);
    // Front wall segments (z = -3.4) leaving Window (x: -2.8..-0.4, y: 1.1..2.6) & Doorway (x: 0.6..2.4, y: 0..2.5)
    addBox(this.interiorGroup, 1.2, 3.6, 0.24, -3.4, 1.8, -3.4, this.wallMat); // far left pier
    addBox(this.interiorGroup, 2.4, 1.1, 0.24, -1.6, 0.55, -3.4, this.wallMat); // below window
    addBox(this.interiorGroup, 2.4, 1.0, 0.24, -1.6, 3.1, -3.4, this.wallMat); // above window
    addBox(this.interiorGroup, 1.0, 3.6, 0.24, 0.1, 1.8, -3.4, this.wallMat); // pier between window & door
    addBox(this.interiorGroup, 1.8, 1.1, 0.24, 1.5, 3.05, -3.4, this.wallMat); // above door
    addBox(this.interiorGroup, 1.6, 3.6, 0.24, 3.2, 1.8, -3.4, this.wallMat); // far right pier

    // Window frame & wooden crossbars
    addBox(this.interiorGroup, 2.5, 0.12, 0.3, -1.6, 1.1, -3.4, darkWoodMat);
    addBox(this.interiorGroup, 2.5, 0.12, 0.3, -1.6, 2.6, -3.4, darkWoodMat);
    addBox(this.interiorGroup, 0.08, 1.5, 0.12, -1.6, 1.85, -3.4, darkWoodMat);
    addBox(this.interiorGroup, 2.4, 0.08, 0.12, -1.6, 1.85, -3.4, darkWoodMat);

    // Doorway frame
    addBox(this.interiorGroup, 0.14, 2.55, 0.3, 0.6, 1.27, -3.4, darkWoodMat);
    addBox(this.interiorGroup, 0.14, 2.55, 0.3, 2.4, 1.27, -3.4, darkWoodMat);
    addBox(this.interiorGroup, 1.95, 0.14, 0.3, 1.5, 2.55, -3.4, darkWoodMat);

    // Subtle doorway threshold glow marker (helps guide player to exit/enter)
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xffe09e,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.doorGlowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.9), glowMat);
    this.doorGlowMesh.rotation.x = -Math.PI / 2;
    this.doorGlowMesh.position.set(1.5, 0.03, -3.35);
    this.group.add(this.doorGlowMesh);

    // --- INTERIOR FURNITURE ---
    // 1. Existing GLB prop from public/models/
    const wardrobe = assets.instantiate('prop_wardrobe').root;
    wardrobe.position.set(2.85, 0, 2.2);
    wardrobe.rotation.y = -Math.PI * 0.65;
    this.interiorGroup.add(wardrobe);

    // 2. Bed (left-back corner, aligned along Z so boy lies with head near back wall)
    const mattressMat = new THREE.MeshStandardMaterial({ color: 0xe8dfd0, roughness: 0.9 });
    const blanketMat = new THREE.MeshStandardMaterial({ color: 0x8f3f2b, roughness: 0.92 });
    const pillowMat = new THREE.MeshStandardMaterial({ color: 0xf4ede0, roughness: 0.88 });
    addBox(this.interiorGroup, 1.45, 0.38, 2.25, -2.35, 0.19, 1.55, darkWoodMat); // frame
    addBox(this.interiorGroup, 1.52, 0.95, 0.14, -2.35, 0.55, 2.65, darkWoodMat); // headboard
    addBox(this.interiorGroup, 1.32, 0.2, 2.08, -2.35, 0.44, 1.52, mattressMat); // mattress
    addBox(this.interiorGroup, 1.34, 0.12, 1.35, -2.35, 0.52, 1.18, blanketMat); // blanket
    addBox(this.interiorGroup, 0.88, 0.16, 0.42, -2.35, 0.58, 2.25, pillowMat); // pillow

    // 3. Dining table + 2 stools (center-right)
    addBox(this.interiorGroup, 1.6, 0.1, 1.1, 0.7, 0.78, 0.35, this.woodMat);
    addBox(this.interiorGroup, 0.1, 0.75, 0.1, 0.0, 0.37, -0.1, darkWoodMat);
    addBox(this.interiorGroup, 0.1, 0.75, 0.1, 1.4, 0.37, -0.1, darkWoodMat);
    addBox(this.interiorGroup, 0.1, 0.75, 0.1, 0.0, 0.37, 0.8, darkWoodMat);
    addBox(this.interiorGroup, 0.1, 0.75, 0.1, 1.4, 0.37, 0.8, darkWoodMat);
    // Stools
    addBox(this.interiorGroup, 0.44, 0.46, 0.44, 0.7, 0.23, -0.45, darkWoodMat);
    addBox(this.interiorGroup, 0.44, 0.46, 0.44, 0.7, 0.23, 1.15, darkWoodMat);

    // --- INTACT HOUSE UPPER SHELL (hidden when ruined) ---
    // Right wall intact
    addBox(this.intactGroup, 0.24, 3.6, 6.8, 4.0, 1.8, 0, this.wallMat);
    // Pitched roof slopes
    addBox(this.intactGroup, 9.0, 0.22, 4.6, 0, 4.35, -1.7, roofMat, 0.38, 0, 0);
    addBox(this.intactGroup, 9.0, 0.22, 4.6, 0, 4.35, 1.7, roofMat, -0.38, 0, 0);
    // Ceiling timber beams
    addBox(this.intactGroup, 8.0, 0.18, 0.2, 0, 3.52, -1.4, darkWoodMat);
    addBox(this.intactGroup, 8.0, 0.18, 0.2, 0, 3.52, 1.4, darkWoodMat);
    this.interiorGroup.add(this.intactGroup);

    // --- HALF-RUINED SHELL (shown in Scene 4+) ---
    // Broken half right wall (only back half remains)
    addBox(this.ruinedGroup, 0.24, 2.2, 3.2, 4.0, 1.1, 1.8, charredMat);
    addBox(this.ruinedGroup, 0.24, 0.9, 2.8, 4.0, 0.45, -1.9, charredMat);
    // Half-collapsed roof on left side only (right side blown open to overcast sky!)
    addBox(this.ruinedGroup, 4.4, 0.22, 4.2, -2.1, 4.1, 1.5, charredMat, -0.32, 0, 0.12);
    // Fallen charred rafters & rubble planks on floor
    addBox(this.ruinedGroup, 3.8, 0.16, 0.18, 1.6, 1.2, -0.5, charredMat, 0.2, 0.35, -0.68);
    addBox(this.ruinedGroup, 2.6, 0.14, 0.22, 2.2, 0.12, -1.4, charredMat, 0.04, -0.5, 0.08);
    addBox(this.ruinedGroup, 1.8, 0.18, 0.32, 0.4, 0.14, -1.9, charredMat, 0.08, 0.72, -0.05);
    addBox(this.ruinedGroup, 0.9, 0.45, 0.85, 3.1, 0.22, -2.2, stoneMat, 0.1, 0.4, -0.15);
    this.ruinedGroup.visible = false;
    this.interiorGroup.add(this.ruinedGroup);

    // --- GOLDEN MORNING SUNBEAM THROUGH WINDOW ---
    this.sunbeamMat = new THREE.MeshBasicMaterial({
      color: 0xffe096,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.sunbeamMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 5.2), this.sunbeamMat);
    this.sunbeamMesh.position.set(-1.6, 1.35, -1.1);
    this.sunbeamMesh.rotation.set(0.92, 0, 0);
    this.interiorGroup.add(this.sunbeamMesh);

    // --- NON-SHADOW INTERIOR LIGHTS (strictly castShadow = false) ---
    this.windowLight = new THREE.PointLight(0xffd68a, 3.2, 13, 1.5);
    this.windowLight.castShadow = false;
    this.windowLight.position.set(-1.6, 2.2, -2.4);
    this.interiorGroup.add(this.windowLight);

    this.hearthLight = new THREE.PointLight(0xffb464, 2.1, 11, 1.6);
    this.hearthLight.castShadow = false;
    this.hearthLight.position.set(1.2, 2.5, 1.2);
    this.interiorGroup.add(this.hearthLight);

    // --- DRIFTING SMOKE & ASH PARTICLES FOR RUINED STATE ---
    this.ashPositions = new Float32Array(RUIN_ASH_COUNT * 3);
    for (let i = 0; i < RUIN_ASH_COUNT; i++) {
      this.ashPositions[i * 3] = (Math.random() - 0.5) * 9.5;
      this.ashPositions[i * 3 + 1] = Math.random() * 5.2;
      this.ashPositions[i * 3 + 2] = (Math.random() - 0.5) * 8.5;
    }
    const ashGeo = new THREE.BufferGeometry();
    ashGeo.setAttribute('position', new THREE.BufferAttribute(this.ashPositions, 3));
    const ashMat = new THREE.PointsMaterial({
      color: 0x9e9a98,
      size: 0.14,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.ashPoints = new THREE.Points(ashGeo, ashMat);
    this.ashPoints.visible = false;
    this.group.add(this.ashPoints);

    scene.add(this.group);
  }

  setWindowLight(colorHex: number, intensity: number, beamOpacity = 0.18): void {
    this.windowLight.color.setHex(colorHex);
    this.windowLight.intensity = intensity;
    this.sunbeamMat.color.setHex(colorHex);
    this.sunbeamMat.opacity = beamOpacity;
    this.sunbeamMesh.visible = beamOpacity > 0.005;
  }

  setDoorHighlight(visible: boolean): void {
    this.doorGlowMesh.visible = visible;
  }

  /** Toggle between walkable interior room (Scenes 1/3/4 indoor) and exterior env_village_house.glb (Yard/Wide/Journey). */
  setInteriorMode(inside: boolean): void {
    this.interiorGroup.visible = inside;
    this.exteriorGroup.visible = !inside;
  }

  setRuined(ruined: boolean): void {
    this.ruined = ruined;
    this.intactGroup.visible = !ruined;
    this.ruinedGroup.visible = ruined;
    this.exteriorRuinedDebris.visible = ruined;
    this.ashPoints.visible = ruined;
    if (ruined) {
      this.exteriorModel.position.set(0, -0.78, 0);
      this.exteriorModel.rotation.set(0.05, Math.PI, -0.09);
      this.wallMat.color.setHex(0x463d3a);
      this.woodMat.color.setHex(0x2e231d);
      this.floorMat.color.setHex(0x332823);
      this.hearthLight.intensity = 0;
      this.setWindowLight(0x7c8694, 1.1, 0.0);
    } else {
      this.exteriorModel.position.set(0, -0.26, 0);
      this.exteriorModel.rotation.set(0, Math.PI, 0);
      this.wallMat.color.setHex(0xd9c6a5);
      this.woodMat.color.setHex(0x6b472b);
      this.floorMat.color.setHex(0x7c5534);
      this.hearthLight.intensity = 2.1;
      this.setWindowLight(0xffd68a, 3.2, 0.18);
    }
  }

  getInteriorBounds() {
    return {
      minX: this.origin.x - 3.35,
      maxX: this.origin.x + 3.35,
      minZ: this.origin.z - 3.15,
      maxZ: this.origin.z + 2.85,
      floorY: this.floorY,
    };
  }

  update(dt: number, elapsed: number): void {
    if (this.doorGlowMesh.visible) {
      (this.doorGlowMesh.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(elapsed * 3.5) * 0.12;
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
