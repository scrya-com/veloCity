// A contributor: a small hooded traveller with a pack and a lantern staff, cloak dyed in their colour.
// The walk cycle advances with distance covered, not clock time, and every settled step leaves a mark.

import * as THREE from 'three';
import { radialTexture } from './palette.js';

const STRIDE = 0.34; // world units per step
let shared = null;

function getShared() {
  if (shared) return shared;
  const cloakProfile = [
    [0.0, 0.2], [0.23, 0.2], [0.24, 0.26], [0.2, 0.5], [0.16, 0.66], [0.13, 0.76], [0.0, 0.8],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  shared = {
    cloak: new THREE.LatheGeometry(cloakProfile, 9),
    hood: (() => {
      const g = new THREE.ConeGeometry(0.15, 0.34, 9, 1, true);
      g.translate(0, 0.98, -0.02);
      g.rotateX(-0.12);
      return g;
    })(),
    hoodBack: new THREE.SphereGeometry(0.145, 10, 8),
    face: new THREE.SphereGeometry(0.1, 10, 8),
    pack: (() => {
      const g = new THREE.BoxGeometry(0.3, 0.34, 0.2, 1, 1, 1);
      g.translate(0, 0.6, -0.17);
      return g;
    })(),
    roll: (() => {
      const g = new THREE.CylinderGeometry(0.07, 0.07, 0.36, 8);
      g.rotateZ(Math.PI / 2);
      g.translate(0, 0.82, -0.18);
      return g;
    })(),
    leg: (() => {
      const g = new THREE.CylinderGeometry(0.045, 0.04, 0.22, 6);
      g.translate(0, -0.11, 0);
      return g;
    })(),
    boot: (() => {
      const g = new THREE.BoxGeometry(0.08, 0.06, 0.14);
      g.translate(0, -0.22, 0.02);
      return g;
    })(),
    staff: (() => {
      const g = new THREE.CylinderGeometry(0.014, 0.02, 1.32, 6);
      g.translate(0, 0.66, 0);
      return g;
    })(),
    cage: (() => {
      const g = new THREE.OctahedronGeometry(0.06, 0);
      g.scale(1, 1.4, 1);
      return g;
    })(),
    packMat: new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 0.9, flatShading: true }),
    rollMat: new THREE.MeshStandardMaterial({ color: 0x8a7a63, roughness: 1, flatShading: true }),
    woodMat: new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.85 }),
    darkMat: new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 1 }),
    bootMat: new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 1 }),
    cageMat: new THREE.MeshStandardMaterial({ color: 0x2b2a28, metalness: 0.6, roughness: 0.4, wireframe: true }),
    flameTex: radialTexture([
      [0, 'rgba(255,250,225,1)'],
      [0.18, 'rgba(255,205,120,0.95)'],
      [0.45, 'rgba(255,130,40,0.35)'],
      [1, 'rgba(255,90,20,0)'],
    ]),
  };
  return shared;
}

export class Traveller {
  constructor(actor, color, scene) {
    const S = getShared();
    this.actor = actor;
    this.color = color;
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);

    const cloakMat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true });
    const hoodMat = new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.7), roughness: 0.9, flatShading: true });
    this.materials = [cloakMat, hoodMat];

    const cloak = new THREE.Mesh(S.cloak, cloakMat);
    const hood = new THREE.Mesh(S.hood, hoodMat);
    const hoodBack = new THREE.Mesh(S.hoodBack, hoodMat);
    hoodBack.position.set(0, 0.88, -0.02);
    const face = new THREE.Mesh(S.face, S.darkMat);
    face.position.set(0, 0.87, 0.06);
    const pack = new THREE.Mesh(S.pack, S.packMat);
    const roll = new THREE.Mesh(S.roll, S.rollMat);
    this.body.add(cloak, hood, hoodBack, face, pack, roll);

    this.legs = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.075, 0.24, 0);
      pivot.add(new THREE.Mesh(S.leg, S.darkMat), new THREE.Mesh(S.boot, S.bootMat));
      this.group.add(pivot);
      return pivot;
    });

    // Staff in the right hand, lantern at the top. The light itself is placed ahead of it (see lightAnchor).
    this.staff = new THREE.Group();
    this.staff.position.set(0.22, 0.02, 0.1);
    this.staff.add(new THREE.Mesh(S.staff, S.woodMat));
    const cage = new THREE.Mesh(S.cage, S.cageMat);
    cage.position.y = 1.36;
    this.flame = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: S.flameTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    this.flame.position.y = 1.37;
    this.flame.scale.setScalar(0.42);
    this.halo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: S.flameTex, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.22, fog: false }),
    );
    this.halo.position.y = 1.37;
    this.halo.scale.setScalar(1.6);
    this.staff.add(cage, this.flame, this.halo);
    this.group.add(this.staff);

    this.group.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    this.group.scale.setScalar(0.001);
    scene.add(this.group);
    this.hover = 0; // 0 standing on rock, 1 adrift over the void
    this.driftT = 0;

    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.phase = 0;
    this.stepIndex = 0;
    this.queue = [];
    this.job = null;
    this.workT = 0;
    this.lastActive = 0;
    this.presence = 0; // fades 0..1
    this.leaving = false;
    this.flicker = Math.random() * 100;
    this.lightAnchor = new THREE.Vector3();
    this.flameWorld = new THREE.Vector3();
    this.changes = 0;
    this.lastAction = null;
  }

  placeAt(x, z) {
    this.pos.set(x, 0, z);
    this.group.position.copy(this.pos);
  }

  enqueue(job) {
    this.queue.push(job);
  }

  /** ctx: { dt, now, rush, onStep(traveller, x, z, heading), onArrive(traveller, job), standoff(job) } */
  update(ctx) {
    const { dt, now } = ctx;
    const idleFor = now - this.lastActive;
    this.leaving = idleFor > 16 && !this.job && !this.queue.length;
    const wantPresence = this.leaving ? 0 : 1;
    this.presence += (wantPresence - this.presence) * (1 - Math.exp(-dt * (this.leaving ? 0.8 : 3)));
    this.group.scale.setScalar(Math.max(0.001, this.presence));

    if (!this.job && this.queue.length) {
      this.job = this.queue.shift();
      this.workT = 0;
      this.arrived = false;
    }

    let moving = false;
    if (this.job && !this.arrived) {
      const goal = ctx.standoff(this, this.job);
      const dx = goal.x - this.pos.x;
      const dz = goal.z - this.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.04) {
        // brisk when there is a backlog or a long way to go; distance-paced either way
        let speed = 2.4 * (1 + Math.min(this.queue.length, 8) * 0.22) * ctx.rush;
        if (dist > 10) speed *= Math.min(4, dist / 10);
        const step = Math.min(dist, speed * dt);
        this.pos.x += (dx / dist) * step;
        this.pos.z += (dz / dist) * step;
        const target = Math.atan2(dx, dz);
        let dh = target - this.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        this.heading += dh * (1 - Math.exp(-dt * 10));
        this.phase += (step / STRIDE) * Math.PI;
        moving = true;
        const s = Math.floor(this.phase / Math.PI);
        if (s !== this.stepIndex && this.hover > 0.5) this.stepIndex = s;
        if (s !== this.stepIndex) {
          this.stepIndex = s;
          const side = s % 2 ? 1 : -1;
          const rx = Math.cos(this.heading) * 0.075 * side;
          const rz = -Math.sin(this.heading) * 0.075 * side;
          ctx.onStep(this, this.pos.x + rx, this.pos.z + rz, this.heading);
        }
      } else {
        this.arrived = true;
        this.workT = 0;
        const fx = this.job.node.pos.x - this.pos.x;
        const fz = this.job.node.pos.z - this.pos.z;
        this.faceTo = Math.atan2(fx, fz);
        ctx.onArrive(this, this.job);
      }
    }
    if (this.job && this.arrived) {
      this.workT += dt;
      let dh = this.faceTo - this.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      this.heading += dh * (1 - Math.exp(-dt * 8));
      const dwell = 0.42 / (1 + Math.min(this.queue.length, 10) * 0.3) / ctx.rush;
      if (this.workT > dwell) this.job = null;
    }

    if (!moving) {
      // settle the stride so feet come together
      const settled = Math.round(this.phase / Math.PI) * Math.PI;
      this.phase += (settled - this.phase) * (1 - Math.exp(-dt * 8));
    }

    // Over the void the lantern lifts them: they drift with legs trailing instead of stepping.
    const grounded = ctx.onGround(this.pos.x, this.pos.z);
    this.hover += ((grounded ? 0 : 1) - this.hover) * (1 - Math.exp(-dt * (grounded ? 6 : 3)));
    if (this.hover > 0.3) {
      this.driftT += dt;
      if (this.driftT > 0.06) {
        this.driftT = 0;
        ctx.onDrift(this);
      }
    }

    // pose
    const swing = Math.sin(this.phase) * (1 - this.hover);
    this.legs[0].rotation.x = swing * 0.62;
    this.legs[1].rotation.x = -swing * 0.62;
    this.body.position.y = Math.abs(swing) * 0.035;
    this.body.rotation.z = swing * 0.04;
    const raise = this.job && this.arrived ? Math.min(1, this.workT * 6) : 0;
    this.staff.rotation.x = -0.12 - raise * 0.5 + swing * 0.05;
    this.group.position.copy(this.pos);
    this.group.position.y = this.hover * (0.38 + Math.sin(this.flicker * 2.1) * 0.05);
    this.group.rotation.y = this.heading;
    this.group.rotation.x = this.hover * (moving ? 0.18 : 0.05);
    for (const leg of this.legs) leg.rotation.x += this.hover * -0.35;

    // lantern flicker
    this.flicker += dt;
    const f = 0.88 + Math.sin(this.flicker * 23) * 0.05 + Math.sin(this.flicker * 37.7) * 0.04 + raise * 0.3;
    this.flame.scale.setScalar(0.42 * f);
    this.halo.material.opacity = 0.18 + raise * 0.25;
    this.flameIntensity = f;

    this.flame.getWorldPosition(this.flameWorld);
    // The light sits about a metre further out, higher and ahead of the visible flame, so the pool of light
    // falls where the traveller is going rather than on the traveller.
    const fwdX = Math.sin(this.heading);
    const fwdZ = Math.cos(this.heading);
    this.lightAnchor.set(this.flameWorld.x + fwdX * 0.9, this.flameWorld.y + 0.55, this.flameWorld.z + fwdZ * 0.9);
  }

  get gone() {
    return this.leaving && this.presence < 0.02;
  }

  dispose(scene) {
    scene.remove(this.group);
    this.materials.forEach((m) => m.dispose());
    this.flame.material.dispose();
    this.halo.material.dispose();
  }
}
