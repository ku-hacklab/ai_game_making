import * as THREE from 'three';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { StoryPlayer, CombatTarget } from '../game/PlayerLike';
import type { CameraController } from '../combat/CameraController';
import type { DualWispGuide } from '../entities/DualWispGuide';
import type { VFXManager } from '../vfx/VFXManager';
import { NpcAnimator } from '../entities/NpcAnimator';
import { createSacredRuneMaterial } from '../shaders/SpellShaders';
import { DIALOGUE } from './DialogueScript';
import { bus } from '../core/EventBus';
import { WorldMorphUniforms } from '../shaders/WorldMorphInjector';
import { ZONES } from '../world/WorldMapConfig';

export type StoryStage =
  | 'TITLE'
  | 'ACT0_MORNING'
  | 'ACT0_SPARRING_COMBO'
  | 'ACT0_SPARRING_DODGE'
  | 'ACT0_SPARRING_PARRY'
  | 'ACT0_CATACLYSM'
  | 'ACT0_WARDROBE'
  | 'ACT1_AWAKENING'
  | 'JOURNEY'
  | 'WING_AWAKENING_CS'
  | 'CLIMAX_TWIST'
  | 'CHRONO_REBIRTH'
  | 'ENDING_ORBIT'
  | 'FREE_ROAM';

/**
 * Orchestrates the entire narrative arc:
 * Act 0 Golden Morning -> Mother & Father 3-Move Sparring -> Ignis Rex Cataclysm ->
 * 1st-Person Wardrobe POV -> Act 1 Ashes Awakening -> Boss Intros -> Wing Awakening ->
 * Parents' Sacrifice Twist -> HOLD [T] Chrono Rebirth -> Twin-Feather Final Orbit & Free Roam.
 */
export class StoryDirector {
  stage: StoryStage = 'TITLE';

  private readonly scene: THREE.Scene;
  private readonly assets: AssetManager;
  private readonly terrain: TerrainSystem;
  private readonly player: StoryPlayer;
  private readonly camera: CameraController;
  private readonly wisps: DualWispGuide;
  private readonly vfx: VFXManager;

  // Act 0 Village Cast & Props
  readonly villageCastGroup = new THREE.Group();
  private motherAnim: NpcAnimator | null = null;
  private fatherAnim: NpcAnimator | null = null;
  private wardrobeMesh: THREE.Group | null = null;
  private cataclysmDragon: THREE.Group | null = null;
  private cataclysmFireLight: THREE.PointLight | null = null;
  private readonly motherPos = new THREE.Vector3(-4.2, 4, 134);
  private readonly fatherPos = new THREE.Vector3(4.2, 4, 133);
  private readonly wardrobePos = new THREE.Vector3(0, 4, 152);

  // Interactive Father Sparring dummy state
  sparringTarget: CombatTarget | null = null;
  private sparringHits = 0;
  private fatherAttackTimer = 0;
  private fatherTelegraphMesh: THREE.Mesh;
  private fatherAttackKind: 'NONE' | 'CRIMSON' | 'GOLD' = 'NONE';
  private fatherWindup = 0;

  // Cutscene timers & screen fade
  private stageTimer = 0;
  private screenFadeEl: HTMLElement | null;
  private wardrobeSlatsEl: HTMLElement | null;

  // Rebirth & Eclipse Singularity Finale state
  private rebirthHoldProgress = 0;
  private rebirthPinchTimer = 0;
  private rebirthPinchActive = false;
  private rebirthWaveRadius = -10;
  private rebirthBeamMesh: THREE.Mesh | null = null;
  private eclipseGroup: THREE.Group | null = null;
  private readonly eclipseRings: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; spin: number }> = [];
  private vortexDebris: THREE.InstancedMesh | null = null;
  private readonly vortexDummy = new THREE.Object3D();
  private readonly endingFeathers: THREE.Mesh[] = [];
  private endingOrbitAngle = 0;

  // Callbacks to main coordinator
  onHudVisibleChange?: (visible: boolean) => void;
  onShowCredits?: (visible: boolean) => void;
  onStoryMorphTarget?: (morph: number) => void;
  onSaveProgress?: () => void;

  constructor(
    scene: THREE.Scene,
    assets: AssetManager,
    terrain: TerrainSystem,
    player: StoryPlayer,
    camera: CameraController,
    wisps: DualWispGuide,
    vfx: VFXManager,
  ) {
    this.scene = scene;
    this.assets = assets;
    this.terrain = terrain;
    this.player = player;
    this.camera = camera;
    this.wisps = wisps;
    this.vfx = vfx;
    this.screenFadeEl = document.getElementById('screen-fade');
    this.wardrobeSlatsEl = document.getElementById('wardrobe-slats');

    // Father telegraph ring (Gold/Crimson)
    const tGeo = new THREE.RingGeometry(0.65, 1.05, 24);
    tGeo.rotateX(-Math.PI / 2);
    this.fatherTelegraphMesh = new THREE.Mesh(
      tGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffd24c,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.scene.add(this.fatherTelegraphMesh);
    this.scene.add(this.villageCastGroup);

    this.spawnAct0Cast();
  }

  private spawnAct0Cast(): void {
    // Mother
    const mY = this.terrain.getTerrainHeight(this.motherPos.x, this.motherPos.z);
    this.motherPos.y = mY;
    const mInst = this.assets.instantiate('npc_mother');
    this.motherAnim = new NpcAnimator('npc_mother', mInst.root);
    this.motherAnim.root.position.copy(this.motherPos);
    this.motherAnim.root.rotation.y = 0.45;
    this.villageCastGroup.add(this.motherAnim.root);

    // Father
    const fY = this.terrain.getTerrainHeight(this.fatherPos.x, this.fatherPos.z);
    this.fatherPos.y = fY;
    const fInst = this.assets.instantiate('npc_father');
    this.fatherAnim = new NpcAnimator('npc_father', fInst.root);
    this.fatherAnim.root.position.copy(this.fatherPos);
    this.fatherAnim.root.rotation.y = -0.45;
    const fClub = this.assets.instantiate('wpn_0_club');
    this.fatherAnim.attachWeapon(fClub.root);
    this.villageCastGroup.add(this.fatherAnim.root);

    // Hero's Wardrobe
    const wY = this.terrain.getTerrainHeight(this.wardrobePos.x, this.wardrobePos.z);
    this.wardrobePos.y = wY;
    const wInst = this.assets.instantiate('prop_wardrobe');
    this.wardrobeMesh = wInst.root;
    this.wardrobeMesh.position.copy(this.wardrobePos);
    this.wardrobeMesh.rotation.y = Math.PI;
    this.villageCastGroup.add(this.wardrobeMesh);

    // Cataclysm Ignis Rex flyover prop (hidden until Cataclysm)
    const dInst = this.assets.instantiate('boss_ignis_rex');
    this.cataclysmDragon = dInst.root;
    this.cataclysmDragon.visible = false;
    this.villageCastGroup.add(this.cataclysmDragon);

    this.cataclysmFireLight = new THREE.PointLight(0xff5518, 0, 55, 1.4);
    this.cataclysmFireLight.castShadow = false;
    this.cataclysmFireLight.position.set(0, 12, 136);
    this.villageCastGroup.add(this.cataclysmFireLight);

    // Sparring Target adapter for Father
    this.sparringTarget = {
      id: 'npc_father_sparring',
      position: this.fatherPos,
      height: 1.8,
      radius: 0.9,
      alive: false,
      takeDamage: () => {
        if (this.stage === 'ACT0_SPARRING_COMBO') {
          this.sparringHits++;
          this.fatherAnim?.triggerHitFlash(0xffd27a, 0.16);
          this.fatherAnim?.setPose('stagger', 0.25);
          bus.emit('story:sparringStep', { step: 1, text: `SPAR STEP 1/3 — 3-Hit Combo (${Math.min(3, this.sparringHits)}/3)` });
          if (this.sparringHits >= 3) {
            this.stage = 'ACT0_SPARRING_DODGE';
            this.fatherAttackTimer = 1.1;
            bus.emit('story:subtitle', DIALOGUE.fatherStep2);
            bus.emit('story:sparringStep', { step: 2, text: 'SPAR STEP 2/3 — Dodge Father’s CRIMSON swing ([Shift])' });
          }
        }
      },
    };
  }

  enterTitleMode(): void {
    this.stage = 'TITLE';
    this.villageCastGroup.visible = true;
    if (this.cataclysmDragon) this.cataclysmDragon.visible = false;
    if (this.cataclysmFireLight) this.cataclysmFireLight.intensity = 0;
    this.setScreenFade(0);
    this.setWardrobeSlats(false);
    WorldMorphUniforms.uRebirthMorph.value = 0.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(0.0);
    this.wisps.setVisible(false);
    this.onHudVisibleChange?.(false);
    this.onShowCredits?.(false);
    bus.emit('story:objective', { text: '' });
    this.camera.setTitleOrbit(new THREE.Vector3(0, 6.2, 140));
    bus.emit('audio:music', { state: 'PEACEFUL' });
  }

  startAct0Morning(): void {
    this.stage = 'ACT0_MORNING';
    this.stageTimer = 0;
    this.sparringHits = 0;
    this.villageCastGroup.visible = true;
    if (this.motherAnim) this.motherAnim.root.visible = true;
    if (this.fatherAnim) this.fatherAnim.root.visible = true;
    if (this.cataclysmDragon) this.cataclysmDragon.visible = false;
    if (this.cataclysmFireLight) this.cataclysmFireLight.intensity = 0;
    this.setScreenFade(0);
    this.setWardrobeSlats(false);

    WorldMorphUniforms.uRebirthMorph.value = 0.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(0.0);

    const spawnY = this.terrain.getTerrainHeight(0, 141);
    this.player.position.set(0, spawnY, 141);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = Math.PI;
    this.player.flying = false;
    this.player.controlsLocked = false;
    this.player.setWeaponVisible(false);
    this.wisps.setVisible(false);
    this.onHudVisibleChange?.(false);

    this.camera.yaw = Math.PI;
    this.camera.pitch = 0.2;
    this.camera.setGameplayMode(this.player.position);

    bus.emit('story:letterbox', { active: false });
    bus.emit('story:objective', { text: 'Speak with Mother or spar with Father [E]' });
    bus.emit('story:subtitle', {
      speaker: 'Village of Home',
      text: 'A warm golden morning in the valley. Approach Mother or Father and press [E].',
      duration: 5.5,
      color: '#ffe4b5',
    });
    bus.emit('audio:music', { state: 'PEACEFUL' });
  }

  enterJourneyAtZone(zoneId: number): void {
    this.stage = 'JOURNEY';
    this.villageCastGroup.visible = false;
    this.setScreenFade(0);
    this.setWardrobeSlats(false);
    WorldMorphUniforms.uRebirthMorph.value = 1.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(1.0);
    if (this.sparringTarget) this.sparringTarget.alive = false;
    this.fatherTelegraphMesh.visible = false;

    const z = ZONES[Math.min(ZONES.length - 1, Math.max(0, zoneId))];
    const sy = z.id === 4 ? z.shrinePos.y : this.terrain.getTerrainHeight(z.shrinePos.x, z.shrinePos.z);
    this.player.position.set(z.shrinePos.x, sy, z.shrinePos.z + 3.5);
    this.player.velocity.set(0, 0, 0);
    this.player.flying = false;
    this.player.controlsLocked = false;
    this.player.setWeaponVisible(true);
    this.player.restAtShrine();
    this.wisps.setVisible(true);
    this.wisps.exitClimaxShield();
    this.onHudVisibleChange?.(true);
    this.onShowCredits?.(false);

    this.camera.yaw = Math.PI;
    this.camera.pitch = 0.24;
    this.camera.setGameplayMode(this.player.position);
    bus.emit('story:letterbox', { active: false });
    bus.emit('story:prompt', { visible: false });
    bus.emit('story:sparringStep', { step: 0, text: '' });
    bus.emit('audio:music', { state: 'EXPLORATION', zoneId });
  }

  handleInteract(): boolean {
    if (this.stage === 'ACT0_MORNING') {
      if (this.player.position.distanceTo(this.motherPos) < 4.5) {
        bus.emit('story:subtitle', DIALOGUE.motherMorning);
        bus.emit('audio:sfx', { name: 'ui_click' });
        return true;
      }
      if (this.player.position.distanceTo(this.fatherPos) < 4.8) {
        this.stage = 'ACT0_SPARRING_COMBO';
        this.sparringHits = 0;
        this.player.setWeaponVisible(true);
        if (this.sparringTarget) this.sparringTarget.alive = true;
        bus.emit('story:subtitle', DIALOGUE.fatherInvite);
        setTimeout(() => {
          if (this.stage === 'ACT0_SPARRING_COMBO') {
            bus.emit('story:subtitle', DIALOGUE.fatherStep1);
          }
        }, 3200);
        bus.emit('story:sparringStep', { step: 1, text: 'SPAR STEP 1/3 — Land a 3-Hit Combo on Father (Left-Click ×3)' });
        bus.emit('story:objective', { text: 'Spar with Father (3-Hit Combo -> Dodge -> Perfect Parry)' });
        bus.emit('story:prompt', { visible: false });
        return true;
      }
    }
    return false;
  }

  triggerWingAwakeningCutscene(): void {
    this.stage = 'WING_AWAKENING_CS';
    this.stageTimer = 0;
    this.player.controlsLocked = true;
    this.player.unlockedFlight = true;
    this.player.unlockedPhoenix = true;
    this.player.equipWeapon(3);
    bus.emit('story:letterbox', { active: true });
    bus.emit('story:subtitle', DIALOGUE.wingAwakening);
    bus.emit('audio:music', { state: 'ASCENSION_REBIRTH' });
    bus.emit('audio:sfx', { name: 'wing_unfold' });
    bus.emit('camera:trauma', { amount: 0.45 });
  }

  /** Triggered when Ignis Rex reaches 0 HP (or via F9 Showcase Hotkey). */
  triggerParentsSacrificeClimax(ignisPos: THREE.Vector3): void {
    this.stage = 'CLIMAX_TWIST';
    this.stageTimer = 0;
    this.rebirthHoldProgress = 0;
    this.rebirthPinchActive = false;
    this.rebirthPinchTimer = 0;
    this.player.controlsLocked = true;
    this.player.flying = false;
    this.player.stamina = 0;
    this.player.aether = 0;
    this.player.unlockedTimeReverse = true;
    this.villageCastGroup.visible = false;

    const arena = ZONES[4].arenaCenter!;
    this.player.position.set(arena.x, arena.y, arena.z + 18);
    this.player.yaw = Math.PI;
    this.player.animator.setPose('kneel', 1.2);

    // Position Dual-Wisp transformed Parents Shield between Hero and Ignis Rex
    const shieldPos = new THREE.Vector3(arena.x, arena.y, arena.z + 11.5);
    this.wisps.enterClimaxShield(shieldPos, ignisPos);

    // World-Ender Crimson-Black Beam from Ignis Rex slamming into Parents' Shield
    if (!this.rebirthBeamMesh) {
      const geo = new THREE.CylinderGeometry(1.15, 2.2, 26, 16, 1, true);
      geo.rotateX(Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff2218,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.rebirthBeamMesh = new THREE.Mesh(geo, mat);
      this.scene.add(this.rebirthBeamMesh);
    }
    this.rebirthBeamMesh.visible = true;
    this.rebirthBeamMesh.position.set(arena.x, arena.y + 3.2, arena.z - 1.5);
    this.rebirthBeamMesh.scale.set(1, 1, 1);

    // Unfold 3 Colossal Concentric Celestial Sacred-Geometry Sky Rings (36m, 50m, 64m wide!) + God-Ray Shaft + Temporal Debris Vortex!
    this.ensureEclipseSpectacle(arena);
    if (this.eclipseGroup) this.eclipseGroup.visible = true;
    this.vfx.flashSpellLight(new THREE.Vector3(arena.x, arena.y + 16, arena.z), 0xffd56b, 45, 65, 3.0);

    const camPos = new THREE.Vector3(arena.x + 11.5, arena.y + 5.8, arena.z + 25);
    const camLook = new THREE.Vector3(arena.x, arena.y + 5.5, arena.z + 2);
    this.camera.setCutscenePose(camPos, camLook, false);

    bus.emit('story:letterbox', { active: true });
    bus.emit('story:subtitle', DIALOGUE.climaxReveal);
    bus.emit('story:prompt', { visible: true, key: 'HOLD T', text: 'TO REWIND THE WORLD', highlight: true });
    bus.emit('audio:music', { state: 'ASCENSION_REBIRTH' });
    bus.emit('audio:sfx', { name: 'boss_roar' });
    bus.emit('camera:trauma', { amount: 0.72 });
  }

  private ensureEclipseSpectacle(arena: THREE.Vector3): void {
    if (this.eclipseGroup) return;
    const grp = new THREE.Group();
    grp.position.set(arena.x, arena.y, arena.z);

    // 3 Colossal Concentric Counter-Rotating Celestial Rings (36m, 50m, 64m) high in the heavens!
    const ringSpecs = [
      { size: 36, y: 34, color: 0x52e8ff, spin: 0.65 },
      { size: 50, y: 38, color: 0xffd56b, spin: -0.45 },
      { size: 64, y: 42, color: 0xfff0b8, spin: 0.28 },
    ];
    const planeGeo = new THREE.PlaneGeometry(1, 1);
    for (const rs of ringSpecs) {
      const mat = createSacredRuneMaterial(rs.color);
      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = rs.y;
      mesh.scale.setScalar(rs.size);
      grp.add(mesh);
      this.eclipseRings.push({ mesh, mat, spin: rs.spin });
    }

    // Colossal 70m Celestial God-Ray Shaft piercing straight down from the rings!
    const shaftGeo = new THREE.CylinderGeometry(5.5, 13.5, 70, 18, 1, true);
    const shaftMat = new THREE.MeshBasicMaterial({
      color: 0xffe49e,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.position.y = 26;
    grp.add(shaft);

    // Gravitational / Temporal Vortex: 48 shattered stonework shards spiraling skyward (1 InstancedMesh draw call!)
    const chunkGeo = new THREE.DodecahedronGeometry(0.65, 0);
    const chunkMat = new THREE.MeshStandardMaterial({
      color: 0x3b3540,
      emissive: 0x38c8ff,
      emissiveIntensity: 0.85,
      roughness: 0.7,
    });
    this.vortexDebris = new THREE.InstancedMesh(chunkGeo, chunkMat, 48);
    this.vortexDebris.frustumCulled = false;
    grp.add(this.vortexDebris);

    this.scene.add(grp);
    this.eclipseGroup = grp;
  }

  private beginChronoRebirth(): void {
    this.stage = 'CHRONO_REBIRTH';
    this.stageTimer = 0;
    this.rebirthWaveRadius = 0;
    const arena = ZONES[4].arenaCenter!;
    WorldMorphUniforms.uRebirthOrigin.value.copy(arena);
    WorldMorphUniforms.uRebirthRadius.value = 0;
    if (this.rebirthBeamMesh) this.rebirthBeamMesh.visible = false;

    // ULTIMATE Supernova Detonation (55ms Blackout + 80ms Radiant Impact Frame + Bloom 2.4 + Radial Shockwave + 30Hz Sub-Bass!)
    this.vfx.triggerImpact('ULTIMATE', arena.clone().add(new THREE.Vector3(0, 5, 0)));
    this.vfx.flashSpellLight(arena.clone().add(new THREE.Vector3(0, 12, 0)), 0xffe28a, 48, 70, 2.2);
    this.vfx.spawnFlamePillar(arena, 0xffe28a, 5.5, 75, 2.4);
    this.vfx.spawnFlamePillar(arena, 0x52e8ff, 3.2, 82, 2.0);
    this.vfx.spawnRing(arena, 0xffe28a, 2, 42, 1.1);
    this.vfx.spawnRing(arena, 0x52e8ff, 1.5, 58, 1.45);
    this.vfx.spawnSparks(arena.clone().add(new THREE.Vector3(0, 4, 0)), 0xffe484, 180, 32, 1.6, 1.4, 2);
    this.vfx.spawnSparks(arena.clone().add(new THREE.Vector3(0, 4, 0)), 0x52e8ff, 140, 28, 1.5, 1.4, 3);
    bus.emit('audio:sfx', { name: 'rebirth_wave' });
    bus.emit('story:prompt', { visible: false });
    bus.emit('story:subtitle', DIALOGUE.rebirthComplete);
  }

  private enterEndingOrbit(): void {
    this.stage = 'ENDING_ORBIT';
    this.stageTimer = 0;
    this.endingOrbitAngle = 0;
    if (this.eclipseGroup) this.eclipseGroup.visible = false;
    this.wisps.exitClimaxShield();
    this.wisps.setVisible(false);
    WorldMorphUniforms.uRebirthMorph.value = 0.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(0.0);

    // Place hero on sunlit overlook above restored Village of Home
    const overlook = new THREE.Vector3(0, this.terrain.getTerrainHeight(0, 114), 114);
    this.player.position.copy(overlook);
    this.player.yaw = 0;
    this.player.animator.setPose('idle', 1.0);
    this.onHudVisibleChange?.(false);

    // Spawn twin luminous feathers (Gold & Sky-Blue) drifting skyward
    for (const f of this.endingFeathers) this.scene.remove(f);
    this.endingFeathers.length = 0;
    const fShape = new THREE.Shape();
    fShape.moveTo(0, 0);
    fShape.bezierCurveTo(0.18, 0.3, 0.14, 1.0, 0, 1.5);
    fShape.bezierCurveTo(-0.14, 1.0, -0.18, 0.3, 0, 0);
    const fGeo = new THREE.ShapeGeometry(fShape, 6);
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(
        fGeo,
        new THREE.MeshBasicMaterial({
          color: i === 0 ? 0xffd56b : 0x6ce8ff,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      mesh.position.set(overlook.x + (i === 0 ? -1.4 : 1.4), overlook.y + 1.8, overlook.z + 2.5);
      this.scene.add(mesh);
      this.endingFeathers.push(mesh);
    }

    bus.emit('audio:music', { state: 'PEACEFUL' });
    this.onShowCredits?.(true);
    this.onSaveProgress?.();
  }

  enterFreeRoam(): void {
    this.stage = 'FREE_ROAM';
    for (const f of this.endingFeathers) this.scene.remove(f);
    this.endingFeathers.length = 0;
    this.onShowCredits?.(false);
    this.player.controlsLocked = false;
    this.player.unlockedIce = true;
    this.player.unlockedCleave = true;
    this.player.unlockedPhoenix = true;
    this.player.unlockedFlight = true;
    this.player.unlockedTimeReverse = true;
    this.player.equipWeapon(3);
    this.player.restAtShrine();
    this.wisps.setVisible(true);
    this.onHudVisibleChange?.(true);
    this.camera.setGameplayMode(this.player.position);
    bus.emit('story:letterbox', { active: false });
    bus.emit('story:objective', { text: 'Free Roam — All Elemental Powers, Wings & Time Reverse [T] Unlocked' });
  }

  update(dt: number, unscaledDt: number, holdingTimeReverse: boolean): void {
    this.stageTimer += unscaledDt;

    if (this.villageCastGroup.visible) {
      const hero = this.player.position;
      this.motherAnim?.setGreeting(hero.distanceTo(this.motherAnim.root.position) < 4);
      this.fatherAnim?.setGreeting(hero.distanceTo(this.fatherAnim.root.position) < 4);
      this.motherAnim?.update(dt, hero);
      this.fatherAnim?.update(dt, hero);
    }

    switch (this.stage) {
      case 'ACT0_MORNING': {
        const dMother = this.player.position.distanceTo(this.motherPos);
        const dFather = this.player.position.distanceTo(this.fatherPos);
        if (dFather < 4.8) {
          bus.emit('story:prompt', { visible: true, key: 'E', text: 'Spar with Father' });
        } else if (dMother < 4.5) {
          bus.emit('story:prompt', { visible: true, key: 'E', text: 'Speak with Mother' });
        } else {
          bus.emit('story:prompt', { visible: false });
        }
        break;
      }

      case 'ACT0_SPARRING_DODGE':
      case 'ACT0_SPARRING_PARRY': {
        this.updateFatherSparringAttack(dt);
        break;
      }

      case 'ACT0_CATACLYSM': {
        // Sky rips crimson, Ignis Rex swoops overhead roaring as fire engulfs village
        const t = Math.min(1, this.stageTimer / 4.2);
        WorldMorphUniforms.uRebirthMorph.value = t * 0.85;
        this.onStoryMorphTarget?.(t * 0.85);
        if (this.cataclysmDragon) {
          this.cataclysmDragon.visible = true;
          this.cataclysmDragon.position.set(
            THREE.MathUtils.lerp(-55, 65, t),
            24 - Math.sin(t * Math.PI) * 7,
            THREE.MathUtils.lerp(115, 146, t),
          );
          this.cataclysmDragon.rotation.y = Math.PI * 0.42;
          this.cataclysmDragon.rotation.z = -0.18;
        }
        if (this.cataclysmFireLight) {
          this.cataclysmFireLight.intensity = 4.5 + Math.sin(this.stageTimer * 18) * 1.4;
        }
        if (this.stageTimer > 4.2) {
          this.enterWardrobeCutscene();
        }
        break;
      }

      case 'ACT0_WARDROBE': {
        // Flickering fire outside wardrobe slats; Mother & Father embrace blocking doorway
        if (this.cataclysmFireLight) {
          this.cataclysmFireLight.intensity = 6.2 + Math.sin(this.stageTimer * 24) * 2.2;
        }
        if (this.stageTimer > 3.6 && this.stageTimer < 5.0) {
          this.setScreenFade((this.stageTimer - 3.6) / 1.4, '#fff4df');
        } else if (this.stageTimer >= 5.0 && this.stageTimer < 6.4) {
          this.setScreenFade(1, '#09070a');
        } else if (this.stageTimer >= 6.4) {
          this.enterAct1Awakening();
        }
        break;
      }

      case 'ACT1_AWAKENING': {
        const fade = Math.max(0, 1 - this.stageTimer / 1.6);
        this.setScreenFade(fade, '#09070a');
        if (this.stageTimer >= 1.8) {
          this.stage = 'JOURNEY';
          this.player.controlsLocked = false;
          this.onHudVisibleChange?.(true);
          bus.emit('story:letterbox', { active: false });
          bus.emit('story:subtitle', DIALOGUE.wispIntroGold);
          setTimeout(() => bus.emit('story:subtitle', DIALOGUE.wispIntroBlue), 4300);
          bus.emit('story:objective', { text: 'Follow the Dual-Wisp to Frostfang River Valley (West)' });
          this.onSaveProgress?.();
        }
        break;
      }

      case 'WING_AWAKENING_CS': {
        const ang = this.stageTimer * 0.95;
        const p = this.player.position;
        this.camera.setCutscenePose(
          new THREE.Vector3(p.x + Math.cos(ang) * 5.2, p.y + 2.4 + this.stageTimer * 0.35, p.z + Math.sin(ang) * 5.2),
          new THREE.Vector3(p.x, p.y + 1.5, p.z),
        );
        if (this.stageTimer > 4.2) {
          this.stage = 'JOURNEY';
          this.player.controlsLocked = false;
          this.camera.setGameplayMode(this.player.position);
          bus.emit('story:letterbox', { active: false });
          bus.emit('story:prompt', { visible: true, key: 'F / SPACE', text: 'PRESS [F] TO FLY & [SPACE] TO AERIAL DASH', highlight: true });
          setTimeout(() => bus.emit('story:prompt', { visible: false }), 5500);
          bus.emit('story:objective', { text: 'Ascend to the Floating Ash Citadel above the Spire ([F] Fly)' });
          this.wisps.setObjective(ZONES[4].shrinePos);
          this.onSaveProgress?.();
        }
        break;
      }

      case 'CLIMAX_TWIST': {
        this.animateEclipseVortex(unscaledDt, 1 + this.rebirthHoldProgress * 2.5);
        if (this.rebirthPinchActive) {
          // 0.3s Vacuum Pinch before Supernova Detonation!
          this.rebirthPinchTimer -= unscaledDt;
          if (this.rebirthPinchTimer <= 0) {
            this.rebirthPinchActive = false;
            this.beginChronoRebirth();
          }
          break;
        }
        if (holdingTimeReverse) {
          this.rebirthHoldProgress = Math.min(1, this.rebirthHoldProgress + unscaledDt * 0.48);
          bus.emit('audio:sfx', { name: 'time_reverse_tick', pitch: 0.8 + this.rebirthHoldProgress * 1.1 });
          if (this.rebirthBeamMesh) {
            const scaleZ = Math.max(0.05, 1 - this.rebirthHoldProgress * 0.95);
            this.rebirthBeamMesh.scale.set(1 + this.rebirthHoldProgress * 0.4, 1 + this.rebirthHoldProgress * 0.4, scaleZ);
            (this.rebirthBeamMesh.material as THREE.MeshBasicMaterial).color.setHex(
              this.rebirthHoldProgress > 0.5 ? 0x6be8ff : 0xff4228,
            );
          }
          if (this.rebirthHoldProgress >= 1) {
            this.rebirthPinchActive = true;
            this.rebirthPinchTimer = 0.3;
            bus.emit('audio:sfx', { name: 'eclipse_pinch' });
            bus.emit('camera:fovSurge', { delta: -10, duration: 0.3 });
          }
        } else {
          this.rebirthHoldProgress = Math.max(0, this.rebirthHoldProgress - unscaledDt * 0.4);
        }
        break;
      }

      case 'CHRONO_REBIRTH': {
        this.animateEclipseVortex(unscaledDt, 4.0);
        // Expanding 0m -> 450m Golden-Blue Spherical Rebirth Wave morphing uRebirthMorph 1.0 -> 0.0!
        this.rebirthWaveRadius += unscaledDt * 125;
        WorldMorphUniforms.uRebirthRadius.value = this.rebirthWaveRadius;
        const morphVal = Math.max(0, 1 - this.rebirthWaveRadius / 340);
        this.onStoryMorphTarget?.(morphVal);
        bus.emit('world:rebirthWave', { origin: WorldMorphUniforms.uRebirthOrigin.value, radius: this.rebirthWaveRadius });
        if (this.rebirthWaveRadius >= 460) {
          this.enterEndingOrbit();
        }
        break;
      }

      case 'ENDING_ORBIT': {
        this.endingOrbitAngle += unscaledDt * 0.22;
        const p = this.player.position;
        this.camera.setCutscenePose(
          new THREE.Vector3(p.x + Math.sin(this.endingOrbitAngle) * 11, p.y + 4.8, p.z + Math.cos(this.endingOrbitAngle) * 11),
          new THREE.Vector3(p.x, p.y + 1.8, p.z + 6),
        );
        for (let i = 0; i < this.endingFeathers.length; i++) {
          const f = this.endingFeathers[i];
          f.position.y += unscaledDt * 0.95;
          f.position.x += Math.sin(this.stageTimer * 1.4 + i * 2) * unscaledDt * 0.65;
          f.rotation.y += unscaledDt * 0.9;
        }
        break;
      }

      default:
        break;
    }
  }

  private updateFatherSparringAttack(dt: number): void {
    const isCrimson = this.stage === 'ACT0_SPARRING_DODGE';
    // Face player
    const dx = this.player.position.x - this.fatherPos.x;
    const dz = this.player.position.z - this.fatherPos.z;
    if (this.fatherAnim) {
      this.fatherAnim.root.rotation.y = Math.atan2(dx, dz);
    }

    if (this.fatherAttackKind === 'NONE') {
      this.fatherAttackTimer -= dt;
      if (this.fatherAttackTimer <= 0) {
        this.fatherAttackKind = isCrimson ? 'CRIMSON' : 'GOLD';
        this.fatherWindup = 0.62;
        this.fatherAnim?.setPose('windup', 0.62);
        this.fatherTelegraphMesh.visible = true;
        this.fatherTelegraphMesh.position.set(this.fatherPos.x, this.fatherPos.y + 0.12, this.fatherPos.z);
        const tMat = this.fatherTelegraphMesh.material as THREE.MeshBasicMaterial;
        tMat.color.setHex(isCrimson ? 0xff2233 : 0xffd24c);
        tMat.opacity = 0.9;
        bus.emit('audio:sfx', { name: isCrimson ? 'telegraph_crimson' : 'telegraph_gold' });
      }
    } else {
      this.fatherWindup -= dt;
      this.fatherTelegraphMesh.scale.setScalar(1.0 + (0.62 - Math.max(0, this.fatherWindup)) * 1.6);
      if (this.fatherWindup <= 0) {
        this.fatherTelegraphMesh.visible = false;
        this.fatherAnim?.setPose('lunge', 0.35);
        const dist = this.player.position.distanceTo(this.fatherPos);
        const result = dist < 5.5
          ? this.player.receiveAttack(8, this.fatherAttackKind, this.fatherPos)
          : 'DODGED';
        // Never kill player during sparring
        this.player.hp = this.player.maxHp;

        if (isCrimson && (result === 'DODGED' || dist >= 4.2)) {
          this.stage = 'ACT0_SPARRING_PARRY';
          this.fatherAttackTimer = 1.15;
          bus.emit('story:subtitle', DIALOGUE.fatherStep3);
          bus.emit('story:sparringStep', { step: 3, text: 'SPAR STEP 3/3 — Baseball Parry Father’s GOLD swing (Tap Right-Click)' });
        } else if (!isCrimson && result === 'PERFECT_PARRY') {
          this.completeSparringAndTriggerCataclysm();
        } else {
          // Retry same move smoothly
          this.fatherAttackTimer = 1.45;
        }
        this.fatherAttackKind = 'NONE';
      }
    }
  }

  private completeSparringAndTriggerCataclysm(): void {
    if (this.sparringTarget) this.sparringTarget.alive = false;
    this.fatherTelegraphMesh.visible = false;
    this.fatherAnim?.setPose('stagger', 0.5);
    bus.emit('story:sparringStep', { step: 0, text: '' });
    bus.emit('story:subtitle', DIALOGUE.fatherProud);
    setTimeout(() => {
      this.stage = 'ACT0_CATACLYSM';
      this.stageTimer = 0;
      this.player.controlsLocked = true;
      bus.emit('story:letterbox', { active: true });
      bus.emit('story:subtitle', DIALOGUE.cataclysmWarn);
      bus.emit('audio:music', { state: 'BOSS_PHASE_1' });
      bus.emit('audio:sfx', { name: 'boss_roar' });
      bus.emit('camera:trauma', { amount: 0.72 });
      this.camera.setCutscenePose(
        new THREE.Vector3(0, this.player.position.y + 3.2, 148),
        new THREE.Vector3(0, 15, 126),
      );
    }, 2800);
  }

  private enterWardrobeCutscene(): void {
    this.stage = 'ACT0_WARDROBE';
    this.stageTimer = 0;
    this.setWardrobeSlats(true);
    // Position Mother & Father embracing directly in front of the wardrobe doorway
    if (this.motherAnim && this.fatherAnim) {
      this.motherAnim.root.position.set(this.wardrobePos.x - 0.35, this.wardrobePos.y, this.wardrobePos.z - 3.6);
      this.fatherAnim.root.position.set(this.wardrobePos.x + 0.35, this.wardrobePos.y, this.wardrobePos.z - 3.6);
      this.motherAnim.root.rotation.y = 0;
      this.fatherAnim.root.rotation.y = 0;
    }
    this.camera.setWardrobePOV(
      new THREE.Vector3(this.wardrobePos.x, this.wardrobePos.y + 1.35, this.wardrobePos.z - 0.3),
      new THREE.Vector3(this.wardrobePos.x, this.wardrobePos.y + 1.25, this.wardrobePos.z - 6.0),
    );
    bus.emit('story:subtitle', DIALOGUE.wardrobePromise);
    bus.emit('camera:trauma', { amount: 0.55 });
  }

  private enterAct1Awakening(): void {
    this.stage = 'ACT1_AWAKENING';
    this.stageTimer = 0;
    this.setWardrobeSlats(false);
    this.villageCastGroup.visible = false;
    WorldMorphUniforms.uRebirthMorph.value = 1.0;
    this.onStoryMorphTarget?.(1.0);

    const sy = this.terrain.getTerrainHeight(0, 132);
    this.player.position.set(0, sy, 132);
    this.player.yaw = Math.PI;
    this.player.setWeaponVisible(true);
    this.player.equipWeapon(0);
    this.wisps.setVisible(true);
    this.wisps.setObjective(ZONES[1].shrinePos);
    this.camera.yaw = Math.PI;
    this.camera.pitch = 0.24;
    this.camera.setGameplayMode(this.player.position);
    bus.emit('audio:music', { state: 'EXPLORATION', zoneId: 0 });
  }

  private setScreenFade(opacity: number, color = '#09070a'): void {
    if (!this.screenFadeEl) return;
    this.screenFadeEl.style.backgroundColor = color;
    this.screenFadeEl.style.opacity = String(Math.min(1, Math.max(0, opacity)));
  }

  private setWardrobeSlats(active: boolean): void {
    if (!this.wardrobeSlatsEl) return;
    this.wardrobeSlatsEl.style.opacity = active ? '1' : '0';
  }

  private animateEclipseVortex(dt: number, speedMult: number): void {
    const t = this.stageTimer;
    for (let i = 0; i < this.eclipseRings.length; i++) {
      const r = this.eclipseRings[i];
      r.mesh.rotation.z += r.spin * dt * speedMult;
      r.mat.uniforms.uTime.value = t;
    }
    if (this.vortexDebris) {
      for (let i = 0; i < 48; i++) {
        const ang = i * 0.72 + t * (1.2 + (i % 4) * 0.35) * speedMult;
        const rad = 7 + (i % 7) * 3.2;
        const h = ((i * 1.4 + t * 5.2 * speedMult) % 34) + 1.5;
        this.vortexDummy.position.set(Math.cos(ang) * rad, h, Math.sin(ang) * rad);
        this.vortexDummy.rotation.set(ang, ang * 1.3, ang * 0.7);
        this.vortexDummy.scale.setScalar(0.6 + (i % 3) * 0.35);
        this.vortexDummy.updateMatrix();
        this.vortexDebris.setMatrixAt(i, this.vortexDummy.matrix);
      }
      this.vortexDebris.instanceMatrix.needsUpdate = true;
    }
  }

  getRebirthHoldProgress(): number {
    return this.rebirthHoldProgress;
  }
}
