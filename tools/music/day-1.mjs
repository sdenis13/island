// Offline sketches for the island music: a better plucked-string model (five double courses, octave pair in the middle,
// tuned with an allpass, finger noise, body modes, damping when a course is plucked again) and four original pieces.
import fs from 'fs';
const SR = 44100;
let seed = 7; const R = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const G = () => (R() + R() + R() - 1.5) / 1.5;
const OPEN = [55, 60, 64, 57, 64];                 // G C E A E, five courses
const PAIR = [0, 0, -12, 0, 0];                    // the middle course has one string an octave down
const PAN = [-0.2, -0.1, 0, 0.1, 0.2, 0.42, 0.48, 0.54, 0.6, 0.66, -0.35, -0.3, -0.25];
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

function string(out, at, f, len, vel, { t60, mute, slide }) {
  const n = Math.min(out.length - at, Math.floor(len * SR)); if (n <= 0) return;
  const T = mute ? 0.09 : t60, b = mute ? 0.45 : 0.05 + 0.13 * (1 - vel);
  const g = 10 ** (-3 / (f * T));
  const max = Math.ceil(SR / (f * 0.8)) + 4, line = new Float32Array(max); let w = 0, lp = 0, ax = 0, ay = 0;
  const P = Math.floor(SR / f), pp = Math.max(1, Math.round(P * (0.16 + R() * 0.05)));
  // the pluck: a soft pulse and some noise, brighter when played harder; the plucking point notches the tone
  const ex = new Float32Array(P + pp); let s = 0, s2 = 0; const k = 0.34 + 0.5 * vel;
  for (let i = 0; i < P; i++) { const x = (R() * 2 - 1) * 0.75 + (i < P * 0.3 ? 0.55 : -0.24); s += k * (x - s); s2 += (k + 0.2) * (s - s2); ex[i] += s2; ex[i + pp] -= s2 * 0.8; }
  for (let i = 0; i < n; i++) {
    const sl = slide && i < 0.13 * SR ? 2 ** ((slide * (1 - i / (0.13 * SR))) / 12) : 1;
    const bend = 1 + 0.0016 * vel * Math.exp(-i / (0.05 * SR));   // a plucked string starts a hair sharp
    const D = SR / (f * sl * bend) - b; let N = Math.floor(D - 0.3); const fr = D - N, c = (1 - fr) / (1 + fr);
    const d = line[(w - N + max * 2) % max];
    const l = (1 - b) * d + b * lp; lp = d;
    const a = c * l + ax - c * ay; ax = l; ay = a;
    const y = (i < ex.length ? ex[i] : 0) + g * a;
    line[w] = y; w = (w + 1) % max;
    const env = i > n - 900 ? (n - i) / 900 : 1;
    out[at + i] += y * vel * env;
  }
}
class Piece {
  constructor(secs, capo) { this.n = Math.floor(secs * SR); this.capo = capo; this.ev = []; this.low = new Float32Array(this.n); }
  pick(t, m, vel = 0.6, o = {}) {
    let c = o.c; if (c === undefined) { let best = 99; for (let i = 0; i < 5; i++) { const fr = m - OPEN[i]; if (fr >= 0 && fr < best) { best = fr; c = i; } } if (c === undefined) c = 0; }
    this.ev.push({ t: Math.max(0, t + G() * (o.tight ? 0.004 : 0.011)), c, m, vel: Math.min(1, Math.max(0.08, vel * (1 + G() * 0.12))), ...o });
    return this;
  }
  strum(t, shape, dir, vel, o = {}) { // dir 1 = down (low course first), -1 = up (top courses only, lighter)
    const cs = dir > 0 ? [0, 1, 2, 3, 4] : [4, 3, 2, 1], sp = o.spread ?? 0.011;
    cs.forEach((c, i) => { if (shape[c] != null) this.pick(t + i * sp, shape[c], vel * (dir > 0 ? 1 - i * 0.05 : 0.85 - i * 0.12), { ...o, c, tight: true }); });
    return this;
  }
  drum(t, v = 0.6) { let ph = 0, nz = 0; const s = Math.floor(t * SR); for (let i = 0; i < SR * 0.7 && s + i < this.n; i++) { const x = i / SR; ph += 2 * Math.PI * (47 + 34 * Math.exp(-x * 28)) / SR; nz += 0.05 * ((R() * 2 - 1) - nz); this.low[s + i] += v * (Math.sin(ph) * Math.exp(-x * 6.5) * Math.min(1, x * 300) + nz * 1.2 * Math.exp(-x * 30)); } }
  bow(t, len, m, v) { // a low bowed string, swelling in and out
    const f = hz(m + this.capo), s = Math.floor(t * SR), n = Math.floor(len * SR); const ph = [0, 0.3, 0.6]; let a = 0, b = 0, nz = 0;
    for (let i = 0; i < n && s + i < this.n; i++) { const x = i / n, e = Math.sin(Math.PI * Math.min(1, x)) ** 1.3, vib = 1 + 0.0035 * Math.sin(i / SR * 2 * Math.PI * 4.6) * Math.min(1, i / SR); let y = 0;
      for (let k = 0; k < 3; k++) { ph[k] = (ph[k] + f * vib * [1, 1.003, 0.9965][k] / SR) % 1; y += ph[k] * 2 - 1; }
      nz += 0.2 * ((R() * 2 - 1) - nz); y = y / 3 + nz * 0.12; const k = 0.03 + 0.05 * e; a += k * (y - a); b += k * (a - b); this.low[s + i] += b * e * v; }
  }
  render(name) {
    const L = new Float32Array(this.n), Rr = new Float32Array(this.n);
    this.ev.sort((a, b) => a.t - b.t);
    for (let c = 0; c < 13; c++) {
      const bus = new Float32Array(this.n), E = this.ev.filter((e) => e.c === c);
      E.forEach((e, i) => { const until = E[i + 1] ? E[i + 1].t - e.t + 0.015 : 7, len = Math.max(0.05, Math.min(e.len ?? 7, until));
        const f = hz(e.m + this.capo), t60 = (c > 9 ? 4.5 : 4.6) * (300 / f) ** 0.5, at = Math.floor(e.t * SR);
        string(bus, at, f * 2 ** (-0.02 / 12), len, e.vel, { t60, mute: e.mute, slide: e.slide });
        if (c < 10) string(bus, at + Math.floor(SR * (0.002 + R() * 0.004)), f * 2 ** ((PAIR[c % 5] + 0.032) / 12), len, e.vel * (PAIR[c % 5] ? 0.6 : 0.85), { t60: t60 * 0.92, mute: e.mute, slide: e.slide });
        // the finger: a tiny click
        let h = 0; for (let j = 0; j < 260 && at + j < this.n; j++) { const x = R() * 2 - 1; h += 0.5 * (x - h); bus[at + j] += (x - h) * 0.10 * e.vel * (1 - j / 260); }
        // now and then a squeak when the hand moves
        if (e.slide) { let q = 0; for (let j = 0; j < 0.1 * SR && at + j < this.n; j++) { q += 0.4 * ((R() * 2 - 1) - q); bus[at + j] += q * 0.012 * Math.sin(Math.PI * j / (0.1 * SR)); } }
      });
      const p = (PAN[c] + 1) * Math.PI / 4, l = Math.cos(p), r = Math.sin(p); for (let i = 0; i < this.n; i++) { L[i] += bus[i] * l; Rr[i] += bus[i] * r; }
    }
    // the small wooden body: a few resonances added to the string
    for (const ch of [L, Rr]) { const src = ch.slice(); for (const [f, q, g] of [[205, 5, 0.35], [345, 6, 0.55], [560, 7, 0.45], [980, 7, 0.4], [1750, 5, 0.3], [2900, 4, 0.2]]) {
      const w = 2 * Math.PI * f / SR, al = Math.sin(w) / (2 * q), a0 = 1 + al, b0 = al / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < this.n; i++) { const x = src[i], y = b0 * (x - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; ch[i] += y * g * 2; } } }
    const o = new Float32Array(this.n * 3); for (let i = 0; i < this.n; i++) { o[i * 3] = L[i]; o[i * 3 + 1] = Rr[i]; o[i * 3 + 2] = this.low[i]; }
    fs.writeFileSync(name + '.f32', Buffer.from(o.buffer)); console.log(name, (this.n / SR).toFixed(1) + 's', this.ev.length, 'notes');
  }
}

const Am = [57, 60, 64, 57, 64], F = [57, 60, 65, 57, 65], C = [55, 60, 64, 60, 67], Gs = [55, 62, 67, 59, 67], Dm = [57, 62, 65, 57, 65], Em = [55, 64, 64, 59, 67], Asus = [57, 62, 64, 57, 64], F9 = [57, 60, 65, 57, 67], A9 = [59, 60, 64, 57, 64], Dm9 = [57, 62, 65, 57, 64];
const line = (p, t, beat, notes, v = 0.6, inst = 0) => { for (const [m, b, o = {}] of notes) {
    let c = o.c; if (c === undefined && inst) { let best = 99; for (let i = 0; i < 5; i++) { const fr = m - OPEN[i]; if (fr >= 0 && fr < best) { best = fr; c = i; } } }
    if (o.bass) p.pick(t - 0.025, o.bass, v * 0.7, { c: (o.bc ?? 3) + inst });
    if (m) p.pick(t, m, o.v ?? v, { ...o, c: c === undefined ? undefined : c + inst });
    t += b * beat * (1 + G() * 0.035); } return t; };
const trem = (p, t, m, dur, v, c) => { const n = Math.round(dur / 0.082); for (let i = 0; i < n; i++) { const x = i / n; p.pick(t + i * 0.082, m, v * (0.45 + 0.75 * Math.sin(Math.PI * Math.min(1, x * 1.15)) ** 1.2), { c, tight: true }); } return t + dur; };
const end = (p, t, tail = 5.5) => { p.n = Math.min(p.n, Math.floor((t + tail) * SR)); p.low = p.low.slice(0, p.n); };
const S = { slide: -2 };

{ // 7: trembling single notes that swell and die, over a few low plucks
  seed = 107; const p = new Piece(70, 7); let t = 0.4;
  for (const [lo, notes] of [[Am, [[64, 1.7], [62, 0.8], [59, 1.9]]], [F, [[60, 1.2], [64, 0.8], [65, 2.1]]], [C, [[67, 1.7], [64, 0.8], [60, 1.8]]], [Em, [[59, 1.1], [62, 0.8], [59, 2]]], [Am, [[69, 1.8], [67, 0.8], [64, 1.7]]], [Dm, [[65, 1.2], [62, 0.8], [60, 1.6]]], [Asus, [[59, 1.1], [60, 0.7], [57, 2.2]]]]) {
    p.strum(t, [lo[0], lo[1], null, lo[3], null], 1, 0.42, { spread: 0.05 }); t += 0.55;
    for (const [m, d] of notes) t = trem(p, t, m, d, 0.5, m >= 64 ? 4 : 3) + 0.03;
    t += 0.75; }
  p.strum(t, Am, 1, 0.36, { spread: 0.12 }); end(p, t); p.render('7-high-tremolo'); }

