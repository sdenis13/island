// Terrain on the main thread: streams chunk meshes around the player (meshed in Web Workers),
// keeps the terrain edits, answers density / ground / raycast queries, and draws low-detail
// silhouettes of everything further away so distant islands are always visible.
import * as THREE from 'three';
import { CHUNK, HARD, WORLD_HALF, Y_MIN, Y_MAX } from './gen.js';
import { patchDetail } from './shaders.js';

const FAR_HALF = 1024, FAR_STEP = 4;          // shared low-res height grid (also used by the water shader)
const MASK_N = (FAR_HALF * 2) / CHUNK;         // chunk-loaded mask, one texel per chunk

export class Terrain {
  constructor(scene, gen, seed, q) {
    this.scene = scene; this.gen = gen; this.seed = seed; this.q = q;
    this.viewDist = q.viewDist;
    this.material = patchDetail(new THREE.MeshLambertMaterial({ vertexColors: true })); // smooth shading (normals from the mesher)
    this.edits = new Map();       // "x,y,z" -> density
    this.chunkEdits = new Map();  // chunk key -> Set of edit keys whose sample touches that chunk's mesh
    this.editCols = new Set();    // "x,z" columns that have any edit (vegetation avoids them)
    this.editVersion = 0;
    this.chunks = new Map();      // chunk key -> { cx, cz, mesh, pending, dirty }
    this.queue = [];
    this.colH = new Float32Array((WORLD_HALF * 2 + 1) ** 2).fill(NaN);
    this.lastStream = -1;
    this.raycaster = new THREE.Raycaster();

    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
    this.workers = [];
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./mesher.worker.js', import.meta.url), { type: 'module' });
      w.busy = 0;
      w.onmessage = (ev) => { w.busy--; this.onMeshed(ev.data); this.pump(); };
      this.workers.push(w);
    }
    this.reqId = 0;
    this.buildHeightGrid();
    this.buildFar();
  }

  // ---------- density ----------
  heightN(x, z) { // natural height at an integer column (cached)
    const i = x + WORLD_HALF, k = z + WORLD_HALF, N = WORLD_HALF * 2 + 1;
    if (i < 0 || k < 0 || i >= N || k >= N) return this.gen.height(x, z);
    const o = k * N + i;
    let h = this.colH[o];
    if (h !== h) { h = this.gen.height(x, z); this.colH[o] = h; }
    return h;
  }
  sample(x, y, z) {
    const e = this.edits.get(`${x},${y},${z}`);
    if (e !== undefined) return e;
    if (y < Y_MIN) return HARD;
    if (y > Y_MAX) return -HARD;
    return this.gen.natural(this.heightN(x, z), y);
  }
  // Trilinear density at a point, -1..1 (positive = inside the ground). Matches the mesh closely.
  density(px, py, pz) {
    const x = Math.floor(px), y = Math.floor(py), z = Math.floor(pz);
    const fx = px - x, fy = py - y, fz = pz - z;
    let r = 0;
    for (let n = 0; n < 8; n++) {
      const dx = n & 1, dy = (n >> 1) & 1, dz = (n >> 2) & 1;
      const w = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
      if (w) r += w * this.sample(x + dx, y + dy, z + dz);
    }
    return r / HARD;
  }
  solid(x, y, z) { return this.sample(x, y, z) > 0; }

  // ---------- edits ----------
  // flat [x,y,z,v,...]; returns true if anything changed.
  applyEdits(flat) {
    let changed = false;
    for (let i = 0; i < flat.length; i += 4) {
      const x = flat[i], y = flat[i + 1], z = flat[i + 2], v = flat[i + 3];
      const key = `${x},${y},${z}`;
      if (this.edits.get(key) === v) continue;
      this.edits.set(key, v);
      this.editCols.add(`${x},${z}`);
      changed = true;
      // every chunk whose padded sample range (x0-1 .. x0+CHUNK) includes this sample
      for (let cx = Math.ceil((x - CHUNK) / CHUNK); cx <= Math.floor((x + 1) / CHUNK); cx++) {
        for (let cz = Math.ceil((z - CHUNK) / CHUNK); cz <= Math.floor((z + 1) / CHUNK); cz++) {
          const ck = `${cx},${cz}`;
          let s = this.chunkEdits.get(ck);
          if (!s) this.chunkEdits.set(ck, (s = new Set()));
          s.add(key);
          const c = this.chunks.get(ck);
          if (c) { c.dirty = true; if (!c.pending) this.queue.unshift(c); }
        }
      }
    }
    if (changed) { this.editVersion++; this.pump(); }
    return changed;
  }
  editsFor(ck) {
    const s = this.chunkEdits.get(ck);
    if (!s) return [];
    const out = [];
    for (const key of s) { const [x, y, z] = key.split(',').map(Number); out.push(x, y, z, this.edits.get(key)); }
    return out;
  }
  // Edits for digging out (or filling) one 1 m cell. The 3x3x3 block around it is made "hard"
  // so the result is drawn with crisp cube edges.
  planCell(x, y, z, fill) {
    if (y <= Y_MIN + 2 || y >= Y_MAX - 2 || Math.abs(x) >= WORLD_HALF || Math.abs(z) >= WORLD_HALF) return null;
    const out = [x, y, z, fill ? HARD : -HARD];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dy && !dz) continue;
      const v = this.sample(x + dx, y + dy, z + dz), hv = v > 0 ? HARD : -HARD;
      if (v !== hv) out.push(x + dx, y + dy, z + dz, hv);
    }
    return out;
  }

  // ---------- streaming ----------
  update(px, pz) {
    const now = performance.now();
    if (now - this.lastStream < 200) return;
    this.lastStream = now;
    const R = this.viewDist, need = [];
    const c0x = Math.floor((px - R) / CHUNK), c1x = Math.floor((px + R) / CHUNK);
    const c0z = Math.floor((pz - R) / CHUNK), c1z = Math.floor((pz + R) / CHUNK);
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      if (cx * CHUNK >= WORLD_HALF + CHUNK || (cx + 1) * CHUNK <= -WORLD_HALF - CHUNK) continue;
      if (cz * CHUNK >= WORLD_HALF + CHUNK || (cz + 1) * CHUNK <= -WORLD_HALF - CHUNK) continue;
      const nx = Math.max(cx * CHUNK, Math.min(px, (cx + 1) * CHUNK)), nz = Math.max(cz * CHUNK, Math.min(pz, (cz + 1) * CHUNK));
      const d = Math.hypot(nx - px, nz - pz);
      if (d > R) continue;
      const key = `${cx},${cz}`;
      if (!this.chunks.has(key)) need.push({ key, cx, cz, d });
    }
    need.sort((a, b) => a.d - b.d);
    for (const n of need) {
      const c = { key: n.key, cx: n.cx, cz: n.cz, mesh: null, pending: false, dirty: true };
      this.chunks.set(n.key, c);
      this.queue.push(c);
    }
    // drop far chunks
    for (const [key, c] of this.chunks) {
      const nx = Math.max(c.cx * CHUNK, Math.min(px, (c.cx + 1) * CHUNK)), nz = Math.max(c.cz * CHUNK, Math.min(pz, (c.cz + 1) * CHUNK));
      if (Math.hypot(nx - px, nz - pz) > R + CHUNK * 1.5) {
        if (c.mesh) { this.scene.remove(c.mesh); c.mesh.geometry.dispose(); this.setMask(c, 0); }
        c.dead = true;
        this.chunks.delete(key);
      }
    }
    // nearest first
    this.queue = this.queue.filter((c) => !c.dead && c.dirty && !c.pending);
    this.queue.sort((a, b) => this.chunkDist(a, px, pz) - this.chunkDist(b, px, pz));
    this.pump();
  }
  chunkDist(c, px, pz) { return Math.hypot((c.cx + 0.5) * CHUNK - px, (c.cz + 0.5) * CHUNK - pz); }
  pump() {
    for (const w of this.workers) {
      while (w.busy < 2 && this.queue.length) {
        const c = this.queue.shift();
        if (c.dead || c.pending || !c.dirty) continue;
        c.pending = true; c.dirty = false;
        w.busy++;
        w.postMessage({ id: c.key, seed: this.seed, cx: c.cx, cz: c.cz, edits: this.editsFor(c.key) });
      }
    }
  }
  onMeshed(m) {
    const c = this.chunks.get(m.id);
    if (!c) return;
    c.pending = false;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(m.colors, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
    g.setIndex(new THREE.BufferAttribute(m.indices, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    if (c.mesh) { c.mesh.geometry.dispose(); c.mesh.geometry = g; }
    else {
      c.mesh = new THREE.Mesh(g, this.material);
      c.mesh.castShadow = true; c.mesh.receiveShadow = true;
      c.mesh.matrixAutoUpdate = false;
      this.scene.add(c.mesh);
      this.setMask(c, 255);
    }
    if (c.dirty) { this.queue.unshift(c); }
    this.onChunkReady?.(c);
  }
  isLoaded(x, z) { const c = this.chunks.get(`${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`); return !!(c && c.mesh); }
  get pendingCount() { let n = 0; for (const c of this.chunks.values()) if (!c.mesh) n++; return n; }

  // ---------- queries ----------
  meshesNear(x0, z0, x1, z1) {
    const out = [];
    for (let cx = Math.floor(Math.min(x0, x1) / CHUNK); cx <= Math.floor(Math.max(x0, x1) / CHUNK); cx++)
      for (let cz = Math.floor(Math.min(z0, z1) / CHUNK); cz <= Math.floor(Math.max(z0, z1) / CHUNK); cz++) {
        const c = this.chunks.get(`${cx},${cz}`);
        if (c && c.mesh) out.push(c.mesh);
      }
    return out;
  }
  // First terrain hit along a ray: { point, normal, distance } or null.
  raycast(origin, dir, far) {
    const ex = origin.x + dir.x * far, ez = origin.z + dir.z * far;
    const meshes = this.meshesNear(origin.x - 0.5, origin.z - 0.5, ex + 0.5, ez + 0.5);
    if (!meshes.length) return null;
    this.raycaster.set(origin, dir); this.raycaster.far = far;
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    const n = hit.face.normal.clone();
    if (n.dot(dir) > 0) n.negate();
    return { point: hit.point, normal: n, distance: hit.distance };
  }
  // Exact rendered ground height below (x, fromY, z), or null when nothing is loaded there.
  groundAt(x, fromY, z, maxDown = 3) {
    const meshes = this.meshesNear(x - 0.6, z - 0.6, x + 0.6, z + 0.6);
    if (!meshes.length) return null;
    this.raycaster.set(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0));
    this.raycaster.far = maxDown;
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    return hit ? hit.point.y : undefined;
  }

  // ---------- low-detail far terrain + shared height grid ----------
  buildHeightGrid() {
    const N = (FAR_HALF * 2) / FAR_STEP + 1;
    const h = new Float32Array(N * N);
    for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) {
      const x = -FAR_HALF + i * FAR_STEP, z = -FAR_HALF + k * FAR_STEP;
      h[k * N + i] = Math.abs(x) > WORLD_HALF + 40 || Math.abs(z) > WORLD_HALF + 40 ? -21 : this.gen.height(x, z);
    }
    this.grid = { N, h, step: FAR_STEP, half: FAR_HALF };
    // Height texture for the water shader: R = (h + 40) / 64.
    const data = new Uint8Array(N * N * 4);
    for (let i = 0; i < N * N; i++) { const v = Math.max(0, Math.min(255, Math.round(((h[i] + 40) / 64) * 255))); data[i * 4] = v; data[i * 4 + 3] = 255; }
    this.heightTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    this.heightTex.magFilter = THREE.LinearFilter; this.heightTex.minFilter = THREE.LinearFilter;
    this.heightTex.needsUpdate = true;
  }
  buildFar() {
    const { N, h } = this.grid, S = 2; // every second grid point: 8 m
    const M = Math.floor((N - 1) / S) + 1;
    const pos = new Float32Array(M * M * 3), col = new Float32Array(M * M * 3), c = new Float32Array(3);
    for (let k = 0; k < M; k++) for (let i = 0; i < M; i++) {
      const gi = i * S, gk = k * S, o = (k * M + i) * 3;
      const x = -FAR_HALF + gi * FAR_STEP, z = -FAR_HALF + gk * FAR_STEP, y = h[gk * N + gi];
      const hx = h[gk * N + Math.min(N - 1, gi + 1)] - h[gk * N + Math.max(0, gi - 1)];
      const hz = h[Math.min(N - 1, gk + 1) * N + gi] - h[Math.max(0, gk - 1) * N + gi];
      const ny = 1 / Math.hypot(hx / (2 * FAR_STEP), 1, hz / (2 * FAR_STEP));
      pos[o] = x; pos[o + 1] = y - 0.3; pos[o + 2] = z;
      this.gen.color(x, y, z, ny, c);
      col[o] = c[0]; col[o + 1] = c[1]; col[o + 2] = c[2];
    }
    const idx = [];
    for (let k = 0; k < M - 1; k++) for (let i = 0; i < M - 1; i++) {
      const a = k * M + i, b = a + 1, d = a + M, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Hide the far terrain wherever a real chunk is loaded (so dug holes never show it).
    const mask = new Uint8Array(MASK_N * MASK_N * 4);
    this.maskTex = new THREE.DataTexture(mask, MASK_N, MASK_N, THREE.RGBAFormat);
    this.maskTex.magFilter = THREE.NearestFilter; this.maskTex.minFilter = THREE.NearestFilter;
    this.maskTex.needsUpdate = true;
    const mat = patchDetail(new THREE.MeshLambertMaterial({ vertexColors: true }));
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, r) => {
      prev(shader, r);
      shader.uniforms.uMask = { value: this.maskTex };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uMask;')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          {
            // A loaded chunk's mesh always covers x0 .. x0+CHUNK-1; its edge wobbles within the last metre, where
            // the next chunk's mesh takes over seamlessly. So hide the far terrain over a loaded chunk, and in its
            // last 1 m strip only if the chunk(s) next to that strip are loaded too (else keep it as a backstop).
            // The far terrain is coarse (8 m), so where it shows it floats over valleys: a see-through "bridge".
            vec2 wq = vWorldD.xz + ${FAR_HALF.toFixed(1)};
            vec2 lq = mod(wq, ${CHUNK.toFixed(1)});
            vec2 st = step(vec2(${(CHUNK - 1).toFixed(1)}), lq) * ${CHUNK.toFixed(1)};
            float iw = 1.0 / ${(FAR_HALF * 2).toFixed(1)};
            if (texture2D(uMask, wq * iw).r > 0.5 && texture2D(uMask, (wq + vec2(st.x, 0.0)) * iw).r > 0.5
                && texture2D(uMask, (wq + vec2(0.0, st.y)) * iw).r > 0.5 && texture2D(uMask, (wq + st) * iw).r > 0.5) discard;
          }`);
    };
    mat.customProgramCacheKey = () => 'far-terrain';
    this.far = new THREE.Mesh(g, mat);
    this.far.receiveShadow = false;
    this.far.matrixAutoUpdate = false;
    this.scene.add(this.far);
  }
  setMask(c, v) {
    const i = c.cx + MASK_N / 2, k = c.cz + MASK_N / 2;
    if (i < 0 || k < 0 || i >= MASK_N || k >= MASK_N) return;
    this.maskTex.image.data[(k * MASK_N + i) * 4] = v;
    this.maskTex.needsUpdate = true;
  }
  // Natural height from the shared grid (bilinear), for cheap far-away queries.
  gridHeight(x, z) {
    const { N, h, step, half } = this.grid;
    const fx = Math.max(0, Math.min(N - 1.001, (x + half) / step)), fz = Math.max(0, Math.min(N - 1.001, (z + half) / step));
    const i = Math.floor(fx), k = Math.floor(fz), tx = fx - i, tz = fz - k;
    const a = h[k * N + i], b = h[k * N + i + 1], c = h[(k + 1) * N + i], d = h[(k + 1) * N + i + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  }
  dispose() {
    for (const w of this.workers) w.terminate();
    for (const c of this.chunks.values()) if (c.mesh) { this.scene.remove(c.mesh); c.mesh.geometry.dispose(); }
    this.scene.remove(this.far); this.far.geometry.dispose();
  }
}
