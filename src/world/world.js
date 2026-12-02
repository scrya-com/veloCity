// The scene: owns rendering and turns commits into travellers walking to crystals.
// Consumes only normalised protocol commits (from Player); knows nothing about where they came from.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { RepoTree } from '../sim/tree.js';
import { CrystalField } from './crystals.js';
import { Islands } from './islands.js';
import { createLensPasses } from './post.js';
import { Sky } from './sky.js';
import { Decals } from './decals.js';
import { Traveller } from './traveller.js';
import { Effects } from './effects.js';
import { Atmosphere } from './atmosphere.js';
import { Soundscape } from './audio.js';
import { CameraRig, CAMERA_DISTANCE } from './camera.js';
import { FOG_COLOR, FLAME_COLOR, actorColor, extColor } from './palette.js';

const LIGHT_POOL = 8;
const MAX_VISITS_PER_COMMIT = 7;
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

export class World {
  constructor(container) {
    this.container = container;
    this.timeScale = 1;
    this.clock = 0;

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);

    const scene = (this.scene = new THREE.Scene());
    // Linear fog measured along the view axis: with the camera at a fixed distance, cliffs falling away below and
    // islands further up the screen sit deeper and dissolve, which is what carries depth in an orthographic view.
    // The range follows the zoom (see update).
    scene.fog = new THREE.Fog(FOG_COLOR, CAMERA_DISTANCE - 6, CAMERA_DISTANCE + 24);

    // Almost no ambient light: lanterns and lit crystals do the work.
    const hemi = new THREE.HemisphereLight(0x51666e, 0x050607, 0.42);
    scene.add(hemi);
    const rim = new THREE.DirectionalLight(0x7d96a3, 0.22);
    rim.position.set(-30, 40, -45);
    scene.add(rim);

    this.lights = [];
    for (let i = 0; i < LIGHT_POOL; i++) {
      const l = new THREE.PointLight(FLAME_COLOR, 0, 13, 1.45);
      // the two busiest lanterns cast shadows
      if (i < 2) {
        l.castShadow = true;
        l.shadow.mapSize.set(512, 512);
        l.shadow.camera.near = 0.1;
        l.shadow.camera.far = 14;
        l.shadow.bias = -0.004;
        l.shadow.radius = 3;
      }
      scene.add(l);
      this.lights.push(l);
    }

    this.rig = new CameraRig(r.domElement);
    this.atmosphere = new Atmosphere(scene);
    this.sky = new Sky(scene, { hemi, rim });
    this.sky.fogBanks = this.atmosphere.banks.map((b) => b.sprite);
    this.islands = new Islands(scene);
    this.crystals = new CrystalField(scene);
    this.look = 'bloom';
    this.decals = new Decals(scene);
    this.effects = new Effects(scene);
    this.effects.spores = true;
    this.sound = new Soundscape();

    this.tree = new RepoTree({
      onFileAdded: (f) => this.crystals.add(f),
    });
    this.travellers = new Map();
    this.actors = new Map(); // everyone seen so far: id -> { actor, color, changes, lastActive }
    this.listeners = new Set();

    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(scene, this.rig.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.9, 0.7, 0.55);
    this.composer.addPass(this.bloom);
    this.lens = createLensPasses();
    this.lens.before.forEach((p) => this.composer.addPass(p));
    this.composer.addPass(new OutputPass());
    this.lens.after.forEach((p) => this.composer.addPass(p));

    this.raycaster = new THREE.Raycaster();
    this.pointer = null;
    r.domElement.addEventListener('pointermove', (e) => {
      const rect = r.domElement.getBoundingClientRect();
      this.pointer = { x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: -((e.clientY - rect.top) / rect.height) * 2 + 1, cx: e.clientX, cy: e.clientY };
    });
    r.domElement.addEventListener('pointerleave', () => {
      this.pointer = null;
    });

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(type, data) {
    for (const fn of this.listeners) fn(type, data);
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w, h);
    this.rig.resize(w, h);
    this.effects.setPixelScale(this.renderer.getPixelRatio());
    this.atmosphere.setPixelScale(this.renderer.getPixelRatio());
    this.lens.resize(w, h);
    this.sky.setAspect(w / h);
    this.size = { w, h };
  }

  /** 'bloom' (fungus, aurora, light shafts, spores) or 'classic' (crystals, plain sky). */
  setLook(look) {
    this.look = look === 'classic' ? 'classic' : 'bloom';
    const bloom = this.look === 'bloom';
    this.crystals.setStyle(this.look);
    this.sky.fx = bloom ? 1 : 0;
    this.sky.apply(1);
    this.effects.spores = bloom;
    this.emit('look', this.look);
  }

  reset() {
    for (const t of this.travellers.values()) t.dispose(this.scene);
    this.travellers.clear();
    this.actors.clear();
    this.crystals.clear();
    this.tree.reset();
    this.decals.clear();
    this.effects.clear();
    this.islands.clear();
    this.atmosphere.clear();
    this.stats = { files: 0 };
    this.emit('reset');
  }

  /** Bring everything to rest instantly (after a seek). */
  settle() {
    this.tree.layout();
    this.tree.relax(0, true);
    for (const f of this.tree.files.values()) f.scale = 1;
    this.sky.snap();
    const c = this.focus();
    if (c) {
      this.rig.goal.copy(c.center);
      this.rig.target.copy(c.center);
    }
  }

  traveller(actor) {
    let t = this.travellers.get(actor.id);
    if (t && t.gone) {
      t.dispose(this.scene);
      this.travellers.delete(actor.id);
      t = null;
    }
    if (!t) {
      t = new Traveller(actor, actorColor(actor), this.scene);
      this.travellers.set(actor.id, t);
      t.fresh = true;
    }
    t.actor = actor;
    return t;
  }

  applyCommit(commit, { visual }) {
    const results = [];
    for (const ch of commit.changes) {
      const res = this.tree.apply(ch);
      if (res) results.push(res);
    }
    if (!results.length) return;
    // A commit with co-authors is walked by a small party that splits the files between them.
    this.sky.setCommitTime(commit.t, commit.tz);
    const team = [commit.actor, ...(commit.coActors ?? [])].map((a) => this.traveller(a));
    const lead = team[0];
    lead.team = team;
    lead.lastCommit = commit;
    for (const t of team) t.lastActive = this.clock;
    const share = Math.ceil(results.length / team.length);
    team.forEach((t, i) => this.credit(t, Math.max(0, Math.min(share, results.length - i * share))));

    if (!visual) {
      for (const r of results) {
        if (r.op === 'delete') this.crystals.release(r.node);
        if (r.from) this.crystals.release(r.from);
      }
      lead.changes += results.length;
      const last = results[results.length - 1].node;
      team.forEach((t, i) => {
        t.placeAt(last.target.x + 0.8 + i * 0.7, last.target.z + 0.8 - i * 0.5);
        t.queue.length = 0;
        t.job = null;
        t.fresh = false;
      });
      return;
    }

    for (const r of results) {
      if (r.op === 'add' || r.op === 'rename') r.node.awaiting = true;
      if (r.op === 'delete') r.node.hold = true;
      if (r.from) r.from.hold = true;
    }

    // Arrive near the work when new or far away, rather than marching across the whole map.
    const n0 = results[0].node;
    team.forEach((t, i) => {
      const far = Math.hypot(t.pos.x - n0.pos.x, t.pos.z - n0.pos.z) > 60;
      if (t.fresh || (far && !t.job && !t.queue.length)) {
        const a = Math.random() * Math.PI * 2;
        const lx = i ? lead.pos.x : n0.pos.x + Math.cos(a) * 5;
        const lz = i ? lead.pos.z : n0.pos.z + Math.sin(a) * 5;
        t.placeAt(lx + (i ? Math.cos(a) * 0.9 : 0), lz + (i ? Math.sin(a) * 0.9 : 0));
        t.heading = Math.atan2(n0.pos.x - t.pos.x, n0.pos.z - t.pos.z);
        t.fresh = false;
      }
    });

    // Visit the files nearest each other first; the route is cut into one stretch per party member, and very
    // large commits are walked partly while the rest flare at once.
    const ordered = this.route(lead.pos, results);
    const per = Math.ceil(ordered.length / team.length);
    team.forEach((t, k) => {
      const part = ordered.slice(k * per, (k + 1) * per);
      t.changes += part.length;
      if (!part.length) {
        // nothing left to hand this member: they walk along and lend their light
        t.enqueue({ node: ordered[ordered.length - 1].node, op: 'assist', commit });
        return;
      }
      part.forEach((r, i) => {
        if (i < MAX_VISITS_PER_COMMIT && t.queue.length < 24) t.enqueue({ node: r.node, op: r.op, from: r.from, commit });
        else this.remoteTouch(r, t);
      });
    });
    this.emit('commit-visual', { commit, traveller: lead, results });
  }

  credit(t, n) {
    let a = this.actors.get(t.actor.id);
    if (!a) this.actors.set(t.actor.id, (a = { actor: t.actor, color: t.color, changes: 0, lastActive: 0 }));
    a.changes += n;
    a.lastActive = this.clock;
  }

  route(from, results) {
    const left = [...results];
    const out = [];
    let x = from.x;
    let z = from.z;
    while (left.length) {
      let best = 0;
      let bd = Infinity;
      left.forEach((r, i) => {
        const d = (r.node.target.x - x) ** 2 + (r.node.target.z - z) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      const r = left.splice(best, 1)[0];
      out.push(r);
      x = r.node.target.x;
      z = r.node.target.z;
    }
    return out;
  }

  remoteTouch(r, t) {
    r.node.awaiting = r.node.hold = false;
    if (r.from) r.from.hold = false;
    this.crystals.touch(r.node, r.op, this.clock);
    if (r.op === 'delete') this.decals.pool(r.node.pos.x, r.node.pos.z, r.node.baseColor);
    this.effects.burst(r.node.pos.x, 0.3, r.node.pos.z, r.node.baseColor ?? extColor(r.node.ext), 4, r.op);
  }

  /** Where a traveller should stand to work on a crystal. */
  standoff(t, job) {
    const n = job.node;
    const dx = t.pos.x - n.pos.x;
    const dz = t.pos.z - n.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    return { x: n.pos.x + (dx / d) * 0.55, z: n.pos.z + (dz / d) * 0.55 };
  }

  nearness(x, z) {
    const c = this.rig.target;
    const d = Math.hypot(x - c.x, z - c.z);
    return Math.max(0, 1 - d / (this.rig.height * 0.9));
  }

  arrive(t, job) {
    const n = job.node;
    const color = n.baseColor ?? extColor(n.ext);
    if (job.op === 'assist') {
      tmpV.set(n.pos.x, 0.35, n.pos.z);
      this.effects.beam(t.flameWorld, tmpV, color, 0.7);
      return;
    }
    n.awaiting = n.hold = false;
    if (job.from) job.from.hold = false;
    this.crystals.touch(n, job.op, this.clock);
    tmpV.set(n.pos.x, 0.35, n.pos.z);
    this.effects.beam(t.flameWorld, tmpV, color);
    this.effects.burst(n.pos.x, 0.25, n.pos.z, color, job.op === 'add' ? 18 : job.op === 'delete' ? 26 : 10, job.op);
    if (job.op === 'delete') {
      this.decals.pool(n.pos.x, n.pos.z, color);
      this.decals.ring(n.pos.x, n.pos.z, 2.4, 2.2, color);
    } else if (job.op === 'add') this.decals.ring(n.pos.x, n.pos.z, 1.5, 1.4, color);
    if (job.from) {
      this.effects.burst(job.from.pos.x, 0.25, job.from.pos.z, color, 8, 'delete');
      this.effects.beam(tmpV2.set(job.from.pos.x, 0.3, job.from.pos.z), tmpV, color, 0.9);
    }
    t.lastAction = { op: job.op, path: n.path, at: this.clock };
    this.sound.chime(job.op, this.nearness(n.pos.x, n.pos.z));
    this.emit('touch', { traveller: t, node: n, op: job.op });
  }

  focus() {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    let n = 0;
    for (const t of this.travellers.values()) {
      if (t.leaving || this.clock - t.lastActive > 7) continue;
      const pts = [t.pos];
      if (t.job) pts.push(t.job.node.pos);
      for (const p of pts) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z);
        maxZ = Math.max(maxZ, p.z);
        n++;
      }
    }
    if (!n) {
      if (!this.tree.files.size) return null;
      for (const d of this.tree.dirs.values()) {
        minX = Math.min(minX, d.pos.x);
        maxX = Math.max(maxX, d.pos.x);
        minZ = Math.min(minZ, d.pos.z);
        maxZ = Math.max(maxZ, d.pos.z);
      }
    }
    // screen-space size of the box under the isometric projection, roughly
    const size = Math.max(maxX - minX, maxZ - minZ, 4);
    return { center: new THREE.Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2), size };
  }

  hover() {
    if (!this.pointer) return null;
    this.raycaster.setFromCamera(this.pointer, this.rig.camera);
    const hit = this.raycaster.intersectObject(this.crystals.mesh, false)[0];
    if (hit && hit.instanceId != null) {
      const node = this.crystals.pick(hit.instanceId);
      if (node) return { node, x: this.pointer.cx, y: this.pointer.cy };
    }
    for (const t of this.travellers.values()) {
      if (t.presence < 0.3) continue;
      tmpV.copy(t.pos).setY(0.6).project(this.rig.camera);
      const px = ((tmpV.x + 1) / 2) * this.size.w;
      const py = ((1 - tmpV.y) / 2) * this.size.h;
      if (Math.hypot(px - this.pointer.cx, py - this.pointer.cy) < 18) return { traveller: t, x: this.pointer.cx, y: this.pointer.cy };
    }
    return null;
  }

  update(dt) {
    this.clock += dt;
    this.tree.layout();
    this.tree.relax(dt);
    this.sound.tick(dt);

    const rush = Math.max(1, Math.min(3, this.rushFactor ?? 1));
    const ctx = {
      dt,
      now: this.clock,
      rush,
      standoff: (t, job) => this.standoff(t, job),
      onArrive: (t, job) => this.arrive(t, job),
      onGround: (x, z) => this.islands.onGround(x, z),
      onStep: (t, x, z, heading) => {
        const surface = this.decals.footprint(x, z, heading);
        this.sound.step(surface, this.nearness(x, z));
      },
      onDrift: (t) => this.effects.thrust(t.pos.x, t.group.position.y, t.pos.z),
    };
    for (const [id, t] of this.travellers) {
      t.update(ctx);
      if (t.gone) {
        t.dispose(this.scene);
        this.travellers.delete(id);
      }
    }

    // Lantern lights go to the travellers who were busy most recently.
    const lit = [...this.travellers.values()]
      .filter((t) => t.presence > 0.05)
      .sort((a, b) => b.lastActive - a.lastActive)
      .slice(0, LIGHT_POOL);
    this.lights.forEach((l, i) => {
      const t = lit[i];
      if (!t) {
        l.intensity = 0;
        return;
      }
      l.position.copy(t.lightAnchor);
      l.intensity = 10 * t.presence * t.flameIntensity;
    });

    this.crystals.update(dt, this.clock);
    this.islands.update(this.tree);
    this.decals.update(dt);
    this.effects.update(dt);

    const focus = this.focus();
    this.rig.update(dt, focus);
    // keep the haze proportional to what is on screen
    this.scene.fog.near = CAMERA_DISTANCE - 4 - this.rig.height * 0.12;
    this.scene.fog.far = CAMERA_DISTANCE + 10 + this.rig.height * 0.8;
    const emitters = lit.map((t) => ({ p: t.lightAnchor, k: t.presence * (this.clock - t.lastActive < 10 ? 1 : 0.4) }));
    this.atmosphere.update(dt, this.rig.target, this.rig.height * Math.max(1, this.rig.aspect), emitters);
    this.lens.tick(dt);
    this.sky.update(dt);

    this.composer.render();
  }

  /** Screen position of a world point, for HTML labels. */
  project(v) {
    tmpV.copy(v).project(this.rig.camera);
    return { x: ((tmpV.x + 1) / 2) * this.size.w, y: ((1 - tmpV.y) / 2) * this.size.h, visible: tmpV.z < 1 && Math.abs(tmpV.x) < 1.1 && Math.abs(tmpV.y) < 1.1 };
  }
}
