import type { Sound } from '../game/Duel';

const cues: Record<Sound, [number, number, number]> = {
  hit: [160, 36, 0.16], swing: [340, 85, 0.1], hurt: [110, 30, 0.4],
  parry: [740, 1480, 0.45], dodge: [280, 55, 0.2], warn: [165, 330, 0.3], jump: [90, 240, 0.22],
};

export class AudioEngine {
  private context?: AudioContext;
  private master?: DynamicsCompressorNode;
  private next = 0;
  private note = 0;
  private melody = [110, 165, 220, 247, 98, 147, 196, 165, 87, 131, 175, 220, 98, 147, 196, 247];
  muted = false;

  start() {
    if (!this.context) {
      this.context = new AudioContext();
      this.master = this.context.createDynamicsCompressor();
      this.master.connect(this.context.destination);
    }
    if (!this.muted) void this.context.resume();
  }
  pause() { void this.context?.suspend(); }
  play = (name: Sound) => this.tone(...cues[name], 0.18);

  update() {
    if (!this.context || this.muted || this.context.currentTime < this.next) return;
    const pitch = this.melody[this.note++ % this.melody.length];
    this.tone(pitch, pitch, 0.85, 0.05);
    this.next = this.context.currentTime + 0.38;
  }
  private tone(from: number, to: number, duration: number, volume: number) {
    if (!this.context || !this.master || this.muted) return;
    const ctx = this.context, t = ctx.currentTime;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + duration);
  }
}
