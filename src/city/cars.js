// Contributors as cars. Each drives the streets from building to building, leaving a light trail like a
// long-exposure photograph: their colour on the asphalt, fading over a few seconds. Co-authors drive in convoy.
// Exposes the same fields as the lantern traveller (actor, color, pos, presence, lastActive, lastAction, changes,
// lastCommit, team, queue, job), so the HUD works with either world.

import * as THREE from 'three';

const TRAIL = 90;
const TRAIL_LIFE = 3.2;
const LANE = 0.16;

// shared by every car
const BODY = new THREE.BoxGeometry(0.2, 0.1, 0.38);
const CABIN = new THREE.BoxGeometry(0.17, 0.07, 0.18);
const LAMP = new THREE.BoxGeometry(0.17, 0.025, 0.01);
const CABIN_MAT = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.2 });
const HEAD_MAT = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.9, 2.6) });
const TAIL_MAT = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.15, 0.1) });
const SHARED = new Set([BODY, CABIN, LAMP, CABIN_MAT, HEAD_MAT, TAIL_MAT]);

const trailVertex = /* glsl */ `
attribute float aAlpha;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const trailFragment = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() { gl_FragColor = vec4(uColor * (0.6 + vAlpha * 1.6), vAlpha); }`;

export class Car {
  constructor(actor, color, scene) {
    this.actor = actor;
    this.color = color.clone();
    this.scene = scene;
    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.presence = 0;
    this.lastActive = 0;
    this.changes = 0;
    this.queue = [];
    this.job = null;
    this.path = null;
    this.street = null; // { seg, at } where the car is parked
    this.version = -1;
    this.gone = false;

    const g = (this.group = new THREE.Group());
    const body = new THREE.Mesh(
      BODY,
      new THREE.MeshStandardMaterial({ color: this.color.clone().multiplyScalar(0.45), roughness: 0.35, metalness: 0.4 }),
    );
    body.position.y = 0.07;
    body.castShadow = true;
    const cabin = new THREE.Mesh(CABIN, CABIN_MAT);
    cabin.position.set(0, 0.15, -0.02);
    const head = new THREE.Mesh(LAMP, HEAD_MAT);
    head.position.set(0, 0.08, 0.195);
    const tail = new THREE.Mesh(LAMP, TAIL_MAT);
    tail.position.set(0, 0.08, -0.195);
    g.add(body, cabin, head, tail);
    scene.add(g);

    // the light trail: a ribbon on the road, newest sample first
    this.samples = [];
    const tg = new THREE.BufferGeometry();
    this.trailPos = new Float32Array(TRAIL * 2 * 3);
    this.trailAlpha = new Float32Array(TRAIL * 2);
    tg.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('aAlpha', new THREE.BufferAttribute(this.trailAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < TRAIL - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    tg.setIndex(idx);
    this.trail = new THREE.Mesh(
      tg,
      new THREE.ShaderMaterial({
        vertexShader: trailVertex,
        fragmentShader: trailFragment,
        uniforms: { uColor: { value: this.color.clone() } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 3;
    scene.add(this.trail);
  }

  get lightAnchor() {
    return this.group.position;
  }

  enqueue(job) {
    this.queue.push(job);
  }

  /** Park on the street nearest a world point. */
  placeAt(x, z, graph) {
    this.street = graph?.snap(x, z) ?? null;
    const p = this.street ? graph.plan.segs[this.street.seg] : null;
    if (p) this.pos.set(p.vertical ? p.c : this.street.at, 0, p.vertical ? this.street.at : p.c);
    else this.pos.set(x, 0, z);
    this.samples.length = 0;
    this.path = null;
  }

  /** ctx: { dt, now, rush, graph, version, onArrive(car, job) } */
  update(ctx) {
    const { dt, now } = ctx;
    const idleFor = now - this.lastActive;
    if (this.job || this.queue.length) this.sendHome = false;
    this.leaving = (idleFor > 16 || this.sendHome) && !this.job && !this.queue.length;
    this.presence += ((this.leaving ? 0 : 1) - this.presence) * (1 - Math.exp(-dt * (this.leaving ? (this.sendHome ? 2.5 : 0.8) : 3)));
    if (this.leaving && this.presence < 0.02) this.gone = true;

    // the street plan changed under us: find the road again and re-route
    if (ctx.graph && this.version !== ctx.version) {
      this.version = ctx.version;
      this.street = ctx.graph.snap(this.pos.x, this.pos.z);
      this.path = null;
    }

    if (!this.job && this.queue.length) {
      this.job = this.queue.shift();
      this.path = null;
      this.arrived = false;
      this.workT = 0;
    }
    let moving = false;
    // the building has no plot yet (the city is about to be re-planned): wait at the kerb
    if (this.job && !this.arrived && this.job.node.unplaced && this.job.op !== 'delete') {
      /* waiting */
    } else if (this.job && !this.arrived) {
      const dest = ctx.graph ? ctx.graph.access(this.job.node) : null;
      if (ctx.graph && !ctx.graph.valid(this.street)) this.street = ctx.graph.snap(this.pos.x, this.pos.z);
      if (!this.path && ctx.graph && dest && this.street) this.path = ctx.graph.route(this.street, dest);
      if (!this.path) this.path = [{ x: this.pos.x, z: this.pos.z }];
      // brisk when there is a backlog or a long way to go
      let remaining = 0;
      for (let i = 1; i < this.path.length; i++) remaining += Math.hypot(this.path[i].x - this.path[i - 1].x, this.path[i].z - this.path[i - 1].z);
      remaining += Math.hypot(this.path[0].x - this.pos.x, this.path[0].z - this.pos.z);
      let speed = 4.5 * (1 + Math.min(this.queue.length, 8) * 0.25) * ctx.rush;
      if (remaining > 12) speed *= Math.min(5, remaining / 12);
      let step = speed * dt;
      while (step > 0 && this.path.length) {
        const p = this.path[0];
        const dx = p.x - this.pos.x;
        const dz = p.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d <= step) {
          this.pos.x = p.x;
          this.pos.z = p.z;
          step -= d;
          this.path.shift();
        } else {
          this.pos.x += (dx / d) * step;
          this.pos.z += (dz / d) * step;
          step = 0;
        }
        if (d > 1e-4) {
          const target = Math.atan2(dx, dz);
          let dh = target - this.heading;
          dh = Math.atan2(Math.sin(dh), Math.cos(dh));
          this.heading += dh * Math.min(1, dt * 14);
        }
        moving = true;
      }
      if (!this.path.length) {
        this.arrived = true;
        this.workT = 0;
        this.street = dest ? { ...dest } : this.street;
        ctx.onArrive(this, this.job);
      }
    }
    if (this.job && this.arrived) {
      this.workT += dt;
      const dwell = 0.35 / (1 + Math.min(this.queue.length, 10) * 0.3) / ctx.rush;
      if (this.workT > dwell) this.job = null;
    }

    // keep to the right-hand lane
    const ox = Math.cos(this.heading) * -LANE;
    const oz = -Math.sin(this.heading) * -LANE;
    this.group.position.set(this.pos.x + ox, 0, this.pos.z + oz);
    this.group.rotation.y = this.heading;
    this.group.scale.setScalar(Math.max(0.001, this.presence * (this.mapScale ?? 1)));

    if (moving || !this.samples.length) {
      const last = this.samples[0];
      if (!last || Math.hypot(last.x - this.group.position.x, last.z - this.group.position.z) > 0.12)
        this.samples.unshift({ x: this.group.position.x, z: this.group.position.z, t: now });
      if (this.samples.length > TRAIL) this.samples.length = TRAIL;
    }
    this.updateTrail(now);
  }

  updateTrail(now) {
    const s = this.samples;
    const P = this.trailPos;
    const A = this.trailAlpha;
    // a faded trail on a parked car does not change: skip it
    const newest = s[0];
    if (newest && now - newest.t > TRAIL_LIFE && this.trailClear) return;
    this.trailClear = newest && now - newest.t > TRAIL_LIFE;
    const width = 0.07 * (this.mapScale ?? 1);
    for (let i = 0; i < TRAIL; i++) {
      const a = s[Math.min(i, s.length - 1)] ?? { x: this.pos.x, z: this.pos.z, t: -1e9 };
      const b = s[Math.min(i + 1, s.length - 1)] ?? a;
      let dx = a.x - b.x;
      let dz = a.z - b.z;
      const d = Math.hypot(dx, dz) || 1;
      dx /= d;
      dz /= d;
      const nx = -dz * width;
      const nz = dx * width;
      const o = i * 6;
      P[o] = a.x + nx;
      P[o + 1] = 0.03;
      P[o + 2] = a.z + nz;
      P[o + 3] = a.x - nx;
      P[o + 4] = 0.03;
      P[o + 5] = a.z - nz;
      const age = (now - a.t) / TRAIL_LIFE;
      const al = i < s.length ? Math.max(0, 1 - age) ** 1.6 * (1 - i / TRAIL) * this.presence : 0;
      A[i * 2] = A[i * 2 + 1] = al;
    }
    this.trail.geometry.attributes.position.needsUpdate = true;
    this.trail.geometry.attributes.aAlpha.needsUpdate = true;
  }

  dispose(scene) {
    scene.remove(this.group, this.trail);
    this.group.traverse((o) => {
      if (o.geometry && !SHARED.has(o.geometry)) o.geometry.dispose();
      if (o.material && !SHARED.has(o.material)) o.material.dispose();
    });
    this.trail.geometry.dispose();
    this.trail.material.dispose();
  }
}
