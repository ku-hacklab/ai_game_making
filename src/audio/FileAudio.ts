/**
 * File-based audio layer driven by public/audio/audio-manifest.json
 * (see EMBERBOUND_AUDIO_GUIDE.md). Music/ambience loop with manifest loop points,
 * SFX honour syncAt, voices play in a queue and duck the music bus.
 * Every failure is a single console.warn; callers fall back to synthesis.
 */
export type AudioBusName = 'music' | 'ambience' | 'sfx' | 'voice';

export interface ManifestTrack {
  id: string;
  bus: AudioBusName;
  file: string;
  duration: number;
  loop: boolean;
  loopStart?: number;
  loopEnd?: number;
  syncAt?: number;
  speaker?: string;
  textEn?: string;
}

interface LoopVoice {
  id: string;
  src: AudioBufferSourceNode | null;
  gain: GainNode;
  stopped: boolean;
}

const MUSIC_CACHE = 4;
/** Recordings with a lot of 2–6 kHz "ting" energy (measured): routed through an extra darkening filter. */
const BRIGHT_SFX = new Set([
  'parry', 'air_dash', 'steam_blast',
  'mantis_cry', 'mantis_death', 'mantis_hurt',
]);
/**
 * Ringing metal recordings: pitched down, cut hard above 2.4 kHz, played quieter and faded out early
 * so the cleave reads as a low, heavy cut without a long "ting" tail. tail = seconds before the fade ends.
 */
const DEEP_SFX: Record<string, { rate: number; gain: number; tail: number }> = {
  cleave_cut: { rate: 0.8, gain: 0.6, tail: 0.38 },
  cleave_sheath: { rate: 0.78, gain: 0.5, tail: 0.3 },
  cleave_collapse: { rate: 0.9, gain: 0.8, tail: 1.6 },
};
const DUCK_VOICE = 0.32; // ≈ −10 dB
const DUCK_HIT = 0.5; // ≈ −6 dB

export class FileAudio {
  ready = false;
  private failed = false;
  private tracks = new Map<string, ManifestTrack>();
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private musicLru: string[] = [];
  private warned = false;

  private musicBus: GainNode;
  private ambBus: GainNode;
  private sfxBus: GainNode;
  /** Extra tone-down stage for BRIGHT_SFX, feeding sfxBus. */
  private sfxDark: AudioNode;
  /** Heavier tone-down stage for DEEP_SFX, feeding sfxBus. */
  private sfxDeep: AudioNode;
  private voiceBus: GainNode;
  private duck: GainNode;

  private music: LoopVoice | null = null;
  private wantedMusic: string | null = null;
  private ambience: LoopVoice[] = [];
  private wantedAmb = '';
  private voiceQueue: string[] = [];
  private voicePlaying = false;
  private voiceSrc: AudioBufferSourceNode | null = null;
  private voiceToken = 0;
  private lastSfxAt = new Map<string, number>();

  constructor(private ctx: AudioContext, out: AudioNode, private onVoiceStart: (t: ManifestTrack) => void) {
    this.duck = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.75;
    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = 0.7;
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 1.0;
    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.value = 1.0;
    this.musicBus.connect(this.duck).connect(out);
    this.ambBus.connect(out);
    // Every SFX recording: soften the top end so hits and UI never sound shrill.
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 4200;
    shelf.gain.value = -5;
    const top = ctx.createBiquadFilter();
    top.type = 'lowpass';
    top.frequency.value = 9500;
    top.Q.value = 0.5;
    this.sfxBus.connect(shelf).connect(top).connect(out);
    // Bright recordings: notch the 3–4 kHz "ting" and roll off above 6 kHz.
    const notch = ctx.createBiquadFilter();
    notch.type = 'peaking';
    notch.frequency.value = 3400;
    notch.Q.value = 0.9;
    notch.gain.value = -7;
    const dark = ctx.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 6200;
    dark.Q.value = 0.5;
    notch.connect(dark).connect(this.sfxBus);
    this.sfxDark = notch;
    const deepCut = ctx.createBiquadFilter();
    deepCut.type = 'lowpass';
    deepCut.frequency.value = 2400;
    deepCut.Q.value = 0.6;
    const deepCut2 = ctx.createBiquadFilter();
    deepCut2.type = 'lowpass';
    deepCut2.frequency.value = 2400;
    deepCut2.Q.value = 0.6;
    const body = ctx.createBiquadFilter();
    body.type = 'lowshelf';
    body.frequency.value = 300;
    body.gain.value = 4;
    const lift = ctx.createGain();
    lift.gain.value = 1.15; // make up for some of the removed top end
    deepCut.connect(deepCut2).connect(body).connect(lift).connect(this.sfxBus);
    this.sfxDeep = deepCut;
    this.voiceBus.connect(out);
  }

  async init(): Promise<void> {
    try {
      const base = import.meta.env.BASE_URL + 'audio/';
      const res = await fetch(base + 'audio-manifest.json');
      if (!res.ok) throw new Error('manifest ' + res.status);
      const m = (await res.json()) as { tracks: ManifestTrack[] };
      for (const t of m.tracks) this.tracks.set(t.id, t);
      this.ready = true;
      // Re-apply whatever was requested before the manifest arrived.
      const want = this.wantedMusic;
      this.wantedMusic = '\u0000';
      this.setMusic(want);
      const amb = this.wantedAmb;
      this.wantedAmb = '\u0000';
      this.setAmbience(amb ? amb.split(',') : []);
      // Warm SFX and voices in the background (small files, ~13 MB total).
      for (const t of this.tracks.values()) {
        if (t.bus === 'sfx' || t.bus === 'voice') void this.load(t.id);
      }
      if (!this.voicePlaying && this.voiceQueue.length) this.nextVoice();
    } catch (e) {
      this.failed = true;
      this.warn(e);
    }
  }

  get usable(): boolean {
    return this.ready && !this.failed;
  }

  get manifestFailed(): boolean {
    return this.failed;
  }

  track(id: string): ManifestTrack | undefined {
    return this.tracks.get(id);
  }

  has(id: string): boolean {
    return this.buffers.has(id);
  }

  private warn(e: unknown): void {
    if (this.warned) return;
    this.warned = true;
    console.warn('[audio] file audio unavailable, using synthesis fallback:', e);
  }

  private load(id: string): Promise<AudioBuffer | null> {
    const hit = this.buffers.get(id);
    if (hit) return Promise.resolve(hit);
    const pending = this.loading.get(id);
    if (pending) return pending;
    const t = this.tracks.get(id);
    if (!t) return Promise.resolve(null);
    const p = fetch(import.meta.env.BASE_URL + 'audio/' + t.file)
      .then((r) => {
        if (!r.ok) throw new Error(t.file + ' ' + r.status);
        return r.arrayBuffer();
      })
      .then((ab) => this.ctx.decodeAudioData(ab))
      .then((buf) => {
        this.buffers.set(id, buf);
        this.loading.delete(id);
        if (t.bus === 'music' || t.bus === 'ambience') this.touchLru(id);
        return buf;
      })
      .catch((e) => {
        this.loading.delete(id);
        this.warn(e);
        return null;
      });
    this.loading.set(id, p);
    return p;
  }

  /** Decoded music is ~17 MB per minute; keep only a few loops resident. */
  private touchLru(id: string): void {
    const i = this.musicLru.indexOf(id);
    if (i >= 0) this.musicLru.splice(i, 1);
    this.musicLru.push(id);
    while (this.musicLru.length > MUSIC_CACHE + 3) {
      const old = this.musicLru.shift()!;
      if (old === this.music?.id || this.ambience.some((a) => a.id === old)) {
        this.musicLru.push(old);
        if (this.musicLru.length <= MUSIC_CACHE + 3) break;
        continue;
      }
      this.buffers.delete(old);
    }
  }

  private startLoop(id: string, bus: GainNode, fade: number, gain = 1): LoopVoice {
    const g = this.ctx.createGain();
    g.gain.value = 0.0001;
    g.connect(bus);
    const v: LoopVoice = { id, src: null, gain: g, stopped: false };
    void this.load(id).then((buf) => {
      if (!buf || v.stopped) return;
      const t = this.tracks.get(id)!;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = t.loop;
      if (t.loop && t.loopEnd !== undefined) {
        src.loopStart = t.loopStart ?? 0;
        src.loopEnd = t.loopEnd;
      }
      src.connect(g);
      src.start();
      v.src = src;
      const now = this.ctx.currentTime;
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gain, now + fade);
    });
    return v;
  }

  private stopLoop(v: LoopVoice, fade: number): void {
    v.stopped = true;
    const now = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(Math.max(0.0001, v.gain.gain.value), now);
    v.gain.gain.linearRampToValueAtTime(0.0001, now + fade);
    const src = v.src;
    v.src = null;
    setTimeout(() => {
      try {
        src?.stop();
      } catch {
        /* already stopped */
      }
      v.gain.disconnect();
    }, fade * 1000 + 60);
  }

  setMusic(id: string | null, fade = 1.6): void {
    if (id === this.wantedMusic) return;
    this.wantedMusic = id;
    if (!this.usable) return;
    if (this.music) {
      this.stopLoop(this.music, fade);
      this.music = null;
    }
    if (id && this.tracks.has(id)) this.music = this.startLoop(id, this.musicBus, fade);
  }

  /** Replace the ambience set (comma-joined key avoids churn when unchanged). */
  setAmbience(ids: string[], fade = 2.0): void {
    const key = ids.join(',');
    if (key === this.wantedAmb) return;
    this.wantedAmb = key;
    if (!this.usable) return;
    for (const a of this.ambience) this.stopLoop(a, fade);
    this.ambience = [];
    for (const id of ids) if (this.tracks.has(id)) this.ambience.push(this.startLoop(id, this.ambBus, fade));
  }

  /** Returns false when the buffer is not ready, so the caller can synthesise instead. */
  playSfx(id: string, gain = 1, rate = 1, minGap = 0.05): boolean {
    if (!this.usable) return false;
    const buf = this.buffers.get(id);
    if (!buf) {
      void this.load(id);
      return false;
    }
    const now = this.ctx.currentTime;
    const last = this.lastSfxAt.get(id) ?? -1;
    if (now - last < minGap) return true;
    this.lastSfxAt.set(id, now);
    const t = this.tracks.get(id)!;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const deep = DEEP_SFX[id];
    src.playbackRate.value = rate * (deep?.rate ?? 1);
    const g = this.ctx.createGain();
    g.gain.value = gain * (deep?.gain ?? 1);
    src.connect(g).connect(deep ? this.sfxDeep : BRIGHT_SFX.has(id) ? this.sfxDark : this.sfxBus);
    src.start(0, t.syncAt ?? 0);
    if (deep) {
      // Kill the ring: short fade before the recording's own tail.
      const end = now + deep.tail;
      g.gain.setValueAtTime(g.gain.value, Math.max(now, end - 0.14));
      g.gain.linearRampToValueAtTime(0, end);
      src.stop(end + 0.02);
    }
    src.onended = () => g.disconnect();
    return true;
  }

  /** Short music dip (parry, boss roar), restored over 0.5 s. */
  duckMusic(level: number, hold: number): void {
    if (this.voicePlaying) return;
    const now = this.ctx.currentTime;
    const g = this.duck.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(level, now);
    g.setValueAtTime(level, now + hold);
    g.linearRampToValueAtTime(1, now + hold + 0.5);
  }

  duckHit(): void {
    this.duckMusic(DUCK_HIT, 0.3);
  }

  queueVoice(ids: string[], interrupt = false): void {
    if (interrupt) this.stopVoice();
    for (const id of ids) if (!this.ready || this.tracks.has(id)) this.voiceQueue.push(id);
    if (this.ready && !this.voicePlaying) this.nextVoice();
  }

  stopVoice(): void {
    this.voiceQueue.length = 0;
    this.voiceToken++;
    try {
      this.voiceSrc?.stop();
    } catch {
      /* noop */
    }
    this.voiceSrc = null;
    this.voicePlaying = false;
    const now = this.ctx.currentTime;
    this.duck.gain.cancelScheduledValues(now);
    this.duck.gain.linearRampToValueAtTime(1, now + 0.4);
  }

  private nextVoice(): void {
    const id = this.voiceQueue.shift();
    if (!id) {
      this.voicePlaying = false;
      const now = this.ctx.currentTime;
      this.duck.gain.cancelScheduledValues(now);
      this.duck.gain.setValueAtTime(this.duck.gain.value, now);
      this.duck.gain.linearRampToValueAtTime(1, now + 0.8);
      return;
    }
    const t = this.tracks.get(id);
    if (!t) {
      this.nextVoice();
      return;
    }
    this.voicePlaying = true;
    const token = ++this.voiceToken;
    const now = this.ctx.currentTime;
    this.duck.gain.cancelScheduledValues(now);
    this.duck.gain.setValueAtTime(this.duck.gain.value, now);
    this.duck.gain.linearRampToValueAtTime(DUCK_VOICE, now + 0.3);
    void this.load(id).then((buf) => {
      if (token !== this.voiceToken) return;
      this.onVoiceStart(t);
      if (!buf) {
        // Keep the subtitle pacing even without the file.
        setTimeout(() => token === this.voiceToken && this.nextVoice(), t.duration * 1000);
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.voiceBus);
      src.onended = () => {
        if (token === this.voiceToken) setTimeout(() => token === this.voiceToken && this.nextVoice(), 250);
      };
      src.start();
      this.voiceSrc = src;
    });
  }
}
