// Electricity: windmills make power when the wind blows, cables carry it, batteries store it, the air compressor
// fills dive tanks with it, and electric lamps light up at dusk.
//
// Machines are building pieces (src/pieces.js, `elec`). Pieces that touch are wired together, so a network is every
// machine reachable through touching cables and machines. The wind is the same for everyone: a smooth function of
// the shared world clock. A battery stores its charge (rec.e) as of a time (rec.c); anyone can work out its charge
// now by running the network forward from then (production shared between the network's batteries, lamps drawing
// at night). Whoever draws from it (the compressor) writes the new charge back (build op 'power').
import * as THREE from 'three';
import { PIECES } from './pieces.js';
import { DAY_LENGTH, sunDirection } from './sky.js';
import { TANK_MAX } from './diving.js';

export const BATTERY_CAP = 200;   // units (must match relay/worker.js)
export const COMPRESSOR_RATE = 2; // units a second at most
export const AIR_PER_UNIT = TANK_MAX / 90; // 90 units fill a tank
export const LAMP_DRAW = 0.05;    // units a second, while lit
const CUT_IN = 0.12;              // below this the blades don't turn
const REACH = 3.2;

// The wind, 0..1, from the world clock (ms): gusty, with calm spells now and then.
export function wind(ms) {
  const T = ms / 1000;
  const w = 0.5 + 0.3 * Math.sin(T / 173 + 0.5) + 0.17 * Math.sin(T / 59 + 1.7) + 0.08 * Math.sin(T / 17 + 0.4);
  return Math.max(0, Math.min(1, w));
}
const _sd = new THREE.Vector3();
export function nightAt(ms) {
  const phase = ((ms / 1000 / DAY_LENGTH + 0.05) % 1 + 1) % 1;
  const y = -sunDirection(phase, _sd).y, t = Math.max(0, Math.min(1, (y + 0.02) / 0.27));
  return t * t * (3 - 2 * t);
}
// What one windmill makes (units a second): more the higher it stands.
export function windmillOutput(pc, ms) {
  const w = wind(ms);
  if (w < CUT_IN) return 0;
  return w * Math.max(0.8, Math.min(1.6, 1 + pc.p.y / 30));
}
const windWord = (w) => (w < CUT_IN ? 'calm' : w < 0.35 ? 'light breeze' : w < 0.65 ? 'breezy' : w < 0.85 ? 'windy' : 'blowing hard');

export class Power {
  constructor(game) {
    this.game = game;
    this.nets = [];              // [{ sources, stores, users, lights, cables }]
    this.netOf = new Map();      // piece id -> network
    this.ver = -1;
    this.rotors = new Map();     // windmill id -> rotor group
    this.bulbs = new Map();      // lamp id -> bulb mesh
    this.lights = []; // made when the first lamp lights up (every light costs every surface a little, so none until needed)
    this.fill = null;            // { id } while the compressor fills our tank
    this.drain = new Map();      // battery id -> units drawn but not yet written
    this.writeT = 0;
    this.cache = new Map();
  }
  get now() { return this.game.net.now(); }

  // ---------- networks ----------
  rebuild() {
    const b = this.game.build;
    this.nets = []; this.netOf.clear(); this.cache.clear();
    for (const pc of b.pieces.values()) {
      if (!PIECES[pc.t].elec || pc.rec.bp || this.netOf.has(pc.id)) continue; // (a blueprint isn't a machine yet)
      const net = { sources: [], stores: [], users: [], lights: [], cables: 0 }, todo = [pc];
      this.netOf.set(pc.id, net);
      while (todo.length) {
        const cur = todo.pop(), kind = PIECES[cur.t].elec;
        if (kind === 'source') net.sources.push(cur); else if (kind === 'store') net.stores.push(cur); else if (kind === 'use') net.users.push(cur); else if (kind === 'light') net.lights.push(cur); else net.cables++;
        for (const id of cur.adj) {
          const o = b.pieces.get(id);
          if (o && PIECES[o.t].elec && !o.rec.bp && !this.netOf.has(o.id)) { this.netOf.set(o.id, net); todo.push(o); }
        }
      }
      this.nets.push(net);
    }
    // visuals: a rotor on every windmill, a bulb on every lamp
    const want = new Set();
    for (const pc of b.pieces.values()) {
      if (pc.rec.bp) continue;
      if (pc.t === 'windmill') { want.add(pc.id); if (!this.rotors.has(pc.id)) this.rotors.set(pc.id, this.makeRotor(pc)); }
      if (pc.t === 'lamp') { want.add(pc.id); if (!this.bulbs.has(pc.id)) this.bulbs.set(pc.id, this.makeBulb(pc)); }
    }
    for (const map of [this.rotors, this.bulbs]) for (const [id, m] of map) if (!want.has(id)) { this.game.scene.remove(m); m.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); map.delete(id); }
  }
  production(net, ms) { let p = 0; for (const s of net.sources) p += windmillOutput(s, ms); return p; }
  lampDraw(net, ms) { return net.lights.length && nightAt(ms) > 0.5 ? net.lights.length * LAMP_DRAW : 0; }
  // A battery's charge at time ms: run its network forward from when it was last written (at most 6 hours back).
  charge(pc, ms = this.now) {
    const net = this.netOf.get(pc.id), rec = pc.rec;
    let e = rec.e || 0;
    const c = rec.c ?? ms;
    if (!net || ms <= c) return Math.max(0, Math.min(BATTERY_CAP, e - (this.drain.get(pc.id) || 0)));
    const key = `${pc.id}|${e}|${c}|${Math.floor(ms / 500)}`;
    let v = this.cache.get(key);
    if (v === undefined) {
      const n = net.stores.length, step = 10000;
      for (let t = Math.max(c, ms - 6 * 3600e3); t < ms; t += step) {
        const dt = Math.min(step, ms - t) / 1000;
        e = Math.max(0, Math.min(BATTERY_CAP, e + ((this.production(net, t) - this.lampDraw(net, t)) / n) * dt));
      }
      v = e;
      if (this.cache.size > 200) this.cache.clear();
      this.cache.set(key, v);
    }
    return Math.max(0, v - (this.drain.get(pc.id) || 0));
  }
  stored(net, ms = this.now) { let s = 0; for (const b of net.stores) s += this.charge(b, ms); return s; }
  state(net, ms = this.now) {
    const prod = this.production(net, ms), draw = this.lampDraw(net, ms), stored = this.stored(net, ms);
    return { prod, draw, stored, cap: net.stores.length * BATTERY_CAP, spare: Math.max(0, prod - draw), on: prod > draw || stored > 0.5 };
  }
  fresh() { const v = this.game.build.version; if (v !== this.ver) { this.ver = v; this.rebuild(); } }
  netFor(id) { this.fresh(); return this.netOf.get(id) || null; }

  // ---------- echoes ----------
  onBuild(op) {
    const pc = this.game.build.pieces.get(op.id);
    if (!pc || op.op !== 'power') return;
    pc.rec.e = op.e; pc.rec.c = op.c;
  }
  // Take `units` out of a network's batteries (shared out evenly, as far as each has it).
  drawFrom(net, units) {
    let left = units;
    for (let pass = 0; pass < 2 && left > 1e-6; pass++) {
      const live = net.stores.filter((b) => this.charge(b) > 1e-3);
      if (!live.length) break;
      const each = left / live.length;
      for (const b of live) { const take = Math.min(each, this.charge(b)); this.drain.set(b.id, (this.drain.get(b.id) || 0) + take); left -= take; }
    }
    return units - left;
  }
  // Write what we've drawn back to the batteries (the new charge as of now).
  flush() {
    const g = this.game, now = this.now;
    for (const [id, d] of this.drain) {
      const pc = g.build.pieces.get(id);
      if (!pc) continue;
      const e = this.charge(pc, now); // (already less what we drew)
      this.drain.delete(id);
      pc.rec.e = +e.toFixed(2); pc.rec.c = now; // straight away here; the echo says the same
      g.net.sendBuild({ op: 'power', id, e: pc.rec.e, c: now });
    }
    this.drain.clear(); this.cache.clear();
  }

  // ---------- what we're looking at ----------
  aimed() {
    const g = this.game, hit = g.build.raycast(g.camera.position, g.player.lookDir(), REACH);
    return hit && PIECES[hit.piece.t].elec && !hit.piece.rec.bp ? hit.piece : null; // (a blueprint isn't a machine yet)
  }
  hint() {
    const pc = this.aimed();
    if (!pc) return '';
    const g = this.game, net = this.netFor(pc.id), now = this.now;
    if (!net) return '';
    const st = this.state(net, now);
    const pct = (x, cap) => `${Math.round((100 * x) / cap)}%`;
    const wired = net ? [net.sources.length && `${net.sources.length} windmill${net.sources.length > 1 ? 's' : ''}`, net.stores.length && `${net.stores.length} batter${net.stores.length > 1 ? 'ies' : 'y'}`, net.users.length && 'compressor', net.lights.length && `${net.lights.length} lamp${net.lights.length > 1 ? 's' : ''}`].filter(Boolean) : [];
    if (pc.t === 'windmill') {
      const w = wind(now), out = windmillOutput(pc, now);
      return `Windmill: ${windWord(w)} (wind ${Math.round(w * 100)}%), making ${out.toFixed(1)} units/s${net.users.length + net.stores.length + net.lights.length ? `  ·  wired to ${wired.filter((x) => !x.includes('windmill')).join(', ')}` : '  ·  run cable from its terminal (the copper stud at the foot) to a machine'}`;
    }
    if (pc.t === 'battery') {
      const e = this.charge(pc, now), flow = net.stores.length ? (st.prod - st.draw) / net.stores.length : 0;
      return `Battery: ${pct(e, BATTERY_CAP)} (${Math.round(e)}/${BATTERY_CAP})${!net.sources.length ? '  ·  not wired to a windmill' : flow > 0.01 && e < BATTERY_CAP - 0.5 ? `  ·  charging +${flow.toFixed(2)}/s` : flow < -0.01 ? `  ·  running down ${flow.toFixed(2)}/s` : ''}`;
    }
    if (pc.t === 'lamp') return `Electric lamp: ${st.on ? (nightAt(now) > 0.5 ? 'on' : 'has power (comes on at dusk)') : net.sources.length ? 'no power right now (no wind, battery flat)' : 'not wired to a windmill'}`;
    if (pc.t === 'cable') return net && wired.length ? `Cable: connects ${wired.join(', ')}` : 'Cable: not connected to anything yet';
    // compressor
    const power = !net.sources.length && !net.stores.length ? 'not wired: run cable to it from a windmill' : `power ${st.spare.toFixed(1)}/s from the wind${net.stores.length ? ` + battery ${pct(st.stored, st.cap)}` : ''}`;
    if (this.fill?.id === pc.id) return `Filling your tank… ${clock(g.diving.tank)} / ${clock(TANK_MAX)}  ·  E: stop  ·  ${power}`;
    if (!g.diving.has) return `Air compressor: ${power}  ·  fills dive tanks (you have no dive set)`;
    if (!net.sources.length && !net.stores.length) return `Air compressor: ${power}`;
    return `Air compressor: ${power}  ·  E: fill your tank (${clock(g.diving.tank)} / ${clock(TANK_MAX)})`;
  }
  use() {
    const pc = this.aimed(), g = this.game;
    if (!pc || pc.t !== 'compressor') return false;
    if (this.fill) { this.stopFill(); return true; }
    if (!g.diving.has) { g.hud.toast('You need a dive set to fill (one is in the sunken tender off the Wreck Islets)', 3); return true; }
    if (g.diving.tank >= TANK_MAX - 0.5) { g.hud.toast('Your tank is full', 1.5); return true; }
    const net = this.netFor(pc.id);
    if (!net) return true;
    const st = this.state(net);
    if (st.spare < 0.05 && st.stored < 0.5) { g.hud.toast(net.sources.length ? 'No power: the wind has dropped and there is no charge in a battery' : 'No power: run cable to it from a windmill', 3); return true; }
    this.fill = { id: pc.id, added: 0 };
    g.audio.play('build', pc.p.clone());
    return true;
  }
  stopFill(why) {
    if (!this.fill) return;
    const g = this.game, added = this.fill.added;
    this.fill = null;
    this.flush();
    if (why) g.hud.toast(why, 2.5);
    if (added >= 10) g.quests?.count('fill');
    g.saveNow(true);
  }
  updateFill(dt) {
    const f = this.fill, g = this.game;
    if (!f) return;
    const pc = g.build.pieces.get(f.id);
    if (!pc || g.dead || pc.p.distanceTo(g.player.pos) > 4) { this.stopFill(pc ? 'You walked away from the compressor' : ''); return; }
    const net = this.netFor(pc.id), now = this.now, st = this.state(net, now);
    const fromWind = Math.min(COMPRESSOR_RATE, st.spare);
    const fromBatt = this.drawFrom(net, Math.min(COMPRESSOR_RATE - fromWind, st.stored) * dt);
    const units = fromWind * dt + fromBatt;
    if (units <= 1e-4) { this.stopFill('The compressor stopped: no power (no wind, battery flat)'); return; }
    g.diving.tank = Math.min(TANK_MAX, g.diving.tank + units * AIR_PER_UNIT);
    f.added += units * AIR_PER_UNIT;
    this.humT = (this.humT || 0) - dt;
    if (this.humT <= 0) { this.humT = 0.5; g.audio.play('reel', pc.p.clone()); }
    this.writeT -= dt;
    if (this.writeT <= 0) { this.writeT = 2; this.flush(); }
    if (g.diving.tank >= TANK_MAX - 0.01) this.stopFill('Tank full: 3 minutes of air');
  }

  // ---------- looks ----------
  makeRotor(pc) {
    const g = new THREE.Group(), white = new THREE.MeshLambertMaterial({ color: 0xece6dc }), hubM = new THREE.MeshLambertMaterial({ color: 0x5f8a6a });
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), hubM); g.add(hub);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.9, 0.04).translate(0, 1.05, 0), white);
      blade.rotation.z = (i / 3) * Math.PI * 2; blade.rotation.y = 0.18; g.add(blade);
    }
    g.position.copy(new THREE.Vector3(0, 5.95, -0.6).applyQuaternion(pc.q).add(pc.p));
    g.quaternion.copy(pc.q);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.game.scene.add(g);
    return g;
  }
  makeBulb(pc) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: 0x555048 }));
    m.position.copy(new THREE.Vector3(0, 2.22, 0).applyQuaternion(pc.q).add(pc.p));
    this.game.scene.add(m);
    return m;
  }

  update(dt) {
    const g = this.game;
    this.fresh();
    this.updateFill(dt);
    const now = this.now, w = wind(now);
    for (const [id, r] of this.rotors) { const pc = g.build.pieces.get(id); r.rotateZ(-dt * (w < CUT_IN ? 0 : w * 5.5) * (pc ? 1 : 0)); }
    // lamps: lit at night when their network has power; real lights on the nearest few
    const night = g.sky.state.night > 0.45, me = g.player.pos, lit = [];
    for (const [id, bulb] of this.bulbs) {
      const net = this.netOf.get(id), on = night && net && this.state(net, now).on;
      bulb.material.color.setRGB(on ? 4 : 0.35, on ? 3.6 : 0.33, on ? 2.6 : 0.3);
      if (on) lit.push(bulb);
    }
    lit.sort((a, b) => a.position.distanceToSquared(me) - b.position.distanceToSquared(me));
    if (lit.length && !this.lights.length) for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xfff0c8, 0, 22, 1.5); g.scene.add(l); this.lights.push(l); }
    this.lights.forEach((l, i) => { const b = lit[i]; l.intensity = b && b.position.distanceTo(me) < 70 ? 14 : 0; if (b) l.position.copy(b.position); });
  }
}
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
