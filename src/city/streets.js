// Ground, plazas (one per directory lot), lane markings and street lamps. Rebuilt only when the street plan
// itself changes; lamps and markings are merged into a few draw calls.

import * as THREE from 'three';

const LAMP = new THREE.Color(0xffb46a);

/** The top-level folder a directory belongs to (null for files at the root). */
export function district(d) {
  while (d?.parent?.parent) d = d.parent;
  return d?.parent ? d : null;
}

// Territory colours: each top-level folder gets the next hue round the wheel by the golden angle, in the order
// folders first appear, so neighbours rarely match and a folder keeps its colour for the whole history.
const HUES = new Map();
const hash = (str) => {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967296;
};

/** A territory colour per top-level folder (with a slight shade per sub-folder), for the zoomed-out map. */
export function districtColor(d) {
  const top = district(d);
  if (!top) return new THREE.Color(0.5, 0.52, 0.55);
  let hue = HUES.get(top.name);
  if (hue == null) HUES.set(top.name, (hue = (0.58 + HUES.size * 0.381966) % 1));
  let sub = d;
  while (sub?.parent && sub.parent !== top) sub = sub.parent;
  const v = sub && sub !== top ? hash(sub.name) - 0.5 : 0;
  return new THREE.Color().setHSL((hue + v * 0.05 + 1) % 1, 0.55 + v * 0.2, 0.5 + v * 0.14);
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Streets {
  constructor(scene) {
    this.scene = scene;
    this.uniforms = { uNight: { value: 1 }, uCity: { value: new THREE.Vector2(10, 10) } };
    this.groundNight = new THREE.Color(0x1c1f23);
    this.groundDay = new THREE.Color(0x55585d);
    this.plazaNight = new THREE.Color(0x5b5f66);
    this.plazaDay = new THREE.Color(0x9da1a7);
    // albedo in blackout: unlit it is black anyway, so make it pale enough to catch the light
    this.groundLit = new THREE.Color(0x45494f);
    this.plazaLit = new THREE.Color(0x777b82);
    const ground = new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.55, metalness: 0 });
    ground.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vGW;
uniform vec2 uCity;
float gHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + 1.), f.x), f.y); }`,
        )
        .replace(
          '#include <map_fragment>',
          `// asphalt: fine aggregate and patched, darker tar
float agg = gNoise(vGW.xz * 40.) * .6 + gNoise(vGW.xz * 9.) * .4;
vec2 out2 = max(abs(vGW.xz) - uCity * .5, 0.);
float inCity = 1. - smoothstep(0., 2., length(out2));
float tar = smoothstep(.55, .7, gNoise(vGW.xz * .35)) * inCity;
diffuseColor.rgb *= .8 + .35 * mix(.5, agg, inCity) - .18 * tar;
// beyond the city the ground falls away into darkness
diffuseColor.rgb *= 1. - .6 * smoothstep(0., 18., length(out2));`,
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.35, .8, agg);');
    };
    this.groundMat = ground;
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), ground);
    this.ground.receiveShadow = true;
    scene.add(this.ground);

    // pavement per block; on the zoomed-out map it takes its district's colour, like territory on a map
    this.plazaMat = new THREE.MeshStandardMaterial({ color: 0x5b5f66, roughness: 0.85 });
    this.uniforms.uMap = { value: 0 };
    this.plazaMat.onBeforeCompile = (shader) => {
      shader.uniforms.uMap = this.uniforms.uMap;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uMap;')
        .replace('#include <color_fragment>', '#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )\ndiffuseColor.rgb = mix(diffuseColor.rgb, vColor * (.55 + .45 * length(diffuseColor.rgb)), uMap * .75);\n#endif');
    };
    this.plazas = null;
    this.markMat = new THREE.MeshBasicMaterial({ color: 0x8a8577, transparent: true, opacity: 0.55, depthWrite: false });
    this.marks = null;
    this.lampMat = new THREE.MeshBasicMaterial({ color: LAMP.clone().multiplyScalar(3) });
    this.lamps = null;
    this.poolMat = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: LAMP,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.pools = null;
    this.signature = '';
  }

  /** 0 normally, 1 in blackout: street lamps off, and pale road surfaces so headlamps and searchlights show. */
  setDark(d) {
    this.dark = d;
    if (this.lamps) this.lamps.visible = this.pools.visible = d < 0.95 && (this.uniforms.uMap.value < 0.9);
    this.lampMat.color.multiplyScalar(1 - d);
    this.poolMat.opacity *= 1 - d;
    this.groundMat.color.lerp(this.groundLit, d * 0.8);
    this.plazaMat.color.lerp(this.plazaLit, d * 0.8);
    this.markMat.opacity = 0.55 * (1 - 0.85 * d);
  }

  /** 0 on the street, 1 on the zoomed-out map. */
  setMap(m) {
    this.uniforms.uMap.value = m;
    if (this.marks) this.marks.visible = m < 0.5;
    if (this.lamps) this.lamps.visible = this.pools.visible = m < 0.9 && (this.dark ?? 0) < 0.95;
  }

  setNight(n) {
    this.uniforms.uNight.value = n;
    this.lampMat.color.copy(LAMP).multiplyScalar(0.3 + 1.6 * n);
    this.poolMat.opacity = 0.03 + 0.14 * n;
    this.groundMat.color.copy(this.groundDay).lerp(this.groundNight, n);
    this.plazaMat.color.copy(this.plazaDay).lerp(this.plazaNight, n);
  }

  drop(name) {
    const m = this[name];
    if (!m) return;
    this.scene.remove(m);
    m.geometry.dispose();
    this[name] = null;
  }

  rebuild(plan) {
    if (plan.signature === this.signature && this.plazas) {
      this.updatePlazas(plan);
      return;
    }
    this.signature = plan.signature;
    this.uniforms.uCity.value.set(plan.W + 6, plan.H + 6);
    this.updatePlazas(plan);

    // lane markings: dashed centre lines on streets and avenues, not alleys
    const marks = [];
    const lamps = [];
    for (const s of plan.segs) {
      if (s.w < 0.75) continue;
      const lo = Math.min(s.a0, s.a1);
      const hi = Math.max(s.a0, s.a1);
      // one dash: a flat quad (two triangles) written straight into the buffer
      for (let a = lo + 0.5; a < hi - 0.5; a += 0.75) {
        const hx = s.vertical ? 0.0175 : 0.18;
        const hz = s.vertical ? 0.18 : 0.0175;
        const x = s.vertical ? s.c : a;
        const z = s.vertical ? a : s.c;
        marks.push(x - hx, z + hz, x + hx, z + hz, x + hx, z - hz, x - hx, z + hz, x + hx, z - hz, x - hx, z - hz);
      }
      // lamps on both kerbs, staggered
      const step = 2.6;
      for (let a = lo + 0.8, k = 0; a < hi - 0.4; a += step / 2, k++) {
        const off = (k % 2 ? 1 : -1) * (s.w / 2 - 0.08);
        lamps.push(s.vertical ? [s.c + off, a] : [a, s.c + off]);
      }
    }
    this.drop('marks');
    if (marks.length) {
      const pos = new Float32Array((marks.length / 2) * 3);
      for (let i = 0, j = 0; i < marks.length; i += 2, j += 3) {
        pos[j] = marks[i];
        pos[j + 1] = 0.012;
        pos[j + 2] = marks[i + 1];
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.marks = new THREE.Mesh(g, this.markMat);
      this.marks.renderOrder = 1;
      this.marks.frustumCulled = false;
      this.marks.visible = this.uniforms.uMap.value < 0.5;
      this.scene.add(this.marks);
    }

    this.drop('lamps');
    this.drop('pools');
    if (lamps.length) {
      const head = new THREE.SphereGeometry(0.045, 6, 4);
      this.lamps = new THREE.InstancedMesh(head, this.lampMat, lamps.length);
      const pool = new THREE.PlaneGeometry(1.0, 1.0).rotateX(-Math.PI / 2);
      this.pools = new THREE.InstancedMesh(pool, this.poolMat, lamps.length);
      const m = new THREE.Matrix4();
      lamps.forEach(([x, z], i) => {
        this.lamps.setMatrixAt(i, m.makeTranslation(x, 0.42, z));
        this.pools.setMatrixAt(i, m.makeTranslation(x, 0.02, z));
      });
      this.pools.renderOrder = 2;
      this.scene.add(this.lamps, this.pools);
    }
  }

  updatePlazas(plan) {
    const lots = plan.lots;
    if (!this.plazas || this.plazas.instanceMatrix.count < lots.length) {
      this.drop('plazas');
      const g = new THREE.BoxGeometry(1, 0.06, 1);
      g.translate(0, 0.03, 0);
      this.plazas = new THREE.InstancedMesh(g, this.plazaMat, Math.max(64, lots.length * 2));
      this.plazas.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.plazas.count * 3), 3);
      this.plazas.receiveShadow = true;
      this.scene.add(this.plazas);
    }
    const m = new THREE.Matrix4();
    lots.forEach((l, i) => {
      // a pavement around the lot, a little into the street
      const w = Math.max(0.05, l.x1 - l.x0 + 0.24);
      const h = Math.max(0.05, l.z1 - l.z0 + 0.24);
      m.makeScale(w, 1, h).setPosition((l.x0 + l.x1) / 2, 0, (l.z0 + l.z1) / 2);
      this.plazas.setMatrixAt(i, m);
      this.plazas.setColorAt(i, districtColor(l.dir));
    });
    this.plazas.instanceColor.needsUpdate = true;
    this.plazas.count = lots.length;
    this.plazas.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.signature = '';
    for (const k of ['marks', 'lamps', 'pools', 'plazas']) this.drop(k);
  }
}
