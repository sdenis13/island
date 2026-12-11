// Fixed sights: the shipwreck on the Wreck Islets and the glowing, smoking volcano crater.
import * as THREE from 'three';
import { makeGlowTexture } from './shaders.js';
import { mulberry32 } from './noise.js';

const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

export function createLandmarks(scene, gen) {
  const colliders = [];
  const rand = mulberry32(gen.seed ^ 0x77aa);

  // ---- shipwreck: a broken hull lying on its side at the edge of the biggest wreck islet ----
  const isl = gen.islands.find((i) => i.type === 'wreck');
  const ang = rand() * Math.PI * 2;
  let wx = isl.x, wz = isl.z;
  for (let d = 0; d < isl.r * 1.6; d += 1) { const x = isl.x + Math.cos(ang) * d, z = isl.z + Math.sin(ang) * d; if (gen.height(x, z) < 0.3) break; wx = x; wz = z; }
  const wreck = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: lin(0.42, 0.34, 0.26), flatShading: true });
  const dark = new THREE.MeshLambertMaterial({ color: lin(0.3, 0.24, 0.18), flatShading: true });
  const L = 14;
  const keel = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, L), dark); keel.position.y = 0.25; wreck.add(keel);
  for (let i = 0; i < 9; i++) { // ribs, some broken
    const z = -L / 2 + 1 + i * 1.5, w = 2.6 * Math.sin(Math.PI * (0.15 + 0.7 * (i / 8))) + 0.8, h = 2.6 - (i % 3 === 2 ? 1.2 : 0);
    for (const side of [-1, 1]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.18, h, 0.2), dark);
      rib.position.set(side * w * 0.5, h / 2 + 0.2, z); rib.rotation.z = -side * 0.25; wreck.add(rib);
    }
  }
  for (let j = 0; j < 7; j++) { // hull planks along one side, gaps where it broke up
    const y = 0.5 + j * 0.35, len = L * (0.95 - j * 0.07) - (j % 2) * 2;
    const pl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, len), j % 3 ? wood : dark);
    pl.position.set(-1.3 - j * 0.05, y, (j % 2) * 1.2); pl.rotation.z = 0.25; wreck.add(pl);
  }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 9, 7), dark);
  mast.position.set(0.5, 3, 1); mast.rotation.z = -1.1; wreck.add(mast);
  wreck.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  wreck.position.set(wx, gen.height(wx, wz) - 0.4, wz);
  wreck.rotation.set(0, -ang + Math.PI / 2, 0.45);
  scene.add(wreck);
  for (let k = -L / 2 + 1; k <= L / 2 - 1; k += 2) {
    const p = new THREE.Vector3(0, 0, k).applyEuler(wreck.rotation).add(wreck.position);
    colliders.push({ x: p.x, z: p.z, r: 1.3, y: wreck.position.y, h: 3 });
  }

  // ---- Mara's Wardian case: a sealed glass plant case, buried in the sand a few metres inland from the wreck ----
  // (the terrain hides it until you dig down to it; the Middlemist's Red cutting is inside)
  const inl = new THREE.Vector3(isl.x - wx, 0, isl.z - wz).normalize();
  let cx = wx + inl.x * 5, cz = wz + inl.z * 5, ground = gen.height(cx, cz);
  for (let d = 3; d <= 14; d++) { const x = wx + inl.x * d, z = wz + inl.z * d, h = gen.height(x, z); if (h > ground) { cx = x; cz = z; ground = h; } } // the highest sand nearby
  const caseG = new THREE.Group();
  const frameMat = new THREE.MeshLambertMaterial({ color: lin(0.36, 0.25, 0.16), flatShading: true });
  const glass = new THREE.MeshLambertMaterial({ color: lin(0.75, 0.92, 0.9), transparent: true, opacity: 0.3, depthWrite: false });
  caseG.add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.6).translate(0, 0.06, 0), frameMat));          // base
  caseG.add(new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.42, 0.56).translate(0, 0.33, 0), glass));           // glass sides
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.42, 0.24, 4, 1).rotateY(Math.PI / 4).scale(1.05, 1, 0.7).translate(0, 0.66, 0), glass); caseG.add(roof);
  for (const [x, z] of [[-0.43, -0.28], [0.43, -0.28], [-0.43, 0.28], [0.43, 0.28]]) caseG.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.04).translate(x, 0.37, z), frameMat));
  caseG.add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.14, 8).translate(0, 0.19, 0), new THREE.MeshLambertMaterial({ color: lin(0.62, 0.32, 0.2) })));  // pot
  caseG.add(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.2, 4).translate(0, 0.35, 0), frameMat));
  const leaf = new THREE.MeshLambertMaterial({ color: lin(0.16, 0.38, 0.16), side: THREE.DoubleSide });
  for (let i = 0; i < 5; i++) { const l = new THREE.Mesh(new THREE.CircleGeometry(0.05, 5).scale(0.6, 1.3, 1), leaf); l.position.set(Math.cos(i * 1.3) * 0.06, 0.36 + i * 0.03, Math.sin(i * 1.3) * 0.06); l.rotation.set(-0.8, i * 1.3, 0); caseG.add(l); }
  const bloom = new THREE.MeshLambertMaterial({ color: lin(0.85, 0.18, 0.3), flatShading: true });
  for (let i = 0; i < 7; i++) { const pt = new THREE.Mesh(new THREE.SphereGeometry(0.045, 5, 3).scale(1, 0.5, 1), bloom); pt.position.set(Math.cos(i * 0.9) * 0.035, 0.47 + (i % 3) * 0.012, Math.sin(i * 0.9) * 0.035); caseG.add(pt); }
  caseG.position.set(cx, Math.round(ground) - 1.45, cz);   // the lid sits about half a metre under the sand
  caseG.rotation.y = -ang;
  scene.add(caseG);
  const wardian = {
    pos: caseG.position.clone(),
    // dug out: the two cells of sand just above the lid are gone
    uncovered(terrain) {
      const y = Math.round(caseG.position.y + 0.9);
      for (const [dx, dz] of [[0, 0], [0.4, 0], [-0.4, 0]]) if (terrain.solid(Math.round(cx + dx), y, Math.round(cz + dz))) return false;
      return true;
    },
  };

  // ---- volcano: glowing lava pool in the crater, and smoke ----
  const c = gen.crater();
  const lava = new THREE.Mesh(new THREE.CircleGeometry(c.r * 0.9, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.1, 0.15) }));
  lava.position.set(c.x, c.y + 1.2, c.z);
  scene.add(lava);
  const glowTex = makeGlowTexture(128, 2.5);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff6a20, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.position.set(c.x, c.y + 8, c.z); glow.scale.setScalar(70);
  scene.add(glow);
  const smokeMat = new THREE.SpriteMaterial({ map: glowTex, color: 0x8a8580, transparent: true, opacity: 0.35, depthWrite: false });
  const puffs = [];
  for (let i = 0; i < 10; i++) {
    const s = new THREE.Sprite(smokeMat.clone());
    s.userData.t = i / 10;
    scene.add(s); puffs.push(s);
  }

  return {
    colliders, wardian,
    update(dt, time, night) {
      lava.material.color.setRGB(3.5 + Math.sin(time * 1.7) * 0.6, 0.9 + Math.sin(time * 2.3) * 0.15, 0.12);
      glow.material.opacity = 0.25 + night * 0.5;
      for (const s of puffs) {
        s.userData.t = (s.userData.t + dt * 0.02) % 1;
        const t = s.userData.t;
        s.position.set(c.x + Math.sin(t * 7 + time * 0.05) * 6 + t * 30, c.y + 10 + t * 70, c.z + t * 12);
        s.scale.setScalar(20 + t * 60);
        s.material.opacity = 0.35 * Math.sin(Math.PI * t) * (1 - night * 0.6);
      }
    },
  };
}
