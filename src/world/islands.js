// Directories as floating rock islands: a faceted mesa whose cliffs taper away into the void, sized to hold the
// directory's crystals, joined to its parent by a narrow stone bridge. Also answers "is there rock under me?"
// so travellers know whether to walk or drift.

import * as THREE from 'three';
import { clusterRadius } from '../sim/tree.js';

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const MAX_BRIDGES = 4096;

const rnd = (seed, i) => {
  const x = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const TOP = new THREE.Color(0x4c4843);
const TOP_2 = new THREE.Color(0x5a554d);
const MOSS = new THREE.Color(0x3f4a2e);
const LIP = new THREE.Color(0x34322f);
const CLIFF = new THREE.Color(0x26272a);
const DEEP = new THREE.Color(0x111316);

export const islandRadius = (d) => clusterRadius(d) + (d.parent ? 0.75 : 1.2);

function islandGeometry(R, seed) {
  const N = Math.max(11, Math.round(9 + R * 5));
  const depth = 2.4 + R * 1.9;
  const outline = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    outline.push({ a, r: R * (0.86 + 0.28 * rnd(seed, i)) });
  }
  const rings = [
    { y: 0, s: 1, j: 0 },
    { y: -0.14, s: 1.04, j: 0.04 },
    { y: -depth * 0.3, s: 0.94, j: 0.18 },
    { y: -depth * 0.62, s: 0.7, j: 0.22 },
    { y: -depth * 0.88, s: 0.36, j: 0.2 },
  ];
  const ringPts = rings.map((ring, k) =>
    outline.map((o, i) => {
      const jit = 1 + (rnd(seed + k * 7.3, i) - 0.5) * ring.j * 2;
      const r = o.r * ring.s * jit;
      const y = ring.y + (k ? (rnd(seed + k * 3.1, i + 50) - 0.5) * depth * 0.07 : 0);
      return new THREE.Vector3(Math.cos(o.a) * r, y, Math.sin(o.a) * r);
    }),
  );
  // a faceted top: an inner ring a little below the rim keeps crystals and decals proud of the surface
  const inner = outline.map((o, i) => {
    const r = o.r * (0.45 + rnd(seed + 9.9, i) * 0.15);
    return new THREE.Vector3(Math.cos(o.a + 0.2) * r, -0.035 * rnd(seed + 4.4, i), Math.sin(o.a + 0.2) * r);
  });
  const centre = new THREE.Vector3(0, -0.01, 0);
  const tip = new THREE.Vector3((rnd(seed, 99) - 0.5) * R * 0.3, -depth, (rnd(seed, 98) - 0.5) * R * 0.3);

  const pos = [];
  const col = [];
  const c = new THREE.Color();
  const tri = (a, b, d, ca, cb = ca, cd = ca) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z);
    col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cd.r, cd.g, cd.b);
  };
  const topShade = (i) => {
    const v = rnd(seed + 2.2, i);
    return c.copy(TOP).lerp(v > 0.85 ? MOSS : TOP_2, v > 0.85 ? 0.7 : v * 0.6).clone();
  };
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const sh = topShade(i);
    tri(centre, inner[j], inner[i], sh);
    const o0 = ringPts[0][i];
    const o1 = ringPts[0][j];
    tri(inner[i], inner[j], o0, sh);
    tri(inner[j], o1, o0, topShade(i + N));
  }
  for (let k = 0; k < rings.length - 1; k++) {
    const t0 = k / (rings.length - 1);
    const t1 = (k + 1) / (rings.length - 1);
    const c0 = (k === 0 ? LIP : CLIFF).clone().lerp(DEEP, t0 * 0.8);
    const c1 = CLIFF.clone().lerp(DEEP, t1 * 0.9);
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const A = ringPts[k][i];
      const B = ringPts[k][j];
      const C = ringPts[k + 1][j];
      const D = ringPts[k + 1][i];
      tri(A, B, D, c0, c0, c1);
      tri(B, C, D, c0, c1, c1);
    }
  }
  const last = ringPts[rings.length - 1];
  for (let i = 0; i < N; i++) tri(tip, last[i], last[(i + 1) % N], DEEP);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function bridgeGeometry() {
  // a unit span along +z: flat walkway with a ragged keel underneath
  const g = new THREE.BoxGeometry(1, 1, 1, 1, 1, 6);
  g.translate(0, -0.5, 0.5);
  const p = g.attributes.position;
  const col = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const z = p.getZ(i);
    if (y < -0.5) {
      // keel: narrower and deeper towards the middle
      const mid = Math.sin(z * Math.PI);
      p.setX(i, p.getX(i) * (0.55 - mid * 0.25));
      p.setY(i, -0.5 - mid * 1.4 - rnd(z * 13, i) * 0.3);
    }
    const t = Math.min(1, -p.getY(i) / 2);
    const cc = LIP.clone().lerp(DEEP, t);
    if (y > -0.01) cc.copy(TOP);
    col.push(cc.r, cc.g, cc.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const ng = g.toNonIndexed();
  ng.computeVertexNormals();
  return ng;
}

export class Islands {
  constructor(scene) {
    this.scene = scene;
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0, flatShading: true });
    this.entries = new Map(); // dir path -> { mesh, R, bucket, dir }
    this.bridges = new THREE.InstancedMesh(bridgeGeometry(), this.material, MAX_BRIDGES);
    this.bridges.frustumCulled = false;
    this.bridges.receiveShadow = true;
    this.bridges.count = 0;
    scene.add(this.bridges);
    this.spans = [];
  }

  clear() {
    for (const e of this.entries.values()) {
      this.scene.remove(e.mesh);
      e.mesh.geometry.dispose();
    }
    this.entries.clear();
    this.spans = [];
    this.bridges.count = 0;
  }

  update(tree) {
    for (const [path, e] of this.entries)
      if (tree.dirs.get(path) !== e.dir) {
        this.scene.remove(e.mesh);
        e.mesh.geometry.dispose();
        this.entries.delete(path);
      }
    for (const d of tree.dirs.values()) {
      const R = islandRadius(d);
      const bucket = Math.ceil(R * 3) / 3; // rebuild only when the island has to grow noticeably
      let e = this.entries.get(d.path);
      if (!e) {
        const mesh = new THREE.Mesh(islandGeometry(bucket, d.seed * 1000), this.material);
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        this.scene.add(mesh);
        e = { mesh, bucket, dir: d, R: bucket };
        this.entries.set(d.path, e);
      } else if (e.bucket !== bucket) {
        e.mesh.geometry.dispose();
        e.mesh.geometry = islandGeometry(bucket, d.seed * 1000);
        e.bucket = e.R = bucket;
      }
      e.mesh.position.set(d.pos.x, 0, d.pos.z);
    }

    let n = 0;
    this.spans.length = 0;
    for (const d of tree.dirs.values()) {
      if (!d.parent || n >= MAX_BRIDGES) continue;
      const a = d.parent.pos;
      const b = d.pos;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      tmpQ.setFromAxisAngle(UP, Math.atan2(dx, dz));
      tmpP.set(a.x, 0, a.z);
      tmpS.set(0.78, 1, len);
      tmpM.compose(tmpP, tmpQ, tmpS);
      this.bridges.setMatrixAt(n++, tmpM);
      this.spans.push({ ax: a.x, az: a.z, dx, dz, len2: len * len });
    }
    this.bridges.count = n;
    this.bridges.instanceMatrix.needsUpdate = true;
  }

  /** Is there rock under this point? */
  onGround(x, z) {
    for (const e of this.entries.values()) {
      const p = e.mesh.position;
      const r = e.R * 0.84;
      if ((x - p.x) ** 2 + (z - p.z) ** 2 < r * r) return true;
    }
    for (const s of this.spans) {
      if (!s.len2) continue;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.len2));
      const px = s.ax + s.dx * t - x;
      const pz = s.az + s.dz * t - z;
      if (px * px + pz * pz < 0.36 * 0.36) return true;
    }
    return false;
  }
}
