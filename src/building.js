// Building: the placed pieces (BuildWorld) and the placement tool with its ghost preview (BuildTool).
import * as THREE from 'three';
import { PIECES, PIECE_KEYS, MATERIALS, MATERIAL_KEYS, LEN_MIN, LEN_MAX, LEN_STEP, GRID, T, stairTop, insideLocal, pieceGeometry, pieceMatrix, pieceCost, pieceCosts, supportLoss, maxHp } from './pieces.js';
import { patchPiece } from './shaders.js';
import { hashString } from './noise.js';

const CELL = 4;                 // spatial hash cell (m)
const REACH = 6;                // how far you can build
const SNAP_POINT = 0.35, SNAP_LINE = 0.28;
const SETTLE_MAX = 0.4;      // how far a floor laid on the ground likes to sink into the high side of a slope
const LEVEL = 0.5;           // floors laid on the ground put their top on a height level every LEVEL m
const LEG_MAX = 2.5, LEG_SINK = 0.15; // floors grow legs down to the ground where it's 12 cm .. LEG_MAX below them
const LEG_R = 0.1;           // a leg is a round post (the pole piece) this thick, under the floor's corner
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
const STEPS = [90, 45, 15, 5];  // turning steps in degrees (T cycles); Z/X tilt in the finer of this and 15
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);
const _qOpen = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);

// ---------------------------------------------------------------------------------------------
export class BuildWorld {
  constructor(scene) {
    this.scene = scene;
    this.pieces = new Map();   // id -> piece
    this.batches = new Map();  // "type|material" -> { mesh, ids }
    this.grid = new Map();     // "cx,cz" -> Set(id)
    this.geos = {};
    for (const t of PIECE_KEYS) { this.geos[t] = pieceGeometry(t); this.geos[t + '|solid'] = pieceGeometry(t, true); }
    this.materials = new Map(); // one material per (piece shape, material kind): wood grain, bricks or plates
    this.version = 0;
    this.terrain = null; // set by the game; used to find pieces that rest on the ground
  }

  // ----- adding / removing -----
  // defer: skip the support update (used while loading a saved world; call recomputeAll() afterwards).
  add(rec, defer = false) {
    if (this.pieces.has(rec.id) || !PIECES[rec.t]) return null;
    const pc = {
      id: rec.id, t: rec.t, m: MATERIALS[rec.m] ? rec.m : 'wood', l: rec.l, a: rec.a || [],
      p: new THREE.Vector3().fromArray(rec.p), q: new THREE.Quaternion().fromArray(rec.q).normalize(),
      rec, o: !!rec.o,
    };
    pc.maxH = maxHp(pc.t, pc.m);
    pc.h = typeof rec.h === 'number' ? Math.min(rec.h, pc.maxH) : pc.maxH;
    if (pc.o) pc.q.multiply(_qOpen); // an open door is swung 90 degrees on its hinge
    pc.box = PIECES[pc.t].box(pc.l);
    pc.world = new THREE.Matrix4().compose(pc.p, pc.q, _one);
    pc.inv = pc.world.clone().invert();
    pc.qInv = pc.q.clone().invert();
    // world AABB
    const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < 8; i++) {
      _v.set(i & 1 ? pc.box.max.x : pc.box.min.x, i & 2 ? pc.box.max.y : pc.box.min.y, i & 4 ? pc.box.max.z : pc.box.min.z).applyMatrix4(pc.world);
      min.min(_v); max.max(_v);
    }
    pc.min = min; pc.max = max;
    pc.cells = [];
    for (let cx = Math.floor(min.x / CELL); cx <= Math.floor(max.x / CELL); cx++)
      for (let cz = Math.floor(min.z / CELL); cz <= Math.floor(max.z / CELL); cz++) {
        const k = `${cx},${cz}`;
        if (!this.grid.has(k)) this.grid.set(k, new Set());
        this.grid.get(k).add(pc.id); pc.cells.push(k);
      }
    this.setObb(pc);
    pc.adj = new Set(); pc.support = -Infinity;
    for (const id of this.near(min.x - 0.2, min.z - 0.2, max.x + 0.2, max.z + 0.2)) {
      const o = this.pieces.get(id);
      if (o && this.touching(pc, o)) { pc.adj.add(o.id); o.adj.add(pc.id); }
    }
    pc.grounded = this.isGrounded(pc);
    this.pieces.set(pc.id, pc);
    this.batchAdd(pc);
    this.version++;
    if (!defer) this.recompute([pc]);
    return pc;
  }
  // Returns the removed piece; pc.affected lists the pieces whose support was recalculated.
  remove(id) {
    const pc = this.pieces.get(id);
    if (!pc) return null;
    for (const k of pc.cells) { const s = this.grid.get(k); s?.delete(id); if (s && !s.size) this.grid.delete(k); }
    this.batchRemove(pc);
    this.pieces.delete(id);
    const nbs = [];
    for (const nid of pc.adj) { const o = this.pieces.get(nid); if (o) { o.adj.delete(id); nbs.push(o); } }
    pc.affected = this.recompute(nbs);
    this.version++;
    return pc;
  }

  // ----- structural support -----
  // Oriented box of a piece: centre, half sizes and world axes.
  setObb(pc) {
    const b = pc.box;
    pc.center = b.min.clone().add(b.max).multiplyScalar(0.5).applyMatrix4(pc.world);
    pc.half = [(b.max.x - b.min.x) / 2, (b.max.y - b.min.y) / 2, (b.max.z - b.min.z) / 2];
    pc.axes = [new THREE.Vector3(1, 0, 0).applyQuaternion(pc.q), new THREE.Vector3(0, 1, 0).applyQuaternion(pc.q), new THREE.Vector3(0, 0, 1).applyQuaternion(pc.q)];
    pc.loss = supportLoss(pc.t, pc.m, pc.q);
  }
  // Do two pieces touch (oriented boxes overlap within a few cm)? Separating-axis test.
  touching(a, b, margin = 0.05) {
    if (a.min.x > b.max.x + margin || b.min.x > a.max.x + margin || a.min.y > b.max.y + margin || b.min.y > a.max.y + margin || a.min.z > b.max.z + margin || b.min.z > a.max.z + margin) return false;
    const d = new THREE.Vector3().subVectors(b.center, a.center), L = new THREE.Vector3();
    const test = (ax) => {
      const len = ax.length();
      if (len < 1e-6) return true;
      L.copy(ax).divideScalar(len);
      let ra = 0, rb = 0;
      for (let i = 0; i < 3; i++) { ra += a.half[i] * Math.abs(a.axes[i].dot(L)); rb += b.half[i] * Math.abs(b.axes[i].dot(L)); }
      return Math.abs(d.dot(L)) <= ra + rb + margin;
    };
    for (let i = 0; i < 3; i++) { if (!test(a.axes[i]) || !test(b.axes[i])) return false; }
    const c = new THREE.Vector3();
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (!test(c.crossVectors(a.axes[i], b.axes[j]))) return false;
    return true;
  }
  // Does the piece rest on (or in) the ground? Corners and face centres within 12 cm of the terrain count.
  isGrounded(pc) {
    const t = this.terrain;
    if (!t) return true;
    const b = pc.box, p = new THREE.Vector3();
    const xs = [b.min.x, (b.min.x + b.max.x) / 2, b.max.x], ys = [b.min.y, (b.min.y + b.max.y) / 2, b.max.y], zs = [b.min.z, (b.min.z + b.max.z) / 2, b.max.z];
    for (const x of xs) for (const y of ys) for (const z of zs) {
      if (PIECES[pc.t].tri && x / pc.l + y / GRID > 1.001) continue;
      if (PIECES[pc.t].stairs && y > stairTop(x) + 0.001) continue;
      p.set(x, y, z).applyMatrix4(pc.world);
      if (t.density(p.x, p.y, p.z) > -0.12) return true;
    }
    return false;
  }
  // Recalculate support for the connected structures containing `seeds`. Support is 1 on the ground and drops
  // by each piece's loss along the strongest path; at 0 or below a piece can't hold up. Returns the pieces visited.
  recompute(seeds) {
    const comp = [], seen = new Set();
    const stack = seeds.filter((s) => this.pieces.has(s.id)).map((s) => s.id);
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      const pc = this.pieces.get(id);
      comp.push(pc);
      for (const n of pc.adj) if (!seen.has(n)) stack.push(n);
    }
    // best-first (Dijkstra-style, maximising support)
    const heap = [];
    const push = (pc) => { heap.push(pc); let i = heap.length - 1; while (i > 0) { const pi = (i - 1) >> 1; if (heap[pi].support >= heap[i].support) break; [heap[pi], heap[i]] = [heap[i], heap[pi]]; i = pi; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l].support > heap[m].support) m = l; if (r < heap.length && heap[r].support > heap[m].support) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    for (const pc of comp) { pc.support = pc.grounded ? 1 : -Infinity; if (pc.grounded) push(pc); }
    const done = new Set();
    while (heap.length) {
      const pc = pop();
      if (done.has(pc.id)) continue;
      done.add(pc.id);
      for (const nid of pc.adj) {
        const o = this.pieces.get(nid);
        if (!o || done.has(nid)) continue;
        const s = pc.support - o.loss;
        if (s > o.support + 1e-9) { o.support = s; push(o); }
      }
    }
    return comp;
  }
  recomputeAll() {
    const seen = new Set();
    for (const pc of this.pieces.values()) {
      if (seen.has(pc.id)) continue;
      for (const c of this.recompute([pc])) seen.add(c.id);
    }
  }
  // Re-check ground contact for pieces near changed terrain samples; returns the pieces recalculated.
  regroundNear(samples) {
    const changed = [];
    for (let i = 0; i < samples.length; i += 4) {
      const x = samples[i], y = samples[i + 1], z = samples[i + 2];
      for (const id of this.near(x - 1.5, z - 1.5, x + 1.5, z + 1.5)) {
        const pc = this.pieces.get(id);
        if (pc.min.y > y + 1.5 || pc.max.y < y - 1.5) continue;
        const g = this.isGrounded(pc);
        if (g !== pc.grounded) { pc.grounded = g; changed.push(pc); }
      }
    }
    return changed.length ? this.recompute(changed) : [];
  }
  // Support a new piece would get at this spot.
  previewSupport(t, m, l, pos, q, onLegs = false) {
    const pc = { t, m, l, p: pos, q, box: PIECES[t].box(l) };
    pc.world = new THREE.Matrix4().compose(pos, q, _one);
    const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < 8; i++) {
      _v.set(i & 1 ? pc.box.max.x : pc.box.min.x, i & 2 ? pc.box.max.y : pc.box.min.y, i & 4 ? pc.box.max.z : pc.box.min.z).applyMatrix4(pc.world);
      min.min(_v); max.max(_v);
    }
    pc.min = min; pc.max = max;
    this.setObb(pc);
    if (this.isGrounded(pc)) return 1;
    let best = onLegs ? 1 : -Infinity; // its own legs stand on the ground
    for (const id of this.near(min.x - 0.2, min.z - 0.2, max.x + 0.2, max.z + 0.2)) {
      const o = this.pieces.get(id);
      if (o.support > best && this.touching(pc, o)) best = o.support;
    }
    return best - pc.loss;
  }

  batch(t, m) {
    const key = `${t}|${m}`;
    let b = this.batches.get(key);
    if (!b) { b = { mesh: null, ids: [], t, m }; this.batches.set(key, b); this.grow(b, 64); }
    return b;
  }
  pieceMaterial(t, m) {
    const axis = t === 'pole' ? 'y' : 'x', boards = ['floor', 'wall', 'triangle', 'door'].includes(t);
    const kind = PIECES[t].elec ? 'plain' : m === 'stone' || m === 'metal' || m === 'drift' ? m : 'wood'; // machines are painted, no plates
    const key = `${axis}|${boards}|${kind}`;
    if (!this.materials.has(key)) this.materials.set(key, kind === 'plain' ? new THREE.MeshLambertMaterial({ vertexColors: true }) : patchPiece(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { axis, boards, kind }));
    return this.materials.get(key);
  }
  grow(b, cap) {
    const mesh = new THREE.InstancedMesh(this.geos[b.m === 'stone' || b.m === 'metal' ? b.t + '|solid' : b.t], this.pieceMaterial(b.t, b.m), cap);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    if (b.mesh) {
      mesh.instanceMatrix.array.set(b.mesh.instanceMatrix.array.subarray(0, b.ids.length * 16));
      mesh.instanceColor.array.set(b.mesh.instanceColor.array.subarray(0, b.ids.length * 3));
      this.scene.remove(b.mesh); b.mesh.dispose();
    }
    mesh.count = b.ids.length;
    b.mesh = mesh;
    this.scene.add(mesh);
  }
  batchAdd(pc) {
    const b = this.batch(pc.t, pc.m);
    if (b.ids.length >= b.mesh.instanceMatrix.count) this.grow(b, b.mesh.instanceMatrix.count * 2);
    const slot = b.ids.length;
    b.ids.push(pc.id); pc.slot = slot;
    b.mesh.setMatrixAt(slot, pieceMatrix(pc.t, pc.l, pc.p, pc.q, _m));
    this.tint(pc, b, slot);
    b.mesh.count = b.ids.length;
    b.mesh.instanceMatrix.needsUpdate = true; b.mesh.instanceColor.needsUpdate = true;
  }
  // Colour: the material, a little variation, darker when damaged.
  tint(pc, b = this.batches.get(`${pc.t}|${pc.m}`), slot = pc.slot) {
    const base = MATERIALS[pc.m].color, k = (0.9 + (hashString(pc.id) % 100) / 500) * (0.45 + 0.55 * Math.max(0, pc.h / pc.maxH));
    b.mesh.setColorAt(slot, new THREE.Color().setRGB(base[0] * k, base[1] * k, base[2] * k, THREE.SRGBColorSpace));
    b.mesh.instanceColor.needsUpdate = true;
  }
  setHp(id, h) {
    const pc = this.pieces.get(id);
    if (!pc) return null;
    pc.h = Math.max(0, Math.min(pc.maxH, h)); pc.rec.h = pc.h;
    this.tint(pc);
    return pc;
  }
  // Open or close a door: rebuilt in place (same id, same health).
  setOpen(id, open) {
    const pc = this.pieces.get(id);
    if (!pc || pc.o === !!open) return pc;
    const rec = { ...pc.rec, o: open ? 1 : 0, h: pc.h };
    this.remove(id);
    return this.add(rec);
  }
  // The piece whose solid shape contains a point (doors that stand open don't count as blocking).
  // Is a point inside (or just around) a piece's box? pad: extra room in the piece's own x/z and y.
  nearBox(pc, point, padXZ, padY) {
    const l = _v2.copy(point).applyMatrix4(pc.inv), b = pc.box;
    return l.x > b.min.x - padXZ && l.x < b.max.x + padXZ && l.z > b.min.z - padXZ && l.z < b.max.z + padXZ && l.y > b.min.y - padY && l.y < b.max.y + padY;
  }
  pieceAt(x, y, z) {
    for (const id of this.near(x, z, x, z)) {
      const pc = this.pieces.get(id);
      if (x < pc.min.x || x > pc.max.x || y < pc.min.y || y > pc.max.y || z < pc.min.z || z > pc.max.z) continue;
      if (insideLocal(pc.t, pc.l, _v2.set(x, y, z).applyMatrix4(pc.inv))) return pc;
    }
    return null;
  }
  batchRemove(pc) {
    const b = this.batches.get(`${pc.t}|${pc.m}`);
    if (!b) return;
    const last = b.ids.length - 1, slot = pc.slot;
    if (slot !== last) { // move the last instance into the freed slot
      const movedId = b.ids[last];
      b.mesh.instanceMatrix.array.copyWithin(slot * 16, last * 16, last * 16 + 16);
      b.mesh.instanceColor.array.copyWithin(slot * 3, last * 3, last * 3 + 3);
      b.ids[slot] = movedId; this.pieces.get(movedId).slot = slot;
    }
    b.ids.pop();
    b.mesh.count = b.ids.length;
    b.mesh.instanceMatrix.needsUpdate = true; b.mesh.instanceColor.needsUpdate = true;
  }

  // ----- queries -----
  near(x0, z0, x1, z1, out = new Set()) {
    for (let cx = Math.floor(Math.min(x0, x1) / CELL); cx <= Math.floor(Math.max(x0, x1) / CELL); cx++)
      for (let cz = Math.floor(Math.min(z0, z1) / CELL); cz <= Math.floor(Math.max(z0, z1) / CELL); cz++) {
        const s = this.grid.get(`${cx},${cz}`);
        if (s) for (const id of s) out.add(id);
      }
    return out;
  }
  // Pieces whose cells lie along a ray (for aiming and snapping).
  alongRay(origin, dir, far) {
    const out = new Set();
    for (let t = 0; t <= far + CELL; t += CELL / 2) {
      const x = origin.x + dir.x * Math.min(t, far), z = origin.z + dir.z * Math.min(t, far);
      this.near(x - 1, z - 1, x + 1, z + 1, out);
    }
    return out;
  }
  features(pc) {
    if (!pc.feat) {
      const f = PIECES[pc.t].features(pc.l);
      pc.feat = {
        points: f.points.map((p) => { const w = p.clone().applyMatrix4(pc.world); w.interior = !!p.interior; return w; }),
        lines: f.lines.map((ln) => { const w = [ln[0].clone().applyMatrix4(pc.world), ln[1].clone().applyMatrix4(pc.world)]; w.interior = !!ln.interior; return w; }),
      };
    }
    return pc.feat;
  }
  // Ray against one piece's box (slab test in local space). Returns { t, normal(local) } or null.
  rayPiece(pc, origin, dir, far) {
    const o = _v.copy(origin).applyMatrix4(pc.inv), d = _v2.copy(dir).applyQuaternion(pc.qInv);
    let tmin = 0, tmax = far, axis = -1, sign = 0;
    for (let a = 0; a < 3; a++) {
      const oa = o.getComponent(a), da = d.getComponent(a), lo = pc.box.min.getComponent(a), hi = pc.box.max.getComponent(a);
      if (Math.abs(da) < 1e-9) { if (oa < lo || oa > hi) return null; continue; }
      let t1 = (lo - oa) / da, t2 = (hi - oa) / da, s = -1;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = a; sign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
    if (PIECES[pc.t].stairs) { // the steps: walk the ray through the box until it's under the step profile (it may start inside the box)
      if (o.y <= stairTop(o.x) + 1e-4 && axis < 0) return null; // started inside the solid steps
      for (let t = tmin; t <= tmax + 1e-6; t += 0.02) {
        const hx = o.x + d.x * t, hy = o.y + d.y * t;
        if (hy <= stairTop(hx) + 1e-4) {
          const n = new THREE.Vector3();
          if (t === tmin && axis >= 0) n.setComponent(axis, sign); else n.set(0, 1, 0);
          // a ray going down lands on the step's top exactly
          if (d.y < -0.5) { const top = stairTop(hx), tt = (o.y - top) / -d.y; if (tt >= 0) return { t: tt, normal: n.set(0, 1, 0) }; }
          return { t, normal: n };
        }
      }
      return null;
    }
    if (axis < 0) return null; // started inside
    if (PIECES[pc.t].tri) { const hx = o.x + d.x * tmin, hy = o.y + d.y * tmin; if (hx / pc.l + hy / GRID > 1.001) return null; }
    const n = new THREE.Vector3(); n.setComponent(axis, sign);
    return { t: tmin, normal: n };
  }
  raycast(origin, dir, far) {
    let best = null;
    for (const id of this.alongRay(origin, dir, far)) {
      const pc = this.pieces.get(id), h = this.rayPiece(pc, origin, dir, far);
      if (h && (!best || h.t < best.distance)) best = { piece: pc, distance: h.t, normalLocal: h.normal };
    }
    if (!best) return null;
    best.point = origin.clone().addScaledVector(dir, best.distance);
    best.normal = best.normalLocal.clone().applyQuaternion(best.piece.q);
    return best;
  }
  // noStairs: ignore stairs (the player's knee-height checks: you step up stairs, you don't bump into them)
  pointInside(x, y, z, margin = 0, ids, noStairs = false) {
    _v.set(x, y, z);
    for (const id of ids || this.near(x, z, x, z)) {
      const pc = this.pieces.get(id);
      if (noStairs && pc.t === 'stairs') continue;
      if (x < pc.min.x - margin || x > pc.max.x + margin || y < pc.min.y - margin || y > pc.max.y + margin || z < pc.min.z - margin || z > pc.max.z + margin) continue;
      if (insideLocal(pc.t, pc.l, _v2.set(x, y, z).applyMatrix4(pc.inv), margin)) return true;
    }
    return false;
  }
  // Highest piece surface under (x, z) between fromY and fromY - maxDown, sampled at the centre and around the feet.
  groundAt(x, fromY, z, maxDown, radius) {
    const ids = this.near(x - radius, z - radius, x + radius, z + radius);
    if (!ids.size) return -Infinity;
    let best = -Infinity;
    const down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
    for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      o.set(x + ox * radius, fromY, z + oz * radius);
      for (const id of ids) {
        const pc = this.pieces.get(id);
        if (o.x < pc.min.x || o.x > pc.max.x || o.z < pc.min.z || o.z > pc.max.z || pc.min.y > fromY || pc.max.y < fromY - maxDown) continue;
        const h = this.rayPiece(pc, o, down, maxDown);
        if (h) best = Math.max(best, fromY - h.t);
      }
    }
    return best;
  }
  dispose() { for (const b of this.batches.values()) { this.scene.remove(b.mesh); b.mesh.dispose(); } }
}

// ---------------------------------------------------------------------------------------------
// Distance from a point to a ray segment [0, far]; returns { d, t }.
function pointRay(p, o, dir, far) {
  const t = Math.max(0, Math.min(far, _v.copy(p).sub(o).dot(dir)));
  return { d: _v2.copy(o).addScaledVector(dir, t).distanceTo(p), t };
}
// Closest points between segment a-b and ray o + t*dir (t in [0, far]); returns { d, s (0..1 on segment) }.
function segRay(a, b, o, dir, far) {
  const u = new THREE.Vector3().subVectors(b, a), w = new THREE.Vector3().subVectors(a, o);
  const A = u.dot(u), B = u.dot(dir), C = 1, D = u.dot(w), E = dir.dot(w);
  const den = A * C - B * B;
  let s = den > 1e-9 ? (B * E - C * D) / den : 0;
  s = Math.max(0, Math.min(1, s));
  let t = (B * s + E) / C;
  t = Math.max(0, Math.min(far, t));
  // re-solve s for the clamped t
  s = A > 1e-9 ? Math.max(0, Math.min(1, (t * B - D) / A)) : 0;
  const pa = a.clone().addScaledVector(u, s), pr = o.clone().addScaledVector(dir, t);
  return { d: pa.distanceTo(pr), s, len: Math.sqrt(A) };
}

const TOOL_KEY = 'island-build-tool-v2'; // v2: 3 m grid, new rotation keys

export class BuildTool {
  constructor(scene, world) {
    this.scene = scene; this.world = world;
    this.type = 'plank'; this.material = 'wood';
    this.len = {}; this.anchor = {};
    for (const t of PIECE_KEYS) { this.len[t] = PIECES[t].len; this.anchor[t] = 0; }
    this.yaw = 0; this.tilt = 0; this.twist = 0; this.stepIdx = 0;
    // The last angle, length and joint point used for each kind of piece, so the next one comes up the same way
    // (kept between visits in this browser).
    this.last = {};
    try {
      const saved = JSON.parse(localStorage.getItem(TOOL_KEY) || '{}');
      for (const t of PIECE_KEYS) {
        const r = saved.pieces?.[t];
        if (!r || ![r.yaw, r.tilt, r.twist].every(Number.isFinite)) continue;
        this.last[t] = { yaw: r.yaw, tilt: r.tilt, twist: r.twist };
        if (Number.isFinite(r.len)) this.len[t] = Math.max(LEN_MIN, Math.min(LEN_MAX, r.len));
        if (Number.isInteger(r.anchor) && r.anchor >= 0) this.anchor[t] = r.anchor;
      }
      if (MATERIALS[saved.material]) this.material = saved.material;
      if (Number.isInteger(saved.step) && saved.step >= 0 && saved.step < STEPS.length) this.stepIdx = saved.step;
    } catch { /* no storage: start fresh */ }
    this.active = false;
    this.ghosts = {};
    this.okMat = new THREE.MeshBasicMaterial({ color: 0x5dff8a, transparent: true, opacity: 0.38, depthWrite: false });
    this.weakMat = new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.4, depthWrite: false });
    this.badMat = new THREE.MeshBasicMaterial({ color: 0xff5040, transparent: true, opacity: 0.38, depthWrite: false });
    for (const t of PIECE_KEYS) {
      const g = new THREE.Mesh(world.geos[t], this.okMat);
      g.matrixAutoUpdate = false; g.visible = false; g.renderOrder = 3;
      scene.add(g); this.ghosts[t] = g;
    }
    this.marker = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe14a, depthTest: false, transparent: true }));
    this.marker.renderOrder = 4; this.marker.visible = false; scene.add(this.marker);
    this.removeBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.7, depthTest: false }));
    this.removeBox.matrixAutoUpdate = false; this.removeBox.visible = false; this.removeBox.renderOrder = 4; scene.add(this.removeBox);
    this.legGhosts = [];
    this.plan = null; this.cooldown = 0;
  }
  get step() { return STEPS[this.stepIdx]; }
  orientation(out = new THREE.Quaternion()) {
    const r = THREE.MathUtils.DEG2RAD;
    return out.setFromEuler(new THREE.Euler(this.twist * r, this.yaw * r, this.tilt * r, 'YZX'));
  }
  setActive(v, type) {
    this.active = v;
    if (type) this.type = type;
    if (!v) { for (const g of [...Object.values(this.ghosts), ...this.legGhosts]) g.visible = false; this.marker.visible = false; this.removeBox.visible = false; this.plan = null; }
  }
  resetRotation(camYaw) {
    const deg = THREE.MathUtils.RAD2DEG * camYaw;
    this.yaw = Math.round(deg / 15) * 15; this.tilt = 0; this.twist = 0;
  }
  // Picking up a kind of piece: the angle it was last used at, or facing you the first time.
  restoreRotation(t, camYaw) {
    const r = this.last[t];
    if (r) { this.yaw = r.yaw; this.tilt = r.tilt; this.twist = r.twist; } else this.resetRotation(camYaw);
  }
  remember(t = this.type) {
    const prev = this.last[t];
    if (prev && prev.yaw === this.yaw && prev.tilt === this.tilt && prev.twist === this.twist && this.savedLen?.[t] === this.len[t] && this.savedAnchor?.[t] === this.anchor[t] && this.savedMat === this.material && this.savedStep === this.stepIdx) return;
    this.last[t] = { yaw: this.yaw, tilt: this.tilt, twist: this.twist };
    (this.savedLen ||= {})[t] = this.len[t]; (this.savedAnchor ||= {})[t] = this.anchor[t]; this.savedMat = this.material; this.savedStep = this.stepIdx;
    try { // only on key presses and placements, so writing straight away is fine
      const pieces = {};
      for (const [k, r] of Object.entries(this.last)) pieces[k] = { ...r, len: this.len[k], anchor: this.anchor[k] };
      localStorage.setItem(TOOL_KEY, JSON.stringify({ pieces, material: this.material, step: this.stepIdx }));
    } catch { /* storage full or blocked */ }
  }

  // Handle rotation / length / anchor keys; returns true if something changed.
  handleKeys(inp, camYaw) {
    const s = this.step;
    if (inp.wheel) {
      if (inp.isDown('ShiftLeft') || inp.isDown('ShiftRight')) {
        this.len[this.type] = Math.max(LEN_MIN, Math.min(LEN_MAX, this.len[this.type] - inp.wheel * LEN_STEP));
      } else this.yaw = ((this.yaw + inp.wheel * s) % 360 + 360) % 360;
    }
    // Q: flip it onto its side (a quarter roll around its own length). E: stand it up / lay it down. Z/X: tilt a little.
    const fine = s >= 90 ? 15 : s;
    if (inp.pressed('KeyQ')) this.twist += 90;
    if (inp.pressed('KeyE')) this.tilt = Math.abs(this.tilt) < 45 ? this.tilt + 90 : this.tilt - Math.sign(this.tilt) * 90;
    if (inp.pressed('KeyZ')) this.tilt += fine;
    if (inp.pressed('KeyX')) this.tilt -= fine;
    if (inp.pressed('KeyT')) this.stepIdx = (this.stepIdx + 1) % STEPS.length;
    if (inp.pressed('KeyR')) this.resetRotation(camYaw);
    if (inp.pressed('KeyG')) this.anchor[this.type] = (this.anchor[this.type] + 1) % PIECES[this.type].anchors(1).length;
    if (inp.pressed('KeyV')) this.material = MATERIAL_KEYS[(MATERIAL_KEYS.indexOf(this.material) + 1) % MATERIAL_KEYS.length];
    this.tilt = ((this.tilt + 180) % 360 + 360) % 360 - 180;
    this.twist = ((this.twist + 180) % 360 + 360) % 360 - 180;
    if (inp.wheel || ['KeyQ', 'KeyE', 'KeyZ', 'KeyX', 'KeyT', 'KeyR', 'KeyG', 'KeyV'].some((k) => inp.pressed(k))) this.remember();
  }

  // Copy type, length, material and rotation from a placed piece (middle click).
  copyFrom(pc) {
    if (PIECES[pc.t].fixed) return;
    if (pc.t === 'pole') { this.type = 'beam'; this.len.beam = pc.l; this.material = pc.m; this.yaw = 0; this.tilt = 90; this.twist = 0; this.remember(); return; } // old poles copy as an upright beam
    this.type = pc.t; this.len[pc.t] = pc.l; this.material = pc.m;
    const e = new THREE.Euler().setFromQuaternion(pc.q, 'YZX'), d = THREE.MathUtils.RAD2DEG;
    this.yaw = +(e.y * d).toFixed(2); this.tilt = +(e.z * d).toFixed(2); this.twist = +(e.x * d).toFixed(2);
    this.remember();
  }

  // Work out where the piece would go for the current aim. Returns the plan (also kept in this.plan).
  aim(origin, dir, terrain, bodyCheck, inv) {
    const w = this.world, t = this.type, l = this.len[t], def = PIECES[t];
    const hitP = w.raycast(origin, dir, REACH);
    const hitT = terrain.raycast(origin, dir, REACH);
    const hit = hitP && (!hitT || hitP.distance <= hitT.distance) ? hitP : hitT;
    const far = hit ? hit.distance + 0.3 : REACH;

    // nearest snap feature along the ray
    let best = null;
    for (const id of w.alongRay(origin, dir, far)) {
      const pc = w.pieces.get(id), f = w.features(pc);
      for (const p of f.points) {
        const r = pointRay(p, origin, dir, far);
        if (r.d < SNAP_POINT && (!best || r.d < best.score)) best = { score: r.d, pos: p.clone(), piece: pc, kind: 'point', interior: p.interior };
      }
      for (const ln of f.lines) {
        const [a, b] = ln;
        const r = segRay(a, b, origin, dir, far);
        const score = r.d + 0.1; // points win over lines
        if (r.d < SNAP_LINE && (!best || score < best.score)) {
          const along = Math.round((r.s * r.len) / 0.25) * 0.25, s = r.len > 0 ? Math.min(1, along / r.len) : 0;
          best = { score, pos: a.clone().lerp(b, s), piece: pc, kind: 'line', interior: ln.interior };
        }
      }
    }
    const q = this.orientation();
    let target, attach, snapped = false, floating = false;
    if (best) {
      target = best.pos; attach = [best.piece.id]; snapped = true;
      // Snapped to the middle of the panel we're aiming at: lie on its surface, not inside it.
      if (best.interior && def.rest > 0 && hit === hitP && hitP.piece === best.piece) {
        const nl = hitP.normalLocal, ax = Math.abs(nl.x) > 0.5 ? 'x' : Math.abs(nl.y) > 0.5 ? 'y' : 'z';
        const b = best.piece.box;
        target.addScaledVector(hitP.normal, (b.max[ax] - b.min[ax]) / 2 + def.rest);
      }
    }
    else if (hit) {
      const n = hit.piece ? hit.normal : new THREE.Vector3(0, 1, 0);
      target = hit.point.clone().addScaledVector(n, def.rest);
      attach = hit.piece ? [hit.piece.id] : ['t'];
    } else { target = origin.clone().addScaledVector(dir, 3.5); attach = []; floating = true; }

    const anchors = def.anchors(l), anc = anchors[this.anchor[t] % anchors.length];
    const pos = target.clone().sub(anc.p.clone().applyQuaternion(q));
    // A flat floor, plank or beam put straight on the ground sits low on it (bumps poke through) with its top on a
    // height level, so floors laid near each other line up. A floor then grows legs wherever the ground falls away.
    let level = null, legs = [];
    if (!floating && (t === 'floor' || t === 'plank' || t === 'beam')) {
      if (!snapped && attach[0] === 't') level = this.levelOnGround(t, l, pos, q, terrain);
      if (t === 'floor') legs = this.legsFor(l, pos, q, terrain);
    }
    // validity
    const costs = pieceCosts(t, l, this.material).map((c) => ({ ...c }));
    for (const lg of legs) for (const c of pieceCosts('pole', lg.l, this.material)) { const o = costs.find((x) => x.res === c.res); if (o) o.n += c.n; else costs.push({ ...c }); }
    const missing = inv ? costs.find((c) => (inv[c.res] || 0) < c.n) : null;
    const support = floating ? -1 : w.previewSupport(t, this.material, l, pos, q, legs.length > 0);
    let why = '';
    if (floating) why = 'Needs something to attach to';
    else if (target.distanceTo(origin) > REACH + 0.5) why = 'Too far';
    else if (this.placeCheck && this.placeCheck(t, pos)) why = this.placeCheck(t, pos);
    else if (bodyCheck && this.overlapsBody(t, l, pos, q, bodyCheck)) why = 'You are in the way';
    else if (this.duplicate(t, l, pos, q)) why = 'Already built';
    else if (support <= 0) why = 'Not enough support: add a post (a standing beam) or a wall underneath';
    else if (missing) why = def.craft ? `Needs ${costs.map((c) => `${c.n} ${c.res}`).join(' + ')}` : `Needs ${missing.n} ${MATERIALS[this.material].name.toLowerCase()}${legs.length ? ` (${legs.length > 1 ? `${legs.length} legs` : 'a leg'} included)` : ''} (you have ${inv[missing.res] || 0}). V changes the wood.`;
    // The piece we're looking at (for remove / repair / copy). A floor on bumpy ground has the ground poking up
    // through it in places; when the ground we hit is right at that piece, it still counts as aiming at the piece.
    const pieceAimed = hitP && (!hitT || hitP.distance <= hitT.distance + 0.05 || (hitP.distance - hitT.distance < 1.5 && w.nearBox(hitP.piece, hitT.point, 0.25, 0.8)));
    this.plan = { t, l, m: this.material, pos, q, attach, snapped, level, legs, valid: !why, why, target, anchor: anc.name, costs, support, hitPiece: pieceAimed ? hitP.piece : null };
    return this.plan;
  }
  // Put a flat piece lying on the ground at a height level: low enough that no gap shows on gentle ground (it sinks
  // up to LEVEL into bumps), touching the highest ground under its corners, edges or centre (so it counts as on the
  // ground). Returns the level of its top, or null when it isn't lying flat.
  levelOnGround(t, l, pos, q, terrain) {
    if (_v.set(0, 1, 0).applyQuaternion(q).y < 0.99) return null;
    const b = PIECES[t].box(l), p = new THREE.Vector3(), thick = b.max.y - b.min.y;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      p.set(b.min.x + ((b.max.x - b.min.x) * i) / 4, b.min.y, b.min.z + ((b.max.z - b.min.z) * j) / 4).applyQuaternion(q).add(pos);
      const gy = terrain.groundAt(p.x, p.y + 4, p.z, 12);
      if (gy == null) continue;
      lo = Math.min(lo, gy);
      if (i % 2 === 0 && j % 2 === 0) hi = Math.max(hi, gy);
    }
    if (hi === -Infinity) return null;
    const want = Math.max(lo, hi - SETTLE_MAX) + thick, minTop = hi - LEVEL + thick, maxTop = hi + 0.05 + thick;
    let top = Math.round(want / LEVEL) * LEVEL;
    if (top < minTop - 1e-6) top += LEVEL;
    else if (top > maxTop + 1e-6) top -= LEVEL;
    pos.y += top - (pos.y + b.max.y);
    return +top.toFixed(2);
  }
  // Legs (round posts) under a flat floor's corners, and under the middle of its long sides, wherever the ground is
  // 12 cm to LEG_MAX below and nothing else is under that corner already.
  legsFor(l, pos, q, terrain) {
    if (_v.set(0, 1, 0).applyQuaternion(q).y < 0.99) return [];
    const w = this.world, out = [], c = new THREE.Vector3();
    for (const x of l > 3.5 ? [LEG_R, l / 2, l - LEG_R] : [LEG_R, l - LEG_R]) for (const z of [LEG_R, GRID - LEG_R]) {
      c.set(x, -T / 2, z).applyQuaternion(q).add(pos);
      if (w.pointInside(c.x, c.y - 0.06, c.z, 0.12)) continue;        // on (or right beside) a wall, post, leg or floor
      const gy = terrain.groundAt(c.x, c.y + 1.5, c.z, LEG_MAX + 1.6);
      if (gy == null) continue;
      const gap = c.y - gy;
      if (gap < 0.12 || gap > LEG_MAX) continue;                       // on the ground already, or too high up
      if (w.groundAt(c.x, c.y - 0.02, c.z, gap, 0.06) > gy + 0.05) continue; // a floor below it (a room): no leg
      const len = Math.max(LEN_MIN, Math.ceil((gap + LEG_SINK) / LEN_STEP - 1e-6) * LEN_STEP);
      out.push({ l: len, pos: new THREE.Vector3(c.x, c.y - len, c.z), q: q.clone() });
    }
    return out;
  }
  overlapsBody(t, l, pos, q, body) {
    const inv = new THREE.Matrix4().compose(pos, q, _one).invert();
    for (const p of body) if (insideLocal(t, l, _v.copy(p).applyMatrix4(inv), 0.02)) return true;
    return false;
  }
  duplicate(t, l, pos, q) {
    for (const id of this.world.near(pos.x - 0.1, pos.z - 0.1, pos.x + 0.1, pos.z + 0.1)) {
      const pc = this.world.pieces.get(id);
      if (pc.t === t && Math.abs(pc.l - l) < 1e-3 && pc.p.distanceTo(pos) < 0.03 && pc.q.angleTo(q) < 0.02) return true;
    }
    return false;
  }

  // Show the ghost (or the removal outline) for the current plan.
  show(removeTarget) {
    for (const [t, g] of Object.entries(this.ghosts)) g.visible = false;
    this.marker.visible = false;
    this.removeBox.visible = false;
    for (const lg of this.legGhosts) lg.visible = false;
    if (!this.active) return;
    if (removeTarget) {
      const pc = removeTarget, b = pc.box;
      const c = b.min.clone().add(b.max).multiplyScalar(0.5), s = b.max.clone().sub(b.min).addScalar(0.04);
      this.removeBox.matrix.compose(c.applyQuaternion(pc.q).add(pc.p), pc.q, s);
      this.removeBox.visible = true;
    }
    const p = this.plan;
    if (!p) return;
    const g = this.ghosts[p.t];
    pieceMatrix(p.t, p.l, p.pos, p.q, g.matrix);
    g.material = !p.valid ? this.badMat : p.support < 0.3 ? this.weakMat : this.okMat;
    g.visible = true;
    (p.legs || []).forEach((lg, i) => {
      let m = this.legGhosts[i];
      if (!m) { m = new THREE.Mesh(this.world.geos.pole, this.okMat); m.matrixAutoUpdate = false; m.renderOrder = 3; this.scene.add(m); this.legGhosts.push(m); }
      pieceMatrix('pole', lg.l, lg.pos, lg.q, m.matrix);
      m.material = g.material; m.visible = true;
    });
    if (p.snapped) { this.marker.position.copy(p.target); this.marker.visible = true; }
  }

  newRecord() {
    const p = this.plan;
    const id = newId();
    return {
      id, t: p.t, m: PIECES[p.t].mat || p.m, l: p.l, // machines are always metal
      p: p.pos.toArray().map((x) => +x.toFixed(3)),
      q: p.q.toArray().map((x) => +x.toFixed(5)),
      a: p.attach.slice(0, 4),
    };
  }
  // The legs that go with the floor just placed (send them after it).
  legRecords(floorId) {
    return (this.plan?.legs || []).map((lg) => ({
      id: newId(), t: 'pole', m: this.plan.m, l: lg.l,
      p: lg.pos.toArray().map((x) => +x.toFixed(3)), q: lg.q.toArray().map((x) => +x.toFixed(5)), a: [floorId, 't'],
    }));
  }
  describe() {
    const t = this.type, f = (x) => `${+(+x).toFixed(1)}°`;
    const p = this.plan, sup = p && p.support > 0 ? ` · support ${Math.round(Math.min(1, p.support) * 100)}%` : '';
    const lvl = (p && p.level != null ? ` · level ${p.level.toFixed(1)} m` : '') + (p?.legs?.length ? ` · +${p.legs.length} leg${p.legs.length > 1 ? 's' : ''}` : '');
    if (PIECES[t].fixed) return `${PIECES[t].name} · turn ${f(this.yaw)} (mouse wheel) · Esc or a hotbar key to cancel`;
    const up = Math.abs(Math.abs(this.tilt) - 90) < 1 ? ' · standing' : Math.abs(this.tilt) > 0.5 ? ` · tilted ${f(this.tilt)}` : '', side = (((this.twist % 180) + 180) % 180) === 90 ? ' · on its side' : '';
    return `${PIECES[t].name} ${t === 'stairs' ? `${this.len[t].toFixed(2)} m wide` : `${this.len[t].toFixed(2)} m`} · ${MATERIALS[this.material].name} ×${pieceCost(t, this.len[t], this.material)} · turn ${f(this.yaw)}${up}${side} · step ${this.step}° · joins at: ${p?.anchor || PIECES[t].anchors(this.len[t])[this.anchor[t]].name}${lvl}${sup}`;
  }
}
