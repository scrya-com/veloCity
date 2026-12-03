// Files as buildings. One instanced box per file:
//   height  — grows with every change to the file, so the busiest code is the skyline
//   roof    — a rim of light in the file type's colour, readable from above
//   windows — the share lit follows recent work; a touch lights the whole building, then it settles
//   add     — the building rises from its plot; delete — the lights go out and it sinks away
// Facade detail (glazing, rooms behind the glass) is in facade.glsl.js.

import * as THREE from 'three';
import { extColor } from '../world/palette.js';
import { FACADE_GLSL } from './facade.glsl.js';
import { districtColor } from './streets.js';

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const FLOOR = 0.3;

export function accentColor(node) {
  const c = node.color ? new THREE.Color(node.color) : extColor(node.ext).clone();
  const hsl = {};
  c.getHSL(hsl);
  return c.setHSL(hsl.h, Math.min(1, hsl.s * 1.25 + 0.1), THREE.MathUtils.clamp(hsl.l, 0.5, 0.62));
}

export class Buildings {
  constructor(scene) {
    this.scene = scene;
    this.uniforms = {
      uRay: { value: new THREE.Vector3(0, -1, 0) },
      uNight: { value: 1 },
      uSkyLo: { value: new THREE.Color(0x223040) },
      uSkyHi: { value: new THREE.Color(0x0a1018) },
      uTime: { value: 0 },
      uFar: { value: 0 },
      uMap: { value: 0 },
      uDark: { value: 0 },
    };
    const material = (this.material = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.05 }));
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute vec4 aInfo;
attribute vec3 aAccent;
attribute float aFlash;
attribute float aRay;
attribute vec3 aDistrict;
varying float vRay;
uniform float uTime;
uniform float uMap;
uniform float uDark;
varying vec3 vDistrict;
varying vec4 vInfo;
varying vec3 vAccent;
varying vec3 vWP;
varying vec3 vBase;
varying vec3 vScale;
varying vec3 vObjN;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
// recency and the touch flash are worked out here from timestamps, so idle buildings cost nothing on the CPU
float recent = exp(-max(0., uTime - aInfo.z) / 45.);
float flashV = exp(-max(0., uTime - aFlash) * 1.4);
vDistrict = aDistrict;
vRay = uTime - aRay;
// on the map the city lies low, so districts read as areas rather than a field of towers
transformed.y *= mix(1., .22, uMap);
// in blackout only fresh work keeps its lights on
vInfo = vec4(aInfo.x, min(.85, aInfo.y * (1. - .96 * uDark) + .45 * recent) * aInfo.w, flashV, step(.45, aInfo.x));
vAccent = aAccent;
vObjN = normal;
#ifdef USE_INSTANCING
vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;
vBase = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz;
vScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#endif`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec4 vInfo;
varying vec3 vAccent;
varying vec3 vWP;
varying vec3 vBase;
varying vec3 vScale;
varying vec3 vObjN;
uniform vec3 uRay;
uniform float uNight;
uniform vec3 uSkyLo;
uniform vec3 uSkyHi;
uniform float uFar;
uniform float uMap;
uniform float uDark;
varying vec3 vDistrict;
varying float vRay;
${FACADE_GLSL}`,
        )
        .replace(
          '#include <map_fragment>',
          `vec3 cGlow = vec3(0.);
float cGlass = 0.;
float seed = vInfo.x, lit = vInfo.y, flash = vInfo.z, glassy = vInfo.w;
if (vObjN.y > .5) {
  // roof: dark membrane, a parapet, and a rim of the file type's colour
  vec2 q = abs(vWP.xz - vBase.xz) / max(vScale.xz * .5, vec2(.01));
  vec2 inset = abs(vWP.xz - vBase.xz) - (vScale.xz * .5 - .05);
  float rim = smoothstep(-.03, -.012, max(inset.x, inset.y)) * (1. - smoothstep(-.006, .0, max(inset.x, inset.y)));
  vec3 roof = vec3(.07, .075, .08) * (.85 + .3 * fcRnd(floor(vWP.xz * 9.) + seed * 50.));
  diffuseColor.rgb = mix(roof, vAccent * .6, rim);
  cGlow = vAccent * rim * ((.35 + .35 * uNight) * (1. - .85 * uDark) + 2.5 * flash);
  // on the map: the district's colour, brighter where work is going on
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vDistrict, vAccent, .25) * (.75 + .25 * seed), uMap);
  cGlow = mix(cGlow, vDistrict * (.12 + .5 * lit) + vAccent * flash * 1.5, uMap);
  // a plant-room light at the centre of busier roofs
  cGlow += vAccent * flash * 1.5 * (1. - smoothstep(.0, .25, max(q.x, q.y)));
} else if (vObjN.y < -.5) {
  diffuseColor.rgb = vec3(.02);
} else {
  vec3 n = vObjN;
  vec3 side = vec3(n.z, 0., -n.x);
  float width = abs(n.x) > .5 ? vScale.z : vScale.x;
  vec2 p = vec2(dot(vWP - vBase, side) + width * .5, vWP.y);
  float lightOn = max(lit, flash);
  if (uFar > .5) {
    // seen from far off: a plain face, tinted and lit by how busy the building is
    diffuseColor.rgb = vDistrict * .45;
    cGlow = vDistrict * (.06 + .25 * lightOn);
  } else
  diffuseColor.rgb = facade(p, n, uRay, side, seed, glassy, lightOn, uSkyLo, uSkyHi, vAccent, cGlow, cGlass);
  // a lit lobby at street level, and darker at the foot
  diffuseColor.rgb *= .7 + .3 * smoothstep(.0, .6, vWP.y);
  cGlow *= mix(.08 + .42 * uNight, .5, uDark) * (1. + flash * 1.6);
}
// materialised by a tripod's beam: a band of light sweeps up the building, leaving a wireframe glow behind it
if (vRay > 0. && vRay < 1.6) {
  float y = vWP.y / max(vScale.y, .01);
  float front = vRay / 1.1;
  float band = exp(-pow((y - front) / .05, 2.));
  vec2 g = abs(fract(vec2(vWP.x + vWP.z, vWP.y) * vec2(3.3, 3.3)) - .5);
  float grid = smoothstep(.44, .5, max(g.x, g.y)) * step(y, front) * (1. - smoothstep(.6, 1.6, vRay));
  vec3 rayC = mix(vec3(.6, .95, 1.), vAccent, .3);
  cGlow += rayC * (band * 2.6 + grid * .7) * (1. - smoothstep(1.2, 1.6, vRay));
  diffuseColor.rgb = mix(diffuseColor.rgb, rayC * .3, step(front, y) * (1. - step(1.1, vRay)) * .7);
}`,
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .18, cGlass);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += cGlow;');
    };
    this.nodes = [];
    this.free = [];
    // only buildings that are rising, sinking, growing or moving are updated each frame
    this.active = new Set();
    this.alloc(1024);
  }

  alloc(capacity) {
    const old = this.mesh;
    this.capacity = capacity;
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.translate(0, 0.5, 0);
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.accent = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.flashT = new THREE.InstancedBufferAttribute(new Float32Array(capacity).fill(-1e6), 1).setUsage(THREE.DynamicDrawUsage);
    this.district = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.rayT = new THREE.InstancedBufferAttribute(new Float32Array(capacity).fill(-1e6), 1).setUsage(THREE.DynamicDrawUsage);
    if (old) {
      this.rayT.array.set(old.geometry.attributes.aRay.array);
      this.district.array.set(old.geometry.attributes.aDistrict.array);
      this.info.array.set(old.geometry.attributes.aInfo.array);
      this.accent.array.set(old.geometry.attributes.aAccent.array);
      this.flashT.array.set(old.geometry.attributes.aFlash.array);
    }
    g.setAttribute('aInfo', this.info);
    g.setAttribute('aAccent', this.accent);
    g.setAttribute('aFlash', this.flashT);
    g.setAttribute('aDistrict', this.district);
    g.setAttribute('aRay', this.rayT);
    this.mesh = new THREE.InstancedMesh(g, this.material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (old) this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
    this.mesh.count = old ? old.count : 0;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    if (old) {
      this.scene.remove(old);
      old.geometry.dispose();
    }
    this.scene.add(this.mesh);
  }

  add(node) {
    let slot = this.free.pop();
    if (slot == null) {
      slot = this.nodes.length;
      if (slot >= this.capacity) this.alloc(this.capacity * 2);
      this.nodes.push(null);
    }
    this.nodes[slot] = node;
    node.slot = slot;
    node.scale = 0;
    node.flash = 0;
    node.churn = node.churn ?? 0;
    node.height = node.height ?? 0.4;
    node.lastTouched = node.lastTouched ?? -Infinity;
    node.accent = accentColor(node);
    node.glassy = node.seed > 0.45 ? 1 : 0;
    const a = node.accent;
    this.accent.setXYZ(slot, a.r, a.g, a.b);
    this.accent.needsUpdate = true;
    this.flashT.array[slot] = -1e6;
    this.flashT.needsUpdate = true;
    this.rayT.array[slot] = -1e6;
    this.rayT.needsUpdate = true;
    const dc = districtColor(node.parent);
    this.district.setXYZ(slot, dc.r, dc.g, dc.b);
    this.district.needsUpdate = true;
    this.wake(node);
  }

  /** Put a building back on the per-frame list until it has settled. */
  wake(node) {
    if (node.slot >= 0) this.active.add(node);
  }

  writeInfo(f) {
    const i = f.slot * 4;
    const info = this.info.array;
    info[i] = f.seed;
    info[i + 1] = 0.08 + 0.2 * Math.min(1, f.churn / 10);
    info[i + 2] = Math.max(-1e6, f.lastTouched);
    info[i + 3] = f.dying ? f.scale * f.scale : 1;
    this.infoDirty = true;
  }

  release(node) {
    if (node.slot < 0) return;
    this.mesh.setMatrixAt(node.slot, tmpM.makeScale(0, 0, 0));
    this.matrixDirty = true;
    this.nodes[node.slot] = null;
    this.free.push(node.slot);
    this.active.delete(node);
    node.slot = -1;
  }

  /** A file was worked on. `instant` when replaying silently (seeking). */
  touch(node, op, now, instant = false) {
    node.lastTouched = now;
    if (op === 'modify') node.churn = (node.churn ?? 0) + 1;
    if (op === 'rename' && node.from) node.churn = node.from.churn ?? 0;
    this.wake(node);
    if (instant) {
      if (!node.dying) node.scale = 1;
      return;
    }
    if (node.slot >= 0) {
      this.flashT.array[node.slot] = now;
      this.flashT.needsUpdate = true;
    }
  }

  /** A tripod's beam hit this building: it materialises from the ground up. */
  ray(node, now) {
    if (node.slot < 0) return;
    this.rayT.array[node.slot] = now;
    this.rayT.needsUpdate = true;
  }

  /** Something outside (a re-plan, a seek) moved or changed every building. */
  wakeAll() {
    for (const f of this.nodes) if (f) this.active.add(f);
  }

  pick(instanceId) {
    return this.nodes[instanceId] ?? null;
  }

  clear() {
    this.nodes = [];
    this.free = [];
    this.active.clear();
    this.mesh.count = 0;
  }

  update(dt, now) {
    this.uniforms.uTime.value = now;
    this.mesh.count = this.nodes.length;
    const kScale = 1 - Math.exp(-dt * 3.5);
    const kH = 1 - Math.exp(-dt * 2.5);
    const kPos = 1 - Math.exp(-dt * 3.5);
    for (const f of this.active) {
      if (f.slot < 0) {
        this.active.delete(f);
        continue;
      }
      // held: deleted but not yet visited; awaiting: added, not yet built
      const targetScale = f.dying ? (f.hold ? 1 : 0) : f.awaiting || f.unplaced ? 0 : 1;
      f.scale += (targetScale - f.scale) * kScale;
      if (f.dying && !f.hold && f.scale < 0.02) {
        this.release(f);
        continue;
      }
      // whole floors: a base of two to three, and more with every change
      const floors = 2 + Math.floor(f.seed * 2.5) + Math.floor(Math.log2(1 + f.churn) * 2.2);
      const h = Math.min(40, floors) * FLOOR;
      f.height += (h - f.height) * kH;
      // slide to the plot (after a re-plan, or a rename into another block)
      if (f.target) {
        f.pos.x += (f.target.x - f.pos.x) * kPos;
        f.pos.z += (f.target.z - f.pos.z) * kPos;
      }
      const foot = (f.foot ?? 0.7) * (0.82 + 0.18 * f.seed);
      tmpP.set(f.pos.x, 0, f.pos.z);
      tmpS.set(foot, Math.max(0.001, f.height * f.scale), foot);
      tmpM.compose(tmpP, tmpQ, tmpS);
      this.mesh.setMatrixAt(f.slot, tmpM);
      this.writeInfo(f);
      this.matrixDirty = true;
      // settled: off the per-frame list until something happens to it again
      const moving = f.target && Math.abs(f.target.x - f.pos.x) + Math.abs(f.target.z - f.pos.z) > 2e-3;
      if (!moving && !f.awaiting && !f.hold && Math.abs(targetScale - f.scale) < 1e-3 && Math.abs(h - f.height) < 1e-3) {
        f.scale = targetScale;
        f.height = h;
        this.active.delete(f);
      }
    }
    if (this.matrixDirty) this.mesh.instanceMatrix.needsUpdate = true;
    if (this.infoDirty) this.info.needsUpdate = true;
    this.matrixDirty = this.infoDirty = false;
  }
}
