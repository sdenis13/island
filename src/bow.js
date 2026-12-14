// The bow: hold the left button to draw (about a second for a full draw), let go to shoot. A fuller draw flies
// further and hits harder. Arrows arc in the air, barely go anywhere underwater, and stick where they land: walk over
// them to get them back. Works on anything you can hit with the spear, conch maidens included (their shell still
// counts). Flight, hits and pick-ups are the projectile code in src/diving.js.
import * as THREE from 'three';
import { SEA } from './gen.js';

export const ARROW_DMG = [10, 36]; // at the lightest and the fullest draw
const DRAW_S = 0.9;

// The bow in your left hand, upright: the limbs bulge away from you (-z), the string runs tip to tip and comes back
// toward you as you draw, with the arrow on it.
const TIP = 0.42;
function bowMesh() {
  const g = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x6b4426 }), grip = new THREE.MeshLambertMaterial({ color: 0x2e2018 });
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, TIP, 0), new THREE.Vector3(0, 0, -0.3), new THREE.Vector3(0, -TIP, 0));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.013, 6), wood));
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 8), grip); handle.position.set(0, 0, -0.15); g.add(handle);
  const sMat = new THREE.MeshBasicMaterial({ color: 0xe8e0c8 });
  const halves = [1, -1].map((sy) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 1, 4), sMat); g.add(m); return { m, sy }; });
  const shaft = new THREE.Group();
  shaft.add(new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.7, 5).rotateX(Math.PI / 2).translate(0, 0, -0.35), wood));
  shaft.add(new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.05, 5).rotateX(-Math.PI / 2).translate(0, 0, -0.72), new THREE.MeshLambertMaterial({ color: 0x777a80 })));
  g.add(shaft);
  g.userData = { halves, shaft };
  return g;
}

export class Bow {
  constructor(game) {
    this.game = game;
    this.draw = 0; this.was = false; this.cool = 0;
    this.mesh = bowMesh();
    this.mesh.position.set(0.1, -0.17, -0.55); this.mesh.rotation.set(0, 0, -0.3); this.mesh.scale.setScalar(0.8);
    this.mesh.visible = false;
    game.camera.add(this.mesh);
    this.setString(0);
  }
  setString(k) {
    const u = this.mesh.userData, nock = new THREE.Vector3(0, 0, k * 0.32); // drawn back toward you
    for (const { m, sy } of u.halves) {
      const a = new THREE.Vector3(0, sy * TIP, 0);
      m.position.copy(a).add(nock).multiplyScalar(0.5);
      m.scale.y = a.distanceTo(nock);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nock.clone().sub(a).normalize());
    }
    u.shaft.position.z = nock.z;
  }
  get has() { return this.game.inv.bow > 0; }
  update(dt, dir) {
    const g = this.game, inp = g.input, arrows = g.inv.arrow || 0;
    this.cool -= dt;
    const down = !!inp.mouseDown[0];
    if (!arrows) {
      this.draw = 0; this.setString(0); this.mesh.userData.shaft.visible = false;
      g.hud.setTargetHint('Bow: no arrows (Tab: 1 palm wood + 1 stone + 1 feather make 4). Walk over the ones you shot to get them back.');
      this.was = down; return;
    }
    this.mesh.userData.shaft.visible = this.cool <= 0;
    if (down && this.cool <= 0) this.draw = Math.min(1, this.draw + dt / DRAW_S);
    else if (this.was && !down && this.draw > 0.12) this.shoot(dir);
    else if (!down) this.draw = Math.max(0, this.draw - dt * 3);
    this.was = down;
    this.setString(this.draw);
    const m = g.mobs.pick(g.camera.position, dir, 30);
    g.hud.setTargetHint(this.draw > 0 ? `Drawing… ${Math.round(this.draw * 100)}%  ·  let go to shoot` : `${m ? `Aiming at the ${g.mobName(m)}  ·  ` : ''}Bow: hold left click to draw, let go to shoot  ·  ${arrows} arrow${arrows > 1 ? 's' : ''}  ·  3: next weapon`);
  }
  shoot(dir) {
    const g = this.game, k = this.draw, eye = g.camera.position, under = eye.y < SEA;
    g.inv.arrow--; g.invChanged = true;
    this.draw = 0; this.cool = 0.45;
    const p = eye.clone().addScaledVector(dir, 0.5).add(new THREE.Vector3(0, -0.06, 0));
    const vel = dir.clone().multiplyScalar((under ? 6 : 14) + k * (under ? 6 : 30));
    const dmg = Math.round(ARROW_DMG[0] + (ARROW_DMG[1] - ARROW_DMG[0]) * k);
    g.diving.addBolt(p, vel, true, 'arrow', dmg);
    g.audio.play('swish', null);
    g.net.send({ t: 'bolt', k: 'arrow', p: p.toArray().map((x) => +x.toFixed(2)), v: vel.toArray().map((x) => +x.toFixed(2)) });
  }
  setVisible(v) { this.mesh.visible = v; if (!v) { this.draw = 0; this.was = false; } }
}
