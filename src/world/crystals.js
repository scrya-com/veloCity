// Files as living things on the islands. Two looks share one instanced field, per-instance colour and glow:
//   bloom   — clumps of glowing fungus. The caps glow in the file type's colour, a clump grows taller the more
//             often its file changes, a touch makes it bloom (with spores, see effects.js), a delete wilts it, and
//             the stalks sway.
//   classic — the crystal shards of the earlier version.
// Additions grow from the rock, deletions shrink away and leave a dark pool.

import * as THREE from 'three';
import { extColor } from './palette.js';

const BASE_GLOW = 0.3;
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpC = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const SIDE = new THREE.Vector3(1, 0, 0);

/** Merge parts into one non-indexed geometry with per-vertex colour and a 0/1 "glows" mask (aCap). */
function mergeParts(parts) {
  const pos = [];
  const nrm = [];
  const col = [];
  const cap = [];
  for (const { geo, shade, glows } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.computeVertexNormals();
    pos.push(...g.attributes.position.array);
    nrm.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) {
      col.push(shade, shade, shade);
      cap.push(glows);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setAttribute('aCap', new THREE.Float32BufferAttribute(cap, 1));
  return out;
}

function crystalGeometry() {
  // one tall shard and two leaning ones
  const shard = (h, r, lean, rot) => {
    const g = new THREE.OctahedronGeometry(r, 0);
    g.scale(1, h / r / 2, 1);
    g.translate(0, h / 2 - 0.02, 0);
    g.rotateZ(lean);
    g.rotateY(rot);
    return { geo: g, shade: 1, glows: 1 };
  };
  return mergeParts([shard(0.5, 0.13, 0, 0), shard(0.32, 0.09, 0.45, 0.6), shard(0.26, 0.08, -0.5, 2.4)]);
}

function fungusGeometry() {
  // three mushrooms of different heights: pale stalks, glowing caps and gills
  const parts = [];
  const shroom = (h, r, lean, rot) => {
    const place = (g) => g.rotateZ(lean).rotateY(rot);
    const stalk = new THREE.CylinderGeometry(r * 0.2, r * 0.3, h, 7, 3);
    // a slight bow in the stalk
    const p = stalk.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / h + 0.5;
      p.setX(i, p.getX(i) + Math.sin(y * Math.PI) * r * 0.25);
    }
    stalk.translate(0, h / 2, 0);
    const cap = new THREE.SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.scale(1, 0.55, 1);
    cap.translate(r * 0.05, h, 0);
    const gills = new THREE.CircleGeometry(r * 0.96, 12);
    gills.rotateX(Math.PI / 2);
    gills.translate(r * 0.05, h - 0.005, 0);
    parts.push(
      { geo: place(stalk), shade: 0.5, glows: 0.08 },
      { geo: place(cap), shade: 1, glows: 0.75 },
      { geo: place(gills), shade: 1, glows: 1.25 },
    );
  };
  shroom(0.46, 0.13, 0.05, 0);
  shroom(0.3, 0.095, 0.32, 1.9);
  shroom(0.2, 0.075, -0.4, 4.1);
  return mergeParts(parts);
}

const STYLES = {
  bloom: { geometry: fungusGeometry, flatShading: false, roughness: 0.55, sway: 1 },
  classic: { geometry: crystalGeometry, flatShading: true, roughness: 0.18, sway: 0 },
};

export class CrystalField {
  constructor(scene, style = 'bloom') {
    this.scene = scene;
    this.uniforms = { uTime: { value: 0 }, uSway: { value: 1 } };
    this.material = new THREE.MeshStandardMaterial({ roughness: 0.18, metalness: 0.05, vertexColors: true });
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aGlow;\nattribute float aCap;\nvarying float vGlow;\nuniform float uTime;\nuniform float uSway;',
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vGlow = aGlow * aCap;
#ifdef USE_INSTANCING
// stalks sway; each clump has its own phase from where it stands
float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
transformed.x += sin(uTime * 1.2 + ph) * 0.05 * uSway * transformed.y * transformed.y * 4.0;
transformed.z += cos(uTime * 0.9 + ph) * 0.035 * uSway * transformed.y * transformed.y * 4.0;
#endif`,
        );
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
    this.capacity = 2048;
    this.setStyle(style);
  }

  setStyle(style) {
    const st = STYLES[style] ?? STYLES.bloom;
    this.style = STYLES[style] ? style : 'bloom';
    this.geometry = st.geometry();
    this.material.flatShading = st.flatShading;
    this.material.roughness = st.roughness;
    this.material.needsUpdate = true;
    this.uniforms.uSway.value = st.sway;
    this.alloc(this.capacity);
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
    if (op === 'modify') node.churn = (node.churn ?? 0) + 1;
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
    this.uniforms.uTime.value = now;
    const bloom = this.style === 'bloom';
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
      tmpP.set(f.pos.x, bloom ? 0 : Math.sin(now * 1.3 + f.seed * 40) * 0.02 * f.scale, f.pos.z);
      if (bloom) {
        // taller the more the file has been worked on; a deleted clump keels over as it shrinks
        const grow = 0.8 + Math.min(1.1, Math.log2(1 + (f.churn ?? 0)) * 0.26);
        tmpQ.setFromAxisAngle(UP, f.seed * 6.283);
        if (f.dying) tmpQ.multiply(tmpQ2.setFromAxisAngle(SIDE, (1 - f.scale) * 1.3));
        tmpS.set(s, s * grow * (1 + f.pulse * 0.25), s);
      } else {
        tmpQ.setFromAxisAngle(UP, f.seed * 6.283 + now * 0.05 * (f.seed - 0.5));
        tmpS.set(s, s * (f.dying ? 0.6 + f.scale * 0.4 : 1), s);
      }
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
