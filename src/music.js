// The music: four original recordings for a ronroco (public/music; how they were made: tools/music), played one at a
// time with long silences between. By day the three day pieces in turn, never the same twice running; at night the
// night piece. When something dangerous is close it fades away; under water it sounds muffled. It has its own volume
// (Settings: Music). Each piece is fetched when it's first needed, so it doesn't slow down entering the world.
export const TRACKS = { day: ['day-1', 'day-2', 'day-3'], night: ['night-1'] };
const GAIN = 1.5;                                 // the recordings are quiet (-21 LUFS)
const GAP = { day: [30, 70], night: [45, 100] };  // seconds of silence after a piece

export class Music {
  constructor(audio) {
    this.audio = audio;
    this.volume = 0.5;
    this.ready = false;
    this.next = 6;        // seconds until the next piece
    this.night = 0; this.under = false;
    this.level = 1;       // how loud the music is allowed to be now (fades for danger)
    this.src = null;      // the piece that's playing
    this.loading = false;
    this.bag = [];        // day pieces still to come before they start over
    this.last = null;
    this.log = [];        // what was played (tests)
  }
  get played() { return this.log.length; }
  init() {
    const ctx = this.audio.ctx;
    if (this.ready || !ctx) return;
    this.ctx = ctx;
    this.out = ctx.createGain(); this.out.gain.value = this.volume * GAIN;
    this.duck = ctx.createGain(); this.duck.gain.value = 1;
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 18000;
    this.tone.connect(this.duck); this.duck.connect(this.out); this.out.connect(this.audio.master);
    this.ready = true;
  }
  setVolume(v) {
    this.volume = v;
    if (this.out) this.out.gain.setTargetAtTime(v * GAIN, this.ctx.currentTime, 0.2);
    if (v <= 0) this.stop();
  }
  pick() {
    if (this.night > 0.5) return TRACKS.night[Math.floor(Math.random() * TRACKS.night.length)];
    if (!this.bag.length) {
      this.bag = [...TRACKS.day].sort(() => Math.random() - 0.5);
      if (this.bag[0] === this.last) this.bag.push(this.bag.shift());
    }
    return this.bag.shift();
  }
  putBack(name) { if (TRACKS.day.includes(name)) this.bag.unshift(name); } // it wasn't played: its turn is still to come
  async start() {
    const name = this.pick();
    this.loading = true;
    try {
      const res = await fetch(`/music/${name}.mp3`);
      if (!res.ok) throw new Error(`music ${res.status}`);
      const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
      if (!this.ready || this.volume <= 0 || this.level < 0.5) { this.next = 10; this.putBack(name); return; } // (things changed while it loaded)
      const src = this.ctx.createBufferSource(), [lo, hi] = GAP[TRACKS.night.includes(name) ? 'night' : 'day'];
      src.buffer = buf; src.connect(this.tone); src.start();
      src.onended = () => { if (this.src === src) this.src = null; };
      this.src = src; this.last = name; this.log.push(name);
      this.next = buf.duration + lo + Math.random() * (hi - lo);
    } catch { this.putBack(name); this.next = 60; /* no connection, say: try again in a while */ } finally { this.loading = false; }
  }
  stop() { if (!this.src) return; try { this.src.stop(); } catch { /* already over */ } this.src = null; this.next = Math.min(this.next, 15); }
  // Every frame: what's going on in, music out.
  update(dt, { night = 0, danger = false, under = false } = {}) {
    if (!this.ready) { if (this.audio.ctx) this.init(); else return; }
    this.night = night;
    const want = danger ? 0 : 1;
    this.level += (want - this.level) * Math.min(1, dt * (want ? 0.25 : 1.2)); // slow back in, quick away
    this.duck.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.1);
    if (this.level < 0.02) this.stop(); // gone quiet: after the danger a new piece starts, not the rest of this one
    if (under !== this.under) { this.under = under; this.tone.frequency.setTargetAtTime(under ? 600 : 18000, this.ctx.currentTime, 0.3); }
    if (this.volume <= 0 || this.level < 0.5 || this.loading) return;
    this.next -= dt;
    if (this.next <= 0 && !this.src) this.start();
  }
  dispose() {
    this.stop();
    this.out?.disconnect();
    this.ready = false;
  }
}
