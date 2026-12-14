// Creatures: conch maidens (sea-folk that come out of the sea at night and hunt players; internally still "crawler",
// with the huge Matriarch as "brute"), crabs (beaches) and fish (shallow water).
// One player's game (the host) runs them and sends their state 10x a second; everyone else draws them smoothly.
// Players' attacks go to the host, which applies damage and announces kills; crawler bites go to the bitten player.
import * as THREE from 'three';
import { SEA } from './gen.js';
import { mulberry32 } from './noise.js';
import { PIECES } from './pieces.js';
import { PREDATORS, predatorMesh, predatorStep, spawnPredators, waterMove, renderPredator } from './predators.js';

export const MOB = {
  crawler: { name: 'conch maiden', hp: 45, speed: 3.0, radius: 0.7, height: 1.9, dmg: 12, breaks: 8, song: 1.1 },
  brute: { name: 'Matriarch', hp: 160, speed: 2.3, radius: 1.2, height: 3.0, dmg: 25, breaks: 30, song: 1.4 },   // leads raids, smashes walls
  crab: { name: 'crab', hp: 5, speed: 2.6, radius: 0.3, height: 0.3 },
  // fish: `wary` is how close you can get before they dart off (less if you move slowly), `loot` raw fish each
  fish: { name: 'reef fish', hp: 5, speed: 1.8, radius: 0.3, height: 0.25, fish: true, wary: 3, dart: 2.2, loot: 1 },
  grouper: { name: 'grouper', hp: 20, speed: 1.0, radius: 0.55, height: 0.5, fish: true, wary: 2.2, dart: 1.7, loot: 3, size: 2.6 },
  snapper: { name: 'snapper', hp: 10, speed: 2.2, radius: 0.35, height: 0.3, fish: true, wary: 4.8, dart: 2.4, loot: 2, size: 1.5 },
  // birds: peck about by day, run or fly off when you come near. The spear (or a bird trap) gets you their meat.
  fowl: { name: 'junglefowl', hp: 8, speed: 1.1, run: 5.2, radius: 0.3, height: 0.5, flee: 4.5, bird: true },
  pigeon: { name: 'pigeon', hp: 5, speed: 0.8, radius: 0.25, height: 0.35, flee: 5.5, bird: true, flies: true },
  piper: { name: 'sandpiper', hp: 4, speed: 1.5, radius: 0.2, height: 0.3, flee: 6.5, bird: true, flies: true },
};
export const BIRDS = ['fowl', 'pigeon', 'piper'];
for (const [k, d] of Object.entries(PREDATORS)) MOB[k] = { ...d, predator: true }; // src/predators.js
const SEAFOLK = { crawler: true, brute: true };
// Damage to a conch maiden depends on her shell: shut tight she barely feels it; singing (about to strike) she is open.
export const SHELL = { closed: 0.15, walking: 0.6, singing: 1.6 };
const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

// ---------- looks ----------
// A conch maiden: a woman's upper body in the opening of a big spiral conch shell, carried on six long spider-crab
// legs. Faces -z. userData: legs (swing to walk), body (the shell, bobs), maiden (pulls into the shell when hit),
// lid (the shell's door, shows when she's shut in), arms, head, eyes, skin (flashes when hit).
function conchMesh(matriarch) {
  const g = new THREE.Group();
  const shellCol = matriarch ? lin(0.36, 0.22, 0.34) : lin(0.93, 0.86, 0.74), lipCol = matriarch ? lin(0.75, 0.32, 0.4) : lin(0.97, 0.62, 0.6);
  const shellMat = new THREE.MeshLambertMaterial({ color: shellCol, flatShading: false });
  const lipMat = new THREE.MeshLambertMaterial({ color: lipCol, flatShading: false, side: THREE.DoubleSide });
  const legMat = new THREE.MeshLambertMaterial({ color: matriarch ? lin(0.3, 0.12, 0.14) : lin(0.62, 0.32, 0.24), flatShading: false });
  const skinMat = new THREE.MeshLambertMaterial({ color: matriarch ? lin(0.42, 0.55, 0.6) : lin(0.58, 0.78, 0.74), flatShading: false });
  const hairMat = new THREE.MeshLambertMaterial({ color: lin(0.1, 0.24, 0.16), flatShading: false, side: THREE.DoubleSide });
  const body = new THREE.Group(); body.position.y = 1.05; g.add(body);
  // the shell: a fat cone lying along the body, its point up and back, ringed by the spiral and studded with knobs
  const whorl = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.5, 9, 1).rotateX(Math.PI / 2 + 0.45), shellMat);
  whorl.position.set(0, 0.25, 0.45); whorl.castShadow = true; body.add(whorl);
  for (let i = 0; i < 4; i++) {
    const r = 0.56 - i * 0.12;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 4, 10), shellMat);
    ring.position.set(0, 0.25 + i * 0.12, 0.1 + i * 0.27); ring.rotation.x = 0.45; ring.rotation.z = i * 0.6; body.add(ring);
    for (let k = 0; k < (matriarch ? 7 : 5); k++) { // knobs / spines on the shoulder of each turn
      const a = (k / (matriarch ? 7 : 5)) * Math.PI * 2 + i, sp = new THREE.Mesh(new THREE.ConeGeometry(0.05, matriarch ? 0.32 : 0.16, 4), shellMat);
      sp.position.set(Math.cos(a) * r, 0.25 + i * 0.12 + Math.sin(a) * r * 0.9, 0.1 + i * 0.27); sp.lookAt(sp.position.clone().multiplyScalar(2)); sp.rotateX(Math.PI / 2); body.add(sp);
    }
  }
  // the flared opening, facing forward, pink inside
  const lip = new THREE.Mesh(new THREE.CircleGeometry(0.62, 10, 0, Math.PI * 1.4).rotateZ(-0.6), lipMat);
  lip.position.set(0, 0.12, -0.32); lip.rotation.y = Math.PI; body.add(lip);
  // the lid that shuts the opening when she pulls in
  const lid = new THREE.Mesh(new THREE.CircleGeometry(0.42, 9), new THREE.MeshLambertMaterial({ color: lin(0.42, 0.28, 0.18), flatShading: false, side: THREE.DoubleSide }));
  lid.position.set(0, 0.12, -0.3); lid.visible = false; body.add(lid);
  // the maiden herself
  const maiden = new THREE.Group(); maiden.position.set(0, 0.15, -0.3); body.add(maiden);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.6, 7).translate(0, 0.3, 0), skinMat); maiden.add(torso);
  const head = new THREE.Group(); head.position.set(0, 0.78, -0.02); maiden.add(head);
  head.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 1).scale(0.9, 1.1, 0.95), skinMat));
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.6, 2.4) });
  const eyes = [];
  for (const x of [-0.055, 0.055]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 4), eyeMat); e.position.set(x, 0.02, -0.13); head.add(e); eyes.push(e); }
  for (let i = 0; i < 9; i++) { // long kelp hair down her back
    const a = (i / 8 - 0.5) * 2.4, len = 0.55 + (i % 3) * 0.18;
    const strand = new THREE.Mesh(new THREE.PlaneGeometry(0.06, len).translate(0, -len / 2, 0), hairMat);
    strand.position.set(Math.sin(a) * 0.13, 0.1, 0.02 + Math.cos(a) * 0.08); strand.rotation.set(0.25, a, 0); head.add(strand);
  }
  if (matriarch) { // a crown of coral
    const coral = new THREE.MeshLambertMaterial({ color: lin(0.95, 0.42, 0.35), flatShading: false });
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, c = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.22, 4), coral); c.position.set(Math.cos(a) * 0.12, 0.2, Math.sin(a) * 0.12); c.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4); head.add(c); }
  }
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(side * 0.2, 0.55, 0); maiden.add(arm);
    arm.add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.55, 5).translate(0, -0.27, 0), skinMat));
    arm.rotation.set(-0.9, 0, side * 0.25); arms.push(arm);
  }
  // six long spider-crab legs: up and out from the shell, then a long shin down to the ground
  const legs = [];
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -1 : 1, z = -0.25 + (i % 3) * 0.32;
    const leg = new THREE.Group(); leg.position.set(side * 0.35, -0.05, z); body.add(leg);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.7, 5).translate(0, 0.35, 0), legMat);
    thigh.rotation.z = -side * 1.0; leg.add(thigh);
    const knee = new THREE.Group(); knee.position.set(side * 0.59, 0.38, 0); leg.add(knee);
    knee.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.012, 1.5, 5).translate(0, -0.75, 0), legMat));
    knee.rotation.z = side * 0.42;
    legs.push(leg);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { legs, body, maiden, lid, arms, head, eyes, eyeMat, skin: shellMat, skinMat, open: 1 };
  if (matriarch) g.scale.setScalar(1.6);
  return g;
}
function crabMesh() {
  const g = new THREE.Group();
  const shell = new THREE.MeshLambertMaterial({ color: lin(0.85, 0.36, 0.18), flatShading: false });
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 1), shell); body.scale.set(1.3, 0.5, 1); body.position.y = 0.14; body.castShadow = true; g.add(body);
  for (const x of [-0.24, 0.24]) { const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.08, 1), shell); c.position.set(x, 0.15, -0.2); g.add(c); }
  g.userData.legs = [];
  for (let i = 0; i < 6; i++) { const side = i < 3 ? -1 : 1; const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 3).translate(0, -0.1, 0), shell); leg.position.set(side * 0.2, 0.15, -0.08 + (i % 3) * 0.08); leg.rotation.z = side * 0.9; g.add(leg); g.userData.legs.push(leg); }
  g.userData.skin = shell;
  return g;
}
// A small bird, facing -z. userData: head (pecks), wings (flap in flight), legs, skin.
function birdMesh(type) {
  const g = new THREE.Group();
  const C = {
    fowl: { body: lin(0.62, 0.22, 0.08), wing: lin(0.45, 0.16, 0.06), head: lin(0.85, 0.45, 0.12), tail: lin(0.05, 0.22, 0.12), beak: lin(0.8, 0.72, 0.5), size: 1 },
    pigeon: { body: lin(0.52, 0.54, 0.6), wing: lin(0.42, 0.44, 0.5), head: lin(0.3, 0.45, 0.42), tail: lin(0.3, 0.31, 0.36), beak: lin(0.25, 0.22, 0.22), size: 0.7 },
    piper: { body: lin(0.66, 0.56, 0.42), wing: lin(0.46, 0.38, 0.28), head: lin(0.7, 0.6, 0.46), tail: lin(0.4, 0.33, 0.25), beak: lin(0.15, 0.13, 0.12), size: 0.55 },
  }[type];
  const m = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: false });
  const skin = m(C.body);
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), skin); body.scale.set(0.85, 0.85, 1.3); body.position.y = 0.3; body.castShadow = true; g.add(body);
  const head = new THREE.Group(); head.position.set(0, 0.42, -0.17); g.add(head);
  head.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.085, 1), m(C.head)));
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.025, type === 'piper' ? 0.2 : 0.08, 4).rotateX(-Math.PI / 2), m(C.beak)); beak.position.z = type === 'piper' ? -0.17 : -0.1; head.add(beak);
  if (type === 'fowl') { // red comb and wattle
    const red = m(lin(0.85, 0.06, 0.05));
    const comb = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.07, 0.1), red); comb.position.set(0, 0.08, -0.01); head.add(comb);
    const wat = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, 0.03), red); wat.position.set(0, -0.06, -0.06); head.add(wat);
  }
  const eyeM = m(lin(0.02, 0.02, 0.02));
  for (const x of [-0.06, 0.06]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.02), eyeM); e.position.set(x, 0.02, -0.05); head.add(e); }
  // tail: a tall arched fan on the junglefowl, short on the others
  const tailM = m(C.tail);
  if (type === 'fowl') for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.34, 0.08).translate(0, 0.17, 0), tailM); f.position.set((i - 1.5) * 0.03, 0.34, 0.18); f.rotation.x = 0.5 + i * 0.12; g.add(f); }
  else { const f = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.16).translate(0, 0, 0.08), tailM); f.position.set(0, 0.3, 0.18); f.rotation.x = -0.2; g.add(f); }
  const wings = [];
  for (const side of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(side * 0.13, 0.36, 0); g.add(w);
    w.add(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.025, 0.26).translate(side * 0.12, 0, 0.02), m(C.wing)));
    w.rotation.z = -side * 1.35; // folded down along the body
    wings.push(w);
  }
  const legM = m(type === 'fowl' ? lin(0.55, 0.5, 0.3) : lin(0.65, 0.35, 0.35)), legs = [];
  for (const x of [-0.05, 0.05]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 3).translate(0, -0.1, 0), legM); l.position.set(x, 0.2, 0); g.add(l); legs.push(l); }
  g.userData = { head, wings, legs, skin, bird: true };
  g.scale.setScalar(C.size * 1.15);
  return g;
}
function fishMesh(rand, type = 'fish') {
  const g = new THREE.Group();
  const c = type === 'grouper' ? lin(0.42, 0.36, 0.28) : type === 'snapper' ? lin(0.92, 0.32, 0.26) : [lin(0.95, 0.65, 0.15), lin(0.3, 0.6, 0.95), lin(0.9, 0.35, 0.45)][Math.floor(rand() * 3)];
  const skin = new THREE.MeshLambertMaterial({ color: c, flatShading: false });
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 1), skin); body.scale.set(0.55, 0.8, 1.6); g.add(body);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.18, 3).rotateX(-Math.PI / 2), skin); tail.position.z = 0.3; g.add(tail);
  g.userData.tail = tail; g.userData.skin = skin;
  if (type === 'grouper') { // heavy, blotchy, big-mouthed
    const lip = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 1), new THREE.MeshLambertMaterial({ color: lin(0.3, 0.25, 0.2) })); lip.position.set(0, -0.02, -0.25); lip.scale.set(1.3, 0.6, 0.6); g.add(lip);
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 3), skin); fin.position.set(0, 0.13, 0); g.add(fin);
  } else if (type === 'snapper') {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.14, 3), skin); fin.position.set(0, 0.12, 0.02); fin.rotation.x = 0.4; g.add(fin);
  }
  if (MOB[type]?.size) g.scale.setScalar(MOB[type].size);
  return g;
}

export class Mobs {
  constructor(scene, gen, terrain, build) {
    this.scene = scene; this.gen = gen; this.terrain = terrain; this.build = build;
    this.list = new Map(); // id -> mob
    this.rand = mulberry32((Math.random() * 1e9) >>> 0);
    this.seq = 0; this.spawnT = 0; this.sendT = 0;
    this.dying = []; // killed creatures roll over and sink for a moment instead of vanishing
    this.mode = 'normal'; // the story's ending: 'accord' (the sea-folk are friendly) or 'bane' (they're gone)
  }
  make(id, type, x, y, z) {
    const m = { id, type, pos: new THREE.Vector3(x, y, z), yaw: this.rand() * 6.28, hp: MOB[type].hp, anim: 0, buf: [], phase: this.rand() * 6, cool: 0, wind: 0, flash: 0, target: null, wander: null, flee: 0 };
    m.mesh = type === 'crawler' ? conchMesh(false) : type === 'brute' ? conchMesh(true) : type === 'crab' ? crabMesh() : MOB[type].bird ? birdMesh(type) : MOB[type].predator ? predatorMesh(type) : fishMesh(this.rand, type);
    m.fly = 0; m.peck = 0;
    m.closed = 0;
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
      if (def.predator) { // src/predators.js
        if (!def.water) this.traps(m, dt, events);
        if (this.list.has(m.id)) predatorStep(this, m, def, dt, players, fires, events);
        continue;
      }
      if (SEAFOLK[m.type]) {
        m.closed = Math.max(0, m.closed - dt);
        if (this.mode === 'accord') { this.friendly(m, dt, night, nearest, nd); continue; }
        if (m.closed > 0) { m.wind = 0; this.step(m, null, 0, dt); continue; } // shut in her shell: waits it out
      }
      if (m.type === 'crawler' || m.type === 'brute') this.traps(m, dt, events);
      if (!this.list.has(m.id)) continue;
      if (m.raid && night >= 0.25) {
        // Raiders go for the chosen weak point of the base, then for the player; whatever blocks them gets smashed.
        const pc = this.build.pieces.get(m.raid.piece);
        const target = players.find((p) => p.id === m.raid.player && p.alive) || nearest;
        goal = pc ? pc.center : target ? target.pos : null;
        if (pc && this.distToPiece(m, pc) < def.radius + 0.6) { speed = 0; this.smash(m, pc, dt); }
        if (target && m.pos.distanceTo(target.pos) < 1.6 + def.radius * 0.5 && m.cool <= 0 && m.wind <= 0) m.wind = def.song;
        if (m.wind > 0) {
          m.wind -= dt; speed = 0;
          if (m.wind <= 0) { m.cool = 1.4; m.anim = 1; if (target && m.pos.distanceTo(target.pos) < 2.2 + def.radius * 0.5) events.push({ to: target.id, dmg: def.dmg, from: [m.pos.x, m.pos.z], by: m.type }); }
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
        // They want the rare plants back: whoever carries specimens is the one they go for, from further away.
        let prey = null, best = Infinity;
        for (const p of players) {
          if (!p.alive || p.ride) continue;
          const d = m.pos.distanceTo(p.pos), spec = p.spec || 0;
          if (d < 45 + spec * 8 && d - spec * 15 < best) { best = d - spec * 15; prey = p; }
        }
        const pd = prey ? m.pos.distanceTo(prey.pos) : Infinity;
        if (night < 0.25) { goal = this.seaward(m); speed *= 1.2; } // dawn: back into the sea
        else if (prey) {
          goal = prey.pos;
          // keep away from campfires
          for (const f of fires) { const d = Math.hypot(f.x - m.pos.x, f.z - m.pos.z); if (d < 8) { const away = new THREE.Vector3(m.pos.x - f.x, 0, m.pos.z - f.z).normalize(); goal = m.pos.clone().addScaledVector(away, 4); break; } }
          // close enough: open up and sing, then strike (singing is when she can be hurt the most)
          if (pd < 1.5 + def.radius * 0.5 && goal === prey.pos && m.cool <= 0) {
            if (m.wind <= 0) m.wind = def.song;
          }
        } else goal = this.wanderGoal(m, 10);
        if (m.wind > 0) {
          m.wind -= dt; speed = 0;
          if (m.wind <= 0) { m.cool = 1.4; m.anim = 1; if (prey && m.pos.distanceTo(prey.pos) < 2.0 + def.radius * 0.5) events.push({ to: prey.id, dmg: def.dmg, from: [m.pos.x, m.pos.z], by: m.type }); }
        }
      } else if (m.type === 'crab') {
        if (nearest && nd < 4) { m.flee = 1.5; m.fleeFrom = nearest.pos.clone(); }
        if (m.flee > 0) { m.flee -= dt; goal = m.pos.clone().add(m.pos.clone().sub(m.fleeFrom).setY(0).normalize().multiplyScalar(3)); }
        else { goal = this.wanderGoal(m, 5); speed *= 0.4; }
      } else if (MOB[m.type].bird) {
        if (night > 0.6 && nd > 30 && !m.fly) { this.remove(m.id); continue; } // gone to roost (out of sight)
        if (this.birdStep(m, def, dt, nearest, nd)) continue;
        goal = m.goal; speed = m.run > 0 ? def.run || def.speed : def.speed;
      } else if (def.fish) {
        // they dart off when you come close: less close if you're quick (move slowly and they let you nearer)
        const wary = def.wary * (nearest?.quiet ? 0.55 : 1);
        if (nearest && nd < wary) { m.flee = 1; m.fleeFrom = nearest.pos.clone(); }
        if (m.flee > 0) { m.flee -= dt; goal = m.pos.clone().add(m.pos.clone().sub(m.fleeFrom).setY(0).normalize().multiplyScalar(3)); speed *= def.dart; }
        else goal = this.wanderGoal(m, 6);
      }
      this.step(m, goal, speed, dt);
      if (!Number.isFinite(m.pos.x + m.pos.y + m.pos.z)) this.remove(m.id); // safety net
    }
    return events;
  }
  // Birds. Returns true when it moved the bird itself (flying). Otherwise sets m.goal for a walk / run.
  birdStep(m, def, dt, nearest, nd) {
    if (m.fly > 0 && !m.flyTo) { m.fly = 0; m.pos.y = this.ground(m.pos.x, m.pos.z, m.pos.y + 1); } // (shouldn't happen: land)
    if (m.fly > 0) { // in the air: up, across, and down again at the landing spot
      const g = m.flyTo, dx = g.x - m.pos.x, dz = g.z - m.pos.z, d = Math.hypot(dx, dz);
      m.yaw = Math.atan2(-dx, -dz);
      const s = Math.min(d, 7 * dt);
      if (d > 0.05) { m.pos.x += (dx / d) * s; m.pos.z += (dz / d) * s; }
      const ground = this.gen.height(m.pos.x, m.pos.z), cruise = Math.max(ground, SEA) + 5;
      const landing = d < 6;
      const wantY = landing ? Math.max(ground, g.y) + (d / 6) * 2 : cruise;
      m.pos.y += (wantY - m.pos.y) * Math.min(1, dt * 2.5);
      m.moving = true;
      if (d < 0.3) { m.fly = 0; m.pos.y = this.ground(m.pos.x, m.pos.z, g.y + 1); m.goal = null; }
      return true;
    }
    if (nearest && nd < def.flee) { // startled
      if (def.flies) {
        for (let k = 0; k < 12; k++) {
          const a = Math.atan2(m.pos.z - nearest.pos.z, m.pos.x - nearest.pos.x) + (this.rand() - 0.5) * 2, r = 18 + this.rand() * 14;
          const x = m.pos.x + Math.cos(a) * r, z = m.pos.z + Math.sin(a) * r, h = this.gen.height(x, z);
          if (m.type === 'piper' ? h > 0.3 && h < 2.5 : h > 0.8) { m.fly = 1; m.flyTo = new THREE.Vector3(x, h, z); this.onFlush?.(m); return true; }
        }
      }
      m.run = 1.2;
      m.goal = m.pos.clone().add(m.pos.clone().sub(nearest.pos).setY(0).normalize().multiplyScalar(4));
      return false;
    }
    m.run = Math.max(0, (m.run || 0) - dt);
    m.peck -= dt;
    if (m.peck <= 0) m.peck = 1 + this.rand() * 4;
    if (m.peck < 0.6) { m.goal = null; return false; } // stop and peck
    if (!m.goal || m.pos.distanceTo(m.goal) < 0.4) m.goal = this.wanderGoal(m, 4);
    return false;
  }
  // After the Accord: the sea-folk stroll the beaches at night and sing now and then; they leave at dawn.
  friendly(m, dt, night, nearest, nd) {
    m.raid = null;
    let goal;
    if (night < 0.25) goal = this.seaward(m);
    else {
      goal = this.wanderGoal(m, 6);
      if (m.wind <= 0 && this.rand() < dt * 0.08) m.wind = 2.5; // a song
    }
    if (m.wind > 0) m.wind -= dt;
    this.step(m, m.wind > 0 ? null : goal, m.wind > 0 ? 0 : MOB[m.type].speed * 0.5, dt);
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
      if (this.damage(m.id, dps * dt, true)) { events.push({ kill: m.id, type }); return; }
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
        const wm = waterMove(this, m, nx, nz); // sharks and crocodiles in the water
        if (wm !== null) return wm;
        if (MOB[m.type].fish) {
          const floor = this.gen.height(nx, nz);
          if (floor > SEA - 1.2) return false; // stay in the water
          if (m.dk === undefined) m.dk = 0.2 + this.rand() * 0.6; // each swims at its own depth (part way to the bottom)
          const want = Math.max(floor + 0.4 + MOB[m.type].height, Math.min(SEA - 0.6, SEA + (floor - SEA) * m.dk));
          m.pos.x = nx; m.pos.z = nz; m.pos.y += (want - m.pos.y) * Math.min(1, dt * 1.5);
          return true;
        }
        if (this.blocked(m, nx, nz, m.pos.y)) return false;
        const gy = this.ground(nx, nz, m.pos.y);
        if (gy > m.pos.y + 0.65) return false;
        if (m.type === 'crab' && gy < SEA - 0.3) return false; // crabs stay on the beach
        if (MOB[m.type].bird && gy < SEA - 0.05) return false; // birds don't wade
        if (MOB[m.type].predator && !MOB[m.type].water && gy < SEA - 0.4) return false; // land predators stay out of the sea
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
    const count = (type, p, r) => { let n = 0; for (const m of this.list.values()) if ((m.type === type || (type === 'bird' && MOB[m.type].bird)) && m.pos.distanceTo(p.pos) < r) n++; return n; };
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
      // bigger fish further out and deeper: groupers near the bottom, snappers in the open water
      if (count('grouper', p, 50) < 2) { const s = tryPlace(12, 45, (h) => h < -6 && h > -19); if (s) this.make(id(), 'grouper', s.x, s.h + 1.2, s.z); }
      if (count('snapper', p, 50) < 3) { const s = tryPlace(10, 45, (h) => h < -3 && h > -14); if (s) this.make(id(), 'snapper', s.x, (s.h + SEA) / 2, s.z); }
      // birds by day, kinds by place: sandpipers on beaches, junglefowl in the woods, pigeons on rocks and hills
      if (night < 0.4 && count('bird', p, 45) < 4) {
        const s = tryPlace(14, 40, (h) => h > 0.5);
        if (s) {
          const isl = this.gen.islandAt(s.x, s.z)?.type || 'home', r = this.rand();
          const type = s.h < 2.4 ? 'piper' : isl === 'rocky' || isl === 'volcano' ? 'pigeon' : isl === 'atoll' || isl === 'wreck' || isl === 'sandbar' ? 'piper' : r < 0.6 ? 'fowl' : 'pigeon';
          this.make(id(), type, s.x, s.h, s.z);
        }
      }
      // more of them come for whoever carries the rare plants (none at all after the Bane)
      const spec = p.spec || 0;
      if (this.mode !== 'bane' && night > 0.6 && crawlers < 12 + spec * 2 && count('crawler', p, 60) < 3 + spec) {
        // they walk up the sea floor out of the sea; far inland, they come out of the undergrowth instead
        const s = tryPlace(26, 50, (h) => h < -0.4 && h > -14) || (this.rand() < 0.35 ? tryPlace(35, 50, (h) => h > 1) : null);
        if (s) { this.make(id(), 'crawler', s.x, s.h, s.z); crawlers++; }
      }
    }
    spawnPredators(this, players, () => `${hostId}-${++this.seq}`); // src/predators.js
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
  // raw: traps and fire burn whatever the shell is doing.
  damage(id, dmg, raw = false) {
    const m = this.list.get(id);
    if (!m) return false;
    if (SEAFOLK[m.type]) {
      if (this.mode === 'accord') return false; // friends now
      if (!raw) dmg *= m.closed > 0 ? SHELL.closed : m.wind > 0 ? SHELL.singing : SHELL.walking;
    }
    if (MOB[m.type].predator) { dmg *= MOB[m.type].armour || 1; m.provoked = true; } // tough hides; and now it's angry
    m.hp -= dmg; m.flash = 1;
    if (!SEAFOLK[m.type] && !MOB[m.type].predator) { m.flee = 2; }
    if (m.hp <= 0) { this.kill(id); return true; }
    if (SEAFOLK[m.type] && !raw) { m.closed = m.type === 'brute' ? 1.4 : 2.2; m.wind = 0; } // pulls into her shell
    return false;
  }
  state() {
    const out = [];
    for (const m of this.list.values()) out.push([m.id, m.type, +m.pos.x.toFixed(2), +m.pos.y.toFixed(2), +m.pos.z.toFixed(2), +m.yaw.toFixed(2), m.hp, m.flash > 0.5 ? 1 : 0, m.wind > 0 ? 1 : 0, m.closed > 0 ? 1 : 0, m.fly > 0 ? 1 : 0]);
    return out;
  }

  // ---------------- everyone else: follow the host ----------------
  applyState(list) {
    const seen = new Set(), now = performance.now();
    for (const e of list) {
      if (!Array.isArray(e) || !MOB[e[1]] || !e.slice(2, 6).every(Number.isFinite)) continue;
      const [id, type, x, y, z, yaw, hp, flash, wind, closed, fly] = e;
      seen.add(id);
      let m = this.list.get(id);
      if (!m) { m = this.make(id, type, x, y, z); m.yaw = yaw; }
      m.hp = hp; if (flash) m.flash = 1; m.wind = wind ? 0.3 : 0; m.closed = closed ? 0.3 : 0; m.fly = fly ? 1 : 0;
      m.buf.push({ t: now, x, y, z, yaw });
      if (m.buf.length > 12) m.buf.shift();
    }
    for (const id of [...this.list.keys()]) if (!seen.has(id)) this.remove(id);
  }
  // Became host: carry on from where everyone last saw the creatures.
  // We just became the host: the creatures were only being drawn here until now, so give them what the old host
  // kept to itself (where a flying bird was heading, for one).
  adopt() {
    for (const m of this.list.values()) {
      m.buf.length = 0; m.cool = 0.5; m.goal = null;
      if (m.fly > 0 && !m.flyTo) {
        const x = m.pos.x - Math.sin(m.yaw) * 12, z = m.pos.z - Math.cos(m.yaw) * 12;
        m.flyTo = new THREE.Vector3(x, Math.max(this.gen.height(x, z), SEA), z);
      }
    }
  }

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
      if (g.userData.bird) this.renderBird(m, g, dt, time);
      if (g.userData.pred) renderPredator(m, g, dt, time);
      if (SEAFOLK[m.type]) this.renderSeafolk(m, g, dt, time);
      else g.userData.skin.emissive?.setRGB(m.flash * 0.9, 0, 0);
    }
  }
  renderBird(m, g, dt, time) {
    const u = g.userData, flying = m.fly > 0;
    const flap = flying ? Math.sin(time * 26 + m.phase) * 0.9 : 0;
    u.wings.forEach((w, i) => { const side = i ? 1 : -1; w.rotation.z = flying ? side * (0.1 + flap) : -side * 1.35; });
    u.legs.forEach((l) => { l.visible = !flying; });
    // pecking at the ground when standing still
    const peck = !flying && !m.moving ? Math.max(0, Math.sin(time * 9 + m.phase * 3)) : 0;
    u.head.rotation.x = -peck * 1.1;
    u.head.position.y = 0.42 - peck * 0.12;
    g.rotation.x = flying ? -0.15 : 0;
  }
  renderSeafolk(m, g, dt, time) {
    const u = g.userData, singing = m.wind > 0, friend = this.mode === 'accord';
    if (singing && !m.wasSinging) this.onSing?.(m, friend);
    m.wasSinging = singing;
    u.open += ((m.closed > 0 ? 0 : 1) - u.open) * Math.min(1, dt * 9);
    u.maiden.scale.setScalar(0.2 + 0.8 * u.open);
    u.maiden.position.z = -0.3 + (1 - u.open) * 0.45;
    u.lid.visible = u.open < 0.4;
    u.body.position.y = 1.05 + Math.sin(m.phase * 0.5) * 0.04 - (1 - u.open) * 0.25; // hunkers down when shut
    const raise = singing ? 1 : 0;
    u.arms.forEach((a, i) => { a.rotation.x += ((-0.9 - raise * 1.7 + Math.sin(time * 3 + i) * 0.1 * raise) - a.rotation.x) * Math.min(1, dt * 6); });
    u.head.rotation.x += ((raise ? -0.45 : 0.05) - u.head.rotation.x) * Math.min(1, dt * 6);
    const glow = friend ? 1.6 : singing ? 3.2 : 2.2;
    u.eyeMat.color.setRGB(0.3 * glow, glow, glow * 0.95);
    g.rotation.x = singing && !friend ? -0.12 : 0;
    if (friend) u.skin.emissive.setRGB(0.04 + m.flash * 0.5, 0.2 + Math.sin(time * 1.5 + m.phase) * 0.06, 0.18);
    else u.skin.emissive.setRGB(m.flash * 0.9, 0, 0);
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
