// Rafts: put down as a blueprint and built up where they stand (src/blueprint.js), carried about, ridden by up to 4
// players (seat 0 steers and paddles). They float, or lie on land wherever someone put them down.
// The driver's game simulates the raft and sends its position; everyone else smooths between updates.
// Seats are handed out by the server, so two players can't take the same one.
import * as THREE from 'three';
import { SEA } from './gen.js';

export const SEATS = [new THREE.Vector3(0, 0.2, 1.15), new THREE.Vector3(-0.55, 0.2, 0.3), new THREE.Vector3(0.55, 0.2, 0.3), new THREE.Vector3(0, 0.2, -1.4)];
const HULL = [[-0.95, -1.6], [0.95, -1.6], [-0.95, 1.6], [0.95, 1.6], [0, -1.75]]; // points checked against the ground
// What a raft is made of. A sail raft's list is the raft's plus its mast and sail. Must match relay/worker.js.
export const RAFT_COST = { raft: { palm: 3, rope: 4 }, sail: { palm: 3, rope: 6, hard: 2, cloth: 3 } };
export const raftKind = (rec) => (rec.sail || rec.up ? 'sail' : 'raft'); // up: a finished raft that's getting a sail
export const ghostMaterial = new THREE.MeshBasicMaterial({ color: 0x2f9dff, transparent: true, opacity: 0.45, depthWrite: false });

const DECK = { x: 1.05, z: 1.62, y: 0.16 }; // half the deck's width and length, and the top of the logs
const _p = new THREE.Vector3();
const BOX = new THREE.Box3(new THREE.Vector3(-1.2, -0.25, -1.8), new THREE.Vector3(1.2, 0.55, 1.8)); // for looking at it
const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
let mats = null;
function materials() {
  mats ||= {
    log: new THREE.MeshLambertMaterial({ color: lin(0.6, 0.43, 0.27), flatShading: false }),
    rope: new THREE.MeshLambertMaterial({ color: lin(0.78, 0.7, 0.5) }),
    sail: new THREE.MeshLambertMaterial({ color: lin(0.92, 0.88, 0.78), side: THREE.DoubleSide, flatShading: false }),
  };
  return mats;
}

// The parts, in the order they're built; part.res says which material each one takes.
export function raftMesh(sail) {
  const m = materials(), g = new THREE.Group(), parts = [];
  const part = (o, res) => { parts.push({ o, res }); return o; };
  for (let i = 0; i < 7; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3.3 - (i % 2) * 0.2, 7).rotateX(Math.PI / 2), m.log);
    log.position.set(-0.9 + i * 0.3, 0, 0); log.castShadow = true; log.receiveShadow = true; g.add(part(log, 'palm'));
  }
  for (const z of [-1.2, 0, 1.2]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.14), m.log); beam.position.set(0, 0.17, z); beam.castShadow = true; g.add(part(beam, 'palm'));
    for (const x of [-0.9, 0.9]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 4, 8), m.rope); r.position.set(x, 0.05, z); r.rotation.y = Math.PI / 2; g.add(part(r, 'rope')); }
  }
  const paddle = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.8, 5), m.log); paddle.add(shaft);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.45, 0.03), m.log); blade.position.y = -0.95; paddle.add(blade);
  paddle.position.set(1.05, 0.5, 1.0); paddle.rotation.set(0.5, 0, 0.5);
  g.add(part(paddle, 'palm'));
  if (sail) {
    // mast in front of the middle seats; the sail starts above a sitting player's head
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 4.2, 6), m.log); mast.position.set(0, 2.2, -0.75); mast.castShadow = true; g.add(part(mast, 'hard'));
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.1, 5).rotateZ(Math.PI / 2), m.log); yard.position.set(0, 4.1, -0.72); g.add(part(yard, 'hard'));
    const sg = new THREE.PlaneGeometry(2.0, 2.4, 4, 4), pos = sg.attributes.position;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i); pos.setZ(i, -0.35 * (1 - (x / 1.0) ** 2) * (0.6 + 0.4 * (1 - Math.abs(y) / 1.2))); } // filled by a wind from behind
    sg.computeVertexNormals();
    const sailMesh = new THREE.Mesh(sg, m.sail); sailMesh.position.set(0, 2.85, -0.7); sailMesh.castShadow = true; g.add(part(sailMesh, 'cloth'));
  }
  g.userData.paddle = paddle; g.userData.parts = parts;
  return g;
}

export class Vehicles {
  constructor(scene, terrain, build) {
    this.scene = scene; this.terrain = terrain; this.build = build;
    this.list = new Map();
    this.carrier = () => null; // set by the game: where the player carrying a raft is (id -> { pos, yaw } or null)
  }
  add(rec) {
    if (this.list.has(rec.id)) return this.list.get(rec.id);
    const v = { id: rec.id, seats: [null, null, null, null], pos: new THREE.Vector3(), yaw: 0, speed: 0, buf: [], phase: Math.random() * 6, lastSent: 0, savedAt: 0 };
    this.list.set(v.id, v);
    this.set(rec);
    return v;
  }
  // (Re)build a raft from its record: where it is, what it is, how far along it is.
  set(rec) {
    const v = this.list.get(rec.id);
    if (!v) return null;
    if (v.mesh) { this.scene.remove(v.mesh); v.mesh.traverse((o) => o.geometry?.dispose()); }
    v.rec = { ...rec }; if (!rec.bp) delete v.rec.bp; if (!rec.by) delete v.rec.by;
    v.sail = !!rec.sail; v.buf.length = 0; v.speed = 0;
    v.pos.fromArray(rec.p); v.yaw = rec.yaw || 0; v.land = !!rec.land;
    if (!v.land) v.pos.y = SEA;
    v.tilt = v.land && v.pos.y > SEA + 0.01 ? this.tiltAt(v.pos.x, v.pos.z, v.yaw, v.pos.y) : null;
    v.mesh = raftMesh(raftKind(rec) === 'sail');
    if (rec.bp) this.showProgress(v);
    this.scene.add(v.mesh);
    this.place(v, 0);
    return v;
  }
  // A blueprint: the parts there's material for are solid, the rest see-through.
  showProgress(v) {
    const cost = RAFT_COST[raftKind(v.rec)], parts = v.mesh.userData.parts;
    for (const res of Object.keys(cost)) {
      const mine = parts.filter((p) => p.res === res), n = Math.floor((mine.length * Math.min(cost[res], v.rec.bp[res] || 0)) / cost[res] + 1e-6);
      mine.forEach((p, i) => { if (i >= n) p.o.traverse((o) => { if (o.isMesh) { o.material = ghostMaterial; o.castShadow = false; } }); });
    }
  }
  remove(id) {
    const v = this.list.get(id);
    if (!v) return;
    this.scene.remove(v.mesh);
    v.mesh.traverse((o) => o.geometry?.dispose());
    this.list.delete(id);
  }
  setSeats(id, seats) { const v = this.list.get(id); if (v) v.seats = seats.slice(0, 4).concat([null, null, null, null]).slice(0, 4); }
  // Nearest raft within reach of a point.
  nearest(p, max = 3.2) {
    let best = null, bd = max;
    for (const v of this.list.values()) { if (v.rec.by) continue; const d = Math.hypot(v.pos.x - p.x, v.pos.z - p.z); if (d < bd && Math.abs(v.pos.y - p.y) < 3) { bd = d; best = v; } }
    return best;
  }
  // The raft you're looking at within `far`, or null.
  aimed(origin, dir, far) {
    let best = null, bd = far;
    const inv = new THREE.Matrix4(), ray = new THREE.Ray(), hit = new THREE.Vector3();
    for (const v of this.list.values()) {
      if (v.rec.by) continue;
      v.mesh.updateMatrix();
      ray.set(origin, dir).applyMatrix4(inv.copy(v.mesh.matrix).invert());
      const on = ray.origin.x > BOX.min.x && ray.origin.x < BOX.max.x && ray.origin.z > BOX.min.z && ray.origin.z < BOX.max.z && ray.origin.y > 0 && ray.origin.y < 3; // standing on it
      const d = on && dir.y < 0 ? 0.5 : ray.intersectBox(BOX, hit) ? hit.distanceTo(ray.origin) : Infinity;
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }
  // The deck, to stand and walk on: the top of the logs under (x, z), if it's between fromY - reach and fromY. r widens
  // the raft a little (your feet are wider than a point). Returns { y, v } or null.
  deckUnder(x, z, fromY, reach, r = 0) {
    let best = null;
    for (const v of this.list.values()) {
      if (v.rec.by || v.rec.bp || !v.mesh.visible) continue;
      const m = v.mesh, dx = x - m.position.x, dz = z - m.position.z;
      if (dx * dx + dz * dz > 9) continue;
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw), lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) > DECK.x + r || Math.abs(lz) > DECK.z + r) continue;
      m.updateMatrix();
      const y = _p.set(Math.max(-DECK.x, Math.min(DECK.x, lx)), DECK.y, Math.max(-DECK.z, Math.min(DECK.z, lz))).applyMatrix4(m.matrix).y;
      if (y <= fromY + 1e-3 && y >= fromY - reach && (!best || y > best.y)) best = { y, v };
    }
    return best;
  }
  // Climbing aboard from the water: the nearest raft whose side is within reach of (x, z), and a spot on its deck
  // just inside that side. { x, y, z, v } or null.
  boardFrom(x, z, feetY) {
    let best = null, bd = Infinity;
    for (const v of this.list.values()) {
      if (v.rec.by || v.rec.bp || !v.mesh.visible) continue;
      const m = v.mesh, dx = x - m.position.x, dz = z - m.position.z;
      if (dx * dx + dz * dz > 12) continue;
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw), lx = dx * c - dz * s, lz = dx * s + dz * c;
      const ox = Math.max(0, Math.abs(lx) - DECK.x), oz = Math.max(0, Math.abs(lz) - DECK.z), d = Math.hypot(ox, oz);
      if (d > 0.9 || d >= bd) continue;
      const in_ = 0.45; // where you end up: just inside the edge
      const tx = Math.max(-DECK.x + in_, Math.min(DECK.x - in_, lx)), tz = Math.max(-DECK.z + in_, Math.min(DECK.z - in_, lz));
      m.updateMatrix();
      const w = _p.set(tx, DECK.y, tz).applyMatrix4(m.matrix);
      if (w.y - feetY > 2.4 || w.y < feetY - 0.3) continue;
      bd = d; best = { x: w.x, y: w.y, z: w.z, v };
    }
    return best;
  }
  // Since last frame: how far each raft moved and turned (for whoever stands on it). Call once a frame, after update().
  moved(v) {
    const p = v.prev, out = p ? { dx: v.mesh.position.x - p.x, dz: v.mesh.position.z - p.z, dyaw: Math.atan2(Math.sin(v.yaw - p.yaw), Math.cos(v.yaw - p.yaw)), cx: v.mesh.position.x, cz: v.mesh.position.z } : null;
    return out;
  }
  // A sail raft's mast, to bump into when you walk about on deck.
  masts() {
    this._masts ||= []; this._masts.length = 0;
    for (const v of this.list.values()) {
      if (!v.sail || v.rec.by || v.rec.bp || !v.mesh.visible) continue;
      const w = _p.set(0, 0, -0.75).applyQuaternion(v.mesh.quaternion).add(v.mesh.position);
      this._masts.push({ x: w.x, z: w.z, r: 0.07, y: v.mesh.position.y, h: 4.3 });
    }
    return this._masts;
  }
  remember() { for (const v of this.list.values()) v.prev = { x: v.mesh.position.x, z: v.mesh.position.z, yaw: v.yaw }; }
  seatWorld(v, i, out = new THREE.Vector3()) { return out.copy(SEATS[i]).applyQuaternion(v.mesh.quaternion).add(v.mesh.position); }
  groundY(x, z, y) { const g = this.build.groundUnder(x, y, z, 14); return g === null ? -30 : g; }
  // How a raft lies on sloping ground: rotations about its own x and z.
  tiltAt(x, z, yaw, y) {
    const c = Math.cos(yaw), s = Math.sin(yaw), at = (hx, hz) => this.groundY(x + hx * c + hz * s, z - hx * s + hz * c, y + 2.5);
    const f = (at(-0.9, -1.5) + at(0.9, -1.5)) / 2, b = (at(-0.9, 1.5) + at(0.9, 1.5)) / 2, l = (at(-0.9, -1.5) + at(-0.9, 1.5)) / 2, r = (at(0.9, -1.5) + at(0.9, 1.5)) / 2;
    return { x: Math.atan2(f - b, 3), z: Math.atan2(r - l, 1.8) };
  }
  // Would a raft fit here? { y, land, tilt, why ('' if it does) }. Afloat where the water's deep enough to paddle in.
  fit(x, z, yaw, eyeY, id) {
    const c = Math.cos(yaw), s = Math.sin(yaw), at = (hx, hz) => [x + hx * c + hz * s, z - hx * s + hz * c];
    const land = this.blocked(x, z, yaw);
    let y = SEA, tilt = null, why = '', shallow = false;
    if (land) {
      let lo = Infinity, hi = -Infinity, sum = 0;
      for (const [hx, hz] of [[-0.9, -1.5], [0.9, -1.5], [-0.9, 1.5], [0.9, 1.5]]) { const g = this.groundY(...at(hx, hz), eyeY + 2); lo = Math.min(lo, g); hi = Math.max(hi, g); sum += g / 4; }
      y = sum + 0.17;
      if (y > SEA + 0.01) tilt = this.tiltAt(x, z, yaw, y); else { y = SEA; shallow = true; } // in the shallows it lies level
      if (hi - lo > 2.2) why = 'Too steep here';
      else if (Math.abs(y - eyeY) > 5) why = 'Too far';
      else if (this.build.groundAt(x, eyeY, z, 14, 0.2) > y + 0.3) why = 'Put it on the ground or in the water';
    }
    for (const v of this.list.values()) if (!why && v.id !== id && !v.rec.by && Math.hypot(v.pos.x - x, v.pos.z - z) < 2.8 && Math.abs(v.pos.y - y) < 2) why = 'Another raft is in the way';
    for (const hx of [-1, 0, 1]) for (const hz of [-1.6, -0.8, 0, 0.8, 1.6]) for (const hy of [0.25, 0.9]) { if (why) break; const [px, pz] = at(hx, hz); if (this.build.pointInside(px, y + hy, pz, 0.05)) why = 'Something built is in the way'; }
    return { y, land, tilt, why, shallow };
  }
  // Put a mesh where a raft would lie (the preview).
  pose(m, s) { m.position.set(s.x, s.y + (s.land ? 0 : 0.02), s.z); m.rotation.set(s.tilt?.x || 0, s.yaw, s.tilt?.z || 0, 'YXZ'); }
  blocked(x, z, yaw) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const [hx, hz] of HULL) if (this.terrain.density(x + hx * c + hz * s, SEA - 0.35, z - hx * s + hz * c) > 0) return true;
    return false;
  }
  // Driver: paddle / sail with WASD.
  drive(v, dt, fwd, turn) {
    const max = v.sail ? 8.5 : 4.5;
    v.speed += (fwd * (fwd < 0 ? max * 0.4 : max) - v.speed) * Math.min(1, (fwd ? 1.5 : 0.6) * dt);
    const turnRate = (v.sail ? 0.7 : 1.0) * (0.35 + Math.min(1, Math.abs(v.speed) / max) * 0.65);
    const ny = v.yaw + turn * turnRate * dt;
    const nx = v.pos.x - Math.sin(ny) * v.speed * dt, nz = v.pos.z - Math.cos(ny) * v.speed * dt;
    if (!this.blocked(nx, nz, ny)) { v.pos.x = nx; v.pos.z = nz; v.yaw = ny; }
    else if (!this.blocked(v.pos.x, v.pos.z, ny)) { v.yaw = ny; v.speed *= -0.2; }
    else v.speed *= -0.2; // ran aground
    v.paddleT = (v.paddleT || 0) + dt * (fwd ? 3 : 0);
  }
  // Non-driven rafts: follow the driver's updates (smoothed), or sit where they are.
  push(id, p, yaw) {
    const v = this.list.get(id);
    if (!v) return;
    v.buf.push({ t: performance.now(), x: p[0], z: p[2], yaw });
    if (v.buf.length > 20) v.buf.shift();
  }
  update(dt, time, myDriving) {
    const renderT = performance.now() - 130;
    for (const v of this.list.values()) {
      if (v !== myDriving && v.buf.length) {
        const b = v.buf;
        let s0 = b[0], s1 = b[b.length - 1];
        for (let i = 0; i < b.length - 1; i++) if (b[i].t <= renderT && b[i + 1].t >= renderT) { s0 = b[i]; s1 = b[i + 1]; break; }
        const k = s1.t > s0.t ? Math.max(0, Math.min(1, (renderT - s0.t) / (s1.t - s0.t))) : 1;
        v.pos.x = s0.x + (s1.x - s0.x) * k; v.pos.z = s0.z + (s1.z - s0.z) * k;
        let dy = s1.yaw - s0.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        v.yaw = s0.yaw + dy * k;
      }
      this.place(v, time);
    }
  }
  place(v, time) {
    const m = v.mesh;
    if (v.rec.by) { // someone is carrying it: over their head (our own is only the preview)
      const c = this.carrier(v.rec.by);
      m.visible = !!c;
      if (c) { m.position.set(c.pos.x, c.pos.y + 2.25, c.pos.z); m.rotation.set(0, c.yaw, 0, 'YXZ'); }
      return;
    }
    m.visible = true;
    if (v.land) { m.position.copy(v.pos); m.rotation.set(v.tilt?.x || 0, v.yaw, v.tilt?.z || 0, 'YXZ'); return; }
    m.position.set(v.pos.x, SEA + 0.02 + Math.sin(time * 1.3 + v.phase) * 0.05, v.pos.z);
    m.rotation.set(Math.sin(time * 1.1 + v.phase) * 0.025, v.yaw, Math.sin(time * 0.9 + v.phase * 2) * 0.03, 'YXZ');
    const pd = m.userData.paddle;
    if (pd) pd.rotation.set(0.5 + Math.sin(v.paddleT || 0) * 0.5, 0, 0.5);
  }
}
