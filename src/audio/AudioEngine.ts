import { bus } from '../core/EventBus';
import { FileAudio, type ManifestTrack } from './FileAudio';

export type MusicState = 'SILENCE' | 'PEACEFUL' | 'EXPLORATION' | 'BOSS_PHASE_1' | 'BOSS_PHASE_2_SSS' | 'ASCENSION_REBIRTH';

const MAX_VOICES = 24;

// D Major / D Minor / D Lydian note frequencies (Hz)
const D_MAJOR_PENT = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99];
const D_MINOR = [146.83, 174.61, 220.0, 261.63, 293.66, 329.63, 349.23, 440.0];
const D_LYDIAN_CHORD = [146.83, 220.0, 293.66, 369.99, 415.3, 587.33];

/** Synth SFX name → recorded file id in public/audio/audio-manifest.json. */
const SFX_FILE: Record<string, string> = {
  hit_wood: 'hit_1',
  hit_blade: 'hit_2',
  hit_heavy: 'hit_3',
  parry_perfect: 'parry',
  dodge: 'dodge',
  flask: 'flask',
  telegraph_gold: 'tell_gold',
  telegraph_crimson: 'tell_red',
  telegraph_cyan: 'tell_blue',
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
 * Hybrid Web Audio Engine: recorded music / ambience / SFX / voice from the manifest
 * (FileAudio), with the original procedural synthesis kept as a per-sound fallback:
 * - Master DynamicsCompressor + Gain + Low-Pass Ducking Filter (for Chrono-Slash Focus)
 * - Strict 24-voice polyphony cap
 * - 5-State Adaptive Soundtrack Sequencer (Peaceful, Exploration, Boss Phase 1, Boss Phase 2/SSS, Ascension/Rebirth)
 * - Full Psychoacoustic Combat, Parry, Sakuga Cleave, Ice, Fire, Dragon Roar & Time Reverse SFX
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private duckFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private activeVoices = 0;
  private masterVolume = 0.75;
  private musicState: MusicState = 'PEACEFUL';
  private zoneId = 0;
  private stepIndex = 0;
  private stepTimer = 0;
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
      this.musicState = state;
      this.trackOverride = track;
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

    this.ctx = new AudioCtx();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 6;

    this.duckFilter = this.ctx.createBiquadFilter();
    this.duckFilter.type = 'lowpass';
    this.duckFilter.frequency.value = 18000;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.32;

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.78;

    this.musicGain.connect(this.duckFilter);
    this.sfxGain.connect(this.duckFilter);
    this.duckFilter.connect(comp);
    comp.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    // Pre-bake 1.5s white noise buffer once for crisp snares, crashes, fire, and ice shatters
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * 1.5);
    this.noiseBuffer = this.ctx.createBuffer(1, len, sr);
    const ch = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;

    this.unlocked = true;

    this.files = new FileAudio(this.ctx, this.duckFilter, (t) => this.showVoiceSubtitle(t));
    this.applyFileMix();
    void this.files.init();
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
    if (this.filesActive) return;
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
    this.stepTimer -= stepInterval;
    this.triggerMusicStep();
    this.stepIndex = (this.stepIndex + 1) % 32;
  }

  private canSpawnVoice(): boolean {
    return this.activeVoices < MAX_VOICES;
  }

  private trackVoice(dur: number): void {
    this.activeVoices++;
    setTimeout(() => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, Math.ceil(dur * 1000) + 40);
  }

  private triggerMusicStep(): void {
    if (!this.ctx || !this.musicGain || !this.canSpawnVoice()) return;
    if (this.musicState === 'SILENCE') return;
    const t = this.ctx.currentTime;

    if (this.musicState === 'PEACEFUL') {
      // D Major pentatonic plucked harp arpeggio + warm sine pad on beat 0/16
      const pattern = [0, 2, 4, 5, 7, 5, 4, 2];
      const freq = D_MAJOR_PENT[pattern[this.stepIndex % pattern.length]];
      this.playTone(freq, 'triangle', 0.01, 0.55, 0.14, this.musicGain, 2200);
      if (this.stepIndex % 8 === 0) {
        this.playTone(146.83, 'sine', 0.4, 2.2, 0.16, this.musicGain, 600);
        this.playTone(220.0, 'sine', 0.4, 2.2, 0.09, this.musicGain, 700);
      }
      return;
    }

    if (this.musicState === 'EXPLORATION') {
      if (this.stepIndex % 8 === 0) {
        this.playTone(73.42, 'sawtooth', 0.5, 3.2, 0.11, this.musicGain, 260);
      }
      if (this.stepIndex % 4 === 2) {
        const note = D_MINOR[(this.stepIndex + this.zoneId * 2) % D_MINOR.length];
        const wave: OscillatorType = this.zoneId === 1 ? 'sine' : this.zoneId === 2 ? 'triangle' : 'sawtooth';
        const mult = this.zoneId === 1 ? 2.0 : 1.0;
        this.playTone(note * mult, wave, 0.05, 1.1, 0.08, this.musicGain, this.zoneId === 3 ? 480 : 1800);
      }
      return;
    }

    if (this.musicState === 'BOSS_PHASE_1' || this.musicState === 'BOSS_PHASE_2_SSS') {
      const intense = this.musicState === 'BOSS_PHASE_2_SSS';
      // Driving war-drum membrane hits
      if (this.stepIndex % 4 === 0 || (intense && this.stepIndex % 2 === 0)) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(intense ? 115 : 95, t);
        osc.frequency.exponentialRampToValueAtTime(34, t + 0.16);
        g.gain.setValueAtTime(0.28, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(g).connect(this.musicGain);
        osc.start(t);
        osc.stop(t + 0.23);
        this.trackVoice(0.23);
      }
      // Dark brass sawtooth ostinato
      if (this.stepIndex % 2 === 0) {
        const bass = [73.42, 73.42, 87.31, 65.41][Math.floor(this.stepIndex / 4) % 4];
        this.playTone(bass, 'sawtooth', 0.01, 0.22, 0.15, this.musicGain, intense ? 950 : 580);
      }
      // High soaring lead line in Phase 2 / Style S+
      if (intense && this.stepIndex % 3 === 0) {
        const lead = D_MINOR[(this.stepIndex * 3) % D_MINOR.length] * 2;
        this.playTone(lead, 'sawtooth', 0.02, 0.3, 0.1, this.musicGain, 2400);
      }
      return;
    }

    if (this.musicState === 'ASCENSION_REBIRTH') {
      if (this.stepIndex % 4 === 0) {
        const f = D_LYDIAN_CHORD[(this.stepIndex / 4) % D_LYDIAN_CHORD.length];
        this.playTone(f, 'sawtooth', 0.35, 2.2, 0.1, this.musicGain, 1200);
        this.playTone(f * 1.006, 'triangle', 0.35, 2.2, 0.09, this.musicGain, 1600);
      }
      if (this.stepIndex % 6 === 0) {
        this.playTone(1174.66, 'sine', 0.01, 1.4, 0.1, this.musicGain, 4000);
      }
    }
  }

  private playTone(
    freq: number,
    type: OscillatorType,
    attack: number,
    release: number,
    gainVal: number,
    dest: AudioNode,
    cutoff = 6000,
    endFreq?: number,
  ): void {
    if (!this.ctx || !this.canSpawnVoice()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + attack + release);
    }

    filter.type = 'lowpass';
    filter.frequency.value = cutoff;

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);

    osc.connect(filter).connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + attack + release + 0.02);
    this.trackVoice(attack + release);
  }

  private playNoise(duration: number, filterType: BiquadFilterType, freq: number, q: number, gainVal: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || !this.canSpawnVoice()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter).connect(g).connect(this.sfxGain);
    src.start(t);
    src.stop(t + duration + 0.02);
    this.trackVoice(duration);
  }

  /** Fast sweeping bandpass noise for crisp aerodynamic Quickstep & Perfect Dodge WHOOSH-SLIP. */
  private playSweptNoise(
    duration: number,
    startHz: number,
    peakHz: number,
    endHz: number,
    q: number,
    gainVal: number,
  ): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || !this.canSpawnVoice()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(startHz, t);
    filter.frequency.exponentialRampToValueAtTime(peakHz, t + duration * 0.36);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endHz), t + duration);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + duration * 0.16);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter).connect(g).connect(this.sfxGain);
    src.start(t);
    src.stop(t + duration + 0.02);
    this.trackVoice(duration);
  }

  playSfx(name: string, intensity = 1.0, pitch = 1.0): void {
    if (!this.unlocked || !this.ctx || !this.sfxGain) return;
    const vol = Math.min(1.2, intensity);

    // Grounded combat foley (Quickstep, Perfect Dodge air-slice, Wood/Steel Parry, Normal Block) always uses
    // our custom modal/bandpass foley synth for crisp Sekiro/Bloodborne weapon realism!
    const useProceduralFoley =
      name === 'dodge' ||
      name === 'dodge_perfect' ||
      name === 'parry_wood' ||
      name === 'parry_steel' ||
      name === 'parry_block';
    if (!useProceduralFoley && this.files && this.playFileSfx(name, vol, pitch)) return;

    switch (name) {
      case 'swing':
        this.playNoise(0.14, 'bandpass', 720 * pitch, 2.2, 0.26 * vol);
        this.playTone(210 * pitch, 'sine', 0.01, 0.11, 0.12 * vol, this.sfxGain, 1200, 95);
        break;
      case 'hit_wood':
        this.playTone(130 * pitch, 'triangle', 0.005, 0.14, 0.42 * vol, this.sfxGain, 900, 48);
        this.playNoise(0.07, 'bandpass', 1400, 1.4, 0.25 * vol);
        break;
      case 'hit_blade':
        this.playTone(185 * pitch, 'sawtooth', 0.004, 0.12, 0.34 * vol, this.sfxGain, 1600, 58);
        this.playTone(1480 * pitch, 'sine', 0.004, 0.16, 0.18 * vol, this.sfxGain, 5000, 920);
        break;
      case 'hit_heavy':
        this.playTone(98, 'sine', 0.005, 0.28, 0.55 * vol, this.sfxGain, 420, 32);
        this.playNoise(0.18, 'lowpass', 700, 0.9, 0.36 * vol);
        break;
      case 'parry_wood': {
        // Hardwood Club Clash (wpn_0_club): sharp woody crack (750Hz + 1850Hz high-Q bursts, 30ms)
        // + hollow dense wood body knock (260Hz -> 140Hz) + tight low impact thud (90Hz -> 42Hz)
        this.playNoise(0.032, 'bandpass', 750 * pitch, 6.5, 0.52 * vol);
        this.playNoise(0.028, 'bandpass', 1850 * pitch, 7.0, 0.44 * vol);
        this.playTone(260 * pitch, 'triangle', 0.002, 0.14, 0.46 * vol, this.sfxGain, 1100, 140 * pitch);
        this.playTone(90, 'sine', 0.003, 0.19, 0.54 * vol, this.sfxGain, 280, 42);
        break;
      }
      case 'parry_steel':
      case 'parry_perfect': {
        // Sekiro-inspired Forged Steel Deflect: 5 inharmonic metallic modal partials with staggered crisp decays
        // + 22ms gritty high-pass metal-scrape transient + punchy low chest hit (100Hz -> 45Hz)
        const modes: Array<[number, number, number]> = [
          [1240, 0.48, 0.24],
          [1890, 0.55, 0.22],
          [2730, 0.38, 0.18],
          [3960, 0.26, 0.15],
          [5340, 0.18, 0.11],
        ];
        for (let i = 0; i < modes.length; i++) {
          const [freq, dec, g] = modes[i];
          this.playTone(freq * pitch, 'sine', 0.0015, dec, g * vol, this.sfxGain, 9500);
        }
        this.playNoise(0.024, 'highpass', 3200, 1.4, 0.42 * vol);
        this.playTone(100, 'sine', 0.003, 0.2, 0.5 * vol, this.sfxGain, 320, 45);
        break;
      }
      case 'parry_block':
        // Heavy muted impact thud + dampened guard clack (ZERO synth square-wave beep!)
        this.playTone(115, 'sine', 0.004, 0.16, 0.44 * vol, this.sfxGain, 340, 48);
        this.playNoise(0.045, 'bandpass', 680 * pitch, 2.8, 0.32 * vol);
        break;
      case 'dodge': {
        // Crisp aerodynamic quickstep air-slice (bandpass sweep 400Hz -> 1250Hz -> 280Hz over 120ms)
        this.playSweptNoise(0.12, 400, 1250, 280, 2.4, 0.26 * vol);
        break;
      }
      case 'dodge_perfect': {
        // Perfect Dodge WHOOSH-SLIP (fast sweeping bandpass 350Hz -> 1500Hz -> 250Hz over 140ms) + 52Hz air-pocket
        this.playSweptNoise(0.14, 350, 1500, 250, 2.8, 0.42 * vol);
        this.playTone(58, 'sine', 0.006, 0.18, 0.48 * vol, this.sfxGain, 180, 44);
        break;
      }
      case 'jump':
        this.playTone(170, 'sine', 0.01, 0.14, 0.16 * vol, this.sfxGain, 1200, 340);
        break;
      case 'footstep':
        this.playNoise(0.05, 'lowpass', 380, 0.8, 0.14 * vol);
        break;
      case 'water_splash':
        this.playNoise(0.32, 'bandpass', 1200, 0.9, 0.32 * vol);
        break;
      case 'flask':
        this.playTone(440, 'sine', 0.02, 0.42, 0.22 * vol, this.sfxGain, 3200, 880);
        this.playTone(659.25, 'triangle', 0.06, 0.45, 0.18 * vol, this.sfxGain, 3600, 1174);
        break;
      case 'telegraph_gold':
        this.playTone(1180, 'sine', 0.01, 0.32, 0.25 * vol, this.sfxGain, 5000, 1560);
        break;
      case 'telegraph_crimson':
        this.playTone(210, 'sawtooth', 0.02, 0.38, 0.28 * vol, this.sfxGain, 900, 125);
        break;
      case 'telegraph_cyan':
        this.playTone(940, 'triangle', 0.01, 0.36, 0.26 * vol, this.sfxGain, 6000, 1880);
        break;
      case 'ice_cast':
        this.playNoise(0.28, 'highpass', 2600, 1.6, 0.28 * vol);
        this.playTone(1320, 'sine', 0.01, 0.38, 0.22 * vol, this.sfxGain, 6000, 2400);
        break;
      case 'ice_shatter':
        this.playNoise(0.34, 'highpass', 3100, 1.2, 0.42 * vol);
        this.playTone(2200, 'triangle', 0.003, 0.22, 0.24 * vol, this.sfxGain, 8000, 960);
        this.playTone(120, 'sine', 0.005, 0.25, 0.4 * vol, this.sfxGain, 400, 42);
        break;
      case 'cleave_focus_start':
        this.playTone(540, 'sine', 0.04, 0.55, 0.22 * vol, this.sfxGain, 3500, 1180);
        break;
      case 'cleave_line':
        this.playTone(1120 * pitch, 'sine', 0.008, 0.24, 0.24 * vol, this.sfxGain, 7000, 2240 * pitch);
        break;
      case 'cleave_silence':
        this.triggerSakugaSilence(45);
        break;
      case 'cleave_rip':
        this.playNoise(0.26, 'bandpass', 2400, 1.8, 0.48 * vol);
        this.playTone(1950, 'sawtooth', 0.005, 0.25, 0.26 * vol, this.sfxGain, 6500, 380);
        this.playTone(62, 'sine', 0.01, 0.55, 0.65 * vol, this.sfxGain, 220, 30);
        break;
      case 'cleave_sheathe':
        // Crisp 3.4kHz metallic sheath snap ("KASHING!") + 32Hz sub-bass drop
        this.playTone(3420, 'sine', 0.002, 0.32, 0.36 * vol, this.sfxGain, 9000, 2850);
        this.playTone(5120, 'triangle', 0.002, 0.18, 0.22 * vol, this.sfxGain, 9500);
        this.playTone(48, 'sine', 0.005, 0.55, 0.62 * vol, this.sfxGain, 180, 30);
        break;
      case 'phoenix_cast':
        this.playNoise(0.75, 'bandpass', 580, 0.9, 0.45 * vol);
        this.playTone(440, 'sawtooth', 0.05, 0.72, 0.24 * vol, this.sfxGain, 2200, 196);
        break;
      case 'steam_blast':
        this.playNoise(0.65, 'bandpass', 1600, 0.8, 0.5 * vol);
        this.playTone(90, 'sine', 0.01, 0.45, 0.52 * vol, this.sfxGain, 320, 32);
        break;
      case 'wing_unfold':
        this.playNoise(0.45, 'bandpass', 950, 1.2, 0.32 * vol);
        this.playTone(587.33, 'triangle', 0.04, 0.85, 0.26 * vol, this.sfxGain, 4500, 880);
        break;
      case 'aerial_dash':
        this.playNoise(0.28, 'highpass', 1400, 1.0, 0.34 * vol);
        this.playTone(320, 'sine', 0.01, 0.26, 0.28 * vol, this.sfxGain, 1800, 720);
        break;
      case 'apocalypse_charge':
        // Terrifying rising turbine/roar 45Hz -> 140Hz over ~3s
        this.playTone(45, 'sawtooth', 1.2, 2.2, 0.42 * vol, this.sfxGain, 420, 140);
        this.playTone(67.5, 'sawtooth', 1.4, 2.0, 0.26 * vol, this.sfxGain, 600, 210);
        this.playNoise(3.0, 'bandpass', 260, 0.9, 0.3 * vol);
        break;
      case 'apocalypse_beam':
        this.playTone(55, 'sawtooth', 0.02, 2.6, 0.5 * vol, this.sfxGain, 380, 38);
        this.playNoise(2.8, 'lowpass', 900, 0.6, 0.5 * vol);
        this.playNoise(1.2, 'highpass', 3200, 0.8, 0.22 * vol);
        break;
      case 'beam_clash':
        this.playNoise(2.4, 'bandpass', 1800, 0.7, 0.42 * vol);
        this.playTone(880, 'triangle', 0.01, 1.4, 0.16 * vol, this.sfxGain, 5000, 660);
        this.playTone(1318.5, 'sine', 0.01, 1.8, 0.14 * vol, this.sfxGain, 6000, 1174.7);
        break;
      case 'judgment_drop':
        // 30Hz sub-bass drop + soaring D-Lydian choir chord
        this.playTone(30, 'sine', 0.01, 2.8, 0.7 * vol, this.sfxGain, 200, 26);
        this.playNoise(1.4, 'lowpass', 500, 0.7, 0.45 * vol);
        for (const f of D_LYDIAN_CHORD) this.playTone(f, 'triangle', 0.35, 3.4, 0.07 * vol, this.sfxGain, 3200, f);
        break;
      case 'wing_thump':
        // Heavy dragon downstroke: sub-bass air push + low rushing whoosh
        this.playTone(62, 'sine', 0.01, 0.42, 0.5 * vol, this.sfxGain, 240, 34);
        this.playNoise(0.38, 'lowpass', 320, 0.7, 0.3 * vol);
        break;
      case 'boss_roar':
        this.playTone(108, 'sawtooth', 0.08, 1.15, 0.42 * vol, this.sfxGain, 520, 48);
        this.playTone(164, 'sawtooth', 0.1, 1.05, 0.28 * vol, this.sfxGain, 760, 62);
        this.playNoise(1.0, 'bandpass', 420, 1.2, 0.36 * vol);
        break;
      case 'boss_intro_drum':
        this.playTone(84, 'sine', 0.005, 0.75, 0.62 * vol, this.sfxGain, 260, 32);
        this.playNoise(0.32, 'lowpass', 360, 0.8, 0.35 * vol);
        break;
      case 'soul_absorb':
        this.playTone(293.66, 'triangle', 0.08, 1.2, 0.28 * vol, this.sfxGain, 3200, 880);
        this.playTone(440, 'sine', 0.12, 1.2, 0.22 * vol, this.sfxGain, 4000, 1174);
        break;
      case 'time_reverse_tick':
        this.playTone(880 * pitch, 'sine', 0.05, 0.09, 0.18 * vol, this.sfxGain, 5000, 1320 * pitch);
        break;
      case 'rebirth_wave':
        this.playTone(146.83, 'sawtooth', 0.1, 2.2, 0.34 * vol, this.sfxGain, 1400, 293.66);
        this.playTone(587.33, 'triangle', 0.15, 2.4, 0.28 * vol, this.sfxGain, 5200, 1174.66);
        this.playNoise(1.4, 'bandpass', 1200, 0.7, 0.32 * vol);
        break;
      case 'shrine_rest':
        this.playTone(587.33, 'sine', 0.05, 0.9, 0.24 * vol, this.sfxGain, 4000, 880);
        break;
      case 'parents_grace':
        this.playTone(587.33, 'triangle', 0.02, 1.1, 0.32 * vol, this.sfxGain, 5000, 1174.66);
        this.playTone(739.99, 'sine', 0.04, 1.2, 0.26 * vol, this.sfxGain, 5500, 1479.98);
        break;
      case 'impact_light':
        this.playTone(92, 'sine', 0.004, 0.28, 0.55 * vol, this.sfxGain, 320, 38);
        this.playNoise(0.11, 'bandpass', 1800, 1.2, 0.32 * vol);
        break;
      case 'impact_heavy':
        // Layered 36Hz sub-bass shock drop + sharp crack transient
        this.playTone(110, 'sine', 0.004, 0.52, 0.72 * vol, this.sfxGain, 260, 34);
        this.playTone(62, 'triangle', 0.006, 0.65, 0.45 * vol, this.sfxGain, 190, 32);
        this.playNoise(0.24, 'bandpass', 2200, 1.0, 0.48 * vol);
        break;
      case 'impact_ultimate':
        // Colossal 32Hz sub-bass drop + shattering celestial crack + ringing harmonic overtone
        this.playTone(88, 'sine', 0.004, 0.95, 0.85 * vol, this.sfxGain, 220, 30);
        this.playTone(48, 'sawtooth', 0.006, 0.85, 0.48 * vol, this.sfxGain, 160, 28);
        this.playNoise(0.38, 'bandpass', 2800, 0.9, 0.58 * vol);
        this.playTone(2160, 'sine', 0.005, 0.55, 0.24 * vol, this.sfxGain, 8000, 1280);
        break;
      case 'sonic_boom':
        // Aerodynamic pressure crack + supersonic air-rip boom
        this.playTone(135, 'sine', 0.003, 0.38, 0.62 * vol, this.sfxGain, 360, 36);
        this.playNoise(0.32, 'highpass', 1350, 0.85, 0.46 * vol);
        this.playNoise(0.22, 'lowpass', 520, 0.9, 0.42 * vol);
        break;
      case 'eclipse_pinch':
        // Vacuum implosion pull before supernova
        this.playTone(440, 'sine', 0.18, 0.15, 0.28 * vol, this.sfxGain, 3000, 62);
        this.playNoise(0.26, 'bandpass', 900, 2.4, 0.34 * vol);
        break;
      case 'bird_chirp': {
        // Morning songbird double-trill synthesized with rapid sine frequency sweeps
        const base = (2400 + Math.random() * 650) * pitch;
        this.playTone(base, 'sine', 0.012, 0.09, 0.14 * vol, this.sfxGain, 7000, base * 1.38);
        setTimeout(() => {
          if (!this.sfxGain) return;
          this.playTone(base * 1.18, 'sine', 0.01, 0.11, 0.13 * vol, this.sfxGain, 7000, base * 0.92);
        }, 115);
        setTimeout(() => {
          if (!this.sfxGain) return;
          this.playTone(base * 1.25, 'sine', 0.01, 0.08, 0.11 * vol, this.sfxGain, 7000, base * 1.52);
        }, 250);
        break;
      }
      case 'rumble':
        // Deep earth-shaking tremor (40-75Hz sub + lowpass noise)
        this.playTone(58 * pitch, 'sawtooth', 0.18, 1.35, 0.36 * vol, this.sfxGain, 180, 34);
        this.playNoise(1.4, 'lowpass', 220, 1.1, 0.38 * vol);
        break;
      case 'explosion':
        // Massive shockwave blast: sub-bass drop + roaring broadband burst + ringing ear tone
        this.playTone(95, 'sine', 0.005, 1.25, 0.85 * vol, this.sfxGain, 260, 26);
        this.playTone(52, 'sawtooth', 0.008, 1.1, 0.52 * vol, this.sfxGain, 190, 24);
        this.playNoise(1.3, 'lowpass', 920, 0.7, 0.68 * vol);
        this.playTone(2650, 'sine', 0.04, 1.4, 0.12 * vol, this.sfxGain, 5000, 2500);
        break;
      case 'door_step':
        this.playTone(145, 'triangle', 0.01, 0.12, 0.24 * vol, this.sfxGain, 680, 72);
        this.playNoise(0.08, 'lowpass', 480, 0.8, 0.18 * vol);
        break;
      case 'wisp_chime':
        this.playTone(587.33 * pitch, 'sine', 0.02, 1.1, 0.22 * vol, this.sfxGain, 5500, 880 * pitch);
        this.playTone(880 * pitch, 'triangle', 0.06, 1.25, 0.18 * vol, this.sfxGain, 6000, 1318.5 * pitch);
        break;
      case 'ui_rank_up':
        this.playTone(440, 'triangle', 0.015, 0.45, 0.28 * vol, this.sfxGain, 5000, 659.25);
        this.playTone(587.33, 'sine', 0.08, 0.65, 0.26 * vol, this.sfxGain, 6000, 880);
        this.playTone(880, 'triangle', 0.14, 0.75, 0.22 * vol, this.sfxGain, 7000, 1174.66);
        break;
      case 'ui_confirm':
        this.playTone(660, 'sine', 0.008, 0.18, 0.2 * vol, this.sfxGain, 4500, 990);
        break;
      case 'ui_save':
        this.playTone(523.25, 'triangle', 0.015, 0.45, 0.24 * vol, this.sfxGain, 4500, 783.99);
        this.playTone(783.99, 'sine', 0.07, 0.55, 0.2 * vol, this.sfxGain, 5500, 1046.5);
        break;
      default:
        this.playTone(680, 'sine', 0.005, 0.08, 0.14 * vol, this.sfxGain, 3200);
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
