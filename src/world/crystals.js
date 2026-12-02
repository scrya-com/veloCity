// Files as crystals: one instanced mesh, per-instance colour and glow. A touch makes a crystal flare; additions
// grow from the snow, deletions crack down and leave meltwater.

import * as THREE from 'three';
import { extColor } from './palette.js';

const BASE_GLOW = 0.3;
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpC = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

function crystalGeometry() {
  // A small cluster: one tall shard and two leaning ones, merged.
  const shard = (h, r, lean, rot) => {
    const g = new THREE.OctahedronGeometry(r, 0);
    g.scale(1, h / r / 2, 1);
    g.translate(0, h / 2 - 0.02, 0);
    g.rotateZ(lean);
    g.rotateY(rot);
    return g;
  };
  const parts = [shard(0.5, 0.13, 0, 0), shard(0.32, 0.09, 0.45, 0.6), shard(0.26, 0.08, -0.5, 2.4)];
  const merged = new THREE.BufferGeometry();
  const pos = [];
  const nrm = [];
  for (const p of parts) {
    const ng = p.index ? p.toNonIndexed() : p;
    ng.computeVertexNormals();
    pos.push(...ng.attributes.position.array);
    nrm.push(...ng.attributes.normal.array);
  }
  merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return merged;
}

export class CrystalField {
  constructor(scene) {
    this.scene = scene;
    this.geometry = crystalGeometry();
    this.material = new THREE.MeshStandardMaterial({ roughness: 0.18, metalness: 0.05, flatShading: true });
    this.material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGlow;')
        .replace(
          '#include <emissivemap_fragment>',
          // the fragment stage sees instance colour as USE_COLOR
          '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance += vColor.rgb * vGlow;\n#endif',
        );
    };
    this.nodes = [];
    this.free = [];
    this.alloc(2048);
  }

  alloc(capacity) {
    const old = this.mesh;
    this.capacity = capacity;
    this.glowAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.glowAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry = this.geometry.clone();
    this.geometry.setAttribute('aGlow', this.glowAttr);
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, tmpC.set(0xffffff));
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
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
    node.glow = BASE_GLOW;
    node.baseColor = node.color ? new THREE.Color(node.color) : extColor(node.ext);
  }

  /** A deleted file keeps its slot until the shrink animation finishes. */
  release(node) {
    if (node.slot < 0) return;
    this.nodes[node.slot] = null;
    this.free.push(node.slot);
    node.slot = -1;
  }

  touch(node, op, now) {
    node.lastTouched = now;
    node.glow = op === 'delete' ? 2.2 : op === 'add' ? 3.4 : 2.8;
    if (op === 'add') node.scale = Math.min(node.scale, 0.15);
    node.pulse = 1;
  }

  pick(instanceId) {
    return this.nodes[instanceId] ?? null;
  }

  clear() {
    this.nodes = [];
    this.free = [];
    this.mesh.count = 0;
  }

  update(dt, now) {
    const n = this.nodes.length;
    this.mesh.count = n;
    const colors = this.mesh.instanceColor;
    const glow = this.glowAttr.array;
    const kGlow = 1 - Math.exp(-dt * 1.6);
    const kScale = 1 - Math.exp(-dt * 5);
    for (let i = 0; i < n; i++) {
      const f = this.nodes[i];
      if (!f) {
        tmpM.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, tmpM);
        glow[i] = 0;
        continue;
      }
      // held: deleted but its traveller has not reached it yet; awaiting: added, still a seed until lit
      const targetScale = f.dying ? (f.hold ? 1 : 0) : f.awaiting ? 0.2 : 1;
      f.scale += (targetScale - f.scale) * kScale;
      // recently touched crystals hold a little light for a while
      f.glow += (BASE_GLOW - f.glow) * kGlow * (f.glow < 0.9 ? 0.25 : 1);
      f.pulse = (f.pulse ?? 0) * Math.exp(-dt * 3);
      if (f.dying && !f.hold && f.scale < 0.02) {
        this.release(f);
        tmpM.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, tmpM);
        glow[i] = 0;
        continue;
      }
      const s = f.scale * (1 + f.pulse * 0.35) * (0.85 + f.seed * 0.35);
      const bob = Math.sin(now * 1.3 + f.seed * 40) * 0.02 * f.scale;
      tmpQ.setFromAxisAngle(UP, f.seed * 6.283 + now * 0.05 * (f.seed - 0.5));
      tmpP.set(f.pos.x, bob, f.pos.z);
      tmpS.set(s, s * (f.dying ? 0.6 + f.scale * 0.4 : 1), s);
      tmpM.compose(tmpP, tmpQ, tmpS);
      this.mesh.setMatrixAt(i, tmpM);
      // diffuse is a darker body colour; emission carries the hue
      tmpC.copy(f.baseColor).multiplyScalar(0.8);
      colors.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
      glow[i] = f.glow;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    colors.needsUpdate = true;
    this.glowAttr.needsUpdate = true;
  }
}
