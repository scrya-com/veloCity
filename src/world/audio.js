// Synthesised sound, no assets: snow crunch for a step, a drip for water, a soft bell when a crystal is lit.
// Starts muted; browsers only allow audio after a user gesture anyway.

export class Soundscape {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.budget = 0;
  }

  ensure() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    // a shared buffer of noise for crunches and the wind bed
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // wind
    const wind = this.ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.05;
    wind.connect(lp).connect(this.windGain).connect(this.master);
    wind.start();
  }

  setEnabled(on) {
    this.enabled = on;
    if (on) {
      this.ensure();
      this.ctx?.resume();
    } else this.ctx?.suspend();
  }

  tick(dt) {
    this.budget = Math.min(10, this.budget + dt * 14);
  }

  step(surface, nearness) {
    if (!this.enabled || !this.ctx || this.budget < 1 || nearness <= 0.05) return;
    this.budget -= 1;
    const t = this.ctx.currentTime;
    const g = this.ctx.createGain();
    const vol = 0.22 * nearness;
    if (surface === 'water') {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(900 + Math.random() * 300, t);
      o.frequency.exponentialRampToValueAtTime(260, t + 0.09);
      g.gain.setValueAtTime(vol * 0.6, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.13);
      return;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100 + Math.random() * 900;
    bp.Q.value = 0.9;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11 + Math.random() * 0.05);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, 0.2);
  }

  chime(op, nearness) {
    if (!this.enabled || !this.ctx || this.budget < 2 || nearness <= 0.1) return;
    this.budget -= 2;
    const t = this.ctx.currentTime;
    const base = op === 'add' ? 880 : op === 'delete' ? 330 : 660;
    const notes = [1, 1.5, 2, 2.5, 3];
    const f = base * notes[Math.floor(Math.random() * notes.length)] * 0.5;
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05 * nearness, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 1.2);
  }
}
