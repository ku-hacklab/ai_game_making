import * as THREE from 'three';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { StoryPlayer, CombatTarget } from '../game/PlayerLike';
import type { CameraController } from '../combat/CameraController';
import type { DualWispGuide } from '../entities/DualWispGuide';
import { TimingCue } from '../ui/TimingCue';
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
import { EndingDressing } from '../world/EndingDressing';
import { RewindFX } from '../vfx/RewindFX';
import { PlasmaBeam, BarrierDome, APOCALYPSE_PALETTE, JUDGMENT_PALETTE } from '../vfx/OutroFX';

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
  | 'OUTRO_SACRIFICE'
  | 'OUTRO_JUDGMENT_READY'
  | 'OUTRO_JUDGMENT'
  | 'OUTRO_RELIC'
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
/** Training swing: wind-up length and how long before impact a press counts (seconds). */
const TRAIN_WINDUP = 1.2;
const DODGE_ZONE = 0.35;
const PARRY_ZONE = 0.25;
const DRAGON_FLIGHT_TIME = 12.8;
/** Forward lean of the upright dragon sculpt so it flies on its belly. */
const DRAGON_TILT = 1.05;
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
  // Act 0 Frame-Zero Black Curtain & Golden Doorway Beacon Ring (Act 0 ONLY — auto-hidden after!)
  private wakeCurtainTimer = 0;
  private doorBeaconRing: THREE.Mesh | null = null;
  private readonly _markerPos = new THREE.Vector3();

  // Interactive Scene 2 Training state
  sparringTarget: CombatTarget | null = null;
  private comboProgress = 0;
  private fatherAttackTimer = 0;
  private readonly timingCue = new TimingCue();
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
  private rebirthWaveRadius = -10;
  private rebirthBeamMesh: THREE.Mesh | null = null;
  private eclipseGroup: THREE.Group | null = null;
  private readonly eclipseRings: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; spin: number }> = [];
  private vortexDebris: THREE.InstancedMesh | null = null;
  private rewindFx: RewindFX | null = null;
  private rewindOrbit = 0;
  private readonly vortexDummy = new THREE.Object3D();
  private readonly endingFeathers: THREE.Mesh[] = [];
  private endingOrbitAngle = 0;
  // Production Outro (6 beats) state
  private beamCore: THREE.Mesh | null = null;
  private readonly beamFrom = new THREE.Vector3();
  private readonly shieldPos = new THREE.Vector3();
  private readonly heroKnockFrom = new THREE.Vector3();
  private readonly relicPos = new THREE.Vector3();
  private relicGroup: THREE.Group | null = null;
  private relicStone: THREE.Mesh | null = null;
  private readonly relicGimbals: THREE.Object3D[] = [];
  private relicBeacon: THREE.Mesh | null = null;
  dragonAshed = false;
  private readonly hugCenter = new THREE.Vector3();
  private readonly heroHomeStart = new THREE.Vector3();
  private readonly motherHug = new THREE.Vector3();
  private readonly fatherHug = new THREE.Vector3();
  private butterflies: THREE.Mesh[] = [];
  private endingDressing: EndingDressing | null = null;
  private creditsShown = false;
  /** Main hides the Ignis Rex boss mesh when it crumbles to ash (Outro Beat 2). */
  onDragonAsh?: () => void;
  /** Main sets this when [E] / Left-Click is pressed during OUTRO_JUDGMENT_READY. */
  judgmentPressed = false;
  private apocBeam: PlasmaBeam | null = null;
  private judgBeam: PlasmaBeam | null = null;
  private skyBeam: PlasmaBeam | null = null;
  private dome: BarrierDome | null = null;
  private readonly judgRings: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; spin: number; size: number }> = [];
  private readonly clockHands: THREE.Object3D[] = [];
  private outroDragonRoot: THREE.Object3D | null = null;
  private outroDragonRig: BossRig | null = null;
  private readonly dragonBase = new THREE.Vector3();
  private readonly impactPt = new THREE.Vector3();
  private holdTickTimer = 0;
  private relicCore: THREE.Mesh | null = null;
  private readonly relicStoneHome = new THREE.Vector3(0, 2.75, 0);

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

    // Subtle glowing golden doorway threshold beacon ring (Act 0 ONLY — hidden once Act 1 starts!)
    const doorBeaconGeo = new THREE.RingGeometry(0.65, 1.08, 28);
    doorBeaconGeo.rotateX(-Math.PI / 2);
    this.doorBeaconRing = new THREE.Mesh(
      doorBeaconGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffd978,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.doorBeaconRing.visible = false;
    this.scene.add(this.doorBeaconRing);

    // Cataclysm Ignis Rex flyover prop (hidden until Scene 3)
    const dInst = this.assets.instantiate('boss_ignis_rex');
    // Fly around the body's centre, not the feet: the model hangs below a pivot group.
    dInst.root.scale.multiplyScalar(0.62);
    dInst.root.position.y = -4.3;
    const lean = new THREE.Group();
    lean.rotation.x = DRAGON_TILT;
    lean.add(dInst.root);
    this.dragonRig = BossRig.attach('boss_ignis_rex', dInst.root);
    if (this.dragonRig) this.dragonRig.onDownstroke = () => { if (this.cataclysmDragon?.visible) bus.emit('audio:sfx', { name: 'wing_thump' }); };
    this.cataclysmDragon = new THREE.Group();
    this.cataclysmDragon.add(lean);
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
      this.stage === 'OUTRO_SACRIFICE' || this.stage === 'OUTRO_JUDGMENT_READY' || this.stage === 'OUTRO_JUDGMENT' || this.stage === 'CLIMAX_TWIST' || this.stage === 'CHRONO_REBIRTH' || this.stage === 'ENDING_ORBIT';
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
    this.restoreParents();
    this.dragonAshed = false;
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

  /** Starts (or cleanly restarts) from Scene 1: Morning Wake-Up Cutscene (~8s) with ZERO 1-frame flash! */
  startAct0Morning(): void {
    this.cutscene.stop();
    this.vfx.clearAll();
    this.resetPrologueProps(false);
    this.stage = 'PROLOGUE_WAKE_CS';
    this.stageTimer = 0;
    this.motherFlowerSaid = false;
    this.comboProgress = 0;
    this.fatherAttackKind = 'NONE';
    this.timingCue.hide();
    if (this.doorBeaconRing) this.doorBeaconRing.visible = false;
    if (this.sparringTarget) this.sparringTarget.alive = false;

    // Hold solid black curtain for 250ms while pre-positioning hero & camera BEFORE fading in!
    this.wakeCurtainTimer = 1.05; // 0.25s solid hold + 0.80s smooth fade-in
    if (this.screenFadeEl) this.screenFadeEl.style.transition = 'none';
    this.setScreenFade(1.0, '#050408');

    this.villageCastGroup.visible = true;
    this.setWardrobeSlats(false);
    WorldMorphUniforms.uRebirthMorph.value = 0.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(0.0);

    // Pre-position hero cleanly on frame 0 (unarmed, orientation reset, zero weapon flash)
    this.player.flying = false;
    this.player.controlsLocked = true;
    this.player.position.copy(this.house.bedStandPos);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = Math.PI * 0.85;
    this.player.cutscenePose = 'lying';
    this.player.cutscenePoseProgress = 0;
    this.player.cutsceneWalkSpeed = 0;
    this.setIndoors(true);
    this.player.setWeaponVisible(false);
    this.player.hp = this.player.maxHp;
    this.player.stamina = this.player.maxStamina;
    this.wisps.setVisible(false);
    this.onHudVisibleChange?.(false);
    this.onShowCredits?.(false);

    // Snap camera directly to Scene 1 keyframe 0 (skip lerp so ZERO 1-frame sweep from Title Orbit!)
    const k0 = this.timelines.scene1Wake.cameraKeys[0];
    if (k0) {
      _csCamPos.set(k0.pos[0], k0.pos[1], k0.pos[2]);
      _csCamLook.set(k0.lookAt[0], k0.lookAt[1], k0.lookAt[2]);
      this.camera.setCutscenePose(_csCamPos, _csCamLook, true, k0.fov, k0.roll ?? 0);
    }

    bus.emit('story:objective', { text: '' });
    bus.emit('story:act0Marker', { visible: false });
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

    // Show golden doorway waypoint + floor beacon inside house pointing outside to Father
    if (this.doorBeaconRing) {
      this.doorBeaconRing.visible = true;
      this.doorBeaconRing.position.set(this.house.doorInsidePos.x, this.house.doorInsidePos.y + 0.08, this.house.doorInsidePos.z);
    }
    this._markerPos.set(this.house.doorInsidePos.x, this.house.doorInsidePos.y + 1.5, this.house.doorInsidePos.z);
    bus.emit('story:act0Marker', {
      visible: true,
      kind: 'WAYPOINT',
      worldPos: this._markerPos,
      label: 'Go Outside',
      objective: 'Objective: Walk outside to Father, then press [E] to talk',
    });
    bus.emit('story:objective', { text: 'Go outside, then press [E] to talk to Father' });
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
    const yardZ = this.house.doorOutsidePos.z - 5.6;
    this.player.position.set(
      this.house.doorOutsidePos.x,
      this.terrain.getTerrainHeight(this.house.doorOutsidePos.x, yardZ),
      yardZ,
    );
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = Math.PI;
    this.player.controlsLocked = false;
    this.camera.yaw = Math.PI;
    this.camera.pitch = 0.24;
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
    this.timingCue.hide();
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
    this.dragonAshed = false;
    this.outroDragonRig?.reset();
    this.hideOutroFx();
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
    this.timingCue.hide();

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

  /** Post-Boss 2 Wing Awakening at the Zone 2/3 Shattered Chasm Cliff: unlocks Seraphic Flight BEFORE Zone 3! */
  triggerWingAwakeningCutscene(): void {
    this.stage = 'WING_AWAKENING_CS';
    this.stageTimer = 0;
    this.player.controlsLocked = true;
    this.player.unlockedFlight = true;
    this.player.hideWings = false;
    bus.emit('story:letterbox', { active: true });
    bus.emit('story:subtitle', {
      speaker: 'Parents’ Spirit Flame',
      text: 'When the road breaks beneath you, look to the skies—we will lift you across.',
      duration: 4.5,
      color: '#ffe09e',
    });
    bus.emit('audio:voice', { ids: ['vo_father_wings'], interrupt: true });
    bus.emit('audio:music', { state: 'ASCENSION_REBIRTH' });
    bus.emit('audio:sfx', { name: 'wing_unfold' });
    bus.emit('camera:trauma', { amount: 0.45 });
  }

  /** Main hands over the live Ignis Rex root + rig so the Outro can puppet its death. */
  setOutroDragon(root: THREE.Object3D, rig: BossRig | null): void {
    this.outroDragonRoot = root;
    this.outroDragonRig = rig;
  }

  private ensureOutroFx(): void {
    if (this.apocBeam) return;
    const noise = this.vfx.vfxTex.texNoiseErode;
    this.apocBeam = new PlasmaBeam(this.scene, noise, APOCALYPSE_PALETTE, 1.5);
    // Judgment: the hero's skyward spell-stream, then the colossal pillar from the celestial rift
    this.judgBeam = new PlasmaBeam(this.scene, noise, JUDGMENT_PALETTE, 0.9);
    // The pillar borrows the stream's light, keeping the scene's light count low and constant
    this.skyBeam = new PlasmaBeam(this.scene, noise, JUDGMENT_PALETTE, 3.6, false);
    this.dome = new BarrierDome(this.scene, noise);
    const geo = new THREE.PlaneGeometry(1, 1);
    const specs = [[20, 0xffd56b, 0.5], [36, 0x7ae8ff, -0.32], [55, 0xfff0b8, 0.2]] as const;
    for (let k = 0; k < 2; k++) {
      for (const [size, hex, spin] of specs) {
        const mat = createSacredRuneMaterial(hex, this.vfx.vfxTex.texMagicRuneCircle);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.visible = false;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        this.judgRings.push({ mesh, mat, spin: k ? -spin : spin, size });
      }
    }
  }

  private hideOutroFx(): void {
    for (const b of [this.apocBeam, this.judgBeam, this.skyBeam]) b?.update(0, 0);
    this.dome?.update(0, this.shieldPos, 1, 0, 0);
    for (const r of this.judgRings) r.mesh.visible = false;
  }

  /**
   * OUTRO Beat 1 — Ignis Rex hits 0 HP (or F9). Letterbox on; 3.5s dying agony + desperation inhale,
   * then Beat 2 (Apocalypse Beam) and Beat 3 (parents' sacrifice) on the OUTRO_SACRIFICE timeline.
   */
  triggerParentsSacrificeClimax(ignisPos: THREE.Vector3): void {
    this.cutscene.stop();
    this.stage = 'OUTRO_SACRIFICE';
    this.stageTimer = 0;
    this.rebirthHoldProgress = 0;
    this.dragonAshed = false;
    this.outroDragonRig?.reset();
    this.creditsShown = false;
    this.judgmentPressed = false;
    this.player.controlsLocked = true;
    this.player.flying = false;
    this.player.hideWings = false;
    this.player.cutsceneWingFlare = 0;
    // The boss is beaten: the sword is sheathed for the rest of the Outro (Judgment pours from the hands)
    this.player.setWeaponVisible(false);
    this.setIndoors(false);
    this.player.unlockedTimeReverse = true;
    this.villageCastGroup.visible = false;
    this.onHudVisibleChange?.(false);
    this.ensureOutroFx();
    this.hideOutroFx();
    if (this.rebirthBeamMesh) this.rebirthBeamMesh.visible = false;
    if (this.beamCore) this.beamCore.visible = false;

    const arena = ZONES[4].arenaCenter!;
    this.dragonBase.copy(ignisPos);
    this.heroKnockFrom.set(arena.x, arena.y, arena.z + 12);
    this.player.position.copy(this.heroKnockFrom);
    this.player.yaw = Math.PI;
    this.player.cutscenePose = 'falling';
    this.player.cutscenePoseProgress = 0;
    this.beamFrom.set(ignisPos.x, ignisPos.y + 6.0, ignisPos.z + 4.2);
    this.shieldPos.set(arena.x, arena.y, arena.z + 14);
    this.impactPt.set(this.shieldPos.x, this.shieldPos.y + 2.4, this.shieldPos.z - 3.6);

    this.ensureEclipseSpectacle(arena);
    if (this.eclipseGroup) this.eclipseGroup.visible = false;
    if (this.relicGroup) this.relicGroup.visible = false;

    // Parents' spirits: the real rigged Mother & Father in a rim-lit spirit shader, hidden until Beat 3
    this.attachParentsToScene();
    this.fatherAnim?.setWeaponVisible(false);
    for (const [npc, hex] of [[this.fatherAnim, 0xffd76a], [this.motherAnim, 0x7ae8ff]] as const) {
      if (!npc) continue;
      npc.setSpirit(true, hex);
      npc.setSpiritOpacity(0);
      npc.setSpiritFx(0, 0, 0);
      npc.root.visible = false;
      npc.root.rotation.y = Math.PI;
      npc.hugBlend = 0;
      npc.setGesture('idle');
    }
    this.fatherAnim?.root.position.set(this.shieldPos.x - 0.35, this.shieldPos.y, this.shieldPos.z - 0.5);
    this.motherAnim?.root.position.set(this.shieldPos.x + 0.75, this.shieldPos.y, this.shieldPos.z + 0.2);
    if (this.fatherAnim) this.fatherAnim.shieldBlend = 1;
    if (this.motherAnim) this.motherAnim.shieldBlend = 0.8;

    bus.emit('story:prompt', { visible: false });
    bus.emit('story:letterbox', { active: true });
    bus.emit('audio:music', { state: 'ASCENSION_REBIRTH', track: 'm11' });
    bus.emit('audio:sfx', { name: 'boss_roar', pitch: 1.25 });
    bus.emit('camera:trauma', { amount: 0.8 });
  }

  /** Mother & Father leave the (hidden) prologue cast group so the Outro can stage them anywhere. */
  private attachParentsToScene(): void {
    for (const npc of [this.motherAnim, this.fatherAnim]) {
      if (npc && npc.root.parent !== this.scene) this.scene.add(npc.root);
    }
  }

  /** Undo every Outro change on the parents (title / free roam / journey). */
  private restoreParents(): void {
    const pairs = [[this.motherAnim, this.motherYardPos, 0.4], [this.fatherAnim, this.fatherYardPos, -0.35]] as const;
    for (const [npc, yard, yaw] of pairs) {
      if (!npc) continue;
      npc.setSpirit(false);
      npc.setWeaponVisible(true);
      npc.hugBlend = npc.shieldBlend = npc.shieldStrain = 0;
      npc.root.visible = true;
      npc.setGesture('idle');
      if (npc.root.parent !== this.villageCastGroup) {
        this.villageCastGroup.add(npc.root);
        npc.root.position.copy(yard);
        npc.root.rotation.y = yaw;
      }
    }
    this.player.cutsceneHug = 0;
    this.player.hideWings = false;
    this.player.cutsceneWingFlare = 0;
    this.player.peacefulUnarmed = false;
    this.player.cutsceneSkyCast = 0;
    this.hideOutroFx();
    bus.emit('story:holdProgress', { visible: false, progress: 0 });
    for (const b of this.butterflies) b.visible = false;
    this.endingDressing?.setVisible(false);
    if (this.rewindFx) this.rewindFx.group.visible = false;
    if (this.relicGroup) this.relicGroup.visible = false;
    if (this.rebirthBeamMesh) this.rebirthBeamMesh.visible = false;
    if (this.beamCore) this.beamCore.visible = false;
  }

  /** Beat 5 prop: carved stone reliquary altar + open ornate chest + THE CHRONOS SIGNET. */
  private ensureRelic(): void {
    if (this.relicGroup) return;
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0x4a4550, roughness: 0.85, flatShading: true });
    const gold = new THREE.MeshStandardMaterial({ color: 0xc9a046, metalness: 0.9, roughness: 0.3, emissive: 0x3a2400, emissiveIntensity: 0.6 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.7 });
    const altar = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.7, 0.9, 8), stone);
    altar.position.y = 0.45;
    const step = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.4, 0.25, 8), stone);
    step.position.y = 0.12;
    const chest = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.75, 0.95), wood);
    chest.position.y = 1.28;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.12, 1.01), gold);
    trim.position.y = 1.62;
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 1.5, 12, 1, false, 0, Math.PI), wood);
    lid.rotation.set(-0.9, 0, Math.PI / 2);
    lid.position.set(0, 1.66, -0.2);
    // THE CHRONOS SIGNET: faceted obsidian shell + liquid cyan-gold heart + 3 gimbal astrolabe rings
    const signet = new THREE.Group();
    signet.position.copy(this.relicStoneHome);
    const obsidian = new THREE.MeshStandardMaterial({
      color: 0x14101c, metalness: 0.85, roughness: 0.18, flatShading: true, emissive: 0x0a3040, emissiveIntensity: 0.8,
      transparent: true, opacity: 0.82,
    });
    this.relicStone = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 0), obsidian);
    this.relicStone.scale.set(1, 1.45, 1);
    this.relicCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 1), new THREE.MeshBasicMaterial({
      color: 0x9ff4ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    signet.add(this.relicStone, this.relicCore);
    const ringGold = new THREE.MeshStandardMaterial({ color: 0xe0b860, metalness: 1, roughness: 0.25, emissive: 0xffc860, emissiveIntensity: 0.5 });
    for (let i = 0; i < 3; i++) {
      const pivot = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55 + i * 0.17, 0.018, 6, 72), ringGold);
      // rune inlay: thin glowing band riding on the gold ring
      const inlay = new THREE.Mesh(new THREE.TorusGeometry(0.55 + i * 0.17, 0.008, 4, 72), new THREE.MeshBasicMaterial({
        color: i === 1 ? 0x6be8ff : 0xfff0b8, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      inlay.scale.setScalar(1.02);
      pivot.add(ring, inlay);
      pivot.rotation.set(i * 0.9, i * 0.6, 0);
      this.relicGimbals.push(pivot);
      signet.add(pivot);
    }
    g.add(step, altar, chest, trim, lid, signet);
    this.relicStone.userData.signet = signet;
    this.relicBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.8, 60, 20, 1, true), createSacredRuneMaterial(0x8fe8ff));
    (this.relicBeacon.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.3;
    this.relicBeacon.position.y = 31;
    g.add(this.relicBeacon);
    g.visible = false;
    this.scene.add(g);
    this.relicGroup = g;
  }

  private animateRelic(dt: number, energy: number, reach = 0): void {
    if (!this.relicGroup?.visible || !this.relicStone) return;
    const t = this.elapsed;
    const signet = this.relicStone.userData.signet as THREE.Group;
    // Rise toward the hero's hand once they are close
    _vfxPos.copy(this.player.position);
    _vfxPos.x += Math.sin(this.player.yaw) * 0.75;
    _vfxPos.z += Math.cos(this.player.yaw) * 0.75;
    _vfxPos.y += 1.35;
    this.relicGroup.worldToLocal(_vfxPos);
    _vfxPos.lerp(this.relicStoneHome, 1 - reach);
    signet.position.lerp(_vfxPos, Math.min(1, dt * 3));
    this.relicStone.rotation.y += dt * (0.6 + energy * 5);
    this.relicCore!.scale.setScalar(1 + 0.15 * Math.sin(t * 4) + energy * 0.8);
    (this.relicCore!.material as THREE.MeshBasicMaterial).color.setHex(Math.sin(t * 2.2) > 0 ? 0x9ff4ff : 0xffe08a);
    for (let i = 0; i < this.relicGimbals.length; i++) {
      const r = this.relicGimbals[i];
      const sp = (0.7 + i * 0.45) * (1 + energy * 5) * (i % 2 ? -1 : 1);
      r.rotation.x += dt * sp;
      r.rotation.y += dt * sp * 0.6;
      r.scale.setScalar(1 + energy * (1.2 + i * 0.8));
    }
    if (this.relicBeacon) {
      const m = this.relicBeacon.material as THREE.ShaderMaterial;
      m.uniforms.uTime.value = t;
      m.uniforms.uOpacity.value = 0.25 + 0.1 * Math.sin(t * 2.4) + energy * 0.4;
    }
    if (Math.random() < dt * 20) {
      signet.getWorldPosition(_vfxPos);
      this.vfx.fx.trail(_vfxPos, Math.random() < 0.5 ? 'ARC' : 'HOLY', 0.05, { rate: 60, size: 0.12, life: 1.2, jitter: 0.9, smoke: false });
    }
  }

  /** Beat 5: control returns; a serene chime and a sunbeam reveal the Chronos Signet past the throne. */
  private enterOutroRelic(): void {
    this.stage = 'OUTRO_RELIC';
    this.stageTimer = 0;
    const arena = ZONES[4].arenaCenter!;
    this.ensureRelic();
    this.relicPos.set(arena.x, arena.y, arena.z - 26);
    this.relicPos.y = this.terrain.getTerrainHeight(this.relicPos.x, this.relicPos.z, arena.y + 3);
    this.relicGroup!.position.copy(this.relicPos);
    this.relicGroup!.visible = true;
    (this.relicStone!.userData.signet as THREE.Group).position.copy(this.relicStoneHome);
    this.hideOutroFx();
    this.wisps.setVisible(false);
    this.player.cutscenePose = 'none';
    this.player.flying = false;
    this.player.cutsceneWingFlare = 0;
    this.player.setPeacefulUnarmed(true); // calm unarmed walk to the relic, no combat inputs
    this.player.resetOrientation(this.player.yaw);
    this.player.controlsLocked = false;
    this.camera.setGameplayMode(this.player.position);
    this.onHudVisibleChange?.(true);
    bus.emit('story:letterbox', { active: false });
    bus.emit('story:objective', { text: 'A chime beyond the shattered throne — find THE CHRONOS SIGNET (ศิลาห้วงเวลา)' });
    bus.emit('story:subtitle', { text: 'A relic untouched by ash... the echo of every dawn before the fire.', duration: 5, color: '#bff4ff' });
    _vfxPos.copy(this.relicPos);
    this.vfx.spawnFlamePillar(_vfxPos, 0x8fe8ff, 2.2, 40, 1.6);
    bus.emit('audio:sfx', { name: 'telegraph_cyan', pitch: 0.7 });
    // Grieving walk to the relic: the sorrowful "Ashes of Home" theme (loops until the rewind/ending music).
    bus.emit('audio:music', { state: 'ASCENSION_REBIRTH', track: 'm03' });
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
    const arena = this.relicPos;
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
    bus.emit('vfx:impactFrame', { blackoutMs: 0, invertMs: 0, bloomBoost: 2.6 });
    bus.emit('story:prompt', { visible: false });
    bus.emit('story:subtitle', DIALOGUE.rebirthComplete);
  }

  /** Beat 5: sunlit restored Village of Home; hero glides down on Seraphic Wings to the gate. */
  private enterEndingOrbit(): void {
    this.stage = 'ENDING_ORBIT';
    this.stageTimer = 0;
    this.endingOrbitAngle = 0;
    this.creditsShown = false;
    if (this.eclipseGroup) this.eclipseGroup.visible = false;
    if (this.relicGroup) this.relicGroup.visible = false;
    if (this.rewindFx) this.rewindFx.group.visible = false;
    this.wisps.exitClimaxShield();
    this.wisps.setVisible(false);
    this.house.setRuined(false);
    this.house.setInteriorMode(false);
    WorldMorphUniforms.uRebirthMorph.value = 0.0;
    WorldMorphUniforms.uRebirthRadius.value = -10.0;
    this.onStoryMorphTarget?.(0.0);
    this.onHudVisibleChange?.(false);
    this.player.controlsLocked = true;
    this.player.unlockedFlight = true;
    this.player.setWeaponVisible(false); // Unarmed peaceful descent & Family Hug!
    this.player.cutscenePose = 'none';
    this.player.cutsceneHug = 0;

    // Parents wait in front of the restored home; hero lands at the village gate and walks to them.
    const cz = 136;
    this.hugCenter.set(0, this.terrain.getTerrainHeight(0, cz), cz);
    // Tight, warm 3-way embrace coordinates so all three arms wrap snugly around each other
    this.motherHug.set(-0.34, 0, cz + 0.42);
    this.fatherHug.set(0.36, 0, cz + 0.44);
    this.attachParentsToScene();
    this.fatherAnim?.setWeaponVisible(false);
    for (const [npc, hug, startDx] of [[this.motherAnim, this.motherHug, -1.05], [this.fatherAnim, this.fatherHug, 1.1]] as const) {
      if (!npc) continue;
      npc.setSpirit(false);
      npc.shieldBlend = npc.shieldStrain = npc.hugBlend = 0;
      npc.root.visible = true;
      hug.y = this.terrain.getTerrainHeight(hug.x, hug.z);
      npc.root.position.set(startDx, this.terrain.getTerrainHeight(startDx, cz + 3.2), cz + 3.2);
      npc.root.rotation.y = Math.PI;
      npc.setGesture('idle');
    }
    const gz = cz - 11;
    this.heroHomeStart.set(0, this.terrain.getTerrainHeight(0, gz), gz);
    this.player.position.copy(this.heroHomeStart);
    this.player.position.y += 4.0;
    this.player.resetOrientation(0);
    this.player.flying = true; // wings spread + beat during the descent
    this.player.cutsceneWalkSpeed = 0;
    this.ensureButterflies();
    if (!this.endingDressing) this.endingDressing = new EndingDressing(this.scene, (x, z) => this.terrain.getTerrainHeight(x, z), this.hugCenter);
    this.endingDressing.setVisible(true);

    for (const f of this.endingFeathers) this.scene.remove(f);
    this.endingFeathers.length = 0;

    bus.emit('story:letterbox', { active: true });
    bus.emit('audio:music', { state: 'PEACEFUL', track: 'm12' });
    bus.emit('audio:voice', { ids: ['vo_mother_home'] });
    this.onSaveProgress?.();
  }

  private ensureButterflies(): void {
    if (!this.butterflies.length) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff';
      for (const sx of [-1, 1]) {
        g.beginPath(); g.ellipse(32 + sx * 13, 24, 12, 15, sx * 0.5, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.ellipse(32 + sx * 10, 44, 8, 10, -sx * 0.4, 0, Math.PI * 2); g.fill();
      }
      g.fillRect(30, 14, 4, 38);
      const tex = new THREE.CanvasTexture(c);
      const geo = new THREE.PlaneGeometry(0.22, 0.22);
      const colors = [0xffd56b, 0x8fe8ff, 0xffffff, 0xffb26b, 0xb8f0ff, 0xfff0a8];
      for (let i = 0; i < 6; i++) {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: colors[i], map: tex, alphaTest: 0.5, side: THREE.DoubleSide }));
        m.userData.seed = i * 1.7;
        this.scene.add(m);
        this.butterflies.push(m);
      }
    }
    for (const b of this.butterflies) b.visible = true;
  }

  private animateButterflies(): void {
    const t = this.elapsed;
    for (const b of this.butterflies) {
      if (!b.visible) continue;
      const sd = b.userData.seed as number;
      b.position.set(
        this.hugCenter.x + Math.sin(t * 0.5 + sd) * (2.2 + sd * 0.3),
        this.hugCenter.y + 1.4 + Math.sin(t * 1.3 + sd * 2) * 0.6 + sd * 0.12,
        this.hugCenter.z - 2 + Math.cos(t * 0.42 + sd) * 2.6,
      );
      b.rotation.set(0, t * 0.5 + sd, 0);
      b.scale.x = 0.25 + 0.75 * Math.abs(Math.sin(t * 16 + sd));
    }
  }

  private spawnEndingFeathers(): void {
    const fShape = new THREE.Shape();
    fShape.moveTo(0, 0);
    fShape.bezierCurveTo(0.18, 0.3, 0.14, 1.0, 0, 1.5);
    fShape.bezierCurveTo(-0.14, 1.0, -0.18, 0.3, 0, 0);
    const fGeo = new THREE.ShapeGeometry(fShape, 6);
    fGeo.scale(0.4, 0.4, 0.4);
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(fGeo, new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xffd56b : 0x6ce8ff, transparent: true, opacity: 0.92, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      mesh.position.set(this.hugCenter.x + (i ? 0.3 : -0.3), this.hugCenter.y + 2.0, this.hugCenter.z + 0.3);
      this.scene.add(mesh);
      this.endingFeathers.push(mesh);
    }
  }

  enterFreeRoam(): void {
    this.stage = 'FREE_ROAM';
    this.restoreParents();
    for (const f of this.endingFeathers) this.scene.remove(f);
    this.endingFeathers.length = 0;
    this.onShowCredits?.(false);
    this.player.controlsLocked = false;
    this.player.unlockedIce = true;
    this.player.unlockedCleave = true;
    this.player.unlockedPhoenix = true;
    this.player.unlockedFlight = true;
    this.player.unlockedTimeReverse = true;
    this.player.hideWings = false;
    this.player.equipWeapon(3);
    this.player.setWeaponVisible(true);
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
      // Father only carries the club for yard training, never indoors at supper.
      this.fatherAnim?.setWeaponVisible(this.stage === 'PROLOGUE_YARD_TALK' || this.stage.startsWith('PROLOGUE_TRAIN'));
      if (this.stage === 'PROLOGUE_DRAGON_CS') {
        // Scripted: their place, heading and gestures come from PARENT_PATHS
        this.poseParents(this.cutscene.time);
        this.motherAnim?.update(dt);
        this.fatherAnim?.update(dt);
      } else {
        const hero = this.player.position;
        for (const npc of [this.motherAnim, this.fatherAnim]) if (npc) npc.sitBlend = npc.eatBlend = 0;
        this.motherAnim?.setGreeting(hero.distanceTo(this.motherAnim.root.position) < 4);
        this.fatherAnim?.setGreeting(hero.distanceTo(this.fatherAnim.root.position) < 4);
        this.motherAnim?.update(dt, hero);
        this.fatherAnim?.update(dt, hero);
      }
      this.dummy.update(dt);
    }

    // Smooth 250ms black curtain hold -> 0.80s fade-in on Act 0 wake-up (ZERO 1-frame flash!)
    if (this.wakeCurtainTimer > 0) {
      this.wakeCurtainTimer = Math.max(0, this.wakeCurtainTimer - unscaledDt);
      if (this.wakeCurtainTimer > 0.8) {
        this.setScreenFade(1.0, '#050408');
      } else {
        this.setScreenFade(this.wakeCurtainTimer / 0.8, '#050408');
      }
    }

    // Pulse golden doorway threshold ring when active during Act 0; auto-hide outside Act 0!
    const isAct0Interactive =
      this.stage === 'PROLOGUE_HOUSE_FREE' ||
      this.stage === 'PROLOGUE_YARD_TALK' ||
      this.stage === 'PROLOGUE_TRAIN_COMBO' ||
      this.stage === 'PROLOGUE_TRAIN_DODGE' ||
      this.stage === 'PROLOGUE_TRAIN_PARRY' ||
      this.stage === 'PROLOGUE_RETURN_HOME';
    if (!isAct0Interactive) {
      if (this.doorBeaconRing?.visible) this.doorBeaconRing.visible = false;
      bus.emit('story:act0Marker', { visible: false });
    } else if (this.doorBeaconRing?.visible) {
      const s = 1.0 + Math.sin(this.elapsed * 4.2) * 0.12;
      this.doorBeaconRing.scale.setScalar(s);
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
            this.stageTimer = 0;
            this.player.controlsLocked = false;
            // Make the next step unmistakable: Father calls the hero over and waves
            bus.emit('story:subtitle', { speaker: 'Father', text: 'Over here, son! Come — press [E] when you reach me.', duration: 4.5, color: '#ffe29a' });
            bus.emit('story:objective', { text: 'Walk to Father (gold marker) and press [E] to talk' });
            this.fatherAnim?.setGesture('wave');
          }
        }
        break;
      }

      case 'PROLOGUE_YARD_TALK': {
        if (this.doorBeaconRing) this.doorBeaconRing.visible = false;
        this._markerPos.set(this.fatherYardPos.x, this.fatherYardPos.y + 2.35, this.fatherYardPos.z);
        bus.emit('story:act0Marker', {
          visible: true,
          kind: 'NPC',
          worldPos: this._markerPos,
          label: 'Father',
          objective: 'Objective: Speak with Father [E]',
        });
        const dFather = this.player.position.distanceTo(this.fatherYardPos);
        const dMother = this.player.position.distanceTo(this.motherYardPos);
        if (dFather < 6.0) {
          bus.emit('story:prompt', { visible: true, key: 'E', text: 'Talk to Father — Start Training', highlight: true });
        } else if (dMother < 4.2) {
          bus.emit('story:prompt', { visible: true, key: 'E', text: 'Talk to Mother' });
        } else {
          bus.emit('story:prompt', { visible: false });
        }
        if (this.stageTimer > 4.5 && this.stageTimer - dt <= 4.5) this.fatherAnim?.setGesture('idle');
        break;
      }

      case 'PROLOGUE_TRAIN_COMBO':
      case 'PROLOGUE_TRAIN_DODGE':
      case 'PROLOGUE_TRAIN_PARRY': {
        if (this.doorBeaconRing) this.doorBeaconRing.visible = false;
        bus.emit('story:act0Marker', {
          visible: true,
          objective: 'Training: Practice Combo [Left-Click] / Dodge [Shift] / Parry [Right-Click]',
        });
        if (this.stage !== 'PROLOGUE_TRAIN_COMBO') {
          this.updateFatherTrainingSwing(dt);
        }
        break;
      }

      case 'PROLOGUE_RETURN_HOME': {
        if (this.doorBeaconRing) {
          this.doorBeaconRing.visible = true;
          this.doorBeaconRing.position.set(this.house.doorOutsidePos.x, this.house.doorOutsidePos.y + 0.12, this.house.doorOutsidePos.z);
        }
        this._markerPos.set(this.house.doorOutsidePos.x, this.house.doorOutsidePos.y + 1.65, this.house.doorOutsidePos.z);
        bus.emit('story:act0Marker', {
          visible: true,
          kind: 'WAYPOINT',
          worldPos: this._markerPos,
          label: 'Enter House',
          objective: 'Objective: Go back inside the house',
        });
        const dDoor = this.player.position.distanceTo(this.house.doorOutsidePos);
        if (dDoor < 1.85) {
          if (this.doorBeaconRing) this.doorBeaconRing.visible = false;
          bus.emit('story:act0Marker', { visible: false });
          this.startDoorTransition('IN_TO_DRAGON');
        } else if (dDoor < 4.2) {
          bus.emit('story:prompt', { visible: true, key: 'E', text: 'Enter House', highlight: true });
        } else {
          bus.emit('story:prompt', { visible: false });
        }
        break;
      }

      case 'WING_AWAKENING_CS': {
        const p = this.player.position;
        const t = this.stageTimer;
        // Frame the broken chasm & distant Zone 3 volcanic spire -> orbit hero's unfolding Seraphic Wings!
        if (t < 1.6) {
          const k = THREE.MathUtils.smoothstep(t, 0, 1.6);
          _csCamPos.set(p.x - 5.2 + k * 1.4, p.y + 3.2 - k * 0.4, p.z + 3.6);
          _csCamLook.set(THREE.MathUtils.lerp(45, p.x + 8, k), THREE.MathUtils.lerp(30, p.y + 1.8, k), THREE.MathUtils.lerp(-105, p.z, k));
        } else {
          const ang = (t - 1.6) * 0.95 - 0.8;
          _csCamPos.set(p.x + Math.cos(ang) * 5.2, p.y + 2.4 + (t - 1.6) * 0.35, p.z + Math.sin(ang) * 5.2);
          _csCamLook.set(p.x, p.y + 1.5, p.z);
        }
        this.camera.setCutscenePose(_csCamPos, _csCamLook);
        if (this.stageTimer > 4.6) {
          this.stage = 'JOURNEY';
          this.player.controlsLocked = false;
          this.camera.setGameplayMode(this.player.position);
          bus.emit('story:letterbox', { active: false });
          bus.emit('story:prompt', { visible: true, key: 'F / SPACE', text: 'PRESS [F] TO FLY & [SPACE] TO AERIAL DASH', highlight: true });
          setTimeout(() => bus.emit('story:prompt', { visible: false }), 5500);
          bus.emit('story:objective', { text: 'Soar across the Shattered Chasm to Sky-Shattered Spire ([F] Fly)' });
          this.wisps.setObjective(ZONES[3].shrinePos);
          this.onSaveProgress?.();
        }
        break;
      }

      case 'OUTRO_SACRIFICE': {
        this.updateOutroSacrifice(unscaledDt);
        break;
      }

      case 'OUTRO_JUDGMENT_READY': {
        this.updateJudgmentReady(unscaledDt);
        break;
      }

      case 'OUTRO_JUDGMENT': {
        this.updateJudgment(unscaledDt);
        break;
      }

      case 'OUTRO_RELIC': {
        const d = Math.hypot(this.player.position.x - this.relicPos.x, this.player.position.z - this.relicPos.z);
        const near = d < 4.5;
        this.animateRelic(unscaledDt, 0, near ? 1 : 0);
        if (near) {
          bus.emit('story:prompt', { visible: true, key: 'HOLD T', text: 'TO REWIND THE WORLD', highlight: true });
          bus.emit('story:holdProgress', { visible: true, progress: 0, key: 'T', label: 'HOLD [T] TO REWIND THE WORLD' });
          if (holdingTimeReverse) {
            // Beat 6 begins: hero locked facing the Signet, clockwork sky opens overhead
            this.stage = 'CLIMAX_TWIST';
            this.stageTimer = 0;
            this.holdTickTimer = 0;
            this.player.controlsLocked = true;
            this.player.yaw = Math.atan2(this.relicPos.x - this.player.position.x, this.relicPos.z - this.player.position.z);
            this.onHudVisibleChange?.(false);
            this.ensureClockHands();
            if (this.eclipseGroup) {
              this.eclipseGroup.position.copy(this.relicPos);
              this.eclipseGroup.visible = true;
            }
            WorldMorphUniforms.uRebirthOrigin.value.copy(this.relicPos);
            bus.emit('story:letterbox', { active: true });
            bus.emit('audio:voice', { ids: ['vo_father_rewind'], interrupt: true });
          }
        } else if (this.stageTimer % 1 < unscaledDt) {
          bus.emit('story:prompt', { visible: false });
          bus.emit('story:holdProgress', { visible: false, progress: 0 });
        }
        break;
      }

      case 'CLIMAX_TWIST': {
        // Beat 6: HOLD [T] for 3.5s (releasing pauses, never resets)
        const k = this.rebirthHoldProgress;
        this.animateClockworkSky(unscaledDt, k, holdingTimeReverse);
        this.animateRelic(unscaledDt, k, 1);
        this.updateRewindSpectacle(unscaledDt, k, holdingTimeReverse, 1);
        if (holdingTimeReverse) {
          this.rebirthHoldProgress = Math.min(1, k + unscaledDt / 3.5);
          this.holdTickTimer -= unscaledDt;
          if (this.holdTickTimer <= 0) {
            this.holdTickTimer = 0.5 - 0.38 * k; // accelerating reverse-clock ticks
            bus.emit('audio:sfx', { name: 'time_reverse_tick', pitch: 0.8 + k * 1.1 });
          }
          _vfxPos.set(this.relicPos.x, this.relicPos.y + 2.75, this.relicPos.z);
          this.vfx.fx.converge(_vfxPos, k > 0.5 ? 'ARC' : 'HOLY', unscaledDt, 3 + k * 5, 0.5);
        }
        // 450m golden-blue Rebirth Wave + uRebirthMorph 1 -> 0 track the hold
        this.rebirthWaveRadius = this.rebirthHoldProgress * 460;
        WorldMorphUniforms.uRebirthRadius.value = this.rebirthWaveRadius;
        this.onStoryMorphTarget?.(1 - this.rebirthHoldProgress);
        bus.emit('world:rebirthWave', { origin: WorldMorphUniforms.uRebirthOrigin.value, radius: this.rebirthWaveRadius });
        bus.emit('story:holdProgress', { visible: true, progress: this.rebirthHoldProgress, label: 'REWINDING THE WORLD' });
        if (this.rebirthHoldProgress >= 1) {
          bus.emit('story:holdProgress', { visible: false, progress: 1 });
          this.beginChronoRebirth();
        }
        break;
      }

      case 'CHRONO_REBIRTH': {
        // Blinding white-gold sunrise flash, then Beat 7
        this.animateClockworkSky(unscaledDt, 1, true);
        this.updateRewindSpectacle(unscaledDt, 1, true, 1 - THREE.MathUtils.smoothstep(this.stageTimer, 0.2, 1.3));
        this.onStoryMorphTarget?.(0);
        if (this.stageTimer > 1.4) this.enterEndingOrbit();
        break;
      }

      case 'ENDING_ORBIT': {
        this.updateOutroHome(unscaledDt);
        break;
      }

      default:
        break;
    }
  }

  /** Beats 1–3 timeline: dying agony & inhale, Apocalypse Beam, parents' sacrifice & gift of light. */
  private updateOutroSacrifice(dt: number): void {
    const t = this.stageTimer;
    const at = (x: number) => t >= x && t - dt < x;
    const p = this.player;
    const { smoothstep } = THREE.MathUtils;
    // Dialogue-paced: the shield only bursts after both recorded lines (Mother 5.75s + Father 9.04s from 3.9s) finish
    const B = 19.0;

    // Hero: knocked back, down, struggles up behind the parents
    p.position.copy(this.heroKnockFrom);
    p.position.z += smoothstep(t, 0, 0.55) * 6;
    p.position.y = this.terrain.getTerrainHeight(p.position.x, p.position.z, p.position.y + 2);
    p.yaw = Math.PI;
    if (t < 0.8) { p.cutscenePose = 'falling'; p.cutscenePoseProgress = t / 0.8; }
    else if (t < 4.6) { p.cutscenePose = 'fallen'; p.cutscenePoseProgress = 1; }
    else if (t < 6.0) { p.cutscenePose = 'getting_up'; p.cutscenePoseProgress = (t - 4.6) / 1.4; }
    else p.cutscenePose = 'none';

    // ---- BEAT 1: dying agony + desperation inhale (0–3.5s) ----
    const d = this.outroDragonRoot;
    const drop = smoothstep(t, 0.6, 0.95);
    const inhale = smoothstep(t, 2.0, 3.3) * (1 - smoothstep(t, 3.45, 3.6));
    const overload = smoothstep(t, 1.8, 3.4) * (1 - smoothstep(t, B - 0.4, B + 0.6));
    const agony = Math.max(1 - smoothstep(t, 2.2, 3.0), 0.35);
    if (d) {
      const shake = (1 - drop) * 0.22 * Math.sin(t * 23) + agony * 0.05 * Math.sin(t * 37);
      d.position.set(this.dragonBase.x + shake * 2,
        this.dragonBase.y + 2.6 * (1 - drop) + Math.abs(Math.sin(t * 9)) * 0.3 * (1 - drop), this.dragonBase.z);
      d.rotation.set(drop * 0.16 - inhale * 0.22, Math.sin(t * 2.3) * 0.06 * agony, shake * 1.2 + drop * 0.08, 'YXZ');
    }
    this.outroDragonRig?.setOutro(agony, inhale, overload, 0);
    // The torrent pours from the jaws: track the live mouth tip every frame
    if (d && this.outroDragonRig) {
      d.updateMatrixWorld(true);
      if (this.outroDragonRig.mouthWorld(_vfxPos)) this.beamFrom.copy(_vfxPos);
    }
    if (at(0.95)) {
      _vfxPos.copy(this.dragonBase);
      this.vfx.fx.groundRing(_vfxPos, 'DARK', 11, { count: 90, size: 2.4, life: 1.1 });
      this.vfx.fx.groundRing(_vfxPos, 'FIRE', 8, { count: 50, size: 1.2, life: 0.7 });
      bus.emit('camera:trauma', { amount: 1.0 });
      bus.emit('audio:sfx', { name: 'hit_heavy', pitch: 0.4 });
    }
    if (at(2.0)) {
      bus.emit('audio:sfx', { name: 'apocalypse_charge' });
      bus.emit('audio:sfx', { name: 'boss_roar', pitch: 0.7 });
    }
    if (inhale > 0.01) {
      // Vortex of crimson embers + dark ash sucked into the jaws
      this.vfx.fx.converge(this.beamFrom, 'FIRE', dt, 7, 0.9);
      this.vfx.fx.converge(this.beamFrom, 'DARK', dt, 9, 1.4);
      if (Math.floor(t * 8) !== Math.floor((t - dt) * 8)) {
        bus.emit('camera:trauma', { amount: 0.18 + inhale * 0.25 });
        this.vfx.spawnSparks(this.beamFrom, 0xff2a3a, 10, 6, 0.8, 0.4, 0);
      }
    }

    // ---- BEAT 2: Apocalypse Devastation Beam (3.5s–10.3s) ----
    const beamOn = smoothstep(t, 3.5, 3.62) * (1 - smoothstep(t, B - 0.3, B + 0.4));
    const reach = smoothstep(t, 3.5, 3.85);
    if (this.apocBeam) {
      this.apocBeam.setEnds(this.beamFrom, this.impactPt);
      this.apocBeam.update(dt, beamOn, reach);
      if (beamOn > 0.05 && reach > 0.95) {
        // The clash: opposing crimson and golden-blue sparks splash across the dome
        this.vfx.fx.trail(this.impactPt, 'FIRE', dt, { rate: 320 * beamOn, size: 1.1, life: 0.45, jitter: 1.8, smoke: true });
        this.vfx.fx.trail(this.impactPt, 'HOLY', dt, { rate: 200 * beamOn, size: 0.7, life: 0.4, jitter: 2.4, smoke: false });
        this.vfx.fx.trail(this.impactPt, 'ARC', dt, { rate: 120 * beamOn, size: 0.5, life: 0.35, jitter: 2.6, smoke: false });
        if (Math.floor(t * 5) !== Math.floor((t - dt) * 5)) {
          const gold = Math.floor(t * 5) % 2 === 0;
          bus.emit('camera:trauma', { amount: 0.32 * beamOn });
          this.vfx.spawnSparks(this.impactPt, 0xff3a1e, 22, 16, 0.9, 0.5, 6);
          this.vfx.spawnSparks(this.impactPt, 0xffe28a, 22, 16, 0.9, 0.5, 6);
          // Alternating crimson / gold non-shadow flashes (pooled lights)
          this.vfx.flashSpellLight(this.impactPt, gold ? 0xffd56b : 0xff2a12, 22, 26, 0.18);
        }
        if (Math.floor(t * 1.6) !== Math.floor((t - dt) * 1.6)) {
          // Expanding scorch wave rolling out along the ground under the clash
          _csCamPos.set(this.impactPt.x, this.shieldPos.y + 0.2, this.impactPt.z);
          this.vfx.fx.groundRing(_csCamPos, 'FIRE', 9, { count: 60, size: 1.4, life: 0.8 });
          this.vfx.spawnRing(_csCamPos, 0xff6a2a, 1.5, 14, 0.7);
        }
      }
      if (beamOn > 0.05) this.vfx.fx.trail(this.beamFrom, 'DARK', dt, { rate: 60, size: 2.8, life: 1.2, jitter: 1.5, smoke: true });
    }
    if (at(3.5)) {
      bus.emit('audio:sfx', { name: 'apocalypse_beam' });
      bus.emit('vfx:impactFrame', { blackoutMs: 30, invertMs: 50, bloomBoost: 1.6 });
      bus.emit('camera:trauma', { amount: 1.0 });
    }

    // ---- BEAT 3: spirit flame -> Mother & Father -> barrier -> sacrifice -> gift (3.55s–12.2s) ----
    if (at(3.55)) {
      this.wisps.enterClimaxShield(this.shieldPos, this.beamFrom);
      _vfxPos.copy(this.shieldPos);
      this.vfx.spawnFlamePillar(_vfxPos, 0xffd56b, 1.6, 8, 0.9);
      this.vfx.spawnFlamePillar(_vfxPos, 0x7ae8ff, 1.2, 9, 1.0);
      bus.emit('audio:sfx', { name: 'parents_grace' });
    }
    if (at(3.8)) bus.emit('audio:sfx', { name: 'beam_clash' });
    const appear = smoothstep(t, 3.6, 4.1);
    const crack = smoothstep(t, 6.5, B - 0.3);
    const dissolve = smoothstep(t, B + 0.1, B + 1.7);
    const domeOn = appear * (1 - smoothstep(t, B, B + 0.4));
    // Final surge of golden-blue wind swirling round the parents before the barrier gives way
    if (t > B - 2.6 && t < B) {
      const surge = smoothstep(t, B - 2.6, B);
      this.vfx.fx.trail(this.shieldPos, 'HOLY', dt, { rate: 140 * surge, size: 0.7, life: 0.9, jitter: 4.5, smoke: false });
      this.vfx.fx.trail(this.shieldPos, 'ARC', dt, { rate: 90 * surge, size: 0.5, life: 0.8, jitter: 5, smoke: false });
    }
    this.dome?.update(dt, this.shieldPos, 4.3, domeOn, crack, this.impactPt);
    // Recorded VO (the voice queue shows its own subtitles): Mother, then Father, over the clash
    if (at(3.9)) bus.emit('audio:voice', { ids: ['vo_mother_shield', 'vo_father_shield'], interrupt: true });
    if (at(B)) {
      _vfxPos.set(this.shieldPos.x, this.shieldPos.y + 2, this.shieldPos.z);
      this.vfx.flashSpellLight(_vfxPos, 0xfff0c8, 40, 30, 1.0);
      bus.emit('audio:sfx', { name: 'ice_shatter' });
      bus.emit('camera:trauma', { amount: 0.6 });
      this.wisps.setVisible(false);
    }
    for (const npc of [this.fatherAnim, this.motherAnim]) {
      if (!npc) continue;
      npc.root.visible = appear > 0.01 && dissolve < 0.999;
      npc.setSpiritOpacity(0.8 * appear);
      npc.setSpiritFx(crack, dissolve, this.elapsed);
      npc.shieldStrain = crack;
      if (npc.root.visible) npc.update(dt);
      if (dissolve > 0.02 && dissolve < 0.999) {
        // A river of golden-blue light floods into the hero's chest and weapon
        npc.root.getWorldPosition(_vfxPos);
        _vfxPos.y += 1.2;
        _csCamLook.set(p.position.x, p.position.y + 1.1, p.position.z).sub(_vfxPos).normalize();
        this.vfx.fx.stream(_vfxPos, _csCamLook, npc === this.fatherAnim ? 'HOLY' : 'ARC', dt, { rate: 220, speed: 7, spread: 0.25, size: 0.5, life: 0.75 });
      }
    }
    // Pre-warm: render every later Outro material once, invisibly, so Beat 3/4 never hitch on shader compiles
    if (t < 0.3) {
      _vfxPos.set(this.shieldPos.x, this.shieldPos.y + 2, this.shieldPos.z);
      this.apocBeam?.prewarm(_vfxPos);
      this.judgBeam?.prewarm(_vfxPos);
      this.skyBeam?.prewarm(_vfxPos);
      this.dome?.update(dt, this.shieldPos, 4.3, 0.012, 0, this.impactPt);
      for (const r of this.judgRings) {
        r.mesh.visible = true;
        r.mesh.position.copy(_vfxPos);
        r.mat.uniforms.uOpacity.value = 0;
      }
      for (const npc of [this.fatherAnim, this.motherAnim]) if (npc) npc.root.visible = true;
    } else if (t - dt < 0.3) {
      this.judgBeam?.update(0, 0);
      this.skyBeam?.update(0, 0);
      for (const r of this.judgRings) r.mesh.visible = false;
    }
    if (at(B + 1.7)) {
      _vfxPos.set(p.position.x, p.position.y + 1.2, p.position.z);
      this.vfx.flashSpellLight(_vfxPos, 0xffe6a0, 30, 18, 0.9);
      this.vfx.fx.burst(_vfxPos, 'HOLY', { count: 60, size: 1, life: 0.8, speed: 6 });
      bus.emit('audio:sfx', { name: 'ui_rank_up' });
    }

    // Camera: wide dragon collapse -> side clash shot -> close on the hero receiving the light
    const arena = ZONES[4].arenaCenter!;
    if (t < 3.5) {
      // Low angle past the hero up at the towering dying dragon, creeping in during the inhale
      const k = smoothstep(t, 1.6, 3.5);
      _csCamPos.set(p.position.x + 2.2 - k * 0.6, p.position.y + 0.5, p.position.z + 3.6 - k * 1.2);
      _csCamLook.set(this.beamFrom.x, this.beamFrom.y + 1 - inhale, this.beamFrom.z);
    } else if (t < 4.6) {
      // Explosive pull-back as the torrent erupts
      const k = smoothstep(t, 3.5, 4.6);
      _csCamPos.set(p.position.x + 2.2 + k * 10, p.position.y + 0.8 + k * 5, p.position.z + 2.4 + k * 12);
      _csCamLook.set(arena.x, arena.y + 4, arena.z + 4);
    } else if (t < B - 0.2) {
      // Side-profile split: the dragon's beam enters from the left, the parents' dome holds on the right;
      // over the dialogue the camera slowly pushes in on Mother & Father inside the light
      const k = smoothstep(t, 4.6, B - 0.2);
      _csCamPos.set(arena.x - 24 + k * 11, arena.y + 4.5 - k * 1.5, arena.z + 4.5 + k * 7.5);
      _csCamLook.set(arena.x, arena.y + 4 - k * 1.6, arena.z + 4.5 + k * 8.5);
    } else {
      const k = smoothstep(t, B - 0.2, B + 2.0);
      _csCamPos.set(arena.x - 13 + k * 9.5, arena.y + 3 - k * 1.2, arena.z + 12 + k * 12.5);
      _csCamLook.set(p.position.x, p.position.y + 1.3, p.position.z - 2 * k);
    }
    this.camera.setCutscenePose(_csCamPos, _csCamLook);

    if (t > B + 2.3) {
      this.stage = 'OUTRO_JUDGMENT_READY';
      this.stageTimer = 0;
      this.judgmentPressed = false;
      for (const npc of [this.fatherAnim, this.motherAnim]) if (npc) npc.root.visible = false;
      bus.emit('story:prompt', { visible: true, key: 'E / LMB', text: "UNLEASH PARENTS' JUDGMENT", highlight: true });
    }
  }

  /** Beat 4a: power stance with radiant pulse, waiting for [E] / Left-Click. */
  private updateJudgmentReady(dt: number): void {
    const p = this.player;
    p.cutscenePose = 'none';
    p.yaw = Math.PI;
    p.cutsceneWingFlare = 0.35;
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 4);
    _vfxPos.set(p.position.x, p.position.y + 1.1, p.position.z);
    this.vfx.fx.converge(_vfxPos, pulse > 0.5 ? 'HOLY' : 'ARC', dt, 2.2, 0.35);
    this.outroDragonRig?.setOutro(0.5 + 0.2 * Math.sin(this.elapsed * 6), 0, 0.25, 0);
    _csCamPos.set(p.position.x + 2.6, p.position.y + 0.9, p.position.z + 4.2);
    _csCamLook.set(this.dragonBase.x, this.dragonBase.y + 6, this.dragonBase.z);
    this.camera.setCutscenePose(_csCamPos, _csCamLook);
    // The HUD is hidden in cutscenes, so the cinematic prompt rides on the centred story ring
    bus.emit('story:holdProgress', { visible: true, progress: pulse, key: 'E', label: "PRESS [E] OR [LEFT-CLICK] — UNLEASH PARENTS' JUDGMENT" });
    if (this.judgmentPressed) {
      this.judgmentPressed = false;
      this.stage = 'OUTRO_JUDGMENT';
      this.stageTimer = 0;
      bus.emit('story:prompt', { visible: false });
      bus.emit('story:holdProgress', { visible: false, progress: 0 });
      bus.emit('audio:muffle', { active: true, cutoffHz: 320 });
      bus.emit('audio:sfx', { name: 'wing_unfold' });
    }
  }

  /**
   * Beat 4b — the final spell. The hero rises, wings wide, and casts both hands to the heavens; the
   * spell-stream tears a celestial rift open above Ignis Rex (3 counter-rotating rune arrays), then a
   * 60ms blackout + 85ms invert impact frame and the colossal Judgment pillar slams straight down.
   */
  private updateJudgment(dt: number): void {
    const t = this.stageTimer;
    const at = (x: number) => t >= x && t - dt < x;
    const every = (hz: number) => Math.floor(t * hz) !== Math.floor((t - dt) * hz);
    const p = this.player;
    const { smoothstep } = THREE.MathUtils;
    const ground = this.terrain.getTerrainHeight(p.position.x, p.position.z, p.position.y + 3);
    const rise = smoothstep(t, 0, 0.9) * (1 - smoothstep(t, 7.0, 8.0));
    p.position.y = ground + rise * 2.5;
    p.flying = rise > 0.05;
    p.cutsceneWingFlare = rise;
    p.cutscenePose = 'none';
    // Face the dragon, then both hands thrust to the sky
    p.yaw = Math.atan2(this.dragonBase.x - p.position.x, this.dragonBase.z - p.position.z);
    const cast = smoothstep(t, 0.15, 0.75) * (1 - smoothstep(t, 6.6, 7.4));
    p.cutsceneSkyCast = cast;

    // Celestial rift: 3 colossal arrays in the heavens above Ignis Rex + 3 smaller at the hero's feet
    const riftY = this.dragonBase.y + 42;
    const ringIn = smoothstep(t, 0.1, 1.3) * (1 - smoothstep(t, 6.6, 7.4));
    for (let i = 0; i < this.judgRings.length; i++) {
      const r = this.judgRings[i];
      r.mesh.visible = ringIn > 0.01;
      if (!r.mesh.visible) continue;
      const sky = i >= 3;
      if (sky) r.mesh.position.set(this.dragonBase.x, riftY + (i - 3) * 2.5, this.dragonBase.z);
      else r.mesh.position.set(p.position.x, ground + 0.25 + i * 0.5, p.position.z);
      r.mesh.scale.setScalar(r.size * (sky ? 1 : 0.32) * (0.25 + 0.75 * ringIn) * (1 + 0.04 * Math.sin(this.elapsed * 3 + i)));
      r.mesh.rotation.z += r.spin * dt * (1 + cast * 3);
      r.mat.uniforms.uTime.value = this.elapsed;
      r.mat.uniforms.uOpacity.value = ringIn * (sky ? 0.32 : 0.22);
    }
    _vfxPos.set(p.position.x, p.position.y + 2.3, p.position.z);
    if (t < 1.6) this.vfx.fx.converge(_vfxPos, 'HOLY', dt, 5, 0.6);

    // Spell-stream: from the raised hands up into the rift (0.5s–6.4s)
    const stream = smoothstep(t, 0.5, 0.7) * (1 - smoothstep(t, 5.9, 6.4));
    _csCamPos.set(this.dragonBase.x, riftY, this.dragonBase.z);
    if (this.judgBeam) {
      this.judgBeam.setEnds(_vfxPos, _csCamPos);
      this.judgBeam.update(dt, stream * 0.55, smoothstep(t, 0.5, 1.2));
    }
    // Golden lightning crackling down from the opening rift before the strike
    if (t > 0.9 && t < 1.6 && every(10)) {
      _csCamLook.set(this.dragonBase.x + (Math.random() - 0.5) * 30, riftY - 4, this.dragonBase.z + (Math.random() - 0.5) * 30);
      this.vfx.spawnSparks(_csCamLook, 0xffe28a, 14, 18, 0.6, 0.6, -18);
      this.vfx.flashSpellLight(_csCamLook, 0xffe6a0, 14, 40, 0.12);
    }
    if (at(0.9)) {
      bus.emit('audio:sfx', { name: 'apocalypse_charge', pitch: 1.4 });
      bus.emit('camera:trauma', { amount: 0.4 });
    }

    // 60ms dead-silence blackout -> 85ms invert impact frame, bloom 2.4, radial shockwave
    if (at(1.6)) {
      bus.emit('vfx:impactFrame', { blackoutMs: 60, invertMs: 85, bloomBoost: 2.4 });
      bus.emit('vfx:radialShock', { position: this.dragonBase.clone(), strength: 1.0, duration: 0.7 });
      bus.emit('audio:muffle', { active: false });
      bus.emit('audio:sfx', { name: 'judgment_drop' });
      bus.emit('camera:trauma', { amount: 1.0 });
    }

    // The colossal JUDGMENT pillar slams down from the rift onto Ignis Rex (1.7s–6.6s)
    const pillar = smoothstep(t, 1.7, 1.82) * (1 - smoothstep(t, 6.0, 6.6));
    const swell = 0.85 + 0.15 * Math.sin(t * 9);
    _csCamLook.set(this.dragonBase.x, this.dragonBase.y + 1, this.dragonBase.z);
    if (this.skyBeam) {
      this.skyBeam.setEnds(_csCamPos, _csCamLook);
      this.skyBeam.update(dt, pillar * 0.5 * swell, smoothstep(t, 1.7, 1.86));
    }
    if (pillar > 0.05 && this.skyBeam) {
      // 4 sonic shockwave rings travelling down the pillar
      if (every(2.5)) {
        for (let k = 1; k <= 4; k++) {
          this.skyBeam.pointAt(k / 5, _vfxPos);
          this.vfx.spawnRing(_vfxPos, k % 2 ? 0xffe28a : 0x7ae8ff, 3, 16, 0.55);
        }
        bus.emit('camera:trauma', { amount: 0.4 });
      }
      this.skyBeam.pointAt(Math.random(), _vfxPos);
      this.vfx.fx.trail(_vfxPos, 'HOLY', dt, { rate: 60, size: 0.8, life: 0.7, jitter: 3, smoke: false });
      // Ground-zero supernova under the pillar
      this.vfx.fx.core(_csCamLook, 'SOLAR', dt, 4);
      this.vfx.fx.trail(_csCamLook, 'SOLAR', dt, { rate: 70, size: 1.8, life: 0.7, jitter: 6, smoke: false });
      if (every(1.25)) {
        this.vfx.fx.groundRing(this.dragonBase, 'SOLAR', 16, { count: 60, size: 1.8, life: 1.0 });
        this.vfx.spawnRing(_csCamLook, 0xfff0b8, 2, 26, 0.8);
      }
    }
    if (at(1.7)) {
      this.vfx.flashSpellLight(_csCamLook, 0xfff0c8, 60, 90, 1.0);
      this.vfx.fx.groundRing(this.dragonBase, 'HOLY', 24, { count: 90, size: 2.4, life: 1.2 });
    }
    if (at(3.4) || at(5.0)) {
      bus.emit('vfx:radialShock', { position: this.dragonBase.clone(), strength: 0.55, duration: 0.5 });
      this.vfx.flashSpellLight(_csCamLook, 0xffe6a0, 22, 50, 0.5);
      bus.emit('audio:sfx', { name: 'beam_clash', pitch: 1.2 });
      bus.emit('camera:trauma', { amount: 0.6 });
    }

    // Ignis Rex thrashes as golden fracture seams split its whole body, then disintegrates
    const dis = smoothstep(t, 2.0, 6.0);
    this.outroDragonRig?.setOutro(1, 0.5 * (1 - dis), 1 - dis * 0.5, dis);
    const d = this.outroDragonRoot;
    if (d && !this.dragonAshed) {
      d.rotation.set(0.16 + Math.sin(t * 17) * 0.1, Math.sin(t * 11) * 0.14, Math.sin(t * 14) * 0.12, 'YXZ');
      if (dis > 0.05) {
        _vfxPos.set(this.dragonBase.x + (Math.random() - 0.5) * 9, this.dragonBase.y + Math.random() * 10, this.dragonBase.z + (Math.random() - 0.5) * 9);
        this.vfx.fx.trail(_vfxPos, 'SOLAR', dt, { rate: 150 * dis, size: 0.8, life: 2.0, jitter: 2.5, smoke: false });
        this.vfx.fx.trail(_vfxPos, 'DARK', dt, { rate: 40 * dis, size: 1.8, life: 2.0, jitter: 2, smoke: true });
      }
    }
    if (t > 6.15 && !this.dragonAshed) {
      // Delayed supernova ring: the dragon bursts into thousands of ascending gold embers
      this.dragonAshed = true;
      this.onDragonAsh?.();
      _vfxPos.set(this.dragonBase.x, this.dragonBase.y + 5, this.dragonBase.z);
      this.vfx.spawnSparks(_vfxPos, 0xffe28a, 220, 12, 2.4, 3.6, -2.5);
      this.vfx.flashSpellLight(_vfxPos, 0xffe6a0, 55, 90, 1.8);
      this.vfx.fx.groundRing(this.dragonBase, 'HOLY', 26, { count: 90, size: 2.2, life: 1.5 });
      this.vfx.spawnRing(_vfxPos, 0xfff0b8, 3, 38, 1.3);
      bus.emit('vfx:impactFrame', { blackoutMs: 0, invertMs: 40, bloomBoost: 1.8 });
      bus.emit('vfx:radialShock', { position: _vfxPos.clone(), strength: 1.0, duration: 0.9 });
      bus.emit('audio:sfx', { name: 'rebirth_wave' });
      bus.emit('camera:trauma', { amount: 0.9 });
    }

    // Camera: worm's-eye under the casting hero -> wide pillar strike -> slow orbit on the annihilation -> hero
    if (t < 1.6) {
      const k = smoothstep(t, 0, 1.6);
      // Low behind-the-shoulder: hero's raised hands in frame, the stream climbing away toward the rift
      _csCamPos.set(p.position.x - 4.2, ground + 0.6, p.position.z + 5.6 - k * 0.8);
      _csCamLook.set(p.position.x + 0.4, p.position.y + 2.4 + k * 4, p.position.z - 3 - k * 3);
    } else if (t < 4.0) {
      const k = smoothstep(t, 1.6, 4.0);
      _csCamPos.set(this.dragonBase.x - 46 + k * 4, this.dragonBase.y + 5 + k * 3, this.dragonBase.z + 12);
      _csCamLook.set(this.dragonBase.x, this.dragonBase.y + 13 - k * 3, this.dragonBase.z + 8);
    } else if (t < 7.0) {
      const a = -0.6 + smoothstep(t, 4.0, 7.0) * 1.1;
      _csCamPos.set(this.dragonBase.x + Math.sin(a) * 34, this.dragonBase.y + 6, this.dragonBase.z + Math.cos(a) * 34);
      _csCamLook.set(this.dragonBase.x, this.dragonBase.y + 8, this.dragonBase.z);
    } else {
      _csCamPos.set(p.position.x + 3, p.position.y + 2.4, p.position.z + 6);
      _csCamLook.set(p.position.x, p.position.y + 1.2, p.position.z - 6);
    }
    this.camera.setCutscenePose(_csCamPos, _csCamLook);
    if (t > 8.8) {
      p.cutsceneSkyCast = 0;
      this.enterOutroRelic();
    }
  }

  private ensureClockHands(): void {
    if (this.clockHands.length || !this.eclipseGroup) return;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(0xffe6a0) }, uOpacity: { value: 0.6 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv;
        void main(){ float e = 1.0 - abs(vUv.x * 2.0 - 1.0); float tip = 1.0 - smoothstep(0.85, 1.0, vUv.y);
          float a = pow(max(e, 0.0001), 2.0) * tip * uOpacity; gl_FragColor = vec4(uColor * a * 1.6, 1.0); }`,
    });
    for (const [len, w, y] of [[30, 1.6, 40], [20, 2.4, 40.2]] as const) {
      const pivot = new THREE.Group();
      const geo = new THREE.PlaneGeometry(w, len);
      geo.translate(0, len / 2, 0);
      const hand = new THREE.Mesh(geo, mat);
      hand.rotation.x = -Math.PI / 2;
      pivot.position.y = y;
      pivot.add(hand);
      this.eclipseGroup.add(pivot);
      this.clockHands.push(pivot);
    }
  }

  /**
   * Beat 6 Temporal Reversal: 80m astrolabe dial + counter-clockwise hands in the sky, reverse-gravity
   * shards with golden-cyan light ribbons, accelerating camera orbit that pulls wide over the valley.
   */
  private updateRewindSpectacle(dt: number, k: number, holding: boolean, fade: number): void {
    if (!this.rewindFx) this.rewindFx = new RewindFX(this.scene);
    // The old plain spinning rune circles + flat clock hands are retired
    for (const r of this.eclipseRings) r.mesh.visible = false;
    for (const h of this.clockHands) h.visible = false;
    // Retire the old solid cylinder light cone too (keeps the reassembling pillar debris)
    if (this.eclipseGroup) for (const c of this.eclipseGroup.children) if (c instanceof THREE.Mesh && c.geometry instanceof THREE.CylinderGeometry) c.visible = false;
    const r = this.relicPos;
    const gy = this.terrain.getTerrainHeight(r.x, r.z, r.y + 2);
    this.rewindFx.update(dt, this.elapsed, r, gy, k, holding, fade);
    if (holding && fade > 0.5) {
      for (let i = 0; i < 4; i++) {
        this.rewindFx.rockWorld((Math.floor(this.elapsed * 7) * 13 + i * 37) % 140, _vfxPos);
        this.vfx.fx.trail(_vfxPos, i % 2 ? 'ARC' : 'HOLY', dt, { rate: 40 + k * 60, size: 0.45, life: 0.7, jitter: 0.4, smoke: false });
      }
    }
    if (this.stage !== 'CLIMAX_TWIST') return;
    // Accelerating orbit, pulling wider and higher to reveal the whole valley transforming
    this.rewindOrbit += dt * (holding ? 0.12 + k * 0.55 : 0.04);
    const p = this.player.position;
    // Low and wide, looking up past the hero & Signet into the astrolabe overhead; pulls out as time unwinds
    const rad = 34 + k * k * 22;
    const a = this.rewindOrbit + Math.atan2(p.x - r.x, p.z - r.z);
    _csCamPos.set(r.x + Math.sin(a) * rad, gy + 2.2 + k * 8, r.z + Math.cos(a) * rad);
    _csCamLook.set(r.x, gy + 17 + k * 6, r.z);
    this.camera.setCutscenePose(_csCamPos, _csCamLook);
  }

  /** Beat 6 sky: astrolabe rings + clock hands spin COUNTER-CLOCKWISE (seen from the ground); debris
   * reverses gravity and reassembles into intact pillars as the hold progresses. */
  private animateClockworkSky(dt: number, k: number, active: boolean): void {
    const spd = active ? 1 + k * 6 : 0.25;
    for (let i = 0; i < this.eclipseRings.length; i++) {
      const r = this.eclipseRings[i];
      r.mesh.rotation.z -= Math.abs(r.spin) * dt * spd * (1 + i * 0.4);
      r.mat.uniforms.uTime.value = this.elapsed;
    }
    for (let i = 0; i < this.clockHands.length; i++) this.clockHands[i].rotation.y += dt * spd * (i ? 0.35 : 1.6);
    if (this.vortexDebris) {
      const e = k * k * (3 - 2 * k);
      for (let i = 0; i < 48; i++) {
        const a0 = i * 0.72 + (i % 5) * 0.3;
        const r0 = 6 + (i % 7) * 3.1;
        const col = i % 8, row = Math.floor(i / 8);
        const ac = col * Math.PI / 4;
        const sx = Math.cos(a0) * r0, sz = Math.sin(a0) * r0, sy = 0.35 + (i % 3) * 0.2;
        const tx = Math.cos(ac) * 15, tz = Math.sin(ac) * 15, ty = 0.9 + row * 1.25;
        this.vortexDummy.position.set(sx + (tx - sx) * e, sy + (ty - sy) * e + Math.sin(Math.PI * e) * (4 + (i % 4)), sz + (tz - sz) * e);
        const spin = (1 - e) * (a0 * 3 + this.elapsed * 0.5);
        this.vortexDummy.rotation.set(spin, spin * 1.3, spin * 0.7);
        this.vortexDummy.scale.set(1.3, 0.9 + e * 0.6, 1.3);
        this.vortexDummy.updateMatrix();
        this.vortexDebris.setMatrixAt(i, this.vortexDummy.matrix);
      }
      this.vortexDebris.instanceMatrix.needsUpdate = true;
    }
  }

  /** Beats 5–6: winged descent at the gate, walk home, family embrace, golden 360° orbit, credits. */
  private updateOutroHome(dt: number): void {
    const t = this.stageTimer;
    const p = this.player;
    const { smoothstep } = THREE.MathUtils;
    this.animateButterflies();
    const c = this.hugCenter;
    // Descent (0–1.6s) -> Walk home (2.2–6.3s) -> Arms open & 3-way Family Embrace (5.6–7.2s)
    const land = smoothstep(t, 0, 1.6);
    const walk = smoothstep(t, 2.2, 6.3);
    const openArms = smoothstep(t, 4.6, 5.9);
    const hug = smoothstep(t, 5.8, 7.2);
    if (t > 1.6 && p.flying) {
      p.flying = false; // wings fold gently on touchdown
      _vfxPos.copy(p.position);
      this.vfx.fx.groundRing(_vfxPos, 'HOLY', 1.4, { count: 20, size: 0.4, life: 0.6 });
    }
    if (t > 2.4 && !p.hideWings) {
      // Folded wings fade into warm golden motes as the hero starts walking home
      p.hideWings = true;
      _vfxPos.set(p.position.x, p.position.y + 1.3, p.position.z - 0.25);
      this.vfx.fx.burst(_vfxPos, 'HOLY', { count: 50, size: 0.35, life: 1.4, speed: 1.6 });
      this.vfx.fx.trail(_vfxPos, 'ARC', 0.1, { rate: 300, size: 0.25, life: 1.6, jitter: 0.6, smoke: false });
    }
    if (t >= 6.65 && t - dt < 6.65) {
      // Soft golden-azure warmth burst at the moment all three embrace
      _vfxPos.set(c.x, c.y + 1.15, c.z + 0.15);
      this.vfx.fx.burst(_vfxPos, 'HOLY', { count: 36, size: 0.28, life: 1.8, speed: 1.1 });
      this.vfx.flashSpellLight(_vfxPos, 0xffe296, 12, 16, 0.9);
    }
    const z = THREE.MathUtils.lerp(this.heroHomeStart.z, c.z, walk);
    p.position.set(0, this.terrain.getTerrainHeight(0, z) + (1 - land) * 1.5, z);
    p.yaw = 0;
    const walking = t > 2.3 && walk < 0.985;
    p.cutsceneWalkSpeed = walking ? 2.7 * (1 - Math.abs(walk - 0.5) * 0.55) : 0;
    p.cutsceneHug = Math.max(hug, 0.38 * openArms);

    // Parents: mother waves, then both walk eagerly with real stride steps and wrap around the boy!
    for (const [npc, target, startX] of [[this.motherAnim, this.motherHug, -1.05], [this.fatherAnim, this.fatherHug, 1.1]] as const) {
      if (!npc) continue;
      if (t > 2.0 && t < 3.4) npc.setGesture(npc === this.motherAnim ? 'wave' : 'talk');
      else npc.setGesture('idle');
      const step = smoothstep(t, 3.3, 6.4);
      const sx = THREE.MathUtils.lerp(startX, target.x, step);
      const sz = THREE.MathUtils.lerp(c.z + 3.2, target.z, step);
      const moveSpeed = dt > 0.0001
        ? Math.hypot(sx - npc.root.position.x, sz - npc.root.position.z) / dt
        : 0;
      npc.root.position.set(sx, this.terrain.getTerrainHeight(sx, sz), sz);
      npc.hugBlend = Math.max(hug, 0.44 * smoothstep(t, 4.0, 5.6));
      npc.update(dt, p.position, moveSpeed > 0.08 ? moveSpeed : 0);
    }

    this.endingDressing?.update(this.elapsed, 1);
    // Camera (portrait lens 62° -> 42°): winged descent -> follow down lane -> intimate close-up of the
    // 3-way family embrace (rad 3.2m) -> slow golden backlit rising 360° orbit over the restored village
    const fov = THREE.MathUtils.lerp(62, 42, smoothstep(t, 0, 3.2));
    if (t < 2.4) {
      _csCamPos.set(2.4, p.position.y + 0.3 - (1 - land) * 0.6, p.position.z + 6.5);
      _csCamLook.set(0, p.position.y + 1.5, p.position.z);
    } else if (t < 5.6) {
      const k = smoothstep(t, 2.4, 5.6);
      _csCamPos.set(2.2 - k * 0.5, p.position.y + 0.95, p.position.z - 4.0 + k * 0.8);
      _csCamLook.set(0, p.position.y + 1.4, p.position.z + 4.5);
    } else {
      this.endingOrbitAngle += dt * 0.32;
      const a = this.endingOrbitAngle + Math.PI * 0.72;
      // Hold an intimate 3.2m close-up during the hug, then gently pull back & rise after 4s
      const pullOut = smoothstep(t, 8.8, 18.0);
      const rad = THREE.MathUtils.lerp(3.2, 9.2, pullOut);
      _csCamPos.set(c.x + Math.sin(a) * rad, c.y + 1.55 + pullOut * 5.2, c.z + 0.18 + Math.cos(a) * rad);
      _csCamLook.set(c.x, c.y + 1.28 + pullOut * 1.1, c.z + 0.18);
    }
    this.camera.setCutscenePose(_csCamPos, _csCamLook, false, 0, fov);

    if (t > 8.2 && this.endingFeathers.length === 0) this.spawnEndingFeathers();
    for (let i = 0; i < this.endingFeathers.length; i++) {
      const f = this.endingFeathers[i];
      f.position.y += dt * 0.8;
      f.position.x += Math.sin(this.stageTimer * 1.4 + i * 2) * dt * 0.5;
      f.rotation.y += dt * 0.9;
      f.rotation.z = Math.sin(this.stageTimer * 2 + i) * 0.4;
    }
    if (t > 10.5 && !this.creditsShown) {
      this.creditsShown = true;
      this.onShowCredits?.(true);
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
      npc.root.position.set(
        x,
        THREE.MathUtils.lerp(this.house.floorY, this.terrain.getTerrainHeight(x, z), out),
        z,
      );
      // Turn into the run, then into the pose held at the next key
      const travel = Math.atan2(b.x - a.x, b.z - a.z);
      let yaw = lerpYaw(a.yaw, b.yaw, THREE.MathUtils.smoothstep(t, a.t, a.t + 0.55));
      if (run > 0 || k > 0.999 && b.t - t > 0) {
        yaw = lerpYaw(lerpYaw(a.yaw, travel, THREE.MathUtils.smoothstep(k, 0, 0.12)), b.yaw, THREE.MathUtils.smoothstep(k, 0.86, 1));
      }
      if (t >= b.t) yaw = b.yaw;
      npc.root.rotation.set(0.05 * run, yaw, 0, 'YXZ');
      npc.setGesture(a.talk && t < b.t ? 'talk' : 'idle');
      // Seated at supper; rises over the segment that leaves the stool.
      npc.sitBlend = a.sit ? (b.sit ? 1 : 1 - THREE.MathUtils.smoothstep(t, a.t, a.t + 0.5)) : 0;
      npc.eatBlend = a.talk ? 0 : npc.sitBlend;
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
    this.dragonPhase += dt * Math.PI * 2 * (0.5 + 0.3 * this.dragonAmp); // slow beats: a huge body
    const ph = this.dragonPhase;
    // Lift on the downstroke: vertical speed ~ sin(phase), so height ~ -cos(phase)
    d.position.y -= Math.cos(ph) * 0.55 * this.dragonAmp;
    const pitch = -climb * 0.75 + Math.sin(ph + 0.6) * 0.05 * this.dragonAmp;
    const bank = THREE.MathUtils.clamp(-this.dragonTurn * 0.75, -0.65, 0.65) + Math.sin(ph * 0.5) * 0.03;
    d.rotation.set(pitch, heading, bank, 'YXZ');
    this.dragonRig?.flight(ph, this.dragonAmp, THREE.MathUtils.clamp(this.dragonTurn * 0.6, -0.5, 0.5), DRAGON_TILT);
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
    if (isDodgeStep && this.fatherAttackKind !== 'NONE' && this.fatherWindup <= DODGE_ZONE && this.player.iFrameTimer > 0) {
      this.playerDodgedThisSwing = true;
    }

    if (this.fatherAttackKind === 'NONE') {
      this.fatherAttackTimer -= dt;
      if (this.fatherAttackTimer <= 0) {
        this.fatherAttackKind = isDodgeStep ? 'CRIMSON' : 'GOLD';
        this.fatherWindup = TRAIN_WINDUP;
        this.playerDodgedThisSwing = false;
        this.fatherAnim?.setPose('windup', TRAIN_WINDUP);
        this.timingCue.show(isDodgeStep ? '[SHIFT]' : '[RIGHT CLICK]',
          (isDodgeStep ? DODGE_ZONE : PARRY_ZONE) / TRAIN_WINDUP, isDodgeStep ? '#ff4a52' : '#ffd24c');
        bus.emit('audio:sfx', { name: isDodgeStep ? 'telegraph_crimson' : 'telegraph_gold' });
      }
    } else {
      this.fatherWindup -= dt;
      this.timingCue.set(1 - this.fatherWindup / TRAIN_WINDUP);
      if (this.fatherWindup <= 0) {
        this.timingCue.hide();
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
              text: 'Try again—step closer, and tap Shift when the bar turns red!',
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
              text: 'Do not rush—right-click when the marker is in the gold zone.',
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

  getRebirthHoldProgress(): number {
    return this.rebirthHoldProgress;
  }
}
