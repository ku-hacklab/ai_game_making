import * as THREE from 'three';
import { Engine } from './core/Engine';
import { InputManager } from './core/InputManager';
import { saveSystem } from './core/SaveSystem';
import { bus } from './core/EventBus';
import { bakeAllTextures } from './shaders/TextureBaker';
import { bakeVFXTextures } from './shaders/VFXTextureBaker';
import { AssetManager } from './core/AssetManager';
import { TerrainSystem } from './world/TerrainSystem';
import { WorldBuilder } from './world/WorldBuilder';
import { CitadelDressing } from './world/CitadelDressing';
import { RoadsideDressing } from './world/RoadsideDressing';
import { tickBotanical } from './world/Botanical';
import { WorldInteractivity } from './world/WorldInteractivity';
import { FoliageAndClutter } from './world/FoliageAndClutter';
import { RiverWater } from './world/RiverWater';
import { AtmosphereSystem } from './world/AtmosphereSystem';
import { PlayerController, type CombatTarget } from './combat/PlayerController';
import { CameraController } from './combat/CameraController';
import { MeshSlicer } from './combat/MeshSlicer';
import { SpellSystem } from './combat/SpellSystem';
import { TimeReverseSystem } from './combat/TimeReverseSystem';
import { DualWispGuide } from './entities/DualWispGuide';
import { EnemyBase } from './entities/EnemyBase';
import { EnemyManager } from './entities/EnemyManager';
import { BossRig } from './entities/BossRig';
import { BossFrostfang } from './entities/BossFrostfang';
import { BossMantis } from './entities/BossMantis';
import { BossPhoenix } from './entities/BossPhoenix';
import { BossIgnisRex } from './entities/BossIgnisRex';
import { StoryDirector } from './narrative/StoryDirector';
import { DIALOGUE } from './narrative/DialogueScript';
import { AudioEngine } from './audio/AudioEngine';
import { VFXManager } from './vfx/VFXManager';
import { StoryOverlay } from './ui/StoryOverlay';
import { Hud } from './ui/Hud';
import { Tutorial } from './ui/Tutorial';
import { DIFFICULTY_TABLE } from './combat/CombatConstants';
import { keepOnBridge, onBridge } from './world/StoneBridge';
import { HudBridge } from './ui/HudBridge';
import { Menus } from './ui/Menus';
import { PerfOverlay } from './ui/PerfOverlay';
import { Inventory } from './game/Inventory';
import { Progression } from './game/Progression';
import { LootSystem } from './game/LootSystem';
import { ChestSystem } from './game/ChestSystem';
import { RoamerSpawner } from './entities/RoamerSpawner';
import { InventoryUI } from './ui/InventoryUI';
import type { MapPoint } from './ui/Minimap';
import { WorldMorphUniforms } from './shaders/WorldMorphInjector';
import {
  createMoltenSeamMaterial, createSlashRibbonMaterial, createSacredRuneMaterial, createShockwaveErodeMaterial,
  createFireTongueMaterial, createVoidRiftTearMaterial, createIceFresnelMaterial, createPhoenixFlameMaterial, createMachConeMaterial,
} from './shaders/SpellShaders';
import { WATERFALL_POS, ZONES } from './world/WorldMapConfig';

const _camFwd = new THREE.Vector3();
const _sunDir = new THREE.Vector3(0.45, 0.72, 0.35).normalize();
const _mouseDelta = { x: 0, y: 0 };
const ZONE_LORE = [
  'Home, before the ash.',
  'A frozen river and the drake that guards it.',
  'An ancient forest, cursed and whispering.',
  'Stone shards hanging in a broken sky.',
  'The citadel that floats on embers.',
];

function showWebGLError(): void {
  const err = document.getElementById('err');
  if (err) err.style.display = 'grid';
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLElement;

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    showWebGLError();
  });

  const saved = saveSystem.current;
  const engine = new Engine(canvas, saved.quality);
  const input = new InputManager(canvas);
  input.sensitivity = saved.mouseSensitivity;
  const audio = new AudioEngine();
  audio.setVolume(saved.masterVolume);
  if (import.meta.env.DEV) void import('./dev/SfxBoard').then((m) => m.installSfxBoard(audio));

  const textures = bakeAllTextures();
  const assets = new AssetManager(textures);
  const terrain = new TerrainSystem(textures);
  engine.scene.add(terrain.mesh);

  const overlay = new StoryOverlay(uiRoot);
  let hudBridge!: HudBridge;
  const perf = new PerfOverlay(uiRoot);
  engine.onStatsUpdate = (s) => perf.update(s);

  let player!: PlayerController;
  let cameraCtrl!: CameraController;
  let wisps!: DualWispGuide;
  let story!: StoryDirector;
  let vfx!: VFXManager;
  let interactivity!: WorldInteractivity;
  let clutter!: FoliageAndClutter;
  let worldBuilder!: WorldBuilder;
  let citadelDressing: CitadelDressing | null = null;
  let roadsideDressing: RoadsideDressing | null = null;
  let river!: RiverWater;
  let atmosphere!: AtmosphereSystem;
  let enemyMgr!: EnemyManager;
  let slicer!: MeshSlicer;
  let spells!: SpellSystem;
  let timeReverse!: TimeReverseSystem;
  let bossFrostfang!: BossFrostfang;
  let bossMantis!: BossMantis;
  let bossPhoenix!: BossPhoenix;
  let bossIgnisRex!: BossIgnisRex;
  let inventory!: Inventory;
  let inventoryUI!: InventoryUI;
  let progression!: Progression;
  let lootSystem!: LootSystem;
  let chestSystem!: ChestSystem;
  let roamerSpawner!: RoamerSpawner;

  const allEnemies: EnemyBase[] = [];
  const allBosses: EnemyBase[] = [];

  const countDefeatedBosses = () => {
    let n = 0;
    if (bossFrostfang.defeated) n++;
    if (bossMantis.defeated) n++;
    if (bossPhoenix.defeated) n++;
    if (bossIgnisRex.defeated) n++;
    return n;
  };

  const applySavedDefeatedBosses = (defeatedIds: readonly string[]) => {
    const set = new Set(defeatedIds);
    const apply = (boss: BossFrostfang | BossMantis | BossPhoenix | BossIgnisRex, id: string) => {
      if (set.has(id)) {
        boss.defeated = true;
        boss.alive = false;
        boss.animator.root.visible = false;
      } else {
        boss.defeated = false;
      }
    };
    apply(bossFrostfang, 'boss_frostfang');
    apply(bossMantis, 'boss_mantis');
    apply(bossPhoenix, 'boss_phoenix');
    apply(bossIgnisRex, 'boss_ignis_rex');
    bossFrostfang.resetFight();
    bossMantis.resetFight();
    bossPhoenix.resetFight();
    bossIgnisRex.resetFight(worldBuilder);
  };

  const resetAllBosses = (clearDefeated = false) => {
    if (clearDefeated) {
      bossFrostfang.defeated = false;
      bossMantis.defeated = false;
      bossPhoenix.defeated = false;
      bossIgnisRex.defeated = false;
    }
    bossFrostfang.resetFight();
    bossMantis.resetFight();
    bossPhoenix.resetFight();
    bossIgnisRex.resetFight(worldBuilder);
  };

  const menus = new Menus(uiRoot, {
    onNewGame: () => {
      audio.unlock();
      saveSystem.resetForNewGame(true);
      menus.setPaused(false);
      engine.paused = false;
      menus.showTitle(false);
      player.inspectMode = false;
      overlay.setInspectModeActive(false);
      player.difficulty = saveSystem.current.difficulty;
      player.bossesDefeated = 0;
      player.level = 1;
      player.levelDamageMult = 1.0;
      player.unlockedIce = false;
      player.unlockedCleave = false;
      player.unlockedPhoenix = false;
      player.unlockedFlight = false;
      player.unlockedTimeReverse = false;
      player.cutscenePose = 'none';
      player.cutsceneWalkSpeed = 0;
      player.interiorBounds = null;
      inventory.reset();
      progression.reset();
      chestSystem.reset();
      lootSystem.clearAll();
      roamerSpawner.despawnAll();
      player.equipWeapon(0);
      player.setWeaponVisible(false);
      player.recomputeStats(true);
      player.flasks = inventory.count('flask');
      interactivity.restoreAll();
      terrain.restoreGashes();
      slicer.clearAll();
      enemyMgr.clearProjectiles();
      timeReverse.clear();
      resetAllBosses(true);
      input.enabled = true;
      input.requestPointerLock();
      overlay.setInspectButtonVisible(true);
      story.startAct0Morning();
    },
    onContinue: () => {
      audio.unlock();
      menus.showTitle(false);
      const s = saveSystem.current;
      applySavedDefeatedBosses(s.defeatedBosses);
      progression.setState(s.level, s.xp);
      chestSystem.loadOpened(s.openedChests);
      player.difficulty = s.difficulty;
      player.bossesDefeated = countDefeatedBosses();
      player.level = progression.level;
      player.levelDamageMult = progression.damageMult;
      player.unlockedIce = s.unlockedIce;
      player.unlockedCleave = s.unlockedCleave;
      player.unlockedPhoenix = s.unlockedPhoenix;
      player.unlockedFlight = s.unlockedFlight;
      player.unlockedTimeReverse = s.unlockedTimeReverse;
      player.equipWeapon(s.weaponTier);
      player.recomputeStats(true);
      player.flasks = inventory.count('flask');
      input.enabled = true;
      input.requestPointerLock();
      overlay.setInspectButtonVisible(true);
      if (s.act === 0) story.startAct0Morning();
      else story.enterJourneyAtZone(s.shrineZone);
    },
    onResume: () => {
      menus.setPaused(false);
      hudBridge.setPaused(false);
      engine.paused = false;
      input.clear();
      input.enabled = true;
      input.requestPointerLock();
    },
    onOpenInventory: () => {
      hudBridge.setPaused(true);
      inventoryUI?.toggle();
    },
    onReturnTitle: () => {
      menus.setPaused(false);
      hudBridge.setPaused(false);
      engine.paused = false;
      input.clear();
      input.enabled = false;
      input.releasePointerLock();
      player.inspectMode = false;
      overlay.setInspectModeActive(false);
      overlay.setInspectButtonVisible(false);
      menus.showTitle(true);
      story.enterTitleMode();
    },
    onEnterFreeRoam: () => {
      input.enabled = true;
      input.requestPointerLock();
      story.enterFreeRoam();
    },
    onQualityChange: (q) => {
      engine.setQuality(q);
      saveSystem.save({ quality: q });
    },
    onDifficultyChange: (d) => {
      saveSystem.save({ difficulty: d });
      if (player) {
        player.difficulty = d;
        player.recomputeStats(false);
      }
    },
    onSensitivityChange: (v) => {
      input.sensitivity = v;
      saveSystem.save({ mouseSensitivity: v });
    },
    onVolumeChange: (v) => {
      audio.setVolume(v);
      saveSystem.save({ masterVolume: v });
    },
  });

  // Step Zero: Preload all 19 discovered Tripo .glb assets
  await assets.preloadAll((p) => {
    menus.updateLoading(p.loaded, p.total, p.currentKey);
  });

  // Bake all procedural VFX texture atlases ONCE at startup (ZERO runtime FBM loops!)
  const vfxTextures = bakeVFXTextures();

  // Build Complete 5-Zone World, Dense Foliage/Clutter, Water, Atmosphere, Interactivity, Mobs, Slicer, Spells, Time Reverse & All 4 Bosses
  vfx = new VFXManager(engine.scene, textures, vfxTextures);
  vfx.bindDirector(engine, audio);
  interactivity = new WorldInteractivity(engine.scene, assets, vfx);
  clutter = new FoliageAndClutter(engine.scene, terrain, textures);
  worldBuilder = new WorldBuilder(engine.scene, assets, terrain, interactivity, clutter, textures);
  // Zone 4 Gothic sky-cathedral + Chrono Relic sanctuary dressing (visual only, streams with Zone 4)
  citadelDressing = new CitadelDressing(textures, assets);
  worldBuilder.addToZone(4, citadelDressing.group);
  // Roadside + Zones 1–3 dressing (visual only, one group per zone)
  roadsideDressing = new RoadsideDressing(terrain, textures, assets);
  roadsideDressing.zoneGroups.forEach((g, i) => worldBuilder.addToZone(i, g));
  river = new RiverWater(engine.scene, terrain, textures);
  atmosphere = new AtmosphereSystem(engine.scene, textures);
  enemyMgr = new EnemyManager(engine.scene, assets, terrain, vfx);
  slicer = new MeshSlicer(engine.scene, terrain, vfx);
  spells = new SpellSystem(engine.scene, engine, input, audio, terrain, river, interactivity, vfx, slicer, textures);

  bossFrostfang = new BossFrostfang(engine.scene, assets, terrain, vfx);
  bossMantis = new BossMantis(engine.scene, assets, terrain, vfx);
  bossPhoenix = new BossPhoenix(engine.scene, assets, terrain, vfx);
  bossIgnisRex = new BossIgnisRex(engine.scene, assets, vfx);

  bossFrostfang.onSpawnProjectile = (p) => enemyMgr.addExternalProjectile(p);
  bossMantis.onSpawnProjectile = (p) => enemyMgr.addExternalProjectile(p);
  bossPhoenix.onSpawnProjectile = (p) => enemyMgr.addExternalProjectile(p);
  bossIgnisRex.onSpawnProjectile = (p) => enemyMgr.addExternalProjectile(p);

  roamerSpawner = new RoamerSpawner(engine.scene, assets, vfx, (p) => enemyMgr.addExternalProjectile(p));
  allBosses.push(bossFrostfang, bossMantis, bossPhoenix, bossIgnisRex);
  allEnemies.push(...enemyMgr.enemies, ...roamerSpawner.pool, ...allBosses);
  timeReverse = new TimeReverseSystem(allBosses.length);

  spells.onSliceConstructs = (center, radius) => {
    return bossPhoenix.sliceNearbyObelisks(center, radius);
  };
  spells.onIceCoreCheck = (center, radius) => {
    bossIgnisRex.checkIceCoreHit(center, radius);
  };

  player = new PlayerController(engine.scene, assets, textures.contactShadow, vfxTextures);
  player.fx = vfx.fx;
  player.difficulty = saved.difficulty;

  // Integrate teammate's persistent medieval Inventory & Equipment Panel ([I])
  inventory = new Inventory();
  if (import.meta.env.DEV) Object.assign(window, { inventory, player, enemyMgr, allBosses, engine, terrain, vfx, spells });

  const syncInventoryToPlayer = () => {
    const wpnMap: Record<string, 0 | 1 | 2 | 3> = {
      wpn_0_club: 0,
      wpn_1_frost_club: 1,
      wpn_2_rift_blade: 2,
      wpn_3_solar_greatsword: 3,
    };
    const wTier = wpnMap[inventory.equippedWeapon ?? 'wpn_0_club'] ?? 0;
    if (player.weaponTier !== wTier) {
      player.equipWeapon(wTier);
    }
    player.bonusMaxStamina = inventory.has('charm') ? 10 : 0;
    player.damageMultiplier = inventory.damage > 0 && inventory.equippedWeapon
      ? inventory.damage / Math.max(1, player.currentWeapon.baseDamage)
      : 1.0;
    player.recomputeStats(false);
    // Single source of truth for Ember Flask count (Inventory)
    player.flasks = inventory.count('flask');
  };

  player.onConsumeFlask = () => inventory.remove('flask', 1);

  progression = new Progression(saved.level, saved.xp);
  progression.onStateChanged = (level, xp, leveledUp) => {
    player.level = level;
    player.levelDamageMult = progression.damageMult;
    player.recomputeStats(leveledUp);
    if (leveledUp) {
      vfx.spawnRing(player.position, 0xffe09e, 0.8, 8.5, 0.55);
      vfx.flashSpellLight(player.position, 0xffe09e, 24, 30, 0.45);
    }
    saveSystem.save({ level, xp, hasPlayed: true });
  };
  player.level = progression.level;
  player.levelDamageMult = progression.damageMult;

  lootSystem = new LootSystem(engine.scene, inventory, progression, vfx);
  chestSystem = new ChestSystem(engine.scene, terrain, inventory, progression, vfx, saved.openedChests);
  bus.on('chest:opened', () => {
    saveSystem.save({ openedChests: chestSystem.getOpenedIds(), hasPlayed: true });
  });

  const hud = new Hud(canvas, () => inventoryUI.toggle());
  const tutorial = new Tutorial(document.getElementById('hud')!);
  hudBridge = new HudBridge(hud, inventory);
  inventoryUI = new InventoryUI(inventory, canvas, (open) => {
    hudBridge.setPaused(open);
    engine.paused = open;
    input.clear();
    input.enabled = !open;
    if (!open) input.requestPointerLock();
  });
  inventory.onChange(syncInventoryToPlayer);
  syncInventoryToPlayer();
  cameraCtrl = new CameraController(engine.camera, terrain);
  if (import.meta.env.DEV) Object.assign(window, { cameraCtrl });
  wisps = new DualWispGuide(engine.scene, textures, (x, z, y) => terrain.getTerrainHeight(x, z, y));
  story = new StoryDirector(engine.scene, assets, terrain, player, cameraCtrl, wisps, vfx);
  if (import.meta.env.DEV) Object.assign(window, { story, input });
  if (import.meta.env.DEV) void Promise.all([import('./dev/Teaser'), import('./dev/TeaserShots')]).then(([t, s]) => t.installTeaser(s.createCtx()));

  bossIgnisRex.onTriggerParentsClimax = (ignisPos) => {
    story.triggerParentsSacrificeClimax(ignisPos);
  };
  {
    const limbs = (bossIgnisRex.animator as { limbs?: unknown }).limbs;
    story.setOutroDragon(bossIgnisRex.animator.root, limbs instanceof BossRig ? limbs : null);
  }
  bus.on('vfx:radialShock', ({ position, strength, duration }) => engine.triggerRadialShockwave(position, strength, duration));
  story.onDragonAsh = () => {
    bossIgnisRex.animator.root.visible = false;
  };

  story.onHudVisibleChange = (v) => {
    hudBridge.setVisible(v);
    overlay.setXpBarVisible(v);
  };
  story.onShowCredits = (v) => menus.showCredits(v);
  story.onStoryMorphTarget = (morph) => {
    atmosphere.storyMorphOverride = morph;
  };
  story.onGrantStarterClub = () => {
    inventory.equipWeapon('wpn_0_club');
    player.equipWeapon(0);
    player.setWeaponVisible(true);
  };
  story.onSaveProgress = () => {
    const defeated: string[] = [];
    if (bossFrostfang.defeated) defeated.push('boss_frostfang');
    if (bossMantis.defeated) defeated.push('boss_mantis');
    if (bossPhoenix.defeated) defeated.push('boss_phoenix');
    if (bossIgnisRex.climaxTriggered) defeated.push('boss_ignis_rex');
    saveSystem.save({
      act: story.stage === 'FREE_ROAM' || story.stage === 'ENDING_ORBIT' ? 5 : 1,
      shrineZone: atmosphere.currentZoneId,
      defeatedBosses: defeated,
      weaponTier: player.weaponTier,
      level: progression.level,
      xp: progression.xp,
      openedChests: chestSystem.getOpenedIds(),
      unlockedIce: player.unlockedIce,
      unlockedCleave: player.unlockedCleave,
      unlockedPhoenix: player.unlockedPhoenix,
      unlockedFlight: player.unlockedFlight,
      unlockedTimeReverse: player.unlockedTimeReverse,
      hasPlayed: true,
    });
  };

  // Wire Dimension Cleave drag-line UI + 3D razor laser-plane preview & execution
  input.onSliceLinesChanged = (lines, active) => {
    overlay.renderSlicePreview(lines, active);
    spells.updatePreviewLasers(lines, active);
  };
  input.onSliceRelease = (lines) => {
    overlay.renderSlicePreview([], null);
    spells.executeDimensionCleave(lines, player, allEnemies, enemyMgr);
  };

  player.onCastSpell = (slot) => {
    spells.castSlot(slot, player, allEnemies, enemyMgr);
  };

  // Aerial dash: the white mach-cone / ring / spark burst was removed by request — only subtle speed lines
  player.onAerialDash = () => {
    engine.triggerSpeedLines(0.7, 0.35);
  };

  // [E] Interact / Chest Open / Soul-Steal Execution / Shrine Rest
  player.onInteractPressed = () => {
    if (story.handleInteract()) return;
    if ((story.stage === 'JOURNEY' || story.stage === 'FREE_ROAM') && chestSystem.tryOpenNear(player.position)) return;

    if (bossFrostfang.executable && player.position.distanceTo(bossFrostfang.position) < 9.0) {
      bossFrostfang.completeSoulSteal();
      player.bossesDefeated = countDefeatedBosses();
      player.unlockedIce = true;
      inventory.grantBossLoot('frostfang');
      inventory.equipWeaponIfStronger('wpn_1_frost_club');
      inventory.equipOrb(1, 'glacial');
      player.recomputeStats(true);
      inventory.refillFlasks(player.maxFlasks);
      wisps.setObjective(ZONES[2].shrinePos);
      bus.emit('audio:music', { state: 'EXPLORATION', zoneId: 1 });
      bus.emit('story:objective', { text: 'Unlocked [1] Glacial Sovereign & Frostfang Maul! Head North to Cursed Ancient Forest.' });
      story.onSaveProgress?.();
      return;
    }

    if (bossMantis.executable && player.position.distanceTo(bossMantis.position) < 9.0) {
      bossMantis.completeSoulSteal();
      player.bossesDefeated = countDefeatedBosses();
      player.unlockedCleave = true;
      inventory.grantBossLoot('mantis');
      inventory.equipWeaponIfStronger('wpn_2_rift_blade');
      inventory.equipOrb(2, 'cleave');
      player.recomputeStats(true);
      inventory.refillFlasks(player.maxFlasks);
      wisps.setObjective(worldBuilder.wingPedestalPos);
      bus.emit('audio:music', { state: 'EXPLORATION', zoneId: 2 });
      bus.emit('story:subtitle', DIALOGUE.afterBoss2);
      bus.emit('story:objective', { text: 'Unlocked [2] Dimension Cleave & Rift Blade! Approach the Shrine of the First Dawn at the East Chasm.' });
      story.onSaveProgress?.();
      return;
    }

    // Interact [E] with Shrine of the First Dawn / Winged Cliff Pedestal after defeating Boss 2
    if (bossMantis.defeated && !player.unlockedFlight && player.position.distanceTo(worldBuilder.wingPedestalPos) < 9.0) {
      story.triggerWingAwakeningCutscene();
      return;
    }

    if (bossPhoenix.executable && player.position.distanceTo(bossPhoenix.position) < 10.0) {
      bossPhoenix.completeSoulSteal();
      player.bossesDefeated = countDefeatedBosses();
      player.unlockedPhoenix = true;
      player.unlockedFlight = true;
      inventory.grantBossLoot('phoenix');
      inventory.equipWeaponIfStronger('wpn_3_solar_greatsword');
      inventory.equipOrb(3, 'phoenix');
      player.recomputeStats(true);
      inventory.refillFlasks(player.maxFlasks);
      wisps.setObjective(ZONES[4].shrinePos);
      bus.emit('audio:music', { state: 'ASCENSION_REBIRTH' });
      bus.emit('vfx:comboBanner', {
        title: 'SOLAR-ASCENDED WINGS',
        subtitle: 'UNLOCKED [3] PHOENIX INFERNO & SOLAR GREATSWORD — ASCEND TO FLOATING CITADEL',
        color: '#ffd24c',
      });
      bus.emit('story:objective', { text: 'Unlocked [3] Phoenix Inferno & Solar Greatsword! Soar upward to the Floating Ash Citadel ([F] Fly).' });
      story.onSaveProgress?.();
      return;
    }

    for (const s of worldBuilder.shrines) {
      if (player.position.distanceTo(s.position) < 5.5) {
        player.restAtShrine();
        inventory.refillFlasks(player.maxFlasks);
        bus.emit('shrine:rested', { zoneId: s.zoneId, position: s.position });
        saveSystem.save({ shrineZone: s.zoneId, hasPlayed: true });
        return;
      }
    }
  };

  player.onMeleeHitCallback = (target, comboIdx, isHeavy, damage) => {
    hudBridge.meleeHit(damage);
    story.onMeleeHitTarget(target.id, comboIdx);
    const hitPos = target.position.clone().add(new THREE.Vector3(0, target.height * 0.5, 0));
    const wpnCol = player.currentWeapon.trailColor;
    const isClub = player.weaponTier <= 1;
    if (isClub) {
      // Restrained grounded club impact: small subtle sparks/dust, NO oversized rings/blackout/scorch decals
      const clubSparkCol = player.weaponTier === 1 ? 0xb8e8ff : 0xeadbc8;
      vfx.spawnSparks(hitPos, clubSparkCol, isHeavy ? 8 : 4, isHeavy ? 9 : 6, 0.55, 0.26, -15);
    } else {
      vfx.spawnSparks(hitPos, wpnCol, isHeavy ? 42 : 16, isHeavy ? 18 : 11, isHeavy ? 1.3 : 0.9, 0.45, -15);
    }
    // Check frozen crystal shatter on melee strike!
    if (target instanceof EnemyBase && target.isFrozen) {
      target.frozenTimer = 0;
      vfx.spawnCrystalShards(hitPos, 50, 20, 0x9eeeff);
      vfx.flashSpellLight(hitPos, 0x52e0ff, 34, 46, 0.55);
      vfx.triggerImpact('HEAVY', hitPos);
      bus.emit('audio:sfx', { name: 'ice_shatter' });
    }
    if (isHeavy) {
      if (isClub) {
        vfx.spawnClouds(player.position, 0xd8c8b0, 4, 4.5, 0.6, 1.5, 0.45, 1.2);
        interactivity.affectArea(player.position, 4.2, 'TOPLE', player.position);
      } else {
        vfx.triggerImpact('LIGHT', player.position);
        vfx.spawnRing(player.position, wpnCol, 0.8, 12.5, 0.44);
        vfx.spawnClouds(player.position, 0xd8c8b0, 14, 8, 1.0, 3.2, 0.75, 1.5);
        vfx.spawnScorchDecal(player.position, 1.35, 8.0);
        vfx.flashSpellLight(hitPos, wpnCol, 22, 34, 0.35);
        interactivity.affectArea(player.position, 5.2, 'TOPLE', player.position);
      }
    }
  };

  player.onWaterStep = (pos, isFlyingWake) => {
    vfx.spawnRing(new THREE.Vector3(pos.x, 0.08, pos.z), 0xaee8ff, 0.4, isFlyingWake ? 4.2 : 2.2, 0.45);
    vfx.spawnBurst(new THREE.Vector3(pos.x, 0.25, pos.z), 0xc8f0ff, isFlyingWake ? 10 : 6, 4.5, 0.45, 0.45, -11);
    engine.triggerWaterDrops(isFlyingWake ? 0.55 : 0.75);
    bus.emit('audio:sfx', { name: 'water_splash', intensity: isFlyingWake ? 0.5 : 0.7 });
  };

  // Global Event Bus + Judge Showcase Hotkeys (F5–F9, R)
  let hitStopTimer = 0;
  bus.on('combat:hitstop', ({ duration, timeScale }) => {
    hitStopTimer = Math.max(hitStopTimer, duration);
    engine.timeScale = timeScale ?? 0.08;
  });
  bus.on('camera:trauma', ({ amount }) => cameraCtrl.addTrauma(amount));
  bus.on('camera:fovSurge', ({ delta, duration }) => cameraCtrl.triggerFovSurge(delta, duration));
  bus.on('combat:playerDamaged', () => engine.triggerDamageFlash(0.85));
  bus.on('combat:parentsGrace', ({ position }) => {
    engine.triggerGraceFlash(0.95);
    wisps.triggerParentsGraceDome(position);
  });
  bus.on('vfx:impactFrame', ({ blackoutMs, invertMs, bloomBoost }) =>
    engine.triggerImpactFrame(blackoutMs, invertMs, bloomBoost),
  );
  bus.on('system:quality', ({ quality }) => {
    engine.setQuality(quality);
    saveSystem.save({ quality });
  });
  bus.on('system:restoreScenery', () => {
    interactivity.restoreAll();
    terrain.restoreGashes();
    slicer.clearAll();
    bus.emit('story:subtitle', {
      speaker: 'Chrono Pulse',
      text: 'All sliced, burned, and fallen scenery restored.',
      duration: 2.5,
      color: '#6be8ff',
    });
  });

  // F5–F8 Judge Showcase Warps with exact progressive loadout unlocks!
  bus.on('system:warp', ({ zoneId }) => overlay.transition(ZONES[zoneId].name, ZONE_LORE[zoneId] ?? '', () => {
    audio.unlock();
    menus.showTitle(false);
    menus.setPaused(false);
    engine.paused = false;
    input.enabled = true;
    input.requestPointerLock();
    overlay.setInspectButtonVisible(true);

    player.bossesDefeated = Math.max(0, zoneId - 1);
    player.unlockedIce = zoneId >= 2;
    player.unlockedCleave = zoneId >= 3;
    player.unlockedPhoenix = zoneId >= 4;
    player.unlockedFlight = zoneId >= 3; // Seraphic Wings already unlocked for Zone 3 Phoenix aerial duel (F7)!
    player.unlockedTimeReverse = zoneId >= 4;
    const tier = Math.min(3, Math.max(0, zoneId - 1)) as 0 | 1 | 2 | 3;
    const wpnIds = ['wpn_0_club', 'wpn_1_frost_club', 'wpn_2_rift_blade', 'wpn_3_solar_greatsword'] as const;
    if (zoneId >= 2) { inventory.grantBossLoot('frostfang'); inventory.equipOrb(1, 'glacial'); }
    if (zoneId >= 3) { inventory.grantBossLoot('mantis'); inventory.equipOrb(2, 'cleave'); }
    if (zoneId >= 4) { inventory.grantBossLoot('phoenix'); inventory.equipOrb(3, 'phoenix'); inventory.grantBossLoot('ignis_rex'); inventory.equipOrb(4, 'chrono'); }
    inventory.equipWeapon(wpnIds[tier]);
    player.equipWeapon(tier);
    player.recomputeStats(true);
    // Revive ONLY the target zone's boss for demo showcase and DO NOT overwrite real SaveData!
    if (zoneId === 1) { bossFrostfang.defeated = false; bossFrostfang.resetFight(); }
    else if (zoneId === 2) { bossMantis.defeated = false; bossMantis.resetFight(); }
    else if (zoneId === 3) { bossPhoenix.defeated = false; bossPhoenix.resetFight(); }
    else if (zoneId === 4) { bossIgnisRex.defeated = false; bossIgnisRex.resetFight(worldBuilder); }
    story.enterJourneyAtZone(zoneId);
    const targetZone = ZONES[zoneId];
    wisps.setObjective(targetZone.arenaCenter ?? targetZone.shrinePos);
    bus.emit('story:objective', { text: `SHOWCASE WARP — ${targetZone.name}` });
  }));

  // F9 Judge Showcase: Trigger Ignis Rex Parents' Sacrifice Twist & HOLD [T] Chrono Rebirth Ending!
  bus.on('system:triggerClimax', () => overlay.transition('The Last Ember', 'Ignis Rex awaits above the ashes.', () => {
    audio.unlock();
    menus.showTitle(false);
    menus.setPaused(false);
    engine.paused = false;
    input.enabled = true;
    player.unlockedIce = true;
    player.unlockedCleave = true;
    player.unlockedPhoenix = true;
    player.unlockedFlight = true;
    player.unlockedTimeReverse = true;
    player.equipWeapon(3);
    {
      const limbs = (bossIgnisRex.animator as { limbs?: unknown }).limbs;
      story.setOutroDragon(bossIgnisRex.animator.root, limbs instanceof BossRig ? limbs : null);
    }
    bossIgnisRex.positionForClimax();
    story.triggerParentsSacrificeClimax(bossIgnisRex.position);
  }));

  const toggleWorldInspect = () => {
    if (story.stage === 'TITLE') return;
    // Free-fly unlocks the hero and the camera, which breaks a running cutscene
    if (story.inCutscene && !player.inspectMode) return;
    player.inspectMode = !player.inspectMode;
    overlay.setInspectModeActive(player.inspectMode);
    if (player.inspectMode) {
      player.controlsLocked = false;
      cameraCtrl.setGameplayMode(player.position);
      bus.emit('story:letterbox', { active: false });
      bus.emit('story:subtitle', {
        speaker: 'World Inspect',
        text: 'Free-Fly Inspection Enabled — Mobs & Cutscenes Paused. WASD Move · Space/E Ascend · C/Ctrl Descend · Shift Boost · [G] Exit.',
        duration: 4.5,
        color: '#6be8ff',
      });
    } else {
      bus.emit('story:subtitle', {
        speaker: 'World Inspect',
        text: 'Returned to Gameplay Mode.',
        duration: 2.2,
        color: '#ffe09e',
      });
    }
  };
  input.onToggleWorldInspect = toggleWorldInspect;
  overlay.onToggleInspectClick = toggleWorldInspect;

  input.onToggleF3 = () => perf.toggle();
  input.onToggleInfoModal = () => menus.toggleInfoModal();
  input.onTogglePause = () => {
    if (story.stage === 'TITLE') return;
    const next = !menus.isPaused;
    menus.setPaused(next);
    hudBridge.setPaused(next);
    engine.paused = next;
    input.clear();
    input.enabled = !next;
    if (next) input.releasePointerLock();
    else input.requestPointerLock();
  };

  menus.updateLoading(1, 1, 'Compiling shaders');
  // Spell/slice/boss materials are created per cast; compiling one sample of each type now
  // means later instances reuse the program instead of stalling the first frame they appear.
  const warm = new THREE.Group();
  const quad = new THREE.PlaneGeometry(1, 1);
  const tex = vfx.vfxTex;
  for (const m of [
    createMoltenSeamMaterial(), createSlashRibbonMaterial(0xffffff), createSlashRibbonMaterial(0xffffff, tex.texNoiseErode),
    createSacredRuneMaterial(0xffffff), createSacredRuneMaterial(0xffffff, tex.texMagicRuneCircle),
    createShockwaveErodeMaterial(0xffffff, tex.texNoiseErode), createFireTongueMaterial(0xffffff, tex.texNoiseErode), createVoidRiftTearMaterial(), createVoidRiftTearMaterial(tex.texNoiseErode),
    createIceFresnelMaterial(), createPhoenixFlameMaterial(), createPhoenixFlameMaterial(tex.texNoiseErode), createMachConeMaterial(),
    new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }),
  ]) warm.add(new THREE.Mesh(quad, m));
  warm.add(assets.instantiate('env_solar_obelisk').root);
  warm.position.copy(engine.camera.position);
  engine.scene.add(warm);
  await engine.prewarm();
  engine.scene.remove(warm);
  menus.hideLoading();
  menus.showTitle(true);
  story.enterTitleMode();

  const targets: CombatTarget[] = [];
  const mapPoints: MapPoint[] = [];

  engine.onUpdate((dt, unscaledDt, elapsed) => {
    inventory.advance(dt);
    if (hitStopTimer > 0) {
      hitStopTimer -= unscaledDt;
      if (hitStopTimer <= 0 && !input.cleaveDragMode) engine.timeScale = 1.0;
    }

    input.update(unscaledDt);
    input.consumeMouseDelta(_mouseDelta);
    cameraCtrl.getForwardXZ(_camFwd);

    const holdingRewind = input.isHoldingTimeReverse();
    const canGameplayRewind =
      player.unlockedTimeReverse && (story.stage === 'JOURNEY' || story.stage === 'FREE_ROAM');

    // Time Reverse 8-second 30Hz Ring Buffer
    timeReverse.update(
      unscaledDt,
      holdingRewind,
      canGameplayRewind,
      player,
      allBosses,
      engine,
      terrain,
      interactivity,
      slicer,
    );

    // During Climax Twist HOLD [T], also pulse Time Reverse post-FX shader!
    if (story.stage === 'CLIMAX_TWIST') {
      engine.setTimeReverseFx(story.getRebirthHoldProgress());
    } else if (story.stage === 'OUTRO_SACRIFICE') {
      engine.setTimeReverseFx(0);
    } else if (story.stage === 'CHRONO_REBIRTH') {
      engine.setTimeReverseFx(Math.max(0, 1 - WorldMorphUniforms.uRebirthRadius.value / 280));
    }

    if (!timeReverse.isRewinding) {
      targets.length = 0;
      if (story.sparringTarget?.alive) targets.push(story.sparringTarget);
      const obeliskTargets = bossPhoenix.getObeliskTargets();
      for (let i = 0; i < obeliskTargets.length; i++) targets.push(obeliskTargets[i]);
      for (let i = 0; i < allEnemies.length; i++) {
        const e = allEnemies[i];
        if (e.alive && (e.animator.root.visible || (e === bossPhoenix && bossPhoenix.eggActive))) {
          targets.push(e);
        }
      }

      player.camPitch = cameraCtrl.pitch;
      const wasOnBridge = onBridge(player.position);
      player.lenientParry = story.stage.startsWith('PROLOGUE_TRAIN');
      player.update(dt, input, terrain, _camFwd, targets);
      if (wasOnBridge && !player.flying) keepOnBridge(player.position);

      // Instant Shrine Respawn if hero falls
      if (player.hp <= 0 && (story.stage === 'JOURNEY' || story.stage === 'FREE_ROAM')) {
        overlay.transition('Hearthfire Shrine', 'Rise again, Emberbound.', () => {
          player.restAtShrine();
          inventory.refillFlasks(player.maxFlasks);
          resetAllBosses(false);
          story.enterJourneyAtZone(saveSystem.current.shrineZone);
        bus.emit('story:subtitle', {
          speaker: 'Hearthfire Shrine',
          text: 'Returned to the Hearthfire. Rise again, Emberbound.',
          duration: 3.0,
          color: '#ff9d5c',
        });
        });
      }

      if (!player.inspectMode) {
        // Auto-trigger Wing Awakening when walking onto the Shrine of the First Dawn cliff overlook after Boss 2!
        if (
          story.stage === 'JOURNEY' &&
          bossMantis.defeated &&
          !player.unlockedFlight &&
          player.position.distanceTo(worldBuilder.wingPedestalPos) < 7.5
        ) {
          story.triggerWingAwakeningCutscene();
        }
        if (story.stage === 'OUTRO_JUDGMENT_READY' && (input.consumeBuffer('interact') || input.consumeBuffer('attack'))) {
          story.judgmentPressed = true;
        }
        story.update(dt, unscaledDt, holdingRewind, input.keys.has('Space'));
      }
      const activeZone = atmosphere.currentZoneId;

      citadelDressing?.update(elapsed);
      roadsideDressing?.update(elapsed);
      tickBotanical(elapsed);
      worldBuilder.update(dt, elapsed, activeZone, player.position, player.velocity, (shrineZone) => {
        player.restAtShrine();
        inventory.refillFlasks(player.maxFlasks);
        bus.emit('shrine:rested', { zoneId: shrineZone, position: player.position });
        saveSystem.save({ shrineZone, hasPlayed: true });
      });
      interactivity.updateStreaming(activeZone);
      interactivity.update(dt, targets);

      if (!player.inspectMode && (story.stage === 'JOURNEY' || story.stage === 'FREE_ROAM')) {
        const anyBossEngaged =
          (bossFrostfang.engaged && !bossFrostfang.defeated) ||
          (bossMantis.engaged && !bossMantis.defeated) ||
          (bossPhoenix.engaged && !bossPhoenix.defeated) ||
          (bossIgnisRex.engaged && !bossIgnisRex.defeated);
        const foeDt = dt * DIFFICULTY_TABLE[player.difficulty].foeSpeed;
        enemyMgr.update(foeDt, activeZone, player, terrain, engine.camera.position, progression.level);
        roamerSpawner.update(
          foeDt,
          activeZone,
          player,
          terrain,
          engine.camera.position,
          _camFwd,
          progression.level,
          !anyBossEngaged,
        );
        lootSystem.update(dt, player);
        chestSystem.update(dt, player.position, !anyBossEngaged);
        bossFrostfang.updateBoss(foeDt, player, terrain, interactivity);
        bossMantis.updateBoss(foeDt, player, terrain);
        bossPhoenix.updateBoss(foeDt, player, terrain);
        bossIgnisRex.updateBoss(foeDt, player, terrain, interactivity, worldBuilder);
      }

      // Spatial streaming for bosses: hide distant bosses outside their active zone to keep Draw Calls < 140!
      bossFrostfang.animator.root.visible = !bossFrostfang.defeated && activeZone === 1;
      bossMantis.animator.root.visible = !bossMantis.defeated && activeZone === 2;
      bossPhoenix.animator.root.visible = !bossPhoenix.defeated && !bossPhoenix.eggActive && activeZone === 3;
      bossIgnisRex.animator.root.visible =
        !story.dragonAshed && (activeZone === 4 || player.position.y > 40 || story.stage.startsWith('OUTRO_'));

      spells.update(dt, unscaledDt, elapsed, player, allEnemies, enemyMgr);
      slicer.update(dt, elapsed);
    }

    atmosphere.goldenHour = story.stage === 'ENDING_ORBIT' ? 1 : 0;
    atmosphere.rewindScrub = story.stage === 'CLIMAX_TWIST' ? story.getRebirthHoldProgress() : story.stage === 'CHRONO_REBIRTH' ? 1 : -1;
    atmosphere.update(unscaledDt, elapsed, engine, player.position, WorldMorphUniforms.uRebirthMorph.value);
    atmosphere.getSunDirection(_sunDir);
    clutter.update(elapsed);
    river.update(
      dt,
      elapsed,
      _sunDir,
      engine.sun.color,
      atmosphere.getSkyHorizonColor(),
      atmosphere.skyMat.uniforms.uTopColor.value as THREE.Color,
    );
    if (player.position.distanceTo(WATERFALL_POS) < 16) {
      engine.triggerWaterDrops(0.85);
    }

    // Keep the pathfinder pointed at the current quest target, also after Continue.
    if (story.stage === 'JOURNEY') {
      wisps.setObjective(!bossFrostfang.defeated ? ZONES[1].arenaCenter! : !bossMantis.defeated ? ZONES[2].arenaCenter!
        : !player.unlockedFlight ? worldBuilder.wingPedestalPos : !bossPhoenix.defeated ? ZONES[3].arenaCenter! : ZONES[4].shrinePos);
    }
    wisps.update(dt, player.position, player.yaw, player.velocity);
    vfx.update(dt, unscaledDt, elapsed);
    audio.update(unscaledDt);

    cameraCtrl.update(
      dt,
      unscaledDt,
      player.position,
      _mouseDelta.x,
      _mouseDelta.y,
      player.lockedTarget ? player.lockedTarget.position : null,
      player.flying || player.inspectMode,
      input.isSprinting(),
      input.cleaveDragMode,
    );

    engine.updateSunFollow(player.position);

    // Populate medieval Minimap Compass markers (enemies, bosses, next shrine/arena objective)
    mapPoints.length = 0;
    const objZone = ZONES[Math.min(ZONES.length - 1, atmosphere.currentZoneId + (atmosphere.currentZoneId === 0 ? 1 : 0))];
    const objTarget = objZone.arenaCenter ?? objZone.shrinePos;
    mapPoints.push({ kind: 'objective', x: objTarget.x, z: objTarget.z });
    for (let i = 0; i < enemyMgr.enemies.length; i++) {
      const e = enemyMgr.enemies[i];
      if (e.alive && e.animator.root.visible) mapPoints.push({ kind: 'enemy', x: e.position.x, z: e.position.z });
    }
    for (let i = 0; i < allBosses.length; i++) {
      const b = allBosses[i];
      if (b.alive && b.animator.root.visible) mapPoints.push({ kind: 'boss', x: b.position.x, z: b.position.z });
    }

    audio.setZone(atmosphere.currentZoneId);
    tutorial.update(unscaledDt, {
      stage: story.stage,
      x: player.position.x,
      z: player.position.z,
      hpRatio: player.hp / player.maxHp,
      flying: player.flying,
      ice: player.unlockedIce,
      cleave: player.unlockedCleave,
      phoenix: player.unlockedPhoenix,
      flight: player.unlockedFlight,
      timeReverse: player.unlockedTimeReverse,
    });
    hudBridge.setZone(ZONES[atmosphere.currentZoneId].name);
    hudBridge.update(unscaledDt, player, engine.camera, spells.getHudState(), cameraCtrl.yaw, mapPoints);
    overlay.update(unscaledDt, engine.camera, player.position);
  });

  engine.start();
}

bootstrap().catch((err) => {
  console.error('[EMBERBOUND] Fatal boot error:', err);
  showWebGLError();
});
