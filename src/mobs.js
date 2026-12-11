// Creatures: crawlers (come out of the sea at night and hunt players), crabs (beaches) and fish (shallow water).
// One player's game (the host) runs them and sends their state 10x a second; everyone else draws them smoothly.
// Players' attacks go to the host, which applies damage and announces kills; crawler bites go to the bitten player.
import * as THREE from 'three';
import { SEA } from './gen.js';
import { mulberry32 } from './noise.js';
import { PIECES } from './pieces.js';

export const MOB = {
  crawler: { hp: 40, speed: 3.1, radius: 0.55, height: 0.9, dmg: 12, breaks: 8 },
  brute: { hp: 150, speed: 2.4, radius: 0.9, height: 1.5, dmg: 25, breaks: 30 },   // leads raids, smashes walls
  crab: { hp: 5, speed: 2.6, radius: 0.3, height: 0.3 },
  fish: { hp: 5, speed: 1.8, radius: 0.3, height: 0.25 },
};
const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

// ---------- looks ----------
function crawlerMesh() {
  const g = new THREE.Group();
  const skin = new THREE.MeshLambertMaterial({ color: lin(0.2, 0.17, 0.26), flatShading: true });
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), skin);
  body.scale.set(1, 0.6, 1.25); body.position.y = 0.55; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), skin); head.position.set(0, 0.6, -0.65); g.add(head);
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 3, 2.2) });
  for (const x of [-0.12, 0.12]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), eyeMat); e.position.set(x, 0.68, -0.9); g.add(e); }
  g.userData.legs = [];
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -1 : 1, z = -0.4 + (i % 3) * 0.4;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.03, 0.75, 4).translate(0, -0.37, 0), skin);
    leg.position.set(side * 0.45, 0.6, z); leg.rotation.z = side * 0.8;
    g.add(leg); g.userData.legs.push(leg);
  }
  g.userData.body = body; g.userData.skin = skin;
  return g;
}
function bruteMesh() {
  const g = crawlerMesh();
  g.scale.setScalar(1.7);
  g.userData.skin.color.copy(lin(0.32, 0.12, 0.12));
  const spikeMat = new THREE.MeshLambertMaterial({ color: lin(0.75, 0.7, 0.6), flatShading: true });
  for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.28, 4), spikeMat); s.position.set(0, 0.85, -0.4 + i * 0.2); s.rotation.x = -0.3; g.add(s); }
  return g;
}
function crabMesh() {
  const g = new THREE.Group();
  const shell = new THREE.MeshLambertMaterial({ color: lin(0.85, 0.36, 0.18), flatShading: true });
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0), shell); body.scale.set(1.3, 0.5, 1); body.position.y = 0.14; body.castShadow = true; g.add(body);
  for (const x of [-0.24, 0.24]) { const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.08, 0), shell); c.position.set(x, 0.15, -0.2); g.add(c); }
  g.userData.legs = [];
  for (let i = 0; i < 6; i++) { const side = i < 3 ? -1 : 1; const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 3).translate(0, -0.1, 0), shell); leg.position.set(side * 0.2, 0.15, -0.08 + (i % 3) * 0.08); leg.rotation.z = side * 0.9; g.add(leg); g.userData.legs.push(leg); }
  g.userData.skin = shell;
  return g;
}
function fishMesh(rand) {
  const g = new THREE.Group();
  const c = [lin(0.95, 0.65, 0.15), lin(0.3, 0.6, 0.95), lin(0.9, 0.35, 0.45)][Math.floor(rand() * 3)];
  const skin = new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), skin); body.scale.set(0.55, 0.8, 1.6); g.add(body);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.18, 3).rotateX(-Math.PI / 2), skin); tail.position.z = 0.3; g.add(tail);
  g.userData.tail = tail; g.userData.skin = skin;
  return g;
}

export class Mobs {
  constructor(scene, gen, terrain, build) {
    this.scene = scene; this.gen = gen; this.terrain = terrain; this.build = build;
    this.list = new Map(); // id -> mob
    this.rand = mulberry32((Math.random() * 1e9) >>> 0);
    this.seq = 0; this.spawnT = 0; this.sendT = 0;
    this.dying = []; // killed creatures roll over and sink for a moment instead of vanishing
  }
  make(id, type, x, y, z) {
    const m = { id, type, pos: new THREE.Vector3(x, y, z), yaw: this.rand() * 6.28, hp: MOB[type].hp, anim: 0, buf: [], phase: this.rand() * 6, cool: 0, wind: 0, flash: 0, target: null, wander: null, flee: 0 };
    m.mesh = type === 'crawler' ? crawlerMesh() : type === 'brute' ? bruteMesh() : type === 'crab' ? crabMesh() : fishMesh(this.rand);
    this.scene.add(m.mesh);
    this.list.set(id, m);
    return m;
  }
  remove(id) {
    const m = this.list.get(id);
    if (!m) return;
    this.scene.remove(m.mesh);
    m.mesh.traverse((o) => o.geometry?.dispose());
    this.list.delete(id);
  }
  // Killed: keep the body for a moment (it rolls over and sinks into the ground), then remove it.
  kill(id) {
    const m = this.list.get(id);
    if (!m) return;
    this.list.delete(id);
    this.dying.push({ mesh: m.mesh, t: 0, y: m.mesh.position.y });
  }
  clear() { for (const id of [...this.list.keys()]) this.remove(id); }

  // Ground under a creature: terrain from the voxel data (works anywhere, not just near us) plus built floors.
  ground(x, z, nearY) {
    const t = this.terrain;
    let g = null;
    for (let y = nearY + 1.4; y >= nearY - 4; y -= 0.25) {
      if (t.density(x, y, z) > 0) { // refine between y and y + 0.25
        let lo = y, hi = y + 0.25;
        for (let k = 0; k < 4; k++) { const mid = (lo + hi) / 2; if (t.density(x, mid, z) > 0) lo = mid; else hi = mid; }
        g = lo; break;
      }
    }
    if (g === null) g = nearY - 4;
    if (this.build.pieces.size) g = Math.max(g, this.build.groundAt(x, nearY + 1.2, z, 2.5, 0.2));
    return g;
  }
  blocked(m, x, z, y) {
    const h = MOB[m.type].height;
    if (this.build.pieces.size && (this.build.pointInside(x, y + h * 0.6, z) || this.build.pointInside(x, y + h, z))) return true;
    return this.terrain.density(x, y + Math.max(0.6, h), z) > 0; // a step too high (e.g. a 1 m cube)
  }

  // ---------------- host: the simulation ----------------
  // players: [{ id, pos, alive, ride }]; fires: [Vector3]; night 0..1. Returns damage events [{ to, dmg, from }].
  simulate(dt, players, fires, night, hostId) {
    const events = [];
    this.spawnT -= dt;
    if (this.spawnT <= 0) { this.spawnT = 1.5; this.spawnAround(players, night, hostId); }
    for (const m of [...this.list.values()]) {
      const def = MOB[m.type];
      // despawn when no player is near, fish that ended up ashore, crawlers that made it back to sea at dawn
      let nearest = null, nd = Infinity;
      for (const p of players) { if (!p.alive) continue; const d = m.pos.distanceTo(p.pos); if (d < nd) { nd = d; nearest = p; } }
      if (nd > 95 || ((m.type === 'crawler' || m.type === 'brute') && night < 0.25 && m.pos.y < SEA - 1.2)) { this.remove(m.id); continue; }
      m.cool -= dt; m.flash = Math.max(0, m.flash - dt * 3);
      let goal = null, speed = def.speed;
      if (m.type === 'crawler' || m.type === 'brute') this.traps(m, dt, events);
      if (!this.list.has(m.id)) continue;
      if (m.raid && night >= 0.25) {
        // Raiders go for the chosen weak point of the base, then for the player; whatever blocks them gets smashed.
        const pc = this.build.pieces.get(m.raid.piece);
        const target = players.find((p) => p.id === m.raid.player && p.alive) || nearest;
        goal = pc ? pc.center : target ? target.pos : null;
        if (pc && this.distToPiece(m, pc) < def.radius + 0.6) { speed = 0; this.smash(m, pc, dt); }
        if (target && m.pos.distanceTo(target.pos) < 1.6 && m.cool <= 0 && m.wind <= 0) m.wind = 0.45;
        if (m.wind > 0) {
          m.wind -= dt; speed = 0;
          if (m.wind <= 0) { m.cool = 1.4; m.anim = 1; if (target && m.pos.distanceTo(target.pos) < 2.2) events.push({ to: target.id, dmg: def.dmg, from: [m.pos.x, m.pos.z] }); }
        }
        const moved = this.step(m, goal, speed, dt);
        if (!moved && speed > 0) { // blocked: break through
          const f = this.build.pieceAt(m.pos.x - Math.sin(m.yaw) * (def.radius + 0.4), m.pos.y + def.height * 0.6, m.pos.z - Math.cos(m.yaw) * (def.radius + 0.4));
          if (f) this.smash(m, f, dt);
          else m.yaw += (this.rand() < 0.5 ? 1 : -1) * 0.9; // blocked by the ground: try another way
        }
        if (!Number.isFinite(m.pos.x + m.pos.y + m.pos.z)) this.remove(m.id);
        continue;
      }
      if (m.type === 'crawler' || m.type === 'brute') {
        if (night < 0.25) { goal = this.seaward(m); speed *= 1.2; } // dawn: back into the sea
        else if (nearest && nd < 45 && !nearest.ride) {
          goal = nearest.pos;
          // keep away from campfires
          for (const f of fires) { const d = Math.hypot(f.x - m.pos.x, f.z - m.pos.z); if (d < 8) { const away = new THREE.Vector3(m.pos.x - f.x, 0, m.pos.z - f.z).normalize(); goal = m.pos.clone().addScaledVector(away, 4); break; } }
          // bite
          if (nd < 1.5 && goal === nearest.pos && m.cool <= 0) {
            if (m.wind <= 0) m.wind = 0.45;
          }
        } else goal = this.wanderGoal(m, 10);
        if (m.wind > 0) {
          m.wind -= dt; speed = 0;
          if (m.wind <= 0) { m.cool = 1.4; m.anim = 1; if (nearest && m.pos.distanceTo(nearest.pos) < 2.0) events.push({ to: nearest.id, dmg: def.dmg, from: [m.pos.x, m.pos.z] }); }
        }
      } else if (m.type === 'crab') {
        if (nearest && nd < 4) { m.flee = 1.5; m.fleeFrom = nearest.pos.clone(); }
        if (m.flee > 0) { m.flee -= dt; goal = m.pos.clone().add(m.pos.clone().sub(m.fleeFrom).setY(0).normalize().multiplyScalar(3)); }
        else { goal = this.wanderGoal(m, 5); speed *= 0.4; }
      } else if (m.type === 'fish') {
        if (nearest && nd < 3) { m.flee = 1; m.fleeFrom = nearest.pos.clone(); }
        if (m.flee > 0) { m.flee -= dt; goal = m.pos.clone().add(m.pos.clone().sub(m.fleeFrom).setY(0).normalize().multiplyScalar(3)); speed *= 2.2; }
        else goal = this.wanderGoal(m, 6);
      }
      this.step(m, goal, speed, dt);
      if (!Number.isFinite(m.pos.x + m.pos.y + m.pos.z)) this.remove(m.id); // safety net
    }
    return events;
  }
  wanderGoal(m, r) {
    if (!m.wander || m.pos.distanceTo(m.wander) < 0.8 || this.rand() < 0.003) {
      const a = this.rand() * Math.PI * 2;
      m.wander = new THREE.Vector3(m.pos.x + Math.cos(a) * r, m.pos.y, m.pos.z + Math.sin(a) * r);
    }
    return m.wander;
  }
  seaward(m) {
    const isl = this.gen.islandAt(m.pos.x, m.pos.z);
    if (!isl) return this.wanderGoal(m, 8);
    const d = new THREE.Vector3(m.pos.x - isl.x, 0, m.pos.z - isl.z).normalize();
    return m.pos.clone().addScaledVector(d, 10);
  }
  // Raider damage to a building piece (the game sends it to the server).
  smash(m, pc, dt) {
    m.smashing = true;
    this.onPieceDamage?.(pc, MOB[m.type].breaks * dt, m);
  }
  distToPiece(m, pc) {
    const x = Math.max(pc.min.x, Math.min(m.pos.x, pc.max.x)), z = Math.max(pc.min.z, Math.min(m.pos.z, pc.max.z));
    return Math.hypot(x - m.pos.x, z - m.pos.z);
  }
  // Spike and fire traps hurt creatures standing on them, and wear out.
  traps(m, dt, events) {
    if (!this.build.pieces.size) return;
    for (const id of this.build.near(m.pos.x - 1, m.pos.z - 1, m.pos.x + 1, m.pos.z + 1)) {
      const pc = this.build.pieces.get(id), dps = PIECES[pc.t].trap;
      if (!dps || Math.abs(m.pos.y - pc.p.y) > 1 || m.pos.x < pc.min.x - 0.3 || m.pos.x > pc.max.x + 0.3 || m.pos.z < pc.min.z - 0.3 || m.pos.z > pc.max.z + 0.3) continue;
      m.flash = 1;
      this.onPieceDamage?.(pc, 4 * dt, null);
      const type = m.type;
      if (this.damage(m.id, dps * dt)) { events.push({ kill: m.id, type }); return; }
    }
  }
  step(m, goal, speed, dt) {
    if (!goal) return false;
    const dx = goal.x - m.pos.x, dz = goal.z - m.pos.z, d = Math.hypot(dx, dz);
    if (d > 0.05 && speed > 0) {
      const want = Math.atan2(-dx, -dz);
      let dy = want - m.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      m.yaw += Math.max(-5 * dt, Math.min(5 * dt, dy));
      const s = Math.min(speed * dt, d);
      const tryMove = (yaw) => {
        const nx = m.pos.x - Math.sin(yaw) * s, nz = m.pos.z - Math.cos(yaw) * s;
        if (m.type === 'fish') {
          const floor = this.gen.height(nx, nz);
          if (floor > SEA - 1.2) return false; // stay in the water
          m.pos.x = nx; m.pos.z = nz; m.pos.y = Math.max(floor + 0.5, Math.min(SEA - 0.6, (floor + SEA) / 2));
          return true;
        }
        if (this.blocked(m, nx, nz, m.pos.y)) return false;
        const gy = this.ground(nx, nz, m.pos.y);
        if (gy > m.pos.y + 0.65) return false;
        if (m.type === 'crab' && gy < SEA - 0.3) return false; // crabs stay on the beach
        m.pos.x = nx; m.pos.z = nz; m.pos.y = gy;
        return true;
      };
      const ok = tryMove(m.yaw) || (!m.raid && (tryMove(m.yaw + 0.9) || tryMove(m.yaw - 0.9)));
      if (!ok) m.wander = null;
      m.moving = ok;
      return ok;
    }
    m.moving = false;
    return true;
  }
  spawnAround(players, night, hostId) {
    const count = (type, p, r) => { let n = 0; for (const m of this.list.values()) if (m.type === type && m.pos.distanceTo(p.pos) < r) n++; return n; };
    let crawlers = 0; for (const m of this.list.values()) if (m.type === 'crawler') crawlers++;
    for (const p of players) {
      if (!p.alive) continue;
      const tryPlace = (minR, maxR, ok) => {
        for (let k = 0; k < 16; k++) {
          const a = this.rand() * Math.PI * 2, r = minR + this.rand() * (maxR - minR);
          const x = p.pos.x + Math.cos(a) * r, z = p.pos.z + Math.sin(a) * r, h = this.gen.height(x, z);
          if (ok(h, x, z)) return { x, z, h };
        }
        return null;
      };
      const id = () => `${hostId}-${++this.seq}`;
      if (count('crab', p, 40) < 4) { const s = tryPlace(15, 38, (h) => h > 0.3 && h < 2.2); if (s) this.make(id(), 'crab', s.x, s.h, s.z); }
      if (count('fish', p, 40) < 6) { const s = tryPlace(8, 38, (h) => h < -1.8 && h > -9); if (s) this.make(id(), 'fish', s.x, (s.h + SEA) / 2, s.z); }
      if (night > 0.6 && crawlers < 12 && count('crawler', p, 60) < 3) {
        // they walk up the sea floor out of the sea; far inland, they come out of the undergrowth instead
        const s = tryPlace(26, 50, (h) => h < -0.4 && h > -14) || (this.rand() < 0.35 ? tryPlace(35, 50, (h) => h > 1) : null);
        if (s) { this.make(id(), 'crawler', s.x, s.h, s.z); crawlers++; }
      }
    }
  }
  // A raid: crawlers and a brute gather out at sea (or the edge of the jungle) beyond the base's weakest point.
  startRaid(player, piece, count, hostId) {
    const dir = new THREE.Vector3(piece.center.x - player.pos.x, 0, piece.center.z - player.pos.z);
    if (dir.lengthSq() < 0.01) dir.set(Math.cos(this.rand() * 6.28), 0, Math.sin(this.rand() * 6.28));
    dir.normalize();
    let spot = null;
    for (let k = 0; k < 20 && !spot; k++) {
      const a = Math.atan2(dir.z, dir.x) + (this.rand() - 0.5) * 0.8, r = 32 + this.rand() * 12;
      const x = player.pos.x + Math.cos(a) * r, z = player.pos.z + Math.sin(a) * r, h = this.gen.height(x, z);
      if (h > -14) spot = { x, z };
    }
    if (!spot) return 0;
    const raid = { piece: piece.id, player: player.id };
    for (let i = 0; i < count; i++) {
      const x = spot.x + (this.rand() - 0.5) * 6, z = spot.z + (this.rand() - 0.5) * 6;
      const m = this.make(`${hostId}-${++this.seq}`, i === 0 ? 'brute' : 'crawler', x, this.gen.height(x, z), z);
      m.raid = { ...raid };
    }
    return count;
  }
  // Apply damage (host). Returns true if it died.
  damage(id, dmg) {
    const m = this.list.get(id);
    if (!m) return false;
    m.hp -= dmg; m.flash = 1;
    if (m.type !== 'crawler' && m.type !== 'brute') { m.flee = 2; }
    if (m.hp <= 0) { this.kill(id); return true; }
    return false;
  }
  state() {
    const out = [];
    for (const m of this.list.values()) out.push([m.id, m.type, +m.pos.x.toFixed(2), +m.pos.y.toFixed(2), +m.pos.z.toFixed(2), +m.yaw.toFixed(2), m.hp, m.flash > 0.5 ? 1 : 0, m.wind > 0 ? 1 : 0]);
    return out;
  }

  // ---------------- everyone else: follow the host ----------------
  applyState(list) {
    const seen = new Set(), now = performance.now();
    for (const e of list) {
      if (!Array.isArray(e) || !MOB[e[1]] || !e.slice(2, 6).every(Number.isFinite)) continue;
      const [id, type, x, y, z, yaw, hp, flash, wind] = e;
      seen.add(id);
      let m = this.list.get(id);
      if (!m) { m = this.make(id, type, x, y, z); m.yaw = yaw; }
      m.hp = hp; if (flash) m.flash = 1; m.wind = wind ? 0.3 : 0;
      m.buf.push({ t: now, x, y, z, yaw });
      if (m.buf.length > 12) m.buf.shift();
    }
    for (const id of [...this.list.keys()]) if (!seen.has(id)) this.remove(id);
  }
  // Became host: carry on from where everyone last saw the creatures.
  adopt() { for (const m of this.list.values()) { m.buf.length = 0; m.cool = 0.5; } }

  // Interpolate (non-host) and animate (everyone).
  render(dt, time, isHost) {
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      d.t += dt;
      const k = Math.min(1, d.t / 0.35);
      d.mesh.rotation.z = k * Math.PI * 0.9;                       // keel over
      d.mesh.position.y = d.y - Math.max(0, d.t - 0.5) * 0.8;       // then sink
      if (d.t > 1.4) { this.scene.remove(d.mesh); d.mesh.traverse((o) => o.geometry?.dispose()); this.dying.splice(i, 1); }
    }
    const renderT = performance.now() - 130;
    for (const m of this.list.values()) {
      if (!isHost && m.buf.length) {
        const b = m.buf;
        let s0 = b[0], s1 = b[b.length - 1];
        for (let i = 0; i < b.length - 1; i++) if (b[i].t <= renderT && b[i + 1].t >= renderT) { s0 = b[i]; s1 = b[i + 1]; break; }
        const k = s1.t > s0.t ? Math.max(0, Math.min(1, (renderT - s0.t) / (s1.t - s0.t))) : 1;
        const px = m.pos.x, pz = m.pos.z;
        m.pos.set(s0.x + (s1.x - s0.x) * k, s0.y + (s1.y - s0.y) * k, s0.z + (s1.z - s0.z) * k);
        let dy = s1.yaw - s0.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        m.yaw = s0.yaw + dy * k;
        m.moving = Math.hypot(m.pos.x - px, m.pos.z - pz) > 0.001;
        m.flash = Math.max(0, m.flash - dt * 3);
      }
      const g = m.mesh;
      g.position.copy(m.pos); g.rotation.y = m.yaw;
      m.phase += dt * (m.moving ? 14 : 2);
      if (g.userData.legs) g.userData.legs.forEach((l, i) => { l.rotation.x = Math.sin(m.phase + i * 1.7) * (m.moving ? 0.6 : 0.1); });
      if (g.userData.tail) { g.userData.tail.rotation.y = Math.sin(m.phase * 0.8) * 0.5; g.position.y += Math.sin(time * 2 + m.phase) * 0.03; }
      if (m.type === 'crawler' || m.type === 'brute') {
        const lunge = m.wind > 0 ? 0.25 : 0;
        g.userData.body.position.y = 0.55 + Math.sin(m.phase * 0.5) * 0.04;
        g.rotation.x = -lunge;
      }
      g.userData.skin.emissive?.setRGB(m.flash * 0.9, 0, 0);
    }
  }
  // Nearest creature in front of the eye within reach (for attacks).
  pick(eye, dir, reach) {
    let best = null, bd = Infinity;
    const v = new THREE.Vector3();
    for (const m of this.list.values()) {
      const def = MOB[m.type];
      v.set(m.pos.x, m.pos.y + def.height * 0.6, m.pos.z).sub(eye);
      const along = v.dot(dir);
      if (along < 0 || along > reach + def.radius) continue;
      const off = Math.sqrt(Math.max(0, v.lengthSq() - along * along));
      if (off < def.radius + 0.35 && along < bd) { bd = along; best = m; }
    }
    return best;
  }
}
