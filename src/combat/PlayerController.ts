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

const _slashP = new THREE.Vector3();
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
  private readonly wingFeathers: THREE.Mesh[] = [];
  private slashArcMesh: THREE.Mesh;
  private slashArcMat: THREE.ShaderMaterial;
  private slashArcTimer = 0;
  /** Set from main.ts: soft particle layer for slash trails. */
  fx: ParticleFX | null = null;
  private slashPalette: FxPalette = 'FIRE';

  // Dodge / Aerial Dash
  private dodgeTimer = 0;
  private dodgeCooldown = 0;
  private readonly dodgeDir = new THREE.Vector3();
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
  /** Camera pitch (CameraController.pitch) so flight climbs/dives where the player looks. */
  camPitch = 0.24;
  private flightBank = 0;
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

  // Parry / Ward
  private parryWindowTimer = 0;
  blocking = false;
  private parryGlowMesh: THREE.Mesh;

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

    // Arcane Ward / Parry sacred rune shield (textured with texMagicRuneCircle — ZERO plain geometric ring!)
    const shieldGeo = new THREE.PlaneGeometry(1.9, 1.9);
    const shieldMat = new THREE.MeshBasicMaterial({
      color: 0xffd24c,
      map: vfxTex?.texMagicRuneCircle ?? null,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.parryGlowMesh = new THREE.Mesh(shieldGeo, shieldMat);
    this.parryGlowMesh.position.set(0, 1.05, 0.72);
    this.animator.root.add(this.parryGlowMesh);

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

  /** Builds 14 articulated curved GLSL glowing golden-cyan Seraphic Plasma Feathers on hero's back! */
  private buildSeraphicWings(): void {
    const group = new THREE.Group();
    const featherShape = new THREE.Shape();
    featherShape.moveTo(0, 0);
    featherShape.bezierCurveTo(0.16, 0.35, 0.14, 1.25, 0, 1.95);
    featherShape.bezierCurveTo(-0.14, 1.25, -0.16, 0.35, 0, 0);
    const geo = new THREE.ShapeGeometry(featherShape, 8);
    // Curve the feather gracefully backward
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      pos.setZ(i, -Math.pow(y * 0.5, 2) * 0.24);
    }
    geo.computeVertexNormals();

    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const mat = new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0xffd56b : 0x52e5ff,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const f = new THREE.Mesh(geo, mat);
        f.position.set(side * (0.14 + t * 0.18), 0.12 - t * 0.22, -0.08);
        const fanAngle = side * (0.48 + t * 1.12);
        f.rotation.set(-0.22 + t * 0.18, side * 0.35, -fanAngle);
        f.scale.setScalar(1.15 - t * 0.36);
        f.userData.baseRotZ = -fanAngle;
        f.userData.side = side;
        f.userData.idx = i;
        this.wingFeathers.push(f);
        group.add(f);
      }
    }
    group.visible = false;
    this.wingGroup = group;
    this.animator.attachWings(group);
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

  /** Attempts to absorb an incoming attack — checks Dodge i-frames, Baseball Perfect Parry, Arcane Ward, and Parents' Grace! */
  receiveAttack(
    damage: number,
    telegraph: 'GOLD' | 'CRIMSON' | 'CYAN',
    attackerPos: THREE.Vector3,
    isProjectile = false,
  ): 'DODGED' | 'PERFECT_PARRY' | 'BLOCKED' | 'PARENTS_GRACE' | 'HIT' {
    if (this.hurtGraceTimer > 0 && damage > 0) return 'DODGED';
    if (this.inspectMode || this.iFrameTimer > 0) {
      if (!this.inspectMode) this.addStylePoints('perfect_dodge', 12);
      return 'DODGED';
    }

    const cfg = DIFFICULTY_TABLE[this.difficulty];

    // Baseball Perfect Parry against GOLD strikes or projectiles
    if (telegraph === 'GOLD' && this.parryWindowTimer > 0) {
      this.parryWindowTimer = 0;
      this.aether = Math.min(this.maxAether, this.aether + cfg.aetherPerParry);
      this.stamina = Math.min(this.maxStamina, this.stamina + 20);
      this.addStylePoints('perfect_parry', 35);
      bus.emit('combat:perfectParry', { position: this.position.clone().add(new THREE.Vector3(0, 1.1, 0)), reflectedProjectile: isProjectile });
      bus.emit('combat:hitstop', { duration: PLAYER_PHYSICS.parrySlowMoDuration, timeScale: PLAYER_PHYSICS.parrySlowMoScale });
      bus.emit('audio:sfx', { name: 'parry_perfect' });
      bus.emit('camera:trauma', { amount: 0.45 });
      return 'PERFECT_PARRY';
    }

    // Arcane Ward Block (non-Crimson only)
    if (telegraph !== 'CRIMSON' && this.blocking && this.stamina >= 10) {
      this.stamina = Math.max(0, this.stamina - PLAYER_PHYSICS.blockStaminaCost);
      this.staminaRegenDelay = cfg.staminaDelay;
      const reduced = Math.round(damage * (1 - PLAYER_PHYSICS.blockDamageReduction));
      this.hp = Math.max(1, this.hp - reduced);
      bus.emit('audio:sfx', { name: 'parry_block' });
      bus.emit('camera:trauma', { amount: 0.25 });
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

    // Timers
    if (this.iFrameTimer > 0) this.iFrameTimer = Math.max(0, this.iFrameTimer - dt);
    if (this.hurtGraceTimer > 0) this.hurtGraceTimer = Math.max(0, this.hurtGraceTimer - dt);
    if (this.dodgeCooldown > 0) this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    if (this.parryWindowTimer > 0) this.parryWindowTimer = Math.max(0, this.parryWindowTimer - dt);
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

      this.animator.root.position.copy(this.position);
      this.animator.root.rotation.y = this.yaw;
      WorldMorphUniforms.uPlayerPos.value.copy(this.position);
      WorldMorphUniforms.uPlayerVel.value.copy(this.velocity);
      const flyHoriz = Math.hypot(this.velocity.x, this.velocity.z);
      if (this.heroRig) {
        this.heroRig.update(flyHoriz, this.velocity.y, this.position.y <= groundY + 0.15, dt);
      } else {
        this.animator.setPose(this.position.y > groundY + 0.5 ? 'fly' : 'idle', 0.4);
        this.animator.update(dt, flyHoriz, 0);
      }
      this.updateVfxOverlays(dt);
      return;
    }

    if (this.controlsLocked || this.hp <= 0) {
      this.animator.root.position.copy(this.position);
      this.animator.root.rotation.y = this.yaw;
      if (this.heroRig) {
        if (this.cutscenePose !== 'none' && this.cutscenePose !== 'standing') {
          this.heroRig.cutscenePose(this.cutscenePose, this.cutscenePoseProgress, dt);
        } else {
          this.heroRig.update(this.cutsceneWalkSpeed, 0, true, dt);
        }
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

    // Handle Parry / Block (Right-Click)
    this.blocking = input.rightMouseDown && this.attackPhase === 'NONE' && this.dodgeTimer <= 0;
    if (input.consumeBuffer('parry') && this.dodgeTimer <= 0) {
      // Allow parry cancel from recovery!
      if (this.attackPhase === 'RECOVERY') this.attackPhase = 'NONE';
      if (this.attackPhase === 'NONE') {
        this.parryWindowTimer = cfg.parryWindowSec;
        this.animator.setPose('parry', 0.25);
      }
    }

    // Movement Input Basis
    const axes = input.getMoveAxes();
    _fwd.copy(camForwardXZ);
    _right.set(-_fwd.z, 0, _fwd.x);
    _moveDir.set(0, 0, 0).addScaledVector(_fwd, axes.z).addScaledVector(_right, axes.x);
    const hasMove = _moveDir.lengthSq() > 0.001;
    if (hasMove) _moveDir.normalize();

    // Handle Dodge-Dash (can cancel ANY melee recovery frame!)
    if (!this.flying && input.consumeBuffer('dodge') && this.dodgeCooldown <= 0 && (this.attackPhase === 'NONE' || this.attackPhase === 'RECOVERY')) {
      if (this.spendStamina(PLAYER_PHYSICS.dodgeStaminaCost)) {
        this.attackPhase = 'NONE';
        this.dodgeTimer = PLAYER_PHYSICS.dodgeDuration;
        this.dodgeCooldown = PLAYER_PHYSICS.dodgeCooldown;
        this.iFrameTimer = PLAYER_PHYSICS.dodgeIFrames;
        if (hasMove) this.dodgeDir.copy(_moveDir);
        else this.dodgeDir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        this.yaw = Math.atan2(this.dodgeDir.x, this.dodgeDir.z);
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
    this.animator.root.position.copy(this.position);
    this.animator.root.rotation.y = this.yaw;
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
      const wantGuard = this.blocking || this.parryWindowTimer > 0 ? 1 : 0;
      this.guardBlend += (wantGuard - this.guardBlend) * Math.min(1, dt * 18);
      if (this.guardBlend > 0.01) this.heroRig.guard(this.guardBlend);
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
      this.slashArcTimer = 0.22;
      this.slashArcMesh.rotation.y = this.activeSwingStage === 2 ? 1.2 : -1.2;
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
        const dmg = Math.round(wpn.baseDamage * frame.damageMult * this.damageMultiplier * this.levelDamageMult);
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
    const sprinting = hasMove && input.isSprinting() && this.stamina > 1 && this.attackPhase === 'NONE';
    if (sprinting) {
      this.stamina = Math.max(0, this.stamina - PLAYER_PHYSICS.sprintStaminaPerSec * dt);
      this.staminaRegenDelay = DIFFICULTY_TABLE[this.difficulty].staminaDelay;
    }

    if (this.dodgeTimer > 0) {
      this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);
      // Front-loaded burst: full 18 m/s, eases to run speed in the last 30% so recovery blends instead of sliding.
      const k = this.dodgeTimer / PLAYER_PHYSICS.dodgeDuration;
      const spd = PLAYER_PHYSICS.walkSpeed + (PLAYER_PHYSICS.dodgeSpeed - PLAYER_PHYSICS.walkSpeed) * Math.min(1, k / 0.3);
      this.velocity.x = this.dodgeDir.x * spd;
      this.velocity.z = this.dodgeDir.z * spd;
      _slashP.copy(this.position).y += 0.9;
      this.fx?.trail(_slashP, 'ARC', dt, { rate: 90, size: 0.5, life: 0.22, jitter: 0.35, smoke: false });
      _slashP.y += 0.5;
      this.fx?.trail(_slashP, 'HOLY', dt, { rate: 40, size: 0.35, life: 0.18, jitter: 0.5, smoke: false });
    } else if (this.attackPhase === 'NONE') {
      const targetSpd = (sprinting ? PLAYER_PHYSICS.sprintSpeed : PLAYER_PHYSICS.walkSpeed) * (1 + speedBonus);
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
          // Landing compression is handled by HeroRig; add a dust puff + thud scaled by impact.
          this.fx?.groundRing(this.position, 'DARK', 0.6 + Math.min(1.2, -this.airPeakVy * 0.06), { count: 14, size: 0.5, life: 0.45 });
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
    // Spacebar = Aerial Dash Surge (42 m/s exponential decay, FOV surge, sonic ring, i-frames!)
    if (input.consumeBuffer('jump') && this.aerialDashTimer <= 0 && this.spendStamina(PLAYER_PHYSICS.aerialDashStamina)) {
      this.aerialDashTimer = PLAYER_PHYSICS.aerialDashDuration;
      this.iFrameTimer = PLAYER_PHYSICS.aerialDashIFrames;
      if (hasMove) this.aerialDashDir.copy(moveDir);
      else this.aerialDashDir.set(Math.sin(this.yaw), 0.12, Math.cos(this.yaw)).normalize();
      if (input.keys.has('KeyE')) this.aerialDashDir.y += 0.5;
      if (input.keys.has('KeyC')) this.aerialDashDir.y -= 0.45;
      this.aerialDashDir.normalize();
      this.yaw = Math.atan2(this.aerialDashDir.x, this.aerialDashDir.z);
      bus.emit('camera:fovSurge', { delta: 15, duration: 0.44 });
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
      let vy = 0;
      if (input.keys.has('KeyE')) vy += PLAYER_PHYSICS.flightVerticalSpeed;
      if (input.keys.has('KeyC')) vy -= PLAYER_PHYSICS.flightVerticalSpeed;
      const tx = hasMove ? moveDir.x * PLAYER_PHYSICS.flightCruiseSpeed : 0;
      const tz = hasMove ? moveDir.z * PLAYER_PHYSICS.flightCruiseSpeed : 0;
      const lerp = Math.min(1, dt * 6.5);
      this.velocity.x += (tx - this.velocity.x) * lerp;
      this.velocity.y += (vy - this.velocity.y) * lerp;
      this.velocity.z += (tz - this.velocity.z) * lerp;
      if (hasMove) this.lerpYaw(Math.atan2(moveDir.x, moveDir.z), dt * 8);
    }

    this.position.addScaledVector(this.velocity, dt);
    this.position.x = THREE.MathUtils.clamp(this.position.x, -195, 195);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -195, 195);
    this.position.y = Math.min(165, this.position.y);

    const groundY = terrain.getTerrainHeight(this.position.x, this.position.z, this.position.y);
    if (this.position.y <= groundY + 0.15 && this.velocity.y < 0) {
      this.position.y = groundY;
      this.velocity.y = 0;
      this.flying = false;
      this.grounded = true;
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

    // Parry / Ward glow
    const shieldMat = this.parryGlowMesh.material as THREE.MeshBasicMaterial;
    const shieldAlpha = this.parryWindowTimer > 0 ? 0.9 : this.blocking ? 0.42 : 0;
    shieldMat.opacity += (shieldAlpha - shieldMat.opacity) * Math.min(1, dt * 18);
    this.parryGlowMesh.scale.setScalar(this.parryWindowTimer > 0 ? 1.18 : 0.95);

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

    // Seraphic Wings animation: flare wider on acceleration/boost, tuck gracefully during dives!
    if (this.wingGroup) {
      this.wingGroup.visible = this.unlockedFlight;
      if (this.wingGroup.visible) {
        const t = performance.now() * 0.004;
        const speedMag = this.velocity.length();
        const dashFlare = this.aerialDashTimer > 0 ? 0.45 : Math.min(0.28, speedMag * 0.012);
        const diveTuck = this.flying && this.velocity.y < -3 ? -0.28 : 0;
        const flapAmp = this.flying ? 0.36 : 0.1;
        const flapSpeed = this.flying ? 3.2 : 0.95;
        for (let i = 0; i < this.wingFeathers.length; i++) {
          const f = this.wingFeathers[i];
          const side = f.userData.side as number;
          const idx = f.userData.idx as number;
          const baseZ = f.userData.baseRotZ as number;
          f.rotation.z = baseZ + side * (Math.sin(t * flapSpeed - idx * 0.22) * flapAmp + diveTuck - dashFlare * 0.5);
          f.scale.setScalar((1.22 - idx * 0.06) * (1 + dashFlare * 0.55));
        }
      }
    }
  }
}
