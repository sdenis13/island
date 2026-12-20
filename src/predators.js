// Predators: one for each kind of island, plus venomous vipers anywhere and sharks in the sea (most of all round the
// Coral Atoll). They roam near where they appeared; come too close and they chase you, and they give up when you
// get far enough away for long enough, when they tire, when you go too far from their patch, or when you stand by a
// burning fire. Host-simulated like the other creatures (src/mobs.js calls in here).
import * as THREE from 'three';
import { SEA } from './gen.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// speed: walking 4.5, sprinting 7.2, swimming 2.8 / 4.2 (Shift) for comparison.
//  aggro: how close you can get before it comes for you; lose: how far you must get (for loseT seconds) to shake it;
//  chaseMax: seconds before it tires; leash: furthest it will go from its patch; reach / wind / cool: the attack.
export const PREDATORS = {
  croc: { name: 'saltwater crocodile', hp: 130, speed: 2.6, charge: 4.6, swim: 5.2, radius: 0.9, height: 0.7, dmg: 30, reach: 1.9, wind: 0.45, cool: 1.8, aggro: 9, lose: 20, loseT: 1.5, chaseMax: 14, leash: 45, roam: 10, armour: 0.7, water: 'both', loot: { meatRaw: 4 } },
  komodo: { name: 'Komodo dragon', hp: 90, speed: 1.6, charge: 5.3, radius: 0.6, height: 0.6, dmg: 16, venom: { dps: 1.2, t: 10 }, reach: 1.6, wind: 0.4, cool: 1.5, aggro: 12, lose: 26, loseT: 1.5, chaseMax: 16, leash: 55, roam: 14, loot: { meatRaw: 3 } },
  boar: { name: 'wild boar', hp: 70, speed: 1.4, charge: 6.4, radius: 0.55, height: 0.9, dmg: 15, reach: 1.4, wind: 0.25, cool: 1.6, aggro: 10, lose: 24, loseT: 1.2, chaseMax: 9, leash: 45, roam: 12, loot: { meatRaw: 4 } },
  cassowary: { name: 'cassowary', hp: 60, speed: 1.5, charge: 8.2, radius: 0.45, height: 1.7, dmg: 20, reach: 1.6, wind: 0.3, cool: 1.4, aggro: 11, lose: 28, loseT: 1.2, chaseMax: 7, leash: 50, roam: 14, loot: { meatRaw: 3, feather: 3 } },
  hammerhead: { name: 'hammerhead shark', hp: 80, speed: 2.2, charge: 4.8, radius: 0.8, height: 0.6, dmg: 22, reach: 1.8, wind: 0.35, cool: 1.6, aggro: 14, lose: 26, loseT: 1.5, chaseMax: 18, leash: 70, roam: 16, water: 'only', loot: { fishRaw: 3 } },
  tiger: { name: 'tiger shark', hp: 110, speed: 2.4, charge: 5.2, radius: 0.9, height: 0.7, dmg: 30, reach: 2.0, wind: 0.4, cool: 1.8, aggro: 18, lose: 30, loseT: 1.5, chaseMax: 20, leash: 80, roam: 18, water: 'only', loot: { fishRaw: 4 } },
  coconut: { name: 'coconut crab', hp: 55, speed: 0.8, charge: 2.3, radius: 0.5, height: 0.45, dmg: 14, reach: 1.2, wind: 0.5, cool: 1.6, aggro: 5, lose: 11, loseT: 1.0, chaseMax: 12, leash: 25, roam: 8, armour: 0.75, loot: { crabRaw: 2 } },
  viper: { name: 'pit viper', hp: 10, speed: 0.6, charge: 3.4, radius: 0.3, height: 0.25, dmg: 8, venom: { dps: 2.5, t: 15 }, reach: 1.1, wind: 0.3, cool: 2.0, aggro: 4, lose: 9, loseT: 0.8, chaseMax: 5, leash: 15, roam: 5, loot: { meatRaw: 1 } },
};
export const PREDATOR_KINDS = Object.keys(PREDATORS);
export const SHARKS = { hammerhead: true, tiger: true };

// What lives where (island type -> [kind, how many near you]); sharks anywhere in the sea, many round the atoll.
const HABITAT = {
  mangrove: [['croc', 3]], jungle: [['komodo', 3]], rocky: [['boar', 3]], volcano: [['cassowary', 2]], wreck: [['coconut', 3]],
  atoll: [['shark', 7]], sandbar: [['shark', 2]],
};

// ---------------- the AI ----------------
const tmp = new THREE.Vector3();
export function predatorStep(mobs, m, def, dt, players, fires, events) {
  m.rest = Math.max(0, (m.rest || 0) - dt);
  if (!m.home) m.home = m.pos.clone();
  const sharky = def.water === 'only';
  // who could it go for: the living, not on a raft; sharks only bother people in the water
  const canHunt = (p) => p.alive && !p.ride && (!sharky || p.water);
  const nearFire = (pos, r) => fires.some((f) => Math.hypot(f.x - pos.x, f.z - pos.z) < r);
  let target = m.aggro ? players.find((p) => p.id === m.aggro) : null;
  if (m.provoked && !target) { // hit: turn on whoever is nearest
    let best = Infinity;
    for (const p of players) if (canHunt(p)) { const d = p.pos.distanceTo(m.pos); if (d < best && d < 25) { best = d; target = p; } }
    if (target) startChase(mobs, m, target);
    m.provoked = false;
  }
  if (!target && m.rest <= 0) {
    let best = def.aggro;
    for (const p of players) {
      if (!canHunt(p) || nearFire(p.pos, 7)) continue;
      const d = p.pos.distanceTo(m.pos);
      if (d < best) { best = d; target = p; }
    }
    if (target) startChase(mobs, m, target);
  }
  let goal = null, speed = def.speed;
  if (target) {
    const d = target.pos.distanceTo(m.pos);
    m.chase += dt;
    m.calm = d > def.lose ? m.calm + dt : 0;
    const why = !canHunt(target) ? 'gone' : m.calm > def.loseT ? 'outran' : m.chase > def.chaseMax && d > def.reach + 1 ? 'tired' : m.pos.distanceTo(m.home) > def.leash ? 'leash' : nearFire(target.pos, 7) ? 'fire' : '';
    if (why) {
      m.aggro = null; m.fly = 0; m.rest = why === 'tired' ? 6 : 3; m.wind = 0;
      target = null;
    } else {
      goal = target.pos; speed = def.charge;
      if (sharky || (def.water && m.inWater)) speed = def.swim || def.charge;
      // close enough: wind up, then strike if still in reach
      if (d < def.reach + def.radius * 0.5 && m.cool <= 0 && m.wind <= 0 && !mobs.wallBetween(m, def, target.pos)) m.wind = def.wind;
    }
  }
  if (m.wind > 0) { // the lunge: it keeps coming as it strikes, so walking away doesn't save you
    m.wind -= dt; speed *= 1.1;
    if (m.wind <= 0) {
      m.cool = def.cool; m.anim = 1;
      if (target && target.pos.distanceTo(m.pos) < def.reach + def.radius * 0.5 + 0.9 && !mobs.wallBetween(m, def, target.pos)) events.push({ to: target.id, dmg: def.dmg, from: [m.pos.x, m.pos.z], by: m.type, venom: def.venom });
    }
  }
  if (!target) { // potter about its patch; head back if it strayed
    if (m.pos.distanceTo(m.home) > def.roam * 1.5) goal = m.home;
    else { goal = mobs.wanderGoal(m, def.roam * 0.5); if (sharky || m.inWater) speed = def.speed * 1.4; }
    if (m.type === 'viper' && mobs.rand() < 0.995) { m.coiled = true; speed = 0; } else m.coiled = false; // mostly lies still
  }
  // keep away from burning fires
  for (const f of fires) {
    const fd = Math.hypot(f.x - m.pos.x, f.z - m.pos.z);
    if (fd < 7) { goal = tmp.set(m.pos.x - f.x, 0, m.pos.z - f.z).normalize().multiplyScalar(4).add(m.pos).clone(); speed = def.charge * 0.7; break; }
  }
  const moved = target && !sharky ? mobs.navigate(m, goal, speed, dt) : mobs.step(m, goal, speed, dt); // chasing: round walls, in through open doors (src/nav.js)
  if (!moved && goal && !target) m.wander = null;
  if (!Number.isFinite(m.pos.x + m.pos.y + m.pos.z)) mobs.remove(m.id);
}
function startChase(mobs, m, target) {
  m.aggro = target.id; m.chase = 0; m.calm = 0; m.fly = 1;
  mobs.onAggro?.(m, target);
}

// Moving through water: sharks swim (never ashore), crocodiles float at the surface or walk. Returns null when
// this isn't a water animal, otherwise whether the move worked.
export function waterMove(mobs, m, nx, nz) {
  const def = PREDATORS[m.type];
  if (!def?.water) return null;
  const floor = mobs.gen.height(nx, nz);
  if (def.water === 'only') {
    if (floor > SEA - 1.4) return false;
    m.pos.x = nx; m.pos.z = nz;
    const want = m.aggro ? SEA - 0.45 : Math.max(floor + 0.8, SEA - 1.1); // fin breaks the surface when it hunts
    m.pos.y += (want - m.pos.y) * 0.1;
    return true;
  }
  // crocodile: in deep enough water it swims at the surface; otherwise it walks
  if (floor < SEA - 0.45) {
    if (mobs.build.pieces.size && mobs.build.pointInside(nx, SEA, nz)) return false;
    m.pos.x = nx; m.pos.z = nz; m.pos.y = SEA - 0.42; m.inWater = true;
    return true;
  }
  m.inWater = false;
  return null; // walk it like a land animal
}

// ---------------- spawning ----------------
function nearIsland(gen, pos) {
  let best = null, bd = Infinity;
  for (const i of gen.islands) { const d = Math.hypot(i.x - pos.x, i.z - pos.z) / i.r; if (d < 1.8 && d < bd) { bd = d; best = i; } }
  return best;
}
export function spawnPredators(mobs, players, id) {
  const count = (pred, p, r) => { let n = 0; for (const m of mobs.list.values()) if (pred(m.type) && m.pos.distanceTo(p.pos) < r) n++; return n; };
  for (const p of players) {
    if (!p.alive) continue;
    const isl = mobs.gen.islandAt(p.pos.x, p.pos.z) || nearIsland(mobs.gen, p.pos), type = isl?.type; // out at sea: the island you're near
    const place = (minR, maxR, ok) => {
      for (let k = 0; k < 18; k++) {
        const a = mobs.rand() * Math.PI * 2, r = minR + mobs.rand() * (maxR - minR);
        const x = p.pos.x + Math.cos(a) * r, z = p.pos.z + Math.sin(a) * r, h = mobs.gen.height(x, z);
        if (ok(h, x, z)) return { x, z, h };
      }
      return null;
    };
    for (const [kind, cap] of HABITAT[type] || []) {
      if (kind === 'shark') continue;
      if (count((t) => t === kind, p, 70) >= cap || mobs.rand() > 0.5) continue;
      const def = PREDATORS[kind];
      const s = place(30, 60, (h, x, z) => mobs.gen.islandAt(x, z)?.type === type && (kind === 'croc' ? h < SEA + 0.6 && h > SEA - 2.5 : h > SEA + 0.8 && (kind !== 'cassowary' || h < isl.peak * 0.6)));
      if (s) mobs.make(id(), kind, s.x, kind === 'croc' && s.h < SEA - 0.45 ? SEA - 0.42 : s.h, s.z);
      void def;
    }
    // sharks: a lot round the atoll, a couple round sandbars, the odd one anywhere you swim in deep water
    const sharkCap = (HABITAT[type] || []).find(([k]) => k === 'shark')?.[1] ?? (p.water ? 1 : 0);
    if (sharkCap && count((t) => SHARKS[t], p, 80) < sharkCap && mobs.rand() < (type === 'atoll' ? 0.7 : 0.25)) {
      const s = place(28, 65, (h) => h < SEA - 2);
      if (s) mobs.make(id(), mobs.rand() < 0.5 ? 'hammerhead' : 'tiger', s.x, Math.max(s.h + 0.8, SEA - 1.1), s.z);
    }
    // vipers: on any island, in the grass, now and then
    if (isl && !p.water && mobs.gen.height(p.pos.x, p.pos.z) > SEA && count((t) => t === 'viper', p, 55) < 1 && mobs.rand() < 0.12) {
      const s = place(14, 34, (h, x, z) => h > SEA + 1 && mobs.gen.islandAt(x, z));
      if (s) mobs.make(id(), 'viper', s.x, s.h, s.z);
    }
  }
}

// ---------------- the models ----------------
const lam = (c, flat = false) => new THREE.MeshLambertMaterial({ color: c, flatShading: flat });
// rounded boxes: soft bodies and limbs rather than hard blocks (tiny bits stay plain boxes)
const box = (w, h, d) => (Math.min(w, h, d) < 0.05 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.42));
// a leg on a hip pivot (swings with rotation.x)
function leg(mat, len, thick, x, y, z) {
  const piv = new THREE.Group(); piv.position.set(x, y, z);
  const l = new THREE.Mesh(box(thick, len, thick).translate(0, -len / 2, 0), mat); l.castShadow = true; piv.add(l);
  return piv;
}
// facing -z, feet at y = 0. userData: legs (pivots), tail, jaw, head, body, skin (flash), segs (snake)
export function predatorMesh(type) {
  const g = new THREE.Group(), u = { legs: [], pred: true };
  if (type === 'croc' || type === 'komodo') {
    const croc = type === 'croc';
    const skin = lam(croc ? 0x4a5a32 : 0x6b5e48), belly = lam(croc ? 0xb8b07a : 0x8a7b60), dark = lam(croc ? 0x2e3a1e : 0x4a4032);
    const L = croc ? 2.0 : 1.3, W = croc ? 0.55 : 0.36, H = croc ? 0.32 : 0.26, y0 = croc ? 0.28 : 0.3;
    const body = new THREE.Mesh(box(W, H, L), skin); body.position.y = y0 + H / 2; body.castShadow = true; g.add(body);
    const under = new THREE.Mesh(box(W * 0.9, 0.06, L * 0.95), belly); under.position.y = y0 + 0.03; g.add(under);
    if (croc) for (let i = 0; i < 9; i++) for (const x of [-0.12, 0.12]) { const sc = new THREE.Mesh(box(0.08, 0.07, 0.12), dark); sc.position.set(x, y0 + H + 0.03, -L / 2 + 0.15 + i * 0.21); g.add(sc); } // back scutes
    // head and jaws
    const head = new THREE.Group(); head.position.set(0, y0 + H * 0.55, -L / 2); g.add(head);
    const skull = new THREE.Mesh(box(W * 0.75, H * 0.65, croc ? 0.45 : 0.3).translate(0, 0, -0.15), skin); head.add(skull);
    const snout = new THREE.Mesh(box(W * (croc ? 0.45 : 0.55), H * 0.38, croc ? 0.6 : 0.24).translate(0, 0, croc ? -0.6 : -0.38), skin); snout.position.y = 0.04; head.add(snout);
    const jaw = new THREE.Group(); jaw.position.set(0, -0.06, -0.1); head.add(jaw);
    jaw.add(new THREE.Mesh(box(W * (croc ? 0.43 : 0.5), 0.06, croc ? 0.95 : 0.5).translate(0, -0.02, croc ? -0.42 : -0.24), belly));
    if (croc) for (let i = 0; i < 6; i++) for (const x of [-0.11, 0.11]) { const t = new THREE.Mesh(box(0.025, 0.06, 0.025), lam(0xf2ecd8)); t.position.set(x, 0.02, -0.4 - i * 0.09); head.add(t); } // teeth
    for (const x of [-1, 1]) { const e = new THREE.Mesh(box(0.07, 0.07, 0.07), lam(croc ? 0xd8c040 : 0x2a2018)); e.position.set(x * W * 0.3, H * 0.38, -0.12); head.add(e); }
    if (!croc) { const tongue = new THREE.Mesh(box(0.02, 0.01, 0.22).translate(0, 0, -0.11), lam(0xd8a020)); tongue.position.set(0, -0.02, -0.5); head.add(tongue); u.tongue = tongue; }
    // tail: three segments that sway
    const tail = new THREE.Group(); tail.position.set(0, y0 + H * 0.5, L / 2); g.add(tail);
    let seg = tail, tw = W * 0.8, th = H * 0.85;
    u.tailSegs = [];
    for (let i = 0; i < 3; i++) {
      const len = croc ? 0.55 : 0.45;
      const m = new THREE.Mesh(box(tw, th, len).translate(0, 0, len / 2), skin); seg.add(m);
      const next = new THREE.Group(); next.position.z = len; seg.add(next); u.tailSegs.push(seg);
      seg = next; tw *= 0.65; th *= 0.75;
    }
    const sx = W * 0.55, legLen = y0 + 0.05;
    for (const [x, z] of [[-sx, -L * 0.33], [sx, -L * 0.33], [-sx, L * 0.33], [sx, L * 0.33]]) { const l = leg(skin, legLen, croc ? 0.14 : 0.1, x, legLen, z); l.rotation.z = x > 0 ? -0.35 : 0.35; g.add(l); u.legs.push(l); }
    Object.assign(u, { head, jaw, body, skin });
  } else if (type === 'boar') {
    const skin = lam(0x4a3a2c), dark = lam(0x2a201a), tusk = lam(0xf0e8d0), snoutM = lam(0x8a6a5a);
    const body = new THREE.Mesh(box(0.55, 0.55, 1.0), skin); body.position.y = 0.62; body.castShadow = true; g.add(body);
    const ridge = new THREE.Mesh(box(0.12, 0.14, 0.9), dark); ridge.position.set(0, 0.95, -0.02); g.add(ridge); // bristly mane
    const head = new THREE.Group(); head.position.set(0, 0.62, -0.5); g.add(head);
    head.add(new THREE.Mesh(box(0.42, 0.42, 0.4).translate(0, 0, -0.18), skin));
    const snout = new THREE.Mesh(box(0.22, 0.2, 0.22).translate(0, -0.06, -0.48), snoutM); head.add(snout);
    for (const x of [-1, 1]) {
      const t = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.16, 4).rotateX(-0.6), tusk); t.position.set(x * 0.1, -0.1, -0.5); head.add(t);
      const ear = new THREE.Mesh(box(0.06, 0.14, 0.1), dark); ear.position.set(x * 0.15, 0.25, -0.05); ear.rotation.z = x * 0.3; head.add(ear);
      const e = new THREE.Mesh(box(0.05, 0.05, 0.05), lam(0x111111)); e.position.set(x * 0.13, 0.08, -0.38); head.add(e);
    }
    for (const [x, z] of [[-0.18, -0.35], [0.18, -0.35], [-0.18, 0.35], [0.18, 0.35]]) { const l = leg(dark, 0.4, 0.11, x, 0.4, z); g.add(l); u.legs.push(l); }
    const tail = new THREE.Group(); tail.position.set(0, 0.8, 0.5); tail.add(new THREE.Mesh(box(0.03, 0.03, 0.2).translate(0, 0, 0.1), dark)); g.add(tail);
    u.tailSegs = [tail];
    Object.assign(u, { head, body, skin });
  } else if (type === 'cassowary') {
    const feathers = lam(0x141414), blue = lam(0x2a6ad0), red = lam(0xd02020), casque = lam(0x8a6a3a), legM = lam(0x6a6a5a);
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1).scale(1, 0.85, 1.25), feathers); body.position.y = 1.05; body.castShadow = true; g.add(body);
    const neck = new THREE.Group(); neck.position.set(0, 1.25, -0.35); g.add(neck);
    neck.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.55, 6).translate(0, 0.27, 0), blue));
    const head = new THREE.Group(); head.position.y = 0.55; neck.add(head);
    head.add(new THREE.Mesh(box(0.11, 0.11, 0.16), blue));
    const c = new THREE.Mesh(box(0.06, 0.16, 0.14), casque); c.position.set(0, 0.12, 0.02); head.add(c);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.14, 4).rotateX(-Math.PI / 2), lam(0x222222)); beak.position.z = -0.14; head.add(beak);
    for (const x of [-0.035, 0.035]) { const w = new THREE.Mesh(box(0.04, 0.16, 0.04), red); w.position.set(x, -0.35, -0.04); neck.add(w); } // wattles
    for (const x of [-0.13, 0.13]) {
      const l = leg(legM, 0.82, 0.07, x, 0.82, 0.05); g.add(l); u.legs.push(l);
      const foot = new THREE.Mesh(box(0.08, 0.03, 0.2).translate(0, 0, -0.06), legM); foot.position.y = -0.82; l.add(foot);
    }
    Object.assign(u, { head: neck, body, skin: feathers });
  } else if (type === 'hammerhead' || type === 'tiger') {
    const hh = type === 'hammerhead';
    const skin = lam(hh ? 0x6a7a86 : 0x7a7460), belly = lam(0xd8d8d0), stripe = lam(0x4a4636);
    const L = hh ? 2.6 : 3.2;
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 2).scale(0.6, 0.6, L * 0.75), skin); body.position.y = 0; body.castShadow = true; g.add(body);
    const under = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1).scale(0.55, 0.35, L * 0.68), belly); under.position.y = -0.1; g.add(under);
    if (!hh) for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(box(0.62, 0.04, 0.08), stripe); s.position.set(0, 0.22, -0.6 + i * 0.25); s.rotation.y = 0.3; g.add(s); }
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 3).scale(0.25, 1, 1), skin); fin.position.set(0, 0.5, -0.1); fin.rotation.x = 0.35; g.add(fin); // the dorsal fin
    for (const x of [-1, 1]) { const pf = new THREE.Mesh(box(0.5, 0.04, 0.25), skin); pf.position.set(x * 0.4, -0.1, -0.5); pf.rotation.z = x * -0.3; g.add(pf); }
    const tail = new THREE.Group(); tail.position.set(0, 0, L * 0.38); g.add(tail);
    const t1 = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.6, 4).rotateX(Math.PI / 2).translate(0, 0, 0.3), skin); tail.add(t1);
    const up = new THREE.Mesh(box(0.04, 0.6, 0.16).translate(0, 0.3, 0), skin); up.position.set(0, 0, 0.58); up.rotation.x = 0.75; tail.add(up); // the tall upper lobe
    const lo = new THREE.Mesh(box(0.04, 0.32, 0.13).translate(0, -0.16, 0), skin); lo.position.set(0, 0, 0.58); lo.rotation.x = -0.6; tail.add(lo);
    const head = new THREE.Group(); head.position.z = -L * 0.38; g.add(head);
    if (hh) { const hammer = new THREE.Mesh(box(0.95, 0.1, 0.22), skin); head.add(hammer); for (const x of [-0.46, 0.46]) { const e = new THREE.Mesh(box(0.06, 0.06, 0.06), lam(0x111111)); e.position.x = x; head.add(e); } }
    else { head.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1).scale(1, 0.7, 1.1), skin)); }
    const jaw = new THREE.Group(); jaw.position.set(0, -0.15, -0.05); head.add(jaw);
    jaw.add(new THREE.Mesh(box(0.3, 0.06, 0.3).translate(0, 0, -0.1), belly));
    u.tailSegs = [tail];
    Object.assign(u, { head, jaw, body, skin, fin, swim: true });
  } else if (type === 'coconut') {
    const shell = lam(0x3a4a8a), orange = lam(0xc8682a), dark = lam(0x2a2a40);
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1).scale(1.1, 0.55, 0.9), shell); body.position.y = 0.32; body.castShadow = true; g.add(body);
    const abd = new THREE.Mesh(new THREE.IcosahedronGeometry(0.25, 1).scale(1, 0.7, 1), orange); abd.position.set(0, 0.28, 0.32); g.add(abd);
    const claws = [];
    for (const x of [-1, 1]) {
      const arm = new THREE.Group(); arm.position.set(x * 0.25, 0.32, -0.22); g.add(arm);
      arm.add(new THREE.Mesh(box(0.1, 0.1, 0.3).translate(0, 0, -0.15), shell));
      const claw = new THREE.Mesh(box(x < 0 ? 0.2 : 0.15, 0.14, 0.25).translate(0, 0, -0.42), orange); arm.add(claw);
      arm.rotation.y = x * 0.3; claws.push(arm);
    }
    for (let i = 0; i < 4; i++) for (const x of [-1, 1]) { const l = leg(dark, 0.3, 0.05, x * 0.3, 0.32, -0.1 + i * 0.12); l.rotation.z = x * -0.9; g.add(l); u.legs.push(l); }
    for (const x of [-0.06, 0.06]) { const st = new THREE.Mesh(box(0.025, 0.12, 0.025), dark); st.position.set(x, 0.48, -0.25); g.add(st); }
    Object.assign(u, { body, skin: shell, claws });
  } else if (type === 'viper') {
    const skin = lam(0x5a8a2a, false), band = lam(0x2a4a12);
    const segs = [];
    for (let i = 0; i < 12; i++) {
      const r = 0.055 * (1 - Math.abs(i - 4) / 14);
      const s = new THREE.Mesh(new THREE.SphereGeometry(r, 6, 4).scale(1, 0.8, 2.6), i % 3 === 0 ? band : skin); // overlapping, so it reads as one body
      s.position.set(0, r * 0.8, i * 0.12); s.castShadow = i % 2 === 0; g.add(s); segs.push(s);
    }
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4).scale(1.1, 0.7, 1.4), skin); head.position.set(0, 0.06, -0.1); g.add(head);
    for (const x of [-0.045, 0.045]) { const e = new THREE.Mesh(box(0.02, 0.02, 0.02), lam(0xd8c020)); e.position.set(x, 0.09, -0.14); g.add(e); }
    Object.assign(u, { segs, head, skin });
  }
  g.userData = u;
  return g;
}

// Animation for everyone (host and guests): walking legs, swaying tails, open jaws when striking.
export function renderPredator(m, g, dt, time) {
  const u = g.userData, angry = m.fly > 0, moving = !!m.moving;
  m.walkT = (m.walkT || 0) + dt * (angry ? 14 : 6);
  const sw = Math.sin(m.walkT + m.phase);
  u.legs?.forEach((l, i) => { l.rotation.x = moving ? sw * (i % 2 ? 0.6 : -0.6) * (i < 2 ? 1 : -1) : 0; });
  u.tailSegs?.forEach((s, i) => { s.rotation.y = Math.sin(m.walkT * 0.6 + i * 0.9 + m.phase) * (u.swim ? 0.35 : 0.18); });
  if (u.jaw) u.jaw.rotation.x = m.wind > 0 ? 0.55 : angry ? 0.12 + Math.max(0, Math.sin(time * 3)) * 0.1 : 0;
  if (u.tongue) u.tongue.visible = Math.sin(time * 5 + m.phase) > 0.6;
  if (u.claws) u.claws.forEach((c, i) => { c.rotation.x = m.wind > 0 ? -0.6 : angry ? Math.sin(time * 6 + i) * 0.2 - 0.2 : 0; });
  if (u.segs) { // the snake slithers: each segment follows a travelling wave; raises its head when angry
    u.segs.forEach((s, i) => { s.position.x = Math.sin(time * (moving ? 8 : 1.2) - i * 0.7 + m.phase) * (moving ? 0.07 : 0.02) * Math.min(1, i / 3); });
    u.head.position.y = angry ? 0.16 + (m.wind > 0 ? 0.06 : 0) : 0.06;
    u.head.position.z = m.wind > 0 ? -0.22 : -0.1;
  }
  if (u.swim) g.rotation.z = Math.sin(time * 1.3 + m.phase) * 0.05;
  if (u.skin) u.skin.emissive?.setRGB(m.flash, 0, 0);
}
