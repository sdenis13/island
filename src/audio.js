// All sounds are synthesized with the Web Audio API, so the game needs no audio files.
export class Audio3D {
  constructor() { this.ctx = null; this.master = null; this.noiseBuf = null; this.volume = 0.8; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp); comp.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.6 + b * 3; }
    this.startAmbient();
  }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  setListener(cam) {
    if (!this.ctx || !Number.isFinite(cam.position.x + cam.position.y + cam.position.z)) return;
    const L = this.ctx.listener, t = this.ctx.currentTime;
    const fx = -Math.sin(cam.rotation.y), fz = -Math.cos(cam.rotation.y);
    if (L.positionX) {
      L.positionX.setValueAtTime(cam.position.x, t); L.positionY.setValueAtTime(cam.position.y, t); L.positionZ.setValueAtTime(cam.position.z, t);
      L.forwardX.setValueAtTime(fx, t); L.forwardY.setValueAtTime(0, t); L.forwardZ.setValueAtTime(fz, t);
      L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t);
    } else { L.setPosition(cam.position.x, cam.position.y, cam.position.z); L.setOrientation(fx, 0, fz, 0, 1, 0); }
  }
  out(pos, ref = 6, gain = 1) {
    if (pos && !Number.isFinite(pos.x + pos.y + pos.z)) pos = null; // never feed NaN to the audio graph
    const g = this.ctx.createGain(); g.gain.value = gain;
    if (pos) {
      const p = this.ctx.createPanner();
      p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1.1; p.maxDistance = 300;
      p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
      g.connect(p); p.connect(this.master);
    } else g.connect(this.master);
    return g;
  }
  noise(dest, t0, dur, { type = 'lowpass', f0 = 2000, f1 = 300, q = 0.7, a = 0.005, peak = 1 } = {}) {
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const flt = this.ctx.createBiquadFilter(); flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t0); flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt); flt.connect(g); g.connect(dest);
    src.start(t0, Math.random()); src.stop(t0 + dur + 0.05);
  }
  tone(dest, t0, dur, { type = 'sine', f0 = 440, f1 = f0, peak = 0.5, a = 0.01 } = {}) {
    const o = this.ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.05);
  }

  // Surf + wind bed whose loudness follows how close the player is to the shore and how high up they are.
  startAmbient() {
    const c = this.ctx;
    const mk = (type, freq, q) => { const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f; };
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const surfF = mk('lowpass', 600, 0.5), surfG = c.createGain(); surfG.gain.value = 0;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.11; const lfoG = c.createGain(); lfoG.gain.value = 0.5;
    const surfMod = c.createGain(); surfMod.gain.value = 0.6;
    lfo.connect(lfoG); lfoG.connect(surfMod.gain); lfo.start();
    src.connect(surfF); surfF.connect(surfMod); surfMod.connect(surfG); surfG.connect(this.master);
    const src2 = c.createBufferSource(); src2.buffer = this.noiseBuf; src2.loop = true; src2.playbackRate.value = 0.5;
    const windF = mk('bandpass', 380, 0.6), windG = c.createGain(); windG.gain.value = 0;
    src2.connect(windF); windF.connect(windG); windG.connect(this.master);
    src.start(); src2.start();
    const src3 = c.createBufferSource(); src3.buffer = this.noiseBuf; src3.loop = true;
    const crF = mk('bandpass', 4600, 8), crMod = c.createGain(), crG = c.createGain(); crMod.gain.value = 0; crG.gain.value = 0;
    const crL = c.createOscillator(); crL.frequency.value = 28; const crLG = c.createGain(); crLG.gain.value = 1; crL.connect(crLG); crLG.connect(crMod.gain); crL.start();
    src3.connect(crF); crF.connect(crMod); crMod.connect(crG); crG.connect(this.master); src3.start();
    this.amb = { surfG, windG, surfF, crG };
  }
  setAmbient(shore, height, underwater, night = 0, land = false) {
    if (!this.amb) return;
    const t = this.ctx.currentTime;
    this.amb.crG.gain.setTargetAtTime(!underwater && land ? night * 0.35 : 0, t, 1.5); // crickets at night
    if (!underwater && land && night < 0.4 && Math.random() < 0.012) this.play('chirp', null);   // birdsong by day
    this.amb.surfG.gain.setTargetAtTime(underwater ? 0.05 : 0.05 + shore * 0.35, t, 0.5);
    this.amb.surfF.frequency.setTargetAtTime(underwater ? 250 : 700, t, 0.3);
    this.amb.windG.gain.setTargetAtTime(underwater ? 0 : 0.03 + Math.min(1, Math.max(0, height) / 30) * 0.1, t, 1);
  }

  play(name, pos, opts = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    switch (name) {
      case 'dig': {
        const o = this.out(pos, 4, 0.9);
        this.noise(o, t, 0.18, { type: 'bandpass', f0: 900, f1: 300, q: 1.2, peak: 0.9 });
        this.noise(o, t + 0.04, 0.3, { f0: 600, f1: 120, peak: 0.5 });
        if (opts.rock) this.tone(o, t, 0.12, { type: 'triangle', f0: 1400, f1: 900, peak: 0.25 });
        break;
      }
      case 'place': {
        const o = this.out(pos, 4, 0.9);
        this.noise(o, t, 0.15, { f0: 500, f1: 80, peak: 0.9, a: 0.003 });
        this.tone(o, t, 0.12, { f0: 140, f1: 60, peak: 0.4, a: 0.003 });
        break;
      }
      case 'step': {
        const o = this.out(null, 1, opts.sand ? 0.16 : 0.12);
        this.noise(o, t, 0.09, { type: 'bandpass', f0: opts.sand ? 1800 : 900, f1: 400, q: 0.8, peak: 0.8 });
        break;
      }
      case 'splash': {
        const o = this.out(pos, 6, 0.8);
        this.noise(o, t, 0.6, { f0: 3500, f1: 400, peak: 0.9, a: 0.01 });
        this.noise(o, t + 0.08, 0.9, { type: 'bandpass', f0: 1200, f1: 300, q: 0.8, peak: 0.4 });
        break;
      }
      case 'stroke': {
        const o = this.out(null, 1, 0.12);
        this.noise(o, t, 0.35, { type: 'bandpass', f0: 1400, f1: 500, q: 0.9, peak: 0.6, a: 0.05 });
        break;
      }
      case 'build': {
        const o = this.out(pos, 5, 0.8);
        this.tone(o, t, 0.09, { type: 'triangle', f0: 520, f1: 300, peak: 0.5, a: 0.002 });
        this.noise(o, t, 0.08, { type: 'bandpass', f0: 1800, f1: 700, q: 2, peak: 0.6, a: 0.002 });
        this.tone(o, t + 0.11, 0.08, { type: 'triangle', f0: 560, f1: 320, peak: 0.35, a: 0.002 });
        break;
      }
      case 'unbuild': {
        const o = this.out(pos, 5, 0.8);
        this.noise(o, t, 0.25, { type: 'bandpass', f0: 2500, f1: 300, q: 1.5, peak: 0.8, a: 0.003 });
        this.tone(o, t, 0.15, { type: 'sawtooth', f0: 220, f1: 90, peak: 0.15 });
        break;
      }
      case 'chop': {
        const o = this.out(pos, 5, 0.9);
        this.tone(o, t, 0.12, { type: 'triangle', f0: 260, f1: 140, peak: 0.6, a: 0.002 });
        this.noise(o, t, 0.12, { type: 'bandpass', f0: 1500, f1: 500, q: 1.5, peak: 0.7, a: 0.002 });
        break;
      }
      case 'treefall': {
        const o = this.out(pos, 8, 0.9);
        this.noise(o, t, 1.2, { type: 'bandpass', f0: 900, f1: 200, q: 0.7, peak: 0.5, a: 0.3 });
        this.noise(o, t + 1.5, 0.7, { f0: 500, f1: 60, peak: 0.9, a: 0.01 });
        this.tone(o, t + 1.5, 0.5, { f0: 70, f1: 35, peak: 0.6, a: 0.01 });
        break;
      }
      case 'collapse': {
        const o = this.out(pos, 8, 0.9);
        this.noise(o, t, 0.4, { type: 'bandpass', f0: 2000, f1: 300, q: 1, peak: 0.8, a: 0.003 });
        this.noise(o, t + 0.5, 0.5, { f0: 600, f1: 80, peak: 0.8, a: 0.01 });
        break;
      }
      case 'hurt': { const o = this.out(null, 1, 0.5); this.noise(o, t, 0.18, { f0: 900, f1: 200, peak: 0.8, a: 0.003 }); this.tone(o, t, 0.2, { type: 'sawtooth', f0: 180, f1: 90, peak: 0.25 }); break; }
      case 'eat': { const o = this.out(null, 1, 0.3); for (let i = 0; i < 3; i++) this.noise(o, t + i * 0.13, 0.08, { type: 'bandpass', f0: 1400, f1: 700, q: 2, peak: 0.6, a: 0.005 }); break; }
      case 'swish': { const o = this.out(null, 1, 0.25); this.noise(o, t, 0.2, { type: 'bandpass', f0: 2500, f1: 600, q: 1.2, peak: 0.6, a: 0.04 }); break; }
      case 'hit': { const o = this.out(pos, 4, 0.8); this.noise(o, t, 0.1, { f0: 1800, f1: 300, peak: 0.9, a: 0.002 }); this.tone(o, t, 0.12, { type: 'square', f0: 220, f1: 110, peak: 0.15 }); break; }
      case 'crawlerdie': { const o = this.out(pos, 6, 0.8); this.tone(o, t, 0.6, { type: 'sawtooth', f0: 420, f1: 60, peak: 0.3, a: 0.01 }); this.noise(o, t, 0.5, { type: 'bandpass', f0: 1200, f1: 200, q: 3, peak: 0.4 }); break; }
      case 'horn': { const o = this.out(null, 1, 0.5); this.tone(o, t, 1.6, { type: 'sawtooth', f0: 110, f1: 98, peak: 0.25, a: 0.3 }); this.tone(o, t, 1.6, { type: 'sine', f0: 220, f1: 196, peak: 0.2, a: 0.3 }); break; }
      case 'door': { const o = this.out(pos, 4, 0.6); this.noise(o, t, 0.35, { type: 'bandpass', f0: 600, f1: 300, q: 4, peak: 0.5, a: 0.05 }); this.tone(o, t + 0.3, 0.1, { type: 'triangle', f0: 300, f1: 150, peak: 0.4 }); break; }
      case 'chirp': { const o = this.out(pos, 10, 0.12); const f = 2500 + Math.random() * 1500; for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) this.tone(o, t + i * 0.11, 0.08, { f0: f, f1: f * (1.2 + Math.random() * 0.4), peak: 0.5, a: 0.005 }); break; }
      case 'land': { const o = this.out(null, 1, 0.3); this.noise(o, t, 0.2, { f0: 400, f1: 60, peak: 0.9 }); break; }
      case 'sing': { // a conch maiden's song: an eerie wavering chord, minor and unsettled (soft and warm after the Accord)
        const o = this.out(pos, 8, opts.friend ? 0.22 : 0.3), base = opts.friend ? 392 : 330 + Math.random() * 40;
        const chord = opts.friend ? [1, 1.25, 1.5] : [1, 1.19, 1.5, 1.68];
        chord.forEach((k, i) => { this.tone(o, t + i * 0.06, 1.3, { type: 'sine', f0: base * k, f1: base * k * (opts.friend ? 1 : 0.94), peak: 0.22, a: 0.25 }); });
        this.tone(o, t, 1.3, { type: 'triangle', f0: base * 2, f1: base * 2.06, peak: 0.08, a: 0.4 });
        break;
      }
      case 'brew': { const o = this.out(null, 1, 0.4); for (let i = 0; i < 6; i++) this.noise(o, t + i * 0.18, 0.15, { type: 'bandpass', f0: 500 + i * 120, f1: 300, q: 6, peak: 0.5, a: 0.01 }); [523, 659, 784, 1047].forEach((f, i) => this.tone(o, t + 1.1 + i * 0.22, 0.9, { f0: f, peak: 0.25, a: 0.02 })); break; }
      case 'page': { const o = this.out(null, 1, 0.25); this.noise(o, t, 0.35, { type: 'bandpass', f0: 3000, f1: 1500, q: 0.8, peak: 0.6, a: 0.05 }); this.tone(o, t + 0.25, 0.4, { f0: 784, peak: 0.2 }); this.tone(o, t + 0.45, 0.6, { f0: 1175, peak: 0.18 }); break; }
      case 'ignite': { const o = this.out(pos, 8, 0.5); this.noise(o, t, 1.2, { type: 'lowpass', f0: 900, f1: 300, peak: 0.8, a: 0.15 }); this.noise(o, t + 0.1, 0.5, { type: 'bandpass', f0: 2500, f1: 1200, q: 2, peak: 0.3, a: 0.02 }); break; }
      case 'ember': { const o = this.out(null, 1, 0.2); this.noise(o, t, 0.25, { type: 'bandpass', f0: 3000, f1: 2000, q: 3, peak: 0.5, a: 0.01 }); this.tone(o, t, 0.4, { f0: 880, f1: 990, peak: 0.15 }); break; }
      case 'pickup': { const o = this.out(pos, 4, 0.4); this.noise(o, t, 0.12, { type: 'bandpass', f0: 1500, f1: 900, q: 1.5, peak: 0.6, a: 0.005 }); this.tone(o, t + 0.05, 0.15, { f0: 520, f1: 700, peak: 0.25 }); break; }
      case 'cast': { const o = this.out(null, 1, 0.25); this.noise(o, t, 0.35, { type: 'bandpass', f0: 2500, f1: 600, q: 0.7, peak: 0.6, a: 0.02 }); break; }
      case 'plop': { const o = this.out(pos, 6, 0.35); this.tone(o, t, 0.12, { type: 'sine', f0: 700, f1: 220, peak: 0.6, a: 0.003 }); this.noise(o, t, 0.2, { f0: 2000, f1: 500, peak: 0.3 }); break; }
      case 'nibble': { const o = this.out(pos, 6, 0.3); this.tone(o, t, 0.06, { type: 'sine', f0: 900, f1: 500, peak: 0.4, a: 0.002 }); break; }
      case 'bite': { const o = this.out(pos, 8, 0.6); this.noise(o, t, 0.4, { f0: 3000, f1: 500, peak: 0.9, a: 0.005 }); this.tone(o, t, 0.15, { type: 'sine', f0: 500, f1: 180, peak: 0.6, a: 0.002 }); break; }
      case 'reel': { const o = this.out(null, 1, 0.08); this.noise(o, t, 0.05, { type: 'bandpass', f0: 4000, f1: 3500, q: 4, peak: 0.7, a: 0.002 }); break; }
      case 'snap': { const o = this.out(null, 1, 0.3); this.tone(o, t, 0.08, { type: 'square', f0: 1800, f1: 300, peak: 0.4, a: 0.001 }); break; }
      case 'flush': { const o = this.out(pos, 7, 0.35); for (let i = 0; i < 5; i++) this.noise(o, t + i * 0.06, 0.07, { type: 'bandpass', f0: 1100, f1: 700, q: 1.2, peak: 0.7, a: 0.004 }); break; }
      case 'hiss': { const o = this.out(pos, 10, 0.45); this.noise(o, t, 0.9, { type: 'highpass', f0: 3000, f1: 2500, peak: 0.6, a: 0.08 }); break; }
      case 'grunt': { const o = this.out(pos, 12, 0.6); for (let i = 0; i < 3; i++) this.tone(o, t + i * 0.16, 0.12, { type: 'sawtooth', f0: 120, f1: 70, peak: 0.45, a: 0.01 }); break; }
      case 'boom': { const o = this.out(pos, 16, 0.7); this.tone(o, t, 0.9, { type: 'sine', f0: 70, f1: 45, peak: 0.9, a: 0.1 }); break; }
      case 'click': { const o = this.out(pos, 6, 0.4); for (let i = 0; i < 4; i++) this.noise(o, t + i * 0.07, 0.03, { type: 'bandpass', f0: 2500, f1: 2000, q: 5, peak: 0.8, a: 0.002 }); break; }
      case 'growl': { const o = this.out(pos, 12, 0.6); this.tone(o, t, 0.7, { type: 'sawtooth', f0: 90, f1: 60, peak: 0.4, a: 0.1 }); break; }
      case 'danger': { const o = this.out(null, 1, 0.3); this.tone(o, t, 0.5, { type: 'sine', f0: 220, f1: 207, peak: 0.5, a: 0.05 }); this.tone(o, t + 0.35, 0.6, { type: 'sine', f0: 233, f1: 220, peak: 0.5, a: 0.05 }); break; }
      case 'join': { const o = this.out(null, 1, 0.12); this.tone(o, t, 0.15, { f0: 660, peak: 0.4 }); this.tone(o, t + 0.12, 0.25, { f0: 990, peak: 0.35 }); break; }
    }
  }
}
