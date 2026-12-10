// Palms, jungle trees, bushes, rocks and grass. Low-poly blobs with vertex colours, one instanced mesh per kind.
// Items are scattered per 32 m cell from the seed (so every player sees the same), and the instance lists are
// rebuilt around the player as they move. Anything standing on dug ground is left out.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';
import { patchWind } from './shaders.js';

function merge(parts) {
  for (const g of parts) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  const m = mergeGeometries(parts);
  if (!m) throw new Error('vegetation merge failed');
  return m;
}

const CELL = 32;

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
  const tr = trunk.toNonIndexed();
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
    g = g.toNonIndexed();
    g.rotateY(ang); g.translate(top.x, top.y, top.z);
    vcol(g, (c, x, y, z) => { const d = Math.hypot(x - top.x, z - top.z) / L; lin(c, 0.2 + d * 0.12, 0.5 - d * 0.08, 0.14); });
    g.computeVertexNormals();
    parts.push(g);
  }
  for (let i = 0; i < 3; i++) {
    const g = new THREE.IcosahedronGeometry(0.17, 0);
    g.translate(top.x + Math.cos(i * 2.1) * 0.22, top.y - 0.25, Math.sin(i * 2.1) * 0.22);
    vcol(g, (c) => lin(c, 0.42, 0.3, 0.14)); g.computeVertexNormals();
    parts.push(g);
  }
  return merge(parts);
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
  const g = jitter(new THREE.DodecahedronGeometry(1, 0), 0.45, rand);
  g.scale(1, 0.65, 0.85); g.translate(0, 0.25, 0);
  vcol(g, (c, x, y) => lin(c, 0.5 + y * 0.06, 0.49 + y * 0.06, 0.46 + y * 0.05));
  g.computeVertexNormals();
  return g;
}

function oreGeometry(rand, dark) {
  const g = jitter(new THREE.DodecahedronGeometry(1, 0), 0.5, rand);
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

function driftwoodGeometry(rand) {
  const parts = [];
  const log = new THREE.CylinderGeometry(0.13, 0.16, 1.7, 6, 1).rotateZ(Math.PI / 2).translate(0, 0.13, 0);
  parts.push(vcol(strip2(log), (c, x) => lin(c, 0.72 - Math.abs(x) * 0.05, 0.68 - Math.abs(x) * 0.05, 0.6)));
  const br = new THREE.CylinderGeometry(0.04, 0.06, 0.6, 5).rotateZ(-0.9).translate(0.35, 0.3, 0.05);
  parts.push(vcol(strip2(br), (c) => lin(c, 0.66, 0.62, 0.55)));
  const g = merge(parts); g.computeVertexNormals();
  return g;
}
function strip2(g) { for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k); return g.toNonIndexed(); }

function grassGeometry(rand) {
  const parts = [];
  for (let i = 0; i < 6; i++) {
    const h = 0.28 + rand() * 0.35, w = 0.05 + rand() * 0.03, lean = (rand() - 0.5) * 0.3;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, lean, h, 0.02], 3));
    g.rotateY(rand() * Math.PI); g.translate((rand() - 0.5) * 0.35, 0, (rand() - 0.5) * 0.35);
    parts.push(g);
  }
  const g = vcol(merge(parts), (c, x, y) => lin(c, 0.28 + y * 0.3, 0.5 + y * 0.45, 0.16));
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

// now(): shared world clock in ms (for regrowth of cut trees).
export const REGROW_MS = 45 * 60 * 1000;
export function createVegetation(scene, gen, terrain, q, now = () => Date.now()) {
  const rand = mulberry32(gen.seed ^ 0x51ed);
  const kinds = {
    palm: { geo: palmGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { amp: 0.004, start: 2, freq: 1.1 }), max: Math.round(900 * q.trees), dist: q.treeDist, shadow: true, r: 0.35 },
    jungle: { geo: jungleTreeGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { amp: 0.003, start: 3, freq: 0.8 }), max: Math.round(900 * q.trees), dist: q.treeDist, shadow: true, r: 0.45 },
    bush: { geo: bushGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { amp: 0.03, start: 0.3, freq: 1.5 }), max: Math.round(1200 * q.trees), dist: Math.min(q.treeDist, 150), shadow: true },
    rock: { geo: rockGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: Math.round(900 * q.trees), dist: Math.min(q.treeDist, 200), shadow: true, r: 0.8 },
    ore: { geo: oreGeometry(rand, false), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: Math.round(300 * q.trees), dist: Math.min(q.treeDist, 200), shadow: true, r: 0.8 },
    obsidian: { geo: oreGeometry(rand, true), mat: new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 90, specular: 0x8070a0 }), max: Math.round(300 * q.trees), dist: Math.min(q.treeDist, 200), shadow: true, r: 0.8 },
    mangrove: { geo: mangroveGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { amp: 0.003, start: 3, freq: 0.8 }), max: Math.round(700 * q.trees), dist: q.treeDist, shadow: true, r: 0.4 },
    crate: { geo: crateGeometry(), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: 200, dist: Math.min(q.treeDist, 150), shadow: true, r: 0.5 },
    drift: { geo: driftwoodGeometry(rand), mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), max: Math.round(400 * q.trees), dist: Math.min(q.treeDist, 150), shadow: true },
    grass: { geo: grassGeometry(rand), mat: patchWind(new THREE.MeshLambertMaterial({ vertexColors: true }), { amp: 0.25, start: 0, freq: 2 }), max: Math.round(9000 * q.grass), dist: q.grassDist, shadow: false },
  };
  const SHADOW_DIST = 60; // only nearby plants cast shadows (the sun's shadow map covers about +-55 m)
  for (const k of Object.values(kinds)) {
    if (!k.max) continue;
    k.mesh = new THREE.InstancedMesh(k.geo, k.mat, k.max);
    k.mesh.count = 0; k.mesh.frustumCulled = false; k.mesh.receiveShadow = true;
    scene.add(k.mesh);
    if (k.shadow) {
      k.near = new THREE.InstancedMesh(k.geo, k.mat, Math.min(k.max, 600));
      k.near.count = 0; k.near.frustumCulled = false; k.near.castShadow = true; k.near.receiveShadow = true;
      scene.add(k.near);
    }
  }

  // Deterministic scatter for one 32 m cell.
  const cells = new Map();
  function slope(x, z) { const e = 1; return Math.hypot(gen.height(x + e, z) - gen.height(x - e, z), gen.height(x, z + e) - gen.height(x, z - e)) / (2 * e); }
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
          items.push({ kind: 'grass', x, z, y, s: 0.7 + r() * 0.7, rot: r() * 6.28, sl: true });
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
    items.forEach((it, i) => { it.id = `${key},${i}`; });
    cells.set(key, items);
    return items;
  }

  const m = new THREE.Matrix4(), qu = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), p = new THREE.Vector3();
  let lastX = Infinity, lastZ = Infinity, lastVer = -1;
  const colliders = [];
  const nearItems = [];            // things you can chop or pick up, near the player
  const cut = new Map();           // item id -> time it was cut (ms, world clock)
  let cutVersion = 0, lastCutVer = -1, lastRegrowCheck = 0;
  const isCut = (id) => { const at = cut.get(id); return at !== undefined && now() - at < REGROW_MS; };
  const GATHER = { palm: true, jungle: true, rock: true, drift: true, bush: true, ore: true, obsidian: true, mangrove: true, crate: true };
  function rebuild(px, pz) {
    for (const k of Object.values(kinds)) { if (k.mesh) k.mesh.count = 0; if (k.near) k.near.count = 0; }
    colliders.length = 0; nearItems.length = 0;
    const R = Math.max(...Object.values(kinds).map((k) => k.dist));
    for (let cx = Math.floor((px - R) / CELL); cx <= Math.floor((px + R) / CELL); cx++) {
      for (let cz = Math.floor((pz - R) / CELL); cz <= Math.floor((pz + R) / CELL); cz++) {
        const ccx = (cx + 0.5) * CELL, ccz = (cz + 0.5) * CELL;
        if (Math.hypot(ccx - px, ccz - pz) > R + CELL) continue;
        for (const it of cellItems(cx, cz)) {
          const k = kinds[it.kind];
          if (!k.mesh || k.mesh.count + (k.near ? k.near.count : 0) >= k.max) continue;
          const d = Math.hypot(it.x - px, it.z - pz);
          if (d > k.dist) continue;
          if (terrain.editCols.size && terrain.editCols.has(`${Math.round(it.x)},${Math.round(it.z)}`)) continue;
          if (cut.size && isCut(it.id)) continue;
          if (GATHER[it.kind] && d < 40) nearItems.push(it);
          qu.setFromAxisAngle(up, it.rot);
          m.compose(p.set(it.x, it.y - (it.kind === 'grass' ? 0.03 : 0.15), it.z), qu, sc.setScalar(it.s));
          const target = k.near && d < SHADOW_DIST && k.near.count < k.near.instanceMatrix.count ? k.near : k.mesh;
          target.setMatrixAt(target.count++, m);
          if (k.r && d < 60) colliders.push({ x: it.x, z: it.z, r: k.r * it.s, y: it.y, h: it.kind === 'rock' || it.kind === 'ore' || it.kind === 'obsidian' ? it.s * 0.9 : it.kind === 'crate' ? 0.7 : 8 });
        }
      }
    }
    for (const k of Object.values(kinds)) { if (k.mesh) k.mesh.instanceMatrix.needsUpdate = true; if (k.near) k.near.instanceMatrix.needsUpdate = true; }
  }

  // Ray against nearby gatherable things: trunks as upright cylinders, rocks and logs as spheres.
  const _o = new THREE.Vector3();
  function pick(origin, dir, far) {
    let best = null;
    for (const it of nearItems) {
      let t = null;
      if (it.kind === 'palm' || it.kind === 'jungle' || it.kind === 'mangrove') {
        const r = kinds[it.kind].r * it.s + 0.15;
        const ox = origin.x - it.x, oz = origin.z - it.z, a = dir.x * dir.x + dir.z * dir.z, b = 2 * (ox * dir.x + oz * dir.z), c = ox * ox + oz * oz - r * r;
        const disc = b * b - 4 * a * c;
        if (a > 1e-6 && disc >= 0) {
          const t0 = (-b - Math.sqrt(disc)) / (2 * a), y = origin.y + dir.y * t0;
          if (t0 > 0 && y > it.y - 0.3 && y < it.y + 4 * it.s) t = t0;
        }
      } else {
        const big = it.kind === 'rock' || it.kind === 'ore' || it.kind === 'obsidian';
        const r = big ? 0.9 * it.s : it.kind === 'bush' ? 1.0 * it.s : it.kind === 'crate' ? 0.6 : 0.85 * it.s;
        _o.set(it.x, it.y + (big ? 0.35 * it.s : it.kind === 'bush' ? 0.5 * it.s : it.kind === 'crate' ? 0.35 : 0.15), it.z).sub(origin);
        const tc = _o.dot(dir), d2 = _o.lengthSq() - tc * tc;
        if (tc > 0 && d2 < r * r) t = tc - Math.sqrt(r * r - d2);
      }
      if (t !== null && t < far && (!best || t < best.distance)) best = { item: it, distance: t };
    }
    return best;
  }

  return {
    colliders, nearItems, pick, cut,
    kinds,
    setCut(id, at) { cut.set(id, at); cutVersion++; },
    find(id) { const [cx, cz] = id.split(',').map(Number); return cellItems(cx, cz).find((it) => it.id === id); },
    update(px, pz) {
      const t = performance.now();
      if (t - lastRegrowCheck > 30000) { lastRegrowCheck = t; if (cut.size) cutVersion++; } // let regrown trees come back
      if (Math.hypot(px - lastX, pz - lastZ) > 12 || terrain.editVersion !== lastVer || cutVersion !== lastCutVer) {
        lastX = px; lastZ = pz; lastVer = terrain.editVersion; lastCutVer = cutVersion;
        rebuild(px, pz);
      }
    },
    drawCount() { return Object.values(kinds).filter((k) => k.mesh && k.mesh.count).length; },
  };
}
