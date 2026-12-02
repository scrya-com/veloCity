// Light work: a thread of lantern-light from staff to crystal when a file is touched, and embers that rise
// from it (they fall and scatter for a deletion).

import * as THREE from 'three';

const MAX_SPARKS = 4000;
const MAX_BEAMS = 96;
const UP = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3();

const sparkVertex = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
uniform float uScale;
void main() {
  vAlpha = aAlpha;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale;
}`;
const sparkFragment = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  gl_FragColor = vec4(vColor * (1.0 + a), a * a * vAlpha);
}`;

export class Effects {
  constructor(scene) {
    this.scene = scene;
    // sparks
    const g = new THREE.BufferGeometry();
    this.sp = {
      pos: new Float32Array(MAX_SPARKS * 3),
      vel: new Float32Array(MAX_SPARKS * 3),
      col: new Float32Array(MAX_SPARKS * 3),
      size: new Float32Array(MAX_SPARKS),
      alpha: new Float32Array(MAX_SPARKS),
      life: new Float32Array(MAX_SPARKS),
      age: new Float32Array(MAX_SPARKS).fill(1e9),
      grav: new Float32Array(MAX_SPARKS),
    };
    g.setAttribute('position', new THREE.BufferAttribute(this.sp.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.sp.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.sp.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.sp.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.sparkMat = new THREE.ShaderMaterial({
      vertexShader: sparkVertex,
      fragmentShader: sparkFragment,
      uniforms: { uScale: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.sparkMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.nextSpark = 0;

    // beams
    const beamGeo = new THREE.CylinderGeometry(0.012, 0.04, 1, 6, 1, true);
    beamGeo.translate(0, 0.5, 0);
    this.beams = [];
    for (let i = 0; i < MAX_BEAMS; i++) {
      const m = new THREE.Mesh(
        beamGeo,
        new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }),
      );
      m.visible = false;
      m.renderOrder = 4;
      scene.add(m);
      this.beams.push({ mesh: m, age: 0, life: 0, from: new THREE.Vector3(), to: new THREE.Vector3() });
    }
    this.nextBeam = 0;
  }

  setPixelScale(s) {
    this.sparkMat.uniforms.uScale.value = s;
  }

  beam(from, to, color, life = 0.55) {
    const b = this.beams[this.nextBeam];
    this.nextBeam = (this.nextBeam + 1) % MAX_BEAMS;
    b.from.copy(from);
    b.to.copy(to);
    b.age = 0;
    b.life = life;
    b.mesh.material.color.copy(color).lerp(new THREE.Color(0xffd9a0), 0.35);
    b.mesh.visible = true;
  }

  burst(x, y, z, color, count, kind) {
    const s = this.sp;
    for (let k = 0; k < count; k++) {
      const i = this.nextSpark;
      this.nextSpark = (this.nextSpark + 1) % MAX_SPARKS;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random();
      s.pos[i * 3] = x + Math.cos(a) * 0.1;
      s.pos[i * 3 + 1] = y + Math.random() * 0.2;
      s.pos[i * 3 + 2] = z + Math.sin(a) * 0.1;
      const spore = this.spores && kind !== 'delete';
      const out = kind === 'delete' ? 1.6 : spore ? 0.35 : 0.5;
      s.vel[i * 3] = Math.cos(a) * r * out;
      // spores lift slowly off a blooming cap and hang in the air; sparks are brisker
      s.vel[i * 3 + 1] = kind === 'delete' ? 0.6 + Math.random() * 1.2 : spore ? 0.15 + Math.random() * 0.45 : 0.5 + Math.random() * 1.4;
      s.vel[i * 3 + 2] = Math.sin(a) * r * out;
      s.grav[i] = kind === 'delete' ? -3.2 : spore ? 0.03 : 0.15;
      const c = color;
      const warm = Math.random() * 0.35;
      s.col[i * 3] = c.r + warm;
      s.col[i * 3 + 1] = c.g + warm * 0.6;
      s.col[i * 3 + 2] = c.b;
      s.size[i] = spore ? 2 + Math.random() * 3 : 3 + Math.random() * 5;
      s.life[i] = spore ? 1.6 + Math.random() * 2.2 : 0.7 + Math.random() * 1.1;
      if (spore) s.pos[i * 3 + 1] += 0.25;
      s.age[i] = 0;
    }
  }

  /** a few warm sparks falling away under a drifting traveller */
  thrust(x, y, z) {
    const s = this.sp;
    for (let k = 0; k < 2; k++) {
      const i = this.nextSpark;
      this.nextSpark = (this.nextSpark + 1) % MAX_SPARKS;
      s.pos[i * 3] = x + (Math.random() - 0.5) * 0.15;
      s.pos[i * 3 + 1] = y + 0.05;
      s.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.15;
      s.vel[i * 3] = (Math.random() - 0.5) * 0.3;
      s.vel[i * 3 + 1] = -0.4 - Math.random() * 0.6;
      s.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.3;
      s.grav[i] = -0.6;
      s.col[i * 3] = 1.0;
      s.col[i * 3 + 1] = 0.5 + Math.random() * 0.2;
      s.col[i * 3 + 2] = 0.15;
      s.size[i] = 2 + Math.random() * 2.5;
      s.life[i] = 0.8 + Math.random() * 0.9;
      s.age[i] = 0;
    }
  }

  clear() {
    this.sp.age.fill(1e9);
    for (const b of this.beams) b.mesh.visible = false;
  }

  update(dt) {
    const s = this.sp;
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (s.age[i] > s.life[i]) {
        s.alpha[i] = 0;
        continue;
      }
      s.age[i] += dt;
      s.vel[i * 3 + 1] += s.grav[i] * dt;
      s.vel[i * 3] *= 1 - dt * 0.8;
      s.vel[i * 3 + 2] *= 1 - dt * 0.8;
      s.pos[i * 3] += s.vel[i * 3] * dt;
      s.pos[i * 3 + 1] += s.vel[i * 3 + 1] * dt;
      s.pos[i * 3 + 2] += s.vel[i * 3 + 2] * dt;
      const t = s.age[i] / s.life[i];
      s.alpha[i] = Math.min(1, t * 8) * (1 - t);
    }
    const attrs = this.points.geometry.attributes;
    attrs.position.needsUpdate = true;
    attrs.aAlpha.needsUpdate = true;
    attrs.aColor.needsUpdate = true;
    attrs.aSize.needsUpdate = true;

    for (const b of this.beams) {
      if (!b.mesh.visible) continue;
      b.age += dt;
      if (b.age > b.life) {
        b.mesh.visible = false;
        continue;
      }
      const t = b.age / b.life;
      tmpV.subVectors(b.to, b.from);
      const len = tmpV.length();
      b.mesh.position.copy(b.from);
      b.mesh.quaternion.setFromUnitVectors(UP, tmpV.normalize());
      // the thread reaches out quickly, then thins away
      b.mesh.scale.set(1 - t * 0.7, len * Math.min(1, t * 6), 1 - t * 0.7);
      b.mesh.material.opacity = Math.min(1, t * 10) * (1 - t) * 0.9;
    }
  }
}
