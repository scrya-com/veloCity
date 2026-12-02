// The void: a dim nebula backdrop with faint stars, asteroids drifting far below, fog banks pooling between the
// cliffs, and embers that hang in the air around every lantern.

import * as THREE from 'three';
import { FOG_COLOR } from './palette.js';

function backdropTexture() {
  const w = 1024;
  const h = 1024;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = `#${FOG_COLOR.getHexString()}`;
  g.fillRect(0, 0, w, h);
  // nebula: broad, very low-contrast washes of teal and a little violet
  const wash = (x, y, r, rgba) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, rgba);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  };
  for (let i = 0; i < 9; i++) wash(Math.random() * w, Math.random() * h, 200 + Math.random() * 380, `rgba(60, 92, 98, ${0.05 + Math.random() * 0.07})`);
  for (let i = 0; i < 4; i++) wash(Math.random() * w, Math.random() * h, 160 + Math.random() * 300, `rgba(78, 64, 104, ${0.04 + Math.random() * 0.05})`);
  // stars, mostly faint, a few with a soft halo
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const a = Math.random() ** 3 * 0.55 + 0.04;
    g.fillStyle = `rgba(${200 + Math.random() * 55}, ${210 + Math.random() * 45}, 255, ${a})`;
    g.fillRect(x, y, Math.random() < 0.08 ? 2 : 1, 1);
  }
  for (let i = 0; i < 14; i++) wash(Math.random() * w, Math.random() * h, 6 + Math.random() * 8, 'rgba(220, 230, 255, 0.25)');
  // darken towards the edges
  const v = g.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, h * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function cloudTexture() {
  const size = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  for (let k = 0; k < 16; k++) {
    const x = size * (0.2 + Math.random() * 0.6);
    const y = size * (0.3 + Math.random() * 0.4);
    const r = size * (0.12 + Math.random() * 0.24);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.3)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function asteroidGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  // displacement is a function of position, so shared corners move together and the shell stays closed
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const f = 1 + 0.22 * Math.sin(x * 3.1 + seed) * Math.sin(y * 2.7 + seed * 2) * Math.sin(z * 3.7 - seed) + 0.12 * Math.sin((x + y + z) * 5 + seed);
    p.setXYZ(i, x * f, y * f * 0.72, z * f * 0.9);
  }
  g.computeVertexNormals();
  return g;
}

const emberVertex = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
varying float vAlpha;
uniform float uScale;
#include <fog_pars_vertex>
void main() {
  vAlpha = aAlpha;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = aSize * uScale;
  #include <fog_vertex>
}`;
const emberFragment = /* glsl */ `
varying float vAlpha;
#include <fog_pars_fragment>
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  gl_FragColor = vec4(vec3(1.0, 0.55, 0.22) * (1.2 + a), a * vAlpha);
}`;

const EMBERS = 900;

export class Atmosphere {
  constructor(scene) {
    scene.background = backdropTexture();

    // Fog banks at two levels: thick ones down among the cliffs, thin veils at walking height.
    const tex = cloudTexture();
    this.banks = [];
    for (let i = 0; i < 54; i++) {
      const low = i < 36;
      const m = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: tex,
          color: new THREE.Color(low ? 0x51636a : 0x6a7a80),
          transparent: true,
          depthWrite: false,
          opacity: 0,
          fog: true,
        }),
      );
      m.renderOrder = 6;
      this.banks.push({
        sprite: m, low,
        vx: 0.12 + Math.random() * 0.3, vz: (Math.random() - 0.5) * 0.12,
        base: low ? 0.16 + Math.random() * 0.16 : 0.03 + Math.random() * 0.05,
        h: low ? -2 - Math.random() * 9 : 0.6 + Math.random() * 2.2,
      });
      scene.add(m);
    }

    // Asteroids: most far below in the haze, a few small ones adrift at island height.
    const geos = [0, 1, 2, 3, 4, 5].map((s) => asteroidGeometry(s * 1.7 + 0.3));
    const mat = new THREE.MeshStandardMaterial({ color: 0x2c2d30, roughness: 0.95, flatShading: true });
    this.rocks = [];
    for (let i = 0; i < 64; i++) {
      const near = i < 7;
      const mesh = new THREE.Mesh(geos[i % geos.length], mat);
      mesh.castShadow = near;
      mesh.receiveShadow = near;
      scene.add(mesh);
      this.rocks.push({
        mesh, near,
        size: near ? 0.25 + Math.random() * 0.55 : 1.5 + Math.random() * 7,
        y: near ? 2.5 + Math.random() * 4 : -9 - Math.random() * 40,
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.15),
        drift: new THREE.Vector3((Math.random() - 0.5) * 0.2, 0, (Math.random() - 0.5) * 0.2),
        phase: Math.random() * 10,
      });
    }

    // Embers
    const g = new THREE.BufferGeometry();
    this.em = {
      pos: new Float32Array(EMBERS * 3),
      vel: new Float32Array(EMBERS * 3),
      alpha: new Float32Array(EMBERS),
      size: new Float32Array(EMBERS),
      age: new Float32Array(EMBERS).fill(1e9),
      life: new Float32Array(EMBERS).fill(1),
      seed: new Float32Array(EMBERS).map(() => Math.random() * 100),
    };
    g.setAttribute('position', new THREE.BufferAttribute(this.em.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.em.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.em.size, 1));
    this.emberMat = new THREE.ShaderMaterial({
      vertexShader: emberVertex,
      fragmentShader: emberFragment,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 1 } }]),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: true,
    });
    this.embers = new THREE.Points(g, this.emberMat);
    this.embers.frustumCulled = false;
    this.embers.renderOrder = 7;
    scene.add(this.embers);
    this.nextEmber = 0;
    this.spawnAcc = 0;
    this.time = 0;
  }

  setPixelScale(s) {
    this.emberMat.uniforms.uScale.value = s;
  }

  clear() {
    this.em.age.fill(1e9);
  }

  /** emitters: [{ p: Vector3, k: 0..1 }] — lantern light anchors and how bright they are. */
  update(dt, center, span, emitters) {
    this.time += dt;
    const R = span * 0.9 + 10;
    for (const b of this.banks) {
      const s = b.sprite;
      if (!b.placed || Math.abs(s.position.x - center.x) > R || Math.abs(s.position.z - center.z) > R) {
        s.position.set(center.x + (Math.random() * 2 - 1) * R, b.h, center.z + (Math.random() * 2 - 1) * R);
        const sc = (b.low ? 14 + Math.random() * 22 : 7 + Math.random() * 12) * Math.max(1, span / 30);
        s.scale.set(sc, sc * 0.42, 1);
        b.fade = 0;
        b.placed = true;
      }
      s.position.x += b.vx * dt;
      s.position.z += b.vz * dt;
      b.fade = Math.min(1, b.fade + dt * 0.2);
      s.material.opacity = b.base * b.fade;
    }

    const RR = R * 1.4;
    for (const r of this.rocks) {
      const m = r.mesh;
      if (!r.placed || Math.abs(m.position.x - center.x) > RR || Math.abs(m.position.z - center.z) > RR) {
        m.position.set(center.x + (Math.random() * 2 - 1) * RR, r.y, center.z + (Math.random() * 2 - 1) * RR);
        m.scale.setScalar(r.size);
        m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        r.placed = true;
      }
      m.position.addScaledVector(r.drift, dt);
      m.position.y = r.y + Math.sin(this.time * 0.3 + r.phase) * (r.near ? 0.25 : 0.8);
      m.rotation.x += r.spin.x * dt;
      m.rotation.y += r.spin.y * dt;
      m.rotation.z += r.spin.z * dt;
    }

    // embers drift up and wander around whichever lanterns are burning
    const e = this.em;
    const total = emitters.reduce((s, x) => s + x.k, 0);
    this.spawnAcc += dt * Math.min(220, total * 34);
    while (this.spawnAcc >= 1 && emitters.length) {
      this.spawnAcc -= 1;
      let pick = Math.random() * total;
      let src = emitters[0];
      for (const x of emitters) {
        pick -= x.k;
        if (pick <= 0) {
          src = x;
          break;
        }
      }
      const i = this.nextEmber;
      this.nextEmber = (this.nextEmber + 1) % EMBERS;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 3.6;
      e.pos[i * 3] = src.p.x + Math.cos(a) * r;
      e.pos[i * 3 + 1] = -0.4 + Math.random() * 2.6;
      e.pos[i * 3 + 2] = src.p.z + Math.sin(a) * r;
      e.vel[i * 3] = (Math.random() - 0.5) * 0.12;
      e.vel[i * 3 + 1] = 0.02 + Math.random() * 0.08;
      e.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.12;
      e.size[i] = 1.2 + Math.random() * 2.2;
      e.life[i] = 2.5 + Math.random() * 4.5;
      e.age[i] = 0;
    }
    this.spawnAcc = Math.min(this.spawnAcc, 5);
    for (let i = 0; i < EMBERS; i++) {
      if (e.age[i] > e.life[i]) {
        e.alpha[i] = 0;
        continue;
      }
      e.age[i] += dt;
      const s = e.seed[i];
      e.pos[i * 3] += (e.vel[i * 3] + Math.sin(this.time * 0.9 + s) * 0.05) * dt;
      e.pos[i * 3 + 1] += e.vel[i * 3 + 1] * dt;
      e.pos[i * 3 + 2] += (e.vel[i * 3 + 2] + Math.cos(this.time * 0.7 + s) * 0.05) * dt;
      const t = e.age[i] / e.life[i];
      const flick = 0.65 + 0.35 * Math.sin(this.time * (6 + (s % 5)) + s);
      e.alpha[i] = Math.min(1, t * 5) * (1 - t) * flick * 0.9;
    }
    this.embers.geometry.attributes.position.needsUpdate = true;
    this.embers.geometry.attributes.aAlpha.needsUpdate = true;
    this.embers.geometry.attributes.aSize.needsUpdate = true;
  }
}
