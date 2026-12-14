// Under the sea: the dive set (tank, mask and fins) and its air, the speargun and its bolts, loot boxes washed up
// on the beaches and sunken chests on the sea floor, and the sunken tender off the Wreck Islets (its dive locker gives
// every player one dive set; its hold holds machinery crates with parts for the windmill and the compressor).
//
// Loot boxes, sunken chests and cargo crates are vegetation items (src/vegetation.js): they have ids, the server
// remembers when one was opened, and they come back after 45 minutes like a cut tree. What's inside is rolled by
// whoever opens it. Bolts are simulated by the shooter (friends see them fly); hits go to the host like spear hits.
import * as THREE from 'three';
import { SEA } from './gen.js';
import { mulberry32 } from './noise.js';
import { ITEMS } from './crafting.js';

export const TANK_MAX = 180;     // seconds of air in a full tank (must match relay/worker.js)
export const LOOT_KINDS = { lootbox: 'washed-up box', seachest: 'sunken chest', cargo: 'machinery crate' };
const REACH = 3.2;
const BOLT_DMG = 30;

// ---------- the sunken tender ----------
// A steam launch that carried the expedition's diving gear and spare machinery; it went down on the slope off the
// biggest Wreck Islet, 9-13 m deep. Fixed per world.
export function tenderSite(gen) {
  const isl = gen.islands.filter((i) => i.type === 'wreck').sort((a, b) => b.r - a.r)[0];
  const rand = mulberry32((gen.seed ^ 0x7e4d) >>> 0);
  const slope = (x, z) => Math.abs(gen.height(x + 2, z) - gen.height(x - 2, z)) + Math.abs(gen.height(x, z + 2) - gen.height(x, z - 2));
  let best = null;
  for (let k = 0; k < 4000; k++) {
    const a = rand() * Math.PI * 2, d = isl.r * (0.9 + rand() * 1.4), x = isl.x + Math.cos(a) * d, z = isl.z + Math.sin(a) * d, y = gen.height(x, z);
    if (y > -9 || y < -13.5) continue;
    const s = slope(x, z);
    if (!best || s < best.s) best = { x, z, y, s, yaw: a + Math.PI / 2 };
    if (s < 1.2) break;
  }
  if (!best) { const a = 0.7, x = isl.x + Math.cos(a) * isl.r * 1.6, z = isl.z + Math.sin(a) * isl.r * 1.6; best = { x, z, y: gen.height(x, z), yaw: a }; }
  return best;
}
// A point on the tender in its own frame (x across, z along, from the middle) to the world.
export function tenderPoint(site, lx, lz) {
  const c = Math.cos(site.yaw), s = Math.sin(site.yaw);
  return { x: site.x + lx * c + lz * s, z: site.z - lx * s + lz * c };
}
// The dive locker and the cargo crates, as vegetation items.
export function diveSpots(gen) {
  const site = tenderSite(gen), out = [];
  const put = (kind, lx, lz, rot) => { const p = tenderPoint(site, lx, lz); out.push({ kind, x: p.x, z: p.z, y: gen.height(p.x, p.z) + 0.15, s: 1, rot: site.yaw + rot }); };
  put('locker', 0.55, -3.2, Math.PI / 2);
  for (const [lx, lz] of [[-0.5, 0.2], [0.5, 1.2], [-0.4, 2.4], [0.45, 3.4]]) put('cargo', lx, lz, (lx > 0 ? 0.2 : -0.3));
  return out;
}

// ---------- what's in the boxes ----------
const TABLES = {
  lootbox: { rolls: [2, 3], pick: [['coconut', 2, 4], ['banana', 2, 3], ['tinned', 1, 3], ['fiber', 3, 3], ['rope', 1, 3], ['drift', 3, 2], ['cloth', 1, 2], ['bandage', 1, 2], ['torch', 1, 1], ['iron', 1, 1], ['copper', 1, 1], ['seedTree', 1, 1], ['resin', 1, 1]] },
  seachest: { rolls: [2, 3], pick: [['tinned', 2, 3], ['iron', 2, 3], ['copper', 2, 3], ['cloth', 2, 2], ['bandage', 2, 2], ['parts', 1, 2], ['bolt', 3, 2], ['rope', 2, 2], ['salve', 1, 1], ['obsidian', 1, 1], ['resin', 2, 1]] },
  cargo: { fixed: { parts: 2, copper: 2 }, rolls: [1, 1], pick: [['iron', 2, 2], ['cloth', 2, 1], ['tinned', 2, 1], ['bolt', 3, 1]] },
};
export function rollLoot(kind, rand = Math.random) {
  const t = TABLES[kind], out = { ...(t.fixed || {}) };
  const n = t.rolls[0] + Math.floor(rand() * (t.rolls[1] - t.rolls[0] + 1));
  const pool = t.pick.slice();
  for (let i = 0; i < n && pool.length; i++) {
    const tot = pool.reduce((a, p) => a + p[2], 0);
    let r = rand() * tot, k = 0;
    while (r > pool[k][2]) { r -= pool[k][2]; k++; }
    const [item, amt] = pool.splice(k, 1)[0];
    out[item] = (out[item] || 0) + amt;
  }
  return out;
}

// ---------- looks: the held speargun, bolts ----------
function speargunMesh() {
  const g = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x5a3a22 }), steel = new THREE.MeshPhongMaterial({ color: 0x9aa0a8, shininess: 60 }), band = new THREE.MeshLambertMaterial({ color: 0x1c1c1c });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.6, 8).rotateX(Math.PI / 2), wood); barrel.position.z = -0.32; g.add(barrel);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.05), wood); grip.position.set(0, -0.07, 0.02); grip.rotation.x = 0.3; g.add(grip);
  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.7, 5).rotateX(Math.PI / 2), steel); bolt.position.set(0, 0.03, -0.38); g.add(bolt);
  for (const x of [-0.03, 0.03]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.32, 5).rotateX(Math.PI / 2 + (x > 0 ? 0.08 : -0.08)), band); b.position.set(x, 0.02, -0.5); g.add(b); }
  g.userData.bolt = bolt;
  return g;
}
const boltGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.85, 5).rotateX(Math.PI / 2);
const boltMat = new THREE.MeshPhongMaterial({ color: 0xb0b6bc, shininess: 80 });
const arrowGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.7, 5).rotateX(Math.PI / 2);
const arrowMat = new THREE.MeshLambertMaterial({ color: 0x8a6440 });

export class Diving {
  constructor(game) {
    this.game = game;
    this.tank = TANK_MAX;        // seconds of air left in our tank (only matters with a dive set)
    this.bolts = [];             // flying or lying: { mesh, vel, stuck, mine, t }
    this.gunCool = 0;
    this.gun = speargunMesh();
    this.gun.position.set(0.2, -0.2, -0.42);
    this.gun.visible = false;
    game.camera.add(this.gun);
    // bubbles from the regulator while you breathe from the tank
    const n = 40, pos = new Float32Array(n * 3);
    this.bubbleGeo = new THREE.BufferGeometry(); this.bubbleGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.bubbles = new THREE.Points(this.bubbleGeo, new THREE.PointsMaterial({ color: 0xd8f4ff, size: 0.05, transparent: true, opacity: 0.8, depthWrite: false }));
    this.bubbles.frustumCulled = false; this.bubbles.visible = false;
    this.bubbleT = []; for (let i = 0; i < n; i++) this.bubbleT.push({ life: 0, x: 0, y: 0, z: 0 });
    game.scene.add(this.bubbles);
    this.maskEl = document.getElementById('mask');
  }
  get has() { return this.game.inv.scuba > 0; }
  get scubaOn() { return this.has && this.tank > 0 && this.game.player.underwater; }

  // Air: with a dive set and air in the tank, you breathe from it underwater. Returns true if it did.
  breathe(dt) {
    if (!this.scubaOn) return false;
    const before = this.tank;
    this.tank = Math.max(0, this.tank - dt);
    if (before > 30 && this.tank <= 30) this.game.hud.toast('Tank low: 30 seconds of air left. Head up!', 3);
    if (this.tank <= 0) this.game.hud.toast('Your tank is empty: surface! (refill it at an air compressor)', 4);
    return true;
  }

  // ---------- E: loot boxes, sunken chests, cargo crates and the dive locker ----------
  aimed() {
    const g = this.game, hit = g.veg.pick(g.camera.position, g.player.lookDir(), REACH);
    if (!hit) return null;
    const ground = g.terrain.raycast(g.camera.position, g.player.lookDir(), REACH);
    if (ground && ground.distance < hit.distance - 0.3) return null;
    return LOOT_KINDS[hit.item.kind] || hit.item.kind === 'locker' ? hit.item : null;
  }
  hint() {
    const it = this.aimed();
    if (!it) return '';
    if (it.kind === 'locker') return this.has ? 'The dive locker (empty: you have your dive set)' : 'E: open the dive locker';
    return `E: open the ${LOOT_KINDS[it.kind]}`;
  }
  use() {
    const it = this.aimed(), g = this.game;
    if (!it) return false;
    if (it.kind === 'locker') {
      if (this.has) { g.hud.toast('Just a rusty hook and an empty hanger: you already have your dive set', 2.5); return true; }
      g.inv.scuba = 1; this.tank = TANK_MAX; g.invChanged = true;
      g.audio.play('pickup', new THREE.Vector3(it.x, it.y, it.z));
      g.hud.toast('A dive set! Tank (3 minutes of air), mask and fins. Underwater you now breathe from the tank. Refill it at an air compressor.', 7);
      g.quests?.count('scuba');
      g.saveNow(true);
      return true;
    }
    g.net.sendGather(it.id); // the server makes sure only one person opens it
    return true;
  }
  // A box we opened (the server agreed): what's inside.
  onLoot(it) {
    const g = this.game, got = rollLoot(it.kind);
    for (const [k, n] of Object.entries(got)) g.inv[k] = (g.inv[k] || 0) + n;
    g.invChanged = true;
    g.audio.play('pickup', new THREE.Vector3(it.x, it.y + 0.5, it.z));
    g.hud.toast(`${LOOT_KINDS[it.kind][0].toUpperCase() + LOOT_KINDS[it.kind].slice(1)}: ${Object.entries(got).map(([k, n]) => `+${n} ${ITEMS[k].toLowerCase()}`).join('  ')}`, 3);
    g.quests?.count('loot', it.kind);
  }

  // ---------- the speargun ----------
  updateGun(dt, dir) {
    const g = this.game, inp = g.input;
    this.gunCool -= dt;
    const m = g.mobs.pick(g.camera.position, dir, 15);
    const loaded = (g.inv.bolt || 0) > 0;
    this.gun.userData.bolt.visible = loaded && this.gunCool <= 0;
    g.hud.setTargetHint(!loaded ? 'Speargun: no bolts (workbench: 1 iron + 1 hardwood makes 4). Pick up the ones you shot.'
      : m ? `Left click: shoot the ${g.mobName(m)}  ·  ${g.inv.bolt} bolt${g.inv.bolt > 1 ? 's' : ''}` : `Speargun: left click shoots (best underwater, about 15 m)  ·  ${g.inv.bolt} bolt${g.inv.bolt > 1 ? 's' : ''}  ·  3: next weapon`);
    if (loaded && inp.mousePressed[0] && this.gunCool <= 0) this.shoot(dir);
  }
  shoot(dir) {
    const g = this.game, eye = g.camera.position;
    g.inv.bolt--; g.invChanged = true;
    this.gunCool = 1.1;
    const under = eye.y < SEA;
    const p = eye.clone().addScaledVector(dir, 0.6).add(new THREE.Vector3(0, -0.12, 0));
    const vel = dir.clone().multiplyScalar(under ? 22 : 30);
    this.addBolt(p, vel, true);
    g.audio.play(under ? 'plop' : 'swish', p.clone());
    g.net.send({ t: 'bolt', p: p.toArray().map((x) => +x.toFixed(2)), v: vel.toArray().map((x) => +x.toFixed(2)) });
  }
  // kind: 'bolt' (speargun) or 'arrow' (bow); it's that item you get back when you pick it up
  addBolt(p, vel, mine, kind = 'bolt', dmg = BOLT_DMG) {
    const mesh = kind === 'arrow' ? new THREE.Mesh(arrowGeo, arrowMat) : new THREE.Mesh(boltGeo, boltMat);
    mesh.position.copy(p);
    mesh.lookAt(p.clone().add(vel));
    this.game.scene.add(mesh);
    this.bolts.push({ mesh, vel, stuck: false, mine, t: 0, kind, dmg });
  }
  // A friend's bolt (only for show: their game does the hitting).
  remoteBolt(msg) {
    if (!Array.isArray(msg.p) || !Array.isArray(msg.v) || msg.p.length !== 3 || msg.v.length !== 3 || ![...msg.p, ...msg.v].every(Number.isFinite)) return;
    if (this.bolts.length > 60) return;
    this.addBolt(new THREE.Vector3().fromArray(msg.p), new THREE.Vector3().fromArray(msg.v), false, msg.k === 'arrow' ? 'arrow' : 'bolt');
  }
  updateBolts(dt) {
    const g = this.game, me = g.player.pos;
    const prev = new THREE.Vector3(), seg = new THREE.Vector3(), to = new THREE.Vector3();
    for (const b of this.bolts) {
      b.t += dt;
      const p = b.mesh.position;
      if (b.stuck) { // lying where it stopped: sinks to the sea floor; you get it back by touching it
        if (p.y < SEA - 0.05 && g.terrain.density(p.x, p.y - 0.05, p.z) <= 0 && !g.build.pointInside(p.x, p.y - 0.05, p.z)) p.y -= dt * 1.2;
        if (b.mine && Math.hypot(p.x - me.x, p.z - me.z) < 1.6 && Math.abs(p.y - (me.y + 0.8)) < 1.6) {
          b.dead = true; g.inv[b.kind] = (g.inv[b.kind] || 0) + 1; g.invChanged = true;
          g.audio.play('pickup', p.clone()); g.hud.toast(b.kind === 'arrow' ? '+1 arrow' : '+1 spear bolt', 1);
        }
        if (b.t > (b.mine ? 600 : 20)) b.dead = true;
        continue;
      }
      prev.copy(p);
      const under = p.y < SEA;
      if (under) b.vel.multiplyScalar(Math.exp((b.kind === 'arrow' ? -3.5 : -1.3) * dt)); // water slows it down fast (an arrow faster still)
      else b.vel.y -= 9.8 * dt;
      p.addScaledVector(b.vel, dt);
      if (b.vel.lengthSq() > 0.01) b.mesh.lookAt(p.clone().add(b.vel));
      // did it hit a creature?
      if (b.mine) {
        seg.subVectors(p, prev); const len = seg.length(); if (len > 1e-5) seg.divideScalar(len);
        for (const m of g.mobs.list.values()) {
          const def = g.mobDef(m);
          to.set(m.pos.x, m.pos.y + def.height * 0.5, m.pos.z).sub(prev);
          const along = Math.max(0, Math.min(len, to.dot(seg)));
          const off = to.addScaledVector(seg, -along).length();
          if (off < def.radius + 0.2) { g.hitMob(m, b.dmg); b.stuck = true; b.t = 0; break; }
        }
      }
      if (!b.stuck && (g.terrain.density(p.x, p.y, p.z) > 0 || g.build.pointInside(p.x, p.y, p.z))) { p.copy(prev); b.stuck = true; b.t = 0; g.audio.play('hit', p.clone()); }
      if (!b.stuck && (b.vel.length() < 2.5 || b.t > 4)) { b.stuck = true; b.t = 0; } // spent: it drifts down
    }
    for (const b of this.bolts) if (b.dead) g.scene.remove(b.mesh);
    this.bolts = this.bolts.filter((b) => !b.dead);
  }

  update(dt) {
    const g = this.game, p = g.player, under = p.underwater;
    p.fins = this.has;                                       // fins: faster swimming and diving
    p.neutral = this.has && this.tank > 0;                   // with air in the tank you hover instead of floating up
    const on = this.scubaOn;
    this.maskEl?.classList.toggle('hidden', !(this.has && under));
    g.hud.setTank?.(this.has ? this.tank / TANK_MAX : null, this.tank, under || !!g.power?.fill); // (only underwater, or while you fill it)
    this.gun.visible = g.weaponNow() === 'gun' && g.slotName() === 'spear' && !g.dead && !g.ride && !g.placing;
    this.updateBolts(dt);
    // bubbles: a puff every few seconds while you breathe from the tank
    this.bubbleClock = (this.bubbleClock || 0) - dt;
    if (on && this.bubbleClock <= 0) {
      this.bubbleClock = 3.2;
      let n = 0;
      for (const b of this.bubbleT) if (b.life <= 0 && n < 10) { b.life = 2 + Math.random(); b.x = p.pos.x + (Math.random() - 0.5) * 0.3; b.y = p.pos.y + 1.7 + Math.random() * 0.2; b.z = p.pos.z + (Math.random() - 0.5) * 0.3; n++; }
    }
    const arr = this.bubbleGeo.attributes.position.array;
    let any = false;
    this.bubbleT.forEach((b, i) => {
      if (b.life > 0) { b.life -= dt; b.y += dt * (0.8 + (i % 5) * 0.12); b.x += Math.sin(b.life * 7 + i) * dt * 0.1; if (b.y > SEA) b.life = 0; any = true; }
      arr[i * 3] = b.x; arr[i * 3 + 1] = b.life > 0 ? b.y : -999; arr[i * 3 + 2] = b.z;
    });
    this.bubbles.visible = any; this.bubbleGeo.attributes.position.needsUpdate = true;
  }
}
