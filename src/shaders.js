// Shared shader tweaks: wind sway for plants, procedural detail on the ground, and a soft glow sprite.
import * as THREE from 'three';
import { SEA } from './gen.js';

export const shared = { uTime: { value: 0 }, uFolSun: { value: new THREE.Vector3(0, 1, 0) }, uFolSunCol: { value: new THREE.Color(0, 0, 0) } }; // (the sun, for light through leaves: set each frame by the game)

// Soft round sprite texture (glows, fireflies, sun halo).
export function makeGlowTexture(size = 64, soft = 2.2) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(1 / soft, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Bend vertices with height (local y) using a gust that varies across the world.
export function patchWind(material, { amp = 0.02, start = 1.5, freq = 1.2 } = {}) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, r) => {
    prev?.(shader, r);
    shader.uniforms.uTime = shared.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 wpos = vec3(0.0);
          #ifdef USE_INSTANCING
            wpos = instanceMatrix[3].xyz;
          #endif
          wpos += (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float h = max(transformed.y - ${start.toFixed(2)}, 0.0);
          float gust = 0.6 + 0.4 * sin(uTime * 0.35 + wpos.x * 0.013 + wpos.z * 0.009);
          float sway = sin(uTime * ${freq.toFixed(2)} + wpos.x * 0.21 + wpos.z * 0.17) * gust;
          transformed.x += sway * h * h * ${amp.toFixed(4)};
          transformed.z += cos(uTime * ${(freq * 0.83).toFixed(2)} + wpos.x * 0.13) * gust * h * h * ${(amp * 0.7).toFixed(4)};
        }`);
  };
  material.customProgramCacheKey = () => `wind-${amp}-${start}-${freq}`;
  return material;
}

// Leaves and grass: each plant a slightly different green (from where it stands), and their shaded sides lit a little
// by the light coming through the leaves, so a canopy isn't one dark, flat blob against the sky.
export function patchFoliage(material, { vary = 0.14, fill = 0.35 } = {}) {
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (shader, r) => {
    prev?.(shader, r);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFolTint;\nvarying vec3 vFolW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vFolW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          #else
            vFolW = (modelMatrix * vec4(transformed, 1.0)).xyz;
          #endif
          vec3 ip = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          #ifdef USE_INSTANCING
            ip += instanceMatrix[3].xyz;
          #endif
          float a = fract(sin(dot(floor(ip.xz * 0.5), vec2(12.9898, 78.233))) * 43758.5453);
          float b = fract(sin(dot(floor(ip.xz * 0.5), vec2(39.346, 11.135))) * 24634.6345);
          vFolTint = vec3(1.0 + (a - 0.5) * ${(2 * vary).toFixed(3)}) * mix(vec3(0.96, 1.0, 1.06), vec3(1.08, 1.02, 0.86), b);
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFolTint;\nvarying vec3 vFolW;\nuniform vec3 uFolSun, uFolSunCol;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vFolTint;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= ${(1 + fill).toFixed(2)};
        // looking towards the sun through the leaves, they glow (thin leaves let light through)
        float folBack = pow(max(dot(normalize(vFolW - cameraPosition), uFolSun), 0.0), 3.0);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * uFolSunCol * folBack * 0.6;`);
    shader.uniforms.uFolSun = shared.uFolSun; shader.uniforms.uFolSunCol = shared.uFolSunCol;
  };
  material.customProgramCacheKey = () => `fol2-${vary}-${fill}-${prevKey ? prevKey() : ''}`;
  return material;
}

// Ground detail, all computed in the shader from the world position (no textures, so it never breaks shadows):
// the surface type is read from the vertex colour (grass is green, sand bright and warm, soil dark and warm,
// rock grey), and each gets its own small-scale pattern: blade strokes and patches on grass, grains, ripples,
// pebbles and shells on sand, cracks, speckles and bands on rock, clods and stones in soil. Faces of dug or filled
// cubes (which lie exactly on the half-metre grid) get outlined edges so the blocks read clearly.
// Fine detail fades out with distance so it doesn't shimmer.
export function patchDetail(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldD;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorldD = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWorldN = mat3(modelMatrix) * objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldD;
        varying vec3 vWorldN;
        float dHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float dNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        bool onGridTest(vec3 an, vec3 w) {
          return (an.y > 0.999 && abs(fract(w.y) - 0.5) < 0.015) || (an.x > 0.999 && abs(fract(w.x) - 0.5) < 0.015) || (an.z > 0.999 && abs(fract(w.z) - 0.5) < 0.015);
        }
        // a short stroke in a grid cell, at a random spot and angle: 0..1
        float stroke(vec2 p, float len, float wid, out float rnd) {
          vec2 id = floor(p), f = fract(p) - 0.5;
          rnd = h21(id);
          float a = rnd * 6.2832, r2 = h21(id + 7.31);
          f -= (vec2(h21(id + 3.1), r2) - 0.5) * 0.4;
          vec2 q = vec2(cos(a) * f.x + sin(a) * f.y, -sin(a) * f.x + cos(a) * f.y);
          return (1.0 - smoothstep(wid * 0.5, wid, abs(q.y))) * (1.0 - smoothstep(len * 0.7, len, abs(q.x)));
        }
        // a small round dot (pebble/grain) in some cells: returns coverage, rnd = the cell's random value
        float dots(vec2 p, float chance, float rMin, float rMax, out float rnd) {
          vec2 id = floor(p), f = fract(p);
          rnd = h21(id + 1.7);
          if (rnd > chance) return 0.0;
          vec2 c = vec2(h21(id + 5.3), h21(id + 9.1)) * 0.6 + 0.2;
          float r = mix(rMin, rMax, h21(id + 2.2));
          return 1.0 - smoothstep(r * 0.75, r, length(f - c));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float dugLift = 0.0; // dug faces get extra sky light, so the inside of a hole isn't black
        {
          vec3 w = vWorldD;
          vec3 fn = normalize(cross(dFdx(w), dFdy(w)));   // the triangle's own normal (exact: finds dug faces)
          vec3 an = abs(fn);
          // the smooth surface normal decides how steep the ground is: using the triangle's normal for that gave
          // every 1 m triangle its own shade (a checkerboard on slopes)
          vec3 sn = normalize(vWorldN);
          if (length(vWorldN) < 0.01) sn = fn;
          vec3 asn = abs(sn);
          float up = asn.y;
          float dist = length(w - cameraPosition);
          float fine = 1.0 - smoothstep(7.0, 20.0, dist);
          float mid = 1.0 - smoothstep(18.0, 55.0, dist);
          // surface coordinates: top faces use x/z, walls use the wall's own plane
          vec2 uv = up > 0.6 ? w.xz : (asn.x > asn.z ? w.zy : w.xy);

          // (dug cubes used to be outlined here; with no more digging that only drew stray tiles on flat beaches)
          vec2 fuv = vec2(0.0); float onGrid = 0.0;
          dugLift = onGrid;
          if (onGrid > 0.5) { // dug earth shows soil, not grass
            vec3 c0 = diffuseColor.rgb;
            float gw = smoothstep(0.015, 0.07, c0.g - max(c0.r, c0.b));
            diffuseColor.rgb = mix(c0, vec3(0.22, 0.115, 0.05), gw);
          }

          // what kind of ground is this? (colours are linear)
          vec3 c = diffuseColor.rgb;
          float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
          float chroma = (mx - mn) / max(mx, 0.001);
          float grassW = smoothstep(0.015, 0.07, c.g - max(c.r, c.b));
          float sandW = (1.0 - grassW) * smoothstep(0.28, 0.45, c.r) * smoothstep(0.3, 0.45, chroma);
          float soilW = (1.0 - grassW) * (1.0 - sandW) * smoothstep(0.5, 0.7, chroma) * step(c.g, c.r);
          float rockW = max(0.0, 1.0 - grassW - sandW - soilW);

          // broad, soft variation everywhere (as before)
          float coarse = dNoise(w * 0.07) * 0.6 + dNoise(w * 0.19) * 0.4;
          float soft = dNoise(w * 1.9) * 0.5 + dNoise(w * 4.7) * 0.5;
          vec3 mul = vec3(mix(0.88, 1.1, coarse) * mix(0.92, 1.07, mix(0.5, soft, mid)));
          float rnd;

          // --- grass: sunny/dry and lush patches, then lots of little blade strokes ---
          if (grassW > 0.01) {
            float patchN = dNoise(w * 0.33 + 4.0) * 0.7 + dNoise(w * 0.9 + 1.0) * 0.3;
            vec3 tint = mix(vec3(0.8, 0.97, 0.84), vec3(1.2, 1.08, 0.68), smoothstep(0.42, 0.72, patchN));
            tint = mix(tint, vec3(0.7, 0.84, 0.74), smoothstep(0.5, 0.8, dNoise(w * 1.1 + 9.0)) * 0.7); // darker clumps
            tint *= mix(0.9, 1.06, dNoise(w * 2.6 + 3.0));
            // big, slow drifts between yellower and bluer greens (tens of metres), so a hillside isn't one flat colour
            float big = dNoise(w * 0.022 + 17.0) * 0.65 + dNoise(w * 0.06 + 5.0) * 0.35;
            tint *= mix(vec3(0.9, 0.99, 1.05), vec3(1.1, 1.0, 0.82), smoothstep(0.3, 0.7, big));
            tint *= mix(vec3(0.84, 0.88, 0.8), vec3(1.0), smoothstep(0.55, 0.85, up)); // steep grass: darker, drier
            float b1 = stroke(uv * 9.0, 0.36, 0.07, rnd);
            float s1 = rnd < 0.5 ? 0.72 : 1.22;
            float b2 = stroke(uv * 14.0 + 0.37, 0.34, 0.08, rnd);
            float s2 = rnd < 0.45 ? 0.78 : 1.16;
            float b3 = stroke(uv * 23.0 + 0.71, 0.32, 0.09, rnd);
            float s3 = rnd < 0.5 ? 0.82 : 1.12;
            vec3 g = tint;
            g *= mix(1.0, s1, b1 * mid * up);
            g *= mix(1.0, s2, b2 * mid * up);
            g *= mix(1.0, s3, b3 * fine * up);
            // tiny clover/flower specks now and then
            float sp = dots(uv * 6.0 + 3.3, 0.05, 0.05, 0.09, rnd);
            g = mix(g, rnd < 0.02 ? vec3(2.6, 2.6, 2.3) : vec3(1.5, 1.35, 0.4), sp * fine * up);
            // far away, where real trees aren't drawn any more, darker blotches stand in for the canopy
            float farK = smoothstep(170.0, 300.0, dist) * up;
            float canopy = smoothstep(0.42, 0.62, dNoise(w * 0.16) * 0.7 + dNoise(w * 0.5) * 0.3);
            g *= mix(vec3(1.0), mix(vec3(0.42, 0.55, 0.4), vec3(1.0), canopy), farK);
            mul *= mix(vec3(1.0), g, grassW);
          }
          // --- sand: fine grains, wind ripples on dry sand, scattered pebbles and shell bits ---
          if (sandW > 0.01) {
            // round grains, light and dark, at two sizes
            float g1 = dots(uv * 26.0, 0.45, 0.16, 0.3, rnd);
            float grain = mix(1.0, rnd < 0.2 ? 0.8 : 1.16, g1);
            float g2 = dots(uv * 47.0 + 0.5, 0.4, 0.18, 0.32, rnd);
            grain *= mix(1.0, rnd < 0.18 ? 0.86 : 1.1, g2);
            vec3 sd = vec3(mix(1.0, grain, fine));
            float dry = smoothstep(0.5, 0.9, w.y) * smoothstep(0.75, 0.95, up);
            float rip = sin(dot(w.xz, vec2(0.82, 0.57)) * 7.0 + dNoise(w * 0.45) * 7.0);
            sd *= 1.0 + rip * 0.045 * dry * mid;
            float pb = dots(uv * 2.6, 0.1, 0.035, 0.08, rnd);
            vec3 pebble = rnd < 0.012 ? vec3(1.12, 0.98, 0.98) : vec3(0.55, 0.55, 0.56) * (0.8 + h21(floor(uv * 2.6) + 4.0) * 0.4);
            sd = mix(sd, pebble, pb * mid);
            mul *= mix(vec3(1.0), sd, sandW);
          }
          // --- soil: clods, small stones, a few root bits ---
          if (soilW > 0.01) {
            float clod = dNoise(w * 3.3) * 0.6 + dNoise(w * 7.9) * 0.4;
            vec3 so = vec3(mix(0.8, 1.16, clod));
            float st = dots(uv * 4.5, 0.12, 0.05, 0.11, rnd);
            so = mix(so, vec3(1.45, 1.55, 1.7) * (0.8 + rnd * 2.0), st * mid);
            float rt = stroke(uv * 3.0 + 1.3, 0.3, 0.035, rnd);
            so *= mix(1.0, rnd < 0.25 ? 1.35 : 1.0, rt * fine);
            mul *= mix(vec3(1.0), so, soilW);
          }
          // --- rock: cracks, speckles, and layers on steep faces ---
          if (rockW > 0.01) {
            float n = dNoise(w * 1.25 + 2.0);
            float crack = 1.0 - smoothstep(0.0, 0.03, abs(n - 0.5));
            float n2 = dNoise(w * 3.1 + 8.0);
            crack = max(crack, (1.0 - smoothstep(0.0, 0.025, abs(n2 - 0.5))) * 0.6);
            // speckles: small round flecks (square cells read as a pixel checkerboard up close)
            float spk1 = dots(uv * 9.0, 0.3, 0.12, 0.26, rnd);
            float spkS = rnd < 0.15 ? 1.16 : 0.87;
            vec3 ro = vec3(1.0 - crack * 0.32 * mid);
            ro *= mix(1.0, spkS, spk1 * fine);
            ro *= 1.0 + sin(w.y * 5.5 + dNoise(w * 0.4) * 3.0) * 0.06 * (1.0 - up) * mid;
            float moss = smoothstep(0.6, 0.85, up) * smoothstep(0.55, 0.75, dNoise(w * 0.6));
            ro *= mix(vec3(1.0), vec3(0.85, 1.12, 0.8), moss * 0.7);
            mul *= mix(vec3(1.0), ro, rockW);
          }

          // --- dug / filled cubes: each block a little different, sides darker than tops, outlined edges ---
          if (onGrid > 0.5) {
            vec3 cube = floor(w - fn * 0.5 + 0.5);              // the block this face belongs to
            float cr = dHash(cube + 0.37);
            mul *= mix(0.84, 1.14, cr);                          // block-to-block brightness
            mul *= mix(vec3(1.0), vec3(1.05, 0.97, 0.92), step(0.7, dHash(cube + 5.1)) * 0.8); // some warmer, some cooler
            mul *= an.y > 0.5 ? 1.0 : (an.x > 0.5 ? 0.86 : 0.76); // like a block game: tops light, sides shaded
            vec2 e = abs(fract(fuv) - 0.5);
            float edge = min(e.x, e.y);
            float px = max(fwidth(edge), 0.004);
            float line = 1.0 - smoothstep(0.018, 0.018 + px * 1.5, edge);
            float rim = 1.0 - smoothstep(0.03, 0.09, edge);      // a light bevel just inside the line
            float inner = smoothstep(0.08, 0.32, edge);          // and a soft darkening towards the edges
            float k = 1.0 - smoothstep(40.0, 90.0, dist);
            mul *= mix(1.0, mix(0.9, 1.0, inner), k);
            mul *= mix(1.0, 1.12, (rim - line) * k);
            mul *= mix(1.0, 0.45, line * k);
          }
          // --- the water's edge: wet, darker sand and soil just above the sea, and under it the ground takes on the
          // sea's colour and darkens with depth (clear turquoise shallows instead of pale sand under a milky film) ---
          float aboveSea = w.y - ${SEA.toFixed(1)};
          float wetK = (1.0 - smoothstep(0.05, 0.45, aboveSea + (dNoise(w * 0.8) - 0.5) * 0.12)) * step(-0.02, aboveSea) * (sandW + soilW);
          mul *= mix(vec3(1.0), vec3(0.74, 0.72, 0.68), wetK);
          float under = max(0.0, -aboveSea);
          mul *= mix(vec3(1.0), vec3(0.45, 0.84, 0.98), smoothstep(0.0, 0.7, under));
          mul *= mix(1.0, 0.5, smoothstep(1.5, 14.0, under));
          diffuseColor.rgb *= mul;
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= 1.0 + dugLift * 1.1;`);
  };
  material.customProgramCacheKey = () => 'detail11';
  return material;
}

// Building pieces: wood grain and board seams, stone bricks, or riveted metal plates, worked out from the
// piece's own (local) coordinates so the pattern follows the piece however it is turned.
// axis: 'x' (pieces lie along x) or 'y' (poles). boards: draw seams between boards (floors, walls, doors).
// kind: 'wood' | 'drift' | 'stone' | 'metal'.
export function patchPiece(material, { axis = 'x', boards = false, kind = 'wood' } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocalP;\nvarying vec3 vWorldP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalP = transformed;\n{ vec4 wp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwp = instanceMatrix * wp;\n#endif\nvWorldP = (modelMatrix * wp).xyz; }');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vLocalP;
        varying vec3 vWorldP;
        float pHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float pNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(pHash(i), pHash(i + vec3(1,0,0)), f.x), mix(pHash(i + vec3(0,1,0)), pHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(pHash(i + vec3(0,0,1)), pHash(i + vec3(1,0,1)), f.x), mix(pHash(i + vec3(0,1,1)), pHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float pLine(float x, float w) { float d = abs(fract(x + 0.5) - 0.5); float px = max(fwidth(x), 0.0015); return 1.0 - smoothstep(w, w + px * 1.5, d); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 lp = vLocalP;
          float a = ${axis === 'y' ? 'lp.y' : 'lp.x'};                  // along the piece
          vec2 cr = ${axis === 'y' ? 'lp.xz' : 'lp.yz'};                // across it
          float across = cr.x + cr.y;                                   // the direction boards are laid side by side
          float dist = length(vWorldP - cameraPosition);
          float fine = 1.0 - smoothstep(6.0, 18.0, dist), mid = 1.0 - smoothstep(15.0, 45.0, dist);
          // a random number per piece, from where it is
          vec4 o4 = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            o4 = instanceMatrix * o4;
          #endif
          float pr = pHash(floor(o4.xyz * 7.3));
          vec3 mul = vec3(1.0);
          ${kind === 'stone' ? `
          // bricks: courses 0.25 m high, 0.5 m long, every other course shifted half a brick
          float row = floor(across * 4.0);
          float u = a * 2.0 + mod(row, 2.0) * 0.5;
          float brick = pHash(vec3(floor(u), row, pr * 31.0));
          mul *= 0.88 + brick * 0.22;
          mul *= mix(0.92, 1.08, pNoise(lp * 9.0 + pr * 10.0));
          float mortar = max(pLine(across * 4.0, 0.03), pLine(u, 0.025));
          mul *= mix(1.0, 0.55, mortar * mid);
          float sp = pHash(floor(lp * 40.0));
          mul *= mix(1.0, sp > 0.88 ? 1.12 : (sp < 0.1 ? 0.88 : 1.0), fine);` : kind === 'metal' ? `
          // riveted plates, 0.5 m, with brushed streaks
          vec2 pl = vec2(a, across) * 2.0;
          mul *= 0.93 + pHash(vec3(floor(pl), pr * 17.0)) * 0.12;
          mul *= mix(0.95, 1.05, pNoise(vec3(a * 1.5, across * 60.0, pr * 9.0)));
          float seam = max(pLine(pl.x, 0.012), pLine(pl.y, 0.012));
          mul *= mix(1.0, 0.6, seam * mid);
          vec2 rv = fract(pl) - 0.5;
          float rivet = 1.0 - smoothstep(0.03, 0.045, length(abs(rv) - 0.43)); // one near each plate corner
          mul *= mix(1.0, 1.35, rivet * fine);
          float rust = smoothstep(0.62, 0.85, pNoise(vWorldP * 1.7));
          mul *= mix(vec3(1.0), vec3(1.25, 0.85, 0.6), rust * 0.5);` : `
          // wood: wavy grain along the piece, a tone per board, seams between boards, a knot now and then
          ${boards ? 'float board = floor(across * 4.0);' : 'float board = 0.0;'}
          float bt = pHash(vec3(board, pr * 13.0, 1.0));
          mul *= 0.88 + bt * 0.2;
          float wav = pNoise(vec3(a * 0.6, across * 8.0, bt * 20.0)) * 6.0;
          float grain = sin(across * 70.0 + wav + bt * 40.0) * 0.5 + 0.5;
          float grain2 = pNoise(vec3(a * 0.9, across * 35.0, cr.y * 35.0 + bt * 7.0));
          mul *= mix(1.0, mix(0.86, 1.08, grain) * mix(0.93, 1.06, grain2), mid);
          ${boards ? 'mul *= mix(1.0, 0.8, pLine(across * 4.0, 0.006) * mid);' : ''}
          // butt joints where boards meet end to end, staggered
          ${boards ? 'mul *= mix(1.0, 0.85, pLine(a / 2.4 + bt, 0.003) * mid);' : ''}
          vec2 kp = vec2(a * 1.4, across * 4.0);
          vec2 kid = floor(kp); float kr = pHash(vec3(kid, pr * 5.0));
          float knot = kr < 0.12 ? 1.0 - smoothstep(0.08, 0.16, length((fract(kp) - 0.5) * vec2(1.0, 2.2))) : 0.0;
          mul *= mix(1.0, 0.65, knot * fine);
          ${kind === 'drift' ? 'mul = mix(mul, vec3(1.0), 0.35);' : ''}`}
          diffuseColor.rgb *= mul;
        }`);
  };
  material.customProgramCacheKey = () => `piece-${axis}-${boards}-${kind}`;
  return material;
}
