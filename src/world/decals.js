// Ground marks: footprints in snow, rings on water, and meltwater pools where files were deleted.
// One instanced quad, shaped and faded in the fragment shader.

import * as THREE from 'three';

const CAP = 8000;
const KIND = { print: 0, ring: 1, pool: 2 };
const dummy = new THREE.Object3D();

const vertex = /* glsl */ `
attribute vec4 aData;   // born, life, kind, seed
attribute vec3 aColor;
uniform float uTime;
varying vec2 vUv;
varying float vAge;
varying float vKind;
varying vec3 vCol;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vAge = (uTime - aData.x) / aData.y;
  vKind = aData.z;
  vCol = aColor;
  vec3 p = position;
  if (aData.z > 0.5 && aData.z < 1.5) p.xz *= 0.25 + vAge * 1.1;  // rings spread
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const fragment = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying float vAge;
varying float vKind;
varying vec3 vCol;
#include <fog_pars_fragment>
void main() {
  if (vAge < 0.0 || vAge > 1.0) discard;
  vec2 q = vUv - 0.5;
  vec3 col;
  float a;
  if (vKind < 0.5) {
    // boot print: sole and heel, settling then filling in
    float sole = smoothstep(0.5, 0.36, length((q - vec2(0.0, 0.1)) * vec2(2.5, 1.55)));
    float heel = smoothstep(0.5, 0.36, length((q + vec2(0.0, 0.25)) * vec2(2.8, 2.6)));
    a = max(sole, heel) * 0.5 * pow(1.0 - vAge, 1.4) * smoothstep(0.0, 0.02, vAge);
    col = vec3(0.05, 0.05, 0.055);
  } else if (vKind < 1.5) {
    float r = length(q) * 2.0;
    a = smoothstep(0.09, 0.0, abs(r - 0.82)) * (1.0 - vAge) * 0.9;
    col = mix(vec3(0.75, 0.85, 1.0), vCol, 0.55) * 1.6;
  } else {
    float r = length(q) * 2.0;
    float body = smoothstep(1.0, 0.8, r);
    float rim = smoothstep(0.08, 0.0, abs(r - 0.88));
    float life = smoothstep(0.0, 0.05, vAge) * (1.0 - smoothstep(0.75, 1.0, vAge));
    a = (body * 0.82 + rim * 0.4) * life;
    col = mix(vec3(0.015, 0.03, 0.055), vCol * 0.5, rim * 0.6);
  }
  gl_FragColor = vec4(col, a);
  #include <fog_fragment>
}`;

export class Decals {
  constructor(scene) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
    this.data.setUsage(THREE.DynamicDrawUsage);
    this.color.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < CAP; i++) this.data.setXYZW(i, -1e9, 1, 0, 0);
    geo.setAttribute('aData', this.data);
    geo.setAttribute('aColor', this.color);
    this.material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
      transparent: true,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.material, CAP);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.next = 0;
    this.time = 0;
    this.pools = [];
  }

  spawn(kind, x, z, size, heading, life, color) {
    const i = this.next;
    this.next = (this.next + 1) % CAP;
    dummy.position.set(x, 0.012 + (kind === KIND.pool ? 0 : 0.004), z);
    dummy.rotation.set(0, heading, 0);
    dummy.scale.set(size[0], 1, size[1]);
    dummy.updateMatrix();
    this.mesh.setMatrixAt(i, dummy.matrix);
    this.data.setXYZW(i, this.time, life, kind, Math.random());
    this.color.setXYZ(i, color?.r ?? 1, color?.g ?? 1, color?.b ?? 1);
    this.mesh.instanceMatrix.addUpdateRange(i * 16, 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.data.addUpdateRange(i * 4, 4);
    this.data.needsUpdate = true;
    this.color.addUpdateRange(i * 3, 3);
    this.color.needsUpdate = true;
  }

  footprint(x, z, heading, side) {
    if (this.isWater(x, z)) {
      this.ring(x, z, 0.9, 1.4);
      return 'water';
    }
    // the shader draws the sole toward local -z, so turn it to face the walking direction
    this.spawn(KIND.print, x, z, [0.13, 0.26], heading + Math.PI, 14 + Math.random() * 4);
    return 'snow';
  }

  ring(x, z, size = 1.6, life = 1.8, color) {
    this.spawn(KIND.ring, x, z, [size, size], 0, life, color);
  }

  pool(x, z, color) {
    const r = 0.8 + Math.random() * 0.5;
    const life = 40;
    this.spawn(KIND.pool, x, z, [r * 2, r * 2 * (0.8 + Math.random() * 0.3)], Math.random() * 6.28, life, color);
    this.pools.push({ x, z, r: r * 0.9, until: this.time + life * 0.85 });
  }

  isWater(x, z) {
    for (const p of this.pools) if ((x - p.x) ** 2 + (z - p.z) ** 2 < p.r * p.r) return true;
    return false;
  }

  clear() {
    for (let i = 0; i < CAP; i++) this.data.setXYZW(i, -1e9, 1, 0, 0);
    this.data.clearUpdateRanges();
    this.data.needsUpdate = true;
    this.pools = [];
  }

  update(dt) {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    if (this.pools.length && this.pools[0].until < this.time) this.pools = this.pools.filter((p) => p.until > this.time);
  }
}
