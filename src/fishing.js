// Fishing with a rod (slot 3, swapped with the spear by pressing 3 again). Left click casts the float onto open
// water. A fish nibbles (don't strike yet), then bites: the float goes under and you have a moment to click.
// Then reel: hold the mouse to wind in, let go when the line gets tight or it snaps. Big fish pull harder and
// give two fish. Fishing skill (0..10) widens the bite window and eases the tension; feathers make a lure that
// brings bites sooner. Only you see your line (it isn't sent to friends).
import * as THREE from 'three';
import { SEA } from './gen.js';

const CAST_RANGE = 20;

export class Fishing {
  constructor(game) {
    this.game = game;
    this.state = 'idle';
    // the rod in our hands
    const rod = new THREE.Group();
    const cane = new THREE.MeshPhongMaterial({ color: 0xb08a4e, shininess: 30, specular: 0x332a1a });
    const cork = new THREE.MeshLambertMaterial({ color: 0x9a7650 }), dark = new THREE.MeshPhongMaterial({ color: 0x2a2a2e, shininess: 60, specular: 0x555555 });
    // a bamboo pole: thin, tapering, with knots; a cork grip and a little reel near the hand
    const pole = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.013, 1.45, 6).translate(0, 0.72, 0), cane); pole.add(shaft);
    for (const y of [0.3, 0.6, 0.88, 1.12]) { const k = new THREE.Mesh(new THREE.CylinderGeometry(0.013 - y * 0.0055, 0.013 - y * 0.0055, 0.014, 6), cane); k.position.y = y; pole.add(k); }
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.2, 8), cork); grip.position.y = -0.06; pole.add(grip);
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.022, 10).rotateZ(Math.PI / 2), dark); reel.position.set(0, 0.08, 0.035); pole.add(reel);
    pole.rotation.set(-0.95, 0, -0.32);
    rod.add(pole);
    this.tipLocal = new THREE.Vector3(0, 1.45, 0).applyEuler(pole.rotation);
    rod.position.set(0.3, -0.34, -0.42);
    rod.visible = false;
    game.camera.add(rod);
    this.rod = rod;
    // float and line
    this.float = new THREE.Group();
    const red = new THREE.MeshLambertMaterial({ color: 0xd8282a, flatShading: true }), white = new THREE.MeshLambertMaterial({ color: 0xf2f0ea, flatShading: true });
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), red); this.float.add(top);
    const bot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), white); this.float.add(bot);
    this.float.visible = false; game.scene.add(this.float);
    this.lineGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(3 * 12), 3));
    this.line = new THREE.Line(this.lineGeo, new THREE.LineBasicMaterial({ color: 0xeeeeee, transparent: true, opacity: 0.7 }));
    this.line.frustumCulled = false; this.line.visible = false; game.scene.add(this.line);
    this.reelEl = document.getElementById('reel');
    this.spot = new THREE.Vector3(); this.from = new THREE.Vector3();
  }
  get now() { return this.game.time; } // game seconds (follows the frame clock)
  skill() { return this.game.skills.fish || 0; }

  // Where the look ray meets open water (null if it hits ground first, or the water is too shallow).
  waterSpot(eye, dir) {
    if (dir.y > -0.02) return null;
    const t = (eye.y - SEA) / -dir.y;
    if (t > CAST_RANGE || t < 2) return null;
    if (this.game.terrain.raycast(eye, dir, t)) return null;
    const p = eye.clone().addScaledVector(dir, t);
    const depth = SEA - this.game.gen.height(p.x, p.z);
    return depth > 0.35 ? { p, depth } : null; // knee-deep is enough (bites are slower in the shallows)
  }

  reset(msg) {
    this.state = 'idle';
    this.float.visible = false; this.line.visible = false;
    this.reelEl.classList.add('hidden');
    if (msg) this.game.hud.toast(msg, 2);
  }

  // called every frame while the rod is in hand (or a line is out)
  update(dt, dir, holding) {
    const g = this.game, inp = g.input, cam = g.camera, t = this.now;
    this.rod.visible = holding && !g.dead && !g.ride;
    if (!holding || g.dead || g.ride || g.player.swimming) { if (this.state !== 'idle') this.reset(); return; }
    const click = inp.mousePressed[0], down = inp.mouseDown[0];
    const tip = this.rod.localToWorld(this.tipLocal.clone());
    if (this.state === 'idle') {
      const w = this.waterSpot(cam.position, dir);
      g.hud.setTargetHint(w ? (w.depth < 1.5 ? 'Left click: cast here (shallow: bites come slowly)' : 'Left click: cast here') : 'Fishing rod: aim at the water, up to 20 m out (3 swaps back to the spear)');
      if (click && w) {
        this.state = 'flying'; this.t0 = t; this.spot.copy(w.p); this.depth = w.depth; this.from.copy(tip); this.float.position.copy(tip);
        this.float.visible = true; this.line.visible = true;
        g.audio.play('cast');
      }
      return;
    }
    if (this.float.position.distanceTo(g.player.pos) > 24) { this.reset('You walked off and reeled in'); return; }
    if (this.state === 'flying') {
      const k = Math.min(1, (t - this.t0) / 0.6);
      this.float.position.lerpVectors(this.from, this.spot, k);
      this.float.position.y += Math.sin(k * Math.PI) * 2.5;
      if (k >= 1) {
        this.state = 'waiting'; this.float.position.copy(this.spot);
        g.audio.play('plop', this.spot.clone());
        // when the bite comes: sooner in deeper water, at dawn and dusk, and with a feather lure
        const phase = g.dayPhase(), dusk = Math.min(Math.abs(phase - 0.27), Math.abs(phase - 0.75)) < 0.06;
        const wait = (3 + Math.random() * 8) * (this.depth < 1.5 ? 1.5 : 1) * (dusk ? 0.7 : 1) * (g.inv.feather > 0 ? 0.75 : 1);
        this.biteAt = t + wait;
        this.nibbles = [];
        const n = Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) this.nibbles.push(t + wait * (0.3 + Math.random() * 0.6));
        this.nibbles.sort((a, b) => a - b);
      }
    }
    if (this.state === 'waiting') {
      let dip = 0;
      if (this.nibbles.length && t >= this.nibbles[0]) { if (t - this.nibbles[0] > 0.18) { this.nibbles.shift(); } else { dip = 0.05; if (!this.nibbled) g.audio.play('nibble', this.spot.clone()); this.nibbled = true; } } else this.nibbled = false;
      this.float.position.y = SEA + Math.sin(t * 2.2) * 0.02 - dip;
      g.hud.setTargetHint('Wait for the float to go under…');
      if (click) { this.reset('Too soon: you scared it off'); return; }
      if (t >= this.biteAt) { this.state = 'bite'; this.biteEnd = t + 0.75 + this.skill() * 0.06; g.audio.play('bite', this.spot.clone()); }
    }
    if (this.state === 'bite') {
      this.float.position.y = SEA - 0.12 + Math.sin(t * 30) * 0.03;
      g.hud.setTargetHint('NOW! Click!');
      if (click) {
        this.state = 'reel'; this.progress = 15; this.tension = 20; this.reelT = 0;
        this.big = Math.random() < (this.depth > 3 ? 0.35 : 0.18);
        this.reelEl.classList.remove('hidden');
      } else if (t > this.biteEnd) { this.reset('It got away: strike as soon as the float goes under'); return; }
    }
    if (this.state === 'reel') {
      this.reelT += dt;
      const sk = this.skill(), str = this.big ? 1.6 : 1;
      // the fish fights in bursts
      const pull = 0.55 + 0.9 * Math.max(0, Math.sin(this.reelT * (this.big ? 2.3 : 1.7) + Math.sin(this.reelT * 0.7) * 2));
      if (down) {
        this.progress += (18 + sk) * dt / Math.sqrt(str);
        this.tension += (34 * pull * str - sk * 1.2) * dt;
        if ((this.reelTick = (this.reelTick || 0) + dt) > 0.09) { this.reelTick = 0; g.audio.play('reel'); }
      } else {
        this.tension -= 48 * dt;
        this.progress -= 2 * str * dt; // it swims off a little
      }
      this.tension = Math.max(0, this.tension); this.progress = Math.max(0, this.progress);
      // the float comes towards us as we reel
      const k = Math.min(1, this.progress / 100);
      const shore = g.player.pos.clone(); shore.y = SEA;
      this.float.position.lerpVectors(this.spot, shore, k * 0.85);
      this.float.position.y = SEA - 0.05 + Math.sin(t * 18) * 0.04 * pull;
      this.reelEl.innerHTML = `<div class="reel-row"><span>Reel</span><div class="bar"><i style="width:${Math.min(100, this.progress)}%"></i></div></div>
        <div class="reel-row"><span>Line</span><div class="bar tension"><i style="width:${Math.min(100, this.tension)}%"></i></div></div>`;
      g.hud.setTargetHint(this.big ? 'A big one! Hold to reel, let go when the line is tight' : 'Hold to reel in, let go when the line gets tight');
      if (this.tension >= 100) { g.audio.play('snap'); this.reset(this.big ? 'Snap! The big one broke the line' : 'Snap! The line broke'); return; }
      if (this.reelT > 45) { this.reset('It slipped the hook'); return; }
      if (this.progress >= 100) {
        const n = this.big ? 2 : 1;
        g.inv.fishRaw += n; g.invChanged = true;
        g.skills.fish = Math.min(10, (g.skills.fish || 0) + (this.big ? 0.75 : 0.5));
        g.audio.play('splash', this.spot.clone());
        this.reset();
        g.hud.toast(`${this.big ? 'A big fish! ' : ''}+${n} raw fish  ·  fishing skill ${Math.floor(g.skills.fish)}/10`, 2.5);
        g.saveNow(true);
        return;
      }
    }
    // the line: a sagging curve from the rod tip to the float
    const pos = this.lineGeo.attributes.position, a = tip, b = this.float.position, n = pos.count;
    const sag = this.state === 'reel' ? 0.05 + (1 - this.tension / 100) * 0.4 : 0.6;
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      pos.setXYZ(i, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k - Math.sin(k * Math.PI) * sag, a.z + (b.z - a.z) * k);
    }
    pos.needsUpdate = true;
  }
}
