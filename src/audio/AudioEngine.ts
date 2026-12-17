import { bus } from '../core/EventBus';
import { FileAudio, type ManifestTrack } from './FileAudio';

export type MusicState = 'SILENCE' | 'PEACEFUL' | 'EXPLORATION' | 'BOSS_PHASE_1' | 'BOSS_PHASE_2_SSS' | 'ASCENSION_REBIRTH';

/** Hard cap on live synth layers; music may only use MAX_VOICES - SFX_RESERVE so SFX never starve. */
const MAX_VOICES = 48;
const SFX_RESERVE = 14;

// Slow pad progressions (Hz) for the procedural fallback score.
const PAD_PEACE = [
  [146.83, 220.0, 293.66, 369.99],
  [123.47, 185.0, 246.94, 293.66],
  [98.0, 146.83, 196.0, 246.94],
  [110.0, 164.81, 220.0, 277.18],
];
const PAD_EXPLORE = [
  [73.42, 146.83, 174.61, 220.0],
  [58.27, 116.54, 146.83, 174.61],
  [87.31, 130.81, 174.61, 220.0],
  [65.41, 130.81, 164.81, 196.0],
];
const PAD_BOSS = [
  [73.42, 110.0, 146.83, 174.61],
  [58.27, 87.31, 116.54, 146.83],
  [65.41, 98.0, 130.81, 155.56],
  [69.3, 103.83, 138.59, 164.81],
];
const PAD_ASCEND = [
  [146.83, 220.0, 293.66, 415.3],
  [164.81, 246.94, 329.63, 415.3],
  [146.83, 220.0, 329.63, 369.99],
  [123.47, 185.0, 277.18, 369.99],
];
const ZONE_CUTOFF = [900, 1200, 1000, 820, 1100];
const ANVIL_MODES = [140, 230, 370, 520, 710, 950];

/** Synth SFX name → recorded file id in public/audio/audio-manifest.json. */
export const SFX_FILE: Record<string, string> = {
  hit_wood: 'hit_1',
  hit_blade: 'hit_2',
  hit_heavy: 'hit_3',
  parry_perfect: 'parry',
  dodge: 'dodge',
  flask: 'flask',
  ice_cast: 'ice_cast',
  ice_shatter: 'ice_shatter',
  cleave_focus_start: 'cleave_focus',
  cleave_line: 'cleave_cut',
  cleave_rip: 'cleave_collapse',
  cleave_sheathe: 'cleave_sheath',
  phoenix_cast: 'inferno',
  steam_blast: 'steam_blast',
  wing_unfold: 'wings_open',
  aerial_dash: 'air_dash',
  soul_absorb: 'soul_steal',
  parents_grace: 'grace',
  ui_rank_up: 'ui_rank_up',
  ui_confirm: 'ui_confirm',
  ui_save: 'ui_save',
  ui_click: 'ui_select',
};

const BOSS_KEY: Record<string, string> = {
  boss_frostfang: 'frost',
  boss_mantis: 'mantis',
  boss_phoenix: 'phoenix',
  boss_ignis_rex: 'ignis',
};
const BOSS_MUSIC: Record<string, string> = { frost: 'm06', mantis: 'm07', phoenix: 'm08', ignis: 'm10a' };
const BOSS_ROAR: Record<string, string> = { frost: 'frost_roar', mantis: 'mantis_cry', phoenix: 'phoenix_cry', ignis: 'ignis_roar' };
const ZONE_MUSIC = ['m03', 'm05', 'm04', 'm05', 'm09'];
const ZONE_AMB = ['amb_ashes', 'amb_ice', 'amb_forest', 'amb_volcano', 'amb_castle'];
const PARENT_LINES = new Set([
  'vo_father_train', 'vo_father_praise', 'vo_mother_flower', 'vo_mother_hide',
  'vo_mother_shield', 'vo_father_shield', 'vo_father_rewind', 'vo_mother_home',
]);
const SPEAKER_COLOR: Record<string, string> = { father: '#ffe09e', mother: '#a8e6ff' };


/**
 * Optional loose ids: served from the manifest when it lists them, otherwise (manifest missing)
 * probed once as public/audio/<id>.mp3 then .ogg. Used only where the mapped manifest cue is absent.
 */
const LOOSE_BGM: Partial<Record<MusicState, string>> = {
  PEACEFUL: 'bgm_village',
  EXPLORATION: 'bgm_explore',
  BOSS_PHASE_1: 'bgm_boss',
  BOSS_PHASE_2_SSS: 'bgm_boss',
  ASCENSION_REBIRTH: 'bgm_ending',
};
const LOOSE_SFX: Record<string, string> = {
  swing: 'sfx_swing',
  hit_wood: 'sfx_hit',
  hit_blade: 'sfx_hit',
  hit_heavy: 'sfx_hit',
  impact_light: 'sfx_hit',
  parry_perfect: 'sfx_parry',
  parry_steel: 'sfx_parry',
  dodge: 'sfx_dodge',
  dodge_perfect: 'sfx_dodge',
  ice_cast: 'sfx_ice',
  ice_shatter: 'sfx_ice',
  cleave_line: 'sfx_cleave',
  cleave_rip: 'sfx_cleave',
  phoenix_cast: 'sfx_fire',
  boss_roar: 'sfx_dragon_roar',
  apocalypse_charge: 'sfx_dragon_roar',
  beam_clash: 'sfx_beam_clash',
  apocalypse_beam: 'sfx_beam_clash',
  judgment_drop: 'sfx_judgment',
  time_reverse_tick: 'sfx_time_rewind',
  footstep: 'sfx_footstep',
};

interface ToneOpts {
  freq: number;
  end?: number;
  glide?: number;
  type?: OscillatorType;
  detune?: number;
  attack?: number;
  hold?: number;
  release: number;
  gain: number;
  lp?: number;
  lpPeak?: number;
  lpEnd?: number;
  q?: number;
  drive?: boolean;
  delay?: number;
  wet?: number;
  music?: boolean;
}

interface NoiseOpts {
  dur: number;
  type?: BiquadFilterType;
  freq: number;
  peak?: number;
  end?: number;
  q?: number;
  gain: number;
  attack?: number;
  delay?: number;
  wet?: number;
  drive?: boolean;
  crackle?: boolean;
  music?: boolean;
}

/**
 * Hybrid Web Audio Engine: recorded music / ambience / SFX / voice from the manifest
 * (FileAudio), optional loose files, and a cinematic procedural synth as per-sound fallback:
 * - Master DynamicsCompressor + Gain + Low-Pass Ducking Filter (for Chrono-Slash Focus)
 * - Shared 2.2 s convolution reverb with per-voice dry/wet sends
 * - Noise-based foley (whooshes, membrane punches, inharmonic metal), trailer braams, warm pad score
 */
export class AudioEngine {
  /** Cues that skip the recording and use the procedural version (DEV sound board can edit it). */
  readonly synthOnly = new Set<string>();
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private duckFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private reverbIn: GainNode | null = null;
  /** Warm 1.8 kHz low-pass inputs: every procedural voice (dry + reverb send) passes these; recorded files do not. */
  private synthSfx: BiquadFilterNode | null = null;
  private synthMusic: BiquadFilterNode | null = null;
  private synthSend: BiquadFilterNode | null = null;
  private driveCurve: Float32Array<ArrayBuffer> | null = null;

  private activeVoices = 0;
  private masterVolume = 0.75;
  private musicState: MusicState = 'PEACEFUL';
  private zoneId = 0;
  private stepIndex = 0;
  private stepTimer = 0;
  private padIndex = 0;
  private unlocked = false;

  private files: FileAudio | null = null;
  private trackOverride: string | undefined;
  private boss = '';
  private bossDeathPlayed = false;
  private stingerUntil = 0;
  private deaths = 0;
  private once = new Set<string>();
  private lastHurt = 0;
  private lastRewind = 0;

  private loose = new Map<string, AudioBuffer>();
  private looseMusic: { id: string; src: AudioBufferSourceNode; g: GainNode } | null = null;
  private lastLooseRewind = 0;

  constructor() {
    // Autoplay policy: the first click/key anywhere (title screen) starts the audio context.
    const first = () => this.unlock();
    window.addEventListener('pointerdown', first, { once: true });
    window.addEventListener('keydown', first, { once: true });

    bus.on('audio:voice', ({ ids, interrupt }) => this.files?.queueVoice(ids, interrupt));
    bus.on('boss:intro', ({ id }) => {
      this.boss = BOSS_KEY[id] ?? '';
      this.bossDeathPlayed = false;
      if (this.boss === 'ignis') this.voiceOnce('vo_father_ignis');
    });
    bus.on('boss:update', ({ hp }) => {
      // Ignis Rex at 0 HP starts the parents' sacrifice, not a death scream.
      if (hp <= 0 && this.boss && this.boss !== 'ignis' && !this.bossDeathPlayed) {
        this.bossDeathPlayed = true;
        const id = this.boss === 'frost' ? 'frost_death' : this.boss + '_death';
        this.files?.playSfx(id);
      }
    });
    bus.on('boss:defeated', ({ id }) => {
      if (BOSS_KEY[id] !== 'ignis' && this.files?.usable) {
        // Victory sting, then the zone music resumes.
        this.stingerUntil = performance.now() + 8000;
        this.files.setMusic('m13', 0.4);
        setTimeout(() => this.applyFileMix(), 8050);
      }
      if (BOSS_KEY[id] === 'frost') this.voiceOnce('vo_mother_first_win');
      this.boss = '';
    });
    bus.on('combat:playerDamaged', () => {
      const now = performance.now();
      if (now - this.lastHurt < 350) return;
      this.lastHurt = now;
      this.files?.playSfx('player_hurt', 0.9);
    });
    bus.on('combat:playerDied', () => {
      this.deaths++;
      const n = this.deaths % 4;
      if (n === 1) bus.emit('audio:voice', { ids: ['vo_mother_respawn'] });
      else if (n === 3) bus.emit('audio:voice', { ids: ['vo_mother_respawn_2'] });
    });
    bus.on('shrine:rested', () => this.voiceOnce('vo_mother_shrine'));

    bus.on('audio:music', ({ state, zoneId, track }) => {
      if (state === 'BOSS_PHASE_2_SSS' && this.boss === 'mantis') this.voiceOnce('vo_mother_mantis');
      if (track === 'm01') {
        // Back to title: clear one-shot state for a fresh run.
        this.files?.stopVoice();
        this.once.clear();
        this.deaths = 0;
        this.boss = '';
      }
      if (state !== this.musicState) {
        // Start the new procedural section on its downbeat.
        this.stepIndex = 0;
        this.stepTimer = 10;
      }
      this.musicState = state;
      this.trackOverride = track;
      this.applyLooseMusic();
      if (zoneId !== undefined) this.zoneId = zoneId;
      if (state !== 'EXPLORATION') this.stingerUntil = 0;
      this.applyFileMix();
      if (this.musicGain && this.ctx) {
        const target = state === 'SILENCE' ? 0.0001 : 0.32;
        this.musicGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, state === 'SILENCE' ? 0.02 : 0.12);
      }
    });
    bus.on('audio:muffle', ({ active, cutoffHz }) => {
      this.setMuffle(active, cutoffHz);
    });
    bus.on('audio:sfx', ({ name, intensity, pitch }) => {
      this.playSfx(name, intensity ?? 1.0, pitch ?? 1.0);
    });
  }

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;

    this.duckFilter = ctx.createBiquadFilter();
    this.duckFilter.type = 'lowpass';
    this.duckFilter.frequency.value = 18000;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.32;

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = 0.78;

    // Shared convolution reverb: per-voice sends -> reverbIn -> convolver -> duck filter.
    this.reverbIn = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = this.buildImpulse(ctx, 2.2);
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.55;
    this.reverbIn.connect(convolver).connect(reverbOut).connect(this.duckFilter);
    const warm = (out: AudioNode): BiquadFilterNode => {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1800;
      f.Q.value = 0.7;
      f.connect(out);
      return f;
    };
    this.synthSfx = warm(this.sfxGain);
    this.synthMusic = warm(this.musicGain);
    this.synthSend = warm(this.reverbIn);

    this.musicGain.connect(this.duckFilter);
    this.sfxGain.connect(this.duckFilter);
    this.duckFilter.connect(comp);
    comp.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // 2 s looping white noise, read from random offsets so stacked layers decorrelate.
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 2);
    this.noiseBuffer = ctx.createBuffer(1, len, sr);
    const ch = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;

    // Soft-clip curve shared by every distortion stage.
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(3 * x) / Math.tanh(3);
    }
    this.driveCurve = curve;

    this.unlocked = true;

    this.files = new FileAudio(ctx, this.duckFilter, (t) => this.showVoiceSubtitle(t));
    this.applyFileMix();
    void this.files.init().then(() => {
      // With a working manifest, loose ids are served from it (no blind 404 probes in the console).
      // Without one, probe public/audio/ directly once.
      if (!this.files?.manifestFailed) return;
      void this.loadLoose([...new Set(Object.values(LOOSE_SFX))]);
      void this.loadLoose([...new Set(Object.values(LOOSE_BGM))]).then(() => this.applyLooseMusic());
    });
  }

  /** Stereo exponential-decay noise IR, low-passed progressively darker towards the tail. */
  private buildImpulse(ctx: AudioContext, seconds: number): AudioBuffer {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const pre = Math.floor(sr * 0.012);
    const ir = ctx.createBuffer(2, len, sr);
    const k = Math.log(1000) / seconds; // -60 dB at the end
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let y = 0;
      for (let i = pre; i < len; i++) {
        const t = (i - pre) / sr;
        const a = 0.65 - 0.57 * (i / len);
        y += a * (Math.random() * 2 - 1 - y);
        d[i] = y * Math.exp(-k * t);
      }
    }
    return ir;
  }

  /** Probe optional loose files once (GET, .mp3 then .ogg). Missing files fail silently. */
  private async loadLoose(ids: string[]): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    const base = import.meta.env.BASE_URL + 'audio/';
    await Promise.all(
      ids.map(async (id) => {
        if (this.loose.has(id)) return;
        for (const ext of ['mp3', 'ogg']) {
          try {
            const res = await fetch(`${base}${id}.${ext}`, { headers: { Accept: 'audio/*' } });
            const type = res.headers.get('content-type') ?? '';
            if (!res.ok || type.includes('html')) continue;
            const buf = await ctx.decodeAudioData(await res.arrayBuffer());
            this.loose.set(id, buf);
            return;
          } catch {
            /* missing or undecodable: keep the synth */
          }
        }
      }),
    );
  }

  /** Crossfade (1.5 s) to the loose bgm loop for the current state, when the manifest failed. */
  private applyLooseMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || !this.files?.manifestFailed) return;
    const id = this.musicState === 'SILENCE' ? undefined : LOOSE_BGM[this.musicState];
    const buf = id ? this.loose.get(id) : undefined;
    if (this.looseMusic && this.looseMusic.id === id) return;
    const now = ctx.currentTime;
    const fade = 1.5;
    if (this.looseMusic) {
      const old = this.looseMusic;
      old.g.gain.cancelScheduledValues(now);
      old.g.gain.setValueAtTime(old.g.gain.value, now);
      old.g.gain.linearRampToValueAtTime(0, now + fade);
      old.src.stop(now + fade + 0.05);
      old.src.onended = () => old.g.disconnect();
      this.looseMusic = null;
    }
    if (!id || !buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(1.6, now + fade);
    src.connect(g).connect(this.musicGain);
    src.start(now);
    this.looseMusic = { id, src, g };
  }

  /** Play a loose file for a synth cue with slight pitch variance + reverb send. */
  private playLoose(name: string, vol: number): boolean {
    const id = LOOSE_SFX[name];
    if (!id) return false;
    const rate = 0.94 + Math.random() * 0.12;
    const viaManifest = !!this.files?.usable && !!this.files.track(id);
    const buf = this.loose.get(id);
    const ctx = this.ctx;
    if ((!viaManifest && !buf) || !ctx || !this.sfxGain) return false;
    if (name === 'time_reverse_tick') {
      const now = performance.now();
      if (now - this.lastLooseRewind < 2800) return true;
      this.lastLooseRewind = now;
    }
    if (viaManifest) return this.files!.playSfx(id, vol, rate);
    if (!buf) return false;
    if (!this.canSpawnVoice(false)) return true;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(g);
    const nodes: AudioNode[] = [src, g];
    this.route(g, this.sfxGain, 0.22, nodes, false);
    this.reap(src, nodes);
    src.start();
    this.trackVoice(buf.duration / src.playbackRate.value);
    return true;
  }


  private voiceOnce(id: string): void {
    if (this.once.has(id)) return;
    this.once.add(id);
    bus.emit('audio:voice', { ids: [id] });
  }

  private showVoiceSubtitle(t: ManifestTrack): void {
    if (!t.textEn) return;
    const who = t.speaker ?? '';
    bus.emit('story:subtitle', {
      // After the cataclysm the parents speak as the two wisps; only the climax reveals them.
      speaker: PARENT_LINES.has(t.id)
        ? who === 'father' ? 'Father' : 'Mother'
        : who === 'father' ? 'Gold Wisp' : 'Sky-Blue Wisp',
      text: t.textEn,
      duration: Math.max(2.5, t.duration + 0.3),
      color: SPEAKER_COLOR[who],
    });
  }

  /** Called every frame with the zone the player stands in; switches loops only on change. */
  setZone(zoneId: number): void {
    if (zoneId === this.zoneId) return;
    this.zoneId = zoneId;
    if (this.musicState === 'EXPLORATION' || this.musicState.startsWith('BOSS')) this.applyFileMix();
  }

  private resolveMusic(): string | null {
    if (this.trackOverride) return this.trackOverride;
    switch (this.musicState) {
      case 'SILENCE':
        return null;
      case 'PEACEFUL':
        return 'm02';
      case 'EXPLORATION':
        return ZONE_MUSIC[this.zoneId] ?? 'm05';
      case 'BOSS_PHASE_1':
        return BOSS_MUSIC[this.boss] ?? 'm05';
      case 'BOSS_PHASE_2_SSS':
        return this.boss === 'ignis' ? 'm10b' : BOSS_MUSIC[this.boss] ?? 'm05';
      case 'ASCENSION_REBIRTH':
        return 'm09';
    }
    return null;
  }

  private resolveAmbience(): string[] {
    if (this.trackOverride === 'm01' || this.trackOverride === 'm12' || this.trackOverride === 'm11') {
      return this.trackOverride === 'm12' ? ['amb_village'] : [];
    }
    switch (this.musicState) {
      case 'PEACEFUL':
        return ['amb_village', 'amb_town'];
      case 'SILENCE':
        return ['amb_cataclysm'];
      case 'ASCENSION_REBIRTH':
        return [];
      default:
        return [ZONE_AMB[this.zoneId] ?? 'amb_ashes'];
    }
  }

  private applyFileMix(): void {
    if (!this.files) return;
    if (performance.now() < this.stingerUntil) return;
    this.files.setMusic(this.resolveMusic());
    this.files.setAmbience(this.resolveAmbience());
  }

  /** True when recorded audio replaced the procedural sequencer. */
  private get filesActive(): boolean {
    return !!this.files && !this.files.manifestFailed;
  }

  setVolume(v: number): void {
    this.masterVolume = Math.min(1, Math.max(0, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  /** Muffle world audio via low-pass filter during Dimension Cleave Chrono-Slash focus. */
  setLowPassDuck(active: boolean): void {
    this.setMuffle(active, 620);
  }

  /** Smoothly muffle or restore master audio via low-pass filter (e.g. unconscious / shockwave). */
  setMuffle(active: boolean, cutoffHz = 280): void {
    if (!this.duckFilter || !this.ctx) return;
    this.duckFilter.frequency.setTargetAtTime(active ? cutoffHz : 18000, this.ctx.currentTime, active ? 0.18 : 0.14);
  }

  /** Instant 45ms dead silence punch for Anime Sakuga Cleave impact! */
  triggerSakugaSilence(durationMs = 45): void {
    if (!this.masterGain || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(t);
    this.masterGain.gain.setValueAtTime(0.001, t);
    this.masterGain.gain.setValueAtTime(this.masterVolume, t + durationMs * 0.001);
  }

  update(unscaledDt: number): void {
    if (!this.unlocked || !this.ctx || this.ctx.state !== 'running') return;
    if (this.filesActive || this.looseMusic) return;
    const stepInterval =
      this.musicState === 'BOSS_PHASE_2_SSS'
        ? 0.17
        : this.musicState === 'BOSS_PHASE_1'
          ? 0.28
          : this.musicState === 'PEACEFUL'
            ? 0.42
            : 0.55;

    this.stepTimer += unscaledDt;
    if (this.stepTimer < stepInterval) return;
    this.stepTimer = Math.min(this.stepTimer - stepInterval, stepInterval);
    this.triggerMusicStep();
    this.stepIndex = (this.stepIndex + 1) % 96;
  }

  // ───────────────────────── voice plumbing ─────────────────────────

  private canSpawnVoice(music: boolean): boolean {
    return this.activeVoices < (music ? MAX_VOICES - SFX_RESERVE : MAX_VOICES);
  }

  private trackVoice(dur: number): void {
    this.activeVoices++;
    setTimeout(() => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, Math.ceil(dur * 1000) + 40);
  }

  /** Dry connection plus an optional per-voice reverb send. */
  private route(node: AudioNode, dest: AudioNode, wet: number, nodes: AudioNode[], synth = true): void {
    node.connect(dest);
    const send = synth ? this.synthSend : this.reverbIn;
    if (wet > 0 && send && this.ctx) {
      const s = this.ctx.createGain();
      s.gain.value = wet;
      node.connect(s).connect(send);
      nodes.push(s);
    }
  }

  /** Disconnect a one-shot's graph once its source ends. */
  private reap(src: AudioScheduledSourceNode, nodes: AudioNode[]): void {
    src.onended = () => {
      for (const n of nodes) n.disconnect();
    };
  }

  private envelope(t: number, attack: number, hold: number, release: number, peak: number): GainNode {
    const g = this.ctx!.createGain();
    const p = Math.max(0.0002, peak);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(p, t + attack);
    if (hold > 0) g.gain.setValueAtTime(p, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    return g;
  }

  private shaper(): WaveShaperNode {
    const ws = this.ctx!.createWaveShaper();
    ws.curve = this.driveCurve;
    ws.oversample = '2x';
    return ws;
  }

  /** Oscillator layer: optional pitch glide, drive, swept low-pass, envelope, dry/wet. */
  private tone(o: ToneOpts): void {
    const ctx = this.ctx;
    const dest = o.music ? this.synthMusic : this.synthSfx;
    if (!ctx || !dest || !this.canSpawnVoice(!!o.music)) return;
    const delay = o.delay ?? 0;
    const t = ctx.currentTime + delay;
    const attack = o.attack ?? 0.004;
    const hold = o.hold ?? 0;
    const total = attack + hold + o.release;

    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(20, o.freq), t);
    if (o.end !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.end), t + (o.glide ?? total));
    if (o.detune) osc.detune.value = o.detune;
    const nodes: AudioNode[] = [osc];
    let head: AudioNode = osc;
    if (o.drive) {
      const ws = this.shaper();
      head = head.connect(ws);
      nodes.push(ws);
    }
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.lp ?? 6000, t);
    if (o.lpPeak) f.frequency.exponentialRampToValueAtTime(o.lpPeak, t + Math.max(attack, total * 0.35));
    if (o.lpEnd) f.frequency.exponentialRampToValueAtTime(o.lpEnd, t + total);
    head = head.connect(f);
    nodes.push(f);
    const g = this.envelope(t, attack, hold, o.release, o.gain);
    head.connect(g);
    nodes.push(g);
    this.route(g, dest, o.wet ?? 0, nodes);
    osc.start(t);
    osc.stop(t + total + 0.03);
    this.reap(osc, nodes);
    this.trackVoice(delay + total);
  }

  /** Filtered-noise layer with optional 3-point filter sweep, drive and random crackle AM. */
  private noise(o: NoiseOpts): void {
    const ctx = this.ctx;
    const dest = o.music ? this.synthMusic : this.synthSfx;
    if (!ctx || !dest || !this.noiseBuffer || !this.canSpawnVoice(!!o.music)) return;
    const delay = o.delay ?? 0;
    const t = ctx.currentTime + delay;
    const attack = o.attack ?? 0.002;
    const dur = Math.max(attack + 0.01, o.dur);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.freq, t);
    if (o.peak !== undefined) f.frequency.exponentialRampToValueAtTime(o.peak, t + dur * 0.36);
    if (o.end !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.end), t + dur);
    const nodes: AudioNode[] = [src, f];
    let head: AudioNode = src.connect(f);
    if (o.drive) {
      const ws = this.shaper();
      const post = ctx.createBiquadFilter();
      post.type = 'lowpass';
      post.frequency.value = Math.min(9000, (o.peak ?? o.freq) * 2.5);
      head = head.connect(ws).connect(post);
      nodes.push(ws, post);
    }
    if (o.crackle) {
      const am = ctx.createGain();
      for (let s = 0; s < dur; s += 0.018 + Math.random() * 0.02) {
        am.gain.setValueAtTime(Math.random() < 0.35 ? 0.2 + Math.random() * 1.6 : 0.02, t + s);
      }
      head = head.connect(am);
      nodes.push(am);
    }
    const g = this.envelope(t, attack, 0, dur - attack, o.gain);
    head.connect(g);
    nodes.push(g);
    this.route(g, dest, o.wet ?? 0, nodes);
    src.start(t, Math.random() * 1.8);
    src.stop(t + dur + 0.03);
    this.reap(src, nodes);
    this.trackVoice(delay + dur);
  }

  // ───────────────────────── recipes (all energy kept below ~1 kHz) ─────────────────────────

  /** Bandpass noise whoosh 200 -> ≤900 -> 160 Hz. */
  private whoosh(dur: number, gain: number, pitch = 1, wet = 0.12, delay = 0): void {
    const k = Math.min(1, pitch);
    this.noise({ dur, freq: 200 * k, peak: 900 * k, end: 160 * k, q: 1.4, gain, attack: dur * 0.3, wet, delay });
    this.noise({ dur: dur * 0.8, type: 'lowpass', freq: 300, peak: 700 * k, end: 250, q: 0.8, gain: gain * 0.4, attack: dur * 0.3, delay });
  }

  /** Membrane punch f0 -> f1 in 90 ms + low-passed noise crack (≤1.4 kHz). */
  private punch(gain: number, decay = 0.26, f0 = 110, f1 = 36, crack = 1200, wet = 0.1, delay = 0): void {
    const c = Math.min(1400, crack);
    this.tone({ freq: f0, end: f1, glide: 0.09, attack: 0.002, release: decay, gain, lp: 700, drive: gain > 0.5, wet, delay });
    this.noise({ dur: 0.07, type: 'lowpass', freq: c, end: c * 0.3, q: 0.7, gain: gain * 0.6, wet, delay });
  }

  /** Warm heavy anvil/steel thud: damped resonant body 140–950 Hz + 55 Hz punch, no ringing tail. */
  private anvil(vol: number, pitch: number, wet = 0.25): void {
    const k = Math.min(1, pitch);
    for (let i = 0; i < ANVIL_MODES.length; i++) {
      const f = ANVIL_MODES[i] * k * (0.98 + Math.random() * 0.04);
      this.noise({ dur: 0.2 - i * 0.025, freq: f, q: 7, gain: (1.5 - i * 0.18) * vol, attack: 0.001, wet });
    }
    this.punch(0.75 * vol, 0.24, 95, 55, 900, 0.12);
  }

  /** Deep cello/brass swell (65–420 Hz): detuned driven saws through a slowly opening low-pass. */
  private swell(freqs: number[], vol: number, attack: number, release: number, wet = 0.5): void {
    for (const f of freqs) {
      const fr = Math.min(420, Math.max(65, f));
      const o = { freq: fr, type: 'sawtooth' as OscillatorType, attack, hold: 0.1, release, lp: 220, lpPeak: 850, lpEnd: 300, q: 1.1, drive: true, wet };
      this.tone({ ...o, detune: -6, gain: 0.11 * vol });
      this.tone({ ...o, detune: 6, gain: 0.09 * vol });
    }
  }

  /** Warm wooden grandfather-clock thump (240 Hz band). */
  private clockTick(vol: number, pitch: number): void {
    const f = 240 * Math.min(1.2, Math.max(0.8, pitch));
    this.noise({ dur: 0.08, freq: f, q: 4, gain: 1.1 * vol, wet: 0.35 });
    this.tone({ freq: f * 0.55, end: f * 0.35, glide: 0.05, attack: 0.002, release: 0.09, gain: 0.25 * vol, lp: 500, wet: 0.2 });
  }

  /** Soft muted leather/stone thud ~180 Hz (UI & prompts). */
  private softThud(vol: number, f = 180): void {
    this.tone({ freq: f, end: f * 0.65, glide: 0.05, type: 'triangle', attack: 0.004, release: 0.12, gain: 0.2 * vol, lp: 500, wet: 0.12 });
    this.noise({ dur: 0.05, type: 'lowpass', freq: 400, q: 0.7, gain: 0.12 * vol });
  }

  /** Trailer braam: detuned driven saw stack + sub + driven noise turbine + low-mid plasma crackle. */
  private braam(vol: number, dur: number, root: number, sub0: number, sub1: number, attack = 0.04, delay = 0): void {
    const rel = Math.max(0.2, dur - attack);
    for (const [mult, det, g] of [
      [1, -9, 0.2],
      [1, 9, 0.2],
      [2, -5, 0.11],
      [1.5, 4, 0.08],
    ] as const) {
      this.tone({ freq: root * mult, type: 'sawtooth', detune: det, attack, hold: dur * 0.15, release: rel, gain: g * vol, lp: 160, lpPeak: 1000, lpEnd: 220, q: 1.2, drive: true, wet: 0.45, delay });
    }
    this.tone({ freq: sub0, end: sub1, attack: Math.min(attack, 0.3), hold: dur * 0.2, release: rel, gain: 0.6 * vol, lp: 140, wet: 0.05, delay });
    this.noise({ dur, type: 'lowpass', freq: 160, peak: 520, end: 140, q: 2, gain: 0.55 * vol, attack, drive: true, wet: 0.3, delay });
    this.noise({ dur: dur * 0.8, freq: 600, q: 0.8, gain: 0.3 * vol, attack: attack * 0.5, crackle: true, wet: 0.4, delay });
  }

  /** Warm detuned saw/triangle pad stack, low-passed below 1.1 kHz. */
  private pad(freqs: number[], vol: number, attack: number, hold: number, release: number, lp: number, wet: number, music: boolean): void {
    const cut = Math.min(1100, lp);
    for (const f of freqs) {
      const opts = { freq: Math.min(900, f), attack, hold, release, lp: cut * 0.75, lpPeak: cut, lpEnd: cut * 0.6, q: 0.8, wet, music };
      this.tone({ ...opts, type: 'sawtooth', detune: -7 + Math.random() * 2, gain: 0.055 * vol });
      this.tone({ ...opts, type: 'triangle', detune: 7 + Math.random() * 2, gain: 0.07 * vol });
    }
  }

  /** 55 Hz resonant taiko thud. */
  private taiko(vol: number, music: boolean): void {
    this.tone({ freq: 88, end: 55, glide: 0.05, attack: 0.002, release: 0.55, gain: 0.5 * vol, lp: 400, wet: 0.35, music });
    this.noise({ dur: 0.3, type: 'lowpass', freq: 140, q: 9, gain: 0.9 * vol, wet: 0.3, music });
    this.noise({ dur: 0.035, freq: 500, q: 0.8, gain: 0.12 * vol, music });
  }

  private triggerMusicStep(): void {
    if (!this.ctx || !this.musicGain) return;
    const s = this.stepIndex;
    switch (this.musicState) {
      case 'SILENCE':
        return;
      case 'PEACEFUL':
        if (s % 16 === 0) this.pad(PAD_PEACE[this.padIndex++ % 4], 1, 1.2, 3.6, 3.6, 1300, 0.8, true);
        return;
      case 'EXPLORATION':
        if (s % 12 === 0) this.pad(PAD_EXPLORE[this.padIndex++ % 4], 1, 1.2, 3.2, 3.6, ZONE_CUTOFF[this.zoneId] ?? 1000, 0.75, true);
        return;
      case 'BOSS_PHASE_1':
        if (s % 24 === 0) this.pad(PAD_BOSS[this.padIndex++ % 4], 1.1, 1.2, 3.2, 3.0, 1000, 0.6, true);
        if ([0, 3, 8, 10].includes(s % 16)) this.taiko(s % 8 === 0 ? 1 : 0.6, true);
        return;
      case 'BOSS_PHASE_2_SSS':
        if (s % 32 === 0) this.pad(PAD_BOSS[this.padIndex++ % 4], 1.2, 1.2, 2.6, 2.4, 1600, 0.55, true);
        if ([0, 3, 4, 6].includes(s % 8)) this.taiko(s % 4 === 0 ? 1.1 : 0.65, true);
        return;
      case 'ASCENSION_REBIRTH':
        if (s % 12 === 0) this.pad(PAD_ASCEND[this.padIndex++ % 4], 1, 1.2, 3.4, 4.0, 1600, 0.9, true);
        return;
    }
  }

  playSfx(name: string, intensity = 1.0, pitch = 1.0): void {
    if (!this.unlocked || !this.ctx || !this.sfxGain) return;
    const vol = Math.min(1.2, intensity);
    const p = pitch;

    // Grounded combat foley (Quickstep, Perfect Dodge, Wood/Steel Parry, Block) skips the manifest
    // recordings for the procedural foley below; loose user files still win.
    const useProceduralFoley =
      name === 'dodge' ||
      name === 'dodge_perfect' ||
      name === 'parry_wood' ||
      name === 'parry_steel' ||
      name === 'parry_block' ||
      // The ice recordings sound like breaking glass; the procedural ice is a low crunch.
      name === 'ice_cast' ||
      name === 'ice_shatter' ||
      // Each extra cleave line raised the recording's pitch into a "ting"; the synth stays low.
      name === 'cleave_line';
    if (!useProceduralFoley && !this.synthOnly.has(name) && this.files && this.playFileSfx(name, vol, pitch)) return;
    if (this.playLoose(name, vol)) return;

    switch (name) {
      case 'swing':
        this.whoosh(0.2, 0.42 * vol, p);
        break;
      case 'hit_wood':
        this.punch(0.55 * vol, 0.2, 110 * p, 36, 1100);
        this.noise({ dur: 0.06, freq: 650, q: 2, gain: 0.35 * vol });
        break;
      case 'hit_blade':
        this.punch(0.55 * vol, 0.2, 110 * p, 36, 1400);
        this.noise({ dur: 0.12, freq: 430, q: 6, gain: 0.8 * vol, wet: 0.15 });
        this.noise({ dur: 0.09, freq: 790, q: 6, gain: 0.6 * vol, wet: 0.15 });
        break;
      case 'hit_heavy':
        this.punch(0.8 * vol, 0.34, 110, 36, 1000, 0.15);
        this.noise({ dur: 0.22, type: 'lowpass', freq: 700, end: 200, q: 0.9, gain: 0.4 * vol });
        break;
      case 'parry_wood':
        // Hardwood club clash: two woody cracks + hollow knock + low punch.
        this.noise({ dur: 0.04, freq: 520 * Math.min(1, p), q: 5, gain: 0.75 * vol, wet: 0.15 });
        this.noise({ dur: 0.035, freq: 820 * Math.min(1, p), q: 5, gain: 0.55 * vol, wet: 0.15 });
        this.punch(0.5 * vol, 0.16, 240, 120, 1000, 0.12);
        this.punch(0.5 * vol, 0.2, 95, 40, 700, 0.05);
        break;
      case 'parry_steel':
      case 'parry_perfect':
        this.anvil(vol, p, name === 'parry_perfect' ? 0.35 : 0.22);
        break;
      case 'parry_block':
        this.punch(0.5 * vol, 0.18, 115, 45, 900, 0.08);
        this.noise({ dur: 0.05, freq: 560, q: 2.4, gain: 0.38 * vol });
        break;
      case 'dodge':
        this.whoosh(0.16, 0.36 * vol);
        break;
      case 'dodge_perfect':
        this.whoosh(0.22, 0.55 * vol, 1, 0.3);
        this.tone({ freq: 62, end: 40, attack: 0.006, release: 0.2, gain: 0.45 * vol, lp: 180 });
        break;
      case 'jump':
        this.whoosh(0.14, 0.2 * vol, 0.8);
        break;
      case 'footstep':
        this.noise({ dur: 0.06, type: 'lowpass', freq: 420, q: 0.8, gain: 0.18 * vol });
        this.tone({ freq: 80, end: 42, glide: 0.05, release: 0.07, gain: 0.14 * vol, lp: 300 });
        break;
      case 'water_splash':
        this.noise({ dur: 0.38, freq: 300, peak: 900, end: 400, q: 0.9, gain: 0.4 * vol, attack: 0.01, wet: 0.2 });
        this.noise({ dur: 0.5, type: 'lowpass', freq: 500, q: 4, gain: 0.25 * vol, attack: 0.02, crackle: true, wet: 0.2 });
        break;
      case 'flask':
        // Liquid gulps + warm restorative swell.
        for (let i = 0; i < 3; i++) this.noise({ dur: 0.08, freq: 300 + i * 80, end: 600 + i * 100, q: 6, gain: 0.9 * vol, delay: i * 0.09 });
        this.swell([146.83, 220], 0.8 * vol, 0.25, 0.9, 0.6);
        break;
      case 'telegraph_gold':
      case 'telegraph_crimson':
      case 'telegraph_cyan':
        // Enemy telegraph warning sound disabled per user request
        break;
      case 'ice_cast':
        // Spell charge: deep cello swell + frosty low-mid breath.
        this.swell([73.42, 110, 146.83], vol, 0.3, 0.5);
        this.noise({ dur: 0.5, freq: 400, end: 850, q: 2.5, gain: 0.35 * vol, attack: 0.25, wet: 0.5 });
        break;
      case 'ice_shatter':
        // Heavy ice crunch: low thump + crumbling lowpassed crackle + soft snow hiss. No tonal pings.
        this.punch(0.65 * vol, 0.3, 95, 34, 800, 0.12);
        this.noise({ dur: 0.32, type: 'lowpass', freq: 1100, end: 280, q: 0.8, gain: 0.6 * vol, crackle: true, wet: 0.25 });
        this.noise({ dur: 0.5, type: 'lowpass', freq: 520, q: 0.7, gain: 0.22 * vol, attack: 0.03, wet: 0.4, delay: 0.04 });
        break;
      case 'cleave_focus_start':
        // Reverse inhale swell + dark brass drone.
        this.noise({ dur: 0.7, freq: 120, end: 700, q: 1.8, gain: 0.35 * vol, attack: 0.55, wet: 0.6 });
        this.swell([65.41, 98], vol, 0.45, 0.5, 0.5);
        break;
      case 'cleave_line': {
        // Low air-cut: dark swish that rises only slightly per extra line (pitch capped at 1.15).
        const lp = Math.min(1.15, p);
        this.noise({ dur: 0.2, freq: 200 * lp, end: 520 * lp, q: 1.6, gain: 0.6 * vol, attack: 0.03, wet: 0.25 });
        this.punch(0.35 * vol, 0.14, 120, 48, 700, 0.1, 0.03);
        break;
      }
      case 'cleave_silence':
        this.triggerSakugaSilence(45);
        break;
      case 'cleave_rip':
        this.noise({ dur: 0.4, freq: 900, end: 160, q: 1.4, gain: 0.6 * vol, drive: true, wet: 0.4 });
        this.braam(0.6 * vol, 0.9, 55, 55, 32, 0.01);
        this.punch(0.7 * vol, 0.4, 110, 34, 1200, 0.2);
        break;
      case 'cleave_sheathe':
        // Blade home in the scabbard: muted steel body + sub drop.
        this.anvil(0.6 * vol, 0.9, 0.3);
        this.punch(0.6 * vol, 0.5, 70, 30, 800, 0.2, 0.05);
        break;
      case 'phoenix_cast':
        this.swell([65.41, 98, 130.81], vol, 0.25, 0.6);
        this.whoosh(0.5, 0.35 * vol, 0.7, 0.3);
        this.noise({ dur: 0.8, type: 'lowpass', freq: 300, peak: 800, end: 300, q: 1.5, gain: 0.5 * vol, attack: 0.15, drive: true, wet: 0.35 });
        this.noise({ dur: 0.7, freq: 600, q: 0.8, gain: 0.3 * vol, crackle: true, wet: 0.35 });
        break;
      case 'steam_blast':
        this.noise({ dur: 0.65, freq: 500, end: 900, q: 0.8, gain: 0.5 * vol, attack: 0.02, wet: 0.3 });
        this.punch(0.5 * vol, 0.4, 100, 32, 900, 0.2);
        break;
      case 'wing_unfold':
        this.noise({ dur: 0.6, freq: 150, peak: 700, end: 120, q: 1.2, gain: 0.5 * vol, attack: 0.15, wet: 0.35 });
        this.noise({ dur: 0.7, type: 'lowpass', freq: 600, q: 0.7, gain: 0.15 * vol, attack: 0.3, wet: 0.6 });
        break;
      case 'aerial_dash':
        this.whoosh(0.28, 0.45 * vol, 1, 0.25);
        this.noise({ dur: 0.22, freq: 400, end: 800, q: 0.9, gain: 0.25 * vol, attack: 0.05 });
        break;
      case 'boss_roar':
        this.braam(0.8 * vol, 1.4, 55, 48, 34, 0.1);
        this.tone({ freq: 108, end: 48, type: 'sawtooth', attack: 0.08, release: 1.1, gain: 0.3 * vol, lp: 700, drive: true, wet: 0.4 });
        this.noise({ dur: 1.1, freq: 420, end: 260, q: 1.4, gain: 0.45 * vol, attack: 0.08, drive: true, wet: 0.4 });
        break;
      case 'wing_thump':
        this.punch(0.6 * vol, 0.42, 62, 30, 500, 0.2);
        this.noise({ dur: 0.4, type: 'lowpass', freq: 320, end: 120, q: 0.7, gain: 0.35 * vol, attack: 0.04 });
        break;
      case 'apocalypse_charge':
        // Rising swell: sub 32 -> 55 Hz, braam opens slowly.
        this.braam(vol, 3.2, 41.2, 32, 55, 1.6);
        break;
      case 'apocalypse_beam':
        this.braam(1.1 * vol, 2.8, 41.2, 55, 32, 0.02);
        this.punch(0.8 * vol, 0.5, 110, 34, 1200, 0.25);
        break;
      case 'beam_clash':
        this.braam(0.9 * vol, 2.4, 49, 46, 34, 0.04);
        this.noise({ dur: 2.2, freq: 600, q: 1.2, gain: 0.35 * vol, crackle: true, wet: 0.4 });
        this.anvil(0.6 * vol, 0.9, 0.4);
        break;
      case 'judgment_drop':
        // 60 ms dead-air dip, then the drop lands.
        this.triggerSakugaSilence(60);
        this.braam(1.2 * vol, 3.0, 36.7, 55, 30, 0.01, 0.06);
        this.punch(1.0 * vol, 0.9, 110, 30, 1200, 0.35, 0.06);
        break;
      case 'boss_intro_drum':
        this.taiko(1.3 * vol, false);
        this.punch(0.5 * vol, 0.7, 84, 32, 600, 0.35);
        break;
      case 'soul_absorb':
        this.noise({ dur: 1.1, freq: 800, end: 160, q: 2, gain: 0.42 * vol, attack: 0.7, wet: 0.6 });
        this.swell([73.42, 110], vol, 0.6, 0.7, 0.7);
        break;
      case 'time_reverse_tick':
        this.clockTick(vol, p);
        break;
      case 'rebirth_wave':
        this.swell([65.41, 98, 146.83, 220], vol, 0.6, 1.6, 0.7);
        this.pad(PAD_ASCEND[0], 2 * vol, 0.6, 0.8, 2.2, 1000, 0.9, false);
        this.noise({ dur: 1.8, freq: 200, peak: 800, end: 300, q: 0.7, gain: 0.3 * vol, attack: 0.5, wet: 0.8 });
        this.tone({ freq: 55, end: 36, attack: 0.3, release: 1.6, gain: 0.4 * vol, lp: 160 });
        break;
      case 'shrine_rest':
        this.pad([146.83, 220, 293.66], 1.8 * vol, 0.5, 0.4, 1.6, 1000, 0.9, false);
        this.noise({ dur: 1.2, type: 'lowpass', freq: 500, q: 0.7, gain: 0.1 * vol, attack: 0.5, wet: 0.8 });
        break;
      case 'parents_grace':
        this.pad([146.83, 220, 293.66, 369.99], 1.8 * vol, 0.35, 0.4, 1.4, 1100, 0.9, false);
        this.noise({ dur: 1.0, type: 'lowpass', freq: 600, q: 0.7, gain: 0.12 * vol, attack: 0.3, wet: 0.9 });
        break;
      case 'impact_light':
        this.punch(0.6 * vol, 0.28, 100, 38, 1200, 0.12);
        break;
      case 'impact_heavy':
        this.punch(0.9 * vol, 0.55, 110, 34, 1200, 0.2);
        this.noise({ dur: 0.3, type: 'lowpass', freq: 900, end: 200, q: 0.8, gain: 0.45 * vol, drive: true, wet: 0.2 });
        break;
      case 'impact_ultimate':
        this.punch(1.1 * vol, 0.95, 110, 30, 1200, 0.3);
        this.braam(0.7 * vol, 1.2, 41.2, 48, 30, 0.01);
        this.noise({ dur: 0.4, freq: 700, q: 0.8, gain: 0.45 * vol, crackle: true, wet: 0.4 });
        break;
      case 'sonic_boom':
        this.punch(0.75 * vol, 0.4, 135, 36, 1200, 0.2);
        this.noise({ dur: 0.32, freq: 500, end: 900, q: 0.85, gain: 0.42 * vol, wet: 0.2 });
        this.noise({ dur: 0.25, type: 'lowpass', freq: 520, q: 0.9, gain: 0.4 * vol, drive: true });
        break;
      case 'eclipse_pinch':
        // Vacuum implosion: reverse suck down into silence.
        this.noise({ dur: 0.34, freq: 800, end: 120, q: 2.2, gain: 0.45 * vol, attack: 0.28, wet: 0.4 });
        this.tone({ freq: 220, end: 40, type: 'sawtooth', attack: 0.2, release: 0.14, gain: 0.2 * vol, lp: 500, drive: true });
        break;
      case 'bird_chirp': {
        // Distant dove coo (soft, low) instead of high songbird chirps.
        const base = (420 + Math.random() * 80) * Math.min(1, p);
        this.tone({ freq: base, end: base * 0.88, attack: 0.05, release: 0.22, gain: 0.07 * vol, lp: 700, wet: 0.5 });
        this.tone({ freq: base * 0.95, end: base * 0.8, attack: 0.06, release: 0.3, gain: 0.06 * vol, lp: 700, wet: 0.5, delay: 0.32 });
        break;
      }
      case 'rumble':
        this.tone({ freq: 58 * p, end: 34, type: 'sawtooth', attack: 0.18, release: 1.35, gain: 0.32 * vol, lp: 180, drive: true, wet: 0.2 });
        this.noise({ dur: 1.5, type: 'lowpass', freq: 220, q: 1.1, gain: 0.42 * vol, attack: 0.15, drive: true, wet: 0.2 });
        break;
      case 'explosion':
        this.punch(1.1 * vol, 1.2, 95, 26, 1200, 0.3);
        this.noise({ dur: 1.4, type: 'lowpass', freq: 1000, end: 180, q: 0.7, gain: 0.7 * vol, drive: true, wet: 0.4 });
        this.noise({ dur: 1.0, freq: 600, q: 0.8, gain: 0.3 * vol, crackle: true, wet: 0.4, delay: 0.05 });
        break;
      case 'door_step':
        this.punch(0.3 * vol, 0.14, 150, 70, 700, 0.1);
        this.noise({ dur: 0.08, type: 'lowpass', freq: 480, q: 0.8, gain: 0.18 * vol });
        break;
      case 'wisp_chime':
        // Airy wisp breath: soft low pad, no bell.
        this.pad([293.66, 440], 1.1 * vol, 0.15, 0.2, 1.0, 1000, 0.85, false);
        this.noise({ dur: 0.9, type: 'lowpass', freq: 600, q: 0.7, gain: 0.1 * vol, attack: 0.2, wet: 0.9 });
        break;
      case 'ui_rank_up':
        this.noise({ dur: 0.6, freq: 200, end: 700, q: 1.4, gain: 0.25 * vol, attack: 0.45, wet: 0.5 });
        this.swell([98, 146.83], 0.7 * vol, 0.25, 0.5, 0.5);
        this.softThud(vol, 160);
        break;
      case 'ui_save':
        this.softThud(vol, 170);
        this.pad([146.83, 220], 1.3 * vol, 0.12, 0.15, 0.7, 900, 0.6, false);
        break;
      default:
        // ui_click, ui_confirm and any unknown cue: soft muted leather/stone thud.
        this.softThud(vol, name === 'ui_confirm' ? 190 : 180);
        break;
    }
  }


  /** Play the recorded version of a synth cue; false = not available, synthesise instead. */
  private playFileSfx(name: string, vol: number, pitch: number): boolean {
    const f = this.files!;
    if (name === 'boss_roar') {
      // Prologue / climax roars belong to Ignis Rex; field roars to the active boss.
      const id = BOSS_ROAR[this.boss] ?? 'ignis_roar';
      f.duckMusic(0.5, 2.5);
      return f.playSfx(id, vol, 1, 1.5);
    }
    if (name === 'time_reverse_tick') {
      const now = performance.now();
      if (now - this.lastRewind < 2800) return true;
      this.lastRewind = now;
      return f.playSfx('time_rewind', vol);
    }
    const id = SFX_FILE[name];
    if (!id) return false;
    if (name === 'parry_perfect') f.duckHit();
    const rate = name.startsWith('hit_') ? 0.94 + Math.random() * 0.12 : Math.min(1.3, Math.max(0.8, pitch));
    return f.playSfx(id, vol, rate);
  }
}
