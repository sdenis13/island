// Shared shader tweaks: wind sway for plants, procedural detail on the ground, and a soft glow sprite.
import * as THREE from 'three';

export const shared = { uTime: { value: 0 } };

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

// Multiply the ground colour by procedural world-space noise so it isn't flat up close.
// Computed in the shader (not a texture) so it never breaks shadow receiving.
export function patchDetail(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldD;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorldD = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldD;
        float dHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float dNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 w = vWorldD;
          float fine = dNoise(w * 1.9) * 0.5 + dNoise(w * 4.7) * 0.5;
          float coarse = dNoise(w * 0.07) * 0.6 + dNoise(w * 0.19) * 0.4;
          diffuseColor.rgb *= mix(0.86, 1.12, fine) * mix(0.88, 1.1, coarse);
        }`);
  };
  material.customProgramCacheKey = () => 'detail3';
  return material;
}
