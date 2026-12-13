// Ambient wildlife, just for looks (each player's game runs its own, nothing is sent over the network):
// gulls and frigatebirds over the coasts, hornbills in the jungle, butterflies by day, fireflies at night,
// manta rays and spotted eagle rays, sea turtles, reef fish schools, leaping dolphins, and the odd breaching whale.
import * as THREE from 'three';
import { SEA } from './gen.js';
import { makeGlowTexture } from './shaders.js';

const C = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const mat = (c, opts = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: false, ...opts });

function birdMesh(body, wing, span) {
  const g = new THREE.Group();
  const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.06 * span, 0.25 * span, 2, 5).rotateX(Math.PI / 2), mat(body)); g.add(b);
  const wings = [];
  for (const side of [-1, 1]) {
    const shape = new THREE.Shape([new THREE.Vector2(0, 0.07), new THREE.Vector2(0.55 * span, 0.0), new THREE.Vector2(0.5 * span, -0.08), new THREE.Vector2(0, -0.1)]);
    const w = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), mat(wing, { side: THREE.DoubleSide }));
    w.scale.x = side; g.add(w); wings.push(w);
  }
  g.userData.wings = wings;
  return g;
}
function hornbillMesh() {
  const g = birdMesh(C(0.12, 0.12, 0.12), C(0.1, 0.1, 0.1), 1.6);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.32, 5).rotateX(-Math.PI / 2), mat(C(0.95, 0.65, 0.1))); beak.position.z = -0.35; g.add(beak);
  const casque = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.16), mat(C(0.9, 0.3, 0.1))); casque.position.set(0, 0.06, -0.28); g.add(casque);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.35), mat(C(0.95, 0.95, 0.9))); tail.position.z = 0.35; g.add(tail);
  return g;
}
function rayMesh(spotted) {
  // Faces -z (head). Wings are two-sided: dark back (seen from above), white belly (seen from below).
  const g = new THREE.Group();
  const top = spotted ? C(0.13, 0.15, 0.2) : C(0.07, 0.07, 0.09), belly = C(0.92, 0.92, 0.9);
  const back = mat(top, { side: THREE.FrontSide }), under = mat(belly, { side: THREE.BackSide });
  const body = new THREE.SphereGeometry(0.5, 8, 4).scale(0.8, 0.18, 1.05);
  g.add(new THREE.Mesh(body, back)); g.add(new THREE.Mesh(body, under));
  const wings = [];
  for (const side of [-1, 1]) {
    // swept-back triangle: root along the body, tip out and behind
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -0.5), new THREE.Vector3(0, 0, 0.45), new THREE.Vector3(1.5, 0, 0.25)]);
    geo.computeVertexNormals(); // triangle wound so its front face points up
    const w = new THREE.Group();
    w.add(new THREE.Mesh(geo, back), new THREE.Mesh(geo, under));
    if (spotted) for (let i = 0; i < 9; i++) { // white spots on the back
      const u = Math.random(), v = Math.random() * (1 - u), x = 1.5 * u, z = -0.5 + 0.75 * u + 0.95 * v;
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.035 + Math.random() * 0.03, 5).rotateX(-Math.PI / 2), mat(C(0.9, 0.9, 0.92)));
      dot.position.set(x * 0.85, 0.006, z); w.add(dot);
    }
    w.scale.x = side; g.add(w); wings.push(w);
  }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.025, spotted ? 2.4 : 0.6, 4).rotateX(Math.PI / 2), mat(top));
  tail.position.z = spotted ? 1.6 : 0.75; g.add(tail);
  if (spotted) { const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4).scale(1, 0.7, 1.4), mat(top)); head.position.set(0, 0.02, -0.6); g.add(head); }
  else for (const side of [-1, 1]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.32).translate(0, 0, -0.16), mat(top)); f.position.set(side * 0.24, 0, -0.5); f.rotation.y = -side * 0.15; g.add(f); }
  g.userData.wings = wings;
  return g;
}
function turtleMesh() {
  const g = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1.2), mat(C(0.35, 0.3, 0.18))); g.add(shell);
  const skin = mat(C(0.45, 0.48, 0.32));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 4), skin); head.position.set(0, 0.04, -0.6); g.add(head);
  const flippers = [];
  for (const [x, z] of [[-1, -0.25], [1, -0.25], [-1, 0.35], [1, 0.35]]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.15), skin); f.position.set(x * 0.45, 0, z); g.add(f); flippers.push(f); }
  g.userData.flippers = flippers;
  return g;
}
function dolphinMesh() {
  const g = new THREE.Group();
  const m = mat(C(0.45, 0.5, 0.58));
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.4, 3, 8).rotateX(Math.PI / 2), m); g.add(body);
  const fin = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 3), m); fin.position.set(0, 0.32, 0.05); fin.rotation.x = 0.4; g.add(fin);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 0.2), m); tail.position.z = 1.0; g.add(tail);
  const snout = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 5).rotateX(-Math.PI / 2), m); snout.position.z = -1.0; g.add(snout);
  return g;
}
function whaleMesh() {
  const g = new THREE.Group();
  const m = mat(C(0.18, 0.2, 0.26)), belly = mat(C(0.75, 0.75, 0.78));
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.6, 9, 4, 10).rotateX(Math.PI / 2), m); g.add(body);
  const b2 = new THREE.Mesh(new THREE.CapsuleGeometry(1.3, 7, 4, 10).rotateX(Math.PI / 2), belly); b2.position.y = -0.6; g.add(b2);
  for (const side of [-1, 1]) { const f = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.2, 1.1), belly); f.position.set(side * 3, -0.6, -2.5); f.rotation.z = side * -0.5; g.add(f); }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.2, 1.6), m); tail.position.z = 6.4; g.add(tail);
  return g;
}

export class Ambient {
  constructor(scene, gen, terrain, q) {
    this.scene = scene; this.gen = gen; this.terrain = terrain;
    const n = (k) => Math.max(1, Math.round(k * (q.trees ?? 1)));
    this.group = new THREE.Group(); scene.add(this.group);
    const add = (o) => { o.visible = false; this.group.add(o); return o; };
    this.gulls = [...Array(n(7))].map((_, i) => ({ obj: add(i % 3 === 2 ? birdMesh(C(0.1, 0.1, 0.12), C(0.08, 0.08, 0.1), 2.2) : birdMesh(C(0.95, 0.95, 0.95), C(0.85, 0.87, 0.9), 1.2)), phase: Math.random() * 6, pos: null, vel: new THREE.Vector3(), alt: 15 + Math.random() * 8 }));
    this.hornbills = [...Array(n(3))].map(() => ({ obj: add(hornbillMesh()), phase: Math.random() * 6, t: 0 }));
    this.rays = [...Array(n(4))].map((_, i) => ({ obj: add(rayMesh(i % 2 === 1)), phase: Math.random() * 6 }));
    this.turtles = [...Array(n(2))].map(() => ({ obj: add(turtleMesh()), phase: Math.random() * 6 }));
    this.dolphins = [...Array(3)].map(() => ({ obj: add(dolphinMesh()), phase: 0 }));
    this.whale = { obj: add(whaleMesh()), t: -1, next: 60 + Math.random() * 120 };
    this.pod = { t: -1, next: 20 + Math.random() * 40 };
    // butterflies
    this.butterflies = [...Array(n(10))].map(() => {
      const c = [C(1, 0.6, 0.1), C(0.3, 0.6, 1), C(1, 1, 0.5), C(0.95, 0.4, 0.8)][Math.floor(Math.random() * 4)];
      const g = new THREE.Group(), wings = [];
      for (const side of [-1, 1]) { const w = new THREE.Mesh(new THREE.CircleGeometry(0.07, 5).translate(0.06, 0, 0).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })); w.scale.x = side; g.add(w); wings.push(w); }
      g.userData.wings = wings;
      return { obj: add(g), phase: Math.random() * 6, home: null, pos: new THREE.Vector3(), vel: new THREE.Vector3() };
    });
    // reef fish school (instanced) and fireflies (points)
    const fishGeo = new THREE.ConeGeometry(0.05, 0.2, 4).rotateX(-Math.PI / 2);
    this.school = new THREE.InstancedMesh(fishGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), 40);
    for (let i = 0; i < 40; i++) this.school.setColorAt(i, [C(1, 0.8, 0.1), C(0.2, 0.7, 1), C(1, 0.4, 0.3), C(0.9, 0.95, 1)][i % 4]);
    this.school.frustumCulled = false; this.school.visible = false; this.group.add(this.school);
    this.schoolCenter = null;
    const fp = new Float32Array(80 * 3);
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    this.fireflies = new THREE.Points(fg, new THREE.PointsMaterial({ size: 0.16, map: makeGlowTexture(32, 2), color: 0xc8ff70, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.fireflies.frustumCulled = false; this.group.add(this.fireflies);
    this.ffSeed = [...Array(80)].map(() => [Math.random() * 6.28, Math.random() * 6.28, Math.random()]);
    this.ffCenter = null;
    this.splashes = [];
    this.splashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false });
    this.t = 0; this.anchorT = 0; this.events = [];
  }
  // A random point near p where `test(height)` holds.
  find(p, minR, maxR, test, tries = 12) {
    for (let k = 0; k < tries; k++) {
      const a = Math.random() * Math.PI * 2, r = minR + Math.random() * (maxR - minR), x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      const h = this.gen.height(x, z);
      if (test(h, x, z)) return new THREE.Vector3(x, h, z);
    }
    return null;
  }
  splash(x, z, size) {
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.15 * size, 5, 3), this.splashMat);
      m.position.set(x, SEA, z); this.group.add(m);
      this.splashes.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 3 * size, (2 + Math.random() * 3) * size, (Math.random() - 0.5) * 3 * size), life: 1.2 });
    }
  }

  update(dt, p, night, underwater) {
    this.t += dt;
    const t = this.t, day = night < 0.4;
    // every few seconds, re-anchor creatures that wandered too far from the player
    this.anchorT -= dt;
    const reanchor = this.anchorT <= 0;
    if (reanchor) this.anchorT = 4;

    // gulls & frigatebirds: circle over the coast by day. They never teleport: a new circle means flying over
    // to it, at dusk they fly off out of sight, and in the morning they fly back in from far away.
    for (const b of this.gulls) {
      if (reanchor && day && (!b.c || b.c.distanceTo(p) > 140)) {
        const c = this.find(p, 40, 110, (h) => h < 1 && h > -15, 10);
        if (c) b.c = c; // if there's no coast nearby, keep circling the old spot
      }
      if (!b.pos) { // first appearance: somewhere far off, so it flies in
        if (!day || !b.c) { b.obj.visible = false; continue; }
        const a0 = Math.random() * 6.28;
        b.pos = new THREE.Vector3(p.x + Math.cos(a0) * 170, b.alt + 25, p.z + Math.sin(a0) * 170);
      }
      b.phase += dt * 0.25;
      const ang = b.phase + (b.c ? b.c.x % 7 : 0);
      let tx, ty, tz;
      if (day && b.c) { tx = b.c.x + Math.cos(ang) * 16; ty = b.alt + Math.sin(b.phase * 0.7) * 4; tz = b.c.z + Math.sin(ang) * 16; }
      else { const away = b.pos.clone().sub(p).setY(0).normalize(); tx = p.x + away.x * 260; ty = b.alt + 40; tz = p.z + away.z * 260; }
      // steer towards the target point at a bird's pace
      const dx = tx - b.pos.x, dy = ty - b.pos.y, dz = tz - b.pos.z, d = Math.hypot(dx, dy, dz);
      const speed = d > 8 ? 13 : 4.5;
      b.vel.lerp(new THREE.Vector3(dx, dy, dz).multiplyScalar(speed / Math.max(d, 0.01)), Math.min(1, dt * 1.5));
      b.pos.addScaledVector(b.vel, dt);
      const far = b.pos.distanceTo(p) > 230;
      if (!day && far) { b.pos = null; b.obj.visible = false; continue; } // gone for the night
      b.obj.visible = true;
      b.obj.position.copy(b.pos);
      const hv = Math.hypot(b.vel.x, b.vel.z);
      if (hv > 0.3) b.obj.rotation.set(0, Math.atan2(-b.vel.x, -b.vel.z), d > 8 ? 0 : -0.35);
      const flap = Math.sin(t * 8 + b.phase * 10) * (d > 8 || Math.sin(t * 0.5 + b.phase) > 0.3 ? 0.6 : 0.05);
      b.obj.userData.wings[0].rotation.z = flap; b.obj.userData.wings[1].rotation.z = -flap;
    }
    // hornbills: fly between treetops on the jungle island
    const isl = this.gen.islandAt(p.x, p.z);
    for (const h of this.hornbills) {
      if (h.t <= 0 && reanchor) {
        // fly across from one side to the other, starting and ending far enough away that nobody sees them appear
        const dir = Math.random() * 6.28, r0 = 75 + Math.random() * 20, side = (Math.random() - 0.5) * 50;
        const ax = p.x + Math.cos(dir) * r0 - Math.sin(dir) * side, az = p.z + Math.sin(dir) * r0 + Math.cos(dir) * side;
        const bx = p.x - Math.cos(dir) * r0 + Math.sin(dir) * side * 0.3, bz = p.z - Math.sin(dir) * r0 - Math.cos(dir) * side * 0.3;
        const ha = this.gen.height(ax, az), hb = this.gen.height(bx, bz);
        const a = ha > 3 ? new THREE.Vector3(ax, ha, az) : null, b = a && hb > 3 ? new THREE.Vector3(bx, hb, bz) : null;
        if (a && b && isl && (isl.type === 'jungle' || isl.type === 'home')) { h.a = a; h.b = b; h.t = 1; h.len = a.distanceTo(b) / 9; }
      }
      h.obj.visible = day && h.t > 0;
      if (!h.obj.visible) continue;
      h.t -= dt / h.len;
      const k = 1 - Math.max(0, h.t), y = THREE.MathUtils.lerp(h.a.y, h.b.y, k) + 9 + Math.sin(k * Math.PI) * 5;
      h.obj.position.set(THREE.MathUtils.lerp(h.a.x, h.b.x, k), y, THREE.MathUtils.lerp(h.a.z, h.b.z, k));
      h.obj.rotation.set(0, Math.atan2(-(h.b.x - h.a.x), -(h.b.z - h.a.z)), 0);
      const flap = Math.sin(t * 6) * 0.7;
      h.obj.userData.wings[0].rotation.z = flap; h.obj.userData.wings[1].rotation.z = -flap;
    }
    // rays: glide in slow loops over sandy shallows (after the Bane, the sea-folk took the rays, turtles,
    // dolphins and whales with them)
    if (this.bane) { for (const o of [...this.rays, ...this.turtles, ...this.dolphins]) o.obj.visible = false; this.school.visible = false; this.whale.obj.visible = false; this.whale.t = -1; this.pod.t = -1; this.pod.next = 1e9; this.whale.next = 1e9; }
    for (const r of this.bane ? [] : this.rays) {
      if (reanchor && (!r.c || r.c.distanceTo(p) > 110)) r.c = this.find(p, 10, 90, (h) => h < -2.5 && h > -12, 24);
      r.obj.visible = !!r.c;
      if (!r.c) continue;
      r.phase += dt * 0.12;
      const ang = r.phase, depth = Math.max(r.c.y + 0.8, SEA - 1.6 - Math.sin(r.phase * 1.3) * 0.8);
      r.obj.position.set(r.c.x + Math.cos(ang) * 9, depth, r.c.z + Math.sin(ang) * 9);
      r.obj.rotation.set(0, Math.PI - ang, Math.sin(t * 0.8 + r.phase) * 0.15);
      const flap = Math.sin(t * 1.6 + r.phase * 5) * 0.35;
      r.obj.userData.wings[0].rotation.z = flap; r.obj.userData.wings[1].rotation.z = -flap;
    }
    // sea turtles: paddle along the coast, coming up for air now and then
    for (const s of this.bane ? [] : this.turtles) {
      if (reanchor && (!s.c || s.c.distanceTo(p) > 100)) s.c = this.find(p, 8, 80, (h) => h < -1.5 && h > -8, 24);
      s.obj.visible = !!s.c;
      if (!s.c) continue;
      s.phase += dt * 0.08;
      const ang = s.phase * 2, up = Math.max(0, Math.sin(s.phase * 3));
      s.obj.position.set(s.c.x + Math.cos(ang) * 6, THREE.MathUtils.lerp(Math.max(s.c.y + 0.6, SEA - 2), SEA - 0.25, up), s.c.z + Math.sin(ang) * 6);
      s.obj.rotation.set(0, Math.PI - ang, 0);
      s.obj.userData.flippers.forEach((f, i) => { f.rotation.z = Math.sin(t * 2 + i * Math.PI) * 0.4; });
    }
    // reef fish school: swirl around a coral spot
    if (reanchor && !this.bane && (!this.schoolCenter || this.schoolCenter.distanceTo(p) > 90)) this.schoolCenter = this.find(p, 5, 70, (h) => h < -1.5 && h > -7, 24);
    this.school.visible = !!this.schoolCenter && !this.bane;
    if (this.schoolCenter && !this.bane) {
      const c = this.schoolCenter, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      for (let i = 0; i < 40; i++) {
        const a = t * 0.6 + i * 0.4, r = 1.2 + Math.sin(i * 1.7 + t * 0.3) * 0.6, y = Math.max(c.y + 0.4, SEA - 1.2 - (i % 5) * 0.25);
        e.set(0, -a, 0); q.setFromEuler(e);
        m.compose(new THREE.Vector3(c.x + Math.cos(a) * r, y + Math.sin(t + i) * 0.15, c.z + Math.sin(a) * r), q, new THREE.Vector3(1, 1, 1));
        this.school.setMatrixAt(i, m);
      }
      this.school.instanceMatrix.needsUpdate = true;
    }
    // dolphins: a pod arcs out of the water in open sea now and then
    this.pod.next -= dt;
    if (this.pod.t < 0 && this.pod.next <= 0) {
      const s = this.find(p, 40, 110, (h) => h < -10, 8);
      this.pod.next = 25 + Math.random() * 50;
      if (s) { const a = Math.random() * 6.28; this.pod = { t: 0, next: this.pod.next, s, dir: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), splashed: [] }; }
    }
    for (let i = 0; i < 3; i++) {
      const d = this.dolphins[i], pod = this.pod;
      d.obj.visible = pod.t >= 0;
      if (!d.obj.visible) continue;
      const lt = pod.t - i * 0.35, jump = (lt % 2.2) / 2.2, n = Math.floor(lt / 2.2);
      const along = pod.t * 6 - i * 2, pos = pod.s.clone().addScaledVector(pod.dir, along);
      pos.x += (i - 1) * 1.6;
      const arc = lt > 0 && jump < 0.5 ? Math.sin((jump / 0.5) * Math.PI) * 1.8 : -1.5;
      d.obj.position.set(pos.x, SEA + arc, pos.z);
      d.obj.rotation.set(lt > 0 && jump < 0.5 ? -Math.cos((jump / 0.5) * Math.PI) * 0.7 : 0, Math.atan2(-pod.dir.x, -pod.dir.z), 0);
      if (lt > 0 && jump < 0.5 && !pod.splashed[i * 10 + n]) { pod.splashed[i * 10 + n] = 1; this.splash(pos.x, pos.z, 0.6); }
    }
    if (this.pod.t >= 0) { this.pod.t += dt; if (this.pod.t > 9) this.pod.t = -1; }
    // a whale breaches far out at sea, once in a while
    const w = this.whale;
    w.next -= dt;
    if (w.t < 0 && w.next <= 0) {
      w.next = 120 + Math.random() * 180;
      const s = this.find(p, 60, 160, (h) => h < -16, 10);
      if (s) { w.t = 0; w.s = s; w.yaw = Math.random() * 6.28; w.splashed = false; }
    }
    w.obj.visible = w.t >= 0;
    if (w.t >= 0) {
      w.t += dt;
      const k = w.t / 4.5, rise = Math.sin(Math.min(1, k) * Math.PI);
      w.obj.position.set(w.s.x, SEA - 6 + rise * 9, w.s.z);
      w.obj.rotation.set(-1.1 + k * 1.6, w.yaw, 0.6 * k);
      if (k > 0.85 && !w.splashed) { w.splashed = true; this.splash(w.s.x, w.s.z, 2.5); }
      if (k > 1.2) w.t = -1;
    }
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const s = this.splashes[i];
      s.life -= dt; s.v.y -= 9 * dt; s.m.position.addScaledVector(s.v, dt);
      if (s.life <= 0 || s.m.position.y < SEA - 0.5) { this.group.remove(s.m); s.m.geometry.dispose(); this.splashes.splice(i, 1); }
    }
    // butterflies: flutter around low over the grass by day
    for (const b of this.butterflies) {
      if (reanchor && (!b.home || b.home.distanceTo(p) > 30)) {
        const first = !b.home;
        const h = this.find(p, first ? 16 : 6, 24, (y) => y > 2.8 && y < 18);
        if (h) { b.home = h; if (first || b.pos.distanceTo(p) > 40) b.pos.copy(h).setY(h.y + 0.8); } // otherwise it flutters over
      }
      b.obj.visible = day && !!b.home && !underwater;
      if (!b.obj.visible) continue;
      b.vel.x += (Math.random() - 0.5) * dt * 8 + (b.home.x - b.pos.x) * dt * 0.3; b.vel.z += (Math.random() - 0.5) * dt * 8 + (b.home.z - b.pos.z) * dt * 0.3;
      b.vel.y += (Math.random() - 0.5) * dt * 6 + (b.home.y + 0.9 - b.pos.y) * dt * 1.5;
      b.vel.multiplyScalar(0.97);
      b.pos.addScaledVector(b.vel, dt);
      b.obj.position.copy(b.pos);
      b.obj.rotation.y = Math.atan2(-b.vel.x, -b.vel.z);
      const flap = Math.sin(t * 22 + b.phase) * 0.9;
      b.obj.userData.wings[0].rotation.z = flap; b.obj.userData.wings[1].rotation.z = -flap;
    }
    // fireflies: drift and blink over the land at night
    this.fireflies.visible = night > 0.5 && !underwater;
    if (this.fireflies.visible) {
      // Each firefly lives at a fixed spot in a 44 m tile that repeats around the player, so they stay where they
      // are as you walk and only wrap round at the edge of the swarm, far from you.
      const pos = this.fireflies.geometry.attributes.position, T = 44;
      for (let i = 0; i < 80; i++) {
        const [a, b, r] = this.ffSeed[i];
        const bx = (a / 6.28) * T + Math.cos(t * 0.05 * (1 + r) + b) * 2.5, bz = (b / 6.28) * T + Math.sin(t * 0.04 + a) * 2.5;
        const x = bx + T * Math.round((p.x - bx) / T), z = bz + T * Math.round((p.z - bz) / T), gh = this.gen.height(x, z);
        const blink = Math.sin(t * (1.5 + r) + a * 10) > 0.2;
        pos.setXYZ(i, x, blink && gh > 1 ? gh + 0.6 + Math.sin(t + a) * 0.5 : -999, z);
      }
      pos.needsUpdate = true;
      this.fireflies.material.opacity = Math.min(1, (night - 0.5) * 3);
    }
  }
}
