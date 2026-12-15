// Fire: flickering flame tongues (camera-facing quads with a scrolling-noise flame shader: white-yellow core,
// orange body, red tips), sparks drifting up and a thin wisp of smoke. One set of shared materials for every fire;
// each fire looks different because the shaders seed their noise from its position. Call fireTick(time) once a
// frame. makeFire({ smoke, sparks, tongues }) returns a Group whose base sits at the origin (about 0.9 m tall at
// scale 1); scale the group to make it bigger or smaller (fuel running low, a torch).
import * as THREE from 'three';

const uTime = { value: 0 };
export function fireTick(t) { uTime.value = t; }

const NOISE = /* glsl */ `
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.07 + 1.7) + 0.15 * vnoise(p * 4.11 + 3.1); }
`;
// A quad that turns round the vertical axis to face the camera. aCenter: its base, aSize: width, height.
const BILLBOARD = /* glsl */ `
  attribute vec3 aCenter; attribute vec2 aSize; attribute float aSeed;
  uniform float uTime;
  varying vec2 vUv; varying float vSeed; varying float vT;
  void main() {
    float s = length(modelMatrix[1].xyz);
    vec3 base = (modelMatrix * vec4(aCenter, 1.0)).xyz;
    vec3 toCam = cameraPosition - base; toCam.y = 0.0; toCam = normalize(toCam + vec3(1e-4, 0.0, 0.0));
    vec3 right = vec3(toCam.z, 0.0, -toCam.x);
    vSeed = aSeed + fract(dot(modelMatrix[3].xz, vec2(0.137, 0.271))) * 17.0; // every fire burns its own way
    vT = uTime;
    vUv = uv;
    WOBBLE
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;

let flameMat, smokeMat, sparkMat;
function materials() {
  if (flameMat) return;
  flameMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: BILLBOARD.replace('WOBBLE', `
      float sway = sin(uTime * 2.3 + aSeed * 5.0) * 0.07 * uv.y * uv.y;
      vec3 wp = base + right * ((uv.x - 0.5) * aSize.x + sway) * s + vec3(0.0, uv.y * aSize.y * s, 0.0);`),
    // Cartoon flame in three bands (red edge, orange body, yellow core), cut out with hard edges like the rest of
    // the low-poly world; only the core is bright enough to glow.
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv; varying float vSeed; varying float vT;
      ${NOISE}
      void main() {
        float y = vUv.y, x = (vUv.x - 0.5) * 2.0;
        float n = fbm(vec2(vUv.x * 2.6 + vSeed * 3.7, y * 2.2 - vT * 2.6 - vSeed));    // licks rising up the tongue
        float n2 = fbm(vec2(vUv.x * 6.5 - vSeed, y * 4.5 - vT * 4.6));
        x += (n - 0.5) * 1.1 * y;
        float w = pow(1.0 - y, 0.8);                                                   // wide base, pointed top
        float f = (1.0 - abs(x) / max(w, 1e-3)) * (1.0 - y * 0.6) + (n2 - 0.5) * 0.8 * (0.25 + y);
        f *= smoothstep(0.0, 0.08, y);
        if (f < 0.12) discard;
        vec3 col = f > 0.7 ? vec3(1.45, 1.0, 0.32) : f > 0.4 ? vec3(1.1, 0.42, 0.05) : vec3(0.78, 0.14, 0.02);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  smokeMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: BILLBOARD.replace('WOBBLE', `
      float life = fract(uTime * 0.11 + aSeed);               // each puff rises, swells, drifts off and fades
      vSeed = life;
      float size = aSize.x * (0.5 + 2.2 * life);
      vec2 drift = vec2(0.8, 0.35) * life * life * 1.6 + vec2(sin(uTime * 0.6 + aSeed * 9.0), cos(uTime * 0.45 + aSeed * 7.0)) * 0.25 * life;
      vec3 c = base + vec3(drift.x, (1.0 + life * aSize.y) * s, drift.y);
      vec3 wp = c + (right * (uv.x - 0.5) + vec3(0.0, uv.y - 0.5, 0.0)) * size * s;`),
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying float vSeed;
      ${NOISE}
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float puff = (1.0 - smoothstep(0.3, 1.0, d)) * (0.6 + 0.4 * fbm(vUv * 4.0 + vSeed * 3.0));
        float a = puff * smoothstep(0.0, 0.25, vSeed) * (1.0 - smoothstep(0.25, 0.85, vSeed)) * 0.16;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(0.42, 0.4, 0.38), a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  sparkMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      varying float vLife;
      void main() {
        float s = length(modelMatrix[1].xyz);
        float life = fract(uTime * (0.45 + fract(aSeed * 7.3) * 0.4) + aSeed);
        vLife = life;
        float ang = aSeed * 40.0 + uTime * 1.3;
        vec3 p = vec3(cos(ang) * (0.08 + life * 0.25), 0.25 + life * life * 1.7 + life * 0.3, sin(ang) * (0.08 + life * 0.25));
        vec4 mv = viewMatrix * vec4((modelMatrix * vec4(p, 1.0)).xyz, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = s * (1.0 - life) * 26.0 / max(0.5, -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - d) * (1.0 - vLife);
        if (a < 0.02) discard;
        gl_FragColor = vec4(mix(vec3(1.0, 0.75, 0.3), vec3(1.0, 0.25, 0.05), vLife) * a * 1.4, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  });
}

// quads: [cx, cy, cz, width, height, seed] each
function quads(list) {
  const pos = [], uv = [], cen = [], size = [], seed = [], idx = [];
  list.forEach(([x, y, z, w, h, s], i) => {
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { pos.push(x, y, z); uv.push(u, v); cen.push(x, y, z); size.push(w, h); seed.push(s); }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aCenter', new THREE.Float32BufferAttribute(cen, 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 2));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.5); // the shader moves the corners
  return g;
}

let geos;
export function makeFire({ smoke = true, sparks = 14, tongues = 5 } = {}) {
  materials();
  geos ||= {
    flames: (n) => quads(Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2, r = i === 0 ? 0 : 0.2;
      return [Math.cos(a) * r, 0.04, Math.sin(a) * r, i === 0 ? 0.6 : 0.46, i === 0 ? 0.9 : 0.6 + (i % 2) * 0.2, i * 1.618];
    })),
    smoke: quads(Array.from({ length: 5 }, (_, i) => [0, 0, 0, 0.55, 2.4, i / 5 + 0.07 * (i % 2)])),
    sparks: (n) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('aSeed', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => i / n), 1));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.5);
      return g;
    },
    cache: {},
  };
  const grp = new THREE.Group();
  const f = new THREE.Mesh(geos.cache['f' + tongues] ||= geos.flames(tongues), flameMat);
  grp.add(f);
  if (sparks) { const p = new THREE.Points(geos.cache['s' + sparks] ||= geos.sparks(sparks), sparkMat); p.renderOrder = 2; grp.add(p); }
  if (smoke) { const s = new THREE.Mesh(geos.smoke, smokeMat); s.renderOrder = 1; grp.add(s); }
  return grp;
}
