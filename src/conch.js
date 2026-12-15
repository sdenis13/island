// Conch maiden (and the Matriarch): a sea-witch's upper body rising out of the mouth of a real spiral conch, which
// rides on six jointed spider-crab legs. Faces -z, feet at y = 0.
// userData (driven by mobs.js renderSeafolk): legs (groups, swing on x to walk), body (the shell, bobs), maiden
// (slides between mIn and mOut and shrinks into the shell when hit), lid (the shell's door, shows when she's shut
// in), arms (groups, rotation.x raises them), head, eyes, eyeMat, skin (the shell material, flashes red when hit),
// skinMat, open.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------- the shell ----------
// A tube coiling down a logarithmic helix (Raup's seashell model): apex at the origin, each turn twice the size of the
// one before, the cross-section an upright oval with knobs on its shoulder and a flared outer lip at the mouth. The
// mouth ends at THETA, centred at (-A, -B, 0) and facing -z.
const TURNS = 5, THETA = TURNS * Math.PI * 2, K = Math.log(40) / THETA, A = 0.24, B = 1.05, R = 0.34;
function shellFrame(t) { // centre, the way the tube grows, and the cross-section's axes at angle t
  const g = Math.exp(K * (t - THETA));
  const c = new THREE.Vector3(A * g * Math.cos(t), -B * g, A * g * Math.sin(t));
  const radial = new THREE.Vector3(Math.cos(t), 0, Math.sin(t));
  const ahead = new THREE.Vector3(-Math.sin(t), 0, Math.cos(t));
  return { g, c, radial, ahead };
}
function shellGeometry(matriarch) {
  const NT = 150, NP = 22, pos = [], col = [], idx = [];
  const base = matriarch ? [0.34, 0.2, 0.36] : [0.96, 0.89, 0.76];
  const band = matriarch ? [0.62, 0.22, 0.42] : [0.8, 0.52, 0.32];
  const dark = matriarch ? [0.18, 0.08, 0.2] : [0.58, 0.36, 0.22];
  const knobs = matriarch ? 9 : 7, knobH = matriarch ? 0.8 : 0.6;
  for (let i = 0; i <= NT; i++) {
    const t = (i / NT) * THETA, { g, c, radial } = shellFrame(t);
    const flare = smooth(THETA - 1.1, THETA, t);                  // the mouth's outer lip flares out like a wing
    for (let j = 0; j <= NP; j++) {
      const p = (j / NP) * Math.PI * 2, cp = Math.cos(p), sp = Math.sin(p);
      // knobs ride the shoulder of each whorl (outward and up), several per turn
      const shoulder = Math.pow(Math.max(0, Math.cos(p - 0.9)), 6);
      const knob = shoulder * Math.pow(Math.max(0, Math.cos(t * knobs * 0.5)), 8) * knobH * (1 - flare);
      let r = R * g * (1 + knob);
      let out = cp * r * (1 + flare * 0.38 * Math.max(0, cp + 0.2)), up = sp * r * (1.12 + 0.2 * smooth(0, THETA * 0.7, t) * (1 - flare)) * (1 + flare * 0.15);
      const v = c.clone().addScaledVector(radial, out); v.y += up;
      pos.push(v.x, v.y, v.z);
      // colour: cream with brown growth bands across the whorl and fine spiral cords along it; darker towards the tip
      // zigzag bands like a tropical shell: the band wanders back and forth around the whorl
      const growth = smooth(0.55, 0.8, 0.5 + 0.5 * Math.sin(t * 2.6 + Math.sin(p * 4 + t) * 0.9));
      const cord = 0.5 + 0.5 * Math.cos(p * 9);
      const tip = 1 - smooth(0, THETA * 0.55, t);
      const k = Math.min(1, growth * 0.85 + cord * 0.12) * (1 - flare * 0.6);
      for (let ch = 0; ch < 3; ch++) col.push(THREE.MathUtils.lerp(THREE.MathUtils.lerp(base[ch], band[ch], k), dark[ch], tip * 0.6) * (0.9 + 0.1 * cord));
    }
  }
  for (let i = 0; i < NT; i++) for (let j = 0; j < NP; j++) {
    const a = i * (NP + 1) + j, b = a + NP + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col.map((x) => Math.pow(x, 2.2)), 3)); // sRGB -> linear
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// ---------- the maiden ----------
function torsoGeometry() {
  const pts = [[0.0, -0.08], [0.15, -0.08], [0.17, 0.02], [0.13, 0.18], [0.155, 0.32], [0.185, 0.42], [0.2, 0.48], [0.16, 0.55], [0.07, 0.6], [0.05, 0.66], [0.0, 0.67]];
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 14).scale(1, 1, 0.72);
}
function limb(r0, r1, len, seg = 7) { return new THREE.CylinderGeometry(r1, r0, len, seg).translate(0, -len / 2, 0); }
function hairLock(rand, side, front) {
  const pts = [];
  const a = side * (0.3 + rand() * 1.1), sway = (rand() - 0.5) * 0.12, len = front ? 0.5 : 0.62 + rand() * 0.35;
  for (let k = 0; k <= 6; k++) {
    const s = k / 6;
    const x = Math.sin(a) * (0.12 + s * 0.06) + Math.sin(s * 5 + a * 3) * 0.035 + sway * s;
    const z = front ? -0.02 - s * 0.12 : 0.04 + Math.cos(a) * 0.08 + s * (0.12 + rand() * 0.06);
    pts.push(new THREE.Vector3(x, 0.08 - s * len, z));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.024 + rand() * 0.012, 5, false);
}
function finGeometry() { // a fin-shaped ear: a fan of three spines with webbing
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(0.02, 0.13); s.quadraticCurveTo(0.05, 0.08, 0.08, 0.11); s.quadraticCurveTo(0.09, 0.05, 0.12, 0.04); s.quadraticCurveTo(0.07, 0.0, 0, 0);
  return new THREE.ShapeGeometry(s);
}

// Parts that never move against each other are merged into one mesh per material (a raid has many maidens).
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
const placed = (geo, [x, y, z], [rx, ry, rz] = [0, 0, 0], sc = 1, order = 'XYZ') =>
  geo.clone().applyMatrix4(M4.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, order)), ONE.clone().multiplyScalar(sc)));
const merge = (list) => { const g = mergeGeometries(list.map((x) => x.index ? x.toNonIndexed() : x)); g.computeBoundingSphere(); return g; };
let cache = {};
function geometries(matriarch) {
  const key = matriarch ? 'm' : 'c';
  if (cache[key]) return cache[key];
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const hair = [];
  for (let i = 0; i < 12; i++) hair.push(hairLock(rand, i % 2 ? 1 : -1, false));
  for (let i = 0; i < 4; i++) hair.push(hairLock(rand, i % 2 ? 1 : -1, true));
  const frill = new THREE.CircleGeometry(0.1, 8).scale(1, 1.6, 1), pearl = new THREE.SphereGeometry(0.014, 6, 4);
  const finger = new THREE.ConeGeometry(0.009, 0.07, 4).translate(0, -0.035, 0), fin = finGeometry();
  const thigh = limb(0.04, 0.03, 0.72, 8), spine = new THREE.ConeGeometry(0.014, 0.09, 4);
  const coral = new THREE.CylinderGeometry(0.012, 0.022, 0.2, 5).translate(0, 0.1, 0);
  return (cache[key] = {
    frills: merge(Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * Math.PI * 2; return placed(frill, [Math.cos(a) * 0.17, -0.02, Math.sin(a) * 0.13], [-0.9, -a + Math.PI / 2, 0], 1, 'YXZ'); })),
    pearls: merge(Array.from({ length: 13 }, (_, i) => { const a = Math.PI * (0.15 + 0.7 * (i / 12)); return placed(pearl, [Math.cos(a) * 0.1, 0.56 - Math.sin(a) * 0.06, -Math.sin(a) * 0.075]); })),
    hairAll: merge(hair),
    fins: merge([placed(fin, [0.1, 0, 0], [0, -0.3, 0.2]), placed(fin, [-0.1, 0, 0], [0, Math.PI + 0.3, -0.2])]),
    handAll: merge([new THREE.SphereGeometry(0.035, 8, 6).scale(0.8, 1.3, 0.45), ...[0, 1, 2].map((f) => placed(finger, [(f - 1) * 0.018, -0.035, 0], [0, 0, (f - 1) * 0.25]))]),
    thighAll: merge([placed(thigh, [0, 0, 0], [Math.PI, 0, 0]), placed(spine, [0, 0.25, 0.035], [0.9, 0, 0]), placed(spine, [0, 0.48, 0.035], [0.9, 0, 0]), new THREE.SphereGeometry(0.042, 8, 6)]),
    crown: merge(Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2, rot = [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5];
      const twig = placed(coral, [0, 0.13, 0], [0, 0, 0.7], 0.5);
      return merge([coral.clone(), twig]).applyMatrix4(M4.compose(V.set(Math.cos(a) * 0.09, 0.1, Math.sin(a) * 0.09), Q.setFromEuler(E.set(...rot)), ONE));
    })),
    shell: shellGeometry(matriarch),
    torso: torsoGeometry(),
    head: new THREE.SphereGeometry(0.125, 16, 12).scale(0.86, 1.08, 0.92),
    jaw: new THREE.SphereGeometry(0.085, 12, 8).scale(1, 0.8, 1),
    eye: new THREE.SphereGeometry(0.03, 10, 6).scale(1.45, 0.62, 0.5),
    hair,
    upper: limb(0.042, 0.034, 0.27), fore: limb(0.033, 0.024, 0.25),
    shin: limb(0.03, 0.01, 1.5, 8),
    joint: new THREE.SphereGeometry(0.042, 8, 6),
    tip: new THREE.ConeGeometry(0.014, 0.12, 5).rotateX(Math.PI).translate(0, -0.06, 0),
    spike: new THREE.ConeGeometry(0.05, 0.4, 5).translate(0, 0.2, 0),
  });
}

export function conchMesh(matriarch) {
  const G = geometries(matriarch);
  const g = new THREE.Group();
  const shellMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 });
  const innerMat = new THREE.MeshStandardMaterial({ color: matriarch ? lin(0.55, 0.16, 0.3) : lin(0.82, 0.44, 0.38), roughness: 0.5, side: THREE.BackSide });
  const skinMat = new THREE.MeshStandardMaterial({ color: matriarch ? lin(0.45, 0.58, 0.68) : lin(0.55, 0.8, 0.76), roughness: 0.55 });
  const hairMat = new THREE.MeshStandardMaterial({ color: matriarch ? lin(0.2, 0.08, 0.22) : lin(0.08, 0.26, 0.17), roughness: 0.7 });
  const finMat = new THREE.MeshStandardMaterial({ color: matriarch ? lin(0.75, 0.4, 0.7) : lin(0.6, 0.9, 0.85), roughness: 0.5, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  const legMat = new THREE.MeshStandardMaterial({ color: matriarch ? lin(0.32, 0.1, 0.16) : lin(0.74, 0.3, 0.18), roughness: 0.5 });
  const bandMat = new THREE.MeshStandardMaterial({ color: matriarch ? lin(0.7, 0.55, 0.62) : lin(0.98, 0.86, 0.72), roughness: 0.5 });
  const tipMat = new THREE.MeshStandardMaterial({ color: lin(0.12, 0.06, 0.05), roughness: 0.4 });
  const frillMat = new THREE.MeshStandardMaterial({ color: matriarch ? lin(0.8, 0.28, 0.45) : lin(1.0, 0.55, 0.45), roughness: 0.4, side: THREE.DoubleSide });
  const pearlMat = new THREE.MeshStandardMaterial({ color: lin(0.97, 0.95, 0.9), roughness: 0.15 });

  const body = new THREE.Group(); body.position.y = 1.05; g.add(body);
  // the shell stands up behind her like a hood, its spire tilted a little back, its mouth looking forward
  const shell = new THREE.Group();
  { // turn the shell so its axis (local +y, towards the spire) points up and back and its mouth faces forward
    const ahead = shellFrame(THETA).ahead, up = new THREE.Vector3(0, 1, 0);
    const S = new THREE.Vector3(0, 1, 0.55).normalize(), N = new THREE.Vector3(0, 0.55, -1).normalize();
    const local = new THREE.Matrix4().makeBasis(ahead, up, ahead.clone().cross(up));
    const want = new THREE.Matrix4().makeBasis(N, S, N.clone().cross(S));
    shell.quaternion.setFromRotationMatrix(want.multiply(local.transpose()));
  }
  shell.scale.setScalar(0.95);
  shell.add(new THREE.Mesh(G.shell, shellMat), new THREE.Mesh(G.shell, innerMat));
  if (matriarch) { // the Matriarch's shell bristles with long spines along its last turn
    G.spikes ||= merge(Array.from({ length: 7 }, (_, k) => {
      const t = THETA - 0.6 - k * 0.75, { c, radial, g: s } = shellFrame(t);
      const dir = radial.clone().multiplyScalar(0.62).add(new THREE.Vector3(0, 0.8, 0)).normalize();
      return G.spike.clone().applyMatrix4(M4.compose(c.clone().addScaledVector(dir, R * s * 1.1), Q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir), ONE.clone().multiplyScalar(0.6 + s * 0.6)));
    }));
    shell.add(new THREE.Mesh(G.spikes, shellMat));
  }
  // put the mouth's centre just in front of the body's middle
  shell.updateMatrix();
  const mouth = shellFrame(THETA), mouthC = mouth.c.clone().applyMatrix4(shell.matrix), mouthN = mouth.ahead.clone().applyQuaternion(shell.quaternion).normalize();
  shell.position.set(-mouthC.x, -mouthC.y - 0.18, -mouthC.z - 0.2);
  { // the mouth sits on one side of a conch's last whorl: slide the shell so its bulk is behind her, not off to one side
    const box = new THREE.Box3().setFromBufferAttribute(G.shell.attributes.position).applyMatrix4(shell.matrix);
    shell.position.x -= (box.min.x + box.max.x) / 2 - mouthC.x;
  }
  body.add(shell);
  shell.updateMatrix();
  const mc = shellFrame(THETA).c.clone().applyMatrix4(shell.matrix);                      // the mouth in body space
  // the door (operculum) that closes the mouth when she pulls in
  const lid = new THREE.Mesh(new THREE.CircleGeometry(0.3, 14).scale(1.0, 1.15, 1), new THREE.MeshStandardMaterial({ color: lin(0.3, 0.17, 0.09), roughness: 0.45, side: THREE.DoubleSide }));
  lid.position.copy(mc).addScaledVector(mouthN, 0.02); lid.lookAt(lid.position.clone().add(mouthN)); lid.visible = false; body.add(lid);

  // ---- the maiden, rising out of the mouth ----
  const maiden = new THREE.Group(); body.add(maiden);
  const mOut = mc.clone().addScaledVector(mouthN, 0.05).add(new THREE.Vector3(0, 0.02, 0)), mIn = mc.clone().addScaledVector(mouthN, -0.4);
  maiden.position.copy(mOut);
  maiden.add(new THREE.Mesh(G.torso, skinMat));
  maiden.add(new THREE.Mesh(G.frills, frillMat));                    // a frilly pink mantle where she grows out of the shell
  maiden.add(new THREE.Mesh(G.pearls, pearlMat));                    // a string of pearls
  const head = new THREE.Group(); head.position.set(0, 0.8, -0.01); maiden.add(head);
  head.add(new THREE.Mesh(G.head, skinMat));
  const jaw = new THREE.Mesh(G.jaw, skinMat); jaw.position.set(0, -0.06, -0.025); head.add(jaw);
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.6, 2.4) });
  const eyes = [];
  for (const x of [-0.045, 0.045]) { const e = new THREE.Mesh(G.eye, eyeMat); e.position.set(x, 0.0, -0.105); e.rotation.z = x > 0 ? 0.25 : -0.25; head.add(e); eyes.push(e); }
  head.add(new THREE.Mesh(G.fins, finMat), new THREE.Mesh(G.hairAll, hairMat));
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.132, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.9, 1.06, 0.95), hairMat);
  cap.position.set(0, 0.01, 0.015); cap.rotation.x = 0.35; head.add(cap);
  if (matriarch) { // a crown of red coral
    head.add(new THREE.Mesh(G.crown, new THREE.MeshStandardMaterial({ color: lin(0.95, 0.35, 0.3), roughness: 0.5 })));
  }
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(side * 0.19, 0.5, 0); maiden.add(arm);
    arm.add(new THREE.Mesh(G.upper, skinMat));
    const elbow = new THREE.Group(); elbow.position.y = -0.27; elbow.rotation.x = -0.5; arm.add(elbow);
    elbow.add(new THREE.Mesh(G.fore, skinMat));
    const hand = new THREE.Group(); hand.position.y = -0.27; elbow.add(hand);
    hand.add(new THREE.Mesh(G.handAll, skinMat));
    arm.rotation.set(-0.9, 0, side * 0.22); arms.push(arm);
  }

  // ---- six jointed spider-crab legs: up and out from under the shell, then a long shin down to the ground ----
  const legs = [];
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -1 : 1, z = -0.08 + (i % 3) * 0.3;
    const leg = new THREE.Group(); leg.position.set(side * 0.34, -0.14, z); body.add(leg);
    const thigh = new THREE.Group(); thigh.rotation.z = -side * 0.75; leg.add(thigh);
    thigh.add(new THREE.Mesh(G.thighAll, legMat));                   // thigh, its spines and the hip joint
    const knee = new THREE.Group(); knee.position.set(side * 0.49, 0.53, 0); leg.add(knee);
    knee.add(new THREE.Mesh(G.joint, bandMat));
    const shin = new THREE.Group(); shin.rotation.z = side * 0.3; knee.add(shin);
    shin.add(new THREE.Mesh(G.shin, legMat));
    const tip = new THREE.Mesh(G.tip, tipMat); tip.position.y = -1.48; shin.add(tip);
    legs.push(leg);
  }

  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { legs, body, maiden, mIn, mOut, lid, arms, head, eyes, eyeMat, skin: shellMat, skinMat, open: 1 };
  if (matriarch) g.scale.setScalar(1.6);
  return g;
}
