// Post-processing: bloom on bright highlights (sun, glints), then a light film look and an underwater tint.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uGrain: { value: 0.022 }, uVignette: { value: 0.32 }, uWater: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uGrain, uVignette, uWater; uniform vec2 uRes; varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main(){
      vec2 uv = vUv;
      if (uWater > 0.0) uv += vec2(sin(uv.y * 30.0 + uTime * 2.0), cos(uv.x * 26.0 + uTime * 1.7)) * 0.0025 * uWater;
      vec3 col = texture2D(tDiffuse, uv).rgb;
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, col * vec3(1.05, 1.0, 0.94), smoothstep(0.45, 1.0, l));   // warm highlights
      col = mix(col, col * vec3(0.92, 0.98, 1.08), 1.0 - smoothstep(0.0, 0.3, l)); // cool shadows
      col = mix(col, col * vec3(0.55, 0.9, 1.0) + vec3(0.0, 0.02, 0.03), uWater * 0.6);
      vec2 c = vUv - 0.5;
      float d = length(c * vec2(uRes.x / uRes.y, 1.0));
      col *= 1.0 - (uVignette + uWater * 0.25) * smoothstep(0.4, 1.1, d);
      col += (hash(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) * uGrain;
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export function createPost(renderer, scene, camera, q) {
  if (!q.post) return null;
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(size.x, size.y);
  composer.addPass(new RenderPass(scene, camera));
  let bloom = null;
  if (q.bloom) { bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.35, 0.5, 0.92); composer.addPass(bloom); }
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  const onResize = () => { composer.setSize(innerWidth, innerHeight); grade.uniforms.uRes.value.set(innerWidth, innerHeight); };
  onResize();
  addEventListener('resize', onResize);
  return {
    render(dt, { time, water = 0 }) {
      grade.uniforms.uTime.value = time; grade.uniforms.uWater.value = water;
      composer.render(dt);
    },
    dispose() { removeEventListener('resize', onResize); composer.dispose(); bloom?.dispose(); },
  };
}
