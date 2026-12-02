// Lens and film: tilt-shift blur away from the focal band (a miniature, looked-down-on feel), then a muted grade,
// vignette and fine animated grain in display space.

import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { HorizontalTiltShiftShader } from 'three/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/addons/shaders/VerticalTiltShiftShader.js';

const FilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uGrain: { value: 0.05 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uRes;
    uniform float uGrain;
    varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      // muted, slightly teal shadows; warm highlights keep their colour
      c.rgb = mix(vec3(l), c.rgb, mix(0.72, 1.0, smoothstep(0.25, 0.7, l)));
      c.rgb += vec3(-0.006, 0.004, 0.009) * (1.0 - smoothstep(0.0, 0.35, l));
      vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
      float vig = smoothstep(1.05, 0.25, length(q));
      c.rgb *= mix(0.28, 1.0, vig);
      float n = hash(floor(vUv * uRes) + fract(uTime * 7.31) * 100.0) - 0.5;
      c.rgb += n * uGrain * (0.6 + 0.4 * (1.0 - l));
      gl_FragColor = vec4(max(c.rgb, 0.0), c.a);
    }`,
};

export function createLensPasses() {
  const h = new ShaderPass(HorizontalTiltShiftShader);
  const v = new ShaderPass(VerticalTiltShiftShader);
  h.uniforms.r.value = 0.52;
  v.uniforms.r.value = 0.52;
  const film = new ShaderPass(FilmShader);
  return {
    before: [h, v],
    after: [film],
    resize(w, hgt) {
      h.uniforms.h.value = 2.6 / w;
      v.uniforms.v.value = 2.6 / hgt;
      film.uniforms.uRes.value.set(w, hgt);
    },
    tick(dt) {
      film.uniforms.uTime.value += dt;
    },
  };
}
