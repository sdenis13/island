// Rafts: launched from the crafting menu, ridden by up to 4 players (seat 0 steers and paddles).
// The driver's game simulates the raft and sends its position; everyone else smooths between updates.
// Seats are handed out by the server, so two players can't take the same one.
import * as THREE from 'three';
import { SEA } from './gen.js';

export const SEATS = [new THREE.Vector3(0, 0.2, 1.15), new THREE.Vector3(-0.55, 0.2, 0.3), new THREE.Vector3(0.55, 0.2, 0.3), new THREE.Vector3(0, 0.2, -1.4)];
const HULL = [[-0.95, -1.6], [0.95, -1.6], [-0.95, 1.6], [0.95, 1.6], [0, -1.75]]; // points checked against the ground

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

function raftMesh(sail) {
  const m = materials(), g = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3.3 - (i % 2) * 0.2, 7).rotateX(Math.PI / 2), m.log);
    log.position.set(-0.9 + i * 0.3, 0, 0); log.castShadow = true; log.receiveShadow = true; g.add(log);
  }
  for (const z of [-1.2, 0, 1.2]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.14), m.log); beam.position.set(0, 0.17, z); beam.castShadow = true; g.add(beam);
    for (const x of [-0.9, 0.9]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 4, 8), m.rope); r.position.set(x, 0.05, z); r.rotation.y = Math.PI / 2; g.add(r); }
  }
  const paddle = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.8, 5), m.log); paddle.add(shaft);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.45, 0.03), m.log); blade.position.y = -0.95; paddle.add(blade);
  paddle.position.set(1.05, 0.5, 1.0); paddle.rotation.set(0.5, 0, 0.5);
  g.add(paddle);
  if (sail) {
    // mast in front of the middle seats; the sail starts above a sitting player's head
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 4.2, 6), m.log); mast.position.set(0, 2.2, -0.75); mast.castShadow = true; g.add(mast);
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.1, 5).rotateZ(Math.PI / 2), m.log); yard.position.set(0, 4.1, -0.72); g.add(yard);
    const sg = new THREE.PlaneGeometry(2.0, 2.4, 4, 4), pos = sg.attributes.position;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i); pos.setZ(i, -0.35 * (1 - (x / 1.0) ** 2) * (0.6 + 0.4 * (1 - Math.abs(y) / 1.2))); } // filled by a wind from behind
    sg.computeVertexNormals();
    const sailMesh = new THREE.Mesh(sg, m.sail); sailMesh.position.set(0, 2.85, -0.7); sailMesh.castShadow = true; g.add(sailMesh);
  }
  g.userData.paddle = paddle;
  return g;
}

export class Vehicles {
  constructor(scene, terrain) {
    this.scene = scene; this.terrain = terrain;
    this.list = new Map();
  }
  add(rec) {
    if (this.list.has(rec.id)) return this.list.get(rec.id);
    const mesh = raftMesh(!!rec.sail);
    this.scene.add(mesh);
    const v = {
      id: rec.id, sail: !!rec.sail, mesh, seats: [null, null, null, null],
      pos: new THREE.Vector3().fromArray(rec.p), yaw: rec.yaw || 0, speed: 0, buf: [], phase: Math.random() * 6, lastSent: 0, savedAt: 0,
    };
    v.pos.y = SEA;
    this.list.set(v.id, v);
    this.place(v, 0);
    return v;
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
    for (const v of this.list.values()) { const d = Math.hypot(v.pos.x - p.x, v.pos.z - p.z); if (d < bd && Math.abs(v.pos.y - p.y) < 3) { bd = d; best = v; } }
    return best;
  }
  seatWorld(v, i, out = new THREE.Vector3()) { return out.copy(SEATS[i]).applyQuaternion(v.mesh.quaternion).add(v.mesh.position); }
  // A free spot on the water a few metres in front of the player, or null.
  launchSpot(eye, yaw) {
    for (const d of [3.5, 5, 6.5]) {
      const x = eye.x - Math.sin(yaw) * d, z = eye.z - Math.cos(yaw) * d;
      let ok = true;
      for (const [hx, hz] of HULL) {
        const c = Math.cos(yaw), s = Math.sin(yaw), wx = x + hx * c + hz * s, wz = z - hx * s + hz * c;
        if (this.terrain.density(wx, SEA - 0.45, wz) > -0.2) { ok = false; break; }
      }
      if (ok) return new THREE.Vector3(x, SEA, z);
    }
    return null;
  }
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
    m.position.set(v.pos.x, SEA + 0.02 + Math.sin(time * 1.3 + v.phase) * 0.05, v.pos.z);
    m.rotation.set(Math.sin(time * 1.1 + v.phase) * 0.025, v.yaw, Math.sin(time * 0.9 + v.phase * 2) * 0.03, 'YXZ');
    const pd = m.userData.paddle;
    if (pd) pd.rotation.set(0.5 + Math.sin(v.paddleT || 0) * 0.5, 0, 0.5);
  }
  records() { return [...this.list.values()].map((v) => ({ id: v.id, sail: v.sail, p: [v.pos.x, SEA, v.pos.z], yaw: v.yaw })); }
}
