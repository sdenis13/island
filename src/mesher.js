// Builds the terrain mesh for one chunk with "surface nets" (one vertex per surface cell, one quad per crossed edge).
// Natural ground: the vertex is the average of the edge crossings -> smooth, organic hills.
// Edited ground (any corner HARD): the vertex is solved per axis -> crisp 1 m cubes where you dig or fill, and a
// clean rim where the cubes meet the natural ground.
import { CHUNK, Y_MIN, Y_MAX, HARD } from './gen.js';

const EDGES = [];
for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b)) EDGES.push([a, a | b, b === 1 ? 0 : b === 2 ? 1 : 2]);

// editsFlat: [x,y,z,v,...] (may include samples outside this chunk; they are ignored).
export function meshChunk(gen, cx, cz, editsFlat) {
  const x0 = cx * CHUNK, z0 = cz * CHUNK;
  const NX = CHUNK + 2; // samples x0-1 .. x0+CHUNK
  const H = new Float32Array(NX * NX);
  let hmin = Infinity, hmax = -Infinity;
  for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) {
    const h = gen.height(x0 - 1 + i, z0 - 1 + k);
    H[k * NX + i] = h;
    if (h < hmin) hmin = h;
    if (h > hmax) hmax = h;
  }
  for (let e = 0; e < editsFlat.length; e += 4) {
    const x = editsFlat[e], z = editsFlat[e + 2];
    if (x < x0 - 1 || x > x0 + CHUNK || z < z0 - 1 || z > z0 + CHUNK) continue;
    const y = editsFlat[e + 1];
    if (y - 1 < hmin) hmin = y - 1;
    if (y + 1 > hmax) hmax = y + 1;
  }
  const ylo = Math.max(Y_MIN, Math.floor(hmin) - 2), yhi = Math.min(Y_MAX, Math.ceil(hmax) + 2);
  const NY = yhi - ylo + 1;
  const D = new Int8Array(NX * NY * NX);
  const at = (i, j, k) => (k * NY + j) * NX + i;
  for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) {
    const h = H[k * NX + i];
    for (let j = 0; j < NY; j++) D[at(i, j, k)] = gen.natural(h, ylo + j);
  }
  for (let e = 0; e < editsFlat.length; e += 4) {
    const i = editsFlat[e] - (x0 - 1), j = editsFlat[e + 1] - ylo, k = editsFlat[e + 2] - (z0 - 1);
    if (i < 0 || i >= NX || k < 0 || k >= NX || j < 0 || j >= NY) continue;
    D[at(i, j, k)] = editsFlat[e + 3];
  }

  // --- one vertex per cell that the surface passes through ---
  const NC = NX - 1, NCY = NY - 1;
  const vid = new Int32Array(NC * NCY * NC).fill(-1);
  const cell = (i, j, k) => (k * NCY + j) * NC + i;
  const pos = [], col = [], c = new Float32Array(3), d = new Float32Array(8);
  for (let k = 0; k < NC; k++) for (let j = 0; j < NCY; j++) for (let i = 0; i < NC; i++) {
    let mask = 0, hard = false;
    for (let n = 0; n < 8; n++) {
      const v = D[at(i + (n & 1), j + ((n >> 1) & 1), k + ((n >> 2) & 1))];
      d[n] = v;
      if (v > 0) mask |= 1 << n;
      if (v === HARD || v === -HARD) hard = true;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    const as = [0, 0, 0], an = [0, 0, 0];
    for (const [a, b, axis] of EDGES) {
      const da = d[a], db = d[b];
      if ((da > 0) === (db > 0)) continue;
      const t = da / (da - db);
      const px = (a & 1) + ((b & 1) - (a & 1)) * t;
      const py = ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      const pz = ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
      sx += px; sy += py; sz += pz; cnt++;
      as[axis] += axis === 0 ? px : axis === 1 ? py : pz; an[axis]++;
    }
    let vx = sx / cnt, vy = sy / cnt, vz = sz / cnt;
    // Any edited corner: sharp corners, each coordinate comes only from the edges running along that axis. Cells
    // that mix edited and natural samples (the rim of a hole) then get a clean edge instead of a sloping wedge.
    if (hard) {
      if (an[0]) vx = as[0] / an[0];
      if (an[1]) vy = as[1] / an[1];
      if (an[2]) vz = as[2] / an[2];
    }
    // density gradient -> outward normal (for colouring)
    const gx = (d[1] - d[0]) + (d[3] - d[2]) + (d[5] - d[4]) + (d[7] - d[6]);
    const gy = (d[2] - d[0]) + (d[3] - d[1]) + (d[6] - d[4]) + (d[7] - d[5]);
    const gz = (d[4] - d[0]) + (d[5] - d[1]) + (d[6] - d[2]) + (d[7] - d[3]);
    const gl = Math.hypot(gx, gy, gz) || 1;
    const wx = x0 - 1 + i + vx, wy = ylo + j + vy, wz = z0 - 1 + k + vz;
    vid[cell(i, j, k)] = pos.length / 3;
    pos.push(wx, wy, wz);
    gen.color(wx, wy, wz, -gy / gl, c);
    col.push(c[0], c[1], c[2]);
  }

  // --- one quad per sample edge crossing the surface, for edges owned by this chunk ---
  const idx = [];
  const quad = (q0, q1, q2, q3, nx, ny, nz) => {
    if (q0 < 0 || q1 < 0 || q2 < 0 || q3 < 0) return;
    // orient towards the outward normal
    const ax = pos[q1 * 3] - pos[q0 * 3], ay = pos[q1 * 3 + 1] - pos[q0 * 3 + 1], az = pos[q1 * 3 + 2] - pos[q0 * 3 + 2];
    const bx = pos[q2 * 3] - pos[q0 * 3], by = pos[q2 * 3 + 1] - pos[q0 * 3 + 1], bz = pos[q2 * 3 + 2] - pos[q0 * 3 + 2];
    const cxp = ay * bz - az * by, cyp = az * bx - ax * bz, czp = ax * by - ay * bx;
    if (cxp * nx + cyp * ny + czp * nz < 0) { const t = q1; q1 = q3; q3 = t; }
    // split along the shorter diagonal; a folded quad can leave one of its two triangles facing inwards (it would
    // be culled and show as a hole), so check each triangle on its own and turn it round if needed
    const d02 = dist2(q0, q2), d13 = dist2(q1, q3);
    if (d02 <= d13) { tri(q0, q1, q2, nx, ny, nz); tri(q0, q2, q3, nx, ny, nz); }
    else { tri(q1, q2, q3, nx, ny, nz); tri(q1, q3, q0, nx, ny, nz); }
  };
  const tri = (a, b, c, nx, ny, nz) => {
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const wx = pos[c * 3] - pos[a * 3], wy = pos[c * 3 + 1] - pos[a * 3 + 1], wz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const cxp = uy * wz - uz * wy, cyp = uz * wx - ux * wz, czp = ux * wy - uy * wx;
    if (cxp * nx + cyp * ny + czp * nz < 0) idx.push(a, c, b); else idx.push(a, b, c);
  };
  const dist2 = (a, b) => (pos[a * 3] - pos[b * 3]) ** 2 + (pos[a * 3 + 1] - pos[b * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[b * 3 + 2]) ** 2;
  for (let k = 1; k <= CHUNK; k++) for (let j = 0; j < NY; j++) for (let i = 1; i <= CHUNK; i++) {
    const v0 = D[at(i, j, k)], s0 = v0 > 0;
    if (i + 1 < NX && j >= 1 && j < NCY) { // edge along X
      const s1 = D[at(i + 1, j, k)] > 0;
      if (s0 !== s1) { const sg = s0 ? 1 : -1; quad(vid[cell(i, j - 1, k - 1)], vid[cell(i, j, k - 1)], vid[cell(i, j, k)], vid[cell(i, j - 1, k)], sg, 0, 0); }
    }
    if (j + 1 < NY) { // edge along Y
      const s1 = D[at(i, j + 1, k)] > 0;
      if (s0 !== s1) { const sg = s0 ? 1 : -1; quad(vid[cell(i - 1, j, k - 1)], vid[cell(i, j, k - 1)], vid[cell(i, j, k)], vid[cell(i - 1, j, k)], 0, sg, 0); }
    }
    if (k + 1 < NX && j >= 1 && j < NCY) { // edge along Z
      const s1 = D[at(i, j, k + 1)] > 0;
      if (s0 !== s1) { const sg = s0 ? 1 : -1; quad(vid[cell(i - 1, j - 1, k)], vid[cell(i, j - 1, k)], vid[cell(i, j, k)], vid[cell(i - 1, j, k)], 0, 0, sg); }
    }
  }

  // smooth normals (the ground is smooth-shaded)
  const nrm = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, cc = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const wx = pos[cc] - pos[a], wy = pos[cc + 1] - pos[a + 1], wz = pos[cc + 2] - pos[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    for (const o of [a, b, cc]) { nrm[o] += nx; nrm[o + 1] += ny; nrm[o + 2] += nz; }
  }
  for (let o = 0; o < nrm.length; o += 3) {
    const l = Math.hypot(nrm[o], nrm[o + 1], nrm[o + 2]) || 1;
    nrm[o] /= l; nrm[o + 1] /= l; nrm[o + 2] /= l;
  }
  // two passes of averaging with the neighbours: the ground is lit like a smooth surface, not as 1 m facets
  for (let pass = 0; pass < 2; pass++) {
    const acc = new Float32Array(nrm.length);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, cc = idx[t + 2] * 3;
      const sx = nrm[a] + nrm[b] + nrm[cc], sy = nrm[a + 1] + nrm[b + 1] + nrm[cc + 1], sz = nrm[a + 2] + nrm[b + 2] + nrm[cc + 2];
      for (const o of [a, b, cc]) { acc[o] += sx; acc[o + 1] += sy; acc[o + 2] += sz; }
    }
    for (let o = 0; o < nrm.length; o += 3) {
      const l = Math.hypot(acc[o], acc[o + 1], acc[o + 2]) || 1;
      nrm[o] = acc[o] / l; nrm[o + 1] = acc[o + 1] / l; nrm[o + 2] = acc[o + 2] / l;
    }
  }
  return {
    positions: new Float32Array(pos), colors: new Float32Array(col), normals: nrm,
    indices: pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx),
  };
}
