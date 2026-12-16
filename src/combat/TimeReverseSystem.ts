import * as THREE from 'three';
import { SPELL_CONFIG } from './CombatConstants';
import type { PlayerController } from './PlayerController';
import type { EnemyBase } from '../entities/EnemyBase';
import type { Engine } from '../core/Engine';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { WorldInteractivity } from '../world/WorldInteractivity';
import type { MeshSlicer } from './MeshSlicer';
import { bus } from '../core/EventBus';

interface WorldSnapshot {
  valid: boolean;
  playerPos: THREE.Vector3;
  playerYaw: number;
  playerHp: number;
  playerStamina: number;
  playerAether: number;
  bossStates: Array<{ pos: THREE.Vector3; yaw: number; hp: number; posture: number }>;
  gashCount: number;
  slicedCount: number;
}

const MAX_FRAMES = Math.round(SPELL_CONFIG.timeReverse.bufferSeconds * SPELL_CONFIG.timeReverse.sampleRateHz); // 240
const SAMPLE_INTERVAL = 1 / SPELL_CONFIG.timeReverse.sampleRateHz;

/**
 * True Time Reverse System (8-Second 30Hz Ring Buffer = 240 Pre-Allocated Snapshots, Zero-GC):
 * - Captures player pos/rot/HP/stamina/aether, active bosses pos/rot/HP/posture, and scenery counts
 * - Holding [T]/[4] (once unlocked in Act 4 / Free Roam) smoothly interpolates backward at 2.0x speed
 *   with UberPostShader cyan-gold clockwork ripple, reverse-tick SFX, restoring HP/positions and pulling
 *   severed scenery halves & terrain gashes back together!
 */
export class TimeReverseSystem {
  private readonly ring: WorldSnapshot[] = [];
  private head = 0;
  private count = 0;
  private sampleAcc = 0;
  private rewindAcc = 0;
  private tickSfxAcc = 0;
  private fxBlend = 0;
  isRewinding = false;

  constructor(bossCount: number) {
    for (let i = 0; i < MAX_FRAMES; i++) {
      const bossStates: WorldSnapshot['bossStates'] = [];
      for (let b = 0; b < bossCount; b++) {
        bossStates.push({ pos: new THREE.Vector3(), yaw: 0, hp: 0, posture: 0 });
      }
      this.ring.push({
        valid: false,
        playerPos: new THREE.Vector3(),
        playerYaw: 0,
        playerHp: 120,
        playerStamina: 100,
        playerAether: 50,
        bossStates,
        gashCount: 0,
        slicedCount: 0,
      });
    }
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
    for (let i = 0; i < MAX_FRAMES; i++) this.ring[i].valid = false;
  }

  update(
    unscaledDt: number,
    holdingRewind: boolean,
    canRewind: boolean,
    player: PlayerController,
    bosses: readonly EnemyBase[],
    engine: Engine,
    terrain: TerrainSystem,
    interactivity: WorldInteractivity,
    slicer: MeshSlicer,
  ): void {
    const active = holdingRewind && canRewind && this.count > 1;
    this.isRewinding = active;

    // Smoothly ramp UberPostShader cyan-gold clockwork ripple
    const targetFx = active ? 1.0 : 0.0;
    this.fxBlend += (targetFx - this.fxBlend) * Math.min(1, unscaledDt * 10);
    engine.setTimeReverseFx(this.fxBlend);

    if (active) {
      this.rewindAcc += unscaledDt * SPELL_CONFIG.timeReverse.rewindSpeed;
      this.tickSfxAcc += unscaledDt;
      if (this.tickSfxAcc > 0.14) {
        this.tickSfxAcc = 0;
        bus.emit('audio:sfx', { name: 'time_reverse_tick', pitch: 0.95 + Math.random() * 0.2 });
      }

      // Pop snapshots backward at 2.0x real-time speed
      while (this.rewindAcc >= SAMPLE_INTERVAL && this.count > 1) {
        this.rewindAcc -= SAMPLE_INTERVAL;
        this.head = (this.head - 1 + MAX_FRAMES) % MAX_FRAMES;
        this.count--;
      }

      const snap = this.ring[this.head];
      if (snap.valid) {
        player.position.lerp(snap.playerPos, 0.72);
        player.yaw = snap.playerYaw;
        player.hp = Math.max(player.hp, snap.playerHp);
        player.stamina = Math.max(player.stamina, snap.playerStamina);
        player.aether = Math.max(player.aether, snap.playerAether);
        player.velocity.set(0, 0, 0);

        for (let b = 0; b < bosses.length && b < snap.bossStates.length; b++) {
          const boss = bosses[b];
          const bs = snap.bossStates[b];
          if (boss.alive) {
            boss.position.lerp(bs.pos, 0.72);
            boss.yaw = bs.yaw;
            boss.hp = bs.hp;
            boss.posture = bs.posture;
          }
        }

        // Pull severed scenery halves & carved terrain gashes cleanly back together!
        if (snap.gashCount < terrain.gashes.length) {
          terrain.restoreGashes();
        }
        if (snap.slicedCount < slicer.chunks.length) {
          slicer.clearAll();
          interactivity.restoreAll();
        }
      }
      return;
    }

    // Normal Forward Play: Capture lightweight snapshot at 30Hz
    this.sampleAcc += unscaledDt;
    if (this.sampleAcc >= SAMPLE_INTERVAL) {
      this.sampleAcc -= SAMPLE_INTERVAL;
      this.head = (this.head + 1) % MAX_FRAMES;
      this.count = Math.min(MAX_FRAMES, this.count + 1);
      const snap = this.ring[this.head];
      snap.valid = true;
      snap.playerPos.copy(player.position);
      snap.playerYaw = player.yaw;
      snap.playerHp = player.hp;
      snap.playerStamina = player.stamina;
      snap.playerAether = player.aether;
      snap.gashCount = terrain.gashes.length;
      snap.slicedCount = slicer.chunks.length;
      for (let b = 0; b < bosses.length && b < snap.bossStates.length; b++) {
        const boss = bosses[b];
        const bs = snap.bossStates[b];
        bs.pos.copy(boss.position);
        bs.yaw = boss.yaw;
        bs.hp = boss.hp;
        bs.posture = boss.posture;
      }
    }
  }
}
