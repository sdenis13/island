// Other players: soft blob characters (capsule body, round head, little limbs) with a name tag.
import * as THREE from 'three';
import { hashString } from './noise.js';

const SHIRTS = [0xe0663a, 0x3a8fe0, 0xe0c43a, 0x6bc04a, 0xb35ad6, 0x3ac2b8, 0xe05a8a, 0xf0f0f0];
const mats = new Map();
const mat = (c) => { if (!mats.has(c)) mats.set(c, new THREE.MeshLambertMaterial({ color: c })); return mats.get(c); };

function nameSprite(name) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 30px Trebuchet MS, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = Math.min(250, g.measureText(name).width + 24);
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.roundRect(128 - w / 2, 12, w, 40, 14); g.fill();
  g.fillStyle = '#fff'; g.fillText(name, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(1.6, 0.4, 1); s.renderOrder = 20;
  return s;
}

function buildBody(name) {
  const shirt = SHIRTS[hashString(name) % SHIRTS.length];
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.45, 4, 10), mat(shirt));
  torso.position.y = 1.05; torso.castShadow = true; body.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 10), mat(0xe8b896));
  head.position.y = 1.68; head.castShadow = true; body.add(head);
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.05, 14), mat(0xd8c48a));
  hat.position.y = 1.83; body.add(hat);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.14, 12), mat(0xd8c48a));
  crown.position.y = 1.9; body.add(crown);
  for (const sx of [-0.09, 0.09]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), mat(0x1a1a1a));
    eye.position.set(sx, 1.71, -0.22); body.add(eye);
  }
  const limb = (r, l, c) => { const g = new THREE.CapsuleGeometry(r, l, 3, 8); g.translate(0, -l / 2 - r * 0.5, 0); const m = new THREE.Mesh(g, mat(c)); m.castShadow = true; return m; };
  const legs = [limb(0.12, 0.4, 0x3d4a5c), limb(0.12, 0.4, 0x3d4a5c)];
  legs[0].position.set(-0.14, 0.68, 0); legs[1].position.set(0.14, 0.68, 0);
  const arms = [limb(0.09, 0.42, shirt), limb(0.09, 0.42, shirt)];
  arms[0].position.set(-0.4, 1.38, 0); arms[1].position.set(0.4, 1.38, 0);
  for (const m of [...legs, ...arms]) body.add(m);
  const label = nameSprite(name); label.position.y = 2.25; root.add(label);
  return { root, body, legs, arms, head };
}

export class Avatars {
  constructor(scene) { this.scene = scene; this.list = new Map(); }
  ensure(id, name) {
    let a = this.list.get(id);
    if (!a) {
      a = { ...buildBody(name || 'Player'), name, buf: [], phase: 0, pos: new THREE.Vector3(), yaw: 0, swim: false, seen: false };
      this.scene.add(a.root);
      this.list.set(id, a);
    }
    return a;
  }
  remove(id) {
    const a = this.list.get(id);
    if (!a) return;
    this.scene.remove(a.root);
    a.root.traverse((o) => { o.geometry?.dispose(); if (o.material?.map) { o.material.map.dispose(); o.material.dispose(); } });
    this.list.delete(id);
  }
  // state from the network: {p:[x,y,z], y:yaw, s:swimming}
  push(id, name, msg) {
    const a = this.ensure(id, name);
    a.buf.push({ t: performance.now(), x: msg.p[0], y: msg.p[1], z: msg.p[2], yaw: msg.y, swim: msg.s === 1, sit: msg.s === 2 });
    a.quiet = !!msg.q;
    if (!!msg.sc !== !!a.tank) { // a dive set: a yellow tank on the back
      if (msg.sc) { a.tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.42, 3, 8), mat(0xe8c020)); a.tank.position.set(0, 1.1, 0.32); a.body.add(a.tank); }
      else { a.body.remove(a.tank); a.tank = null; }
    }
    a.torch = !!msg.l; a.dead = !!msg.d; a.spec = Number.isInteger(msg.k) ? Math.max(0, Math.min(6, msg.k)) : 0;
    if (a.buf.length > 20) a.buf.shift();
  }
  update(dt) {
    const renderT = performance.now() - 130; // interpolate slightly in the past for smooth motion
    for (const a of this.list.values()) {
      const b = a.buf;
      if (!b.length || a.dead) { a.root.visible = false; continue; }
      a.root.visible = true;
      let s0 = b[0], s1 = b[b.length - 1];
      for (let i = 0; i < b.length - 1; i++) if (b[i].t <= renderT && b[i + 1].t >= renderT) { s0 = b[i]; s1 = b[i + 1]; break; }
      const k = s1.t > s0.t ? Math.max(0, Math.min(1, (renderT - s0.t) / (s1.t - s0.t))) : 1;
      const px = a.pos.x, pz = a.pos.z;
      a.pos.set(s0.x + (s1.x - s0.x) * k, s0.y + (s1.y - s0.y) * k, s0.z + (s1.z - s0.z) * k);
      let dy = s1.yaw - s0.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      a.yaw = s0.yaw + dy * k;
      a.swim = s1.swim; a.sit = s1.sit;
      if (a.torch && !a.flame) { // a little flame in the left hand
        a.flame = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.2, 0.5) }));
        a.flame.position.set(0, -0.6, 0); a.arms[0].add(a.flame);
      }
      if (a.flame) a.flame.visible = a.torch;
      a.root.position.copy(a.pos); a.root.rotation.y = a.yaw;
      const speed = dt > 0 && a.seen ? Math.hypot(a.pos.x - px, a.pos.z - pz) / dt : 0;
      a.seen = true;
      a.phase += dt * Math.min(speed, 8) * 2.4;
      const sw = Math.sin(a.phase) * Math.min(1, speed / 3) * 0.7;
      if (a.sit) {
        a.body.rotation.x = 0; a.body.position.y = -0.35;
        a.legs[0].rotation.x = a.legs[1].rotation.x = 1.4;
        a.arms[0].rotation.x = a.torch ? -1.2 : -0.4; a.arms[1].rotation.x = -0.6 + Math.sin(performance.now() * 0.004) * 0.4;
      } else if (a.swim) {
        a.body.rotation.x = -0.9; a.body.position.y = 1.0;
        const st = performance.now() * 0.006;
        a.arms[0].rotation.x = Math.sin(st) * 1.2 - 1.4; a.arms[1].rotation.x = Math.sin(st + Math.PI) * 1.2 - 1.4;
        a.legs[0].rotation.x = Math.sin(st * 1.5) * 0.4; a.legs[1].rotation.x = -Math.sin(st * 1.5) * 0.4;
      } else {
        a.body.rotation.x = 0; a.body.position.y = Math.abs(Math.sin(a.phase)) * 0.05 * Math.min(1, speed / 3);
        a.legs[0].rotation.x = sw; a.legs[1].rotation.x = -sw;
        a.arms[0].rotation.x = a.torch ? -1.2 : -sw * 0.8; a.arms[1].rotation.x = sw * 0.8;
      }
    }
  }
}
