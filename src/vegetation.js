// Palms, jungle trees, bushes, rocks and grass. Low-poly blobs with vertex colours, one instanced mesh per kind.
// Items are scattered per 32 m cell from the seed (so every player sees the same), and the instance lists are
// rebuilt around the player as they move. Anything standing on dug ground is left out.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';
import { patchWind, patchFoliage } from './shaders.js';
import { storySpots, rafflesiaBlooming } from './story.js';
import { diveSpots } from './diving.js';

// Smooth normals with a crease: faces that meet at a gentle angle are shaded as one round surface, sharper corners
// (a crate's edges, a leaf's fold) stay crisp. Works on non-indexed geometry, matching corners by position.
function creaseNormals(geo, maxDeg = 60) {
  const pos = geo.attributes.position, n = pos.count, cosMax = Math.cos(maxDeg * Math.PI / 180);
  const fn = new Float32Array(n), key = new Array(n), groups = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), face = [];
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    const nn = new THREE.Vector3().subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)); // area-weighted
    face.push(nn);
    for (let k = 0; k < 3; k++) {
      const v = i + k, kk = `${Math.round(pos.getX(v) * 500)},${Math.round(pos.getY(v) * 500)},${Math.round(pos.getZ(v) * 500)}`;
      key[v] = kk; let g = groups.get(kk); if (!g) groups.set(kk, (g = [])); g.push(v);
    }
  }
  void fn;
  const out = new Float32Array(n * 3), sum = new THREE.Vector3();
  for (let v = 0; v < n; v++) {
    const mine = face[(v / 3) | 0], mineN = mine.clone().normalize();
    sum.set(0, 0, 0);
    for (const u of groups.get(key[v])) { const f = face[(u / 3) | 0]; if (f.clone().normalize().dot(mineN) >= cosMax) sum.add(f); }
    if (sum.lengthSq() < 1e-12) sum.copy(mineN);
    sum.normalize(); out[v * 3] = sum.x; out[v * 3 + 1] = sum.y; out[v * 3 + 2] = sum.z;
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return geo;
}

function merge(parts) {
  for (const g of parts) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  const m = mergeGeometries(parts);
  if (!m) throw new Error('vegetation merge failed');
  return m;
}

const CELL = 32;
const _up = new THREE.Vector3(0, 1, 0);

function vcol(geo, fn) {
  const pos = geo.attributes.position, n = pos.count, arr = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) { fn(c, pos.getX(i), pos.getY(i), pos.getZ(i), i); arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}
const lin = (c, r, g, b) => c.setRGB(r, g, b, THREE.SRGBColorSpace);
function jitter(geo, amt, rand) {
  const p = geo.attributes.position, seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(k)) seen.set(k, [(rand() - 0.5) * amt, (rand() - 0.5) * amt, (rand() - 0.5) * amt]);
    const o = seen.get(k);
    p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2]);
  }
  return geo;
}

function palmGeometry(rand) {
  const parts = [];
  const H = 7, bend = 1.6;
  const trunk = new THREE.CylinderGeometry(0.16, 0.26, H, 6, 8, true).translate(0, H / 2, 0);
  const p = trunk.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), t = y / H; p.setX(i, p.getX(i) + bend * t * t); }
  const tr = trunk.index ? trunk.toNonIndexed() : trunk;
  vcol(tr, (c, x, y) => lin(c, 0.45 + 0.08 * Math.sin(y * 9), 0.34 + 0.05 * Math.sin(y * 9), 0.22));
  tr.computeVertexNormals();
  parts.push(tr);
  const top = new THREE.Vector3(bend, H, 0);
  const n = 8;
  for (let f = 0; f < n; f++) {
    const ang = (f / n) * Math.PI * 2 + rand() * 0.3, L = 3.2 + rand() * 0.8, W = 0.55;
    const segs = 5, verts = [], idx = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, w = W * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.08)) + 0.02;
      const r = L * t, droop = -1.9 * t * t + 0.5 * t;
      verts.push(r, droop, -w, r, droop + 0.12, 0, r, droop, w);
      if (s) { const a = (s - 1) * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.setIndex(idx);
    g = g.index ? g.toNonIndexed() : g;
    g.rotateY(ang); g.translate(top.x, top.y, top.z);
    vcol(g, (c, x, y, z) => { const d = Math.hypot(x - top.x, z - top.z) / L; lin(c, 0.2 + d * 0.12, 0.5 - d * 0.08, 0.14); });
    g.computeVertexNormals();
    parts.push(g);
  }
  return merge(parts); // (coconuts are separate: only some palms have them, and they can be shaken down)
}
// Where a palm's crown is (local, before its size and turn): its coconuts hang just under it.
export const PALM_TOP = new THREE.Vector3(1.6, 7, 0);
function coconutGeometry() {
  const g = new THREE.IcosahedronGeometry(0.17, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * 1.12); // a little longer than wide
  vcol(g, (c, x, y) => lin(c, 0.36 + y * 0.3, 0.42 + y * 0.2, 0.12)); // green-brown, darker at the stalk end
  g.computeVertexNormals();
  return g;
}

function jungleTreeGeometry(rand) {
  const parts = [];
  const H = 6.5;
  const trunk = new THREE.CylinderGeometry(0.22, 0.38, H, 6, 3).translate(0, H / 2, 0).toNonIndexed();
  vcol(trunk, (c, x, y) => lin(c, 0.36, 0.28, 0.2 + y * 0.005)); trunk.computeVertexNormals();
  parts.push(trunk);
  const blobs = [[0, H + 0.6, 0, 2.4], [1.4, H - 0.2, 0.6, 1.7], [-1.2, H, -0.8, 1.8], [0.3, H + 1.6, -0.5, 1.6], [-0.4, H - 0.5, 1.3, 1.5]];
  for (const [x, y, z, r] of blobs) {
    const g = jitter(new THREE.IcosahedronGeometry(r, 1), r * 0.25, rand);
    g.scale(1, 0.72, 1); g.translate(x, y, z);
    const shade = 0.85 + rand() * 0.3;
    vcol(g, (c, gx, gy) => lin(c, (0.13 + (gy - y) * 0.02) * shade, (0.36 + (gy - y) * 0.05) * shade, 0.12 * shade));
    g.computeVertexNormals();
    parts.push(g);
  }
  return merge(parts);
}

function bushGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const r = 0.55 + rand() * 0.35;
    const g = jitter(new THREE.IcosahedronGeometry(r, 1), r * 0.3, rand);
    g.scale(1, 0.75, 1); g.translate((rand() - 0.5) * 0.9, r * 0.55, (rand() - 0.5) * 0.9);
    vcol(g, (c, x, y) => lin(c, 0.2 + y * 0.05, 0.42 + y * 0.12, 0.15));
    g.computeVertexNormals();
    parts.push(g);
  }
  return merge(parts);
}

function rockGeometry(rand) {
  const g = jitter(new THREE.DodecahedronGeometry(1, 1), 0.38, rand);
  g.scale(1, 0.65, 0.85); g.translate(0, 0.25, 0);
  vcol(g, (c, x, y) => lin(c, 0.5 + y * 0.06, 0.49 + y * 0.06, 0.46 + y * 0.05));
  g.computeVertexNormals();
  return g;
}

function oreGeometry(rand, dark) {
  const g = jitter(new THREE.DodecahedronGeometry(1, 1), 0.42, rand);
  g.scale(1, 0.7, 0.9); g.translate(0, 0.3, 0);
  const n = g.attributes.position.count;
  vcol(g, (c, x, y, z, i) => {
    const speck = ((i * 7919) % 13) < 3;
    if (dark) lin(c, speck ? 0.32 : 0.08, speck ? 0.22 : 0.07, speck ? 0.4 : 0.1); // obsidian: black glass with purple glints
    else if (speck) lin(c, 0.72, 0.38, 0.16);                                       // iron ore: rusty specks
    else lin(c, 0.36 + y * 0.05, 0.33 + y * 0.05, 0.31 + y * 0.04);
  });
  g.computeVertexNormals();
  return g;
}
function mangroveGeometry(rand) {
  const parts = [];
  // stilt roots
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand() * 0.4, r = 1.1 + rand() * 0.4;
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(Math.cos(a) * r, -0.6, Math.sin(a) * r), new THREE.Vector3(Math.cos(a) * r * 0.8, 1.4, Math.sin(a) * r * 0.8), new THREE.Vector3(0, 1.6, 0));
    parts.push(vcol(strip2(new THREE.TubeGeometry(curve, 4, 0.06, 4)), (c) => lin(c, 0.36, 0.3, 0.22)));
  }
  parts.push(vcol(strip2(new THREE.CylinderGeometry(0.16, 0.2, 3.2, 6).translate(0, 3.1, 0)), (c) => lin(c, 0.4, 0.33, 0.24)));
  for (const [x, y, z, r] of [[0, 4.8, 0, 2], [1.3, 4.3, 0.5, 1.4], [-1.2, 4.4, -0.6, 1.5], [0.2, 4.2, 1.3, 1.3]]) {
    const g = jitter(new THREE.IcosahedronGeometry(r, 1), r * 0.25, rand); g.scale(1, 0.5, 1); g.translate(x, y, z);
    parts.push(vcol(strip2(g), (c, gx, gy) => lin(c, 0.16 + (gy - y) * 0.03, 0.34 + (gy - y) * 0.06, 0.15)));
  }
  const g = merge(parts); g.computeVertexNormals();
  return g;
}
function crateGeometry() {
  const parts = [];
  parts.push(vcol(strip2(new THREE.BoxGeometry(0.9, 0.7, 0.7).translate(0, 0.35, 0)), (c, x, y, z) => lin(c, 0.55, 0.42, 0.28)));
  for (const y of [0.08, 0.62]) for (const z of [-0.36, 0.36]) parts.push(vcol(strip2(new THREE.BoxGeometry(0.94, 0.08, 0.03).translate(0, y, z)), (c) => lin(c, 0.4, 0.3, 0.2)));
  const g = merge(parts); g.computeVertexNormals();
  return g;
}
// Loot: a crate and a barrel washed up together; a barnacled chest on the sea floor; the tender's machinery crates
// and its dive locker (src/diving.js).
function lootboxGeometry() {
  const parts = [];
  parts.push(vcol(strip2(new THREE.BoxGeometry(0.62, 0.46, 0.5).translate(0, 0.23, 0)), (c, x, y) => lin(c, 0.62 + y * 0.1, 0.5 + y * 0.08, 0.34)));
  for (const x of [-0.29, 0.29]) parts.push(vcol(strip2(new THREE.BoxGeometry(0.05, 0.48, 0.52).translate(x, 0.24, 0)), (c) => lin(c, 0.42, 0.32, 0.22)));
  parts.push(vcol(strip2(new THREE.BoxGeometry(0.64, 0.03, 0.06).translate(0, 0.47, 0)), (c) => lin(c, 0.75, 0.66, 0.42))); // rope
  const barrel = new THREE.CylinderGeometry(0.2, 0.2, 0.55, 12, 1).rotateZ(Math.PI / 2).translate(0.15, 0.2, 0.45);
  parts.push(vcol(strip2(barrel), (c, x) => lin(c, Math.abs(Math.abs(x - 0.15) - 0.18) < 0.03 ? 0.25 : 0.5, Math.abs(Math.abs(x - 0.15) - 0.18) < 0.03 ? 0.25 : 0.36, 0.24)));
  const g = merge(parts); g.computeVertexNormals();
  return g;
}
function seachestGeometry() {
  const parts = [];
  parts.push(vcol(strip2(new THREE.BoxGeometry(0.8, 0.36, 0.5).translate(0, 0.18, 0)), (c, x, y) => lin(c, 0.34, 0.27 + y * 0.1, 0.2)));
  parts.push(vcol(strip2(new THREE.CylinderGeometry(0.25, 0.25, 0.8, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.6, 1).translate(0, 0.36, 0)), (c, x, y) => lin(c, 0.3, 0.36 + (y - 0.36) * 0.6, 0.24))); // weedy green lid
  for (const x of [-0.3, 0, 0.3]) parts.push(vcol(strip2(new THREE.BoxGeometry(0.05, 0.53, 0.53).translate(x, 0.26, 0)), (c) => lin(c, 0.62, 0.5, 0.22))); // brass bands
  for (let i = 0; i < 7; i++) { const a = i * 2.4, b = new THREE.IcosahedronGeometry(0.05, 0).translate(Math.cos(a) * 0.36, 0.08 + (i % 3) * 0.12, Math.sin(a) > 0 ? 0.26 : -0.26); parts.push(vcol(strip2(b), (c) => lin(c, 0.82, 0.8, 0.72))); } // barnacles
  const g = merge(parts); g.computeVertexNormals();
  return g;
}
function cargoGeometry() {
  const parts = [];
  parts.push(vcol(strip2(new THREE.BoxGeometry(0.95, 0.75, 0.75).translate(0, 0.375, 0)), (c, x, y) => lin(c, 0.32, 0.38 + y * 0.05, 0.3)));
  for (const [x, z] of [[-0.47, -0.37], [0.47, -0.37], [0.47, 0.37], [-0.47, 0.37]]) parts.push(vcol(strip2(new THREE.BoxGeometry(0.06, 0.77, 0.06).translate(x, 0.385, z)), (c) => lin(c, 0.5, 0.36, 0.26))); // rusty corners
  parts.push(vcol(strip2(new THREE.BoxGeometry(0.5, 0.12, 0.02).translate(0, 0.45, 0.38)), (c) => lin(c, 0.85, 0.72, 0.2))); // stencil
  const g = merge(parts); g.computeVertexNormals();
  return g;
}
function lockerGeometry() {
  const parts = [];
  parts.push(vcol(strip2(new THREE.BoxGeometry(0.62, 1.8, 0.5).translate(0, 0.9, 0)), (c, x, y) => lin(c, 0.34 + Math.sin(y * 9 + x * 5) * 0.04, 0.4, 0.42)));
  parts.push(vcol(strip2(new THREE.BoxGeometry(0.02, 1.7, 0.02).translate(0, 0.9, 0.26)), (c) => lin(c, 0.18, 0.2, 0.22))); // door seam
  for (let i = 0; i < 4; i++) parts.push(vcol(strip2(new THREE.BoxGeometry(0.22, 0.02, 0.02).translate(-0.15, 1.5 + i * 0.06, 0.26)), (c) => lin(c, 0.15, 0.16, 0.18))); // vents
  parts.push(vcol(strip2(new THREE.BoxGeometry(0.04, 0.16, 0.04).translate(0.08, 1.0, 0.27)), (c) => lin(c, 0.7, 0.62, 0.3))); // handle
  parts.push(vcol(strip2(new THREE.BoxGeometry(0.64, 0.3, 0.52).translate(0, 0.15, 0)), (c) => lin(c, 0.55, 0.35, 0.22))); // rust at the foot
  const g = merge(parts); g.computeVertexNormals();
  return g;
}

// ---------- flowers, jungle floor, reef ----------
const C = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
function petalsAt(parts, x, y, z, r, color, center, n = 5, cup = 0.3) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const pg = new THREE.CircleGeometry(r * 0.55, 5).scale(1, 0.55, 1).translate(r * 0.5, 0, 0).rotateX(-Math.PI / 2 + cup).rotateY(a).translate(x, y, z);
    parts.push(vcol(strip2(pg), (c) => c.copy(color)));
  }
  parts.push(vcol(strip2(new THREE.IcosahedronGeometry(r * 0.22, 0).translate(x, y + 0.01, z)), (c) => c.copy(center)));
}
function stem(parts, x0, z0, h, lean = 0) {
  parts.push(vcol(strip2(new THREE.CylinderGeometry(0.008, 0.012, h, 3).translate(x0 + lean / 2, h / 2, z0)), (c) => lin(c, 0.36, 0.62, 0.22)));
}
function hibiscusGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 2; i++) { const g = jitter(new THREE.IcosahedronGeometry(0.45, 1), 0.12, rand); g.scale(1, 0.8, 1); g.translate((i - 0.5) * 0.5, 0.42, (rand() - 0.5) * 0.3); parts.push(vcol(strip2(g), (c, x, y) => lin(c, 0.16 + y * 0.05, 0.38 + y * 0.12, 0.12))); }
  const reds = [C(0.92, 0.12, 0.2), C(0.98, 0.35, 0.55), C(0.98, 0.5, 0.15)], col = reds[Math.floor(rand() * reds.length)];
  for (let i = 0; i < 7; i++) { const a = rand() * Math.PI * 2, r = 0.35 + rand() * 0.15, y = 0.45 + rand() * 0.35; petalsAt(parts, Math.cos(a) * r, y, Math.sin(a) * r, 0.16, col, C(1, 0.9, 0.3), 5, 0.5); }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function frangipaniGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 5; i++) { const x = (rand() - 0.5) * 0.5, z = (rand() - 0.5) * 0.5, h = 0.25 + rand() * 0.25; stem(parts, x, z, h); petalsAt(parts, x, h, z, 0.12, C(0.98, 0.97, 0.92), C(1, 0.85, 0.2), 5, 0.7); }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function wildflowerGeometry(rand) {
  const parts = [], cols = [C(1, 0.88, 0.2), C(0.95, 0.95, 1), C(0.55, 0.45, 1), C(1, 0.5, 0.75)];
  for (let i = 0; i < 8; i++) { const x = (rand() - 0.5) * 0.8, z = (rand() - 0.5) * 0.8, h = 0.22 + rand() * 0.25; stem(parts, x, z, h); petalsAt(parts, x, h, z, 0.075, cols[Math.floor(rand() * cols.length)], C(1, 0.8, 0.2), 6, 0.85); }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function morningGloryGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 9; i++) { const a = rand() * Math.PI * 2, r = rand() * 0.7, x = Math.cos(a) * r, z = Math.sin(a) * r;
    parts.push(vcol(strip2(new THREE.CircleGeometry(0.09, 5).rotateX(-Math.PI / 2 + 0.2).rotateY(rand() * 6).translate(x, 0.04, z)), (c) => lin(c, 0.22, 0.5, 0.18))); }
  for (let i = 0; i < 4; i++) { const a = rand() * Math.PI * 2, r = rand() * 0.6; petalsAt(parts, Math.cos(a) * r, 0.07, Math.sin(a) * r, 0.08, C(0.68, 0.32, 0.9), C(1, 0.95, 0.85), 5, 0.6); }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function rafflesiaGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2, pg = new THREE.SphereGeometry(0.32, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    pg.scale(1, 0.25, 0.85); pg.translate(0.42, 0.02, 0); pg.rotateY(a);
    parts.push(vcol(strip2(pg), (c, x, y, z, k) => { const spot = ((k * 2654435761) >>> 0) % 7 === 0; if (spot) lin(c, 0.95, 0.85, 0.8); else lin(c, 0.62, 0.1, 0.08); }));
  }
  const bowl = new THREE.CylinderGeometry(0.26, 0.2, 0.18, 10, 1, true).translate(0, 0.1, 0);
  parts.push(vcol(strip2(bowl), (c) => lin(c, 0.48, 0.07, 0.06)));
  parts.push(vcol(strip2(new THREE.CircleGeometry(0.22, 10).rotateX(-Math.PI / 2).translate(0, 0.06, 0)), (c) => lin(c, 0.3, 0.05, 0.05)));
  const g = merge(parts); g.computeVertexNormals(); return g;
}
// ---- the story's rare plants ----
function rafflesiaBudGeometry(rand) { // most days a Rafflesia is only a dark cabbage-like bud
  const parts = [];
  const bud = jitter(new THREE.IcosahedronGeometry(0.22, 1), 0.05, rand); bud.scale(1, 0.85, 1).translate(0, 0.18, 0);
  parts.push(vcol(strip2(bud), (c, x, y) => lin(c, 0.34 + y * 0.3, 0.16 + y * 0.1, 0.12)));
  for (let i = 0; i < 6; i++) { const b = new THREE.SphereGeometry(0.14, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 0.6).translate(0.18, 0.03, 0).rotateY((i / 6) * Math.PI * 2); parts.push(vcol(strip2(b), (c) => lin(c, 0.4, 0.22, 0.14))); }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function ghostOrchidGeometry(rand) { // leafless: roots flat on the bark, one white flower with two long trailing tails
  const parts = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 1.6 - 0.8, len = 0.35 + rand() * 0.25;
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.sin(a) * len * 0.5, -0.05, 0.05), new THREE.Vector3(Math.sin(a) * len, -len * 0.6, 0.02));
    parts.push(vcol(strip2(new THREE.TubeGeometry(curve, 4, 0.008, 3)), (c) => lin(c, 0.62, 0.7, 0.6)));
  }
  const stem = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.12, 0.12), new THREE.Vector3(0, 0.18, 0.3));
  parts.push(vcol(strip2(new THREE.TubeGeometry(stem, 4, 0.006, 3)), (c) => lin(c, 0.6, 0.72, 0.55)));
  const f = (geo) => parts.push(vcol(strip2(geo), (c) => lin(c, 0.98, 1, 0.96)));
  f(new THREE.CircleGeometry(0.05, 6).scale(1.4, 0.7, 1).translate(0, 0.2, 0.31));                          // the lip
  for (const sx of [-1, 1]) {
    f(new THREE.CircleGeometry(0.03, 5).scale(0.5, 1.6, 1).rotateZ(sx * 0.9).translate(sx * 0.05, 0.23, 0.3)); // petals
    const tail = new THREE.QuadraticBezierCurve3(new THREE.Vector3(sx * 0.02, 0.17, 0.31), new THREE.Vector3(sx * 0.07, 0.05, 0.36), new THREE.Vector3(sx * 0.05, -0.12, 0.33));
    f(new THREE.TubeGeometry(tail, 5, 0.006, 3));                                                            // the two long tails
  }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function silverswordGeometry(rand) { // a ball of silver blades with a tall spike of purple flowers
  const parts = [];
  for (let i = 0; i < 46; i++) {
    const u = rand(), v = rand() * Math.PI * 2, up = Math.acos(1 - u * 1.4), L = 0.32 + rand() * 0.12;
    const blade = new THREE.ConeGeometry(0.03, L, 3).translate(0, L / 2, 0).rotateX(up).rotateY(v).translate(0, 0.2, 0);
    parts.push(vcol(strip2(blade), (c, x, y) => lin(c, 0.72 + y * 0.2, 0.76 + y * 0.2, 0.74 + y * 0.18)));
  }
  parts.push(vcol(strip2(new THREE.CylinderGeometry(0.05, 0.08, 1.3, 6).translate(0, 0.85, 0)), (c) => lin(c, 0.55, 0.62, 0.45)));
  for (let i = 0; i < 30; i++) {
    const y = 0.6 + rand() * 0.9, a = rand() * Math.PI * 2, r = 0.09 + (1.5 - y) * 0.08;
    const fl = new THREE.IcosahedronGeometry(0.045, 0).translate(Math.cos(a) * r, y, Math.sin(a) * r);
    parts.push(vcol(strip2(fl), (c) => lin(c, 0.6 + rand() * 0.15, 0.22, 0.4)));
  }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function brighamiaGeometry(rand) { // "cabbage on a stick": a fat pale stem, a tuft of leaves, long white trumpet flowers
  const parts = [];
  const stem = new THREE.CylinderGeometry(0.07, 0.17, 1.1, 7, 3).translate(0, 0.55, 0);
  const p = stem.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); const k = 1 + Math.sin(y * 3) * 0.12; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  parts.push(vcol(strip2(stem), (c, x, y) => lin(c, 0.52 + y * 0.05, 0.6 + y * 0.04, 0.42)));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, leaf = new THREE.CircleGeometry(0.18, 6).scale(0.55, 1.2, 1).translate(0, 0.2, 0).rotateX(-0.9 + rand() * 0.3).rotateY(a).translate(0, 1.08, 0);
    parts.push(vcol(strip2(leaf), (c, x, y) => lin(c, 0.24, 0.5 + (y - 1.1) * 0.3, 0.2)));
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4, tube = new THREE.CylinderGeometry(0.028, 0.008, 0.18, 5).translate(0, 0.09, 0).rotateX(0.5).rotateY(a).translate(Math.cos(a) * 0.05, 1.18, Math.sin(a) * 0.05);
    parts.push(vcol(strip2(tube), (c) => lin(c, 0.97, 0.96, 0.86)));
  }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function camelliaGeometry(rand) { // Middlemist's Red: a dark, glossy bush with deep pink-red double flowers
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const r = 0.38 + rand() * 0.12, g = jitter(new THREE.IcosahedronGeometry(r, 1), r * 0.25, rand);
    g.scale(1, 0.85, 1).translate((rand() - 0.5) * 0.4, 0.42 + i * 0.12, (rand() - 0.5) * 0.4);
    parts.push(vcol(strip2(g), (c, x, y) => lin(c, 0.08, 0.26 + y * 0.06, 0.1)));
  }
  for (let i = 0; i < 9; i++) {
    const a = rand() * Math.PI * 2, y = 0.35 + rand() * 0.45, r = 0.42 + rand() * 0.08;
    const f = new THREE.IcosahedronGeometry(0.075, 1).scale(1, 0.6, 1).translate(Math.cos(a) * r, y, Math.sin(a) * r);
    parts.push(vcol(strip2(f), (c, x, yy) => lin(c, 0.82, 0.16 + (yy - y) * 0.6, 0.28)));
  }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function moonflowerGeometry(rand, open) { // a dune vine with heart-shaped leaves; big white flowers that open at night
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2, r = 0.15 + rand() * 0.45, leaf = new THREE.CircleGeometry(0.11, 6).scale(1, 0.85, 1).rotateX(-Math.PI / 2 + 0.25).rotateY(a).translate(Math.cos(a) * r, 0.05, Math.sin(a) * r);
    parts.push(vcol(strip2(leaf), (c) => lin(c, 0.2, 0.46, 0.18)));
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5, r = 0.22, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (open) {
      parts.push(vcol(strip2(new THREE.CylinderGeometry(0.11, 0.02, 0.07, 10, 1, true).translate(x, 0.16, z)), (c, gx, gy) => lin(c, 0.98, 0.98, 0.9 + (gy - 0.12) * 0.5)));
      parts.push(vcol(strip2(new THREE.CircleGeometry(0.1, 10).rotateX(-Math.PI / 2).translate(x, 0.19, z)), (c) => lin(c, 1, 1, 0.94)));
    } else parts.push(vcol(strip2(new THREE.ConeGeometry(0.03, 0.16, 5).translate(x, 0.12, z)), (c) => lin(c, 0.92, 0.94, 0.82)));
  }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function orchidGeometry(rand) {
  const parts = [], col = [C(0.85, 0.35, 0.85), C(0.98, 0.95, 1), C(0.95, 0.45, 0.65)][Math.floor(rand() * 3)];
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.25, 0.2), new THREE.Vector3(0, 0.15, 0.4));
  parts.push(vcol(strip2(new THREE.TubeGeometry(curve, 5, 0.01, 3)), (c) => lin(c, 0.3, 0.45, 0.2)));
  for (let i = 0; i < 2; i++) parts.push(vcol(strip2(new THREE.CircleGeometry(0.12, 5).scale(0.5, 1.4, 1).rotateX(-0.6).rotateY(i * 2.4).translate(0, 0.02, 0.06)), (c) => lin(c, 0.2, 0.42, 0.18)));
  for (let i = 0; i < 5; i++) { const t = 0.35 + i * 0.15, p = curve.getPoint(Math.min(1, t)); petalsAt(parts, p.x + (rand() - 0.5) * 0.06, p.y - 0.03, p.z, 0.07, col, C(1, 0.85, 0.3), 5, 1.2); }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function bananaGeometry(rand) {
  const parts = [];
  parts.push(vcol(strip2(new THREE.CylinderGeometry(0.12, 0.16, 2.2, 6).translate(0, 1.1, 0)), (c, x, y) => lin(c, 0.36 + y * 0.03, 0.45, 0.2)));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rand() * 0.4, L = 1.6 + rand() * 0.6, verts = [], idx = [];
    for (let k = 0; k <= 5; k++) { const t = k / 5, w = 0.32 * Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.05)), r = L * t, y = 2.1 + 0.6 * t - 1.1 * t * t; verts.push(r, y, -w, r, y + 0.04, 0, r, y, w); if (k) { const b = (k - 1) * 3; idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 4, b + 1, b + 4, b + 2, b + 2, b + 4, b + 5); } }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.setIndex(idx); g = g.toNonIndexed(); g.rotateY(a);
    parts.push(vcol(g, (c, x, y, z) => { const d = Math.hypot(x, z) / L; lin(c, 0.2 + d * 0.15, 0.55 - d * 0.1, 0.15); }));
  }
  for (let i = 0; i < 6; i++) parts.push(vcol(strip2(new THREE.CapsuleGeometry(0.035, 0.16, 2, 4).rotateZ(0.5).translate(0.18 + (i % 2) * 0.05, 1.55 - i * 0.07, (i % 3 - 1) * 0.06)), (c) => lin(c, 0.85, 0.82, 0.25)));
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function fernGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + rand() * 0.3, L = 0.6 + rand() * 0.35, verts = [], idx = [];
    for (let k = 0; k <= 4; k++) { const t = k / 4, w = 0.12 * Math.sin(Math.PI * Math.min(1, t + 0.1)), r = L * t, y = 0.5 * t - 0.4 * t * t; verts.push(r, y, -w, r, y, w); if (k) { const b = (k - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); } }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.setIndex(idx); g = g.toNonIndexed(); g.rotateY(a);
    parts.push(vcol(g, (c, x, y) => lin(c, 0.14 + y * 0.2, 0.42 + y * 0.3, 0.12)));
  }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
// --- living fossils and big rocks (Dec 2026) ---
// Cook pine (Araucaria columnaris): a tall, narrow column of short level branches, often leaning a little. Its family
// was growing in the age of the dinosaurs.
function araucariaGeometry(rand) {
  const parts = [], H = 20, lean = 0.03 + rand() * 0.04;
  parts.push(vcol(strip2(new THREE.CylinderGeometry(0.08, 0.34, H, 7).translate(0, H / 2, 0)), (c, x, y) => lin(c, 0.36 - y * 0.004, 0.27 - y * 0.003, 0.2)));
  let k = 0;
  for (let y = 3.2; y < H - 0.6; y += 1.05, k++) {
    const up = (y - 3.2) / (H - 3.8), L = 2.1 * Math.pow(1 - up, 0.7) + 0.45, n = 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + k * 2.4 + rand() * 0.3, bl = L * (0.8 + rand() * 0.4);
      const blob = new THREE.OctahedronGeometry(1, 0); blob.scale(bl / 2, 0.22, 0.28);
      blob.rotateZ(0.12 + up * 0.25); blob.translate(Math.cos(0) * bl / 2, 0, 0); blob.rotateY(a); blob.translate(0, y, 0);
      parts.push(vcol(strip2(blob), (c, x, yy) => lin(c, 0.07 + up * 0.04, 0.27 + up * 0.08, 0.11)));
    }
  }
  const top = new THREE.ConeGeometry(0.4, 1.6, 6).translate(0, H + 0.2, 0);
  parts.push(vcol(strip2(top), (c) => lin(c, 0.1, 0.33, 0.13)));
  const g = merge(parts); g.rotateZ(lean); g.rotateY(rand() * 6.28); g.computeVertexNormals(); return g;
}
// Tree fern (Cyathea): a slender shaggy trunk and an umbrella of long arching fronds; ferns like it were here before
// the dinosaurs.
function treeFernGeometry(rand) {
  const parts = [], H = 4.6;
  const trunk = jitter(new THREE.CylinderGeometry(0.13, 0.2, H, 7, 6).translate(0, H / 2, 0), 0.05, rand);
  parts.push(vcol(strip2(trunk), (c, x, y, z, i) => lin(c, 0.26 + ((i * 37) % 7) * 0.012, 0.19, 0.12)));
  const frond = (a, L, lift, droop) => {
    const verts = [], idx = [];
    for (let k = 0; k <= 7; k++) {
      const t = k / 7, w = 0.36 * Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.05)), r = L * t, y = lift * t - droop * t * t;
      verts.push(r, y, -w, r, y + 0.03, 0, r, y, w);
      if (k) { const b = (k - 1) * 3; idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 4, b + 1, b + 4, b + 2, b + 2, b + 4, b + 5); }
    }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.setIndex(idx); g = g.toNonIndexed();
    g.rotateY(a); g.translate(0, H - 0.05, 0);
    return vcol(g, (c, x, y) => lin(c, 0.13 + (y - H) * 0.05, 0.4 + (y - H) * 0.08, 0.1));
  };
  for (let i = 0; i < 12; i++) parts.push(frond((i / 12) * Math.PI * 2 + rand() * 0.25, 2.3 + rand() * 0.6, 1.0, 1.5 + rand() * 0.5));
  for (let i = 0; i < 4; i++) parts.push(frond(rand() * 6.28, 1.2, 1.3, 0.4)); // young fronds, still upright
  const g = merge(parts); g.computeVertexNormals(); return g;
}
// Cycad: a stout, scaly trunk under a crown of stiff, glossy fronds and a cone in the middle; cycads are older than
// the dinosaurs too.
function cycadGeometry(rand) {
  const parts = [], H = 1.1;
  parts.push(vcol(strip2(new THREE.CylinderGeometry(0.24, 0.3, H, 9, 4).translate(0, H / 2, 0)), (c, x, y, z) => {
    const scale = (Math.floor(Math.atan2(z, x) * 3) + Math.floor(y * 8)) % 2;
    lin(c, scale ? 0.33 : 0.27, scale ? 0.27 : 0.22, 0.17);
  }));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand() * 0.2, L = 1.2 + rand() * 0.35, rise = 0.55 + rand() * 0.35, verts = [], idx = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, w = 0.2 * (1 - t * 0.7), r = L * t * Math.cos(rise * 0.6), y = L * t * Math.sin(rise) - 0.35 * t * t;
      verts.push(r, y, -w, r, y + 0.04, 0, r, y, w);
      if (k) { const b = (k - 1) * 3; idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 4, b + 1, b + 4, b + 2, b + 2, b + 4, b + 5); }
    }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.setIndex(idx); g = g.toNonIndexed();
    g.rotateY(a); g.translate(0, H, 0);
    parts.push(vcol(g, (c, x, y) => lin(c, 0.07 + (y - H) * 0.04, 0.27 + (y - H) * 0.07, 0.08)));
  }
  parts.push(vcol(strip2(new THREE.ConeGeometry(0.14, 0.4, 7).translate(0, H + 0.18, 0)), (c) => lin(c, 0.62, 0.42, 0.18)));
  const g = merge(parts); g.computeVertexNormals(); return g;
}
// A big boulder: lumpy, a little flattened, weathered darker at the bottom, with moss on top.
function boulderGeometry(rand) {
  const g = jitter(new THREE.IcosahedronGeometry(1, 3), 0.12, rand);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), b = 1 + 0.12 * Math.sin(x * 3.1 + z * 2.3) + 0.08 * Math.sin(y * 4.7 - x * 1.9); p.setXYZ(i, x * b, y * b, z * b); }
  g.scale(1.25, 0.78, 1.0); g.translate(0, 0.3, 0);
  const gg = strip2(g);
  vcol(gg, (c, x, y, z, i) => {
    const moss = y > 0.72 + 0.1 * Math.sin(x * 5 + z * 4), speck = ((i * 7919) % 11) < 2;
    if (moss) lin(c, 0.25, 0.37, 0.16); else if (speck) lin(c, 0.62, 0.6, 0.52); else lin(c, 0.4 + y * 0.08, 0.39 + y * 0.08, 0.36 + y * 0.07);
  });
  gg.computeVertexNormals(); return gg;
}
function mushroomGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 5; i++) { const x = (rand() - 0.5) * 0.35, z = (rand() - 0.5) * 0.35, h = 0.06 + rand() * 0.1, r = 0.04 + rand() * 0.04;
    parts.push(vcol(strip2(new THREE.CylinderGeometry(r * 0.3, r * 0.35, h, 4).translate(x, h / 2, z)), (c) => lin(c, 0.85, 0.85, 0.75)));
    parts.push(vcol(strip2(new THREE.SphereGeometry(r, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, h, z)), (c) => lin(c, 0.55, 0.85, 0.8))); }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function coralGeometry(rand) {
  const parts = [], cols = [C(0.95, 0.45, 0.55), C(1, 0.6, 0.25), C(0.65, 0.4, 0.9), C(0.95, 0.85, 0.4)];
  const col = () => cols[Math.floor(rand() * cols.length)];
  const c1 = col();
  for (let i = 0; i < 7; i++) { const a = rand() * Math.PI * 2, t = rand() * 0.6, h = 0.35 + rand() * 0.5;
    const br = new THREE.CylinderGeometry(0.025, 0.05, h, 4).translate(0, h / 2, 0).rotateZ(t).rotateY(a).translate(0.15 * Math.cos(a), 0, 0.15 * Math.sin(a));
    parts.push(vcol(strip2(br), (c) => c.copy(c1))); }
  const brain = jitter(new THREE.IcosahedronGeometry(0.32, 1), 0.06, rand); brain.scale(1, 0.6, 1); brain.translate(0.45, 0.1, 0.2);
  const c2 = col(); parts.push(vcol(strip2(brain), (c) => c.copy(c2)));
  const fan = new THREE.CircleGeometry(0.35, 7, 0, Math.PI).translate(0, 0.02, 0).rotateY(rand() * 3).translate(-0.4, 0, -0.2);
  const c3 = col(); parts.push(vcol(strip2(fan), (c) => c.copy(c3)));
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function seagrassGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 9; i++) { const h = 0.4 + rand() * 0.6, w = 0.03, lean = (rand() - 0.5) * 0.3;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, lean, h, 0.02, -w, 0, 0, lean, h, 0.02, w, 0, 0], 3));
    g.rotateY(rand() * Math.PI); g.translate((rand() - 0.5) * 0.5, 0, (rand() - 0.5) * 0.5);
    parts.push(vcol(g, (c, x, y) => lin(c, 0.2 + y * 0.2, 0.45 + y * 0.25, 0.2))); }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function starfishGeometry(rand) {
  const s = new THREE.Shape(); const n = 5;
  for (let i = 0; i <= n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2, r = i % 2 ? 0.05 : 0.14; if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.025, bevelEnabled: false }).rotateX(-Math.PI / 2);
  const col = [C(0.95, 0.4, 0.2), C(0.9, 0.25, 0.35), C(0.95, 0.65, 0.25)][Math.floor(rand() * 3)];
  const out = vcol(strip2(g), (c) => c.copy(col)); out.computeVertexNormals(); return out;
}

function driftwoodGeometry(rand) {
  const parts = [];
  const log = new THREE.CylinderGeometry(0.13, 0.16, 1.7, 6, 1).rotateZ(Math.PI / 2).translate(0, 0.13, 0);
  parts.push(vcol(strip2(log), (c, x) => lin(c, 0.72 - Math.abs(x) * 0.05, 0.68 - Math.abs(x) * 0.05, 0.6)));
  const br = new THREE.CylinderGeometry(0.04, 0.06, 0.6, 5).rotateZ(-0.9).translate(0.35, 0.3, 0.05);
  parts.push(vcol(strip2(br), (c) => lin(c, 0.66, 0.62, 0.55)));
  const g = merge(parts); g.computeVertexNormals();
  return g;
}
function strip2(g) { for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; }

// ---- small ground details (decoration only: nothing to gather) ----
function pebbleGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const r = 0.035 + rand() * 0.06;
    const g = jitter(new THREE.DodecahedronGeometry(r, 1), r * 0.4, rand);
    g.scale(1, 0.55, 0.85).translate((rand() - 0.5) * 0.5, r * 0.3, (rand() - 0.5) * 0.5);
    const k = 0.55 + rand() * 0.3;
    parts.push(vcol(strip2(g), (c) => lin(c, k, k * 0.98, k * 0.94)));
  }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function shellGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const col = [[0.98, 0.94, 0.86], [0.96, 0.8, 0.74], [0.92, 0.86, 0.7]][Math.floor(rand() * 3)];
    let g;
    if (rand() < 0.5) g = new THREE.ConeGeometry(0.025, 0.07, 6).rotateZ(Math.PI / 2 - 0.2);           // a little spiral shell
    else g = new THREE.CircleGeometry(0.045, 7, 0, Math.PI).rotateX(-Math.PI / 2 + 0.25);             // a scallop half
    g.rotateY(rand() * 6.28).translate((rand() - 0.5) * 0.6, 0.02, (rand() - 0.5) * 0.6);
    parts.push(vcol(strip2(g), (c, x, y, z) => lin(c, col[0] - y, col[1] - y, col[2] - y)));
  }
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function leavesGeometry(rand) { // fallen leaves on the jungle floor
  const parts = [];
  for (let i = 0; i < 9; i++) {
    const l = 0.08 + rand() * 0.08, w = l * 0.45;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -l, w, 0, 0, 0, 0, l, 0, 0, -l, 0, 0, l, -w, 0, 0], 3));
    g.rotateZ((rand() - 0.5) * 0.4).rotateY(rand() * 6.28).translate((rand() - 0.5) * 0.9, 0.015 + rand() * 0.02, (rand() - 0.5) * 0.9);
    const col = [[0.55, 0.38, 0.18], [0.62, 0.5, 0.22], [0.4, 0.42, 0.18], [0.48, 0.3, 0.16]][Math.floor(rand() * 4)];
    parts.push(vcol(g, (c) => lin(c, col[0], col[1], col[2])));
  }
  return twoSided(merge(parts));
}
function twigGeometry(rand) {
  const parts = [];
  const main = new THREE.CylinderGeometry(0.012, 0.018, 0.7, 4).rotateZ(Math.PI / 2).translate(0, 0.02, 0);
  parts.push(vcol(strip2(main), (c) => lin(c, 0.42, 0.32, 0.22)));
  const br = new THREE.CylinderGeometry(0.008, 0.012, 0.25, 4).rotateZ(Math.PI / 2).rotateY(0.6).translate(0.12, 0.02, 0.06);
  parts.push(vcol(strip2(br), (c) => lin(c, 0.45, 0.35, 0.24)));
  const g = merge(parts); g.computeVertexNormals(); return g;
}
function weedGeometry(rand) { // low leafy rosettes and clover that break up the lawn
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const l = 0.07 + rand() * 0.06;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.01, 0, l * 0.45, 0.03, l * 0.5, 0, 0.05, l, 0, 0.01, 0, 0, 0.05, l, -l * 0.45, 0.03, l * 0.5], 3));
    g.rotateY((i / 7) * 6.28 + rand() * 0.4);
    parts.push(g);
  }
  const dark = rand() < 0.5;
  return twoSided(vcol(merge(parts), (c, x, y) => lin(c, dark ? 0.2 : 0.3, (dark ? 0.42 : 0.55) + y, dark ? 0.16 : 0.18)));
}
function duneGrassGeometry(rand) { // tall pale grass at the top of the beach
  const parts = [];
  for (let i = 0; i < 9; i++) {
    const h = 0.45 + rand() * 0.45, w = 0.025 + rand() * 0.015, lean = (rand() - 0.5) * 0.5;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, lean, h, 0.02], 3));
    g.rotateY(rand() * Math.PI); g.translate((rand() - 0.5) * 0.25, 0, (rand() - 0.5) * 0.25);
    parts.push(g);
  }
  return twoSided(vcol(merge(parts), (c, x, y) => lin(c, 0.55 + y * 0.35, 0.6 + y * 0.25, 0.3 + y * 0.15)));
}
// Two-sided blades without DoubleSide (which would light the back faces black): duplicate each triangle with
// reversed winding, and point every normal up so blades are lit like the ground.
function twoSided(g) {
  const P = g.attributes.position.array, C = g.attributes.color.array, cnt = P.length / 3;
  const pos = new Float32Array(P.length * 2), col = new Float32Array(C.length * 2), nrm = new Float32Array(P.length * 2);
  pos.set(P); col.set(C);
  for (let t = 0; t < cnt; t += 3) for (let v = 0; v < 3; v++) {
    const src = (t + [0, 2, 1][v]) * 3, dst = (cnt + t + v) * 3;
    pos.set(P.subarray(src, src + 3), dst); col.set(C.subarray(src, src + 3), dst);
  }
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return out;
}

function grassGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 10; i++) {
    const h = 0.22 + rand() * 0.4, w = 0.035 + rand() * 0.03, lean = (rand() - 0.5) * 0.35;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, lean, h, 0.02], 3));
    g.rotateY(rand() * Math.PI); g.translate((rand() - 0.5) * 0.4, 0, (rand() - 0.5) * 0.4);
    parts.push(g);
  }
  const g = vcol(merge(parts), (c, x, y, z, i) => { const d = (Math.floor(i / 3) % 3) * 0.035; lin(c, 0.25 + y * 0.16 + d, 0.47 + y * 0.36 + d * 0.6, 0.14 + y * 0.05); });
  // Two-sided by duplicating each blade with reversed winding (a DoubleSide material would flip the normal
  // on back faces and make them black). Normals point up so blades are lit like the ground.
  const P = g.attributes.position.array, C = g.attributes.color.array, cnt = P.length / 3;
  const pos = new Float32Array(P.length * 2), col = new Float32Array(C.length * 2), nrm = new Float32Array(P.length * 2);
  pos.set(P); col.set(C);
  for (let t = 0; t < cnt; t += 3) for (let v = 0; v < 3; v++) {
    const src = (t + [0, 2, 1][v]) * 3, dst = (cnt + t + v) * 3;
    pos.set(P.subarray(src, src + 3), dst); col.set(C.subarray(src, src + 3), dst);
  }
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return out;
}

// Loot boxes for picking and bumping into: [pick radius, centre height, collider height].
const BOXES = { lootbox: [0.6, 0.3, 0.6], seachest: [0.6, 0.3, 0.6], cargo: [0.75, 0.4, 0.8], locker: [0.6, 0.9, 1.9] };
// now(): shared world clock in ms (for regrowth of cut trees).
export const REGROW_MS = 45 * 60 * 1000;
export function createVegetation(scene, gen, terrain, q, now = () => Date.now()) {
  const rand = mulberry32(gen.seed ^ 0x51ed);
  const kinds = {
    coconut: { geo: coconutGeometry(), mat: new THREE.MeshLambertMaterial({ vertexColors: true }), max: Math.round(1500 * q.trees), dist: Math.min(q.treeDist, 150) },
    palm: { geo: palmGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { amp: 0.004, start: 2, freq: 1.1 })), max: Math.round(900 * q.trees), dist: q.treeDist, shadow: true, r: 0.35 },
    jungle: { geo: jungleTreeGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { amp: 0.003, start: 3, freq: 0.8 }), { fill: 0.75 }), max: Math.round(1300 * q.trees), dist: q.treeDist, shadow: true, r: 0.45 },
    bush: { geo: bushGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { amp: 0.03, start: 0.3, freq: 1.5 }), { fill: 0.75 }), max: Math.round(1900 * q.trees), dist: Math.min(q.treeDist, 150), shadow: true },
    rock: { geo: rockGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: Math.round(900 * q.trees), dist: Math.min(q.treeDist, 200), shadow: true, r: 0.8 },
    ore: { geo: oreGeometry(rand, false), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: Math.round(300 * q.trees), dist: Math.min(q.treeDist, 200), shadow: true, r: 0.8 },
    obsidian: { geo: oreGeometry(rand, true), mat: new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 90, specular: 0x8070a0 }), max: Math.round(300 * q.trees), dist: Math.min(q.treeDist, 200), shadow: true, r: 0.8 },
    mangrove: { geo: mangroveGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { amp: 0.003, start: 3, freq: 0.8 }), { fill: 0.75 }), max: Math.round(700 * q.trees), dist: q.treeDist, shadow: true, r: 0.4 },
    araucaria: { geo: araucariaGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { amp: 0.002, start: 5, freq: 0.6 }), { fill: 0.75 }), max: Math.round(260 * q.trees), dist: q.treeDist, shadow: true, r: 0.4 },
    treefern: { geo: treeFernGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { amp: 0.012, start: 3.5, freq: 1.1 })), max: Math.round(700 * q.trees), dist: Math.min(q.treeDist, 220), shadow: true, r: 0.22 },
    cycad: { geo: cycadGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { amp: 0.008, start: 1, freq: 1.3 })), max: Math.round(500 * q.trees), dist: Math.min(q.treeDist, 160), shadow: true, r: 0.3 },
    boulder: { geo: boulderGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true }), max: Math.round(320 * q.trees + 40), dist: q.treeDist, shadow: true, r: 1.05 },
    crate: { geo: crateGeometry(), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: 200, dist: Math.min(q.treeDist, 150), shadow: true, r: 0.5 },
    hibiscus: { geo: hibiscusGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), { amp: 0.03, start: 0.3, freq: 1.5 })), max: Math.round(500 * q.trees), dist: Math.min(q.treeDist, 120), shadow: true },
    frangipani: { geo: frangipaniGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { amp: 0.4, start: 0, freq: 2 }), max: Math.round(800 * q.grass + 100), dist: Math.max(30, q.grassDist), shadow: false },
    wildflower: { geo: wildflowerGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { amp: 0.5, start: 0, freq: 2.2 }), max: Math.round(2500 * q.grass + 200), dist: Math.max(30, q.grassDist), shadow: false },
    morningglory: { geo: morningGloryGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), max: Math.round(600 * q.grass + 100), dist: Math.max(35, q.grassDist), shadow: false },
    rafflesia: { geo: rafflesiaGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: 60, dist: Math.min(q.treeDist, 150), shadow: true },
    rafbud: { geo: rafflesiaBudGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: 60, dist: Math.min(q.treeDist, 150), shadow: false },
    ghostorchid: { geo: ghostOrchidGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.25, emissive: 0xc8ffe8, emissiveIntensity: 0 }), max: 60, dist: 80, shadow: false },
    silversword: { geo: silverswordGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { amp: 0.02, start: 0.8, freq: 1.4 }), max: 20, dist: Math.min(q.treeDist, 160), shadow: true },
    lootbox: { geo: lootboxGeometry(), mat: new THREE.MeshLambertMaterial({ vertexColors: true }), max: 200, dist: Math.min(q.treeDist, 150), shadow: true, r: 0.45 },
    seachest: { geo: seachestGeometry(), mat: new THREE.MeshLambertMaterial({ vertexColors: true }), max: 150, dist: 110, shadow: false, r: 0.45 },
    cargo: { geo: cargoGeometry(), mat: new THREE.MeshLambertMaterial({ vertexColors: true }), max: 10, dist: 110, shadow: false, r: 0.5 },
    locker: { geo: lockerGeometry(), mat: new THREE.MeshLambertMaterial({ vertexColors: true }), max: 2, dist: 110, shadow: false, r: 0.4 },
    camellia: { geo: camelliaGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { amp: 0.02, start: 0.3, freq: 1.4 }), max: 10, dist: Math.min(q.treeDist, 160), shadow: true, r: 0.6 },
    brighamia: { geo: brighamiaGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), { amp: 0.02, start: 0.9, freq: 1.4 }), max: 20, dist: Math.min(q.treeDist, 160), shadow: true, r: 0.22 },
    moonflower: { geo: moonflowerGeometry(rand, true), mat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0xfffff0, emissiveIntensity: 0.25 }), max: 30, dist: 90, shadow: false },
    moonbud: { geo: moonflowerGeometry(rand, false), mat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), max: 30, dist: 90, shadow: false },
    orchid: { geo: orchidGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), max: 200, dist: 70, shadow: false },
    banana: { geo: bananaGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { amp: 0.01, start: 1.6, freq: 1.2 })), max: Math.round(650 * q.trees), dist: Math.min(q.treeDist, 180), shadow: true, r: 0.25 },
    fern: { geo: fernGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { amp: 0.15, start: 0.1, freq: 1.6 })), max: Math.round(2600 * q.grass + 200), dist: Math.max(35, q.grassDist), shadow: false },
    mushroom: { geo: mushroomGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x2ad4c0, emissiveIntensity: 0 }), max: 400, dist: 60, shadow: false },
    coral: { geo: coralGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), max: Math.round(900 * q.trees), dist: Math.min(q.treeDist, 110), shadow: false },
    seagrass: { geo: seagrassGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { amp: 0.6, start: 0, freq: 0.9 }), max: Math.round(2000 * q.grass + 200), dist: Math.max(30, q.grassDist), shadow: false },
    starfish: { geo: starfishGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true }), max: 300, dist: 40, shadow: false },
    drift: { geo: driftwoodGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: Math.round(400 * q.trees), dist: Math.min(q.treeDist, 150), shadow: true },
    grass: { geo: grassGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true }), { amp: 0.25, start: 0, freq: 2 })), max: Math.round(16000 * q.grass), dist: q.grassDist, shadow: false },
    dunegrass: { geo: duneGrassGeometry(rand), mat: patchFoliage(patchWind(new THREE.MeshLambertMaterial({ vertexColors: true }), { amp: 0.35, start: 0, freq: 1.8 })), max: Math.round(1500 * q.grass), dist: Math.max(40, q.grassDist), shadow: false },
    weed: { geo: weedGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true }), max: Math.round(3000 * q.grass), dist: Math.min(40, q.grassDist), shadow: false },
    pebble: { geo: pebbleGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: Math.round(2500 * q.grass), dist: Math.min(40, q.grassDist), shadow: false },
    shell: { geo: shellGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), max: Math.round(800 * q.grass), dist: Math.min(30, q.grassDist), shadow: false },
    leaves: { geo: leavesGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true }), max: Math.round(3000 * q.grass), dist: Math.min(40, q.grassDist), shadow: false },
    twig: { geo: twigGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: Math.round(800 * q.grass), dist: Math.min(30, q.grassDist), shadow: false },
  };
  const DECOR_R = 60; // ground details are never drawn further than this
  const SHADOW_DIST = 60; // only nearby plants cast shadows (the sun's shadow map covers about +-55 m)
  for (const k of Object.values(kinds)) {
    if (!k.max) continue;
    // smooth shading: round canopies, bushes and rocks instead of facets (sharp folds and corners stay sharp)
    if (!k.geo.userData.smooth) { k.geo = creaseNormals(k.geo.index ? k.geo.toNonIndexed() : k.geo, 80); k.geo.userData.smooth = true; }
    k.mat.flatShading = false; k.mat.needsUpdate = true;
    k.mesh = new THREE.InstancedMesh(k.geo, k.mat, k.max);
    k.mesh.setColorAt(0, new THREE.Color(1, 1, 1)); // per-instance shades (see tintOf)
    k.mesh.count = 0; k.mesh.frustumCulled = false; k.mesh.receiveShadow = true;
    scene.add(k.mesh);
    if (k.shadow) {
      k.near = new THREE.InstancedMesh(k.geo, k.mat, Math.min(k.max, 600));
      k.near.setColorAt(0, new THREE.Color(1, 1, 1));
      k.near.count = 0; k.near.frustumCulled = false; k.near.castShadow = true; k.near.receiveShadow = true;
      scene.add(k.near);
    }
  }

  const spots = storySpots(gen), dives = diveSpots(gen);
  let dayIndex = () => 0, nightOpen = false, lastDay = -1;
  // What an item looks like right now: a Rafflesia that isn't in bloom today is a bud; moonflowers open only at night.
  const looks = (it) => it.kind === 'rafflesia' && !it.planted && !rafflesiaBlooming(it.id, dayIndex()) ? 'rafbud' : it.kind === 'moonflower' && !nightOpen ? 'moonbud' : it.kind;
  // Deterministic scatter for one 32 m cell.
  const cells = new Map();
  function slope(x, z) { const e = 1; return Math.hypot(gen.height(x + e, z) - gen.height(x - e, z), gen.height(x, z + e) - gen.height(x, z - e)) / (2 * e); }
  const _solids = [];
  let spawnAt = null; // where players wash up (no boulder there)
  function cellItems(cx, cz) {
    const key = `${cx},${cz}`;
    if (cells.has(key)) return cells.get(key);
    const r = mulberry32((gen.seed ^ (cx * 73856093) ^ (cz * 19349663)) >>> 0);
    const items = [];
    const x0 = cx * CELL, z0 = cz * CELL;
    const isl = gen.islandAt(x0 + CELL / 2, z0 + CELL / 2);
    if (isl) {
      const type = isl.type;
      const tries = type === 'jungle' ? 70 : type === 'home' ? 45 : type === 'rocky' ? 30 : 10;
      for (let i = 0; i < tries; i++) {
        const x = x0 + r() * CELL, z = z0 + r() * CELL, y = gen.height(x, z);
        if (y < 0.9) continue;
        const sl = slope(x, z), roll = r(), s = 0.75 + r() * 0.5, rot = r() * Math.PI * 2;
        let kind = null;
        if (type === 'jungle') {
          if (y < 2.6) kind = roll < 0.07 ? 'palm' : roll < 0.11 ? 'rock' : null;
          else if (sl < 0.9) kind = roll < 0.3 ? 'jungle' : roll < 0.44 ? 'bush' : roll < 0.47 ? 'palm' : roll < 0.5 ? 'rock' : null;
        } else if (type === 'home') {
          if (y < 2.6) kind = roll < 0.05 ? 'palm' : roll < 0.08 ? 'rock' : null;
          else if (sl < 0.8) kind = roll < 0.06 ? 'palm' : roll < 0.13 ? 'jungle' : roll < 0.24 ? 'bush' : roll < 0.27 ? 'rock' : null;
          else kind = roll < 0.15 ? 'rock' : null;
        } else if (type === 'rocky') {
          kind = roll < 0.35 ? 'rock' : (roll < 0.45 && sl < 0.6 && y > 3) ? 'bush' : (roll < 0.48 && y < 2.6) ? 'palm' : null;
        } else if (type === 'sandbar') {
          kind = y > 1.2 && roll < 0.12 ? 'palm' : roll < 0.18 ? 'rock' : null;
        }
        if (kind) items.push({ kind, x, z, y, s: kind === 'rock' ? 0.5 + r() * 1.3 : s, rot });
      }
      // driftwood washed up on the beaches
      for (let i = 0; i < 6; i++) {
        const x = x0 + r() * CELL, z = z0 + r() * CELL, y = gen.height(x, z), roll = r(), rot = r() * Math.PI * 2;
        if (y > 0.5 && y < 2.2 && roll < (type === 'sandbar' ? 0.6 : 0.35)) items.push({ kind: 'drift', x, z, y: y + 0.02, s: 0.8 + roll * 0.6, rot });
      }
      // grass on grassy ground
      if (type === 'home' || type === 'jungle' || type === 'rocky') {
        const g = type === 'rocky' ? 60 : 220;
        for (let i = 0; i < g; i++) {
          const x = x0 + r() * CELL, z = z0 + r() * CELL, y = gen.height(x, z);
          if (y < 2.6 || y > 30 || slope(x, z) > 0.6) continue;
          items.push({ kind: 'grass', x, z, y, s: 0.7 + r() * 0.7, rot: r() * 6.28, shade: type === 'jungle' ? [0.5, 0.66, 0.5] : null });
        }
      }
    }
    // Milestone 3 additions, in a separate pass with their own random numbers so earlier item ids stay the same.
    if (isl) {
      const r2 = mulberry32((gen.seed ^ (cx * 83492791) ^ (cz * 2654435761) ^ 0x3ac5) >>> 0), type = isl.type;
      const tries = { rocky: 10, volcano: 26, mangrove: 60, atoll: 14, wreck: 10, jungle: 4, home: 3 }[type] || 0;
      for (let i = 0; i < tries; i++) {
        const x = x0 + r2() * CELL, z = z0 + r2() * CELL, y = gen.height(x, z), roll = r2(), s = 0.6 + r2() * 0.6, rot = r2() * Math.PI * 2;
        let kind = null;
        if (type === 'rocky') kind = y > 3 && roll < 0.4 ? 'ore' : null;
        else if (type === 'volcano') kind = y < 0.9 ? null : y < 2.6 ? (roll < 0.15 ? 'palm' : null) : y < 12 ? (roll < 0.12 ? 'bush' : roll < 0.2 ? 'ore' : roll < 0.3 ? 'obsidian' : null) : (roll < 0.3 ? 'obsidian' : roll < 0.36 ? 'ore' : null);
        else if (type === 'mangrove') kind = y > -1.3 && roll < 0.45 ? 'mangrove' : y > 0.4 && roll < 0.55 ? 'bush' : null;
        else if (type === 'atoll') kind = y > 0.9 ? (roll < 0.35 ? 'palm' : roll < 0.45 ? 'bush' : roll < 0.5 ? 'rock' : null) : null;
        else if (type === 'wreck') kind = y > 0.6 ? (roll < 0.3 ? 'crate' : roll < 0.4 ? 'palm' : null) : null;
        else if (type === 'jungle' || type === 'home') kind = y > 4 && roll < 0.25 ? 'bush' : null;
        if (kind) items.push({ kind, x, z, y: kind === 'mangrove' ? Math.max(y, -0.4) : y, s: kind === 'ore' || kind === 'obsidian' ? 0.6 + roll * 0.8 : kind === 'crate' ? 1 : s, rot });
      }
    }
    // Nature pass (flowers, jungle floor, reef), again with its own random numbers so earlier ids stay the same.
    const islR = gen.islandAt(x0 + CELL / 2, z0 + CELL / 2, -0.32); // reach out over the reefs too
    if (islR) {
      const r3 = mulberry32((gen.seed ^ (cx * 19260817) ^ (cz * 40503) ^ 0x51f1) >>> 0), type = islR.type;
      const plan = {
        home: { hibiscus: 5, frangipani: 7, wildflower: 55, banana: 2, fern: 4, morningglory: 5, starfish: 2, mushroom: 1, coral: 3, seagrass: 10 },
        jungle: { rafflesia: 1, hibiscus: 4, wildflower: 16, banana: 5, fern: 16, mushroom: 5, morningglory: 3, coral: 2, seagrass: 6 },
        rocky: { wildflower: 14, fern: 1, coral: 2 },
        atoll: { frangipani: 2, morningglory: 5, starfish: 5, coral: 10, seagrass: 12 },
        mangrove: { fern: 5, mushroom: 4, seagrass: 4 },
        sandbar: { morningglory: 2, starfish: 4, coral: 3, seagrass: 6 },
        wreck: { morningglory: 2, starfish: 3, coral: 4, seagrass: 4 },
        volcano: { wildflower: 2, coral: 1 },
      }[type] || {};
      const slope = (x, z) => Math.abs(gen.height(x + 1, z) - gen.height(x - 1, z)) + Math.abs(gen.height(x, z + 1) - gen.height(x, z - 1));
      const ok = {
        hibiscus: (y, x, z) => y > 2.8 && y < 18 && slope(x, z) < 1.2,
        frangipani: (y, x, z) => y > 2.6 && y < 16 && slope(x, z) < 1,
        wildflower: (y, x, z) => y > 2.6 && y < 22 && slope(x, z) < 1.1,
        banana: (y, x, z) => y > 3 && y < 16 && slope(x, z) < 1,
        fern: (y) => y > 3,
        mushroom: (y) => y > 3.5 || (type === 'mangrove' && y > 0.4),
        rafflesia: (y, x, z, roll) => y > 4 && roll < 0.35 && slope(x, z) < 0.8,
        morningglory: (y) => y > 0.6 && y < 2.3,
        starfish: (y) => y > -1.4 && y < 1.4,
        coral: (y) => y < -1.3 && y > -9,
        seagrass: (y) => y < -0.5 && y > -3.8,
      };
      for (const [kind, n] of Object.entries(plan)) {
        for (let i = 0; i < n; i++) {
          const x = x0 + r3() * CELL, z = z0 + r3() * CELL, y = gen.height(x, z), roll = r3(), rot = r3() * Math.PI * 2, sc = 0.7 + r3() * 0.6;
          if (!ok[kind](y, x, z, roll)) continue;
          items.push({ kind, x, z, y: y + 0.12, s: kind === 'rafflesia' ? 0.9 + roll * 0.8 : sc, rot });
        }
      }
      // orchids growing on some of the jungle trees in this cell
      for (const it of items) {
        if (it.kind !== 'jungle' || r3() > 0.14) continue;
        const a = r3() * Math.PI * 2, r = 0.36 * it.s;
        items.push({ kind: 'orchid', x: it.x + Math.cos(a) * r, z: it.z + Math.sin(a) * r, y: it.y + (2 + r3()) * it.s, s: 0.9 + r3() * 0.4, rot: -a + Math.PI / 2, parent: it.id ?? null, parentRef: it });
      }
    }
    // The story's rare plants (fixed spots per world), and ghost orchids on a few of the mangroves.
    for (const sp of spots) if (Math.floor(sp.x / CELL) === cx && Math.floor(sp.z / CELL) === cz) items.push({ ...sp });
    if (isl && isl.type === 'mangrove') {
      const r6 = mulberry32((gen.seed ^ (cx * 1597334677) ^ (cz * 3812015801) ^ 0x6a0) >>> 0);
      for (const it of items.slice()) {
        if (it.kind !== 'mangrove' || r6() > 0.03) continue;
        const a = r6() * Math.PI * 2, r = 0.2 * it.s;
        items.push({ kind: 'ghostorchid', x: it.x + Math.cos(a) * r, z: it.z + Math.sin(a) * r, y: it.y + 2.2 * it.s, s: 1.1, rot: -a + Math.PI / 2, parentRef: it });
      }
    }
    // Loot (its own random numbers, added last so the ids above stay the same): boxes washed up on the beaches and
    // chests on the sea floor near the islands; and the sunken tender's dive locker and machinery crates.
    const islL = gen.islandAt(x0 + CELL / 2, z0 + CELL / 2, -0.7);
    if (islL) {
      const r5 = mulberry32((gen.seed ^ (cx * 2654435761) ^ (cz * 97531) ^ 0x10075) >>> 0);
      const sl = (x, z) => Math.abs(gen.height(x + 1, z) - gen.height(x - 1, z)) + Math.abs(gen.height(x, z + 1) - gen.height(x, z - 1));
      for (let i = 0; i < 2; i++) {
        const x = x0 + r5() * CELL, z = z0 + r5() * CELL, y = gen.height(x, z), roll = r5(), rot = r5() * Math.PI * 2;
        if (y > 0.7 && y < 2.6 && roll < 0.16 && sl(x, z) < 0.8) items.push({ kind: 'lootbox', x, z, y: y + 0.12, s: 1, rot });
      }
      for (let i = 0; i < 3; i++) {
        const x = x0 + r5() * CELL, z = z0 + r5() * CELL, y = gen.height(x, z), roll = r5(), rot = r5() * Math.PI * 2;
        if (y < -2.5 && y > -16 && roll < (islL.type === 'wreck' ? 0.4 : 0.16) && sl(x, z) < 1.8) items.push({ kind: 'seachest', x, z, y: y + 0.12, s: 1, rot });
      }
    }
    for (const sp of dives) if (Math.floor(sp.x / CELL) === cx && Math.floor(sp.z / CELL) === cz) items.push({ ...sp });
    // Coconuts on about a third of the palms (their own random numbers, added last so the ids above stay the same).
    const r7 = mulberry32((gen.seed ^ (cx * 3432918353) ^ (cz * 461845907) ^ 0xc0c0) >>> 0);
    for (const palm of items.filter((it) => it.kind === 'palm')) {
      if (r7() > 0.35) continue;
      const n = 1 + Math.floor(r7() * 3);
      palm.nuts = [];
      for (let i = 0; i < n; i++) {
        const a = i * 2.1 + r7() * 0.6;
        const v = new THREE.Vector3(PALM_TOP.x + Math.cos(a) * 0.24, PALM_TOP.y - 0.28, Math.sin(a) * 0.24).multiplyScalar(palm.s).applyAxisAngle(_up, palm.rot);
        const nut = { kind: 'coconut', x: palm.x + v.x, z: palm.z + v.z, y: palm.y - 0.15 + v.y + 0.15, s: palm.s, rot: a, parentRef: palm };
        palm.nuts.push(nut); items.push(nut);
      }
    }
    // Fuller forests, living fossils and big rocks (Dec 2026): their own random numbers, added after everything above so
    // the ids of what was already there don't change (cut trees stay cut).
    const isl8 = gen.islandAt(x0 + CELL / 2, z0 + CELL / 2);
    if (isl8) {
      const r8 = mulberry32((gen.seed ^ (cx * 1597334677) ^ (cz * 3812015801) ^ 0xf0551) >>> 0), type = isl8.type;
      const sl8 = (x, z) => Math.abs(gen.height(x + 1, z) - gen.height(x - 1, z)) + Math.abs(gen.height(x, z + 1) - gen.height(x, z - 1));
      const plan = {
        jungle: { jungle: 7, bush: 9, treefern: 7, cycad: 2, araucaria: 1.2, banana: 2, fern: 12, boulder: 0.5 },
        home: { bush: 4, jungle: 1.5, treefern: 1.5, cycad: 2, araucaria: 0.6, fern: 4, boulder: 0.6 },
        rocky: { boulder: 2.2, araucaria: 0.9, cycad: 1.2, bush: 1 },
        volcano: { boulder: 1.6, treefern: 1.2 },
        mangrove: { treefern: 0.6, fern: 3 },
        atoll: { cycad: 0.6, boulder: 0.15 },
        sandbar: { boulder: 0.25 },
      }[type] || {};
      const ok = {
        jungle: (y, sl) => y > 3 && sl < 1.6, bush: (y, sl) => y > 2.8 && sl < 1.8, banana: (y, sl) => y > 3 && y < 16 && sl < 1,
        treefern: (y, sl) => y > (type === 'volcano' ? 6 : 3.4) && y < 40 && sl < 1.8, cycad: (y, sl) => y > 2.2 && y < 30 && sl < 1.4,
        araucaria: (y, sl) => y > 3 && sl < 1.4, fern: (y, sl) => y > 2.8 && y < 30 && sl < 1.6,
        boulder: (y, sl) => y > 0.7 && sl < 1.6,
      };
      const spawn = (spawnAt ||= gen.spawnPoint());
      for (const [kind, n0] of Object.entries(plan)) {
        const n = Math.floor(n0) + (r8() < n0 % 1 ? 1 : 0);
        for (let i = 0; i < n; i++) {
          const x = x0 + r8() * CELL, z = z0 + r8() * CELL, y = gen.height(x, z), rot = r8() * Math.PI * 2, roll = r8();
          if (!ok[kind](y, sl8(x, z))) continue;
          const s = kind === 'boulder' ? 1.6 + roll * 2.6 : kind === 'araucaria' ? 0.8 + roll * 0.45 : kind === 'treefern' ? 0.8 + roll * 0.5 : 0.75 + roll * 0.5;
          if (kind === 'boulder') {
            if (spawn && Math.hypot(x - spawn.x, z - spawn.z) < 18) continue; // never on top of where you wash up
            if (items.some((it) => it.kind !== 'grass' && Math.hypot(it.x - x, it.z - z) < 1.3 * s + 0.6)) continue; // not through a tree
          } else if (items.some((it) => it.kind === 'boulder' && Math.hypot(it.x - x, it.z - z) < 1.3 * it.s + 0.8)) continue;
          const it = { kind, x, z, y: kind === 'boulder' ? y - 0.25 * s : y, s, rot };
          if (kind === 'boulder' && type === 'volcano') it.dark = true;
          items.push(it);
        }
      }
    }
    items.forEach((it, i) => { it.id = `${key},${i}`; });
    cells.set(key, items);
    return items;
  }

  const m = new THREE.Matrix4(), qu = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), p = new THREE.Vector3();
  // Small ground details (grass, weeds, pebbles, shells, leaves, twigs): only made for cells near the player,
  // kept apart from the main list (nothing here can be gathered, so these need no ids).
  const decorCells = new Map();
  function decorItems(cx, cz) {
    const key = `${cx},${cz}`;
    if (decorCells.has(key)) return decorCells.get(key);
    if (decorCells.size > 400) decorCells.clear(); // cheap to remake; keeps memory flat on long trips
    const items = [], x0 = cx * CELL, z0 = cz * CELL, isl = gen.islandAt(x0 + CELL / 2, z0 + CELL / 2);
    if (isl && q.grass > 0) {
      const r4 = mulberry32((gen.seed ^ (cx * 2246822519) ^ (cz * 3266489917) ^ 0x9e37) >>> 0), type = isl.type;
      const slope = (x, z) => Math.abs(gen.height(x + 1, z) - gen.height(x - 1, z)) + Math.abs(gen.height(x, z + 1) - gen.height(x, z - 1));
      const lush = type === 'home' || type === 'jungle' || type === 'rocky';
      const sandy = type !== 'mangrove' && type !== 'volcano';
      const plan = [
        ['grass', lush ? (type === 'rocky' ? 40 : 160) : 0, (y, x, z) => y > 2.6 && y < 30 && slope(x, z) < 0.6],
        ['grass', lush ? (type === 'rocky' ? 200 : 900) : 0, (y, x, z) => y > 2.6 && y < 30 && slope(x, z) < 0.6, 24],
        ['weed', lush ? (type === 'jungle' ? 30 : 70) : 0, (y, x, z) => y > 2.4 && y < 26 && slope(x, z) < 0.8],
        ['leaves', type === 'jungle' ? 90 : type === 'home' ? 12 : type === 'mangrove' ? 25 : 0, (y) => y > (type === 'home' ? 3.5 : 1.2)],
        ['twig', type === 'jungle' ? 18 : type === 'home' ? 6 : type === 'mangrove' ? 10 : 0, (y) => y > 1],
        ['dunegrass', sandy ? 26 : 0, (y, x, z) => y > 1.3 && y < 3.2 && slope(x, z) < 0.9],
        ['pebble', sandy ? 40 : 0, (y) => y > -0.6 && y < 2.6],
        ['shell', sandy ? 12 : 0, (y) => y > 0.1 && y < 1.6],
        ['pebble', type === 'rocky' ? 55 : type === 'volcano' ? 45 : 0, (y) => y > 1],
      ];
      for (const [kind, n, okAt, near] of plan) {
        for (let i = 0; i < n; i++) {
          const x = x0 + r4() * CELL, z = z0 + r4() * CELL, y = gen.height(x, z), rot = r4() * Math.PI * 2, sc = 0.7 + r4() * 0.6;
          if (!okAt(y, x, z)) continue;
          const it = { kind, x, z, y: y + (kind === 'grass' ? 0 : 0.12), s: sc, rot };
          if (type === 'volcano' && kind === 'pebble') it.dark = true;
          if (type === 'jungle' && (kind === 'grass' || kind === 'weed')) it.shade = [0.5, 0.66, 0.5];
          if (near) it.s *= 0.75; // the dense close-up grass is a bit shorter
          if (near) it.nd = near; // only drawn this close
          items.push(it);
        }
      }
    }
    decorCells.set(key, items);
    return items;
  }
  let lastX = Infinity, lastZ = Infinity, lastVer = -1;
  const colliders = [];
  const nearItems = [];            // things you can chop or pick up, near the player
  const cut = new Map();           // item id -> time it was cut (ms, world clock)
  let cutVersion = 0, lastCutVer = -1, lastRegrowCheck = 0;
  let cover = new Map();           // "i,k" (0.5 m squares) -> top of the building there: nothing grows through it
  const isCut = (id) => { const at = cut.get(id); return at !== undefined && now() - at < REGROW_MS; };
  const GATHER = { araucaria: true, treefern: true, cycad: true, palm: true, jungle: true, rock: true, drift: true, bush: true, ore: true, obsidian: true, mangrove: true, crate: true, rafflesia: true, orchid: true, banana: true,
    hibiscus: true, frangipani: true, wildflower: true, morningglory: true, fern: true, mushroom: true,
    ghostorchid: true, silversword: true, brighamia: true, moonflower: true, camellia: true, lootbox: true, seachest: true, cargo: true, locker: true };
  function rebuild(px, pz) {
    for (const k of Object.values(kinds)) { if (k.mesh) k.mesh.count = 0; if (k.near) k.near.count = 0; }
    colliders.length = 0; nearItems.length = 0;
    const R = Math.max(...Object.values(kinds).map((k) => k.dist));
    for (let cx = Math.floor((px - R) / CELL); cx <= Math.floor((px + R) / CELL); cx++) {
      for (let cz = Math.floor((pz - R) / CELL); cz <= Math.floor((pz + R) / CELL); cz++) {
        const ccx = (cx + 0.5) * CELL, ccz = (cz + 0.5) * CELL;
        if (Math.hypot(ccx - px, ccz - pz) > R + CELL) continue;
        const near = Math.hypot(ccx - px, ccz - pz) < DECOR_R + CELL;
        const list = near ? cellItems(cx, cz).concat(decorItems(cx, cz)) : cellItems(cx, cz);
        for (const it of list) {
          const k = kinds[looks(it)];
          if (!k.mesh || k.mesh.count + (k.near ? k.near.count : 0) >= k.max) continue;
          const d = Math.hypot(it.x - px, it.z - pz);
          if (d > k.dist || (it.nd && d > it.nd)) continue;
          if (terrain.editCols.size && terrain.editCols.has(`${Math.round(it.x)},${Math.round(it.z)}`)) continue;
          if (cover.size) { const top = cover.get(`${Math.floor(it.x * 2)},${Math.floor(it.z * 2)}`); if (top !== undefined && it.y < top + 0.5) continue; }
          if (cut.size && (isCut(it.id) || (it.parentRef && isCut(it.parentRef.id)))) continue;
          // where floors have cut the ground away beside them, the plant sits on the cut ground, not in the air
          let lower = 0;
          if (terrain.carve.size) { // (things growing on a tree, like coconuts, go down with their tree)
            const ref = it.parentRef || it;
            if (ref.y > -0.5) { const gy = terrain.carvedSurface(ref.x, ref.z, ref.y); if (gy !== null && gy < ref.y - 0.04) lower = ref.y - gy; }
          }
          if (lower > 1.2 && !k.r) continue; // a small plant on a slice of hill that's gone
          if (GATHER[it.kind] && d < 40) nearItems.push(it);
          qu.setFromAxisAngle(up, it.rot);
          m.compose(p.set(it.x, it.y - lower - (it.kind === 'grass' ? 0.03 : 0.15), it.z), qu, sc.setScalar(it.s));
          const target = k.near && d < SHADOW_DIST && k.near.count < k.near.instanceMatrix.count ? k.near : k.mesh;
          if (target.instanceColor) target.setColorAt(target.count, tintOf(it));
          target.setMatrixAt(target.count++, m);
          if (k.r && d < 60) colliders.push({ kind: it.kind, s: it.s, rot: it.rot, x: it.x, z: it.z, r: k.r * it.s, y: it.y - lower, h: it.kind === 'boulder' ? it.s * 1.25 : it.kind === 'cycad' ? 1.4 * it.s : it.kind === 'rock' || it.kind === 'ore' || it.kind === 'obsidian' ? it.s * 0.9 : it.kind === 'crate' ? 0.7 : BOXES[it.kind] ? BOXES[it.kind][2] : 8 });
        }
      }
    }
    for (const k of Object.values(kinds)) for (const mesh of [k.mesh, k.near]) {
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  // A slightly different shade for every tree, bush, rock and tuft, so a forest isn't one colour.
  const VARY = { araucaria: 0.14, treefern: 0.16, cycad: 0.14, boulder: 0.16, palm: 0.16, jungle: 0.2, bush: 0.2, mangrove: 0.14, rock: 0.16, ore: 0.1, drift: 0.12, banana: 0.14, fern: 0.16, grass: 0.24, dunegrass: 0.2, weed: 0.2, pebble: 0.3, leaves: 0.25, hibiscus: 0.1, coral: 0.2, seagrass: 0.2 };
  const _tc = new THREE.Color();
  function tintOf(it) {
    if (!it.tc) {
      const v = VARY[it.kind] || 0, h = (n) => { const t = Math.sin(it.x * (12.9898 + n) + it.z * (78.233 - n)) * 43758.5453; return t - Math.floor(t); };
      const b = 1 + (h(1) - 0.5) * v, warm = (h(2) - 0.5) * v * 0.6;
      it.tc = [b * (1 + warm), b * (1 + warm * 0.3), b * (1 - warm)];
      if (it.dark) it.tc = it.tc.map((x) => x * 0.42);
      if (it.shade) it.tc = it.tc.map((x, i) => x * it.shade[i]);
    }
    return _tc.setRGB(it.tc[0], it.tc[1], it.tc[2]);
  }

  // Ray against nearby gatherable things: trunks as upright cylinders, rocks and logs as spheres.
  const _o = new THREE.Vector3();
  const SMALL = { camellia: 0.7, wildflower: 0.45, morningglory: 0.45, frangipani: 0.45, fern: 0.55, mushroom: 0.35, hibiscus: 0.6, ghostorchid: 0.4, silversword: 0.6, moonflower: 0.55 };
  function pick(origin, dir, far) {
    let best = null;
    for (const it of nearItems) {
      let t = null;
      if (it.kind === 'palm' || it.kind === 'jungle' || it.kind === 'mangrove' || it.kind === 'banana' || it.kind === 'brighamia' || it.kind === 'araucaria' || it.kind === 'treefern') {
        const r = kinds[it.kind].r * it.s + 0.15;
        const ox = origin.x - it.x, oz = origin.z - it.z, a = dir.x * dir.x + dir.z * dir.z, b = 2 * (ox * dir.x + oz * dir.z), c = ox * ox + oz * oz - r * r;
        const disc = b * b - 4 * a * c;
        if (a > 1e-6 && disc >= 0) {
          const t0 = (-b - Math.sqrt(disc)) / (2 * a), y = origin.y + dir.y * t0;
          if (t0 > 0 && y > it.y - 0.3 && y < it.y + 4 * it.s) t = t0;
        }
      } else if (BOXES[it.kind]) { // loot: a sphere around the box
        const [r, cy] = BOXES[it.kind];
        _o.set(it.x, it.y - 0.15 + cy, it.z).sub(origin);
        const tc = _o.dot(dir), d2 = _o.lengthSq() - tc * tc;
        if (tc > 0 && d2 < r * r) t = tc - Math.sqrt(r * r - d2);
      } else {
        const big = it.kind === 'rock' || it.kind === 'ore' || it.kind === 'obsidian';
        const small = SMALL[it.kind];
        const r = big ? 0.9 * it.s : it.kind === 'bush' ? 1.0 * it.s : it.kind === 'crate' ? 0.6 : it.kind === 'rafflesia' ? 0.7 * it.s : it.kind === 'orchid' ? 0.35 : small ? small * it.s : 0.85 * it.s;
        _o.set(it.x, it.y + (big ? 0.35 * it.s : it.kind === 'bush' ? 0.5 * it.s : it.kind === 'crate' ? 0.35 : it.kind === 'orchid' ? 0.0 : 0.15), it.z).sub(origin);
        const tc = _o.dot(dir), d2 = _o.lengthSq() - tc * tc;
        if (tc > 0 && d2 < r * r) t = tc - Math.sqrt(r * r - d2);
      }
      // small things growing on a trunk (orchids) win over the trunk when they're about as near: otherwise the
      // (slightly fattened) trunk is hit first from most angles
      const eff = t === null ? null : t - (it.parentRef ? 0.45 : 0);
      if (t !== null && t < far && (!best || eff < best.eff)) best = { item: it, distance: t, eff };
    }
    return best;
  }

  return {
    colliders, nearItems, pick, cut,
    kinds,
    setCut(id, at) { cut.set(id, at); cutVersion++; },
    setCover(c) { cover = c; cutVersion++; },
    nutsOn: (palm) => (palm && palm.nuts && !isCut(palm.id) ? palm.nuts.filter((n) => !isCut(n.id)) : []), // coconuts still up there
    covered: (x, z, y) => { const top = cover.get(`${Math.floor(x * 2)},${Math.floor(z * 2)}`); return top !== undefined && y < top + 0.5; },
    // Glowing mushrooms, the ghost orchid (all but invisible by day, glowing at night), moonflowers opening.
    setNight(n) {
      kinds.mushroom.mat.emissiveIntensity = 0.15 + n * 1.6;
      kinds.ghostorchid.mat.opacity = 0.2 + n * 0.8; kinds.ghostorchid.mat.emissiveIntensity = n * 0.9;
      const open = n > 0.45, day = dayIndex();
      if (open !== nightOpen || day !== lastDay) { nightOpen = open; lastDay = day; cutVersion++; }
    },
    setDayIndex(fn) { dayIndex = fn; },
    looks,
    find(id) { const [cx, cz] = id.split(',').map(Number); return cellItems(cx, cz).find((it) => it.id === id); },
    items: (cx, cz) => cellItems(cx, cz),
    update(px, pz) {
      const t = performance.now();
      if (t - lastRegrowCheck > 30000) { lastRegrowCheck = t; if (cut.size) cutVersion++; } // let regrown trees come back
      if (Math.hypot(px - lastX, pz - lastZ) > 12 || terrain.editVersion !== lastVer || cutVersion !== lastCutVer) {
        lastX = px; lastZ = pz; lastVer = terrain.editVersion; lastCutVer = cutVersion;
        rebuild(px, pz);
      }
    },
    // The big boulders round (x, z), as circles a creature can't walk through.
    solidsNear(x, z, r) {
      const out = _solids; out.length = 0;
      for (let cx = Math.floor((x - r - 6) / CELL); cx <= Math.floor((x + r + 6) / CELL); cx++) for (let cz = Math.floor((z - r - 6) / CELL); cz <= Math.floor((z + r + 6) / CELL); cz++) {
        const items = cellItems(cx, cz);
        items.boulders ||= items.filter((it) => it.kind === 'boulder').map((it) => ({ x: it.x, z: it.z, r: kinds.boulder.r * it.s, y0: it.y - 0.5, y1: it.y + 1.25 * it.s }));
        for (const b of items.boulders) if (Math.abs(b.x - x) < b.r + r + 0.5 && Math.abs(b.z - z) < b.r + r + 0.5) out.push(b);
      }
      return out;
    },
    drawCount() { return Object.values(kinds).filter((k) => k.mesh && k.mesh.count).length; },
  };
}
