// Archipelago generation from a seed: island shapes, terrain height, natural voxel density and terrain colours.
// Used by the main thread and the meshing workers, so it must stay free of DOM and three.js.
import { mulberry32, makeNoise2D, hashString, smoothstep } from './noise.js';

export const WORLD_HALF = 768;      // the world spans -768..768 m on x and z
export const SEA = 0;               // water level
export const Y_MIN = -32, Y_MAX = 72;
export const CHUNK = 32;            // terrain chunk width in samples (1 sample = 1 m)
export const HARD = 127;            // density of edited (dug / filled) samples: drawn with crisp cube edges
export const NAT = 120;             // natural density is limited to +-NAT, so HARD only ever means "edited"

// Island layout. Positions are jittered by the seed; shapes come from noise.
const LAYOUT = [
  { name: 'Home Island', type: 'home', x: -270, z: 170, r: 150, peak: 22 },
  { name: 'Jungle Island', type: 'jungle', x: 300, z: 120, r: 175, peak: 30 },
  { name: 'Rocky Isle', type: 'rocky', x: 10, z: -330, r: 115, peak: 34 },
  { name: 'Sandbar', type: 'sandbar', x: 30, z: 215, r: 36, peak: 1.6 },
  { name: 'Sandbar', type: 'sandbar', x: -150, z: -110, r: 30, peak: 1.4 },
  // Added in milestone 3, out in open sea so the first islands (and anything built on them) are unchanged.
  { name: 'Mangrove Swamp', type: 'mangrove', x: -560, z: -360, r: 130, peak: 2 },
  { name: 'Coral Atoll', type: 'atoll', x: -520, z: 520, r: 105, peak: 1.5 },
  { name: 'Volcano Island', type: 'volcano', x: 540, z: -440, r: 165, peak: 58 },
  { name: 'Wreck Islets', type: 'wreck', x: 500, z: 560, r: 42, peak: 1.8 },
  { name: 'Wreck Islets', type: 'wreck', x: 568, z: 612, r: 28, peak: 1.4 },
  { name: 'Wreck Islets', type: 'wreck', x: 446, z: 626, r: 25, peak: 1.2 },
];

export function createWorldGen(seedStr) {
  const seed = hashString(String(seedStr));
  const rand = mulberry32(seed);
  const nA = makeNoise2D(mulberry32(seed ^ 0x9e3779b9));
  const nB = makeNoise2D(mulberry32(seed ^ 0x7f4a7c15));
  const nC = makeNoise2D(mulberry32(seed ^ 0x2545f491));
  const islands = LAYOUT.map((l, i) => ({ ...l, i, x: l.x + (rand() - 0.5) * 50, z: l.z + (rand() - 0.5) * 50, r: l.r * (0.92 + rand() * 0.16) }));

  const fbm = (x, z) => nA(x * 0.018, z * 0.018) * 0.5 + nA(x * 0.047 + 13, z * 0.047) * 0.3 + nA(x * 0.13 + 7, z * 0.13) * 0.2;

  // s = 1 at the island centre, 0 on the coastline, negative out at sea.
  function islandS(isl, x, z) {
    const d = Math.hypot(x - isl.x, z - isl.z);
    if (d > isl.r * 2.2) return -9;
    const warp = nB(x * 0.007 + isl.i * 17.3, z * 0.007) * 0.3 + nB(x * 0.025, z * 0.025 + isl.i * 5.1) * 0.1;
    return 1 - d / (isl.r * (1 + warp));
  }

  function islandHeight(isl, s, x, z) {
    if (s < -0.6) return -99;
    const shelf = -21 + 20 * smoothstep(-0.5, 0.0, s);   // reef slope up to -1 m at the coast
    const beach = 2.6 * smoothstep(-0.03, 0.13, s);       // beach rises to about +1.6 m
    let hill = 0;
    const f = fbm(x, z);
    switch (isl.type) {
      case 'home':
        hill = isl.peak * Math.pow(smoothstep(0.12, 1, s), 1.4) * (0.75 + 0.45 * (f + 0.5)) + f * 2.2 * smoothstep(0.1, 0.4, s);
        break;
      case 'jungle': {
        const ridge = 1 - Math.abs(nC(x * 0.012, z * 0.012));
        hill = isl.peak * Math.pow(smoothstep(0.1, 1, s), 1.15) * (0.55 + 0.55 * ridge) + f * 3 * smoothstep(0.1, 0.4, s);
        break;
      }
      case 'rocky': {
        const c = smoothstep(0.14, 0.3, s);                  // sea cliffs
        const rough = nC(x * 0.06, z * 0.06) * 0.6 + nC(x * 0.17, z * 0.17) * 0.4;
        hill = isl.peak * (0.55 * c + 0.45 * Math.pow(smoothstep(0.3, 1, s), 1.5)) + rough * 3.2 * c;
        break;
      }
      case 'sandbar':
      case 'wreck':
        hill = isl.peak * smoothstep(0, 0.7, s) + f * 0.4 * smoothstep(0.1, 0.5, s) - 1.2;
        break;
      case 'mangrove': {
        // low mud flats cut by winding water channels
        const ch = Math.abs(nB(x * 0.022 + 40, z * 0.022)) ;
        const cut = 1 - smoothstep(0.05, 0.16, ch);
        hill = smoothstep(0.05, 0.3, s) * (0.4 + f * 1.4) - cut * 2.4 * smoothstep(0.05, 0.25, s);
        break;
      }
      case 'atoll': {
        // a ring of sand around a shallow lagoon
        const ring = smoothstep(0.02, 0.09, s) * (1 - smoothstep(0.17, 0.27, s));
        hill = ring * (0.9 + (f + 0.5) * 1.2) - 4.3 * smoothstep(0.2, 0.36, s) - 1.2 * (1 - ring) * smoothstep(0.12, 0.2, s);
        break;
      }
      case 'volcano': {
        const cone = Math.pow(smoothstep(0.08, 0.9, s), 1.55);
        const ridges = (1 - Math.abs(nC(Math.atan2(z - isl.z, x - isl.x) * 3.2, s * 4))) * 4 * smoothstep(0.2, 0.7, s);
        hill = isl.peak * cone + ridges + f * 2 * smoothstep(0.1, 0.4, s) - isl.peak * 0.42 * smoothstep(0.86, 0.99, s); // crater
        break;
      }
    }
    return shelf + beach + hill;
  }

  // Natural terrain height (before any digging).
  function height(x, z) {
    let h = -21 + fbm(x * 0.6, z * 0.6) * 3;
    for (const isl of islands) {
      const s = islandS(isl, x, z);
      if (s > -0.6) h = Math.max(h, islandHeight(isl, s, x, z));
    }
    return Math.min(Math.max(h, Y_MIN + 4), Y_MAX - 8);
  }

  // The island whose coast is nearest (for names, tints and spawn), or null far out at sea.
  function islandAt(x, z, minS = -0.12) {
    let best = null, bs = minS;
    for (const isl of islands) { const s = islandS(isl, x, z); if (s > bs) { bs = s; best = isl; } }
    return best;
  }

  // Natural density at an integer sample: positive = solid, -NAT..NAT.
  function natural(h, y) { return Math.max(-NAT, Math.min(NAT, Math.round((h - y) * NAT))); }

  // Terrain colour (linear RGB) for a surface point; ny = up component of the surface normal.
  const lin = (c) => Math.pow(c, 2.2);
  function color(x, y, z, ny, out) {
    const h = height(x, z), depth = h - y;
    const isl = islandAt(x, z), type = isl ? isl.type : 'sea';
    const v = nC(x * 0.21, z * 0.21) * 0.5 + 0.5;    // small colour variation
    let r, g, b;
    if (depth > 0.45) {                              // dug into the ground (one block down is already soil)
      if (h < 2.2) { r = 0.78; g = 0.68; b = 0.48; }  // beach: sand all the way down
      else if (depth < 3.5 && type !== 'rocky') { r = 0.46; g = 0.33; b = 0.21; }
      else { r = 0.46; g = 0.44; b = 0.41; }
    } else if (depth < -0.85) {                      // soil someone placed
      r = 0.48; g = 0.35; b = 0.22;
    } else if (y < -1.6) {                           // sea floor
      const k = smoothstep(-2, -16, y);
      r = 0.8 - k * 0.25; g = 0.74 - k * 0.2; b = 0.55 - k * 0.1;
      if (ny < 0.6) { r *= 0.75; g *= 0.78; b *= 0.8; }
    } else if (type === 'mangrove') {
      if (y < 0.5) { r = 0.36; g = 0.32; b = 0.22; }                 // wet mud
      else { r = 0.28 + v * 0.06; g = 0.36 + v * 0.06; b = 0.18; }  // mossy mud
    } else if (type === 'volcano' && y > 3.5) {
      const hot = smoothstep(isl.peak * 0.55, isl.peak * 0.85, y);
      r = 0.25 + v * 0.05 + hot * 0.14; g = 0.23 + v * 0.04 - hot * 0.05; b = 0.22 + v * 0.03 - hot * 0.07; // basalt, reddish near the top
      if (ny > 0.8 && y < 14) { r = 0.3; g = 0.36; b = 0.2; }        // a little scrub low down
    } else if (y < 1.7 + v * 0.7 || type === 'sandbar' || type === 'wreck' || type === 'atoll') {
      r = 0.93; g = 0.84; b = 0.62;                  // beach sand
      if (y < 0.4) { r *= 0.86; g *= 0.84; b *= 0.82; } // wet sand
    } else if (ny < 0.5 || (type === 'rocky' && ny < 0.8) || y > 30) {
      r = 0.5 + v * 0.06; g = 0.48 + v * 0.05; b = 0.45 + v * 0.04; // rock
    } else if (type === 'jungle') {
      r = 0.22 + v * 0.06; g = 0.41 + v * 0.07; b = 0.16;
    } else if (type === 'rocky') {
      r = 0.42 + v * 0.06; g = 0.5 + v * 0.06; b = 0.27;
    } else if (type === 'volcano') {
      r = 0.4 + v * 0.06; g = 0.46 + v * 0.06; b = 0.24;   // olive scrub at the volcano's foot
    } else {
      r = 0.37 + v * 0.07; g = 0.55 + v * 0.07; b = 0.23;
    }
    out[0] = lin(r); out[1] = lin(g); out[2] = lin(b);
    return out;
  }

  // A beach spot on the home island facing the jungle island.
  function spawnPoint() {
    const home = islands[0], jungle = islands[1];
    const dx = jungle.x - home.x, dz = jungle.z - home.z, L = Math.hypot(dx, dz);
    let best = { x: home.x, z: home.z };
    for (let t = 0; t < home.r * 1.5; t += 1) {
      const x = home.x + (dx / L) * t, z = home.z + (dz / L) * t;
      if (height(x, z) < 2.2) break;
      best = { x, z };
    }
    return { x: best.x, y: height(best.x, best.z), z: best.z, yaw: Math.atan2(-dx, -dz) };
  }

  // Top of the volcano's crater (for the lava pool).
  function crater() {
    const v = islands.find((i) => i.type === 'volcano');
    return { x: v.x, z: v.z, y: height(v.x, v.z), r: v.r * 0.12 };
  }

  return { seed, islands, height, islandAt, natural, color, spawnPoint, crater, noise: nC };
}
