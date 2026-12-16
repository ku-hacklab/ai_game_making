import * as THREE from 'three';
import {
  DIFFICULTY_TABLE,
  MELEE_COMBO,
  PLAYER_PHYSICS,
  STYLE_RANKS,
  WEAPON_TIERS,
  type Difficulty,
  type StyleRankLetter,
  type WeaponTierSpec,
} from './CombatConstants';
import type { AssetManager } from '../core/AssetManager';
import type { VFXTextures } from '../shaders/VFXTextureBaker';
import type { InputManager } from '../core/InputManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import { ProceduralAnimator } from '../entities/ProceduralAnimator';
import { HeroRig, type HeroCutscenePose } from '../game/HeroRig';
import { createSlashRibbonMaterial } from '../shaders/SpellShaders';
import { bus } from '../core/EventBus';
import { WorldMorphUniforms } from '../shaders/WorldMorphInjector';

export type { CombatTarget } from '../game/PlayerLike';
import type { ParticleFX, FxPalette } from '../vfx/ParticleFX';
import { FeatherWings } from '../vfx/FeatherWings';

const _slashP = new THREE.Vector3();

const PEACEFUL_WALK_SPEED = 2.6;
const PEACEFUL_BLOCKED = ['attack', 'dodge', 'parry', 'jump', 'spell1', 'spell2', 'spell3', 'flight', 'lockOn', 'flask'] as const;
import type { CombatTarget, StoryPlayer } from '../game/PlayerLike';

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _toEnemy = new THREE.Vector3();

/**
 * Hero Physics, 3-Hit Melee Combo, Dodge-Dash (i-frames), Arcane Ward & Baseball Perfect Parry,
 * Lock-On Strafe, Seraphic Flight & Aerial Dash Surge, Style Rank (C->SSS) & Parents' Grace.
 */
export class PlayerController implements StoryPlayer {
  readonly position = new THREE.Vector3(0, 4, 140);
  readonly velocity = new THREE.Vector3();
  readonly animator: ProceduralAnimator;
  private readonly heroRig: HeroRig | null = null;
  private readonly handGrip: THREE.Group | null = null;
  private activeFloorTerrain: TerrainSystem | null = null;
  private readonly assets: AssetManager;

  yaw = Math.PI;
  grounded = true;
  flying = false;
  inspectMode = false;
  controlsLocked = false;

  // Resources
  difficulty: Difficulty = 'EMBERBOUND';
  bossesDefeated = 0;
  level = 1;
  levelDamageMult = 1.0;
  maxHp = 120;
  hp = 120;
  maxStamina = 100;
  stamina = 100;
  private staminaRegenDelay = 0;
  maxAether = 100;
  aether = 40;
  maxFlasks = 3;
  flasks = 3;

  // Buffs & Inventory sync
  damageMultiplier = 1.0;
  bonusMaxStamina = 0;

  // Unlocks & Weapon
  weaponTier: 0 | 1 | 2 | 3 = 0;
  unlockedIce = false;
  unlockedCleave = false;
  unlockedPhoenix = false;
  unlockedFlight = false;
  unlockedTimeReverse = false;
  private weaponMesh: THREE.Object3D | null = null;
  private wingGroup: THREE.Group | null = null;
  private wings: FeatherWings | null = null;
  private slashArcMesh: THREE.Mesh;
  private slashArcMat: THREE.ShaderMaterial;
  private slashArcTimer = 0;
  /** Set from main.ts: soft particle layer for slash trails. */
  fx: ParticleFX | null = null;
  private slashPalette: FxPalette = 'FIRE';

  // Elemental Ritual Channeling State (driven by SpellSystem Hold-to-Charge for [1] Ice & [3] Fire)
  channelingSpell: 0 | 1 | 3 = 0;
  channelProgress = 0;
  private channelBlend = 0;

  // Dodge / Aerial Dash
  private dodgeTimer = 0;
  private dodgeElapsed = 0;
  private dodgeCooldown = 0;
  private dodgeLocalX = 0;
  private dodgeLocalZ = 1;
  private perfectDodgeTriggeredThisStep = false;
  private counterBuffTimer = 0;
  private readonly dodgeDir = new THREE.Vector3();
  private readonly _contactPos = new THREE.Vector3();
  private readonly _contactTangent = new THREE.Vector3();
  iFrameTimer = 0;
  /** Post-hit grace so overlapping hazards/breath ticks can't chain-kill. */
  private hurtGraceTimer = 0;
  private aerialDashTimer = 0;
  private readonly aerialDashDir = new THREE.Vector3();

  // Cutscene pose & auto-walk overrides (zero frame-loop allocations)
  cutscenePose: HeroCutscenePose = 'none';
  cutscenePoseProgress = 0;
  cutsceneWalkSpeed = 0;
  /** 0..1 reunion-hug layer applied over the locked cutscene pose (Outro Beat 6). */
  cutsceneHug = 0;
  /** Outro: force wings flared (0..1) / hide them (they fade into motes). */
  cutsceneWingFlare = 0;
  hideWings = false;
  /** Camera pitch (CameraController.pitch) so flight climbs/dives where the player looks. */
  camPitch = 0.24;
  private flightBank = 0;
  private flyBlend = 0;
  private flightNose = 0;
  private flightLiftTimer = 0;
  private lastSpaceTapTime = -1;
  private wasAirborne = false;
  private airPeakVy = 0;

  // Optional room boundary clamp (used during Scene 1 inside house)
  interiorBounds: StoryPlayer['interiorBounds'] = null;

  // Melee Combo State
  private comboStep = 0; // 0, 1, 2
  private activeSwingStage = 1; // 1..3 for HeroRig.attack()
  private attackPhase: 'NONE' | 'WINDUP' | 'ACTIVE' | 'RECOVERY' = 'NONE';
  private attackTimer = 0;
  private comboResetTimer = 0;
  private readonly hitThisSwing = new Set<string>();
  private guardBlend = 0;

  // Sekiro Weapon Guard & Active Deflect (ZERO magic circles or geometric wards!)
  private parryWindowTimer = 0;
  private parryFlickTimer = 0;
  private deflectSnapTimer = 0;
  private blockRecoilTimer = 0;
  blocking = false;

  // Style Rank & Parents' Grace
  stylePoints = 0;
  styleRankIdx = 0;
  private lastStyleAction = '';
  private repeatCount = 0;
  parentsGraceUsedThisAttempt = false;
  private graceAuraMesh: THREE.Mesh;
  private contactShadowMesh: THREE.Mesh;

  // Lock-On
  lockedTarget: CombatTarget | null = null;

  // Footstep / water tracking
  private stepAcc = 0;
  private inWater = false;

  // Callbacks to external combat/spell systems
  onMeleeHitCallback?: (target: CombatTarget, comboIndex: number, isHeavy: boolean, damage: number) => void;
  onCastSpell?: (slot: 1 | 2 | 3) => void;
  onInteractPressed?: () => void;
  onConsumeFlask?: () => boolean;
  onAerialDash?: (pos: THREE.Vector3, dir: THREE.Vector3) => void;
  onWaterStep?: (pos: THREE.Vector3, isFlyingWake: boolean) => void;

  constructor(scene: THREE.Scene, assets: AssetManager, contactShadowTex?: THREE.Texture, vfxTex?: VFXTextures) {
    this.assets = assets;

    const inst = assets.instantiate('hero_boy');
    this.animator = new ProceduralAnimator(inst.root, inst.animations, 1.65, false);
    this.animator.root.position.copy(this.position);
    scene.add(this.animator.root);

    // Attach teammate's procedural skeletal HeroRig onto the static hero_boy.glb mesh!
    let heroMesh: THREE.Mesh | null = null;
    inst.root.traverse((obj) => {
      if (!heroMesh && obj instanceof THREE.Mesh && !(obj instanceof THREE.SkinnedMesh)) {
        heroMesh = obj;
      }
    });
    if (heroMesh) {
      this.heroRig = new HeroRig(
        heroMesh,
        this.animator.root,
        [],
        1.65,
        'hero_boy',
        (x, z, y) => {
          // Indoors the feet stand on the floorboards, not on the hill underneath them.
          if (this.interiorBounds) return this.interiorBounds.floorY;
          if (this.cutscenePose !== 'none') return this.position.y;
          return this.activeFloorTerrain?.getTerrainHeight(x, z, y) ?? this.position.y;
        },
      );
      const wristR = inst.root.getObjectByName('wrist.R');
      if (wristR) {
        this.handGrip = new THREE.Group();
        this.handGrip.position.set(-0.044, 0, 0.014);
        this.handGrip.rotation.set(-0.68, 0.28, -0.22);
        wristR.add(this.handGrip);
      }
    }

    // Sweeping AAA UV-Eroded GLSL Crescent Slash Ribbon (dissolves organically along texNoiseErode!)
    const arcGeo = new THREE.RingGeometry(1.1, 3.65, 32, 1, -Math.PI * 0.52, Math.PI * 1.04);
    arcGeo.rotateX(-Math.PI / 2);
    this.slashArcMat = createSlashRibbonMaterial(0xff9a38, vfxTex?.texNoiseErode);
    this.slashArcMesh = new THREE.Mesh(arcGeo, this.slashArcMat);
    this.slashArcMesh.position.y = 1.12;
    this.animator.root.add(this.slashArcMesh);

    // Parents' Grace golden-blue aura ring beneath hero
    const auraGeo = new THREE.RingGeometry(0.65, 1.15, 28);
    auraGeo.rotateX(-Math.PI / 2);
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xffda7a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.graceAuraMesh = new THREE.Mesh(auraGeo, auraMat);
    this.graceAuraMesh.position.y = 0.08;
    this.animator.root.add(this.graceAuraMesh);

    // Soft radial grounded contact shadow beneath hero (fades smoothly when airborne)
    this.contactShadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.75, 1.75),
      new THREE.MeshBasicMaterial({
        map: contactShadowTex ?? null,
        color: contactShadowTex ? 0xffffff : 0x06070c,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    this.contactShadowMesh.rotation.x = -Math.PI / 2;
    this.contactShadowMesh.position.y = 0.05;
    this.animator.root.add(this.contactShadowMesh);

    this.equipWeapon(0);
    this.buildSeraphicWings();
    this.recomputeStats(true);
  }

  get currentWeapon(): WeaponTierSpec {
    return WEAPON_TIERS[this.weaponTier];
  }

  get currentStyleRank(): StyleRankLetter {
    return STYLE_RANKS[this.styleRankIdx].letter;
  }

  get parentsGraceReady(): boolean {
    return STYLE_RANKS[this.styleRankIdx].parentsGrace && !this.parentsGraceUsedThisAttempt;
  }

  equipWeapon(tier: 0 | 1 | 2 | 3): void {
    this.weaponTier = tier;
    const spec = WEAPON_TIERS[tier];
    const inst = this.assets.instantiate(spec.assetKey);
    this.weaponMesh = inst.root;
    if (this.handGrip) {
      // Mount directly onto HeroRig's articulated wrist.R bone (scaled from meters to 1/1.65 rig space)
      // AssetManager already normalizes every weapon so handle grip = (0,0,0) and blade extends along +Y
      this.handGrip.clear();
      const holder = new THREE.Group();
      holder.scale.setScalar(1 / 1.65);
      holder.add(inst.root);
      this.handGrip.add(holder);
    } else {
      this.animator.attachWeapon(this.weaponMesh);
    }
    const ribbonHex = tier === 0 ? 0xff9a38 : tier === 1 ? 0x52e0ff : tier === 2 ? 0xb852ff : 0xffd24c;
    (this.slashArcMat.uniforms.uColor.value as THREE.Color).setHex(ribbonHex);
    this.slashPalette = tier === 0 ? 'FIRE' : tier === 1 ? 'FROST' : tier === 2 ? 'RIFT' : 'SOLAR';
  }

  setWeaponVisible(visible: boolean): void {
    if (this.weaponMesh) this.weaponMesh.visible = visible;
  }

  /** Epilogue mode: weapon sheathed, combat/jump/dodge/sprint/spell inputs ignored, calm 2.6 m/s walk. */
  peacefulUnarmed = false;
  private readonly lastSyncPos = new THREE.Vector3();
  private hasSyncPos = false;

  /** Stand perfectly plumb: zero flight pitch/bank, flat yaw-only root, and re-plant the skeleton at the current spot. */
  resetOrientation(yaw = this.yaw): void {
    this.yaw = Number.isFinite(yaw) ? yaw : Math.PI;
    this.flightBank = this.flightNose = 0;
    this.animator.root.position.copy(this.position);
    this.animator.root.rotation.set(0, this.yaw, 0, 'YXZ');
    this.animator.root.updateMatrixWorld(true);
    this.heroRig?.reset();
    this.lastSyncPos.copy(this.position);
  }
  /** 0..1 Outro Judgment: both hands raised to the sky casting the final spell. */
  cutsceneSkyCast = 0;
  setPeacefulUnarmed(on: boolean): void {
    this.peacefulUnarmed = on;
    this.setWeaponVisible(!on);
    if (on) {
      this.blocking = false;
      this.attackPhase = 'NONE';
      this.dodgeTimer = 0;
      this.channelingSpell = 0;
    }
  }

  /** Sculpted multi-tier feathered wings (alpha-cutout feather cards, 1 draw call) on the hero's back. */
  private buildSeraphicWings(): void {
    this.wings = new FeatherWings();
    this.wingGroup = this.wings.group;
    this.wingGroup.visible = false;
    this.animator.attachWings(this.wingGroup);
  }

  recomputeStats(refill = false): void {
    const cfg = DIFFICULTY_TABLE[this.difficulty];
    this.maxHp = cfg.baseMaxHp + this.bossesDefeated * cfg.hpPerBoss + 10 * (this.level - 1);
    this.maxFlasks = Math.min(5, cfg.baseFlasks + this.bossesDefeated);
    this.maxStamina = cfg.maxStamina + this.bonusMaxStamina;
    this.maxAether = cfg.maxAether;
    if (refill) {
      this.hp = this.maxHp;
      this.stamina = this.maxStamina;
      this.aether = Math.max(this.aether, 50);
    } else {
      this.hp = Math.min(this.hp, this.maxHp);
    }
  }

  restAtShrine(): void {
    this.recomputeStats(true);
    this.parentsGraceUsedThisAttempt = false;
    this.aether = this.maxAether;
    bus.emit('audio:sfx', { name: 'shrine_rest' });
  }

  addStylePoints(actionKey: string, basePts: number): void {
    if (actionKey === this.lastStyleAction) {
      this.repeatCount++;
    } else {
      this.lastStyleAction = actionKey;
      this.repeatCount = 0;
    }
    const mult = this.repeatCount === 0 ? 1.0 : this.repeatCount === 1 ? 0.55 : 0.2;
    this.stylePoints = Math.min(250, this.stylePoints + basePts * mult);
    this.updateStyleRankIndex();
  }

  private updateStyleRankIndex(): void {
    let idx = 0;
    for (let i = STYLE_RANKS.length - 1; i >= 0; i--) {
      if (this.stylePoints >= STYLE_RANKS[i].minPoints) {
        idx = i;
        break;
      }
    }
    this.styleRankIdx = idx;
    const tier = STYLE_RANKS[idx];
    const nextMin = STYLE_RANKS[Math.min(STYLE_RANKS.length - 1, idx + 1)].minPoints;
    const progress = idx === STYLE_RANKS.length - 1
      ? 1
      : Math.min(1, Math.max(0, (this.stylePoints - tier.minPoints) / Math.max(1, nextMin - tier.minPoints)));
    bus.emit('combat:styleRank', {
      rank: tier.letter,
      points: this.stylePoints,
      progress,
      parentsGraceActive: this.parentsGraceReady,
    });
  }

  /** Computes exact 3D world contact point on the hero's raised weapon blade (zero allocations). */
  private getWeaponContactPoint(out: THREE.Vector3): THREE.Vector3 {
    if (this.handGrip) {
      this.handGrip.updateMatrixWorld(true);
      out.set(0, 0.34, 0).applyMatrix4(this.handGrip.matrixWorld);
      return out;
    }
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    return out.set(this.position.x + fwdX * 0.72, this.position.y + 1.24, this.position.z + fwdZ * 0.72);
  }

  /**
   * Near-miss Perfect Dodge trigger (called when an enemy strike/projectile sweeps within +1.1m
   * during the first 160ms of a Quickstep Dodge i-frame window).
   */
  tryPerfectDodge(): boolean {
    if (this.inspectMode || this.iFrameTimer <= 0 || this.dodgeTimer <= 0 || this.perfectDodgeTriggeredThisStep) {
      return false;
    }
    if (this.dodgeElapsed > PLAYER_PHYSICS.perfectDodgeWindowSec) return false;
    this.perfectDodgeTriggeredThisStep = true;
    // Instant 100% Stamina refund + +15 Aether + +25 Style + 1.5s +25% Counter-Strike Buff
    this.stamina = Math.min(this.maxStamina, this.stamina + PLAYER_PHYSICS.dodgeStaminaCost);
    this.staminaRegenDelay = 0;
    this.aether = Math.min(this.maxAether, this.aether + 15);
    this.counterBuffTimer = PLAYER_PHYSICS.counterBuffDuration;
    this.addStylePoints('perfect_dodge', 25);

    bus.emit('combat:perfectDodge', {
      position: this.position.clone(),
      yaw: this.yaw,
      dirX: this.dodgeDir.x,
      dirZ: this.dodgeDir.z,
    });
    bus.emit('combat:hitstop', {
      duration: PLAYER_PHYSICS.perfectDodgeSlowMoDuration,
      timeScale: PLAYER_PHYSICS.perfectDodgeSlowMoScale,
    });
    bus.emit('camera:fovSurge', { delta: -4.0, duration: 0.18 });
    bus.emit('audio:sfx', { name: 'dodge_perfect' });
    return true;
  }

  /** Attempts to absorb an incoming attack — checks Quickstep i-frames (Perfect Dodge), Sekiro Weapon Parry, Normal Block, and Parents' Grace! */
  receiveAttack(
    damage: number,
    telegraph: 'GOLD' | 'CRIMSON' | 'CYAN',
    attackerPos: THREE.Vector3,
    isProjectile = false,
  ): 'DODGED' | 'PERFECT_PARRY' | 'BLOCKED' | 'PARENTS_GRACE' | 'HIT' {
    if (this.hurtGraceTimer > 0 && damage > 0) return 'DODGED';
    if (this.inspectMode || this.iFrameTimer > 0) {
      if (!this.inspectMode) {
        this.tryPerfectDodge();
      }
      return 'DODGED';
    }

    const cfg = DIFFICULTY_TABLE[this.difficulty];

    // Sekiro-Style Weapon Perfect Parry against GOLD strikes or projectiles
    if (telegraph === 'GOLD' && this.parryWindowTimer > 0) {
      this.parryWindowTimer = 0;
      this.deflectSnapTimer = 0.24;
      this.aether = Math.min(this.maxAether, this.aether + cfg.aetherPerParry);
      this.stamina = Math.min(this.maxStamina, this.stamina + 20);
      this.addStylePoints('perfect_parry', 35);

      const contact = this.getWeaponContactPoint(this._contactPos).clone();
      // Tangential spark direction along clash plane (perpendicular to attacker->hero vector, angled up-right)
      this._contactTangent.subVectors(this.position, attackerPos);
      this._contactTangent.y = 0;
      if (this._contactTangent.lengthSq() > 0.001) {
        this._contactTangent.normalize();
        const tx = -this._contactTangent.z;
        const tz = this._contactTangent.x;
        this._contactTangent.set(tx, 0.45, tz).normalize();
      } else {
        this._contactTangent.set(1, 0.45, 0).normalize();
      }

      bus.emit('combat:perfectParry', {
        position: contact,
        reflectedProjectile: isProjectile,
        weaponTier: this.weaponTier,
        tangent: this._contactTangent.clone(),
      });
      bus.emit('combat:hitstop', { duration: PLAYER_PHYSICS.parrySlowMoDuration, timeScale: PLAYER_PHYSICS.parrySlowMoScale });
      bus.emit('camera:fovSurge', { delta: -3.5, duration: 0.11 });
      bus.emit('camera:trauma', { amount: 0.28 });
      bus.emit('audio:sfx', {
        name: this.weaponTier === 0 ? 'parry_wood' : 'parry_steel',
        pitch: 0.96 + Math.random() * 0.08,
      });
      return 'PERFECT_PARRY';
    }

    // Normal Weapon Block (held early against non-Crimson hits: weapon recoils, dull sparks, muted thud)
    if (telegraph !== 'CRIMSON' && this.blocking && this.stamina >= 10) {
      this.stamina = Math.max(0, this.stamina - PLAYER_PHYSICS.blockStaminaCost);
      this.staminaRegenDelay = cfg.staminaDelay;
      this.blockRecoilTimer = 0.18;
      const reduced = Math.round(damage * (1 - PLAYER_PHYSICS.blockDamageReduction));
      this.hp = Math.max(1, this.hp - reduced);
      const contact = this.getWeaponContactPoint(this._contactPos).clone();
      bus.emit('combat:normalBlock', { position: contact, weaponTier: this.weaponTier });
      bus.emit('audio:sfx', { name: 'parry_block' });
      bus.emit('camera:trauma', { amount: 0.18 });
      return 'BLOCKED';
    }

    // Direct Hit (training hits pass damage <= 0: stagger feedback only, zero HP loss)
    if (damage <= 0) {
      this.animator.setPose('stagger', 0.22);
      bus.emit('camera:trauma', { amount: 0.22 });
      bus.emit('audio:sfx', { name: 'hit_wood', intensity: 0.8 });
      return 'HIT';
    }

    const finalDmg = Math.max(1, Math.round(damage * cfg.bossDamageMult));
    if (this.hp - finalDmg <= 0 && this.parentsGraceReady) {
      this.parentsGraceUsedThisAttempt = true;
      this.hp = Math.round(this.maxHp * 0.35);
      this.iFrameTimer = 1.2;
      bus.emit('combat:parentsGrace', { position: this.position.clone() });
      bus.emit('audio:sfx', { name: 'parents_grace' });
      bus.emit('camera:trauma', { amount: 0.55 });
      bus.emit('story:subtitle', {
        speaker: 'Golden & Azure Wisps',
        text: "Careful, you reckless little spark! We won't let you fall.",
        duration: 4.0,
        color: '#ffe09e',
      });
      return 'PARENTS_GRACE';
    }

    this.hp = Math.max(0, this.hp - finalDmg);
    this.hurtGraceTimer = 0.75;
    this.animator.triggerHitFlash(0xff3344, 0.22);
    this.animator.setPose('stagger', 0.28);

    // Drop 1 full style rank tier on damage
    if (this.styleRankIdx > 0) {
      this.styleRankIdx--;
      this.stylePoints = STYLE_RANKS[this.styleRankIdx].minPoints;
      this.updateStyleRankIndex();
    }

    // Knockback away from attacker
    _toEnemy.subVectors(this.position, attackerPos);
    _toEnemy.y = 0;
    if (_toEnemy.lengthSq() > 0.001) {
      _toEnemy.normalize();
      this.velocity.x = _toEnemy.x * 8;
      this.velocity.z = _toEnemy.z * 8;
    }

    bus.emit('combat:playerDamaged', { amount: finalDmg, hp: this.hp, maxHp: this.maxHp });
    bus.emit('camera:trauma', { amount: 0.52 });
    bus.emit('audio:sfx', { name: 'hit_heavy' });
    return 'HIT';
  }

  spendStamina(cost: number): boolean {
    if (this.stamina < cost) return false;
    this.stamina = Math.max(0, this.stamina - cost);
    this.staminaRegenDelay = DIFFICULTY_TABLE[this.difficulty].staminaDelay;
    return true;
  }

  spendAether(cost: number): boolean {
    if (this.aether < cost) return false;
    this.aether = Math.max(0, this.aether - cost);
    return true;
  }

  toggleLockOn(targets: readonly CombatTarget[], camForward: THREE.Vector3): void {
    if (this.lockedTarget && this.lockedTarget.alive) {
      this.lockedTarget = null;
      return;
    }
    let best: CombatTarget | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t.alive) continue;
      const d = this.position.distanceTo(t.position);
      if (d > PLAYER_PHYSICS.lockOnRange) continue;
      _toEnemy.subVectors(t.position, this.position).normalize();
      const align = _toEnemy.dot(camForward);
      if (align < -0.2) continue;
      const score = d * (1.45 - align * 0.55) * (t.isBoss ? 0.65 : 1.0);
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    this.lockedTarget = best;
  }

  update(
    dt: number,
    input: InputManager,
    terrain: TerrainSystem,
    camForwardXZ: THREE.Vector3,
    targets: readonly CombatTarget[],
  ): void {
    this.activeFloorTerrain = terrain;
    const cfg = DIFFICULTY_TABLE[this.difficulty];
    const styleTier = STYLE_RANKS[this.styleRankIdx];

    // Style decay
    if (this.stylePoints > 0) {
      this.stylePoints = Math.max(0, this.stylePoints - styleTier.decayPerSec * dt);
      this.updateStyleRankIndex();
    }

    // Passive Aether & Stamina regen
    this.aether = Math.min(this.maxAether, this.aether + cfg.aetherPassiveRegen * dt);
    if (this.staminaRegenDelay > 0) {
      this.staminaRegenDelay = Math.max(0, this.staminaRegenDelay - dt);
    } else {
      this.stamina = Math.min(this.maxStamina, this.stamina + cfg.staminaRegen * dt);
    }

    // Any warp/teleport (story setup, F5–F9, respawn) re-plants the rig so IK feet can't drag the body sideways
    if (this.hasSyncPos && this.position.distanceToSquared(this.lastSyncPos) > 16) this.resetOrientation(this.yaw);
    this.lastSyncPos.copy(this.position);
    this.hasSyncPos = true;

    // Timers
    if (this.iFrameTimer > 0) this.iFrameTimer = Math.max(0, this.iFrameTimer - dt);
    if (this.hurtGraceTimer > 0) this.hurtGraceTimer = Math.max(0, this.hurtGraceTimer - dt);
    if (this.dodgeCooldown > 0) this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    if (this.parryWindowTimer > 0) this.parryWindowTimer = Math.max(0, this.parryWindowTimer - dt);
    if (this.parryFlickTimer > 0) this.parryFlickTimer = Math.max(0, this.parryFlickTimer - dt);
    if (this.deflectSnapTimer > 0) this.deflectSnapTimer = Math.max(0, this.deflectSnapTimer - dt);
    if (this.blockRecoilTimer > 0) this.blockRecoilTimer = Math.max(0, this.blockRecoilTimer - dt);
    if (this.counterBuffTimer > 0) this.counterBuffTimer = Math.max(0, this.counterBuffTimer - dt);
    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0) this.comboStep = 0;
    }

    // Validate Lock-On target
    if (this.lockedTarget && (!this.lockedTarget.alive || this.position.distanceTo(this.lockedTarget.position) > PLAYER_PHYSICS.lockOnBreakRange)) {
      this.lockedTarget = null;
    }

    // [G] WORLD INSPECT / FREE FLY MODE — Smooth unhindered 3D inspection across all 5 zones!
    if (this.inspectMode) {
      const axes = input.getMoveAxes();
      _fwd.copy(camForwardXZ);
      _right.set(-_fwd.z, 0, _fwd.x);
      _moveDir.set(0, 0, 0).addScaledVector(_fwd, axes.z).addScaledVector(_right, axes.x);
      if (_moveDir.lengthSq() > 0.001) _moveDir.normalize();

      const boost = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
      const flySpd = boost ? 38.0 : 16.0;
      let vy = 0;
      if (input.keys.has('Space') || input.keys.has('KeyE')) vy += boost ? 26.0 : 12.0;
      if (input.keys.has('KeyC') || input.keys.has('ControlLeft')) vy -= boost ? 26.0 : 12.0;

      const lerp = Math.min(1, dt * 10);
      this.velocity.x += (_moveDir.x * flySpd - this.velocity.x) * lerp;
      this.velocity.y += (vy - this.velocity.y) * lerp;
      this.velocity.z += (_moveDir.z * flySpd - this.velocity.z) * lerp;

      this.position.addScaledVector(this.velocity, dt);
      this.position.x = THREE.MathUtils.clamp(this.position.x, -196, 196);
      this.position.z = THREE.MathUtils.clamp(this.position.z, -196, 196);
      const groundY = terrain.getTerrainHeight(this.position.x, this.position.z, this.position.y + 1.5);
      if (this.position.y < groundY) {
        this.position.y = groundY;
        if (this.velocity.y < 0) this.velocity.y = 0;
      }
      this.position.y = Math.min(185, this.position.y);

      if (_moveDir.lengthSq() > 0.001) {
        this.lerpYaw(Math.atan2(_moveDir.x, _moveDir.z), dt * 12);
      }

      this.flightBank = this.flightNose = 0;
      this.animator.root.position.copy(this.position);
      this.animator.root.rotation.set(0, this.yaw, 0, 'YXZ');
      WorldMorphUniforms.uPlayerPos.value.copy(this.position);
      WorldMorphUniforms.uPlayerVel.value.copy(this.velocity);
      const flyHoriz = Math.hypot(this.velocity.x, this.velocity.z);
      if (this.heroRig) {
        this.heroRig.update(flyHoriz, this.velocity.y, this.position.y <= groundY + 0.15, dt);
        this.heroRig.skyCast(this.cutsceneSkyCast, this.cutsceneSkyCast);
        this.heroRig.finish(dt);
      } else {
        this.animator.setPose(this.position.y > groundY + 0.5 ? 'fly' : 'idle', 0.4);
        this.animator.update(dt, flyHoriz, 0);
      }
      this.updateVfxOverlays(dt);
      return;
    }

    if (this.controlsLocked || this.hp <= 0) {
      this.flightBank = this.flightNose = 0;
      this.animator.root.position.copy(this.position);
      this.animator.root.rotation.set(0, this.yaw, 0, 'YXZ');
      if (this.heroRig) {
        if (this.cutscenePose !== 'none' && this.cutscenePose !== 'standing') {
          this.heroRig.cutscenePose(this.cutscenePose, this.cutscenePoseProgress, dt);
        } else {
          // Cutscene flight (Judgment rise, ending descent) must not be IK-pinned to the ground far below
          const airborne = this.flying;
          this.heroRig.update(this.cutsceneWalkSpeed, 0, !airborne, dt);
          this.flyBlend += ((airborne ? 1 : 0) - this.flyBlend) * Math.min(1, dt * 7);
          if (this.flyBlend > 0.01) this.heroRig.fly(this.flyBlend, 0, 0, 0, dt);
          if (this.cutsceneHug > 0.001) this.heroRig.hug(this.cutsceneHug, 1);
          this.heroRig.skyCast(this.cutsceneSkyCast, this.cutsceneSkyCast);
        }
        this.heroRig.finish(dt);
      } else {
        this.animator.update(dt, this.cutsceneWalkSpeed, 0);
      }
      this.updateVfxOverlays(dt);
      return;
    }

    // Handle Lock-On toggle
    if (input.consumeBuffer('lockOn')) {
      this.toggleLockOn(targets, camForwardXZ);
    }

    // Handle Interact [E]
    if (input.consumeBuffer('interact')) {
      this.onInteractPressed?.();
    }

    // Handle Ember Flask [Q] (single source of truth via Inventory when wired!)
    if (input.consumeBuffer('flask') && this.hp < this.maxHp) {
      const consumed = this.onConsumeFlask ? this.onConsumeFlask() : (this.flasks > 0 ? (--this.flasks, true) : false);
      if (consumed) {
        this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * cfg.flaskHealRatio));
        this.animator.triggerHitFlash(0xffb44c, 0.25);
        bus.emit('audio:sfx', { name: 'flask' });
      }
    }

    // Peaceful epilogue: no weapon, no combat — swallow every combat/traversal input
    if (this.peacefulUnarmed) {
      for (const a of PEACEFUL_BLOCKED) input.consumeBuffer(a);
      this.flying = false;
    }

    // Handle Spells [1][2][3]
    if (input.consumeBuffer('spell1') && this.unlockedIce) this.onCastSpell?.(1);
    if (input.consumeBuffer('spell2') && this.unlockedCleave) this.onCastSpell?.(2);
    if (input.consumeBuffer('spell3') && this.unlockedPhoenix) this.onCastSpell?.(3);

    // Handle Seraphic Flight Toggle [F]
    if (input.consumeBuffer('flight') && this.unlockedFlight) {
      this.flying = !this.flying;
      if (this.flying) {
        // Root cause fix: the old 7.5 m/s kick was lerped back to 0 within ~0.2s, so the hero never
        // cleared the landing check. Hold a lift target for 0.34s (~+3.5m) and nudge off the floor.
        this.grounded = false;
        this.position.y += 0.25;
        this.velocity.y = Math.max(this.velocity.y, 11.5);
        this.flightLiftTimer = 0.34;
        bus.emit('audio:sfx', { name: 'wing_unfold' });
      } else {
        this.aerialDashTimer = 0;
      }
    }

    // Handle Sekiro Weapon Guard & Active Deflect (Right-Click)
    this.blocking = !this.peacefulUnarmed && input.rightMouseDown && this.attackPhase === 'NONE' && this.dodgeTimer <= 0;
    if (input.consumeBuffer('parry') && this.dodgeTimer <= 0) {
      // Allow deflect cancel from recovery!
      if (this.attackPhase === 'RECOVERY') this.attackPhase = 'NONE';
      if (this.attackPhase === 'NONE') {
        this.parryWindowTimer = cfg.parryWindowSec;
        this.parryFlickTimer = 0.16;
        this.animator.setPose('parry', 0.22);
      }
    }

    // Movement Input Basis
    const axes = input.getMoveAxes();
    _fwd.copy(camForwardXZ);
    _right.set(-_fwd.z, 0, _fwd.x);
    _moveDir.set(0, 0, 0).addScaledVector(_fwd, axes.z).addScaledVector(_right, axes.x);
    const hasMove = _moveDir.lengthSq() > 0.001;
    if (hasMove) _moveDir.normalize();

    // Handle Snappy Directional Quickstep Dodge (can cancel ANY melee recovery frame!)
    if (!this.flying && input.consumeBuffer('dodge') && this.dodgeCooldown <= 0 && (this.attackPhase === 'NONE' || this.attackPhase === 'RECOVERY')) {
      if (this.spendStamina(PLAYER_PHYSICS.dodgeStaminaCost)) {
        this.attackPhase = 'NONE';
        this.dodgeTimer = PLAYER_PHYSICS.dodgeDuration;
        this.dodgeElapsed = 0;
        this.perfectDodgeTriggeredThisStep = false;
        this.dodgeCooldown = PLAYER_PHYSICS.dodgeCooldown;
        this.iFrameTimer = PLAYER_PHYSICS.dodgeIFrames;
        const fwdX = Math.sin(this.yaw);
        const fwdZ = Math.cos(this.yaw);
        const rightX = -fwdZ;
        const rightZ = fwdX;
        if (hasMove) {
          this.dodgeDir.copy(_moveDir);
          if (this.lockedTarget) {
            // Keep facing locked target while banking cleanly into sidestep/forward/backstep!
            this.dodgeLocalX = THREE.MathUtils.clamp(_moveDir.x * rightX + _moveDir.z * rightZ, -1, 1);
            this.dodgeLocalZ = THREE.MathUtils.clamp(_moveDir.x * fwdX + _moveDir.z * fwdZ, -1, 1);
          } else {
            this.yaw = Math.atan2(this.dodgeDir.x, this.dodgeDir.z);
            this.dodgeLocalX = 0;
            this.dodgeLocalZ = 1;
          }
        } else {
          // Quick back-hop if no directional key is held
          this.dodgeDir.set(-fwdX, 0, -fwdZ);
          this.dodgeLocalX = 0;
          this.dodgeLocalZ = -1;
        }
        this.animator.setPose('dodge', PLAYER_PHYSICS.dodgeDuration);
        bus.emit('audio:sfx', { name: 'dodge' });
      }
    }

    // Handle 3-Hit Melee Combo (Left-Click)
    if (this.dodgeTimer <= 0 && input.consumeBuffer('attack')) {
      if (this.attackPhase === 'NONE' || this.attackPhase === 'RECOVERY') {
        this.startMeleeSwing(targets);
      }
    }

    // Update Active Melee Swing
    if (this.attackPhase !== 'NONE') {
      this.updateMeleeSwing(dt, styleTier.attackSpeedBonus, targets);
    }

    // Update Flight vs Ground Movement
    const prevYaw = this.yaw;
    if (this.flying) {
      this.updateFlightPhysics(dt, input, _moveDir, hasMove, terrain);
    } else {
      this.updateGroundPhysics(dt, input, _moveDir, hasMove, styleTier.moveSpeedBonus, terrain);
    }
    const turnRate = (this.yaw - prevYaw) / Math.max(dt, 0.001);

    // NaN-proof physics guard
    if (!Number.isFinite(this.position.x) || !Number.isFinite(this.position.y) || !Number.isFinite(this.position.z)) {
      const safeY = terrain.getTerrainHeight(0, 134, 6);
      this.position.set(0, safeY, 134);
      this.velocity.set(0, 0, 0);
    }
    if (!Number.isFinite(this.velocity.x) || !Number.isFinite(this.velocity.y) || !Number.isFinite(this.velocity.z)) {
      this.velocity.set(0, 0, 0);
    }
    if (!Number.isFinite(this.yaw)) this.yaw = Math.PI;

    // Sync transform & WorldMorph wind-wake uniforms
    if (!this.flying) {
      this.flightBank *= Math.max(0, 1 - dt * 8);
      this.flightNose *= Math.max(0, 1 - dt * 8);
    }
    this.animator.root.position.copy(this.position);
    this.animator.root.rotation.set(this.flightNose, this.yaw, this.flightBank, 'YXZ');
    WorldMorphUniforms.uPlayerPos.value.copy(this.position);
    WorldMorphUniforms.uPlayerVel.value.copy(this.velocity);

    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.heroRig) {
      // Drive teammate's skeletal HeroRig: planted-foot IK, idle/walk/run/jump, forearm/wrist & 3-hit combo!
      this.heroRig.update(hSpeed, this.velocity.y, this.grounded && !this.flying, dt);
      if (this.attackPhase !== 'NONE') {
        const frame = MELEE_COMBO[this.activeSwingStage - 1];
        const total = frame.windup + frame.active + frame.recovery;
        const tNorm = Math.min(1, this.attackTimer / Math.max(0.05, total));
        this.heroRig.attack(this.activeSwingStage, tNorm);
      }
      if (this.dodgeTimer > 0) {
        this.heroRig.quickstep(this.dodgeLocalX, this.dodgeLocalZ, 1 - this.dodgeTimer / PLAYER_PHYSICS.dodgeDuration);
      }
      this.flyBlend += ((this.flying ? 1 : 0) - this.flyBlend) * Math.min(1, dt * 7);
      if (this.flyBlend > 0.01) {
        this.heroRig.fly(this.flyBlend, Math.min(1, hSpeed / 20), this.velocity.y, this.aerialDashTimer > 0 ? 1 : 0, dt);
      }
      const wantChannel = this.channelingSpell !== 0 ? 1 : 0;
      this.channelBlend += (wantChannel - this.channelBlend) * Math.min(1, dt * 14);
      if (this.channelBlend > 0.01) {
        this.heroRig.channel(this.channelBlend, this.channelProgress);
      }
      const wantGuard = this.blocking || this.parryWindowTimer > 0 || this.deflectSnapTimer > 0 || this.blockRecoilTimer > 0 ? 1 : 0;
      // Snappy ~75ms transition into weapon-up guard stance
      this.guardBlend += (wantGuard - this.guardBlend) * Math.min(1, dt * 28);
      if (this.guardBlend > 0.01) {
        const flick = this.parryFlickTimer > 0 ? Math.sin((this.parryFlickTimer / 0.16) * Math.PI) : 0;
        const deflect = this.deflectSnapTimer > 0 ? Math.sin((this.deflectSnapTimer / 0.24) * Math.PI) : 0;
        const recoil = this.blockRecoilTimer > 0 ? Math.sin((this.blockRecoilTimer / 0.18) * Math.PI) : 0;
        this.heroRig.guard(this.guardBlend, flick, deflect, recoil);
      }
      this.heroRig.finish(dt);
    } else {
      if (this.attackPhase === 'NONE' && this.dodgeTimer <= 0) {
        if (this.flying) this.animator.setPose('fly', 0.4);
        else if (this.blocking) this.animator.setPose('parry', 0.25);
        else if (!this.grounded) this.animator.setPose('jump', 0.3);
        else if (hSpeed > 6.8) this.animator.setPose('run', 0.35);
        else if (hSpeed > 0.6) this.animator.setPose('walk', 0.4);
        else this.animator.setPose('idle', 0.6);
      }
      this.animator.update(dt, hSpeed, turnRate);
    }
    this.updateVfxOverlays(dt);
  }

  private startMeleeSwing(targets: readonly CombatTarget[]): void {
    const frame = MELEE_COMBO[this.comboStep];
    this.activeSwingStage = this.comboStep + 1;
    this.attackPhase = 'WINDUP';
    this.attackTimer = 0;
    this.hitThisSwing.clear();
    this.comboResetTimer = 0.85;

    // Auto-face nearest enemy or locked target for ultra-crisp action feel
    const faceTarget = this.lockedTarget ?? this.findClosestTarget(targets, 6.5);
    if (faceTarget) {
      this.yaw = Math.atan2(faceTarget.position.x - this.position.x, faceTarget.position.z - this.position.z);
    }

    const pose = this.comboStep === 0 ? 'attack1' : this.comboStep === 1 ? 'attack2' : 'attack3';
    this.animator.setPose(pose, frame.windup + frame.active + frame.recovery);
    bus.emit('audio:sfx', { name: 'swing', pitch: 0.92 + this.comboStep * 0.12 });
  }

  private updateMeleeSwing(dt: number, atkSpeedBonus: number, targets: readonly CombatTarget[]): void {
    const frame = MELEE_COMBO[this.comboStep];
    const scaledDt = dt * (1 + atkSpeedBonus);
    this.attackTimer += scaledDt;

    if (this.attackPhase === 'WINDUP' && this.attackTimer >= frame.windup) {
      this.attackPhase = 'ACTIVE';
      // Only magical blades (Tier 2+) emit the sweeping plasma slash ribbon; clubs stay grounded!
      if (this.weaponTier >= 2) {
        this.slashArcTimer = 0.22;
        this.slashArcMesh.rotation.y = this.activeSwingStage === 2 ? 1.2 : -1.2;
      }
      // Forward combat lunge
      this.velocity.x += Math.sin(this.yaw) * frame.lungeSpeed;
      this.velocity.z += Math.cos(this.yaw) * frame.lungeSpeed;
    }

    if (this.attackPhase === 'ACTIVE') {
      const wpn = this.currentWeapon;
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (!t.alive || this.hitThisSwing.has(t.id)) continue;
        _toEnemy.subVectors(t.position, this.position);
        const dy = Math.abs(_toEnemy.y);
        _toEnemy.y = 0;
        const dist = _toEnemy.length();
        if (dist > wpn.reach + t.radius || dy > t.height + 2.2) continue;
        if (dist > 0.01) {
          _toEnemy.divideScalar(dist);
          const dot = _toEnemy.x * fwdX + _toEnemy.z * fwdZ;
          if (dot < Math.cos(wpn.arcRad * 0.55) && dist > t.radius + 0.8) continue;
        }
        this.hitThisSwing.add(t.id);
        const counterMult = this.counterBuffTimer > 0 ? PLAYER_PHYSICS.counterBuffDamageMult : 1.0;
        if (this.counterBuffTimer > 0) this.counterBuffTimer = 0; // Consume +25% Counter-Strike buff on hit
        const dmg = Math.round(wpn.baseDamage * frame.damageMult * this.damageMultiplier * this.levelDamageMult * counterMult);
        t.takeDamage(dmg, frame.postureDamage, _toEnemy, frame.knockback, 'melee');
        const cfg = DIFFICULTY_TABLE[this.difficulty];
        this.aether = Math.min(this.maxAether, this.aether + cfg.aetherPerHit);
        if (this.comboStep === 2) {
          this.addStylePoints('combo_finisher', 14);
        } else {
          this.addStylePoints(`melee_${this.comboStep}`, 6);
        }
        bus.emit('combat:hitstop', { duration: frame.hitStop, timeScale: 0.08 });
        bus.emit('camera:trauma', { amount: this.comboStep === 2 ? 0.42 : 0.16 });
        bus.emit('audio:sfx', { name: this.weaponTier >= 2 ? 'hit_blade' : this.comboStep === 2 ? 'hit_heavy' : 'hit_wood' });
        this.onMeleeHitCallback?.(t, this.comboStep, this.comboStep === 2, dmg);
      }

      if (this.attackTimer >= frame.windup + frame.active) {
        this.attackPhase = 'RECOVERY';
        this.comboStep = (this.comboStep + 1) % 3;
      }
    }

    if (this.attackPhase === 'RECOVERY' && this.attackTimer >= frame.windup + frame.active + frame.recovery) {
      this.attackPhase = 'NONE';
    }
  }

  private updateGroundPhysics(
    dt: number,
    input: InputManager,
    moveDir: THREE.Vector3,
    hasMove: boolean,
    speedBonus: number,
    terrain: TerrainSystem,
  ): void {
    const sprinting = !this.peacefulUnarmed && hasMove && input.isSprinting() && this.stamina > 1 && this.attackPhase === 'NONE';
    if (sprinting) {
      this.stamina = Math.max(0, this.stamina - PLAYER_PHYSICS.sprintStaminaPerSec * dt);
      this.staminaRegenDelay = DIFFICULTY_TABLE[this.difficulty].staminaDelay;
    }

    if (this.dodgeTimer > 0) {
      this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);
      this.dodgeElapsed += dt;
      // Snappy ease-out Quickstep: full 16.5 m/s peak burst, rapidly braking to 0 over the final 60ms so it stops on a dime!
      const brakeTail = PLAYER_PHYSICS.dodgeBrakeTailSec;
      const spd = this.dodgeTimer < brakeTail
        ? PLAYER_PHYSICS.dodgeSpeed * Math.pow(this.dodgeTimer / brakeTail, 1.6)
        : PLAYER_PHYSICS.dodgeSpeed;
      this.velocity.x = this.dodgeDir.x * spd;
      this.velocity.z = this.dodgeDir.z * spd;
    } else if (this.attackPhase === 'NONE') {
      const channelSlow = this.channelingSpell !== 0 ? 0.35 : 1.0;
      const targetSpd = this.peacefulUnarmed ? PEACEFUL_WALK_SPEED
        : (sprinting && this.channelingSpell === 0 ? PLAYER_PHYSICS.sprintSpeed : PLAYER_PHYSICS.walkSpeed) * (1 + speedBonus) * channelSlow;
      const tx = hasMove ? moveDir.x * targetSpd : 0;
      const tz = hasMove ? moveDir.z * targetSpd : 0;
      const lerp = Math.min(1, dt * PLAYER_PHYSICS.accelLerp);
      this.velocity.x += (tx - this.velocity.x) * lerp;
      this.velocity.z += (tz - this.velocity.z) * lerp;

      if (this.lockedTarget && !sprinting) {
        // Strafe-orbit facing locked target
        const desiredYaw = Math.atan2(
          this.lockedTarget.position.x - this.position.x,
          this.lockedTarget.position.z - this.position.z,
        );
        this.lerpYaw(desiredYaw, dt * 14);
      } else if (hasMove) {
        this.lerpYaw(Math.atan2(moveDir.x, moveDir.z), dt * 13);
      }
    } else {
      // Friction during melee swing
      const damp = Math.max(0, 1 - dt * 10);
      this.velocity.x *= damp;
      this.velocity.z *= damp;
    }

    // Jump
    if (this.grounded && input.consumeBuffer('jump')) {
      this.velocity.y = PLAYER_PHYSICS.jumpVelocity;
      this.grounded = false;
      bus.emit('audio:sfx', { name: 'jump' });
    }

    // Gravity & Integration
    this.velocity.y += PLAYER_PHYSICS.gravity * dt;
    this.position.addScaledVector(this.velocity, dt);

    // Clamp to playable world bounds (or interior room bounds when indoors)
    if (this.interiorBounds) {
      this.position.x = THREE.MathUtils.clamp(this.position.x, this.interiorBounds.minX, this.interiorBounds.maxX);
      this.position.z = THREE.MathUtils.clamp(this.position.z, this.interiorBounds.minZ, this.interiorBounds.maxZ);
      for (const b of this.interiorBounds.blocks ?? []) {
        // Slide out of furniture along the shallowest side that still lies inside the room
        const l = this.position.x - b.minX, r = b.maxX - this.position.x;
        const n = this.position.z - b.minZ, f = b.maxZ - this.position.z;
        if (l <= 0 || r <= 0 || n <= 0 || f <= 0) continue;
        const left = b.minX <= this.interiorBounds.minX ? Infinity : l;
        const right = b.maxX >= this.interiorBounds.maxX ? Infinity : r;
        const near = b.minZ <= this.interiorBounds.minZ ? Infinity : n;
        const far = b.maxZ >= this.interiorBounds.maxZ ? Infinity : f;
        const m = Math.min(left, right, near, far);
        if (m === left) this.position.x = b.minX;
        else if (m === right) this.position.x = b.maxX;
        else if (m === near) this.position.z = b.minZ;
        else if (m === far) this.position.z = b.maxZ;
      }
      this.position.y = this.interiorBounds.floorY;
      this.velocity.y = 0;
      this.grounded = true;
    } else {
      this.position.x = THREE.MathUtils.clamp(this.position.x, -192, 192);
      this.position.z = THREE.MathUtils.clamp(this.position.z, -192, 192);

      const groundY = terrain.getTerrainHeight(this.position.x, this.position.z, this.position.y + 1.2);
      if (this.position.y <= groundY) {
        if (this.wasAirborne && this.airPeakVy < -6) {
          bus.emit('audio:sfx', { name: 'footstep', intensity: 0.7 });
        }
        this.position.y = groundY;
        this.velocity.y = 0;
        this.grounded = true;
        this.wasAirborne = false;
        this.airPeakVy = 0;
      } else {
        this.grounded = false;
        this.wasAirborne = true;
        this.airPeakVy = Math.min(this.airPeakVy, this.velocity.y);
      }
    }

    // Water wading & footsteps
    const isOverRiver = this.position.y < 0.35 && this.position.x > -165 && this.position.x < 45 && this.position.z > 50 && this.position.z < 96;
    if (isOverRiver && !this.inWater) {
      this.onWaterStep?.(this.position, false);
    }
    this.inWater = isOverRiver;

    const hSpd = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && hSpd > 1.2) {
      this.stepAcc += hSpd * dt;
      if (this.stepAcc >= 2.6) {
        this.stepAcc = 0;
        if (isOverRiver) {
          this.onWaterStep?.(this.position, false);
        } else {
          bus.emit('audio:sfx', { name: 'footstep', intensity: sprinting ? 0.55 : 0.32 });
        }
      }
    }
  }

  private updateFlightPhysics(
    dt: number,
    input: InputManager,
    moveDir: THREE.Vector3,
    hasMove: boolean,
    terrain: TerrainSystem,
  ): void {
    // ROOT CAUSES (old build): movement used the flat camera-forward only (no pitch), Space was bound to
    // Aerial Dash so nothing held ascends, and the F lift was lerped away instantly. Rebuilt as true 3D flight:
    // W/S follow camera pitch (look up + W climbs, look down + W dives), A/D strafe with ±28° bank,
    // hold Space/E ascend, hold C descend, Shift or double-tap Space = Aerial Dash Surge.
    const axes = input.getMoveAxes();
    const climb = THREE.MathUtils.clamp((0.2 - this.camPitch) * 1.6, -1.2, 1.2);
    const cosC = Math.cos(climb), sinC = Math.sin(climb);

    let spaceDash = false;
    if (input.consumeBuffer('jump')) {
      const now = performance.now() * 0.001;
      spaceDash = now - this.lastSpaceTapTime < 0.3;
      this.lastSpaceTapTime = spaceDash ? -1 : now;
    }
    const wantDash = input.consumeBuffer('dodge') || spaceDash;
    if (wantDash && this.aerialDashTimer <= 0 && this.spendStamina(PLAYER_PHYSICS.aerialDashStamina)) {
      this.aerialDashTimer = PLAYER_PHYSICS.aerialDashDuration;
      this.iFrameTimer = PLAYER_PHYSICS.aerialDashIFrames;
      if (hasMove) {
        this.aerialDashDir.set(0, 0, 0)
          .addScaledVector(_fwd, axes.z * cosC).addScaledVector(_right, axes.x);
        this.aerialDashDir.y = axes.z * sinC;
      } else {
        this.aerialDashDir.set(_fwd.x * cosC, sinC, _fwd.z * cosC);
      }
      if (input.keys.has('Space') || input.keys.has('KeyE')) this.aerialDashDir.y += 0.5;
      if (input.keys.has('KeyC')) this.aerialDashDir.y -= 0.45;
      if (this.aerialDashDir.lengthSq() < 0.001) this.aerialDashDir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      this.aerialDashDir.normalize();
      this.yaw = Math.atan2(this.aerialDashDir.x, this.aerialDashDir.z);
      bus.emit('camera:fovSurge', { delta: 14, duration: 0.45 });
      bus.emit('camera:trauma', { amount: 0.42 });
      bus.emit('audio:sfx', { name: 'sonic_boom' });
      this.addStylePoints('aerial_dash', 16);
      this.onAerialDash?.(this.position, this.aerialDashDir);
    }

    if (this.aerialDashTimer > 0) {
      this.aerialDashTimer = Math.max(0, this.aerialDashTimer - dt);
      const decay = Math.pow(this.aerialDashTimer / PLAYER_PHYSICS.aerialDashDuration, 1.35);
      const spd = PLAYER_PHYSICS.flightCruiseSpeed + (PLAYER_PHYSICS.aerialDashSpeed - PLAYER_PHYSICS.flightCruiseSpeed) * decay;
      this.velocity.copy(this.aerialDashDir).multiplyScalar(spd);
    } else {
      const cruise = PLAYER_PHYSICS.flightCruiseSpeed * (input.isSprinting() ? 1.35 : 1);
      // Forward follows the camera pitch; strafe stays level.
      const tx = (_fwd.x * axes.z * cosC + _right.x * axes.x) * cruise;
      const tz = (_fwd.z * axes.z * cosC + _right.z * axes.x) * cruise;
      let ty = axes.z * sinC * cruise;
      if (input.keys.has('Space') || input.keys.has('KeyE')) ty += PLAYER_PHYSICS.flightVerticalSpeed;
      if (input.keys.has('KeyC')) ty -= PLAYER_PHYSICS.flightVerticalSpeed;
      if (this.flightLiftTimer > 0) {
        this.flightLiftTimer -= dt;
        ty = Math.max(ty, 11.0);
      }
      const lerp = Math.min(1, dt * 5.5);
      this.velocity.x += (tx - this.velocity.x) * lerp;
      this.velocity.y += (ty - this.velocity.y) * lerp;
      this.velocity.z += (tz - this.velocity.z) * lerp;
      // Face where the camera looks while flying forward; face travel when only strafing/back.
      if (axes.z > 0.1) this.lerpYaw(Math.atan2(_fwd.x, _fwd.z), dt * 8);
      else if (hasMove) this.lerpYaw(Math.atan2(moveDir.x, moveDir.z), dt * 6);
    }

    // Aerodynamic body roll (±28°) + nose pitch into climbs/dives.
    const bankTarget = -axes.x * 0.49;
    const hSpd = Math.hypot(this.velocity.x, this.velocity.z);
    const noseTarget = THREE.MathUtils.clamp(-Math.atan2(this.velocity.y, Math.max(4, hSpd)) * 0.55 + Math.min(0.35, hSpd * 0.012), -0.6, 0.6);
    this.flightBank += (bankTarget - this.flightBank) * Math.min(1, dt * 6);
    this.flightNose += (noseTarget - this.flightNose) * Math.min(1, dt * 5);

    this.position.addScaledVector(this.velocity, dt);
    this.position.x = THREE.MathUtils.clamp(this.position.x, -195, 195);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -195, 195);
    this.position.y = Math.min(165, this.position.y);

    const groundY = terrain.getTerrainHeight(this.position.x, this.position.z, this.position.y);
    // Cushion: bleed descent speed in the last 2m so touchdown settles instead of slamming.
    const alt = this.position.y - groundY;
    if (alt < 2 && this.velocity.y < 0 && this.aerialDashTimer <= 0) this.velocity.y *= Math.max(0.4, 1 - dt * 6);
    if (alt < 0) this.position.y = groundY;
    if (alt <= 0.15 && this.velocity.y < 0.5 && this.flightLiftTimer <= 0) {
      this.position.y = groundY;
      this.velocity.y = 0;
      this.flying = false;
      this.grounded = true;
      this.aerialDashTimer = 0;
    }

    // Low-altitude (< 6m) flight over river triggers water spray wake!
    if (this.position.y < 6.0 && this.position.x > -165 && this.position.x < 45 && this.position.z > 50 && this.position.z < 96) {
      this.stepAcc += dt;
      if (this.stepAcc > 0.18) {
        this.stepAcc = 0;
        this.onWaterStep?.(this.position, true);
      }
    }
  }

  private lerpYaw(target: number, alpha: number): void {
    let diff = target - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, alpha);
  }

  private findClosestTarget(targets: readonly CombatTarget[], maxRange: number): CombatTarget | null {
    let best: CombatTarget | null = null;
    let bestD = maxRange;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t.alive) continue;
      const d = this.position.distanceTo(t.position);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  private updateVfxOverlays(dt: number): void {
    // Sweeping GLSL Crescent Slash Ribbon animation
    if (this.slashArcTimer > 0) {
      this.slashArcTimer = Math.max(0, this.slashArcTimer - dt);
      const prog = 1 - this.slashArcTimer / 0.22;
      this.slashArcMat.uniforms.uProgress.value = prog;
      this.slashArcMat.uniforms.uOpacity.value = Math.sin(Math.min(1, prog) * Math.PI) * 1.15;
      this.slashArcMesh.rotation.y += dt * (this.activeSwingStage === 2 ? -18 : 18);
      this.slashArcMesh.rotation.z = this.activeSwingStage === 1 ? 0.32 : this.activeSwingStage === 2 ? -0.32 : 0.05;
      this.slashArcMesh.scale.setScalar(this.activeSwingStage === 3 ? 1.32 : 1.05);
      if (this.fx && prog < 0.85) {
        // Particle edge along the crescent: the blade's wake, brightest at the leading tip
        this.slashArcMesh.updateMatrixWorld();
        for (let k = 0; k < 5; k++) {
          const th = (-0.5 + k / 4) * Math.PI * 0.9;
          const r = 2.4 + (k % 2) * 0.6;
          _slashP.set(Math.cos(th) * r, 0, -Math.sin(th) * r);
          this.slashArcMesh.localToWorld(_slashP);
          this.fx.trail(_slashP, this.slashPalette, dt, { rate: 45, size: 0.55, life: 0.28, jitter: 0.25, smoke: false });
        }
      }
    } else {
      this.slashArcMat.uniforms.uOpacity.value = 0;
    }

    // Parents' Grace golden-blue aura when Rank >= A
    const auraMat = this.graceAuraMesh.material as THREE.MeshBasicMaterial;
    const auraTarget = this.parentsGraceReady ? 0.48 : 0;
    auraMat.opacity += (auraTarget - auraMat.opacity) * Math.min(1, dt * 6);
    if (auraMat.opacity > 0.01) {
      this.graceAuraMesh.rotation.z += dt * 1.4;
      auraMat.color.setHex(Math.sin(performance.now() * 0.005) > 0 ? 0xffd56b : 0x5ae2ff);
    }

    // Fade hero contact shadow smoothly when airborne or in free-fly
    const csMat = this.contactShadowMesh.material as THREE.MeshBasicMaterial;
    csMat.opacity = this.grounded && !this.inspectMode ? 0.56 : 0.0;

    // Seraphic Wings: fold on ground, hover beats, deep climb strokes, dive tuck, dash flare + wingtip ribbons
    if (this.wingGroup && this.wings) {
      this.wingGroup.visible = this.unlockedFlight && !this.hideWings;
      if (this.wingGroup.visible) {
        const dash = Math.max(this.cutsceneWingFlare, this.aerialDashTimer > 0 ? this.aerialDashTimer / PLAYER_PHYSICS.aerialDashDuration : 0);
        const hs = Math.hypot(this.velocity.x, this.velocity.z);
        this.wings.update(dt, { flying: this.flying, speed: Math.min(1, hs / 24), vy: this.velocity.y, dash });
        if (this.flying && (dash > 0.05 || hs > 20) && this.fx) {
          for (const tip of this.wings.tips) {
            _slashP.copy(tip);
            this.wingGroup.localToWorld(_slashP);
            this.fx.trail(_slashP, dash > 0.05 ? 'HOLY' : 'ARC', dt, { rate: 70, size: 0.3, life: 0.35, jitter: 0.04, smoke: false });
          }
        }
      }
    }
  }
}
