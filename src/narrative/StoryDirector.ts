import * as THREE from 'three';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { StoryPlayer, CombatTarget } from '../game/PlayerLike';
import type { CameraController } from '../combat/CameraController';
import type { DualWispGuide } from '../entities/DualWispGuide';
import type { VFXManager } from '../vfx/VFXManager';
import { NpcAnimator } from '../entities/NpcAnimator';
import { BossRig } from '../entities/BossRig';
import { createSacredRuneMaterial } from '../shaders/SpellShaders';
import { DIALOGUE } from './DialogueScript';
import { CutsceneDirector } from './CutsceneDirector';
import { PrologueHouse, TrainingDummy } from './PrologueHouse';
import { PARENT_PATHS, buildPrologueTimelines, type PrologueTimelineSet } from './PrologueTimelines';
import { bus } from '../core/EventBus';
import { WorldMorphUniforms } from '../shaders/WorldMorphInjector';
import { ZONES } from '../world/WorldMapConfig';

export type StoryStage =
  | 'TITLE'
  | 'PROLOGUE_WAKE_CS'
  | 'PROLOGUE_HOUSE_FREE'
  | 'PROLOGUE_DOOR_TRANSITION'
  | 'PROLOGUE_YARD_TALK'
  | 'PROLOGUE_TRAIN_COMBO'
  | 'PROLOGUE_TRAIN_DODGE'
  | 'PROLOGUE_TRAIN_PARRY'
  | 'PROLOGUE_RETURN_HOME'
  | 'PROLOGUE_DRAGON_CS'
  | 'PROLOGUE_RUINS_CS'
  | 'JOURNEY'
  | 'WING_AWAKENING_CS'
  | 'CLIMAX_TWIST'
  | 'CHRONO_REBIRTH'
  | 'ENDING_ORBIT'
  | 'FREE_ROAM';

// Module-level scratch vectors (ZERO allocations in frame loop!)
const _csCamPos = new THREE.Vector3();
const _csCamLook = new THREE.Vector3();
const _vfxPos = new THREE.Vector3();
const _dragonAhead = new THREE.Vector3();

/** Seconds Ignis Rex is on screen in Scene 3 (window shot through the blackout). */
const DRAGON_FLIGHT_TIME = 12.8;
/**
 * Scene 3 flyover in house-local space (+y up from the room floor, -z out of the front window):
 * dives out of the haze over the village, swoops low past the yard, banks right, climbs and
 * circles back high over the burning roofs. Every point stays inside the window's view.
 */
const DRAGON_PATH: ReadonlyArray<readonly [number, number, number]> = [
  [-9, 15, -74], [-3, 11, -50], [4.5, 8.5, -32], [12.5, 10, -31], [15.5, 14, -46],
  [8, 18, -60], [-6, 20, -66], [-18, 21, -64], [-30, 22, -60],
];
const _titleOrbitCenter = new THREE.Vector3(0, 6.2, 140);

/**
 * Orchestrates the entire narrative arc:
 * - Scene 1: Morning Wake-Up Cutscene (~8s) -> Free movement inside house ("Go outside to Father")
 * - Scene 2: Father's Yard Training (Talk -> wpn_0_club -> 3-Hit Combo on Dummy -> Shift Dodge -> Gold Parry -> Mother calls "Come inside for dinner")
 * - Scene 3: Ignis Rex Dragon Attack Cutscene (~20s) -> Silence, tremor, crimson shift, dragon silhouette, parents blocking front, shockwave collapse & blackout
 * - Scene 4: Ruined Village Awakening (~12s) -> Half-ruined house, ash, wide morning-angle vista, Dual Wisps -> Journey ("Follow the Wisps")
 * - Plus Boss Climax, Wing Awakening, Parents' Sacrifice Twist, Chrono Rebirth & Ending Orbit.
 */
function lerpYaw(a: number, b: number, k: number): number {
  const d = b - a;
  return a + Math.atan2(Math.sin(d), Math.cos(d)) * k;
}

export class StoryDirector {
  stage: StoryStage = 'TITLE';

  private readonly scene: THREE.Scene;
  private readonly assets: AssetManager;
  private readonly terrain: TerrainSystem;
  private readonly player: StoryPlayer;
  private readonly camera: CameraController;
  private readonly wisps: DualWispGuide;
  private readonly vfx: VFXManager;

  // Data-driven CutsceneDirector & Prologue Setpieces
  readonly cutscene: CutsceneDirector;
  readonly house: PrologueHouse;
  private readonly timelines: PrologueTimelineSet;
  private readonly dummy: TrainingDummy;

  // Village Cast & Dragon Flyover Props
  readonly villageCastGroup = new THREE.Group();
  private motherAnim: NpcAnimator | null = null;
  private fatherAnim: NpcAnimator | null = null;
  private cataclysmDragon: THREE.Group | null = null;
  private cataclysmFireLight: THREE.PointLight | null = null;
  private readonly motherYardPos = new THREE.Vector3(-4.2, 4, 143.5);
  private readonly fatherYardPos = new THREE.Vector3(4.2, 4, 134.8);
  private readonly dummyPos = new THREE.Vector3(2.2, 4, 136.4);

  // Scene 3 live animation flags
  private dragonPassActive = false;
  private dragonPassTimer = 0;
  private dragonRig: BossRig | null = null;
  private dragonCurve: THREE.CatmullRomCurve3 | null = null;
  private dragonPhase = 0;
  private dragonAmp = 1;
  private dragonTurn = 0;
  private dragonHeading = 0;
  private villageBurning = false;
  private fireSpawnAcc = 0;

  // Door fade transition state
  private doorTransitionDir: 'OUT_TO_YARD' | 'IN_TO_DRAGON' = 'OUT_TO_YARD';
  private doorTransitionTimer = 0;
  private doorTransitionSwapped = false;

  // Interactive Scene 2 Training state
  sparringTarget: CombatTarget | null = null;
  private comboProgress = 0;
  private fatherAttackTimer = 0;
  private fatherTelegraphMesh: THREE.Mesh;
  private fatherAttackKind: 'NONE' | 'CRIMSON' | 'GOLD' = 'NONE';
  private fatherWindup = 0;
  private playerDodgedThisSwing = false;

  // Cutscene timers & screen fade
  private stageTimer = 0;
  private motherFlowerSaid = false;
  private elapsed = 0;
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
  onGrantStarterClub?: () => void;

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

    this.cutscene = new CutsceneDirector(player, camera);
    this.house = new PrologueHouse(scene, assets, terrain);
    this.timelines = buildPrologueTimelines(this.house);

    // Training dummy in village yard
    this.dummyPos.y = this.terrain.getTerrainHeight(this.dummyPos.x, this.dummyPos.z);
    this.dummy = new TrainingDummy(this.villageCastGroup, this.dummyPos.x, this.dummyPos.y, this.dummyPos.z);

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
    this.fatherTelegraphMesh.visible = false;
    this.scene.add(this.fatherTelegraphMesh);
    this.scene.add(this.villageCastGroup);

    this.spawnPrologueCast();
  }

  private spawnPrologueCast(): void {
    // Mother
    this.motherYardPos.y = this.terrain.getTerrainHeight(this.motherYardPos.x, this.motherYardPos.z);
    const mInst = this.assets.instantiate('npc_mother');
    this.motherAnim = new NpcAnimator('npc_mother', mInst.root);
    this.motherAnim.root.position.copy(this.motherYardPos);
    this.motherAnim.root.rotation.y = 0.4;
    this.villageCastGroup.add(this.motherAnim.root);

    // Father
    this.fatherYardPos.y = this.terrain.getTerrainHeight(this.fatherYardPos.x, this.fatherYardPos.z);
    const fInst = this.assets.instantiate('npc_father');
    this.fatherAnim = new NpcAnimator('npc_father', fInst.root);
    this.fatherAnim.root.position.copy(this.fatherYardPos);
    this.fatherAnim.root.rotation.y = -0.35;
    const fClub = this.assets.instantiate('wpn_0_club');
    this.fatherAnim.attachWeapon(fClub.root);
    this.villageCastGroup.add(this.fatherAnim.root);

    // Cataclysm Ignis Rex flyover prop (hidden until Scene 3)
    const dInst = this.assets.instantiate('boss_ignis_rex');
    // Fly around the body's centre, not the feet: the model hangs below a pivot group.
    dInst.root.scale.multiplyScalar(0.62);
    dInst.root.position.y = -4.3;
    this.dragonRig = BossRig.attach('boss_ignis_rex', dInst.root);
    this.cataclysmDragon = new THREE.Group();
    this.cataclysmDragon.add(dInst.root);
    this.cataclysmDragon.visible = false;
    const o = this.house.origin;
    this.dragonCurve = new THREE.CatmullRomCurve3(
      DRAGON_PATH.map(([x, y, z]) => new THREE.Vector3(o.x + x, o.y + y, o.z + z)), false, 'centripetal',
    );
    this.villageCastGroup.add(this.cataclysmDragon);

    // Non-shadow fiery sky glow for Scene 3
    this.cataclysmFireLight = new THREE.PointLight(0xff4a16, 0, 58, 1.4);
    this.cataclysmFireLight.castShadow = false;
    this.cataclysmFireLight.position.set(0, 12, 136);
    this.villageCastGroup.add(this.cataclysmFireLight);

    // Training dummy target for Scene 2 Step 1 (3-hit combo)
    this.sparringTarget = {
      id: 'training_dummy',
      position: this.dummyPos,
      height: 1.85,
      radius: 0.72,
      alive: false,
      takeDamage: (_dmg, _posture, knockDir, _kb, _source) => {
        if (this.stage !== 'PROLOGUE_TRAIN_COMBO') return;
        const isThird = this.comboProgress >= 2;
        this.dummy.hit(knockDir.x, knockDir.z, isThird);
      },
    };
  }

  /** Called from main.ts onMeleeHitCallback so we get exact comboIndex (0, 1, 2) for Step 1! */
  onMeleeHitTarget(targetId: string, comboIndex: number): void {
    if (this.stage !== 'PROLOGUE_TRAIN_COMBO' || targetId !== 'training_dummy') return;

    if (comboIndex === 0) {
      this.comboProgress = Math.max(this.comboProgress, 1);
    } else if (comboIndex === 1 && this.comboProgress >= 1) {
      this.comboProgress = Math.max(this.comboProgress, 2);
    } else if (comboIndex === 2 && this.comboProgress >= 2) {
      this.comboProgress = 3;
    } else {
      // Restart combo chain cleanly if player paused
      this.comboProgress = 1;
    }

    bus.emit('story:sparringStep', {
      step: 1,
      text: `TRAINING 1/3 — Left-Click (or J) to land a 3-Hit Combo on the Dummy (${Math.min(3, this.comboProgress)}/3)`,
    });

    if (this.comboProgress >= 3) {
      this.enterTrainDodge();
    }
  }

  /** True while a scripted scene owns the camera and the hero. */
  get inCutscene(): boolean {
    return this.cutscene.active || this.stage.endsWith('_CS') || this.stage === 'PROLOGUE_DOOR_TRANSITION' ||
      this.stage === 'CLIMAX_TWIST' || this.stage === 'CHRONO_REBIRTH' || this.stage === 'ENDING_ORBIT';
  }

  /** Confines the gameplay camera to the room while the hero is inside the house. */
  private setIndoors(inside: boolean): void {
    const b = this.house.getInteriorBounds();
    this.player.interiorBounds = inside ? b : null;
    this.camera.setRoom(inside
      ? { minX: b.minX - 0.1, maxX: b.maxX - 0.05, minY: b.floorY + 0.5, maxY: b.floorY + 2.75, minZ: b.minZ - 0.05, maxZ: b.maxZ + 0.05 }
      : null);
  }

  enterTitleMode(): void {
    this.cutscene.stop();
    this.stage = 'TITLE';
    this.resetPrologueProps(false);
    this.house.setInteriorMode(false);
    this.villageCastGroup.visible = true;
    this.setIndoors(false);
    this.player.controlsLocked = true;
    this.setScreenFade(0);
    this.setWardrobeSlats(false);
    WorldMorphUniforms.uRebirthMorph.value = 0.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(0.0);
    this.wisps.setVisible(false);
    this.onHudVisibleChange?.(false);
    this.onShowCredits?.(false);
    bus.emit('story:objective', { text: '' });
    bus.emit('story:sparringStep', { step: 0, text: '' });
    bus.emit('story:prompt', { visible: false });
    this.camera.setTitleOrbit(_titleOrbitCenter);
    bus.emit('audio:music', { state: 'PEACEFUL', track: 'm01' });
  }

  /** Starts (or cleanly restarts) from Scene 1: Morning Wake-Up Cutscene (~8s). */
  startAct0Morning(): void {
    this.cutscene.stop();
    this.resetPrologueProps(false);
    this.stage = 'PROLOGUE_WAKE_CS';
    this.stageTimer = 0;
    this.motherFlowerSaid = false;
    this.comboProgress = 0;
    this.fatherAttackKind = 'NONE';
    this.fatherTelegraphMesh.visible = false;
    if (this.sparringTarget) this.sparringTarget.alive = false;

    this.villageCastGroup.visible = true;
    this.setWardrobeSlats(false);
    WorldMorphUniforms.uRebirthMorph.value = 0.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(0.0);

    this.player.flying = false;
    this.player.controlsLocked = true;
    this.setIndoors(true);
    this.player.setWeaponVisible(false);
    this.player.hp = this.player.maxHp;
    this.player.stamina = this.player.maxStamina;
    this.wisps.setVisible(false);
    this.onHudVisibleChange?.(false);
    this.onShowCredits?.(false);

    bus.emit('story:objective', { text: '' });
    bus.emit('story:sparringStep', { step: 0, text: '' });
    bus.emit('story:prompt', { visible: false });

    this.cutscene.play(this.timelines.scene1Wake, {
      onAction: (name) => this.handleCutsceneAction(name),
      onMorph: (m) => this.onStoryMorphTarget?.(m),
      onComplete: () => this.enterHouseFreeControl(),
    });
  }

  private resetPrologueProps(ruined: boolean): void {
    this.house.setRuined(ruined);
    this.house.setDoorHighlight(false);
    this.dragonPassActive = false;
    this.dragonPassTimer = 0;
    this.villageBurning = false;
    this.fireSpawnAcc = 0;
    if (this.cataclysmDragon) this.cataclysmDragon.visible = false;
    if (this.cataclysmFireLight) this.cataclysmFireLight.intensity = 0;
    if (this.motherAnim) {
      this.motherAnim.root.visible = !ruined;
      this.motherAnim.root.position.copy(this.motherYardPos);
      this.motherAnim.root.rotation.y = 0.4;
    }
    if (this.fatherAnim) {
      this.fatherAnim.root.visible = !ruined;
      this.fatherAnim.root.position.copy(this.fatherYardPos);
      this.fatherAnim.root.rotation.y = -0.35;
    }
    this.dummy.group.visible = !ruined;
  }

  private enterHouseFreeControl(): void {
    this.stage = 'PROLOGUE_HOUSE_FREE';
    this.stageTimer = 0;
    this.player.cutscenePose = 'none';
    this.player.cutsceneWalkSpeed = 0;
    this.player.position.copy(this.house.bedStandPos);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = Math.PI * 0.85;
    this.setIndoors(true);
    this.player.controlsLocked = false;
    this.house.setDoorHighlight(true);

    this.camera.yaw = Math.PI * 0.85;
    this.camera.pitch = 0.16;
    this.camera.setGameplayMode(this.player.position);

    bus.emit('story:objective', { text: 'Go outside to Father' });
    bus.emit('story:prompt', { visible: false });
  }

  private startDoorTransition(dir: 'OUT_TO_YARD' | 'IN_TO_DRAGON'): void {
    this.stage = 'PROLOGUE_DOOR_TRANSITION';
    this.doorTransitionDir = dir;
    this.doorTransitionTimer = 0;
    this.doorTransitionSwapped = false;
    this.player.controlsLocked = true;
    this.player.velocity.set(0, 0, 0);
    bus.emit('story:prompt', { visible: false });
    bus.emit('audio:sfx', { name: 'door_step', intensity: 0.9 });
    if (this.screenFadeEl) {
      this.screenFadeEl.style.transition = 'none';
    }
  }

  private enterYardTalk(): void {
    this.stage = 'PROLOGUE_YARD_TALK';
    this.stageTimer = 0;
    this.house.setInteriorMode(false);
    this.house.setDoorHighlight(false);
    this.setIndoors(false);
    this.player.position.copy(this.house.doorOutsidePos);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = Math.PI;
    this.player.controlsLocked = false;
    this.camera.yaw = Math.PI;
    this.camera.pitch = 0.2;
    this.camera.setGameplayMode(this.player.position);

    bus.emit('story:objective', { text: 'Go outside to Father (Press [E] to talk)' });
  }

  private enterTrainCombo(): void {
    this.stage = 'PROLOGUE_TRAIN_COMBO';
    this.stageTimer = 0;
    this.comboProgress = 0;
    this.player.equipWeapon(0);
    this.player.setWeaponVisible(true);
    this.onGrantStarterClub?.();
    if (this.sparringTarget) this.sparringTarget.alive = true;

    bus.emit('story:prompt', { visible: false });
    bus.emit('story:subtitle', {
      speaker: 'Father',
      text: 'Take this wooden club and strike the training dummy with a full 3-hit combo!',
      duration: 4.2,
      color: '#ffe09e',
    });
    bus.emit('story:objective', { text: 'Train with Father: Land a 3-Hit Combo on the Dummy' });
    bus.emit('story:sparringStep', {
      step: 1,
      text: 'TRAINING 1/3 — Left-Click (or J) to land a 3-Hit Combo on the Dummy (0/3)',
    });
  }

  private enterTrainDodge(): void {
    this.stage = 'PROLOGUE_TRAIN_DODGE';
    this.stageTimer = 0;
    if (this.sparringTarget) this.sparringTarget.alive = false;
    this.fatherAttackKind = 'NONE';
    this.fatherAttackTimer = 1.4;
    this.playerDodgedThisSwing = false;

    bus.emit('story:subtitle', {
      speaker: 'Father',
      text: 'Well done! Now tap Shift to dodge my swing.',
      duration: 4.0,
      color: '#ffe09e',
    });
    bus.emit('story:objective', { text: 'Train with Father: Tap [Shift] to Dodge once' });
    bus.emit('story:sparringStep', {
      step: 2,
      text: 'TRAINING 2/3 — Tap [Shift] to dodge Father’s swing once',
    });
  }

  private enterTrainParry(): void {
    this.stage = 'PROLOGUE_TRAIN_PARRY';
    this.stageTimer = 0;
    this.fatherAttackKind = 'NONE';
    this.fatherAttackTimer = 1.6;

    bus.emit('audio:voice', { ids: ['vo_father_train'], interrupt: true });
    bus.emit('story:objective', { text: 'Train with Father: Right-Click Parry on the Gold flash' });
    bus.emit('story:sparringStep', {
      step: 3,
      text: 'TRAINING 3/3 — Right-Click (or K) to Parry on the GOLDEN signal once',
    });
  }

  private enterReturnHome(): void {
    this.stage = 'PROLOGUE_RETURN_HOME';
    this.stageTimer = 0;
    this.fatherAttackKind = 'NONE';
    this.fatherTelegraphMesh.visible = false;
    this.fatherAnim?.setPose('stagger', 0.45);
    this.house.setDoorHighlight(true);

    bus.emit('story:sparringStep', { step: 0, text: '' });
    bus.emit('audio:voice', { ids: ['vo_father_praise'], interrupt: true });
    bus.emit('story:objective', { text: 'Return inside the house' });
  }

  private startScene3Dragon(): void {
    this.stage = 'PROLOGUE_DRAGON_CS';
    this.stageTimer = 0;
    this.house.setDoorHighlight(false);
    this.setIndoors(false);
    this.player.controlsLocked = true;
    this.player.setWeaponVisible(false);

    this.cutscene.play(this.timelines.scene3Dragon, {
      keepLetterboxOnEnd: true,
      onAction: (name, isSkipping) => this.handleCutsceneAction(name, isSkipping),
      onMorph: (m) => this.onStoryMorphTarget?.(m),
      onComplete: () => this.startScene4Ruins(),
    });
  }

  private startScene4Ruins(): void {
    this.stage = 'PROLOGUE_RUINS_CS';
    this.stageTimer = 0;
    this.player.controlsLocked = true;
    this.player.setWeaponVisible(true);
    this.player.equipWeapon(0);

    this.cutscene.play(this.timelines.scene4Ruins, {
      onAction: (name, isSkipping) => this.handleCutsceneAction(name, isSkipping),
      onMorph: (m) => this.onStoryMorphTarget?.(m),
      onComplete: () => this.finishPrologueToJourney(),
    });
  }

  private finishPrologueToJourney(): void {
    this.stage = 'JOURNEY';
    this.stageTimer = 0;
    this.house.setRuined(true);
    this.house.setInteriorMode(false);
    this.house.setDoorHighlight(false);
    this.villageCastGroup.visible = false;
    this.dragonPassActive = false;
    this.villageBurning = false;

    WorldMorphUniforms.uRebirthMorph.value = 1.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(1.0);

    this.player.cutscenePose = 'none';
    this.player.cutsceneWalkSpeed = 0;
    this.setIndoors(false);
    this.player.position.set(this.house.doorOutsidePos.x, this.house.doorOutsidePos.y, this.house.doorOutsidePos.z - 2.5);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = -Math.PI * 0.72;
    this.player.controlsLocked = false;
    this.player.setWeaponVisible(true);
    this.player.equipWeapon(0);
    this.player.restAtShrine();

    this.wisps.setVisible(true);
    this.wisps.exitClimaxShield();
    this.wisps.setObjective(ZONES[1].shrinePos);

    this.camera.yaw = -Math.PI * 0.72;
    this.camera.pitch = 0.22;
    this.camera.setGameplayMode(this.player.position);

    this.setScreenFade(0);
    this.onHudVisibleChange?.(true);
    bus.emit('audio:muffle', { active: false });
    bus.emit('audio:music', { state: 'EXPLORATION', zoneId: 0 });
    bus.emit('story:letterbox', { active: false });
    bus.emit('story:prompt', { visible: false });
    bus.emit('story:sparringStep', { step: 0, text: '' });
    bus.emit('story:objective', { text: 'Follow the Wisps' });
    this.onSaveProgress?.();
  }

  private handleCutsceneAction(name: string, isSkipping = false): void {
    switch (name) {
      case 'setupMorningInterior':
        this.house.setRuined(false);
        this.house.setInteriorMode(true);
        this.house.setWindowLight(0xffd68a, 3.4, 0.2);
        this.villageCastGroup.visible = true;
        if (this.motherAnim) {
          this.motherAnim.root.visible = true;
          this.motherAnim.root.position.copy(this.motherYardPos);
        }
        if (this.fatherAnim) {
          this.fatherAnim.root.visible = true;
          this.fatherAnim.root.position.copy(this.fatherYardPos);
        }
        break;

      case 'setupDinnerInterior':
        this.house.setRuined(false);
        this.house.setInteriorMode(true);
        this.house.setWindowLight(0xffd68a, 3.0, 0.16);
        this.villageCastGroup.visible = true;
        if (this.motherAnim) {
          this.motherAnim.root.visible = true;
        }
        if (this.fatherAnim) {
          this.fatherAnim.root.visible = true;
        }
        this.poseParents(0);
        break;

      case 'showVillageMorning':
        this.house.setRuined(false);
        this.house.setInteriorMode(false);
        this.house.setPorchFill(26);
        this.villageCastGroup.visible = true;
        break;

      case 'porchFillOff':
        this.house.setPorchFill(0);
        break;

      case 'tremor':
        this.house.shake(1);
        break;

      case 'windowRedShift':
        // Enough red to read as danger, low enough that the yard stays visible through the glass
        this.house.setWindowLight(0xff4a22, 2.5, 0.05);
        if (this.cataclysmFireLight) this.cataclysmFireLight.intensity = 2.6;
        break;

      case 'dragonPass':
        if (!isSkipping) {
          this.dragonPassActive = true;
          this.dragonPassTimer = 0;
          this.dragonPhase = 0;
          this.dragonAmp = 1;
          this.dragonTurn = 0;
          this.dragonHeading = Number.NaN;
          if (this.cataclysmDragon) {
            this.cataclysmDragon.visible = true;
            this.flyDragon(0);
          }
        }
        break;

      case 'igniteVillage':
        if (!isSkipping) {
          this.villageBurning = true;
          this.fireSpawnAcc = 0;
          // Immediate burst of flames visible right through the window
          // Behind and beside the parents, so the flames frame them instead of covering them
          _vfxPos.set(-7.5, this.terrain.getTerrainHeight(-7.5, 124) + 0.3, 124);
          this.vfx.spawnFlamePillar(_vfxPos, 0xff5a1f, 1.4, 9, 2.6);
          _vfxPos.set(13, this.terrain.getTerrainHeight(13, 121) + 0.3, 121);
          this.vfx.spawnFlamePillar(_vfxPos, 0xff6e24, 1.3, 8, 2.4);
          _vfxPos.set(2, this.house.floorY + 0.6, 122);
          this.vfx.spawnSparks(_vfxPos, 0xff8830, 80, 18, 1.2, 1.6, 4);
        }
        break;

      case 'shockwaveBlast':
        if (!isSkipping) {
          _vfxPos.set(this.house.origin.x - 1.4, this.house.floorY + 1.5, this.house.origin.z - 4.2);
          this.vfx.spawnRing(_vfxPos, 0xff7b29, 0.8, 14, 0.65);
          this.vfx.spawnSparks(_vfxPos, 0xffaa44, 90, 22, 1.3, 0.9, -4);
        }
        break;

      case 'ruinHouse':
        this.house.setRuined(true);
        this.house.setInteriorMode(true);
        this.dragonPassActive = false;
        this.villageBurning = false;
        if (this.cataclysmDragon) this.cataclysmDragon.visible = false;
        if (this.cataclysmFireLight) this.cataclysmFireLight.intensity = 0;
        if (this.motherAnim) this.motherAnim.root.visible = false;
        if (this.fatherAnim) this.fatherAnim.root.visible = false;
        this.dummy.group.visible = false;
        this.wisps.setVisible(false);
        break;

      case 'showExteriorHouse':
        this.house.setInteriorMode(false);
        break;

      case 'spawnWisps':
        this.wisps.setVisible(true);
        this.wisps.exitClimaxShield();
        this.wisps.setObjective(this.player.position);
        break;

      case 'wispsLeadToZone1':
        this.wisps.setVisible(true);
        this.wisps.setObjective(ZONES[1].shrinePos);
        break;
    }
  }

  enterJourneyAtZone(zoneId: number): void {
    this.cutscene.stop();
    this.stage = 'JOURNEY';
    this.house.setRuined(true);
    this.house.setInteriorMode(false);
    this.house.setDoorHighlight(false);
    this.villageCastGroup.visible = false;
    this.dragonPassActive = false;
    this.villageBurning = false;
    this.setScreenFade(0);
    this.setWardrobeSlats(false);
    WorldMorphUniforms.uRebirthMorph.value = 1.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(1.0);
    if (this.sparringTarget) this.sparringTarget.alive = false;
    this.fatherTelegraphMesh.visible = false;

    const z = ZONES[Math.min(ZONES.length - 1, Math.max(0, zoneId))];
    const sy = z.id === 4 ? z.shrinePos.y : this.terrain.getTerrainHeight(z.shrinePos.x, z.shrinePos.z);
    this.player.cutscenePose = 'none';
    this.player.cutsceneWalkSpeed = 0;
    this.setIndoors(false);
    this.player.position.set(z.shrinePos.x, sy, z.shrinePos.z + 3.5);
    this.player.velocity.set(0, 0, 0);
    this.player.flying = false;
    this.player.controlsLocked = false;
    this.player.setWeaponVisible(true);
    this.player.restAtShrine();
    this.wisps.setVisible(true);
    this.wisps.exitClimaxShield();
    this.wisps.setObjective(ZONES[Math.min(ZONES.length - 1, Math.max(1, zoneId))].shrinePos);
    this.onHudVisibleChange?.(true);
    this.onShowCredits?.(false);

    this.camera.yaw = Math.PI;
    this.camera.pitch = 0.24;
    this.camera.setGameplayMode(this.player.position);
    bus.emit('audio:muffle', { active: false });
    bus.emit('story:letterbox', { active: false });
    bus.emit('story:prompt', { visible: false });
    bus.emit('story:sparringStep', { step: 0, text: '' });
    bus.emit('audio:music', { state: 'EXPLORATION', zoneId });
  }

  handleInteract(): boolean {
    if (this.stage === 'PROLOGUE_HOUSE_FREE') {
      if (this.player.position.distanceTo(this.house.doorInsidePos) < 2.4) {
        this.startDoorTransition('OUT_TO_YARD');
        return true;
      }
      return false;
    }

    if (this.stage === 'PROLOGUE_YARD_TALK') {
      if (this.player.position.distanceTo(this.fatherYardPos) < 4.5) {
        bus.emit('audio:sfx', { name: 'ui_click' });
        this.enterTrainCombo();
        return true;
      }
      if (this.player.position.distanceTo(this.motherYardPos) < 4.2) {
        if (!this.motherFlowerSaid) {
          this.motherFlowerSaid = true;
          bus.emit('audio:voice', { ids: ['vo_mother_flower'], interrupt: true });
          return true;
        }
        bus.emit('story:subtitle', {
          speaker: 'Mother',
          text: 'Go see your father, dear. He is waiting in the yard to teach you.',
          duration: 3.6,
          color: '#a8e6ff',
        });
        bus.emit('audio:sfx', { name: 'ui_click' });
        return true;
      }
      return false;
    }

    if (this.stage === 'PROLOGUE_RETURN_HOME') {
      if (this.player.position.distanceTo(this.house.doorOutsidePos) < 3.2) {
        this.startDoorTransition('IN_TO_DRAGON');
        return true;
      }
      if (this.player.position.distanceTo(this.motherYardPos) < 4.2) {
        bus.emit('story:subtitle', {
          speaker: 'Mother',
          text: 'Come inside for dinner before it gets cold!',
          duration: 3.2,
          color: '#a8e6ff',
        });
        return true;
      }
      return false;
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
    bus.emit('audio:voice', { ids: ['vo_father_wings'], interrupt: true });
    bus.emit('audio:music', { state: 'ASCENSION_REBIRTH' });
    bus.emit('audio:sfx', { name: 'wing_unfold' });
    bus.emit('camera:trauma', { amount: 0.45 });
  }

  /** Triggered when Ignis Rex reaches 0 HP (or via F9 Showcase Hotkey). */
  triggerParentsSacrificeClimax(ignisPos: THREE.Vector3): void {
    this.cutscene.stop();
    this.stage = 'CLIMAX_TWIST';
    this.stageTimer = 0;
    this.rebirthHoldProgress = 0;
    this.rebirthPinchActive = false;
    this.rebirthPinchTimer = 0;
    this.player.controlsLocked = true;
    this.player.flying = false;
    this.setIndoors(false);
    this.player.stamina = 0;
    this.player.aether = 0;
    this.player.unlockedTimeReverse = true;
    this.villageCastGroup.visible = false;

    const arena = ZONES[4].arenaCenter!;
    this.player.position.set(arena.x, arena.y, arena.z + 18);
    this.player.yaw = Math.PI;
    this.player.animator.setPose('kneel', 1.2);

    _vfxPos.set(arena.x, arena.y, arena.z + 11.5);
    this.wisps.enterClimaxShield(_vfxPos, ignisPos);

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

    this.ensureEclipseSpectacle(arena);
    if (this.eclipseGroup) this.eclipseGroup.visible = true;
    _vfxPos.set(arena.x, arena.y + 16, arena.z);
    this.vfx.flashSpellLight(_vfxPos, 0xffd56b, 45, 65, 3.0);

    _csCamPos.set(arena.x + 11.5, arena.y + 5.8, arena.z + 25);
    _csCamLook.set(arena.x, arena.y + 5.5, arena.z + 2);
    this.camera.setCutscenePose(_csCamPos, _csCamLook, false);

    bus.emit('story:letterbox', { active: true });
    bus.emit('audio:voice', { ids: ['vo_mother_shield', 'vo_father_shield', 'vo_father_rewind'], interrupt: true });
    bus.emit('story:prompt', { visible: true, key: 'HOLD T', text: 'TO REWIND THE WORLD', highlight: true });
    bus.emit('audio:music', { state: 'ASCENSION_REBIRTH', track: 'm11' });
    bus.emit('audio:sfx', { name: 'boss_roar' });
    bus.emit('camera:trauma', { amount: 0.72 });
  }

  private ensureEclipseSpectacle(arena: THREE.Vector3): void {
    if (this.eclipseGroup) return;
    const grp = new THREE.Group();
    grp.position.set(arena.x, arena.y, arena.z);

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

    _vfxPos.set(arena.x, arena.y + 5, arena.z);
    this.vfx.triggerImpact('ULTIMATE', _vfxPos);
    _vfxPos.set(arena.x, arena.y + 12, arena.z);
    this.vfx.flashSpellLight(_vfxPos, 0xffe28a, 48, 70, 2.2);
    this.vfx.spawnFlamePillar(arena, 0xffe28a, 5.5, 75, 2.4);
    this.vfx.spawnFlamePillar(arena, 0x52e8ff, 3.2, 82, 2.0);
    this.vfx.spawnRing(arena, 0xffe28a, 2, 42, 1.1);
    this.vfx.spawnRing(arena, 0x52e8ff, 1.5, 58, 1.45);
    _vfxPos.set(arena.x, arena.y + 4, arena.z);
    this.vfx.spawnSparks(_vfxPos, 0xffe484, 180, 32, 1.6, 1.4, 2);
    this.vfx.spawnSparks(_vfxPos, 0x52e8ff, 140, 28, 1.5, 1.4, 3);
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
    this.house.setRuined(false);
    this.house.setInteriorMode(false);
    WorldMorphUniforms.uRebirthMorph.value = 0.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(0.0);

    const overlookY = this.terrain.getTerrainHeight(0, 114);
    this.player.position.set(0, overlookY, 114);
    this.player.yaw = 0;
    this.player.animator.setPose('idle', 1.0);
    this.onHudVisibleChange?.(false);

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
      mesh.position.set(i === 0 ? -1.4 : 1.4, overlookY + 1.8, 116.5);
      this.scene.add(mesh);
      this.endingFeathers.push(mesh);
    }

    bus.emit('audio:music', { state: 'PEACEFUL', track: 'm12' });
    bus.emit('audio:voice', { ids: ['vo_mother_home'] });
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

  update(dt: number, unscaledDt: number, holdingTimeReverse: boolean, spaceHeld = false): void {
    this.stageTimer += unscaledDt;
    this.elapsed += unscaledDt;

    this.house.update(dt, this.elapsed);

    if (this.villageCastGroup.visible) {
      if (this.stage === 'PROLOGUE_DRAGON_CS') {
        // Scripted: their place, heading and gestures come from PARENT_PATHS
        this.poseParents(this.cutscene.time);
        this.motherAnim?.update(dt);
        this.fatherAnim?.update(dt);
      } else {
        const hero = this.player.position;
        this.motherAnim?.setGreeting(hero.distanceTo(this.motherAnim.root.position) < 4);
        this.fatherAnim?.setGreeting(hero.distanceTo(this.fatherAnim.root.position) < 4);
        this.motherAnim?.update(dt, hero);
        this.fatherAnim?.update(dt, hero);
      }
      this.dummy.update(dt);
    }

    // Drive active data-driven cutscene
    if (this.cutscene.active) {
      this.cutscene.update(unscaledDt, spaceHeld);
      this.updateScene3LiveEffects(dt, unscaledDt);
      return;
    }

    switch (this.stage) {
      case 'PROLOGUE_HOUSE_FREE': {
        const dDoor = this.player.position.distanceTo(this.house.doorInsidePos);
        if (dDoor < 1.35) {
          this.startDoorTransition('OUT_TO_YARD');
        } else if (dDoor < 2.4) {
          bus.emit('story:prompt', { visible: true, key: 'E', text: 'Go outside to Father' });
        } else {
          bus.emit('story:prompt', { visible: false });
        }
        break;
      }

      case 'PROLOGUE_DOOR_TRANSITION': {
        this.doorTransitionTimer += unscaledDt;
        const half = 0.38;
        if (this.doorTransitionTimer < half) {
          this.setScreenFade(this.doorTransitionTimer / half, '#060508');
        } else if (!this.doorTransitionSwapped) {
          this.doorTransitionSwapped = true;
          this.setScreenFade(1, '#060508');
          if (this.doorTransitionDir === 'OUT_TO_YARD') {
            this.enterYardTalk();
            // Keep stage in transition briefly to fade back in
            this.stage = 'PROLOGUE_DOOR_TRANSITION';
            this.player.controlsLocked = true;
          } else {
            this.startScene3Dragon();
            return;
          }
        } else {
          const fadeOut = 1 - Math.min(1, (this.doorTransitionTimer - half) / half);
          this.setScreenFade(fadeOut, '#060508');
          if (this.doorTransitionTimer >= half * 2) {
            this.setScreenFade(0, '#060508');
            this.stage = 'PROLOGUE_YARD_TALK';
            this.player.controlsLocked = false;
          }
        }
        break;
      }

      case 'PROLOGUE_YARD_TALK': {
        const dFather = this.player.position.distanceTo(this.fatherYardPos);
        const dMother = this.player.position.distanceTo(this.motherYardPos);
        if (dFather < 4.5) {
          bus.emit('story:prompt', { visible: true, key: 'E', text: 'Talk to Father' });
        } else if (dMother < 4.2) {
          bus.emit('story:prompt', { visible: true, key: 'E', text: 'Talk to Mother' });
        } else {
          bus.emit('story:prompt', { visible: false });
        }
        break;
      }

      case 'PROLOGUE_TRAIN_DODGE':
      case 'PROLOGUE_TRAIN_PARRY': {
        this.updateFatherTrainingSwing(dt);
        break;
      }

      case 'PROLOGUE_RETURN_HOME': {
        const dDoor = this.player.position.distanceTo(this.house.doorOutsidePos);
        if (dDoor < 1.85) {
          this.startDoorTransition('IN_TO_DRAGON');
        } else if (dDoor < 3.2) {
          bus.emit('story:prompt', { visible: true, key: 'E', text: 'Enter House' });
        } else {
          bus.emit('story:prompt', { visible: false });
        }
        break;
      }

      case 'WING_AWAKENING_CS': {
        const ang = this.stageTimer * 0.95;
        const p = this.player.position;
        _csCamPos.set(p.x + Math.cos(ang) * 5.2, p.y + 2.4 + this.stageTimer * 0.35, p.z + Math.sin(ang) * 5.2);
        _csCamLook.set(p.x, p.y + 1.5, p.z);
        this.camera.setCutscenePose(_csCamPos, _csCamLook);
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
        _csCamPos.set(p.x + Math.sin(this.endingOrbitAngle) * 11, p.y + 4.8, p.z + Math.cos(this.endingOrbitAngle) * 11);
        _csCamLook.set(p.x, p.y + 1.8, p.z + 6);
        this.camera.setCutscenePose(_csCamPos, _csCamLook);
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

  /** Scene 3: Mother and Father run from the table, through the door and out to face the dragon. */
  private poseParents(t: number): void {
    const o = this.house.origin;
    for (const who of ['mother', 'father'] as const) {
      const npc = who === 'mother' ? this.motherAnim : this.fatherAnim;
      if (!npc) continue;
      const keys = PARENT_PATHS[who];
      let i = 0;
      while (i < keys.length - 2 && keys[i + 1].t <= t) i++;
      const a = keys[i];
      const b = keys[i + 1];
      const k = THREE.MathUtils.smoothstep(t, a.t, b.t);
      const x = o.x + THREE.MathUtils.lerp(a.x, b.x, k);
      const z = o.z + THREE.MathUtils.lerp(a.z, b.z, k);
      // Step down from the raised floor to the yard across the threshold
      const out = THREE.MathUtils.smoothstep(o.z - z, 3.3, 4.6);
      const run = Math.hypot(b.x - a.x, b.z - a.z) > 0.2 ? Math.sin(Math.PI * k) : 0;
      const stride = t * 10.5 + (who === 'mother' ? 1.3 : 0);
      npc.root.position.set(
        x,
        THREE.MathUtils.lerp(this.house.floorY, this.terrain.getTerrainHeight(x, z), out) + Math.abs(Math.sin(stride)) * 0.05 * run,
        z,
      );
      // Turn into the run, then into the pose held at the next key
      const travel = Math.atan2(b.x - a.x, b.z - a.z);
      let yaw = lerpYaw(a.yaw, b.yaw, THREE.MathUtils.smoothstep(t, a.t, a.t + 0.55));
      if (run > 0 || k > 0.999 && b.t - t > 0) {
        yaw = lerpYaw(lerpYaw(a.yaw, travel, THREE.MathUtils.smoothstep(k, 0, 0.12)), b.yaw, THREE.MathUtils.smoothstep(k, 0.86, 1));
      }
      if (t >= b.t) yaw = b.yaw;
      npc.root.rotation.set(0.13 * run, yaw, Math.sin(stride) * 0.045 * run, 'YXZ');
      npc.setGesture(a.talk && t < b.t ? 'talk' : 'idle');
    }
  }

  /**
   * Ignis Rex flight: follows DRAGON_PATH, beats its wings (glides on dives, beats hard on climbs),
   * the body rises on each downstroke, banks into turns, and head/tail trail the motion.
   */
  private flyDragon(dt: number): void {
    const d = this.cataclysmDragon;
    const curve = this.dragonCurve;
    if (!d || !curve) return;
    const u = Math.min(1, this.dragonPassTimer / DRAGON_FLIGHT_TIME);
    curve.getPointAt(u, d.position);
    curve.getPointAt(Math.min(1, u + 0.004), _dragonAhead);
    if (u >= 1) {
      curve.getPointAt(0.996, _dragonAhead);
      _dragonAhead.sub(d.position).negate();
    } else {
      _dragonAhead.sub(d.position);
    }
    const len = Math.max(1e-4, _dragonAhead.length());
    const climb = _dragonAhead.y / len;
    const heading = Math.atan2(_dragonAhead.x, _dragonAhead.z);
    if (Number.isNaN(this.dragonHeading)) this.dragonHeading = heading;
    let dYaw = heading - this.dragonHeading;
    if (dYaw > Math.PI) dYaw -= Math.PI * 2;
    if (dYaw < -Math.PI) dYaw += Math.PI * 2;
    this.dragonHeading = heading;
    const k = Math.min(1, dt * 3);
    if (dt > 0) this.dragonTurn += (THREE.MathUtils.clamp(dYaw / dt, -1.2, 1.2) - this.dragonTurn) * k;
    // Glide on the dive, beat hard while climbing
    const wantAmp = THREE.MathUtils.clamp(0.55 + climb * 3.2, 0.22, 1);
    this.dragonAmp += (wantAmp - this.dragonAmp) * Math.min(1, dt * 1.6);
    this.dragonPhase += dt * Math.PI * 2 * (0.62 + 0.4 * this.dragonAmp);
    const ph = this.dragonPhase;
    // Lift on the downstroke: vertical speed ~ sin(phase), so height ~ -cos(phase)
    d.position.y -= Math.cos(ph) * 0.75 * this.dragonAmp;
    const pitch = -climb * 0.75 + Math.sin(ph + 0.6) * 0.05 * this.dragonAmp;
    const bank = THREE.MathUtils.clamp(-this.dragonTurn * 0.75, -0.65, 0.65) + Math.sin(ph * 0.5) * 0.03;
    d.rotation.set(pitch, heading, bank, 'YXZ');
    this.dragonRig?.flight(ph, this.dragonAmp, THREE.MathUtils.clamp(this.dragonTurn * 0.6, -0.5, 0.5));
  }

  private updateScene3LiveEffects(dt: number, unscaledDt: number): void {
    if (this.stage !== 'PROLOGUE_DRAGON_CS') return;

    if (this.dragonPassActive && this.cataclysmDragon) {
      this.dragonPassTimer += unscaledDt;
      this.flyDragon(unscaledDt);
    }

    if (this.villageBurning) {
      if (this.cataclysmFireLight) {
        this.cataclysmFireLight.intensity = 5.4 + Math.sin(this.elapsed * 22) * 1.6;
      }
      this.fireSpawnAcc += dt;
      if (this.fireSpawnAcc >= 0.45) {
        this.fireSpawnAcc = 0;
        const fx = (Math.sin(this.elapsed * 3.7) * 9.5);
        const fz = 128 + (Math.cos(this.elapsed * 2.3) * 8.0);
        _vfxPos.set(fx, this.terrain.getTerrainHeight(fx, fz) + 0.3, fz);
        this.vfx.spawnSparks(_vfxPos, 0xff6e24, 18, 12, 0.9, 1.1, 3);
      }
    }
  }

  private updateFatherTrainingSwing(dt: number): void {
    const isDodgeStep = this.stage === 'PROLOGUE_TRAIN_DODGE';
    const dx = this.player.position.x - this.fatherYardPos.x;
    const dz = this.player.position.z - this.fatherYardPos.z;
    if (this.fatherAnim) {
      this.fatherAnim.root.rotation.y = Math.atan2(dx, dz);
    }

    // Track if player triggered Shift dodge during Father's windup
    if (isDodgeStep && this.fatherAttackKind !== 'NONE' && this.player.iFrameTimer > 0) {
      this.playerDodgedThisSwing = true;
    }

    if (this.fatherAttackKind === 'NONE') {
      this.fatherAttackTimer -= dt;
      if (this.fatherAttackTimer <= 0) {
        this.fatherAttackKind = isDodgeStep ? 'CRIMSON' : 'GOLD';
        this.fatherWindup = 0.72;
        this.playerDodgedThisSwing = false;
        this.fatherAnim?.setPose('windup', 0.72);
        this.fatherTelegraphMesh.visible = true;
        this.fatherTelegraphMesh.position.set(this.fatherYardPos.x, this.fatherYardPos.y + 0.14, this.fatherYardPos.z);
        const tMat = this.fatherTelegraphMesh.material as THREE.MeshBasicMaterial;
        tMat.color.setHex(isDodgeStep ? 0xff2c3a : 0xffd24c);
        tMat.opacity = 0.92;
        bus.emit('audio:sfx', { name: isDodgeStep ? 'telegraph_crimson' : 'telegraph_gold' });
      }
    } else {
      this.fatherWindup -= dt;
      this.fatherTelegraphMesh.scale.setScalar(1.0 + (0.72 - Math.max(0, this.fatherWindup)) * 1.55);
      if (this.fatherWindup <= 0) {
        this.fatherTelegraphMesh.visible = false;
        this.fatherAnim?.setPose('lunge', 0.35);
        const dist = this.player.position.distanceTo(this.fatherYardPos);
        const result = dist < 6.2
          ? this.player.receiveAttack(0, this.fatherAttackKind, this.fatherYardPos)
          : 'DODGED';
        // Never lose HP during Father's training!
        this.player.hp = this.player.maxHp;

        if (isDodgeStep) {
          if (this.playerDodgedThisSwing || (dist < 6.2 && result === 'DODGED')) {
            this.enterTrainParry();
          } else {
            bus.emit('story:subtitle', {
              speaker: 'Father',
              text: 'Try again—step closer and tap Shift right as I swing!',
              duration: 3.0,
              color: '#ffe09e',
            });
            this.fatherAttackTimer = 1.4;
          }
        } else {
          if (result === 'PERFECT_PARRY') {
            this.enterReturnHome();
          } else {
            bus.emit('story:subtitle', {
              speaker: 'Father',
              text: 'Do not rush—wait for the golden flash, then parry.',
              duration: 3.2,
              color: '#ffe09e',
            });
            this.fatherAttackTimer = 1.45;
          }
        }
        this.fatherAttackKind = 'NONE';
      }
    }
  }

  private setScreenFade(opacity: number, color = '#060508'): void {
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
