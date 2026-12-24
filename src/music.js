// Ambient music, made in code (no audio files): a lone plucked string instrument with doubled strings, in the spirit of
// the Andean ronroco, playing short, sparse phrases with long silences between them, over a very quiet drone, in a
// big reverb. The melodies are original, built from the motifs below and varied each time.
// Day: middle register, phrases every half minute or so. Night: lower, darker and sparser. When something dangerous is
// close the music fades out; underwater it sounds muffled. It has its own volume (Settings: Music).
const ROOT = 146.83; // D3; the scale is D natural minor
const BEAT = 0.92;   // seconds (about 65 per minute)
// Motifs: [semitones above D3, beats, how] (how: 't' tremolo, 's' slide up into the note)
const MOTIFS = [
  [[7, 1], [12, 1], [14, 2, 's'], [15, 1], [14, 0.5], [12, 0.5], [10, 3]],
  [[0, 0.5], [7, 0.5], [12, 1.5], [10, 0.5], [12, 1], [7, 3]],
  [[3, 1], [5, 0.5], [7, 1.5, 's'], [10, 1], [8, 0.5], [7, 2.5]],
  [[12, 1.5, 't'], [10, 1, 't'], [7, 2.5]],
  [[-5, 1], [0, 1], [2, 1], [3, 2.5, 's'], [2, 0.5], [0, 2.5]],
  [[14, 0.5], [15, 0.5], [17, 1.5], [15, 0.5], [14, 1], [12, 0.5], [10, 0.5], [12, 3]],
  [[5, 1], [7, 1], [10, 1.5, 's'], [12, 0.5], [10, 1], [7, 1], [5, 2.5]],
  [[0, 1], [3, 1], [7, 2, 't'], [5, 1], [3, 3]],
];
const CHORDS = [[0, 7, 12, 15], [-2, 5, 10, 14], [3, 10, 15, 19], [-5, 2, 7, 12]]; // Dm, C, F, Am (rolled, no 3rd on Am)

export class Music {
  constructor(audio) {
    this.audio = audio;
    this.volume = 0.5;
    this.ready = false;
    this.bufs = new Map();     // pitch (semitones) -> AudioBuffer of one pluck
    this.next = 4;             // seconds until the next phrase
    this.mood = { night: 0, danger: 0, under: false };
    this.level = 1;            // how loud the music is allowed to be now (fades for danger)
    this.playing = [];         // notes still sounding (to stop on dispose)
    this.played = 0;           // phrases so far (tests)
  }
  init() {
    const ctx = this.audio.ctx;
    if (this.ready || !ctx) return;
    this.ctx = ctx;
    this.out = ctx.createGain(); this.out.gain.value = this.volume;
    this.duck = ctx.createGain(); this.duck.gain.value = 1;
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 9000;
    this.dry = ctx.createGain(); this.dry.gain.value = 0.75;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.6;
    this.verb = ctx.createConvolver(); this.verb.buffer = this.impulse(3.8);
    this.body = ctx.createBiquadFilter(); this.body.type = 'peaking'; this.body.frequency.value = 320; this.body.Q.value = 1.1; this.body.gain.value = 4; // the wooden body
    this.input = ctx.createGain(); this.input.gain.value = 2; // the strings carry the music; the drone stays well under them
    this.input.connect(this.body);
    this.body.connect(this.dry); this.body.connect(this.verb); this.verb.connect(this.wet);
    this.dry.connect(this.tone); this.wet.connect(this.tone);
    this.tone.connect(this.duck); this.duck.connect(this.out); this.out.connect(this.audio.master);
    // the drone: two soft voices (root and fifth) that swell under a phrase
    this.drone = ctx.createGain(); this.drone.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    for (const [f, t] of [[ROOT / 2, 'triangle'], [ROOT * 0.75, 'sine'], [ROOT / 2 * 1.003, 'sine']]) {
      const o = ctx.createOscillator(); o.type = t; o.frequency.value = f; o.connect(lp); o.start();
      this.droneOsc = (this.droneOsc || []).concat(o);
    }
    lp.connect(this.drone); this.drone.connect(this.verb); this.drone.connect(this.tone);
    this.ready = true;
  }
  setVolume(v) { this.volume = v; if (this.out) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2); }
  // A long, soft room: decaying noise, a little different in each ear.
  impulse(secs) {
    const sr = this.ctx.sampleRate, n = Math.floor(sr * secs), buf = this.ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) { lp = lp * 0.6 + (Math.random() * 2 - 1) * 0.4; d[i] = lp * Math.pow(1 - i / n, 2.6) * (i < sr * 0.012 ? i / (sr * 0.012) : 1); }
    }
    return buf;
  }
  // One plucked note (Karplus-Strong): two strings of a course, a hair apart in pitch, plucked near the bridge.
  pluck(semi) {
    if (this.bufs.has(semi)) return this.bufs.get(semi);
    const sr = this.ctx.sampleRate, f = ROOT * Math.pow(2, semi / 12), len = Math.floor(sr * 3.2), out = new Float32Array(len);
    for (const [det, amp] of [[1, 0.6], [1.0035, 0.45]]) {
      const N = Math.max(2, Math.round(sr / (f * det))), y = new Float32Array(len), pos = Math.max(1, Math.floor(N * 0.18));
      const noise = new Float32Array(N); let s = 0;
      for (let i = 0; i < N; i++) { s = s * 0.45 + (Math.random() * 2 - 1) * 0.55; noise[i] = s; }
      for (let i = 0; i < N; i++) y[i] = noise[i] - noise[(i + N - pos) % N] * 0.7; // where it's plucked colours the tone
      const decay = 0.9965 + Math.min(0.003, 30 / f * 0.001);
      for (let i = N; i < len; i++) y[i] = decay * 0.5 * (y[i - N] + y[i - N - 1 < 0 ? 0 : i - N - 1]);
      for (let i = 0; i < len; i++) out[i] += y[i] * amp;
    }
    let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
    const buf = this.ctx.createBuffer(1, len, sr), d = buf.getChannelData(0), g = 0.5 / (peak || 1);
    for (let i = 0; i < len; i++) d[i] = out[i] * g * (i > len - 2000 ? (len - i) / 2000 : 1);
    this.bufs.set(semi, buf);
    return buf;
  }
  note(semi, at, { vel = 1, slide = false, len = 3, pan = 0 } = {}) {
    const ctx = this.ctx, src = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner();
    src.buffer = this.pluck(semi);
    if (slide) { src.playbackRate.setValueAtTime(Math.pow(2, -2 / 12), at); src.playbackRate.linearRampToValueAtTime(1, at + 0.16); } // slide up from a tone below
    g.gain.setValueAtTime(vel * 0.55, at); g.gain.setTargetAtTime(0, at + len, 0.4);
    p.pan.value = pan;
    src.connect(g); g.connect(p); p.connect(this.input);
    src.start(at); src.stop(at + len + 2);
    this.playing.push(src); src.onended = () => { const i = this.playing.indexOf(src); if (i >= 0) this.playing.splice(i, 1); };
  }
  // A phrase: maybe a rolled chord first, then a motif, varied: some notes left out, an octave lower at night, a
  // tremolo or a slide here and there; the drone swells under it.
  phrase() {
    const ctx = this.ctx, night = this.mood.night > 0.5, r = Math.random;
    let t = ctx.currentTime + 0.1;
    const oct = night ? -12 : r() < 0.2 ? 12 : 0, motif = MOTIFS[Math.floor(r() * MOTIFS.length)];
    const shift = r() < 0.3 ? [0, 5, -2, 3][Math.floor(r() * 4)] : 0; // the same tune from another degree now and then
    this.drone.gain.cancelScheduledValues(t); this.drone.gain.setTargetAtTime(night ? 0.024 : 0.016, t, 2.5);
    if (r() < 0.55) {
      const ch = CHORDS[Math.floor(r() * CHORDS.length)];
      ch.forEach((s, i) => this.note(s + Math.min(0, oct), t + i * 0.07, { vel: 0.5 - i * 0.06, len: 3.5, pan: -0.2 + i * 0.12 }));
      t += BEAT * 2.5;
    }
    for (const [semi, beats, how] of motif) {
      if (r() < 0.1 && beats < 1.5) { t += beats * BEAT; continue; } // a rest instead
      const s = semi + oct + shift, human = (r() - 0.5) * 0.04, dur = beats * BEAT;
      if (how === 't' && !night) { // tremolo: the same note picked fast, fading
        const n = Math.floor(dur / 0.11);
        for (let i = 0; i < n; i++) this.note(s, t + i * 0.11 + human, { vel: 0.35 + 0.25 * (1 - i / n), len: 0.3, pan: 0.1 });
      } else this.note(s, t + human, { vel: 0.75 + r() * 0.2, slide: how === 's' || r() < 0.06, len: Math.max(1.2, dur + 0.8), pan: 0.08 });
      t += dur;
    }
    this.drone.gain.setTargetAtTime(0, t + 1, 3);
    this.played++;
    return t - ctx.currentTime;
  }
  // Every frame: mood in, phrases out.
  update(dt, { night = 0, danger = false, under = false, on = true } = {}) {
    if (!this.ready) { if (this.audio.ctx) this.init(); else return; }
    this.mood.night = night;
    const want = on && !danger ? 1 : 0;
    this.level += (want - this.level) * Math.min(1, dt * (want ? 0.25 : 1.2)); // slow back in, quick away
    this.duck.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.1);
    if (under !== this.mood.under) { this.mood.under = under; this.tone.frequency.setTargetAtTime(under ? 600 : 9000, this.ctx.currentTime, 0.3); }
    if (this.volume <= 0 || this.level < 0.5) return;
    this.next -= dt;
    if (this.next > 0) return;
    const len = this.phrase();
    this.next = len + (night > 0.5 ? 28 + Math.random() * 40 : 14 + Math.random() * 26); // long quiet stretches between
  }
  dispose() {
    for (const s of this.playing) { try { s.stop(); } catch { /* already stopped */ } }
    for (const o of this.droneOsc || []) { try { o.stop(); } catch { /* */ } }
    this.out?.disconnect();
    this.ready = false;
  }
}
