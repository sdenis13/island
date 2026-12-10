// Sky dome, sun, moon, stars and clouds, plus the day/night cycle that drives all lighting and fog.
import * as THREE from 'three';
import { shared, makeGlowTexture } from './shaders.js';
import { mulberry32 } from './noise.js';

export const DAY_LENGTH = 20 * 60; // seconds for a full day: about 14 min of daylight, 6 min of night
const DAY_PART = 0.7;

const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
// Keyframes by sun elevation (sine of altitude). Night values are deliberately bright: three.js colours are linear.
const KEYS = [
  { e: -0.35, horizon: srgb(0.07, 0.1, 0.17), zenith: srgb(0.015, 0.025, 0.06), sun: srgb(0.55, 0.65, 0.95), sunI: 0.55, sky: srgb(0.32, 0.4, 0.6), ground: srgb(0.12, 0.13, 0.16), hemiI: 1.2, fog: srgb(0.06, 0.09, 0.15) },
  { e: -0.08, horizon: srgb(0.32, 0.25, 0.36), zenith: srgb(0.08, 0.1, 0.22), sun: srgb(0.6, 0.55, 0.8), sunI: 0.25, sky: srgb(0.4, 0.42, 0.6), ground: srgb(0.2, 0.17, 0.18), hemiI: 1.1, fog: srgb(0.28, 0.25, 0.34) },
  { e: 0.04, horizon: srgb(1.0, 0.58, 0.32), zenith: srgb(0.3, 0.4, 0.66), sun: srgb(1.0, 0.6, 0.35), sunI: 1.4, sky: srgb(0.62, 0.58, 0.68), ground: srgb(0.4, 0.3, 0.24), hemiI: 1.1, fog: srgb(0.85, 0.62, 0.5) },
  { e: 0.22, horizon: srgb(0.92, 0.85, 0.75), zenith: srgb(0.3, 0.52, 0.86), sun: srgb(1.0, 0.88, 0.7), sunI: 2.4, sky: srgb(0.65, 0.75, 0.9), ground: srgb(0.5, 0.44, 0.34), hemiI: 1.15, fog: srgb(0.78, 0.84, 0.9) },
  { e: 0.6, horizon: srgb(0.75, 0.88, 0.97), zenith: srgb(0.22, 0.48, 0.88), sun: srgb(1.0, 0.97, 0.9), sunI: 2.9, sky: srgb(0.62, 0.78, 0.95), ground: srgb(0.52, 0.47, 0.36), hemiI: 1.2, fog: srgb(0.72, 0.85, 0.95) },
];

function sample(e) {
  if (e <= KEYS[0].e) return KEYS[0];
  for (let i = 1; i < KEYS.length; i++) {
    if (e <= KEYS[i].e) {
      const a = KEYS[i - 1], b = KEYS[i], t = (e - a.e) / (b.e - a.e), out = {};
      for (const k of Object.keys(a)) out[k] = typeof a[k] === 'number' ? a[k] + (b[k] - a[k]) * t : a[k].clone().lerp(b[k], t);
      return out;
    }
  }
  return KEYS[KEYS.length - 1];
}

// phase 0..1: 0 = sunrise, DAY_PART = sunset, 1 = next sunrise.
export function sunDirection(phase, out = new THREE.Vector3()) {
  const a = phase < DAY_PART ? (phase / DAY_PART) * Math.PI : Math.PI + ((phase - DAY_PART) / (1 - DAY_PART)) * Math.PI;
  return out.set(Math.cos(a) * 0.92, Math.sin(a), 0.38).normalize();
}
export function clockText(phase) {
  // Map to a 24 h clock: sunrise 6:00, sunset 20:00.
  let h = phase < DAY_PART ? 6 + (phase / DAY_PART) * 14 : 20 + ((phase - DAY_PART) / (1 - DAY_PART)) * 10;
  h %= 24;
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function createSky(scene) {
  const group = new THREE.Group();
  const uni = {
    uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
    uNight: { value: 0 }, uTime: shared.uTime, uOvercast: { value: 0 },
  };
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: uni,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 uHorizon, uZenith, uSunDir, uSunCol; uniform float uNight, uTime, uOvercast; varying vec3 vDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.5));
        float s = max(dot(d, uSunDir), 0.0);
        col += uSunCol * (pow(s, 8.0) * 0.25 + pow(s, 64.0) * 0.4) * (1.0 - uNight * 0.85);
        // clouds
        vec2 cp = d.xz / (d.y + 0.18) * 1.6 + vec2(uTime * 0.006, uTime * 0.002);
        float cl = noise(cp) * 0.55 + noise(cp * 2.2) * 0.3 + noise(cp * 5.3) * 0.15;
        cl = smoothstep(0.5 - uOvercast * 0.4, 0.82 - uOvercast * 0.3, cl) * smoothstep(0.0, 0.2, d.y);
        vec3 cloudCol = mix(uHorizon * 1.15 + vec3(0.03), uSunCol * 0.9 + uHorizon * 0.3, pow(s, 3.0) * 0.6) * (1.0 - uNight * 0.75);
        col = mix(col, cloudCol, cl * 0.75);
        if (d.y < 0.0) col = mix(uHorizon, uHorizon * 0.7, smoothstep(0.0, -0.3, d.y));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), domeMat);
  dome.renderOrder = -10; dome.frustumCulled = false; group.add(dome);

  const rand = mulberry32(99);
  const starPos = [], starCol = [];
  for (let i = 0; i < 2000; i++) {
    const u = rand() * Math.PI * 2, v = Math.acos(0.05 + rand() * 0.95);
    starPos.push(Math.sin(v) * Math.cos(u) * 1400, Math.cos(v) * 1400, Math.sin(v) * Math.sin(u) * 1400);
    const b = 0.5 + rand() * 0.9;
    starCol.push(b, b * 0.95, b);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  sg.setAttribute('color', new THREE.Float32BufferAttribute(starCol, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, depthWrite: false }));
  stars.renderOrder = -9; stars.frustumCulled = false; group.add(stars);

  const glowTex = makeGlowTexture(128, 3);
  const sun = new THREE.Mesh(new THREE.CircleGeometry(28, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5, 3.6), fog: false, depthWrite: false }));
  sun.renderOrder = -8; group.add(sun);
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.6, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
  sunGlow.scale.setScalar(380); sunGlow.renderOrder = -7; group.add(sunGlow);
  const moon = new THREE.Mesh(new THREE.CircleGeometry(20, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.3, 2.5), fog: false, depthWrite: false }));
  moon.renderOrder = -8; group.add(moon);
  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x8ea2d0, transparent: true, opacity: 0.5, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
  moonGlow.scale.setScalar(260); moonGlow.renderOrder = -7; group.add(moonGlow);
  scene.add(group);

  // Lights
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  scene.add(hemi);
  const dir = new THREE.DirectionalLight(0xffffff, 2);
  scene.add(dir); scene.add(dir.target);

  const sunDir = new THREE.Vector3(), moonDir = new THREE.Vector3(), tmp = new THREE.Vector3();
  const state = { phase: 0, elevation: 0, night: 0, fogColor: new THREE.Color(), horizon: new THREE.Color(), sunDir, lightDir: new THREE.Vector3() };

  return {
    group, hemi, dir, state,
    update(phase, camera) {
      state.phase = phase;
      sunDirection(phase, sunDir);
      moonDir.copy(sunDir).negate(); moonDir.y = Math.abs(moonDir.y) * 0.9 + 0.1; moonDir.normalize();
      const k = sample(sunDir.y);
      const night = THREE.MathUtils.smoothstep(-sunDir.y, -0.02, 0.25);
      state.elevation = sunDir.y; state.night = night;
      uni.uHorizon.value.copy(k.horizon); uni.uZenith.value.copy(k.zenith);
      uni.uSunDir.value.copy(sunDir); uni.uSunCol.value.copy(k.sun); uni.uNight.value = night;
      state.fogColor.copy(k.fog); state.horizon.copy(k.horizon);
      group.position.copy(camera.position);
      sun.position.copy(sunDir).multiplyScalar(1350); sun.lookAt(camera.position);
      sunGlow.position.copy(sunDir).multiplyScalar(1340);
      sun.visible = sunGlow.visible = sunDir.y > -0.1;
      sunGlow.material.opacity = 0.6 * (1 - night);
      moon.position.copy(moonDir).multiplyScalar(1350); moon.lookAt(camera.position);
      moonGlow.position.copy(moonDir).multiplyScalar(1340);
      moon.visible = moonGlow.visible = night > 0.05;
      moonGlow.material.opacity = 0.5 * night;
      stars.material.opacity = night;
      hemi.color.copy(k.sky); hemi.groundColor.copy(k.ground); hemi.intensity = k.hemiI;
      // The directional light is the sun by day and the moon by night (crossing over near the horizon).
      const useSun = sunDir.y > -0.04;
      const L = useSun ? sunDir : moonDir;
      state.lightDir.copy(L);
      dir.color.copy(useSun ? k.sun : srgb(0.6, 0.7, 1.0));
      dir.intensity = useSun ? k.sunI * THREE.MathUtils.smoothstep(sunDir.y, -0.04, 0.06) : 0.6 * THREE.MathUtils.smoothstep(-sunDir.y, 0.04, 0.2);
      tmp.copy(L).multiplyScalar(150);
      dir.position.copy(camera.position).add(tmp);
      dir.target.position.copy(camera.position);
    },
  };
}
