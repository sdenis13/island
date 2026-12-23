// Blueprints: rafts and machines are put down as a see-through plan (it costs nothing), and everyone adds materials to
// it with E until it's finished; the parts turn solid as they go in. Also carrying a raft: Shift+E picks one up, a
// click puts it down, on the water or on land.
// What's in a blueprint lives on its record (rec.bp = { item: how many }); the server keeps it (ops 'feed').
import * as THREE from 'three';
import { SEA } from './gen.js';
import { ITEMS } from './crafting.js';
import { PIECES, BLUEPRINTS } from './pieces.js';
import { RAFT_COST, raftKind, raftMesh, ghostMaterial } from './vehicles.js';

const REACH = 5;
const name = (k) => ITEMS[k].toLowerCase();
const list = (items) => Object.entries(items).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${name(k)}`).join(', ');

export class Blueprints {
  constructor(game) {
    this.game = game;
    this.held = null;    // { id, t }: the blueprint E is being held on
    this.carry = null;   // the raft we're placing: { v (one we picked up) or null, sail, item (a crafted raft from the pack), axis, spot }
    this.ghosts = {};
    this.okMat = new THREE.MeshBasicMaterial({ color: 0x5dff8a, transparent: true, opacity: 0.4, depthWrite: false });
    this.badMat = new THREE.MeshBasicMaterial({ color: 0xff5040, transparent: true, opacity: 0.4, depthWrite: false });
  }

  // ---------- filling a blueprint ----------
  wrap(o) { return o.mesh && o.seats ? { v: o, id: o.id, rec: o.rec, cost: RAFT_COST[raftKind(o.rec)], name: o.rec.up ? 'Sail for this raft' : o.rec.sail ? 'Sail raft blueprint' : 'Raft blueprint' } : { pc: o, id: o.id, rec: o.rec, cost: PIECES[o.t].craft, name: `${PIECES[o.t].name} blueprint` }; }
  // The blueprint you're looking at (or the raft blueprint you're standing by).
  target() {
    const g = this.game, cam = g.camera.position, dir = g.player.lookDir();
    const hit = g.build.raycast(cam, dir, REACH);
    if (hit) return hit.piece.rec.bp ? this.wrap(hit.piece) : null;
    const v = g.vehicles.aimed(cam, dir, REACH) || g.vehicles.nearest(g.player.pos);
    return v && v.rec.bp && !v.rec.by ? this.wrap(v) : null;
  }
  // The one E is being held on: it stays the target while you're near, even if it bobs out from under your aim.
  heldTarget() {
    const g = this.game, o = g.build.pieces.get(this.held.id) || g.vehicles.list.get(this.held.id);
    return o && o.rec.bp && !o.rec.by && (o.center || o.pos).distanceTo(g.player.pos) < REACH + 1.5 ? this.wrap(o) : null;
  }
  missing(t) { const out = {}; for (const [k, n] of Object.entries(t.cost)) { const m = n - (t.rec.bp[k] || 0); if (m > 0) out[k] = m; } return out; }
  // The next thing you can put in, or null.
  next(t) { const m = this.missing(t), inv = this.game.inv; return Object.keys(m).find((k) => (inv[k] || 0) > 0) || null; }
  // Put one in. Returns false if you had nothing it needs.
  add(t) {
    const g = this.game, k = this.next(t);
    if (!k) return false;
    if (t.pc) { // the last piece makes it solid: not with someone standing in it
      const m = this.missing(t), last = Object.values(m).reduce((a, b) => a + b, 0) === 1;
      if (last && g.tool.overlapsBody(t.pc.t, t.pc.l, t.pc.p, t.pc.q, g.player.bodyPoints())) { g.hud.toast('Step out of it first', 1.5); this.held = null; return true; }
    }
    if (!g.creative) { g.inv[k]--; g.invChanged = true; }
    const msg = { op: 'feed', id: t.id, k, n: 1 };
    if (t.pc) g.net.sendBuild(msg); else g.net.sendVeh(msg);
    g.swing = 1;
    return true;
  }
  // E pressed: start adding. Returns true if there's a blueprint here that took it.
  use() {
    const t = this.target();
    if (!t) return false;
    if (this.add(t)) { this.held = { id: t.id, t: 0.35 }; return true; }
    if (t.rec.up) return false; // a raft waiting for its sail still floats: E boards it
    this.game.hud.toast(`${t.name}: still needs ${list(this.missing(t))}`, 2.5);
    return true;
  }
  hint() {
    const t = this.target();
    if (!t) return '';
    const k = this.next(t), m = this.missing(t);
    const state = k ? `${Object.entries(t.cost).filter(([r]) => m[r] || !t.rec.up).map(([r, n]) => `${name(r)} ${t.rec.bp[r] || 0}/${n}`).join(', ')}  ·  Hold E: add ${name(k)}` : `still needs ${list(m)}`;
    return `${t.name}: ${state}${t.v ? `${t.rec.up && !k ? '  ·  E: sit down' : ''}  ·  Shift+E: pick it up` : '  ·  Axe: take it down'}`;
  }
  // The server's answer (or our own, offline). op: { id, k, n (taken), sent, bp (null when finished) }.
  onFeed(op, from) {
    const g = this.game, mine = from === g.net.id, pc = g.build.pieces.get(op.id), v = g.vehicles.list.get(op.id);
    if (mine && !g.creative && op.sent > op.n && ITEMS[op.k]) { g.inv[op.k] += op.sent - op.n; g.invChanged = true; } // someone else got there first
    if (op.n < 1 || (!pc && !v)) return;
    const at = pc ? pc.p : v.pos, near = at.distanceTo(g.player.pos) < 40;
    if (near) g.audio.play(op.bp ? 'place' : 'build', at.clone());
    if (pc) {
      if (op.bp) { pc.rec.bp = op.bp; g.build.showBlueprint(pc); return; }
      if (op.e !== undefined) { pc.rec.e = op.e; pc.rec.c = op.c; }
      g.build.finish(pc.id);
      if (mine) g.quests.count('build', pc.t);
      if (near) g.hud.toast(`The ${PIECES[pc.t].name.toLowerCase()} is finished`, 2.5);
    } else {
      const rec = { ...v.rec, bp: op.bp || undefined };
      if (!op.bp && rec.up) { rec.sail = true; delete rec.up; }
      if (!op.bp) delete rec.bp;
      g.vehicles.set(rec);
      if (op.bp) return;
      if (mine) g.quests.count('raft');
      if (near) g.hud.toast(`The ${rec.sail ? 'sail raft' : 'raft'} is finished!  ·  ${rec.land ? 'Shift+E: pick it up, and carry it to the water' : 'jump on, or E: sit down and paddle'}`, 4);
    }
  }

  // ---------- placing and carrying rafts ----------
  // A new blueprint (item: null), a raft crafted before blueprints (item: 'raft' / 'sailraft', from your pack), or a raft you pick up (v).
  startPlacing({ sail = false, item = null, v = null }) {
    const g = this.game;
    if (g.ride) return;
    this.cancel();
    g.placing = null; g.selectSlotForce(0); // by hand
    const f = g.player.lookDir();
    this.carry = { v, sail: v ? raftKind(v.rec) === 'sail' : sail, item, axis: Math.abs(f.x) > Math.abs(f.z) ? 1 : 0, spot: null, cool: 0.15 };
    if (v) { g.net.sendVeh({ op: 'carry', id: v.id, on: 1 }); g.audio.play('pickup', v.pos.clone()); }
    g.hud.setSlot(g.slot, true);
  }
  // Put away without placing: a raft you picked up goes back to where it was.
  cancel(tell = true) {
    const g = this.game, c = this.carry;
    if (!c) return;
    this.carry = null;
    if (c.v && tell) g.net.sendVeh({ op: 'carry', id: c.v.id, on: 0 });
    this.hideGhosts();
    g.hud.setSlot(g.slot, !!PIECES[g.slotName()]);
  }
  hideGhosts() { for (const m of Object.values(this.ghosts)) m.visible = false; }
  ghost(sail, mat) {
    const k = sail ? 'sail' : 'raft';
    if (!this.ghosts[k]) { this.ghosts[k] = raftMesh(sail); this.ghosts[k].traverse((o) => { o.castShadow = false; o.receiveShadow = false; o.renderOrder = 3; }); this.game.scene.add(this.ghosts[k]); }
    this.hideGhosts();
    this.ghosts[k].traverse((o) => { if (o.isMesh) o.material = mat; });
    this.ghosts[k].visible = true;
    return this.ghosts[k];
  }
  // Where the raft would go: in front of you, its bow away from you, along one of the two grid directions.
  spot() {
    const g = this.game, c = this.carry, cam = g.camera.position, dir = g.player.lookDir();
    const flat = Math.hypot(dir.x, dir.z) || 1, hx = dir.x / flat, hz = dir.z / flat;
    const hit = g.terrain.raycast(cam, dir, 9), sea = dir.y < -0.02 ? (SEA - cam.y) / dir.y : Infinity;
    const reach = Math.min(hit ? hit.distance : Infinity, sea > 0 ? sea : Infinity, 9) * flat;
    const d = Math.max(2.9, Math.min(6.5, reach)), x = cam.x + hx * d, z = cam.z + hz * d;
    const yaw = c.axis ? (hx < 0 ? Math.PI / 2 : -Math.PI / 2) : (hz < 0 ? 0 : Math.PI);
    return { x, z, yaw, ...g.vehicles.fit(x, z, yaw, cam.y, c.v?.id) };
  }
  // Each frame. Returns true while a raft is in hand (the tools wait).
  update(dt) {
    const g = this.game, inp = g.input, c = this.carry;
    if (this.held) { // holding E keeps adding
      const t = (this.held.click ? inp.mouseDown[0] : inp.isDown('KeyE')) && !c && !g.ride && !g.dead ? this.heldTarget() : null;
      if (!t) this.held = null;
      else if ((this.held.t -= dt) <= 0) { this.held.t = 0.16; if (!this.add(t)) { this.held = null; g.hud.toast(`${t.name}: still needs ${list(this.missing(t))}`, 2.5); } }
    }
    if (!c) return false;
    if (c.v && !g.vehicles.list.has(c.v.id)) { this.cancel(false); return false; }
    if (g.dead || g.ride) { this.cancel(); return false; }
    c.cool -= dt;
    const shift = inp.isDown('ShiftLeft') || inp.isDown('ShiftRight');
    if (inp.pressed('KeyR') || inp.wheel) c.axis = 1 - c.axis;
    if (inp.pressed('Escape') || (c.v && shift && inp.pressed('KeyE') && c.cool <= 0)) { this.cancel(); if (c.v) g.hud.toast('Back where it was', 1.5); return true; }
    if (c.v && inp.pressed('KeyX')) { g.net.sendVeh({ op: 'del', id: c.v.id }); return true; } // take it apart
    // a sail can go on a raft that's already there
    const on = c.sail && !c.v && !c.item ? g.vehicles.aimed(g.camera.position, g.player.lookDir(), 7) : null;
    const fits = on && !on.rec.bp && !on.rec.sail && !on.rec.by && !on.seats.some((s) => s) ? on : null;
    const s = c.spot = this.spot(), ok = fits || !s.why;
    const m = this.ghost(c.sail, ok ? this.okMat : this.badMat);
    if (fits) { m.position.copy(fits.mesh.position); m.quaternion.copy(fits.mesh.quaternion); } else g.vehicles.pose(m, s);
    const what = c.v ? (c.v.rec.bp && !c.v.rec.up ? 'Raft blueprint' : c.sail ? 'Sail raft' : 'Raft') : `${c.sail ? 'Sail raft' : 'Raft'}${c.item ? '' : ' blueprint'}`;
    const where = fits ? 'add a sail to this raft' : s.shallow ? 'too shallow to float here: a little further out' : s.land ? 'on land (put it in the water to sail)' : 'on the water';
    g.hud.setBuildInfo(`${what}  ·  ${where}`, fits ? '' : s.why, `Left click: put it down · R turn${c.v ? ' · Shift+E: back where it was · X: take it apart' : ' · any hotbar key: cancel'}`);
    g.hud.setTargetHint(!c.v && !c.item ? `Needs ${list(RAFT_COST[c.sail ? 'sail' : 'raft'])}: add them once it's down` : '');
    if (inp.mousePressed[0] && c.cool <= 0) {
      if (!ok) { g.hud.toast(s.why, 1.5); return true; }
      const p = { p: [+s.x.toFixed(2), +s.y.toFixed(2), +s.z.toFixed(2)], yaw: +s.yaw.toFixed(3), land: s.land ? 1 : 0 };
      g.swing = 1;
      if (fits) g.net.sendVeh({ op: 'upgrade', id: fits.id });
      else if (c.v) g.net.sendVeh({ op: 'place', id: c.v.id, ...p });
      else {
        if (c.item) { if (!(g.inv[c.item] > 0)) { this.cancel(); return true; } if (!g.creative) { g.inv[c.item]--; g.invChanged = true; } }
        const id = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
        g.net.sendVeh({ op: 'add', v: { id, sail: c.sail, ...p, ...(c.item ? {} : { bp: 1 }) } });
      }
      this.cancel(false);
    }
    return true;
  }
  // A hotbar key while a raft is in hand: puts a new blueprint away, but doesn't drop a raft you're carrying.
  slotKey() {
    if (!this.carry) return false;
    if (this.carry.v) { this.game.hud.toast('Your hands are full: click to put the raft down (Shift+E: back where it was)', 2); return true; }
    this.cancel();
    return false;
  }
  // What the server says about rafts.
  onVeh(m, from) {
    const g = this.game, mine = from === g.net.id, vs = g.vehicles;
    if (m.op === 'add' && m.v) {
      vs.add(m.v);
      if (mine) { g.audio.play('build', null); g.hud.toast(m.v.bp ? 'Blueprint down: look at it and hold E to add materials' : `Raft down${m.v.land ? ': Shift+E picks it up' : ': jump on, or E to sit down and paddle'}`, 3.5); if (!m.v.bp && !m.v.land) g.quests.count('launch'); }
    } else if (m.op === 'place' && m.v) {
      vs.set({ ...m.v, by: undefined });
      if (mine) { g.audio.play(m.v.land ? 'place' : 'splash', vs.list.get(m.v.id).pos.clone()); if (!m.v.bp && !m.v.land) g.quests.count('launch'); }
    } else if (m.op === 'upgrade' && m.v) {
      vs.set(m.v);
      if (mine) g.hud.toast('Now add the sail: hold E with rope, hardwood and cloth', 3.5);
    } else if (m.op === 'carry') {
      const v = vs.list.get(m.id);
      if (v) v.rec.by = m.by || undefined;
      if (this.carry?.v && this.carry.v.id === m.id && m.by !== g.net.id) { this.cancel(false); if (m.by) g.hud.toast('Someone else has it', 1.5); }
    } else if (m.op === 'feed') this.onFeed(m, from);
    else if (m.op === 'del') {
      const v = vs.list.get(m.id);
      if (v && mine) {
        const back = m.items || {};
        for (const [k, n] of Object.entries(back)) if (ITEMS[k]) g.inv[k] += g.creative ? 0 : n;
        g.invChanged = true;
        g.hud.toast(Object.keys(back).length ? `Taken apart: ${list(back)}` : 'Blueprint put away', 2.5);
        g.audio.play('unbuild', v.pos.clone());
      }
      if (this.carry?.v?.id === m.id) this.cancel(false);
      vs.remove(m.id);
    }
  }
  // Offline we are the server: what it would have answered (null: nothing).
  offlineVeh(m) {
    const g = this.game, v = g.vehicles.list.get(m.id);
    if (m.op === 'move') return null;
    if (m.op === 'add') return { ...m, v: { id: m.v.id, type: 'raft', sail: !!m.v.sail, p: m.v.p, yaw: m.v.yaw, land: m.v.land ? 1 : 0, ...(m.v.bp ? { bp: {} } : {}) } };
    if (!v) return null;
    if (m.op === 'carry') return { op: 'carry', id: m.id, by: m.on ? g.net.id : null };
    if (m.op === 'place') return { op: 'place', v: { ...v.rec, p: m.p, yaw: m.yaw, land: m.land ? 1 : 0 } };
    if (m.op === 'upgrade') return v.rec.sail || v.rec.bp ? null : { op: 'upgrade', v: { ...v.rec, up: 1, bp: { ...RAFT_COST.raft } } };
    if (m.op === 'del') return { op: 'del', id: m.id, items: raftItems(v.rec) };
    if (m.op === 'feed') return feed(v.rec, RAFT_COST[raftKind(v.rec)], m);
    return null;
  }
  offlineFeed(op) {
    const pc = this.game.build.pieces.get(op.id);
    if (!pc || !pc.rec.bp) return { ...op, n: 0, sent: op.n };
    const r = feed(pc.rec, PIECES[pc.t].craft, op);
    if (!r.bp && pc.t === 'battery') { r.e = 0; r.c = this.game.net.now(); }
    return r;
  }
}

// What a raft is made of (so far).
export const raftItems = (rec) => ({ ...(rec.bp || RAFT_COST[rec.sail ? 'sail' : 'raft']) });
// Add to a blueprint: takes what it still needs. (The server does the same: relay/worker.js.)
function feed(rec, cost, op) {
  if (!rec.bp) return { ...op, n: 0, sent: op.n };
  const bp = { ...rec.bp }, n = Math.max(0, Math.min(op.n, (cost[op.k] || 0) - (bp[op.k] || 0)));
  if (n) bp[op.k] = (bp[op.k] || 0) + n;
  const done = Object.entries(cost).every(([k, c]) => (bp[k] || 0) >= c);
  return { op: 'feed', id: op.id, k: op.k, n, sent: op.n, bp: done ? null : bp };
}
export { BLUEPRINTS, ghostMaterial };
