// Stylised ocean: turquoise over sand, deep blue further out, foam on the shore, sun glints, sky reflection.
// Depth comes from the terrain height grid, so shallows and surf line up with the islands.
import * as THREE from 'three';
import { shared } from './shaders.js';
import { SEA } from './gen.js';

export function createWater(scene, heightTex, half) {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uHeight: { value: null }, uHalf: { value: half },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
    uSky: { value: new THREE.Color(0.6, 0.75, 0.9) }, uAmbient: { value: new THREE.Color(1, 1, 1) },
    uSunI: { value: 1 }, uNight: { value: 0 },
  }]);
  uniforms.uHeight.value = heightTex;
  uniforms.uTime = shared.uTime;
  const mat = new THREE.ShaderMaterial({
    uniforms, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `
      uniform float uTime; varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.0);
        w.y += sin(w.x * 0.08 + uTime * 0.9) * 0.08 + sin(w.z * 0.11 - uTime * 0.7) * 0.06;
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D uHeight; uniform float uHalf, uTime, uSunI, uNight;
      uniform vec3 uSunDir, uSunCol, uSky, uAmbient; varying vec3 vW;
      #include <common>
      #include <fog_pars_fragment>
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec2 uv = (vW.xz + uHalf) / (2.0 * uHalf);
        float h = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? -21.0 : texture2D(uHeight, uv).r * 64.0 - 40.0;
        float depth = ${SEA.toFixed(1)} - h;
        // ripples
        vec2 p = vW.xz;
        float t = uTime;
        float n1 = noise(p * 0.35 + vec2(t * 0.3, t * 0.2)), n2 = noise(p * 0.9 - vec2(t * 0.25, -t * 0.4));
        vec3 n = normalize(vec3((n1 - 0.5) * 0.35 + (n2 - 0.5) * 0.2 + cos(p.x * 0.08 + t * 0.9) * 0.05, 1.0, (n2 - 0.5) * 0.35 + (n1 - 0.5) * 0.2 + cos(p.y * 0.11 - t * 0.7) * 0.05));
        vec3 V = normalize(cameraPosition - vW);
        bool below = cameraPosition.y < vW.y;
        if (below) n.y = -n.y;
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
        vec3 shallow = vec3(0.05, 0.58, 0.58), mid = vec3(0.02, 0.3, 0.44), deep = vec3(0.01, 0.09, 0.21);
        vec3 base = mix(shallow, mid, smoothstep(0.4, 5.0, depth));
        base = mix(base, deep, smoothstep(5.0, 18.0, depth));
        vec3 light = uAmbient * 0.75 + uSunCol * uSunI * max(dot(n, uSunDir), 0.0) * 0.35;
        vec3 col = base * light;
        // less sky mirrored in the shallows (it made the water by the beach look milky), more out at sea
        col = mix(col, uSky, fres * mix(0.16, 0.7, smoothstep(0.4, 4.0, depth)));
        // caustics: bright wavy light patterns on the shallows
        vec2 cq = p * 0.85;
        float ca = abs(noise(cq + vec2(t * 0.35, t * 0.2)) - noise(cq * 1.37 + vec2(-t * 0.27, t * 0.31)));
        float caus = pow(1.0 - min(ca * 3.0, 1.0), 6.0);
        float camb = (1.0 - smoothstep(0.6, 4.5, depth)) * step(0.05, depth) * (1.0 - smoothstep(60.0, 110.0, length(cameraPosition - vW)));
        col += uSunCol * uSunI * caus * 0.14 * camb;
        vec3 R = reflect(-V, n);
        col += uSunCol * uSunI * pow(max(dot(R, uSunDir), 0.0), 180.0) * 1.6;
        // shore foam: a band that pulses with the waves
        float wave = sin(t * 1.3 - depth * 3.0 + noise(p * 0.2) * 4.0) * 0.5 + 0.5;
        float foamN = noise(p * 1.7 + t * 0.5);
        // a narrow, lacy band right at the water's edge (a wide one turned whole shallow flats milky white)
        float foam = smoothstep(0.38, 0.0, depth + wave * 0.22 - foamN * 0.3) * step(-0.25, depth);
        float lace = smoothstep(0.3, 0.62, noise(p * 3.1 - t * 0.6) * 0.6 + foamN * 0.4);
        foam *= mix(0.55, 1.0, lace);
        col = mix(col, vec3(0.95) * (uAmbient * 0.6 + uSunCol * uSunI * 0.3), clamp(foam, 0.0, 1.0) * 0.8);
        float alpha = mix(0.4, 0.94, smoothstep(0.2, 5.0, depth)); // clear in the shallows: the sea floor shows through, tinted (src/shaders.js)
        alpha = max(alpha, foam * 0.9);
        if (below) { col = deep * uAmbient * 1.4 + vec3(0.02, 0.06, 0.08); alpha = 0.85; }
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }`,
  });
  const geo = new THREE.PlaneGeometry(3200, 3200, 160, 160).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = SEA; mesh.renderOrder = 1; mesh.frustumCulled = false;
  scene.add(mesh);
  return {
    mesh, mat,
    update(camera, sky) {
      // follow the camera in 20 m steps so the waves don't slide
      mesh.position.x = Math.round(camera.position.x / 20) * 20;
      mesh.position.z = Math.round(camera.position.z / 20) * 20;
      const u = mat.uniforms;
      u.uSunDir.value.copy(sky.state.lightDir);
      u.uSunCol.value.copy(sky.dir.color); u.uSunI.value = Math.min(sky.dir.intensity, 2.5) * 0.6;
      u.uSky.value.copy(sky.state.horizon);
      u.uAmbient.value.copy(sky.hemi.color).multiplyScalar(sky.hemi.intensity);
      u.uNight.value = sky.state.night;
    },
  };
}
