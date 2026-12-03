// AI help as a tripod: a three-legged walking machine, after the fighting machines of H. G. Wells's novel
// The War of the Worlds (1898) — a hooded body high on three jointed legs, with hanging tentacles. It ignores the
// streets and strides over the rooftops, and instead of a heat-ray it fires a beam that *materialises* the work:
// the building it hits is swept by a band of light as it is built or rebuilt.
//
// Same fields as a Car (actor, color, pos, presence, lastActive, queue, job, ...), so the world and HUD treat it
// like any other traveller.

import * as THREE from 'three';
import { aiFamily, AI_GITHUB, githubAvatarUrl } from '../protocol/ai.js';

export { aiFamily };

const HOOD_Y = 3.4; // height of the hood above the ground
const LEG = 1.95; // length of each leg segment
const FOOT_R = 1.5; // where the feet rest, from the centre
const STRIDE = 1.1; // a foot steps when it is this far from where it should be
const STEP_TIME = 0.22;
const FIRE_RANGE = 3.2;
const SIZE = 2.1; // overall scale: the hood is about seven units up, twice a busy tower

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

// shared geometry and metal
const HOOD = new THREE.SphereGeometry(0.62, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1);
const BELLY = new THREE.SphereGeometry(0.62, 28, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.22, 1);
const RIM = new THREE.TorusGeometry(0.62, 0.035, 6, 40).rotateX(Math.PI / 2);
const LIMB = new THREE.CylinderGeometry(0.045, 0.06, 1, 7).translate(0, 0.5, 0);
const JOINT = new THREE.SphereGeometry(0.075, 10, 6);
const CABLE = new THREE.CylinderGeometry(0.012, 0.02, 1, 5).translate(0, -0.5, 0);
const EYE = new THREE.SphereGeometry(0.11, 14, 8);
// polished metal that still reads against a night city: a little light of its own
const METAL = new THREE.MeshStandardMaterial({ color: 0xa9b2ba, metalness: 0.75, roughness: 0.28, emissive: 0x2a3036 });
const DARK = new THREE.MeshStandardMaterial({ color: 0x3a4046, metalness: 0.7, roughness: 0.4, emissive: 0x101316 });
const SHARED = new Set([HOOD, BELLY, RIM, LIMB, JOINT, CABLE, EYE, METAL, DARK]);
const isShared = (x) => SHARED.has(x) || x === CAP;

const beamVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const beamFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uFire;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  // bright core, soft edges; bands of light run down the beam to the target
  float core = pow(abs(dot(vN, vV)), 1.6);
  float bands = .55 + .45 * sin(vUv.y * 46. - uTime * 34.);
  float ends = smoothstep(0., .06, vUv.y) * smoothstep(1., .9, vUv.y);
  float a = core * (.5 + .5 * bands) * ends * uFire;
  gl_FragColor = vec4(mix(uColor, vec3(1.), core * .6) * (1.2 + bands), a);
}`;

function ringTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 6, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,0)');
  r.addColorStop(0.55, 'rgba(255,255,255,0.9)');
  r.addColorStop(0.7, 'rgba(255,255,255,0.25)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let RING_TEX = null;

// The badge on the hood: a cap of the dome (so it hugs the curve), with flat top-down texture coordinates.
const CAP_THETA = 0.62;
const CAP = (() => {
  const g = new THREE.SphereGeometry(0.626, 32, 6, 0, Math.PI * 2, 0, CAP_THETA).scale(1, 0.55, 1);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  const R = 0.626 * Math.sin(CAP_THETA);
  for (let i = 0; i < pos.count; i++) uv.setXY(i, 0.5 + pos.getX(i) / (2 * R), 0.5 - pos.getZ(i) / (2 * R));
  return g;
})();

/** Anyone else: their initial on their colour. */
function drawMonogram(g, n, name, color) {
  g.fillStyle = `#${color.clone().multiplyScalar(0.55).getHexString()}`;
  g.fillRect(0, 0, n, n);
  g.fillStyle = '#f2f4f7';
  g.font = `700 ${Math.round(n * 0.52)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText((name || '?').trim()[0].toUpperCase(), n / 2, n / 2 + n * 0.03);
}

/** A round badge: the assistant's GitHub avatar (from the data, else its known account), with a monogram until
 *  (or unless) that loads. */
const BADGES = new Map();
function badgeTexture(family, name, color, avatar) {
  const url = avatar || (AI_GITHUB[family] ? githubAvatarUrl(AI_GITHUB[family]) : null);
  const key = url || `${family}:${name}`;
  if (BADGES.has(key)) return BADGES.get(key);
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  const paint = (draw) => {
    g.save();
    g.clearRect(0, 0, n, n);
    // round, with a thin dark bezel
    g.fillStyle = '#1b1e22';
    g.beginPath();
    g.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(n / 2, n / 2, n / 2 - n * 0.035, 0, Math.PI * 2);
    g.clip();
    draw();
    g.restore();
    tex.needsUpdate = true;
  };
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  paint(() => drawMonogram(g, n, name, color));
  if (url) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => paint(() => g.drawImage(img, 0, 0, n, n));
    img.src = url;
  }
  BADGES.set(key, tex);
  return tex;
}

export class Tripod {
  constructor(actor, color, scene) {
    this.kind = 'tripod';
    this.actor = actor;
    // the materialising light: the assistant's colour, pushed toward a cold white-cyan
    this.color = color.clone().lerp(new THREE.Color(0.55, 0.95, 1), 0.45);
    this.scene = scene;
    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.presence = 0;
    this.lastActive = 0;
    this.changes = 0;
    this.queue = [];
    this.job = null;
    this.gone = false;
    this.labelY = HOOD_Y + 0.9;
    this.t = Math.random() * 10;

    const g = (this.group = new THREE.Group());
    this.body = new THREE.Group();
    const hood = new THREE.Mesh(HOOD, METAL);
    const belly = new THREE.Mesh(BELLY, DARK);
    // a band of the machine's light round the hood, and lamps at the knees
    this.glowMat = new THREE.MeshBasicMaterial({ color: this.color.clone().multiplyScalar(1.6) });
    const rim = new THREE.Mesh(RIM, this.glowMat);
    this.eyeMat = new THREE.MeshBasicMaterial({ color: this.color.clone().multiplyScalar(2.2) });
    this.eye = new THREE.Mesh(EYE, this.eyeMat);
    this.eye.position.set(0, -0.08, 0.56);
    hood.castShadow = belly.castShadow = true;
    // the assistant's badge on the crown of the hood, lit a little from within so it reads at night
    const badge = badgeTexture(aiFamily(actor) ?? 'ai', actor.name, color, actor.avatar);
    this.badgeMat = new THREE.MeshStandardMaterial({
      map: badge,
      emissiveMap: badge,
      emissive: 0xffffff,
      emissiveIntensity: 0.35,
      transparent: true,
      roughness: 0.4,
      metalness: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const cap = new THREE.Mesh(CAP, this.badgeMat);
    this.body.add(hood, belly, rim, this.eye, cap);
    // tentacles hanging from the underside
    this.cables = [];
    for (let i = 0; i < 5; i++) {
      const c = new THREE.Mesh(CABLE, DARK);
      const a = (i / 5) * Math.PI * 2 + 0.4;
      c.position.set(Math.cos(a) * 0.32, -0.1, Math.sin(a) * 0.32);
      c.scale.y = 0.9 + (i % 3) * 0.35;
      c.userData.phase = i * 1.7;
      this.body.add(c);
      this.cables.push(c);
    }
    g.add(this.body);

    // legs: hip -> knee -> foot, each segment a stretched cylinder
    this.legs = [];
    for (let i = 0; i < 3; i++) {
      const upper = new THREE.Mesh(LIMB, METAL);
      const lower = new THREE.Mesh(LIMB, METAL);
      const knee = new THREE.Mesh(JOINT, this.glowMat);
      upper.castShadow = lower.castShadow = true;
      g.add(upper, lower, knee);
      this.legs.push({ upper, lower, knee, angle: (i / 3) * Math.PI * 2, foot: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), stepT: -1 });
    }
    scene.add(g);

    // the beam and the ring where it lands
    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: beamVertex,
      fragmentShader: beamFragment,
      uniforms: { uColor: { value: this.color.clone() }, uTime: { value: 0 }, uFire: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.05, 1, 16, 1, true).translate(0, 0.5, 0), this.beamMat);
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    this.beam.renderOrder = 4;
    RING_TEX ??= ringTexture();
    this.ringMat = new THREE.MeshBasicMaterial({ map: RING_TEX, color: this.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.ringMat);
    this.ring.renderOrder = 4;
    scene.add(this.beam, this.ring);
    this.fire = 0;

    // the searchlight (the world lends it a real SpotLight in blackout): where it points, and a faint cone
    this.eyeWorld = new THREE.Vector3();
    this.search = new THREE.Vector3();
    this.searchGoal = new THREE.Vector3();
    this.darkness = 0;
    this.coneMat = new THREE.ShaderMaterial({
      vertexShader: beamVertex,
      fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uFire;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  // brightest near the eye, soft at the rim of the cone
  float edge = pow(abs(dot(vN, vV)), 1.5);
  float along = (1. - vUv.y) * smoothstep(0., .05, vUv.y);
  gl_FragColor = vec4(uColor, edge * along * uFire * .16);
}`,
      uniforms: { uColor: { value: this.color.clone().lerp(new THREE.Color(1, 1, 1), 0.6) }, uTime: { value: 0 }, uFire: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    // apex at the eye (y = 0), opening toward y = 1
    this.cone = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.02, 1, 24, 1, true).translate(0, 0.5, 0), this.coneMat);
    this.cone.frustumCulled = false;
    this.cone.renderOrder = 4;
    this.cone.visible = false;
    scene.add(this.cone);
  }

  get lightAnchor() {
    return this.pos;
  }

  get scale() {
    // it stands well above the rooftops; on the map it grows a little more so it can still be picked out
    return Math.max(0.001, this.presence) * SIZE * Math.min(2.2, this.mapScale ?? 1);
  }

  enqueue(job) {
    this.queue.push(job);
  }

  /** Stand somewhere (it needs no street). */
  placeAt(x, z) {
    this.pos.set(x, 0, z);
    for (const l of this.legs) {
      this.restSpot(l, tmpA);
      l.foot.copy(tmpA);
      l.stepT = -1;
    }
  }

  restSpot(l, out, lead = 0) {
    const a = l.angle + this.heading;
    const s = this.scale;
    return out.set(this.pos.x + Math.sin(a) * FOOT_R * s + Math.sin(this.heading) * lead, 0, this.pos.z + Math.cos(a) * FOOT_R * s + Math.cos(this.heading) * lead);
  }

  /** ctx: { dt, now, rush, onArrive(traveller, job) } */
  update(ctx) {
    const { dt, now } = ctx;
    this.t += dt;
    const idleFor = now - this.lastActive;
    if (this.job || this.queue.length) this.sendHome = false;
    this.leaving = (idleFor > 16 || this.sendHome) && !this.job && !this.queue.length;
    this.presence += ((this.leaving ? 0 : 1) - this.presence) * (1 - Math.exp(-dt * (this.leaving ? 1.2 : 2.5)));
    if (this.leaving && this.presence < 0.02) this.gone = true;
    const S = this.scale;

    if (!this.job && this.queue.length) {
      this.job = this.queue.shift();
      this.firing = false;
      this.fireT = 0;
      this.hit = false;
    }
    let speed = 0;
    if (this.job) {
      const n = this.job.node;
      const tx = n.target?.x ?? n.pos.x;
      const tz = n.target?.z ?? n.pos.z;
      const dx = tx - this.pos.x;
      const dz = tz - this.pos.z;
      const d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz);
      let dh = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
      this.heading += dh * Math.min(1, dt * 5);
      const waiting = n.unplaced && this.job.op !== 'delete';
      if (!this.firing && !waiting) {
        if (d > FIRE_RANGE * S) {
          speed = 3.4 * S * (1 + Math.min(this.queue.length, 6) * 0.3) * ctx.rush;
          if (d > 25) speed *= Math.min(4, d / 25);
          const step = Math.min(speed * dt, d - FIRE_RANGE * S * 0.9);
          this.pos.x += (dx / d) * step;
          this.pos.z += (dz / d) * step;
        } else if (Math.abs(dh) < 0.35) {
          this.firing = true;
          this.fireT = 0;
        }
      }
      if (this.firing) {
        this.fireT += dt * ctx.rush * (1 + Math.min(this.queue.length, 8) * 0.25);
        if (!this.hit && this.fireT > 0.18) {
          this.hit = true;
          ctx.onArrive(this, this.job);
        }
        if (this.fireT > 0.55) {
          this.job = null;
          this.firing = false;
        }
      }
      this.aim = { x: tx, z: tz, h: Math.max(0.3, (n.height ?? 0.6) * (n.scale ?? 1)) };
    }
    this.fire += ((this.firing ? 1 : 0) - this.fire) * (1 - Math.exp(-dt * (this.firing ? 18 : 6)));

    // the searchlight: on the target while working, otherwise sweeping the streets ahead
    const S0 = this.scale;
    if (this.job && this.aim) this.searchGoal.set(this.aim.x, 0, this.aim.z);
    else {
      const sweep = Math.sin(this.t * 0.55) * 1.1;
      const reach = (4.5 + 2.5 * Math.sin(this.t * 0.31)) * S0;
      this.searchGoal.set(this.pos.x + Math.sin(this.heading + sweep) * reach, 0, this.pos.z + Math.cos(this.heading + sweep) * reach);
    }
    if (this.search.lengthSq() === 0) this.search.copy(this.searchGoal);
    this.search.lerp(this.searchGoal, 1 - Math.exp(-dt * (this.job ? 6 : 1.6)));

    this.pose(dt, speed);
  }

  pose(dt, speed) {
    const S = this.scale;
    const bob = Math.sin(this.t * 2.1) * 0.06 + (speed > 0 ? Math.sin(this.t * 9) * 0.05 : 0);
    const hy = (HOOD_Y + bob) * S;
    this.body.position.set(this.pos.x, hy, this.pos.z);
    this.body.rotation.set(Math.sin(this.t * 1.3) * 0.03 + (speed > 0 ? 0.06 : 0), this.heading, Math.cos(this.t * 1.1) * 0.03);
    this.body.scale.setScalar(S);
    for (const c of this.cables) {
      const p = c.userData.phase;
      c.rotation.set(Math.sin(this.t * 1.7 + p) * 0.25 - (speed > 0 ? 0.35 : 0), 0, Math.cos(this.t * 1.3 + p) * 0.25);
    }
    // gait: one foot at a time steps to where it should be, leading in the direction of travel
    const stepping = this.legs.some((l) => l.stepT >= 0);
    let worst = null;
    let worstD = STRIDE * S;
    for (const l of this.legs) {
      if (l.stepT >= 0) {
        l.stepT += dt / STEP_TIME;
        const k = Math.min(1, l.stepT);
        const e = k * k * (3 - 2 * k);
        l.foot.lerpVectors(l.from, l.to, e);
        l.foot.y = Math.sin(Math.PI * k) * 0.55 * S;
        if (k >= 1) {
          l.foot.y = 0;
          l.stepT = -1;
        }
        continue;
      }
      const d = this.restSpot(l, tmpA, speed * 0.12).distanceTo(l.foot);
      if (d > worstD) {
        worstD = d;
        worst = l;
      }
    }
    if (worst && !stepping) {
      worst.from.copy(worst.foot);
      this.restSpot(worst, worst.to, Math.min(speed * 0.2, 1.4 * S));
      worst.stepT = 0;
    }
    // legs: two equal segments from the hip to the foot, the knee bent up and outward
    const L = LEG * S;
    for (const l of this.legs) {
      const a = l.angle + this.heading;
      const hip = tmpA.set(this.pos.x + Math.sin(a) * 0.3 * S, hy - 0.05 * S, this.pos.z + Math.cos(a) * 0.3 * S);
      const foot = l.foot;
      const span = tmpB.subVectors(foot, hip);
      let d = span.length();
      const reach = 2 * L * 0.999;
      if (d > reach) {
        span.multiplyScalar(reach / d);
        d = reach;
      }
      const dir = span.clone().normalize();
      const out = tmpC.set(Math.sin(a), 0, Math.cos(a));
      const side = new THREE.Vector3().crossVectors(dir, out);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      const bend = new THREE.Vector3().crossVectors(side.normalize(), dir).normalize();
      if (bend.y < 0) bend.negate();
      const h = Math.sqrt(Math.max(0, L * L - (d / 2) ** 2));
      const knee = hip.clone().addScaledVector(span, 0.5).addScaledVector(bend, h);
      const end = hip.clone().add(span);
      this.limb(l.upper, hip, knee, S);
      this.limb(l.lower, knee, end, S);
      l.knee.position.copy(knee);
      l.knee.scale.setScalar(S);
    }
    // the beam, from the eye to the roof it is building
    const on = this.fire > 0.02 && this.aim;
    this.beam.visible = !!on;
    this.ring.visible = !!on;
    if (on) {
      const eye = this.eye.getWorldPosition(tmpA);
      const tgt = tmpB.set(this.aim.x, this.aim.h, this.aim.z);
      const v = tmpC.subVectors(tgt, eye);
      const len = v.length();
      this.beam.position.copy(eye);
      this.beam.quaternion.setFromUnitVectors(UP, v.normalize());
      this.beam.scale.set(S * (0.6 + 0.4 * this.fire), len, S * (0.6 + 0.4 * this.fire));
      this.beamMat.uniforms.uFire.value = this.fire;
      this.beamMat.uniforms.uTime.value = this.t;
      this.ring.position.set(this.aim.x, this.aim.h + 0.02, this.aim.z);
      this.ring.scale.setScalar(S * (0.6 + 1.6 * this.fire + 0.3 * Math.sin(this.t * 20)));
      this.ringMat.opacity = 0.9 * this.fire;
    }
    this.eyeMat.color.copy(this.color).multiplyScalar(1.2 + 2.5 * this.fire + 2 * this.darkness);
    this.badgeMat.emissiveIntensity = 0.35 + 0.5 * this.darkness;
    this.eye.getWorldPosition(this.eyeWorld);
    // the visible cone of the searchlight, only worth seeing in the dark
    const showCone = this.darkness > 0.02 && this.presence > 0.05;
    this.cone.visible = showCone;
    if (showCone) {
      const v = tmpC.subVectors(this.search, this.eyeWorld);
      const len = v.length();
      this.cone.position.copy(this.eyeWorld);
      this.cone.quaternion.setFromUnitVectors(UP, v.normalize());
      const r = len * Math.tan(0.32);
      this.cone.scale.set(r, len, r);
      this.coneMat.uniforms.uFire.value = this.darkness * this.presence * (1 + this.fire);
    }
  }

  limb(mesh, a, b, S) {
    const v = tmpQ;
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    mesh.position.copy(a);
    v.setFromUnitVectors(UP, d.normalize());
    mesh.quaternion.copy(v);
    mesh.scale.set(S, len, S);
  }

  dispose(scene) {
    scene.remove(this.group, this.beam, this.ring, this.cone);
    this.cone.geometry.dispose();
    this.coneMat.dispose();
    this.group.traverse((o) => {
      if (o.geometry && !isShared(o.geometry)) o.geometry.dispose();
      if (o.material && !isShared(o.material)) o.material.dispose();
    });
    this.beam.geometry.dispose();
    this.beamMat.dispose();
    this.ring.geometry.dispose();
    this.ringMat.dispose();
  }
}
