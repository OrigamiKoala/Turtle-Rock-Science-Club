import type { Sound } from './Station';

/** Small synthesised sounds. Nothing in the museum depends on hearing them. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  muted = false;
  private noise: AudioBuffer | null = null;

  private ensure(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.out = this.ctx.createGain();
        this.out.gain.value = 0.35;
        this.out.connect(this.ctx.destination);
        const n = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.3, this.ctx.sampleRate);
        const d = n.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        this.noise = n;
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }
  private tone(f: number, dur: number, vol: number, type: OscillatorType = 'sine', at = 0, to?: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    const t = c.currentTime + at;
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  private burst(freq: number, dur: number, vol: number) {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    s.connect(f).connect(g).connect(this.out!);
    s.start();
    s.stop(c.currentTime + dur);
  }
  step(hard: boolean) {
    if (this.ensure()) this.burst(hard ? 620 : 420, 0.09, 0.11);
  }
  play(s: Sound) {
    if (!this.ensure()) return;
    if (s === 'click') this.burst(2400, 0.035, 0.35);
    else if (s === 'tick') this.burst(3800, 0.014, 0.12);
    else if (s === 'soft') this.tone(330, 0.12, 0.08);
    else if (s === 'thud') this.burst(300, 0.16, 0.6);
    else if (s === 'drop') this.tone(900, 0.07, 0.07, 'sine', 0, 1500);
    else if (s === 'zap') this.tone(180, 0.14, 0.07, 'sawtooth', 0, 90);
    else if (s === 'good') [523, 659, 784].forEach((f, i) => this.tone(f, 0.5, 0.11, 'sine', i * 0.09));
  }
  dispose() {
    void this.ctx?.close();
  }
}
