// Aurora Runway — all sound is synthesised with WebAudio: a puttering
// piston engine whose note follows the throttle, wind over the canopy that
// rises with airspeed, and little chimes and thuds for the game's events.
// Nothing is loaded; the context starts on the first user gesture.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
    this.wind = null;
    this.master = null;
  }

  // Create the graph once, from a click or keypress (browser autoplay rules).
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a low-pass, plus a sub sine thump.
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 2.2;
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    const oscB = ctx.createOscillator();
    oscB.type = 'square';
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    const subGain = ctx.createGain();
    subGain.gain.value = 0.6;
    oscA.connect(filter);
    oscB.connect(filter);
    sub.connect(subGain).connect(filter);
    filter.connect(engineGain).connect(this.master);
    oscA.start(); oscB.start(); sub.start();
    this.engine = { oscA, oscB, sub, filter, gain: engineGain };

    // Wind: looped filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28; // soften toward a whoosh
      data[i] = last * 1.6;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 700;
    windFilter.Q.value = 0.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    noise.connect(windFilter).connect(windGain).connect(this.master);
    noise.start();
    this.wind = { gain: windGain, filter: windFilter };
  }

  // Called every frame while flying; smooth ramps keep it musical.
  setFlight(throttle, speedKt, running) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    const rpm = running ? 0.35 + throttle * 0.85 : 0;
    const base = 42 + rpm * 74; // Hz, a lazy four-cylinder idle to full chat
    this.engine.oscA.frequency.setTargetAtTime(base * 2, t, 0.08);
    this.engine.oscB.frequency.setTargetAtTime(base * 2.02 + 3, t, 0.08);
    this.engine.sub.frequency.setTargetAtTime(base, t, 0.08);
    this.engine.filter.frequency.setTargetAtTime(320 + throttle * 900, t, 0.1);
    this.engine.gain.gain.setTargetAtTime(running ? 0.05 + throttle * 0.075 : 0, t, 0.12);
    const windAmt = Math.min(0.16, Math.max(0, (speedKt - 45) / 700));
    this.wind.gain.gain.setTargetAtTime(running ? windAmt : 0, t, 0.2);
    this.wind.filter.frequency.setTargetAtTime(500 + speedKt * 4.5, t, 0.2);
  }

  tone(freq, dur, { type = 'sine', gain = 0.16, delay = 0, slide = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  // A bright two-note chime, higher when the ring was threaded dead centre.
  ring(centre = 0.5) {
    const base = 740 + centre * 320;
    this.tone(base, 0.34, { type: 'sine', gain: 0.18 });
    this.tone(base * 1.5, 0.5, { type: 'sine', gain: 0.14, delay: 0.09 });
    if (centre > 0.8) this.tone(base * 2, 0.65, { type: 'triangle', gain: 0.12, delay: 0.18 });
  }

  stallBeep() { this.tone(1180, 0.13, { type: 'square', gain: 0.045 }); }
  click() { this.tone(620, 0.07, { type: 'triangle', gain: 0.1 }); }
  gearClunk() { this.tone(140, 0.18, { type: 'sine', gain: 0.2, slide: -70 }); }

  touchdown(softness = 0.5) {
    this.tone(96, 0.32, { type: 'sine', gain: 0.26 - softness * 0.12, slide: -48 });
    this.tone(2400, 0.12, { type: 'triangle', gain: 0.05 }); // tyre chirp
  }

  crash() {
    this.tone(70, 0.8, { type: 'sawtooth', gain: 0.24, slide: -42 });
    this.tone(180, 0.5, { type: 'square', gain: 0.1, slide: -130, delay: 0.05 });
  }

  fanfare(stars = 1) {
    const notes = [523, 659, 784, 1047];
    notes.slice(0, 2 + stars).forEach((f, i) => {
      this.tone(f, 0.55, { type: 'triangle', gain: 0.16, delay: i * 0.14 });
    });
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }
}
