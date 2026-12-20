// Camp life: lighting and feeding campfires (with the bow-drill mini-game and the fire-starting skill), torches
// lit at a fire, the shared chest, and fish and bird traps. Fire, trap and chest state lives on the piece record
// (rec.f: when the fire burns out, rec.c: when a trap was last emptied, rec.items: what's in a chest); the server
// keeps it and tells everyone (build ops 'fire', 'collect', 'chest'). Offline, offline() plays the server's part.
import * as THREE from 'three';
import { ITEMS } from './crafting.js';

export const FIRE_MAX_MS = 16 * 60000;           // most fuel a campfire holds (must match relay/worker.js)
export const LIGHT_MS = 5 * 60000;               // a freshly lit fire burns this long
export const FUEL_MS = { drift: 3 * 60000, palm: 2.5 * 60000, hard: 4 * 60000 }; // one piece of wood adds
export const TRAPS = { fishtrap: { every: 4 * 60000, cap: 3, item: 'fishRaw' }, birdtrap: { every: 6 * 60000, cap: 1, item: 'birdRaw' } }; // must match the server
export const TORCH_MS = 10 * 60000;
export const COMPOST = { leaves: 3, every: 2 * 60000, maxLeaves: 30, maxReady: 20 }; // must match the server
// A compost heap as it is now (without changing it): leaves waiting, compost ready, ms until the next one.
export function compostState(rec, now) { // (rec.q is the piece's rotation: the heap keeps lv = leaves, cp = compost)
  let q = rec.lv || 0, r = rec.cp || 0, c = rec.c ?? now;
  if (q >= COMPOST.leaves && r < COMPOST.maxReady) {
    const made = Math.min(Math.floor(q / COMPOST.leaves), Math.floor((now - c) / COMPOST.every), COMPOST.maxReady - r);
    r += made; q -= made * COMPOST.leaves; c += made * COMPOST.every;
  }
  const rotting = q >= COMPOST.leaves && r < COMPOST.maxReady;
  return { q, r, c: rotting ? c : now, next: rotting ? COMPOST.every - (now - c) : 0 };
}              // a torch lit at a fire burns this long (only while it's on)
const REACH = 3.2;

export class Camp {
  constructor(game) {
    this.game = game;
    this.chestId = null;   // the chest whose panel is open
    this.fg = null;        // the fire-starting mini-game while it runs
    this.catchMeshes = new Map(); // trap id -> group showing what's inside
    this.torchLeft = 0;    // ms of burning left on our torch
    this.chestEl = document.getElementById('chest');
    this.fireEl = document.getElementById('firegame');
    this.chestEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-move]');
      if (b) { this.move(b.dataset.move, b.dataset.k, e.shiftKey); return; }
      if (e.target.closest('[data-close]') || !e.target.closest('.panel')) this.closeChest();
    });
    document.addEventListener('keydown', (e) => {
      if (this.chestId && (e.code === 'Escape' || e.code === 'KeyE') && !e.repeat) { e.preventDefault(); this.closeChest(); }
    });
  }
  get now() { return this.game.net.now(); }

  // ---------- campfires ----------
  fireUntil(pc) { return pc?.rec?.f || 0; }
  isLit(pc) { return this.fireUntil(pc) > this.now; }
  litFires() { const out = []; for (const [id, f] of this.game.fires) { const pc = this.game.build.pieces.get(id); if (pc && this.isLit(pc)) out.push(f); } return out; }
  nearLitFire(r = 4) { const p = this.game.player.pos; return this.litFires().some((f) => f.pos.distanceTo(p) < r); }
  bestWood() { const inv = this.game.inv; return ['drift', 'palm', 'hard'].find((k) => inv[k] > 0) || null; }
  minutes(ms) { return ms >= 60000 ? `${Math.round(ms / 60000)} min` : `${Math.max(1, Math.round(ms / 1000))} s`; }

  // ---------- what we're looking at ----------
  aimed() {
    const g = this.game, hit = g.build.raycast(g.camera.position, g.player.lookDir(), REACH);
    if (hit && (hit.piece.t === 'campfire' || hit.piece.t === 'chest' || hit.piece.t === 'compost' || TRAPS[hit.piece.t])) return hit.piece;
    if (hit) return null; // looking at some other piece (a garden bed, a door): that's what E is for
    // a campfire is low: standing right next to one counts too
    let best = null, bd = 1.8;
    for (const [id, f] of g.fires) { const d = f.pos.distanceTo(g.player.pos); if (d < bd) { bd = d; best = g.build.pieces.get(id); } }
    return best;
  }
  hint() {
    if (this.fg) return '';
    const pc = this.aimed();
    if (!pc) return '';
    if (pc.t === 'compost') {
      const st = compostState(pc.rec, this.now), leaves = this.game.inv.leaves || 0;
      const parts = [`Compost heap: ${st.q} leaves rotting${st.next ? ` (next compost in ${this.minutes(st.next)})` : ''}`];
      if (st.r) parts.push(`E: take ${st.r} compost`);
      else if (leaves && st.q < COMPOST.maxLeaves) parts.push(`E: put in ${Math.min(leaves, COMPOST.maxLeaves - st.q)} leaves`);
      else if (!leaves) parts.push('gather leaves from palms, trees and bushes');
      return parts.join('  ·  ');
    }
    if (pc.t === 'chest') return `E: open the chest${this.count(pc.rec.items) ? ` (${this.count(pc.rec.items)} things in it)` : ' (empty)'}`;
    if (TRAPS[pc.t]) {
      const n = this.catchCount(pc), tr = TRAPS[pc.t], what = pc.t === 'fishtrap' ? 'fish' : 'bird';
      if (n > 0) return `E: take out the ${n > 1 ? `${n} fish` : what}`;
      const next = tr.every - ((this.now - (pc.rec.c ?? this.now)) % tr.every);
      return `${pc.t === 'fishtrap' ? 'Fish trap' : 'Bird trap'}: nothing yet (next catch in about ${this.minutes(next)})`;
    }
    // campfire
    const left = this.fireUntil(pc) - this.now, wood = this.bestWood();
    if (left > 0) {
      const torch = this.game.inv.torch > 0 && !this.game.torchOn ? '  ·  L: light your torch' : '';
      return `Burning: ${this.minutes(left)} left  ·  ${wood ? `E: add ${ITEMS[wood].toLowerCase()} (+${this.minutes(FUEL_MS[wood])})` : 'No wood to add'}${torch}`;
    }
    return this.game.inv.fiber > 0 ? `E: light the fire (bow drill, 1 fibre as tinder)  ·  Fire-starting ${this.skillText('fire')}` : 'Unlit. You need fibre for tinder to light it (bushes, vines)';
  }
  skillText(k) { const v = this.game.skills[k] || 0; return `skill ${Math.floor(v)}/10`; }
  count(items) { return items ? Object.values(items).reduce((a, b) => a + b, 0) : 0; }

  // E: returns true if it did something
  use() {
    if (this.fg) return true;
    const pc = this.aimed();
    if (!pc) return false;
    const g = this.game;
    if (pc.t === 'chest') { this.openChest(pc.id); return true; }
    if (pc.t === 'compost') { // take what's ready; otherwise put leaves in
      const st = compostState(pc.rec, this.now), leaves = g.inv.leaves || 0;
      if (st.r > 0) g.net.sendBuild({ op: 'collect', id: pc.id });
      else if (leaves > 0 && st.q < COMPOST.maxLeaves) g.net.sendBuild({ op: 'compost', id: pc.id, n: Math.min(leaves, COMPOST.maxLeaves - st.q) });
      else g.hud.toast(leaves ? 'The heap is full: let it rot' : 'No leaves: palms, trees, bushes and ferns give them', 2);
      return true;
    }
    if (TRAPS[pc.t]) {
      if (this.catchCount(pc) > 0) g.net.sendBuild({ op: 'collect', id: pc.id });
      else g.hud.toast('Nothing in it yet', 1.5);
      return true;
    }
    // campfire
    if (this.isLit(pc)) {
      const wood = this.bestWood();
      if (!wood) { g.hud.toast('No wood to add: driftwood, palm wood or hardwood', 2); return true; }
      const f = Math.min(this.now + FIRE_MAX_MS, Math.max(this.now, this.fireUntil(pc)) + FUEL_MS[wood]);
      if (f - this.fireUntil(pc) < 20000) { g.hud.toast('The fire is as big as it gets', 1.5); return true; }
      g.inv[wood]--; g.invChanged = true;
      g.net.sendBuild({ op: 'fire', id: pc.id, f });
      g.audio.play('place', pc.p.clone());
      return true;
    }
    if (g.inv.fiber < 1) { g.hud.toast('You need fibre for tinder (bushes and vines)', 2); return true; }
    this.startFireGame(pc);
    return true;
  }

  // ---------- echoes from the server (or offline()) ----------
  onBuild(op, from) {
    const g = this.game, pc = g.build.pieces.get(op.id);
    if (!pc) return;
    const mine = from === g.net.id;
    if (op.op === 'fire') {
      const was = this.isLit(pc);
      pc.rec.f = op.f;
      if (!was && this.isLit(pc) && pc.p.distanceTo(g.player.pos) < 30) g.audio.play('ignite', pc.p.clone());
    } else if (op.op === 'compost') {
      Object.assign(pc.rec, { lv: op.lv, cp: op.cp, c: op.c });
      if (mine) { g.inv.leaves = Math.max(0, (g.inv.leaves || 0) - op.n); g.invChanged = true; g.audio.play('place', pc.p.clone()); g.quests?.count('compost'); }
    } else if (op.op === 'collect') {
      pc.rec.c = op.c;
      if (op.lv !== undefined) { pc.rec.lv = op.lv; pc.rec.cp = op.cp; }
      if (mine && op.n > 0 && ITEMS[op.k]) {
        g.inv[op.k] += op.n; g.invChanged = true;
        g.hud.toast(`+${op.n} ${ITEMS[op.k].toLowerCase()}`, 1.6);
        g.audio.play('pickup', pc.p.clone());
      }
    } else if (op.op === 'chest') {
      pc.rec.items = op.items || {};
      if (mine && ITEMS[op.k]) { g.inv[op.k] -= op.n; g.invChanged = true; }
      if (this.chestId === op.id) this.renderChest();
    }
  }
  // Offline there's no server: work out what it would have said.
  offline(op) {
    const now = this.now;
    if (op.op === 'feed') return this.game.bp.offlineFeed(op);
    if (op.op === 'hit') { // the axe on a piece: at 0 it breaks
      const pc = this.game.build.pieces.get(op.id);
      if (!pc) return null;
      if (pc.t === 'chest' && this.count(pc.rec.items)) { this.game.hud.toast('Empty the chest before you break it', 2); return null; }
      const h = pc.rec.bp ? 0 : pc.h - op.dmg; // a blueprint comes down at a touch
      return h > 0 ? { op: 'hp', id: op.id, h: Math.round(h) } : { op: 'del', id: op.id, c: 1, broke: 1 };
    }
    if (op.op !== 'collect' && op.op !== 'chest' && op.op !== 'compost' && op.op !== 'add' && op.op !== 'del') return op; // the rest go straight back
    const pc = op.id && this.game.build.pieces.get(op.id);
    if ((op.op === 'collect' || op.op === 'chest' || op.op === 'compost') && !pc) return null;
    if (pc?.t === 'compost' && (op.op === 'compost' || op.op === 'collect')) {
      const st = compostState(pc.rec, now);
      if (op.op === 'compost') { const n = Math.min(op.n, COMPOST.maxLeaves - st.q); if (n < 1) return null; return { op: 'compost', id: op.id, n, lv: st.q + n, cp: st.r, c: st.q < COMPOST.leaves ? now : st.c }; }
      if (st.r < 1) return null;
      return { op: 'collect', id: op.id, n: st.r, k: 'compost', lv: st.q, cp: 0, c: st.q < COMPOST.leaves ? now : st.c };
    }
    if (op.op === 'collect') {
      const tr = TRAPS[pc.t], n = tr ? Math.min(tr.cap, Math.floor((now - (pc.rec.c ?? now)) / tr.every)) : 0;
      return n > 0 ? { op: 'collect', id: op.id, c: now, n, k: tr.item } : null;
    }
    if (op.op === 'chest') {
      const items = { ...(pc.rec.items || {}) }, have = items[op.k] || 0;
      if (op.n < 0 && have < -op.n) return null;
      if (have + op.n) items[op.k] = have + op.n; else delete items[op.k];
      return { ...op, items };
    }
    if (op.op === 'add' && op.pc?.bp) op.pc.bp = {}; // a blueprint starts empty
    if (op.op === 'add' && op.pc) { // a fresh trap starts catching now; a chest starts empty
      if (TRAPS[op.pc.t]) op.pc.c = now;
      if (op.pc.t === 'chest') op.pc.items = {};
      if (op.pc.t === 'compost') { op.pc.lv = 0; op.pc.cp = 0; op.pc.c = now; }
      if (op.pc.t === 'battery') { op.pc.e = 0; op.pc.c = now; } // a new battery starts flat
    }
    if (op.op === 'del') {
      const gone = this.game.build.pieces.get(op.id);
      if (gone?.t === 'chest' && this.count(gone.rec.items)) { this.game.hud.toast('Empty the chest before taking it down', 2); return null; }
    }
    return op;
  }

  // ---------- traps ----------
  catchCount(pc) {
    const tr = TRAPS[pc.t];
    return tr ? Math.max(0, Math.min(tr.cap, Math.floor((this.now - (pc.rec.c ?? this.now)) / tr.every))) : 0;
  }
  // What a trap looks like with something in it: fish in the basket, a bird under the cage.
  updateCatches() {
    const g = this.game, me = g.player.pos;
    const want = new Set();
    for (const pc of g.build.pieces.values()) {
      if (!TRAPS[pc.t] || pc.p.distanceTo(me) > 60) continue;
      const n = this.catchCount(pc);
      if (!n) continue;
      want.add(pc.id);
      let m = this.catchMeshes.get(pc.id);
      if (!m || m.userData.n !== n) {
        if (m) g.scene.remove(m);
        m = pc.t === 'fishtrap' ? fishInTrap(n) : birdInTrap();
        m.userData.n = n;
        m.position.copy(pc.p); m.quaternion.copy(pc.q);
        g.scene.add(m); this.catchMeshes.set(pc.id, m);
      }
      m.children.forEach((c, i) => { if (c.userData.wiggle) c.rotation.y = Math.sin(g.time * 3 + i * 2) * 0.4; });
    }
    for (const [id, m] of this.catchMeshes) if (!want.has(id)) { g.scene.remove(m); this.catchMeshes.delete(id); }
  }

  // ---------- the chest ----------
  openChest(id) {
    this.chestId = id;
    this.chestEl.classList.remove('hidden');
    document.exitPointerLock?.();
    this.renderChest();
    this.game.audio.play('door');
  }
  closeChest() {
    if (!this.chestId) return;
    this.chestId = null;
    this.chestEl.classList.add('hidden');
    if (!this.game.debug) this.game.input.requestLock();
    this.game.onCraftToggle?.(false);
  }
  renderChest() {
    const g = this.game, pc = g.build.pieces.get(this.chestId);
    if (!pc) { this.closeChest(); return; }
    const items = pc.rec.items || {};
    const list = (src, dir) => Object.entries(src).filter(([k, n]) => n > 0 && ITEMS[k] && !(dir === 'put' && k === 'torch' && g.torchOn))
      .sort((a, b) => ITEMS[a[0]].localeCompare(ITEMS[b[0]]))
      .map(([k, n]) => `<button data-move="${dir}" data-k="${k}"><span>${ITEMS[k]}</span><b>${n}</b></button>`).join('') || '<p class="empty">Nothing</p>';
    this.chestEl.innerHTML = `<div class="panel chest-panel"><div class="chest-head"><h2>Chest</h2><span>Shared with everyone in this world. Click moves one, Shift+click moves all.</span><button class="x" data-close>×</button></div>
      <div class="chest-cols"><div><h3>Your pack</h3><div class="chest-list">${list(g.inv, 'put')}</div></div>
      <div><h3>In the chest</h3><div class="chest-list">${list(items, 'take')}</div></div></div></div>`;
  }
  move(dir, k, all) {
    const g = this.game, pc = g.build.pieces.get(this.chestId);
    if (!pc || !ITEMS[k]) return;
    const have = dir === 'put' ? g.inv[k] : (pc.rec.items || {})[k] || 0;
    const n = Math.min(have, all ? have : 1);
    if (n < 1) return;
    if (dir === 'put' && k === 'torch' && g.torchOn) return;
    g.net.sendBuild({ op: 'chest', id: pc.id, k, n: dir === 'put' ? n : -n });
  }

  // ---------- torches ----------
  // L: a torch only lights at a burning campfire; it then burns for a while (only while it's on).
  toggleTorch() {
    const g = this.game;
    if (g.inv.torch < 1) { g.hud.toast('Craft a torch first (Tab)', 1.5); return; }
    if (g.torchOn) { g.torchOn = false; g.sendState(); return; }
    if (this.torchLeft <= 0) {
      if (!this.nearLitFire(3.5)) { g.hud.toast('Light your torch at a burning campfire', 2); return; }
      this.torchLeft = TORCH_MS;
      g.hud.toast(`Torch lit: it burns for about ${this.minutes(TORCH_MS)} (L puts it out)`, 2.5);
    }
    g.torchOn = true; g.sendState();
  }
  updateTorch(dt) {
    const g = this.game;
    if (!g.torchOn) return;
    if (g.player.underwater) { g.torchOn = false; this.torchLeft = 0; g.hud.toast('Your torch went out in the water', 2); g.sendState(); return; }
    this.torchLeft -= dt * 1000;
    if (this.torchLeft <= 0) { g.torchOn = false; g.hud.toast('Your torch burned out: relight it at a fire', 2.5); g.sendState(); }
  }

  // ---------- the bow drill ----------
  // Stage 1: A and D in turn spin the drill; steady strokes build heat, rushing or repeating a key slips.
  // Stage 2: the ember: hold Space to blow, let go to rest; keep the glow in the band long enough and it catches.
  startFireGame(pc) {
    const g = this.game, sk = g.skills.fire || 0;
    this.fg = { pc, stage: 'drill', heat: 0, last: null, lastT: 0, spin: 0, glow: 35, good: 0, t: 0, msg: 'A and D, in turn: spin the drill', smoke: [], sk };
    g.player.busy = true;
    this.fireEl.classList.remove('hidden');
    this.fireEl.innerHTML = `<div class="fg-panel"><h3>Lighting the fire</h3><canvas width="420" height="220"></canvas><p class="fg-msg"></p><p class="fg-keys">Esc: stop</p></div>`;
    this.fgCanvas = this.fireEl.querySelector('canvas');
    this.fgMsg = this.fireEl.querySelector('.fg-msg');
  }
  endFireGame(ok, why) {
    const g = this.game, f = this.fg;
    if (!f) return;
    this.fg = null; g.player.busy = false;
    this.fireEl.classList.add('hidden');
    if (ok) {
      g.inv.fiber--; g.invChanged = true;
      g.skills.fire = Math.min(10, (g.skills.fire || 0) + 1);
      g.net.sendBuild({ op: 'fire', id: f.pc.id, f: this.now + LIGHT_MS });
      g.hud.toast(`The tinder catches: fire! (fire-starting skill ${Math.floor(g.skills.fire)}/10)  ·  E with wood keeps it going`, 4);
      g.saveNow(true);
    } else if (why) {
      if (f.stage === 'blow') { g.inv.fiber--; g.invChanged = true; } // the tinder is spent
      g.skills.fire = Math.min(10, (g.skills.fire || 0) + 0.25); // you learn a little from failing too
      g.hud.toast(why, 2.5);
      g.saveNow(true);
    }
  }
  updateFireGame(dt) {
    const f = this.fg, g = this.game, inp = g.input;
    if (!f) return;
    if (inp.pressed('Escape') || (!inp.locked && !g.debug) || g.dead || !g.build.pieces.has(f.pc.id) || f.pc.p.distanceTo(g.player.pos) > 4) { this.endFireGame(false); return; }
    if (this.isLit(f.pc)) { this.endFireGame(false); g.hud.toast('Someone else got it going', 2); return; }
    f.t += dt;
    const sk = f.sk;
    if (f.stage === 'drill') {
      for (const key of ['KeyA', 'KeyD']) {
        if (!inp.pressed(key)) continue;
        const gap = f.t - f.lastT;
        if (key === f.last) { f.heat = Math.max(0, f.heat - 4); f.msg = 'The cord slipped: alternate A and D'; }
        else if (gap < 0.09) { f.heat = Math.max(0, f.heat - 3); f.msg = 'Too fast: it slips. Long, steady strokes'; }
        else { f.heat += (gap > 0.75 ? 0.35 : 1) * (7 + sk * 0.6); f.msg = gap > 0.75 ? 'Faster, keep it going' : f.heat > 60 ? 'Smoke! Keep going' : 'Good, steady'; }
        f.last = key; f.lastT = f.t; f.spin += 1;
      }
      f.heat = Math.max(0, f.heat - dt * Math.max(5, 10 - sk * 0.4));
      if (f.heat >= 100) { f.stage = 'blow'; f.t = 0; f.msg = 'An ember! Hold Space to blow on it gently, let go to rest'; g.audio.play('ember'); }
    } else {
      const lo = 50 - sk, hi = 84 + sk;
      f.glow += (inp.isDown('Space') ? 42 : -20) * dt;
      if (f.glow >= lo && f.glow <= hi) { f.good += dt; f.msg = 'Yes, like that…'; }
      else f.msg = f.glow > hi ? 'Gently! Too hard' : 'Blow a little';
      if (f.glow > 100) { this.endFireGame(false, 'You blew the ember out (the tinder is spent)'); return; }
      if (f.glow <= 0 || f.t > 14) { this.endFireGame(false, 'The ember died (the tinder is spent)'); return; }
      if (f.good >= 2.2) { this.endFireGame(true); return; }
    }
    this.drawFireGame(dt);
  }
  drawFireGame(dt) {
    const f = this.fg, c = this.fgCanvas.getContext('2d'), W = 420, H = 220;
    c.clearRect(0, 0, W, H);
    this.fgMsg.textContent = f.msg;
    // board and spindle
    c.fillStyle = '#7a5530'; c.fillRect(110, 170, 200, 18);
    c.fillStyle = '#3a2412'; c.beginPath(); c.arc(210, 172, 9, 0, Math.PI * 2); c.fill();
    const sway = f.stage === 'drill' ? (f.last === 'KeyA' ? -1 : f.last === 'KeyD' ? 1 : 0) : 0;
    c.fillStyle = '#c9a26a'; c.fillRect(205, 60, 10, 112);
    for (let i = 0; i < 5; i++) { c.fillStyle = (i + f.spin) % 2 ? '#a5804e' : '#d8b47c'; c.fillRect(205, 66 + i * 20, 10, 6); } // turning stripes
    // the bow
    c.strokeStyle = '#5a3a1a'; c.lineWidth = 5; c.beginPath(); c.moveTo(150 + sway * 40, 95); c.quadraticCurveTo(210 + sway * 40, 70, 270 + sway * 40, 95); c.stroke();
    c.strokeStyle = '#e6dcc0'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(150 + sway * 40, 95); c.lineTo(205, 110); c.lineTo(270 + sway * 40, 95); c.stroke();
    // smoke
    if (f.stage === 'drill' && f.heat > 25 && Math.random() < f.heat / 150) f.smoke.push({ x: 210 + (Math.random() - 0.5) * 10, y: 165, a: 0.5 });
    for (const s of f.smoke) { s.y -= dt * 40; s.x += Math.sin(s.y * 0.1) * 0.4; s.a -= dt * 0.35; }
    f.smoke = f.smoke.filter((s) => s.a > 0);
    for (const s of f.smoke) { c.fillStyle = `rgba(200,200,200,${s.a})`; c.beginPath(); c.arc(s.x, s.y, 6 + (165 - s.y) * 0.08, 0, Math.PI * 2); c.fill(); }
    // meter
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(20, 20, 380, 16);
    if (f.stage === 'drill') {
      c.fillStyle = `hsl(${30 - f.heat * 0.25}, 90%, ${35 + f.heat * 0.2}%)`; c.fillRect(20, 20, 3.8 * Math.min(100, f.heat), 16);
      c.fillStyle = '#fff'; c.font = '12px sans-serif'; c.fillText('heat', 24, 32);
    } else {
      const sk = f.sk, lo = 50 - sk, hi = 84 + sk;
      c.fillStyle = 'rgba(120,220,120,0.45)'; c.fillRect(20 + 3.8 * lo, 20, 3.8 * (hi - lo), 16);
      c.fillStyle = '#ffcf6a'; c.fillRect(20 + 3.8 * Math.max(0, Math.min(100, f.glow)) - 2, 16, 4, 24);
      c.fillStyle = 'rgba(255,255,255,0.9)'; c.fillRect(20, 40, 3.8 * Math.min(100, f.good / 2.2 * 100), 4);
      // the ember in the tinder
      const r = 6 + f.glow * 0.12;
      const grd = c.createRadialGradient(210, 160, 1, 210, 160, r * 2.2);
      grd.addColorStop(0, `rgba(255,${180 + f.glow * 0.5},80,1)`); grd.addColorStop(1, 'rgba(255,80,0,0)');
      c.fillStyle = grd; c.beginPath(); c.arc(210, 160, r * 2.2, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.font = '12px sans-serif'; c.fillText('glow', 24, 32);
    }
  }

  update(dt) {
    this.updateFireGame(dt);
    this.updateTorch(dt);
    if (this.chestId && !this.game.build.pieces.has(this.chestId)) this.closeChest(); // someone took it down
    this.catchT = (this.catchT || 0) - dt;
    if (this.catchT <= 0) { this.catchT = 0.5; this.updateCatches(); } // (walks every piece: not every frame)
    // flames: only on lit fires, smaller as the fuel runs low
    const g = this.game, now = this.now;
    for (const [id, f] of g.fires) {
      const pc = g.build.pieces.get(id), left = this.fireUntil(pc) - now;
      f.flame.visible = left > 0;
      if (left > 0) f.flame.scale.setScalar(0.45 + 0.55 * Math.min(1, left / 90000));
    }
  }
}

function fishInTrap(n) {
  const g = new THREE.Group(), mat = new THREE.MeshLambertMaterial({ color: 0xd8a03a, flatShading: false });
  for (let i = 0; i < n; i++) {
    const f = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 1), mat);
    f.scale.set(1.6, 0.8, 0.5); f.position.set(-0.2 + i * 0.2, 0.2 + (i % 2) * 0.08, (i - 1) * 0.06);
    f.userData.wiggle = true; g.add(f);
  }
  return g;
}
function birdInTrap() {
  const g = new THREE.Group(), mat = new THREE.MeshLambertMaterial({ color: 0x8a4a22, flatShading: false });
  const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 1), mat); b.scale.set(0.9, 0.9, 1.3); b.position.y = 0.14; b.userData.wiggle = true; g.add(b);
  const h = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 1), new THREE.MeshLambertMaterial({ color: 0xc06a20, flatShading: false })); h.position.set(0, 0.24, -0.12); g.add(h);
  return g;
}
