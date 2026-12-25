// Things lying on the ground: what a broken piece was made of, what a felled tree or a killed animal leaves behind.
// Everyone sees them, and whoever walks over one first gets it (the server decides: src/net.js sendDrop). They stay
// for 30 minutes. Underwater they stay where they fell (swim to them); on land they rest on the ground or a floor.
import * as THREE from 'three';
import { SEA } from './gen.js';
import { ITEMS } from './crafting.js';

export const DROP_MS = 30 * 60 * 1000;
const PICK_R = 1.5;
const KIND = (k) => (['palm', 'hard', 'drift', 'cable'].includes(k) ? 'wood'
  : ['stone', 'iron', 'obsidian', 'parts', 'copper'].includes(k) ? 'stone'
    : ['fiber', 'rope', 'leaves', 'cloth', 'fern', 'cutting', 'sucker', 'propagule', 'seedTree'].includes(k) ? 'fibre'
      : ['fishRaw', 'meatRaw', 'birdRaw', 'crabRaw', 'coconut', 'banana', 'berries', 'mushroom'].includes(k) ? 'food' : 'sack');
const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const GEO = {
  wood: new THREE.CylinderGeometry(0.07, 0.07, 0.55, 7).rotateZ(Math.PI / 2),
  stone: new THREE.DodecahedronGeometry(0.13, 0),
  fibre: new THREE.CylinderGeometry(0.09, 0.07, 0.3, 7).rotateZ(Math.PI / 2 - 0.3),
  food: new THREE.SphereGeometry(0.11, 10, 8),
  sack: new THREE.SphereGeometry(0.14, 10, 8).scale(1, 0.8, 1),
};
const COLOR = { palm: lin(0.62, 0.43, 0.26), hard: lin(0.36, 0.24, 0.15), drift: lin(0.72, 0.68, 0.6), stone: lin(0.55, 0.55, 0.53), iron: lin(0.45, 0.4, 0.38), obsidian: lin(0.12, 0.1, 0.16),
  fiber: lin(0.45, 0.62, 0.25), rope: lin(0.75, 0.66, 0.42), leaves: lin(0.3, 0.55, 0.2), fishRaw: lin(0.85, 0.6, 0.45), meatRaw: lin(0.75, 0.25, 0.22), birdRaw: lin(0.88, 0.7, 0.6), crabRaw: lin(0.85, 0.35, 0.2),
  coconut: lin(0.45, 0.3, 0.18), banana: lin(0.95, 0.85, 0.3), copper: lin(0.85, 0.48, 0.25), parts: lin(0.4, 0.45, 0.42), feather: lin(0.92, 0.9, 0.85), cloth: lin(0.85, 0.82, 0.72) };
const mats = new Map();
const matFor = (k) => { const c = COLOR[k] || lin(0.7, 0.6, 0.45); const key = c.getHexString(); if (!mats.has(key)) mats.set(key, new THREE.MeshLambertMaterial({ color: c })); return mats.get(key); };

export class Drops {
  // Hours passed while everyone slept: things lying about keep the time they had left.
  timePassed(ms) { for (const d of this.list.values()) d.at += ms; }
  constructor(game) {
    this.game = game;
    this.list = new Map();     // id -> { id, items, p, at, mesh, taking }
    game.net.offlineDrop = (op) => {
      if (op.op === 'add') return { op: 'add', d: { ...op.d, at: game.net.now() } };
      const d = this.list.get(op.id);
      return d ? { op: 'take', id: op.id, items: d.items, by: game.net.id } : null;
    };
  }
  // Drop these items at (or below) a point: they fall to the ground on land, stay put underwater.
  spawn(items, pos) {
    const clean = {};
    for (const [k, n] of Object.entries(items || {})) if (ITEMS[k] && n > 0) clean[k] = Math.round(n);
    if (!Object.keys(clean).length) return;
    const p = this.rest(pos);
    const id = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
    this.game.net.sendDrop({ op: 'add', d: { id, items: clean, p: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)] } });
  }
  rest(pos) {
    const g = this.game, p = pos.clone();
    const floor = g.gen.height(p.x, p.z);
    if (p.y < SEA - 0.3) { p.y = Math.max(p.y, floor + 0.15); return p; } // underwater: where it is
    let ground = g.terrain.groundAt(p.x, p.y + 1, p.z, 40);
    if (typeof ground !== 'number') ground = floor;
    if (g.build.pieces.size) ground = Math.max(ground, g.build.groundAt(p.x, p.y + 1, p.z, 40, 0.05));
    p.y = Math.max(ground, SEA - 0.2) + 0.12;
    return p;
  }
  load(list) { for (const d of list || []) this.add(d); }
  add(d) {
    if (!d || this.list.has(d.id) || !Array.isArray(d.p)) return;
    const mesh = new THREE.Group();
    const top = Object.entries(d.items).sort((a, b) => b[1] - a[1]).slice(0, 3);
    top.forEach(([k], i) => {
      const kind = KIND(k), m = new THREE.Mesh(GEO[kind], matFor(k));
      m.position.set((i - (top.length - 1) / 2) * 0.22, 0.08 + (kind === 'wood' ? 0 : 0.03), (i % 2) * 0.1);
      if (kind === 'wood') { const m2 = m.clone(); m2.position.y += 0.12; m2.position.x += 0.04; mesh.add(m2); }
      m.castShadow = true;
      mesh.add(m);
    });
    // a soft ring so you can spot it in the grass
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.38, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.5, depthWrite: false }));
    ring.position.y = 0.02; mesh.add(ring);
    mesh.position.fromArray(d.p);
    mesh.rotation.y = (d.id.charCodeAt(0) % 12) * 0.5;
    this.game.scene.add(mesh);
    this.list.set(d.id, { ...d, p: new THREE.Vector3().fromArray(d.p), mesh, ring });
  }
  remove(id) { const d = this.list.get(id); if (!d) return; this.game.scene.remove(d.mesh); d.ring.geometry.dispose(); d.ring.material.dispose(); this.list.delete(id); }
  onDrop(msg) {
    const g = this.game;
    if (msg.op === 'add') { this.add(msg.d); return; }
    if (msg.op !== 'take') return;
    const d = this.list.get(msg.id);
    this.remove(msg.id);
    if (msg.by !== g.net.id || !msg.items) return;
    for (const [k, n] of Object.entries(msg.items)) if (ITEMS[k]) g.inv[k] = (g.inv[k] || 0) + n;
    g.invChanged = true;
    g.audio.play('pickup', d ? d.p.clone() : null);
    g.quests?.count('pickup');
  }
  update(dt) {
    const g = this.game, me = g.player.pos, now = g.net.now(), t = g.time;
    for (const d of this.list.values()) {
      if (now - d.at > DROP_MS) { this.remove(d.id); continue; }
      d.mesh.position.y = d.p.y + Math.sin(t * 2 + d.p.x) * 0.03;
      d.mesh.rotation.y += dt * 0.4;
      if (!g.dead && !d.taking && Math.hypot(d.p.x - me.x, d.p.z - me.z) < PICK_R && d.p.y > me.y - 1 && d.p.y < me.y + 2.2) {
        d.taking = true;
        g.net.sendDrop({ op: 'take', id: d.id });
        setTimeout(() => { d.taking = false; }, 3000); // (if the server didn't answer, try again)
      }
    }
  }
}
