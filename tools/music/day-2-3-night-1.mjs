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
function tremString(out, at, notes, strokes, { cents = 0, oct = 0, soft = 1 }) { // notes: [{t, f, glide}], strokes: [{t, v}], seconds from the start
  const last = strokes[strokes.length - 1].t, total = Math.min(out.length - at, Math.floor((last + 3.2) * SR)), k2 = 2 ** ((oct + cents / 100) / 12);
  const max = Math.ceil(SR / 110) + 8, line = new Float32Array(max); let w = 0, lp = 0, ax = 0, ay = 0, ni = 0, f = notes[0].f, si = 0, ex = null, ei = 0, touch = 0, g = 0.99, b = 0.2, ph = 0, wrap = true;
  for (let i = 0; i < total; i++) {
    const t = i / SR; while (ni + 1 < notes.length && t >= notes[ni + 1].t) ni++;
    const N0 = notes[ni]; f = N0.glide ? f + (N0.f - f) * (1 - Math.exp(-1 / (SR * N0.glide))) : N0.f; const ff = f * k2; ph += ff / SR; wrap = i === 0 || ph >= 1; if (ph >= 1) ph -= 1; // strokes land in step with the string, so they don't pull its pitch
    if (wrap && si < strokes.length && t >= strokes[si].t) { const v = strokes[si].v; // the finger touches the string (a little damping), then lets it go
      const P = Math.floor(SR / ff), pp = Math.max(1, Math.round(P * (0.24 + R() * 0.08))); ex = new Float32Array(P + pp); let s = 0, s2 = 0; const k = (0.42 + 0.55 * v) * soft, dir = 1;
      for (let j = 0; j < P; j++) { const x = (R() * 2 - 1) * 0.45 + (j < P * 0.32 ? 0.6 : -0.28); s += k * (x - s); s2 += (k + 0.12) * (s - s2); ex[j] += s2 * v * dir; ex[j + pp] -= s2 * 0.75 * v * dir; }
      let mean = 0; for (const z of ex) mean += z; mean /= ex.length; for (let j = 0; j < ex.length; j++) ex[j] -= mean; // no thump
      ei = 0; touch = P; b = 0.04 + 0.1 * (1 - v); si++; }
    if (i % 64 === 0) g = 10 ** (-3 / (ff * 3.0 * (300 / ff) ** 0.4));
    const D = SR / ff - b, N = Math.floor(D - 0.3), fr = D - N, c = (1 - fr) / (1 + fr), d = line[(w - N + max * 2) % max];
    const l = (1 - b) * d + b * lp; lp = d; const a = c * l + ax - c * ay; ax = l; ay = a;
    let y = g * a; if (si > 0 && si < strokes.length && t > strokes[si].t - 0.018) y *= 0.3 ** (1 / (0.018 * ff)); /* the finger rests on it just before the next stroke */ if (ex && ei < ex.length) y += ex[ei++];
    line[w] = y; w = (w + 1) % max; out[at + i] += y * (i > total - 4000 ? (total - i) / 4000 : 1);
  }
}
class Piece {
  constructor(secs, capo) { this.n = Math.floor(secs * SR); this.capo = capo; this.ev = []; this.tr = []; this.low = new Float32Array(this.n); }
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
  // notes: [midi, seconds, {glide}]; one long breath of tremolo: swells in, eases off. rate: strokes a second.
  trem(t, notes, v = 0.45, { rate = 12, pan = 0.12, peak = 0.45, soft = 1, floor = 0.22 } = {}) {
    const N = [], S = []; let x = 0; for (const [m, d, o = {}] of notes) { N.push({ t: x, f: hz(m + this.capo), glide: o.glide || 0 }); x += d; }
    const dur = x; let u = 0, i = 0; while (u < dur - 0.03) { const q = u / dur, e = q < peak ? Math.sin(q / peak * Math.PI / 2) : Math.cos((q - peak) / (1 - peak) * Math.PI / 2);
      const near = Math.min(...N.map((n) => Math.abs(n.t - u))) < 0.5 / rate ? 1.12 : 1; // each new note speaks a little
      S.push({ t: u, v: v * (floor + (1 - floor) * e ** 0.9) * near * (i % 2 ? 0.88 : 1) * (1 + G() * 0.1) }); u += (1 / rate) * (1 + G() * 0.05) * (q > 0.85 ? 1 + (q - 0.85) * 2.2 : 1); i++; }
    this.tr.push({ t, N, S, pan, soft }); return t + dur;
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
        let h = 0; for (let j = 0; j < 260 && at + j < this.n; j++) { const x = R() * 2 - 1; h += 0.5 * (x - h); bus[at + j] += (x - h) * 0.05 * e.vel * (1 - j / 260); }
        // now and then a squeak when the hand moves
        if (e.slide) { let q = 0; for (let j = 0; j < 0.1 * SR && at + j < this.n; j++) { q += 0.4 * ((R() * 2 - 1) - q); bus[at + j] += q * 0.012 * Math.sin(Math.PI * j / (0.1 * SR)); } }
      });
      const p = (PAN[c] + 1) * Math.PI / 4, l = Math.cos(p), r = Math.sin(p); for (let i = 0; i < this.n; i++) { L[i] += bus[i] * l; Rr[i] += bus[i] * r; }
    }
    for (const q of this.tr) { const bus = new Float32Array(this.n), at = Math.floor(q.t * SR);
      tremString(bus, at, q.N, q.S, { soft: q.soft }); tremString(bus, at + 110, q.N, q.S.map((z) => ({ t: z.t + 0.004 + R() * 0.004, v: z.v * 0.85 })), { cents: 3.4, soft: q.soft });
      const p = (q.pan + 1) * Math.PI / 4, l = Math.cos(p), rr = Math.sin(p); for (let i = 0; i < this.n; i++) { L[i] += bus[i] * l; Rr[i] += bus[i] * rr; } }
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


const soft = (p, t, shape, v = 0.26, spread = 0.07) => p.strum(t, shape, 1, v, { spread });

{ // 11: one soft line, long breaths, a single low note under each
  seed = 201; const p = new Piece(75, 7); let t = 0.5;
  for (const [lo, n] of [[57, [[64, 2.2], [62, 0.7], [60, 2.4]]], [53 + 12, [[60, 1.5], [62, 0.7], [64, 2.8]]], [55, [[67, 2], [65, 0.7], [62, 2.6]]], [57, [[60, 1.4], [59, 0.7], [57, 2.9]]], [57, [[69, 2.2], [67, 0.8], [64, 2.4]]], [55, [[62, 1.3], [64, 0.7], [59, 3.2]]]]) {
    p.pick(t, lo, 0.32, { c: lo === 55 ? 0 : 3 }); t = p.trem(t + 0.35, n, 0.4, { rate: 12.2 }) + 1.5; }
  soft(p, t - 0.3, Am, 0.26, 0.12); end(p, t, 5); p.render('11-tremolo-one-line'); }

{ // 12: tremolo over a quiet picked pattern (two players)
  seed = 203; const p = new Piece(75, 7), e = 0.31; let t = 0.5; const T0 = t, bt = 6 * e;
  const seq = [Am, Am, F9, F9, C, Gs, Am, Am, Dm, F9, C, Em, F9, Gs, Am, Am], pat = [3, 1, 2, 1, 0, 1];
  seq.forEach((ch, b) => { pat.forEach((c, i) => p.pick(t + i * e, ch[c], (i % 3 ? 0.2 : 0.3) * (b > 13 ? 0.8 : 1), { c: c + 5 })); t += bt; });
  for (const [b, n] of [[1, [[64, 1], [60, 1.4], [62, 1.4]]], [3.5, [[65, 1.2], [64, 0.6], [67, 2.2]]], [6, [[60, 1.2], [59, 0.6], [57, 2]]], [8, [[69, 1.6], [65, 0.6], [67, 1.8]]], [10.5, [[67, 1.4], [64, 0.7], [59, 1.8]]], [12.6, [[60, 1], [62, 1], [64, 0.8], [57, 2.2]]]]) p.trem(T0 + b * bt, n, 0.4, { pan: -0.15, rate: 12.6 });
  soft(p, t, Am, 0.26, 0.12); end(p, t, 5); p.render('12-tremolo-over-picking'); }

{ // 15: night: very quiet and high, more silence than sound
  seed = 213; const p = new Piece(80, 7); let t = 0.5;
  for (const [n, ans, gap] of [[[[76, 3.4]], [64, 60], 2.4], [[[74, 1.4], [72, 2.8]], [62, 59], 2.6], [[[71, 1.2], [72, 0.8], [69, 3]], [60, 57], 2.8], [[[76, 1.6], [79, 2.8]], [67, 64], 2.6], [[[72, 1.2], [71, 0.8], [69, 3.6]], [59, 57], 2.4]]) {
    t = p.trem(t, n, 0.27, { rate: 12.8, soft: 0.85, floor: 0.12 }) + 0.5; p.pick(t, ans[0], 0.26); p.pick(t + 0.75, ans[1], 0.22); t += 0.75 + gap; }
  end(p, t, 2.5); p.render('15-tremolo-night'); }

