// How creatures get about among buildings: solid bodies that slide along walls instead of sinking into them, and a
// path search (round the house, in through an open door, up the stairs) for when the straight way is blocked.
// Mixed into Mobs (src/mobs.js); only the host runs it.
import * as THREE from 'three';
import { PIECES, GRID, stairTop, stairUnder } from './pieces.js';

export const STEP = 0.65;        // how high a creature can step up
export const SUB = 0.1;                 // longest single move: shorter than the body, so nothing gets through a wall in one go
const CELL = 0.5;                // path grid (lined up with the building grid: a doorway's middle is on it)
const DROP = 1.4;                // how far down a path may drop
const MAX_NODES = 2600;          // give up after this many spots
const PER_TICK = 140;            // spots looked at per tick, shared by everyone searching
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const _p = new THREE.Vector3(), _d = new THREE.Vector3();

// How wide a creature is when it meets a wall (narrow enough for a doorway, except the Matriarch).
export const bodyRadius = (def) => def.body ?? Math.min(0.45, def.radius);

// The deepest overlap between an upright body (radius r, feet at y, height h) and what's built: { pc, x, z (push this
// way), depth } or null. Anything low enough to step onto doesn't count, nor does anything overhead.
// Big boulders and the like that creatures can't walk through (circles: x, z, r, y0, y1), set by the game.
export const solids = { near: null };

export function bodyContact(build, x, y, z, r, h) {
  let best = null;
  const take = (pc, dx, dz, depth) => { if (depth > 0 && (!best || depth > best.depth)) best = { pc, x: dx, z: dz, depth }; };
  for (const id of build.near(x - r, z - r, x + r, z + r)) {
    const pc = build.pieces.get(id), def = PIECES[pc.t];
    if (def.walkable || pc.rec.bp || pc.max.y <= y + STEP || pc.min.y >= y + h) continue;
    if (x < pc.min.x - r || x > pc.max.x + r || z < pc.min.z - r || z > pc.max.z + r) continue;
    if (pc.axes[1].y < 0.99) { // a roof's slope: feel for it up the body
      for (let k = y + STEP; k <= y + h; k += 0.25) if (build.pointInside(x, k, z, 0.12, [id])) { _d.set(x - pc.center.x, 0, z - pc.center.z).normalize(); take(pc, _d.x, _d.z, 0.12); break; }
      continue;
    }
    const lp = _p.set(x, y, z).applyMatrix4(pc.inv), lx = lp.x, ly = lp.y, lz = lp.z;
    for (const b of def.parts ? def.parts(pc.l) : [pc.box]) {
      const cx = Math.max(b.min.x, Math.min(b.max.x, lx)), cz = Math.max(b.min.z, Math.min(b.max.z, lz));
      let top = b.max.y, low = b.min.y;
      if (def.stairs) { top = stairTop(cx, pc.r); low = stairUnder(cx); } else if (def.tri) top = GRID * (1 - cx / pc.l);
      if (top <= ly + STEP || low >= ly + h) continue;
      let dx = lx - cx, dz = lz - cz, depth;
      const d = Math.hypot(dx, dz);
      if (d > 1e-6) { if (d >= r) continue; dx /= d; dz /= d; depth = r - d; }
      else { // the middle of the body is inside it: out through the nearest side
        const side = [lx - b.min.x, b.max.x - lx, lz - b.min.z, b.max.z - lz], k = side.indexOf(Math.min(...side));
        dx = k === 0 ? -1 : k === 1 ? 1 : 0; dz = k === 2 ? -1 : k === 3 ? 1 : 0; depth = r + side[k];
      }
      const ax = pc.axes[0], az = pc.axes[2];
      take(pc, ax.x * dx + az.x * dz, ax.z * dx + az.z * dz, depth);
    }
  }
  for (const q of build.propsNear(x, z, r + 0.1) || []) { // posts under decks
    if (q.y1 <= y + STEP || q.y0 >= y + h) continue;
    const dx = x - q.x, dz = z - q.z, d = Math.hypot(dx, dz) || 1e-6;
    take(null, dx / d, dz / d, r + 0.1 - d);
  }
  for (const q of solids.near?.(x, z, r) || []) { // boulders
    if (q.y1 <= y + STEP || q.y0 >= y + h) continue;
    const dx = x - q.x, dz = z - q.z, d = Math.hypot(dx, dz) || 1e-6;
    take(null, dx / d, dz / d, r + q.r - d);
  }
  return best;
}

export const navMethods = {
  // Push a spot out of whatever it overlaps. Returns the free spot, or null if there's no room there.
  // hit: the piece it ran into (the last one), if any.
  freeSpot(x, y, z, r, h) {
    let hit = null;
    for (let k = 0; k < 4; k++) {
      const c = bodyContact(this.build, x, y, z, r, h);
      if (!c || c.depth < 0.004) return { x, z, hit };
      hit = c.pc || hit;
      x += c.x * (c.depth + 0.002); z += c.z * (c.depth + 0.002);
    }
    const c = bodyContact(this.build, x, y, z, r, h);
    return c && c.depth > 0.03 ? { x, z, hit, stuck: true } : { x, z, hit };
  },
  // One short move of a walking creature. Returns how far it got (0 if blocked); m.hit is what it ran into.
  walkStep(m, def, yaw, s) {
    const r = bodyRadius(def), h = def.height * 0.95;
    let x = m.pos.x - Math.sin(yaw) * s, z = m.pos.z - Math.cos(yaw) * s;
    if (this.build.pieces.size || solids.near) {
      const f = this.freeSpot(x, m.pos.y, z, r, h);
      if (f.hit) m.hit = f.hit;
      if (f.stuck) return 0;
      x = f.x; z = f.z;
    }
    if (this.terrain.density(x, m.pos.y + Math.max(0.6, def.height), z) > 0) return 0; // a cliff
    const gy = this.ground(x, z, m.pos.y);
    if (gy > m.pos.y + STEP || !this.walkable(m, def, gy)) return 0;
    if (gy > m.pos.y + 0.02 && this.build.pieces.size) { const c = bodyContact(this.build, x, gy, z, r * 0.6, h); if (c && c.depth > 0.05) return 0; } // stepping up into something overhead
    const went = Math.hypot(x - m.pos.x, z - m.pos.z);
    m.pos.set(x, gy, z);
    return went;
  },
  // Every tick, moving or not: out of any wall that was built (or any door that swung) into it.
  unstick(m, def, dt) {
    if ((!this.build.pieces.size && !solids.near) || m.fly > 0 && def.bird) return;
    const r = bodyRadius(def), h = def.height * 0.95;
    const f = this.freeSpot(m.pos.x, m.pos.y, m.pos.z, r, h);
    if (!f.stuck && f.x === m.pos.x && f.z === m.pos.z) { m.jam = 0; return; }
    if (!f.stuck) {
      const gy = this.ground(f.x, f.z, m.pos.y);
      if (Math.abs(gy - m.pos.y) < 1.2) { m.pos.set(f.x, gy, f.z); m.jam = 0; return; }
    }
    m.jam = (m.jam || 0) + dt;
    if (m.jam < 0.4) return;
    for (let k = 1; k <= 48; k++) { // no room here at all: the nearest spot there is
      const a = k * 2.4, d = 0.3 + k * 0.09, x = m.pos.x + Math.cos(a) * d, z = m.pos.z + Math.sin(a) * d;
      const gy = this.ground(x, z, m.pos.y);
      if (Math.abs(gy - m.pos.y) > 2 || !this.walkable(m, def, gy) || bodyContact(this.build, x, gy, z, r, h)) continue;
      m.pos.set(x, gy, z); m.jam = 0; m.nav = null;
      return;
    }
  },
  // Can it stand at (x, z), coming from height y? The ground's height there, or null.
  standAt(m, def, x, z, y) {
    const gy = this.ground(x, z, y);
    if (gy > y + STEP || gy < y - DROP || !this.walkable(m, def, gy)) return null;
    if (this.terrain.density(x, gy + Math.max(0.6, def.height * 0.9), z) > 0) return null;
    const c = bodyContact(this.build, x, gy, z, bodyRadius(def) - 0.07, def.height * 0.95); // (a little slimmer than it is: between a deck's posts it squeezes)
    return c && c.depth > 0.01 ? null : gy;
  },
  // Is the straight way open?
  clearLine(m, def, goal) {
    const dx = goal.x - m.pos.x, dz = goal.z - m.pos.z, d = Math.hypot(dx, dz), n = Math.ceil(d / 0.35);
    if (d > 16) return false;
    let y = m.pos.y;
    for (let i = 1; i < n; i++) { y = this.standAt(m, def, m.pos.x + (dx * i) / n, m.pos.z + (dz * i) / n, y); if (y === null) return false; }
    return Math.abs(y - goal.y) < 1.6;
  },
  // Something solid between a creature and who it wants to strike? (It reaches through windows and over half walls.)
  wallBetween(m, def, p) {
    if (!this.build.pieces.size) return false;
    const o = new THREE.Vector3(m.pos.x, m.pos.y + Math.min(1.6, def.height * 0.85), m.pos.z), t = new THREE.Vector3(p.x, p.y + 1.55, p.z);
    const dir = t.sub(o), len = dir.length();
    if (len < 0.3) return false;
    const hit = this.build.raycast(o, dir.divideScalar(len), len - 0.1, true);
    return !!hit;
  },

  // ---------- the path search: A* on a 0.5 m grid, a little each tick ----------
  startSearch(m, goal) {
    const sx = Math.round(m.pos.x / CELL), sz = Math.round(m.pos.z / CELL);
    const first = { i: sx, k: sz, x: m.pos.x, z: m.pos.z, y: m.pos.y, g: 0, f: 0, from: null };
    const d = Math.hypot(goal.x - m.pos.x, goal.z - m.pos.z);
    return { goal: goal.clone(), open: [first], seen: new Map([[`${sx},${sz},${Math.round(m.pos.y)}`, first]]), done: [], cx: (goal.x + m.pos.x) / 2, cz: (goal.z + m.pos.z) / 2, R: d / 2 + 9, version: this.build.version, avoid: this.avoided(m) };
  },
  // Spots it got stuck on its way to: it plans round them for a while, or until something is built or opened.
  avoided(m) {
    const a = m.nav?.avoid;
    if (!a || a.version !== this.build.version || a.spots.size > 24) { if (m.nav) m.nav.avoid = null; return null; }
    return a.spots;
  },
  // Looks at up to n spots. Returns undefined while still looking, else { path } or { path: null, reached }.
  search(s, m, def, n) {
    const { open, seen, goal } = s;
    const less = (a, b) => a.f < b.f;
    const push = (e) => { open.push(e); let i = open.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (!less(open[i], open[p])) break; [open[i], open[p]] = [open[p], open[i]]; i = p; } };
    const pop = () => { const top = open[0], last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let b = i; if (l < open.length && less(open[l], open[b])) b = l; if (r < open.length && less(open[r], open[b])) b = r; if (b === i) break; [open[i], open[b]] = [open[b], open[i]]; i = b; } } return top; };
    while (n-- > 0) {
      if (!open.length || s.done.length >= MAX_NODES) return { path: null, reached: s.done, full: s.done.length >= MAX_NODES };
      const c = pop();
      if (c.closed) continue;
      c.closed = true; s.done.push(c);
      if (Math.hypot(c.x - goal.x, c.z - goal.z) < 0.75 && Math.abs(c.y - goal.y) < 1.5) {
        const path = [];
        for (let e = c; e.from; e = e.from) path.push(e);
        return { path: path.reverse() };
      }
      const side = {};
      for (const [di, dk] of DIRS) {
        if (di && dk && !(side[`${di},0`] && side[`0,${dk}`])) continue; // no cutting corners
        const i = c.i + di, k = c.k + dk, x = i * CELL, z = k * CELL;
        if (Math.hypot(x - s.cx, z - s.cz) > s.R) continue;
        if (s.avoid?.has(`${i},${k}`)) continue;
        const y = this.standAt(m, def, x, z, c.y);
        if (y === null) continue;
        if (!di || !dk) side[`${di},${dk}`] = true;
        const key = `${i},${k},${Math.round(y)}`, g = c.g + (di && dk ? 1.414 : 1) * CELL + Math.abs(y - c.y) * 0.5 + Math.max(0, y - c.y - 0.4) * 4, o = seen.get(key);
        if (o && (o.closed || o.g <= g)) continue;
        const e = { i, k, x, z, y, g, f: g + Math.hypot(x - goal.x, z - goal.z) + Math.abs(y - goal.y) * 0.8, from: c };
        if (o) o.closed = true; // a better way there
        seen.set(key, e); push(e);
      }
    }
    return undefined;
  },
  // Share this tick's searching out.
  runSearches() {
    let left = PER_TICK;
    for (const m of this.list.values()) {
      const n = m.nav;
      if (!n?.search) continue;
      if (left <= 0) break;
      const share = Math.min(left, 70), was = n.search.done.length, s = n.search;
      const r = this.search(s, m, this.defOf(m), share);
      left -= Math.max(10, s.done.length - was);
      if (!r) continue;
      n.search = null; n.version = s.version; n.goal = s.goal;
      if (r.path) { n.path = r.path; n.i = 0; n.noWay = false; n.cool = 0.8; n.reached = null; }
      else { n.path = null; n.noWay = true; n.reached = r.reached; n.full = r.full; n.cool = 4 + this.rand() * 3; }
    }
  },
  // Walk to a goal, finding a way round whatever is built in between. When there's no way in, prowl round it.
  // Returns whether it's getting anywhere (as step does).
  navigate(m, goal, speed, dt) {
    const def = this.defOf(m);
    if (!goal || speed <= 0 || m.inWater) return this.step(m, goal, speed, dt);
    const n = m.nav ||= { cool: 0, block: 0, look: 0, path: null, search: null, i: 0, goal: null, noWay: false, rest: 0, stall: 0 };
    n.cool -= dt; n.look -= dt;
    const moved = n.goal ? Math.hypot(goal.x - n.goal.x, goal.z - n.goal.z) + Math.abs(goal.y - n.goal.y) : 0;
    // a door opened, a wall came down, or they moved on: think again
    if (n.noWay && (n.version !== this.build.version || moved > 2.5) && n.cool < 4) { n.noWay = false; n.path = null; n.rest = 0; n.cool = Math.min(n.cool, 0.3); }
    if ((n.path || n.noWay) && n.look <= 0) {
      n.look = 0.35 + this.rand() * 0.15;
      if (this.clearLine(m, def, goal)) { n.path = null; n.noWay = false; n.rest = 0; n.block = 0; }
    }
    if (n.path) {
      if (!n.noWay && moved > 1.2 && n.cool <= 0 && !n.search) { n.search = this.startSearch(m, goal); n.cool = 0.8; } // keep walking while working out the new way
      while (n.i < n.path.length && Math.hypot(n.path[n.i].x - m.pos.x, n.path[n.i].z - m.pos.z) < 0.3) n.i++;
      if (n.i >= n.path.length) { n.path = null; n.d0 = undefined; if (n.noWay) { n.rest = 1 + this.rand() * 2; if (n.full || n.cool <= 0) { n.noWay = false; n.rest = 0; n.cool = 0; } } } // (look again from here now and then)
      else {
        // turn on the spot into sharp corners: at full speed its turning circle is wider than the corner
        const w = n.path[n.i], want = Math.atan2(-(w.x - m.pos.x), -(w.z - m.pos.z)), off = Math.atan2(Math.sin(want - m.yaw), Math.cos(want - m.yaw));
        m.yaw += Math.max(-4 * dt, Math.min(4 * dt, off));
        const ok = this.step(m, _d.set(w.x, w.y, w.z).clone(), speed * Math.max(0.12, Math.cos(off)), dt), d = Math.hypot(w.x - m.pos.x, w.z - m.pos.z);
        if (n.at !== w || d < n.near - 0.05) { n.at = w; n.near = d; n.stall = 0; } else n.stall += dt; // (shuffling from side to side isn't getting nearer)
        if (n.stall > 0.7) {
          if (!n.avoid || n.avoid.version !== this.build.version) n.avoid = { version: this.build.version, spots: new Set() };
          if (w.i !== undefined) n.avoid.spots.add(`${w.i},${w.k}`);
          n.path = null; n.stall = 0; n.cool = Math.min(n.cool, 0.2);
        }
        return ok;
      }
    }
    if (n.noWay) { // can't get in: wander round the outside, stopping to look in now and then
      if (n.rest > 0) {
        n.rest -= dt; m.moving = false;
        const want = Math.atan2(-(goal.x - m.pos.x), -(goal.z - m.pos.z)), dy = Math.atan2(Math.sin(want - m.yaw), Math.cos(want - m.yaw));
        m.yaw += Math.max(-3 * dt, Math.min(3 * dt, dy)); m.lurk = true;
        return true;
      }
      const near = n.reached.filter((c) => { const a = Math.hypot(c.x - goal.x, c.z - goal.z), b = Math.hypot(c.x - m.pos.x, c.z - m.pos.z); return a > 1.5 && a < 8 && b > 2.5 && b < 12; });
      const to = near.length ? near[Math.floor(this.rand() * near.length)] : null;
      if (to) { n.path = this.pathTo(m, to); n.i = 0; if (!n.path) n.rest = 0.5; } else n.rest = 1.5;
      return true;
    }
    const x0 = m.pos.x, z0 = m.pos.z, ok = this.step(m, goal, speed, dt);
    const d0 = Math.hypot(goal.x - x0, goal.z - z0), gain = (n.d0 ?? d0) - d0; // since the last tick, so being pushed back out of a wall counts
    n.d0 = d0;
    const under = d0 < 1.2 && Math.abs(goal.y - m.pos.y) > 1.6; // right below (or above) you: not there yet
    n.block = under || (d0 > 0.6 && gain < speed * dt * 0.3) ? n.block + dt : Math.max(0, n.block - dt * 2);
    if (n.block > 0.25 && !n.search && n.cool <= 0) { n.search = this.startSearch(m, goal); n.cool = 0.8; n.block = 0; }
    return ok;
  },
  // From where it stands to a spot the last search reached (the search started from here or close by, so both spots
  // hang on the same tree: up to where the branches meet, then down).
  pathTo(m, to) {
    let from = null, bd = 1.2;
    for (const c of m.nav.reached) { const d = Math.hypot(c.x - m.pos.x, c.z - m.pos.z) + Math.abs(c.y - m.pos.y); if (d < bd) { bd = d; from = c; } }
    if (!from) return null;
    const up = [], at = new Map();
    for (let e = from; e; e = e.from) { at.set(e, up.length); up.push(e); }
    const down = [];
    let e = to;
    while (e && !at.has(e)) { down.push(e); e = e.from; }
    if (!e) return null;
    return up.slice(0, at.get(e) + 1).concat(down.reverse());
  },
};
