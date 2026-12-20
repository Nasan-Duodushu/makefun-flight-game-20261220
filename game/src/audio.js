// audio.js — every sound is synthesised live with WebAudio: a puttering flat-four
// engine, wind rush that grows with airspeed, a chime for each ring, and the soft
// thump of a good landing. No audio files, nothing to download.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, plus a sub sine for the thump.
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0.0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 620; lp.Q.value = 2;
    this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
    this.sub = ctx.createOscillator(); this.sub.type = 'sine';
    const gB = ctx.createGain(); gB.gain.value = 0.35;
    const gSub = ctx.createGain(); gSub.gain.value = 0.8;
    this.oscA.connect(lp); this.oscB.connect(gB); gB.connect(lp);
    this.sub.connect(gSub); gSub.connect(lp);
    lp.connect(this.engineGain); this.engineGain.connect(this.master);
    this.oscA.start(); this.oscB.start(); this.sub.start();

    // Wind: looping filtered noise.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.03 * w) / 1.03; data[i] = last * 3.2; }
    this.wind = ctx.createBufferSource(); this.wind.buffer = buf; this.wind.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.wind.connect(bp); bp.connect(this.windGain); this.windGain.connect(this.master);
    this.wind.start();
  }

  // rpm01: throttle/prop speed, speed01: airspeed fraction, running: engine on.
  update(rpm01, speed01, running) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const freq = 42 + rpm01 * 96;
    this.oscA.frequency.setTargetAtTime(freq, t, 0.08);
    this.oscB.frequency.setTargetAtTime(freq * 1.5 + 2, t, 0.08);
    this.sub.frequency.setTargetAtTime(freq * 0.5, t, 0.08);
    this.engineGain.gain.setTargetAtTime(running && !this.muted ? 0.10 + rpm01 * 0.13 : 0, t, 0.12);
    this.windGain.gain.setTargetAtTime(!this.muted ? speed01 * speed01 * 0.30 : 0, t, 0.15);
  }

  tone(freq, dur, type = 'sine', gain = 0.22, when = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  ring(accuracy) {           // brighter arpeggio the closer to dead centre
    const base = 660 + accuracy * 220;
    this.tone(base, 0.5, 'sine', 0.24);
    this.tone(base * 1.25, 0.55, 'sine', 0.2, 0.07);
    this.tone(base * 1.5, 0.7, 'triangle', 0.18, 0.14);
    if (accuracy > 0.85) this.tone(base * 2, 0.9, 'sine', 0.16, 0.21);
  }
  miss() { this.tone(196, 0.35, 'triangle', 0.16); this.tone(165, 0.45, 'triangle', 0.14, 0.1); }
  click() { this.tone(880, 0.08, 'square', 0.06); }
  gear() { this.tone(140, 0.18, 'square', 0.1); this.tone(98, 0.3, 'square', 0.1, 0.16); }
  stall() { this.tone(1175, 0.16, 'square', 0.07); }
  thump(softness) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.28);
    g.gain.setValueAtTime(0.1 + (1 - softness) * 0.35, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + 0.4);
    // A little tyre chirp on a firm arrival.
    if (softness < 0.7) this.tone(2100, 0.12, 'sawtooth', 0.035);
  }
  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.8, 'triangle', 0.2, i * 0.13));
    this.tone(1319, 1.4, 'sine', 0.16, 0.55);
  }
  toggleMute() { this.muted = !this.muted; return this.muted; }
}
