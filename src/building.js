// Building: the placed pieces (BuildWorld) and the placement tool with its ghost preview (BuildTool).
import * as THREE from 'three';
import { OPENING, BLUEPRINTS, PIECES, PIECE_KEYS, MATERIALS, MATERIAL_KEYS, LEN_MIN, LEN_STEP, GRID, T, STAIR_MIN, STAIR_MAX, stairSteps, stairTop, stairUnder, insideLocal, pieceGeometry, pieceMatrix, pieceCost, pieceCosts, supportLoss, maxHp, BUILD_GROUPS, groupOf, DOOR_W, DOOR_X } from './pieces.js';
import { patchPiece } from './shaders.js';
import { ghostMaterial } from './vehicles.js';
import { hashString } from './noise.js';

const CELL = 4;                 // spatial hash cell (m)
const REACH = 6;                // how far you can place furniture
const REACH_GRID = 8;           // how far you can build on the grid
const SNAP_POINT = 0.35, SNAP_LINE = 0.28;
const SETTLE_MAX = 0.4;      // how far a floor laid on the ground likes to sink into the high side of a slope
const LEVEL = 0.5;           // floors laid on the ground put their top on a height level every LEVEL m
const POST_GAP = 0.04, POST_MAX = 16; // a floor gets posts wherever its rim hangs this far (m) above the ground...
const POST_HOLD = 8;         // ...and posts up to this long hold it up (a deeper drop needs a neighbour that stands)
const POST_R = 0.1, POST_SINK = 0.9; // how thick a post is, and how far it goes into the ground
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
const TURN_STEP = 15;           // cable turns this many degrees per wheel notch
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
    this.props = []; this.propGrid = new Map(); this.propCache = new Map(); this.propDirty = []; this.propColliders = []; // posts under floors (updateProps)
  }

  // ----- adding / removing -----
  // defer: skip the support update (used while loading a saved world; call recomputeAll() afterwards).
  add(rec, defer = false) {
    if (this.pieces.has(rec.id) || !PIECES[rec.t]) return null;
    const pc = {
      id: rec.id, t: rec.t, m: MATERIALS[rec.m] ? rec.m : 'wood', l: rec.l, a: rec.a || [],
      p: new THREE.Vector3().fromArray(rec.p), q: new THREE.Quaternion().fromArray(rec.q).normalize(),
      rec, o: !!rec.o, r: rec.t === 'stairs' ? rec.r || GRID : undefined, // r: how high stairs climb
    };
    pc.maxH = maxHp(pc.t, pc.m);
    pc.h = typeof rec.h === 'number' ? Math.min(rec.h, pc.maxH) : pc.maxH;
    if (pc.o) pc.q.multiply(_qOpen); // an open door is swung 90 degrees on its hinge
    pc.box = PIECES[pc.t].box(pc.l, pc.r);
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
    pc.grounded = !!rec.s || this.isGrounded(pc); // s: a floor that was put up on posts of its own
    this.propDirty.push([min.x, min.z, max.x, max.z]);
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
    this.propDirty.push([pc.min.x, pc.min.z, pc.max.x, pc.max.z]);
    const nbs = [];
    for (const nid of pc.adj) { const o = this.pieces.get(nid); if (o) { o.adj.delete(id); nbs.push(o); } }
    pc.affected = this.recompute(nbs);
    this.version++;
    return pc;
  }

  // A plain wall becomes a window or doorway wall where it stands: same box, same support, so nothing on it moves.
  swapType(id, to) {
    const pc = this.pieces.get(id);
    if (!pc || !PIECES[to] || pc.t === to) return null;
    this.batchRemove(pc);
    pc.t = to; pc.rec = { ...pc.rec, t: to };
    this.batchAdd(pc);
    this.version++;
    return pc;
  }
  // What the ground under buildings has to make way for: a box per floor and flight of stairs (sample columns x0..x1,
  // z0..z1 and the height the ground is cut down to), and where small plants mustn't poke through (a 0.5 m grid of
  // the tallest piece over each spot).
  groundWork() {
    const boxes = [], cover = new Map();
    for (const pc of this.pieces.values()) {
      if (pc.t === 'floor' || pc.t === 'stairs') {
        const b = { x0: Math.floor(pc.min.x + 0.01), x1: Math.ceil(pc.max.x - 0.01), z0: Math.floor(pc.min.z + 0.01), z1: Math.ceil(pc.max.z - 0.01), top: pc.t === 'floor' ? pc.max.y : pc.min.y };
        if (pc.t === 'stairs') { // under stairs the cut follows the steps up (just under their front edges), not a pit at the bottom step's height
          const run = new THREE.Vector3(1, 0, 0).applyQuaternion(pc.q);
          b.ramp = { x: pc.p.x, z: pc.p.z, dx: run.x, dz: run.z, len: pc.r, rise: pc.r };
        }
        boxes.push(b);
      }
      if (!PIECES[pc.t].grid || pc.t === 'roof') continue;
      const m = 0.25; // plants this close to a wall would stick through it
      for (let i = Math.floor((pc.min.x - m) * 2); i <= Math.floor((pc.max.x + m) * 2); i++)
        for (let k = Math.floor((pc.min.z - m) * 2); k <= Math.floor((pc.max.z + m) * 2); k++) {
          const key = `${i},${k}`, cur = cover.get(key);
          if (cur === undefined || pc.max.y > cur) cover.set(key, pc.max.y);
        }
    }
    return { boxes, cover };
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
      if (PIECES[pc.t].stairs && (y > stairTop(x, pc.r) + 0.001 || y < stairUnder(x) - 0.001)) continue;
      p.set(x, y, z).applyMatrix4(pc.world);
      if (t.density(p.x, p.y, p.z) > -0.12) return true;
    }
    return false;
  }
  // ----- posts -----
  // Wherever a floor's rim hangs over a gap, a post stands under it: at its corners, and in the middle of its outer
  // edges. They are worked out from the floors and the ground (like the cut in a hillside), so they need no saving:
  // they reach down when the ground is cut away, move to the new rim when a deck grows, and go when the floor goes.
  // A floor standing on walls has none.

  // The ground below height y at (x, z), or null when there's none within `max`. (Worked out from the terrain's
  // density, so it doesn't need that bit of the world to be loaded, and everyone gets the same answer.)
  groundUnder(x, y, z, max) {
    const t = this.terrain;
    if (!t) return null;
    const ix = Math.floor(x), iz = Math.floor(z), h = Math.max(t.heightN(ix, iz), t.heightN(ix + 1, iz), t.heightN(ix, iz + 1), t.heightN(ix + 1, iz + 1));
    let a = t.editCols.size ? y : Math.min(y, h + 0.6); // (nothing but air above the natural ground, unless it was built up)
    if (t.density(x, a, z) > 0) return a;
    for (; a > y - max; a -= 0.3) {
      if (t.density(x, a - 0.3, z) <= 0) continue;
      let lo = a - 0.3, hi = a;
      for (let k = 0; k < 5; k++) { const m = (lo + hi) / 2; if (t.density(x, m, z) > 0) lo = m; else hi = m; }
      return lo > y - max ? lo : null;
    }
    return null;
  }
  // Does this floor lie on walls (its top level with the top of one it touches)?
  onWalls(pc) {
    for (const id of pc.adj) { const o = this.pieces.get(id); if (o && PIECES[o.t].upright && Math.abs(o.max.y - pc.max.y) < 0.3) return true; }
    return false;
  }
  // The posts a set of floor squares needs: [{ x0, z0, x1, z1, y (underside), walls (it lies on walls), m }].
  // all: every floor square there is (key -> true), to tell a deck's outer edge from a seam in it.
  postSpots(squares, all) {
    const spots = new Map();
    const key = (x, z, y) => `${x.toFixed(1)},${z.toFixed(1)},${y.toFixed(1)}`;
    for (const f of squares) {
      const cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2, w = f.x1 - f.x0, d = f.z1 - f.z0;
      const has = (dx, dz) => all.has(key(cx + dx * w, cz + dz * d, f.y));
      const add = (x, z) => { const k = key(x, z, f.y); if (!spots.has(k)) spots.set(k, { x, z, y: f.y, dx: 0, dz: 0, m: f.m, held: false }); const s = spots.get(k); s.dx += Math.sign(cx - x); s.dz += Math.sign(cz - z); if (f.walls) s.held = true; };
      add(f.x0, f.z0); add(f.x1, f.z0); add(f.x0, f.z1); add(f.x1, f.z1);
      if (!has(-1, 0)) add(f.x0, cz);
      if (!has(1, 0)) add(f.x1, cz);
      if (!has(0, -1)) add(cx, f.z0);
      if (!has(0, 1)) add(cx, f.z1);
    }
    return spots;
  }
  // The post at one spot, or null: it's on the ground, something built holds it, or there's a floor (a room) below.
  postAt(s) {
    if (s.held) return null;
    const x = s.x + Math.sign(s.dx) * POST_R, z = s.z + Math.sign(s.dz) * POST_R; // just inside the rim
    const gy = this.groundUnder(x, s.y, z, POST_MAX);
    if (gy === null) return null;
    for (const id of this.near(x - 0.3, z - 0.3, x + 0.3, z + 0.3)) {
      const pc = this.pieces.get(id);
      if (pc.rec.bp || pc.min.y > s.y - 0.12 || pc.max.y < gy + 0.05 || x < pc.min.x - 0.2 || x > pc.max.x + 0.2 || z < pc.min.z - 0.2 || z > pc.max.z + 0.2) continue;
      if (pc.t === 'pole' && pc.min.y > gy + 0.02) continue;                      // an old leg that no longer reaches the ground
      if (pc.t === 'pole' || pc.t === 'floor' || PIECES[pc.t].upright || PIECES[pc.t].fixed) return null; // (open stairs hold nothing up)
    }
    return { x, z, y0: gy - POST_SINK, y1: s.y, m: s.m, stub: s.y - gy < POST_GAP }; // a stub: the floor lies on the ground here, but the drawn ground can be a little lower
  }
  floorSquare(pc) { return { x0: pc.min.x, z0: pc.min.z, x1: pc.max.x, z1: pc.max.z, y: pc.min.y, m: pc.m, walls: this.onWalls(pc) }; }
  // Work the posts out again after something was built or taken down (call it once the ground has been cut).
  updateProps() {
    const floors = [], all = new Set();
    for (const pc of this.pieces.values()) {
      if (pc.t !== 'floor' || pc.axes[1].y < 0.99 || Math.max(Math.abs(pc.axes[0].x), Math.abs(pc.axes[0].z)) < 0.99) continue;
      const f = this.floorSquare(pc);
      floors.push(f); all.add(`${((f.x0 + f.x1) / 2).toFixed(1)},${((f.z0 + f.z1) / 2).toFixed(1)},${f.y.toFixed(1)}`);
    }
    if (this.propDirty.length > 60) this.propCache.clear();
    else if (this.propDirty.length) for (const [k, v] of this.propCache) for (const d of this.propDirty) if (v.x > d[0] - 2.2 && v.x < d[2] + 2.2 && v.z > d[1] - 2.2 && v.z < d[3] + 2.2) { this.propCache.delete(k); break; }
    this.propDirty.length = 0;
    const next = new Map();
    this.props = []; this.propGrid.clear(); this.propColliders.length = 0;
    for (const [k0, s] of this.postSpots(floors, all)) {
      const k = `${k0}|${s.held ? 1 : 0}${Math.sign(s.dx)}${Math.sign(s.dz)}`;
      const c = this.propCache.get(k) || { x: s.x, z: s.z, post: this.postAt(s) };
      next.set(k, c);
      if (!c.post) continue;
      this.props.push(c.post);
      if (c.post.y1 - c.post.y0 - POST_SINK > 0.7) this.propColliders.push({ // (you step up onto anything lower: a stub mustn't trip you)
        x: c.post.x, z: c.post.z, r: POST_R, y: c.post.y0, h: c.post.y1 - c.post.y0 });
      const g = `${Math.floor(c.post.x / CELL)},${Math.floor(c.post.z / CELL)}`;
      if (!this.propGrid.has(g)) this.propGrid.set(g, []);
      this.propGrid.get(g).push(c.post);
    }
    this.propCache = next;
    this.drawProps();
  }
  propsNear(x, z, r) {
    const out = [];
    if (!this.props.length) return out;
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      const s = this.propGrid.get(`${cx},${cz}`);
      if (s) for (const q of s) if (Math.hypot(q.x - x, q.z - z) < r) out.push(q);
    }
    return out;
  }
  drawProps() {
    for (const m of MATERIAL_KEYS) {
      const list = this.props.filter((q) => q.m === m);
      let mesh = (this.propMeshes ||= {})[m];
      if (!mesh && !list.length) continue;
      if (!mesh || mesh.instanceMatrix.count < list.length) {
        if (mesh) { this.scene.remove(mesh); mesh.dispose(); }
        mesh = this.propMeshes[m] = new THREE.InstancedMesh(this.geos[m === 'stone' || m === 'metal' ? 'pole|solid' : 'pole'], this.pieceMaterial('pole', m), Math.max(32, list.length * 2));
        mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
        this.scene.add(mesh);
      }
      const c = MATERIALS[m].color, q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
      list.forEach((b, i) => {
        mesh.setMatrixAt(i, _m.compose(p.set(b.x, b.y0, b.z), q, sc.set(1, b.y1 - b.y0, 1)));
        const k = 0.82 + (hashString(`${b.x.toFixed(1)},${b.z.toFixed(1)}`) % 100) / 600;
        mesh.setColorAt(i, new THREE.Color().setRGB(c[0] * k, c[1] * k, c[2] * k, THREE.SRGBColorSpace));
      });
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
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
        this.propDirty.push([x, z, x, z]);
        const g = !!pc.rec.s || this.isGrounded(pc);
        if (g !== pc.grounded) { pc.grounded = g; changed.push(pc); }
      }
    }
    return changed.length ? this.recompute(changed) : [];
  }
  // Support a new piece would get at this spot.
  previewSupport(t, m, l, pos, q, onLegs = false, r = undefined) {
    const pc = { t, m, l, p: pos, q, r, box: PIECES[t].box(l, r) };
    pc.world = new THREE.Matrix4().compose(pos, q, _one);
    const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < 8; i++) {
      _v.set(i & 1 ? pc.box.max.x : pc.box.min.x, i & 2 ? pc.box.max.y : pc.box.min.y, i & 4 ? pc.box.max.z : pc.box.min.z).applyMatrix4(pc.world);
      min.min(_v); max.max(_v);
    }
    pc.min = min; pc.max = max;
    this.setObb(pc);
    if (onLegs || this.isGrounded(pc)) return 1;
    let best = onLegs ? 1 : -Infinity; // its own posts stand on the ground
    for (const id of this.near(min.x - 0.2, min.z - 0.2, max.x + 0.2, max.z + 0.2)) {
      const o = this.pieces.get(id);
      if (o.support > best && this.touching(pc, o)) best = o.support;
    }
    return best - pc.loss;
  }

  // The geometry a piece is drawn with (stairs: one per number of steps). shape: 'wall', 'stairs:6'...
  shapeOf(t, r) { return t === 'stairs' ? `stairs:${stairSteps(r)}` : t; }
  geo(shape, solid = false) {
    const k = solid ? shape + '|solid' : shape;
    return this.geos[k] ||= pieceGeometry('stairs', solid, +shape.split(':')[1]); // (everything else is made at the start)
  }
  batch(t, m) {
    const key = `${t}|${m}`;
    let b = this.batches.get(key);
    if (!b) { b = { mesh: null, ids: [], t, m }; this.batches.set(key, b); this.grow(b, 64); }
    return b;
  }
  pieceMaterial(t, m) {
    const axis = t === 'pole' ? 'y' : 'x', boards = ['floor', 'wall', 'triangle', 'door', 'doorway', 'window', 'halfwall', 'roof'].includes(t);
    const kind = PIECES[t].elec ? 'plain' : m === 'stone' || m === 'metal' || m === 'drift' ? m : 'wood'; // machines are painted, no plates
    const key = `${axis}|${boards}|${kind}`;
    if (!this.materials.has(key)) this.materials.set(key, kind === 'plain' ? new THREE.MeshLambertMaterial({ vertexColors: true }) : patchPiece(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { axis, boards, kind }));
    return this.materials.get(key);
  }
  grow(b, cap) {
    const mesh = new THREE.InstancedMesh(this.geo(b.t, b.m === 'stone' || b.m === 'metal'), this.pieceMaterial(b.t.split(':')[0], b.m), cap);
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
  // A blueprint isn't drawn with the rest: a see-through whole, and the parts there's material for so far (src/blueprint.js).
  showBlueprint(pc) {
    this.hideBlueprint(pc);
    const g = pc.plan = new THREE.Group(), geo = this.geos[pc.t], cost = PIECES[pc.t].craft;
    let need = 0, got = 0;
    for (const [k, n] of Object.entries(cost)) { need += n; got += Math.min(n, pc.rec.bp[k] || 0); }
    g.add(new THREE.Mesh(geo, ghostMaterial));
    if (got) {
      const part = geo.clone(), c = MATERIALS[pc.m].color; // (its triangles are in building order, part by part)
      part.setDrawRange(0, Math.floor((geo.attributes.position.count / 3) * (got / need)) * 3);
      const m = new THREE.Mesh(part, new THREE.MeshLambertMaterial({ vertexColors: true, color: new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace) }));
      m.castShadow = true; g.add(m); pc.planPart = m;
    }
    g.position.copy(pc.p); g.quaternion.copy(pc.q);
    this.scene.add(g);
  }
  hideBlueprint(pc) {
    if (!pc.plan) return;
    this.scene.remove(pc.plan); pc.plan = null;
    if (pc.planPart) { pc.planPart.geometry.dispose(); pc.planPart.material.dispose(); pc.planPart = null; }
  }
  // The last of the materials is in: it's the real thing now.
  finish(id) {
    const pc = this.pieces.get(id);
    if (!pc || !pc.rec.bp) return null;
    this.hideBlueprint(pc);
    delete pc.rec.bp;
    this.batchAdd(pc);
    this.version++;
    return pc;
  }
  batchAdd(pc) {
    if (pc.rec.bp) { this.showBlueprint(pc); return; }
    const b = this.batch(this.shapeOf(pc.t, pc.r), pc.m);
    if (b.ids.length >= b.mesh.instanceMatrix.count) this.grow(b, b.mesh.instanceMatrix.count * 2);
    const slot = b.ids.length;
    b.ids.push(pc.id); pc.slot = slot;
    b.mesh.setMatrixAt(slot, pieceMatrix(pc.t, pc.l, pc.p, pc.q, _m, pc.r));
    this.tint(pc, b, slot);
    b.mesh.count = b.ids.length;
    b.mesh.instanceMatrix.needsUpdate = true; b.mesh.instanceColor.needsUpdate = true;
  }
  // Colour: the material, a little variation, darker when damaged.
  tint(pc, b = this.batches.get(`${this.shapeOf(pc.t, pc.r)}|${pc.m}`), slot = pc.slot) {
    const base = MATERIALS[pc.m].color, k = (0.9 + (hashString(pc.id) % 100) / 500) * (0.45 + 0.55 * Math.max(0, pc.h / pc.maxH));
    b.mesh.setColorAt(slot, new THREE.Color().setRGB(base[0] * k, base[1] * k, base[2] * k, THREE.SRGBColorSpace));
    b.mesh.instanceColor.needsUpdate = true;
  }
  setHp(id, h) {
    const pc = this.pieces.get(id);
    if (!pc) return null;
    pc.h = Math.max(0, Math.min(pc.maxH, h)); pc.rec.h = pc.h;
    if (!pc.rec.bp) this.tint(pc);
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
      if (pc.rec.bp) continue; // you walk through a blueprint
      if (x < pc.min.x || x > pc.max.x || y < pc.min.y || y > pc.max.y || z < pc.min.z || z > pc.max.z) continue;
      if (insideLocal(pc.t, pc.l, _v2.set(x, y, z).applyMatrix4(pc.inv), 0, pc.r)) return pc;
    }
    return null;
  }
  batchRemove(pc) {
    if (pc.rec.bp) { this.hideBlueprint(pc); return; }
    const b = this.batches.get(`${this.shapeOf(pc.t, pc.r)}|${pc.m}`);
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
      const f = PIECES[pc.t].features(pc.l, pc.r);
      pc.feat = {
        points: f.points.map((p) => { const w = p.clone().applyMatrix4(pc.world); w.interior = !!p.interior; return w; }),
        lines: f.lines.map((ln) => { const w = [ln[0].clone().applyMatrix4(pc.world), ln[1].clone().applyMatrix4(pc.world)]; w.interior = !!ln.interior; return w; }),
      };
    }
    return pc.feat;
  }
  // Ray against one piece's box (slab test in local space). Returns { t, normal(local) } or null.
  // A wall with an opening is tested part by part, so you can look (and aim) through a doorway or window.
  rayPiece(pc, origin, dir, far) {
    const o = _v.copy(origin).applyMatrix4(pc.inv), d = _v2.copy(dir).applyQuaternion(pc.qInv);
    const parts = PIECES[pc.t].parts;
    if (parts) {
      let best = null;
      for (const b of parts(pc.l)) { const h = slab(o, d, b, far); if (h && h.axis >= 0 && (!best || h.t < best.t)) best = h; }
      if (!best) return null;
      const n = new THREE.Vector3(); n.setComponent(best.axis, best.sign);
      return { t: best.t, normal: n };
    }
    const hb = slab(o, d, pc.box, far);
    if (!hb) return null;
    const { t: tmin, axis, sign } = hb, tmax = hb.tmax;
    if (PIECES[pc.t].stairs) { // the steps: walk the ray through the box until it's under the step profile (it may start inside the box)
      const r = pc.r;
      if (axis < 0 && o.y <= stairTop(o.x, r) + 1e-4 && o.y >= stairUnder(o.x) - 1e-4) return null; // started inside the flight
      for (let t = tmin; t <= tmax + 1e-6; t += 0.02) {
        const hx = o.x + d.x * t, hy = o.y + d.y * t;
        if (hy <= stairTop(hx, r) + 1e-4 && hy >= stairUnder(hx) - 1e-4) { // (open underneath)
          const n = new THREE.Vector3();
          if (t === tmin && axis >= 0) n.setComponent(axis, sign); else n.set(0, 1, 0);
          // a ray going down lands on the step's top exactly
          if (d.y < -0.5) { const top = stairTop(hx, r), tt = (o.y - top) / -d.y; if (tt >= 0 && Math.abs(tt - t) < 0.4) return { t: tt, normal: n.set(0, 1, 0) }; }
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
  // solid: look through blueprints (and anything else that wouldn't stop you).
  raycast(origin, dir, far, solid = false) {
    let best = null;
    for (const id of this.alongRay(origin, dir, far)) {
      const pc = this.pieces.get(id);
      if (solid && pc.rec.bp) continue;
      const h = this.rayPiece(pc, origin, dir, far);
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
      if (pc.rec.bp || (noStairs && pc.t === 'stairs')) continue;
      if (x < pc.min.x - margin || x > pc.max.x + margin || y < pc.min.y - margin || y > pc.max.y + margin || z < pc.min.z - margin || z > pc.max.z + margin) continue;
      if (insideLocal(pc.t, pc.l, _v2.set(x, y, z).applyMatrix4(pc.inv), margin, pc.r)) return true;
    }
    return false;
  }
  // Highest piece surface under (x, z) between fromY and fromY - maxDown, sampled at the centre and around the feet.
  // ramp: stairs count as a smooth slope through the middle of each step (the player walks up them without being
  // bumped up a step at a time).
  groundAt(x, fromY, z, maxDown, radius, ramp = false) {
    const ids = this.near(x - radius, z - radius, x + radius, z + radius);
    if (!ids.size) return -Infinity;
    let best = -Infinity;
    const down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
    for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      o.set(x + ox * radius, fromY, z + oz * radius);
      for (const id of ids) {
        const pc = this.pieces.get(id);
        if (pc.rec.bp) continue;
        if (o.x < pc.min.x || o.x > pc.max.x || o.z < pc.min.z || o.z > pc.max.z || pc.min.y > fromY || pc.max.y < fromY - maxDown) continue;
        if (ramp && PIECES[pc.t].stairs) {
          if (ox || oz) continue; // the middle of the feet only: the edge of the body would climb ahead of you
          _v2.set(x, fromY, z).applyMatrix4(pc.inv);
          if (_v2.x < -0.01 || _v2.x > pc.r + 0.01 || _v2.z < -0.01 || _v2.z > pc.l + 0.01) continue;
          const lx = Math.max(0, _v2.x), half = pc.r / stairSteps(pc.r) / 2; // through the middle of each step; eased in from 0 at the very bottom
          const y = pc.p.y + Math.min(pc.r, lx + half * Math.min(1, lx)); // (the half-step lift comes in over the first metre)
          if (y <= fromY + 1e-4 && y >= fromY - maxDown) best = Math.max(best, y);
          continue;
        }
        const h = this.rayPiece(pc, o, down, maxDown);
        if (h) best = Math.max(best, fromY - h.t);
      }
    }
    return best;
  }
  dispose() { for (const m of Object.values(this.propMeshes || {})) { this.scene.remove(m); m.dispose(); } for (const b of this.batches.values()) { this.scene.remove(b.mesh); b.mesh.dispose(); } }
}

// Slab test of a local ray (o, d) against a box: { t (entry), tmax, axis (-1 if it starts inside), sign } or null.
function slab(o, d, b, far) {
  let tmin = 0, tmax = far, axis = -1, sign = 0;
  for (let a = 0; a < 3; a++) {
    const oa = o.getComponent(a), da = d.getComponent(a), lo = b.min.getComponent(a), hi = b.max.getComponent(a);
    if (Math.abs(da) < 1e-9) { if (oa < lo || oa > hi) return null; continue; }
    let t1 = (lo - oa) / da, t2 = (hi - oa) / da, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = a; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  return { t: tmin, tmax, axis, sign };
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

const TOOL_KEY = 'island-build-tool-v3'; // v3: the building grid

// ---------------------------------------------------------------------------------------------
// The building grid: squares GRID wide, lined up with the world's axes (x and z multiples of GRID). Floors, stairs
// and roofs fill a square; walls (doorways, windows, half walls, roof ends) stand on a square's edge. Heights come
// from what a piece stands on: the ground (floors put their top on a 0.5 m level there), a floor's top, a wall's top.
const cellOf = (x) => Math.floor(x / GRID);
const YAW = (deg) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), deg * THREE.MathUtils.DEG2RAD);
const ROOF_TILT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 4);
// Turn a horizontal direction into the yaw (degrees) that points a piece's local +x along it, in quarter turns.
function quarterYaw(dx, dz) {
  if (Math.abs(dx) >= Math.abs(dz)) return dx >= 0 ? 0 : 180;
  return dz >= 0 ? -90 : 90;
}
// Bounds of a piece's box after rotation (relative to its origin).
function rotatedBounds(t, l, q, r) {
  const b = PIECES[t].box(l, r), mn = new THREE.Vector3(Infinity, Infinity, Infinity), mx = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < 8; i++) {
    _v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyQuaternion(q);
    mn.min(_v); mx.max(_v);
  }
  return { mn, mx };
}
// Where a piece's origin goes so that it fills its slot: a square (x0, z0 = its corner) or an edge (axis 'x': along x
// from (x0, z0); axis 'z': along z). y: the top (floors) or bottom (everything else).
function fitSlot(t, l, q, slot) {
  const { mn, mx } = rotatedBounds(t, l, q), p = new THREE.Vector3();
  if (slot.kind === 'cell' || slot.axis === 'x') p.x = slot.x0 - mn.x; else p.x = slot.x0 - (mn.x + mx.x) / 2;
  if (slot.kind === 'cell' || slot.axis === 'z') p.z = slot.z0 - mn.z; else p.z = slot.z0 - (mn.z + mx.z) / 2;
  p.y = t === 'floor' ? slot.y - mx.y : slot.y - mn.y;
  return p;
}
// The square edge a built wall stands on.
function edgeOf(pc) {
  const cx = (pc.min.x + pc.max.x) / 2, cz = (pc.min.z + pc.max.z) / 2;
  if (pc.max.x - pc.min.x >= pc.max.z - pc.min.z) return { axis: 'x', x0: cellOf(cx) * GRID, z0: Math.round(cz / GRID) * GRID };
  return { axis: 'z', x0: Math.round(cx / GRID) * GRID, z0: cellOf(cz) * GRID };
}
const isGridPiece = (pc) => !!PIECES[pc.t].grid;

export class BuildTool {
  constructor(scene, world) {
    this.scene = scene; this.world = world;
    this.type = 'floor'; this.material = 'wood';
    this.pick = Object.fromEntries(Object.keys(BUILD_GROUPS).map((g) => [g, BUILD_GROUPS[g][0]])); // the piece each slot offers
    this.turn = 0;             // quarter turns (R) for stairs, roofs, roof ends and doorways
    this.side = 0;             // furniture stands along the grid, one way or the other (R or the wheel), like a wall
    this.yaw = 0;              // which way that is, in degrees (cable: any angle)
    this.blueprint = false;    // placing a blueprint: it costs nothing to put down
    this.len = {}; this.anchor = {};
    for (const t of PIECE_KEYS) { this.len[t] = PIECES[t].len; this.anchor[t] = 0; }
    try {
      const saved = JSON.parse(localStorage.getItem(TOOL_KEY) || '{}');
      if (MATERIALS[saved.material]) this.material = saved.material;
      if (saved.side === 1) this.side = 1;
      for (const [g, t] of Object.entries(saved.pick || {})) if (BUILD_GROUPS[g]?.includes(t)) this.pick[g] = t;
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
    this.cutGhost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.okMat); // the hole a window or door will make
    this.cutGhost.matrixAutoUpdate = false; this.cutGhost.visible = false; this.cutGhost.renderOrder = 3; scene.add(this.cutGhost);
    this.removeBox.matrixAutoUpdate = false; this.removeBox.visible = false; this.removeBox.renderOrder = 4; scene.add(this.removeBox);
    this.extraGhosts = []; // posts and doors that come with a piece
    this.plan = null; this.cooldown = 0;
  }
  get grid() { return !!PIECES[this.type].grid; }
  orientation(out = new THREE.Quaternion()) { return out.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw * THREE.MathUtils.DEG2RAD); }
  // The piece a hotbar slot offers right now.
  typeFor(slot) { return this.pick[slot] || slot; }
  setActive(v, type) {
    this.active = v;
    if (type) this.type = type;
    if (!v) { for (const g of [...Object.values(this.ghosts), ...this.extraGhosts, this.cutGhost]) g.visible = false; this.marker.visible = false; this.removeBox.visible = false; this.plan = null; }
  }
  // Furniture keeps the way the last one stood; a cable starts out pointing away from you.
  resetRotation(camYaw) { this.yaw = PIECES[this.type].elec === 'cable' ? Math.round((THREE.MathUtils.RAD2DEG * camYaw) / 90) * 90 + 90 : this.side * 90; }
  // Picking up a piece: grid pieces start unturned.
  restoreRotation(t, camYaw) { this.resetRotation(camYaw); this.turn = 0; }
  remember() {
    try { localStorage.setItem(TOOL_KEY, JSON.stringify({ material: this.material, pick: this.pick, side: this.side })); } catch { /* storage full or blocked */ }
  }

  // Keys while building. Grid pieces: wheel picks the piece (wall, doorway, window...), R turns it a quarter, V the
  // material. Furniture: R (or the wheel) turns it between the grid's two directions. Cable: the wheel turns it freely.
  handleKeys(inp, camYaw) {
    let changed = false;
    if (this.grid) {
      const g = groupOf(this.type), list = BUILD_GROUPS[g] || [this.type];
      if (inp.wheel && list.length > 1) {
        const i = (list.indexOf(this.type) + (inp.wheel > 0 ? 1 : -1) + list.length) % list.length;
        this.type = this.pick[g] = list[i]; changed = true;
      }
      if (inp.pressed('KeyR')) this.turn++;
    } else {
      const shift = inp.isDown('ShiftLeft') || inp.isDown('ShiftRight');
      if (PIECES[this.type].elec !== 'cable') { if (inp.wheel || inp.pressed('KeyR')) { this.side = 1 - this.side; this.yaw = this.side * 90; changed = true; } }
      else if (inp.wheel && shift) this.len[this.type] = Math.max(LEN_MIN, Math.min(6, this.len[this.type] - inp.wheel * LEN_STEP)); // a cable's length
      else if (inp.wheel) this.yaw = ((this.yaw + inp.wheel * TURN_STEP) % 360 + 360) % 360;
      else if (inp.pressed('KeyR')) this.yaw = (Math.round(this.yaw / 90) * 90 + 90) % 360;
    }
    if (inp.pressed('KeyV')) { this.material = MATERIAL_KEYS[(MATERIAL_KEYS.indexOf(this.material) + 1) % MATERIAL_KEYS.length]; changed = true; }
    if (changed) this.remember();
  }
  // Middle click on a built piece: build the same kind of piece in the same material.
  copyFrom(pc) {
    const g = groupOf(pc.t);
    if (!g) return;
    this.type = this.pick[g] = pc.t; this.material = pc.m;
    this.remember();
  }

  aim(origin, dir, terrain, bodyCheck, inv, feet) {
    return this.grid ? this.aimGrid(origin, dir, terrain, bodyCheck, inv, feet) : this.aimFree(origin, dir, terrain, bodyCheck, inv);
  }

  // ---------------- the grid ----------------
  aimGrid(origin, dir, terrain, bodyCheck, inv, feet) {
    const w = this.world, t = this.type, def = PIECES[t], l = def.len;
    const hitP = w.raycast(origin, dir, REACH_GRID);
    const hitT = terrain.raycast(origin, dir, REACH_GRID);
    let hit = hitP && (!hitT || hitP.distance <= hitT.distance) ? hitP : hitT;
    let gp = hit && hit.piece && isGridPiece(hit.piece) ? hit.piece : null; // furniture and old pieces count as ground
    // Standing on something you built and aiming past its edge: the next piece goes at the height you stand on.
    let stand = null; // only a floor counts (on stairs you'd get the height of whatever step you're on)
    if (feet) {
      const down = w.raycast(_v2.set(feet.x, feet.y + 0.3, feet.z).clone(), new THREE.Vector3(0, -1, 0), 0.8);
      if (down && down.piece.t === 'floor' && down.normal.y > 0.7 && Math.abs(down.piece.max.y - feet.y) < 0.45) stand = down.piece.max.y;
    }
    let P = null, L = null, edge = null, rise = null, plane = false;
    if (stand !== null && dir.y < -0.03) {
      const tp = (stand - origin.y) / dir.y;
      if (tp > 0 && tp <= REACH_GRID && (!hit || tp < hit.distance - 0.05)) { P = origin.clone().addScaledVector(dir, tp); L = stand; hit = null; gp = null; plane = true; }
    }
    const horiz = new THREE.Vector3(dir.x, 0, dir.z).normalize();
    // A window or doorway aimed at a plain wall (below its top bit): cut the opening into that wall where it stands.
    if (gp && gp.t === 'wall' && (t === 'window' || t === 'doorway') && hit.point.y < gp.min.y + GRID * 0.8) return this.planCut(gp, origin);
    if (gp && gp.t === 'doorway' && t === 'doorway' && !this.doorOf(gp)) return this.planHang(gp, origin, inv);
    let beside = null; // stairs next to stairs: they climb the same way, as high
    if (gp) {
      const hd = PIECES[gp.t], n = hit.normal, top = gp.max.y, bottom = gp.min.y;
      P = hit.point.clone();
      if (gp.t === 'floor') {
        if (n.y > 0.7 && t === 'floor') { // aiming near a floor's edge with a floor: the next square across that edge
          L = top;
          const u = hit.point.x - gp.min.x, v = hit.point.z - gp.min.z, d = [u, GRID - u, v, GRID - v], k = d.indexOf(Math.min(...d));
          if (d[k] < 0.75) P.add(new THREE.Vector3(k === 0 ? -0.8 : k === 1 ? 0.8 : 0, 0, k === 2 ? -0.8 : k === 3 ? 0.8 : 0));
        } else if (n.y > 0.7) L = top;                                            // on a floor
        else if (n.y < -0.7) L = top - GRID;                                       // under a floor: the storey below
        else { L = top; P.addScaledVector(n, 0.5); }                               // its side: the next square out
        if (def.grid === 'cell' && n.y > 0.7 && t !== 'floor') P.copy(hit.point); // stairs or a roof on top of it
      } else if (hd.upright) {
        const high = hit.point.y > (bottom + top) / 2;
        if (def.grid === 'edge') { L = high ? top : bottom; if (high) edge = edgeOf(gp); else P.addScaledVector(n, 0.3); } // stack on it
        else if (t === 'roof') { // over the house, rising away from the wall
          L = top; const e = edgeOf(gp), side = this.roofSide(e, bottom, n);
          P = side.p; rise = side.rise;
        } else { L = high ? top : bottom; P.addScaledVector(n, 1.5); }            // the square on your side
      } else if (gp.t === 'stairs') {
        const up = new THREE.Vector3(1, 0, 0).applyQuaternion(gp.q).setY(0).normalize();
        if (t === 'floor' && hit.point.y > bottom + gp.r / 2) { L = top; P = gp.center.clone().addScaledVector(up, gp.r / 2 + 0.5); } // a landing at the top
        else if (t === 'stairs') { // the other half of the square: a second flight beside this one makes them wide
          L = bottom; beside = gp;
        } else L = bottom;
      } else if (gp.t === 'roof') {
        L = bottom;
        if (t === 'roof') { // the next square along the roof, rising the same way
          const up = new THREE.Vector3(1, 0, 0).applyQuaternion(gp.q).setY(0).normalize(), across = new THREE.Vector3(-up.z, 0, up.x);
          const off = across.dot(_v.subVectors(hit.point, gp.center));
          P = gp.center.clone().addScaledVector(across, Math.sign(off || 1) * GRID); rise = quarterYaw(up.x, up.z);
        }
      }
    } else if (hit && !plane) P = hit.point.clone();
    if (!P) {
      const why = terrain.raycast(origin, dir, 60) || w.raycast(origin, dir, 60) ? 'Too far: come closer' : 'Aim at the ground or at something you built';
      this.plan = { t, l, m: this.material, valid: false, why, costs: [], extras: [], support: 0, hitPiece: null, noGhost: true }; return this.plan;
    }

    // the slot
    const i = cellOf(P.x), j = cellOf(P.z);
    let slot;
    if (def.grid === 'cell') slot = { kind: 'cell', x0: i * GRID, z0: j * GRID };
    else {
      if (!edge) {
        const u = P.x - i * GRID, v = P.z - j * GRID, d = [v, GRID - v, u, GRID - u], k = d.indexOf(Math.min(...d));
        edge = k < 2 ? { axis: 'x', x0: i * GRID, z0: (j + k) * GRID } : { axis: 'z', x0: (i + k - 2) * GRID, z0: j * GRID };
      }
      slot = { kind: 'edge', ...edge };
    }
    const onGround = L === null;
    if (L === null) L = this.groundLevel(i, j, terrain);
    // stairs: up to (or down from) a floor near where you aim, however high it is; R goes through the ways they can stand
    const links = t === 'stairs' && !beside ? this.stairLinks(P, horiz, gp, plane, hit) : [];
    const way = links.length ? this.turn % (links.length + 4) : this.turn;
    if (L === null) { this.plan = { t, l, m: this.material, valid: false, why: 'Aim at the ground or at something you built', costs: [], extras: [], support: 0, hitPiece: null, noGhost: true }; return this.plan; }
    slot.y = L;
    // turning
    let q;
    if (def.grid === 'edge') {
      let yaw = slot.axis === 'x' ? 0 : -90;
      if (t === 'triangle') { const flip = this.gableFlip(slot); yaw += (flip ?? (this.turn % 2 === 1)) ? 180 : 0; if (flip !== null && this.turn % 2 === 1) yaw += 180; }
      else if (t === 'doorway' && this.turn % 2 === 1) yaw += 180; // hang the door the other way round
      q = YAW(yaw);
    } else if (t === 'floor') q = new THREE.Quaternion();
    else {
      const yaw = (rise ?? quarterYaw(horiz.x, horiz.z)) + (way - links.length) * 90;
      q = YAW(yaw); if (t === 'roof') q.multiply(ROOF_TILT);
    }
    // Stairs are half a square wide: they take the half you aim at (across the way they climb).
    let r, link = null, fixed = null;
    if (beside) { // the other half of the square, beside that flight
      r = beside.r; q = beside.q.clone(); fixed = beside.p.clone();
      const ax = Math.abs(beside.axes[0].x) > 0.5 ? 'z' : 'x', c = beside.center[ax], c0 = cellOf(c) * GRID;
      fixed[ax] += c0 + GRID - (c - c0) - c;
    } else if (t === 'stairs' && links.length) {
      if (way < links.length) {
        link = links[way];
        if (link.why) { this.plan = { t, l, m: this.material, valid: false, why: link.why, costs: [], extras: [], support: 0, hitPiece: gp, noGhost: true, grid: true }; return this.plan; }
        ({ r, q, pos: fixed } = link);
      }
    }
    if (t === 'stairs' && !fixed) {
      r = GRID;
      const run = new THREE.Vector3(1, 0, 0).applyQuaternion(q), acrossX = Math.abs(run.z) > 0.5;
      const u = acrossX ? P.x - slot.x0 : P.z - slot.z0, half = u >= GRID / 2 ? 1 : 0;
      if (acrossX) slot.x0 += half * GRID / 2; else slot.z0 += half * GRID / 2;
      slot.half = half;
    }
    let pos = fixed || fitSlot(t, l, q, slot);
    // Straight on the ground with nothing to stand on (a wall or stairs on a slope): sink it to the lowest ground under
    // it, so it touches. Next to a floor it keeps the floor's height and stands on that instead.
    if (onGround && !fixed && t !== 'floor' && w.previewSupport(t, this.material, l, pos, q) <= 0) {
      const { mn, mx } = rotatedBounds(t, l, q), key = `${t}|${slot.kind}|${slot.axis}|${slot.x0},${slot.z0}|${q.y.toFixed(2)}`;
      let low = this.cache('low', key);
      if (low === undefined) {
        low = Infinity;
        for (let a = 0; a <= 4; a++) for (let b = 0; b <= (def.grid === 'cell' ? 4 : 0); b++) {
          const x = pos.x + mn.x + ((mx.x - mn.x) * a) / 4, z = pos.z + mn.z + ((mx.z - mn.z) * (def.grid === 'cell' ? b : a)) / 4;
          const gy = terrain.groundAt(x, L + 4, z, 12);
          if (gy != null) low = Math.min(low, gy);
        }
        this.cache('low', key, low);
      }
      if (low < L) { slot.y = low + 0.02; pos = fitSlot(t, l, q, slot); }
    }
    // what comes with it: posts under a floor over falling ground, a door in a doorway
    const extras = [];
    if (t === 'floor') {
      const key = `${pos.x.toFixed(2)},${pos.y.toFixed(2)},${pos.z.toFixed(2)}|${w.version}`;
      for (const b of this.cache('posts', key) || this.cache('posts', key, this.postsFor(pos))) extras.push({ t: 'pole', l: b.y1 - b.y0, pos: new THREE.Vector3(b.x, b.y0, b.z), q: new THREE.Quaternion(), post: true });
    }
    if (t === 'doorway') extras.push({ t: 'door', l: DOOR_W, pos: new THREE.Vector3(DOOR_X, 0, 0).applyQuaternion(q).add(pos), q: q.clone() });
    // validity
    const costs = pieceCosts(t, l, this.material, r).map((c) => ({ ...c }));
    for (const ex of extras) if (!ex.post) for (const c of pieceCosts(ex.t, ex.l, this.material)) { const o = costs.find((x) => x.res === c.res); if (o) o.n += c.n; else costs.push({ ...c }); }
    const missing = inv ? costs.find((c) => (inv[c.res] || 0) < c.n) : null;
    const posts = extras.filter((e) => e.post), stands = posts.some((e) => e.l - POST_SINK <= POST_HOLD);
    const support = w.previewSupport(t, this.material, l, pos, q, stands, r);
    const center = PIECES[t].box(l, r).min.clone().add(PIECES[t].box(l, r).max).multiplyScalar(0.5).applyQuaternion(q).add(pos);
    if (t === 'doorway') { // aimed through an empty doorway: hang a door in it
      const empty = this.doorwayAt(pos, q);
      if (empty && !this.doorOf(empty)) return this.planHang(empty, origin, inv);
    }
    let why = '';
    if (Math.min(center.distanceTo(origin), link ? P.distanceTo(origin) : Infinity) > REACH_GRID + 2.5) why = 'Too far';
    else if (this.occupied(t, l, pos, q, r)) why = 'Already built';
    else if (bodyCheck && this.overlapsBody(t, l, pos, q, bodyCheck, r)) why = 'You are in the way';
    else if (support <= 0) why = 'Not enough support: build it next to a floor or wall that stands on the ground';
    else if (missing) why = `Needs ${missing.n} ${MATERIALS[this.material].name.toLowerCase()} (you have ${inv[missing.res] || 0}). V changes the material.`;
    const pieceAimed = hitP && (!hitT || hitP.distance <= hitT.distance + 0.05 || (hitP.distance - hitT.distance < 1.5 && w.nearBox(hitP.piece, hitT.point, 0.25, 0.8)));
    this.plan = { t, l, r, link: !!link, m: this.material, pos, q, slot, attach: gp ? [gp.id] : ['t'], level: plane || gp ? null : (t === 'floor' ? L : null), extras, legs: posts, stands, valid: !why, why, costs, support, hitPiece: pieceAimed ? hitP.piece : null, grid: true };
    return this.plan;
  }
  // Cutting a window or doorway into a built wall: no wood needed (you take boards out), and it stays standing.
  planCut(wall, origin) {
    const t = this.type, extras = [];
    if (t === 'doorway') extras.push({ t: 'door', l: DOOR_W, pos: new THREE.Vector3(DOOR_X, 0, 0).applyQuaternion(wall.q).add(wall.p), q: wall.q.clone() });
    let why = '';
    if (wall.center.distanceTo(origin) > REACH_GRID + 2.5) why = 'Too far';
    this.plan = { t, l: wall.l, m: wall.m, pos: wall.p.clone(), q: wall.q.clone(), slot: null, attach: [wall.id], level: null, extras, legs: [], valid: !why, why, costs: [], support: 1, hitPiece: wall, grid: true, cut: wall.id };
    return this.plan;
  }
  // The door hung in a doorway (null: it was broken, by a raid or an axe).
  doorOf(dw) {
    for (const id of this.world.near(dw.min.x - 0.2, dw.min.z - 0.2, dw.max.x + 0.2, dw.max.z + 0.2)) { const pc = this.world.pieces.get(id); if (pc.t === 'door' && (pc.a[0] === dw.id || pc.p.distanceTo(_v.set(DOOR_X, 0, 0).applyQuaternion(dw.q).add(dw.p)) < 0.3)) return pc; }
    return null;
  }
  doorwayAt(pos, q) { // the doorway standing where this one would go
    const c = new THREE.Vector3(GRID / 2, 0, 0).applyQuaternion(q).add(pos);
    for (const id of this.world.near(c.x - 0.3, c.z - 0.3, c.x + 0.3, c.z + 0.3)) { const pc = this.world.pieces.get(id); if (pc.t === 'doorway' && Math.hypot(pc.center.x - c.x, pc.center.z - c.z) < 0.3 && Math.abs(pc.min.y - pos.y) < 0.5) return pc; }
    return null;
  }
  // A new door for a doorway that lost its own: you pay for the door alone.
  planHang(dw, origin, inv) {
    const pos = new THREE.Vector3(DOOR_X, 0, 0).applyQuaternion(dw.q).add(dw.p);
    const costs = pieceCosts('door', DOOR_W, this.material).map((c) => ({ ...c })), missing = inv ? costs.find((c) => (inv[c.res] || 0) < c.n) : null;
    const why = dw.center.distanceTo(origin) > REACH_GRID + 2.5 ? 'Too far' : missing ? `Needs ${missing.n} ${MATERIALS[this.material].name.toLowerCase()} (you have ${inv[missing.res] || 0}). V changes the material.` : '';
    this.plan = { t: 'doorway', l: dw.l, m: this.material, pos: dw.p.clone(), q: dw.q.clone(), slot: null, attach: [dw.id], level: null, extras: [{ t: 'door', l: DOOR_W, pos, q: dw.q.clone() }], legs: [], valid: !why, why, costs, support: 1, hitPiece: dw, grid: true, hang: dw.id };
    return this.plan;
  }
  // The height a floor laid on the ground in square (i, j) puts its top at: a 0.5 m level just touching the ground,
  // or the top of a floor next to it at about that height (so a deck lines up). null where there's no ground.
  groundLevel(i, j, terrain) {
    const pos = new THREE.Vector3(i * GRID, 0, j * GRID), key = `${i},${j}`;
    let lvl = this.cache('lvl', key); // the ground doesn't change, so measure each square once
    if (lvl === undefined) {
      const gy = terrain.groundAt(pos.x + GRID / 2, 200, pos.z + GRID / 2, 400);
      if (gy == null) return null;
      pos.y = gy;
      this.missed = 0;
      lvl = this.levelOnGround('floor', GRID, pos, new THREE.Quaternion(), terrain);
      if (lvl === null) return null;
      if (!this.missed) this.cache('lvl', key, lvl); // not while part of the square's ground is still loading
    }
    let best = null;
    for (const id of this.world.near(pos.x - GRID + 0.5, pos.z - GRID + 0.5, pos.x + 2 * GRID - 0.5, pos.z + 2 * GRID - 0.5)) {
      const pc = this.world.pieces.get(id);
      if (pc.t !== 'floor') continue;
      const d = Math.abs(pc.max.y - lvl);
      if (d <= 1.01 && (!best || d < best.d)) best = { d, y: pc.max.y };
    }
    return best ? best.y : lvl;
  }
  // Small caches for measurements that aiming repeats every frame (the ground; posts until something is built).
  cache(name, key, value) {
    const c = (this.caches ||= {})[name] ||= new Map();
    if (value === undefined) return c.get(key);
    if (c.size > 600) c.clear();
    c.set(key, value);
    return value;
  }
  // Flights of stairs that would reach a floor near P (where you aim): against its open edges, from its top down to the
  // ground or to a lower floor, as steep as any other stairs. Best first: [{ r, q, pos, why }].
  stairLinks(P, horiz, gp, plane, hit) {
    const w = this.world, l = PIECES.stairs.len, out = [];
    if (gp && (PIECES[gp.t].roof || gp.t === 'roof')) return out;
    const onTop = gp && gp.t === 'floor' && hit.normal.y > 0.7; // aiming at a floor's top: only floors higher than that one
    for (const id of w.near(P.x - 10, P.z - 10, P.x + 10, P.z + 10)) {
      const f = w.pieces.get(id);
      if (f.t !== 'floor' || (onTop && f === gp)) continue;
      const T1 = f.max.y, mine = f === gp, up = T1 - P.y;
      if (!mine && up < (plane ? -0.05 : STAIR_MIN)) continue;
      if (up > STAIR_MAX + 0.5) continue;
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { // out over the edge
        const edge = ox ? (ox > 0 ? f.max.x : f.min.x) : (oz > 0 ? f.max.z : f.min.z);
        const u = ox ? (P.x - edge) * ox : (P.z - edge) * oz, v = ox ? P.z - f.min.z : P.x - f.min.x;
        if (v < -0.02 || v > GRID + 0.02 || u < (mine ? -GRID : -0.2) || u > Math.max(GRID + 0.2, up + 1.2)) continue;
        const half = v >= GRID / 2 ? 1 : 0, v0 = (ox ? f.min.z : f.min.x) + half * l;
        const key = `${edge.toFixed(2)},${v0.toFixed(2)},${T1.toFixed(2)},${ox},${oz}|${w.version}`;
        let s = this.cache('stairs', key);
        if (s === undefined) s = this.cache('stairs', key, this.stairFlight(T1, edge, v0 + l / 2, ox, oz)) || null;
        if (!s || s.none) continue;
        const onto = ox ? -ox * horiz.x : -oz * horiz.z; // looking towards the floor (or, from on top of it, away)
        out.push({ ...s, score: Math.abs(u) + Math.max(0, up) * 0.4 - (mine ? 4 : 0) - (plane ? -onto : onto) * 1.5 + (s.why ? 20 : 0) });
      }
    }
    return out.sort((a, b) => a.score - b.score).filter((s, i) => !s.why || i === 0).slice(0, 4);
  }
  // The flight down from a floor's edge: out from it until the ground (or a lower floor) is as far down as it's out.
  stairFlight(top, edge, mid, ox, oz) {
    const w = this.world, l = PIECES.stairs.len;
    // another floor at this height carries on past the edge: not an open edge
    const at = (d, s = 0) => (ox ? [edge + ox * d, mid + s] : [mid + s, edge + oz * d]);
    { const [x, z] = at(0.4); for (const id of w.near(x, z, x, z)) { const o = w.pieces.get(id); if (o.t === 'floor' && Math.abs(o.max.y - top) < 0.3 && x > o.min.x && x < o.max.x && z > o.min.z && z < o.max.z) return { none: true }; } }
    const base = (d) => {
      let lo = Infinity;
      for (const s of [0, -l * 0.42, l * 0.42]) { const [x, z] = at(d, s), g = w.groundUnder(x, top, z, STAIR_MAX + 2); lo = Math.min(lo, g ?? -Infinity); }
      const [x, z] = at(d), b = w.groundAt(x, top - 0.15, z, STAIR_MAX + 1, 0);
      return b > lo ? { y: b, built: true } : { y: lo - 0.03, built: false };
    };
    let r = null;
    for (let d = STAIR_MIN; d <= STAIR_MAX + 0.01 && r === null; d += 0.1) { const b = base(d); if (top - b.y <= d) r = top - b.y; }
    if (r === null) return { why: 'Too high for one flight of stairs: put a floor half way down' };
    if (r < STAIR_MIN) return { none: true }; // low enough to step onto
    const q = YAW(quarterYaw(-ox, -oz)), { mn, mx } = rotatedBounds('stairs', l, q, r), pos = new THREE.Vector3();
    if (ox) { pos.x = ox > 0 ? edge - mn.x : edge - mx.x; pos.z = mid - (mn.z + mx.z) / 2; } else { pos.z = oz > 0 ? edge - mn.z : edge - mx.z; pos.x = mid - (mn.x + mx.x) / 2; }
    pos.y = top - r;
    if (this.occupied('stairs', l, pos, q, r)) return { none: true };
    return { r, q, pos };
  }
  // A roof put on a wall goes over the house: the side of the wall with a floor at the wall's foot, else the side
  // away from you. It rises from the wall into that square.
  roofSide(e, foot, normal) {
    const mid = e.axis === 'x' ? new THREE.Vector3(e.x0 + GRID / 2, 0, e.z0) : new THREE.Vector3(e.x0, 0, e.z0 + GRID / 2);
    const out = e.axis === 'x' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    const sides = [out.clone(), out.clone().negate()].map((d) => {
      const c = mid.clone().addScaledVector(d, GRID / 2);
      let floor = false;
      for (const id of this.world.near(c.x - 0.5, c.z - 0.5, c.x + 0.5, c.z + 0.5)) { const pc = this.world.pieces.get(id); if (pc.t === 'floor' && Math.abs(pc.max.y - foot) < 0.3 && c.x > pc.min.x && c.x < pc.max.x && c.z > pc.min.z && c.z < pc.max.z) floor = true; }
      return { d, c, floor };
    });
    let s = sides.find((x) => x.floor && !sides.every((y) => y.floor));
    if (!s) s = sides.find((x) => x.d.dot(normal) < 0); // away from you
    return { p: s.c, rise: quarterYaw(s.d.x, s.d.z) };
  }
  // A roof end goes under the side of a roof: high where the roof is high. null when there's no roof beside it.
  gableFlip(slot) {
    const along = slot.axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const mid = slot.axis === 'x' ? new THREE.Vector3(slot.x0 + GRID / 2, slot.y, slot.z0) : new THREE.Vector3(slot.x0, slot.y, slot.z0 + GRID / 2);
    for (const id of this.world.near(mid.x - GRID, mid.z - GRID, mid.x + GRID, mid.z + GRID)) {
      const pc = this.world.pieces.get(id);
      if (pc.t !== 'roof' || Math.abs(pc.min.y - slot.y) > 0.3) continue;
      if (Math.abs(pc.center.x - mid.x) > GRID * 0.6 || Math.abs(pc.center.z - mid.z) > GRID * 0.6) continue;
      const up = new THREE.Vector3(1, 0, 0).applyQuaternion(pc.q).setY(0).normalize();
      const k = up.dot(along);
      if (Math.abs(k) < 0.7) continue; // this edge is the roof's low or high edge, not its side
      return k > 0; // a roof end is high at its local x = 0; turned round it's high at the far end
    }
    return null;
  }
  // Is that slot taken? Same kind of slot (square or edge) and overlapping heights.
  occupied(t, l, pos, q, r) {
    const def = PIECES[t], { mn, mx } = rotatedBounds(t, l, q, r);
    const c = new THREE.Vector3().addVectors(mn, mx).multiplyScalar(0.5).add(pos), y0 = pos.y + mn.y, y1 = pos.y + mx.y;
    for (const id of this.world.near(pos.x + mn.x + 0.2, pos.z + mn.z + 0.2, pos.x + mx.x - 0.2, pos.z + mx.z - 0.2)) {
      const pc = this.world.pieces.get(id), od = PIECES[pc.t];
      if (od.grid !== def.grid) continue;
      const ox = (pc.min.x + pc.max.x) / 2, oz = (pc.min.z + pc.max.z) / 2;
      if (def.grid === 'edge') {
        if (Math.abs(ox - c.x) < 0.3 && Math.abs(oz - c.z) < 0.3 && Math.min(y1, pc.max.y) - Math.max(y0, pc.min.y) > 0.2) return true;
      } else if (Math.min(pos.x + mx.x, pc.max.x) - Math.max(pos.x + mn.x, pc.min.x) > 0.3 && Math.min(pos.z + mx.z, pc.max.z) - Math.max(pos.z + mn.z, pc.min.z) > 0.3) { // footprints overlap (stairs fill half a square)
        const flatA = t === 'floor', flatB = pc.t === 'floor';
        if (flatA && flatB) { if (Math.abs(pc.max.y - y1) < 0.4) return true; }
        else if (flatA || flatB) { const fy = flatA ? y1 : pc.max.y, lo = flatA ? pc.min.y : y0, hi = flatA ? pc.max.y : y1; if (fy > lo + 0.3 && fy < hi - 0.3) return true; }
        else if (Math.min(y1, pc.max.y) - Math.max(y0, pc.min.y) > 0.3) return true;
      }
    }
    return false;
  }

  // ---------------- furniture, machines and cables: placed freely, snapping to terminals ----------------
  aimFree(origin, dir, terrain, bodyCheck, inv) {
    const w = this.world, t = this.type, l = this.len[t], def = PIECES[t];
    const hitP = w.raycast(origin, dir, REACH);
    const hitT = terrain.raycast(origin, dir, REACH);
    const hit = hitP && (!hitT || hitP.distance <= hitT.distance) ? hitP : hitT;
    const far = hit ? hit.distance + 0.3 : REACH;
    let best = null;
    for (const id of w.alongRay(origin, dir, far)) {
      const pc = w.pieces.get(id), f = w.features(pc);
      for (const p of f.points) {
        const r = pointRay(p, origin, dir, far);
        if (r.d < SNAP_POINT && (!best || r.d < best.score)) best = { score: r.d, pos: p.clone(), piece: pc, interior: p.interior };
      }
      if (def.elec !== 'cable') continue; // cables also snap along lines; furniture only to points
      for (const ln of f.lines) {
        const [a, b] = ln, r = segRay(a, b, origin, dir, far), score = r.d + 0.1;
        if (r.d < SNAP_LINE && (!best || score < best.score)) {
          const along = Math.round((r.s * r.len) / 0.25) * 0.25, s = r.len > 0 ? Math.min(1, along / r.len) : 0;
          best = { score, pos: a.clone().lerp(b, s), piece: pc, interior: ln.interior };
        }
      }
    }
    if (def.fixed && def.elec !== 'cable' && best && !best.interior) best = null; // furniture sits on things, it doesn't hang off their corners
    const q = this.orientation();
    let target, attach, snapped = false, floating = false;
    if (best && hit === hitP && hitP && hitP.piece === best.piece && best.interior && def.fixed) best = null;
    if (best) { target = best.pos; attach = [best.piece.id]; snapped = true; }
    else if (hit) {
      const n = hit.piece ? hit.normal : new THREE.Vector3(0, 1, 0);
      target = hit.point.clone().addScaledVector(n, def.rest);
      attach = hit.piece ? [hit.piece.id] : ['t'];
    } else { target = origin.clone().addScaledVector(dir, 3.5); attach = []; floating = true; }
    const anchors = def.anchors(l), anc = anchors[this.anchor[t] % anchors.length];
    const pos = target.clone().sub(anc.p.clone().applyQuaternion(q));
    const plan = this.blueprint && BLUEPRINTS.includes(t);
    const costs = plan ? [] : pieceCosts(t, l, this.material).map((c) => ({ ...c }));
    const missing = inv ? costs.find((c) => (inv[c.res] || 0) < c.n) : null;
    const support = floating ? -1 : w.previewSupport(t, this.material, l, pos, q);
    let why = '';
    if (floating) why = 'Needs something to stand on';
    else if (target.distanceTo(origin) > REACH + 0.5) why = 'Too far';
    else if (this.placeCheck && this.placeCheck(t, pos)) why = this.placeCheck(t, pos);
    else if (bodyCheck && this.overlapsBody(t, l, pos, q, bodyCheck)) why = 'You are in the way';
    else if (def.fixed && def.elec !== 'cable' && !snapped && hit && hit.piece && hit.normal.y < 0.7) why = 'Needs a flat place to stand on';
    else if (support <= 0) why = 'Not enough support';
    else if (missing) why = def.craft ? `Needs ${costs.map((c) => `${c.n} ${c.res}`).join(' + ')}` : `Needs ${missing.n} ${MATERIALS[this.material].name.toLowerCase()} (you have ${inv[missing.res] || 0})`;
    const pieceAimed = hitP && (!hitT || hitP.distance <= hitT.distance + 0.05 || (hitP.distance - hitT.distance < 1.5 && w.nearBox(hitP.piece, hitT.point, 0.25, 0.8)));
    this.plan = { t, l, m: this.material, pos, q, attach, snapped, blueprint: plan, level: null, extras: [], legs: [], valid: !why, why, target, costs, support, hitPiece: pieceAimed ? hitP.piece : null };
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
      if (gy == null) { this.missed = (this.missed || 0) + 1; continue; }
      lo = Math.min(lo, gy);
      hi = Math.max(hi, gy); // it's anchored to the highest ground under it
    }
    if (hi === -Infinity) return null;
    const want = Math.max(lo, hi - SETTLE_MAX) + thick, minTop = hi - LEVEL + thick, maxTop = hi + 0.05 + thick;
    let top = Math.round(want / LEVEL) * LEVEL;
    if (top < minTop - 1e-6) top += LEVEL;
    else if (top > maxTop + 1e-6) top -= LEVEL;
    pos.y += top - (pos.y + b.max.y);
    return +top.toFixed(2);
  }
  // The posts a floor put here would stand on (its neighbours' shared corners included).
  postsFor(pos) {
    const w = this.world, y = pos.y - T / 2, me = { x0: pos.x, z0: pos.z, x1: pos.x + GRID, z1: pos.z + GRID, y, m: this.material, walls: false };
    const all = new Set(), near = [me], key = (f) => `${((f.x0 + f.x1) / 2).toFixed(1)},${((f.z0 + f.z1) / 2).toFixed(1)},${f.y.toFixed(1)}`;
    all.add(key(me));
    for (const id of w.near(me.x0 - 1, me.z0 - 1, me.x1 + 1, me.z1 + 1)) {
      const pc = w.pieces.get(id);
      if (PIECES[pc.t].upright && Math.abs(pc.max.y - (y + T)) < 0.3 && pc.max.x > me.x0 - 0.1 && pc.min.x < me.x1 + 0.1 && pc.max.z > me.z0 - 0.1 && pc.min.z < me.z1 + 0.1) return []; // it lies on a wall
      if (pc.t === 'floor' && Math.abs(pc.min.y - y) < 0.05) { const f = w.floorSquare(pc); all.add(key(f)); near.push(f); }
    }
    const out = [];
    for (const s of w.postSpots(near, all).values()) if (s.x > me.x0 - 0.1 && s.x < me.x1 + 0.1 && s.z > me.z0 - 0.1 && s.z < me.z1 + 0.1) { const b = w.postAt(s); if (b && !b.stub) out.push(b); }
    return out;
  }
  overlapsBody(t, l, pos, q, body, r) {
    const inv = new THREE.Matrix4().compose(pos, q, _one).invert();
    for (const p of body) if (insideLocal(t, l, _v.copy(p).applyMatrix4(inv), 0.02, r)) return true;
    return false;
  }

  // Show the ghost (and what comes with it), and outline the piece you're looking at.
  show(removeTarget) {
    for (const g of Object.values(this.ghosts)) g.visible = false;
    for (const g of this.extraGhosts) g.visible = false;
    this.marker.visible = false; this.removeBox.visible = false; this.cutGhost.visible = false;
    if (!this.active) return;
    if (removeTarget) {
      const pc = removeTarget, b = pc.box;
      const c = b.min.clone().add(b.max).multiplyScalar(0.5), s = b.max.clone().sub(b.min).addScalar(0.04);
      this.removeBox.matrix.compose(c.applyQuaternion(pc.q).add(pc.p), pc.q, s);
      this.removeBox.visible = true;
    }
    const p = this.plan;
    if (!p || p.noGhost) return;
    if (p.cut) { // only the hole is marked: the rest of the wall stays as it is
      const o = OPENING[p.t], c = new THREE.Vector3((o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, 0).applyQuaternion(p.q).add(p.pos), m = this.cutGhost;
      m.matrix.compose(c, p.q, new THREE.Vector3(o.x1 - o.x0, o.y1 - o.y0, 0.24));
      m.material = p.valid ? this.okMat : this.badMat; m.visible = true;
      this.removeBox.matrix.copy(m.matrix); this.removeBox.visible = true;
      return;
    }
    const g = this.ghosts[p.t];
    if (p.t === 'stairs') g.geometry = this.world.geo(this.world.shapeOf(p.t, p.r));
    pieceMatrix(p.t, p.l, p.pos, p.q, g.matrix, p.r);
    g.material = !p.valid ? this.badMat : p.support < 0.3 ? this.weakMat : this.okMat;
    g.visible = true;
    p.extras.forEach((ex, i) => {
      let m = this.extraGhosts[i];
      if (!m) { m = new THREE.Mesh(this.world.geos[ex.t], this.okMat); m.matrixAutoUpdate = false; m.renderOrder = 3; this.scene.add(m); this.extraGhosts.push(m); }
      m.geometry = this.world.geos[ex.t];
      pieceMatrix(ex.t, ex.l, ex.pos, ex.q, m.matrix);
      m.material = g.material; m.visible = true;
    });
    if (p.snapped) { this.marker.position.copy(p.target); this.marker.visible = true; }
  }

  newRecord() {
    const p = this.plan;
    return {
      id: newId(), t: p.t, m: PIECES[p.t].mat || p.m, l: p.l, // machines are always metal
      p: p.pos.toArray().map((x) => +x.toFixed(3)),
      q: p.q.toArray().map((x) => +x.toFixed(5)),
      a: p.attach.slice(0, 4),
      ...(p.t === 'floor' && p.stands ? { s: 1 } : {}), // it stands on posts of its own
      ...(p.blueprint ? { bp: 1 } : {}),
      ...(p.t === 'stairs' ? { r: +(p.r || GRID).toFixed(3) } : {}),
    };
  }
  // What comes with the piece just placed (send it after it): a doorway's door. (A floor's posts are worked out: updateProps.)
  extraRecords(mainId) {
    return (this.plan?.extras || []).filter((ex) => !ex.post).map((ex) => ({
      id: newId(), t: ex.t, m: this.plan.m, l: ex.l,
      p: ex.pos.toArray().map((x) => +x.toFixed(3)), q: ex.q.toArray().map((x) => +x.toFixed(5)), a: [mainId],
    }));
  }
  describe() {
    const t = this.type, p = this.plan, def = PIECES[t];
    if (!this.grid) return (def.elec === 'cable' ? `${def.name} ${this.len[t].toFixed(2)} m · turned ${Math.round(this.yaw)}°` : `${def.name}${this.blueprint ? ' blueprint · free to put down, add the materials after' : ''}`);
    const list = BUILD_GROUPS[groupOf(t)] || [t];
    const pick = list.length > 1 ? ` (${list.map((x) => (x === t ? `[${PIECES[x].name}]` : PIECES[x].name)).join(' · ')})` : '';
    const cost = p?.costs?.length ? p.costs.map((c) => `${c.n}`).join('+') : pieceCost(t, def.len, this.material, p?.r);
    const sup = p && p.valid && p.support > 0 ? ` · support ${Math.round(Math.min(1, p.support) * 100)}%` : '';
    const lvl = (p && p.level != null ? ` · level ${p.level.toFixed(1)} m` : '') + (p?.legs?.length ? ` · on ${p.legs.length} post${p.legs.length > 1 ? 's' : ''}` : '') + (t === 'doorway' ? ' · with a door' : '') + (p?.link ? ` · fitted to the floor, ${p.r.toFixed(1)} m high` : '');
    if (p?.hang) return `Door · hang a new one in this doorway · ${MATERIALS[this.material].name} ×${cost}`;
    if (p?.cut) return `${def.name}${pick} · cut into this wall (free)${t === 'doorway' ? ' · with a door' : ''}`;
    return `${def.name}${pick} · ${MATERIALS[this.material].name} ×${cost}${lvl}${sup}`;
  }
  keysHelp() {
    if (!this.grid) return PIECES[this.type].elec === 'cable' ? 'Wheel turn · R quarter turn · Shift+Wheel length · any hotbar key: cancel' : 'Left click: put it down · R turn · any hotbar key: cancel';
    const list = BUILD_GROUPS[groupOf(this.type)] || [];
    const turn = ['stairs', 'roof', 'triangle', 'doorway'].includes(this.type) ? ' · R turn' : '';
    return `${list.length > 1 ? 'Wheel: pick the piece · ' : ''}Left click build${turn} · V material · Middle click copy · Axe breaks`;
  }
}
